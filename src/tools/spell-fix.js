    // Spell fixer: in a Google Docs document, accepts every spelling suggestion for you and keeps a list of each
    // change, with a button to change it back.
    //
    // How it works, in plain words: Kit never types into the document itself. It opens Google Docs' own "Spelling and
    // grammar check" panel (through the Tools menu, as you would), reads the word that is marked and the word Docs
    // suggests, and presses the panel's own Accept button, again and again, until the panel says there is nothing
    // left. Grammar suggestions are passed over with the panel's Ignore button, unless "Spelling only" is switched off.
    //
    // To note a few words around each change (so that one change can be found again later), Kit reads the document's
    // text once at the start, from Google Docs itself (the same file you would get from File > Download > Plain text;
    // this stays on docs.google.com, and nothing is sent anywhere else).
    //
    // Changing a word back uses Docs' own Find and replace box: Kit looks for the new word with the words around it,
    // and when it finds exactly one such place it puts the old word back there. If it cannot tell which place is
    // meant, it changes nothing and says so.
    //
    // The list is kept in Tampermonkey on this computer, per document.

    const SF_LIMIT = 500; // suggestions handled in one go, at most (a safety limit)
    const SF_KEEP = 500; // changes remembered per document
    const SF_DOCS = 60; // documents remembered
    // Real words that a grammar check often swaps for one another. A suggestion that only changes one of these into
    // another is treated as grammar, not spelling, when the panel itself does not say which it is.
    const SF_COMMON = new Set(
      ('a an the is are was were be been am it its it\'s their there they\'re your you\'re then than to too two who whom whose who\'s ' +
        'affect effect accept except loose lose lead led its were where we\'re of off has have had do does did go goes went gone ' +
        'this that these those which what a lot alot me i my mine he him his she her hers we us our they them this one ones')
        .split(' ')
    );
    const SF_CSS = [
      '.spell-fix-pill{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:8px 10px 8px 14px;pointer-events:auto;z-index:3}',
      '.spell-fix-list{display:flex;flex-direction:column;gap:3px;max-height:280px;overflow:auto;margin:4px 0 6px}',
      '.spell-fix-item{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:8px;background:var(--raise);min-width:0}',
      '.spell-fix-item.undone{opacity:.6}',
      '.spell-fix-text{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}',
      '.spell-fix-words{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.spell-fix-sub{font-size:11.5px;color:var(--mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.spell-fix-item .b{padding:3px 8px;font-size:12px}',
    ].join('\n');

    const sfNorm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const sfSeen = (el) => !!el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    // An element's words as shown, with a space between its parts (textContent runs "grammar" and "No" together).
    const sfWords = (el) => sfNorm(typeof el.innerText === 'string' && el.innerText ? el.innerText : el.textContent);
    const sfEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // The document this page shows, as a short key ("docs.google.com/document/d/<id>"), or '' when it is no document.
    function sfDocKey(loc) {
      const m = /^\/document\/(?:u\/\d+\/)?d\/([\w-]{10,})/.exec(loc.pathname);
      return loc.hostname === 'docs.google.com' && m ? 'docs.google.com/document/d/' + m[1] : '';
    }

    // The saved lists, checked: { docs: { key: { title, at, items: [{ id, at, orig, now, before, after, undone }] } } }.
    function sfData(raw) {
      const out = { docs: {} };
      const docs = raw && typeof raw === 'object' && raw.docs && typeof raw.docs === 'object' ? raw.docs : {};
      const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
      for (const key of Object.keys(docs).slice(0, SF_DOCS)) {
        const d = docs[key];
        if (!/^docs\.google\.com\/document\/d\/[\w-]+$/.test(key) || !d || !Array.isArray(d.items)) continue;
        const items = [];
        for (const e of d.items) {
          if (!e || typeof e !== 'object' || typeof e.orig !== 'string' || typeof e.at !== 'number') continue;
          items.push({ id: str(e.id, 40) || String(e.at), at: e.at, orig: str(e.orig, 200), now: str(e.now, 200), before: str(e.before, 120), after: str(e.after, 120), undone: e.undone === true });
        }
        out.docs[key] = { title: str(d.title, 300), at: typeof d.at === 'number' ? d.at : 0, items: items.slice(-SF_KEEP) };
      }
      return out;
    }

    // Up to three words of a line before a spot, and after it (spaces kept exactly as they are in the text).
    const sfBefore = (s) => (/(?:\S+\s+){0,3}\S*$/.exec(s) || [''])[0].slice(-80);
    const sfAfter = (s) => (/^\S*(?:\s+\S+){0,3}/.exec(s) || [''])[0].slice(0, 80);

    // The document's text, kept in step with the changes made, so each change knows the words around it.
    function sfText(text) {
      const work = { text: typeof text === 'string' ? text.replace(/^﻿/, '').replace(/\r/g, '') : null, pos: 0, spots: [] };
      // Where the word the panel shows is: the next place after the last one, as the panel goes down the document.
      work.find = (word) => {
        if (work.text === null || !word) return -1;
        let re;
        try {
          re = new RegExp('(?<![\\p{L}\\p{N}])' + sfEsc(word) + '(?![\\p{L}\\p{N}])', 'gu');
        } catch (_) {
          return -1;
        }
        re.lastIndex = work.pos;
        let m = re.exec(work.text);
        if (!m) {
          re.lastIndex = 0;
          m = re.exec(work.text);
        }
        return m ? m.index : -1;
      };
      // A suggestion was accepted at that place: change the text the same way and move the places noted after it.
      work.change = (at, orig, now, spot) => {
        if (at < 0) return;
        work.text = work.text.slice(0, at) + now + work.text.slice(at + orig.length);
        const d = now.length - orig.length;
        for (const s of work.spots) if (s.at > at) s.at += d;
        spot.at = at;
        work.spots.push(spot);
        work.pos = at + now.length;
      };
      work.skip = (at, orig) => {
        if (at >= 0) work.pos = at + orig.length;
      };
      // The words around a noted place, within its own line.
      work.around = (spot) => {
        if (work.text === null || !(spot.at >= 0)) return { before: '', after: '' };
        const t = work.text;
        const end = spot.at + spot.now.length;
        const ls = t.lastIndexOf('\n', spot.at - 1) + 1;
        let le = t.indexOf('\n', end);
        if (le < 0) le = t.length;
        return { before: sfBefore(t.slice(ls, spot.at)), after: sfAfter(t.slice(end, le)) };
      };
      return work;
    }

    let sfLive = null; // the running tool: { fix(), undo(id), undoAll(), show(id), clear(), busy(), running() }

    Kit.tool({
      id: 'spell-fix',
      name: 'Spell fixer',
      blurb: 'In Google Docs, accepts every spelling suggestion for you and lists each change with an undo button.',
      help:
        'Open a Google Docs document and press its shortcut, or "Fix all spelling" in its part of the menu. Kit opens Docs\' own Spelling and grammar check and presses its Accept button for each suggestion until none are left, reading the old and the new word first; Kit never types into the document itself. A line at the bottom shows how many words are fixed so far, with a Stop button (Esc or the shortcut also stop it). It also stops by itself after 500 suggestions. ' +
        'With "Spelling only" on (the default) grammar suggestions are skipped with the panel\'s Ignore button; switch it off to accept those too. ' +
        'Every change is listed in its part of the menu for the document you are on, newest first, as "old → new" with the words around it. Undo changes that one word back through Docs\' Find and replace, using the words around it to find the right place; if it cannot find it, or the same words appear more than once, it changes nothing and says so. Show finds and selects the spot. Undo all and Clear list are below the list. ' +
        'To note the words around each change, Kit reads the document\'s text once at the start from Google Docs itself. The list stays in Tampermonkey on this computer; nothing is sent anywhere.',
      siteMode: 'optin',
      defaultSites: ['docs.google.com'],
      keys: [{ id: 'fix', label: 'Fix all spelling (or stop)', combo: { code: 'KeyO', alt: true, shift: true } }],
      options: [{ id: 'spellingOnly', label: 'Spelling only (skip grammar suggestions)', type: 'toggle', default: true }],
      actions: [
        {
          id: 'fix',
          label: 'Fix all spelling',
          run: () => sfLive && sfLive.fix(),
          on: () => !!(sfLive && sfLive.running()),
          text: () => (sfLive && sfLive.running() ? 'Stop fixing' : 'Fix all spelling'),
        },
      ],
      panelFirst: true,
      panel: (ctx) => {
        const { h } = ctx.ui;
        const key = sfDocKey(location);
        if (!key) return h('div', { class: 'note', text: 'Open a Google Docs document to fix its spelling and see the list of changes.' });
        const doc = sfData(ctx.data.get({})).docs[key];
        const items = doc ? doc.items.slice().reverse() : [];
        const busy = !!(sfLive && sfLive.busy());
        const when = (at) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        return h(
          'div',
          { class: 'spell-fix-panel' },
          items.length
            ? h(
                'div',
                { class: 'spell-fix-list' },
                items.map((e) =>
                  h(
                    'div',
                    { class: 'spell-fix-item' + (e.undone ? ' undone' : ''), 'data-id': e.id },
                    h(
                      'div',
                      { class: 'spell-fix-text' },
                      h('span', { class: 'spell-fix-words', text: e.orig + ' → ' + (e.now || '(removed)') }),
                      e.before || e.after ? h('span', { class: 'spell-fix-sub', title: e.before + e.now + e.after, text: '…' + e.before + e.now + e.after + '…' }) : null,
                      h('span', { class: 'spell-fix-sub', text: (e.undone ? 'Undone · ' : '') + when(e.at) })
                    ),
                    e.undone ? h('span', { class: 'tag', text: 'Undone' }) : null,
                    e.undone ? null : h('button', { class: 'b', type: 'button', text: 'Show', disabled: busy, title: 'Find and select this spot in the document', onclick: () => sfLive && sfLive.show(e.id) }),
                    e.undone ? null : h('button', { class: 'b', type: 'button', text: 'Undo', disabled: busy, title: 'Change this word back to "' + e.orig + '"', onclick: () => sfLive && sfLive.undo(e.id) })
                  )
                )
              )
            : h('div', { class: 'note', text: 'No changes in this document yet.' }),
          items.length
            ? h(
                'div',
                { class: 'acts' },
                items.some((e) => !e.undone) ? h('button', { class: 'b', type: 'button', text: 'Undo all', disabled: busy, onclick: () => sfLive && sfLive.undoAll() }) : null,
                h('button', { class: 'b', type: 'button', text: 'Clear list', disabled: busy, onclick: () => sfLive && sfLive.clear() })
              )
            : null
        );
      },
      start(ctx) {
        if (!ctx.isTop) return;
        ctx.ui.css(SF_CSS);
        const { h } = ctx.ui;
        let job = null; // the work going on: { kind: 'fix' | 'undo', stop: false }
        let pill = null;

        const sleep = (ms) => new Promise((r) => ctx.after(ms, r));
        async function waitFor(fn, ms) {
          const end = Date.now() + ms;
          for (;;) {
            const v = fn();
            if (v || Date.now() > end || (job && job.stop)) return v || null;
            await sleep(100);
          }
        }

        /* ---- pressing Google Docs' own buttons and menus ---- */
        // A press as a person's would be: the pointer comes over it, the button goes down and up, a click.
        function press(el) {
          const r = el.getBoundingClientRect();
          const o = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
          el.dispatchEvent(new MouseEvent('mouseover', o));
          el.dispatchEvent(new MouseEvent('mousedown', o));
          el.dispatchEvent(new MouseEvent('mouseup', o));
          el.dispatchEvent(new MouseEvent('click', o));
        }
        function escape() {
          const at = document.activeElement || document.body;
          at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
        }
        // What a button or menu entry says: its label, its tip or its words, without a shortcut in brackets.
        const labels = (el) =>
          [el.getAttribute('aria-label'), el.getAttribute('data-tooltip'), el.textContent].filter(Boolean).map((s) => sfNorm(s.replace(/\(.*?\)/g, '')));
        function button(root, re) {
          for (const el of root.querySelectorAll('button, [role="button"]')) if (sfSeen(el) && labels(el).some((s) => re.test(s))) return el;
          return null;
        }
        // One of the menus along the top of Docs (Edit, Tools), then the entries inside it, one after the other.
        async function menu(top, path) {
          let bar = document.getElementById('docs-' + top + '-menu');
          if (!sfSeen(bar)) {
            bar = null;
            for (const el of document.querySelectorAll('#docs-menubar .menu-button, [role="menubar"] [role="menuitem"], [role="menubar"] .goog-control')) {
              if (sfSeen(el) && sfNorm(el.textContent).toLowerCase() === top) {
                bar = el;
                break;
              }
            }
          }
          if (!bar) return false;
          press(bar);
          for (const re of path) {
            const item = await waitFor(() => {
              for (const el of document.querySelectorAll('.goog-menuitem, [role="menuitem"], [role="menuitemcheckbox"]')) {
                if (!sfSeen(el) || el === bar) continue;
                const lab = el.querySelector('.goog-menuitem-label');
                const words = sfNorm(lab ? lab.textContent : el.getAttribute('aria-label') || el.textContent);
                if (re.test(words)) return el;
              }
              return null;
            }, 2000);
            if (!item) {
              escape();
              escape();
              return false;
            }
            item.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
            press(item);
            await sleep(250);
          }
          return true;
        }

        /* ---- the Spelling and grammar panel ---- */
        const ACCEPT = /^(accept|change)( suggestion)?$/i;
        const IGNORE = /^ignore( suggestion)?$/i;
        const DONE = /\b(no|nothing)\b.{0,40}\b(suggestions?|errors?|mistakes?|left)\b|looks good|all done|you're all set/i;
        function panel() {
          let best = null;
          for (const el of document.querySelectorAll('[role="dialog"], [role="region"], .docs-dialog, [class*="spellgrammar"], [class*="spellcheck"]')) {
            if (!sfSeen(el)) continue;
            const t = (el.getAttribute('aria-label') || '') + ' ' + sfWords(el);
            if (!/spell/i.test(t) || /find and replace/i.test(t)) continue;
            if (!button(el, ACCEPT) && !button(el, IGNORE) && !DONE.test(sfWords(el))) continue;
            if (!best || best.contains(el)) best = el; // the innermost one that still holds the buttons
          }
          return best;
        }
        const finished = (p) => !button(p, ACCEPT) && DONE.test(sfWords(p));
        // The word marked in the panel (shown struck through) and the word suggested for it.
        function read(p) {
          const skip = new Set();
          for (const b of p.querySelectorAll('button, [role="button"], [role="menuitem"], [aria-hidden="true"]')) skip.add(b);
          const leaves = [];
          for (const el of p.querySelectorAll('*')) {
            if (el.childElementCount || !sfSeen(el)) continue;
            let inSkip = false;
            for (let a = el; a && a !== p; a = a.parentElement) if (skip.has(a)) inSkip = true;
            const t = sfNorm(el.textContent);
            if (!inSkip && t) leaves.push(el);
          }
          const struck = (el) => {
            for (let a = el; a && a !== p; a = a.parentElement) {
              if (/^(S|DEL|STRIKE)$/.test(a.tagName) || /line-through/.test(getComputedStyle(a).textDecorationLine || '')) return true;
            }
            return false;
          };
          const at = leaves.findIndex(struck);
          let orig = at >= 0 ? sfNorm(leaves[at].textContent) : '';
          let now = '';
          const named = p.querySelector('[class*="suggestion"]:not([class*="suggestions"]) , [role="option"]');
          if (named && sfSeen(named) && sfNorm(named.textContent) !== orig && !struck(named)) now = sfNorm(named.textContent);
          const box = Array.from(p.querySelectorAll('input[type="text"], input:not([type])')).find(sfSeen);
          if (!now && box && box.value) now = sfNorm(box.value);
          if (!now && at >= 0) {
            for (const el of leaves.slice(at + 1)) {
              const t = sfNorm(el.textContent);
              if (struck(el) || /^(to|with|by|→|->|:|change|or)$/i.test(t)) continue;
              now = t;
              break;
            }
          }
          if (!orig) {
            const m = /change\s+[“"]?(.{1,60}?)[”"]?\s+to\s+[“"]?(.{1,60}?)[”"]?(?:\s|$)/i.exec(sfWords(p));
            if (m) {
              orig = m[1];
              if (!now) now = m[2];
            }
          }
          // Spelling or grammar: what the panel says (apart from its own title), else a guess from the words.
          const said = sfWords(p).replace(/spelling and grammar( check)?/gi, ' ');
          let kind = /\bgrammar\b/i.test(said) ? 'g' : /\bspelling\b/i.test(said) ? 's' : '';
          if (!kind) {
            const one = (w) => /^[\p{L}\p{M}'’-]+$/u.test(w);
            const common = (w) => SF_COMMON.has(w.toLowerCase().replace(/’/g, "'"));
            kind = one(orig) && one(now) && !(common(orig) && common(now)) ? 's' : 'g';
          }
          return { orig, now, kind, key: sfWords(p) };
        }
        // After a press: wait until the panel shows the next suggestion (or is done, or gone).
        async function moved(p, key) {
          let last = 0;
          const mo = new MutationObserver(() => (last = Date.now()));
          mo.observe(p, { subtree: true, childList: true, characterData: true, attributes: true });
          const end = Date.now() + 4000;
          let ok = false;
          try {
            while (Date.now() < end && !job.stop) {
              await sleep(120);
              const q = panel();
              if (q !== p) ok = true;
              else if (last && (sfWords(p) !== key || Date.now() - last > 500)) ok = true;
              if (ok) break;
            }
          } finally {
            mo.disconnect();
          }
          await sleep(150);
          return ok;
        }

        /* ---- the saved list ---- */
        const docKey = () => sfDocKey(location);
        const title = () => sfNorm(document.title.replace(/\s+-\s+Google Docs\s*$/i, '')) || 'Untitled document';
        function save(fn) {
          const key = docKey();
          ctx.data.update((raw) => {
            const d = sfData(raw);
            const doc = d.docs[key] || { title: '', at: 0, items: [] };
            fn(doc);
            doc.title = title();
            doc.at = Date.now();
            doc.items = doc.items.slice(-SF_KEEP);
            d.docs[key] = doc;
            const keys = Object.keys(d.docs).sort((a, b) => d.docs[b].at - d.docs[a].at);
            for (const k of keys.slice(SF_DOCS)) delete d.docs[k];
            return d;
          }, {});
          ctx.refreshMenu();
        }
        const items = () => {
          const d = sfData(ctx.data.get({})).docs[docKey()];
          return d ? d.items : [];
        };

        /* ---- the progress line ---- */
        function showPill(text) {
          if (!pill) {
            pill = { words: h('span', { class: 'spell-fix-words' }) };
            pill.el = h('div', { class: 'card spell-fix-pill', role: 'status' }, pill.words, h('button', { class: 'b', type: 'button', text: 'Stop', onclick: () => job && (job.stop = true) }));
            ctx.ui.layer().append(pill.el);
          }
          pill.words.textContent = text;
        }
        function hidePill() {
          if (pill) pill.el.remove();
          pill = null;
        }
        ctx.cleanup(hidePill);
        // Messages stay a few seconds longer than Kit's usual ones (an OK button closes them), as they are longer.
        const say = (text) => ctx.toast(text, [{ label: 'OK', run: () => {} }]);
        const words = (n) => n + (n === 1 ? ' word' : ' words');

        /* ---- Fix all spelling ---- */
        async function fix() {
          if (job) {
            if (job.kind === 'fix') job.stop = true;
            return;
          }
          if (!docKey()) {
            say('Spell fixer works in a Google Docs document. Open one and try again.');
            return;
          }
          job = { kind: 'fix', stop: false };
          const unEsc = ctx.onEsc(() => (job.stop = true));
          ctx.closeMenu();
          ctx.refreshMenu();
          let fixed = 0;
          let skipped = 0;
          let why = '';
          try {
            showPill('Opening the spelling panel…');
            // The document's text, for the words around each change. Without it the changes are still listed.
            let text = null;
            try {
              const id = docKey().split('/').pop();
              const r = await fetch('/document/d/' + id + '/export?format=txt', { credentials: 'same-origin' });
              if (r.ok) text = (await r.text()).slice(0, 5000000);
            } catch (_) {}
            const work = sfText(text);
            let p = panel();
            if (!p && !job.stop) {
              await menu('tools', [/^spelling and grammar$/i, /^spelling and grammar check\b/i]);
              p = await waitFor(panel, 4000);
            }
            if (!p) why = job.stop ? 'stopped' : 'open';
            const only = ctx.opt('spellingOnly') !== false;
            let stuck = 0;
            let seen = 0;
            while (p) {
              if (job.stop) {
                why = 'stopped';
                break;
              }
              p = await waitFor(() => {
                const q = panel();
                return q && (finished(q) || button(q, ACCEPT)) ? q : null;
              }, 4000);
              if (!p || finished(p)) break;
              if (seen >= SF_LIMIT) {
                why = 'limit';
                break;
              }
              const s = read(p);
              if (!s.orig) {
                why = 'read';
                break;
              }
              const at = work.find(s.orig);
              let b;
              if (s.kind === 'g' && only) {
                b = button(p, IGNORE);
                if (!b) {
                  why = 'ignore';
                  break;
                }
                press(b);
                work.skip(at, s.orig);
                skipped++;
              } else {
                b = button(p, ACCEPT);
                press(b);
                const spot = { id: Date.now().toString(36) + '-' + seen, at: -1, orig: s.orig, now: s.now };
                work.change(at, s.orig, s.now, spot);
                fixed++;
                // Save as it goes, so a closed tab keeps what was done; the words around every change made so far
                // are written again each time, since a later fix may sit right next to an earlier one.
                save((doc) => {
                  doc.items.push({ id: spot.id, at: Date.now(), orig: s.orig, now: s.now, before: '', after: '', undone: false });
                  for (const sp of work.spots) {
                    const e = doc.items.find((x) => x.id === sp.id);
                    if (e) Object.assign(e, work.around(sp));
                  }
                });
              }
              seen++;
              showPill('Fixed ' + fixed + ' of …' + (skipped ? ' · skipped ' + skipped + ' grammar' : ''));
              if (await moved(p, s.key)) stuck = 0;
              else if (++stuck >= 2) {
                why = 'stuck';
                break;
              }
            }
          } catch (err) {
            why = 'error';
          } finally {
            unEsc();
            hidePill();
            job = null;
            ctx.refreshMenu();
          }
          const done = 'Fixed ' + words(fixed) + '.' + (fixed ? ' See the list in Kit to undo any.' : '') + (skipped ? ' Skipped ' + skipped + ' grammar suggestion' + (skipped === 1 ? '' : 's') + '.' : '');
          if (why === 'open') say("Kit could not find or open Google Docs' spelling panel. Open it from Tools > Spelling and grammar > Spelling and grammar check, then press Fix all spelling again.");
          else if (why === 'stopped') say('Stopped. ' + done);
          else if (why === 'limit') say('Stopped after ' + SF_LIMIT + ' suggestions (the safety limit). ' + done);
          else if (why === 'read') say('Kit stopped: it could not read the word in the spelling panel, so it did not accept it. ' + done);
          else if (why === 'ignore') say('Kit stopped at a grammar suggestion: it could not find the Ignore button. ' + done);
          else if (why === 'stuck') say('Kit stopped: the spelling panel did not move on to the next word. ' + done);
          else if (why === 'error') say('Kit stopped because something went wrong. ' + done);
          else if (!fixed) say(skipped ? 'Nothing to fix: Google Docs only had grammar suggestions, and those were skipped.' : 'Nothing to fix: Google Docs has no spelling suggestions for this document.');
          else ctx.toast(done, [{ label: 'Show the list', run: () => ctx.openMenu() }]);
        }

        /* ---- finding a change again with Docs' Find and replace ---- */
        function findBox() {
          for (const el of document.querySelectorAll('[role="dialog"], .modal-dialog, .docs-dialog')) {
            if (!sfSeen(el) || !/find and replace/i.test((el.getAttribute('aria-label') || '') + ' ' + el.textContent)) continue;
            const boxes = Array.from(el.querySelectorAll('input[type="text"], input:not([type])')).filter(sfSeen);
            if (boxes.length < 2) continue;
            const name = (b) => sfNorm([b.getAttribute('aria-label'), b.placeholder, b.id, b.name].join(' '));
            const rep = boxes.find((b) => /replace/i.test(name(b))) || boxes[1];
            const find = boxes.find((b) => b !== rep && /find/i.test(name(b))) || boxes.find((b) => b !== rep);
            return { el, find, rep };
          }
          return null;
        }
        function type(box, text) {
          box.focus();
          box.value = text;
          box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: text }));
          box.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Unidentified' }));
          box.dispatchEvent(new Event('change', { bubbles: true }));
        }
        // How many places match, from the box's "1 of 3" (null when it does not say).
        function count(d) {
          const t = sfWords(d.el);
          const m = /\b(\d+)\s+of\s+(\d+)\b/.exec(t);
          if (m) return +m[2];
          if (/no results|not found|\b0 results/i.test(t)) return 0;
          return null;
        }
        // "Match case": on while Kit searches, then back as it was.
        function matchCase(d, want) {
          for (const el of d.el.querySelectorAll('[role="checkbox"], input[type="checkbox"]')) {
            const lab = sfNorm((el.getAttribute('aria-label') || '') + ' ' + ((el.closest('label') || el.parentElement || el).textContent || ''));
            if (!/match case/i.test(lab)) continue;
            const on = el.getAttribute('aria-checked') === 'true' || el.checked === true;
            if (on !== want) press(el);
            return on;
          }
          return null;
        }
        function closeFind(d) {
          const x = d.el.querySelector('.modal-dialog-title-close, [aria-label="Close"], [data-tooltip="Close"]');
          if (x && sfSeen(x)) press(x);
          else escape();
        }
        // Finds the item's spot; with put = true also changes it back. Resolves { ok } or { ok: false, why }.
        async function seek(e, put) {
          let d = findBox();
          if (!d) {
            await menu('edit', [/^find and replace\b/i]);
            d = await waitFor(findBox, 3000);
          }
          if (!d) return { ok: false, why: "Kit could not open Google Docs' Find and replace." };
          const had = matchCase(d, true);
          await sleep(150);
          const tries = [];
          for (const [b, a] of [[e.before, e.after], ['', e.after], [e.before, ''], ['', '']]) {
            if (!(b + e.now + a).trim() || tries.some((x) => x[0] === b && x[1] === a)) continue;
            tries.push([b, a]);
          }
          let res = { ok: false, why: 'Kit could not find "' + (e.now || e.orig) + '"' + (e.before || e.after ? ' with the words around it' : '') + ' in this document.' };
          for (const [b, a] of tries) {
            type(d.find, b + e.now + a);
            await sleep(450);
            const n = count(d);
            if (n === 0) continue;
            if (n === null && !(b || a)) break; // a single word, and no way to tell how often it appears
            if (n > 1) {
              res = { ok: false, why: '"' + (b + e.now + a).trim() + '" appears ' + n + ' times in this document, so Kit could not tell which one is meant.' };
              break;
            }
            const next = button(d.el, /^next$/i);
            if (next) press(next);
            await sleep(200);
            if (put) {
              type(d.rep, b + e.orig + a);
              await sleep(150);
              const rep = button(d.el, /^replace$/i);
              if (!rep) {
                res = { ok: false, why: "Kit could not find the Replace button in Google Docs' Find and replace." };
                break;
              }
              press(rep);
              await waitFor(() => count(d) === 0, 2000);
              type(d.rep, '');
            }
            res = { ok: true };
            break;
          }
          if (had === false) matchCase(d, false);
          type(d.find, put || !res.ok ? '' : d.find.value);
          await sleep(100);
          closeFind(d);
          return res;
        }

        async function undoOne(e) {
          const r = await seek(e, true);
          if (r.ok) save((doc) => {
            const x = doc.items.find((i) => i.id === e.id);
            if (x) x.undone = true;
          });
          return r;
        }
        async function guarded(fn) {
          if (job) {
            say(job.kind === 'fix' ? 'Kit is still fixing spelling. Stop it first.' : 'Kit is still busy with the last change.');
            return;
          }
          job = { kind: 'undo', stop: false };
          ctx.refreshMenu();
          try {
            await fn();
          } catch (_) {
            say('Something went wrong, so Kit stopped.');
          } finally {
            job = null;
            ctx.refreshMenu();
          }
        }

        sfLive = {
          fix,
          running: () => !!(job && job.kind === 'fix'),
          busy: () => !!job,
          undo: (id) =>
            guarded(async () => {
              const e = items().find((i) => i.id === id && !i.undone);
              if (!e) return;
              const r = await undoOne(e);
              say(r.ok ? 'Changed "' + (e.now || '(removed)') + '" back to "' + e.orig + '".' : r.why + ' The item stays in the list.');
            }),
          undoAll: () =>
            guarded(async () => {
              const list = items().filter((i) => !i.undone).reverse();
              let ok = 0;
              for (const e of list) if ((await undoOne(e)).ok) ok++;
              const left = list.length - ok;
              say('Changed back ' + ok + ' of ' + list.length + '.' + (left ? ' ' + left + ' could not be found and ' + (left === 1 ? 'stays' : 'stay') + ' in the list.' : ''));
            }),
          show: (id) =>
            guarded(async () => {
              const e = items().find((i) => i.id === id);
              if (!e) return;
              ctx.closeMenu();
              const r = await seek(e, false);
              if (!r.ok) say(r.why);
            }),
          clear: () => {
            if (job) return;
            save((doc) => (doc.items = []));
            say('The list for this document is cleared. The document itself is unchanged.');
          },
        };
        ctx.onKey('fix', () => fix());
        return () => {
          if (job) job.stop = true;
          sfLive = null;
        };
      },
    });
