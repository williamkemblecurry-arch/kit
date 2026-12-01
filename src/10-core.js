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
    syncGmMenu();
  }
  const toolSlot = (st, id) => (Object.prototype.hasOwnProperty.call(st.tools, id) && st.tools[id] ? st.tools[id] : (st.tools[id] = {}));
  const without = (list, item) => (Array.isArray(list) ? list.filter((x) => x !== item) : []);
  const withItem = (list, item) => without(list, item).concat(item);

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
  // The menu's own two shortcuts, the one to show first.
  const MENU_SHOWN = IS_MAC ? [MENU_KEYS[1], MENU_KEYS[0]] : MENU_KEYS;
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
        bag.keys.set(keyId, handler);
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
        const off = pushEsc(fn);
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
        window(el, o) {
          const win = uiWindow(el, Object.assign({ id: def.id }, o || {}));
          bag.dispose.push(() => win.off());
          return win;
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
  const ui = { host: null, shadow: null, root: null, toasts: null, layers: new Map(), css: null, extra: new Map(), menuOpen: false, open: new Set(), capture: null, pass: null, lifts: new Map(), drawing: false };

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
    '.menu{position:fixed;top:16px;right:16px;z-index:2;width:min(420px,calc(100vw - 24px));max-height:calc(100vh - 32px);display:flex;flex-direction:column;overflow:hidden;pointer-events:auto;animation:rise .18s ease-out}',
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
    if (fromUi(e)) evStopNow(e);
  };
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
    const text = BASE_CSS + '\n' + Array.from(ui.extra.values()).join('\n');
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
    ui.toasts = h('div', { class: 'toasts' });
    ui.pickbox = h('div', { class: 'pickbox' });
    ui.picktag = h('div', { class: 'picktag', hidden: true });
    ui.view = h('div', { class: 'view' });
    ui.root = h('div', { class: 'root' }, ui.view, ui.pickbox, ui.picktag, ui.toasts);
    if (ui.lifts.size) ui.root.style.setProperty('--lift', Math.max(0, ...ui.lifts.values()) + 'px');
    ui.shadow.append(ui.root);
    setSheets();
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
  const comboLabel = (c) => (IS_MAC ? (c.ctrl ? '⌃' : '') + (c.alt ? '⌥' : '') + (c.shift ? '⇧' : '') + (c.meta ? '⌘' : '') : (c.ctrl ? 'Ctrl+' : '') + (c.alt ? 'Alt+' : '') + (c.shift ? 'Shift+' : '') + (c.meta ? 'Win+' : '')) + String(c.code).replace(/^Key|^Digit/, '').replace(/^Arrow/, '');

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
  // Puts one window where it is saved (fitted to the screen), or back where its stylesheet puts it.
  function winApply(w) {
    const el = w.el;
    const s = el.style;
    const p = winPlace(w.id);
    if (!p) {
      for (const prop of WIN_PROPS) winSet(s, prop, '');
      el.removeAttribute('data-placed');
      return;
    }
    el.setAttribute('data-placed', '');
    const v = winView();
    const tall = w.resize === 'both' && p.h !== null; // a height of its own; otherwise it follows what is in it
    winSet(s, 'right', 'auto');
    winSet(s, 'transform', 'none');
    winSet(s, 'width', p.w !== null ? Math.round(Math.min(p.w, v.w)) + 'px' : '');
    winSet(s, 'max-width', p.w !== null ? 'none' : '');
    winSet(s, 'height', tall ? Math.round(Math.min(p.h, v.h)) + 'px' : '');
    if (!el.isConnected || !el.getClientRects().length) return; // hidden: placed when it is shown
    const rw = el.offsetWidth;
    const left = p.ax === 'left' ? p.x : p.ax === 'right' ? v.w - p.x - rw : (v.w - rw) / 2 + p.x;
    winSet(s, 'left', Math.round(winClamp(left, 0, v.w - rw)) + 'px');
    if (tall) {
      winSet(s, 'max-height', 'none');
      const rh = el.offsetHeight;
      winSet(s, 'top', Math.round(winClamp(p.ay === 'top' ? p.y : v.h - p.y - rh, 0, v.h - rh)) + 'px');
      winSet(s, 'bottom', 'auto');
      return;
    }
    // Following its content: measured from the saved edge, and never taller than the room left on screen.
    const y = Math.round(winClamp(p.y, 0, v.h - Math.min(w.min.h, v.h)));
    winSet(s, p.ay === 'top' ? 'top' : 'bottom', y + 'px');
    winSet(s, p.ay === 'top' ? 'bottom' : 'top', 'auto');
    winSet(s, 'max-height', v.h - y + 'px');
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
    const tall = w.resize === 'both' && (w.el.style.height !== '' || /[ns]/.test(d.edge || ''));
    let left = r.left;
    let top = r.top;
    let width = r.width;
    let height = r.height;
    if (!d.edge) {
      left = winClamp(r.left + dx, 0, v.w - r.width);
      top = winClamp(r.top + dy, 0, v.h - (tall ? r.height : Math.min(r.height, w.min.h)));
    } else {
      const minW = Math.min(w.min.w, v.w);
      const minH = Math.min(w.min.h, v.h);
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
        winSet(s, 'width', Math.round(width) + 'px');
        winSet(s, 'max-width', 'none');
      }
      if (/[ns]/.test(d.edge)) winSet(s, 'height', Math.round(height) + 'px');
    }
    winSet(s, 'left', Math.round(left) + 'px');
    winSet(s, 'top', Math.round(top) + 'px');
    winSet(s, 'right', 'auto');
    winSet(s, 'bottom', 'auto');
    winSet(s, 'transform', 'none');
    winSet(s, 'max-height', tall ? 'none' : Math.round(v.h - top) + 'px');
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
    const old = winPlace(w.id);
    const ax = r.left + r.width / 2 < v.w / 2 ? 'left' : 'right';
    const ay = r.top + r.height / 2 < v.h / 2 ? 'top' : 'bottom';
    const edge = d.edge || '';
    winSave(w.id, {
      ax,
      ay,
      x: Math.round(ax === 'left' ? r.left : v.w - r.right),
      y: Math.round(ay === 'top' ? r.top : v.h - r.bottom),
      w: /[ew]/.test(edge) ? Math.round(r.width) : old ? old.w : null,
      h: w.resize !== 'both' ? null : /[ns]/.test(edge) ? Math.round(r.height) : old ? old.h : null,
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
    winApply(w);
    return {
      apply: () => winApply(w),
      place: (p) => winSave(w.id, winOk(p) ? p : null),
      get: () => winPlace(w.id),
      reset: () => winSave(w.id, null),
      off() {
        if (wins.get(w.id) === w) wins.delete(w.id);
        if (ui.watchWins) ui.watchWins.unobserve(el);
        for (const g of w.parts) g.remove();
      },
    };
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
    const was = ui.menuOpen;
    if (typeof at === 'string') ui.open.add(at);
    if (!ui.menu) {
      ui.menuBody = h('div', { class: 'mb' });
      const head = h('div', { class: 'mh', title: 'Drag to move. Double-click to put it back.' }, h('div', { class: 'brand' }, h('span', { class: 'dot' }), 'Kit'), h('span', { class: 'site', text: HOST, title: HOST }), h('kbd', { text: comboLabel(MENU_SHOWN[0]), title: 'Opens and closes this menu  (' + combosLabel(MENU_SHOWN) + ')' }), h('button', { class: 'ib', type: 'button', title: 'Close  (Esc)', onclick: closeMenu }, icon(I.x)));
      ui.menu = h('div', { class: 'menu card', hidden: true }, head, ui.menuBody);
      ui.root.append(ui.menu);
      ui.menuWin = uiWindow(ui.menu, { id: 'menu', handle: head, min: { w: 300, h: 200 } });
    }
    ui.menuOpen = true;
    ui.menu.hidden = false;
    ui.menuWin.apply();
    if (!menuEscOff) menuEscOff = pushEsc(closeMenu);
    renderMenu();
    if (typeof at === 'string') {
      const row = Array.from(ui.menuBody.children).find((r) => r.getAttribute('data-tool') === at);
      if (row) ui.menuBody.scrollTop = row.offsetTop - ui.menuBody.offsetTop;
    }
    if (!was) tellMenu(true);
  }
  function closeMenu() {
    if (!ui.menuOpen) return;
    ui.menuOpen = false;
    ui.capture = null;
    ui.menu.hidden = true;
    if (menuEscOff) menuEscOff();
    menuEscOff = null;
    tellMenu(false);
  }
  const toggleMenu = () => (ui.menuOpen ? closeMenu() : openMenu());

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
    const head = h(
      'div',
      { class: 'thead' },
      switchEl(st.on, 'Switch ' + def.name + ' on or off', (v) =>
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
            else ui.open.add(def.id);
            renderMenu();
          },
        },
        h('span', { class: 'tname' }, def.name, st.on && !st.here ? h('span', { class: 'tag', style: 'margin-left:8px', text: def.siteMode === 'optin' ? 'not on this site' : 'off on this site' }) : null),
        h('span', { class: 'tblurb', text: def.blurb || '' })
      ),
      h('span', { class: 'ib chev' }, icon(I.chev))
    );
    const row = h('div', { class: 'tool' + (st.on ? '' : ' off') + (open ? ' open' : ''), 'data-tool': def.id }, head);
    if (!open) return row;

    // A tool's part of the menu: its shortcuts, options and site switch ("setup"), and its buttons and panel
    // ("main"). Setup comes first, unless the tool says panelFirst: then what it does comes before how it is set up.
    const body = h('div', { class: 'tbody' });
    const setup = [];
    const main = [];
    for (const k of def.keys || []) setup.push(keyLine(def, k));
    for (const o of def.options || []) setup.push(h('div', { class: 'line opt' }, h('span', { class: 'grow', text: o.label }), optionControl(def, o, bag && bag.ctx)));
    if (def.siteMode === 'optin') {
      const on = (s.sitesOn || []).includes(HOST) || (hostIn(def.defaultSites) && !(s.sitesOff || []).includes(HOST));
      setup.push(
        h(
          'div',
          { class: 'line' },
          h('span', { class: 'grow', text: 'Use on ' + HOST }),
          switchEl(on, 'This tool only runs on sites you choose', (v) => useHere(def, v))
        )
      );
    } else {
      setup.push(
        h(
          'div',
          { class: 'line' },
          h('span', { class: 'grow', text: 'Use on ' + HOST }),
          switchEl(!(s.sitesOff || []).includes(HOST), 'Switch this tool off for this site only', (v) => useHere(def, v))
        )
      );
    }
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
    return h('button', { class: 'b' + (on ? ' on' : ''), type: 'button', 'data-action': a.id, title: a.label, onclick: () => a.run(ctx) }, h('span', { text }), combo ? h('kbd', { text: comboLabel(combo), title: 'Works while this menu is open' }) : null);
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
    ui.menuBody.replaceChildren(
      h(
        'div',
        { class: 'siterow' },
        switchEl(!paused, 'Switch every Kit tool off for this site', (v) =>
          changeSettings((x) => {
            x.pausedSites = v ? without(x.pausedSites, HOST) : withItem(x.pausedSites, HOST);
          })
        ),
        h('span', { text: paused ? 'Kit is paused on this site' : 'Kit is on for this site' })
      ),
      ...menuPieces(menuExtras.top),
      ...tools.map(toolRow),
      ...menuPieces(menuExtras.bottom),
      h('div', { class: 'kitver', text: 'Kit version ' + KIT_VERSION })
    );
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
    const add = (id, label, run, hint) => {
      if (!covered.has(id) && !out.some((c) => c.id === id)) out.push({ id, label: String(label), hint: hint || '', run });
    };
    add('core:menu', 'Open the Kit menu', () => openMenu(), combosLabel(MENU_SHOWN));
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
      for (const a of def.actions || []) add('act:' + def.id + ':' + a.id, def.name + ': ' + a.label, () => a.run(ctx));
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
        add('key:' + def.id + ':' + k.id, def.name + ': ' + k.label, () => fn(), def.user ? '' : combosLabel(combosFor(def, k)));
      }
    }
    // Every built-in tool that is switched on: its site switch, and its part of the menu.
    for (const def of tools) {
      if (def.id === skip) continue;
      const st = toolState(def);
      if (st.on) add('site:' + def.id, 'Switch ' + def.name + (st.here ? ' off' : ' on') + ' for this site', () => useHere(def, !st.here));
      add('menu:' + def.id, 'Open ' + def.name + ' in the menu', () => openMenu(def.id));
    }
    return out;
  }

  let gmIds = [];
  let gmKey = '';
  function syncGmMenu() {
    if (!IS_TOP || typeof GM_registerMenuCommand !== 'function') return;
    const key = String(kitPausedHere());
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
    gmIds.push(GM_registerMenuCommand('Open the Kit menu  (' + (IS_MAC ? combosLabel(MENU_SHOWN) : comboLabel(MENU_KEYS[0])) + ')', toggleMenu));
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
  function pushEsc(fn) {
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
    const every = allTools();
    const def = every.find((t) => t.id === cap.tool);
    if (!def) return renderMenu();
    const combo = e.key === 'Backspace' || e.key === 'Delete' ? null : { code: e.code, alt: e.altKey, shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey };
    if (combo) {
      if (MENU_KEYS.some((m) => sameCombo(e, m))) {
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
            toast('Already used by ' + other.name + ' (' + k.label + ').');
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

  function onKeyDown(e) {
    owed.delete(e.code);
    if (winKey(e)) return; // Esc while a window is being dragged
    if (ui.capture) return captureKey(e);
    if (IS_TOP && MENU_KEYS.some((c) => sameCombo(e, c))) {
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
      swallow(e);
      escStack[escStack.length - 1]();
      return;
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
    return !IS_TOP && MENU_KEYS.some((c) => sameCombo(e, c)) && relaySend(e, '', 'menu');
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
    const menu = MENU_KEYS.some((c) => sameCombo(e, c));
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
