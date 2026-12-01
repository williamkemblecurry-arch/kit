    // Stay put: the page only scrolls when you scroll it. On the sites you choose (claude.ai from the start), a page
    // that scrolls itself while new text arrives (a chat answer being written, say) is put back where you were.
    //
    // How it works, in plain words: every time anything on the page scrolls (the page itself, or a box inside it
    // with its own scroll bar, such as a chat's list of messages), the browser announces it. Kit remembers where each
    // of these was last. A scroll counts as yours if it comes just after you used the mouse wheel or touched the
    // screen (within a quarter of a second), soon after you pressed the mouse or a key that scrolls or sends (arrows,
    // Page Up and Page Down, Home, End, Space outside a text box, Enter, Tab; within 1.2 seconds), or while you hold
    // the mouse button down (dragging the scroll bar or selecting text). Any other scroll is the page's own doing, and
    // Kit moves that box straight back to where it was, before the screen is drawn again. For a moment after a page
    // opens or its address changes (1.5 seconds, counted again from the page's first scroll), the page may scroll as
    // it likes, so a chat can open at its newest message. Something whose content fits without scrolling is never
    // touched. The list of sites stays inside Tampermonkey on this computer.

    const SP_DEFAULT_SITES = ['claude.ai'];
    const SP_WHEEL_MS = 250; // a scroll this soon after the wheel or a touch move is the user's
    const SP_PRESS_MS = 1200; // ... and this soon after a mouse press or a key that scrolls or sends
    const SP_SETTLE_MS = 1500; // the page may scroll itself this long after it opens or its address changes
    const SP_KEYS = /^(ArrowUp|ArrowDown|ArrowLeft|ArrowRight|PageUp|PageDown|Home|End|Enter|Tab| |Spacebar)$/;
    const SP_CSS = [
      '.sp-panel{display:flex;flex-direction:column;gap:6px}',
      '.sp-h{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--mute)}',
      '.sp-list{display:flex;flex-direction:column;gap:2px}',
      '.sp-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;font-size:12.5px}',
      '.sp-site{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.sp-row.here .sp-site{font-weight:700}',
    ].join('\n');

    // A site name that is safe to keep in the list.
    const spSiteOk = (s) => typeof s === 'string' && s.length > 0 && s.length < 260 && /^[a-z0-9.\-:\[\]_]+$/i.test(s);
    // Saved: { sites: ['claude.ai', ...] }. Nothing saved yet means the starting list.
    function spNorm(d) {
      d = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
      d.sites = Array.isArray(d.sites) ? d.sites.filter(spSiteOk) : SP_DEFAULT_SITES.slice();
      return d;
    }

    let spLive = null; // the running tool, for the menu's part and its button

    function spPanel(ctx) {
      if (!spLive) return null;
      const { h } = ctx.ui;
      const sites = spLive.sites();
      const box = h('div', { class: 'sp-panel' });
      if (!sites.length) {
        box.append(h('div', { class: 'note', text: 'No sites yet. Press the shortcut on a site that scrolls by itself to keep it still.' }));
        return box;
      }
      box.append(h('div', { class: 'sp-h', text: sites.length === 1 ? 'On for 1 site' : 'On for ' + sites.length + ' sites' }));
      box.append(
        h(
          'div',
          { class: 'sp-list' },
          sites.map((s) =>
            h(
              'div',
              { class: 'sp-row' + (s === spLive.site ? ' here' : ''), 'data-site': s },
              h('span', { class: 'sp-site', text: s, title: s }),
              h('button', { class: 'b sp-off', type: 'button', 'aria-label': 'Switch off for ' + s, text: 'Switch off', onclick: () => spLive && spLive.set(s, false) })
            )
          )
        )
      );
      return box;
    }

    Kit.tool({
      id: 'stay-put',
      name: 'Stay put',
      blurb: 'The page only scrolls when you scroll it, so text that is still arriving does not pull you away.',
      help: 'Stay put keeps a page from scrolling by itself while new text arrives, such as a chat answer being written, so you can keep reading where you are. It is on for claude.ai from the start; on any other site press its shortcut to switch it on there, and again to switch it off, and Kit says which with a short message. Your own scrolling always works: the mouse wheel, touch, dragging the scroll bar, clicks, and keys such as Page Down, the arrows, Space and Enter. For a moment after a page opens or its address changes the page may still scroll itself, so a chat can open at its newest message. Its part of the menu lists the sites it is on for, each with a button to switch it off there.',
      keys: [{ id: 'toggle', label: 'Switch Stay put on or off for this site', combo: { code: 'KeyS', alt: true, shift: true } }],
      actions: [
        {
          id: 'here',
          label: 'Switch Stay put on or off for this site',
          run: () => spLive && spLive.toggle(),
          on: () => !!spLive && spLive.active(),
          text: () => (spLive && spLive.active() ? 'Switch off for this site' : 'Switch on for this site'),
        },
      ],
      panel: (ctx) => spPanel(ctx),
      start(ctx) {
        if (!ctx.isTop) return;
        ctx.ui.css(SP_CSS);
        const site = ctx.host;
        let sites = spNorm(ctx.data.get(null)).sites;
        let active = false; // is this site on the list
        const spots = new WeakMap(); // each scroller's last known place: { x, y }

        // The user's hand on the page.
        let wheelAt = -1e9; // last wheel or touch move
        let pressAt = -1e9; // last mouse press or key that scrolls or sends
        let held = false; // a mouse button is down
        // The moment after the page opens or its address changes, when the page may scroll as it likes.
        let settleUntil = 0;
        let firstSeen = false; // the page's first scroll in that moment has come
        const now = () => performance.now();
        const settle = () => {
          settleUntil = now() + SP_SETTLE_MS;
          firstSeen = false;
        };

        // What scrolls: the window (its scroll is announced at the document) or a box.
        const scrollerOf = (target) => (target === document || target === document.documentElement || target === document.body && document.scrollingElement === document.body ? document.scrollingElement || document.documentElement : target);
        const placeOf = (el) => ({ x: el.scrollLeft, y: el.scrollTop });
        const fits = (el) => el.scrollHeight - el.clientHeight <= 1;

        // Places are written down on every site (a cheap note), so that switching the tool on for a site mid-page
        // knows at once where everything was; only on the chosen sites is anything put back.
        const onScroll = (e) => {
          const el = scrollerOf(e.target);
          if (!el || el.nodeType !== 1) return;
          const here = placeOf(el);
          const was = spots.get(el);
          // Back where Kit put it (Kit's own correction coming round again): nothing to do.
          if (was && Math.abs(was.x - here.x) < 1 && Math.abs(was.y - here.y) < 1) return;
          const t = now();
          if (!firstSeen) {
            // The page's first scroll after it opened or the address changed is never fought, nor what follows it at once.
            firstSeen = true;
            settleUntil = Math.max(settleUntil, t + SP_SETTLE_MS);
          }
          const yours = held || t - wheelAt < SP_WHEEL_MS || t - pressAt < SP_PRESS_MS;
          if (!active || !was || yours || t < settleUntil || fits(el)) {
            spots.set(el, here);
            return;
          }
          // The page's own scroll: put it back. Read the place again afterwards, as the browser keeps it within bounds.
          el.scrollTop = was.y;
          el.scrollLeft = was.x;
          spots.set(el, placeOf(el));
        };
        ctx.on(document, 'scroll', onScroll, { capture: true, passive: true });

        const wheel = () => (wheelAt = now());
        ctx.on(window, 'wheel', wheel, { capture: true, passive: true });
        ctx.on(window, 'touchmove', wheel, { capture: true, passive: true });
        const press = (e) => {
          if (ctx.fromUi(e)) return;
          held = true;
          pressAt = now();
        };
        const lift = () => {
          if (held) pressAt = now(); // a scroll that ends just after letting go is still the user's
          held = false;
        };
        ctx.on(window, 'pointerdown', press, { capture: true, passive: true });
        ctx.on(window, 'touchstart', press, { capture: true, passive: true });
        for (const type of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) ctx.on(window, type, lift, { capture: true, passive: true });
        ctx.on(window, 'blur', lift);
        // A button let go of where the page did not hear it (outside the window, say) is noticed on the next move.
        ctx.on(window, 'pointermove', (e) => held && !e.buttons && lift(), { capture: true, passive: true });
        ctx.on(
          window,
          'keydown',
          (e) => {
            if (ctx.fromUi(e) || !SP_KEYS.test(e.key)) return;
            if ((e.key === ' ' || e.key === 'Spacebar') && ctx.isTyping(e)) return; // a space typed into a text box
            pressAt = now();
          },
          { capture: true }
        );

        // The page opening, and the address changing without a new page (as chat sites do).
        settle();
        if (document.readyState !== 'complete') ctx.on(window, 'load', settle);
        let lastAddress = location.href;
        const moved = () => {
          if (location.href === lastAddress) return;
          lastAddress = location.href;
          settle();
        };
        ctx.on(window, 'popstate', moved);
        ctx.on(window, 'hashchange', moved);
        try {
          if (window.navigation && typeof window.navigation.addEventListener === 'function') ctx.on(window.navigation, 'currententrychange', moved);
          else ctx.every(1000, moved);
        } catch (_) {
          ctx.every(1000, moved);
        }

        // Bring the tool in line with the saved list.
        function apply() {
          active = sites.includes(site);
          const el = document.scrollingElement || document.documentElement;
          if (el && !spots.has(el)) spots.set(el, placeOf(el)); // the window's place, in case it has not scrolled yet
          if (ctx.sectionOpen()) ctx.refreshMenu();
        }
        apply();
        ctx.onData(() => {
          sites = spNorm(ctx.data.get(null)).sites;
          apply();
        });

        function set(s, on) {
          sites = spNorm(
            ctx.data.update((d) => {
              d = spNorm(d);
              d.sites = d.sites.filter((x) => x !== s);
              if (on) d.sites.push(s);
              return d;
            }, null)
          ).sites;
          apply();
          ctx.toast(on ? 'Stay put is on for ' + s + ': the page only scrolls when you scroll it' : 'Stay put is off for ' + s);
        }
        const toggle = () => set(site, !sites.includes(site));
        ctx.onKey('toggle', toggle);
        spLive = { site, sites: () => sites.slice(), active: () => active, set, toggle };
        const me = spLive;
        ctx.cleanup(() => {
          active = false;
          if (spLive === me) spLive = null;
        });
      },
    });
