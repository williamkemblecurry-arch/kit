    // Page zoom: makes everything on a web page smaller or bigger together (text, buttons, pictures, layout), the
    // way the browser's Command − and Command = do, with a small "− 100% +" bar at the top of the page.
    //
    // How it works, in plain words: the browser can draw one part of a page at another size (the CSS "zoom"
    // property). Kit gives that size to the page's <body>, which holds everything the site shows. Kit's own windows
    // do not live inside <body> (they sit beside it), so they keep their normal size. Because the browser itself
    // lays the page out again at the new size, clicks, scrolling and text selection all land where they should.
    //
    // One thing differs from the browser's own zoom: a page that sizes a part of itself by the height of the window
    // (a chat's frame, a sidebar, a full-screen welcome) would, made smaller, only reach part of the way down, leaving
    // an empty band at the bottom; made bigger, it would reach past the bottom edge. So Kit looks for parts that are
    // exactly as tall as the window would make them and stretches them back to the window's height (see fitScan).
    //
    // The size is remembered for each site and put back when the site opens. Nothing leaves the computer.

    const ZOOM_STEPS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200]; // the browser's own steps, in percent
    const ZOOM_FIT = 'data-kit-zoom-fit'; // marks a part of the page stretched back to the window's height
    const ZOOM_MOST = 6000; // the most page elements looked at in one search for such parts
    const ZOOM_CSS = [
      '.zoom-bar{position:fixed;top:8px;left:50%;right:auto;transform:translateX(-50%);display:flex;align-items:center;gap:2px;padding:3px 4px 3px 2px;border-radius:999px;color:var(--fg);font-weight:600;line-height:1;cursor:grab;user-select:none;-webkit-user-select:none;animation:rise .18s ease-out}',
      '.zoom-bar:active{cursor:grabbing}',
      '.zoom-bar.lt{--fg:#1c2226;--mute:#5b666e;--bg:rgba(250,251,252,.97);--raise:rgba(0,0,0,.045);--raise2:rgba(0,0,0,.09);--line:rgba(0,0,0,.13);--focus:#2463c9;color-scheme:light;box-shadow:0 8px 26px rgba(0,0,0,.18),0 2px 6px rgba(0,0,0,.08)}',
      '.zoom-grip{display:inline-grid;place-items:center;width:14px;color:var(--mute)}',
      '.zoom-bar .ib{width:28px;height:28px;border-radius:999px;color:var(--fg);cursor:pointer}',
      '.zoom-bar .ib:disabled{opacity:.35;cursor:default;background:none}',
      '.zoom-pct{min-width:58px;padding:6px 8px;border-radius:999px;font-variant-numeric:tabular-nums;cursor:pointer;background:transparent}',
      '.zoom-pct:hover{background:var(--raise2)}',
      '.zoom-pct.off{color:var(--acc)}',
      '.zoom-end{display:inline-flex;align-items:center;margin-left:3px;padding-left:3px;border-left:1px solid var(--line)}', // the "–" that tucks the bar away, set apart from the size buttons
      '.zoom-end .kit-minb{width:22px;height:22px;border-radius:999px;color:var(--mute)}',
      '.zoom-panel{font-size:12.5px}',
      '.zoom-panel b{font-variant-numeric:tabular-nums}',
    ].join('\n');

    // Saved: { sites: { 'example.com': 90, ... } }. A site at 100% has no entry.
    function zoomNorm(d) {
      d = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
      const sites = {};
      if (d.sites && typeof d.sites === 'object' && !Array.isArray(d.sites)) {
        for (const k of Object.keys(d.sites)) if (ZOOM_STEPS.includes(d.sites[k]) && d.sites[k] !== 100) sites[k] = d.sites[k];
      }
      d.sites = sites;
      return d;
    }
    // The next step up (dir 1) or down (dir -1) from a size.
    function zoomStep(pct, dir) {
      if (dir > 0) return ZOOM_STEPS.find((s) => s > pct) || ZOOM_STEPS[ZOOM_STEPS.length - 1];
      return ZOOM_STEPS.slice().reverse().find((s) => s < pct) || ZOOM_STEPS[0];
    }

    let zoomLive = null; // the running tool, for its buttons and its part of the menu

    Kit.tool({
      id: 'zoom',
      name: 'Page zoom',
      blurb: 'Makes everything on a page smaller or bigger together, like Command − and Command =.',
      help: 'Page zoom shrinks or grows everything on the web page at once (text, buttons, pictures and layout), in the same steps as the browser: 50, 67, 75, 80, 90, 100, 110, 125, 150, 175 and 200%. Use the small bar at the top of the page: − makes the page smaller, + makes it bigger, and clicking the percentage between them goes back to 100%. Its shortcuts do the same, and so do the Bigger, Smaller and Normal size buttons in its part of the menu, which also shows the size for this site. Kit remembers the size for each site and uses it again the next time you open that site. Only the page changes size: Kit\'s own windows, such as this menu and the chat, stay as they are. The bar can be dragged anywhere, double-clicked to go back to the top, and tucked away with its – button; to work with the shortcuts alone, switch off "Show the zoom bar on the page". One thing differs from the browser\'s own zoom: at sizes other than 100%, a pop-up menu that a site places next to a button by itself may appear a little away from that button.',
      keys: [
        { id: 'bigger', label: 'Make the page bigger', combo: { code: 'Equal', alt: true, shift: true }, repeat: true, restore: false },
        { id: 'smaller', label: 'Make the page smaller', combo: { code: 'Minus', alt: true, shift: true }, repeat: true, restore: false },
        { id: 'normal', label: 'Put the page back to its normal size (100%)', combo: { code: 'Digit0', alt: true, shift: true }, restore: false },
      ],
      options: [{ id: 'bar', label: 'Show the zoom bar on the page', type: 'toggle', default: true }],
      actions: [
        { id: 'bigger', label: 'Bigger', run: () => zoomLive && zoomLive.by(1) },
        { id: 'smaller', label: 'Smaller', run: () => zoomLive && zoomLive.by(-1) },
        { id: 'normal', label: 'Normal size', run: () => zoomLive && zoomLive.set(100), on: () => !!zoomLive && zoomLive.pct() === 100 },
      ],
      panel: (ctx) => {
        if (!zoomLive) return null;
        zoomLive.look(); // the menu may just have changed its theme or colours: the bar follows
        const { h } = ctx.ui;
        const pct = zoomLive.pct();
        return h('div', { class: 'zoom-panel', 'data-zoom-now': String(pct) }, 'Size on ', h('b', { text: ctx.host || 'this page' }), ': ', h('b', { class: 'zoom-now', text: pct + '%' }), pct === 100 ? ' (normal)' : '');
      },
      panelFirst: true,
      start(ctx) {
        if (!ctx.isTop) return;
        const { h, icon, I } = ctx.ui;
        ctx.ui.css(ZOOM_CSS);
        const site = ctx.host;
        let pct = zoomNorm(ctx.data.get(null)).sites[site] || 100;
        let shown = 0; // the size the page is drawn at right now
        const sheet = ctx.css(''); // the page's own stylesheet entry that sets the size
        const fitted = new Set(); // page parts stretched back to the window's height
        const refused = new WeakSet(); // ... and parts that turned out to need their own height, left alone at this size
        let bar = null;
        let win = null;

        /* ---- drawing the page at a size ---- */
        // The stylesheet for a size. z is the size as a fraction (0.9 for 90%). Inside the page's body, lengths are
        // multiplied by z, so calc(100vh / z) comes out as exactly the window's height.
        function rules(z) {
          if (z === 1) return '';
          const full = 'calc(100vh / ' + z + ')';
          const fit = z < 1 ? '[' + ZOOM_FIT + ']{min-height:' + full + '!important}' : '[' + ZOOM_FIT + ']{height:' + full + '!important;min-height:0!important;max-height:none!important}';
          return 'body{zoom:' + z + '!important}\n' + fit;
        }
        function draw(keepPlace) {
          if (pct === shown) return;
          const before = shown || 100;
          // Keep the reader's place: the same spot of the page stays at the top of the window.
          const sx = window.scrollX;
          const sy = window.scrollY;
          unfitAll();
          sheet.set(rules(pct / 100));
          shown = pct;
          if (keepPlace && (sx || sy)) {
            try {
              window.scrollTo(Math.round((sx * pct) / before), Math.round((sy * pct) / before));
            } catch (_) {}
          }
          fitSoon(30);
          paint();
          if (ctx.sectionOpen()) ctx.refreshMenu();
        }
        function save() {
          ctx.data.update((d) => {
            d = zoomNorm(d);
            if (pct === 100) delete d.sites[site];
            else d.sites[site] = pct;
            return d;
          }, null);
        }
        function setPct(p, quiet) {
          p = ZOOM_STEPS.includes(p) ? p : 100;
          const same = p === pct;
          pct = p;
          if (!same) {
            draw(true);
            save();
          }
          // With the bar out of sight, a short message says the size (the bar says it when it shows).
          if (!quiet && !(bar && !bar.hidden && !(win && win.minimized && win.minimized()))) ctx.toast('Page size: ' + pct + '%' + (pct === 100 ? ' (normal)' : ''));
        }

        /* ---- stretching window-tall parts back to the window's height ---- */
        // A part of the page whose height was set from the window's height (100vh) is drawn at that height times
        // the size, so it no longer meets the bottom of the window. Such a part is found by its height: exactly the
        // window's height times the size, give or take two pixels. It is then marked, and the stylesheet above gives
        // it the window's height again. Made bigger, a marked part that turns out to need more room for what is in
        // it (nothing scrolls inside it and its content would spill out) is unmarked again and left as it is.
        function unfitAll() {
          for (const el of fitted) el.removeAttribute(ZOOM_FIT);
          fitted.clear();
        }
        function fitScan() {
          const b = document.body;
          if (!b || shown === 100) return;
          const z = shown / 100;
          const tall = [window.innerHeight * z, document.documentElement.clientHeight * z];
          const near = (v) => tall.some((t) => Math.abs(v - t) <= 2);
          const found = [];
          const all = [b].concat(Array.from(b.getElementsByTagName('*')).slice(0, ZOOM_MOST));
          for (const el of all) {
            if (fitted.has(el) || refused.has(el) || el.namespaceURI !== b.namespaceURI) continue;
            const r = el.getBoundingClientRect();
            if (r.height > 100 && r.width > 40 && near(r.height)) found.push(el);
          }
          for (const el of found) {
            el.setAttribute(ZOOM_FIT, '');
            fitted.add(el);
          }
          if (z > 1) {
            for (const el of Array.from(fitted)) {
              if (!el.isConnected) {
                fitted.delete(el);
                continue;
              }
              const cs = getComputedStyle(el);
              if (cs.overflowY === 'visible' && el.scrollHeight > el.clientHeight + 1) {
                el.removeAttribute(ZOOM_FIT);
                fitted.delete(el);
                refused.add(el);
              }
            }
          }
          for (const el of Array.from(fitted)) if (!el.isConnected) fitted.delete(el);
        }
        let fitTimer = 0;
        function fitSoon(ms) {
          if (fitTimer) clearTimeout(fitTimer);
          fitTimer = setTimeout(() => {
            fitTimer = 0;
            fitScan();
          }, ms);
        }
        ctx.cleanup(() => {
          if (fitTimer) clearTimeout(fitTimer);
          unfitAll();
        });
        // Pages that build themselves after loading (most web apps): look again once things settle. Only while the
        // page is not at 100%, and at most once in every 700 milliseconds of quiet.
        ctx.whenBody(() => {
          ctx.observe(document.body, { childList: true, subtree: true }, () => {
            if (shown !== 100) fitSoon(700);
          });
          if (shown !== 100) fitSoon(30);
        });
        ctx.on(window, 'resize', () => {
          if (shown !== 100) fitSoon(300);
        });
        ctx.whenLoaded(() => {
          if (shown !== 100) fitSoon(100);
        });

        /* ---- the bar ---- */
        // The bar wears the menu's colours: its light or dark look, its accent, and any colours the person chose.
        function look() {
          if (!bar) return;
          const cv = colourVars();
          const light = cv ? cv.light : menuLight();
          const acc = MENU_ACCENT[menuPref('accent')] || MENU_ACCENT.teal;
          bar.classList.toggle('lt', light);
          bar.style.setProperty('--acc', light ? acc[2] : acc[0]);
          bar.style.setProperty('--acc-ink', light ? acc[3] : acc[1]);
          setColourVars(bar, cv && cv.vars);
        }
        const parts = {};
        function paint() {
          if (!bar) return;
          parts.pct.textContent = pct + '%';
          parts.pct.classList.toggle('off', pct !== 100);
          parts.pct.title = pct === 100 ? 'The page is at its normal size' : 'Back to the normal size (100%)';
          parts.down.disabled = pct === ZOOM_STEPS[0];
          parts.up.disabled = pct === ZOOM_STEPS[ZOOM_STEPS.length - 1];
        }
        function showBar() {
          parts.down = h('button', { class: 'ib zoom-down', type: 'button', title: 'Smaller', 'aria-label': 'Make the page smaller', onclick: () => setPct(zoomStep(pct, -1), true) }, icon(I.minus, 16));
          parts.pct = h('button', { class: 'zoom-pct', type: 'button', 'aria-label': 'Page size. Click for the normal size', onclick: () => setPct(100, true) });
          parts.up = h('button', { class: 'ib zoom-up', type: 'button', title: 'Bigger', 'aria-label': 'Make the page bigger', onclick: () => setPct(zoomStep(pct, 1), true) }, icon(I.plus, 16));
          const end = h('span', { class: 'zoom-end' }); // the "–" goes in here, after the + button
          bar = h('div', { class: 'card zoom-bar', role: 'toolbar', 'aria-label': 'Page zoom', title: 'Drag to move. Double-click to put it back at the top.' }, h('span', { class: 'zoom-grip' }, icon(I.grip, 14)), parts.down, parts.pct, parts.up, end);
          ctx.ui.layer().append(bar);
          win = ctx.ui.window(bar, { handle: bar, resize: false, min: { w: 120, h: 30 }, minimize: { bar: end } });
          look();
          paint();
          win.apply();
        }
        if (ctx.opt('bar')) ctx.whenBody(showBar);
        ctx.onMenu(look);

        /* ---- keys, other tabs, the menu's buttons ---- */
        ctx.onKey('bigger', () => setPct(zoomStep(pct, 1)));
        ctx.onKey('smaller', () => setPct(zoomStep(pct, -1)));
        ctx.onKey('normal', () => setPct(100));
        // The size changed in another tab of the same site: this one follows.
        ctx.onData(() => {
          const now = zoomNorm(ctx.data.get(null)).sites[site] || 100;
          if (now !== pct) {
            pct = now;
            draw(true);
          }
        });

        zoomLive = {
          pct: () => pct,
          set: (p) => setPct(p),
          by: (dir) => setPct(zoomStep(pct, dir)),
          look,
        };
        draw(false);
        return () => {
          zoomLive = null;
          sheet.remove();
          bar = null;
        };
      },
    });
