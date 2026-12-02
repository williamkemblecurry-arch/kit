    // Video notes: a small panel on the right of the page for notes about the video you are watching. Each note
    // remembers the moment of the video at which you began to type it, and clicking the note takes the video
    // back there. Notes are saved per page address, inside Tampermonkey on this computer.
    //
    // The panel lives in the top window. The video may be inside an embedded frame, so this tool runs in frames
    // too, where it does just two things: it keeps the video bridge going (see _video.js), and it hands its two
    // shortcuts up to the top window (through a saved value, never a message).

    const NOTES_CSS = [
      '.layer>.video-notes-panel{position:fixed;top:16px;right:16px;width:min(340px,calc(100vw - 24px));max-height:calc(100vh - 32px);display:flex;flex-direction:column;overflow:hidden;animation:rise .18s ease-out}',
      // make room for Kit's menu and for the chat, as far as the window allows (only while all of them are where they
      // start: a window you have placed stays where you put it, and is not made room for)
      '.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.video-notes-panel{right:448px}',
      '.root:has(.asst-win:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.video-notes-panel{right:412px}',
      '.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])):has(.asst-win:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.video-notes-panel{right:844px}',
      '@media (max-width:1210px){.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])):has(.asst-win:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.video-notes-panel{right:448px}}',
      '@media (max-width:820px){.root .layer>.video-notes-panel.video-notes-panel{right:12px}}',
      '.video-notes-head{display:flex;align-items:center;gap:6px;padding:9px 8px 9px 12px;border-bottom:1px solid var(--line)}',
      '.video-notes-title{flex:1;min-width:0;display:flex;align-items:center;gap:7px;font-weight:700;white-space:nowrap}',
      '.video-notes-n{font-size:11px;font-weight:700;min-width:18px;text-align:center;padding:1px 6px;border-radius:999px;background:rgba(255,255,255,.16)}',
      '.video-notes-n:empty{display:none}',
      '.video-notes-head .b{padding:5px 9px;font-size:12px}',
      '.video-notes-write{display:flex;flex-direction:column;gap:6px;padding:10px;border-bottom:1px solid var(--line)}',
      '.video-notes-stamp{align-self:flex-start;font-size:11.5px;font-weight:700;color:var(--acc)}',
      '.video-notes-box{display:block;resize:vertical;min-height:56px;max-height:40vh;line-height:1.45;font-family:inherit}',
      '.video-notes-list{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:6px;display:flex;flex-direction:column;gap:2px}',
      '.video-notes-row{display:flex;align-items:flex-start;gap:2px;border-radius:9px}',
      '.video-notes-row:hover{background:var(--raise)}',
      '.video-notes-go{flex:1;min-width:0;display:flex;align-items:baseline;gap:8px;text-align:left;padding:6px 4px 6px 8px;border-radius:9px}',
      '.video-notes-at{flex:none;min-width:7ch;font-size:12px;font-weight:700;color:var(--acc);white-space:nowrap}',
      '.video-notes-text{min-width:0;font-size:12.5px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.video-notes-acts{flex:none;display:flex;padding-top:1px}',
      '.video-notes-acts .ib{width:26px;height:26px}',
      '.video-notes-editing{flex-direction:column;align-items:stretch;gap:6px;padding:8px;background:var(--raise)}',
      '.video-notes-editacts{display:flex;gap:6px}',
      '.video-notes-editacts .b{padding:5px 12px;font-size:12px}',
      '.video-notes-empty{padding:16px 12px;text-align:center;color:var(--mute);font-size:12.5px;line-height:1.6}',
      '.video-notes-hint{padding:8px 12px 10px;border-top:1px solid var(--line);font-size:11.5px;line-height:1.8;color:var(--mute)}',
      /* this tool's part of Kit's menu: every page that has notes */
      '.video-notes-pages{display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.video-notes-pages .line{min-height:24px;padding:2px 0}',
      '.video-notes-page{display:flex;flex-direction:column;line-height:1.35}',
      '.video-notes-page span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.video-notes-page .mute{font-size:11.5px}',
    ].join('\n');

    // 754 seconds -> "12:34";  3723 -> "1:02:03"
    function clock(seconds) {
      const s = Math.max(0, Math.floor(seconds));
      const hours = Math.floor(s / 3600);
      const minutes = Math.floor((s % 3600) / 60);
      return (hours ? hours + ':' + String(minutes).padStart(2, '0') : String(minutes)) + ':' + String(s % 60).padStart(2, '0');
    }
    const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
    const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    const isYouTube = (host) => /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host);

    // The address a page's notes are saved under: without tracking tags and without the part after "#", but with
    // the part after "?", because that is where most sites keep which video it is.
    function pageAddress(ctx) {
      const plain = String(location.href).split('#')[0];
      try {
        const u = new URL(ctx.cleanUrl(plain));
        // One YouTube video is one page of notes, however its address is dressed up (a start time, a playlist).
        const id = isYouTube(u.hostname) && u.pathname === '/watch' ? u.searchParams.get('v') : null;
        return id ? u.origin + '/watch?v=' + encodeURIComponent(id) : u.href;
      } catch (_) {
        return plain;
      }
    }
    // On YouTube an address can point at a moment of the video.
    function momentLink(address, seconds) {
      try {
        const u = new URL(address);
        if (!isYouTube(u.hostname)) return null;
        u.searchParams.set('t', Math.floor(seconds) + 's');
        return u.href;
      } catch (_) {
        return null;
      }
    }
    const inOrder = (notes) => notes.slice().sort((a, b) => (a.t === null ? Infinity : a.t) - (b.t === null ? Infinity : b.t) || a.at - b.at);
    // One page's notes as Markdown: the title, the address, then one line per note.
    function pageMarkdown(address, page) {
      const lines = ['# ' + (page.title || address), address, ''];
      for (const n of inOrder(page.notes)) {
        const link = n.t === null ? null : momentLink(address, n.t);
        const at = n.t === null ? '' : link ? '[' + clock(n.t) + '](' + link + ') ' : '[' + clock(n.t) + '] ';
        lines.push('- ' + at + n.text.replace(/\n/g, '\n  '));
      }
      return lines.join('\n');
    }
    // What is saved: { v: 1, pages: { address: { title, at, notes: [{ id, t (seconds, or null), text, at }] } } }.
    // This reads it back and leaves out anything that is not in that shape.
    function tidy(raw) {
      const out = { v: 1, pages: {} };
      const pages = raw && typeof raw === 'object' && raw.pages && typeof raw.pages === 'object' ? raw.pages : {};
      for (const address of Object.keys(pages)) {
        const p = pages[address];
        if (!p || typeof p !== 'object' || !Array.isArray(p.notes)) continue;
        const notes = [];
        for (const n of p.notes) {
          if (!n || typeof n !== 'object' || typeof n.text !== 'string' || !n.text.trim()) continue;
          notes.push({ id: typeof n.id === 'string' && n.id ? n.id : newId(), t: typeof n.t === 'number' && isFinite(n.t) && n.t >= 0 ? Math.floor(n.t) : null, text: n.text.slice(0, 2000), at: Number(n.at) || 0 });
        }
        if (notes.length) out.pages[address] = { title: typeof p.title === 'string' ? p.title.slice(0, 200) : '', at: Number(p.at) || 0, notes };
      }
      return out;
    }

    let live = null; // the tool as it runs in the top window (null inside frames, and while it is switched off)

    // Everything the tool does in the top window.
    function run(ctx) {
      const h = ctx.ui.h;
      const icon = ctx.ui.icon;
      const I = ctx.ui.I;
      const read = () => tidy(ctx.data.get(null));
      let db = tidy(null); // read from what is saved only when the panel or the menu is opened, not at page start
      let address = '';
      let dead = false;
      const ui = { panel: null };
      let editing = null; // the note being edited: { id, row, box }
      let back = null; // what had the keyboard before the note box took it
      let watch = 0;
      // The note being typed: when it was begun (t), and whether Kit paused the video for it (resume).
      const idle = () => ({ on: false, t: null, none: false, resume: false, ready: Promise.resolve() });
      let draft = idle();

      const shown = () => !!ui.panel && !ui.panel.hidden;
      const notesHere = () => (db.pages[address] ? inOrder(db.pages[address].notes) : []);
      const pageTitle = () => String(document.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);

      // Every change goes through here: read what is saved now (another tab may have added to it), change it, save.
      function change(edit) {
        db = tidy(
          ctx.data.update((raw) => {
            const d = tidy(raw);
            edit(d);
            return d;
          }, null)
        );
        render();
        ctx.refreshMenu();
      }

      /* ---- the note being typed ---- */
      function showStamp() {
        if (!ui.panel) return;
        ui.stamp.hidden = !draft.on || (draft.t === null && !draft.none);
        ui.stamp.textContent = draft.t === null ? 'No video found: this note will have no time' : '[' + clock(draft.t) + ']';
      }
      // Called at the first character: ask the video what time it is, and pause it if that option is on.
      function startDraft() {
        const d = { on: true, t: null, none: false, resume: false, ready: null };
        draft = d;
        d.ready = (async () => {
          const now = await videoBridgeCommand('time');
          if (!now) d.none = true;
          else d.t = Math.floor(now.t);
          if (draft === d) showStamp();
          if (now && !now.paused && d.on && !dead && ctx.opt('pause')) {
            const paused = await videoBridgeCommand('toggle', 0); // 0: pause
            if (paused === true) d.resume = true;
          }
        })();
      }
      // Lets a video carry on that was paused for a note.
      function resume(d) {
        const go = () => {
          if (!d.resume) return;
          d.resume = false;
          videoBridgeCommand('toggle', 1); // 1: play (and do nothing if it is playing already)
        };
        if (d.resume) go();
        else d.ready.then(go);
      }
      function onType() {
        const has = ui.box.value.trim() !== '';
        if (has && !draft.on) startDraft();
        else if (!has && draft.on) {
          // everything was deleted again: no note after all
          const d = draft;
          d.on = false;
          draft = idle();
          showStamp();
          resume(d);
        }
      }
      // The keyboard goes back to whatever had it before the note (the page, or the frame the video is in). If a
      // key press brought this about, that waits until the key has come up again: moved into a frame any sooner,
      // the page in the frame would hear the key come up.
      function giveBack(e) {
        const to = back;
        back = null;
        for (const box of [ui.box, editing && editing.box]) if (box && box.matches(':focus')) box.blur();
        if (!to || to === document.body || typeof to.focus !== 'function') return;
        ctx.afterKey(e, () => {
          try {
            if (to.isConnected && !(document.activeElement && document.activeElement.localName === 'kit-ui')) to.focus({ preventScroll: true });
          } catch (_) {}
        });
      }
      function noteWhoHadIt() {
        const a = document.activeElement;
        if (a && a.localName !== 'kit-ui') back = a;
      }
      function focusBox() {
        noteWhoHadIt();
        ui.box.focus({ preventScroll: true });
      }
      // Enter in the box.
      async function saveDraft(e) {
        const text = ui.box.value.trim().slice(0, 2000);
        if (!text) return;
        if (!draft.on) startDraft();
        const d = draft;
        d.on = false;
        draft = idle();
        ui.box.value = '';
        showStamp();
        giveBack(e);
        await d.ready;
        if (dead) return;
        const note = { id: newId(), t: d.t, text, at: Date.now() };
        change((x) => {
          const page = x.pages[address] || (x.pages[address] = { title: '', at: 0, notes: [] });
          page.title = pageTitle() || page.title;
          page.at = note.at;
          page.notes.push(note);
        });
        const row = Array.from(ui.list.children).find((r) => r.getAttribute('data-note') === note.id);
        if (row) row.scrollIntoView({ block: 'nearest' });
        resume(d);
      }

      /* ---- the saved notes ---- */
      async function jump(n) {
        if (n.t === null) return;
        const at = await videoBridgeCommand('seekTo', n.t);
        if (at === null && !dead) ctx.toast('There is no video on this page to jump in.');
      }
      function removeNote(n) {
        const from = address;
        change((x) => {
          const page = x.pages[from];
          if (!page) return;
          page.notes = page.notes.filter((y) => y.id !== n.id);
          if (!page.notes.length) delete x.pages[from];
        });
        ctx.toast('Note deleted', {
          label: 'Undo',
          run: () =>
            change((x) => {
              const page = x.pages[from] || (x.pages[from] = { title: pageTitle(), at: Date.now(), notes: [] });
              if (!page.notes.some((y) => y.id === n.id)) page.notes.push(n);
            }),
        });
      }
      function startEdit(n) {
        const box = h('textarea', { class: 'in video-notes-box', rows: 3, maxLength: 2000, spellcheck: true, title: 'Enter saves. Esc cancels.' });
        box.value = n.text;
        box._enter = (e) => finishEdit(true, e);
        box._esc = (e) => finishEdit(false, e);
        const row = h(
          'div',
          { class: 'video-notes-row video-notes-editing', 'data-note': n.id },
          h('span', { class: 'video-notes-at mono', text: n.t === null ? 'No time' : '[' + clock(n.t) + ']' }),
          box,
          h('div', { class: 'video-notes-editacts' }, h('button', { class: 'b acc', type: 'button', text: 'Save', onclick: () => finishEdit(true) }), h('button', { class: 'b', type: 'button', text: 'Cancel', onclick: () => finishEdit(false) }))
        );
        editing = { id: n.id, row, box };
        render();
        noteWhoHadIt();
        box.focus({ preventScroll: true });
        box.setSelectionRange(box.value.length, box.value.length);
      }
      function finishEdit(save, key) {
        const e = editing;
        if (!e) return;
        editing = null;
        if (e.box.matches(':focus')) e.box.blur();
        giveBack(key);
        const text = e.box.value.trim().slice(0, 2000);
        if (!save) return render();
        if (!text) {
          ctx.toast('Nothing was typed, so the note is as it was. Use the bin to delete a note.');
          return render();
        }
        change((x) => {
          const note = x.pages[address] && x.pages[address].notes.find((y) => y.id === e.id);
          if (note) note.text = text;
        });
      }
      async function copyAll() {
        const page = db.pages[address];
        if (!page) return void ctx.toast('There are no notes on this page yet.');
        const ok = await ctx.copy(pageMarkdown(address, page));
        ctx.toast(ok ? 'Copied ' + plural(page.notes.length, 'note') : 'Could not copy the notes');
      }
      async function exportAll() {
        db = read();
        const pages = Object.keys(db.pages).sort((a, b) => db.pages[b].at - db.pages[a].at);
        if (!pages.length) return void ctx.toast('There are no notes to export yet.');
        const ok = await ctx.copy(pages.map((a) => pageMarkdown(a, db.pages[a])).join('\n\n\n') + '\n');
        ctx.toast(ok ? 'Copied the notes of ' + plural(pages.length, 'page') : 'Could not copy the notes');
      }

      /* ---- the panel ---- */
      function build() {
        if (ui.panel) return;
        ctx.ui.css(NOTES_CSS);
        ui.count = h('span', { class: 'video-notes-n' });
        ui.stamp = h('span', { class: 'video-notes-stamp mono', hidden: true });
        ui.box = h('textarea', { class: 'in video-notes-box', rows: 2, maxLength: 2000, spellcheck: true, placeholder: 'Type a note. Enter saves it.', oninput: onType, onpointerdown: noteWhoHadIt });
        ui.box._enter = saveDraft;
        ui.box._esc = giveBack;
        ui.list = h('div', { class: 'video-notes-list' });
        ui.hint = h('div', { class: 'video-notes-hint' });
        const head = h(
          'div',
          { class: 'video-notes-head', title: 'Drag to move. Double-click to put it back.' },
          h('span', { class: 'video-notes-title' }, icon(I.note), 'Video notes', ui.count),
          h('button', { class: 'b', type: 'button', title: 'Copy this page\'s notes as Markdown', onclick: copyAll }, icon(I.copy, 14), 'Copy all'),
          h('button', { class: 'ib', type: 'button', title: 'Close the notes', onclick: close }, icon(I.x))
        );
        ui.panel = h('div', { class: 'video-notes-panel card', hidden: true }, head, h('div', { class: 'video-notes-write' }, ui.stamp, ui.box), ui.list, ui.hint);
        ctx.ui.layer().append(ui.panel);
        // Drag the title bar to move the panel, drag an edge to resize it; Kit remembers where (see ctx.ui.window).
        ui.win = ctx.ui.window(ui.panel, { handle: head, min: { w: 260, h: 200 } });
      }
      // The keys as they are set right now, each in its own little key cap.
      function keyCaps(label) {
        const out = [];
        for (const part of label.split(' or ')) {
          if (out.length) out.push(' or ');
          out.push(h('kbd', { text: part }));
        }
        return out;
      }
      function drawHint() {
        const quick = ctx.keyLabel('quick');
        const open = ctx.keyLabel('open');
        ui.hint.replaceChildren(
          h('div', { text: 'Enter saves a note and gives the keyboard back to the page. Shift+Enter starts a new line. Click a note to jump to that moment.' }),
          quick ? h('div', null, keyCaps(quick), ' starts a note while a video is on the page.') : null,
          open ? h('div', null, keyCaps(open), ' opens and closes this panel.') : null
        );
      }
      function noteRow(n) {
        if (editing && editing.id === n.id) return editing.row;
        return h(
          'div',
          { class: 'video-notes-row', 'data-note': n.id },
          h('button', { class: 'video-notes-go', type: 'button', title: n.t === null ? 'This note has no time' : 'Jump to ' + clock(n.t), onclick: () => jump(n) }, h('span', { class: 'video-notes-at mono', text: n.t === null ? '[no time]' : '[' + clock(n.t) + ']' }), h('span', { class: 'video-notes-text', text: n.text })),
          h('span', { class: 'video-notes-acts' }, h('button', { class: 'ib', type: 'button', title: 'Edit this note', onclick: () => startEdit(n) }, icon(I.pencil, 14)), h('button', { class: 'ib', type: 'button', title: 'Delete this note', onclick: () => removeNote(n) }, icon(I.trash, 14)))
        );
      }
      function render() {
        if (!shown()) return;
        const notes = notesHere();
        if (editing && !notes.some((n) => n.id === editing.id)) editing = null;
        // A box being typed in is the same box after the redraw, with the cursor still in it.
        const typing = editing && editing.box.matches(':focus') ? { from: editing.box.selectionStart, to: editing.box.selectionEnd } : null;
        ui.count.textContent = notes.length ? String(notes.length) : '';
        if (notes.length) ui.list.replaceChildren(...notes.map(noteRow));
        else ui.list.replaceChildren(h('div', { class: 'video-notes-empty' }, 'No notes for this page yet.', h('br'), 'Type one above and press Enter.'));
        if (typing && editing) {
          editing.box.focus({ preventScroll: true });
          editing.box.setSelectionRange(typing.from, typing.to);
        }
      }
      // A site that changes its address without loading a new page (as YouTube does) shows that page's notes.
      function onTick() {
        const now = pageAddress(ctx);
        if (now === address) return;
        address = now;
        editing = null;
        render();
      }
      function open(focus) {
        if (dead) return;
        build();
        // While a video fills the screen the browser lets nothing outside it be seen, clicked or typed in. So
        // writing a note leaves full screen first.
        let left = null;
        try {
          if (document.fullscreenElement) left = document.exitFullscreen();
        } catch (_) {}
        if (ui.panel.hidden) {
          db = read();
          address = pageAddress(ctx);
          ui.panel.hidden = false;
          ui.win.apply();
          drawHint();
          render();
          clearInterval(watch);
          watch = setInterval(onTick, 1000);
          ctx.refreshMenu();
        }
        if (!focus) return;
        const go = () => {
          if (!dead && shown()) focusBox();
        };
        if (left && left.then) left.then(go, go);
        else go();
      }
      function close(e) {
        if (!shown()) return;
        if (editing && editing.box.matches(':focus')) editing.box.blur();
        editing = null;
        giveBack(e);
        resume(draft); // a video that was paused for a note carries on; the text stays in the box for next time
        ui.panel.hidden = true;
        clearInterval(watch);
        watch = 0;
        ctx.refreshMenu();
      }
      const toggle = (e) => (shown() ? close(e) : open(true));

      /* ---- this tool's part of Kit's menu: every page that has notes ---- */
      function forgetPage(a) {
        const was = db.pages[a];
        if (!was) return;
        change((x) => {
          delete x.pages[a];
        });
        ctx.toast('Deleted ' + plural(was.notes.length, 'note') + ' for ' + (was.title || a), {
          label: 'Undo',
          run: () =>
            change((x) => {
              if (!x.pages[a]) x.pages[a] = was;
            }),
        });
      }
      function menuPanel() {
        db = read();
        const pages = Object.keys(db.pages).sort((a, b) => db.pages[b].at - db.pages[a].at);
        if (!pages.length) return h('div', { class: 'note', text: 'No notes yet. Open the notes on a page with a video and type one.' });
        ctx.ui.css(NOTES_CSS);
        const total = pages.reduce((n, a) => n + db.pages[a].notes.length, 0);
        const here = pageAddress(ctx);
        return h(
          'div',
          { class: 'video-notes-pages' },
          h('div', { class: 'note', text: plural(total, 'note') + ' on ' + plural(pages.length, 'page') }),
          pages.map((a) =>
            h(
              'div',
              { class: 'line', 'data-page': a },
              // the title, and under it the address (two pages of one site often share a title)
              h('span', { class: 'grow video-notes-page', title: a }, h('span', { text: db.pages[a].title || 'No title' }), h('span', { class: 'mute', text: a.replace(/^https?:\/\/(www\.)?/i, '') })),
              a === here ? h('span', { class: 'tag', text: 'this page' }) : null,
              h('span', { class: 'tag', text: String(db.pages[a].notes.length) }),
              a !== here && /^https?:\/\//i.test(a) ? h('button', { class: 'ib', type: 'button', title: 'Open this page in a new tab', onclick: () => ctx.openTab(a) }, icon(I.link, 14)) : null,
              h('button', { class: 'ib', type: 'button', title: 'Delete every note for this page', onclick: () => forgetPage(a) }, icon(I.trash, 14))
            )
          )
        );
      }

      ctx.onKey('open', toggle);
      ctx.onKey('quick', () => open(true));
      // Notes changed in another tab show up here straight away.
      ctx.onData(() => {
        if (dead) return;
        db = read();
        render();
        ctx.refreshMenu();
      });

      return {
        shown,
        toggle,
        exportAll,
        menuPanel,
        stop() {
          close();
          dead = true;
          clearInterval(watch);
        },
      };
    }

    const whenOn = (fn) => () => (live ? fn(live) : undefined);

    const DEF = {
      id: 'video-notes',
      name: 'Video notes',
      blurb: 'Notes that remember the moment of the video. Click one to jump back there.',
      help: 'Press its shortcut to open a notes panel on the right of the page (a video that fills the screen leaves full screen for it). Start typing and the note is stamped with the video\'s current time; Enter saves it and gives the keyboard back to the page, and Shift+Enter starts a new line. Click a saved note to jump the video back to that moment, or use its pencil and bin to edit or delete it. Notes are kept per page address, on this computer only. "Copy all" copies the page\'s notes as Markdown (on YouTube each time is a link to that moment), and "Export all notes" in the menu copies the notes of every page. The video is paused while you type and carries on when the note is saved, unless you switch that option off.',
      frames: true, // inside a frame: only the video bridge, and the two shortcuts handed up to the top window
      keys: [
        // (handUp: pressed inside a frame, the frame's part of this tool hands the shortcut up to the top window)
        { id: 'open', label: 'Open or close the notes', combo: { code: 'KeyN', alt: true, shift: true }, handUp: true, when: () => videoBridgeTopRuns(DEF) },
        // a single key, so only while there is a video (or the panel is open), and never while typing
        { id: 'quick', label: 'Start a note with one key, while a video is on the page', combo: { code: 'KeyN' }, handUp: true, when: (ctx) => (ctx.isTop ? videoBridgePresent() || (!!live && live.shown()) : videoBridgePresent() && videoBridgeTopRuns(DEF)) },
      ],
      options: [{ id: 'pause', label: 'Pause the video while I type a note', type: 'toggle', default: true }],
      actions: [
        { id: 'open', label: 'Open or close the notes panel', run: whenOn((l) => l.toggle()), on: () => !!live && live.shown(), text: () => (live && live.shown() ? 'Close the notes' : 'Open the notes') },
        { id: 'export', label: 'Copy the notes of every page', run: whenOn((l) => l.exportAll()), text: () => 'Export all notes' },
      ],
      panel: () => (live ? live.menuPanel() : null),
      start(ctx) {
        ctx.cleanup(videoBridgeUse());
        if (!ctx.isTop) {
          ctx.onKey('open', () => void ctx.handUp('open'));
          ctx.onKey('quick', () => void ctx.handUp('quick'));
          return undefined;
        }
        live = run(ctx);
        return () => {
          const was = live;
          live = null;
          was.stop();
        };
      },
    };
    Kit.tool(DEF);
