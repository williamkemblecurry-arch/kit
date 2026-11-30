  // The video bridge: shared by Video keys and Video notes.
  //
  // Why it exists: a lecture player usually sits inside an embedded frame, which is a page within the page. A key
  // pressed in the outer page cannot touch a video in there, and one website's frame cannot reach into another's.
  // So every window Kit runs in keeps track of "the video here", and the windows talk to each other in short
  // messages:
  //   a frame that has a video tells every window above it    { kitVideo: 'has', on: true }
  //   a window with no video of its own sends commands down   { kitVideo: 'cmd', name, arg, id }
  //   and the frame answers                                   { kitVideo: 'ans', id, value }
  //
  // What the messages can do, and what they cannot. Any page can send a message that looks like these, so they are
  // trusted with video playback only: speed, skipping, play and pause, picture-in-picture, and reading the current
  // time. A page can already do all of that to its own videos. A message can never open a menu, change a setting
  // or save anything. Every message is checked for its exact shape and everything else is ignored. Only numbers and
  // true/false travel in them, never any text from a page.
  //
  // The bridge does nothing at all, and listens to nothing, until a tool says it is using it (videoBridgeUse).
  // Every name in this file starts with "videoBridge" because the file is shared by the tools, not wrapped.

  const videoBridge = {
    users: 0, // how many tools are using the bridge right now
    off: [], // what to undo when the last of them stops
    known: null, // the frame below this window that said last that it has a video: { win, misses }
    told: false, // has this window told the windows above it that it has a video
    toldAt: 0,
    pending: new Map(), // commands sent down and not answered yet: id -> { win, name, resolve, timer }
    watchers: new Set(), // tools that want to hear about each command carried out in this window
    touched: new WeakSet(), // silent looping videos you have clicked on (so they are not "background")
    last: null, // the video that played, or was worked by Kit, most recently
  };
  // Every command there is. 1 means "needs a number with it".
  const videoBridgeCommands = { __proto__: null, rate: 1, rateBy: 1, seekBy: 1, seekTo: 1, time: 0, pip: 0, toggle: 0 };
  const videoBridgeIdShape = /^[a-z0-9]{8,32}$/;
  const videoBridgeSlowest = 0.1;
  const videoBridgeFastest = 4;
  const videoBridgeNumber = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
  const videoBridgeClamp = (n, low, high) => Math.min(high, Math.max(low, n));
  // A speed, kept to two decimals and inside what Kit allows (0.1 to 4).
  const videoBridgeSpeed = (n) => videoBridgeClamp(Math.round(n * 100) / 100, videoBridgeSlowest, videoBridgeFastest);

  // For a tool's part inside a frame: is that tool running in the top window too, as far as the frame can tell?
  // "Use on this site" and "Kit is paused on this site" are about the site in the address bar, so a tool that is
  // off there keeps its hands off a video in a frame from somewhere else as well.
  function videoBridgeTopRuns(def) {
    if (IS_TOP) return true;
    const host = topHost();
    return host ? toolState(def, host, true).active : true;
  }

  // A tool calls this when it starts, and calls what it gets back when it stops:  ctx.cleanup(videoBridgeUse());
  function videoBridgeUse() {
    let mine = true;
    if (++videoBridge.users === 1) videoBridgeStart();
    return () => {
      if (!mine) return;
      mine = false;
      if (--videoBridge.users === 0) videoBridgeStop();
    };
  }

  function videoBridgeStart() {
    const add = (target, type, fn, options) => {
      target.addEventListener(type, fn, options);
      videoBridge.off.push(() => target.removeEventListener(type, fn, options));
    };
    add(window, 'message', videoBridgeHear, false);
    // What a video says about itself does not travel up the page like a click does, but it can be caught on its
    // way down. Everything is listened for at the window, which outlives a frame's first, empty page.
    add(window, 'loadedmetadata', videoBridgeMedia, true);
    add(window, 'play', videoBridgeMedia, true);
    add(window, 'pointerdown', videoBridgeTouch, { capture: true, passive: true });
    add(window, 'pagehide', videoBridgeLeave, false);
    const look = (e) => {
      if (e && !e.isTrusted) return;
      if (videoBridge.users && videoBridgeLocal()) videoBridgeTell(true);
    };
    if (document.readyState === 'loading') add(window, 'DOMContentLoaded', look, false);
    else look();
  }

  function videoBridgeStop() {
    for (const off of videoBridge.off.splice(0)) off();
    for (const p of videoBridge.pending.values()) {
      clearTimeout(p.timer);
      p.resolve(null);
    }
    videoBridge.pending.clear();
    if (videoBridge.told) videoBridgeTell(false);
    videoBridge.last = null;
    // Which frame has the video is not forgotten: a tool that is only restarted (an option was changed in the
    // menu) finds it again without the frame having to say so twice. It is checked afresh before every use.
  }

  // Is this a video the keys are meant for? Not a small one (a preview, a face in a corner), and not a silent loop
  // that plays by itself with no controls (a moving background), unless you have clicked on it.
  function videoBridgeCounts(v) {
    if (!v || v.localName !== 'video' || !v.isConnected) return false;
    if (document.pictureInPictureElement === v) return true;
    const r = v.getBoundingClientRect();
    if (r.width < 150 || r.height < 100) return false;
    if (v.muted && v.loop && !v.controls && (v.autoplay || !v.paused) && !videoBridge.touched.has(v)) return false;
    return getComputedStyle(v).visibility !== 'hidden';
  }

  // "The video here": the one that is playing; else the one you used last; else the largest one you can see.
  function videoBridgeLocal() {
    let best = null;
    let top = 0;
    for (const v of document.querySelectorAll('video')) {
      if (!videoBridgeCounts(v)) continue;
      const r = v.getBoundingClientRect();
      const seen = r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
      const score = (!v.paused && !v.ended ? 8 : 0) + (v === videoBridge.last ? 4 : 0) + (seen ? 2 : 0) + Math.min(r.width * r.height, 4e6) / 4e6 + 0.001;
      if (score > top) {
        top = score;
        best = v;
      }
    }
    return best;
  }

  // Is this other window a frame somewhere below this one? / Is it somewhere above this one?
  function videoBridgeBelow(win) {
    try {
      for (let w = win, n = 0; w && n < 12; n++) {
        const up = w.parent;
        if (!up || up === w) return false; // came out at the top without meeting this window
        if (up === window) return true;
        w = up;
      }
    } catch (_) {}
    return false;
  }
  function videoBridgeAbove(win) {
    try {
      for (let w = window, n = 0; n < 12 && w.parent && w.parent !== w; n++) {
        w = w.parent;
        if (w === win) return true;
      }
    } catch (_) {}
    return false;
  }

  // The frame that reported a video, if it is still there.
  function videoBridgeFrame() {
    const k = videoBridge.known;
    if (!k) return null;
    let alive = false;
    try {
      alive = !k.win.closed && videoBridgeBelow(k.win);
    } catch (_) {}
    if (!alive) videoBridge.known = null;
    return alive ? k : null;
  }

  // Is there a video for the keys: one in this window, or one in a frame that has reported it?
  function videoBridgePresent() {
    return videoBridge.users > 0 && (!!videoBridgeLocal() || !!videoBridgeFrame());
  }

  // Tells every window above this one whether there is a video in here.
  function videoBridgeTell(on, again) {
    if (!window.parent || window.parent === window) return;
    const now = Date.now();
    if (!again && on === videoBridge.told && (!on || now - videoBridge.toldAt < 1000)) return;
    videoBridge.told = on;
    videoBridge.toldAt = now;
    try {
      for (let w = window, n = 0; n < 12 && w.parent && w.parent !== w; n++) {
        w = w.parent;
        w.postMessage({ kitVideo: 'has', on }, '*');
      }
    } catch (_) {}
  }

  // A video in this window has loaded or started to play.
  function videoBridgeMedia(e) {
    if (!e.isTrusted) return;
    const v = e.target;
    if (!v || v.localName !== 'video') return;
    if (e.type === 'play') videoBridge.last = v;
    if (videoBridgeCounts(v)) videoBridgeTell(true);
  }
  // A real click on a silent looping video: from now on it counts as one you are watching.
  function videoBridgeTouch(e) {
    if (!e.isTrusted || fromUi(e)) return;
    for (const v of document.querySelectorAll('video[loop]')) {
      const r = v.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) videoBridge.touched.add(v);
    }
  }
  function videoBridgeLeave(e) {
    if (!e.isTrusted) return;
    if (videoBridge.told) videoBridgeTell(false);
  }

  // A tool can ask to hear about every command carried out on a video of this window, whoever asked for it:
  // fn(name, video, answer, number). Returns the function that stops it.
  function videoBridgeWatch(fn) {
    videoBridge.watchers.add(fn);
    return () => videoBridge.watchers.delete(fn);
  }

  // How far this video can be skipped to.
  function videoBridgeEnd(v) {
    if (isFinite(v.duration)) return v.duration;
    try {
      if (v.seekable && v.seekable.length) return v.seekable.end(v.seekable.length - 1);
    } catch (_) {}
    return Infinity;
  }

  async function videoBridgePip(v) {
    try {
      if (document.pictureInPictureElement === v) {
        await document.exitPictureInPicture();
        return false;
      }
      if (typeof v.requestPictureInPicture !== 'function') return null;
      await v.requestPictureInPicture();
      return true;
    } catch (_) {
      return null; // the browser said no (it wants a click inside this frame first, or the site forbids it)
    }
  }

  // Carries out one command on a video of this window. The answer is a number, true or false, the time record,
  // or null if it could not be done.
  function videoBridgeRun(v, name, arg) {
    const n = videoBridgeNumber(arg);
    if (videoBridgeCommands[name] && n === null) return null;
    let out = null;
    try {
      if (name === 'rate' || name === 'rateBy') {
        v.playbackRate = videoBridgeSpeed(name === 'rate' ? n : v.playbackRate + n);
        out = v.playbackRate;
      } else if (name === 'seekBy' || name === 'seekTo') {
        out = videoBridgeClamp(name === 'seekTo' ? n : v.currentTime + n, 0, videoBridgeEnd(v));
        v.currentTime = out;
      } else if (name === 'time') {
        out = { t: v.currentTime, d: isFinite(v.duration) ? v.duration : 0, rate: v.playbackRate, paused: v.paused };
      } else if (name === 'toggle') {
        // With no number: play if paused, pause if playing. With 1: play. With 0: pause. Answers "is it paused now".
        if (n === null ? v.paused : n === 1) {
          if (v.paused) {
            const started = v.play();
            if (started && started.catch) started.catch(() => {});
          }
          out = false;
        } else {
          if (!v.paused) v.pause();
          out = true;
        }
      } else if (name === 'pip') {
        out = videoBridgePip(v);
      }
    } catch (_) {
      out = null;
    }
    videoBridge.last = v;
    for (const fn of Array.from(videoBridge.watchers)) {
      try {
        fn(name, v, out, n);
      } catch (err) {
        console.error('[Kit] a video tool failed after a command:', err);
      }
    }
    return out;
  }

  // What may cross between windows as an answer: numbers and true/false only, in the shape the command gives.
  function videoBridgeClean(name, value) {
    if (name === 'time') {
      if (!value || typeof value !== 'object') return null;
      const t = videoBridgeNumber(value.t);
      const rate = videoBridgeNumber(value.rate);
      if (t === null || rate === null) return null;
      return { t: Math.max(0, t), d: Math.max(0, videoBridgeNumber(value.d) || 0), rate, paused: value.paused === true };
    }
    if (name === 'pip' || name === 'toggle') return typeof value === 'boolean' ? value : null;
    return videoBridgeNumber(value);
  }

  // What the tools call. Runs the command on the video in this window if there is one; else sends it to the frame
  // that reported one. Gives back a promise of the answer, or of null when nothing answered within 600ms.
  //   rate (set the speed)   rateBy (change it)   seekBy (skip, in seconds)   seekTo (jump to a second)
  //   time (gives { t, d, rate, paused })   pip (picture-in-picture)
  //   toggle (play or pause; with the number 1 it only plays, with 0 it only pauses)
  function videoBridgeCommand(name, arg) {
    if (!videoBridge.users || typeof name !== 'string' || !(name in videoBridgeCommands)) return Promise.resolve(null);
    const v = videoBridgeLocal();
    if (v) return Promise.resolve(videoBridgeRun(v, name, arg));
    const known = videoBridgeFrame();
    if (!known) return Promise.resolve(null);
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      const timer = setTimeout(() => {
        videoBridge.pending.delete(id);
        // A frame that has stopped answering is forgotten, so that the keys go back to the site.
        if (videoBridge.known === known && ++known.misses >= 2) videoBridge.known = null;
        resolve(null);
      }, 600);
      videoBridge.pending.set(id, { win: known.win, name, resolve, timer });
      try {
        known.win.postMessage({ kitVideo: 'cmd', name, arg: videoBridgeNumber(arg), id }, '*');
      } catch (_) {
        clearTimeout(timer);
        videoBridge.pending.delete(id);
        resolve(null);
      }
    });
  }

  // A message has arrived. Anything that is not exactly one of the three shapes above is left alone.
  function videoBridgeHear(e) {
    if (!e.isTrusted) return; // a real message, not an event a script dressed up as one
    const d = e.data;
    const from = e.source;
    if (!d || typeof d !== 'object' || !from || from === window) return;
    const kind = d.kitVideo;
    if (kind === 'has') {
      // only from a frame below this window
      if (typeof d.on !== 'boolean' || !videoBridgeBelow(from)) return;
      if (d.on) videoBridge.known = { win: from, misses: 0 };
      else if (videoBridge.known && videoBridge.known.win === from) videoBridge.known = null;
      return;
    }
    if (kind === 'ans') {
      // only the answer this window is waiting for, from the frame it asked
      const p = typeof d.id === 'string' ? videoBridge.pending.get(d.id) : null;
      if (!p || p.win !== from) return;
      videoBridge.pending.delete(d.id);
      clearTimeout(p.timer);
      if (videoBridge.known && videoBridge.known.win === from) videoBridge.known.misses = 0;
      p.resolve(videoBridgeClean(p.name, d.value));
      return;
    }
    if (kind === 'cmd') {
      // only from a window above this one, and only a command from the list
      if (typeof d.id !== 'string' || !videoBridgeIdShape.test(d.id) || typeof d.name !== 'string' || !(d.name in videoBridgeCommands) || !videoBridgeAbove(from)) return;
      const name = d.name;
      const id = d.id;
      const arg = videoBridgeNumber(d.arg);
      if (videoBridgeCommands[name] && arg === null) return;
      if (!videoBridgeLocal() && !videoBridgeFrame()) videoBridgeTell(false, true); // the video has gone: say so
      Promise.resolve(videoBridgeCommand(name, arg)).then((value) => {
        try {
          from.postMessage({ kitVideo: 'ans', id, value: videoBridgeClean(name, value) }, '*');
        } catch (_) {}
      });
    }
  }
