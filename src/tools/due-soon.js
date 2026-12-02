    // Due soon: what is due across all your Canvas courses, in one list on any site. While you are on your Canvas site
    // (the course site many schools use), Kit asks Canvas itself for your planner, with the login you already have and
    // on that same site only, never anywhere else. It keeps a copy, so on every other site it can show that copy and how
    // old it is. Whatever Canvas answers is treated as plain text: it is only ever shown, never run. The "Done" ticks
    // stay inside Kit; nothing is ever sent back to Canvas.

    const DUE_DAY = 86400000;
    const DUE_GAP = 10 * 60000; // Canvas is asked by itself at most this often (the Refresh button always asks)
    const DUE_PAGES = 5; // at most this many pages of the planner are read
    const DUE_PILL_HOURS = 48;
    const DUE_GROUPS = [
      ['over', 'Overdue or missing'],
      ['today', 'Today'],
      ['tomorrow', 'Tomorrow'],
      ['week', 'Next 7 days'],
      ['later', 'Later'],
    ];
    const DUE_TYPES = {
      assignment: 'Assignment',
      quiz: 'Quiz',
      discussion_topic: 'Discussion',
      calendar_event: 'Event',
      planner_note: 'To-do',
      wiki_page: 'Page',
      announcement: 'Announcement',
      assessment_request: 'Peer review',
    };
    const DUE_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const DUE_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const DUE_CSS = [
      '.layer>.due-panel{position:fixed;top:16px;right:16px;width:min(410px,calc(100vw - 24px));max-height:calc(100vh - 32px);display:flex;flex-direction:column;overflow:hidden;animation:rise .18s ease-out}',
      // make room for Kit's menu and the chat while they are where they start (as the file list does)
      '.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.due-panel{right:448px}',
      '.root:has(.asst-win:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.due-panel{right:412px}',
      '@media (max-width:820px){.root .layer>.due-panel.due-panel{right:12px}}',
      '.due-head{display:flex;align-items:center;gap:6px;padding:9px 8px 9px 12px;border-bottom:1px solid var(--line)}',
      '.due-title{flex:1;min-width:0;display:flex;align-items:center;gap:7px;font-weight:700;white-space:nowrap}',
      '.due-head .b{padding:4px 10px;font-size:12px}',
      '.due-head .b[disabled]{opacity:.5;cursor:default}',
      '.due-body{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:10px 12px 12px;display:flex;flex-direction:column;gap:10px}',
      '.due-status{font-size:12px;color:var(--mute);line-height:1.45;overflow-wrap:anywhere}',
      '.due-status a{color:var(--acc)}',
      '.due-error{font-size:12px;line-height:1.45;padding:6px 9px;border-radius:8px;background:rgba(0,0,0,.22);color:var(--warn);overflow-wrap:anywhere}',
      '.due-list{display:flex;flex-direction:column;gap:12px}',
      '.due-group{display:flex;flex-direction:column;gap:2px}',
      '.due-gname{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--mute);padding:0 2px 3px;display:flex;gap:6px}',
      '.due-group[data-group="over"] .due-gname{color:var(--warn)}',
      '.due-row{display:flex;align-items:flex-start;gap:8px;padding:6px;border-radius:8px}',
      '.due-row:hover{background:var(--raise)}',
      '.due-row.due-dim{opacity:.5}',
      '.due-what{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}',
      '.due-name{font-size:12.5px;font-weight:600;color:var(--fg);text-decoration:none;overflow-wrap:anywhere}',
      'a.due-name:hover{text-decoration:underline}',
      '.due-meta{font-size:11.5px;color:var(--mute);overflow-wrap:anywhere}',
      '.due-row .tag{flex:none;margin-top:1px}',
      '.due-tick{flex:none;display:flex;align-items:center;gap:4px;font-size:11.5px;color:var(--mute);cursor:pointer;margin-top:1px}',
      '.due-tick input{accent-color:var(--acc);margin:0}',
      '.due-empty{font-size:12.5px;color:var(--mute);line-height:1.5;padding:2px}',
      '.due-foot{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--mute)}',
      '.due-foot .b{padding:3px 9px;font-size:12px}',
      // The pill sits bottom-right; while it shows the tool keeps room free along the bottom edge (ctx.ui.lift).
      '.layer>.due-pill{position:fixed;right:16px;bottom:16px;display:flex;align-items:center;gap:7px;padding:7px 13px;border-radius:999px;font-size:12.5px;font-weight:600;cursor:pointer;font-variant-numeric:tabular-nums}',
      '.due-pill svg{color:var(--acc)}',
      // above the Page watcher's pill when both show, and to the left of Kit's menu while it is where it starts
      '.root:has(.layer>.watcher-pill:not([hidden]):not([data-kit-min]),.layer>.watcher-card) .layer>.due-pill{bottom:66px}',
      '.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.due-pill{right:448px}',
      '@media (max-width:860px){.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.due-pill{display:none}}',
    ].join('\n');

    // Text from Canvas, tidied: spaces collapsed, at most n characters.
    const dueTidy = (s, n) => {
      const t = String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
      return t.length > (n || 200) ? t.slice(0, (n || 200) - 1).trimEnd() + '…' : t;
    };
    // The site part of an address the user typed ("school.instructure.com" works too), or '' if it is not one.
    function dueOrigin(s) {
      let t = String(s || '').trim();
      if (!t) return '';
      if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = 'https://' + t;
      try {
        const u = new URL(t);
        return /^https?:$/.test(u.protocol) ? u.origin : '';
      } catch (_) {
        return '';
      }
    }
    // Is this Canvas? As Grab all files tells: an instructure.com address always; a school's own address when the
    // page has Canvas's #application element and one of its marks (here on any of its pages, not only a course's).
    function dueCanvasHere() {
      if (!/^https?:$/.test(location.protocol)) return false;
      if (/(^|\.)instructure\.com$/i.test(location.hostname)) return true;
      try {
        return !!document.getElementById('application') && !!document.querySelector('link[href*="instructure"], meta[name="csrf-token"]');
      } catch (_) {
        return false;
      }
    }
    // One planner item from Canvas, reduced to what Kit keeps. Every value is checked and kept as plain text.
    function dueKeep(raw, origin) {
      if (!raw || typeof raw !== 'object') return null;
      const p = raw.plannable && typeof raw.plannable === 'object' ? raw.plannable : {};
      const due = Date.parse(typeof raw.plannable_date === 'string' ? raw.plannable_date : '');
      if (!isFinite(due)) return null;
      const type = dueTidy(raw.plannable_type, 40);
      const title = dueTidy(p.title || p.name, 200) || 'Untitled';
      let link = '';
      if (typeof raw.html_url === 'string' && raw.html_url) {
        try {
          const u = new URL(raw.html_url, origin);
          if (u.origin === origin) link = u.href; // a link to Canvas itself, never to another site
        } catch (_) {}
      }
      const s = raw.submissions && typeof raw.submissions === 'object' ? raw.submissions : {};
      const o = raw.planner_override && typeof raw.planner_override === 'object' ? raw.planner_override : {};
      const pid = typeof raw.plannable_id === 'number' || typeof raw.plannable_id === 'string' ? String(raw.plannable_id) : '';
      return {
        id: dueTidy(type + ':' + (pid || title + '@' + due), 120),
        title,
        course: dueTidy(raw.context_name, 120),
        due,
        link,
        type,
        submitted: s.submitted === true,
        missing: s.missing === true,
        late: s.late === true,
        graded: s.graded === true,
        complete: o.marked_complete === true,
      };
    }
    const dueFinished = (x) => x.submitted || x.graded || x.complete;
    const dueMidnight = (t) => {
      const d = new Date(t);
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    };
    // Days from today to that moment's day: 0 today, 1 tomorrow, -1 yesterday.
    const dueDays = (t, now) => Math.round((dueMidnight(t) - dueMidnight(now)) / DUE_DAY);
    function dueClock(t) {
      const d = new Date(t);
      const hr = d.getHours();
      return (hr % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0') + (hr < 12 ? ' AM' : ' PM');
    }
    // "Due tomorrow at 9:00 AM", "Due Friday at 11:59 PM", "Was due Nov 28 at 11:59 PM".
    function dueWords(t, now) {
      const n = dueDays(t, now);
      const d = new Date(t);
      let day;
      if (n === 0) day = 'today';
      else if (n === 1) day = 'tomorrow';
      else if (n === -1) day = 'yesterday';
      else if (n > 1 && n < 7) day = DUE_WEEKDAYS[d.getDay()];
      else day = DUE_MONTHS[d.getMonth()] + ' ' + d.getDate();
      return (t < now ? 'Was due ' : 'Due ') + day + ' at ' + dueClock(t);
    }
    function dueAgo(ms) {
      const m = Math.max(0, Math.floor(ms / 60000));
      if (m < 1) return 'just now';
      if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
      const hr = Math.floor(m / 60);
      if (hr < 48) return hr + (hr === 1 ? ' hour ago' : ' hours ago');
      return Math.floor(hr / 24) + ' days ago';
    }
    // Which group an item goes in, or '' to leave it out (finished before today: nothing left to do).
    function dueGroup(x, now) {
      const fin = dueFinished(x);
      if (!fin && (x.missing || x.due < now)) return 'over';
      const n = dueDays(x.due, now);
      if (x.due < now) return n === 0 ? 'today' : '';
      if (n <= 0) return 'today';
      if (n === 1) return 'tomorrow';
      if (n <= 7) return 'week';
      return 'later';
    }
    // Still to do and due within the next `hours`.
    const dueComing = (x, done, now, hours) => !dueFinished(x) && !done[x.id] && x.due >= now && x.due - now <= hours * 3600000;

    let dueLive = null; // the running tool's handles, for the menu's button

    function dueRun(ctx) {
      const { h, icon, I } = ctx.ui;
      const ui = { panel: null };
      let loading = null; // an AbortController while Canvas is being asked
      let alive = true;
      let escOff = null;
      let showTicked = false; // show the items ticked as done (this visit only)
      let pill = null;
      let lifted = -1;
      let detected = false; // this page is Canvas (known once the page's HTML has arrived)
      ctx.ui.css(DUE_CSS);

      // What is saved: { at, tried, origin, items, error, more, done: { id: 1 }, told: { id: due } }.
      const load = () => {
        const d = ctx.data.get(null);
        return d && typeof d === 'object' ? d : {};
      };
      const itemsOf = (d) => (Array.isArray(d.items) ? d.items.filter((x) => x && typeof x === 'object' && typeof x.id === 'string' && isFinite(x.due)) : []);
      const doneOf = (d) => (d.done && typeof d.done === 'object' ? d.done : {});
      const shown = () => !!ui.panel && !ui.panel.hidden;
      const address = () => dueOrigin(ctx.opt('address'));
      // Kit asks Canvas only on the Canvas site it knows (or, while none is known yet, on a page that is Canvas).
      const canAsk = () => {
        const a = address();
        return a ? a === location.origin : detected;
      };

      /* ---- Canvas's own data feed ---- */

      // One answer from Canvas, as data. Same site only, with the login the browser already has. Never throws.
      async function getJson(where) {
        let u;
        try {
          u = new URL(where, location.href);
        } catch (_) {
          return { ok: false, status: 0, error: 'not an address' };
        }
        if (u.origin !== location.origin) return { ok: false, status: 0, error: 'not on this site' };
        try {
          const r = await fetch(u.href, { credentials: 'same-origin', headers: { Accept: 'application/json' }, signal: loading ? loading.signal : undefined });
          if (!r.ok) return { ok: false, status: r.status, error: 'error ' + r.status };
          // Canvas puts "while(1);" in front of some answers (so another site cannot read them as a script).
          const data = JSON.parse((await r.text()).replace(/^\s*while\s*\(\s*1\s*\)\s*;/, ''));
          const m = (r.headers.get('Link') || '').match(/<([^>]+)>\s*;\s*rel="?next"?/i);
          return { ok: true, data, next: m ? m[1] : '' };
        } catch (err) {
          return { ok: false, status: 0, error: err && err.name === 'AbortError' ? 'stopped' : 'no answer that Kit could read' };
        }
      }
      // The planner from 7 days ago to 14 days ahead, following "next" for at most DUE_PAGES pages. Any page that fails
      // makes the whole read fail, so a half list never replaces the saved copy.
      async function getPlanner() {
        const now = Date.now();
        const q = 'start_date=' + encodeURIComponent(new Date(now - 7 * DUE_DAY).toISOString()) + '&end_date=' + encodeURIComponent(new Date(now + 14 * DUE_DAY).toISOString()) + '&per_page=100';
        let next = location.origin + '/api/v1/planner/items?' + q;
        const list = [];
        for (let n = 0; n < DUE_PAGES && next; n++) {
          const r = await getJson(next);
          if (!r.ok) return r;
          if (!Array.isArray(r.data)) return { ok: false, status: 0, error: 'not a list' };
          list.push(...r.data);
          next = r.next;
        }
        return { ok: true, list, more: !!next };
      }
      const failWords = (r) =>
        r.status === 401 ? 'Canvas says you are not signed in. Sign in, then press Refresh.' : 'Canvas did not hand over the list (' + r.error + ').';

      async function refresh(force) {
        if (!alive || loading || !canAsk()) return;
        const now = Date.now();
        const before = load();
        if (!force && before.tried > now - DUE_GAP && before.tried <= now) return;
        ctx.data.update((d) => {
          d = d && typeof d === 'object' ? d : {};
          d.tried = now;
          return d;
        }, {});
        loading = new AbortController();
        draw();
        const r = await getPlanner();
        loading = null;
        if (!alive) return;
        const origin = location.origin;
        ctx.data.update((d) => {
          d = d && typeof d === 'object' ? d : {};
          if (!r.ok) {
            d.error = failWords(r); // the saved copy stays as it was
            return d;
          }
          const items = r.list.map((x) => dueKeep(x, origin)).filter(Boolean);
          const ids = new Set(items.map((x) => x.id));
          const keepOnly = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k]) => ids.has(k)));
          Object.assign(d, { at: Date.now(), origin, items, more: r.more, error: '', done: keepOnly(d.done), told: keepOnly(d.told) });
          return d;
        }, {});
        // The first Canvas site that answers is remembered as the option "Canvas address".
        if (r.ok && !address()) ctx.setOpt('address', origin);
        draw();
        remind();
      }

      /* ---- the panel ---- */

      function build() {
        if (ui.panel) return;
        const head = h(
          'div',
          { class: 'due-head', title: 'Drag to move. Double-click to put it back.' },
          h('span', { class: 'due-title' }, icon(I.clock), 'Due soon'),
          (ui.refresh = h('button', { class: 'b due-refresh', type: 'button', text: 'Refresh', title: 'Ask Canvas again now', onclick: () => refresh(true) })),
          h('button', { class: 'ib', type: 'button', title: 'Close', onclick: close }, icon(I.x))
        );
        ui.status = h('div', { class: 'due-status' });
        ui.error = h('div', { class: 'due-error', hidden: true });
        ui.list = h('div', { class: 'due-list' });
        ui.foot = h('div', { class: 'due-foot' });
        ui.panel = h(
          'div',
          { class: 'due-panel card', hidden: true },
          head,
          h('div', { class: 'due-body' }, ui.status, ui.error, ui.list, h('div', { class: 'note', text: 'Ticks are kept in Kit, not sent to Canvas.' }), ui.foot)
        );
        ctx.ui.layer().append(ui.panel);
        ui.win = ctx.ui.window(ui.panel, { handle: head, min: { w: 300, h: 200 } });
      }

      function setDone(id, on) {
        ctx.data.update((d) => {
          d = d && typeof d === 'object' ? d : {};
          if (!d.done || typeof d.done !== 'object') d.done = {};
          if (on) d.done[id] = 1;
          else delete d.done[id];
          return d;
        }, {});
        draw();
      }

      function row(x, done, now) {
        const box = h('input', { type: 'checkbox', checked: !!done[x.id], onchange: () => setDone(x.id, box.checked) });
        const state = [];
        if (x.missing) state.push('missing');
        if (x.late) state.push('late');
        if (x.graded) state.push('graded');
        else if (x.submitted) state.push('submitted');
        if (x.complete) state.push('marked done in Canvas');
        const meta = [x.course, dueWords(x.due, now)].concat(state).filter(Boolean).join(' · ');
        return h(
          'div',
          { class: 'due-row' + (dueFinished(x) || done[x.id] ? ' due-dim' : ''), 'data-id': x.id },
          h(
            'div',
            { class: 'due-what' },
            x.link ? h('a', { class: 'due-name', href: x.link, target: '_blank', rel: 'noopener noreferrer', text: x.title }) : h('span', { class: 'due-name', text: x.title }),
            h('span', { class: 'due-meta', text: meta })
          ),
          h('span', { class: 'tag', text: DUE_TYPES[x.type] || x.type || 'Item' }),
          h('label', { class: 'due-tick', title: 'Hide this in Kit. Canvas is not told.' }, box, 'Done')
        );
      }

      function drawStatus(d, now) {
        const parts = [];
        if (loading) parts.push('Asking Canvas…');
        else if (!d.at) parts.push(canAsk() ? 'Nothing read from Canvas yet. Press Refresh.' : 'Nothing read from Canvas yet. Open your Canvas site while signed in, and Kit reads what is due.');
        else if (canAsk()) parts.push('Updated ' + dueAgo(now - d.at) + '.');
        else {
          const where = dueOrigin(d.origin) || address();
          parts.push('Updated ' + dueAgo(now - d.at) + '; ');
          parts.push(where ? h('a', { href: where, target: '_blank', rel: 'noopener noreferrer', text: 'open Canvas' }) : 'open Canvas');
          parts.push(' to refresh.');
        }
        if (d.at && d.more && !loading) parts.push(' Canvas had more than Kit reads, so some may be missing.');
        ui.status.replaceChildren(...parts);
        ui.error.hidden = !d.error || !!loading;
        ui.error.textContent = d.error ? String(d.error) + (d.at ? ' Showing the copy from ' + dueAgo(now - d.at) + '.' : '') : '';
        ui.refresh.hidden = !canAsk();
        ui.refresh.disabled = !!loading;
        ui.refresh.textContent = loading ? 'Refreshing…' : 'Refresh';
      }

      function drawPanel(d, now) {
        drawStatus(d, now);
        const done = doneOf(d);
        const groups = new Map(DUE_GROUPS.map(([k]) => [k, []]));
        let ticked = 0;
        for (const x of itemsOf(d)) {
          const g = dueGroup(x, now);
          if (!g) continue;
          if (done[x.id]) {
            ticked++;
            if (!showTicked) continue;
          }
          groups.get(g).push(x);
        }
        // Still to do first, by due time; then the submitted, graded and ticked ones, dimmed.
        const order = (a, b) => (dueFinished(a) || done[a.id] ? 1 : 0) - (dueFinished(b) || done[b.id] ? 1 : 0) || a.due - b.due;
        const out = [];
        for (const [k, name] of DUE_GROUPS) {
          const list = groups.get(k).sort(order);
          if (!list.length) continue;
          out.push(h('div', { class: 'due-group', 'data-group': k }, h('div', { class: 'due-gname' }, name, h('span', { text: String(list.length) })), ...list.map((x) => row(x, done, now))));
        }
        if (!out.length && d.at) out.push(h('div', { class: 'due-empty', text: 'Nothing due in the next two weeks.' }));
        ui.list.replaceChildren(...out);
        ui.foot.replaceChildren();
        if (ticked)
          ui.foot.append(
            h('span', { text: ticked + ' ticked as done' + (showTicked ? '.' : ticked === 1 ? ' is hidden.' : ' are hidden.') }),
            h('button', {
              class: 'b due-show',
              type: 'button',
              text: showTicked ? 'Hide them' : 'Show them',
              onclick: () => {
                showTicked = !showTicked;
                draw();
              },
            })
          );
      }

      /* ---- the pill in the corner ---- */
      function drawPill(d, now) {
        const done = doneOf(d);
        const n = ctx.opt('pill') ? itemsOf(d).filter((x) => dueComing(x, done, now, DUE_PILL_HOURS)).length : 0;
        if (!n) {
          if (pill) pill.box.remove();
          pill = null;
        } else {
          if (!pill) {
            const text = h('span', { class: 'due-ptext' });
            const box = h('div', { class: 'card due-pill', title: 'Show what is due', onclick: open }, icon(I.clock, 15), text);
            ctx.ui.layer().append(box);
            ctx.ui.minimize(box, { id: 'pill', end: true }); // its "–" does not open the list (see uiMini)
            pill = { box, text };
          }
          const s = n + ' due in ' + DUE_PILL_HOURS + ' hours';
          if (pill.text.textContent !== s) pill.text.textContent = s;
        }
        // Keep room along the bottom edge for the pill, so Kit's messages and the chat sit above it.
        const px = pill && pill.box.offsetHeight ? pill.box.offsetHeight + 8 : 0;
        if (px !== lifted) ctx.ui.lift((lifted = px));
      }

      function draw() {
        if (!alive) return;
        const d = load();
        const now = Date.now();
        drawPill(d, now);
        if (shown()) drawPanel(d, now);
      }

      /* ---- reminders ---- */
      // A desktop notification once per item, a set number of hours before it is due, while a page with Kit is open.
      function remind() {
        const hours = Number(ctx.opt('remind'));
        if (!alive || !(hours > 0)) return;
        const now = Date.now();
        const due = (d) => {
          const done = doneOf(d);
          const told = d.told && typeof d.told === 'object' ? d.told : {};
          return itemsOf(d).filter((x) => told[x.id] !== x.due && dueComing(x, done, now, hours));
        };
        if (!due(load()).length) return; // nothing new to tell: nothing is written
        let tell = [];
        // Marked as told before telling, read fresh, so two open tabs do not both tell.
        ctx.data.update((d) => {
          tell = due(d);
          if (!d.told || typeof d.told !== 'object') d.told = {};
          for (const x of tell) d.told[x.id] = x.due;
          return d;
        }, {});
        for (const x of tell.slice(0, 5)) ctx.notify('Due soon: ' + x.title, [x.course, dueWords(x.due, now)].filter(Boolean).join(' · '));
        if (tell.length > 5) ctx.notify('Due soon', tell.length - 5 + ' more items are due within ' + hours + (hours === 1 ? ' hour.' : ' hours.'));
      }

      function open() {
        build();
        ui.panel.hidden = false;
        ui.win.apply();
        draw();
        if (!escOff) escOff = ctx.onEsc(close);
        ctx.refreshMenu();
      }
      function close() {
        if (!shown()) return;
        ui.panel.hidden = true;
        if (escOff) escOff();
        escOff = null;
        ctx.refreshMenu();
      }
      const toggle = () => (shown() ? close() : open());

      ctx.onKey('open', toggle);
      ctx.onData(draw); // another tab read Canvas or ticked something
      ctx.every(60000, () => {
        draw();
        remind();
      });
      draw();
      remind();
      // On the Canvas site: read the planner once the page's HTML has arrived (at most every 10 minutes).
      ctx.whenLoaded(() => {
        if (!alive) return;
        detected = dueCanvasHere();
        if (canAsk()) refresh(false);
        else draw();
      });

      return {
        shown,
        toggle,
        stop() {
          alive = false;
          if (loading) loading.abort();
          close();
          if (ui.panel) ui.panel.remove();
          if (pill) pill.box.remove();
          if (lifted > 0) ctx.ui.lift(0);
        },
      };
    }

    Kit.tool({
      id: 'due-soon',
      name: 'Due soon',
      blurb: 'Shows what is due soon across all your Canvas courses, on any site.',
      help: 'Open your Canvas site once while signed in: Kit asks Canvas for your planner (from a week back to two weeks ahead) with the login you already have, on that site only, and keeps a copy; it asks again on Canvas pages at most every 10 minutes, or when you press Refresh. Press its shortcut, or use "Show what is due" here, for the list in groups (overdue or missing, today, tomorrow, the next 7 days, later), each with a link to it in Canvas; submitted and graded work is dimmed, and work you handed in before today is left out. On other sites the list is the saved copy, with how old it is. The "Done" tick only hides an item in Kit; Canvas is not told. The count pill and the reminders before a deadline are options; reminders are desktop notifications that only come while a page with Kit is open.',
      keys: [{ id: 'open', label: 'Show or hide what is due', combo: { code: 'KeyD', alt: true, shift: true } }],
      options: [
        { id: 'pill', label: 'Show a count on every site', type: 'toggle', default: false },
        { id: 'remind', label: 'Remind me before a deadline (hours, 0 = off)', type: 'number', default: 0, min: 0, max: 168, step: 1 },
        { id: 'address', label: 'Canvas address', type: 'text', default: '' },
      ],
      actions: [
        {
          id: 'open',
          label: 'Show what is due',
          run: () => (dueLive ? dueLive.toggle() : undefined),
          on: () => !!dueLive && dueLive.shown(),
          text: () => (dueLive && dueLive.shown() ? 'Hide what is due' : 'Show what is due'),
        },
      ],
      start(ctx) {
        if (!ctx.isTop) return;
        dueLive = dueRun(ctx);
        return () => {
          const was = dueLive;
          dueLive = null;
          was.stop();
        };
      },
    });
