    // Site timer: how long you actually spend on each site, per day, and an optional daily limit per site.
    //
    // How it works, in plain words: once a second Kit asks "is this tab in front, is the window in use, and did you
    // do something here in the last minute (or is a video playing)?" Each yes adds one second for this site. Every 15
    // seconds, and when you leave the tab, the seconds are added to the day's total inside Tampermonkey on this
    // computer. Two tabs of the same site each add their own seconds, so they add up. Totals are kept 60 days.
    // A daily limit only ever shows a card over the page: Kit never closes a tab or leaves a page.

    const ST_IDLE = 60000; // after this long without a click, key, scroll or mouse move, time stops counting
    const ST_SAVE = 15; // seconds between saves
    const ST_DAYS = 60; // days of history kept
    const ST_TOP = 8; // sites listed under "Top sites today"
    const ST_MORE = 5; // minutes that "5 more minutes" gives
    const ST_GAP = 16; // the pill's distance from the window's edges

    const ST_CSS = [
      // The pill: bottom-right, above any bar another tool keeps along the bottom (its "bottom" is set in code).
      '.layer>.st-pill{position:fixed;right:16px;bottom:16px;display:flex;align-items:center;gap:6px;padding:5px 11px 5px 9px;border-radius:999px;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.st-pill svg{color:var(--acc)}',
      // Kit's menu (top-right, nearly the full height) would cover it: move it to the menu's left, as the chat does.
      '.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.st-pill{right:448px}',
      '@media (max-width:860px){.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.st-pill{display:none}}',
      // The limit card: the whole window is dimmed and takes the clicks, so the page behind cannot be used.
      '.layer>.st-veil{position:fixed;inset:0;display:grid;place-items:center;padding:16px;background:rgba(10,12,14,.45);animation:rise .2s ease-out}',
      '.layer>.st-veil.done{background:rgba(10,12,14,.78)}',
      '.st-card{width:min(400px,100%);padding:22px 22px 18px;display:flex;flex-direction:column;gap:10px;text-align:center;align-items:center}',
      '.st-card>svg{color:var(--acc)}',
      '.st-title{font-size:17px;font-weight:700;line-height:1.35;overflow-wrap:anywhere}',
      '.st-sub{color:var(--mute);font-size:13px;line-height:1.45}',
      '.st-card .acts{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:6px}',
      '.st-card .b{padding:7px 13px}',
      // the tool's part of the menu
      '.st-panel{display:flex;flex-direction:column;gap:8px}',
      '.st-today{font-size:14px;font-weight:700}',
      '.st-h{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--mute);margin-top:2px}',
      '.st-week{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;align-items:end;height:64px}',
      '.st-day{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:3px;height:100%}',
      '.st-bar{width:100%;max-width:26px;min-height:2px;border-radius:4px 4px 2px 2px;background:var(--raise2)}',
      '.st-day.now .st-bar{background:var(--acc)}',
      '.st-dl{font-size:10.5px;color:var(--mute);line-height:1}',
      '.st-sites{display:flex;flex-direction:column;gap:3px}',
      '.st-site{display:grid;grid-template-columns:minmax(0,1fr) 70px 64px;gap:8px;align-items:center;font-size:12.5px}',
      '.st-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.st-site.here .st-name{font-weight:700}',
      '.st-track{height:6px;border-radius:3px;background:var(--raise)}',
      '.st-fill{height:100%;border-radius:3px;background:var(--acc)}',
      '.st-min{text-align:right;color:var(--mute);font-variant-numeric:tabular-nums}',
      '.st-limit{display:flex;align-items:center;gap:8px}',
      '.st-limit .grow{flex:1;min-width:0}',
      '.st-limit .in{width:76px;flex:none}',
    ].join('\n');

    const stOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
    const stObj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
    const stNum = (n) => (isFinite(Number(n)) && Number(n) > 0 ? Number(n) : 0);
    // A site name that is safe to use as a key in the saved value.
    const stHostOk = (k) => typeof k === 'string' && k !== '' && k !== '__proto__' && k.length < 300;

    // "0 min", "42 min", "1 h 5 min"
    function stFmt(sec) {
      const m = Math.floor(stNum(sec) / 60);
      return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
    }
    const stMinutes = (n) => n + (n === 1 ? ' minute' : ' minutes');
    const stDayKey = (ctx, d) => ctx.fmtDate(d || new Date(), 'iso');
    function stDaysBack(n) {
      const t = new Date();
      return new Date(t.getFullYear(), t.getMonth(), t.getDate() - n);
    }

    // Saved: { days: { 'YYYY-MM-DD': { [site]: seconds } }, limits: { [site]: minutes },
    //          grants: { [site]: { day, until, done } } }
    //   grants are today's answers on the limit card: "until" = seconds allowed after "5 more minutes",
    //   "done" = "Done for today" was pressed. A grant from another day means nothing.
    function stNorm(d) {
      d = stObj(d);
      d.days = stObj(d.days);
      d.limits = stObj(d.limits);
      d.grants = stObj(d.grants);
      return d;
    }
    function stPrune(ctx, d) {
      const oldest = stDayKey(ctx, stDaysBack(ST_DAYS - 1));
      for (const k of Object.keys(d.days)) if (!/^\d{4}-\d\d-\d\d$/.test(k) || k < oldest) delete d.days[k];
      const today = stDayKey(ctx);
      for (const k of Object.keys(d.grants)) if (stObj(d.grants[k]).day !== today) delete d.grants[k];
    }

    let stLive = null; // the running tool, for the menu's part and its button

    function stPanel(ctx) {
      if (!stLive) return null;
      const { h } = ctx.ui;
      const d = stLive.saved();
      const host = ctx.host;
      const today = stDayKey(ctx);
      const box = h('div', { class: 'st-panel' });
      const todayLine = h('div', { class: 'st-today', text: 'Today on ' + host + ': ' + stFmt(stLive.used()) });
      box.append(todayLine);

      // This site's last 7 days, oldest first, as a row of small bars.
      const week = [];
      for (let i = 6; i >= 0; i--) {
        const day = stDaysBack(i);
        const key = stDayKey(ctx, day);
        week.push({ day, key, sec: key === today ? stLive.used() : stNum(stObj(d.days[key])[host]) });
      }
      const most = Math.max(60, ...week.map((x) => x.sec));
      box.append(h('div', { class: 'st-h', text: 'Last 7 days on ' + host }));
      box.append(
        h(
          'div',
          { class: 'st-week' },
          week.map((x) => {
            const say = x.day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ': ' + stFmt(x.sec);
            return h(
              'div',
              { class: 'st-day' + (x.key === today ? ' now' : ''), title: say, 'aria-label': say, 'data-day': x.key },
              h('div', { class: 'st-bar', style: 'height:' + Math.round((x.sec / most) * 44) + 'px' }),
              h('div', { class: 'st-dl', text: x.day.toLocaleDateString('en-US', { weekday: 'narrow' }) })
            );
          })
        )
      );

      // Today's top sites, this one included with its unsaved seconds.
      const row = Object.assign({}, stObj(d.days[today]));
      if (stHostOk(host)) row[host] = stLive.used();
      const top = Object.keys(row)
        .filter((k) => stHostOk(k) && stNum(row[k]) >= 1)
        .sort((a, b) => stNum(row[b]) - stNum(row[a]))
        .slice(0, ST_TOP);
      box.append(h('div', { class: 'st-h', text: 'Top sites today' }));
      if (!top.length) box.append(h('div', { class: 'note', text: 'Nothing counted yet today.' }));
      else {
        const first = stNum(row[top[0]]) || 1;
        box.append(
          h(
            'div',
            { class: 'st-sites' },
            top.map((k) =>
              h(
                'div',
                { class: 'st-site' + (k === host ? ' here' : ''), 'data-site': k },
                h('span', { class: 'st-name', text: k, title: k }),
                h('span', { class: 'st-track' }, h('span', { class: 'st-fill', style: 'display:block;width:' + Math.max(3, Math.round((stNum(row[k]) / first) * 100)) + '%' })),
                h('span', { class: 'st-min', text: stFmt(row[k]) })
              )
            )
          )
        );
      }

      // The daily limit for this site.
      const lim = stNum(d.limits[host]);
      const apply = () => stLive && stLive.setLimit(input.value);
      const input = h('input', { class: 'in st-limit-in', type: 'number', min: '0', max: '1440', step: '5', value: lim ? String(lim) : '0', 'data-keep': 'st-limit', title: 'Daily limit on ' + host + ' in minutes, 0 for none', onchange: apply });
      input._enter = apply;
      box.append(h('div', { class: 'st-limit' }, h('span', { class: 'grow', text: 'Daily limit on ' + host + ' (minutes, 0 = none)' }), input));
      box.append(h('div', { class: 'note', text: 'Counted only while this tab is in front and in use. Kept on this computer for 60 days, never sent anywhere.' }));
      stLive.todayLine = todayLine;
      return box;
    }

    Kit.tool({
      id: 'site-timer',
      name: 'Site timer',
      blurb: 'Counts the time you actually spend on each site every day, with an optional daily limit per site.',
      help: 'Site timer counts time only while a tab is in front, the window is in use and you have clicked, typed, scrolled or moved the mouse in the last minute, or a video is playing. Its part of the menu shows today\'s time on this site, a bar for each of the last 7 days and today\'s top sites. To set a daily limit for the site you are on, type the minutes into the box there (0 means no limit). When the limit is reached a card covers the page with "5 more minutes", "Done for today" (the card then stays for the rest of the day) and "Remove the limit"; Kit never closes the tab or leaves the page. Switch on "Show a small timer on the page" for a small pill with today\'s time in the bottom-right corner. Everything stays inside Tampermonkey on this computer, and "Clear history" deletes the totals.',
      options: [{ id: 'pill', label: 'Show a small timer on the page', type: 'toggle', default: false }],
      actions: [{ id: 'clear', label: 'Clear history', run: () => stLive && stLive.clear() }],
      panel: (ctx) => stPanel(ctx),
      start(ctx) {
        if (!ctx.isTop) return;
        const { h, icon, I } = ctx.ui;
        ctx.ui.css(ST_CSS);
        const host = ctx.host;

        let alive = true;
        let saved = stNorm(ctx.data.get(null)); // the latest saved value this tab knows of
        let pending = 0; // seconds counted here and not saved yet
        let pendDay = stDayKey(ctx); // the day those seconds belong to
        let sinceSave = 0;
        let lastUse = Date.now(); // arriving on a page counts as using it
        let pill = null;
        let veil = null; // the limit card, while it shows
        let lifted = -1;

        const read = () => (saved = stNorm(ctx.data.get(null)));
        const used = () => {
          const today = stDayKey(ctx);
          return stNum(stObj(saved.days[today])[host]) + (pendDay === today ? pending : 0);
        };
        const edit = (fn) => {
          saved = stNorm(
            ctx.data.update((d) => {
              d = stNorm(d);
              fn(d);
              stPrune(ctx, d);
              return d;
            }, {})
          );
        };

        // Add the counted seconds to what is saved. update() reads the latest value first, so another tab's
        // seconds are kept and both add up.
        function save() {
          sinceSave = 0;
          if (!pending) return read();
          const n = pending;
          const day = pendDay;
          pending = 0;
          edit((d) => {
            if (!stHostOk(host)) return;
            const row = stObj(d.days[day]);
            row[host] = stNum(row[host]) + n;
            d.days[day] = row;
          });
        }

        /* ---- is the time counting right now? ---- */
        const use = () => {
          lastUse = Date.now();
        };
        for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) ctx.on(window, type, use, { capture: true, passive: true });
        ctx.on(document, 'visibilitychange', () => (document.visibilityState === 'visible' ? use() : save()));
        ctx.on(window, 'focus', use);
        ctx.on(window, 'pagehide', save);
        function videoPlaying() {
          for (const v of document.querySelectorAll('video')) if (!v.paused && !v.ended && v.readyState > 2) return true;
          return false;
        }
        function counting() {
          if (!stHostOk(host) || veil) return false; // time behind the limit card is not counted
          if (document.visibilityState !== 'visible' || !document.hasFocus()) return false;
          return Date.now() - lastUse < ST_IDLE || videoPlaying();
        }

        /* ---- the daily limit ---- */
        const limitOf = () => stNum(saved.limits[host]);
        const grant = () => {
          const g = stObj(saved.grants[host]);
          return g.day === stDayKey(ctx) ? g : {};
        };
        const over = () => {
          const lim = limitOf();
          if (!lim) return false;
          const g = grant();
          return !!g.done || used() >= Math.max(lim * 60, stNum(g.until));
        };
        function setGrant(g) {
          edit((d) => {
            d.grants[host] = Object.assign({ day: stDayKey(ctx) }, g);
          });
        }
        function more() {
          save();
          setGrant({ until: used() + ST_MORE * 60 });
          sync();
        }
        function done() {
          save();
          setGrant(Object.assign({}, grant(), { done: true }));
          sync();
        }
        function removeLimit() {
          const was = limitOf();
          edit((d) => {
            delete d.limits[host];
            delete d.grants[host];
          });
          sync();
          ctx.refreshMenu();
          ctx.toast('The daily limit on ' + host + ' is removed', [{ label: 'Undo', run: () => setLimit(was) }]);
        }
        function setLimit(v) {
          const n = Math.round(Number(String(v).trim() || 0));
          if (!isFinite(n) || n < 0 || n > 1440) return ctx.toast('Type a number of minutes from 0 to 1440');
          if (n === limitOf()) return;
          edit((d) => {
            if (n) d.limits[host] = n;
            else delete d.limits[host];
            delete d.grants[host];
          });
          sync();
          ctx.toast(n ? 'Daily limit on ' + host + ': ' + stMinutes(n) : 'No daily limit on ' + host);
        }

        function showCard() {
          const isDone = !!grant().done;
          const lim = limitOf();
          if (veil && veil.done === isDone && veil.lim === lim) return;
          hideCard();
          const title = isDone ? 'Done for today on ' + host : 'You have used your ' + stMinutes(lim) + ' on ' + host + ' today';
          const sub = isDone ? 'The page stays as it is behind this card. It will be free again tomorrow.' : 'Take a break, or give yourself a few more minutes.';
          const box = h(
            'div',
            { class: 'st-veil' + (isDone ? ' done' : '') },
            h(
              'div',
              { class: 'card st-card', role: 'dialog', 'aria-label': 'Daily limit reached' },
              icon(I.clock, 26),
              h('div', { class: 'st-title', text: title }),
              h('div', { class: 'st-sub', text: sub }),
              h(
                'div',
                { class: 'acts' },
                isDone ? null : h('button', { class: 'b acc st-more', type: 'button', text: ST_MORE + ' more minutes', onclick: more }),
                isDone ? null : h('button', { class: 'b st-done', type: 'button', text: 'Done for today', onclick: done }),
                h('button', { class: 'b st-remove', type: 'button', text: 'Remove the limit', onclick: removeLimit })
              )
            )
          );
          // Keep the mouse wheel and touch scrolling from moving the page behind the card.
          const hold = (e) => e.preventDefault();
          box.addEventListener('wheel', hold, { passive: false });
          box.addEventListener('touchmove', hold, { passive: false });
          ctx.ui.layer().append(box);
          veil = { box, done: isDone, lim };
        }
        function hideCard() {
          if (!veil) return;
          veil.box.remove();
          veil = null;
        }

        /* ---- the small pill ---- */
        function drawPill() {
          if (!ctx.opt('pill')) return;
          if (!pill) {
            const text = h('span', { class: 'st-text' });
            const box = h('div', { class: 'card st-pill', title: 'Time on ' + host + ' today' }, icon(I.clock, 14), text);
            ctx.ui.layer().append(box);
            ctx.ui.minimize(box, { id: 'pill', end: true }); // a "–" that tucks it away as a widget top left
            pill = { box, text };
          }
          const s = stFmt(used());
          if (pill.text.textContent !== s) pill.text.textContent = s;
          // Sit above any bar another tool keeps along the bottom, and keep room above the pill for Kit's
          // messages and the chat. The room the others ask for is read with this tool's own share taken out.
          const tall = pill.box.offsetHeight;
          ctx.ui.lift(0);
          const root = pill.box.parentNode && pill.box.parentNode.parentNode;
          const others = (root && parseFloat(root.style.getPropertyValue('--lift'))) || 0;
          pill.box.style.bottom = ST_GAP + others + 'px';
          lifted = tall ? others + tall + 8 : 0;
          ctx.ui.lift(lifted);
        }

        // Bring the screen in line with what is saved.
        function sync() {
          if (!alive) return;
          if (over()) showCard();
          else hideCard();
          drawPill();
          if (stLive && stLive.todayLine && stLive.todayLine.isConnected) stLive.todayLine.textContent = 'Today on ' + host + ': ' + stFmt(used());
        }

        function tick() {
          if (!alive) return;
          const today = stDayKey(ctx);
          if (pending && pendDay !== today) save(); // a new day began: the seconds so far belong to the old one
          pendDay = today;
          if (counting()) pending++;
          if (++sinceSave >= ST_SAVE) save();
          sync();
        }

        function clear() {
          const old = stObj(saved.days);
          edit((d) => {
            d.days = {};
          });
          pending = 0;
          sync();
          ctx.refreshMenu();
          ctx.toast('History cleared', [
            {
              label: 'Undo',
              run: () => {
                edit((d) => {
                  for (const [day, row] of Object.entries(old)) {
                    const into = stObj(d.days[day]);
                    for (const [k, s] of Object.entries(stObj(row))) if (stHostOk(k)) into[k] = stNum(into[k]) + stNum(s);
                    d.days[day] = into;
                  }
                });
                sync();
                ctx.refreshMenu();
              },
            },
          ]);
        }

        ctx.onData(() => {
          read();
          sync();
        });
        ctx.every(1000, tick);
        stLive = { saved: () => saved, used, setLimit, clear, todayLine: null };
        const me = stLive;
        ctx.cleanup(() => {
          save();
          alive = false;
          hideCard();
          if (pill) pill.box.remove();
          pill = null;
          if (lifted > 0) ctx.ui.lift(0);
          if (stLive === me) stLive = null;
        });
        sync();
      },
    });
