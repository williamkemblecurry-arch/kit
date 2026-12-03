    // Grab all files: lists every document linked on the page (PDFs, slides, spreadsheets and the like) in a small
    // panel, and saves the ones you tick, one after the other. On Canvas, the course site many schools use, it also
    // finds the course's files: Canvas links are turned into their download addresses, and one button asks Canvas
    // itself (with the login you already have, on the same site, never anywhere else) for every file in the course.
    // Whatever Canvas answers is treated as plain text: it is only ever shown, never run.
    // On Outlook on the web, attachments are tiles with buttons, not links: Kit lists the attachments of the open
    // email and saves each one by choosing Download in that attachment's own Outlook menu, as you would by hand.

    // File types that count as documents, and the ones the "pictures, audio and video" option adds.
    const GRAB_DOCS = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv', 'txt', 'rtf', 'md', 'epub', 'zip', 'key', 'pages', 'numbers', 'ipynb'];
    const GRAB_MEDIA = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'mp3', 'm4a', 'wav', 'mp4', 'mov'];
    const GRAB_GAP = 400; // milliseconds between two saves, so the browser is not asked for everything at once
    const GRAB_PAGES = 10; // at most this many pages of one Canvas list are read
    const GRAB_READERS = 4; // Canvas file details read at the same time

    const GRAB_CSS = [
      '.layer>.grab-panel{position:fixed;top:16px;right:16px;width:min(420px,calc(100vw - 24px));max-height:calc(100vh - 32px);display:flex;flex-direction:column;overflow:hidden;animation:rise .18s ease-out}',
      // make room for Kit's menu and the chat while they are where they start (as the citation panel does)
      '.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.grab-panel{right:448px}',
      '.root:has(.asst-win:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.grab-panel{right:412px}',
      '.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])):has(.asst-win:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.grab-panel{right:844px}',
      '@media (max-width:1210px){.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])):has(.asst-win:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.grab-panel{right:448px}}',
      '@media (max-width:820px){.root .layer>.grab-panel.grab-panel{right:12px}}',
      '.grab-head{display:flex;align-items:center;gap:6px;padding:9px 8px 9px 12px;border-bottom:1px solid var(--line)}',
      '.grab-title{flex:1;min-width:0;display:flex;align-items:center;gap:7px;font-weight:700;white-space:nowrap}',
      '.grab-body{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:10px 12px;display:flex;flex-direction:column;gap:9px}',
      '.grab-canvas{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:10px;border:1px solid var(--line)}',
      '.grab-canvas .b{align-self:flex-start}',
      '.grab-status,.grab-mail{font-size:12px;color:var(--mute);line-height:1.45;overflow-wrap:anywhere}',
      '.grab-mail:empty{display:none}',
      '.grab-bar{display:flex;align-items:center;gap:8px;font-size:12.5px}',
      '.grab-bar label{display:flex;align-items:center;gap:6px;cursor:pointer}',
      '.grab-count{margin-left:auto;color:var(--mute);font-variant-numeric:tabular-nums}',
      '.grab-list{display:flex;flex-direction:column;gap:2px}',
      '.grab-row{display:flex;align-items:center;gap:8px;padding:5px 6px;border-radius:8px;cursor:pointer}',
      '.grab-row:hover{background:var(--raise)}',
      '.grab-row input,.grab-bar input{accent-color:var(--acc);margin:0;flex:none}',
      '.grab-what{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}',
      '.grab-name{font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.grab-hint{font-size:11.5px;color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.grab-row .tag{flex:none;text-transform:uppercase}',
      '.grab-empty{font-size:12.5px;color:var(--mute);line-height:1.5;padding:4px 2px}',
      '.grab-foot{display:flex;flex-direction:column;gap:7px;padding:10px 12px;border-top:1px solid var(--line)}',
      '.grab-acts{display:flex;align-items:center;gap:8px}',
      '.grab-acts .b.acc{margin-left:auto}',
      '.grab-acts .b[disabled]{opacity:.45;cursor:default}',
      '.grab-progress{font-size:12.5px;font-variant-numeric:tabular-nums}',
      '.grab-progress:empty,.grab-fails:empty{display:none}',
      '.grab-fails{display:flex;flex-direction:column;gap:2px;font-size:12px;padding:6px 9px;border-radius:8px;background:rgba(0,0,0,.22);max-height:110px;overflow:auto;overflow-wrap:anywhere}',
      '.grab-fails .b{align-self:flex-start;margin-top:4px}',
      '.grab-fail .b{margin:0 0 0 6px;padding:1px 8px;font-size:11.5px}',
    ].join('\n');

    // Tampermonkey's own words for a save it refused, put plainly.
    const GRAB_REASONS = {
      not_enabled: 'saving files is switched off in Tampermonkey',
      not_whitelisted: 'Tampermonkey does not save this kind of file (see its download settings)',
      not_permitted: 'Tampermonkey was not allowed to save it',
      not_supported: 'this browser cannot save it this way',
      not_succeeded: 'the download did not finish',
    };

    // Text from the page or from Canvas, tidied: spaces collapsed, at most n characters.
    const grabTidy = (s, n) => {
      const t = String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
      return t.length > (n || 160) ? t.slice(0, (n || 160) - 1).trimEnd() + '…' : t;
    };
    const grabDecode = (s) => {
      try {
        return decodeURIComponent(s);
      } catch (_) {
        return s;
      }
    };
    // The kind of file an address or a name points at: what follows the last dot of its last part.
    const grabExt = (s) => {
      const last = String(s || '').split('/').pop();
      const m = last.match(/\.([a-z0-9]{1,8})$/i);
      return m ? m[1].toLowerCase() : '';
    };
    // Link text "looks like a name" when it ends in a file type, as in "Week 1 notes.pdf".
    const grabLooksLikeName = (s) => !!s && s.length <= 160 && /\S\.[a-z0-9]{1,8}$/i.test(s) && !/[\\/]/.test(s);
    const grabSize = (n) => {
      if (typeof n !== 'number') return ''; // Canvas did not say
      n = Number(n);
      if (!isFinite(n) || n < 0) return '';
      if (n < 1024) return n + ' bytes';
      if (n < 1048576) return Math.round(n / 1024) + ' KB';
      return (n / 1048576).toFixed(1) + ' MB';
    };
    // The name a file is saved under: no characters a computer refuses in file names, and with its type at the end.
    function grabFileName(item) {
      let n = String(item.name || '')
        .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
        .replace(/^[.\s]+|[.\s]+$/g, '')
        .slice(0, 150);
      if (!n) n = 'file';
      if (item.ext && n.toLowerCase().slice(-item.ext.length - 1) !== '.' + item.ext) n += '.' + item.ext;
      return n;
    }
    const grabSameSite = (u) => {
      try {
        return new URL(u, location.href).origin === location.origin;
      } catch (_) {
        return false;
      }
    };

    // Is this Canvas? On an instructure.com address always; on a school's own address only when the page has
    // Canvas's #application element and one of its marks, on a course's page. `course` is the course number or ''.
    function grabCanvas() {
      const m = location.pathname.match(/^\/courses\/(\d+)(?:\/|$)/);
      const course = m ? m[1] : '';
      const own = /(^|\.)instructure\.com$/i.test(location.hostname);
      let marked = false;
      try {
        marked = !!document.getElementById('application') && !!document.querySelector('link[href*="instructure"], meta[name="csrf-token"]');
      } catch (_) {}
      const on = own || (marked && !!course);
      return { on, course: on ? course : '' };
    }


    /* ---- Outlook on the web ---- */

    const GRAB_OUTLOOK = /(^|\.)(outlook\.cloud\.microsoft|outlook\.office\.com|outlook\.office365\.com|outlook\.live\.com)$/i;
    const GRAB_MORE = /^more (actions|options)\b/i; // the button beside an attachment that opens its menu
    const GRAB_DOWN = /^download\b(?!\s+all)/i; // that menu's Download, not "Download all"
    const GRAB_ALL = /^download all\b/i;
    // "Show all 4 attachments": Outlook shows only the first few tiles until this is pressed.
    const GRAB_SHOW = /^(show|see|view) all\b.*\battachments?\b/i;
    // Attachments that count as pictures, audio or video (listed only with that option), besides GRAB_MEDIA.
    const GRAB_MAIL_MEDIA = GRAB_MEDIA.concat(['heic', 'heif', 'tif', 'tiff', 'bmp', 'avif', 'avi', 'webm', 'm4v', 'wmv', 'ogg', 'aac', 'flac', 'wma']);
    // What a button or menu entry says: its label for screen readers, its tip, or its text.
    const grabLabel = (el) => grabTidy(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent, 200);
    // A file name at the start of a piece of text: "Q3 report.pdf" in "Q3 report.pdf, 245 KB". The type must hold a
    // letter (so "1.5 MB" is not a name), and the name no character a file name cannot have.
    function grabNameIn(s) {
      const m = grabTidy(s, 400).match(/^(.{1,150}?\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,8})(?=$|[\s,;·(])/i);
      return m && !/[\\/:*?"<>|]/.test(m[1]) ? m[1] : '';
    }
    // The name shown on an attachment tile: a tip first (Outlook puts the whole name there), then the label, then
    // the smallest pieces of text on the tile.
    function grabTileName(el) {
      const tries = [el.getAttribute('title')];
      for (const t of el.querySelectorAll('[title]')) tries.push(t.getAttribute('title'));
      tries.push(el.getAttribute('aria-label'));
      let n = 0;
      for (const t of el.querySelectorAll('*')) {
        if (t.childElementCount || n++ > 40) continue;
        tries.push(t.textContent);
      }
      for (const t of tries) {
        const name = t ? grabNameIn(t) : '';
        if (name) return name;
      }
      return '';
    }
    const grabButtons = (el) => Array.from(el.querySelectorAll('button,[role="button"]'));
    // The part of Outlook that shows the open email (not the list of emails beside it).
    function grabReadingPane() {
      return (
        document.querySelector('#ReadingPaneContainerId, [data-app-section="ReadingPane"], [aria-label="Reading Pane" i]') ||
        document.querySelector('[role="main"]') ||
        document.body
      );
    }
    // Is this tile small and about one file? Not the email's own header, which also has a "More actions" button.
    function grabIsTile(el, own) {
      if ((el.textContent || '').length > 250) return false;
      return !grabButtons(el).some((b) => (b !== own && GRAB_MORE.test(grabLabel(b))) || /^(reply|forward)/i.test(grabLabel(b)));
    }
    // Every attachment tile of the open email: { el, name, size }.
    function grabOutlookTiles() {
      const pane = grabReadingPane();
      if (!pane) return [];
      const tiles = [];
      const taken = (el) => tiles.some((x) => x.el === el || x.el.contains(el) || el.contains(x.el));
      // Each "More actions" button, and the smallest box around it that names a file.
      for (const b of grabButtons(pane)) {
        if (!GRAB_MORE.test(grabLabel(b))) continue;
        let el = b.parentElement;
        for (let i = 0; el && el !== pane && i < 6; i++, el = el.parentElement) {
          if (!grabIsTile(el, b)) break;
          const name = grabTileName(el);
          if (name) {
            if (!taken(el)) tiles.push({ el, name });
            break;
          }
        }
      }
      // Tiles whose button only appears on hover: the entries of a list labelled as attachments.
      for (const box of pane.querySelectorAll('[aria-label*="attachment" i]')) {
        for (const el of box.querySelectorAll('[role="option"], [role="listitem"]')) {
          const name = grabIsTile(el, null) ? grabTileName(el) : '';
          if (name && !taken(el)) tiles.push({ el, name });
        }
      }
      for (const x of tiles) {
        // The size, from the label or one of the tile's pieces of text ("245 KB").
        const bits = [x.el.getAttribute('aria-label') || ''];
        for (const t of x.el.querySelectorAll('*')) if (!t.childElementCount) bits.push(t.textContent);
        const m = bits.join(' · ').match(/\b\d+(?:[.,]\d+)?\s?(?:bytes|KB|MB|GB)\b/i);
        x.size = m ? m[0] : '';
      }
      return tiles;
    }
    // Press one of Outlook's own buttons: the pointer comes over it, then a click, as a person's click would.
    function grabPress(el) {
      const o = { bubbles: true, cancelable: true, composed: true };
      el.dispatchEvent(new (typeof PointerEvent === 'function' ? PointerEvent : MouseEvent)('pointerover', o));
      el.dispatchEvent(new MouseEvent('mouseover', o));
      el.click();
    }
    const grabSeen = (el) => !!el && el.isConnected && el.getClientRects().length > 0;

    let live = null; // the running tool's handles, for the menu's button

    function run(ctx) {
      const { h, icon, I } = ctx.ui;
      const ui = { panel: null };
      let items = []; // { key, url, name, ext, hint, from: 'page' | 'course' | 'outlook', checked, tile }
      let canvas = { on: false, course: '' };
      const outlook = GRAB_OUTLOOK.test(location.hostname);
      // On Outlook: how many attachments were left out as pictures, audio or video; what to say in the Outlook box.
      const mail = { hidden: 0, note: '', expanding: false };
      let saving = null; // { stop } while files are being saved
      let loading = null; // an AbortController while Canvas is being asked
      let alive = true;
      let escOff = null;
      const shown = () => !!ui.panel && !ui.panel.hidden;
      const pause = (ms) => new Promise((resolve) => ctx.after(ms, resolve));

      // Every document link on the page, one row per address.
      function scan() {
        const media = !!ctx.opt('media');
        const out = [];
        const seen = new Set();
        // On Outlook: the attachments of the open email come first. Kit keeps the tile itself, to find its menu later.
        if (outlook) {
          mail.hidden = 0;
          for (const tile of grabOutlookTiles()) {
            if (!media && GRAB_MAIL_MEDIA.includes(grabExt(tile.name))) {
              mail.hidden++; // a picture, song or video: counted, and listed only with the option
              continue;
            }
            let key = 'outlook:' + tile.name;
            for (let n = 2; seen.has(key); n++) key = 'outlook:' + tile.name + ':' + n;
            seen.add(key);
            out.push({ key, url: '', name: tile.name, ext: grabExt(tile.name), hint: (tile.size ? tile.size + ' · ' : '') + 'attachment of the open email', from: 'outlook', tile: tile.el });
          }
        }
        for (const a of document.querySelectorAll('a[href]')) {
          let u;
          try {
            u = new URL(a.href, location.href);
          } catch (_) {
            continue;
          }
          if (!/^https?:$/.test(u.protocol)) continue;
          const text = grabTidy(a.textContent);
          const given = grabTidy(a.getAttribute('download'));
          // A Canvas file link: saved from its download address.
          if (canvas.on && u.origin === location.origin) {
            const m = u.pathname.match(/^\/courses\/(\d+)\/files\/(\d+)(?:\/download)?\/?$/);
            if (m) {
              const key = 'canvas:' + m[2];
              if (seen.has(key)) continue;
              seen.add(key);
              const name = given || text || grabTidy(a.getAttribute('title')) || 'Canvas file ' + m[2];
              out.push({ key, url: location.origin + '/courses/' + m[1] + '/files/' + m[2] + '/download?download_frd=1', name, ext: grabExt(name), hint: name === text ? 'Canvas file' : text, from: 'page' });
              continue;
            }
          }
          const ext = grabExt(u.pathname);
          if (!GRAB_DOCS.includes(ext) && !(media && GRAB_MEDIA.includes(ext))) continue;
          u.hash = '';
          const key = u.href;
          if (seen.has(key)) continue;
          seen.add(key);
          const name = given || (grabLooksLikeName(text) ? text : grabTidy(grabDecode(u.pathname.split('/').pop()))) || 'file.' + ext;
          out.push({ key, url: u.href, name, ext, hint: text && text !== name ? text : '', from: 'page' });
        }
        return out;
      }

      // Read the page again. Ticks are kept for rows that were there before; new rows start ticked.
      // Files Canvas listed for the course stay listed.
      function refresh() {
        canvas = grabCanvas();
        const before = new Map(items.map((x) => [x.key, x]));
        const found = scan();
        const keys = new Set(found.map((x) => x.key));
        for (const x of found) x.checked = before.has(x.key) ? before.get(x.key).checked : true;
        items = found.concat(items.filter((x) => x.from === 'course' && !keys.has(x.key)));
      }

      // Outlook: read the open email again. If Outlook shows only some attachments with a "Show all 4 attachments"
      // button, Kit presses it first (only on your click or key press, which opened the list) and waits, at most
      // 3 seconds, for the other tiles to appear.
      async function lookAgain() {
        if (!outlook || mail.expanding) return;
        const show = grabButtons(grabReadingPane()).find((b) => grabSeen(b) && GRAB_SHOW.test(grabLabel(b)));
        mail.note = '';
        if (show) {
          const said = grabLabel(show);
          const want = Number((said.match(/\d+/) || [])[0]) || 0;
          const had = grabOutlookTiles().length;
          mail.expanding = true;
          draw();
          grabPress(show);
          await waitFor(() => {
            const n = grabOutlookTiles().length;
            return want ? n >= want : n > had && !show.isConnected;
          }, 3000);
          mail.expanding = false;
          if (!alive) return;
          const got = grabOutlookTiles().length;
          mail.note = want && got < want ? 'Outlook says this email has ' + want + ' attachments, but Kit found only ' + got + '. Outlook\'s Download all saves every one.' : 'Kit pressed Outlook\'s "' + said + '" to list every attachment.';
        }
        refresh();
        draw();
      }

      /* ---- Canvas's own data feed ---- */

      // One answer from Canvas, as data. Same site only, with the login the browser already has. Never throws:
      // gives { ok, status, data, next } or { ok: false, status, error }.
      async function getJson(address) {
        if (!grabSameSite(address)) return { ok: false, status: 0, error: 'not on this site' };
        try {
          const r = await fetch(new URL(address, location.href).href, {
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
            signal: loading ? loading.signal : undefined,
          });
          if (!r.ok) return { ok: false, status: r.status, error: 'error ' + r.status };
          // Canvas puts "while(1);" in front of some answers (so another site cannot read them as a script).
          const text = (await r.text()).replace(/^\s*while\s*\(\s*1\s*\)\s*;/, '');
          const data = JSON.parse(text);
          const link = r.headers.get('Link') || '';
          const m = link.match(/<([^>]+)>\s*;\s*rel="?next"?/i);
          return { ok: true, status: r.status, data, next: m && grabSameSite(m[1]) ? m[1] : '' };
        } catch (err) {
          return { ok: false, status: 0, error: err && err.name === 'AbortError' ? 'stopped' : 'no answer that Kit could read' };
        }
      }
      // A list Canvas hands out a page at a time: follows "next" for at most GRAB_PAGES pages.
      async function getList(address) {
        const list = [];
        let next = address;
        for (let n = 0; n < GRAB_PAGES && next; n++) {
          const r = await getJson(next);
          if (!r.ok) return n ? { ok: true, list, partial: true } : { ok: false, list, status: r.status, error: r.error };
          if (Array.isArray(r.data)) list.push(...r.data);
          next = r.next;
        }
        return { ok: true, list, partial: !!next };
      }
      const say = (text) => {
        if (ui.status) ui.status.textContent = text;
      };

      async function loadCourse() {
        if (loading || !canvas.course) return;
        const course = canvas.course;
        loading = new AbortController();
        draw();
        say('Asking Canvas for the course modules…');
        try {
          const found = [];
          let note = '';
          const mods = await getList('/api/v1/courses/' + course + '/modules?include[]=items&per_page=50');
          if (!alive) return;
          if (!mods.ok) {
            say(mods.status === 401 ? 'Canvas says you are not signed in. Sign in again, then try once more.' : 'Canvas did not hand over the course modules (' + mods.error + ').');
            return;
          }
          let partial = mods.partial;
          const files = [];
          for (const mod of mods.list) {
            if (!mod || typeof mod !== 'object') continue;
            let list = Array.isArray(mod.items) ? mod.items : null;
            // A module with many items leaves them out and says where to find them.
            if (!list && typeof mod.items_url === 'string' && grabSameSite(mod.items_url)) {
              const more = await getList(mod.items_url);
              if (!alive) return;
              list = more.list;
              partial = partial || more.partial;
            }
            for (const it of list || []) if (it && typeof it === 'object' && it.type === 'File') files.push(it);
          }
          if (files.length) {
            say('Reading the details of ' + files.length + ' files…');
            let at = 0;
            const reader = async () => {
              while (at < files.length && alive) {
                const it = files[at++];
                const id = String(it.content_id || '').replace(/\D/g, '');
                let info = null;
                // The item's own address, on this site only, inside Canvas's data feed.
                if (typeof it.url === 'string' && grabSameSite(it.url) && /^\/api\/v1\//.test(new URL(it.url, location.href).pathname)) {
                  const r = await getJson(it.url);
                  if (r.ok && r.data && typeof r.data === 'object') info = r.data;
                }
                const fileId = String((info && info.id) || id).replace(/\D/g, '');
                if (!fileId) continue;
                found.push(courseItem(course, fileId, info && info.display_name, info && info.url, info && info.size, it.title));
              }
            };
            await Promise.all(Array.from({ length: GRAB_READERS }, reader));
          } else {
            // Nothing in the modules: try the course's file list, which Canvas often keeps closed to students.
            const all = await getList('/api/v1/courses/' + course + '/files?per_page=100');
            if (!alive) return;
            if (all.ok) {
              partial = partial || all.partial;
              for (const f of all.list) {
                const fileId = f && typeof f === 'object' ? String(f.id || '').replace(/\D/g, '') : '';
                if (fileId) found.push(courseItem(course, fileId, f.display_name, f.url, f.size, ''));
              }
            } else if (all.status === 401 || all.status === 403) note = 'The course modules list no files, and this course\'s file list is closed to students.';
            else note = 'The course modules list no files, and Canvas did not hand over the course\'s file list.';
          }
          if (!alive) return;
          // Add what is new; a file already listed from a link on the page is not listed twice.
          const have = new Set(items.map((x) => x.key));
          let added = 0;
          for (const x of found) {
            if (have.has(x.key)) continue;
            have.add(x.key);
            x.checked = true;
            items.push(x);
            added++;
          }
          let text = note || (found.length ? 'Found ' + found.length + (found.length === 1 ? ' file' : ' files') + ' in this course, ' + (added === found.length ? 'all' : added) + ' of them new to the list.' : 'No files found in this course.');
          if (partial) text += ' Canvas had more pages than Kit reads, so some may be missing.';
          say(text);
        } catch (_) {
          if (alive) say('Something went wrong while reading the course. Nothing was saved.');
        } finally {
          loading = null;
          if (alive) draw();
        }
      }
      // One file Canvas told us about. Its name and size are only shown; it is saved from its download address on
      // this site (Canvas's own one if it gave one here, else the standard one).
      function courseItem(course, fileId, name, address, size, title) {
        const n = grabTidy(typeof name === 'string' && name ? name : title) || 'Canvas file ' + fileId;
        const url = typeof address === 'string' && address && grabSameSite(address) ? new URL(address, location.href).href : location.origin + '/courses/' + course + '/files/' + fileId + '/download?download_frd=1';
        const sz = grabSize(size);
        return { key: 'canvas:' + fileId, url, name: n, ext: grabExt(n), hint: (sz ? sz + ' · ' : '') + 'from the course modules', from: 'course' };
      }

      /* ---- saving ---- */

      // Wait (up to ms) for fn to give something.
      async function waitFor(fn, ms) {
        for (let t = 0; t <= ms && alive; t += 100) {
          const v = fn();
          if (v) return v;
          await pause(100);
        }
        return null;
      }
      // Save one Outlook attachment through its own menu: "More actions", then "Download". The browser then saves
      // what Outlook hands it. Gives { ok } or { ok: false, why } in plain words.
      async function saveAttachment(item) {
        let tile = item.tile;
        if (!tile || !tile.isConnected) {
          const again = grabOutlookTiles().find((x) => x.name === item.name);
          tile = again ? (item.tile = again.el) : null;
        }
        if (!tile) return { ok: false, why: 'it is no longer on the page (was another email opened?)' };
        const own = () => grabButtons(tile).find((b) => GRAB_DOWN.test(grabLabel(b)));
        if (own()) {
          grabPress(own());
          return { ok: true };
        }
        const findMore = () => grabButtons(tile).find((b) => GRAB_MORE.test(grabLabel(b)));
        let more = findMore();
        if (!more) {
          grabPress(tile); // some buttons only appear while the pointer is over the tile
          more = await waitFor(findMore, 600);
        }
        if (!more) return { ok: false, why: 'Outlook shows no menu for this attachment' };
        grabPress(more);
        const menuItem = () =>
          Array.from(document.querySelectorAll('[role="menuitem"]')).find((m) => grabSeen(m) && GRAB_DOWN.test(grabLabel(m)));
        const down = await waitFor(menuItem, 2500);
        if (down) {
          grabPress(down);
          return { ok: true };
        }
        // The menu has no Download: close it again, as Esc would.
        const at = document.activeElement || document.body;
        at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
        return { ok: false, why: 'its Outlook menu has no Download (it may be a shared cloud file, or a type Outlook blocks)' };
      }

      // Open an attachment in Outlook (its preview), by pressing its tile as you would. Only on a real click.
      function openAttachment(item) {
        let tile = item.tile && item.tile.isConnected ? item.tile : null;
        if (!tile) {
          const again = grabOutlookTiles().find((x) => x.name === item.name);
          tile = again ? (item.tile = again.el) : null;
        }
        if (!tile) return ctx.toast('Kit cannot find ' + item.name + ' in Outlook any more. Open the email again.');
        // The tile's name, else the tile itself: pressing the "More actions" button would only open its menu.
        const target = Array.from(tile.querySelectorAll('[title]')).find((t) => grabNameIn(t.getAttribute('title')) === item.name && !t.closest('button')) || tile;
        grabPress(target);
      }

      async function save() {
        const list = items.filter((x) => x.checked);
        if (saving || !list.length) return;
        const job = (saving = { stop: false });
        const failed = [];
        let done = 0;
        let tried = 0;
        ui.fails.replaceChildren();
        draw();
        for (let i = 0; i < list.length; i++) {
          if (job.stop || !alive) break;
          ui.progress.textContent = 'Saving ' + (i + 1) + ' of ' + list.length + '…';
          if (list[i].from === 'outlook') {
            const r = await saveAttachment(list[i]);
            if (!alive) return;
            tried++;
            if (r.ok) done++;
            else failed.push({ item: list[i], why: r.why });
            if (i < list.length - 1 && !job.stop) await pause(GRAB_GAP);
            continue;
          }
          const r = await ctx.download(list[i].url, grabFileName(list[i]));
          if (!alive) return;
          tried++;
          if (r && r.ok) done++;
          else failed.push({ item: list[i], why: GRAB_REASONS[r && r.error] || grabTidy(r && r.error, 120) || 'failed' });
          if (i < list.length - 1 && !job.stop) await pause(GRAB_GAP);
        }
        if (!alive) return;
        saving = null;
        const files = (n) => n + (n === 1 ? ' file' : ' files');
        ui.progress.textContent = (job.stop ? 'Stopped. ' : '') + 'Saved ' + done + ' of ' + files(list.length) + (failed.length ? ', ' + failed.length + ' failed.' : '.') + (job.stop && tried < list.length ? ' ' + (list.length - tried) + ' not tried.' : '');
        if (failed.length) {
          const links = failed.filter((f) => f.item.url);
          // Outlook's own "Download all" saves every attachment of the email in one zip file.
          const all = failed.length > links.length ? grabButtons(grabReadingPane()).find((b) => GRAB_ALL.test(grabLabel(b))) : null;
          const parts = [
            ...failed.map((f) =>
              h(
                'div',
                { class: 'grab-fail' },
                h('b', { text: f.item.name }),
                ': ' + f.why,
                // An attachment Kit could not save can still be opened in Outlook, where it can be looked at or saved.
                f.item.from === 'outlook'
                  ? h('button', { class: 'b grab-view', type: 'button', text: 'Open it in Outlook', onclick: () => openAttachment(f.item) })
                  : null
              )
            ),
            links.length
              ? h('button', {
                  class: 'b grab-open',
                  type: 'button',
                  text: 'Open the ones that failed in tabs',
                  onclick: () => links.forEach((f) => ctx.openTab(f.item.url)),
                })
              : null,
            all
              ? h('button', {
                  class: 'b grab-zip',
                  type: 'button',
                  text: 'Use Outlook\'s Download all instead (one zip file)',
                  onclick: () => (all.isConnected ? grabPress(all) : ctx.toast('Outlook\'s Download all button is gone. Open the email again.')),
                })
              : null,
          ];
          ui.fails.append(...parts.filter(Boolean));
        } else if (list.some((x) => x.from === 'outlook')) {
          ui.fails.append(h('div', { class: 'mute', text: 'Outlook was asked for each attachment; your browser saves them where it saves downloads.' }));
        }
        draw();
      }
      function stopSaving() {
        if (saving) saving.stop = true;
        ui.progress.textContent = 'Stopping after this file…';
        draw();
      }

      /* ---- the panel ---- */

      function build() {
        if (ui.panel) return;
        ctx.ui.css(GRAB_CSS);
        ui.count = h('span', { class: 'tag' });
        const head = h(
          'div',
          { class: 'grab-head', title: 'Drag to move. Double-click to put it back.' },
          h('span', { class: 'grab-title' }, icon(I.file), 'Files on this page', ui.count),
          h('button', { class: 'ib', type: 'button', title: 'Close', onclick: close }, icon(I.x))
        );
        ui.status = h('div', { class: 'grab-status' });
        ui.load = h('button', { class: 'b grab-load', type: 'button', text: 'Load every file in this course', onclick: loadCourse });
        ui.canvas = h('div', { class: 'grab-canvas', hidden: true }, h('div', { class: 'note', text: 'This is a Canvas course. Kit can ask Canvas for every file in it, with the login you already have.' }), ui.load, ui.status);
        ui.outlook = h(
          'div',
          { class: 'grab-canvas grab-outlook', hidden: true },
          h('div', { class: 'note', text: 'This is Outlook. The attachments of the open email are listed first; Kit saves each one with Download in its Outlook menu.' }),
          h('button', { class: 'b grab-again', type: 'button', text: 'Look again (after opening another email)', onclick: lookAgain }),
          (ui.mail = h('div', { class: 'grab-mail' }))
        );
        ui.all = h('input', { type: 'checkbox', class: 'grab-all', onchange: () => tickAll(ui.all.checked) });
        ui.ticked = h('span', { class: 'grab-count' });
        ui.media = h('input', { type: 'checkbox', class: 'grab-media', onchange: () => setMedia(ui.media.checked) });
        ui.list = h('div', { class: 'grab-list' });
        ui.save = h('button', { class: 'b acc grab-save', type: 'button', onclick: save }, icon(I.save, 14), h('span'));
        ui.stop = h('button', { class: 'b bad grab-stop', type: 'button', text: 'Stop', hidden: true, onclick: stopSaving });
        ui.progress = h('div', { class: 'grab-progress' });
        ui.fails = h('div', { class: 'grab-fails' });
        ui.panel = h(
          'div',
          { class: 'grab-panel card', hidden: true },
          head,
          h(
            'div',
            { class: 'grab-body' },
            ui.canvas,
            ui.outlook,
            h('div', { class: 'grab-bar' }, h('label', {}, ui.all, 'Select all'), ui.ticked),
            ui.list
          ),
          h(
            'div',
            { class: 'grab-foot' },
            h('div', { class: 'grab-acts' }, h('label', { class: 'grab-bar' }, ui.media, 'Include pictures, audio and video'), ui.stop, ui.save),
            ui.progress,
            ui.fails
          )
        );
        ctx.ui.layer().append(ui.panel);
        // Drag the title bar to move the panel, drag an edge to resize it; Kit remembers where (see ctx.ui.window).
        ui.win = ctx.ui.window(ui.panel, { handle: head, min: { w: 320, h: 220 } });
      }

      function row(x) {
        const box = h('input', {
          type: 'checkbox',
          checked: !!x.checked,
          onchange: () => {
            x.checked = box.checked;
            drawCounts();
          },
        });
        return h(
          'label',
          { class: 'grab-row', 'data-key': x.key, title: x.url || 'Attachment of the open email' },
          box,
          h('span', { class: 'grab-what' }, h('span', { class: 'grab-name', text: x.name }), x.hint ? h('span', { class: 'grab-hint', text: x.hint }) : null),
          h('span', { class: 'tag', text: x.ext || 'file' })
        );
      }
      function drawCounts() {
        const n = items.filter((x) => x.checked).length;
        ui.count.textContent = String(items.length);
        ui.ticked.textContent = n + ' of ' + items.length + ' ticked';
        ui.all.checked = !!items.length && n === items.length;
        ui.all.indeterminate = n > 0 && n < items.length;
        ui.all.disabled = !items.length;
        ui.save.lastChild.textContent = 'Save ' + n + (n === 1 ? ' file' : ' files');
        ui.save.disabled = !n || !!saving;
      }
      function draw() {
        if (!ui.panel) return;
        ui.canvas.hidden = !canvas.course;
        ui.outlook.hidden = !outlook;
        if (outlook) {
          const kinds = mail.hidden === 1 ? '1 picture, audio or video attachment is' : mail.hidden + ' picture, audio or video attachments are';
          ui.mail.textContent = mail.expanding
            ? 'Showing all the attachments…'
            : [mail.note, mail.hidden ? kinds + ' left out. Tick "Include pictures, audio and video" below to list them.' : ''].filter(Boolean).join(' ');
        }
        ui.load.disabled = !!loading;
        ui.load.textContent = loading ? 'Loading the course files…' : 'Load every file in this course';
        ui.media.checked = !!ctx.opt('media');
        ui.list.replaceChildren(
          ...(items.length
            ? items.map(row)
            : [h('div', { class: 'grab-empty', text: outlook ? (mail.hidden ? 'Nothing else to list: the open email\'s attachments are pictures, audio or video, left out unless you include them below.' : 'No attachments in the open email, and no document links. Open an email with attachments, then press Look again.' + (ctx.opt('media') ? '' : ' Pictures, audio and video are left out unless you include them below.')) : 'No document links on this page.' + (ctx.opt('media') ? '' : ' Pictures, audio and video are left out unless you include them below.') })])
        );
        ui.save.hidden = !!saving;
        ui.stop.hidden = !saving;
        drawCounts();
      }
      function tickAll(on) {
        for (const x of items) x.checked = on;
        draw();
      }
      function setMedia(on) {
        ctx.setOpt('media', !!on);
        refresh();
        draw();
      }

      function open() {
        build();
        refresh();
        ui.panel.hidden = false;
        ui.win.apply();
        draw();
        if (!escOff) escOff = ctx.onEsc(close);
        ctx.refreshMenu();
        if (outlook) lookAgain();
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
      return {
        shown,
        toggle,
        stop() {
          alive = false;
          if (saving) saving.stop = true;
          if (loading) loading.abort();
          close();
          if (ui.panel) ui.panel.remove();
        },
      };
    }

    Kit.tool({
      id: 'grab-files',
      name: 'Grab all files',
      blurb: 'Lists every document linked on the page and saves the ones you tick. On Canvas it can find every file in a course, and on Outlook the attachments of the open email.',
      help: 'Press its shortcut, or use "Find files on this page" here, to open a list of every document the page links to (PDFs, Word, slides, spreadsheets and similar), each with a tick box, its name and its type. Untick what you do not want and press Save; the files are saved one after the other, with a progress line and a Stop button, and any that could not be saved are listed with the reason and a button to open them in tabs instead. Pictures, audio and video are left out unless you include them with the option or the tick box at the bottom of the list. On a Canvas course page the list also has Canvas\'s file links, saved from their download address, and a button "Load every file in this course", which asks Canvas for the files in the course modules using the login you already have; Kit only asks the Canvas site you are on, and nothing is sent anywhere else. On Outlook on the web the list starts with the attachments of the email that is open (name, type and size); Kit saves each ticked one by choosing Download in that attachment\'s own Outlook menu, and says plainly when one cannot be saved that way, with a button to open it in Outlook instead and Outlook\'s Download all (one zip file). If Outlook shows only some attachments, Kit presses its "Show all" first. Pictures, audio and video attachments are listed only with the option above. After opening another email, press Look again.',
      keys: [{ id: 'open', label: 'Open or close the file list', combo: { code: 'KeyG', alt: true, shift: true } }],
      options: [{ id: 'media', label: 'Include pictures, audio and video', type: 'toggle', default: false }],
      actions: [
        {
          id: 'open',
          label: 'Find files on this page',
          run: () => (live ? live.toggle() : undefined),
          on: () => !!live && live.shown(),
          text: () => (live && live.shown() ? 'Close the file list' : 'Find files on this page'),
        },
      ],
      start(ctx) {
        if (!ctx.isTop) return;
        live = run(ctx);
        return () => {
          const was = live;
          live = null;
          was.stop();
        };
      },
    });
