    // Highlighter: select text on any page and paint it in one of four colours, with an optional note. The highlights
    // are saved per page and painted again on every visit.
    //
    // How it works, in plain words: the page itself is never changed. Kit hands the browser a list of "ranges" (from
    // this letter to that letter) and a colour for each list, through the browser's CSS Custom Highlight feature, and
    // the browser paints them. Wrapping the text in elements of our own would break pages built with React and the
    // like, so that is never done. What is saved is the highlighted text itself plus 32 letters before and after it,
    // so that it can be found again on the next visit even when the page is rebuilt from scratch.

    const HL_COLORS = [['yellow', 'Yellow'], ['green', 'Green'], ['blue', 'Blue'], ['pink', 'Pink']];
    const HL_PAINT = { yellow: 'rgba(255, 214, 10, 0.5)', green: 'rgba(80, 210, 110, 0.45)', blue: 'rgba(90, 170, 255, 0.45)', pink: 'rgba(255, 120, 185, 0.45)' };
    const HL_MAX = 2000; // highlights kept overall
    const HL_TEXT_MAX = 2000; // letters in one highlight
    const HL_SIDE = 32; // letters kept before and after a highlight, to tell it apart from the same words elsewhere
    const HL_GIVE_UP = 15000; // stop looking for missing highlights after this long without finding one
    const HL_NOT_TEXT = 'script,style,noscript,template,textarea,select,option';

    const HL_CSS = `
      .hl-bubble, .hl-pop { position: fixed; z-index: 3; pointer-events: auto; }
      .hl-bubble { display: flex; align-items: center; gap: 6px; padding: 5px 7px; border-radius: 10px; }
      .hl-bubble .b { padding: 3px 9px; }
      .hl-dot { width: 18px; height: 18px; border-radius: 50%; border: 2px solid transparent; padding: 0; cursor: pointer; }
      .hl-dot.on, .hl-dot:hover, .hl-dot:focus-visible { border-color: var(--fg); }
      .hl-dot[data-color="yellow"], .hl-swatch[data-color="yellow"] { background: #ffd60a; }
      .hl-dot[data-color="green"], .hl-swatch[data-color="green"] { background: #50d26e; }
      .hl-dot[data-color="blue"], .hl-swatch[data-color="blue"] { background: #5aaaff; }
      .hl-dot[data-color="pink"], .hl-swatch[data-color="pink"] { background: #ff78b9; }
      .hl-pop { width: 280px; padding: 10px; display: flex; flex-direction: column; gap: 8px; border-radius: 12px; }
      .hl-pop-head { display: flex; align-items: center; gap: 8px; }
      .hl-pop-head .grow { flex: 1; }
      .hl-quote { font-size: 12px; max-height: 3.9em; overflow: hidden; color: var(--mute); }
      .hl-pop textarea { width: 100%; min-height: 54px; resize: vertical; box-sizing: border-box; }
      .hl-pop .acts { display: flex; flex-wrap: wrap; gap: 6px; }
      .hl-list { display: flex; flex-direction: column; gap: 4px; margin: 4px 0; }
      .hl-item { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; text-align: left; width: 100%; padding: 5px 7px;
        border-radius: 8px; border: 1px solid var(--line); background: var(--raise); color: var(--fg); cursor: pointer; font: inherit; }
      .hl-item:hover { background: var(--raise2); }
      .hl-swatch { width: 9px; height: 9px; border-radius: 50%; flex: none; }
      .hl-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .hl-note { width: 100%; font-size: 12px; color: var(--mute); overflow-wrap: anywhere; }
    `;

    const hlShort = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
    const hlIsSpace = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f' || c === ' ';
    const hlField = (el) => !!el && el.nodeType === 1 && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);

    // The page's text as one long string, with every run of spaces and line breaks squeezed into one space (pages
    // do not always keep the same spacing from one visit to the next). For each letter it notes which text node and
    // which place in that node it came from, so a stretch of the string can be turned back into a range on the page,
    // also when it runs across several elements (a word in bold in the middle, say).
    function hlIndex() {
      const nodes = [];
      const starts = [];
      const nodeOf = [];
      const offOf = [];
      const parts = [];
      let len = 0;
      let space = true; // spaces at the very start are dropped
      if (document.body) {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
          acceptNode: (n) => (n.parentElement && n.parentElement.closest(HL_NOT_TEXT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
        });
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const d = n.data;
          const idx = nodes.length;
          nodes.push(n);
          starts.push(len);
          let piece = '';
          for (let i = 0; i < d.length; i++) {
            if (hlIsSpace(d[i])) {
              if (space) continue;
              piece += ' ';
              space = true;
            } else {
              piece += d[i];
              space = false;
            }
            nodeOf.push(idx);
            offOf.push(i);
          }
          parts.push(piece);
          len += piece.length;
        }
      }
      starts.push(len);
      return { text: parts.join(''), nodes, starts, nodeOf, offOf, nodeIndex: new Map(nodes.map((n, i) => [n, i])) };
    }

    // Where a point on the page (a node and a place in it, as a range's start or end) falls in the long string.
    function hlPlace(ix, node, offset) {
      const i = ix.nodeIndex.get(node);
      if (i !== undefined) {
        for (let k = ix.starts[i]; k < ix.starts[i + 1]; k++) if (ix.offOf[k] >= offset) return k;
        return ix.starts[i + 1];
      }
      // A point between elements: the first text that comes after it.
      const r = document.createRange();
      try {
        r.setStart(node, offset);
      } catch (_) {
        return -1;
      }
      let lo = 0;
      let hi = ix.nodes.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        let cmp = 1;
        try {
          cmp = r.comparePoint(ix.nodes[mid], 0);
        } catch (_) {}
        if (cmp < 0) lo = mid + 1;
        else hi = mid;
      }
      return lo < ix.nodes.length ? ix.starts[lo] : ix.text.length;
    }

    // A stretch of the long string, back as a range on the page.
    function hlRange(ix, s, e) {
      const r = document.createRange();
      r.setStart(ix.nodes[ix.nodeOf[s]], ix.offOf[s]);
      r.setEnd(ix.nodes[ix.nodeOf[e - 1]], ix.offOf[e - 1] + 1);
      return r;
    }

    // Finds a saved highlight in the page's text: every place with exactly its text, and of those the one whose
    // surroundings look most like the saved ones.
    function hlLocate(ix, a) {
      if (!a.text) return null;
      const before = a.before || '';
      const after = a.after || '';
      let best = -1;
      let bestScore = -1;
      let tries = 0;
      for (let at = ix.text.indexOf(a.text); at >= 0 && tries < 500; at = ix.text.indexOf(a.text, at + 1), tries++) {
        const pre = ix.text.slice(Math.max(0, at - HL_SIDE), at);
        const post = ix.text.slice(at + a.text.length, at + a.text.length + HL_SIDE);
        let score = 0;
        while (score < pre.length && score < before.length && pre[pre.length - 1 - score] === before[before.length - 1 - score]) score++;
        let more = 0;
        while (more < post.length && more < after.length && post[more] === after[more]) more++;
        score += more;
        if (score > bestScore) {
          best = at;
          bestScore = score;
          if (score === before.length + after.length) break;
        }
      }
      return best < 0 ? null : hlRange(ix, best, best + a.text.length);
    }

    // The page's title and site, as Copy with source names them.
    function hlSite(ctx) {
      const meta = document.querySelector('meta[property="og:site_name"]');
      const v = meta && (meta.getAttribute('content') || '').trim();
      return v || ctx.host;
    }
    function hlTitle(site) {
      const meta = document.querySelector('meta[property="og:title"]');
      const og = meta && (meta.getAttribute('content') || '').replace(/\s+/g, ' ').trim();
      if (og) return og;
      const title = (document.title || '').replace(/\s+/g, ' ').trim();
      const m = title.match(/^(.*\S)\s+[-|–—]\s+([^-|–—]+)$/);
      if (m && m[2].trim().toLowerCase() === String(site).toLowerCase()) return m[1].trim();
      return title;
    }

    // "quote", then the source line in Copy with source's plain format: Title — Site, address (accessed date). The
    // address ends with a part that makes the browser jump to and mark the passage.
    function hlWithSource(ctx, address, quote) {
      const site = hlSite(ctx);
      const title = hlTitle(site) || site;
      const named = title.toLowerCase() === String(site).toLowerCase() ? title : title + ' — ' + site;
      const enc = (s) => encodeURIComponent(s).replace(/[-!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
      let link = address;
      if (/^https?:/.test(address) && quote) {
        const words = quote.split(' ');
        const n = Math.min(5, Math.floor(words.length / 2));
        link += '#:~:text=' + (quote.length <= 300 || n < 1 ? enc(quote) : enc(words.slice(0, n).join(' ')) + ',' + enc(words.slice(-n).join(' ')));
      }
      return '"' + quote + '"\n' + named + ', ' + link + ' (accessed ' + ctx.fmtDate(new Date(), 'long') + ')';
    }

    // Every saved highlight, as Markdown grouped by page: title, address and date, then each highlight as a quote with
    // its note. Works from the saved value alone, so it also works while the tool is off.
    async function hlExport(ctx) {
      const pages = Object.entries((ctx.data.get({ pages: {} }).pages) || {}).filter(([, p]) => p && p.items && p.items.length);
      if (!pages.length) return ctx.toast('There are no highlights to export yet');
      const latest = (p) => Math.max(...p.items.map((it) => it.at || 0));
      pages.sort((a, b) => latest(b[1]) - latest(a[1]));
      let count = 0;
      const out = ['# Highlights', ''];
      for (const [address, p] of pages) {
        out.push('## ' + (p.title || address), address, 'Highlighted ' + ctx.fmtDate(new Date(latest(p)), 'long'), '');
        for (const it of p.items) {
          count++;
          out.push('> ' + it.text, '');
          if (it.note) out.push('Note: ' + it.note.trim().replace(/\n+/g, ' '), '');
        }
      }
      const ok = await ctx.copy(out.join('\n').trim() + '\n');
      ctx.toast(ok ? 'Copied ' + count + (count === 1 ? ' highlight' : ' highlights') + ' from ' + pages.length + (pages.length === 1 ? ' page' : ' pages') + ' as Markdown' : 'Could not copy');
    }

    let hlLive = null;

    function hlRun(ctx) {
      const { h, icon, I } = ctx.ui;
      const api = !!(window.CSS && CSS.highlights && typeof Highlight === 'function');
      const pageKey = () => ctx.cleanUrl(location.href).replace(/#.*$/, '');
      let key = pageKey();
      let items = []; // this page's saved highlights
      const found = new Map(); // highlight id -> its range on the page now
      const ui = { bubble: null, pending: null, pop: null, popId: null, escOff: null };
      let watcher = null;
      let waiting = null;
      let lastWin = Date.now();

      const broken = (r) => !r || r.collapsed || !r.startContainer.isConnected;
      const load = () => {
        const p = ((ctx.data.get({ pages: {} }).pages) || {})[key];
        items = p && Array.isArray(p.items) ? p.items : [];
        for (const id of Array.from(found.keys())) if (!items.some((it) => it.id === id)) found.delete(id);
      };
      const redraw = () => {
        if (ctx.menuOpen()) ctx.refreshMenu();
      };

      // Saves a change to this page's highlights. Keeps at most HL_MAX overall: the pages marked longest ago go first.
      function save(change) {
        let dropped = false;
        const d = ctx.data.update((d) => {
          if (!d.pages || typeof d.pages !== 'object') d.pages = {};
          const p = d.pages[key] || (d.pages[key] = { title: '', items: [] });
          change(p);
          p.title = hlTitle(hlSite(ctx)) || p.title || ctx.host;
          if (!p.items.length) delete d.pages[key];
          const latest = (q) => Math.max(0, ...q.items.map((it) => it.at || 0));
          let total = Object.values(d.pages).reduce((n, q) => n + q.items.length, 0);
          while (total > HL_MAX) {
            const others = Object.keys(d.pages).filter((k) => k !== key).sort((a, b) => latest(d.pages[a]) - latest(d.pages[b]));
            if (others.length) {
              total -= d.pages[others[0]].items.length;
              delete d.pages[others[0]];
            } else {
              d.pages[key].items.shift();
              total--;
            }
            dropped = true;
          }
        }, { pages: {} });
        items = (d.pages[key] && d.pages[key].items) || [];
        if (dropped) ctx.toast('Highlighter keeps up to 2,000 highlights, so the ones on the pages you marked longest ago were removed');
      }

      // Hands the browser one list of ranges per colour to paint.
      function paint() {
        if (!api) return;
        const by = {};
        for (const it of items) {
          const r = found.get(it.id);
          if (!broken(r)) (by[it.color] || (by[it.color] = [])).push(r);
        }
        for (const [c] of HL_COLORS) {
          try {
            if (by[c]) CSS.highlights.set('kit-hl-' + c, new Highlight(...by[c]));
            else CSS.highlights.delete('kit-hl-' + c);
          } catch (_) {}
        }
      }

      // Looks for the highlights that are not on the page yet. True if any was found.
      function resolve() {
        const missing = items.filter((it) => broken(found.get(it.id)));
        if (!missing.length) return false;
        const ix = hlIndex();
        let got = false;
        for (const it of missing) {
          const r = hlLocate(ix, it);
          if (r) {
            found.set(it.id, r);
            got = true;
          } else found.delete(it.id);
        }
        return got;
      }

      // Pages that load their text late, or redraw it: look again shortly after the page changes, until every
      // highlight is found. After 15 seconds without finding one, stop looking.
      function pass() {
        waiting = null;
        if (pageKey() !== key) {
          key = pageKey();
          found.clear();
          load();
          lastWin = Date.now();
        }
        if (!items.some((it) => broken(found.get(it.id)))) {
          lastWin = Date.now();
          return;
        }
        if (resolve()) {
          lastWin = Date.now();
          paint();
          redraw();
        } else {
          paint();
          if (Date.now() - lastWin > HL_GIVE_UP) unwatch();
        }
      }
      function watch() {
        if (watcher || !document.body) return;
        lastWin = Date.now();
        watcher = ctx.observe(document.body, { childList: true, subtree: true, characterData: true }, () => {
          if (!waiting) waiting = ctx.after(400, pass);
        });
      }
      function unwatch() {
        if (watcher) watcher.disconnect();
        watcher = null;
      }

      // Makes a highlight from a range of the page.
      function add(range, color) {
        if (!api) return ctx.toast('Highlighter needs a newer browser to paint highlights');
        const ix = hlIndex();
        let s = hlPlace(ix, range.startContainer, range.startOffset);
        let e = hlPlace(ix, range.endContainer, range.endOffset);
        while (s < e && ix.text[s] === ' ') s++;
        while (e > s && ix.text[e - 1] === ' ') e--;
        if (s < 0 || e - s < 1) return ctx.toast('Select some text on the page first');
        if (e - s > HL_TEXT_MAX) return ctx.toast('A highlight can be up to 2,000 characters long');
        const item = {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
          color,
          text: ix.text.slice(s, e),
          before: ix.text.slice(Math.max(0, s - HL_SIDE), s),
          after: ix.text.slice(e, e + HL_SIDE),
          note: '',
          at: Date.now(),
        };
        found.set(item.id, hlRange(ix, s, e));
        save((p) => p.items.push(item));
        try {
          getSelection().removeAllRanges();
        } catch (_) {}
        hideBubble();
        paint();
        watch();
        redraw();
      }

      /* ---- the bubble that appears next to a selection ---- */
      function hideBubble() {
        ui.pending = null;
        if (ui.bubble) ui.bubble.hidden = true;
      }
      function showBubble(range) {
        if (!ui.bubble) {
          ui.bubble = h(
            'div',
            { class: 'hl-bubble card', hidden: true, 'data-kz': '', onmousedown: (e) => e.preventDefault() },
            h('button', { class: 'b hl-main', type: 'button', text: 'Highlight', title: 'Highlight the selected text', onclick: () => fromBubble(ctx.opt('color')) }),
            HL_COLORS.map(([c, label]) => h('button', { class: 'hl-dot', type: 'button', 'data-color': c, title: label, 'aria-label': 'Highlight in ' + label.toLowerCase(), onclick: () => fromBubble(c) }))
          );
          ctx.ui.layer().append(ui.bubble);
        }
        const b = range.getBoundingClientRect();
        ui.pending = range;
        ui.bubble.hidden = false;
        const size = kitZoomSize(ui.bubble); // its size on screen, at Kit zoom's size
        const w = size.w || 200;
        const bh = size.h || 34;
        const left = Math.max(8, Math.min(innerWidth - w - 8, b.left + b.width / 2 - w / 2));
        const top = b.bottom + bh + 14 < innerHeight ? b.bottom + 8 : Math.max(8, b.top - bh - 8);
        kitZoomPlace(ui.bubble, left, top);
      }
      function fromBubble(color) {
        const r = ui.pending;
        hideBubble();
        if (r && !r.collapsed) add(r, color);
      }
      // After a real mouse or Shift key release: is there a selection of 3 or more letters, outside every text box?
      function afterSelect(e) {
        if (!ctx.opt('bubble') || ctx.fromUi(e)) return;
        const typing = ctx.isTyping(e) || hlField(document.activeElement);
        ctx.after(10, () => {
          const sel = getSelection();
          if (typing || !sel || !sel.rangeCount || sel.isCollapsed) return hideBubble();
          const r = sel.getRangeAt(0);
          const at = r.commonAncestorContainer;
          const el = at.nodeType === 1 ? at : at.parentElement;
          if (!el || hlField(el) || el.isContentEditable || el.closest(HL_NOT_TEXT)) return hideBubble();
          if (sel.toString().replace(/\s+/g, ' ').trim().length < 3) return hideBubble();
          showBubble(r.cloneRange());
        });
      }

      /* ---- the popover of one highlight ---- */
      function hitTest(x, y) {
        let node = null;
        let off = 0;
        try {
          if (document.caretPositionFromPoint) {
            const p = document.caretPositionFromPoint(x, y);
            if (p) (node = p.offsetNode), (off = p.offset);
          } else if (document.caretRangeFromPoint) {
            const p = document.caretRangeFromPoint(x, y);
            if (p) (node = p.startContainer), (off = p.startOffset);
          }
        } catch (_) {}
        if (!node) return null;
        for (let i = items.length - 1; i >= 0; i--) {
          const r = found.get(items[i].id);
          if (broken(r)) continue;
          let inside = false;
          try {
            inside = r.isPointInRange(node, off);
          } catch (_) {}
          if (inside && Array.from(r.getClientRects()).some((b) => x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1)) return items[i];
        }
        return null;
      }
      const itemById = (id) => items.find((it) => it.id === id);
      function closePop() {
        if (ui.pop) ui.pop.remove();
        ui.pop = null;
        ui.popId = null;
        if (ui.escOff) ui.escOff();
        ui.escOff = null;
      }
      function openPop(it, x, y) {
        closePop();
        hideBubble();
        const note = h('textarea', { class: 'in', rows: 3, spellcheck: true, placeholder: 'Add a note', 'aria-label': 'Note' });
        note.value = it.note || '';
        const dots = HL_COLORS.map(([c, label]) =>
          h('button', { class: 'hl-dot' + (c === it.color ? ' on' : ''), type: 'button', 'data-color': c, title: label, 'aria-label': 'Make it ' + label.toLowerCase(), onclick: () => recolor(c) })
        );
        ui.pop = h(
          'div',
          { class: 'hl-pop card', role: 'dialog', 'aria-label': 'Highlight', 'data-kz': '' },
          h('div', { class: 'hl-pop-head' }, dots, h('span', { class: 'grow' }), h('button', { class: 'ib', type: 'button', title: 'Close', onclick: closePop }, icon(I.x))),
          h('div', { class: 'hl-quote', text: '"' + hlShort(it.text, 200) + '"' }),
          note,
          h(
            'div',
            { class: 'acts' },
            h('button', { class: 'b acc hl-save', type: 'button', onclick: () => saveNote(note.value) }, icon(I.save, 14), 'Save note'),
            h('button', { class: 'b hl-copy', type: 'button', onclick: () => copyOne() }, icon(I.copy, 14), 'Copy with source'),
            h('button', { class: 'b bad hl-delete', type: 'button', onclick: () => remove() }, icon(I.trash, 14), 'Delete')
          )
        );
        ui.popId = it.id;
        ctx.ui.layer().append(ui.pop);
        const size = kitZoomSize(ui.pop);
        const w = size.w || 280;
        const ph = size.h || 180;
        kitZoomPlace(ui.pop, Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)), y + ph + 20 < innerHeight ? y + 14 : Math.max(8, y - ph - 14));
        ui.escOff = ctx.onEsc(closePop);

        function change(fn) {
          save((p) => {
            const one = p.items.find((x) => x.id === it.id);
            if (one) fn(one);
          });
        }
        function recolor(c) {
          change((one) => (one.color = c));
          for (const d of dots) d.classList.toggle('on', d.dataset.color === c);
          paint();
          redraw();
        }
        function saveNote(text) {
          change((one) => (one.note = String(text).trim().slice(0, 5000)));
          ctx.toast('Note saved');
          redraw();
        }
        async function copyOne() {
          const one = itemById(it.id) || it;
          const ok = await ctx.copy(hlWithSource(ctx, key, one.text));
          ctx.toast(ok ? 'Copied with source' : 'Could not copy');
        }
        function remove() {
          const gone = itemById(it.id) || it;
          const range = found.get(it.id);
          save((p) => (p.items = p.items.filter((x) => x.id !== it.id)));
          found.delete(it.id);
          paint();
          closePop();
          redraw();
          ctx.toast('Highlight deleted', [
            {
              label: 'Undo',
              run: () => {
                if (range && !broken(range)) found.set(gone.id, range);
                save((p) => {
                  if (!p.items.some((x) => x.id === gone.id)) p.items.push(gone);
                });
                if (!found.has(gone.id)) resolve();
                paint();
                redraw();
              },
            },
          ]);
        }
      }

      /* ---- the list in Kit's menu ---- */
      function scrollToOne(it) {
        const r = found.get(it.id);
        if (broken(r)) return ctx.toast('This highlight was not found on the page this time');
        const el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
        if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      function panel() {
        const wrap = h('div', { class: 'hl-panel' });
        if (!api) {
          wrap.append(h('div', { class: 'note', text: 'This browser cannot paint highlights. A newer version of Chrome, Edge, Safari or Firefox is needed.' }));
          return wrap;
        }
        if (!items.length) {
          wrap.append(h('div', { class: 'note', text: 'No highlights on this page yet. Select some text to add one.' }));
          return wrap;
        }
        wrap.append(
          h('div', { class: 'mute', text: items.length === 1 ? '1 highlight on this page' : items.length + ' highlights on this page' }),
          h(
            'div',
            { class: 'hl-list' },
            items.map((it) => {
              const here = !broken(found.get(it.id));
              return h(
                'button',
                { class: 'hl-item', type: 'button', 'data-id': it.id, title: here ? 'Scroll to this highlight' : 'This text was not found on the page this time', onclick: () => scrollToOne(it) },
                h('span', { class: 'hl-swatch', 'data-color': it.color }),
                h('span', { class: 'hl-text', text: hlShort(it.text, 140) }),
                here ? null : h('span', { class: 'tag hl-missing', text: 'not found on this visit' }),
                it.note ? h('span', { class: 'hl-note', text: 'Note: ' + hlShort(it.note, 120) }) : null
              );
            })
          )
        );
        return wrap;
      }

      /* ---- start ---- */
      ctx.ui.css(HL_CSS);
      if (!api) {
        // Old browser: say so once, and do nothing else.
        if (!ctx.data.get({}).warned) {
          ctx.data.update((d) => {
            d.warned = true;
          }, {});
          ctx.toast('Highlighter needs a newer browser to paint highlights');
        }
      } else {
        const css = HL_COLORS.map(([c]) => '::highlight(kit-hl-' + c + ') { background-color: ' + HL_PAINT[c] + '; color: inherit; }').join('\n');
        ctx.css(css);
        ctx.whenBody(() => {
          load();
          if (items.length) {
            resolve();
            paint();
            watch();
          }
        });
        ctx.on(window, 'mouseup', (e) => {
          if (e.button === 0) afterSelect(e);
        }, true);
        ctx.on(window, 'keyup', (e) => {
          if (e.key === 'Shift' || (e.shiftKey && /^(Arrow|Home|End|Page)/.test(e.key))) afterSelect(e);
        }, true);
        ctx.on(window, 'mousedown', (e) => {
          if (ctx.fromUi(e)) return;
          hideBubble();
          closePop();
        }, true);
        ctx.on(window, 'scroll', () => hideBubble(), true);
        ctx.on(document, 'selectionchange', () => {
          const sel = getSelection();
          if (ui.pending && (!sel || sel.isCollapsed)) hideBubble();
        });
        // A click on a highlight (not the end of a selection) opens its popover.
        ctx.on(window, 'click', (e) => {
          if (ctx.fromUi(e) || e.button !== 0 || !items.length) return;
          const sel = getSelection();
          if (sel && !sel.isCollapsed && sel.toString().trim()) return;
          const it = hitTest(e.clientX, e.clientY);
          if (it) openPop(it, e.clientX, e.clientY);
        });
        ctx.onData(() => {
          load();
          resolve();
          paint();
          if (ui.popId && !itemById(ui.popId)) closePop();
          if (items.length) watch();
          redraw();
        });
      }

      ctx.onKey('mark', () => {
        if (!api) return ctx.toast('Highlighter needs a newer browser to paint highlights');
        if (hlField(document.activeElement)) return ctx.toast('Highlighter works on the text of the page, not inside text boxes');
        const sel = getSelection();
        if (!sel || !sel.rangeCount || sel.isCollapsed) return ctx.toast('Select some text first, then press the shortcut');
        add(sel.getRangeAt(0).cloneRange(), ctx.opt('color'));
      });

      return {
        panel,
        stop() {
          closePop();
          hideBubble();
          if (api) for (const [c] of HL_COLORS) {
            try {
              CSS.highlights.delete('kit-hl-' + c);
            } catch (_) {}
          }
        },
      };
    }

    Kit.tool({
      id: 'highlighter',
      name: 'Highlighter',
      blurb: 'Highlights text on any page in four colours, with notes, and shows the highlights again every time you come back.',
      help: 'Select some text on a page, then press its shortcut or click "Highlight" (or one of the four colour dots) in the small bubble that appears next to the selection. Click a highlight to change its colour, add a note, copy it with its source, or delete it. Highlights are saved for each page address and painted again on every visit; one whose text is no longer on the page is kept and listed as "not found on this visit". The tool\'s part of the menu lists the highlights on the page you are on (click one to scroll to it), and "Export all" copies every highlight, grouped by page, as Markdown for a notes app. The page itself is never changed, so highlights cannot break a site.',
      keys: [{ id: 'mark', label: 'Highlight the selected text', combo: { code: 'KeyY', alt: true, shift: true }, when: (ctx, e) => !(e && ctx.isTyping(e)) }],
      options: [
        { id: 'color', label: 'Colour used by the shortcut and the Highlight button', type: 'select', default: 'yellow', choices: HL_COLORS },
        { id: 'bubble', label: 'Show the Highlight bubble when you select text', type: 'toggle', default: true },
      ],
      actions: [{ id: 'export', label: 'Export all highlights as Markdown', text: () => 'Export all', run: (ctx) => hlExport(ctx) }],
      panel: () => (hlLive ? hlLive.panel() : null),
      start(ctx) {
        hlLive = hlRun(ctx);
        return () => {
          const was = hlLive;
          hlLive = null;
          was.stop();
        };
      },
    });
