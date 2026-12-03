  /* ══════════════════════════════════════════════════════════════════════
     CORE 1. Basics and saved settings
     ══════════════════════════════════════════════════════════════════════ */
  const IS_TOP = window.top === window.self;
  const HOST = (location.hostname || 'local-file').replace(/^www\./, '');
  // Kit's version, shown in the menu, at the top of Claude's manual and in requests to Claude Code. It is read from
  // Tampermonkey (GM_info), so it always matches what Tampermonkey shows; build.js fills in the header's number as
  // a fallback for a script manager without GM_info.
  const KIT_VERSION = (() => {
    try {
      const v = typeof GM_info === 'object' && GM_info && GM_info.script ? GM_info.script.version : null;
      if (typeof v === 'string' && /^[0-9][0-9A-Za-z.+-]{0,30}$/.test(v)) return v;
    } catch (_) {}
    return '@KIT_VERSION@';
  })();
  const IS_MAC = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
  // The version of Kit that is installed (since 1.21.0): what Tampermonkey says, else the one build.js wrote in.
  // Older name used by the Update notice; same value.
  function kitVersion() { return KIT_VERSION; }
  // "Finished" lines in a Kit header (since 1.40.0). A Claude Code session that finishes a request sent from the
  // Claude chat adds a line to the metadata header, for example
  //   // @kit-done k7f3a k02bz 2026-12-03T14:32Z 310
  // (the request IDs it finished, the finish time in UTC, and optionally the lines of Kit it changed).
  // This reads them as plain data and nothing else: only whole lines of that exact shape, only inside the
  // metadata block, and what comes back is rebuilt from the IDs and the digits. Returns { id: { t, n } }.
  function kitDoneRead(text) {
    const s = String(text || '').slice(0, 16384);
    const end = s.indexOf('// ==/UserScript==');
    const head = end >= 0 ? s.slice(0, end) : s;
    const re = /^\/\/ @kit-done((?:[ \t]+k[0-9a-z]{4})+)[ \t]+(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?Z(?:[ \t]+(\d{1,6}))?[ \t]*\r?$/gm;
    const out = {};
    let m;
    let count = 0;
    while ((m = re.exec(head)) && count < 200) {
      const t = Date.UTC(Number(m[2]), Number(m[3]) - 1, Number(m[4]), Number(m[5]), Number(m[6]));
      if (!(t > 0)) continue;
      const n = m[7] !== undefined ? Number(m[7]) : -1;
      for (const id of m[1].trim().split(/[ \t]+/)) {
        count++;
        out[id] = { t, n };
      }
    }
    return out;
  }
  // This Kit's own finished lines: Tampermonkey hands the installed script's metadata block to it.
  function kitDoneHere() {
    try {
      const meta = typeof GM_info === 'object' && GM_info ? GM_info.scriptMetaStr : '';
      return typeof meta === 'string' ? kitDoneRead(meta) : {};
    } catch (_) {
      return {};
    }
  }
  // The menu's shortcuts as Kit comes: Alt+Shift+K and Ctrl+Shift+K. The person can set one of their own in the
  // menu's settings (since 1.25.0); menuKeys() gives the ones that work right now.
  const MENU_KEYS = [
    { code: 'KeyK', alt: true, shift: true },
    { code: 'KeyK', ctrl: true, shift: true },
  ];
  const SETTINGS_KEY = 'kit:settings';

  // Saved values are read and written with Kit's own copies of the built-ins (see CORE 0), because the API key is one of them.
  const readJson = (key, fallback) => {
    try {
      const raw = GM_getValue(key, '');
      if (raw === '' || raw === null || raw === undefined) return fallback;
      return typeof raw === 'string' ? safeApply(safeParse, undefined, [raw]) : raw;
    } catch (_) {
      return fallback;
    }
  };
  const writeJson = (key, value) => GM_setValue(key, safeApply(safeStringify, undefined, [value]));

  // Shape: { v: 1, pausedSites: [host], tools: { [toolId]: { on, opts: {}, keys: {}, sitesOn: [host], sitesOff: [host] } } }
  function loadSettings() {
    const s = readJson(SETTINGS_KEY, null);
    if (s && typeof s === 'object' && s.tools && typeof s.tools === 'object') {
      if (!Array.isArray(s.pausedSites)) s.pausedSites = [];
      return s;
    }
    return { v: 1, pausedSites: [], tools: {} };
  }
  let settings = loadSettings();

  function changeSettings(edit) {
    settings = loadSettings();
    edit(settings);
    writeJson(SETTINGS_KEY, settings);
    syncTools();
    renderMenu();
    paintColours();
    syncGmMenu();
  }
  const toolSlot = (st, id) => (Object.prototype.hasOwnProperty.call(st.tools, id) && st.tools[id] ? st.tools[id] : (st.tools[id] = {}));
  const without = (list, item) => (Array.isArray(list) ? list.filter((x) => x !== item) : []);
  const withItem = (list, item) => without(list, item).concat(item);

  /* ---- the menu's own settings (since 1.25.0), kept in kit:settings as settings.menu ----
     How the menu looks (theme, text size, width, accent colour, spacing), how it behaves (where it opens, whether
     a click outside closes it, whether tools' parts start open, the order of the tools) and its shortcut. A value
     that is missing or not one Kit knows counts as the default. */
  const MENU_CHOICES = {
    theme: [['dark', 'Dark'], ['light', 'Light'], ['auto', 'Follow the computer']],
    size: [['s', 'Small'], ['m', 'Normal'], ['l', 'Large'], ['xl', 'Larger']],
    width: [['s', 'Narrow'], ['m', 'Normal'], ['l', 'Wide'], ['xl', 'Wider']],
    accent: [['teal', 'Teal'], ['blue', 'Blue'], ['violet', 'Violet'], ['pink', 'Pink'], ['orange', 'Orange'], ['green', 'Green']],
    density: [['compact', 'Compact'], ['normal', 'Normal'], ['roomy', 'Roomy']],
    place: [['last', 'Where it was last'], ['right', 'Top right'], ['left', 'Top left'], ['center', 'Top centre']],
    sections: [['closed', 'Closed'], ['open', 'Open']],
    sort: [['used', 'Most used'], ['custom', 'Your order'], ['az', 'A to Z']],
    view: [['list', 'List'], ['grid', 'Grid'], ['gallery', 'Gallery']],
  };
  const MENU_DEFAULTS = { theme: 'dark', size: 'm', width: 'm', accent: 'teal', density: 'normal', place: 'last', sections: 'closed', sort: 'used', view: 'list' };
  // Colours of your own (since 1.26.0): settings.menu.colors = { bg, fg, acc, line }, each "#rrggbb". A part left out
  // keeps the theme's colour. settings.menu.colorsAll false keeps them to the menu (else the chat, Video notes and the
  // Hide and edit bar take them too).
  const COLOUR_PARTS = [['bg', 'Background'], ['fg', 'Text'], ['acc', 'Accent (buttons and switches)'], ['line', 'Borders and dividers']];
  // "#abc", "abc", "#AABBCC" or "aabbcc" -> "#aabbcc"; anything else -> null.
  function hexColour(v) {
    const s = String(v === undefined || v === null ? '' : v).trim().toLowerCase().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/.test(s)) return '#' + s.split('').map((c) => c + c).join('');
    return /^[0-9a-f]{6}$/.test(s) ? '#' + s : null;
  }
  function cleanColours(v) {
    const out = {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    for (const p of COLOUR_PARTS) {
      const c = Object.prototype.hasOwnProperty.call(v, p[0]) && typeof v[p[0]] === 'string' ? hexColour(v[p[0]]) : null;
      if (c) out[p[0]] = c;
    }
    return out;
  }
  // A shortcut Kit can use for its menu: a real key with Alt, Ctrl or Cmd (a single key would be text on every site).
  const okMenuCombo = (c) => !!c && typeof c === 'object' && typeof c.code === 'string' && /^[A-Za-z0-9]{1,24}$/.test(c.code) && !/^(Shift|Control|Alt|Meta)/.test(c.code) && !!(c.alt || c.ctrl || c.meta);
  function menuPref(id) {
    const m = settings.menu && typeof settings.menu === 'object' ? settings.menu : {};
    const v = Object.prototype.hasOwnProperty.call(m, id) ? m[id] : undefined;
    if (id === 'outside') return v === true;
    if (id === 'colors') return cleanColours(v);
    if (id === 'colorsAll') return v !== false;
    if (id === 'counts') return v !== false; // the small use count on each tool (since 1.43.0)
    if (id === 'order') return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    if (id === 'keys') return Array.isArray(v) && v.length === 1 && okMenuCombo(v[0]) ? [{ code: v[0].code, alt: !!v[0].alt, shift: !!v[0].shift, ctrl: !!v[0].ctrl, meta: !!v[0].meta }] : null;
    return (MENU_CHOICES[id] || []).some((c) => c[0] === v) ? v : MENU_DEFAULTS[id];
  }
  function setMenuPref(id, v) {
    changeSettings((st) => {
      const m = st.menu && typeof st.menu === 'object' && !Array.isArray(st.menu) ? st.menu : (st.menu = {});
      if (v === undefined) delete m[id];
      else m[id] = v;
    });
  }
  // The shortcuts that open and close the menu right now.
  const menuKeys = () => menuPref('keys') || MENU_KEYS;

  // A tool's name as the person sees it (since 1.25.0): the name they gave it in its settings, else its own.
  const NAME_MAX = 60;
  const cleanName = (v) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  function toolName(def) {
    const s = settings.tools[def.id];
    const n = s && typeof s.label === 'string' ? cleanName(s.label) : '';
    return n || def.name;
  }

  /* ---- how often each tool is used (since 1.43.0): the menu's "Most used" order, its counts and "Suggested here" ----
     Kept in a saved value of its own, kit:uses, apart from the settings, so that counting a use redraws nothing and
     wakes no other tab. A use is: one of the tool's shortcuts, one of its buttons, opening its part of the menu, or
     running one of its commands from the Command palette (the person's own tools too). Several uses of one tool
     within 2 seconds count once (a key held down, a quick run of presses).
     Shape: { v: 1, t: { [toolId]: { n: uses in all, s: score, at: last use (ms), h: { [site]: [uses, score, at] } } } }
     The score is the uses with each one fading to half its weight every 30 days, so recent use counts most and old
     habits fade. Only the 25 sites with the highest scores are kept for each tool. */
  const USES_KEY = 'kit:uses';
  const USE_HALF = 30 * 864e5;
  const USE_SITES = 25;
  const useNum = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : 0);
  const useFade = (score, at, now) => useNum(score) * Math.pow(0.5, Math.max(0, now - useNum(at)) / USE_HALF);
  const useOwn = (o, k) => (o && typeof o === 'object' && !Array.isArray(o) && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  const useLast = new Map();
  function loadUses() {
    const u = readJson(USES_KEY, null);
    return u && typeof u === 'object' && u.t && typeof u.t === 'object' && !Array.isArray(u.t) ? u : { v: 1, t: {} };
  }
  // Counts one use of a tool (by its id: "clean-links", or "user-…" for one of the person's own).
  function kitUse(id) {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,40}$/.test(id)) return;
    const now = Date.now();
    if (now - (useLast.get(id) || 0) < 2000) return;
    useLast.set(id, now);
    let site = IS_TOP ? HOST : topHost() || HOST;
    if (site === '__proto__') site = '';
    try {
      const u = loadUses();
      let t = useOwn(u.t, id);
      if (!t || typeof t !== 'object' || Array.isArray(t)) t = u.t[id] = {};
      t.n = Math.floor(useNum(t.n)) + 1;
      t.s = useFade(t.s, t.at, now) + 1;
      t.at = now;
      if (site) {
        const h = t.h && typeof t.h === 'object' && !Array.isArray(t.h) ? t.h : (t.h = {});
        const was = useOwn(h, site);
        const old = Array.isArray(was) ? was : [];
        h[site] = [Math.floor(useNum(old[0])) + 1, useFade(old[1], old[2], now) + 1, now];
        const sites = Object.keys(h);
        if (sites.length > USE_SITES) {
          const score = (k) => (Array.isArray(h[k]) ? useFade(h[k][1], h[k][2], now) : 0);
          sites.sort((a, b) => score(b) - score(a));
          for (const k of sites.slice(USE_SITES)) delete h[k];
        }
      }
      writeJson(USES_KEY, u);
    } catch (_) {}
  }
  // While the menu is open it sorts and counts from what was saved when it opened, so a tool does not jump away
  // from under the pointer after one of its buttons is pressed. (Reset its count, or Reset all counts, refresh it.)
  const usesSeen = () => (!ui.menuOpen ? loadUses() : ui.usesShot || (ui.usesShot = loadUses()));
  // A tool's uses: { n: in all, score: faded, here: [uses, score] on the site of this window }.
  function useInfo(id) {
    const now = Date.now();
    const t = useOwn(usesSeen().t, id);
    if (!t || typeof t !== 'object') return { n: 0, score: 0, here: [0, 0] };
    const h = useOwn(t.h, HOST);
    return { n: Math.floor(useNum(t.n)), score: useFade(t.s, t.at, now), here: Array.isArray(h) ? [Math.floor(useNum(h[0])), useFade(h[1], h[2], now)] : [0, 0] };
  }
  // Forgets the uses of one tool (or of every tool, with no id). A message offers Undo.
  function resetUses(def) {
    const before = loadUses();
    const after = copyJson(before) || { v: 1, t: {} };
    if (def) delete after.t[def.id];
    else after.t = {};
    const put = (u) => {
      writeJson(USES_KEY, u);
      ui.usesShot = u;
      renderMenu();
      if (def) menuScrollTo(def.id);
    };
    put(after);
    toast(def ? 'The count of ' + toolName(def) + ' is back to 0.' : 'Every tool\'s count is back to 0.', [{ label: 'Undo', run: () => put(before) }]);
  }

  /* ---- where a tool sits in the menu (since 1.43.0): pinned to the top, or in the background section ----
     Tools that mostly work by themselves start in a small section at the bottom of the menu, "Working in the
     background", which starts closed and remembers whether it was open (kit:menu-bg). Each tool's Settings box can
     move it there or back to the main list (settings.tools[id].bg, saved only when it differs from where the tool
     starts) and pin it to the top of its list (settings.tools[id].pin). */
  const BG_TOOLS = ['clean-links', 'copy-unlock', 'form-saver', 'resume', 'site-timer', 'stay-put', 'updates', 'video-keys'];
  const BG_KEY = 'kit:menu-bg';
  // Where a tool starts: the built-in ones above, and a tool of the person's own named "Move windows".
  const bgDefault = (def) => (def.user ? /^move windows$/i.test(String(def.name || '').trim()) : BG_TOOLS.includes(def.id));
  function inBackground(def) {
    const s = settings.tools[def.id];
    return s && typeof s.bg === 'boolean' ? s.bg : bgDefault(def);
  }
  const isPinned = (def) => !!(settings.tools[def.id] && settings.tools[def.id].pin === true);
  // Is the background section open: as the person left it, or for now because a tool in it was asked for.
  const bgShown = () => !!ui.bgPeek || readJson(BG_KEY, false) === true;
  function setToolPlace(def, what, v) {
    if (what === 'bg' && v) ui.bgPeek = true; // the section opens, so the tool stays in view
    changeSettings((st) => {
      const t = toolSlot(st, def.id);
      if (what === 'pin') {
        if (v) t.pin = true;
        else delete t.pin;
      } else if (!!v === bgDefault(def)) delete t.bg;
      else t.bg = !!v;
    });
    menuScrollTo(def.id);
  }

  /* ══════════════════════════════════════════════════════════════════════
     CORE 2. The tool registry: every tool registers itself with Kit.tool({...})
     ══════════════════════════════════════════════════════════════════════ */
  const tools = []; // tool definitions, in the order they registered
  const running = new Map(); // tool id -> { def, ctx, dispose: [], keys: Map }
  // Tools the person made with the chat (CORE 7) may declare shortcuts, options and buttons too (since 1.5.0). The
  // chat's part of the core fills this in: `defs()` lists them as tool definitions (ids start with "user-"), `bags`
  // holds the ones running on this page, in the same shape as `running`, and `changed(id)` is told when one of their
  // options changes (they run in the page's own world, so they are told instead of being restarted).
  const userTools = { defs: () => [], bags: new Map(), changed: () => {} };
  const allTools = () => tools.concat(userTools.defs());

  const Kit = {
    // A tool may put a few functions here for other tools to call, under its own id (Kit.api.vanish = {...}),
    // and must take them away again when it stops.
    api: {},
    tool(def) {
      if (!def || typeof def.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(def.id) || typeof def.start !== 'function') throw new Error('Kit.tool: bad definition');
      if (tools.some((t) => t.id === def.id)) throw new Error('Kit.tool: duplicate id ' + def.id);
      tools.push(def);
    },
  };

  const kitPausedHere = () => settings.pausedSites.includes(HOST);
  const hostIn = (list, host) => (list || []).some((d) => (host || HOST) === d || (host || HOST).endsWith('.' + d));

  // on: switched on at all.  here: allowed on this site.  active: should be running in this frame right now.
  // A frame can also ask what holds for the window at the top: toolState(def, thatSite, true).
  function toolState(def, host, asTop) {
    const at = host || HOST;
    const s = settings.tools[def.id] || {};
    const on = s.on === undefined ? def.defaultOn !== false : !!s.on;
    const off = (s.sitesOff || []).includes(at);
    const here = def.siteMode === 'optin' ? !off && ((s.sitesOn || []).includes(at) || hostIn(def.defaultSites, at)) : !off;
    return { on, here, active: on && here && !settings.pausedSites.includes(at) && (!!asTop || IS_TOP || !!def.frames) };
  }

  function startTool(def) {
    const bag = { def, dispose: [], keys: new Map() };
    bag.ctx = makeCtx(def, bag);
    running.set(def.id, bag);
    try {
      const stop = def.start(bag.ctx);
      if (typeof stop === 'function') bag.dispose.push(stop);
    } catch (err) {
      console.error('[Kit] ' + def.id + ' could not start:', err);
    }
  }
  function stopTool(id) {
    const bag = running.get(id);
    if (!bag) return;
    running.delete(id);
    for (const d of bag.dispose.reverse()) {
      try {
        d();
      } catch (_) {}
    }
  }
  function syncTools() {
    for (const def of tools) {
      const want = toolState(def).active;
      if (want && !running.has(def.id)) startTool(def);
      else if (!want && running.has(def.id)) stopTool(def.id);
    }
  }
  function restartTool(id) {
    if (String(id).indexOf('user-') === 0) return userTools.changed(id);
    stopTool(id);
    syncTools();
  }

  function comboFor(def, key) {
    const s = settings.tools[def.id];
    if (s && s.keys && Object.prototype.hasOwnProperty.call(s.keys, key.id)) return s.keys[key.id]; // null means "no shortcut"
    return key.combo || null;
  }

  // Every way a shortcut can be pressed right now, the one to show first. Usually that is the one combination
  // comboFor gives. On a Mac, Option+Shift+letter types a symbol wherever Kit cannot catch it, while
  // Control+Shift+letter never types anything. So on a Mac a shortcut that is still as it was made, and is written
  // Alt+Shift+key, also answers to Control+Shift+key, and that is the form shown first. A shortcut you set yourself
  // is exactly what you pressed. (Not on Windows or Linux: Control+Shift+letter belongs to the browser there.)
  function combosFor(def, key) {
    const c = comboFor(def, key);
    if (!c) return [];
    const s = settings.tools[def.id];
    const own = !!(s && s.keys && Object.prototype.hasOwnProperty.call(s.keys, key.id));
    if (IS_MAC && !own && c.alt && c.shift && !c.ctrl && !c.meta) return [{ code: c.code, ctrl: true, shift: true }, c];
    return [c];
  }
  // The menu's own shortcuts, the one to show first.
  const menuShown = () => (menuPref('keys') ? menuKeys() : IS_MAC ? [MENU_KEYS[1], MENU_KEYS[0]] : MENU_KEYS);
  const combosLabel = (list) => list.map((c) => comboLabel(c)).join(' or ');

  // Everything a tool is handed. Whatever it sets up through here is undone automatically when the tool is switched off.
  function makeCtx(def, bag) {
    const dataKey = 'kit:data:' + def.id;
    const ctx = {
      id: def.id,
      isTop: IS_TOP,
      host: HOST,
      mac: IS_MAC,
      opt(optId) {
        const s = settings.tools[def.id];
        const v = s && s.opts ? s.opts[optId] : undefined;
        if (v !== undefined) return v;
        const o = (def.options || []).find((x) => x.id === optId);
        return o ? o.default : undefined;
      },
      setOpt(optId, value) {
        changeSettings((st) => {
          const t = toolSlot(st, def.id);
          (t.opts || (t.opts = {}))[optId] = value;
        });
      },
      data: {
        get(fallback) {
          return readJson(dataKey, fallback);
        },
        set(value) {
          writeJson(dataKey, value);
        },
        // Reads the latest saved value first, so two tabs do not overwrite each other's changes.
        update(fn, fallback) {
          const cur = readJson(dataKey, fallback);
          const next = fn(cur);
          const out = next === undefined ? cur : next;
          writeJson(dataKey, out);
          return out;
        },
      },
      onData(fn) {
        if (typeof GM_addValueChangeListener !== 'function') return;
        const lid = GM_addValueChangeListener(dataKey, (name, oldValue, newValue, remote) => {
          if (remote) fn();
        });
        bag.dispose.push(() => {
          try {
            GM_removeValueChangeListener(lid);
          } catch (_) {}
        });
      },
      // A listener that is taken away again when the tool stops. An event that a script made up (event.isTrusted is
      // false) is not passed on, so a page cannot press a tool's buttons for it; { untrusted: true } in the options
      // asks for those too (for a page's own made-up events, such as a single-page app's "page changed").
      on(target, type, handler, options) {
        let opts = options;
        let fn = (e) => (e && e.isTrusted === false ? undefined : handler(e));
        if (options && typeof options === 'object' && 'untrusted' in options) {
          if (options.untrusted) fn = handler;
          opts = Object.assign({}, options);
          delete opts.untrusted;
        }
        target.addEventListener(type, fn, opts);
        bag.dispose.push(() => target.removeEventListener(type, fn, opts));
      },
      onKey(keyId, handler) {
        // A panel of this tool that is minimized comes back on the tool's shortcut, instead of the key's usual job.
        bag.keys.set(keyId, (e) => (miniKey(def.id, keyId) ? undefined : handler(e)));
      },
      keyLabel(keyId) {
        const k = (def.keys || []).find((x) => x.id === keyId);
        return k ? combosLabel(combosFor(def, k)) : '';
      },
      // Runs fn once the key of this key press has come up again (at once, if Kit did not take the key, or if
      // there is no event). For moving the cursor into a frame after Enter or a shortcut: see onceUp in CORE 5.
      afterKey(event, fn) {
        afterKey(event, () => {
          if (running.get(def.id) === bag) fn();
        });
      },
      // For a tool that runs inside frames too but keeps its interface in the top window: called in a frame, this
      // hands one of the tool's own shortcuts up to the same tool in the top window, where that shortcut's handler
      // is then called. It travels the way every hand-up does (see "shortcuts pressed where the top window cannot
      // hear them" in CORE 5): through a saved value, never a message. Only for a shortcut the tool declared with
      // handUp: true. Does nothing in the top window.
      handUp(keyId) {
        if (IS_TOP || !(def.keys || []).some((k) => k.id === keyId && k.handUp === true && !k.menu)) return false;
        writeJson(RELAY_KEY, { at: Date.now(), n: Math.random().toString(36).slice(2), tool: def.id, key: keyId, own: true });
        return true;
      },
      every(ms, fn) {
        const t = setInterval(fn, ms);
        bag.dispose.push(() => clearInterval(t));
        return t;
      },
      after(ms, fn) {
        const t = setTimeout(fn, ms);
        bag.dispose.push(() => clearTimeout(t));
        return t;
      },
      observe(target, options, fn) {
        const mo = new MutationObserver(fn);
        mo.observe(target, options);
        bag.dispose.push(() => mo.disconnect());
        return mo;
      },
      cleanup(fn) {
        bag.dispose.push(fn);
      },
      onEsc(fn) {
        const off = pushEsc(fn, def.id);
        bag.dispose.push(off);
        return off;
      },
      // A mode of the tool's own (hide mode, say). While it is held the tool is asked first about every real key
      // press, mouse move and click (see "modes" in CORE 5). Returns a function that lets go of it again.
      modal(m) {
        const entry = { bag, key: m && m.key, pointer: m && m.pointer, move: m && m.move };
        modes.push(entry);
        const off = () => {
          const i = modes.indexOf(entry);
          if (i >= 0) modes.splice(i, 1);
        };
        bag.dispose.push(off);
        return off;
      },
      // The menu: open it with this tool's part (or another tool's) expanded and in view, close it, ask about it.
      openMenu(toolId) {
        openMenu(typeof toolId === 'string' ? toolId : def.id);
      },
      closeMenu() {
        closeMenu();
      },
      menuOpen: () => ui.menuOpen,
      sectionOpen: () => ui.menuOpen && ui.open.has(def.id),
      onMenu(fn) {
        menuWatch.add(fn);
        bag.dispose.push(() => menuWatch.delete(fn));
      },
      // An entry in the Tampermonkey toolbar menu. It is taken away when the tool stops, or by calling what this returns.
      menuCommand(label, fn) {
        if (!IS_TOP || typeof GM_registerMenuCommand !== 'function') return () => {};
        let id = GM_registerMenuCommand(String(label), () => {
          try {
            fn();
          } catch (err) {
            console.error('[Kit] ' + def.id + ' menu command failed:', err);
          }
        });
        const off = () => {
          if (id === null) return;
          try {
            if (typeof GM_unregisterMenuCommand === 'function') GM_unregisterMenuCommand(id);
          } catch (_) {}
          id = null;
        };
        bag.dispose.push(off);
        return off;
      },
      // Is this tool switched off for a site?  siteOff('example.com')   Switch it:  siteOff('example.com', true)
      siteOff(host, off) {
        const h2 = String(host || HOST);
        if (off === undefined) return ((settings.tools[def.id] || {}).sitesOff || []).includes(h2);
        changeSettings((st) => {
          const t = toolSlot(st, def.id);
          t.sitesOff = off ? withItem(t.sitesOff, h2) : without(t.sitesOff, h2);
        });
        return !!off;
      },
      whenBody(fn) {
        if (document.body) return fn();
        const mo = new MutationObserver(() => {
          if (!document.body) return;
          mo.disconnect();
          if (running.get(def.id) === bag) fn();
        });
        mo.observe(document.documentElement || document, { childList: true, subtree: true });
        bag.dispose.push(() => mo.disconnect());
      },
      whenLoaded(fn) {
        if (document.readyState !== 'loading') return fn();
        const h2 = () => {
          if (running.get(def.id) === bag) fn();
        };
        document.addEventListener('DOMContentLoaded', h2, { once: true });
        bag.dispose.push(() => document.removeEventListener('DOMContentLoaded', h2));
      },
      css(text) {
        return pageCss(def.id, text, bag);
      },
      ui: {
        h,
        icon,
        I,
        // A container inside Kit's sealed-off corner of the page, for this tool's floating pieces.
        layer() {
          ensureUi();
          let el = ui.layers.get(def.id);
          if (!el) {
            el = h('div', { class: 'layer', 'data-tool': def.id });
            ui.root.append(el);
            ui.layers.set(def.id, el);
            bag.dispose.push(() => {
              el.remove();
              ui.layers.delete(def.id);
            });
          }
          return el;
        },
        css(text) {
          uiCss(def.id, text);
        },
        // Opens the browser's own chooser for a color box (or a date or file box) of the tool's. It is asked for
        // directly, never by a made-up click. The key that closes the chooser (Enter or Esc) goes down inside the
        // chooser and comes up after it has gone, so that one key-up is kept from the site (see `owed` in CORE 5).
        // Returns false if the browser would not open it.
        pick(box) {
          try {
            box.showPicker();
          } catch (_) {
            return false;
          }
          for (const code of ['Enter', 'NumpadEnter', 'Escape']) owed.set(code, Infinity);
          return true;
        },
        // Makes one of the tool's floating pieces a window the user can move and resize (see uiWindow in CORE 4).
        // Its place is saved under the tool's id (or o.id), and it is let go of when the tool stops.
        // It also gets a "–" button in its title bar (see uiMini in CORE 4), unless o.minimize is false;
        // o.minimize may be { el, bar, name }: the part that is hidden, where the button goes, the widget's name.
        window(el, o) {
          o = o || {};
          const win = uiWindow(el, Object.assign({ id: def.id }, o));
          bag.dispose.push(() => win.off());
          if (o.minimize !== false) {
            const mo = o.minimize && typeof o.minimize === 'object' ? o.minimize : {};
            const mini = uiMini(mo.el || el, { id: 'win:' + String(o.id || def.id), owner: def.id, name: mo.name || (() => toolName(def)), bar: mo.bar || o.handle || el });
            bag.dispose.push(() => mini.off());
            Object.assign(win, { minimize: mini.min, restore: mini.restore, minimized: mini.is });
          }
          return win;
        },
        // A "–" button for a floating piece that is not a window (a pill, the command palette): see uiMini in CORE 4.
        // o: { bar (where the button goes), end, name, id }. Returns { min(), restore(), is(), off() }.
        minimize(el, o) {
          o = o || {};
          const mini = uiMini(el, { id: 'pc:' + def.id + ':' + String(o.id || 'panel'), owner: def.id, name: o.name || (() => toolName(def)), bar: o.bar || el, end: !!o.end });
          bag.dispose.push(() => mini.off());
          return mini;
        },
        // Room kept free along the bottom edge (for a bar of the tool's own): messages and the chat move up by this much.
        lift(px) {
          setLift(def.id, px);
          if (!bag.lifts) {
            bag.lifts = true;
            bag.dispose.push(() => setLift(def.id, 0));
          }
        },
      },
      toast,
      copy,
      openTab,
      notify,
      download,
      saveFile,
      beep,
      pickElement,
      selectorFor: uniqueSelector,
      cleanUrl,
      isTyping,
      fromUi,
      refreshMenu: renderMenu,
      fmtDate,
    };
    return ctx;
  }

  /* ══════════════════════════════════════════════════════════════════════
     CORE 3. Page stylesheet (for tools that need to restyle the page itself)
     ══════════════════════════════════════════════════════════════════════ */
  const sheet = { el: null, adopted: null, blocked: false, parts: new Map(), n: 0, css: '' };

  function pageCss(id, text, bag) {
    const key = id + ':' + ++sheet.n;
    sheet.parts.set(key, text || '');
    flushCss();
    const handle = {
      set(t) {
        sheet.parts.set(key, t || '');
        flushCss();
      },
      remove() {
        sheet.parts.delete(key);
        flushCss();
      },
    };
    bag.dispose.push(handle.remove);
    return handle;
  }

  function flushCss() {
    sheet.css = Array.from(sheet.parts.values()).join('\n');
    const root = document.documentElement;
    if (!root) return;
    if (!sheet.blocked) {
      if (!sheet.el) {
        if (!sheet.css) return;
        sheet.el = document.createElement('style');
        sheet.el.setAttribute('data-kit', '');
      }
      if (sheet.el.textContent !== sheet.css) sheet.el.textContent = sheet.css;
      if (!sheet.el.isConnected) root.appendChild(sheet.el);
      if (sheet.el.sheet) return;
      // The site forbids inline <style> tags; switch to a stylesheet object, which such rules do not cover.
      sheet.blocked = true;
      sheet.el.remove();
    }
    try {
      if (!sheet.adopted) sheet.adopted = new CSSStyleSheet();
      sheet.adopted.replaceSync(sheet.css);
      if (!document.adoptedStyleSheets.includes(sheet.adopted)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet.adopted];
    } catch (_) {}
  }

  // Once the page has its own styles in place, move ours to the very end so it has the last word.
  function settleCss() {
    const root = document.documentElement;
    if (root && sheet.el && !sheet.blocked && sheet.css && root.lastElementChild !== sheet.el) root.appendChild(sheet.el);
  }

  function guard() {
    const root = document.documentElement;
    if (!root) return;
    if (!sheet.blocked && sheet.el && !sheet.el.isConnected && sheet.css) root.appendChild(sheet.el);
    if (sheet.adopted && !document.adoptedStyleSheets.includes(sheet.adopted)) {
      try {
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet.adopted];
      } catch (_) {}
    }
    if (ui.host && !ui.host.isConnected) root.appendChild(ui.host);
  }

  /* ══════════════════════════════════════════════════════════════════════
     CORE 4. Kit's own interface: a sealed-off corner of the page (a closed "shadow root") holding
     the menu, the small messages, and each tool's floating pieces. Built with createElement only.
     The page's own scripts cannot look inside it, and it acts on real clicks and key presses only.
     ══════════════════════════════════════════════════════════════════════ */
  const ui = { host: null, shadow: null, root: null, toasts: null, layers: new Map(), css: null, extra: new Map(), menuOpen: false, open: new Set(), capture: null, pass: null, lifts: new Map(), drawing: false, colourDraft: null, colourWarn: null, usesShot: null, bgPeek: false };

  const I = {
    x: 'M6 6l12 12M18 6L6 18',
    chev: 'M9 6l6 6-6 6',
    check: 'M5 12l5 5L20 7',
    plus: 'M12 5v14M5 12h14',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
    copy: 'M9 9h10v10H9zM5 15V5h10',
    save: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
    play: 'M7 5l12 7-12 7z',
    pause: 'M8 5v14M16 5v14',
    link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
    clock: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z',
    pencil: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
    file: 'M7 3h7l5 5v13H7zM14 3v5h5',
    note: 'M5 4h14v12l-5 5H5zM14 21v-5h5',
    send: 'M4 12l16-8-6 16-3-7z',
    gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
    search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
    grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
    up: 'M6 15l6-6 6 6',
    down: 'M6 9l6 6 6-6',
    back: 'M15 6l-6 6 6 6',
    minus: 'M6 12h12',
    pin: 'M9 4h6M10 4v5l-3 4h10l-3-4V4M12 13v7',
  };

  const BASE_CSS = [
    ':host{all:initial}',
    '*,*::before,*::after{box-sizing:border-box}',
    '[hidden]{display:none!important}',
    '.root{--fg:#f3f5f6;--mute:#9da7ad;--bg:rgba(20,23,26,.96);--raise:rgba(255,255,255,.07);--raise2:rgba(255,255,255,.14);--line:rgba(255,255,255,.12);--acc:#4fd1c5;--acc-ink:#04211e;--warn:#ffb454;--bad:#ff6b6b;--focus:#8ab4ff;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font:500 13px/1.4 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:var(--fg);color-scheme:dark;-webkit-font-smoothing:antialiased;text-align:left;letter-spacing:normal;text-transform:none}',
    'button,input,select,textarea{font:inherit;color:inherit;margin:0}',
    'button{cursor:pointer;border:0;background:none;padding:0}',
    ':focus-visible{outline:2px solid var(--focus);outline-offset:1px}',
    'kbd{font:600 10.5px/1 var(--mono);padding:3px 5px;border-radius:5px;background:rgba(255,255,255,.1);border:1px solid var(--line);color:var(--mute);white-space:nowrap}',
    'svg{flex:none}',
    '.layer{position:fixed;inset:0;pointer-events:none}',
    '.layer>*{pointer-events:auto}',
    /* windows you can move and resize: the title bar, the edges, and what Kit measures the screen with */
    '[data-kit-handle]{cursor:move;-webkit-user-select:none;user-select:none;touch-action:none}',
    '.kit-rz{position:absolute;z-index:4;pointer-events:auto;touch-action:none}',
    '.kit-rz.n,.kit-rz.s{left:12px;right:12px;height:5px;cursor:ns-resize}',
    '.kit-rz.e,.kit-rz.w{top:12px;bottom:12px;width:5px;cursor:ew-resize}',
    '.kit-rz.n{top:0}', '.kit-rz.s{bottom:0}', '.kit-rz.e{right:0}', '.kit-rz.w{left:0}',
    '.kit-rz.ne,.kit-rz.nw,.kit-rz.se,.kit-rz.sw{width:12px;height:12px}',
    '.kit-rz.ne{top:0;right:0;cursor:nesw-resize}', '.kit-rz.sw{bottom:0;left:0;cursor:nesw-resize}',
    '.kit-rz.nw{top:0;left:0;cursor:nwse-resize}', '.kit-rz.se{bottom:0;right:0;cursor:nwse-resize}',
    /* text you can select and copy (the chat's messages): see "Text you can select" in CORE 4 */
    '[data-kit-text],[data-kit-text] *{-webkit-user-select:text;user-select:text;cursor:text}',
    '[data-kit-text] button,[data-kit-text] button *{-webkit-user-select:none;user-select:none;cursor:pointer}',
    '.root.dragging,.root.dragging *{-webkit-user-select:none!important;user-select:none!important}',
    '.view{position:fixed;inset:0;visibility:hidden;pointer-events:none}',
    /* minimized panels: hidden where they are, with a widget each in the top-left corner (see uiMini in CORE 4) */
    '[data-kit-min]{display:none!important}',
    '.kit-minb{width:24px;height:24px}',
    /* Kit zoom (since 1.41.0; since 1.44.0 what is inside each window, never the window): see "Kit zoom" in CORE 4 */
    '.root{--kz:1;--kzv:1}',
    '[data-kz]>:not(.kit-rz):not([data-kz-bar]){zoom:var(--kzv);--kz:var(--kzv)}',
    '[data-kz] [data-kz]>:not(.kit-rz):not([data-kz-bar]){zoom:1}',
    '[data-kz]>* [data-kz-bar]{zoom:calc(1 / var(--kzv));--kz:1}',
    '.kit-zoom{display:inline-flex;align-items:center;flex:none;gap:0;margin:0 2px}',
    '.root:not(.kz-on) .kit-zoom{display:none}',
    '.kit-zoom .ib{width:22px;height:22px}',
    '.kit-zoom .ib:disabled{opacity:.35;cursor:default;background:none}',
    '.kz-pct{all:unset;box-sizing:border-box;display:inline-block;min-width:40px;height:22px;padding:0 4px;border-radius:7px;font-family:inherit;font-weight:600;font-size:11.5px;line-height:22px;text-align:center;font-variant-numeric:tabular-nums;color:var(--mute);cursor:pointer}',
    '.kz-pct:hover{background:var(--raise2);color:var(--fg)}',
    '.kz-pct:focus-visible{outline:2px solid var(--focus);outline-offset:1px}',
    '.kz-pct.off{color:var(--acc)}',
    '.minis{position:fixed;top:12px;left:12px;z-index:7;display:flex;flex-flow:column wrap;align-items:flex-start;align-content:flex-start;gap:6px;max-height:calc(100vh - 24px);pointer-events:none}',
    '.mini{pointer-events:auto;display:flex;align-items:center;gap:8px;max-width:260px;padding:5px 5px 5px 12px;border-radius:11px;color:var(--fg);animation:rise .18s ease-out}',
    '.mini-name{flex:1;min-width:0;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.mini-back{padding:4px 9px;font-size:12px}',
    '.minis.lt{--fg:#1c2226;--mute:#5b666e;--bg:rgba(250,251,252,.97);--raise:rgba(0,0,0,.045);--raise2:rgba(0,0,0,.09);--line:rgba(0,0,0,.13);--focus:#2463c9;color-scheme:light}',
    '.minis.lt .mini{box-shadow:0 8px 26px rgba(0,0,0,.18),0 2px 6px rgba(0,0,0,.08)}',
    '.mini-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--acc);box-shadow:0 0 0 3px rgba(79,209,197,.25)}',
    /* shared pieces any tool may use */
    '.card{background:var(--bg);border:1px solid var(--line);border-radius:14px;box-shadow:0 14px 44px rgba(0,0,0,.5),0 2px 8px rgba(0,0,0,.3);-webkit-backdrop-filter:blur(16px) saturate(1.4);backdrop-filter:blur(16px) saturate(1.4)}',
    '.b{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:6px 10px;border-radius:9px;background:var(--raise);white-space:nowrap;transition:background .12s}',
    '.b:hover{background:var(--raise2)}',
    '.b.acc{background:var(--acc);color:var(--acc-ink);font-weight:700}',
    '.b.acc:hover{filter:brightness(1.08)}',
    '.b.on{background:var(--raise2);box-shadow:inset 0 0 0 1.5px var(--acc)}',
    '.b.bad:hover{background:rgba(255,107,107,.28)}',
    '.ib{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:8px;color:var(--mute);flex:none}',
    '.ib:hover{background:var(--raise2);color:var(--fg)}',
    '.in{min-width:0;width:100%;padding:7px 9px;border-radius:9px;border:1px solid var(--line);background:rgba(0,0,0,.35);font-size:12.5px;outline:none}',
    '.in:focus{border-color:var(--focus)}',
    '.in.bad{border-color:var(--bad)}',
    '.mute{color:var(--mute)}',
    '.mono{font-family:var(--mono)}',
    '.sw{flex:none;display:inline-flex;align-items:center}',
    '.track{width:30px;height:17px;border-radius:999px;background:rgba(255,255,255,.22);position:relative;transition:background .15s}',
    '.knob{position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:#fff;transition:transform .15s}',
    '.sw[aria-checked=true] .track{background:var(--acc)}',
    '.sw[aria-checked=true] .knob{transform:translateX(13px)}',
    /* small messages */
    '.toasts{position:fixed;left:16px;bottom:calc(16px + var(--lift,0px));z-index:3;display:flex;flex-direction:column;align-items:flex-start;gap:6px;max-width:min(520px,calc(100vw - 32px));pointer-events:none}',
    '.toast{pointer-events:auto;display:flex;align-items:center;gap:10px;padding:9px 14px;border-radius:12px;background:var(--bg);border:1px solid var(--line);box-shadow:0 8px 30px rgba(0,0,0,.4);animation:rise .18s ease-out}',
    '.toast.act{padding:7px 7px 7px 14px}',
    '.toast button{padding:4px 11px;border-radius:999px;background:var(--raise2);font-weight:600;white-space:nowrap}',
    '.toast button:hover{background:rgba(255,255,255,.24)}',
    '@keyframes rise{from{opacity:0;transform:translateY(6px)}}',
    /* element picker */
    '.pickbox{position:fixed;display:none;pointer-events:none;border-radius:3px;outline:2px solid var(--acc);outline-offset:-1px;background:rgba(79,209,197,.18)}',
    '.picktag{position:fixed;left:50%;top:14px;transform:translateX(-50%);padding:8px 14px;border-radius:999px;background:var(--bg);border:1px solid var(--line);box-shadow:0 8px 30px rgba(0,0,0,.4);white-space:nowrap}',
    /* the menu */
    '.menu{position:fixed;top:16px;right:16px;z-index:2;width:min(var(--mw,420px),calc(100vw - 24px));max-height:calc(100vh - 32px);display:flex;flex-direction:column;overflow:hidden;pointer-events:auto;animation:rise .18s ease-out}',
    '.mh{display:flex;align-items:center;gap:8px;padding:11px 9px 10px 12px;border-bottom:1px solid var(--line)}',
    '.brand{display:flex;align-items:center;gap:8px;font-weight:700;white-space:nowrap}',
    '.dot{width:9px;height:9px;border-radius:50%;background:var(--acc);box-shadow:0 0 0 3px rgba(79,209,197,.25)}',
    '.site{flex:1;min-width:0;color:var(--mute);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.mb{padding:10px;display:flex;flex-direction:column;gap:6px;overflow:auto;overscroll-behavior:contain}',
    '.kitver{padding:10px 4px 2px;text-align:center;font-size:11.5px;color:var(--mute)}',
    '.siterow{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;background:var(--raise);font-size:12.5px}',
    '.tool{border-radius:11px;background:var(--raise);border:1px solid transparent}',
    '.tool.off .tname{color:var(--mute)}',
    '.thead{display:flex;align-items:center;gap:10px;padding:9px 6px 9px 10px}',
    '.tmain{flex:1;min-width:0;text-align:left;display:flex;flex-direction:column;gap:1px}',
    '.tname{font-weight:650}',
    /* use counts, "Suggested here" and the background section (since 1.43.0) */
    '.tuses{display:inline-flex;align-items:center;gap:2px;margin-left:7px;font-size:10.5px;font-weight:600;color:var(--mute);opacity:.75;white-space:nowrap;vertical-align:1px}',
    '.suggest{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:2px 2px 4px}',
    '.suggest-h{font-size:10.5px;font-weight:750;letter-spacing:.06em;text-transform:uppercase;color:var(--mute);margin-right:2px}',
    '.b.sugg{padding:4px 10px;font-size:12px;border-radius:999px}',
    '.bgsec{margin-top:6px;border-top:1px solid var(--line);padding-top:6px;display:flex;flex-direction:column;gap:6px}',
    '.bghead{display:flex;align-items:center;gap:6px;width:100%;padding:4px 4px;text-align:left;font-size:12px;font-weight:650;color:var(--mute);border-radius:8px}',
    '.bghead:hover{color:var(--fg);background:var(--raise)}',
    '.bghead .ib{width:20px;height:20px}',
    '.bgsec.open .bghead .chev{transform:rotate(90deg)}',
    '.bgnote{padding:0 4px}',
    '.tblurb{font-size:12px;color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.tool.open .tblurb{white-space:normal}',
    '.chev{transition:transform .15s}',
    '.tool.open .chev{transform:rotate(90deg)}',
    '.tbody{padding:2px 10px 11px 10px;display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--line);margin-top:0;padding-top:10px}',
    '.line{display:flex;align-items:center;gap:8px;font-size:12.5px;min-height:26px}',
    '.line .grow{flex:1;min-width:0}',
    '.keychip{font:600 11px/1 var(--mono);padding:5px 8px;border-radius:7px;background:rgba(0,0,0,.35);border:1px solid var(--line);color:var(--fg);white-space:nowrap}',
    '.keychip:hover{border-color:var(--acc)}',
    '.keychip.cap{border-color:var(--acc);color:var(--acc)}',
    '.keychip.none{color:var(--mute)}',
    '.num{width:76px}',
    /* a text option's box takes a share of its row, so the option's name beside it stays readable */
    '.line.opt>.in:not(.num){width:auto;flex:0 1 210px}',
    '.pickr{padding:4px 5px;border-radius:7px;border:1px solid var(--line);background:rgba(0,0,0,.3);font-size:12px;max-width:190px;cursor:pointer}',
    '.acts{display:flex;flex-wrap:wrap;gap:6px}',
    '.note{font-size:12px;color:var(--mute);line-height:1.5}',
    '.tag{font-size:10.5px;font-weight:700;padding:2px 6px;border-radius:999px;background:rgba(255,255,255,.12);color:var(--mute);white-space:nowrap}',
    /* the menu's search bar, Settings boxes and settings page (since 1.25.0) */
    '.menu>.mh{zoom:var(--mz,1)}',
    '.menu[data-kz]>.msearch,.menu[data-kz]>.mb{zoom:calc(var(--mz,1) * var(--kzv))}',
    '.menu.at-left:not([data-placed]){left:16px;right:auto}',
    '.menu.at-center:not([data-placed]){right:auto;left:calc(50% - min(var(--mw,420px),100vw - 24px) / 2)}',
    '.mgear.on{color:var(--acc);background:var(--raise2)}',
    '.msearch{display:flex;align-items:center;gap:6px;padding:8px 10px 0 12px;color:var(--mute)}',
    '.msearch-in{flex:1;padding:6px 9px}',
    '.msearch-x{width:24px;height:24px}',
    '.thits{font-size:11.5px;color:var(--acc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.mfind-set{justify-content:flex-start}',
    '.tset{display:flex;flex-direction:column;gap:8px;padding:8px 10px 10px;border-radius:10px;border:1px solid var(--line);background:rgba(0,0,0,.12)}',
    '.tset-h{font-size:10.5px;font-weight:750;letter-spacing:.06em;text-transform:uppercase;color:var(--mute)}',
    '.tset-foot{display:flex;justify-content:flex-end;gap:6px}',
    '.b.small{padding:4px 8px;font-size:11.5px}',
    '.phead{display:flex;align-items:center;gap:10px}',
    '.ptitle{font-weight:700}',
    '.pcard{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:11px;background:var(--raise)}',
    '.pline{display:flex;flex-direction:column;gap:5px;font-size:12.5px}',
    '.seg{display:flex;flex-wrap:wrap;gap:4px}',
    '.seg .b{padding:5px 9px;font-size:12px}',
    '.swatches{display:flex;gap:8px}',
    '.swatch{width:24px;height:24px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(0,0,0,.25)}',
    '.swatch.on{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--fg)}',
    '.olist{display:flex;flex-direction:column;gap:3px}',
    '.orow{display:flex;align-items:center;gap:6px;padding:3px 4px 3px 6px;border-radius:8px;background:var(--raise);font-size:12.5px}',
    '.orow.drag{background:var(--raise2);box-shadow:inset 0 0 0 1.5px var(--acc)}',
    '.orow .grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.orow .ib{width:24px;height:24px}',
    '.orow .ib:disabled{opacity:.3;cursor:default}',
    '.ohandle{display:inline-grid;place-items:center;width:22px;height:24px;color:var(--mute);cursor:grab;touch-action:none}',
    '.kgroup{display:flex;align-items:center;gap:8px;margin-top:6px;font-size:11.5px;font-weight:700;color:var(--mute)}',
    '.clash{font-size:11.5px;color:var(--warn);line-height:1.4}',
    '.clash.big{padding:7px 9px;border-radius:9px;background:rgba(255,180,84,.12);font-size:12px}',
    /* the tool views (since 1.26.0): grid tiles and gallery cards; an open tool takes the whole width */
    '.tgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:6px}',
    '.tgrid[data-view=gallery]{grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:8px}',
    '.tgrid>.tool.open{grid-column:1/-1}',
    '.tgrid>.tool:not(.open):hover{border-color:var(--line)}',
    '.tgrid>.tool:not(.open) .thead{flex-direction:column;align-items:flex-start;gap:8px;height:100%;padding:10px}',
    '.tgrid>.tool:not(.open) .tmain{order:-1;flex:1;width:100%;justify-content:flex-start}',
    '.tgrid>.tool:not(.open) .chev{display:none}',
    '.tgrid>.tool:not(.open) .tname{line-height:1.3;overflow-wrap:anywhere}',
    '.tgrid>.tool:not(.open) .tname .tag{display:table;margin:4px 0 0!important}',
    '.tgrid[data-view=grid]>.tool:not(.open) .tblurb{display:none}',
    '.tgrid[data-view=gallery]>.tool:not(.open) .thead{padding:13px 13px 12px;gap:10px;min-height:120px}',
    '.tgrid[data-view=gallery]>.tool:not(.open) .tname{font-size:14px}',
    '.tgrid[data-view=gallery]>.tool:not(.open) .tblurb{white-space:normal;line-height:1.4;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}',
    /* colours of your own (since 1.26.0) */
    '.cpick{flex:none;width:34px;height:26px;padding:0;border:1px solid var(--line);border-radius:7px;background:none;cursor:pointer}',
    '.cpick::-webkit-color-swatch-wrapper{padding:2px}',
    '.cpick::-webkit-color-swatch{border:none;border-radius:5px}',
    '.cline .ccode{flex:none;width:86px}',
    '.cline .ib:disabled{opacity:.3;cursor:default}',
    '.cprev{display:flex;align-items:center;gap:10px;padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--bg)}',
    '.cprev-t{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}',
    '.cprev .b{pointer-events:none}',
    /* compact and roomy spacing */
    '.menu.dense .mb{gap:3px;padding:6px}',
    '.menu.dense .thead{padding:5px 6px 5px 8px}',
    '.menu.dense .tbody,.menu.dense .tset{gap:5px}',
    '.menu.roomy .mb{gap:10px;padding:14px}',
    '.menu.roomy .thead{padding:13px 8px 13px 13px}',
    '.menu.roomy .tbody,.menu.roomy .tset{gap:11px}',
    /* the light theme */
    '.menu.lt{--fg:#1c2226;--mute:#5b666e;--bg:rgba(250,251,252,.97);--raise:rgba(0,0,0,.045);--raise2:rgba(0,0,0,.09);--line:rgba(0,0,0,.13);--focus:#2463c9;--warn:#a35c00;--bad:#c62828;color:var(--fg);color-scheme:light;box-shadow:0 14px 44px rgba(0,0,0,.2),0 2px 8px rgba(0,0,0,.1)}',
    '.menu.lt .in,.menu.lt .keychip,.menu.lt .pickr{background:#fff}',
    '.menu.lt .track{background:rgba(0,0,0,.22)}',
    '.menu.lt kbd,.menu.lt .tag{background:rgba(0,0,0,.06)}',
    '.menu.lt .tset{background:rgba(255,255,255,.6)}',
    '.menu.lt .dot{box-shadow:0 0 0 3px rgba(0,0,0,.08)}',
    '@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}',
  ].join('\n');

  // Every kind of event that means "the user did something". Kit acts on these only when they are real.
  const UI_INPUT = ['click', 'dblclick', 'auxclick', 'contextmenu', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'change', 'paste', 'cut', 'drop', 'submit'];
  // Typing, pasting and copying in one of Kit's boxes is stopped at the window, before the site can hear it (see
  // BOOT), so it never arrives at the box as an event. What a box wants done on these is remembered here instead,
  // and the core calls it directly: h('input', { oninput: fn }) works as usual, and the site hears nothing.
  // ("textInput" is an old event Chrome still sends for every bit of text typed or inserted, with that text in it.)
  const UI_TYPING = ['beforeinput', 'input', 'textInput', 'paste', 'cut', 'copy', 'compositionstart', 'compositionupdate', 'compositionend'];
  const typingHeard = new WeakMap(); // box -> { event type: [what to do] }
  // Kept from the site in the same way, with nothing for a box to do: text dragged out of one of Kit's boxes or
  // dropped onto one (both events carry that text), and the old events that say "about to copy, cut or paste".
  // ("selectstart" is how a site says no to selecting text: it hears that a selection is starting and cancels it.)
  const UI_QUIET = ['dragstart', 'drop', 'beforecopy', 'beforecut', 'beforepaste', 'selectstart'];
  const onUiQuiet = (e) => {
    if (!fromUi(e)) return;
    evStopNow(e);
    if (e.type === 'drop' && e.isTrusted) uiDropped(e);
  };
  // A real drop (files dragged from the computer, since 1.28.0) never reaches Kit's elements as an event, as above.
  // The core hands it to the nearest element under the pointer that asked for drops (el._drop = fn). When fn says it
  // took the drop (returns true), the browser is kept from acting on it (opening a dropped file in the tab); text
  // dropped into a box is left to the browser as before.
  function uiDropped(e) {
    for (let el = uiAt(e); el; el = el.parentNode) {
      if (typeof el._drop !== 'function') continue;
      let took = false;
      try {
        took = el._drop(e) === true;
      } catch (err) {
        console.error('[Kit] a drop could not be taken:', err);
      }
      if (took) evPrevent(e);
      return;
    }
  }
  function onUiTyping(e) {
    // Not Kit's, unless it is a copy of text selected in Kit's interface (the browser may say it happened on the page).
    if (!fromUi(e) && !(e.type === 'copy' && uiSelText())) return;
    // Kept from the site whether or not the browser calls it real: Chrome marks the end of text put together with an
    // input method (compositionend, which carries that text) as not real. Only real ones are acted on below.
    evStopNow(e);
    if (!e.isTrusted) return;
    const t = uiTyping(e);
    if (!t) return;
    if (e.type === 'input' && typeof t._input === 'function') t._input(e);
    const heard = typingHeard.get(t);
    for (const fn of (heard && heard[e.type]) || []) {
      try {
        fn(e);
      } catch (err) {
        console.error('[Kit] a box could not take what was typed:', err);
      }
    }
  }

  /* ---- Text you can select (since 1.22.0) ----
     Some sites (Google Docs, for one) listen at the very top of the page for presses of the mouse, right-clicks
     and Ctrl+C, and say no to them, so that their own editor gets its way. Seen from the page, all of Kit's
     interface is one element, so Kit's text and boxes were caught by that too: nothing in the chat could be
     selected, copied or pasted. Kit hears these events first (its listeners are put in place before the site's,
     see BOOT) and, when they land on text you can select or in one of Kit's boxes, stops them there, without
     saying no itself: the site never hears them and the browser simply selects, copies, pastes or shows its menu.
     Text you can select is marked data-kit-text (the chat's messages); buttons inside it are not text. */
  const UI_CONTROL = 'button,a,select,option,label,[role=button],[role=switch],[data-kit-handle],.kit-rz';
  // The element of Kit's that the mouse is over (seen from the page, every event in here is on <kit-ui> itself).
  function uiAt(e) {
    if (!ui.shadow || typeof ui.shadow.elementFromPoint !== 'function' || !(e.clientX || e.clientY)) return null;
    try {
      return ui.shadow.elementFromPoint(e.clientX, e.clientY);
    } catch (_) {
      return null;
    }
  }
  // Is this press of the mouse on text you can select, or in one of Kit's boxes?
  function uiTextAt(e) {
    const el = uiAt(e);
    if (!el || el.nodeType !== 1) return false;
    if (/^(INPUT|TEXTAREA)$/.test(el.tagName) || el.isContentEditable) return true;
    return !!el.closest('[data-kit-text]') && !el.closest(UI_CONTROL);
  }
  // The text selected inside Kit's interface right now ('' if none, or if the selection is on the page).
  function uiSelText() {
    if (!ui.shadow) return '';
    try {
      const s = typeof ui.shadow.getSelection === 'function' ? ui.shadow.getSelection() : document.getSelection();
      if (!s || s.isCollapsed || !s.anchorNode || !ui.shadow.contains(s.anchorNode)) return '';
      return String(s);
    } catch (_) {
      return '';
    }
  }
  // A press of the mouse or a right-click on Kit's text or in one of its boxes: the site does not hear it.
  function onUiSelect(e) {
    if (!e.isTrusted || !fromUi(e)) return;
    if (uiTextAt(e) || (e.type === 'contextmenu' && !(e.clientX || e.clientY) && uiActive())) evStopNow(e);
  }
  // Ctrl+C (Cmd+C on a Mac) while text in Kit's interface is selected: the site does not hear it, so it cannot
  // stop the browser from copying. (In Kit's boxes this is already so: see onKeyDown.) Returns true if it was.
  function uiCopyKey(e) {
    if (e.code !== 'KeyC' || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || uiTyping(e) || !uiSelText()) return false;
    evStopNow(e);
    held.add(e.code); // and its key-up too
    return true;
  }

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const k of Object.keys(props)) {
        const v = props[k];
        if (v === null || v === undefined) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') {
          // A click or key press that a script made up (event.isTrusted is false) is never passed on to the handler.
          const type = k.slice(2);
          if (UI_TYPING.includes(type)) {
            const heard = typingHeard.get(el) || {};
            (heard[type] || (heard[type] = [])).push(v);
            typingHeard.set(el, heard);
          } else el.addEventListener(type, UI_INPUT.includes(type) ? (e) => (e.isTrusted ? v(e) : undefined) : v);
        }
        else if (k in el) el[k] = v;
        else if (v !== false) el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const kid of kids.flat(3)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
    return el;
  }

  function icon(d, size) {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg');
    const set = { viewBox: '0 0 24 24', width: size || 15, height: size || 15, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
    for (const k of Object.keys(set)) s.setAttribute(k, set[k]);
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    s.append(p);
    return s;
  }

  function setSheets() {
    if (!ui.shadow) return;
    // Lengths measured by the browser window (100vh, 40vw) are made bigger or smaller by Kit zoom like every other
    // length inside a zoomed window, so each is divided by the zoom again: 100vh stays the window's full height.
    const text = (BASE_CSS + '\n' + Array.from(ui.extra.values()).join('\n')).replace(/(^|[^\w.-])(\d*\.?\d+)(vh|vw|vmin|vmax)(?![\w-])/g, '$1calc($2$3 / var(--kz,1))');
    try {
      if (!ui.css) {
        ui.css = new CSSStyleSheet();
        ui.shadow.adoptedStyleSheets = [ui.css];
      }
      ui.css.replaceSync(text);
    } catch (_) {
      if (!ui.cssEl) {
        ui.cssEl = document.createElement('style');
        ui.shadow.prepend(ui.cssEl);
      }
      ui.cssEl.textContent = text;
    }
  }
  // Extra styles for one tool's pieces. Prefix class names with the tool id to stay out of each other's way.
  function uiCss(id, text) {
    if (ui.extra.get(id) === text) return;
    ui.extra.set(id, text);
    setSheets();
  }

  function ensureUi() {
    if (ui.host) {
      if (!ui.host.isConnected && document.documentElement) document.documentElement.appendChild(ui.host);
      return;
    }
    const host = document.createElement('kit-ui');
    host.style.cssText = 'all:initial!important;position:fixed!important;top:0!important;left:0!important;width:0!important;height:0!important;z-index:2147483646!important;display:block!important;visibility:visible!important;opacity:1!important;filter:none!important;transform:none!important;pointer-events:none!important;';
    // "closed" means the page's own scripts cannot look inside (host.shadowRoot is empty for them), and Kit keeps the only way in to itself.
    ui.shadow = safeApply(safeAttachShadow, host, [{ mode: 'closed' }]);
    ui.toasts = h('div', { class: 'toasts', 'data-kz': '' }); // Kit zoom sizes messages too
    ui.pickbox = h('div', { class: 'pickbox' });
    ui.picktag = h('div', { class: 'picktag', hidden: true });
    ui.view = h('div', { class: 'view' });
    ui.root = h('div', { class: 'root' }, ui.view, ui.pickbox, ui.picktag, ui.toasts);
    if (ui.lifts.size) ui.root.style.setProperty('--lift', Math.max(0, ...ui.lifts.values()) + 'px');
    ui.shadow.append(ui.root);
    setSheets();
    paintColours();
    // Real input only. A click, key press or bit of typing that a script made up is stopped here, on its way in,
    // before any button or box of Kit's hears it. The one exception is the single click Kit itself makes to save
    // a file (see saveFile in CORE 6): that very event, and no other, is let through.
    for (const t of UI_INPUT) {
      ui.shadow.addEventListener(
        t,
        (e) => {
          if (e.isTrusted || (ui.pass !== null && e === ui.pass)) return;
          evStopNow(e);
          evPrevent(e);
        },
        true
      );
    }
    // Keep our own clicks and typing from reaching the site, and leave the site's focus where it was.
    for (const t of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'wheel', 'contextmenu', 'input', 'change']) ui.shadow.addEventListener(t, evStop);
    ui.shadow.addEventListener('mousedown', (e) => {
      const t = e.target;
      if (!/^(INPUT|TEXTAREA|SELECT|OPTION)$/.test((t && t.tagName) || '') && !(t && t.isContentEditable) && !(t && t.closest && t.closest('[data-kit-text]') && !t.closest(UI_CONTROL))) evPrevent(e);
    });
    // Choosing from one of Kit's lists with the keyboard ends with Enter (see `owed` in CORE 5). The same goes for
    // the browser's color chooser, opened from a color box of Kit's.
    ui.shadow.addEventListener('change', (e) => {
      const t = e.target;
      if (e.isTrusted && t && (t.tagName === 'SELECT' || (t.tagName === 'INPUT' && t.type === 'color'))) for (const code of ['Enter', 'NumpadEnter']) owed.set(code, Date.now());
    });
    document.documentElement.appendChild(host);
    ui.host = host;
  }

  /* ---- small messages ---- */
  // toast('Saved')   or   toast('Removed', [{ label: 'Undo', run: fn }])   Returns { close }.
  function toast(text, actions) {
    ensureUi();
    const list = (Array.isArray(actions) ? actions : [actions]).filter(Boolean);
    const t = h(
      'div',
      { class: 'toast' + (list.length ? ' act' : ''), role: 'status' },
      h('span', { text: String(text) }),
      list.map((a) =>
        h('button', {
          type: 'button',
          text: a.label,
          onclick: () => {
            t.remove();
            a.run();
          },
        })
      )
    );
    ui.toasts.append(t);
    while (ui.toasts.childElementCount > 3) ui.toasts.firstElementChild.remove();
    const timer = setTimeout(() => t.remove(), list.length > 1 ? 9000 : list.length ? 7000 : 3000); // two buttons take longer to read
    return {
      close() {
        clearTimeout(timer);
        t.remove();
      },
    };
  }

  /* ---- the menu (top window only) ---- */
  const KEY_SIGNS = { Equal: '=', Minus: '-' }; // keys shown by the sign on them rather than their name
  const comboLabel = (c) => (IS_MAC ? (c.ctrl ? '⌃' : '') + (c.alt ? '⌥' : '') + (c.shift ? '⇧' : '') + (c.meta ? '⌘' : '') : (c.ctrl ? 'Ctrl+' : '') + (c.alt ? 'Alt+' : '') + (c.shift ? 'Shift+' : '') + (c.meta ? 'Win+' : '')) + (KEY_SIGNS[c.code] || String(c.code).replace(/^Key|^Digit/, '').replace(/^Arrow/, ''));

  function switchEl(checked, title, onchange) {
    const b = h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': String(!!checked), title, onclick: () => onchange(b.getAttribute('aria-checked') !== 'true') }, h('span', { class: 'track' }, h('span', { class: 'knob' })));
    return b;
  }

  // Room a tool keeps free along the bottom edge for a bar of its own. Messages (and the chat) sit above it.
  function setLift(id, px) {
    if (px > 0) ui.lifts.set(id, Math.round(px));
    else ui.lifts.delete(id);
    if (ui.root) ui.root.style.setProperty('--lift', Math.max(0, ...ui.lifts.values()) + 'px');
  }

  /* ---- windows you can move and resize (the menu, the chat, and tools' panels) ----
     Press on a window's title bar and drag to move it; drag any edge or corner to resize it; double-click the
     title bar to put it back. Esc during a drag puts it back where the drag started. Where each window was put is
     saved in "kit:layout" as { <window id>: { ax, ay, x, y, w, h } }: ax and ay name the corner it is measured from
     (the one nearest the window's middle: left or right, top or bottom; the bar's T key also uses "center"), x and
     y are the distances from that corner, w and h the size (null: the window's usual size, its height then follows
     what is in it). A window nobody has placed has no entry and sits where its stylesheet puts it. A saved place
     that does not fit the browser window is shown moved in and shrunk to fit, without changing what is saved.
     Only real presses and moves of the mouse count, like everything else in Kit's interface. */
  const LAYOUT_KEY = 'kit:layout';
  const wins = new Map(); // window id -> { id, el, handle, resize, min, changed }
  let winLayout = null; // what is saved, read once and then kept up to date
  let winDrag = null; // the move or resize going on right now
  let winHeard = false;
  const NO_DRAG = 'button,a,input,textarea,select,option,label,[contenteditable],[role=button],[role=switch]';
  const WIN_PROPS = ['left', 'top', 'right', 'bottom', 'width', 'height', 'max-width', 'max-height', 'transform'];
  const winClamp = (n, lo, hi) => Math.max(lo, Math.min(n, Math.max(lo, hi)));
  const winNum = (n) => typeof n === 'number' && isFinite(n);
  const winSize = (n) => n === null || (winNum(n) && n > 0);
  const winOk = (p) => !!p && typeof p === 'object' && ['left', 'right', 'center'].includes(p.ax) && ['top', 'bottom'].includes(p.ay) && winNum(p.x) && winNum(p.y) && winSize(p.w) && winSize(p.h);
  function winRead() {
    const l = readJson(LAYOUT_KEY, {});
    winLayout = l && typeof l === 'object' && !Array.isArray(l) ? l : {};
    return winLayout;
  }
  const winPlace = (id) => {
    const p = (winLayout || winRead())[id];
    return winOk(p) && safeApply(safeHasOwn, winLayout, [id]) ? p : null;
  };
  // The part of the screen that Kit's windows can use (without the page's scroll bars).
  function winView() {
    ensureUi();
    return { w: ui.view.clientWidth || window.innerWidth, h: ui.view.clientHeight || window.innerHeight };
  }
  const winSet = (s, prop, value) => {
    if (s.getPropertyValue(prop) !== value) {
      if (value === '') s.removeProperty(prop);
      else s.setProperty(prop, value);
    }
  };
  // Kit zoom: since 1.44.0 only what is inside a window is drawn bigger or smaller, never the window itself, so a
  // window's own lengths (left, width...) are screen pixels and `z` is 1. A piece inside a zoomed part would count
  // its lengths in its own pixels, each `z` screen pixels wide: a place on screen is divided by z before it is set,
  // and its own sizes (offsetWidth) are multiplied by z to know how much of the screen they take.
  const KZ_STEPS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200]; // Kit zoom's steps, the browser's own, in percent
  const kz = { pct: 100, change: null, groups: new Set() }; // Kit zoom right now (see "Kit zoom" further down)
  const winZ = (el) => (el.parentElement && el.parentElement.closest('[data-kz]') ? kz.pct / 100 : 1);
  const winPx = (n, z) => Math.round((n / z) * 100) / 100 + 'px';
  // Puts one window where it is saved (fitted to the screen), or back where its stylesheet puts it.
  function winApply(w) {
    const el = w.el;
    const s = el.style;
    const p = winPlace(w.id);
    if (!p) {
      for (const prop of WIN_PROPS) winSet(s, prop, '');
      el.removeAttribute('data-placed');
      winKzPin(w);
      return;
    }
    el.setAttribute('data-placed', '');
    const v = winView();
    const z = winZ(el);
    const tall = w.resize === 'both' && p.h !== null; // a height of its own; otherwise it follows what is in it
    winSet(s, 'right', 'auto');
    winSet(s, 'transform', 'none');
    winSet(s, 'width', p.w !== null ? Math.round(Math.min(p.w, v.w / z)) + 'px' : '');
    winSet(s, 'max-width', p.w !== null ? 'none' : '');
    winSet(s, 'height', tall ? Math.round(Math.min(p.h, v.h / z)) + 'px' : '');
    if (!el.isConnected || !el.getClientRects().length) return; // hidden: placed when it is shown
    const rw = el.offsetWidth * z;
    const left = p.ax === 'left' ? p.x : p.ax === 'right' ? v.w - p.x - rw : (v.w - rw) / 2 + p.x;
    winSet(s, 'left', winPx(winClamp(left, 0, v.w - rw), z));
    if (tall) {
      w.kzH = false; // a height of its own: Kit zoom has nothing to keep
      winSet(s, 'max-height', 'none');
      const rh = el.offsetHeight * z;
      winSet(s, 'top', winPx(winClamp(p.ay === 'top' ? p.y : v.h - p.y - rh, 0, v.h - rh), z));
      winSet(s, 'bottom', 'auto');
      return;
    }
    // Following its content: measured from the saved edge, and never taller than the room left on screen.
    const y = Math.round(winClamp(p.y, 0, v.h - Math.min(w.min.h * z, v.h)));
    winSet(s, p.ay === 'top' ? 'top' : 'bottom', winPx(y, z));
    winSet(s, p.ay === 'top' ? 'bottom' : 'top', 'auto');
    winSet(s, 'max-height', winPx(v.h - y, z));
    winKzPin(w);
  }
  // Kit zoom (since 1.44.0) keeps a window whose height follows what is in it (the menu, the chat) at the height it
  // would have at 100%: measured with Kit zoom undone for a moment inside it, then set as its height, so more fits
  // in at a smaller size and a bigger size scrolls. At 100% (or for a bar that only resizes sideways) it follows
  // its content again. Measured again when what is inside changes (see uiWindow).
  function winKzPin(w) {
    const el = w.el;
    const s = el.style;
    if (kz.pct === 100 || w.resize !== 'both' || !el.isConnected || !el.getClientRects().length) {
      if (w.kzH && kz.pct === 100) winSet(s, 'height', '');
      if (kz.pct === 100) w.kzH = false;
      return;
    }
    s.setProperty('--kzv', '1');
    s.removeProperty('height');
    const natural = el.offsetHeight;
    s.removeProperty('--kzv');
    w.kzH = true;
    winSet(s, 'height', natural + 'px');
  }
  function winApplyAll() {
    for (const w of wins.values()) if (!winDrag || winDrag.w !== w) winApply(w);
    for (const w of wins.values()) if (w.changed) w.changed();
  }
  // Saves one window's place (null: back to where it started), here and for every other open tab.
  function winSave(id, p) {
    const all = winRead();
    if (p) all[id] = p;
    else delete all[id];
    writeJson(LAYOUT_KEY, all);
    const w = wins.get(id);
    if (w) {
      winApply(w);
      if (w.changed) w.changed();
    }
  }
  // Every window back to where it started. Works without reaching any window (from Tampermonkey's toolbar menu).
  function winResetAll() {
    miniRestoreAll(); // minimized panels come back too
    writeJson(LAYOUT_KEY, {});
    winLayout = {};
    winApplyAll();
    if (IS_TOP) toast('Kit\'s windows are back where they started.');
  }

  function winStart(w, e, edge) {
    if (!e.isTrusted || e.button !== 0 || winDrag) return;
    if (!edge) {
      const hit = e.target && e.target.closest ? e.target.closest(NO_DRAG) : null;
      if (hit && w.handle.contains(hit)) return; // a button or a box in the title bar does its own job
    }
    const r = w.el.getBoundingClientRect();
    winDrag = { w, edge, id: e.pointerId, src: e.currentTarget, sx: e.clientX, sy: e.clientY, r, moved: false };
    try {
      e.currentTarget.setPointerCapture(e.pointerId); // the moves keep coming here, even over a frame
    } catch (_) {}
  }
  function winMove(e) {
    const d = winDrag;
    if (!d || !e.isTrusted || e.pointerId !== d.id) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved) {
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return; // a click, not a drag (yet)
      d.moved = true;
      ui.root.classList.add('dragging');
    }
    const w = d.w;
    const r = d.r;
    const s = w.el.style;
    const v = winView();
    const z = winZ(w.el); // (everything below is in screen pixels until it is set: see winZ)
    const tall = w.resize === 'both' && ((w.el.style.height !== '' && !w.kzH) || /[ns]/.test(d.edge || ''));
    let left = r.left;
    let top = r.top;
    let width = r.width;
    let height = r.height;
    if (!d.edge) {
      left = winClamp(r.left + dx, 0, v.w - r.width);
      top = winClamp(r.top + dy, 0, v.h - (tall ? r.height : Math.min(r.height, w.min.h * z)));
    } else {
      const minW = Math.min(w.min.w * z, v.w);
      const minH = Math.min(w.min.h * z, v.h);
      if (d.edge.includes('e')) width = winClamp(r.width + dx, minW, v.w - r.left);
      if (d.edge.includes('w')) {
        left = winClamp(r.left + dx, 0, r.right - minW);
        width = r.right - left;
      }
      if (d.edge.includes('s')) height = winClamp(r.height + dy, minH, v.h - r.top);
      if (d.edge.includes('n')) {
        top = winClamp(r.top + dy, 0, r.bottom - minH);
        height = r.bottom - top;
      }
      if (/[ew]/.test(d.edge)) {
        winSet(s, 'width', winPx(width, z));
        winSet(s, 'max-width', 'none');
      }
      if (/[ns]/.test(d.edge)) winSet(s, 'height', winPx(height, z));
    }
    winSet(s, 'left', winPx(left, z));
    winSet(s, 'top', winPx(top, z));
    winSet(s, 'right', 'auto');
    winSet(s, 'bottom', 'auto');
    winSet(s, 'transform', 'none');
    winSet(s, 'max-height', tall ? 'none' : winPx(v.h - top, z));
  }
  // The drag is over: save where the window is now, measured from its nearest corner. cancel: put it back.
  function winEnd(e, cancel) {
    const d = winDrag;
    if (!d || (e && (!e.isTrusted || e.pointerId !== d.id))) return;
    winDrag = null;
    ui.root.classList.remove('dragging');
    try {
      d.src.releasePointerCapture(d.id);
    } catch (_) {}
    if (!d.moved) return;
    const w = d.w;
    if (cancel) return void winApply(w);
    const r = w.el.getBoundingClientRect();
    const v = winView();
    const z = winZ(w.el);
    const old = winPlace(w.id);
    const ax = r.left + r.width / 2 < v.w / 2 ? 'left' : 'right';
    const ay = r.top + r.height / 2 < v.h / 2 ? 'top' : 'bottom';
    const edge = d.edge || '';
    winSave(w.id, {
      ax,
      ay,
      x: Math.round(ax === 'left' ? r.left : v.w - r.right),
      y: Math.round(ay === 'top' ? r.top : v.h - r.bottom),
      w: /[ew]/.test(edge) ? Math.round(r.width / z) : old ? old.w : null,
      h: w.resize !== 'both' ? null : /[ns]/.test(edge) ? Math.round(r.height / z) : old ? old.h : null,
    });
  }
  // Esc during a drag puts the window back where the drag started (see onKeyDown).
  function winKey(e) {
    if (!winDrag || e.key !== 'Escape') return false;
    swallow(e);
    winEnd(null, true);
    return true;
  }

  // Makes `el` (a window with position: fixed) movable by `handle` and resizable from its edges.
  //   resize: 'both' (every edge and corner), 'x' (left and right edges; the height follows the content) or false
  //   min: { w, h } the smallest size.  changed(): called after the window's place changed.
  // Returns { apply, place(p), get(), reset(), off() }.
  function uiWindow(el, o) {
    ensureUi();
    el.setAttribute('data-kz', ''); // Kit zoom sizes what is inside it (see "Kit zoom" below)
    const w = { id: String(o.id), el, handle: o.handle || el, resize: o.resize === 'x' || o.resize === false ? o.resize : 'both', min: { w: (o.min && o.min.w) || 220, h: (o.min && o.min.h) || 120 }, changed: o.changed, parts: [] };
    wins.set(w.id, w);
    const listen = (node, edge) => {
      node.addEventListener('pointerdown', (e) => winStart(w, e, edge));
      node.addEventListener('pointermove', winMove);
      node.addEventListener('pointerup', (e) => winEnd(e, false));
      node.addEventListener('pointercancel', (e) => winEnd(e, true));
      node.addEventListener('lostpointercapture', (e) => winEnd(e, false));
    };
    w.handle.setAttribute('data-kit-handle', '');
    if (w.handle !== el) w.handle.setAttribute('data-kz-bar', ''); // the title bar stays at its normal size
    listen(w.handle, null);
    w.handle.addEventListener('dblclick', (e) => {
      if (!e.isTrusted) return;
      const hit = e.target && e.target.closest ? e.target.closest(NO_DRAG) : null;
      if (!(hit && w.handle.contains(hit))) winSave(w.id, null);
    });
    for (const edge of w.resize === 'both' ? ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] : w.resize === 'x' ? ['e', 'w'] : []) {
      const g = h('div', { class: 'kit-rz ' + edge });
      listen(g, edge);
      el.append(g);
      w.parts.push(g);
    }
    if (!winHeard) {
      winHeard = true;
      window.addEventListener('resize', winApplyAll);
      // Moved in another tab: moved here too, straight away.
      if (typeof GM_addValueChangeListener === 'function') {
        GM_addValueChangeListener(LAYOUT_KEY, (name, oldValue, newValue, remote) => {
          if (!remote) return;
          winRead();
          winApplyAll();
        });
      }
      if (typeof ResizeObserver === 'function') ui.watchWins = new ResizeObserver((list) => {
        for (const x of list) for (const one of wins.values()) if (one.el === x.target && (!winDrag || winDrag.w !== one)) winApply(one);
      });
    }
    if (ui.watchWins) ui.watchWins.observe(el); // a window that is shown (or changes size) is fitted again
    // At a Kit zoom other than 100%, a window that follows its content keeps the height it would have at 100%
    // (winKzPin), so a change inside it (a reply, a part opened) measures it again, at most once a frame.
    if (typeof MutationObserver === 'function') {
      w.kzWatch = new MutationObserver((list) => {
        if (kz.pct === 100 || w.resize !== 'both' || w.kzFrame || list.every((r) => r.target === el)) return;
        w.kzFrame = requestAnimationFrame(() => {
          w.kzFrame = 0;
          if (wins.get(w.id) === w && (!winDrag || winDrag.w !== w)) winApply(w);
        });
      });
      w.kzWatch.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class', 'open'] });
    }
    winApply(w);
    return {
      apply: () => winApply(w),
      place: (p) => winSave(w.id, winOk(p) ? p : null),
      get: () => winPlace(w.id),
      reset: () => winSave(w.id, null),
      off() {
        if (wins.get(w.id) === w) wins.delete(w.id);
        el.removeAttribute('data-kz');
        if (w.kzWatch) w.kzWatch.disconnect();
        if (w.kzH) el.style.removeProperty('height');
        if (ui.watchWins) ui.watchWins.unobserve(el);
        for (const g of w.parts) g.remove();
      },
    };
  }

  /* ---- minimizing a window or panel (since 1.32.0) ----
     Every window and panel of Kit's has a "–" button in its title bar. It hides the panel and puts a small widget
     in the top-left corner of the screen: the panel's name and one Restore button, nothing else to click. Restore
     brings the panel back exactly as it was (its place and size are not touched while it is away). The widgets
     stack down from the corner, one under the other. The panel's own shortcut also brings it back, and "Put Kit's
     windows back where they started" brings every one back. While a panel is minimized its Esc does nothing, so
     Esc goes to the site. A panel its tool closes (or a tool that stops) takes its widget with it. Nothing about
     it is saved: a page loaded again shows each panel as its tool does.
     A record without an element (`tell`) stands for a panel of one of the person's own tools, which lives in the
     page: Kit only shows its widget and tells the tool when Restore is pressed (see kit.panel in 20-assistant.js). */
  const minis = new Map(); // id -> { id, owner, el, name, bar, btn, tell, min, widget, dot }
  let miniWatch = null; // one watcher of Kit's interface, only while something is minimized
  const miniName = (m) => String((typeof m.name === 'function' ? m.name() : m.name) || 'Panel');
  // Is this panel minimized right now? (A panel its tool closed, or took away, no longer counts.)
  const miniIs = (id) => {
    const m = minis.get(id);
    return !!(m && m.min);
  };
  function miniTray() {
    ensureUi();
    if (!ui.minis || !ui.minis.isConnected) {
      ui.minis = h('div', { class: 'minis', role: 'region', 'aria-label': 'Minimized panels', 'data-kz': '' });
      ui.root.append(ui.minis);
    }
    miniLook();
    return ui.minis;
  }
  // The widgets wear the menu's colours: its light or dark look, its accent, and any colours the person chose.
  function miniLook() {
    const t = ui.minis;
    if (!t) return;
    const cv = colourVars();
    const light = cv ? cv.light : menuLight();
    const acc = MENU_ACCENT[menuPref('accent')];
    t.classList.toggle('lt', light);
    t.style.setProperty('--acc', light ? acc[2] : acc[0]);
    t.style.setProperty('--acc-ink', light ? acc[3] : acc[1]);
    setColourVars(t, cv && cv.vars);
  }
  function miniMin(m) {
    if (m.min) return;
    if (m.el && (!m.el.isConnected || m.el.hidden)) return; // nothing on screen to minimize
    m.min = true;
    const name = miniName(m);
    m.dot = h('span', { class: 'mini-dot', hidden: true, 'aria-label': 'New reply' });
    m.widget = h(
      'div',
      { class: 'mini card', 'data-mini': m.id, title: name + ' is minimized' },
      m.dot,
      h('span', { class: 'mini-name', text: name }),
      h('button', { class: 'b mini-back', type: 'button', title: 'Bring back ' + name, 'aria-label': 'Restore ' + name, onclick: () => miniRestore(m, true) }, icon(I.up, 13), 'Restore')
    );
    miniTray().append(m.widget);
    if (m.el) {
      if (m.el.contains(ui.shadow.activeElement)) ui.shadow.activeElement.blur();
      m.el.setAttribute('data-kit-min', '');
      if (!miniWatch) {
        // A panel its tool hides or takes away while it is minimized: its widget goes too.
        miniWatch = new MutationObserver(miniSweep);
        miniWatch.observe(ui.root, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
      }
    }
  }
  // Brings a minimized panel back. `asked`: by its Restore button or its shortcut (a panel of the person's own
  // tool is then told to show itself again).
  function miniRestore(m, asked) {
    if (!m.min) return false;
    m.min = false;
    if (m.widget) m.widget.remove();
    m.widget = m.dot = null;
    if (m.el) {
      m.el.removeAttribute('data-kit-min');
      for (const w of wins.values()) if (w.el === m.el || w.el.contains(m.el)) winApply(w); // its place, fitted to the screen as it is now
    }
    if (asked && m.tell) m.tell();
    if (miniWatch && !Array.from(minis.values()).some((x) => x.min && x.el)) {
      miniWatch.disconnect();
      miniWatch = null;
    }
    return true;
  }
  function miniSweep() {
    for (const m of Array.from(minis.values())) if (m.min && m.el && (!m.el.isConnected || m.el.hidden)) miniRestore(m, false);
  }
  // Brings back a panel by its id (a tool or the core opening it again). True if it was minimized.
  const miniShow = (id) => {
    const m = minis.get(id);
    return !!m && miniRestore(m, true);
  };
  // A shortcut of `owner` was pressed: its minimized panels come back instead of the key doing its usual job.
  // A key that works only while the menu is open is left alone, and so is a key declared with `restore: false`
  // (Kit zoom's: its keys change Kit's size, and minimized panels stay tucked away meanwhile).
  function miniKey(owner, keyId) {
    if (keyId) {
      const def = allTools().find((d) => d.id === owner);
      const k = def && (def.keys || []).find((x) => x.id === keyId);
      if (k && (k.menu || k.restore === false)) return false;
    }
    let any = false;
    for (const m of Array.from(minis.values())) if (m.owner === owner && m.min) any = miniRestore(m, true) || any;
    return any;
  }
  // Every minimized panel back (for "Put Kit's windows back where they started").
  function miniRestoreAll() {
    for (const m of Array.from(minis.values())) miniRestore(m, true);
  }
  // A dot on the widget: something new arrived while the panel was away (the chat's replies). It goes on Restore.
  function miniDot(id) {
    const m = minis.get(id);
    if (m && m.min && m.dot) m.dot.hidden = false;
  }
  // Is every panel of this owner that could be seen minimized? Then its Esc is left to the site.
  function miniQuiet(owner) {
    if (!owner) return false;
    let away = false;
    for (const m of minis.values()) {
      if (m.owner !== owner || !m.el) continue;
      if (m.min) away = true;
      else if (m.el.isConnected && !m.el.hidden && m.el.getClientRects().length) return false;
    }
    return away;
  }
  // Gives a window or panel its "–" button.
  //   el    the panel (a record without one stands for a panel the core cannot reach: see `tell`)
  //   o     { id, owner (a tool id, or 'menu'), name (text, or a function giving it), bar (where the button goes:
  //           before the bar's last button, its close button, if it ends with one; at its very end with end: true),
  //           tell (for a panel without el) }
  // Returns { min(), restore(), is(), off() }.
  function uiMini(el, o) {
    ensureUi();
    const old = minis.get(String(o.id));
    if (old) miniOff(old);
    const m = { id: String(o.id), owner: o.owner, el: el || null, name: o.name, tell: o.tell || null, min: false, widget: null, dot: null, btn: null, zoom: null };
    minis.set(m.id, m);
    if (el) {
      const bar = o.bar || el;
      el.setAttribute('data-kz', ''); // Kit zoom sizes what is inside it, and a title bar gets its − 100% + (see "Kit zoom" below)
      m.btn = h(
        'button',
        {
          class: 'ib kit-minb',
          type: 'button',
          title: 'Minimize',
          'aria-label': 'Minimize',
          onclick: (e) => {
            evStop(e); // a panel that opens something when clicked (the Due soon pill) does not hear it
            miniMin(m);
          },
          ondblclick: (e) => evStop(e),
        },
        icon(I.minus, 15)
      );
      const last = bar.lastElementChild;
      if (!o.end && last && last.tagName === 'BUTTON') bar.insertBefore(m.btn, last);
      else bar.append(m.btn);
      if (!o.end) {
        m.zoom = kzControls();
        bar.insertBefore(m.zoom, m.btn);
        if (bar !== el) bar.setAttribute('data-kz-bar', ''); // the title bar stays at its normal size
      }
    }
    return { min: () => miniMin(m), restore: () => miniRestore(m, true), is: () => m.min, off: () => miniOff(m) };
  }
  function miniOff(m) {
    miniRestore(m, false);
    if (m.btn) m.btn.remove();
    if (m.zoom) {
      m.zoom.remove();
      kz.groups.delete(m.zoom);
    }
    if (minis.get(m.id) === m) minis.delete(m.id);
  }
  /* ---- Kit zoom (since 1.41.0) ----
     The Kit zoom tool (src/tools/zoom.js) makes the text and details inside all of Kit's windows and panels bigger
     or smaller together, in the browser's steps, and never the website. Since 1.44.0 the windows themselves keep
     their width, height and place: more fits in at a smaller size, and a bigger size scrolls inside the window.
     Every window and panel is marked `data-kz` (uiWindow, uiMini), and so are the messages and the minimized
     widgets; the stylesheet gives each one's children (not its resize edges, and not its title bar, marked
     `data-kz-bar`, which stays at its normal size so its buttons always fit) the CSS zoom in `--kzv` (`--kz` is the
     same number inside them, so lengths measured by the browser window can be divided by it: see setSheets). A
     small card placed next to something on the page (the highlighter's bubble) is marked `data-kz` by its tool, and
     placed with kitZoomPlace and measured with kitZoomSize, in screen pixels. Each title bar with a "–" gets small
     − 100% + buttons, shown only while the tool runs. The tool keeps the size; the core only draws it. */
  const kzStep = (pct, dir) => (dir > 0 ? KZ_STEPS.find((x) => x > pct) || KZ_STEPS[KZ_STEPS.length - 1] : KZ_STEPS.slice().reverse().find((x) => x < pct) || KZ_STEPS[0]);
  // Asks the tool for a new size (it saves it and calls kitZoomSet). Without the tool running, nothing happens.
  function kzAsk(pct) {
    if (kz.change && KZ_STEPS.includes(pct) && pct !== kz.pct) kz.change(pct);
  }
  // The − 100% + buttons for one title bar.
  function kzControls() {
    const g = h(
      'span',
      { class: 'kit-zoom', role: 'group', 'aria-label': 'Kit size' },
      h('button', { class: 'ib kz-down', type: 'button', title: 'Make Kit smaller', 'aria-label': 'Make Kit smaller', onclick: (e) => (evStop(e), kzAsk(kzStep(kz.pct, -1))), ondblclick: (e) => evStop(e) }, icon(I.minus, 13)),
      h('button', { class: 'kz-pct', type: 'button', onclick: (e) => (evStop(e), kzAsk(100)), ondblclick: (e) => evStop(e) }),
      h('button', { class: 'ib kz-up', type: 'button', title: 'Make Kit bigger', 'aria-label': 'Make Kit bigger', onclick: (e) => (evStop(e), kzAsk(kzStep(kz.pct, 1))), ondblclick: (e) => evStop(e) }, icon(I.plus, 13))
    );
    kz.groups.add(g);
    kzPaint(g);
    return g;
  }
  function kzPaint(g) {
    const [down, pct, up] = g.children;
    pct.textContent = kz.pct + '%';
    pct.classList.toggle('off', kz.pct !== 100);
    pct.title = kz.pct === 100 ? 'Kit is at its normal size' : 'Back to the normal size (100%)';
    pct.setAttribute('aria-label', 'Kit size ' + kz.pct + '%. Click for the normal size');
    down.disabled = kz.pct === KZ_STEPS[0];
    up.disabled = kz.pct === KZ_STEPS[KZ_STEPS.length - 1];
  }
  // Places a card (`data-kz`, its inside zoomed) at a point on the screen, and gives its size on screen: { w, h }.
  // kitZoomSize(el) only measures. Both work in screen pixels, whatever Kit's size.
  function kitZoomSize(el) {
    const z = winZ(el);
    return { w: el.offsetWidth * z, h: el.offsetHeight * z };
  }
  function kitZoomPlace(el, left, top) {
    const z = winZ(el);
    el.style.left = winPx(left, z);
    el.style.top = winPx(top, z);
  }
  // Draws Kit at a size. `change(pct)` is the tool's own way to change it (null: the tool stopped, back to 100%).
  function kitZoomSet(pct, change) {
    ensureUi();
    kz.change = change || null;
    kz.pct = kz.change && KZ_STEPS.includes(pct) ? pct : 100;
    ui.root.classList.toggle('kz-on', !!kz.change);
    if (kz.pct === 100) ui.root.style.removeProperty('--kzv');
    else ui.root.style.setProperty('--kzv', String(kz.pct / 100));
    for (const g of kz.groups) kzPaint(g);
    winApplyAll(); // placed windows are fitted to the screen again at their new size
    if (typeof asstZoomTell === 'function') asstZoomTell(); // panels of the person's own tools follow
  }

  // A minimized panel shown without an element of Kit's (one of the person's own tools): only its widget.
  function miniOutside(id, owner, name, tell) {
    const m = uiMini(null, { id, owner, name, tell });
    miniMin(minis.get(String(id)));
    return m;
  }

  let menuEscOff = null;
  const menuWatch = new Set(); // tools that want to know when the menu opens (true) or closes (false)
  const tellMenu = (open) => {
    for (const fn of Array.from(menuWatch)) {
      try {
        fn(open);
      } catch (err) {
        console.error('[Kit] a tool failed when the menu ' + (open ? 'opened' : 'closed') + ':', err);
      }
    }
  };
  // openMenu() opens the menu.  openMenu('tool-id') also expands that tool's part and brings it into view.
  function openMenu(at) {
    if (!IS_TOP) return;
    ensureUi();
    miniShow('menu'); // opened while minimized: it comes back
    const was = ui.menuOpen;
    if (!ui.menu) {
      ui.menuBody = h('div', { class: 'mb' });
      ui.menuKbd = h('kbd');
      ui.gear = h('button', { class: 'ib mgear', type: 'button', 'data-menu-settings': '', onclick: () => menuPage(ui.page === 'settings' ? 'tools' : 'settings') }, icon(I.gear, 16));
      const head = h('div', { class: 'mh', title: 'Drag to move. Double-click to put it back.' }, h('div', { class: 'brand' }, h('span', { class: 'dot' }), 'Kit'), h('span', { class: 'site', text: HOST, title: HOST }), ui.menuKbd, ui.gear, h('button', { class: 'ib', type: 'button', title: 'Close  (Esc)', onclick: closeMenu }, icon(I.x)));
      ui.menuFind = menuSearchBox();
      ui.menu = h('div', { class: 'menu card', hidden: true }, head, ui.menuFind.bar, ui.menuBody);
      ui.root.append(ui.menu);
      ui.menuWin = uiWindow(ui.menu, { id: 'menu', handle: head, min: { w: 300, h: 200 } });
      uiMini(ui.menu, { id: 'menu', owner: 'menu', name: 'Kit menu', bar: head });
      // "Close when I click outside it" (an option in the menu's settings): a real press anywhere but on Kit.
      window.addEventListener('pointerdown', menuOutside, true);
    }
    if (!was && !ui.menuOnce) {
      // The first time the menu opens on this page, tools' parts start open if the person asked for that.
      ui.menuOnce = true;
      if (menuPref('sections') === 'open') {
        for (const def of tools) ui.open.add(def.id);
        if (userTools.openAll) userTools.openAll();
      }
    }
    if (!was) ui.usesShot = null; // counts and order as they are now (see usesSeen)
    if (typeof at === 'string') {
      ui.page = 'tools';
      if (at.indexOf('user-') === 0 && userTools.open) userTools.open(at);
      else ui.open.add(at);
      const def = allTools().find((d) => d.id === at);
      if (def && inBackground(def)) ui.bgPeek = true; // its section opens for it
    }
    ui.menuOpen = true;
    menuLook();
    ui.menu.hidden = false;
    if (!was) menuPlace();
    ui.menuWin.apply();
    if (!menuEscOff) menuEscOff = pushEsc(closeMenu, 'menu');
    renderMenu();
    if (typeof at === 'string') menuScrollTo(at);
    if (!was) tellMenu(true);
  }
  function closeMenu() {
    if (!ui.menuOpen) return;
    ui.menuOpen = false;
    ui.capture = null;
    ui.menu.hidden = true;
    // The search starts empty and the tools show again the next time the menu opens.
    ui.query = '';
    ui.menuFind.box.value = '';
    ui.page = 'tools';
    ui.bgPeek = false;
    ui.usesShot = null;
    if (ui.colourDraft) {
      ui.colourDraft = null; // a colour tried but not kept
      paintColours();
    }
    if (menuEscOff) menuEscOff();
    menuEscOff = null;
    tellMenu(false);
  }
  function menuOutside(e) {
    if (!e.isTrusted || !ui.menuOpen || ui.capture || !menuPref('outside') || fromUi(e) || picking.on || miniIs('menu')) return;
    closeMenu();
  }
  // Brings a tool's part of the menu into view (a built-in tool's, or one of the person's own).
  function menuScrollTo(id) {
    const row = ui.menuBody.querySelector(id.indexOf('user-') === 0 ? '[data-custom="' + id.slice(5).replace(/[^a-zA-Z0-9_-]/g, '') + '"]' : '[data-tool="' + id.replace(/[^a-z0-9-]/g, '') + '"]');
    if (row) ui.menuBody.scrollTop = row.offsetTop - ui.menuBody.offsetTop;
  }
  // The tools' list, or the menu's own settings.
  function menuPage(page) {
    ui.page = page;
    if (ui.colourDraft) {
      ui.colourDraft = null;
      paintColours();
    }
    ui.capture = null;
    ui.menuBody.scrollTop = 0;
    renderMenu();
  }

  /* ---- how the menu looks and where it opens (the "Look" and "Behaviour" parts of its settings) ---- */
  const MENU_ZOOM = { s: 0.9, m: 1, l: 1.12, xl: 1.25 };
  const MENU_WIDTH = { s: 360, m: 420, l: 500, xl: 600 };
  // Each accent colour: [on dark, ink on it, on light, ink on it].
  const MENU_ACCENT = {
    teal: ['#4fd1c5', '#04211e', '#0f8a7f', '#ffffff'],
    blue: ['#6aa8ff', '#04162e', '#2463c9', '#ffffff'],
    violet: ['#b39dff', '#1a0d3d', '#6a48d1', '#ffffff'],
    pink: ['#ff8fc7', '#3a0420', '#c2337a', '#ffffff'],
    orange: ['#ffb454', '#2e1a00', '#ad5f00', '#ffffff'],
    green: ['#7bd88f', '#06240e', '#2a8a43', '#ffffff'],
  };
  function menuLight() {
    const t = menuPref('theme');
    if (t !== 'auto') return t === 'light';
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
    } catch (_) {
      return false;
    }
  }
  function menuLook() {
    const m = ui.menu;
    if (!m) return;
    const cv = colourVars();
    const light = cv ? cv.light : menuLight();
    const density = menuPref('density');
    const acc = MENU_ACCENT[menuPref('accent')];
    m.classList.toggle('lt', light);
    m.classList.toggle('v-grid', menuPref('view') === 'grid');
    m.classList.toggle('v-gallery', menuPref('view') === 'gallery');
    m.classList.toggle('dense', density === 'compact');
    m.classList.toggle('roomy', density === 'roomy');
    m.classList.toggle('at-left', menuPref('place') === 'left');
    m.classList.toggle('at-center', menuPref('place') === 'center');
    m.style.setProperty('--mz', String(MENU_ZOOM[menuPref('size')]));
    m.style.setProperty('--mw', MENU_WIDTH[menuPref('width')] + 'px');
    m.style.setProperty('--acc', light ? acc[2] : acc[0]);
    m.style.setProperty('--acc-ink', light ? acc[3] : acc[1]);
    setColourVars(m, cv && cv.vars);
    miniLook(); // the widgets of minimized panels wear the same colours
    if (ui.menuKbd) {
      ui.menuKbd.textContent = comboLabel(menuShown()[0]);
      ui.menuKbd.title = 'Opens and closes this menu  (' + combosLabel(menuShown()) + ')';
    }
    if (ui.gear) {
      ui.gear.classList.toggle('on', ui.page === 'settings');
      ui.gear.title = ui.page === 'settings' ? 'Back to the tools' : 'Menu settings: look, behaviour and shortcuts';
    }
    if (ui.menuFind) ui.menuFind.bar.hidden = ui.page === 'settings';
  }
  /* ---- colours of your own (since 1.26.0) ----
     From up to four colours (background, text, accent, borders) Kit works out the rest: the faint text, the raised
     backgrounds and the ink on accent buttons. A colour being tried (moved in the colour chooser, or typed but not yet
     kept) is ui.colourDraft: shown at once, saved only when the chooser closes or the box is left. */
  const THEME_BASE = { dark: { bg: '#14171a', fg: '#f3f5f6' }, light: { bg: '#fafbfc', fg: '#1c2226' } };
  const COLOUR_VARS = ['--bg', '--fg', '--mute', '--raise', '--raise2', '--line', '--acc', '--acc-ink'];
  const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const rgbaOf = (hex, a) => 'rgba(' + rgbOf(hex).join(',') + ',' + a + ')';
  const mixHex = (a, b, t) => '#' + rgbOf(a).map((v, i) => ('0' + Math.round(v + (rgbOf(b)[i] - v) * t).toString(16)).slice(-2)).join('');
  function lumOf(hex) {
    const c = rgbOf(hex).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  // How far apart two colours are to the eye: 1 (the same) to 21 (black on white). 4.5 reads comfortably.
  function contrastOf(a, b) {
    const x = lumOf(a);
    const y = lumOf(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  const inkOn = (hex) => (contrastOf(hex, '#000000') >= contrastOf(hex, '#ffffff') ? '#000000' : '#ffffff');
  function shownColours() {
    const c = Object.assign({}, menuPref('colors'), ui.colourDraft || {});
    for (const k of Object.keys(c)) if (!c[k]) delete c[k]; // a box emptied while typing: the theme's colour
    return c;
  }
  // The colours each part has right now: your own, else the theme's.
  function liveColours() {
    const c = shownColours();
    const light = c.bg ? lumOf(c.bg) > 0.4 : menuLight();
    const base = THEME_BASE[light ? 'light' : 'dark'];
    const acc = MENU_ACCENT[menuPref('accent')];
    const bg = c.bg || base.bg;
    const fg = c.fg || base.fg;
    return { light, bg, fg, acc: c.acc || (light ? acc[2] : acc[0]), line: c.line || mixHex(bg, fg, 0.15) };
  }
  // The style values for your colours, or null when you have none (the theme as it comes).
  function colourVars() {
    const c = shownColours();
    if (!Object.keys(c).length) return null;
    const now = liveColours();
    const vars = { '--acc': now.acc, '--acc-ink': inkOn(now.acc) };
    if (c.bg || c.fg) {
      vars['--bg'] = rgbaOf(now.bg, 0.97);
      vars['--fg'] = now.fg;
      vars['--mute'] = mixHex(now.fg, now.bg, 0.36);
      vars['--raise'] = rgbaOf(now.fg, 0.07);
      vars['--raise2'] = rgbaOf(now.fg, 0.14);
      vars['--line'] = rgbaOf(now.fg, 0.13);
    }
    if (c.line) vars['--line'] = c.line;
    return { light: now.light, vars };
  }
  function setColourVars(el, vars) {
    for (const v of COLOUR_VARS) if (v !== '--acc' && v !== '--acc-ink') el.style.removeProperty(v);
    if (!vars) return;
    for (const v of COLOUR_VARS) if (vars[v]) el.style.setProperty(v, vars[v]);
  }
  // Kit's other windows (everything in its interface but the menu) take your colours too, unless switched off.
  function paintColours() {
    if (ui.menu && ui.menuOpen) menuLook();
    if (!ui.root) return;
    const cv = menuPref('colorsAll') ? colourVars() : null;
    for (const v of COLOUR_VARS) ui.root.style.removeProperty(v);
    ui.root.style.colorScheme = cv ? (cv.light ? 'light' : 'dark') : '';
    if (cv) for (const v of COLOUR_VARS) if (cv.vars[v]) ui.root.style.setProperty(v, cv.vars[v]);
    miniLook();
  }

  // Where the menu opens. "Where it was last" keeps the place it was dragged to; the others put it at that spot
  // each time it opens (keeping a size the person gave it).
  function menuPlace() {
    const place = menuPref('place');
    if (place === 'last') return;
    const old = winPlace('menu');
    if (!old) return;
    winSave('menu', old.w !== null || old.h !== null ? { ax: place === 'center' ? 'center' : place, ay: 'top', x: place === 'center' ? 0 : 16, y: 16, w: old.w, h: old.h } : null);
  }

  /* ---- the search bar at the top of the menu (since 1.25.0) ----
     Filters the tools as you type: their names (the ones you gave them too), descriptions, options, buttons and
     shortcuts, and your own tools as well. Enter opens the first tool that matches; Esc empties the box. */
  function menuSearchBox() {
    const box = h('input', { class: 'in msearch-in', type: 'text', placeholder: 'Search tools, options and shortcuts', title: 'Type to filter the tools. Enter opens the first match.', spellcheck: false, autocomplete: 'off', 'aria-label': 'Search Kit\'s tools' });
    const clear = h('button', { class: 'ib msearch-x', type: 'button', title: 'Clear the search', hidden: true, onclick: () => menuSearch('') }, icon(I.x, 13));
    box._input = () => menuSearch(box.value, true);
    box._enter = () => menuOpenFirst();
    box._esc = () => (box.value ? menuSearch('') : box.blur());
    return { box, clear, bar: h('div', { class: 'msearch' }, icon(I.search, 14), box, clear) };
  }
  function menuSearch(text, typed) {
    ui.query = String(text).slice(0, 100);
    if (!typed) ui.menuFind.box.value = ui.query;
    ui.menuFind.clear.hidden = !ui.query;
    ui.menuBody.scrollTop = 0;
    renderMenu();
  }
  const menuWords = () => (ui.query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const hasWords = (text, words) => {
    const t = String(text || '').toLowerCase();
    return words.every((w) => t.includes(w));
  };
  // The parts of a tool (shortcuts, options, buttons) with the text each one can be found by.
  function toolBits(def) {
    const out = [];
    for (const k of def.keys || []) out.push([k.label, k.label + ' ' + combosLabel(combosFor(def, k)) + ' shortcut']);
    for (const o of def.options || []) out.push([o.label, o.label + ' ' + (o.choices || []).map((c) => c[1]).join(' ')]);
    for (const a of def.actions || []) out.push([a.label, a.label]);
    return out;
  }
  // Does this tool match the search? extra: more text it can be found by (your own tools' descriptions).
  function menuMatch(def, extra) {
    const words = menuWords();
    if (!words.length) return true;
    const all = [toolName(def), def.name, def.blurb || '', extra || ''].concat(toolBits(def).map((b) => b[1])).join('\n');
    return hasWords(all, words);
  }
  // The parts of a tool that match the search by themselves, to show under its name.
  function menuHits(def) {
    const words = menuWords();
    if (!words.length || hasWords(toolName(def) + ' ' + def.name, words)) return [];
    return toolBits(def).filter((b) => hasWords(b[1], words)).map((b) => b[0]);
  }
  function menuHitLine(def) {
    const hits = menuHits(def);
    return hits.length ? h('span', { class: 'thits', text: 'Matches: ' + hits.slice(0, 3).join(', ') + (hits.length > 3 ? ' and ' + (hits.length - 3) + ' more' : '') }) : null;
  }
  // The built-in tools in the order the menu shows them: pinned ones first, then most used (the default), in the
  // person's own order (by dragging), or A to Z. Under "Most used", tools used equally often keep the person's own
  // order. plain: just the person's own order, for the list in Menu settings that sets it.
  function orderedTools(plain) {
    const order = menuPref('order');
    const pos = (d) => {
      const i = order.indexOf(d.id);
      return i < 0 ? order.length + tools.indexOf(d) : i;
    };
    const list = tools.slice().sort((a, b) => pos(a) - pos(b));
    return plain ? list : rankTools(list, (d) => d);
  }
  // Sorts things that stand for tools (defOf gives each one's tool) as the menu lists them; the person's own tools
  // use it too. byName: A to Z whatever the menu's order (the background section). Pinned tools always come first.
  function rankTools(items, defOf, byName) {
    const sort = byName ? 'az' : menuPref('sort');
    const list = items.map((x, i) => ({ x, i, d: defOf(x) }));
    for (const y of list) {
      y.pin = isPinned(y.d) ? 0 : 1;
      y.score = sort === 'used' ? useInfo(y.d.id).score : 0;
    }
    list.sort((a, b) => a.pin - b.pin || (sort === 'az' ? toolName(a.d).localeCompare(toolName(b.d)) : 0) || b.score - a.score || a.i - b.i);
    return list.map((y) => y.x);
  }
  // Words the menu's own settings can be found by.
  const MENU_SETTINGS_WORDS = 'menu settings most used count counts uses pin pinned background suggested look theme dark light colour color colours colors accent text size width spacing compact roomy view list grid gallery tiles cards background border borders dividers contrast behaviour behavior opens left right centre center click outside sections order a to z drag shortcuts shortcut clash reset';
  // Enter in the search box: open the first tool that matches (or the menu's settings).
  function menuOpenFirst() {
    if (!menuWords().length) return;
    const def = orderedTools().find((d) => menuMatch(d)) || (userTools.matches ? userTools.matches()[0] : null);
    if (def) {
      if (def.user && userTools.open) userTools.open(def.id);
      else ui.open.add(def.id);
      renderMenu();
      menuScrollTo(def.id);
      return;
    }
    if (hasWords(MENU_SETTINGS_WORDS, menuWords())) menuPage('settings');
  }
  const toggleMenu = () => (miniShow('menu') ? undefined : ui.menuOpen ? closeMenu() : openMenu());

  function optionControl(def, o, ctx) {
    const cur = ctx ? ctx.opt(o.id) : (settings.tools[def.id] && settings.tools[def.id].opts && settings.tools[def.id].opts[o.id] !== undefined ? settings.tools[def.id].opts[o.id] : o.default);
    const set = (v) =>
      changeSettings((st) => {
        const t = toolSlot(st, def.id);
        (t.opts || (t.opts = {}))[o.id] = v;
      });
    const apply = (v) => {
      set(v);
      restartTool(def.id);
      renderMenu();
    };
    if (o.type === 'toggle') return switchEl(!!cur, o.label, (v) => apply(v));
    if (o.type === 'select') {
      const s = h(
        'select',
        {
          class: 'pickr',
          title: o.label,
          onchange: () => {
            const hit = (o.choices || []).find((c) => String(c[0]) === s.value);
            apply(hit ? hit[0] : s.value);
          },
        },
        (o.choices || []).map((c) => h('option', { value: String(c[0]), text: c[1] }))
      );
      s.value = String(cur);
      return s;
    }
    const input = h('input', { class: 'in' + (o.type === 'number' ? ' num' : ''), type: o.type === 'number' ? 'number' : 'text', value: cur === undefined || cur === null ? '' : String(cur), title: o.label, spellcheck: false, 'data-keep': def.id + ':' + o.id, onchange: () => leave() });
    if (o.type === 'number') {
      if (o.min !== undefined) input.min = o.min;
      if (o.max !== undefined) input.max = o.max;
      if (o.step !== undefined) input.step = o.step;
    }
    const commit = () => {
      let v = input.value;
      if (o.type === 'number') {
        v = Number(v);
        if (!isFinite(v)) return input.classList.add('bad');
        if (o.min !== undefined) v = Math.max(o.min, v);
        if (o.max !== undefined) v = Math.min(o.max, v);
      }
      input._done = true; // saved: the redraw that follows shows the saved value, not what was typed
      if (v !== cur) apply(v);
    };
    // Leaving the box saves it. A box that a redraw of the menu takes away has not been left: the browser tells it
    // "changed" all the same, and saving then would keep half-typed text (the new box carries the text on instead).
    const leave = () => {
      if (!ui.drawing && input.isConnected) commit();
    };
    input._enter = commit;
    return input;
  }

  function toolRow(def) {
    const st = toolState(def);
    const bag = running.get(def.id);
    const open = ui.open.has(def.id);
    const s = settings.tools[def.id] || {};
    const name = toolName(def);
    const head = h(
      'div',
      { class: 'thead' },
      switchEl(st.on, 'Switch ' + name + ' on or off', (v) =>
        changeSettings((x) => {
          toolSlot(x, def.id).on = v;
        })
      ),
      h(
        'button',
        {
          class: 'tmain',
          type: 'button',
          onclick: () => {
            if (open) ui.open.delete(def.id);
            else {
              ui.open.add(def.id);
              kitUse(def.id);
            }
            renderMenu();
          },
        },
        h('span', { class: 'tname' }, name, useTag(def), st.on && !st.here ? h('span', { class: 'tag', style: 'margin-left:8px', text: def.siteMode === 'optin' ? 'not on this site' : 'off on this site' }) : null),
        h('span', { class: 'tblurb', text: def.blurb || '' }),
        menuHitLine(def)
      ),
      h('span', { class: 'ib chev' }, icon(I.chev))
    );
    const row = h('div', { class: 'tool' + (st.on ? '' : ' off') + (open ? ' open' : ''), 'data-tool': def.id }, head);
    if (!open) return row;

    // A tool's part of the menu: its Settings (name, shortcuts, options, site switch, reset) and its buttons and
    // panel ("main"). Settings come first, unless the tool says panelFirst: then what it does comes before how it
    // is set up.
    const body = h('div', { class: 'tbody' });
    const main = [];
    let site;
    if (def.siteMode === 'optin') {
      const on = (s.sitesOn || []).includes(HOST) || (hostIn(def.defaultSites) && !(s.sitesOff || []).includes(HOST));
      site = h('div', { class: 'line' }, h('span', { class: 'grow', text: 'Use on ' + HOST }), switchEl(on, 'This tool only runs on sites you choose', (v) => useHere(def, v)));
    } else {
      site = h('div', { class: 'line' }, h('span', { class: 'grow', text: 'Use on ' + HOST }), switchEl(!(s.sitesOff || []).includes(HOST), 'Switch this tool off for this site only', (v) => useHere(def, v)));
    }
    const setup = [toolSettings(def, bag && bag.ctx, [], site)];
    if (bag) {
      if ((def.actions || []).length) main.push(h('div', { class: 'acts' }, def.actions.map((a) => actionButton(def, a, bag.ctx))));
      if (typeof def.panel === 'function') {
        try {
          const node = def.panel(bag.ctx);
          if (node) main.push(node);
        } catch (err) {
          console.error('[Kit] ' + def.id + ' panel failed:', err);
        }
      }
    } else if (st.on && !IS_TOP) main.push(h('div', { class: 'note', text: 'Running inside frames only.' }));
    body.append(...(def.panelFirst ? main.concat(setup) : setup.concat(main)));
    row.append(body);
    return row;
  }

  /* ---- a tool's Settings (since 1.25.0): the same box for built-in tools and the person's own ----
     Its name, any lines the caller adds (your own tools: where they run), its shortcuts, its options, its switch
     for this site (built-in tools) and a button that puts all of these back as the tool came. */
  function toolSettings(def, ctx, extra, site) {
    const box = h('div', { class: 'tset', 'data-settings': def.id }, h('div', { class: 'tset-h', text: 'Settings' }), nameLine(def));
    for (const n of extra || []) if (n) box.append(n);
    for (const k of def.keys || []) box.append(keyLine(def, k));
    for (const o of def.options || []) box.append(h('div', { class: 'line opt' }, h('span', { class: 'grow', text: o.label }), optionControl(def, o, ctx)));
    if (site) box.append(site);
    // Where it sits in the menu (since 1.43.0): pinned to the top, its count, and the background section.
    const name = toolName(def);
    const used = useInfo(def.id).n;
    const bg = inBackground(def);
    box.append(
      h('div', { class: 'line opt', 'data-pin': def.id }, h('span', { class: 'grow', text: 'Pin to top', title: 'Keeps it at the top of its list in the menu, whatever its count' }), switchEl(isPinned(def), 'Keep ' + name + ' at the top of the menu, whatever its count', (v) => setToolPlace(def, 'pin', v))),
      h(
        'div',
        { class: 'line opt', 'data-uses': def.id },
        h('span', { class: 'grow', text: used ? 'Used ' + used + (used === 1 ? ' time' : ' times') : 'Not used yet', title: 'Shortcuts, buttons, opening it here and the Command palette count as a use. Recent use counts most when the menu sorts by "Most used".' }),
        h('button', { class: 'b small', type: 'button', 'data-reset-count': def.id, disabled: !used, title: 'Its count goes back to 0, here and for "Suggested here"', onclick: () => resetUses(def) }, 'Reset its count')
      )
    );
    box.append(
      h(
        'div',
        { class: 'tset-foot' },
        h('button', { class: 'b', type: 'button', 'data-move-bg': def.id, title: bg ? 'Lists it with the other tools again' : 'For a tool that mostly works by itself: it moves to the small "Working in the background" section at the bottom of the menu, and keeps its switch, settings and buttons', onclick: () => setToolPlace(def, 'bg', !bg) }, bg ? 'Move to main list' : 'Move to background section'),
        h('button', { class: 'b', type: 'button', 'data-reset-tool': def.id, title: 'Puts its name, shortcuts, options' + (def.user ? '' : ' and site switches') + ' back as they came. What it has saved (notes, rules, lists) is kept.', onclick: () => resetTool(def) }, 'Reset to defaults')
      )
    );
    return box;
  }
  // The tool's name: a box to give it a name of your own, and a button back to the name it came with.
  function nameLine(def) {
    const own = toolName(def) !== def.name;
    const input = h('input', { class: 'in', type: 'text', value: toolName(def), placeholder: def.name, maxLength: NAME_MAX, title: 'The name shown in the menu, the command palette and the chat with Claude', spellcheck: false, 'data-keep': 'name:' + def.id, 'data-name': def.id, onchange: () => leave() });
    const commit = () => {
      input._done = true;
      setToolName(def, input.value);
    };
    const leave = () => {
      if (!ui.drawing && input.isConnected) commit();
    };
    input._enter = commit;
    input._esc = () => {
      input.value = toolName(def);
      input.blur();
    };
    return h('div', { class: 'line opt' }, h('span', { class: 'grow', text: 'Name' }), input, own ? h('button', { class: 'b small', type: 'button', 'data-name-back': def.id, title: 'Back to its original name: ' + def.name, onclick: () => setToolName(def, '') }, 'Original name') : null);
  }
  function setToolName(def, value) {
    const n = cleanName(value);
    const label = n && n !== def.name ? n : null;
    const now = toolName(def) !== def.name ? toolName(def) : null;
    if (label === now) return renderMenu();
    changeSettings((st) => {
      const t = toolSlot(st, def.id);
      if (label) t.label = label;
      else delete t.label;
    });
    syncGmMenu();
  }
  const TOOL_RESET = ['opts', 'keys', 'label', 'sitesOn', 'sitesOff'];
  const copyJson = (v) => safeApply(safeParse, undefined, [safeApply(safeStringify, undefined, [v])]);
  // Back to how the tool came (whether it is switched on stays as it is). A message offers Undo.
  function resetTool(def) {
    const before = copyJson(settings.tools[def.id] || {});
    const put = (from) => {
      changeSettings((st) => {
        const t = toolSlot(st, def.id);
        for (const k of TOOL_RESET) {
          if (from && Object.prototype.hasOwnProperty.call(from, k)) t[k] = from[k];
          else delete t[k];
        }
      });
      restartTool(def.id);
      renderMenu();
    };
    put(null);
    toast(toolName(def) + ' is back to its defaults.', [{ label: 'Undo', run: () => put(before) }]);
  }

  /* ---- the menu's own settings page (the gear in its title bar, since 1.25.0) ---- */
  // A row of buttons to choose one of a few things.
  function segCtl(id, title, first) {
    const now = menuPref(id);
    return h(
      'div',
      { class: 'seg', role: 'group', title: title || '', 'data-pref': id },
      MENU_CHOICES[id].map((c) => h('button', { class: 'b' + (c[0] === now ? ' on' : ''), type: 'button', 'data-value': c[0], 'aria-pressed': String(c[0] === now), onclick: () => {
            if (first) first();
            setMenuPref(id, c[0] === MENU_DEFAULTS[id] ? undefined : c[0]);
          },
        }, c[1]))
    );
  }
  function prefLine(label, ctl) {
    return h('div', { class: 'pline' }, h('span', { class: 'plabel', text: label }), ctl);
  }
  function drawSettings() {
    const light = menuLight();
    const nowAcc = menuPref('accent');
    const swatches = h(
      'div',
      { class: 'swatches', 'data-pref': 'accent' },
      MENU_CHOICES.accent.map((c) =>
        h('button', { class: 'swatch' + (c[0] === nowAcc ? ' on' : ''), type: 'button', title: c[1], 'aria-label': c[1], 'aria-pressed': String(c[0] === nowAcc), 'data-value': c[0], style: 'background:' + MENU_ACCENT[c[0]][light ? 2 : 0], onclick: () => setMenuPref('accent', c[0] === MENU_DEFAULTS.accent ? undefined : c[0]) })
      )
    );
    const place = h(
      'select',
      {
        class: 'pickr',
        title: 'Where the menu opens',
        'data-pref': 'place',
        onchange: () => {
          setMenuPref('place', place.value === MENU_DEFAULTS.place ? undefined : place.value);
          menuPlace();
        },
      },
      MENU_CHOICES.place.map((c) => h('option', { value: c[0], text: c[1] }))
    );
    place.value = menuPref('place');
    // Choosing a width forgets a width given by dragging the menu's edge, so the choice shows at once.
    const width = segCtl('width', 'How wide the menu is', () => {
      const old = winPlace('menu');
      if (old && old.w !== null) winSave('menu', { ax: old.ax, ay: old.ay, x: old.x, y: old.y, w: null, h: old.h });
    });
    return [
      h('div', { class: 'phead' }, h('button', { class: 'b', type: 'button', 'data-menu-back': '', onclick: () => menuPage('tools') }, icon(I.back, 14), 'Back to the tools'), h('span', { class: 'ptitle', text: 'Menu settings' })),
      h(
        'section',
        { class: 'pcard', 'data-part': 'look' },
        h('div', { class: 'tset-h', text: 'Look' }),
        prefLine('Theme', segCtl('theme')),
        prefLine('Text size', segCtl('size')),
        prefLine('Menu width', width),
        prefLine('Accent colour', swatches),
        prefLine('Spacing', segCtl('density')),
        prefLine('Tool view', segCtl('view', 'How the tools are shown: a list, small tiles, or larger cards with their descriptions'))
      ),
      colourCard(),
      h(
        'section',
        { class: 'pcard', 'data-part': 'behaviour' },
        h('div', { class: 'tset-h', text: 'Behaviour' }),
        h('div', { class: 'line' }, h('span', { class: 'grow', text: 'Where the menu opens' }), place),
        h('div', { class: 'line' }, h('span', { class: 'grow', text: 'Close it when I click outside it' }), h('span', { 'data-pref': 'outside' }, switchEl(menuPref('outside'), 'Close the menu when you click on the page', (v) => setMenuPref('outside', v || undefined)))),
        prefLine('Tool sections start', segCtl('sections', 'Whether each tool\'s part of the menu starts open or closed when the menu first opens on a page')),
        prefLine('Order of the tools', segCtl('sort', 'Most used: the tools you use most come first, recent use counting most. Your order: as you arrange them below. A to Z: by name')),
        menuPref('sort') === 'custom'
          ? [h('div', { class: 'note', text: 'Drag a tool, or use the arrows. Pinned tools still come first.' }), orderList()]
          : h('div', { class: 'note', text: menuPref('sort') === 'az' ? 'Tools are listed by name, A to Z (your own tools too). Pinned tools still come first.' : 'The tools you use most come first (your own tools too, in their own list). Uses in the last 30 days count most, so old habits fade. Pinned tools stay at the top, and tools in the background section are left out.' }),
        h('div', { class: 'line' }, h('span', { class: 'grow', text: 'Show how often each tool is used' }), h('span', { 'data-pref': 'counts' }, switchEl(menuPref('counts'), 'A small count such as 12× on each tool', (v) => setMenuPref('counts', v ? undefined : false)))),
        h('div', { class: 'note', text: 'A use is a shortcut, a button, opening a tool here, or running it from the Command palette. "Suggested here" at the top of the menu shows up to 3 tools you use most on the site you are on, once there is enough to go on. Each tool\'s Settings box can pin it to the top, move it to or from "Working in the background", and reset its count.' }),
        h('div', { class: 'acts' }, h('button', { class: 'b', type: 'button', 'data-reset-counts': '', title: 'Every tool\'s count goes back to 0 (you can undo it)', onclick: () => resetUses(null) }, 'Reset all counts'))
      ),
      h('section', { class: 'pcard', 'data-part': 'shortcuts' }, h('div', { class: 'tset-h', text: 'Shortcuts' }), ...shortcutList()),
      h(
        'div',
        { class: 'tset-foot' },
        h('button', { class: 'b bad', type: 'button', 'data-menu-reset': '', title: 'Look, colours, behaviour, order and the menu\'s shortcut back as Kit comes. Each tool keeps its own settings (each has its own reset).', onclick: resetMenuSettings }, 'Reset all menu settings')
      ),
    ];
  }
  // Colours of your own: a colour chooser and a box for a colour code for each part, a sample, a warning when text
  // would be hard to read, the switch for Kit's other windows, and the way back to the theme's colours.
  function colourCard() {
    const saved = menuPref('colors');
    const now = liveColours();
    ui.colourWarn = h('div', { class: 'clash big', 'data-colour-warn': '', hidden: true });
    const rows = COLOUR_PARTS.map((p) => {
      const id = p[0];
      const name = p[1].replace(/ \(.*\)$/, '').toLowerCase();
      const pick = h('input', { class: 'cpick', type: 'color', value: now[id], title: 'Choose the ' + name + ' colour', 'aria-label': p[1] + ' colour', 'data-colour-pick': id, oninput: () => {
          code.value = pick.value;
          code.classList.remove('bad');
          tryColour(id, pick.value);
        }, onchange: () => keepColour(id, pick.value) });
      const code = h('input', { class: 'in mono ccode', type: 'text', value: saved[id] || '', placeholder: now[id], maxLength: 7, spellcheck: false, autocomplete: 'off', title: 'A colour code such as #1e90ff. Leave it empty for the theme\'s colour.', 'aria-label': p[1] + ' colour code', 'data-keep': 'colour:' + id, 'data-colour-code': id, onchange: () => leave() });
      code._input = () => {
        const c = hexColour(code.value);
        const empty = !code.value.trim();
        code.classList.toggle('bad', !empty && !c);
        if (c) pick.value = c;
        if (c || empty) tryColour(id, c);
      };
      const commit = () => {
        const v = code.value.trim();
        const c = hexColour(v);
        if (v && !c) {
          code.classList.add('bad');
          return toast('“' + v.slice(0, 20) + '” is not a colour code. Use # and six letters or numbers, such as #1e90ff.');
        }
        code._done = true;
        keepColour(id, c);
      };
      const leave = () => {
        if (!ui.drawing && code.isConnected) commit();
      };
      code._enter = commit;
      code._esc = () => {
        code.value = saved[id] || '';
        code.classList.remove('bad');
        tryColour(id, saved[id] || null);
        code.blur();
      };
      return h('div', { class: 'line cline' }, h('span', { class: 'grow', text: p[1] }), pick, code, h('button', { class: 'ib', type: 'button', title: 'Back to the theme\'s ' + name + ' colour', 'data-colour-clear': id, disabled: !saved[id], onclick: () => keepColour(id, null) }, icon(I.x, 13)));
    });
    const sample = h(
      'div',
      { class: 'cprev', 'data-colour-preview': '', 'aria-hidden': 'true' },
      h('div', { class: 'cprev-t' }, h('span', { class: 'tname', text: 'Preview' }), h('span', { class: 'tblurb', text: 'Faint text, as under each tool\'s name' })),
      h('span', { class: 'b acc', text: 'Button' }),
      h('span', { class: 'sw', 'aria-checked': 'true' }, h('span', { class: 'track' }, h('span', { class: 'knob' })))
    );
    colourWarnShow();
    return h(
      'section',
      { class: 'pcard', 'data-part': 'colours' },
      h('div', { class: 'tset-h', text: 'Colours' }),
      h('div', { class: 'note', text: 'Pick any colour, or type its code. Empty boxes keep the theme\'s colours.' }),
      ...rows,
      sample,
      ui.colourWarn,
      h('div', { class: 'line' }, h('span', { class: 'grow', text: 'Use them in the chat, Video notes and the Hide and edit bar too' }), h('span', { 'data-pref': 'colorsAll' }, switchEl(menuPref('colorsAll'), 'Give Kit\'s other windows the same colours', (v) => setMenuPref('colorsAll', v ? undefined : false)))),
      h('div', { class: 'tset-foot' }, h('button', { class: 'b', type: 'button', 'data-colour-reset': '', disabled: !Object.keys(saved).length, title: 'Forget your colours and use the theme\'s again', onclick: resetColours }, 'Back to theme colours'))
    );
  }
  // A colour being tried: shown at once in the menu (and the other windows), not saved yet.
  function tryColour(id, c) {
    const d = Object.assign({}, ui.colourDraft || {});
    d[id] = c || '';
    ui.colourDraft = d;
    paintColours();
    colourWarnShow();
  }
  function keepColour(id, c) {
    ui.colourDraft = null;
    const next = Object.assign({}, menuPref('colors'));
    if (c) next[id] = c;
    else delete next[id];
    setMenuPref('colors', Object.keys(next).length ? next : undefined);
  }
  function resetColours() {
    const before = menuPref('colors');
    ui.colourDraft = null;
    setMenuPref('colors', undefined);
    toast('The menu has the theme\'s colours again.', [{ label: 'Undo', run: () => setMenuPref('colors', before) }]);
  }
  // Warns when the text would be hard to read on the background (or the accent hard to see on it).
  function colourWarnShow() {
    const el = ui.colourWarn;
    if (!el) return;
    const own = Object.keys(shownColours()).length > 0;
    const now = liveColours();
    const text = contrastOf(now.fg, now.bg);
    const acc = contrastOf(now.acc, now.bg);
    const say = [];
    if (own && text < 4.5) say.push('The text and the background are too alike to read easily (' + (Math.floor(text * 10) / 10) + ' to 1; 4.5 or more reads well). Pick a lighter or darker colour for one of them.');
    if (own && acc < 1.6) say.push('The accent is hard to see on this background, so switches and buttons may not stand out.');
    el.textContent = say.join(' ');
    el.hidden = !say.length;
  }
  function resetMenuSettings() {
    const before = copyJson(settings.menu || {});
    const put = (m) => {
      changeSettings((st) => {
        st.menu = m;
      });
      menuPlace();
    };
    ui.colourDraft = null;
    put({});
    toast('Menu settings are back as Kit comes.', [{ label: 'Undo', run: () => put(before) }]);
  }

  // The tools in the order they are listed, to drag (by the handle) or move with the arrows.
  function orderList() {
    const list = h('div', { class: 'olist', 'data-order-list': '' });
    const save = () => setMenuPref('order', Array.from(list.children).map((r) => r.getAttribute('data-order')));
    const all = orderedTools(true);
    all.forEach((def, i) => {
      const row = h('div', { class: 'orow', 'data-order': def.id });
      const move = (by) => {
        const sib = by < 0 ? row.previousElementSibling : row.nextElementSibling;
        if (!sib) return;
        if (by < 0) list.insertBefore(row, sib);
        else list.insertBefore(sib, row);
        save();
      };
      row.append(
        h('span', { class: 'ohandle', title: 'Drag to move', onpointerdown: (e) => orderDrag(e, row, list, save) }, icon(I.grip, 15)),
        h('span', { class: 'grow oname', text: toolName(def) }),
        h('button', { class: 'ib', type: 'button', title: 'Move up', 'data-move': 'up', disabled: i === 0, onclick: () => move(-1) }, icon(I.up, 14)),
        h('button', { class: 'ib', type: 'button', title: 'Move down', 'data-move': 'down', disabled: i === all.length - 1, onclick: () => move(1) }, icon(I.down, 14))
      );
      list.append(row);
    });
    return list;
  }
  // Dragging a tool's row by its handle: real presses and moves only; the order is saved when it is let go. The
  // list (which stays put while its rows move) holds on to the mouse until then.
  function orderDrag(e, row, list, save) {
    if (!e.isTrusted || e.button !== 0) return;
    evPrevent(e);
    const id = e.pointerId;
    try {
      list.setPointerCapture(id);
    } catch (_) {}
    row.classList.add('drag');
    ui.root.classList.add('dragging');
    const move = (ev) => {
      if (!ev.isTrusted || ev.pointerId !== id) return;
      let before = null;
      for (const r of list.children) {
        if (r === row) continue;
        const b = r.getBoundingClientRect();
        if (ev.clientY < b.top + b.height / 2) {
          before = r;
          break;
        }
      }
      if (before ? before !== row.nextElementSibling : list.lastElementChild !== row) list.insertBefore(row, before);
    };
    const end = (ev) => {
      if (!ev.isTrusted || ev.pointerId !== id) return;
      list.removeEventListener('pointermove', move);
      list.removeEventListener('pointerup', end);
      list.removeEventListener('pointercancel', end);
      try {
        list.releasePointerCapture(id);
      } catch (_) {}
      row.classList.remove('drag');
      ui.root.classList.remove('dragging');
      save();
    };
    list.addEventListener('pointermove', move);
    list.addEventListener('pointerup', end);
    list.addEventListener('pointercancel', end);
  }

  // Every shortcut in one list: the menu's own, then each tool's (built-in and your own), with a warning on any
  // two that are the same keys. Keys for when the menu is open only clash with each other.
  function shortcutClashes() {
    const seen = [];
    const out = new Map(); // "tool:key" -> the other one's name
    for (const def of allTools()) {
      if (!toolState(def).on) continue;
      for (const k of def.keys || []) for (const c of combosFor(def, k)) seen.push({ def, k, c, menu: !!k.menu });
    }
    for (const c of menuKeys()) seen.push({ def: null, k: null, c, menu: false });
    const nameOf = (x) => (x.def ? toolName(x.def) + ': ' + x.k.label : 'Open the Kit menu');
    const idOf = (x) => (x.def ? x.def.id + ':' + x.k.id : 'menu');
    for (let i = 0; i < seen.length; i++) {
      for (let j = i + 1; j < seen.length; j++) {
        const a = seen[i];
        const b = seen[j];
        if (a.menu !== b.menu || idOf(a) === idOf(b) || !sameKeys(a.c, b.c)) continue;
        if (!out.has(idOf(a))) out.set(idOf(a), nameOf(b));
        if (!out.has(idOf(b))) out.set(idOf(b), nameOf(a));
      }
    }
    return out;
  }
  const sameKeys = (a, b) => a.code === b.code && !!a.alt === !!b.alt && !!a.shift === !!b.shift && !!a.ctrl === !!b.ctrl && !!a.meta === !!b.meta;
  function shortcutList() {
    const clash = shortcutClashes();
    const warn = (id) => (clash.has(id) ? h('div', { class: 'clash', text: 'Same keys as ' + clash.get(id) + '. Only one of them will work.' }) : null);
    const capturing = ui.capture && ui.capture.menu;
    const own = !!menuPref('keys');
    const out = [];
    if (clash.size) out.push(h('div', { class: 'clash big', 'data-clashes': String(clash.size) }, clash.size === 2 ? 'Two shortcuts are the same keys. Change one of them.' : clash.size + ' shortcuts share keys with another. Change them so each is different.'));
    out.push(
      h(
        'div',
        { class: 'line' },
        h('span', { class: 'grow', text: 'Open the Kit menu' }),
        h('button', {
          class: 'keychip' + (capturing ? ' cap' : ''),
          type: 'button',
          'data-menu-key': '',
          title: 'Click, then press the keys you want (with Alt, Ctrl or Cmd). Esc cancels.',
          text: capturing ? 'Press keys…' : combosLabel(menuShown()),
          onclick: () => {
            ui.capture = capturing ? null : { menu: true };
            renderMenu();
          },
        }),
        own ? h('button', { class: 'b small', type: 'button', 'data-menu-key-back': '', title: 'Back to ' + combosLabel(IS_MAC ? [MENU_KEYS[1], MENU_KEYS[0]] : MENU_KEYS), onclick: () => setMenuPref('keys', undefined) }, 'Default') : null
      ),
      warn('menu')
    );
    for (const def of orderedTools().concat(userTools.defs())) {
      if (!(def.keys || []).length) continue;
      out.push(h('div', { class: 'kgroup' }, h('span', { text: toolName(def) }), toolState(def).on ? null : h('span', { class: 'tag', text: 'off' })));
      for (const k of def.keys) {
        const line = keyLine(def, k);
        line.setAttribute('data-key', def.id + ':' + k.id);
        out.push(line, warn(def.id + ':' + k.id));
      }
    }
    out.push(h('div', { class: 'note', text: 'Click a shortcut, then press the keys you want. Backspace removes a tool\'s shortcut. Esc cancels.' }));
    return out.filter(Boolean);
  }

  // The "Use on <this site>" switch of a tool's part of the menu (and the command palette's "Switch … for this
  // site"). A tool that runs only on sites you choose is added to or taken off that list; any other tool is
  // switched off for this site, or back on.
  function useHere(def, v) {
    changeSettings((x) => {
      const t = toolSlot(x, def.id);
      if (def.siteMode === 'optin') t.sitesOn = v ? withItem(t.sitesOn, HOST) : without(t.sitesOn, HOST);
      t.sitesOff = v ? without(t.sitesOff, HOST) : withItem(t.sitesOff, HOST);
    });
  }

  // One shortcut in a tool's part of the menu: its label, and a chip to click and press new keys on.
  function keyLine(def, k) {
    const combo = combosFor(def, k);
    const capturing = ui.capture && ui.capture.tool === def.id && ui.capture.key === k.id;
    return h(
      'div',
      { class: 'line' },
      h('span', { class: 'grow', text: k.label }),
      h('button', {
        class: 'keychip' + (capturing ? ' cap' : combo.length ? '' : ' none'),
        type: 'button',
        title: 'Click, then press the keys you want. Backspace removes the shortcut. Esc cancels.',
        text: capturing ? 'Press keys…' : combo.length ? combosLabel(combo) : 'none',
        onclick: () => {
          ui.capture = capturing ? null : { tool: def.id, key: k.id };
          renderMenu();
        },
      })
    );
  }

  // One of a tool's buttons. An action may also say  on(ctx)  (true draws the button as switched on) and
  // text(ctx)  (what the button reads right now). When the tool has a "menu key" with the same id as the action
  // (a key that works while the menu is open), that key is shown on the button as a hint.
  function actionButton(def, a, ctx) {
    let on = false;
    let text = a.label;
    try {
      if (typeof a.on === 'function') on = !!a.on(ctx);
      if (typeof a.text === 'function') text = a.text(ctx) || a.label;
    } catch (_) {}
    const key = (def.keys || []).find((k) => k.menu && k.id === a.id);
    const combo = key ? combosFor(def, key)[0] : null;
    return h('button', { class: 'b' + (on ? ' on' : ''), type: 'button', 'data-action': a.id, title: a.label, onclick: () => {
        kitUse(def.id);
        a.run(ctx);
      } }, h('span', { text }), combo ? h('kbd', { text: comboLabel(combo), title: 'Works while this menu is open' }) : null);
  }

  // Extra pieces of the menu that other core files add. Each entry is a function returning a node, a list of nodes,
  // or nothing. `top` sits directly under the site row; `bottom` comes after the tools.
  const menuExtras = { top: [], bottom: [] };
  function menuPieces(list) {
    const out = [];
    for (const make of list) {
      try {
        for (const node of [make()].flat(3)) if (node) out.push(node);
      } catch (err) {
        console.error('[Kit] a piece of the menu failed:', err);
      }
    }
    return out;
  }

  // A box you can type text into (not a tick box, a list or a button).
  const isTextBox = (el) => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|file|color|range|image|hidden)$/.test(el.type)));
  // The box being typed in right now, if it is in the menu: itself, what is in it, and where the cursor is.
  function menuTyping() {
    const el = uiActive();
    if (!isTextBox(el) || el._done || !ui.menuBody.contains(el)) return null; // _done: its text has just been saved
    const at = { el, keep: el.getAttribute('data-keep'), text: el.value, from: null, to: null };
    try {
      at.from = el.selectionStart;
      at.to = el.selectionEnd;
    } catch (_) {}
    return at;
  }
  // After a redraw: the same box if it is still there, else the new box with the same data-keep name. It gets
  // the cursor back, and the text that had been typed but not yet saved.
  function menuTypeOn(at) {
    let el = at.el.isConnected ? at.el : null;
    if (!el && at.keep) {
      el = Array.from(ui.menuBody.querySelectorAll('[data-keep]')).find((x) => x.getAttribute('data-keep') === at.keep && isTextBox(x)) || null;
      if (el && el.value !== at.text) el.value = at.text;
    }
    if (!el) return;
    el.focus({ preventScroll: true });
    try {
      if (at.from !== null && at.to !== null) el.setSelectionRange(at.from, at.to);
    } catch (_) {}
  }

  function renderMenu() {
    if (!ui.menuOpen || !ui.menuBody) return;
    const scroll = ui.menuBody.scrollTop;
    const typingIn = menuTyping();
    const paused = kitPausedHere();
    const was = ui.drawing;
    ui.drawing = true; // boxes that are taken away below are being redrawn, not left
    try {
      drawMenu(paused);
    } finally {
      ui.drawing = was;
    }
    ui.menuBody.scrollTop = scroll;
    if (typingIn) menuTypeOn(typingIn); // a box being typed in keeps its text and its cursor
  }
  function drawMenu(paused) {
    menuLook();
    if (ui.page === 'settings') return ui.menuBody.replaceChildren(...drawSettings(), h('div', { class: 'kitver', text: 'Kit version ' + KIT_VERSION }));
    const searching = menuWords().length > 0;
    const matched = orderedTools().filter((d) => menuMatch(d));
    // While searching, every tool that matches is listed together, those in the background section too.
    const found = searching ? matched : matched.filter((d) => !inBackground(d));
    const bottom = menuPieces(menuExtras.bottom); // your own tools (filtered by the search as well)
    const settingsHit = searching && hasWords(MENU_SETTINGS_WORDS, menuWords());
    // (Empty places are left out: given to replaceChildren as they are, they would show as the word "null".)
    const parts = [
      // While searching, only the tools that match are shown (and the menu's settings, if they match).
      searching
        ? null
        : h(
            'div',
            { class: 'siterow' },
            switchEl(!paused, 'Switch every Kit tool off for this site', (v) =>
              changeSettings((x) => {
                x.pausedSites = v ? without(x.pausedSites, HOST) : withItem(x.pausedSites, HOST);
              })
            ),
            h('span', { text: paused ? 'Kit is paused on this site' : 'Kit is on for this site' })
          ),
      ...(searching ? [] : menuPieces(menuExtras.top)),
      searching ? null : suggestRow(),
      ...[toolList(found.map(toolRow))].flat(),
      ...bottom,
      searching ? null : bgSection(matched.filter(inBackground)),
      settingsHit ? h('button', { class: 'b mfind-set', type: 'button', 'data-open-settings': '', onclick: () => menuPage('settings') }, icon(I.gear, 14), 'Menu settings: look, behaviour and shortcuts') : null,
      searching && !found.length && !bottom.length && !settingsHit ? h('div', { class: 'note mnone', text: 'Nothing matches “' + ui.query.trim() + '”. Try another word, or clear the search.' }) : null,
      h('div', { class: 'kitver', text: 'Kit version ' + KIT_VERSION }),
    ];
    ui.menuBody.replaceChildren(...parts.filter((x) => x !== null && x !== undefined && x !== false));
  }

  // A tool's count on its row, tile or card ("12×"), and a pin if it is pinned to the top. Quiet, and left out when
  // the person switched the counts off in Menu settings (the pin stays).
  function useTag(def) {
    const n = menuPref('counts') ? useInfo(def.id).n : 0;
    const pin = isPinned(def);
    if (!n && !pin) return null;
    return h('span', { class: 'tuses', 'data-uses-tag': '', title: (n ? 'Used ' + n + (n === 1 ? ' time' : ' times') : '') + (pin ? (n ? ', pinned to the top' : 'Pinned to the top') : '') }, pin ? icon(I.pin, 11) : null, n ? n + '×' : null);
  }
  // "Suggested here" (since 1.43.0): up to 3 tools used most on this site, tools in the background section left
  // out. A tool needs 3 uses here, some of them lately, so the row stays away until there is enough to go on. A click
  // opens the tool's part of the menu.
  function suggestRow() {
    const picks = allTools()
      .filter((d) => !inBackground(d) && toolState(d).on)
      .map((d) => ({ d, here: useInfo(d.id).here }))
      .filter((x) => x.here[0] >= 3 && x.here[1] >= 1.5) // 3 uses here, and not all of them long ago
      .sort((a, b) => b.here[1] - a.here[1] || b.here[0] - a.here[0])
      .slice(0, 3);
    if (!picks.length) return null;
    return h(
      'div',
      { class: 'suggest', 'data-suggest': '' },
      h('span', { class: 'suggest-h', text: 'Suggested here' }),
      picks.map((x) =>
        h('button', { class: 'b sugg', type: 'button', 'data-suggest-tool': x.d.id, title: 'Open ' + toolName(x.d) + ' (used ' + x.here[0] + ' times on ' + HOST + ')', onclick: () => {
            kitUse(x.d.id);
            if (x.d.user && userTools.open) userTools.open(x.d.id);
            else ui.open.add(x.d.id);
            renderMenu();
            menuScrollTo(x.d.id);
          },
        }, toolName(x.d))
      )
    );
  }
  // "Working in the background (N)" (since 1.43.0): the tools that mostly work by themselves, built-in and the
  // person's own, A to Z (pinned first), in a section at the bottom that opens and closes with a click. Each keeps
  // its switch, its Settings box and its buttons.
  function bgSection(defs) {
    const items = defs.map((d) => ({ def: d, row: () => toolRow(d) })).concat(userTools.background ? userTools.background() : []);
    if (!items.length) return null;
    const open = bgShown();
    const flip = () => {
      ui.bgPeek = false;
      writeJson(BG_KEY, !open);
      renderMenu();
    };
    return h(
      'section',
      { class: 'bgsec' + (open ? ' open' : ''), 'data-bg-section': '' },
      h('button', { class: 'bghead', type: 'button', 'aria-expanded': String(open), title: open ? 'Close this section' : 'Tools that mostly work by themselves', onclick: flip }, h('span', { class: 'ib chev' }, icon(I.chev, 14)), h('span', { class: 'grow', text: 'Working in the background (' + items.length + ')' })),
      open ? h('div', { class: 'note bgnote', text: 'These tools mostly work by themselves. Each keeps its switch, settings and buttons. "Move to main list" in a tool\'s Settings box takes it out of here.' }) : null,
      open ? toolList(rankTools(items, (x) => x.def, true).map((x) => x.row())) : null
    );
  }

  // The tools' rows as the person chose to see them (since 1.26.0): a list, or tiles in a grid (small: name and
  // switch; gallery: larger, with the description too). A tool whose part is open takes the grid's whole width.
  function toolList(rows) {
    const view = menuPref('view');
    return view === 'list' ? rows : h('div', { class: 'tgrid', 'data-view': view }, rows);
  }

  /* ---- every command Kit can carry out right now (since 1.20.0, for the command palette) ----
     Read fresh from the registry each time, so a new tool, or one of your own, shows up by itself. Each command runs
     through exactly what the menu or the key would use: an action's run(ctx) as its button calls it, a shortcut's
     handler as a key handed up from a frame calls it (with no event), useHere() for the site switch and openMenu()
     for "Open … in the menu". Call it only on real input. */
  // Other core parts add commands of their own here: { id, label, run, ok(), covers: [ids it stands in for] }.
  const coreCommands = [];
  // kitCommands(skipToolId) gives [{ id, label, hint, run }]; id stays the same from page to page.
  function kitCommands(skip) {
    const out = [];
    const covered = new Set();
    // tool: the tool a command belongs to, whose use it counts (since 1.43.0).
    const add = (id, label, run, hint, tool) => {
      const go = tool
        ? () => {
            kitUse(tool);
            return run();
          }
        : run;
      if (!covered.has(id) && !out.some((c) => c.id === id)) out.push({ id, label: String(label), hint: hint || '', run: go });
    };
    add('core:menu', 'Open the Kit menu', () => openMenu(), combosLabel(menuShown()));
    add('core:windows', 'Put Kit\'s windows back where they started', () => winResetAll());
    for (const c of coreCommands) {
      let ok = true;
      try {
        ok = !c.ok || !!c.ok();
      } catch (_) {
        ok = false;
      }
      for (const id of c.covers || []) covered.add(id);
      if (ok) add(c.id, c.label, c.run, c.hint);
    }
    // The tools running on this page (yours too, as in fireKey): their buttons, then their shortcuts.
    for (const bag of Array.from(running.values()).concat(Array.from(userTools.bags.values()))) {
      const def = bag.def;
      if (def.id === skip) continue;
      const ctx = def.user ? null : bag.ctx; // your own tools' buttons are drawn with no ctx in the menu as well
      for (const a of def.actions || []) add('act:' + def.id + ':' + a.id, toolName(def) + ': ' + a.label, () => a.run(ctx), '', def.id);
      for (const k of def.keys || []) {
        const fn = k.menu ? null : bag.keys.get(k.id); // a menu key belongs with the menu (its action is listed above)
        if (!fn) continue;
        if (k.when) {
          let ok = false;
          try {
            ok = !!k.when(bag.ctx);
          } catch (_) {}
          if (!ok) continue; // a key that only applies at certain moments (a video playing, say) and not now
        }
        add('key:' + def.id + ':' + k.id, toolName(def) + ': ' + k.label, () => fn(), def.user ? '' : combosLabel(combosFor(def, k)), def.id);
      }
    }
    // Every built-in tool that is switched on: its site switch, and its part of the menu.
    for (const def of tools) {
      if (def.id === skip) continue;
      const st = toolState(def);
      if (st.on) add('site:' + def.id, 'Switch ' + toolName(def) + (st.here ? ' off' : ' on') + ' for this site', () => useHere(def, !st.here));
      add('menu:' + def.id, 'Open ' + toolName(def) + ' in the menu', () => openMenu(def.id), '', def.id);
    }
    return out;
  }

  let gmIds = [];
  let gmKey = '';
  function syncGmMenu() {
    if (!IS_TOP || typeof GM_registerMenuCommand !== 'function') return;
    const key = String(kitPausedHere()) + combosLabel(menuShown());
    if (key === gmKey) return;
    if (gmIds.length) {
      if (typeof GM_unregisterMenuCommand !== 'function') return;
      for (const id of gmIds) {
        try {
          GM_unregisterMenuCommand(id);
        } catch (_) {}
      }
      gmIds = [];
    }
    gmKey = key;
    gmIds.push(GM_registerMenuCommand('Open the Kit menu  (' + (IS_MAC ? combosLabel(menuShown()) : comboLabel(menuKeys()[0])) + ')', toggleMenu));
    gmIds.push(GM_registerMenuCommand('Put Kit\'s windows back where they started', winResetAll));
    gmIds.push(
      GM_registerMenuCommand(kitPausedHere() ? 'Resume Kit on this site' : 'Pause Kit on this site', () =>
        changeSettings((x) => {
          x.pausedSites = kitPausedHere() ? without(x.pausedSites, HOST) : withItem(x.pausedSites, HOST);
        })
      )
    );
  }

  /* ══════════════════════════════════════════════════════════════════════
     CORE 5. Keyboard shortcuts
     ══════════════════════════════════════════════════════════════════════ */
  // Kit's interface is closed, so seen from the window every event from inside it looks as if it happened on the
  // <kit-ui> element itself: that is how to tell "from Kit's own interface", and the box being typed in is the one
  // with the cursor in it. (Looking down the event's path, composedPath(), shows nothing inside Kit any more.)
  const uiActive = () => (ui.shadow ? safeApply(safeActive, ui.shadow, []) : null);
  const fromUi = (e) => {
    if (!ui.host) return false;
    const t = evTarget(e);
    return t === ui.host || (!!t && t.nodeType > 0 && ui.shadow.contains(t));
  };
  const isField = (t) => !!t && t.nodeType === 1 && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
  function isTyping(e) {
    const t = evTarget(e);
    if (ui.host && t === ui.host) return isField(uiActive());
    return isField(e.composedPath ? e.composedPath()[0] : t);
  }
  // The box of Kit's own that a real key press or bit of typing is going into, or null. This decides whether the
  // site may hear what you type (your API key included), so it uses nothing but Kit's own copies from CORE 0.
  function uiTyping(e) {
    if (!ui.host || !e.isTrusted || evTarget(e) !== ui.host) return null;
    const a = uiActive();
    if (!a) return null;
    try {
      const tag = safeApply(safeTagName, a, []);
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || safeApply(safeEditable, a, []) === true ? a : null;
    } catch (_) {
      return null;
    }
  }
  const sameCombo = (e, c) => !!c && e.code === c.code && !!c.alt === e.altKey && !!c.shift === e.shiftKey && !!c.ctrl === e.ctrlKey && !!c.meta === e.metaKey;
  const held = new Set(); // keys we took; their key-up is kept from the site too
  // Things a tool wants done once a key that Kit took has come up again (ctx.afterKey). The case: Enter saves
  // something in one of Kit's boxes and the cursor should then go back into a frame. Moved there at once, the
  // frame's page would hear Enter come up without ever having heard it go down.
  const onceUp = new Map(); // key code -> [what to do]
  function afterKey(e, fn) {
    if (!e || e.type !== 'keydown' || !held.has(e.code)) return void fn();
    onceUp.set(e.code, (onceUp.get(e.code) || []).concat(fn));
  }
  function keysUp(code) {
    for (const c of code === null ? Array.from(onceUp.keys()) : [code]) {
      const list = onceUp.get(c) || [];
      onceUp.delete(c);
      for (const fn of list) {
        try {
          fn();
        } catch (err) {
          console.error('[Kit] a tool failed after a key came up:', err);
        }
      }
    }
  }
  // While one of the browser's own pop-up lists is open, the page is not shown the keys that go down. So when a
  // choice is made from one of Kit's lists with Enter, the page sees that key come up without ever having seen it
  // go down, and by then the list may have been redrawn from under it. That one key-up is "owed" to Kit and is
  // kept from the site. A key that really goes down again cancels it.
  const owed = new Map(); // key code -> when the choice was made
  const swallow = (e) => {
    evPrevent(e);
    evStopNow(e);
    if (e.type === 'keydown') held.add(e.code);
  };

  // Modes: a tool that has taken the keyboard and mouse for a job of its own (hide mode, say) with ctx.modal().
  // The latest one to ask is the one that is handed keys, mouse moves and clicks first.
  const modes = [];
  function tellMode(what, e) {
    const mode = modes.length ? modes[modes.length - 1] : null;
    if (!mode || typeof mode[what] !== 'function') return;
    try {
      mode[what](e);
    } catch (err) {
      console.error('[Kit] ' + mode.bag.def.id + ' could not handle the mouse:', err);
    }
  }

  const escStack = [];
  const escOwner = new WeakMap(); // an Esc handler -> the tool (or 'menu') whose panel it closes
  function pushEsc(fn, owner) {
    if (owner) escOwner.set(fn, owner);
    escStack.push(fn);
    return () => {
      const i = escStack.lastIndexOf(fn);
      if (i >= 0) escStack.splice(i, 1);
    };
  }

  function captureKey(e) {
    swallow(e);
    if (/^(Shift|Control|Alt|Meta)(Left|Right)$/.test(e.code)) return; // wait for the real key
    const cap = ui.capture;
    ui.capture = null;
    if (e.key === 'Escape') return renderMenu();
    if (cap.menu) return captureMenuKey(e);
    const every = allTools();
    const def = every.find((t) => t.id === cap.tool);
    if (!def) return renderMenu();
    const combo = e.key === 'Backspace' || e.key === 'Delete' ? null : { code: e.code, alt: e.altKey, shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey };
    if (combo) {
      if (menuKeys().some((m) => sameCombo(e, m))) {
        toast('Those keys open this menu. Pick others.');
        return renderMenu();
      }
      // Your own tools only ever get shortcuts with Alt, Ctrl or Cmd in them: a single key is text on every site.
      if (def.user && !combo.alt && !combo.ctrl && !combo.meta) {
        toast('Your own tools need Alt, Ctrl or Cmd in a shortcut. Pick others.');
        return renderMenu();
      }
      const mine = (def.keys || []).find((k) => k.id === cap.key);
      for (const other of every) {
        for (const k of other.keys || []) {
          if (other.id === def.id && k.id === cap.key) continue;
          if (!!k.menu !== !!(mine && mine.menu)) continue; // a key for when the menu is open never gets in the way of an everyday one
          if (combosFor(other, k).some((c) => sameCombo(e, c)) && toolState(other).on) {
            toast('Already used by ' + toolName(other) + ' (' + k.label + ').');
            return renderMenu();
          }
        }
      }
    }
    changeSettings((st) => {
      const t = toolSlot(st, def.id);
      (t.keys || (t.keys = {}))[cap.key] = combo;
    });
  }

  // A new shortcut for the menu itself (from the menu's settings). It needs Alt, Ctrl or Cmd, and may not be one a
  // tool that is switched on uses. Backspace puts the shortcut Kit came with back.
  function captureMenuKey(e) {
    if (e.key === 'Backspace' || e.key === 'Delete') return setMenuPref('keys', undefined);
    const combo = { code: e.code, alt: e.altKey, shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey };
    if (!okMenuCombo(combo)) {
      toast('The menu\'s shortcut needs Alt, Ctrl or Cmd in it. Pick others.');
      return renderMenu();
    }
    for (const other of allTools()) {
      for (const k of other.keys || []) {
        if (k.menu || !toolState(other).on) continue;
        if (combosFor(other, k).some((c) => sameCombo(e, c))) {
          toast('Already used by ' + toolName(other) + ' (' + k.label + ').');
          return renderMenu();
        }
      }
    }
    setMenuPref('keys', MENU_KEYS.some((m) => sameCombo(e, m)) ? undefined : [combo]);
  }

  function onKeyDown(e) {
    owed.delete(e.code);
    if (winKey(e)) return; // Esc while a window is being dragged
    if (ui.capture) return captureKey(e);
    if (IS_TOP && menuKeys().some((c) => sameCombo(e, c))) {
      swallow(e);
      if (!e.repeat) toggleMenu();
      return;
    }
    if (relayMenu(e)) return; // in a frame: the menu is in the window at the top, so the key is handed up
    const inUi = fromUi(e);
    const typing = isTyping(e);
    if (inUi && typing) {
      // Typing in Kit's own boxes must never set off the site's keyboard shortcuts.
      evStopNow(e);
      held.add(e.code);
      const t = uiActive();
      if (e.key === 'Enter' && !e.shiftKey && t._enter && !e.isComposing) {
        // (isComposing: this Enter only accepts text being put together with an input method)
        evPrevent(e);
        t._enter(e);
      } else if (e.key === 'Escape') {
        evPrevent(e);
        if (t._esc) t._esc(e);
        else t.blur();
      } else if (e.altKey || e.ctrlKey || e.metaKey) ownKey(e, t);
      else if (t._key && !e.isComposing && t._key(e) === true) evPrevent(e); // a box may use a key such as ↑ or ↓ itself
      return;
    }
    const pressing = inUi && (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab'); // working one of Kit's buttons by keyboard
    // "Menu keys" (declared with menu: true) work only while the menu is open, and are looked at before every other
    // shortcut, so a single letter there beats the same letter anywhere else.
    if (ui.menuOpen && fireKey(e, true, typing || pressing, null)) return;
    // Then a tool in a mode of its own (hide mode, say) is asked. What it answers:
    //   true     it used the key: the site neither hears it nor acts on it
    //   'typed'  it is text going into the page at the tool's bidding: the browser types it, the site hears nothing
    //   'free'   not used, and the mode is resting: every other shortcut works as if there were no mode
    //   else     not used: the key carries on, but no other tool's single-key shortcut fires while the mode is on
    const mode = modes.length ? modes[modes.length - 1] : null;
    let quiet = false;
    if (mode && mode.key) {
      let used;
      try {
        used = mode.key(e);
      } catch (err) {
        console.error('[Kit] ' + mode.bag.def.id + ' could not handle a key:', err);
      }
      if (used === true) return swallow(e);
      if (used === 'typed') {
        evStopNow(e);
        held.add(e.code);
        return;
      }
      quiet = used !== 'free';
    }
    if (e.key === 'Escape' && escStack.length && !e.altKey && !e.ctrlKey && !e.metaKey) {
      // The latest Esc wins, unless its panel is minimized: then the one before it, or the site, hears Esc.
      for (let i = escStack.length - 1; i >= 0; i--) {
        if (miniQuiet(escOwner.get(escStack[i]))) continue;
        swallow(e);
        escStack[i]();
        return;
      }
    }
    if (fireKey(e, false, typing || inUi, quiet ? mode.bag : null)) return;
    if (relayTool(e)) return; // in a frame: a shortcut of a tool that lives in the top window is handed up
    if (pressing) {
      evStopNow(e);
      held.add(e.code);
    }
  }
  // While you type in a box that belongs to a tool (one of its floating pieces, or its part of the menu), that
  // tool's own shortcuts still work, so that the keys which opened a panel also close it. Only shortcuts with Alt,
  // Ctrl or Cmd in them: a single key is text there. Every other tool's shortcuts stay silent, as before.
  function ownKey(e, box) {
    const home = box && box.closest ? box.closest('[data-tool]') : null;
    const bag = home ? running.get(home.getAttribute('data-tool')) : null;
    if (!bag) return false;
    for (const k of bag.def.keys || []) {
      const combo = k.menu ? null : combosFor(bag.def, k).find((c) => sameCombo(e, c));
      const fn = combo && (combo.alt || combo.ctrl || combo.meta) ? bag.keys.get(k.id) : null;
      if (!fn) continue;
      if (k.when) {
        let ok = false;
        try {
          ok = !!k.when(bag.ctx, e);
        } catch (_) {}
        if (!ok) continue;
      }
      swallow(e);
      if (!e.repeat) {
        kitUse(bag.def.id);
        try {
          fn(e);
        } catch (err) {
          console.error('[Kit] ' + bag.def.id + ' shortcut failed:', err);
        }
      }
      return true;
    }
    return false;
  }
  // Looks for a declared shortcut that fits this key press and sets it off. Returns true if one fired.
  //   menuKeys  look at the keys that work only while the menu is open (true), or at all the others (false)
  //   busy      you are typing: single keys stay silent
  //   only      a tool is in a mode of its own: no other tool's single key fires
  function fireKey(e, menuKeys, busy, only) {
    for (const bag of Array.from(running.values()).concat(Array.from(userTools.bags.values()))) {
      for (const k of bag.def.keys || []) {
        if (!!k.menu !== menuKeys) continue;
        const combo = combosFor(bag.def, k).find((c) => sameCombo(e, c));
        if (!combo) continue;
        const plain = !combo.alt && !combo.ctrl && !combo.meta;
        if (plain && (busy || (only && bag !== only))) continue; // single keys never fire while you are typing
        const fn = bag.keys.get(k.id);
        if (!fn) continue;
        if (k.when) {
          let ok = false;
          try {
            ok = !!k.when(bag.ctx, e);
          } catch (_) {}
          if (!ok) continue;
        }
        swallow(e);
        if (!e.repeat) kitUse(bag.def.id);
        if (!e.repeat || k.repeat) {
          try {
            fn(e);
          } catch (err) {
            console.error('[Kit] ' + bag.def.id + ' shortcut failed:', err);
          }
        }
        return true;
      }
    }
    return false;
  }
  /* ---- shortcuts pressed where the top window cannot hear them ----
     1. Inside an embedded frame that Kit runs in (a video player, an embedded document, a sign-in box): the
        frame's own Kit catches the key and hands it up through Tampermonkey's saved values. A page cannot write
        to those, so it cannot fake a key press this way; messages and events between frames are never used.
     2. Inside a blank frame that the page fills in by itself (most rich text editors are one): Tampermonkey runs
        nothing in there, so the Kit of the window that holds the frame listens inside it (see hearFrame). */
  const RELAY_KEY = 'kit:relay'; // { at: when, n: a random name for this one press, tool, key }
  const helperKey = (e) => /^(Shift|Control|Alt|Meta)(Left|Right)$/.test(e.code);
  // The site of the window at the top, as far as a frame can tell; null if it cannot.
  function topHost() {
    try {
      return (window.top.location.hostname || 'local-file').replace(/^www\./, '');
    } catch (_) {}
    try {
      const o = location.ancestorOrigins;
      if (o && o.length) return (new URL(o[o.length - 1]).hostname || 'local-file').replace(/^www\./, '');
    } catch (_) {}
    return null;
  }
  function relaySend(e, tool, key) {
    swallow(e); // the frame's page hears neither the key nor its key-up
    if (!e.repeat) writeJson(RELAY_KEY, { at: Date.now(), n: Math.random().toString(36).slice(2), tool, key });
    return true;
  }
  // In a frame: Kit's menu shortcut.
  function relayMenu(e) {
    return !IS_TOP && menuKeys().some((c) => sameCombo(e, c)) && relaySend(e, '', 'menu');
  }
  // In a frame: a shortcut of a tool that runs in the top window only. Never a single key: it must have Alt, Ctrl
  // or Cmd in it. The frame hands it up only if that tool would be running at the top, as far as it can tell.
  function relayTool(e) {
    if (IS_TOP || !(e.altKey || e.ctrlKey || e.metaKey) || helperKey(e)) return false;
    settings = loadSettings(); // this frame may not have heard of a change made in the top window
    const host = topHost();
    for (const def of tools) {
      if (def.frames) continue; // that tool runs in this frame itself
      if (host ? !toolState(def, host, true).active : !toolState(def).on) continue;
      for (const k of def.keys || []) {
        if (k.menu || k.when) continue;
        if (combosFor(def, k).some((c) => (c.alt || c.ctrl || c.meta) && sameCombo(e, c))) return relaySend(e, def.id, k.id);
      }
    }
    return false;
  }
  // In the top window: a shortcut a frame has handed up. It is acted on only if it is fresh, this window is the one
  // in use (another tab hears the same saved value and must do nothing), and it is a shortcut that would be
  // accepted right now. Then it does exactly what the key does when pressed in the top window.
  let relaySeen = '';
  function onRelay(raw) {
    if (!IS_TOP) return;
    let r = null;
    try {
      r = typeof raw === 'string' ? safeApply(safeParse, undefined, [raw]) : raw;
    } catch (_) {}
    if (!r || typeof r !== 'object' || typeof r.at !== 'number' || typeof r.n !== 'string' || r.n === relaySeen) return;
    if (Math.abs(Date.now() - r.at) > 1500 || !document.hasFocus() || ui.capture) return;
    relaySeen = r.n;
    if (r.tool === '' && r.key === 'menu') return toggleMenu();
    const bag = typeof r.tool === 'string' ? running.get(r.tool) : null;
    // Two kinds of hand-up. The usual one is for a tool that lives in the top window only: the frame's Kit caught
    // one of its shortcuts, which must have Alt, Ctrl or Cmd in it. The other ("own") comes from a tool that runs
    // in the frame as well and has dealt with the key there itself (ctx.handUp), single keys included; it is
    // accepted only for a shortcut that tool declared with handUp: true.
    const own = r.own === true;
    const k = bag && !!bag.def.frames === own ? (bag.def.keys || []).find((x) => x.id === r.key) : null;
    if (!k || k.menu) return;
    if (own ? k.handUp !== true : k.when || !combosFor(bag.def, k).some((c) => c.alt || c.ctrl || c.meta)) return;
    const fn = bag.keys.get(k.id);
    if (!fn) return;
    kitUse(bag.def.id);
    try {
      fn();
    } catch (err) {
      console.error('[Kit] ' + bag.def.id + ' shortcut failed:', err);
    }
  }

  // "Is there a Kit of your own in there?" A window that Kit runs in answers this made-up event by cancelling it
  // (see BOOT). The answer comes from a listener on that window, on purpose: when a page rewrites a frame from
  // scratch, every listener in it is wiped, the frame's Kit goes deaf, and the answer stops with it.
  const HERE = 'kit:here';
  function kitLives(win) {
    try {
      const probe = new Event(HERE, { cancelable: true });
      win.dispatchEvent(probe);
      return probe.defaultPrevented;
    } catch (_) {
      return false;
    }
  }
  const framesSeen = new WeakSet(); // frame elements that have been looked at
  const docsWatched = new WeakSet(); // documents of frames that are watched for being rewritten
  // Listens for Kit's shortcuts inside one frame of this window's own site (another site's frame cannot be
  // reached into, and has a Kit of its own). Safe to call again and again: adding the same listener twice does
  // nothing, and after the page rewrites the frame (which wipes every listener) this puts them back.
  function hearFrame(frame) {
    let win = null;
    let doc = null;
    try {
      win = frame.contentWindow;
      doc = frame.contentDocument;
    } catch (_) {}
    if (!win || !doc) return;
    win.addEventListener('keydown', onFrameKeyDown, true);
    win.addEventListener('keyup', onKeyOther, true);
    win.addEventListener('keypress', onKeyOther, true);
    if (docsWatched.has(doc)) return;
    docsWatched.add(doc);
    new MutationObserver((list) => {
      if (list.some((m) => m.target === doc)) hearFrame(frame); // the page has rewritten the frame
      hearFramesIn(list); // a frame inside the frame
    }).observe(doc, { childList: true, subtree: true });
  }
  function hearSoon(frame) {
    if (!framesSeen.has(frame)) {
      framesSeen.add(frame);
      frame.addEventListener('load', () => hearFrame(frame)); // a frame that is given something new to show
    }
    hearFrame(frame);
  }
  // Called with what was just added to a page: any frames among it are listened in on.
  function hearFramesIn(list) {
    for (const m of list) {
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.localName === 'iframe' || n.localName === 'frame') hearSoon(n);
        else if (n.firstElementChild) for (const f of n.getElementsByTagName('iframe')) hearSoon(f);
      }
    }
  }
  // A key press inside a frame, heard from the window that holds the frame. Only Kit's menu shortcut and
  // shortcuts with Alt, Ctrl or Cmd in them are looked at: single keys never are, because in a frame like a text
  // editor you are typing. If the frame has a working Kit of its own, the key is left to that one (it may be
  // first or second in line here; either way exactly one of the two deals with the key).
  function onFrameKeyDown(e) {
    if (!e.isTrusted || helperKey(e)) return;
    const menu = menuKeys().some((c) => sameCombo(e, c));
    if (!menu && !(e.altKey || e.ctrlKey || e.metaKey)) return;
    if (kitLives(e.currentTarget)) return;
    if (menu) {
      if (!IS_TOP) return void relaySend(e, '', 'menu');
      swallow(e);
      if (!e.repeat) toggleMenu();
      return;
    }
    if (fireKey(e, false, true, null)) return;
    relayTool(e);
  }

  function onKeyOther(e) {
    if (!e.isTrusted) return; // made up by a script: not ours to act on, and the site keeps it
    if (uiTyping(e) || held.has(e.code)) evStopNow(e);
    if (e.type !== 'keyup') return;
    held.delete(e.code);
    keysUp(e.code);
    if (owed.has(e.code)) {
      if (Date.now() - owed.get(e.code) < 2000) evStopNow(e);
      owed.delete(e.code);
    }
  }

  /* ══════════════════════════════════════════════════════════════════════
     CORE 6. Shared helpers for tools
     ══════════════════════════════════════════════════════════════════════ */
  // Copy plain text, or rich text with a plain fallback. Resolves true when it worked.
  async function copy(text, html) {
    if (html) {
      try {
        if (navigator.clipboard && window.ClipboardItem) {
          await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
          return true;
        }
      } catch (_) {}
    }
    try {
      if (typeof GM_setClipboard === 'function') {
        GM_setClipboard(text, 'text');
        return true;
      }
    } catch (_) {}
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {}
    return false;
  }

  function openTab(url) {
    try {
      if (typeof GM_openInTab === 'function') return GM_openInTab(url, { active: true, insert: true });
    } catch (_) {}
    window.open(url, '_blank', 'noopener');
  }

  function notify(title, text) {
    try {
      if (typeof GM_notification === 'function') return GM_notification({ title, text, timeout: 15000 });
    } catch (_) {}
    toast(title + (text ? ': ' + text : ''));
  }

  // Save a file. Resolves { ok: true } or { ok: false, error }.
  function download(url, name) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (r) => {
        if (!done) {
          done = true;
          resolve(r);
        }
      };
      try {
        if (typeof GM_download === 'function') {
          GM_download({ url, name, saveAs: false, onload: () => finish({ ok: true }), onerror: (err) => finish({ ok: false, error: (err && (err.error || err.details)) || 'failed' }), ontimeout: () => finish({ ok: false, error: 'timed out' }) });
          setTimeout(() => finish({ ok: false, error: 'timed out' }), 120000);
          return;
        }
      } catch (err) {
        return finish({ ok: false, error: String(err && err.message) });
      }
      try {
        if (new URL(url, location.href).origin !== location.origin) return finish({ ok: false, error: 'this file is on another site' });
        const a = h('a', { href: url, download: name || '' });
        (document.body || document.documentElement).append(a);
        a.click();
        a.remove();
        finish({ ok: true });
      } catch (err) {
        finish({ ok: false, error: String(err && err.message) });
      }
    });
  }

  // Save a piece of text as a file, through the browser's own download. The link sits inside Kit's closed corner
  // and is "clicked" by Kit itself, once, with an event that never leaves that corner: the page sees neither the
  // click nor the file. This is the one click Kit makes up (see the root guard in CORE 4).
  function saveFile(name, text, type) {
    ensureUi();
    const url = URL.createObjectURL(new Blob([String(text)], { type: type || 'text/plain' }));
    const a = h('a', { href: url, download: String(name || 'kit.txt'), hidden: true });
    ui.root.append(a);
    const click = new MouseEvent('click', { bubbles: false, cancelable: true, composed: false });
    ui.pass = click;
    try {
      a.dispatchEvent(click);
    } finally {
      ui.pass = null;
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
  }

  let audio = null;
  function beep() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = 'sine';
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.2, audio.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.45);
      o.connect(g);
      g.connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + 0.5);
    } catch (_) {}
  }

  // Strip tracking tags from an address. Anything the page needs to work is left alone.
  const TRACK_EXACT = new Set(['fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'mc_cid', 'mc_eid', 'igshid', 'igsh', '_hsenc', '_hsmi', '__hssc', '__hstc', '__hsfp', 'hsctatracking', 'mkt_tok', 'yclid', 'twclid', 'ttclid', 'li_fat_id', 'vero_id', 'vero_conv', 'oly_anon_id', 'oly_enc_id', 's_cid', 'ref_src', 'ref_url', 'srsltid', '_ga', '_gl', 'rb_clickid', 'wickedid', 'epik']);
  const TRACK_PREFIX = ['utm_', 'pk_', 'mtm_', 'stm_'];
  const TRACK_BY_SITE = [
    [/(^|\.)(youtube\.com|youtu\.be|spotify\.com)$/, ['si', 'pp', 'feature']],
    [/(^|\.)amazon\.[a-z.]+$/, ['ref_', 'ref', 'pf_rd_r', 'pf_rd_p', 'pd_rd_r', 'pd_rd_w', 'pd_rd_wg', 'pd_rd_i', 'qid', 'sr', 'crid', 'sprefix']],
    [/(^|\.)(twitter\.com|x\.com)$/, ['s', 't']],
  ];
  function cleanUrl(input) {
    let u;
    try {
      u = new URL(String(input), location.href);
    } catch (_) {
      return String(input);
    }
    if (!/^https?:$/.test(u.protocol) || !u.search) return u.href;
    const site = TRACK_BY_SITE.filter((r) => r[0].test(u.hostname)).flatMap((r) => r[1]);
    for (const name of Array.from(u.searchParams.keys())) {
      const low = name.toLowerCase();
      if (TRACK_EXACT.has(low) || TRACK_PREFIX.some((p) => low.startsWith(p)) || site.includes(name)) u.searchParams.delete(name);
    }
    return u.href.replace(/\?$/, '');
  }

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // fmtDate(date, 'long') "November 30, 2026"   'short' "Nov 30, 2026"   'iso' "2026-11-30"
  function fmtDate(d, style) {
    const x = d instanceof Date ? d : new Date(d);
    if (isNaN(x)) return '';
    if (style === 'iso') return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    const m = MONTHS[x.getMonth()];
    return (style === 'short' ? m.slice(0, 3) : m) + ' ' + x.getDate() + ', ' + x.getFullYear();
  }

  /* ---- point-and-click element picker: await ctx.pickElement('Click the part to watch') ---- */
  const picking = { on: false, base: null, depth: 0, resolve: null, off: null };
  function pickTarget() {
    let el = picking.base;
    for (let n = picking.depth; el && n > 0 && el.parentElement && el.parentElement !== document.body; n--) el = el.parentElement;
    return el;
  }
  function drawPick() {
    const el = picking.on ? pickTarget() : null;
    if (!el) {
      ui.pickbox.style.display = 'none';
      return;
    }
    const r = el.getBoundingClientRect();
    ui.pickbox.style.cssText = 'display:block;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
  }
  function endPick(result) {
    if (!picking.on) return;
    picking.on = false;
    if (picking.off) picking.off();
    ui.picktag.hidden = true;
    drawPick();
    const done = picking.resolve;
    picking.resolve = null;
    done(result || null);
  }
  function pickElement(label) {
    if (!IS_TOP) return Promise.resolve(null);
    ensureUi();
    if (picking.on) endPick(null);
    closeMenu();
    return new Promise((resolve) => {
      picking.on = true;
      picking.base = null;
      picking.depth = 0;
      picking.resolve = resolve;
      picking.off = pushEsc(() => endPick(null));
      ui.picktag.replaceChildren(h('span', { text: (label || 'Click something on the page') + '   ' }), h('kbd', { text: '↑' }), ' ', h('kbd', { text: '↓' }), h('span', { class: 'mute', text: ' bigger / smaller   ' }), h('kbd', { text: 'Esc' }), h('span', { class: 'mute', text: ' cancel' }));
      ui.picktag.hidden = false;
    });
  }
  function onPickMove(e) {
    if (!e.isTrusted) return;
    if (!picking.on) return tellMode('move', e); // a tool in a mode of its own follows the mouse itself
    const t = fromUi(e) ? null : e.target && e.target.nodeType === 1 && e.target !== document.documentElement && e.target !== document.body ? e.target : null;
    if (t !== picking.base) {
      picking.base = t;
      picking.depth = 0;
    }
    drawPick();
  }
  function onPickPointer(e) {
    if (!e.isTrusted) return;
    if (!picking.on) return tellMode('pointer', e); // ...and decides itself what a click does
    if (fromUi(e)) return;
    evStopNow(e);
    if (e.type !== 'pointerdown' && e.type !== 'pointerup') evPrevent(e);
    if (e.type === 'click' && e.button === 0) endPick(pickTarget());
  }
  function onPickKey(e) {
    if (!e.isTrusted) return false;
    if (!picking.on || e.altKey || e.ctrlKey || e.metaKey) return false;
    if (e.code === 'ArrowUp') picking.depth++;
    else if (e.code === 'ArrowDown') picking.depth = Math.max(0, picking.depth - 1);
    else return false;
    swallow(e);
    drawPick();
    return true;
  }
