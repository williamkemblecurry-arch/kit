    // Page watcher: tells you when one part of a page changes (a grade posted, a price, a status).
    // A script can only see a page by loading it. So while a watched page stays open, the tab reloads itself every
    // few minutes, reads the watched part again and compares it with what it said the time before.

    const WATCH_CHOICES = [1, 2, 5, 15, 30, 60]; // minutes between checks that the card offers
    const WATCH_EVERY = 5; // the one picked to begin with
    const MARK = '● '; // goes in front of the tab's title after a change, so the tab stands out
    const KEEP_LOG = 10; // changes remembered per watch
    const KEEP_TEXT = 2000; // characters of the watched text that are kept and compared
    const MISS_LIMIT = 3; // checks in a row that may fail to find the part before watching pauses
    const QUIET_MS = 60000; // no reload this soon after you typed
    const RETRY_MS = 30000; // when a reload had to wait, try again after this long
    const FIND_MS = 15000; // how long to wait for the watched part to show up after a load
    const SETTLE_MS = 2000; // then let the page finish filling in before reading it
    const HONEST = 'Keep this tab open. It reloads itself to check.';
    const GONE = 'The watched part is no longer on the page';
    const WAITS = {
      typing: 'waiting while you type',
      unsaved: 'waiting, a box here holds text you have not sent',
      busy: 'waiting while Kit is open',
      offline: 'waiting, you are offline',
    };

    const CSS = [
      // The pill and the card sit bottom-right. While they show, the tool keeps room free along the bottom edge
      // (ctx.ui.lift), so Kit's messages and the chat sit above them instead of on top of them.
      '.layer>.watcher-pill{position:fixed;right:16px;bottom:16px;max-width:min(470px,calc(100vw - 32px));border-radius:19px;padding:5px;display:flex;flex-direction:column;gap:5px;font-size:12.5px}',
      '.layer>.watcher-card{position:fixed;right:16px;bottom:16px;width:min(348px,calc(100vw - 32px));padding:14px;display:flex;flex-direction:column;gap:11px}',
      // Kit's menu (top-right, nearly the full height) would cover them: move them to its left, as the chat does.
      '.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.watcher-pill,.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.watcher-card{right:448px}',
      '@media (max-width:860px){.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.watcher-pill,.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.watcher-card{display:none}}',
      '.watcher-row{display:flex;align-items:center;gap:8px;padding-left:10px;white-space:nowrap}',
      '.watcher-row svg{color:var(--acc)}',
      '.watcher-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;padding-right:4px}',
      '.watcher-pill .b{padding:4px 11px;border-radius:999px;font-size:12px;font-weight:600}',
      '.watcher-changed{display:flex;align-items:center;gap:8px;padding:3px 0 7px 12px;border-bottom:1px solid var(--line)}',
      '.watcher-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--warn);box-shadow:0 0 0 3px rgba(255,180,84,.22)}',
      '.watcher-ctext{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.watcher-head{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px}',
      '.watcher-head svg{color:var(--acc)}',
      '.watcher-head .grow{flex:1}',
      '.watcher-head .ib{margin:-5px -6px -5px 0}',
      '.watcher-quote{padding:8px 10px;border-radius:9px;background:var(--raise);border-left:3px solid var(--acc);font-size:12.5px;line-height:1.45;max-height:80px;overflow:hidden;overflow-wrap:anywhere}',
      '.watcher-evs{display:flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:12.5px}',
      '.watcher-evs .mute:first-child{margin-right:4px}',
      '.watcher-evs .mute:last-child{margin-left:4px}',
      '.watcher-ev{min-width:32px;padding:5px 7px;border-radius:8px;background:var(--raise);font-variant-numeric:tabular-nums;font-weight:600;text-align:center}',
      '.watcher-ev:hover{background:var(--raise2)}',
      '.watcher-ev[aria-pressed=true]{background:var(--acc);color:var(--acc-ink)}',
      // the list in the menu
      '.watcher-panel{display:flex;flex-direction:column;gap:7px}',
      '.watcher-where{display:flex;flex-direction:column;gap:1px}',
      '.watcher-addr{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}',
      '.watcher-sub{font-size:11.5px;color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.watcher-h{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--mute);margin-top:4px}',
      '.watcher-log{display:flex;flex-direction:column;gap:1px;font-size:12px;padding:6px 9px;border-radius:8px;background:rgba(0,0,0,.22);overflow-wrap:anywhere}',
      '.watcher-log .mute{font-size:11px}',
    ].join('\n');

    const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    // Shorten text to at most n characters, with "…" when something was cut.
    const clip = (s, n) => {
      const t = String(s === null || s === undefined ? '' : s);
      return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
    };
    const isWatch = (w) => !!w && typeof w === 'object' && typeof w.sel === 'string' && w.sel !== '';
    // Minutes between checks for one watch. Anything odd in the saved value becomes 5, and it is never under 1,
    // so a damaged value cannot make a tab reload over and over.
    const minutes = (w) => {
      const m = Number(w.every);
      return isFinite(m) && m >= 1 ? Math.min(m, 1440) : WATCH_EVERY;
    };
    // When the next check is due: a set time after the last one.
    const dueAt = (w) => (Number(w.at) || 0) + minutes(w) * 60000;
    // Watches are saved per address: the tidy address, without the part after "#".
    const pageKey = (ctx) => String(ctx.cleanUrl(location.href)).split('#')[0];
    const titleNow = (ctx) => document.title.replace(/^(?:● )+/, '').trim() || ctx.host;
    const find = (sel) => {
      try {
        return document.querySelector(sel);
      } catch (_) {
        return null;
      }
    };
    // What a part of the page says, tidied so that spacing alone never counts as a change.
    function textOf(el) {
      let s = '';
      try {
        s = typeof el.innerText === 'string' ? el.innerText : el.textContent || '';
      } catch (_) {}
      return s.replace(/\s+/g, ' ').trim().slice(0, KEEP_TEXT);
    }
    const clock = (ms) => {
      const s = Math.max(0, Math.ceil(ms / 1000));
      return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    };
    // "today, 3:04 PM" or "Nov 28, 3:04 PM"
    function when(ctx, at) {
      const d = new Date(at);
      if (isNaN(d)) return '';
      const day = d.toDateString() === new Date().toDateString() ? 'today' : ctx.fmtDate(d, 'short').replace(/, \d{4}$/, '');
      return day + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }

    // Saved: { watches: { [address]: { sel, last, every, on, log: [{ at, from, to }], at, misses, unseen, gone } } }
    //   sel = how to find the part again, last = what it said at the last check, every = minutes between checks,
    //   at = when it was last checked, misses = checks in a row that did not find it, unseen = a change not yet OK'd.
    function watchesOf(ctx) {
      const d = ctx.data.get(null);
      const w = d && typeof d === 'object' && d.watches;
      return w && typeof w === 'object' && !Array.isArray(w) ? w : {};
    }
    // Every change to the saved watches goes through here. It reads the latest saved value first and touches only
    // what it means to, so another tab's changes are not overwritten.
    function change(ctx, edit) {
      ctx.data.update((d) => {
        if (!d || typeof d !== 'object' || Array.isArray(d)) d = {};
        if (!d.watches || typeof d.watches !== 'object' || Array.isArray(d.watches)) d.watches = {};
        edit(d.watches);
        return d;
      }, {});
    }

    let live = null; // the running tool's handles, for the menu's button and list

    // The list in the tool's part of the menu: every watch on every site, and this page's changes.
    function panelFor(ctx) {
      const { h, icon, I } = ctx.ui;
      const watches = watchesOf(ctx);
      const here = pageKey(ctx);
      const keys = Object.keys(watches)
        .filter((k) => isWatch(watches[k]))
        .sort((a, b) => (b === here) - (a === here) || (Number(watches[b].at) || 0) - (Number(watches[a].at) || 0));
      const after = () => {
        if (live) live.sync();
        ctx.refreshMenu();
      };
      const box = h('div', { class: 'watcher-panel' }, h('div', { class: 'note', text: HONEST + ' A closed tab is not checked.' }));
      if (!keys.length) box.append(h('div', { class: 'note', text: 'Nothing is being watched yet.' }));
      for (const k of keys) {
        const w = watches[k];
        const log = Array.isArray(w.log) ? w.log : [];
        const lastChange = log.length ? 'Changed ' + when(ctx, log[log.length - 1].at) : 'No change seen yet';
        const sub = w.gone && !w.on ? 'Paused, that part was not found' : lastChange + ' · every ' + minutes(w) + ' min';
        const sw = h(
          'button',
          {
            class: 'sw',
            type: 'button',
            role: 'switch',
            'aria-checked': String(!!w.on),
            title: (w.on ? 'Stop watching ' : 'Watch again: ') + k,
            onclick: () => {
              change(ctx, (all) => {
                const x = all[k];
                if (!isWatch(x)) return;
                x.on = !x.on;
                if (!x.on) return;
                x.misses = 0;
                delete x.gone;
                x.at = Date.now();
              });
              after();
            },
          },
          h('span', { class: 'track' }, h('span', { class: 'knob' }))
        );
        box.append(
          h(
            'div',
            { class: 'line watcher-item', 'data-address': k },
            h('div', { class: 'grow watcher-where' }, h('div', { class: 'watcher-addr', text: k.replace(/^https?:\/\/(www\.)?/, ''), title: k }), h('div', { class: 'watcher-sub', text: sub, title: 'Watching: ' + clip(w.last, 200) })),
            k === here ? h('span', { class: 'tag', text: 'this page' }) : null,
            sw,
            h(
              'button',
              {
                class: 'ib watcher-del',
                type: 'button',
                title: 'Delete this watch',
                onclick: () => {
                  change(ctx, (all) => {
                    delete all[k];
                  });
                  after();
                },
              },
              icon(I.trash)
            )
          )
        );
      }
      const mine = own(watches, here) ? watches[here] : null;
      if (isWatch(mine)) {
        box.append(h('div', { class: 'watcher-h', text: 'Changes on this page' }));
        const log = Array.isArray(mine.log) ? mine.log.slice().reverse() : [];
        if (!log.length) box.append(h('div', { class: 'note', text: 'No change seen yet.' }));
        for (const e of log) box.append(h('div', { class: 'watcher-log' }, h('span', { class: 'mute', text: when(ctx, e.at) }), h('span', { text: '“' + clip(e.from, 70) + '” became “' + clip(e.to, 70) + '”' })));
      }
      return box;
    }

    Kit.tool({
      id: 'watcher',
      name: 'Page watcher',
      blurb: 'Tells you when one part of a page changes, such as a grade, a price or a status. The tab reloads itself to check.',
      help: 'Press its shortcut, or use "Watch part of this page" here, then click the part of the page to watch (the arrow keys make the outline bigger or smaller) and choose how many minutes apart to check. A small pill in the bottom-right corner counts down to the next check and has Check now and Stop. Keep the tab open: it reloads itself to check, but waits while you are typing or a box on the page holds text you have not sent. When the part changes you get a desktop notification, a tone, a dot in front of the tab\'s title and a message with the old and new text. If the part cannot be found three checks in a row, watching pauses and you are told once. Every watch on every site is listed here, where you can switch it on or off, delete it, and see this page\'s changes.',
      keys: [{ id: 'watch', label: 'Watch part of this page', combo: { code: 'KeyW', alt: true, shift: true } }],
      options: [{ id: 'tone', label: 'Play a tone when the watched part changes', type: 'toggle', default: true }],
      actions: [{ id: 'watch', label: 'Watch part of this page', run: () => live && live.pick() }],
      panel: (ctx) => panelFor(ctx),
      start(ctx) {
        if (!ctx.isTop) return;
        const { h, icon, I } = ctx.ui;
        ctx.ui.css(CSS);

        let alive = true; // false once the tool is switched off
        let key = pageKey(ctx); // the address this tab is on
        let active = false; // is this address being watched right now
        let run = 0; // goes up each time a check starts; an older check that is still waiting then gives up
        let checked = true; // false while the check after a load is still under way
        let leaving = false; // true once the browser has been asked to reload
        let lastTyped = 0; // when you last typed anything on this page
        let holdUntil = 0; // a reload that had to wait is tried again at this time
        let holdWhy = '';
        let ticker = 0;
        let lifted = -1;
        let pill = null;
        let card = null;
        const typedIn = new Set(); // writing areas of the page (not boxes) you typed in during this visit

        // The watch for this address, if there is one, read fresh from what is saved.
        const here = () => {
          const all = watchesOf(ctx);
          const w = own(all, key) ? all[key] : null;
          return isWatch(w) ? w : null;
        };

        /* ---- the tab title's dot ---- */
        function markTitle(on) {
          if (document.readyState === 'loading') return; // the page's own title may not have arrived yet
          const marked = document.title.startsWith(MARK);
          if (on && !marked) document.title = MARK + document.title;
          else if (!on && marked) document.title = document.title.slice(MARK.length);
        }

        /* ---- the pill in the corner ---- */
        function showPill() {
          if (pill) return pill;
          const text = h('span', { class: 'watcher-text' });
          const changedText = h('span', { class: 'watcher-ctext' });
          const changed = h('div', { class: 'watcher-changed', hidden: true }, h('span', { class: 'watcher-dot' }), changedText, h('button', { class: 'b watcher-ok', type: 'button', text: 'OK', title: 'I have seen the change', onclick: seen }));
          const box = h(
            'div',
            { class: 'card watcher-pill', title: HONEST },
            changed,
            h(
              'div',
              { class: 'watcher-row' },
              icon(I.eye, 15),
              text,
              h('button', { class: 'b watcher-now', type: 'button', text: 'Check now', title: 'Reload this page and look now', onclick: checkNow }),
              h('button', { class: 'b watcher-stop', type: 'button', text: 'Stop', title: 'Stop watching this page', onclick: stop })
            )
          );
          ctx.ui.layer().append(box);
          ctx.ui.minimize(box, { id: 'pill', bar: box.lastElementChild, end: true }); // "–" after Stop: a widget top left
          pill = { box, text, changed, changedText };
          return pill;
        }
        const setText = (el, s) => {
          if (el.textContent !== s) el.textContent = s;
        };
        // Keep room along the bottom edge for whichever piece of ours shows, so messages and the chat sit above it.
        function lift() {
          const el = card ? card.box : pill && !pill.box.hidden ? pill.box : null;
          const px = el && el.offsetHeight ? el.offsetHeight + 8 : 0;
          if (px !== lifted) ctx.ui.lift((lifted = px));
        }

        // Bring what is on screen in line with what is saved: the pill, its words, the tab title, the clock.
        function draw() {
          if (!alive) return;
          const w = here();
          active = !!(w && w.on);
          markTitle(active && !!w.unseen);
          if (!active) {
            if (pill) pill.box.remove();
            pill = null;
            if (ticker) clearInterval(ticker);
            ticker = 0;
            return lift();
          }
          if (!ticker) ticker = ctx.every(1000, tick);
          const p = showPill();
          p.box.hidden = !!card;
          const now = Date.now();
          let phase = 'reloading';
          if (!leaving) {
            if (!checked) phase = 'checking this page';
            else if (now < dueAt(w)) phase = 'next check in ' + clock(dueAt(w) - now);
            else if (holdWhy && now < holdUntil) phase = WAITS[holdWhy];
          }
          setText(p.text, 'Watching · ' + phase);
          const log = Array.isArray(w.log) ? w.log : [];
          const last = w.unseen && log.length ? log[log.length - 1] : null;
          p.changed.hidden = !last;
          if (last) {
            setText(p.changedText, 'Changed ' + when(ctx, last.at) + ' · now “' + clip(last.to, 60) + '”');
            p.changed.title = 'Was: ' + clip(last.from, 300) + '\nNow: ' + clip(last.to, 300);
          }
          lift();
        }

        /* ---- may the tab reload right now? ---- */
        // Typing anywhere (a box of the page or of Kit) holds the reload back for a minute.
        ctx.on(window, 'keydown', (e) => {
          if (ctx.isTyping(e)) lastTyped = Date.now();
        }, true);
        // Writing areas that are not boxes (a page's own editor) keep no "value" to compare: remember the ones typed in.
        ctx.on(window, 'input', (e) => {
          if (ctx.fromUi(e)) return;
          lastTyped = Date.now();
          const el = e.target;
          if (el && el.nodeType === 1 && el.isContentEditable && typedIn.size < 50) typedIn.add(el);
        }, true);
        const TEXTY = /^(text|search|email|url|tel|number|password|)$/i;
        // Is there text on the page that a reload would throw away? A box whose text is not what the page came with,
        // a writing area typed in during this visit, or an editor in a frame of this site that holds the cursor.
        function unsavedText() {
          for (const el of document.querySelectorAll('textarea, input')) {
            if (el.localName === 'input' && !TEXTY.test(el.getAttribute('type') || '')) continue;
            if (el.disabled || el.readOnly || !el.getClientRects().length) continue;
            if (el.value !== el.defaultValue && el.value.trim()) return true;
          }
          for (const el of typedIn) {
            if (!el.isConnected) typedIn.delete(el);
            else if ((el.innerText || '').trim()) return true;
          }
          const f = document.activeElement;
          if (f && f.localName === 'iframe') {
            try {
              const d = f.contentDocument;
              if (d && d.body && (d.designMode === 'on' || d.body.isContentEditable) && (d.body.innerText || '').trim()) return true;
            } catch (_) {}
          }
          return false;
        }
        function whyWait() {
          if (card || ctx.menuOpen()) return 'busy';
          if (Date.now() - lastTyped < QUIET_MS) return 'typing';
          if (unsavedText()) return 'unsaved';
          if (navigator.onLine === false) return 'offline';
          return '';
        }

        function reload() {
          if (!alive || leaving) return;
          leaving = true;
          draw();
          // If the page will not go (some ask "leave this page?"), carry on as before.
          ctx.after(10000, () => {
            leaving = false;
            if (alive) draw();
          });
          try {
            location.reload();
          } catch (_) {
            leaving = false;
          }
        }

        // Once a second while this page is watched: update the countdown, and reload when it is time and safe.
        function tick() {
          if (!alive || leaving) return;
          const nowKey = pageKey(ctx);
          if (nowKey !== key) {
            key = nowKey; // the site moved to another address without loading a new page
            return begin();
          }
          const w = here();
          if (!w || !w.on) return draw();
          const now = Date.now();
          if (!checked || now < dueAt(w) || now < holdUntil) return draw();
          holdWhy = whyWait();
          if (holdWhy) {
            holdUntil = now + RETRY_MS;
            return draw();
          }
          reload();
        }

        /* ---- the check after each load ---- */
        function begin() {
          run++;
          holdUntil = 0;
          holdWhy = '';
          const w = here();
          if (!w || !w.on) {
            checked = true;
            return draw();
          }
          check(w);
        }

        function check(w) {
          const my = ++run;
          checked = false;
          draw();
          let deadline = 0;
          const look = () => {
            if (!alive || my !== run) return;
            if (!deadline) deadline = Date.now() + FIND_MS;
            if (find(w.sel)) {
              // It is there. Give the page a moment to finish filling in, then read it.
              return ctx.after(SETTLE_MS, () => {
                if (!alive || my !== run) return;
                const el = find(w.sel);
                if (el) return read(el);
                if (Date.now() >= deadline) return missed();
                ctx.after(1000, look);
              });
            }
            if (Date.now() >= deadline) return missed();
            ctx.after(1000, look);
          };
          ctx.whenLoaded(look);
        }

        function read(el) {
          const text = textOf(el);
          let hit = null;
          change(ctx, (all) => {
            const x = all[key];
            if (!isWatch(x) || !x.on) return;
            x.misses = 0;
            x.at = Date.now();
            if (typeof x.last !== 'string') x.last = text;
            if (text === x.last) return;
            hit = { at: x.at, from: x.last, to: text };
            x.log = (Array.isArray(x.log) ? x.log : []).concat({ at: hit.at, from: clip(hit.from, 500), to: clip(hit.to, 500) }).slice(-KEEP_LOG);
            x.last = text; // the new text is what the next check compares with
            x.unseen = true;
          });
          checked = true;
          if (hit) {
            ctx.notify('Changed: ' + titleNow(ctx), clip(hit.to, 120) || 'The watched part is now empty.');
            if (ctx.opt('tone')) ctx.beep();
            ctx.toast('The watched part changed. Was: “' + clip(hit.from, 80) + '”. Now: “' + clip(hit.to, 80) + '”.', [{ label: 'OK', run: seen }]);
          }
          draw();
          ctx.refreshMenu();
        }

        function missed() {
          let paused = false;
          change(ctx, (all) => {
            const x = all[key];
            if (!isWatch(x) || !x.on) return;
            x.at = Date.now();
            x.misses = (Number(x.misses) || 0) + 1;
            if (x.misses < MISS_LIMIT) return;
            x.on = false;
            x.gone = true;
            paused = true;
          });
          checked = true;
          if (paused) {
            ctx.notify(GONE, titleNow(ctx) + '. Watching is paused.');
            if (ctx.opt('tone')) ctx.beep();
            ctx.toast(GONE + '. Watching is paused.', [{ label: 'OK', run() {} }]);
          }
          draw();
          ctx.refreshMenu();
        }

        /* ---- the buttons ---- */
        function seen() {
          change(ctx, (all) => {
            if (isWatch(all[key])) delete all[key].unseen;
          });
          draw();
        }
        function setOn(on) {
          change(ctx, (all) => {
            const x = all[key];
            if (!isWatch(x)) return;
            x.on = on;
            if (on) x.at = Date.now();
          });
          sync();
          ctx.refreshMenu();
        }
        function stop() {
          setOn(false);
          ctx.toast('Stopped watching this page', [{ label: 'Undo', run: () => setOn(true) }]);
        }
        function checkNow() {
          if (unsavedText()) return ctx.toast('A box on this page holds text you have not sent. Reloading would lose it.', [{ label: 'Reload anyway', run: reload }]);
          reload();
        }
        // Something saved may have changed (the menu, or another tab): start or stop watching this page to match.
        function sync() {
          if (!alive) return;
          const w = here();
          if (w && w.on && !active) begin();
          else draw();
        }

        /* ---- starting a watch: click a part of the page, then say how often ---- */
        function closeCard() {
          if (!card) return;
          card.box.remove();
          card.offEsc();
          card = null;
          draw();
        }
        async function pick() {
          closeCard();
          const el = await ctx.pickElement('Click the part of the page to watch');
          if (!alive || !el) return;
          const again = [{ label: 'Pick again', run: pick }];
          if (/^(input|textarea|select)$/.test(el.localName) || el.isContentEditable) return ctx.toast('That is a box you type in. Pick a part of the page that shows text.', again);
          const text = textOf(el);
          if (!text) return ctx.toast('That part has no text to watch. Pick a part that shows text.', again);
          let sel = '';
          try {
            sel = ctx.selectorFor(el);
          } catch (_) {}
          if (!sel || find(sel) !== el) return ctx.toast('Kit could not pin down that part. Try a slightly bigger part.', again);

          let every = WATCH_EVERY;
          const choices = WATCH_CHOICES.map((m) =>
            h('button', {
              class: 'watcher-ev',
              type: 'button',
              'data-min': String(m),
              'aria-pressed': String(m === every),
              title: 'Check every ' + m + (m === 1 ? ' minute' : ' minutes'),
              text: String(m),
              onclick: () => {
                every = m;
                for (const b of choices) b.setAttribute('aria-pressed', String(b.getAttribute('data-min') === String(m)));
              },
            })
          );
          const start = () => {
            key = pageKey(ctx);
            change(ctx, (all) => {
              all[key] = { sel, last: text, every, on: true, log: [], at: Date.now(), misses: 0 };
            });
            run++; // a check of an earlier watch that is still waiting gives up
            checked = true;
            holdUntil = 0;
            closeCard();
            ctx.refreshMenu();
            ctx.toast('Watching that part. ' + HONEST);
          };
          const box = h(
            'div',
            { class: 'card watcher-card', role: 'dialog', 'aria-label': 'Watch this part' },
            h('div', { class: 'watcher-head' }, icon(I.eye, 17), h('span', { class: 'grow', text: 'Watch this part' }), h('button', { class: 'ib', type: 'button', title: 'Cancel  (Esc)', onclick: closeCard }, icon(I.x))),
            h('div', { class: 'watcher-quote', text: clip(text, 170) }),
            here() ? h('div', { class: 'note', text: 'This takes the place of the part you were watching on this page.' }) : null,
            h('div', { class: 'watcher-evs' }, h('span', { class: 'mute', text: 'Check every' }), choices, h('span', { class: 'mute', text: 'minutes' })),
            h('div', { class: 'note', text: HONEST }),
            h('div', { class: 'acts' }, h('button', { class: 'b acc watcher-go', type: 'button', text: 'Start watching', onclick: start }), h('button', { class: 'b watcher-cancel', type: 'button', text: 'Cancel', onclick: closeCard }))
          );
          ctx.ui.layer().append(box);
          ctx.ui.minimize(box, { id: 'card', bar: box.firstElementChild });
          card = { box, offEsc: ctx.onEsc(closeCard) };
          draw();
        }

        // Sites that change the address without loading a new page: notice, in case the new address is watched.
        const moved = () => {
          const k = pageKey(ctx);
          if (!alive || k === key) return;
          key = k;
          begin();
        };
        ctx.on(window, 'popstate', moved);
        if (window.navigation && typeof window.navigation.addEventListener === 'function') ctx.on(window.navigation, 'currententrychange', moved);

        ctx.onKey('watch', pick);
        ctx.onData(sync);
        live = { pick, sync };
        ctx.cleanup(() => {
          markTitle(false);
          alive = false;
          live = null;
          typedIn.clear();
        });
        begin();
      },
    });
