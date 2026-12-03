    /* Update notice: tells the owner when a newer Kit is waiting, so it can be installed at once with one click.
       Tampermonkey looks for updates by itself at most every 6 hours. This tool asks sooner: every so often it reads
       the first few thousand characters of the published script (the same address Tampermonkey updates from), picks
       out the one line "// @version 1.2.3", and compares that number with the installed one.
       Nothing in the answer is ever run, and nothing of it is kept but the version number, rebuilt from its digits,
       and its "// @kit-done" lines (which Claude Code requests it finished, and when), rebuilt by kitDoneRead.
       The check is shared by every open tab through the tool's saved value, so ten tabs still make one request. */
    const UPD_HEADER_URL = 'https://raw.githubusercontent.com/williamkemblecurry-arch/kit/main/kit.user.js'; // as @updateURL in src/00-header.txt
    const UPD_READ = 4096; // characters of the answer that are looked at, at most
    const UPD_LATER = 6 * 3600 * 1000; // "Later" hides the message for this long
    const UPD_GAP = 5 * 60 * 1000; // after one tab has shown the message, no other tab shows it for this long
    const UPD_FIRST = 2500; // the first check waits this long after the page has loaded (nothing heavy at page start)

    // Where to look: the address Tampermonkey itself updates from, else the one in the header.
    function updAddress() {
      try {
        const s = typeof GM_info !== 'undefined' && GM_info && GM_info.script;
        const u = s && (s.updateURL || s.downloadURL);
        if (typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u)) return u;
      } catch (_) {}
      return UPD_HEADER_URL;
    }
    // "1.21.0" -> [1, 21, 0], or null for anything else.
    const updParts = (v) => (typeof v === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v.split('.').map(Number) : null);
    // Is version a newer than version b? Compared number by number, so 1.10.0 is newer than 1.9.0.
    function updNewer(a, b) {
      const x = updParts(a);
      const y = updParts(b);
      if (!x || !y) return false;
      for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
      return false;
    }
    // The version written in the answer, or null. Only a whole line "// @version <digits>.<digits>.<digits>" counts,
    // and only in the first 4,096 characters. What is kept is rebuilt from the numbers, never the answer's own text.
    function updFind(text) {
      const head = String(text || '').slice(0, UPD_READ);
      const m = /^\/\/ @version[ \t]+(\d{1,4})\.(\d{1,4})\.(\d{1,4})[ \t]*\r?$/m.exec(head);
      return m ? [m[1], m[2], m[3]].map(Number).join('.') : null;
    }

    let updCheckNow = null; // the running tool's "check now", for its button in the menu

    Kit.tool({
      id: 'updates',
      name: 'Update notice',
      blurb: 'Tells you when a new version of Kit is ready, so you can install it with one click.',
      help:
        'Every so often Kit looks at the published copy of itself and, when a newer version is there, shows a message with an Update button; ' +
        'the same button sits at the top of the menu until the new version is installed. Update opens Tampermonkey\'s own install page; Later hides the message for 6 hours. ' +
        'The first time, Tampermonkey may ask once whether Kit may reach raw.githubusercontent.com: allow it. ' +
        'To have updates install without that page, switch on "Automatic installation" in Tampermonkey\'s settings. ' +
        'Only the version number, and the "finished" lines that say which of your Claude Code requests that version brings (their IDs and finish times, used for the Claude chat\'s time estimates), are read from the answer; nothing in it is run.',
      options: [
        {
          id: 'every',
          label: 'Check for a new version',
          type: 'select',
          default: '15',
          choices: [
            ['15', 'Every 15 minutes'],
            ['30', 'Every 30 minutes'],
            ['60', 'Every hour'],
            ['never', 'Never'],
          ],
        },
      ],
      actions: [{ id: 'check', label: 'Check for a Kit update now', run: () => updCheckNow && updCheckNow() }],
      start(ctx) {
        if (!ctx.isTop) return;
        const h = ctx.ui.h;
        const every = ctx.opt('every');
        const gap = every === 'never' ? 0 : (Number(every) || 15) * 60 * 1000;
        const me = Math.random().toString(36).slice(2); // tells this tab's claim on a check apart from another tab's
        let shown = null; // the message on screen in this tab
        let busy = false;

        ctx.ui.css('.updates-line{padding:8px 10px;border-radius:10px;background:var(--raise);font-size:12.5px;gap:10px}');

        // The saved value: { latest, lastCheck, by, shownAt, later }. Anything that is not an object counts as empty.
        const load = () => {
          const d = ctx.data.get({});
          return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
        };
        const save = (fn) =>
          ctx.data.update((x) => {
            const o = x && typeof x === 'object' && !Array.isArray(x) ? x : {};
            fn(o);
            return o;
          }, {});
        const latest = () => {
          const d = load();
          return d && updNewer(d.latest, kitVersion()) ? d.latest : null;
        };
        const update = () => ctx.openTab(updAddress()); // Tampermonkey shows its own install page for a .user.js address
        // "What's new": the repository's CHANGELOG.md, worked out from a raw.githubusercontent.com update address.
        const changelog = () => {
          const m = /^https:\/\/raw\.githubusercontent\.com\/([\w.-]+)\/([\w.-]+)\/([\w.-]+)\//.exec(updAddress());
          return m ? 'https://github.com/' + m[1] + '/' + m[2] + '/blob/' + m[3] + '/CHANGELOG.md' : null;
        };
        const whatsNew = () => {
          const u = changelog();
          if (u) ctx.openTab(u);
        };

        // The line at the top of the menu, while a newer version is waiting.
        const menuLine = () => {
          const v = latest();
          if (!v) return null;
          return h('div', { class: 'line updates-line', 'data-updates': 'ready' }, h('span', { class: 'grow', text: 'Kit ' + v + ' is ready' }), changelog() ? h('button', { class: 'b', type: 'button', text: "What's new", onclick: whatsNew }) : null, h('button', { class: 'b acc', type: 'button', text: 'Update', onclick: update }));
        };
        menuExtras.top.unshift(menuLine);
        ctx.cleanup(() => {
          const i = menuExtras.top.indexOf(menuLine);
          if (i >= 0) menuExtras.top.splice(i, 1);
        });

        // The message. `asked`: the person pressed "check now", so Later and other tabs do not hold it back.
        function show(v, asked) {
          const now = Date.now();
          const d = load();
          if (!asked) {
            if (d.later && d.later.v === v && now < d.later.until) return;
            if (now - (Number(d.shownAt) || 0) < UPD_GAP) return;
          }
          save((x) => {
            x.shownAt = now;
          });
          if (shown) shown.close();
          shown = ctx.toast('Kit ' + v + ' is ready (you have ' + kitVersion() + ')', [
            { label: 'Update', run: update },
            ...(changelog() ? [{ label: "What's new", run: whatsNew }] : []),
            {
              label: 'Later',
              run: () =>
                save((x) => {
                  x.later = { v, until: Date.now() + UPD_LATER };
                }),
            },
          ]);
        }

        // One request. Failures stay quiet unless the person asked; the next interval simply tries again.
        function ask(asked) {
          if (busy) return;
          if (typeof GM_xmlhttpRequest !== 'function') {
            if (asked) ctx.toast('Tampermonkey did not give Kit a way to look for updates.');
            return;
          }
          busy = true;
          const failed = () => {
            busy = false;
            if (asked) ctx.toast('Kit could not reach its update address. Try again later.');
          };
          try {
            GM_xmlhttpRequest({
              method: 'GET',
              url: updAddress(),
              anonymous: true, // no cookies
              headers: { Range: 'bytes=0-' + (UPD_READ - 1) },
              timeout: 20000,
              onload: (r) => {
                busy = false;
                const v = r && (r.status === 200 || r.status === 206) ? updFind(r.responseText) : null;
                if (!v) return failed();
                // Requests sent from the Claude chat that this version finished ("// @kit-done" lines): read as
                // plain data (IDs and times rebuilt from their characters), for the chat's time estimates.
                const fin = kitDoneRead(String(r.responseText || '').slice(0, UPD_READ));
                save((x) => {
                  x.latest = v;
                  x.done = { v, ids: fin };
                });
                try {
                  asstTimeArrivals(); // the Claude chat's request history learns of them now (see 20-assistant.js)
                } catch (_) {}
                ctx.refreshMenu();
                if (updNewer(v, kitVersion())) show(v, asked);
                else if (asked) ctx.toast('Kit is up to date (' + kitVersion() + ')');
              },
              onerror: failed,
              ontimeout: failed,
              onabort: () => (busy = false),
            });
          } catch (_) {
            failed();
          }
        }

        // Every minute: is it this tab's turn? The first tab to see that the interval has passed claims the check.
        function tick() {
          if (!gap) return;
          const now = Date.now();
          if (now - (Number(load().lastCheck) || 0) < gap) return; // another tab checked recently: nothing is written
          save((x) => {
            x.lastCheck = now;
            x.by = me;
          });
          if (load().by === me) ask(false); // read back: if another tab claimed it in the same moment, it wins
        }

        updCheckNow = () => {
          save((x) => {
            x.lastCheck = Date.now();
            x.by = me;
          });
          ask(true);
        };
        ctx.cleanup(() => {
          updCheckNow = null;
          if (shown) shown.close();
        });
        ctx.onData(() => ctx.refreshMenu());
        ctx.whenLoaded(() => ctx.after(UPD_FIRST, tick));
        ctx.every(60 * 1000, tick);
      },
    });
