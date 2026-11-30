    // Copy unlocker: on sites you choose, stops the site from blocking copy, cut, paste, right-click, selecting text
    // and dragging it.
    //
    // How it works, in plain words: a site blocks these things by listening for them ("someone is copying") and
    // saying no, or with a style rule that makes text impossible to select. On a site you have unlocked, Kit hears
    // each of these events first, at the window, and stops it right there, so the site's own listeners never hear
    // it and cannot say no. Kit never says no itself, so the browser simply does what you asked. A style rule of
    // Kit's makes all text selectable again. Kit's listeners are put in place at the very start of every page, before
    // the site's own scripts run, which is why this tool runs on every site and only acts on the unlocked ones.
    // Kit's own menu and boxes are left alone. The list of unlocked sites stays inside Tampermonkey on this computer.

    const CU_EVENTS = ['copy', 'cut', 'paste', 'contextmenu', 'selectstart', 'dragstart'];
    const CU_KEYS = { KeyC: 'c', KeyV: 'v', KeyX: 'x', KeyA: 'a' };
    const CU_PAGE_CSS =
      '*,*::before,*::after{user-select:text !important;-webkit-user-select:text !important}\n' +
      '[unselectable]{-webkit-user-select:text !important}';
    const CU_CSS = [
      '.cu-panel{display:flex;flex-direction:column;gap:6px}',
      '.cu-h{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--mute)}',
      '.cu-list{display:flex;flex-direction:column;gap:2px}',
      '.cu-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;font-size:12.5px}',
      '.cu-site{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.cu-row.here .cu-site{font-weight:700}',
    ].join('\n');

    // A site name that is safe to keep in the list.
    const cuSiteOk = (s) => typeof s === 'string' && s.length > 0 && s.length < 260 && /^[a-z0-9.\-:\[\]_]+$/i.test(s);
    // Saved: { sites: ['example.com', ...] }
    function cuNorm(d) {
      d = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
      d.sites = Array.isArray(d.sites) ? d.sites.filter(cuSiteOk) : [];
      return d;
    }

    let cuLive = null; // the running tool in the top window, for the menu's part and its button

    function cuPanel(ctx) {
      if (!cuLive) return null;
      const { h } = ctx.ui;
      const sites = cuLive.sites();
      const box = h('div', { class: 'cu-panel' });
      if (!sites.length) {
        box.append(h('div', { class: 'note', text: 'No sites unlocked yet. Press the shortcut on a site that blocks copying to unlock it.' }));
        return box;
      }
      box.append(h('div', { class: 'cu-h', text: sites.length === 1 ? '1 site unlocked' : sites.length + ' sites unlocked' }));
      box.append(
        h(
          'div',
          { class: 'cu-list' },
          sites.map((s) =>
            h(
              'div',
              { class: 'cu-row' + (s === cuLive.site ? ' here' : ''), 'data-site': s },
              h('span', { class: 'cu-site', text: s, title: s }),
              h('button', { class: 'b cu-lock', type: 'button', 'aria-label': 'Lock ' + s + ' again', text: 'Lock again', onclick: () => cuLive && cuLive.set(s, false) })
            )
          )
        )
      );
      return box;
    }

    Kit.tool({
      id: 'copy-unlock',
      name: 'Copy unlocker',
      blurb: 'Lets you copy, paste, right-click and select text on sites that block it.',
      help: 'On a site that will not let you copy, paste, right-click or select text, press the shortcut once: Kit says "Copy and paste unlocked" with the site\'s name, and from then on that site can no longer block these things, also after a reload. Press the shortcut again to lock the site again. Only the sites you unlock are changed; every other site works as it always did. Its part of the menu lists the unlocked sites, each with a button to lock it again. If you switch the tool itself on while a page is open, reload that page for it to take effect there.',
      frames: true,
      keys: [{ id: 'toggle', label: 'Unlock or lock copy and paste on this site', combo: { code: 'KeyU', alt: true, shift: true }, handUp: true }],
      actions: [
        {
          id: 'here',
          label: 'Unlock or lock this site',
          run: () => cuLive && cuLive.toggle(),
          on: () => !!cuLive && cuLive.unlocked(),
          text: () => (cuLive && cuLive.unlocked() ? 'Lock this site again' : 'Unlock this site'),
        },
      ],
      panel: (ctx) => cuPanel(ctx),
      start(ctx) {
        // The site the user sees: in a frame, the site of the page at the top.
        const site = ctx.isTop ? ctx.host : topHost() || ctx.host;
        let sites = cuNorm(ctx.data.get(null)).sites;
        let open = false; // is this site unlocked right now
        let sheet = null;

        // Bring the page in line with the saved list: add or take away the style rule.
        function apply() {
          open = sites.includes(site);
          if (open && !sheet) sheet = ctx.css(CU_PAGE_CSS);
          else if (!open && sheet) {
            sheet.remove();
            sheet = null;
          }
          if (ctx.isTop && ctx.sectionOpen()) ctx.refreshMenu();
        }

        // Stop the event before the site hears it. Never preventDefault: the browser must still do what was asked.
        // Events in Kit's own menu and boxes are never touched (the core looks after those).
        const hold = (e) => {
          if (!open || ctx.fromUi(e)) return;
          evStopNow(e);
        };
        for (const type of CU_EVENTS) ctx.on(window, type, hold, true);
        // Ctrl (Cmd on a Mac) with C, V, X or A: some sites refuse these key presses themselves.
        ctx.on(
          window,
          'keydown',
          (e) => {
            if (!open || ctx.fromUi(e) || e.altKey || !(e.ctrlKey || e.metaKey)) return;
            const k = String(e.key || '').toLowerCase();
            const letter = CU_KEYS[e.code] || (/^[cvxa]$/.test(k) ? k : '');
            if (!letter || (e.shiftKey && letter !== 'v')) return;
            evStopNow(e);
          },
          true
        );

        apply();
        ctx.onData(() => {
          sites = cuNorm(ctx.data.get(null)).sites;
          apply();
        });
        ctx.cleanup(() => {
          open = false; // the style rule is taken away by the core with the rest of the tool
          sheet = null;
        });

        if (!ctx.isTop) {
          // Pressed inside a frame: the top window unlocks the site and says so; this frame hears it through the
          // saved list changing.
          ctx.onKey('toggle', () => void ctx.handUp('toggle'));
          return;
        }

        ctx.ui.css(CU_CSS);
        function set(s, on) {
          sites = cuNorm(
            ctx.data.update((d) => {
              d = cuNorm(d);
              d.sites = d.sites.filter((x) => x !== s);
              if (on) d.sites.push(s);
              return d;
            }, {})
          ).sites;
          apply();
          ctx.toast((on ? 'Copy and paste unlocked on ' : 'Copy and paste locked again on ') + s);
        }
        const toggle = () => set(site, !sites.includes(site));
        ctx.onKey('toggle', toggle);
        cuLive = { site, sites: () => sites.slice(), unlocked: () => open, set, toggle };
        const me = cuLive;
        ctx.cleanup(() => {
          if (cuLive === me) cuLive = null;
        });
      },
    });
