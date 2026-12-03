    // Save page as PDF: saves the whole page you are on as a PDF, including the parts a normal print would cut off.
    //
    // How it works, in plain words: a web page cannot write a PDF file by itself (only the browser's own printing
    // can turn a page into a PDF), so Kit gets the page ready and then opens the browser's "Save as PDF" box with
    // the file name already filled in ("Page title - 2026-12-03"). Getting ready means:
    //   - boxes that scroll on their own (a chat, a mail list, a long side panel), and the page itself, are
    //     stretched out to their full length, so nothing is cut off at the edge of the box;
    //   - pictures that wait to load until you scroll to them are asked to load now (Kit also runs down the page
    //     once, quickly, for sites that load pictures only while you scroll), and Kit waits a few seconds for them;
    //   - small floating bars and pop-ups (a cookie notice, a "chat with us" bubble, a bar stuck to the top) are left
    //     out, because a printed page would show them on top of the text on every sheet (an option);
    //   - the page's colours and backgrounds are kept (an option; browsers normally drop them when printing);
    //   - Kit's own windows are left out.
    // When the box closes, everything is put back as it was (pictures that loaded simply stay loaded).
    //
    // The list of saved pages (title, when, address) is kept in Tampermonkey on this computer, for every site.

    const PDF_LIST_MAX = 100; // saved pages remembered at most
    const PDF_SCAN_MAX = 25000; // the most page elements looked at
    const PDF_WAIT = 4000; // how long Kit waits for pictures to arrive, at most (milliseconds)
    const PDF_CSS = [
      '.save-pdf-list{display:flex;flex-direction:column;gap:2px;max-height:260px;overflow:auto;margin:4px 0 6px}',
      '.save-pdf-item{display:flex;flex-direction:column;gap:1px;padding:5px 8px;border-radius:8px;background:var(--raise);min-width:0}',
      '.save-pdf-item a{color:var(--fg);font-weight:600;text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.save-pdf-item a:hover{text-decoration:underline}',
      '.save-pdf-sub{font-size:11.5px;color:var(--mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.save-pdf-head{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--mute);margin:8px 2px 2px}',
    ].join('\n');

    // A file name the browser will accept: the page's title (or the site's name), a dash and today's date.
    // Characters that a file name cannot hold are taken out; the browser adds ".pdf" itself.
    function pdfFileName(title, host, date) {
      let t = String(title || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!t) t = host || 'Page';
      if (t.length > 120) t = t.slice(0, 120).trim();
      return t + ' - ' + date;
    }

    // The saved list, checked: only entries with a title, an address of the web and a time.
    function pdfList(raw) {
      const out = [];
      for (const e of Array.isArray(raw) ? raw : []) {
        if (!e || typeof e !== 'object' || typeof e.title !== 'string' || typeof e.url !== 'string' || !/^https?:\/\//i.test(e.url)) continue;
        if (typeof e.at !== 'number' || !(e.at > 0)) continue;
        out.push({ title: e.title.slice(0, 300), url: e.url.slice(0, 2000), at: e.at, file: typeof e.file === 'string' ? e.file.slice(0, 200) : '' });
      }
      return out.slice(0, PDF_LIST_MAX);
    }

    let pdfLive = null; // the running tool: { save(), clear() }

    Kit.tool({
      id: 'save-pdf',
      name: 'Save page as PDF',
      blurb: 'Saves the whole page as a PDF, with nothing cut off, and lists the pages you saved.',
      help:
        'Press its shortcut, or "Save this page as PDF" in its part of the menu. Kit stretches out boxes that scroll on their own (and the page itself) so nothing is cut off, loads pictures that are still waiting, leaves out small floating bars and pop-ups, keeps the colours, and then opens the browser\'s Save as PDF box with the file name filled in ("Page title - date"). ' +
        'A web page cannot write a PDF file by itself, so that one box stays: check that Destination says "Save as PDF" (Chrome remembers it), press Save, and pick your Desktop folder the first time; Chrome usually opens the same folder next time. ' +
        'When the box closes, the page goes back to how it was. ' +
        'The pages you saved are listed under Downloads in its part of the menu (newest first, from every site), with a link to open each one again; "Clear the list" empties it. The list is only a reminder kept in Tampermonkey: the PDF files themselves are wherever you saved them.',
      keys: [{ id: 'save', label: 'Save this page as PDF', combo: { code: 'KeyF', alt: true, shift: true } }],
      options: [
        { id: 'floating', label: 'Leave out small floating bars and pop-ups', type: 'toggle', default: true },
        { id: 'colors', label: 'Keep the page\'s colours and backgrounds', type: 'toggle', default: true },
      ],
      actions: [{ id: 'save', label: 'Save this page as PDF', run: () => pdfLive && pdfLive.save() }],
      panelFirst: true,
      panel: (ctx) => {
        const { h } = ctx.ui;
        const list = pdfList(ctx.data.get([]));
        return h(
          'div',
          { class: 'save-pdf-panel' },
          h('div', { class: 'save-pdf-head', text: 'Downloads' }),
          list.length
            ? h(
                'div',
                { class: 'save-pdf-list' },
                list.map((e) =>
                  h(
                    'div',
                    { class: 'save-pdf-item' },
                    h('a', { href: e.url, target: '_blank', rel: 'noopener noreferrer', title: 'Open this page in a new tab', text: e.title }),
                    h('span', { class: 'save-pdf-sub', text: new Date(e.at).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }),
                    h('span', { class: 'save-pdf-sub', text: e.url })
                  )
                )
              )
            : h('div', { class: 'note', text: 'No saved pages yet.' }),
          list.length ? h('div', { class: 'acts' }, h('button', { class: 'b', type: 'button', text: 'Clear the list', onclick: () => pdfLive && pdfLive.clear() })) : null
        );
      },
      start(ctx) {
        if (!ctx.isTop) return;
        ctx.ui.css(PDF_CSS);
        let busy = false;
        let undoNow = null; // puts the page back, while it is made ready for printing

        /* ---- changes to the page, each written down so it can be undone ---- */
        function makeUndo() {
          const steps = [];
          const touched = new Set();
          return {
            // An inline style of an element, set so that the page's own styles cannot win over it.
            style(el, prop, value) {
              if (!touched.has(el)) {
                touched.add(el);
                const had = el.hasAttribute('style');
                steps.push({ fn: () => !had && el.getAttribute('style') === '' && el.removeAttribute('style') }); // undone last
              }
              steps.push({ el, prop, value: el.style.getPropertyValue(prop), pri: el.style.getPropertyPriority(prop) });
              el.style.setProperty(prop, value, 'important');
            },
            add(fn) {
              steps.push({ fn });
            },
            run() {
              while (steps.length) {
                const s = steps.pop();
                try {
                  if (s.fn) s.fn();
                  else if (s.value) s.el.style.setProperty(s.prop, s.value, s.pri);
                  else s.el.style.removeProperty(s.prop);
                } catch (_) {}
              }
            },
          };
        }

        // Every element of the page (up to PDF_SCAN_MAX), with the styles the browser worked out for it.
        function pageElements() {
          const all = document.body ? document.body.getElementsByTagName('*') : [];
          const out = [];
          for (let i = 0; i < all.length && out.length < PDF_SCAN_MAX; i++) {
            const el = all[i];
            if (el.localName === 'kit-ui' || el.localName === 'script' || el.localName === 'style') continue;
            out.push(el);
          }
          return out;
        }

        // Boxes that scroll on their own are stretched to their full length, and so is everything around them
        // that holds them to the window's height (an app's frame, the page itself). Returns the frames it opened up.
        function stretch(undo, els) {
          const opened = new Set();
          const free = (el) => {
            if (opened.has(el)) return;
            opened.add(el);
            const cs = getComputedStyle(el);
            undo.style(el, 'overflow', 'visible');
            undo.style(el, 'max-height', 'none');
            if (cs.height !== 'auto') undo.style(el, 'height', 'auto');
            if (cs.position === 'fixed') undo.style(el, 'position', 'static'); // an app's frame pinned to the window
          };
          for (const root of [document.documentElement, document.body]) if (root) free(root);
          for (const el of els) {
            if (el.scrollHeight <= el.clientHeight + 4 || el.clientHeight === 0) continue;
            const y = getComputedStyle(el).overflowY;
            if (y !== 'auto' && y !== 'scroll' && y !== 'overlay') continue;
            free(el);
            for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) free(p);
          }
          return opened;
        }

        // Floating bars and pop-ups: anything pinned to the window is left out, and anything that sticks while you
        // scroll goes back to its place in the page. A pinned part holding most of the page's text is the page
        // itself (some sites are built that way): it is kept, in its place.
        function floating(undo, els, opened) {
          const total = (document.body && document.body.textContent.length) || 1;
          for (const el of els) {
            if (opened.has(el)) continue;
            const pos = getComputedStyle(el).position;
            if (pos === 'sticky') undo.style(el, 'position', 'static');
            else if (pos === 'fixed') {
              if (el.textContent.length > total * 0.4) undo.style(el, 'position', 'static');
              else undo.style(el, 'display', 'none');
            }
          }
        }

        // Pictures that wait to be scrolled to: asked to load now. Many sites keep the real address in a
        // data-src (or similar) attribute until then.
        function wakePictures() {
          for (const img of document.images) {
            if (img.loading === 'lazy') img.loading = 'eager';
            const real = img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original');
            const cur = img.getAttribute('src') || '';
            if (real && real !== cur && (!cur || /^data:/i.test(cur) || /(blank|placeholder|spacer|pixel|lazy)/i.test(cur))) img.setAttribute('src', real);
            const set = img.getAttribute('data-srcset') || img.getAttribute('data-lazy-srcset');
            if (set && !img.getAttribute('srcset')) img.setAttribute('srcset', set);
          }
          for (const s of document.querySelectorAll('picture source[data-srcset]')) if (!s.getAttribute('srcset')) s.setAttribute('srcset', s.getAttribute('data-srcset'));
        }
        const pause = (ms) => new Promise((r) => setTimeout(r, ms));
        // Runs down the page once, quickly, for sites that load pictures only while you scroll, and comes back.
        async function runDown() {
          const x = window.scrollX;
          const y = window.scrollY;
          const step = Math.max(300, window.innerHeight * 0.9);
          const end = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
          if (end <= window.innerHeight * 1.3) return;
          for (let top = 0, n = 0; top < end && n < 40; top += step, n++) {
            window.scrollTo({ left: x, top, behavior: 'instant' });
            await pause(70);
          }
          window.scrollTo({ left: x, top: y, behavior: 'instant' });
        }
        // Waits until every picture has arrived (or failed), or PDF_WAIT has passed.
        function picturesIn() {
          const waiting = Array.from(document.images).filter((img) => !img.complete && img.getAttribute('src'));
          if (!waiting.length) return Promise.resolve();
          return Promise.race([pause(PDF_WAIT), Promise.all(waiting.map((img) => new Promise((r) => {
            img.addEventListener('load', r, { once: true });
            img.addEventListener('error', r, { once: true });
          })))]);
        }

        async function save() {
          if (busy) return;
          busy = true;
          ctx.closeMenu();
          const title = document.title;
          const name = pdfFileName(title, ctx.host, ctx.fmtDate(new Date(), 'iso'));
          const undo = makeUndo();
          const note = ctx.toast('Getting the page ready for the PDF…');
          let done = false;
          const putBack = () => {
            if (done) return;
            done = true;
            undoNow = null;
            undo.run();
            busy = false;
          };
          undoNow = putBack;
          try {
            // Kit's own windows and messages are never part of the PDF; colours are kept if the option says so.
            const css = ctx.css('@media print{kit-ui{display:none!important}}' + (ctx.opt('colors') ? '\n@media print{*,*::before,*::after{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}}' : ''));
            undo.add(() => css.remove());
            const els = pageElements();
            const opened = stretch(undo, els);
            if (ctx.opt('floating')) floating(undo, els, opened);
            wakePictures();
            await runDown();
            await picturesIn();
            if (done) return; // the tool was switched off meanwhile
            note.close();
            await pause(60); // the message has gone before the page is printed
            // The browser names the PDF after the page's title: it is changed for as long as the box is open.
            document.title = name;
            undo.add(() => {
              if (document.title === name) document.title = title;
            });
            const after = (e) => {
              if (!e.isTrusted) return; // only the browser itself says the box has closed
              setTimeout(putBack, 0);
            };
            window.addEventListener('afterprint', after);
            undo.add(() => window.removeEventListener('afterprint', after));
            ctx.data.update((list) => {
              const out = pdfList(list).filter((e) => !(e.url === location.href && Date.now() - e.at < 60000)); // pressed twice in a row: one entry
              out.unshift({ title: (title || ctx.host || location.href).replace(/\s+/g, ' ').trim().slice(0, 300), url: location.href.slice(0, 2000), at: Date.now(), file: name + '.pdf' });
              return out.slice(0, PDF_LIST_MAX);
            }, []);
            window.print(); // Chrome waits here until the box is closed
            // In case the browser did not say "afterprint": put the page back a moment after the box has closed.
            setTimeout(putBack, 1000);
          } catch (err) {
            note.close();
            putBack();
            ctx.toast('Could not get the page ready for the PDF.');
            console.error('[Kit] save-pdf failed:', err);
          }
        }

        function clear() {
          ctx.data.set([]);
          ctx.refreshMenu();
        }

        pdfLive = { save, clear };
        ctx.onKey('save', () => save());
        ctx.onData(() => ctx.refreshMenu());
        return () => {
          if (undoNow) undoNow();
          pdfLive = null;
        };
      },
    });
