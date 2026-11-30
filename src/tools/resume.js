    // Resume reading: on a long page, Kit remembers how far down you read, and the next time you open that page it
    // takes you back there.
    //
    // How it works, in plain words: on pages more than three screens tall, a second after you stop scrolling (and when
    // you leave the tab), Kit writes down how far down you are and how tall the page was, under the page's address.
    // When you later open the same address in the ordinary way (a link, a bookmark, typing it), and you were more than
    // a screen and a half down, Kit waits for the page to grow tall enough (up to 5 seconds), scrolls there and says so,
    // with a "Back to top" button. If the page grew or shrank since, the spot is moved in proportion.
    // It does nothing on a reload or with the back and forward buttons (the browser puts you back itself), nothing when
    // the address points at a part of the page (it has a "#"), and nothing once you have started scrolling yourself.
    // Reaching the last screen of a page counts as finished, and the page is forgotten.
    // Kept inside Tampermonkey on this computer: at most 300 pages, each for 30 days.

    const RS_KEEP = 300; // pages remembered at most
    const RS_DAYS = 30; // days a page is remembered
    const RS_TALL = 3; // only pages taller than this many screens
    const RS_FAR = 1.5; // only go back to a spot further down than this many screens
    const RS_WAIT = 5000; // how long to wait for the page to grow tall enough
    const RS_SHOWN = 8; // pages listed in the menu

    const RS_CSS = [
      '.rs-panel{display:flex;flex-direction:column;gap:6px}',
      '.rs-h{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--mute)}',
      '.rs-list{display:flex;flex-direction:column;gap:2px}',
      '.rs-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;align-items:center;font-size:12.5px}',
      '.rs-addr{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.rs-row.here .rs-addr{font-weight:700}',
      '.rs-pct{color:var(--mute);font-variant-numeric:tabular-nums}',
      '.rs-row .ib{width:22px;height:22px}',
    ].join('\n');

    const rsObj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
    const rsNum = (n) => (isFinite(Number(n)) && Number(n) > 0 ? Number(n) : 0);
    // An address that is safe to use as a key in the saved value.
    const rsKeyOk = (k) => typeof k === 'string' && /^https?:\/\//.test(k) && k.length < 2000;

    // Saved: { pages: { [address]: { y: pixels down, h: page height, t: when, as a time stamp } } }
    function rsNorm(d) {
      d = rsObj(d);
      d.pages = rsObj(d.pages);
      return d;
    }
    // Drop pages older than 30 days and all but the newest 300.
    function rsPrune(d) {
      const oldest = Date.now() - RS_DAYS * 86400000;
      const keys = Object.keys(d.pages).filter((k) => {
        const p = rsObj(d.pages[k]);
        if (!rsKeyOk(k) || rsNum(p.t) < oldest || !rsNum(p.h)) {
          delete d.pages[k];
          return false;
        }
        return true;
      });
      keys.sort((a, b) => d.pages[b].t - d.pages[a].t);
      for (const k of keys.slice(RS_KEEP)) delete d.pages[k];
    }

    // The page's address as Kit files it: without tracking tags and without the "#" part.
    const rsAddr = (ctx) => ctx.cleanUrl(location.href).replace(/#.*$/, '');
    // "school.test/course/week-3" for the menu
    const rsShort = (k) => k.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

    let rsLive = null; // the running tool, for the menu's part and its button

    function rsPanel(ctx) {
      if (!rsLive) return null;
      const { h, icon, I } = ctx.ui;
      const pages = rsLive.saved().pages;
      const keys = Object.keys(pages)
        .filter(rsKeyOk)
        .sort((a, b) => rsNum(pages[b].t) - rsNum(pages[a].t));
      const here = rsAddr(ctx);
      const box = h('div', { class: 'rs-panel' });
      if (!keys.length) {
        box.append(h('div', { class: 'note', text: 'No pages remembered yet. Scroll down a long page and Kit will remember the spot.' }));
        return box;
      }
      box.append(h('div', { class: 'rs-h', text: keys.length === 1 ? '1 page remembered' : keys.length + ' pages remembered' }));
      box.append(
        h(
          'div',
          { class: 'rs-list' },
          keys.slice(0, RS_SHOWN).map((k) => {
            const p = pages[k];
            const pct = Math.min(100, Math.round((rsNum(p.y) / rsNum(p.h)) * 100));
            return h(
              'div',
              { class: 'rs-row' + (k === here ? ' here' : ''), 'data-page': k },
              h('span', { class: 'rs-addr', text: rsShort(k), title: k + ' (' + ctx.fmtDate(p.t, 'short') + ')' }),
              h('span', { class: 'rs-pct', text: pct + '% down' }),
              h('button', { class: 'ib rs-forget', type: 'button', title: 'Forget this page', 'aria-label': 'Forget ' + rsShort(k), onclick: () => rsLive && rsLive.forget(k) }, icon(I.x, 14))
            );
          })
        )
      );
      if (keys.length > RS_SHOWN) box.append(h('div', { class: 'note', text: 'and ' + (keys.length - RS_SHOWN) + ' more' }));
      return box;
    }

    Kit.tool({
      id: 'resume',
      name: 'Resume reading',
      blurb: 'Takes you back to where you stopped reading on a long page the next time you open it.',
      help: 'Resume reading remembers how far down you scrolled on any page more than three screens long. The next time you open that page by a link, a bookmark or its address, Kit scrolls back to that spot and shows "Picked up where you left off" with a "Back to top" button. It does nothing when you reload the page, go back or forward, open an address with a "#" in it, or start scrolling yourself before it does. Reaching the last screen of a page counts as finished, and the page is forgotten. Its part of the menu lists the remembered pages, each with a button to forget it, and "Forget all" forgets them all; pages are kept on this computer for 30 days.',
      actions: [{ id: 'forget-all', label: 'Forget all', run: () => rsLive && rsLive.forgetAll() }],
      panel: (ctx) => rsPanel(ctx),
      start(ctx) {
        if (!ctx.isTop) return;
        ctx.ui.css(RS_CSS);

        let alive = true;
        let saved = rsNorm(ctx.data.get(null)); // the latest saved value this tab knows of
        let moved = false; // the user has scrolled on this visit, so there is a spot worth writing down
        let waiting = null; // a jump back that is still waiting for the page to grow: { y, h }
        let jumping = -1; // where Kit itself is scrolling to, so that scroll is not taken for the user's
        let debounce = null;

        const read = () => (saved = rsNorm(ctx.data.get(null)));
        const edit = (fn) => {
          saved = rsNorm(
            ctx.data.update((d) => {
              d = rsNorm(d);
              fn(d);
              rsPrune(d);
              return d;
            }, {})
          );
          if (ctx.sectionOpen()) ctx.refreshMenu();
        };
        const screen = () => window.innerHeight || document.documentElement.clientHeight || 1;
        const height = () => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
        const top = () => window.scrollY || document.documentElement.scrollTop || 0;

        // Write down the spot, or forget the page once its last screen is reached.
        function note() {
          if (!alive || !moved || waiting) return;
          const k = rsAddr(ctx);
          if (!rsKeyOk(k)) return;
          const H = height();
          const S = screen();
          const y = Math.round(top());
          if (H <= S * RS_TALL) return; // a short page: nothing to remember
          if (y + S >= H - S) {
            if (rsObj(saved.pages)[k]) edit((d) => delete d.pages[k]); // finished
            return;
          }
          edit((d) => {
            d.pages[k] = { y, h: Math.round(H), t: Date.now() };
          });
        }

        function forget(k) {
          edit((d) => delete d.pages[k]);
        }
        function forgetAll() {
          const old = rsObj(saved.pages);
          if (!Object.keys(old).length) return ctx.toast('No pages to forget');
          edit((d) => {
            d.pages = {};
          });
          ctx.toast('Forgot every remembered page', [
            {
              label: 'Undo',
              run: () =>
                edit((d) => {
                  for (const [k, p] of Object.entries(old)) if (rsKeyOk(k) && !d.pages[k]) d.pages[k] = p;
                }),
            },
          ]);
        }

        /* ---- going back to the saved spot ---- */
        function cancel() {
          waiting = null;
        }
        // Called whenever the page may have grown. Jumps once it is tall enough, or at the end of the wait.
        function tryJump(last) {
          if (!alive || !waiting) return;
          const H = height();
          const S = screen();
          if (H < waiting.h * 0.9 && !last) return; // not tall enough yet
          const want = waiting;
          waiting = null;
          if (H <= S * RS_TALL) return; // never grew into a long page
          const y = Math.min(Math.round((want.y * H) / want.h), H - S);
          if (y < S * RS_FAR) return;
          jumping = y;
          window.scrollTo(0, y);
          ctx.toast('Picked up where you left off', [{ label: 'Back to top', run: () => window.scrollTo(0, 0) }]);
        }

        let nav = '';
        try {
          nav = (performance.getEntriesByType('navigation')[0] || {}).type || '';
        } catch (_) {}
        const k0 = rsAddr(ctx);
        const p0 = rsObj(saved.pages[k0]);
        // Only on an ordinary visit (not a reload or back/forward), with no "#" in the address, to a spot far enough down.
        if (nav === 'navigate' && !location.hash && rsKeyOk(k0) && rsNum(p0.h) && rsNum(p0.y) > screen() * RS_FAR) {
          waiting = { y: rsNum(p0.y), h: rsNum(p0.h) };
          // Try again whenever the page grows, and give up waiting after 5 seconds.
          let ro = null;
          if (typeof ResizeObserver === 'function') {
            ro = new ResizeObserver(() => tryJump(false));
            ctx.whenBody(() => {
              if (!ro) return;
              ro.observe(document.documentElement);
              ro.observe(document.body);
            });
            ctx.cleanup(() => {
              if (ro) ro.disconnect();
              ro = null;
            });
          }
          ctx.whenLoaded(() => tryJump(false));
          ctx.on(window, 'load', () => tryJump(false));
          ctx.after(RS_WAIT, () => {
            tryJump(true);
            if (ro) ro.disconnect();
            ro = null;
          });
        }

        // The user's own hand on the page: the wheel, a touch, a click (also on the scroll bar) or a scrolling key.
        // It cancels a jump that is still waiting, and from then on scrolling is the user's and is written down. (Before
        // it, a scroll is the browser's or the page's own doing, such as the browser putting the spot back on a reload.)
        let touched = false;
        const hand = () => {
          touched = true;
          cancel();
        };
        for (const type of ['wheel', 'touchmove', 'pointerdown']) ctx.on(window, type, hand, { capture: true, passive: true });
        ctx.on(window, 'keydown', (e) => /^(PageUp|PageDown|Home|End|ArrowUp|ArrowDown| |Spacebar)$/.test(e.key) && hand(), { capture: true });

        /* ---- writing the spot down ---- */
        ctx.on(
          window,
          'scroll',
          () => {
            const y = top();
            if (jumping >= 0 && Math.abs(y - jumping) < 2) {
              jumping = -1; // Kit's own jump back: not the user's scrolling, and nothing new to write down
              return;
            }
            // Anything else that moves the page before the jump (dragging the scroll bar, say) cancels it.
            if (waiting && y > 50) cancel();
            if (waiting || !touched) return;
            moved = true;
            clearTimeout(debounce);
            debounce = setTimeout(note, 1000);
          },
          { passive: true }
        );
        ctx.on(document, 'visibilitychange', () => document.visibilityState === 'hidden' && note());
        ctx.on(window, 'pagehide', note);

        ctx.onData(() => {
          read();
          if (ctx.sectionOpen()) ctx.refreshMenu();
        });
        rsLive = { saved: () => saved, forget, forgetAll };
        const me = rsLive;
        ctx.cleanup(() => {
          alive = false;
          waiting = null;
          clearTimeout(debounce);
          if (rsLive === me) rsLive = null;
        });
      },
    });
