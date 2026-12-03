    /*
      HIDE AND EDIT (this used to be the separate script "Vanish")
      ------------------------------------------------------------
      HOW IT WORKS, IN PLAIN WORDS
      1. When you click something in hide mode, the tool does not remember the element itself (it is
         gone the moment you leave the page). It works out a CSS selector, which is a short
         description of where that element sits, e.g.  #sidebar .promo-box
      2. That selector is saved under the site's name, inside Tampermonkey on this computer.
      3. On every later visit, before the page has drawn anything, the tool writes one stylesheet
         that says  <selector> { display: none }  for each saved selector. The browser does the rest,
         including for content the site loads later.
      4. Words work differently, because CSS cannot read text. For each word you save, the tool
         reads the page's text as it arrives, finds the post, row or card that mentions the word and
         tags it; the stylesheet hides anything carrying that tag. This runs on every page of the
         site, so nothing has to be clicked again.
      5. Edit mode saves small style changes (size, colours, dimming, un-sticking) the same way rules
         are saved. Focus mode, "hide for now", typed-in text and "clear pop-ups" last until you reload.

      KEYS
        Its shortcut (Alt+Shift+H or Ctrl+Shift+H unless you changed it) opens Kit's menu at this tool.
        With the menu open:  H = hide mode   E = edit mode   F = focus mode   C = clear pop-ups
        In any mode:    M = menu   T = move the bar   Esc = back out one step
        In hide mode:   click = hide   Shift+click = hide just for now
                        ↑ ↓ = grow / shrink the selection (or hold Alt and scroll)
                        S = this one / similar ones   Z = undo   P = peek at hidden things
        In edit mode:   click = select, then use the tools in the bar   Z = undo
        In focus mode:  click = keep only that. Once focused, the page gets the keyboard back;
                        Esc exits focus, and the menu shortcuts still work.
      The marks this tool puts on a page all start with "data-kv-", so the old separate Vanish script
      (whose marks start with "data-vanish-") and this tool can run side by side without touching
      each other's work.

      The selector engine (how an element becomes a selector) is shared with the rest of Kit and lives
      in the core: uniqueSelector, ownSelectors, describe, stableClasses, looksGenerated and the small
      helpers qsa, count, matches, isOnly, str and dot used below all come from there.
    */

    /* ══════════════════════════════════════════════════════════════════════
       0. Things you can safely change
       ══════════════════════════════════════════════════════════════════════ */
    const MAX_BOXES = 150; // most highlight boxes drawn at once
    const ALL = '*'; // the bucket for rules that apply on every website
    const TOOL_NAME = 'Hide and edit';

    const HELP =
      'Open it with its shortcut, or open the Kit menu and click Hide and edit. The buttons at the top start a mode; while the Kit menu is open each also has a single key, shown on the button. ' +
      'Hide mode: point at anything and click to hide it for good on this site; hold Shift while clicking to hide it only until you reload. The up and down arrows (or Alt and the scroll wheel) grow and shrink the selection, S switches between this one, similar ones and all like it, Z undoes, P peeks at what is hidden, and clicking a peeked thing brings it back. ' +
      'Edit mode: click something, then use the bar to edit its text, resize it, recolor it, dim it, unstick it, hide it or reset it. ' +
      'Focus mode: click the one thing to keep; the rest is hidden until Esc. ' +
      'In any mode M opens the menu, T moves the bar and Esc backs out one step. ' +
      'Clear pop-ups removes whatever covers the page and unlocks scrolling. ' +
      'Hide by word: type a word in the menu and every post, row or card that mentions it is hidden on the whole site; a word can be set to remove just the word instead. ' +
      'The menu lists what is hidden here, each with a switch, and has Export and Import for moving everything to another browser or over from the old Vanish script. ' +
      'Filters from other sites lists other sites\' filters, with search, a kind filter and sorting. Copy some here (ticked, all, or one dragged onto this site\'s list), or press Apply all to this site to link the whole set: it stays in step with that site, has one switch here, a tick per filter to leave one out, and Unlink.';

    let live = null; // the tool while it is switched on: what the menu and the shortcuts talk to

    /* Everything from here to the end of run() exists only while the tool is switched on for this site. */
    function run(ctx) {
      const h = ctx.ui.h;
      const icon = ctx.ui.icon;
      const KI = ctx.ui.I; // Kit's own icons: x, eye, trash, pencil, plus, save and more
      const HOST = ctx.host;
      const IS_MAC = ctx.mac;
      const fromUi = (e) => ctx.fromUi(e);
      let dead = false; // true once the tool has been switched off; anything still pending then does nothing

      const ui = { boxLayer: null, boxes: [], peek: false, previewId: null, previewEls: null, wordPreview: null, quiet: null, mx: -99, my: -99, othersOpen: false, openSites: new Set(), openLinks: new Set(), unlinking: null, sort: 'kind', kindF: 'all', ticked: new Set(), tickBtns: new Map(), dragEnd: null, top: false, panel: null, editing: null, drawing: false };
      const picker = { on: false, mode: 'hide', base: null, depth: 0, breadth: 0, cur: null, x: -1, y: -1, dirty: false, release: null };
      const edit = { el: null, sel: '', typing: null, wasEditable: null, orig: new Map() }; // edit mode: what is selected, what is being typed in
      const focused = { el: null, watch: 0 }; // focus mode: the one thing being kept
      const marks = { temp: false, unlock: false }; // which "for now" tags are in use on this page
      const popped = { items: [], inert: [] }; // what the last "clear pop-ups" did, so it can be undone
      const shown = new Set(); // small messages of ours that are still on screen

      /* ══════════════════════════════════════════════════════════════════════
         1. Saved rules and words
         Shape:  { v: 1, sites: { "example.com": { rules: [ {id, sel, mode, on, path?, style?, alt?, fp?} ],
                                                   words: [ {id, text, on, act?} ],
                                                   links: [ {from, on, skip: ['r:<id>', 'w:<id>'], at} ],
                                                   icon?, iconAt? },
                                  "*": {...} },          ("*" holds what applies on every website)
                   view: { others, open, links, sort, kind } }
         "links" are whole sets of another site's filters applied here (see "filters from other sites"), "icon"
         is the site's own small picture for that list, and "view" remembers how that list was left.
         This is the shape the separate Vanish script used, so its export files fit straight in. The one
         thing left out is "paused": switching the tool off for a site is Kit's own switch now.
         ══════════════════════════════════════════════════════════════════════ */
      let db = readDb();
      const past = []; // snapshots for undo
      {
        // How the "Filters from other sites" list was left last time: open or closed, which sites, sorting.
        const v = db.view && typeof db.view === 'object' ? db.view : {};
        const hosts = (a) => (Array.isArray(a) ? a.filter((k) => typeof k === 'string').slice(0, 200) : []);
        ui.othersOpen = v.others === true;
        ui.openSites = new Set(hosts(v.open));
        ui.openLinks = new Set(hosts(v.links));
        if (['kind', 'name', 'date'].includes(v.sort)) ui.sort = v.sort;
        if (['all', 'r', 'w'].includes(v.kind)) ui.kindF = v.kind;
      }

      function readDb() {
        try {
          const d = ctx.data.get(null);
          if (d && d.sites && typeof d.sites === 'object') return d;
        } catch (_) {}
        return { v: 1, sites: {} };
      }

      function bucket(host, create) {
        let b = Object.prototype.hasOwnProperty.call(db.sites, host) ? db.sites[host] : null;
        if (!b && create) b = db.sites[host] = { rules: [], words: [] };
        if (b && create && !Array.isArray(b.words)) b.words = []; // saved before words existed
        return b;
      }
      const wordsIn = (b) => (b && Array.isArray(b.words) ? b.words : []);
      const okId = (id) => typeof id === 'string' && /^[a-z0-9]{1,24}$/i.test(id);
      const goodHost = (k) => typeof k === 'string' && /^[a-z0-9.-]{1,253}$/i.test(k);
      const linksIn = (b) => (b && Array.isArray(b.links) ? b.links.filter((l) => l && goodHost(l.from)) : []);
      const linksHere = () => linksIn(bucket(HOST)).filter((l) => l.from !== HOST);
      const skipsOf = (l) => new Set(Array.isArray(l.skip) ? l.skip.filter((s) => typeof s === 'string') : []);

      // Every edit goes through here: reload (another tab may have changed things), snapshot for undo, edit, save, repaint.
      function change(edit) {
        db = readDb();
        past.push(JSON.stringify(db));
        if (past.length > 40) past.shift();
        edit();
        for (const host of Object.keys(db.sites)) {
          const b = db.sites[host];
          if (!b || !Array.isArray(b.rules)) delete db.sites[host];
          else if (!b.rules.length && !wordsIn(b).length && !linksIn(b).length) delete db.sites[host];
        }
        ctx.data.set(db);
        refresh();
      }

      function undo() {
        const snap = past.pop();
        if (!snap) return toast('Nothing to undo');
        db = JSON.parse(snap);
        ctx.data.set(db);
        refresh();
        toast('Undone');
      }

      const uid = () => (Math.random().toString(36) + '00000000').slice(2, 10);

      function rulesHere() {
        const out = [];
        for (const host of [HOST, ALL]) {
          const b = bucket(host);
          if (b) for (const rule of b.rules) out.push({ rule, host });
        }
        return out;
      }

      function liveRules() {
        return rulesHere()
          .map((x) => x.rule)
          .filter((r) => r.on !== false && (!r.path || r.path === location.pathname))
          .concat(linkedRules());
      }

      // The hides of every linked set that is switched on here, read afresh from the other site each time: the ones
      // on there and not left out here. Where on the other site one was made (a single page) does not apply here.
      function linkedRules() {
        const out = [];
        for (const l of linksHere()) {
          if (l.on === false) continue;
          const skip = skipsOf(l);
          for (const [kind, r] of filtersOf(l.from)) {
            if (kind !== 'r' || r.on === false || skip.has('r:' + r.id) || !validSel(r.sel) || coversPage(r.sel)) continue;
            const restyled = r.mode === 'style';
            if (restyled && !cleanStyle(r.style)) continue;
            out.push({ id: r.id, sel: r.sel, mode: restyled ? 'style' : ['hide', 'blank', 'blur'].includes(r.mode) ? r.mode : 'hide', style: restyled ? r.style : undefined, on: true, from: l.from });
          }
        }
        return out;
      }

      function locate(id) {
        for (const host of Object.keys(db.sites)) {
          const i = db.sites[host].rules.findIndex((r) => r.id === id);
          if (i >= 0) return { host, i, rule: db.sites[host].rules[i] };
        }
        return null;
      }

      function addRule(sel, extra) {
        change(() => {
          const b = bucket(HOST, true);
          const dup = b.rules.find((r) => r.sel === sel && !r.path && r.mode !== 'style');
          if (dup) dup.on = true;
          else b.rules.push(Object.assign({ id: uid(), sel, mode: 'hide', on: true, at: Date.now() }, extra || {}));
        });
      }

      function addRules(sels) {
        change(() => {
          const b = bucket(HOST, true);
          for (const sel of sels) {
            if (!b.rules.some((r) => r.sel === sel && !r.path && r.mode !== 'style')) b.rules.push({ id: uid(), sel, mode: 'hide', on: true, at: Date.now() });
          }
        });
      }

      function patchRule(id, patch) {
        change(() => {
          const f = locate(id);
          if (f) Object.assign(f.rule, patch);
        });
      }

      function removeRule(id) {
        change(() => {
          const f = locate(id);
          if (f) db.sites[f.host].rules.splice(f.i, 1);
        });
      }

      // scope: 'site' = this website, 'page' = only this exact page, 'all' = every website
      function setScope(id, scope) {
        change(() => {
          const f = locate(id);
          if (!f) return;
          if (scope === 'page') f.rule.path = location.pathname;
          else delete f.rule.path;
          const dest = scope === 'all' ? ALL : HOST;
          if (f.host !== dest) {
            db.sites[f.host].rules.splice(f.i, 1);
            bucket(dest, true).rules.push(f.rule);
          }
        });
      }

      /* ---- words ---- */
      function cleanWord(text) {
        if (typeof text !== 'string') return null;
        const t = text.replace(/\s+/g, ' ').trim();
        return t.length >= 2 && t.length <= 80 ? t : null;
      }

      function wordsHere() {
        const out = [];
        for (const host of [HOST, ALL]) for (const word of wordsIn(bucket(host))) out.push({ word, host });
        return out;
      }

      function liveWords() {
        const out = wordsHere()
          .map((x) => x.word)
          .filter((w) => w && w.on !== false && okId(w.id) && cleanWord(w.text) === w.text);
        // ...and the words of every linked set switched on here (a word already at work here is not added twice)
        const seen = new Set(out.map((w) => w.text.toLowerCase()));
        for (const l of linksHere()) {
          if (l.on === false) continue;
          const skip = skipsOf(l);
          for (const [kind, w] of filtersOf(l.from)) {
            if (kind !== 'w' || w.on === false || skip.has('w:' + w.id) || cleanWord(w.text) !== w.text || seen.has(w.text.toLowerCase())) continue;
            seen.add(w.text.toLowerCase());
            out.push({ id: w.id, text: w.text, act: w.act === 'text' ? 'text' : undefined, on: true, from: l.from });
          }
        }
        return out;
      }

      function locateWord(id) {
        for (const host of Object.keys(db.sites)) {
          const list = wordsIn(db.sites[host]);
          const i = list.findIndex((w) => w.id === id);
          if (i >= 0) return { host, i, word: list[i] };
        }
        return null;
      }

      function addWord(text) {
        change(() => {
          const b = bucket(HOST, true);
          const dup = b.words.find((w) => String(w.text).toLowerCase() === text.toLowerCase());
          if (dup) dup.on = true;
          else b.words.push({ id: uid(), text, on: true, at: Date.now() });
        });
      }

      // A plain word typed where a CSS selector was expected. "english" is a valid selector (it means
      // an <english> tag), but nobody means that, so such entries are treated as words to hide instead.
      const KNOWN_TAGS = new Set('a abbr address area article aside audio b base bdi bdo big blockquote body br button canvas caption center cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure font footer form frame frameset g h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe image img input ins kbd label legend li line link main map mark marquee math menu meta meter nav nobr noscript object ol optgroup option output p path picture pre progress q rect rp rt ruby s samp script search section select slot small source span strike strong style sub summary sup svg table tbody td template text textarea tfoot th thead time title tr track tt u ul use var video wbr circle'.split(' '));
      function plainWords(v) {
        let ok = false;
        try {
          ok = /^[\p{L}\p{N}]+(?:[ '’&-]+[\p{L}\p{N}]+)*[.!?]?$/u.test(v);
        } catch (_) {
          ok = /^[A-Za-z0-9]+(?:[ '&-]+[A-Za-z0-9]+)*[.!?]?$/.test(v);
        }
        return ok && !v.toLowerCase().split(/[ '’&-]+/).every((t) => KNOWN_TAGS.has(t.replace(/[.!?]$/, '')));
      }

      // One-time tidy-up: selector rules that are really plain words (typed into the selector box) become word rules.
      function migrateWordRules() {
        const isWordRule = (r) => r && typeof r.sel === 'string' && !r.fp && !r.alt && r.mode !== 'style' && !/-/.test(r.sel) && plainWords(r.sel.trim()) && !!cleanWord(r.sel);
        const found = [];
        for (const host of Object.keys(db.sites)) for (const r of (db.sites[host] && db.sites[host].rules) || []) if (isWordRule(r)) found.push(r.sel);
        if (!found.length) return [];
        const made = [];
        change(() => {
          for (const host of Object.keys(db.sites)) {
            const b = bucket(host, true);
            const keep = [];
            for (const r of b.rules) {
              if (!isWordRule(r)) {
                keep.push(r);
                continue;
              }
              const text = cleanWord(r.sel);
              const dup = b.words.find((w) => String(w.text).toLowerCase() === text.toLowerCase());
              if (dup) dup.on = dup.on !== false || r.on !== false;
              else {
                b.words.push({ id: uid(), text, on: r.on !== false, at: Date.now() });
                made.push(text);
              }
            }
            b.rules = keep;
          }
        });
        return made;
      }

      function patchWord(id, patch) {
        change(() => {
          const f = locateWord(id);
          if (f) Object.assign(f.word, patch);
        });
      }

      function removeWord(id) {
        change(() => {
          const f = locateWord(id);
          if (f) db.sites[f.host].words.splice(f.i, 1);
        });
      }

      // scope: 'site' = this website, 'all' = every website
      function setWordScope(id, scope) {
        change(() => {
          const f = locateWord(id);
          const dest = scope === 'all' ? ALL : HOST;
          if (!f || f.host === dest) return;
          db.sites[f.host].words.splice(f.i, 1);
          bucket(dest, true).words.push(f.word);
        });
      }

      /* ══════════════════════════════════════════════════════════════════════
         2. The stylesheet that does the actual hiding
         The sheet itself is Kit's shared page stylesheet (ctx.css): it is written before the page
         first draws, works on sites that forbid inline <style> tags, and is put back if the site
         removes it. This part only decides what goes into it.
         ══════════════════════════════════════════════════════════════════════ */
      const PICKING_CSS = ':root,:root *{cursor:crosshair !important}iframe,embed,object,frame{pointer-events:none !important}';
      let pageSheet = null;

      function validSel(sel) {
        if (!sel || typeof sel !== 'string') return false;
        try {
          document.createDocumentFragment().querySelector(sel);
          return true;
        } catch (_) {
          return false;
        }
      }

      // ":root :is(...)" makes our rule outrank the site's own "!important" rules for the same element.
      function strong(sel) {
        const s = ':root :is(' + sel + ')';
        return sel.indexOf('::') < 0 && validSel(s) ? s : sel;
      }

      const REVEAL = '{outline:2px dashed #3dd68c !important;outline-offset:-2px !important;opacity:.55 !important}\n';
      const GONE = '{display:none !important}\n';

      // Restyle values end up inside CSS text, so only exact, known-safe shapes are ever let through.
      function cleanStyle(st) {
        if (!st || typeof st !== 'object') return null;
        const out = {};
        if (typeof st.zoom === 'number' && st.zoom >= 0.5 && st.zoom <= 2.5 && Math.round(st.zoom * 10) !== 10) out.zoom = Math.round(st.zoom * 10) / 10;
        for (const k of ['color', 'background']) if (typeof st[k] === 'string' && /^#[0-9a-f]{6}$/i.test(st[k])) out[k] = st[k].toLowerCase();
        if (typeof st.opacity === 'number' && st.opacity >= 0.1 && st.opacity < 1) out.opacity = Math.round(st.opacity * 100) / 100;
        if (st.position === 'static' || st.position === 'relative' || st.position === 'absolute') out.position = st.position;
        return Object.keys(out).length ? out : null;
      }

      function ruleCss(r, reveal) {
        if (!validSel(r.sel)) return '';
        const s = strong(r.sel);
        if (r.mode === 'style') {
          const st = cleanStyle(r.style);
          if (!st) return '';
          const d = [];
          if (st.zoom) d.push('zoom:' + st.zoom);
          if (st.color) d.push('color:' + st.color);
          if (st.background) d.push('background:' + st.background);
          if (st.opacity) d.push('opacity:' + st.opacity);
          if (st.position) d.push('position:' + st.position);
          return s + '{' + d.map((x) => x + ' !important').join(';') + '}\n';
        }
        if (reveal) return s + REVEAL;
        if (r.mode === 'blank') return s + '{visibility:hidden !important}\n';
        if (r.mode === 'blur') return s + '{filter:blur(12px) !important}' + s + ':hover{filter:none !important}\n';
        return s + GONE;
      }

      // The tags this tool puts on elements (word matches, "for now" hides, focus, unlocking, typing) and what each does.
      function marksCss() {
        let css = '';
        if (wordScan.active.length) {
          const pv = okId(ui.wordPreview) ? ui.wordPreview : null;
          // A table cell is never collapsed (that would shove its neighbours sideways); it is emptied instead.
          const CELL_GONE = '{visibility:hidden !important}\n';
          if (ui.peek) css += ':root [data-kv-word]' + REVEAL + '::highlight(kv-peek){background-color:rgba(61,214,140,.45)}\n';
          else if (pv) css += ':root [data-kv-word]:not([data-kv-word="' + pv + '"]):not(td):not(th)' + GONE + ':root :is(td,th)[data-kv-word]:not([data-kv-word="' + pv + '"])' + CELL_GONE + ':root [data-kv-word="' + pv + '"]' + REVEAL;
          else css += ':root [data-kv-word]:not(td):not(th)' + GONE + ':root :is(td,th)[data-kv-word]' + CELL_GONE;
        }
        if (marks.temp) css += ':root [data-kv-temp]' + (ui.peek ? REVEAL : GONE);
        if (focused.el) css += ':root [data-kv-focus-path] > :not([data-kv-focus-path]):not([data-kv-focus])' + GONE;
        if (marks.unlock) {
          css += 'html[data-kv-unlock~="scroll"]{overflow-y:auto !important}html[data-kv-unlock~="scroll"] > body{overflow-y:visible !important}html[data-kv-unlock~="fixed"] > body{position:static !important}';
          css += ':root [data-kv-unblock~="blur"]{filter:none !important}:root [data-kv-unblock~="pe"]{pointer-events:auto !important}:root [data-kv-unblock~="us"]{-webkit-user-select:auto !important;user-select:auto !important}\n';
        }
        if (edit.typing) css += ':root [data-kv-typing]{outline:2px solid #8ab4ff !important;outline-offset:2px !important}:root [data-kv-typing],:root [data-kv-typing] *{cursor:text !important}\n';
        return css;
      }

      function syncCss() {
        if (dead) return;
        let css = '';
        for (const r of liveRules()) css += ruleCss(r, ui.peek || ui.previewId === r.id);
        css += marksCss();
        if (picker.on && !(picker.mode === 'focus' && focused.el)) css += PICKING_CSS;
        if (pageSheet) pageSheet.set(css);
        else pageSheet = ctx.css(css);
      }

      /* ══════════════════════════════════════════════════════════════════════
         3. Turning the thing you clicked into a CSS selector
         The goal is a selector that still finds the same element tomorrow, so stable hooks are
         preferred (a real id, meaningful class names, labels) and machine-generated ones skipped.
         The first half of this (uniqueSelector and its helpers) is in Kit's core; these are the
         extra descriptions only this tool needs.
         ══════════════════════════════════════════════════════════════════════ */
      const isRootEl = (el) => el === document.body || el === document.documentElement;
      const isKitEl = (el) => !!el && el.localName === 'kit-ui'; // Kit's own corner of the page: never read, never hidden

      // "What kind of thing is this?" with no position and no id, e.g. li.card
      function kindOf(el) {
        const tag = CSS.escape(el.localName);
        let cls = stableClasses(el);
        const p = el.parentElement;
        if (p && cls.length) {
          const sibs = Array.from(p.children).filter((s) => s !== el && s.localName === el.localName);
          const shared = cls.filter((c) => sibs.some((s) => s.classList.contains(c)));
          if (shared.length) cls = shared;
        }
        if (cls.length) return { sel: tag + cls.slice(0, 4).map(dot).join(''), strong: true };
        for (const a of KIND_ATTRS) {
          const v = el.getAttribute(a);
          if (v && v.length <= 60 && !looksGenerated(v)) return { sel: tag + '[' + a + '=' + str(v) + ']', strong: true };
        }
        return { sel: tag, strong: false };
      }

      // The same kind of thing inside the same kind of container, e.g. ul.feed > li.card
      function nearSelector(el) {
        const parts = [kindOf(el).sel];
        let node = el.parentElement;
        for (let hops = 0; node && hops < 3; hops++, node = node.parentElement) {
          if (node === document.body || node === document.documentElement) {
            parts.unshift('body');
            break;
          }
          const d = describe(node);
          parts.unshift(d);
          if (d !== CSS.escape(node.localName)) break; // found something meaningful to hang it on
        }
        return parts.join(' > ');
      }

      // Position only, no names: body > main:nth-of-type(1) > div:nth-of-type(3). Survives renamed classes.
      function structuralPath(el) {
        const parts = [];
        for (let n = el; n && !isRootEl(n); n = n.parentElement) {
          let i = 1;
          for (let sib = n.previousElementSibling; sib; sib = sib.previousElementSibling) if (sib.localName === n.localName) i++;
          parts.unshift(CSS.escape(n.localName) + ':nth-of-type(' + i + ')');
        }
        return 'body > ' + parts.join(' > ');
      }

      // Up to two other ways of finding the same element, built differently from the selector being saved.
      function altSelectors(el, primary) {
        const named = [];
        const push = (sel) => {
          if (sel !== primary && !named.includes(sel) && isOnly(sel, el)) named.push(sel);
        };
        const own = ownSelectors(el);
        for (const sel of own) push(sel);
        for (let p = el.parentElement, hops = 0; p && !isRootEl(p) && hops < 6 && named.length < 2; p = p.parentElement, hops++) {
          const anchor = ownSelectors(p).find((a) => count(a) === 1);
          if (anchor) for (const sel of own) push(anchor + ' ' + sel);
        }
        const out = named.slice(0, 1);
        const path = structuralPath(el);
        if (path !== primary && isOnly(path, el)) out.push(path);
        else if (named[1]) out.push(named[1]);
        return out;
      }

      const normText = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();

      // What the element looked like when it was hidden, so a repaired rule can be checked against it.
      function fingerprint(el) {
        const text = normText(el);
        const r = el.getBoundingClientRect();
        return { tag: el.localName, txt: text.length <= 400 ? text.slice(0, 80) : '', w: Math.round(r.width), h: Math.round(r.height), path: location.pathname };
      }

      /* ══════════════════════════════════════════════════════════════════════
         4. Hiding by word
         CSS cannot read text, so this part reads the page as it arrives, finds the post, row or card
         that mentions one of your words and tags it. The stylesheet hides whatever carries the tag.
         It runs on every page of the site, including on content that loads later.
         ══════════════════════════════════════════════════════════════════════ */
      const wordScan = { active: [], sig: '', obs: null, pageChars: 0, pageAt: 0, textHits: new Map(), textEls: new Map() };
      const stripped = new Map(); // text node -> { orig, out }: words taken out of text, so they can be put back
      let peekRanges = [];
      let peeked = new WeakSet();
      const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'textarea', 'input', 'select', 'option']);
      const SKIP_SEL = 'script,style,noscript,template,textarea,input,select,option,[contenteditable]:not([contenteditable="false"])';
      const ITEM_SEL = 'article,li,tr,[role="article"],[role="listitem"],[role="row"]';

      // Whole words only: "ad" must not match inside "bad". Works for any alphabet, ignores upper/lower case.
      function wordRegex(text, all) {
        const body = text.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&').replace(/ /g, '\\s+');
        try {
          return new RegExp('(?<![\\p{L}\\p{N}_])' + body + '(?![\\p{L}\\p{N}_])', all ? 'giu' : 'iu');
        } catch (_) {
          return new RegExp('\\b' + body + '\\b', all ? 'gi' : 'i');
        }
      }

      // Same match, plus the spaces around it, for taking a word out of a sentence cleanly.
      function stripRegex(text) {
        const body = text.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&').replace(/ /g, '\\s+');
        try {
          return new RegExp('([ \\t\\u00a0]*)(?<![\\p{L}\\p{N}_])' + body + '(?![\\p{L}\\p{N}_])([ \\t\\u00a0]*)', 'giu');
        } catch (_) {
          return new RegExp('([ \\t]*)\\b' + body + '\\b([ \\t]*)', 'gi');
        }
      }

      // Put every removed word back (before a fresh read of the page, or when a word is switched off).
      function restoreStripped() {
        for (const [node, rec] of stripped) if (node.isConnected && node.nodeValue === rec.out) node.nodeValue = rec.orig;
        stripped.clear();
        peekRanges = [];
        peeked = new WeakSet();
        wordScan.textHits = new Map();
        wordScan.textEls = new Map();
        paintPeekRanges();
      }

      function paintPeekRanges() {
        try {
          if (!window.CSS || !CSS.highlights || typeof Highlight !== 'function') return;
          if (peekRanges.length) CSS.highlights.set('kv-peek', new Highlight(...peekRanges));
          else CSS.highlights.delete('kv-peek');
        } catch (_) {}
      }

      function noteTextHit(w, node, n) {
        wordScan.textHits.set(w.id, (wordScan.textHits.get(w.id) || 0) + n);
        if (!wordScan.textEls.has(w.id)) wordScan.textEls.set(w.id, new Set());
        if (node.parentElement) wordScan.textEls.get(w.id).add(node.parentElement);
      }

      // "Remove just the word": edit the text itself and leave the element alone. While peeking, the
      // words stay and are tinted green instead.
      function stripWords(node, words) {
        const cur = node.nodeValue;
        if (ui.peek) {
          if (peeked.has(node)) return;
          peeked.add(node);
          for (const w of words) {
            let n = 0;
            for (const m of cur.matchAll(w.all)) {
              const r = document.createRange();
              r.setStart(node, m.index);
              r.setEnd(node, m.index + m[0].length);
              peekRanges.push(r);
              n++;
            }
            if (n) noteTextHit(w, node, n);
          }
          paintPeekRanges();
          return;
        }
        let out = cur;
        for (const w of words) {
          let n = 0;
          out = out.replace(w.strip, (m, a, b, at, whole) => {
            n++;
            if (a && b) return ' ';
            if (!b && /[.,;:!?)\]]/.test(whole[at + m.length] || '')) return ''; // "likes English." becomes "likes."
            return a || b;
          });
          if (n) noteTextHit(w, node, n);
        }
        if (out === cur) return;
        const rec = stripped.get(node);
        stripped.set(node, { orig: rec && rec.out === cur ? rec.orig : cur, out });
        node.nodeValue = out;
        if (stripped.size > 4000) for (const k of stripped.keys()) if (!k.isConnected) stripped.delete(k);
      }

      // Rebuild the list of active words. If it changed (or force is set), the whole page is read again.
      function syncWords(force) {
        if (dead) return;
        const live = liveWords();
        let sig = live.map((w) => w.id + '=' + w.text + (w.act === 'text' ? '~' : '')).join('\n');
        if (sig && ui.peek && live.some((w) => w.act === 'text')) sig += '\npeek';
        if (!sig && !wordScan.sig) return;
        if (sig === wordScan.sig && !force) return;
        wordScan.sig = sig;
        wordScan.active = live.map((w) => ({ id: w.id, text: w.text, act: w.act === 'text' ? 'text' : 'item', pre: w.text.toLowerCase().split(' ')[0], re: wordRegex(w.text, false), all: wordRegex(w.text, true), strip: stripRegex(w.text) }));
        for (const el of qsa('[data-kv-word]')) el.removeAttribute('data-kv-word');
        restoreStripped();
        if (!wordScan.active.length) {
          if (wordScan.obs) {
            wordScan.obs.disconnect();
            wordScan.obs = null;
          }
          return;
        }
        const root = document.documentElement;
        if (!root) return;
        wordScan.pageAt = 0;
        scanForWords(document.body || root);
        if (!wordScan.obs) {
          // Called as content arrives, before the browser paints it, so a match never flashes on screen.
          wordScan.obs = new MutationObserver(onWordMutations);
          wordScan.obs.observe(root, { childList: true, subtree: true, characterData: true });
        }
      }

      function onWordMutations(records) {
        const roots = new Set();
        for (const rec of records) {
          if (rec.type === 'characterData') {
            if (rec.target.parentElement) roots.add(rec.target.parentElement);
            continue;
          }
          for (const n of rec.addedNodes) {
            if (n.nodeType === 1) roots.add(n);
            else if (n.nodeType === 3 && n.parentElement) roots.add(n.parentElement);
          }
        }
        for (const el of roots) {
          if (!el.isConnected) continue;
          let covered = false; // an ancestor in the same batch already includes this one
          for (let a = el.parentElement; a && !covered; a = a.parentElement) covered = roots.has(a);
          if (!covered) scanForWords(el);
        }
      }

      // The text of an element if it is short, else null. Stops reading as soon as it is too long.
      function shortText(el, max) {
        let out = '';
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          out += n.nodeValue;
          if (out.length > max) return null;
        }
        return out;
      }

      // Which parts of the page are read: never scripts, form fields, text being edited, or Kit's own interface.
      function wordFilter(node) {
        if (node.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        if (SKIP_TAGS.has(node.localName) || isKitEl(node) || node.hasAttribute('data-kv-word')) return NodeFilter.FILTER_REJECT;
        const editable = node.getAttribute('contenteditable');
        return editable !== null && editable !== 'false' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }

      function scanForWords(root) {
        const active = wordScan.active;
        if (!active.length || !root || root.nodeType !== 1 || isKitEl(root)) return;
        if (root.closest(SKIP_SEL) || root.closest('[data-kv-word]')) return;
        // A small piece may be half of a split word, so read it together with its small surroundings.
        for (let up = 0; up < 3 && shortText(root, 200) !== null; up++) {
          const parent = root.parentElement;
          if (!parent || isOffLimits(parent) || shortText(parent, 200) === null) break;
          root = parent;
        }
        scanLabels(root, active);
        const text = root.textContent;
        if (!text) return;
        const low = text.toLowerCase();
        const cands = active.filter((w) => low.includes(w.pre)); // cheap first check; most content stops here
        if (!cands.length) return;
        const itemCands = cands.filter((w) => w.act !== 'text'); // these hide the whole item
        const textCands = cands.filter((w) => w.act === 'text'); // these only take the word out

        const direct = new Map();
        const loose = [];
        const toStrip = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: wordFilter });
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const v = n.nodeValue;
          let hit = null;
          if (v.length >= 2) for (const w of itemCands) if (w.re.test(v)) {
            hit = w;
            break;
          }
          if (hit) {
            direct.set(hit, (direct.get(hit) || 0) + (v.match(hit.all) || []).length);
            tagItem(n.parentElement, hit);
          } else {
            if (v.length >= 2 && textCands.some((w) => w.re.test(v))) toStrip.push(n);
            if (v.length <= 200 && /\S/.test(v)) loose.push(n);
          }
        }
        for (const n of toStrip) if (n.isConnected && !(n.parentElement && n.parentElement.closest('[data-kv-word]'))) stripWords(n, textCands);

        // A word can be split across tags ("Spon" + "sored"). Look for that only when the text as a
        // whole holds more matches than its pieces did.
        if (!itemCands.some((w) => (text.match(w.all) || []).length > (direct.get(w) || 0))) return;
        const tried = new Set();
        for (const n of loose) {
          if (!n.isConnected || !n.parentElement || n.parentElement.closest('[data-kv-word]')) continue;
          for (let a = n.parentElement, up = 0; a && up < 4 && !tried.has(a); a = a.parentElement, up++) {
            tried.add(a);
            const t = shortText(a, 200);
            if (t === null) break;
            const hit = itemCands.find((w) => w.re.test(t));
            if (hit) {
              // (Not in the old Vanish script, where this was a fault: a small list that already holds a hidden
              // item has that item's word in its text too. That is no reason to hide the whole list.)
              if (!a.querySelector('[data-kv-word]')) tagItem(a, hit);
              break;
            }
            if (a === root) break;
          }
        }
      }

      const isOffLimits = (el) => el === document.documentElement || el === document.body || isKitEl(el) || el.localName === 'main' || el.getAttribute('role') === 'main';
      const plainClasses = (el) => Array.from(el.classList).filter((c) => !looksGenerated(c) && !STATE_RE.test(c));

      function pageTextLength() {
        const now = Date.now();
        if (now - wordScan.pageAt > 2000) {
          wordScan.pageChars = document.body ? document.body.textContent.length : 0;
          wordScan.pageAt = now;
        }
        return wordScan.pageChars;
      }
      // Never hide something that holds most of the page.
      function tooBig(el) {
        const total = pageTextLength();
        return total > 2000 && el.textContent.length > total / 2;
      }

      // One of several alike things in a row: a post in a feed, a row in a table, a card in a grid.
      function isRepeatingItem(el) {
        if (matches(el, ITEM_SEL)) return true;
        const p = el.parentElement;
        if (!p) return false;
        const mine = plainClasses(el);
        let alike = 0;
        for (const sib of p.children) {
          if (sib === el || sib.localName !== el.localName) continue;
          const theirs = plainClasses(sib);
          if (mine.length ? mine.some((c) => theirs.includes(c)) : !theirs.length) alike++;
          if (alike >= 2) break;
        }
        // While the page is still arriving, later siblings may not exist yet, so one alike sibling is enough.
        if (alike < (document.readyState === 'loading' ? 1 : 2)) return false;
        const d = getComputedStyle(el).display;
        return d !== 'inline' && d !== 'contents';
      }

      // Labels count as mentions too: a tooltip, a screen-reader label, a picture's description.
      function scanLabels(root, active) {
        for (const w of active) {
          if (w.act === 'text') continue;
          const q = '[title*=' + str(w.pre) + ' i],[aria-label*=' + str(w.pre) + ' i],[alt*=' + str(w.pre) + ' i]';
          const check = (el) => {
            if (isOffLimits(el) || SKIP_TAGS.has(el.localName) || el.closest('[data-kv-word]') || el.closest(SKIP_SEL)) return;
            const label = (el.getAttribute('title') || '') + '\n' + (el.getAttribute('aria-label') || '') + '\n' + (el.getAttribute('alt') || '');
            if (w.re.test(label)) tagItem(el, w);
          };
          try {
            if (root.matches(q)) check(root);
            for (const el of root.querySelectorAll(q)) check(el);
          } catch (_) {}
        }
      }

      // In a table, is this row one record (rank, title, date: hide the row), or a line of separate
      // slots like the days of a calendar (hide only the thing inside the cell)?
      function rowIsRecord(cell) {
        const row = cell.parentElement;
        if (!row) return false;
        const sig = (c) => {
          const k = c.firstElementChild;
          return k ? { tag: k.localName, cls: plainClasses(k) } : { tag: '#text', cls: [] };
        };
        const mine = sig(cell);
        const others = Array.from(row.children).filter((c) => c !== cell && (c.localName === 'td' || c.localName === 'th') && c.textContent.trim());
        if (!others.length) return false;
        const alike = (o) => o.tag === mine.tag && (mine.cls.length ? mine.cls.some((c) => o.cls.includes(c)) : !o.cls.length);
        return !others.some((c) => alike(sig(c)));
      }

      // From the text that matched, find the thing to hide: the nearest repeating item, else the nearest block.
      function itemFor(start) {
        let block = null;
        let prev = null;
        for (let el = start, up = 0; el && up < 10 && !isOffLimits(el); prev = el, el = el.parentElement, up++) {
          if (el.localName === 'td' || el.localName === 'th') {
            if (rowIsRecord(el)) continue; // the row is the item; it is judged on the next step up
            return prev && !tooBig(prev) ? prev : el; // a calendar-style slot: hide what is in it, never the cell
          }
          if (isRepeatingItem(el)) {
            if (!tooBig(el)) return el;
            break;
          }
          if (!block) {
            const d = getComputedStyle(el).display;
            if (d && d.indexOf('inline') !== 0 && d !== 'contents') block = el;
          }
        }
        return block && !tooBig(block) ? block : null;
      }

      function tagItem(start, word) {
        if (!start || start.closest('[data-kv-word]')) return;
        const item = itemFor(start);
        if (item) item.setAttribute('data-kv-word', word.id);
      }

      const wordHits = (id) => (okId(id) ? qsa('[data-kv-word="' + id + '"]').concat(Array.from(wordScan.textEls.get(id) || []).filter((el) => el.isConnected)) : []);
      const wordCount = (word) => (word.act === 'text' ? wordScan.textHits.get(word.id) || 0 : qsa('[data-kv-word="' + word.id + '"]').length);

      /* ══════════════════════════════════════════════════════════════════════
         5. Hide mode, edit mode and focus mode
         All three share one "picker": a highlight follows the cursor and a click acts on what it shows.
         Hide mode saves a rule, edit mode selects the element for the tools, focus mode keeps only it.
         While a mode is on, the tool holds Kit's "mode" (ctx.modal): Kit hands it every real key
         press, mouse move and click first, and takes them back when the mode ends.
         ══════════════════════════════════════════════════════════════════════ */
      function climb(el, n) {
        while (n-- > 0 && el.parentElement && !isRootEl(el.parentElement)) el = el.parentElement;
        return el;
      }

      // What the cursor is "on". Frames are click-through while picking, so find one under the cursor by hand.
      function baseAt(el, x, y) {
        if (!el || el.nodeType !== 1) el = document.documentElement;
        if (isKitEl(el)) return null;
        for (const f of el.querySelectorAll('iframe,embed,object')) {
          const r = f.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return f;
        }
        if (isRootEl(el)) return null;
        while (el.ownerSVGElement) el = el.ownerSVGElement; // a whole icon, not one stroke of it
        return el;
      }

      // Is this element already covered by a saved hide rule? (Happens while peeking, and for blurred items.)
      function ruleCovering(el) {
        let best = null;
        for (const rule of liveRules()) {
          if (rule.mode === 'style') continue; // restyled is not hidden
          let hit = null;
          try {
            hit = el.closest(rule.sel);
          } catch (_) {}
          if (hit && (!best || best.el.contains(hit))) best = { rule, el: hit };
        }
        return best;
      }

      function computeCur() {
        picker.cur = null;
        if (edit.typing || (picker.mode === 'focus' && focused.el)) return;
        const base = picker.base;
        if (!base || !base.isConnected) return;
        const el = climb(base, picker.depth);
        if (isRootEl(el)) return;

        if (picker.mode === 'edit') {
          picker.cur = { kind: 'edit', el, sel: uniqueSelector(el), els: [el], options: [] };
          return;
        }
        if (picker.mode === 'focus') {
          picker.cur = { kind: 'only', el, sel: uniqueSelector(el), els: [el], options: [], tag: 'Click to keep only this' };
          return;
        }

        // Things hidden by a word, or hidden "for now", show up while peeking. A click brings them back.
        const marked = el.closest('[data-kv-word],[data-kv-temp]');
        if (marked && marked.hasAttribute('data-kv-temp')) {
          picker.cur = { kind: 'keep', what: 'temp', el: marked, sel: '', label: 'Hidden for now', els: [marked], options: [] };
          return;
        }
        if (marked) {
          const id = marked.getAttribute('data-kv-word');
          const found = locateWord(id);
          const text = found ? found.word.text : '';
          const els = wordHits(id);
          picker.cur = { kind: 'keep', what: 'word', wordId: id, text, el: marked, sel: '', label: 'Hidden by the word “' + text + '”', tag: 'Click to stop hiding “' + text + '”', els: els.length ? els : [marked], options: [] };
          return;
        }

        const hit = ruleCovering(el);
        if (hit) {
          picker.cur = { kind: 'keep', el: hit.el, rule: hit.rule, sel: hit.rule.sel, els: qsa(hit.rule.sel), options: [] };
          return;
        }

        const options = [{ label: 'Just this', sel: uniqueSelector(el), n: 1 }];
        const near = nearSelector(el);
        const nearN = matches(el, near) ? count(near) : 0;
        if (nearN > 1) options.push({ label: 'Similar nearby', sel: near, n: nearN });
        const kind = kindOf(el);
        if (kind.strong) {
          const n = count(kind.sel);
          if (n > Math.max(1, nearN)) options.push({ label: 'All like it', sel: kind.sel, n });
        }
        const opt = options[Math.min(picker.breadth, options.length - 1)];
        let els = qsa(opt.sel).filter((x) => !isRootEl(x));
        if (!els.includes(el)) els = [el];
        picker.cur = { kind: 'hide', el, sel: opt.sel, els, options, opt };
      }

      // A click (or Enter) on what is highlighted. forNow = Shift was held.
      function commit(forNow) {
        const cur = picker.cur;
        if (!cur) return;
        if (cur.kind === 'edit') return selectForEdit(cur.el);
        if (cur.kind === 'only') return applyFocus(cur.el);
        const rects = cur.els.slice(0, 40).map((el) => el.getBoundingClientRect());
        if (cur.kind === 'keep') {
          if (cur.what === 'temp') {
            cur.el.removeAttribute('data-kv-temp');
            refresh();
            toast('Brought back');
          } else if (cur.what === 'word') {
            removeWord(cur.wordId);
            toast('Stopped hiding “' + cur.text + '”', { label: 'Undo', run: undo });
          } else {
            removeRule(cur.rule.id);
            toast('Brought back', { label: 'Undo', run: undo });
          }
          poof(rects, 'keep');
        } else {
          const n = cur.els.length;
          // A rule for one element also keeps backup descriptions and a fingerprint, so it can repair itself later.
          const extra = n === 1 && cur.opt === cur.options[0] ? { alt: altSelectors(cur.el, cur.sel), fp: fingerprint(cur.el) } : null;
          if (forNow) hideForNow(cur.els, cur.sel, extra);
          else {
            addRule(cur.sel, extra);
            toast((n > 1 ? 'Hid ' + n + ' elements' : 'Hidden') + (ui.peek ? ' (still shown while you peek)' : ''), { label: 'Undo', run: undo });
          }
          poof(rects, 'hide');
        }
        picker.breadth = 0;
        picker.depth = 0;
        picker.base = baseAt(document.elementFromPoint(picker.x, picker.y), picker.x, picker.y);
        picker.dirty = true;
        tick();
      }

      // Shift+click: hidden until the page is reloaded, nothing saved.
      function hideForNow(els, sel, extra) {
        for (const el of els) el.setAttribute('data-kv-temp', '');
        marks.temp = true;
        refresh();
        const back = () => {
          for (const el of els) el.removeAttribute('data-kv-temp');
        };
        toast(
          els.length > 1 ? 'Hid ' + els.length + ' elements until you reload' : 'Hidden until you reload',
          {
            label: 'Always hide',
            run: () => {
              back();
              addRule(sel, extra);
              toast('Saved. It stays hidden from now on.', { label: 'Undo', run: undo });
            },
          },
          {
            label: 'Undo',
            run: () => {
              back();
              refresh();
            },
          }
        );
      }

      function widen() {
        if (!picker.base) return;
        if (climb(picker.base, picker.depth + 1) !== climb(picker.base, picker.depth)) picker.depth++;
        picker.dirty = true;
        tick();
      }
      function narrow() {
        if (picker.depth > 0) picker.depth--;
        picker.dirty = true;
        tick();
      }
      function cycleBreadth() {
        const cur = picker.cur;
        if (!cur || cur.kind !== 'hide' || cur.options.length < 2) return;
        picker.breadth = (cur.options.indexOf(cur.opt) + 1) % cur.options.length;
        picker.dirty = true;
        tick();
      }

      function startPicker(mode) {
        if (dead) return;
        mode = mode === 'edit' || mode === 'focus' ? mode : 'hide';
        if (picker.on && picker.mode === mode) return;
        ensureUi();
        if (picker.on) leaveMode();
        picker.on = true;
        picker.mode = mode;
        picker.base = null;
        picker.cur = null;
        picker.depth = 0;
        picker.breadth = 0;
        // From here until the mode ends, Kit hands keys, mouse moves and clicks to this tool first.
        if (!picker.release) {
          picker.release = ctx.modal({ key: onModeKey, pointer: onPointer, move: onMove });
          window.addEventListener('wheel', onWheel, { capture: true, passive: false });
        }
        refresh();
      }
      // Tidy up whatever the current mode left on the page.
      function leaveMode() {
        finishTyping();
        edit.el = null;
        edit.sel = '';
        clearFocus();
      }
      function stopPicker() {
        if (!picker.on) return;
        leaveMode();
        picker.on = false;
        picker.cur = null;
        picker.base = null;
        dropMode();
        if (!ctx.menuOpen()) ui.peek = false;
        refresh();
        tick();
      }
      // Hand the keyboard and mouse back to Kit and the page.
      function dropMode() {
        if (picker.release) picker.release();
        picker.release = null;
        window.removeEventListener('wheel', onWheel, { capture: true });
      }
      const togglePicker = () => (picker.on && picker.mode === 'hide' ? stopPicker() : startPicker('hide'));
      // From the menu: turning a mode on gets the menu out of the way; turning it off leaves the menu open.
      function toggleMode(mode) {
        if (dead) return;
        if (picker.on && picker.mode === mode) return stopPicker();
        ctx.closeMenu();
        startPicker(mode);
      }

      // Esc backs out one step at a time.
      function backOut() {
        if (edit.typing) return finishTyping();
        if (picker.mode === 'edit' && edit.el) return deselect();
        if (picker.mode === 'focus' && focused.el) return clearFocus();
        stopPicker();
      }

      /* ---- edit mode ---- */
      function selectForEdit(el) {
        finishTyping();
        edit.el = el;
        edit.sel = uniqueSelector(el);
        picker.dirty = true;
        renderBar();
        tick();
      }
      function deselect() {
        finishTyping();
        edit.el = null;
        edit.sel = '';
        picker.dirty = true;
        renderBar();
        tick();
      }

      function styleRule(sel) {
        const b = bucket(HOST);
        return (b && sel && b.rules.find((r) => r.mode === 'style' && r.sel === sel && !r.path)) || null;
      }

      // Every restyle goes through here, and through cleanStyle, before it is saved.
      function restyle(sel, tweak) {
        if (!sel || !validSel(sel)) return;
        change(() => {
          const b = bucket(HOST, true);
          const r = b.rules.find((x) => x.mode === 'style' && x.sel === sel && !x.path);
          const st = Object.assign({}, (r && r.style) || {});
          tweak(st);
          const clean = cleanStyle(st);
          if (!clean) {
            if (r) b.rules.splice(b.rules.indexOf(r), 1);
          } else if (r) {
            r.style = clean;
            r.on = true;
          } else b.rules.push({ id: uid(), sel, mode: 'style', style: clean, on: true, at: Date.now() });
        });
      }

      function zoomBy(step) {
        if (!edit.el) return;
        restyle(edit.sel, (st) => {
          st.zoom = Math.min(2.5, Math.max(0.5, Math.round(((st.zoom || 1) + step) * 10) / 10));
        });
      }
      function toggleDim() {
        if (!edit.el) return;
        restyle(edit.sel, (st) => {
          if (st.opacity) delete st.opacity;
          else st.opacity = 0.4;
        });
      }

      function rgbToHex(c) {
        const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(c || '');
        if (!m || Number(m[4]) === 0) return null;
        return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
      }
      // Opens the browser's own color chooser. It is asked for directly (showPicker), never by a made-up click.
      function pickColor(key) {
        if (!edit.el) return;
        const r = styleRule(edit.sel);
        const cs = getComputedStyle(edit.el);
        ui.color._key = key;
        ui.color.value = (r && r.style && r.style[key]) || rgbToHex(key === 'color' ? cs.color : cs.backgroundColor) || '#ffffff';
        if (!ctx.ui.pick(ui.color)) toast('This browser would not open its color chooser from here');
      }
      function onColor() {
        const key = ui.color._key;
        const value = ui.color.value;
        if (edit.el && (key === 'color' || key === 'background')) {
          restyle(edit.sel, (st) => {
            st[key] = value;
          });
        }
      }

      // The nearest thing, from here upward, that follows you down the page.
      function stuckAncestor(el) {
        for (let a = el; a && !isRootEl(a); a = a.parentElement) {
          const pos = getComputedStyle(a).position;
          if (pos === 'fixed' || pos === 'sticky') return { el: a, to: pos === 'fixed' ? 'absolute' : 'relative' };
        }
        return null;
      }
      function unstick() {
        const stuck = edit.el && stuckAncestor(edit.el);
        if (!stuck) return;
        restyle(uniqueSelector(stuck.el), (st) => {
          st.position = stuck.to;
        });
        toast('Unstuck. It now scrolls away with the page.', { label: 'Undo', run: undo });
      }

      function hideSelected() {
        const el = edit.el;
        const sel = edit.sel;
        if (!el) return;
        const extra = { alt: altSelectors(el, sel), fp: fingerprint(el) };
        const rect = el.getBoundingClientRect();
        deselect();
        addRule(sel, extra);
        poof([rect], 'hide');
        toast('Hidden', { label: 'Undo', run: undo });
      }

      // Put the selection back the way the site made it: saved style changes off, typed text undone.
      function resetSelected() {
        const el = edit.el;
        if (!el) return;
        finishTyping();
        const kids = edit.orig.get(el);
        if (kids) {
          el.replaceChildren(...kids);
          edit.orig.delete(el);
        }
        const mine = (r) => r.mode === 'style' && matches(el, r.sel);
        const holds = (r) => r.mode === 'style' && r.style && r.style.position && qsa(r.sel).some((m) => m !== el && m.contains(el));
        const ids = rulesHere()
          .map((x) => x.rule)
          .filter((r) => mine(r) || holds(r))
          .map((r) => r.id);
        if (ids.length) {
          change(() => {
            for (const id of ids) {
              const f = locate(id);
              if (!f) continue;
              if (matches(el, f.rule.sel)) db.sites[f.host].rules.splice(f.i, 1);
              else {
                const st = Object.assign({}, f.rule.style);
                delete st.position; // an "unstick" on something this sits inside
                const clean = cleanStyle(st);
                if (clean) f.rule.style = clean;
                else db.sites[f.host].rules.splice(f.i, 1);
              }
            }
          });
        }
        toast(ids.length || kids ? 'Reset' : 'Nothing to reset here');
        renderBar();
      }

      // "Edit text": type straight into the page. Not saved; a reload brings the original back.
      function startTyping() {
        const el = edit.el;
        if (!el) return;
        if (edit.typing === el) return finishTyping();
        finishTyping();
        if (!edit.orig.has(el)) edit.orig.set(el, Array.from(el.childNodes).map((n) => n.cloneNode(true)));
        edit.wasEditable = el.getAttribute('contenteditable');
        el.contentEditable = 'plaintext-only';
        if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
        el.setAttribute('data-kv-typing', '');
        edit.typing = el;
        picker.cur = null;
        syncCss();
        renderBar();
        tick();
        el.focus({ preventScroll: true });
        try {
          const range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
          const picked = window.getSelection();
          picked.removeAllRanges();
          picked.addRange(range);
        } catch (_) {}
      }
      function finishTyping() {
        const el = edit.typing;
        if (!el) return;
        edit.typing = null;
        if (edit.wasEditable === null) el.removeAttribute('contenteditable');
        else el.setAttribute('contenteditable', edit.wasEditable);
        el.removeAttribute('data-kv-typing');
        if (typeof el.blur === 'function') el.blur();
        picker.dirty = true;
        syncCss();
        renderBar();
        tick();
      }

      /* ---- focus mode ---- */
      function clearFocusMarks() {
        for (const el of qsa('[data-kv-focus],[data-kv-focus-path]')) {
          el.removeAttribute('data-kv-focus');
          el.removeAttribute('data-kv-focus-path');
        }
      }
      // Keep this one thing: it and everything it sits inside are tagged, and the stylesheet hides the rest.
      function applyFocus(el) {
        clearFocusMarks();
        el.setAttribute('data-kv-focus', '');
        for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) a.setAttribute('data-kv-focus-path', '');
        focused.el = el;
        if (barAtTop()) moveBar(false); // the kept part moves to the top of the window, so the bar belongs at the bottom
        clearInterval(focused.watch);
        focused.watch = setInterval(() => {
          if (focused.el && !focused.el.isConnected) clearFocus();
        }, 700);
        picker.cur = null;
        refresh();
        try {
          el.scrollIntoView({ block: 'start' });
        } catch (_) {}
      }
      function clearFocus() {
        if (!focused.el) return;
        clearInterval(focused.watch);
        focused.el = null;
        clearFocusMarks();
        refresh();
      }
      // The menu's focus button: start the mode, or leave it (which also un-focuses).
      function toggleFocus() {
        if (picker.on && picker.mode === 'focus') return stopPicker();
        toggleMode('focus');
      }

      function onMove(e) {
        if (!picker.on) return;
        picker.x = e.clientX;
        picker.y = e.clientY;
        if (edit.typing || (picker.mode === 'focus' && focused.el)) return;
        const base = fromUi(e) ? null : baseAt(evTarget(e), e.clientX, e.clientY);
        if (base !== picker.base) {
          // If you widened the selection, keep it while the cursor stays inside it.
          const held = picker.depth > 0 && picker.cur && picker.cur.kind !== 'keep' ? picker.cur.el : null;
          picker.base = base;
          picker.depth = 0;
          if (held && base && held !== base && held.contains(base)) {
            let d = 0;
            for (let n = base; n && n !== held; n = n.parentElement) d++;
            picker.depth = d;
          }
          picker.dirty = true;
        }
        tick();
      }

      // While picking, the page must not react to your clicks (no links followed, no menus opened).
      function onPointer(e) {
        if (!picker.on || fromUi(e)) return;
        if (picker.mode === 'focus' && focused.el) return; // focused: the page is yours to use again
        if (edit.typing) {
          const t = evTarget(e);
          if (t && t.nodeType === 1 && edit.typing.contains(t)) {
            evStopNow(e); // the caret moves, the site hears nothing
            return;
          }
          if (e.type === 'pointerdown' || e.type === 'mousedown') {
            finishTyping();
            picker.base = baseAt(t, e.clientX, e.clientY);
            picker.depth = 0;
            picker.dirty = false;
            computeCur();
            renderBar();
          }
        }
        evStopNow(e);
        if (e.type !== 'pointerdown' && e.type !== 'pointerup') evPrevent(e);
        if (e.type === 'click' && e.button === 0) commit(e.shiftKey);
      }

      // Alt and the scroll wheel grow and shrink the selection. This listener exists only while a mode is on.
      let wheelAcc = 0;
      let wheelAt = 0;
      function onWheel(e) {
        if (!e.isTrusted) return; // made up by a script: not ours
        if (!picker.on || !e.altKey || fromUi(e) || edit.typing || (picker.mode === 'focus' && focused.el)) return;
        evPrevent(e);
        evStopNow(e);
        wheelAcc += e.deltaY;
        const now = Date.now();
        if (Math.abs(wheelAcc) < 40 || now - wheelAt < 140) return;
        wheelAt = now;
        if (wheelAcc < 0) widen();
        else narrow();
        wheelAcc = 0;
      }

      /* ══════════════════════════════════════════════════════════════════════
         6. Clearing pop-ups
         One button for sign-up walls, cookie banners and the like: hide whatever is covering the
         screen, and undo the "no scrolling" lock such pop-ups put on the page. Nothing is saved
         unless you choose "Always hide".
         ══════════════════════════════════════════════════════════════════════ */
      const DIALOG_SEL = 'dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"]';

      function isPopup(el, vw, vh, pageChars) {
        const cs = getComputedStyle(el);
        const dialog = matches(el, DIALOG_SEL);
        if (cs.position !== 'fixed' && !dialog) return false;
        if (cs.display === 'none' || cs.visibility === 'hidden' || el.hasAttribute('data-kv-temp')) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
        // The page itself can be "fixed" on some sites. Never treat that as a pop-up.
        if (matches(el, 'main,[role="main"]') || el.querySelector('main,[role="main"]')) return false;
        if (pageChars > 2000 && el.textContent.length > pageChars / 2) return false;
        const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
        const hgt = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
        const share = (w * hgt) / (vw * vh);
        const top = r.top <= 4;
        const bottom = r.bottom >= vh - 4;
        const left = r.left <= 4;
        const right = r.right >= vw - 4;
        if (!dialog) {
          if (top && !bottom && r.height < 140) return false; // a site header
          if (left !== right && r.height >= vh * 0.9 && r.width < vw * 0.4) return false; // a side menu
        }
        return dialog || share >= 0.25 || (bottom && !top && r.width >= vw * 0.5);
      }

      // Undo the usual ways a pop-up freezes the page behind it. Touches only what is actually locked.
      function unlockPage(removed) {
        const html = document.documentElement;
        const body = document.body;
        if (!body) return false;
        const locked = (el) => /^(hidden|clip)$/.test(getComputedStyle(el).overflowY);
        const tokens = [];
        if ((locked(html) || locked(body)) && (removed || html.scrollHeight > window.innerHeight + 4)) tokens.push('scroll');
        const bcs = getComputedStyle(body);
        let scrollBack = null;
        if (bcs.position === 'fixed') {
          tokens.push('fixed');
          const top = parseFloat(bcs.top);
          if (top < 0) scrollBack = -top;
        }
        let did = tokens.length > 0;
        if (did) html.setAttribute('data-kv-unlock', tokens.join(' '));
        const pageChars = pageTextLength();
        for (const el of [body].concat(Array.from(body.children))) {
          if (isKitEl(el) || el.hasAttribute('data-kv-temp')) continue;
          const cs = getComputedStyle(el);
          const t = [];
          if (/blur\(/.test(cs.filter)) t.push('blur');
          if (cs.userSelect === 'none') t.push('us');
          // Clicks are switched back on only for the page itself, not for small click-through decorations.
          if (cs.pointerEvents === 'none' && (el === body || matches(el, 'main,[role="main"]') || el.querySelector('main,[role="main"]') || el.textContent.length > pageChars / 3)) t.push('pe');
          if (t.length) {
            el.setAttribute('data-kv-unblock', t.join(' '));
            did = true;
          }
          if (el !== body && el.inert) {
            el.inert = false;
            popped.inert.push(el);
            did = true;
          }
        }
        if (did) {
          marks.unlock = true;
          syncCss();
          if (scrollBack !== null) window.scrollTo(0, scrollBack);
        }
        return did;
      }

      function undoPopups() {
        for (const it of popped.items) it.el.removeAttribute('data-kv-temp');
        for (const el of popped.inert) el.inert = true;
        for (const el of qsa('[data-kv-unblock]')) el.removeAttribute('data-kv-unblock');
        if (document.documentElement) document.documentElement.removeAttribute('data-kv-unlock');
        popped.items = [];
        popped.inert = [];
        refresh();
      }

      function clearPopups() {
        if (dead) return;
        ensureUi();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const m = 12;
        const points = [
          [vw / 2, vh / 2],
          [vw / 2, m],
          [vw / 2, vh - m],
          [m, vh / 2],
          [vw - m, vh / 2],
          [m, m],
          [vw - m, m],
          [m, vh - m],
          [vw - m, vh - m],
        ];
        const pageChars = pageTextLength();
        const seen = new Set();
        const found = [];
        for (const pt of points) {
          for (const hit of document.elementsFromPoint(pt[0], pt[1])) {
            if (isKitEl(hit)) continue;
            for (let el = hit; el && !isRootEl(el) && !seen.has(el); el = el.parentElement) {
              seen.add(el);
              if (isPopup(el, vw, vh, pageChars)) found.push(el);
            }
          }
        }
        const outer = found.filter((a) => !found.some((b) => b !== a && b.contains(a)));
        popped.items = outer.map((el) => ({ el, sel: uniqueSelector(el) }));
        popped.inert = [];
        for (const it of popped.items) it.el.setAttribute('data-kv-temp', '');
        if (outer.length) marks.temp = true;
        const unlocked = unlockPage(outer.length);
        refresh();

        const n = outer.length;
        if (!n && !unlocked) return toast('No pop-up found. Use hide mode to click it away.');
        const sels = popped.items.map((it) => it.sel);
        const text = n ? 'Removed ' + plural(n, 'pop-up') + (unlocked ? ' and unlocked scrolling' : '') : 'Unlocked scrolling';
        toast(
          text,
          n
            ? {
                label: 'Always hide',
                run: () => {
                  for (const it of popped.items) it.el.removeAttribute('data-kv-temp');
                  popped.items = [];
                  addRules(sels);
                  toast('Saved. ' + (n > 1 ? 'They stay' : 'It stays') + ' hidden from now on.', { label: 'Undo', run: undo });
                },
              }
            : null,
          { label: 'Undo', run: undoPopups }
        );
      }

      /* ══════════════════════════════════════════════════════════════════════
         7. Rules that repair themselves
         Sites rename things. A rule made by clicking one element also keeps backup descriptions of it
         and a fingerprint (its text and size). If the rule stops matching and a backup finds what is
         clearly the same element on the same page, the rule switches to the backup. When in doubt it
         does nothing: a broken rule is better than hiding the wrong thing.
         ══════════════════════════════════════════════════════════════════════ */
      const closeTo = (now, then) => typeof then === 'number' && then > 0 && Math.abs(now - then) <= then * 0.15;

      function repairRules() {
        if (dead) return;
        const b = bucket(HOST);
        if (!b) return;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const fixes = [];
        for (const r of b.rules) {
          if (r.on === false || r.mode === 'style' || !r.fp || !Array.isArray(r.alt) || !r.alt.length) continue;
          if (r.fp.path !== location.pathname || (r.path && r.path !== location.pathname)) continue;
          if (!validSel(r.sel) || count(r.sel) !== 0) continue; // still working, or not something we can judge
          let target = null;
          let via = '';
          let clash = false;
          for (const a of r.alt) {
            if (!validSel(a)) continue;
            const found = qsa(a);
            if (found.length !== 1) continue;
            if (target && found[0] !== target) clash = true; // the backups disagree: do nothing
            if (!target) {
              target = found[0];
              via = a;
            }
          }
          if (!target || clash) continue;
          if (isOffLimits(target) || target.localName !== r.fp.tag) continue;
          const rect = target.getBoundingClientRect();
          const w = Math.max(0, Math.min(rect.right, vw) - Math.max(rect.left, 0));
          const hgt = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
          if (w * hgt > vw * vh * 0.6) continue;
          const txt = typeof r.fp.txt === 'string' ? r.fp.txt : null;
          let same = false;
          if (txt && txt.length >= 12) same = normText(target).indexOf(txt) === 0;
          else if (txt === '') same = closeTo(rect.width, r.fp.w) && closeTo(rect.height, r.fp.h);
          if (same) fixes.push({ id: r.id, to: via });
        }
        if (!fixes.length) return;
        change(() => {
          for (const fix of fixes) {
            const f = locate(fix.id);
            if (!f) continue;
            f.rule.healedFrom = f.rule.sel;
            f.rule.sel = fix.to;
            f.rule.alt = f.rule.alt.filter((a) => a !== fix.to);
          }
        });
        toast('Repaired ' + plural(fixes.length, 'rule') + ' after this site changed', { label: 'Undo', run: undo });
      }

      let repairTimer = 0;
      function repairSoon() {
        clearTimeout(repairTimer);
        repairTimer = setTimeout(repairRules, 1500);
      }

      /* ══════════════════════════════════════════════════════════════════════
         8. The on-page interface: highlight boxes, the bar, and this tool's part of Kit's menu
         All of it lives inside Kit's own sealed-off corner of the page (a closed "shadow root"), so
         the site's styles cannot disturb it and the site's scripts cannot read or press it. It is
         built piece by piece with ctx.ui.h (never from HTML text) so it also works on sites with strict
         security settings.
         ══════════════════════════════════════════════════════════════════════ */
      const VI = {
        undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
        list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
        load: 'M12 15V4M7 9l5-5 5 5M5 20h14',
        flip: 'M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4',
      };

      const plural = (n, word, many) => n + ' ' + (n === 1 ? word : many || word + 's');

      function btn(label, d, fn, key, extra) {
        return h('button', { class: 'b ' + (extra || ''), type: 'button', title: label + (key ? '  (' + key + ')' : ''), onclick: fn }, icon(d), h('span', { text: label }), key && h('kbd', { text: key }));
      }

      // The floating pieces: highlight boxes, the label that follows the highlight, and the bar.
      function ensureUi() {
        if (ui.boxLayer || dead) return;
        const layer = ctx.ui.layer();
        ui.boxLayer = h('div', { class: 'vanish-boxes' });
        ui.tag = h('div', { class: 'vanish-label' });

        // the bar shown in hide, edit and focus mode
        ui.chip = h('div', { class: 'vanish-chip idle' });
        ui.seg = h('div', { class: 'vanish-seg', hidden: true });
        ui.modeTag = h('span', { class: 'vanish-mode', text: 'Hide' });
        ui.peekBtn = btn('Peek', KI.eye, togglePeek, 'P');
        ui.undoBtn = btn('Undo', VI.undo, undo, 'Z');
        ui.exitFocusBtn = btn('Exit focus', KI.x, () => clearFocus(), 'Esc');
        ui.doneBtn = btn('Done', KI.x, () => stopPicker(), 'Esc');
        ui.rulesN = h('span', { class: 'vanish-n' });
        const rulesBtn = btn('Menu', VI.list, toggleSection, 'M');
        rulesBtn.insertBefore(ui.rulesN, rulesBtn.lastChild);
        ui.menuBtn = rulesBtn;
        ui.hintGrow = h('span', { class: 'vanish-hint', title: 'Or hold ' + (IS_MAC ? 'Option' : 'Alt') + ' and scroll' }, h('kbd', { text: '↑' }), h('kbd', { text: '↓' }), 'grow / shrink');
        ui.hintNow = h('span', { class: 'vanish-hint', title: 'Hold Shift while clicking to hide something until you reload' }, h('kbd', { text: '⇧ click' }), 'just for now');

        // edit mode's tools (the bar's second row while editing)
        const tool = (label, fn, title) => h('button', { class: 'b', type: 'button', title: title || label, onclick: fn }, label);
        ui.toolSay = h('span', { class: 'vanish-say', text: 'Click something on the page to edit it' });
        ui.tType = tool('Edit text', () => startTyping(), 'Type new text here. Lasts until you reload.');
        ui.tDim = tool('Dim', () => toggleDim(), 'Fade this out, or bring it back');
        ui.tUnstick = tool('Unstick', () => unstick(), 'Stop this following you down the page');
        ui.toolBtns = [
          ui.tType,
          tool('Smaller', () => zoomBy(-0.1)),
          tool('Bigger', () => zoomBy(0.1)),
          tool('Text color', () => pickColor('color')),
          tool('Background', () => pickColor('background')),
          ui.tDim,
          ui.tUnstick,
          tool('Hide', () => hideSelected(), 'Hide this for good'),
          tool('Reset', () => resetSelected(), 'Put this back the way the site made it'),
        ];
        ui.color = h('input', { type: 'color', class: 'vanish-ghost', tabIndex: -1, onchange: onColor });
        ui.tools = h('div', { class: 'vanish-r2 vanish-tools', hidden: true }, ui.toolSay, ui.toolBtns, ui.color);

        ui.bar = h(
          'div',
          { class: 'vanish-bar card', hidden: true },
          (ui.r1 = h('div', { class: 'vanish-r1' }, (ui.brand = h('div', { class: 'vanish-brand', title: 'Drag to move. Double-click to put it back.' }, h('span', { class: 'vanish-dot' }), TOOL_NAME, ui.modeTag)), ui.chip, ui.seg)),
          ui.tools,
          h(
            'div',
            { class: 'vanish-r2' },
            h('button', { class: 'b sq', type: 'button', title: 'Move this bar to the other edge  (T)', onclick: flipDock }, icon(VI.flip)),
            ui.hintGrow,
            ui.hintNow,
            h('span', { class: 'vanish-grow' }),
            ui.undoBtn,
            ui.peekBtn,
            ui.exitFocusBtn,
            rulesBtn,
            ui.doneBtn
          )
        );
        ui.dock = h('div', { class: 'vanish-dock' }, ui.bar);
        layer.append(ui.boxLayer, ui.tag, ui.dock);
        // The bar is a window: drag its "Hide and edit" title to move it, drag its left or right edge to change its
        // width (its height follows what is in it). Kit remembers where (see ctx.ui.window).
        // Its "–" button ends the bar's first row; minimized, the bar waits as a widget in the top-left corner (the
        // mode you are in carries on).
        ui.win = ctx.ui.window(ui.dock, { handle: ui.brand, resize: 'x', min: { w: 420, h: 60 }, changed: () => renderBar(), minimize: { el: ui.bar, bar: ui.r1 } });
      }

      /* ---- highlight boxes ---- */
      let raf = 0;
      function tick() {
        if (dead || !ui.boxLayer) return;
        if (!raf) raf = requestAnimationFrame(frame);
      }
      function frame() {
        raf = 0;
        if (dead) return;
        if (picker.on && picker.dirty) {
          picker.dirty = false;
          computeCur();
          renderBar();
        }
        draw();
      }

      function place(box, r) {
        box.style.left = r.left + 'px';
        box.style.top = r.top + 'px';
        box.style.width = r.width + 'px';
        box.style.height = r.height + 'px';
      }

      function nameOf(el) {
        const id = el.getAttribute('id');
        const cls = el.classList[0];
        const s = el.localName + (id && id.length < 30 ? '#' + id : cls ? '.' + cls : '');
        return s.length > 44 ? s.slice(0, 43) + '…' : s;
      }

      function draw() {
        if (!ui.boxLayer) return;
        // A preview belongs to a row of the menu. If that row is no longer on screen, the preview ends.
        if (ui.previewEls && !(ui.panel && ui.panel.isConnected)) {
          clearPreview();
          syncCss();
        }
        const cur = picker.on ? picker.cur : null;
        const list = []; // [element, look]
        let main = null;
        let kind = 'hide';
        if (picker.on && picker.mode === 'edit') {
          kind = 'edit';
          if (edit.el && edit.el.isConnected && !edit.typing) list.push([edit.el, 'sel']);
          if (cur && cur.el !== edit.el) {
            main = cur.el;
            list.push([main, 'edit main']);
          }
        } else if (cur) {
          kind = cur.kind;
          main = cur.el;
          for (const el of cur.els) list.push([el, kind + (el === main ? ' main' : '')]);
        } else if (ui.previewEls) {
          kind = 'keep';
          for (const el of ui.previewEls) list.push([el, 'keep']);
        }
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let used = 0;
        let mainRect = null;
        for (const item of list) {
          if (used >= MAX_BOXES) break;
          const el = item[0];
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
          let box = ui.boxes[used];
          if (!box) {
            box = h('div', { class: 'vanish-box' });
            ui.boxLayer.append(box);
            ui.boxes[used] = box;
          }
          box.className = 'vanish-box ' + item[1];
          box.style.display = 'block';
          place(box, r);
          if (el === main) mainRect = r;
          used++;
        }
        for (let i = used; i < ui.boxes.length; i++) ui.boxes[i].style.display = 'none';

        if (!mainRect) {
          ui.tag.style.display = 'none';
          return;
        }
        const n = cur ? cur.els.length : 0;
        ui.tag.textContent = (cur && cur.tag) || (kind === 'keep' ? 'Click to bring back' : nameOf(main) + '  ' + Math.round(mainRect.width) + ' × ' + Math.round(mainRect.height) + (n > 1 ? '  ·  ' + n + ' elements' : ''));
        ui.tag.className = 'vanish-label ' + kind;
        ui.tag.style.display = 'block';
        let y = mainRect.top - 25;
        if (y < 4) y = mainRect.bottom + 25 < vh ? mainRect.bottom + 4 : Math.max(4, mainRect.top + 4);
        const x = Math.max(4, Math.min(mainRect.left, vw - ui.tag.offsetWidth - 4));
        ui.tag.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      }

      function poof(rects, kind) {
        if (!ui.boxLayer || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
        for (const r of rects) {
          if (r.width < 1 || r.height < 1) continue;
          const d = h('div', { class: 'vanish-box poof ' + kind });
          place(d, r);
          ui.boxLayer.append(d);
          setTimeout(() => d.remove(), 450);
        }
      }

      function clearPreview() {
        ui.previewId = null;
        ui.wordPreview = null;
        ui.previewEls = null;
      }
      // Resting the mouse on a rule or a word in the menu shows what it hides.
      function preview(rule, word) {
        if (dead) return;
        const ruleId = rule ? rule.id : null;
        const wordId = word ? word.id : null;
        if (ruleId === ui.previewId && wordId === ui.wordPreview) return;
        ensureUi();
        ui.previewId = ruleId;
        ui.wordPreview = wordId;
        syncCss();
        ui.previewEls = rule ? qsa(rule.sel) : word ? wordHits(wordId) : null;
        tick();
      }
      // After you change a row, hold the preview back until the mouse actually moves, so you see the change.
      function hoverRow(rule, e, word) {
        if (ui.quiet) {
          // (Kit's menu can be drawn under a mouse that is lying still, before this tool has seen it move at all.
          // That tells a row "the mouse came in", but it is not you pointing at the row: wait for a real move.)
          if (ui.quiet.x === -99 && e.type !== 'mousemove') return;
          if (Math.abs(e.clientX - ui.quiet.x) < 5 && Math.abs(e.clientY - ui.quiet.y) < 5) return;
          ui.quiet = null;
        }
        preview(rule, word);
      }

      /* ---- small messages ---- */
      // A short message (Kit's own, bottom left), with up to two buttons, e.g. toast('Hidden', {label: 'Undo', run: undo}).
      function toast(text, ...actions) {
        const t = ctx.toast(text, actions.filter(Boolean));
        shown.add(t);
        if (shown.size > 6) shown.delete(shown.values().next().value);
        return t;
      }

      /* ---- the bar ---- */
      function renderBar() {
        if (dead || !ui.boxLayer) return;
        ui.bar.hidden = !picker.on;
        ui.dock.classList.toggle('top', barAtTop());
        if (!picker.on) return ctx.ui.lift(0);
        const mode = picker.mode;
        const cur = picker.cur;
        const isFocused = mode === 'focus' && !!focused.el;
        const picked = mode === 'edit' && edit.el && edit.el.isConnected ? edit.el : null;
        ui.bar.className = 'vanish-bar card ' + mode;
        ui.modeTag.textContent = mode === 'edit' ? 'Edit' : mode === 'focus' ? 'Focus' : 'Hide';

        let text;
        let look = '';
        if (mode === 'edit') {
          if (edit.typing) text = 'Typing. Press Enter or Esc when you are done.';
          else if (cur && cur.el !== picked) text = cur.sel;
          else if (picked) text = 'Selected:  ' + edit.sel;
          else {
            text = 'Point at something on the page, then click to select it';
            look = ' idle';
          }
        } else if (mode === 'focus') {
          if (isFocused) text = 'Focused. Everything else is hidden until you exit.';
          else if (cur) text = cur.sel;
          else {
            text = 'Point at the one thing you want to keep, then click it';
            look = ' idle';
          }
        } else if (cur) {
          text = cur.label || (cur.kind === 'keep' ? 'Hidden by:  ' : '') + cur.sel;
          look = cur.kind === 'keep' ? ' keep' : '';
        } else {
          text = 'Point at anything on the page, then click to hide it';
          look = ' idle';
        }
        ui.chip.className = 'vanish-chip' + look;
        ui.chip.textContent = text;
        ui.chip.title = cur ? cur.sel || cur.label || '' : '';

        ui.seg.replaceChildren();
        if (mode === 'hide' && cur && cur.kind === 'hide' && cur.options.length > 1) {
          for (const o of cur.options) ui.seg.append(h('span', { class: 'vanish-sg' + (o === cur.opt ? ' on' : '') }, o.label, o.n > 1 && h('i', { text: String(o.n) })));
          ui.seg.append(h('kbd', { text: 'S' }));
        }
        ui.seg.hidden = !ui.seg.childElementCount;

        ui.tools.hidden = mode !== 'edit';
        if (mode === 'edit') {
          ui.toolSay.hidden = !!picked;
          for (const b of ui.toolBtns) b.hidden = !picked;
          if (picked) {
            const r = styleRule(edit.sel);
            ui.tUnstick.hidden = !stuckAncestor(picked);
            ui.tDim.classList.toggle('on', !!(r && r.style && r.style.opacity));
            ui.tType.classList.toggle('on', edit.typing === picked);
            ui.tType.textContent = edit.typing === picked ? 'Done typing' : 'Edit text';
          }
        }
        ui.hintGrow.hidden = isFocused;
        ui.hintNow.hidden = mode !== 'hide';
        ui.undoBtn.hidden = mode === 'focus';
        ui.peekBtn.hidden = mode !== 'hide';
        ui.exitFocusBtn.hidden = !isFocused;
        ui.doneBtn.lastChild.hidden = isFocused; // while focused, Esc belongs to "Exit focus"
        ui.menuBtn.lastChild.hidden = isFocused; // ...and single letters belong to the page
        ui.peekBtn.classList.toggle('on', ui.peek);
        const n = rulesHere().length + wordsHere().length;
        ui.rulesN.textContent = n ? String(n) : '';
        // Kit's small messages (and the chat) sit above the bar while it is where it starts: bottom centre.
        ctx.ui.lift(barAtHome() ? ui.bar.offsetHeight + 8 : 0);
      }

      // Where the bar is: placed in the top half of the window, or where it starts (bottom centre, 16 pixels up).
      const barAtTop = () => {
        const p = ui.win ? ui.win.get() : null;
        return !!p && p.ay === 'top';
      };
      const barAtHome = () => {
        const p = ui.win ? ui.win.get() : null;
        return !p || (p.ax === 'center' && p.ay === 'bottom' && p.x === 0 && p.y === 16);
      };
      // T (and the bar's arrow button): top centre or bottom centre, keeping a width you have set. Saved.
      function moveBar(top) {
        const p = ui.win.get();
        ui.win.place({ ax: 'center', ay: top ? 'top' : 'bottom', x: 0, y: 16, w: p ? p.w : null, h: null });
        renderBar();
      }
      const flipDock = () => moveBar(!barAtTop());

      /* ---- this tool's part of Kit's menu ---- */
      // The shortcut, the bar's Menu button and M: show this tool's part of the menu, or close the menu if it is showing.
      function toggleSection() {
        if (dead) return;
        if (ctx.sectionOpen()) ctx.closeMenu();
        else ctx.openMenu();
      }

      function togglePeek() {
        if (dead) return;
        ui.peek = !ui.peek;
        if (ui.peek && !picker.on && !ctx.menuOpen()) ctx.openMenu(); // so that there is a visible way to stop peeking
        picker.dirty = true;
        refresh();
        tick();
      }

      function select(options, value, onchange) {
        const s = h(
          'select',
          { class: 'pickr vanish-pick', onchange: () => onchange(s.value) },
          options.map((o) => h('option', { value: o[0], text: o[1] }))
        );
        s.value = value;
        return s;
      }

      function styleSummary(style) {
        const st = cleanStyle(style) || {};
        const bits = [];
        if (st.zoom) bits.push(st.zoom > 1 ? 'bigger' : 'smaller');
        if (st.color) bits.push('text color');
        if (st.background) bits.push('background');
        if (st.opacity) bits.push('dimmed');
        if (st.position) bits.push('unstuck');
        return 'Restyled: ' + (bits.join(', ') || 'no change');
      }

      const coversPage = (sel) => matches(document.documentElement, sel) || (!!document.body && matches(document.body, sel));

      // The box that replaces a rule's selector while you edit it. If the menu is redrawn meanwhile, Kit carries
      // the text and the cursor over to the new box (that is what the data-keep name is for).
      function editBox(rule, selText) {
        const input = h('input', { class: 'in mono', type: 'text', value: rule.sel, spellcheck: false, autocomplete: 'off', 'data-keep': 'vanish:rule:' + rule.id });
        const finish = (save) => {
          if (!ui.editing || ui.editing.id !== rule.id) return;
          const v = input.value.trim();
          if (save && v !== rule.sel) {
            if (!validSel(v) || coversPage(v)) {
              input.classList.add('bad');
              return;
            }
            ui.editing = null;
            patchRule(rule.id, { sel: v });
            return;
          }
          ui.editing = null;
          if (input.isConnected) input.replaceWith(selText);
        };
        input._enter = () => finish(true);
        input._esc = () => finish(false);
        input.addEventListener('blur', () => {
          if (!ui.drawing && input.isConnected) finish(false); // a box that a redraw takes away has not been "left"
        });
        return input;
      }
      function editRow(rule, selText) {
        ui.editing = { id: rule.id };
        const input = editBox(rule, selText);
        selText.replaceWith(input);
        input.focus();
        input.select();
      }

      function ruleRow(entry) {
        const rule = entry.rule;
        const ok = validSel(rule.sel);
        const n = ok ? count(rule.sel) : 0;
        const elsewhere = !!rule.path && rule.path !== location.pathname;
        const scope = entry.host === ALL ? 'all' : rule.path ? (elsewhere ? 'other' : 'page') : 'site';
        const scopes = [
          ['site', 'This site'],
          ['page', 'This page only'],
          ['all', 'Every website'],
        ];
        if (scope === 'other') scopes.push(['other', 'Only ' + rule.path]);
        const restyled = rule.mode === 'style';
        // Made by clicking on this very page, yet nothing matches now: the site has probably changed.
        const lost = ok && !n && !restyled && entry.host === HOST && !!rule.fp && rule.fp.path === location.pathname;

        const check = h('input', { type: 'checkbox', class: 'vanish-ck', checked: rule.on !== false, title: 'Turn this rule on or off', onchange: () => patchRule(rule.id, { on: check.checked }) });
        const selText = h('code', { class: 'vanish-sel', text: rule.sel, title: rule.sel });
        const row = h(
          'div',
          { class: 'vanish-row' + (rule.on === false ? ' off' : ''), onmouseenter: (e) => hoverRow(rule, e), onmousemove: (e) => hoverRow(rule, e), onmouseleave: () => preview(null) },
          check,
          h(
            'div',
            { class: 'vanish-rmain' },
            ui.editing && ui.editing.id === rule.id ? editBox(rule, selText) : selText,
            h(
              'div',
              { class: 'vanish-rmeta' },
              restyled
                ? h('span', { class: 'vanish-restyled', text: styleSummary(rule.style) })
                : select(
                    [
                      ['hide', 'Remove'],
                      ['blank', 'Leave a gap'],
                      ['blur', 'Blur'],
                    ],
                    rule.mode || 'hide',
                    (v) => patchRule(rule.id, { mode: v })
                  ),
              select(scopes, scope, (v) => {
                if (v !== 'other') setScope(rule.id, v);
              }),
              rule.healedFrom ? h('span', { class: 'vanish-pill', text: 'repaired', title: 'This site changed, so the rule was repaired. It used to be:  ' + rule.healedFrom }) : null,
              h('span', { class: 'vanish-hits' + (n ? '' : ' zero') + (lost ? ' warn' : ''), title: lost ? 'This rule was made on this page but no longer finds anything. Pick the element again.' : '', text: !ok ? 'not valid' : n ? plural(n, 'match', 'matches') + (elsewhere ? ' (other page)' : '') : lost ? 'not matching' : 'none here now' })
            )
          ),
          h(
            'div',
            { class: 'vanish-ract' },
            h('button', { class: 'ib', type: 'button', title: 'Edit the selector', onclick: () => editRow(rule, selText) }, icon(KI.pencil, 14)),
            h(
              'button',
              {
                class: 'ib',
                type: 'button',
                title: 'Delete this rule',
                onclick: () => {
                  ui.previewId = null;
                  ui.previewEls = null;
                  removeRule(rule.id);
                  toast('Rule deleted', { label: 'Undo', run: undo });
                },
              },
              icon(KI.trash, 14)
            )
          )
        );
        return row;
      }

      function wordRow(entry) {
        const word = entry.word;
        const n = wordCount(word);
        const check = h('input', { type: 'checkbox', class: 'vanish-ck', checked: word.on !== false, title: 'Turn this word on or off', onchange: () => patchWord(word.id, { on: check.checked }) });
        return h(
          'div',
          { class: 'vanish-row vanish-wrow' + (word.on === false ? ' off' : ''), onmouseenter: (e) => hoverRow(null, e, word), onmousemove: (e) => hoverRow(null, e, word), onmouseleave: () => preview(null) },
          check,
          h(
            'div',
            { class: 'vanish-rmain' },
            h('span', { class: 'vanish-wtext', text: '“' + word.text + '”' }),
            h(
              'div',
              { class: 'vanish-rmeta' },
              select(
                [
                  ['item', 'Hide the whole item'],
                  ['text', 'Remove just the word'],
                ],
                word.act === 'text' ? 'text' : 'item',
                (v) => patchWord(word.id, { act: v === 'text' ? 'text' : undefined })
              ),
              select(
                [
                  ['site', 'This site'],
                  ['all', 'Every website'],
                ],
                entry.host === ALL ? 'all' : 'site',
                (v) => setWordScope(word.id, v)
              ),
              h('span', { class: 'vanish-hits' + (n ? '' : ' zero'), text: word.on === false ? 'off' : n + (word.act === 'text' ? ' removed here' : ' hidden here') })
            )
          ),
          h(
            'div',
            { class: 'vanish-ract' },
            h(
              'button',
              {
                class: 'ib',
                type: 'button',
                title: 'Stop hiding this word',
                onclick: () => {
                  ui.wordPreview = null;
                  ui.previewEls = null;
                  removeWord(word.id);
                  toast('Stopped hiding “' + word.text + '”', { label: 'Undo', run: undo });
                },
              },
              icon(KI.trash, 14)
            )
          )
        );
      }

      function addWordFromBox() {
        const text = cleanWord(ui.wordIn.value);
        if (!text) {
          ui.wordIn.classList.add('bad');
          return toast('Use a word or phrase of 2 to 80 characters');
        }
        ui.wordIn.classList.remove('bad');
        ui.wordIn.value = '';
        addWord(text);
        const made = wordsHere().find((x) => String(x.word.text).toLowerCase() === text.toLowerCase());
        const n = made ? wordCount(made.word) : 0;
        toast('Hiding anything that mentions “' + text + '”. ' + n + ' hidden on this page.', { label: 'Undo', run: undo });
      }

      function addCustom() {
        const v = ui.addIn.value.trim();
        if (!v) return;
        if (plainWords(v) && cleanWord(v) && count(v) === 0) {
          // "english" is a legal selector (an <english> tag) that matches nothing. It is meant as a word.
          const text = cleanWord(v);
          ui.addIn.classList.remove('bad');
          ui.addIn.value = '';
          addWord(text);
          const made = wordsHere().find((x) => String(x.word.text).toLowerCase() === text.toLowerCase());
          return toast('“' + text + '” is a word, not a CSS selector, so it was added under Hide by word. ' + (made ? wordCount(made.word) : 0) + ' hidden on this page.', { label: 'Undo', run: undo });
        }
        if (!validSel(v)) {
          ui.addIn.classList.add('bad');
          return toast('That is not a valid CSS selector');
        }
        if (coversPage(v)) {
          ui.addIn.classList.add('bad');
          return toast('That would hide the entire page');
        }
        ui.addIn.classList.remove('bad');
        ui.addIn.value = '';
        addRule(v);
        toast('Added. ' + plural(count(v), 'match', 'matches') + ' on this page', { label: 'Undo', run: undo });
      }

      let sureTimer = 0;
      function clearSite() {
        const label = ui.clearBtn.lastChild;
        if (!ui.clearBtn.classList.contains('sure')) {
          ui.clearBtn.classList.add('sure');
          label.textContent = 'Really clear?';
          sureTimer = setTimeout(() => {
            ui.clearBtn.classList.remove('sure');
            label.textContent = 'Clear site';
          }, 3000);
          return;
        }
        clearTimeout(sureTimer);
        ui.clearBtn.classList.remove('sure');
        label.textContent = 'Clear site';
        change(() => {
          delete db.sites[HOST];
        });
        toast('Cleared everything saved for ' + HOST, { label: 'Undo', run: undo });
      }

      /* ---- export and import ---- */
      // The file has the shape the separate Vanish script writes and reads, so the two can swap files.
      // "paused" in it stands for "Hide and edit is switched off on that site".
      function exportRules() {
        db = readDb();
        const sites = {};
        for (const host of Object.keys(db.sites)) {
          const b = db.sites[host];
          if (!b || !Array.isArray(b.rules)) continue;
          sites[host] = { paused: host !== ALL && ctx.siteOff(host), rules: b.rules, words: wordsIn(b) };
          const links = linksIn(b).map((l) => ({ from: l.from, on: l.on !== false, skip: Array.from(skipsOf(l)) }));
          if (links.length) sites[host].links = links; // whole sets linked from other sites, with what is left out

        }
        ctx.saveFile('vanish-rules-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify({ app: 'vanish', v: 1, sites }, null, 2), 'application/json');
        toast('Saved every rule and word to a file');
      }

      function onImportFile() {
        const f = ui.file.files && ui.file.files[0];
        ui.file.value = '';
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (dead) return;
          let added = null;
          try {
            added = mergeImport(JSON.parse(String(reader.result)));
          } catch (_) {
            return toast('Could not read that file');
          }
          const bits = [];
          if (added.rules) bits.push(plural(added.rules, 'rule'));
          if (added.words) bits.push(plural(added.words, 'word'));
          if (added.links) bits.push(plural(added.links, 'linked set'));
          // A site that was paused in the old script gets Kit's own switch for this tool turned off.
          const off = added.paused.filter((host) => !ctx.siteOff(host));
          const offText = off.length ? TOOL_NAME + ' is now off on ' + plural(off.length, 'site') + ' that ' + (off.length === 1 ? 'was' : 'were') + ' paused.' : '';
          if (!bits.length && !off.length) return toast('Nothing new in that file');
          const undoIt = () => {
            if (bits.length) undo();
            for (const host of off) ctx.siteOff(host, false);
          };
          // This message is Kit's own and stays up even if the import switches the tool off for this very site.
          ctx.toast((bits.length ? 'Imported ' + bits.join(' and ') + '.' : 'No new rules in that file.') + (offText ? ' ' + offText : ''), [{ label: 'Undo', run: undoIt }]);
          for (const host of off.filter((x) => x !== HOST)) ctx.siteOff(host, true);
          if (off.includes(HOST)) ctx.siteOff(HOST, true); // last: this stops the tool on this page
        };
        reader.readAsText(f);
      }

      function cleanFingerprint(fp) {
        if (!fp || typeof fp !== 'object') return null;
        const size = (v) => typeof v === 'number' && v >= 0 && v <= 100000;
        if (typeof fp.tag !== 'string' || !/^[a-z][a-z0-9-]{0,40}$/.test(fp.tag)) return null;
        if (typeof fp.txt !== 'string' || fp.txt.length > 80 || !size(fp.w) || !size(fp.h)) return null;
        if (typeof fp.path !== 'string' || fp.path[0] !== '/' || fp.path.length > 300) return null;
        return { tag: fp.tag, txt: fp.txt, w: Math.round(fp.w), h: Math.round(fp.h), path: fp.path };
      }

      // Adds what is new and leaves what you have alone. Nothing in the file is trusted: every selector,
      // style value, word and fingerprint is checked again before it is kept, and anything else is dropped.
      // Every rule and word gets a new id here; the ids in the file are noted, so that the filters a linked set
      // leaves out (named by id) are still the same ones after the move.
      function mergeImport(data) {
        if (!data || !data.sites || typeof data.sites !== 'object') throw new Error('not a Vanish export');
        const added = { rules: 0, words: 0, links: 0, paused: [] };
        const goodSel = (v) => typeof v === 'string' && v.length <= 500 && validSel(v);
        const idMap = {}; // per site: 'r:<id in the file>' or 'w:<id in the file>' -> the id it has here
        const note = (host, key, id) => {
          (idMap[host] || (idMap[host] = {}))[key] = id;
        };
        change(() => {
          for (const host of Object.keys(data.sites)) {
            const src = data.sites[host];
            if (!/^(\*|[a-z0-9.-]{1,253})$/i.test(host) || !src || typeof src !== 'object') continue;
            if (src.paused === true && host !== ALL) added.paused.push(host);
            for (const r of Array.isArray(src.rules) ? src.rules : []) {
              if (!r || !goodSel(r.sel)) continue;
              const restyled = r.mode === 'style';
              const style = restyled ? cleanStyle(r.style) : null;
              if (restyled && !style) continue;
              const path = typeof r.path === 'string' && r.path.length <= 300 ? r.path : null;
              const dest = bucket(host, true);
              const same = dest.rules.find((x) => x.sel === r.sel && (x.path || null) === path && (x.mode === 'style') === restyled);
              if (same) {
                if (okId(r.id)) note(host, 'r:' + r.id, same.id);
                continue;
              }
              const rule = { id: uid(), sel: r.sel, mode: restyled ? 'style' : ['hide', 'blank', 'blur'].includes(r.mode) ? r.mode : 'hide', on: r.on !== false, at: Date.now() };
              if (path) rule.path = path;
              if (style) rule.style = style;
              if (!restyled) {
                const alt = Array.isArray(r.alt) ? r.alt.filter(goodSel).slice(0, 2) : [];
                const fp = cleanFingerprint(r.fp);
                if (alt.length && fp) {
                  rule.alt = alt;
                  rule.fp = fp;
                }
                if (goodSel(r.healedFrom)) rule.healedFrom = r.healedFrom;
              }
              dest.rules.push(rule);
              if (okId(r.id)) note(host, 'r:' + r.id, rule.id);
              added.rules++;
            }
            for (const w of Array.isArray(src.words) ? src.words : []) {
              const text = w && cleanWord(w.text);
              if (!text) continue;
              const dest = bucket(host, true);
              const same = dest.words.find((x) => String(x.text).toLowerCase() === text.toLowerCase());
              if (same) {
                if (okId(w.id)) note(host, 'w:' + w.id, same.id);
                continue;
              }
              const word = { id: uid(), text, on: w.on !== false, at: Date.now() };
              if (w.act === 'text') word.act = 'text';
              dest.words.push(word);
              if (okId(w.id)) note(host, 'w:' + w.id, word.id);
              added.words++;
            }
          }
          // Linked sets last, once every site's filters are in and their ids are known.
          for (const host of Object.keys(data.sites)) {
            const src = data.sites[host];
            if (!goodHost(host) || !src || typeof src !== 'object' || !Array.isArray(src.links)) continue;
            for (const l of src.links.slice(0, 50)) {
              if (!l || !goodHost(l.from) || l.from.toLowerCase() === host.toLowerCase()) continue;
              const dest = bucket(host, true);
              if (linksIn(dest).some((x) => x.from === l.from)) continue;
              const map = idMap[l.from] || {};
              const skip = (Array.isArray(l.skip) ? l.skip : [])
                .filter((k) => typeof k === 'string' && /^[rw]:[a-z0-9]{1,24}$/i.test(k))
                .slice(0, 1000)
                .map((k) => (map[k] ? k[0] + ':' + map[k] : k));
              if (!Array.isArray(dest.links)) dest.links = [];
              dest.links.push({ from: l.from, on: l.on !== false, skip: Array.from(new Set(skip)), at: Date.now() });
              added.links++;
            }
          }
        });
        if (!added.rules && !added.words && !added.links) past.pop();
        return added;
      }

      /* ---- filters from other sites (since 1.32.0; redesigned, with linked sets, in 1.37.0) ----
         The menu lists what is saved for every other site, one group per site, with a search box across all of them,
         a filter by kind, sorting, and buttons to open or close every site. Which sites were open is remembered.
         From there filters are copied here: ticked ones, all of a site's, or one dragged onto this site's list. A copy
         is a new rule or word of this site's own: changing or deleting it leaves the original alone. What is already
         here is skipped. Everything is checked again before it is kept.
         Or a whole site is linked here ("Apply all to this site"). Nothing is copied then: this site keeps a note
         { from, on, skip } and the other site's filters are read afresh every time (liveRules and liveWords above),
         so ones added there later apply here too. "on" switches the whole set here; "skip" lists the ones left out
         here only ('r:<id>' or 'w:<id>'), which changes nothing on the other site. A set brings that site's own
         filters, not the sets linked there. Unlinking removes the set, or turns what it applied into copies. */
      const tickKey = (from, kind, id) => from + '\n' + kind + '\n' + id;
      const sameRule = (a, b) => a.sel === b.sel && (a.mode === 'style') === (b.mode === 'style');
      // Is a rule like this one (or this word) already at work on this site?
      const ruleHere = (r) => [HOST, ALL].some((k) => !!bucket(k) && bucket(k).rules.some((x) => x && sameRule(x, r)));
      const wordHere = (text) => [HOST, ALL].some((k) => wordsIn(bucket(k)).some((x) => x && String(x.text).toLowerCase() === String(text).toLowerCase()));

      // What a site has saved, as [kind, item] pairs: 'r' for things hidden or restyled, 'w' for words.
      function filtersOf(from) {
        const b = bucket(from);
        if (!b) return [];
        const rules = (Array.isArray(b.rules) ? b.rules : []).filter((r) => r && okId(r.id) && typeof r.sel === 'string');
        const words = wordsIn(b).filter((w) => w && okId(w.id) && typeof w.text === 'string');
        return rules.map((r) => ['r', r]).concat(words.map((w) => ['w', w]));
      }

      // The three kinds the list tells apart: things hidden (or restyled), words that hide the whole post, words taken out.
      const KINDS = { r: 'Hidden thing', p: 'Hides posts', t: 'Removes word' };
      const kindKey = (kind, item) => (kind === 'r' ? 'r' : item.act === 'text' ? 't' : 'p');
      const atOf = (item) => (typeof item.at === 'number' && item.at > 0 && item.at < 4e12 ? item.at : 0);

      // A selector put into plain words, from its last part: "#cookie-bar" is "The part called “cookie bar”".
      const NOUNS = { img: 'pictures', picture: 'pictures', figure: 'pictures', video: 'videos', iframe: 'embedded frames', aside: 'side panels', nav: 'menus', header: 'headers', footer: 'footers', button: 'buttons', a: 'links', form: 'forms', dialog: 'pop-ups', section: 'sections', article: 'articles', li: 'list items', ul: 'lists', ol: 'lists', table: 'tables', tr: 'table rows', svg: 'icons', p: 'paragraphs', input: 'boxes', textarea: 'boxes', h1: 'headings', h2: 'headings', h3: 'headings', h4: 'headings', span: 'bits of text', label: 'labels' };
      const nameWords = (name) =>
        String(name)
          .replace(/\\(.)/g, '$1')
          .replace(/([a-z])([A-Z])/g, '$1 $2')
          .replace(/[-_]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase()
          .slice(0, 40);
      const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);
      function lastPart(sel) {
        let depth = 0;
        for (let i = sel.length - 1; i >= 0; i--) {
          const c = sel[i];
          if (c === ']' || c === ')') depth++;
          else if (c === '[' || c === '(') depth--;
          else if (!depth && /[\s>+~,]/.test(c)) return sel.slice(i + 1);
        }
        return sel;
      }
      function selPlain(sel) {
        const part = lastPart(String(sel).trim());
        const tag = (part.match(/^[a-z][a-z0-9-]*/i) || [''])[0].toLowerCase();
        const noun = NOUNS[tag] || 'parts';
        const id = part.match(/#((?:\\.|[\w-])+)/);
        if (id && nameWords(id[1])) return 'The part called “' + nameWords(id[1]) + '”';
        const label = part.match(/\[(?:aria-label|title|alt)\s*[~|^$*]?=\s*["']?([^"'\]]+)/i);
        if (label) return capital(noun) + ' labelled “' + label[1].trim().slice(0, 40) + '”';
        const cls = Array.from(part.matchAll(/\.((?:\\.|[\w-])+)/g))
          .map((m) => nameWords(m[1]))
          .filter(Boolean)
          .slice(0, 2);
        if (cls.length) return capital(noun) + ' marked “' + cls.join('”, “') + '”';
        const attr = part.match(/\[([\w-]+)(?:\s*[~|^$*]?=\s*["']?([^"'\]]*))?/);
        if (attr && nameWords(attr[2] || attr[1])) return capital(noun) + ' marked “' + nameWords(attr[2] || attr[1]) + '”';
        if (NOUNS[tag]) return 'All ' + noun;
        return 'A part of the page';
      }

      // A short plain description of one saved filter: what it is (what was clicked, or its selector in words),
      // what it does, and for a hidden thing the selector itself, small, underneath.
      function filterText(kind, item) {
        if (kind === 'w') return { main: '“' + item.text + '”', sub: item.act === 'text' ? 'Takes just this word out of the text' : 'Hides any post, row or card that mentions it' };
        const said = item.fp && typeof item.fp.txt === 'string' ? item.fp.txt.replace(/\s+/g, ' ').trim() : '';
        const what = item.mode === 'style' ? styleSummary(item.style) : item.mode === 'blank' ? 'Hidden, leaving a gap' : item.mode === 'blur' ? 'Blurred' : 'Hidden';
        const main = said ? 'Clicked: “' + (said.length > 60 ? said.slice(0, 59) + '…' : said) + '”' : selPlain(item.sel);
        return { main, sub: what + (item.path ? ', on one page there' : ''), sel: item.sel };
      }

      // The site's small picture: the one saved when it was last visited (see keepIcon), else its first letter.
      const ICON_RE = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
      function siteIcon(from) {
        const b = bucket(from);
        const name = from.replace(/^www\./, '');
        let n = 0;
        for (const c of name) n = (n * 31 + c.charCodeAt(0)) % 997;
        const letter = h('span', { class: 'vanish-ico l' + (n % 6), text: (name[0] || '?').toUpperCase(), 'aria-hidden': 'true' });
        if (!b || typeof b.icon !== 'string' || b.icon.length > 12000 || !ICON_RE.test(b.icon)) return letter;
        // (A site that forbids pictures written into the page shows the letter instead.)
        const img = h('img', { class: 'vanish-ico', alt: '', onerror: () => img.replaceWith(letter) });
        img.src = b.icon;
        return img;
      }

      // Keeps this site's own small picture (the one in the browser tab) for that list, once the site has filters.
      // Only a picture from this very site is read, which the browser has already fetched for the tab; it is shrunk
      // to 32 pixels and saved with the rest. Nothing is fetched from anywhere else.
      function keepIcon() {
        const b = bucket(HOST);
        if (dead || !b || (typeof b.icon === 'string' && atOf({ at: b.iconAt }) > Date.now() - 30 * 864e5)) return;
        let url = null;
        try {
          const link = document.querySelector('link[rel~="icon" i][href]');
          url = new URL(link ? link.getAttribute('href') : '/favicon.ico', location.href);
        } catch (_) {
          return;
        }
        if (url.protocol !== 'data:' && url.origin !== location.origin) return;
        const img = new Image();
        img.onload = () => {
          if (dead) return;
          try {
            const c = document.createElement('canvas');
            c.width = c.height = 32;
            c.getContext('2d').drawImage(img, 0, 0, 32, 32);
            const data = c.toDataURL('image/png');
            if (data.length > 12000 || !ICON_RE.test(data)) return;
            db = readDb();
            const here = bucket(HOST);
            if (!here) return;
            here.icon = data;
            here.iconAt = Date.now();
            ctx.data.set(db); // not an edit of yours, so there is nothing to undo
          } catch (_) {} // a picture the browser will not let us read: the letter stays
        };
        img.src = url.href;
      }

      // How the list was left (open or closed, which sites, sorting), so it opens the same way next time.
      function saveView() {
        db = readDb();
        db.view = { others: !!ui.othersOpen, open: Array.from(ui.openSites).slice(-200), links: Array.from(ui.openLinks).slice(-200), sort: ui.sort, kind: ui.kindF };
        ctx.data.set(db);
      }

      // A fresh copy for this site, or null if it does not pass the checks. Where it was clicked (path, the
      // fingerprint and the spare selectors used for repairs) belongs to the other site, so it is not copied.
      function ruleCopy(r, on) {
        if (typeof r.sel !== 'string' || r.sel.length > 500 || !validSel(r.sel) || coversPage(r.sel)) return null;
        const restyled = r.mode === 'style';
        const style = restyled ? cleanStyle(r.style) : null;
        if (restyled && !style) return null;
        const rule = { id: uid(), sel: r.sel, mode: restyled ? 'style' : ['hide', 'blank', 'blur'].includes(r.mode) ? r.mode : 'hide', on: on !== false, at: Date.now() };
        if (style) rule.style = style;
        return rule;
      }

      // Inside change(): copies the picked filters of a site here. onOf(item) says whether a copy starts switched on.
      function copyInto(from, picks, made, onOf) {
        const src = bucket(from);
        if (!src) return;
        for (const p of picks) {
          if (p.kind === 'r') {
            const r = (Array.isArray(src.rules) ? src.rules : []).find((x) => x && x.id === p.id);
            const copy = r && ruleCopy(r, onOf ? onOf(r) : true);
            if (!copy) continue;
            if (ruleHere(copy)) made.same++;
            else {
              bucket(HOST, true).rules.push(copy);
              made.rules.push(copy.id);
            }
          } else {
            const w = wordsIn(src).find((x) => x && x.id === p.id);
            const text = w && cleanWord(w.text);
            if (!text) continue;
            if (wordHere(text)) made.same++;
            else {
              const word = { id: uid(), text, on: onOf ? onOf(w) : true, at: Date.now() };
              if (w.act === 'text') word.act = 'text';
              bucket(HOST, true).words.push(word);
              made.words++;
            }
          }
        }
      }

      // picks: [{ kind, id }]. Returns { rules: [ids of the new rules], words: n, same: n skipped as already here }.
      function copyFilters(from, picks) {
        const made = { rules: [], words: 0, same: 0 };
        if (from === HOST) return made;
        change(() => copyInto(from, picks, made));
        if (!made.rules.length && !made.words) past.pop(); // nothing changed: nothing to undo
        return made;
      }

      // Says what was copied, and warns about copied hides that find nothing on this page, with a button to remove them.
      function copied(from, made) {
        const n = made.rules.length + made.words;
        if (!n) return toast(made.same ? 'Already on this site, so nothing was copied' : 'Nothing to copy');
        let text = 'Copied ' + plural(n, 'filter') + ' from ' + from + '.';
        if (made.same) text += ' Skipped ' + made.same + ' already here.';
        const idle = made.rules.filter((id) => {
          const f = locate(id);
          return !!f && validSel(f.rule.sel) && !count(f.rule.sel);
        });
        if (!idle.length) return toast(text, { label: 'Undo', run: undo });
        text += idle.length === 1 ? ' One copied hide matches nothing on this page.' : ' ' + idle.length + ' copied hides match nothing on this page.';
        toast(text, { label: idle.length === 1 ? 'Remove it' : 'Remove them', run: () => removeRules(idle) }, { label: 'Undo', run: undo });
      }

      function removeRules(ids) {
        let gone = 0;
        change(() => {
          for (const id of ids) {
            const f = locate(id);
            if (!f) continue;
            db.sites[f.host].rules.splice(f.i, 1);
            gone++;
          }
        });
        if (!gone) past.pop();
        toast(gone ? 'Removed ' + plural(gone, 'copied hide') : 'Already gone', gone && { label: 'Undo', run: undo });
      }

      function copyTicked(from) {
        const picks = filtersOf(from)
          .filter(([kind, item]) => ui.ticked.has(tickKey(from, kind, item.id)))
          .map(([kind, item]) => ({ kind, id: item.id }));
        if (!picks.length) return toast('Tick the filters you want first');
        for (const p of picks) ui.ticked.delete(tickKey(from, p.kind, p.id));
        copied(from, copyFilters(from, picks));
      }

      function copyAll(from) {
        for (const [kind, item] of filtersOf(from)) ui.ticked.delete(tickKey(from, kind, item.id));
        copied(
          from,
          copyFilters(
            from,
            filtersOf(from).map(([kind, item]) => ({ kind, id: item.id }))
          )
        );
      }

      /* ---- linked sets ---- */
      function linkSite(from) {
        if (from === HOST || from === ALL || !goodHost(from) || linksHere().some((l) => l.from === from)) return;
        change(() => {
          const b = bucket(HOST, true);
          if (!Array.isArray(b.links)) b.links = [];
          b.links.push({ from, on: true, skip: [], at: Date.now() });
        });
        const n = filtersOf(from).length;
        toast('Linked ' + from + ': its ' + plural(n, 'filter') + (n === 1 ? ' now applies' : ' now apply') + ' here, and ones added there later will too.', { label: 'Undo', run: undo });
      }

      function patchLink(from, fn) {
        change(() => {
          const l = linksIn(bucket(HOST)).find((x) => x.from === from);
          if (l) fn(l);
        });
      }

      // keep: turn what the set applied here into this site's own copies (switched on or off as they were).
      function unlink(from, keep) {
        const made = { rules: [], words: 0, same: 0 };
        change(() => {
          const b = bucket(HOST);
          const i = b && Array.isArray(b.links) ? b.links.findIndex((l) => l && l.from === from) : -1;
          if (i < 0) return;
          const l = b.links[i];
          b.links.splice(i, 1);
          if (!b.links.length) delete b.links;
          if (!keep) return;
          const skip = skipsOf(l);
          const picks = filtersOf(from)
            .filter(([kind, x]) => !skip.has(kind + ':' + x.id))
            .map(([kind, x]) => ({ kind, id: x.id }));
          copyInto(from, picks, made, (x) => l.on !== false && x.on !== false);
        });
        ui.unlinking = null;
        const n = made.rules.length + made.words;
        const said = keep ? 'Unlinked ' + from + '. ' + (n ? 'Kept ' + plural(n, 'filter') + ' as this site’s own copies.' : 'Nothing new to keep.') + (made.same ? ' Skipped ' + made.same + ' already here.' : '') : 'Unlinked ' + from + '. Its filters no longer apply here.';
        toast(said, { label: 'Undo', run: undo });
      }

      // One filter's text, shared by the rows of other sites and of linked sets: its kind, what it is, what it
      // does, the selector, whether it is on at that site, and when it was added there.
      function filterBody(from, kind, item, d) {
        const k = kindKey(kind, item);
        const at = atOf(item);
        return h(
          'div',
          { class: 'vanish-cmain' },
          h('div', { class: 'vanish-ctop' }, h('span', { class: 'vanish-kind k-' + k, text: KINDS[k] }), h('span', { class: 'vanish-ct', text: d.main })),
          h('div', { class: 'vanish-cs', text: d.sub }),
          d.sel ? h('code', { class: 'vanish-csel', text: d.sel }) : null,
          h('div', { class: 'vanish-cmeta' }, h('span', { class: 'vanish-state' + (item.on === false ? ' no' : ''), text: (item.on === false ? 'Off' : 'On') + ' at ' + from }), at ? h('span', { text: 'Added ' + ctx.fmtDate(new Date(at), 'short') }) : null)
        );
      }

      function countChips(pairs) {
        const n = { r: 0, p: 0, t: 0 };
        for (const [kind, x] of pairs) n[kindKey(kind, x)]++;
        const bits = [];
        if (n.r) bits.push(['r', plural(n.r, 'hidden thing')]);
        if (n.p) bits.push(['p', n.p === 1 ? '1 word hides posts' : n.p + ' words hide posts']);
        if (n.t) bits.push(['t', n.t === 1 ? '1 word removed' : n.t + ' words removed']);
        return h(
          'div',
          { class: 'vanish-counts' },
          bits.map(([k, text]) => h('span', { class: 'vanish-cnt k-' + k, text }))
        );
      }

      // A linked set in this site's list: one switch for the whole set here, how many apply, Include all, Unlink,
      // and when opened every filter of the set with a tick to leave it out here only.
      function linkCard(l) {
        const from = l.from;
        const on = l.on !== false;
        const skip = skipsOf(l);
        const items = filtersOf(from);
        const left = items.filter(([kind, x]) => skip.has(kind + ':' + x.id)).length;
        const offThere = items.filter(([, x]) => x.on === false).length;
        const open = ui.openLinks.has(from);
        // "applied": not left out here, and on at the other site (one switched off there is named apart)
        const applied = items.filter(([kind, x]) => !skip.has(kind + ':' + x.id) && x.on !== false).length;
        const status = !items.length ? 'Nothing saved there now; what is saved there later applies here' : (on ? applied + ' of ' + items.length + ' applied' : 'Switched off here, ' + (items.length - left) + ' of ' + items.length + ' chosen') + (offThere ? ' · ' + offThere + ' off at ' + from : '');
        const sw = h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': 'Use the set linked from ' + from + ' on this site', onclick: () => patchLink(from, (x) => (x.on = !on)) }, h('span', { class: 'track' }, h('span', { class: 'knob' })));
        const head = h(
          'div',
          { class: 'vanish-lhead' },
          sw,
          h(
            'button',
            {
              class: 'vanish-oh' + (open ? ' open' : ''),
              type: 'button',
              'aria-expanded': String(open),
              onclick: () => {
                if (open) ui.openLinks.delete(from);
                else ui.openLinks.add(from);
                saveView();
                renderPanel();
              },
            },
            icon(KI.chev, 12),
            siteIcon(from),
            h('span', { class: 'vanish-ohn', text: from })
          ),
          h('span', { class: 'vanish-linktag' }, icon(KI.link, 12), 'Linked')
        );
        const acts = h(
          'div',
          { class: 'vanish-lacts' },
          h('span', { class: 'vanish-lstat', text: status }),
          left ? h('button', { class: 'b', type: 'button', onclick: () => patchLink(from, (x) => (x.skip = [])) }, 'Include all') : null,
          h(
            'button',
            {
              class: 'b',
              type: 'button',
              onclick: () => {
                ui.unlinking = ui.unlinking === from ? null : from;
                renderPanel();
              },
            },
            icon(KI.x, 13),
            'Unlink'
          )
        );
        const ask =
          ui.unlinking === from
            ? h(
                'div',
                { class: 'vanish-lask' },
                h('span', { class: 'vanish-lq', text: 'Unlink ' + from + '. What should happen to its filters here?' }),
                h('button', { class: 'b bad', type: 'button', onclick: () => unlink(from, false) }, 'Remove the set'),
                h('button', { class: 'b', type: 'button', onclick: () => unlink(from, true) }, 'Keep as copies'),
                h(
                  'button',
                  {
                    class: 'b',
                    type: 'button',
                    onclick: () => {
                      ui.unlinking = null;
                      renderPanel();
                    },
                  },
                  'Cancel'
                )
              )
            : null;
        const body = open && items.length ? h('div', { class: 'vanish-oitems' }, items.map(([kind, x]) => linkRow(l, kind, x, skip, on))) : null;
        return h('div', { class: 'vanish-lset' + (on ? '' : ' off'), 'data-link': from }, head, acts, ask, body);
      }

      function linkRow(l, kind, item, skip, on) {
        const key = kind + ':' + item.id;
        const inc = !skip.has(key);
        const ck = h('input', {
          type: 'checkbox',
          class: 'vanish-ck',
          checked: inc,
          'aria-label': 'Apply this one on this site',
          onchange: () =>
            patchLink(l.from, (x) => {
              const s = skipsOf(x);
              if (ck.checked) s.delete(key);
              else s.add(key);
              x.skip = Array.from(s);
            }),
        });
        // Resting the mouse on one that is at work here shows what it hides, as for this site's own.
        const shows = on && inc && item.on !== false;
        const hover = shows ? (e) => hoverRow(kind === 'r' ? item : null, e, kind === 'w' ? item : null) : null;
        return h('div', { class: 'vanish-crow vanish-lrow' + (inc ? '' : ' out'), 'data-kind': kind, onmouseenter: hover, onmousemove: hover, onmouseleave: shows ? () => preview(null) : null }, ck, filterBody(l.from, kind, item, filterText(kind, item)), inc ? null : h('span', { class: 'tag vanish-dup', text: 'left out here' }));
      }

      // Dragging one filter onto this site's part of the menu copies it. The drag is made of real pointer events,
      // held by the row once it moves (pointer capture), so nothing is dragged out to the page.
      function dragStart(e, row, from, kind, id) {
        if (e.button !== 0 || (e.target && e.target.closest && e.target.closest('input,button,select'))) return;
        if (ui.dragEnd) ui.dragEnd(null);
        const sx = e.clientX;
        const sy = e.clientY;
        const pid = e.pointerId;
        let on = false;
        const over = (ev) => {
          const r = ui.here.getBoundingClientRect();
          return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
        };
        const move = (ev) => {
          if (!ev.isTrusted || ev.pointerId !== pid || dead) return;
          if (!on) {
            if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 6) return;
            on = true;
            try {
              row.setPointerCapture(pid);
            } catch (_) {}
            row.classList.add('dragging');
            ui.here.classList.add('vanish-drop');
          }
          ui.here.classList.toggle('over', over(ev));
        };
        const end = (ev) => {
          if (ui.dragEnd !== end) return;
          ui.dragEnd = null;
          row.removeEventListener('pointermove', move);
          row.removeEventListener('pointerup', up);
          row.removeEventListener('pointercancel', stop);
          row.removeEventListener('lostpointercapture', stop);
          row.classList.remove('dragging');
          ui.here.classList.remove('vanish-drop', 'over');
          if (on && ev && ev.isTrusted && ev.type === 'pointerup' && over(ev) && !dead) copied(from, copyFilters(from, [{ kind, id }]));
        };
        const up = (ev) => end(ev);
        const stop = () => end(null);
        ui.dragEnd = end;
        row.addEventListener('pointermove', move);
        row.addEventListener('pointerup', up);
        row.addEventListener('pointercancel', stop);
        row.addEventListener('lostpointercapture', stop);
      }

      function otherRow(from, kind, item, d) {
        const key = tickKey(from, kind, item.id);
        const dup = kind === 'r' ? ruleHere(item) : wordHere(item.text);
        const check = h('input', {
          type: 'checkbox',
          class: 'vanish-ck',
          checked: !dup && ui.ticked.has(key),
          disabled: dup,
          'aria-label': dup ? 'Already on this site' : 'Tick to copy this one',
          onchange: () => {
            if (check.checked) ui.ticked.add(key);
            else ui.ticked.delete(key);
            const b = ui.tickBtns.get(from);
            if (b) b.disabled = !filtersOf(from).some(([k, x]) => ui.ticked.has(tickKey(from, k, x.id)));
          },
        });
        const row = h(
          'div',
          { class: 'vanish-crow' + (dup ? ' dup' : ''), 'data-kind': kind, onpointerdown: (e) => dragStart(e, row, from, kind, item.id) },
          check,
          filterBody(from, kind, item, d),
          dup ? h('span', { class: 'tag vanish-dup', text: 'already here' }) : null
        );
        return row;
      }

      // One other site: a header with its picture, name and counts by kind, "Apply all to this site", and, when
      // open, its filters (scrolling inside if there are many) with the copy buttons.
      function otherSite(s, forced) {
        const from = s.from;
        const open = forced || ui.openSites.has(from);
        const linked = linksHere().some((l) => l.from === from);
        const head = h(
          'div',
          { class: 'vanish-ohead' },
          h(
            'div',
            { class: 'vanish-orow' },
            h(
              'button',
              {
                class: 'vanish-oh' + (open ? ' open' : ''),
                type: 'button',
                'aria-expanded': String(open),
                onclick: () => {
                  if (ui.openSites.has(from) || forced) ui.openSites.delete(from);
                  else ui.openSites.add(from);
                  saveView();
                  drawOtherList();
                },
              },
              icon(KI.chev, 12),
              siteIcon(from),
              h('span', { class: 'vanish-ohn', text: from })
            ),
            h(
              'button',
              {
                class: 'ib',
                type: 'button',
                'aria-label': 'Forget everything saved for ' + from,
                onclick: () => {
                  change(() => {
                    delete db.sites[from];
                  });
                  toast('Forgot ' + from, { label: 'Undo', run: undo });
                },
              },
              icon(KI.trash, 14)
            )
          ),
          h('div', { class: 'vanish-ometa' }, countChips(s.all), linked ? h('span', { class: 'vanish-applied' }, icon(KI.check, 13), 'Linked here') : h('button', { class: 'b vanish-apply', type: 'button', onclick: () => linkSite(from) }, icon(KI.link, 13), 'Apply all to this site'))
        );
        if (!open) return h('div', { class: 'vanish-osite', 'data-site': from }, head);
        const tickBtn = h('button', { class: 'b', type: 'button', disabled: !s.all.some(([k, x]) => ui.ticked.has(tickKey(from, k, x.id))), onclick: () => copyTicked(from) }, icon(KI.copy, 14), 'Copy ticked to this site');
        ui.tickBtns.set(from, tickBtn);
        return h(
          'div',
          { class: 'vanish-osite open', 'data-site': from },
          head,
          h(
            'div',
            { class: 'vanish-obody' },
            h(
              'div',
              { class: 'vanish-oitems' },
              s.items.map((x) => otherRow(from, x.kind, x.item, x.d))
            ),
            h('div', { class: 'vanish-ocopy' }, tickBtn, h('button', { class: 'b', type: 'button', onclick: () => copyAll(from) }, icon(KI.copy, 14), 'Copy all to this site'))
          )
        );
      }

      function otherHosts() {
        const saved = (k) => db.sites[k].rules.length + wordsIn(db.sites[k]).length;
        return Object.keys(db.sites).filter((k) => k !== HOST && k !== ALL && db.sites[k] && Array.isArray(db.sites[k].rules) && saved(k));
      }

      function sortItems(items) {
        const key = (x) => x.d.main.replace(/^[^\p{L}\p{N}]+/u, '');
        const byName = (a, b) => key(a).localeCompare(key(b), undefined, { sensitivity: 'base' });
        const order = { r: 0, p: 1, t: 2 };
        if (ui.sort === 'name') return items.slice().sort(byName);
        if (ui.sort === 'date') return items.slice().sort((a, b) => atOf(b.item) - atOf(a.item) || byName(a, b));
        return items.slice().sort((a, b) => order[a.k] - order[b.k]); // by kind, each kind in the order it was saved
      }

      function openAll(yes) {
        if (yes) for (const k of otherHosts()) ui.openSites.add(k);
        else ui.openSites.clear();
        saveView();
        drawOtherList();
      }

      // The sites, filtered by the search box and the kind, sorted. Searching opens every site that matches.
      function drawOtherList() {
        if (!ui.oList) return;
        ui.tickBtns = new Map();
        const q = ui.oSearch.value.replace(/\s+/g, ' ').trim().toLowerCase();
        const sites = [];
        for (const from of otherHosts()) {
          const all = filtersOf(from);
          let items = all.map(([kind, item]) => {
            const d = filterText(kind, item);
            return { kind, item, d, k: kindKey(kind, item) };
          });
          if (ui.kindF !== 'all') items = items.filter((x) => (ui.kindF === 'r') === (x.kind === 'r'));
          if (q && !from.toLowerCase().includes(q)) items = items.filter((x) => (x.d.main + ' ' + x.d.sub + ' ' + (x.d.sel || '') + ' ' + KINDS[x.k]).toLowerCase().includes(q));
          if (!items.length && (q || ui.kindF !== 'all')) continue;
          sites.push({ from, all, items: sortItems(items), newest: all.reduce((m, [, x]) => Math.max(m, atOf(x)), 0) });
        }
        if (ui.sort === 'date') sites.sort((a, b) => b.newest - a.newest || a.from.localeCompare(b.from));
        else sites.sort((a, b) => a.from.localeCompare(b.from));
        ui.oList.replaceChildren(...(sites.length ? sites.map((s) => otherSite(s, !!q)) : [h('div', { class: 'vanish-empty', text: q ? 'No filter on another site matches “' + q + '”.' : 'No filters of that kind on other sites.' })]));
      }

      function drawOthers() {
        const others = otherHosts();
        ui.oSum.textContent = 'Filters from other sites (' + others.length + ')';
        ui.others.hidden = !others.length;
        if (ui.others.open !== ui.othersOpen) ui.others.open = ui.othersOpen;
        drawOtherList();
      }

      /* ---- the panel: what Kit's menu shows under this tool's buttons ---- */
      // Is the old, separate Vanish script running on this page too? (Its menu, its stylesheet or its tags are here.)
      const oldScriptHere = () => !!document.querySelector('vanish-ui,style[data-vanish],[data-vanish-word],[data-vanish-temp]');

      // Built once and kept: Kit redraws its menu often, and boxes you are typing in must not lose their text.
      function ensurePanel() {
        if (ui.panel) return;
        ui.modeHelp = h('div', { class: 'vanish-help' });
        ui.oldNote = h('div', { class: 'vanish-note vanish-old', hidden: true, text: 'The separate Vanish script is also running on this page. Once your rules are imported here, switch it off in Tampermonkey.' });
        ui.moveCard = h(
          'div',
          { class: 'vanish-move', hidden: true },
          h('b', { text: 'Moving from the separate Vanish script?' }),
          h('ol', null, h('li', { text: 'Open its menu and choose Export.' }), h('li', { text: 'Choose Import here.' }), h('li', { text: 'Switch the old script off in Tampermonkey.' }))
        );
        ui.count = h('span', { class: 'vanish-n' });
        ui.list = h('div', { class: 'vanish-list' });
        ui.addIn = h('input', { class: 'in mono', type: 'text', placeholder: 'Advanced: a CSS selector, e.g. .newsletter-popup', spellcheck: false, autocomplete: 'off' });
        ui.addIn._enter = addCustom;
        ui.wordCount = h('span', { class: 'vanish-n' });
        ui.wordList = h('div', { class: 'vanish-list', hidden: true });
        ui.wordIn = h('input', { class: 'in', type: 'text', placeholder: 'Type a word to hide, e.g. sponsored', spellcheck: false, autocomplete: 'off', maxLength: 80 });
        ui.wordIn._enter = addWordFromBox;
        // Filters from other sites: built once, so the search box keeps its text while the list is redrawn.
        ui.oSum = h('summary');
        ui.oSearch = h('input', { class: 'in', type: 'search', placeholder: 'Search the filters of every other site', spellcheck: false, autocomplete: 'off', 'data-keep': 'vanish:others', oninput: () => drawOtherList() });
        const kindPick = select(
          [
            ['all', 'All kinds'],
            ['r', 'Hidden things'],
            ['w', 'Words'],
          ],
          ui.kindF,
          (v) => {
            ui.kindF = v;
            saveView();
            drawOtherList();
          }
        );
        const sortPick = select(
          [
            ['kind', 'Sort by kind'],
            ['name', 'Sort by name'],
            ['date', 'Newest first'],
          ],
          ui.sort,
          (v) => {
            ui.sort = v;
            saveView();
            drawOtherList();
          }
        );
        kindPick.setAttribute('aria-label', 'Show which kind');
        sortPick.setAttribute('aria-label', 'Sort');
        ui.oList = h('div', { class: 'vanish-olist' });
        ui.others = h(
          'details',
          { class: 'vanish-others' },
          ui.oSum,
          h('div', { class: 'vanish-ohelp', text: 'Apply all links a whole site’s filters here as one set that stays in step with that site. Or copy them: tick some, copy them all, or drag one onto this site’s list above. A copy is this site’s own.' }),
          h(
            'div',
            { class: 'vanish-otools' },
            ui.oSearch,
            h('div', { class: 'vanish-obar' }, kindPick, sortPick, h('button', { class: 'b', type: 'button', onclick: () => openAll(true) }, 'Expand all'), h('button', { class: 'b', type: 'button', onclick: () => openAll(false) }, 'Collapse all'))
          ),
          ui.oList
        );
        ui.others.addEventListener('toggle', () => {
          if (ui.othersOpen === ui.others.open) return;
          ui.othersOpen = ui.others.open;
          saveView();
        });
        ui.linkCount = h('span', { class: 'vanish-n' });
        ui.linkHead = h('div', { class: 'vanish-sh' }, 'Linked from other sites', ui.linkCount);
        ui.linkList = h('div', { class: 'vanish-list' });
        // This site's part: a filter from another site dragged onto it is copied here.
        ui.here = h(
          'div',
          { class: 'vanish-here' },
          h('div', { class: 'vanish-drophint', text: 'Drop it here to copy it to this site' }),
          h('div', { class: 'vanish-sh' }, 'Hide by word', ui.wordCount),
          h('div', { class: 'vanish-wordrow' }, ui.wordIn, h('button', { class: 'b', type: 'button', title: 'Hide every post, row or card that mentions this, on every page of this site', onclick: () => addWordFromBox() }, icon(KI.plus), 'Add')),
          ui.wordList,
          h('div', { class: 'vanish-sh' }, 'Hidden on this site', ui.count),
          ui.list,
          h('div', { class: 'vanish-addrow' }, ui.addIn, h('button', { class: 'b', type: 'button', title: 'Hide whatever this CSS selector matches', onclick: addCustom }, icon(KI.plus), 'Add')),
          ui.linkHead,
          ui.linkList
        );
        ui.clearBtn = h('button', { class: 'b bad', type: 'button', title: 'Forget every rule and word saved for this site', onclick: clearSite }, icon(KI.trash), h('span', { text: 'Clear site' }));
        // The file box lies over the Import button, so it is your own click that opens the browser's file chooser.
        ui.file = h('input', { type: 'file', class: 'vanish-file', accept: '.json,application/json', title: 'Add rules and words from an exported file', tabIndex: -1, onchange: onImportFile, onmousedown: (e) => evPrevent(e) });
        ui.panel = h(
          'div',
          { class: 'vanish-panel' },
          ui.modeHelp,
          ui.oldNote,
          ui.moveCard,
          ui.here,
          ui.others,
          h('div', { class: 'vanish-pf' }, h('button', { class: 'b', type: 'button', title: 'Save every rule and word to a file', onclick: exportRules }, icon(KI.save), 'Export'), h('span', { class: 'b vanish-import' }, icon(VI.load), 'Import', ui.file), ui.clearBtn),
          h('div', { class: 'vanish-sh', text: 'Shortcuts and this site' })
        );
        ui.panel.addEventListener(
          'mousemove',
          (e) => {
            ui.mx = e.clientX;
            ui.my = e.clientY;
          },
          true
        );
        ui.list.addEventListener('mouseleave', () => preview(null));
        ui.wordList.addEventListener('mouseleave', () => preview(null));
      }

      function renderPanel() {
        ensurePanel();
        ui.drawing = true; // rows are taken away and rebuilt: a box in one of them is not being "left"
        try {
          drawPanel();
        } finally {
          ui.drawing = false;
        }
      }
      function drawPanel() {
        clearPreview(); // the rows are rebuilt below, so any preview tied to an old row ends here
        ui.quiet = { x: ui.mx, y: ui.my };
        const mode = picker.on ? picker.mode : '';
        if (mode === 'hide') ui.modeHelp.textContent = 'Hide mode is on. Click anything on the page to remove it.';
        else if (mode === 'edit') ui.modeHelp.textContent = 'Edit mode is on. Click something on the page, then use the tools in the bar.';
        else if (mode === 'focus') ui.modeHelp.textContent = focused.el ? 'Focus is on. Everything except the part you chose is hidden.' : 'Focus mode is on. Click the one thing you want to keep.';
        else ui.modeHelp.textContent = 'Hide mode lets you click anything on the page to remove it.';
        ui.oldNote.hidden = !oldScriptHere();
        ui.moveCard.hidden = Object.keys(db.sites).length > 0; // shown only while nothing at all is saved

        const rows = rulesHere();
        ui.count.textContent = rows.length ? String(rows.length) : '';
        if (ui.editing && !rows.some((x) => x.rule.id === ui.editing.id)) ui.editing = null;
        if (rows.length) ui.list.replaceChildren(...rows.map(ruleRow));
        else ui.list.replaceChildren(h('div', { class: 'vanish-empty' }, 'Nothing is hidden here yet.', h('br'), 'Turn on hide mode, then click anything on the page.'));

        const words = wordsHere();
        ui.wordCount.textContent = words.length ? String(words.length) : '';
        ui.wordList.replaceChildren(...words.map(wordRow));
        ui.wordList.hidden = !words.length;

        const links = linksHere();
        if (ui.unlinking && !links.some((l) => l.from === ui.unlinking)) ui.unlinking = null;
        ui.linkCount.textContent = links.length ? String(links.length) : '';
        ui.linkHead.hidden = ui.linkList.hidden = !links.length;
        ui.linkList.replaceChildren(...links.map(linkCard));

        drawOthers();
      }

      // Kit asks for this every time it draws its menu with this tool's part open.
      function panel() {
        if (dead) return null;
        const had = !!(ui.previewId || ui.wordPreview || ui.previewEls);
        renderPanel();
        syncCommands(); // a shortcut changed in the menu shows in the Tampermonkey entry too
        if (had) {
          syncCss();
          tick();
        }
        return ui.panel;
      }

      /* ══════════════════════════════════════════════════════════════════════
         9. Wiring: repaint, keys, the Tampermonkey menu, start-up and switching off
         ══════════════════════════════════════════════════════════════════════ */
      function refresh() {
        if (dead) return;
        syncWords();
        clearPreview();
        ctx.refreshMenu(); // Kit redraws its menu, which asks panel() above for this tool's part
        syncCss();
        renderBar();
        syncCommands();
        picker.dirty = true;
        tick();
      }

      // The same commands in the Tampermonkey toolbar menu. Kit removes them when the tool is switched off.
      let commandKey = '';
      let commands = [];
      function syncCommands() {
        if (dead) return;
        const rulesN = rulesHere().length;
        const wordsN = wordsHere().length;
        const hiding = picker.on && picker.mode === 'hide';
        const keys = ctx.keyLabel('open'); // the shortcut as it is now: it can be changed in Kit's menu
        const key = [hiding, rulesN, wordsN, ui.peek, keys].join('|');
        if (key === commandKey) return;
        commandKey = key;
        for (const off of commands) off();
        commands = [
          ctx.menuCommand(TOOL_NAME + ': ' + plural(rulesN, 'rule') + (wordsN ? ' and ' + plural(wordsN, 'word') : '') + ' on this site' + (keys ? '  (' + keys + ')' : ''), toggleSection),
          ctx.menuCommand(hiding ? 'Turn off hide mode' : 'Turn on hide mode', togglePicker),
          ctx.menuCommand('Clear pop-ups', () => clearPopups()),
          ctx.menuCommand(ui.peek ? 'Stop peeking' : 'Peek at what is hidden', togglePeek),
        ];
      }

      // Was this key pressed inside the page element that is being typed into (edit mode's "Edit text")?
      const typingInto = (e) => !!edit.typing && !!e.composedPath && e.composedPath().includes(edit.typing);

      // Keys while a mode is on. Kit asks this first for every real key press (after its own menu shortcut,
      // typing in its own boxes, and the single keys that work while the menu is open). The answers:
      // true = used, 'typed' = let the browser type it but keep it from the site, 'free' = not used and the
      // mode is resting, false = not used.
      function onModeKey(e) {
        if (!picker.on) return 'free';
        // Typing into the page in edit mode: every key is text, and the site hears none of it.
        if (typingInto(e)) {
          if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
            finishTyping();
            return true;
          }
          return 'typed';
        }
        // Once focused, the page is yours to use again: it gets every key except Esc (and Esc too while you type in a box).
        const idle = picker.mode === 'focus' && !!focused.el;
        if (e.key === 'Escape') {
          if (ctx.menuOpen()) return idle ? 'free' : false; // Kit closes its menu first
          if (idle && ctx.isTyping(e)) return 'free';
          backOut();
          return true;
        }
        if (idle) return 'free';
        if (fromUi(e) && (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab')) return false; // working one of Kit's buttons
        const hide = picker.mode === 'hide';
        if (e.ctrlKey || e.metaKey || e.altKey) {
          if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyZ') {
            undo();
            return true;
          }
          return false;
        }
        switch (e.code) {
          case 'ArrowUp':
            widen();
            break;
          case 'ArrowDown':
            narrow();
            break;
          case 'KeyS':
            if (!hide) return false;
            cycleBreadth();
            break;
          case 'KeyZ':
            if (!e.repeat) undo();
            break;
          case 'KeyP':
            if (!hide) return false;
            if (!e.repeat) togglePeek();
            break;
          case 'KeyM':
            if (!e.repeat) toggleSection();
            break;
          case 'KeyT':
            if (!e.repeat) flipDock();
            break;
          case 'Enter':
            if (!e.repeat) commit(e.shiftKey);
            break;
          default:
            return false;
        }
        return true;
      }

      ctx.onKey('open', toggleSection);
      ctx.onKey('open2', toggleSection);
      ctx.onKey('hide', () => toggleMode('hide'));
      ctx.onKey('edit', () => toggleMode('edit'));
      ctx.onKey('focus', () => toggleFocus());
      ctx.onKey('popups', () => clearPopups());

      // When Kit's menu closes: previews end, and so does peeking unless a mode is on.
      ctx.onMenu((open) => {
        if (dead || open) return;
        ui.editing = null;
        if (!picker.on) ui.peek = false;
        refresh();
        tick();
      });

      ctx.on(
        window,
        'scroll',
        () => {
          if (picker.on || ui.previewEls) tick();
        },
        { capture: true, passive: true }
      );
      ctx.on(window, 'resize', () => tick(), { passive: true });

      // Rules saved in another tab apply here straight away.
      ctx.onData(() => {
        if (dead) return;
        db = readDb();
        refresh();
      });

      // "This page only" rules need to know when a single-page app changes the address without reloading.
      let lastPath = location.pathname;
      function onUrl() {
        if (dead || location.pathname === lastPath) return;
        lastPath = location.pathname;
        syncWords(true); // a new page inside the same tab: read it afresh
        refresh();
        repairSoon();
      }
      ctx.on(window, 'popstate', onUrl);
      ctx.on(window, 'hashchange', onUrl);
      try {
        if (window.navigation && window.navigation.addEventListener) ctx.on(window.navigation, 'currententrychange', onUrl);
        else ctx.every(1000, onUrl);
      } catch (_) {
        ctx.every(1000, onUrl);
      }

      // The chat can add hide rules and word rules through these (see Kit.api in the core).
      Kit.api.vanish = { addRule: (sel) => addRule(sel), addWord: (text) => addWord(text), validSel, coversPage, cleanWord };

      /* ---- start-up ---- */
      ctx.ui.css(UI_CSS);
      const moved = migrateWordRules();
      if (moved.length) ctx.whenLoaded(() => toast('Turned ' + plural(moved.length, 'selector rule') + ' into ' + (moved.length === 1 ? 'a word rule' : 'word rules') + ': ' + moved.map((t) => '“' + t + '”').join(', '), { label: 'Undo', run: undo }));
      syncWords();
      syncCss();
      syncCommands();
      // Once the whole page is here, judge "how big is this item" again, then look for rules the site has broken.
      const settle = () => {
        syncWords(true);
        syncCss();
      };
      if (document.readyState === 'loading') ctx.whenLoaded(settle);
      if (document.readyState === 'complete') repairSoon();
      else
        ctx.on(window, 'load', () => {
          settle();
          repairSoon(); // give the page a moment to settle first
        });
      ctx.whenLoaded(() => ctx.after(2500, keepIcon)); // this site's small picture, for the list on other sites

      /* ---- switching off: put the page back exactly as the site made it ---- */
      function stop() {
        dead = true; // from here on nothing of this tool's repaints or reacts
        // leave whatever mode was on
        finishTyping();
        clearInterval(focused.watch);
        focused.el = null;
        clearFocusMarks();
        picker.on = false;
        picker.cur = null;
        dropMode();
        // text typed into the page comes out again
        for (const [el, kids] of edit.orig) if (el.isConnected) el.replaceChildren(...kids);
        edit.orig.clear();
        // "for now" hides, and whatever "clear pop-ups" unlocked
        for (const el of qsa('[data-kv-temp]')) el.removeAttribute('data-kv-temp');
        for (const el of popped.inert) el.inert = true;
        for (const el of qsa('[data-kv-unblock]')) el.removeAttribute('data-kv-unblock');
        if (document.documentElement) document.documentElement.removeAttribute('data-kv-unlock');
        // word tags, and words taken out of sentences
        for (const el of qsa('[data-kv-word]')) el.removeAttribute('data-kv-word');
        restoreStripped();
        if (wordScan.obs) wordScan.obs.disconnect();
        wordScan.obs = null;
        clearTimeout(repairTimer);
        clearTimeout(sureTimer);
        if (raf) cancelAnimationFrame(raf);
        for (const t of shown) t.close();
        shown.clear();
        if (Kit.api.vanish) delete Kit.api.vanish;
        // Kit itself takes away the stylesheet, the floating pieces, the listeners, the timers and the toolbar commands.
      }

      return {
        stop,
        panel,
        toggleMode,
        toggleFocus,
        clearPopups,
        togglePeek,
        undo,
        state: () => ({ mode: picker.on ? picker.mode : '', focused: !!focused.el, peek: ui.peek }),
      };
    }

    /* The look of the floating pieces and of this tool's part of the menu. Class names start with "vanish-". */
    const UI_CSS = [
      '.vanish-boxes,.vanish-label,.vanish-dock,.vanish-panel{--vh:#ff5f5f;--vk:#3dd68c}',

      /* highlight boxes and the label that follows the highlight */
      '.layer>.vanish-boxes{position:fixed;inset:0;overflow:hidden;pointer-events:none}',
      '.vanish-box{position:fixed;display:none;pointer-events:none;border-radius:3px;outline:1.5px solid rgba(255,95,95,.7);outline-offset:-1px;background:repeating-linear-gradient(-45deg,rgba(255,95,95,.26) 0 6px,rgba(255,95,95,.12) 6px 12px)}',
      '.vanish-box.main{outline:2px solid var(--vh);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 6px 24px rgba(255,95,95,.28)}',
      '.vanish-box.keep{outline-color:var(--vk);background:rgba(61,214,140,.2)}',
      '.vanish-box.keep.main{box-shadow:0 0 0 1px rgba(0,0,0,.35),0 6px 24px rgba(61,214,140,.28)}',
      '.vanish-box.poof{display:block;animation:vanish-poof .28s cubic-bezier(.3,.7,.3,1) forwards}',
      '@keyframes vanish-poof{to{opacity:0;transform:scale(.94);filter:blur(4px)}}',
      '.vanish-box.edit{outline-color:rgba(138,180,255,.9);background:rgba(138,180,255,.14)}',
      '.vanish-box.edit.main{outline:2px solid var(--focus);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 6px 24px rgba(138,180,255,.28)}',
      '.vanish-box.sel{outline:2px solid var(--focus);background:none;box-shadow:0 0 0 1px rgba(0,0,0,.4),0 0 0 5px rgba(138,180,255,.25)}',
      '.vanish-box.only{outline-color:var(--vk);background:rgba(61,214,140,.16)}',
      '.vanish-box.only.main{outline:2px solid var(--vk);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 6px 24px rgba(61,214,140,.28)}',
      '.layer>.vanish-label{position:fixed;left:0;top:0;display:none;pointer-events:none;max-width:min(440px,calc(100vw - 8px));padding:3px 7px;border-radius:6px;background:var(--vh);color:#1a0606;font:600 11px/1.4 var(--mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 8px rgba(0,0,0,.35)}',
      '.layer>.vanish-label.keep,.layer>.vanish-label.only{background:var(--vk);color:#04180d}',
      '.layer>.vanish-label.edit{background:var(--focus);color:#06122a}',

      /* the bar shown while a mode is on */
      '.layer>.vanish-dock{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:8px;width:min(800px,calc(100vw - 24px));pointer-events:none}',
      '.layer>.vanish-dock.top{bottom:auto;top:16px}',
      '.vanish-bar{pointer-events:auto;width:100%;display:flex;flex-direction:column;gap:7px;padding:8px;border-radius:16px;animation:rise .18s ease-out}',
      '.vanish-r1,.vanish-r2{display:flex;align-items:center;gap:7px;min-width:0}',
      '.vanish-brand{display:flex;align-items:center;gap:8px;font-weight:700;padding:0 4px 0 6px;white-space:nowrap}',
      '.vanish-dot{width:9px;height:9px;border-radius:50%;background:var(--vh);box-shadow:0 0 0 3px rgba(255,95,95,.25)}',
      '.vanish-mode{font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px;background:var(--raise2)}',
      '.vanish-chip{flex:1;min-width:0;padding:7px 10px;border-radius:9px;background:rgba(0,0,0,.35);border:1px solid var(--line);font:500 12px/1.3 var(--mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#ffd9d9}',
      '.vanish-chip.keep{color:#c9f7df}',
      '.vanish-bar.edit .vanish-chip{color:#d7e5ff}',
      '.vanish-bar.focus .vanish-chip{color:#c9f7df}',
      '.vanish-bar .vanish-chip.idle{font-family:inherit;color:var(--mute)}',
      '.vanish-bar.edit .vanish-dot{background:var(--focus);box-shadow:0 0 0 3px rgba(138,180,255,.25)}',
      '.vanish-bar.focus .vanish-dot{background:var(--vk);box-shadow:0 0 0 3px rgba(61,214,140,.25)}',
      '.vanish-seg{display:flex;align-items:center;gap:2px;padding:2px;border-radius:9px;background:rgba(0,0,0,.35);border:1px solid var(--line);white-space:nowrap}',
      '.vanish-sg{padding:5px 9px;border-radius:7px;color:var(--mute);font-size:12px;display:flex;gap:6px;align-items:center}',
      '.vanish-sg.on{background:var(--vh);color:#1a0606;font-weight:700}',
      '.vanish-sg i{font-style:normal;font-size:11px;opacity:.75}',
      '.vanish-seg kbd{margin:0 4px}',
      '.vanish-bar .b{padding:6px 9px}',
      '.vanish-bar .b.sq{padding:6px}',
      '.vanish-bar .b.on{background:rgba(61,214,140,.24);color:#c9f7df;box-shadow:none}',
      '.vanish-r2 .b{flex:none}',
      '.vanish-hint{display:inline-flex;align-items:center;gap:5px;color:var(--mute);font-size:12px;white-space:nowrap;padding:0 2px;min-width:0;overflow:hidden}',
      '.vanish-grow{flex:1 1 0;min-width:0}',
      '.vanish-n{font-size:11px;font-weight:700;min-width:18px;text-align:center;padding:1px 6px;border-radius:999px;background:rgba(255,255,255,.16);letter-spacing:0}',
      '.vanish-n:empty{display:none}',
      '@media (max-width:860px){.vanish-hint{display:none}}',
      '.vanish-tools{position:relative;flex-wrap:wrap;row-gap:6px}',
      '.vanish-bar .vanish-tools .b{padding:5px 8px;font-size:12px}',
      '.vanish-bar .vanish-tools .b.on{background:rgba(138,180,255,.26);color:#e4edff}',
      '.vanish-say{color:var(--mute);font-size:12px;padding:5px 4px}',
      '.vanish-ghost{position:absolute;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0}',

      /* this tool's part of the menu: the mode buttons Kit draws, then the panel */
      '.tool[data-tool="vanish"] .acts{display:grid;grid-template-columns:1fr 1fr;gap:6px}',
      '.tool[data-tool="vanish"] .acts .b{justify-content:space-between;min-width:0;padding:8px 10px}',
      '.tool[data-tool="vanish"] .acts .b span{overflow:hidden;text-overflow:ellipsis}',
      '.vanish-panel{display:flex;flex-direction:column;gap:9px;min-width:0}',
      '.vanish-help{font-size:12px;line-height:1.45;color:var(--mute)}',
      '.vanish-note{font-size:12px;line-height:1.5;padding:9px 11px;border-radius:10px;background:rgba(255,180,84,.12);border:1px solid rgba(255,180,84,.4)}',
      '.vanish-move{font-size:12px;line-height:1.55;padding:10px 12px;border-radius:10px;background:rgba(0,0,0,.22);border:1px solid var(--line)}',
      '.vanish-move b{display:block;margin-bottom:3px}',
      '.vanish-move ol{margin:0;padding-left:18px;color:var(--mute)}',
      '.vanish-sh{display:flex;align-items:center;gap:8px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--mute);margin-top:4px}',
      '.vanish-list{display:flex;flex-direction:column;gap:6px}',
      '.vanish-row{display:flex;gap:9px;align-items:flex-start;padding:9px;border-radius:11px;background:rgba(0,0,0,.22);border:1px solid transparent}',
      '.vanish-row:hover{border-color:var(--line);background:rgba(0,0,0,.32)}',
      '.vanish-row.off .vanish-sel,.vanish-row.off .vanish-wtext{opacity:.45;text-decoration:line-through}',
      '.vanish-ck{margin:2px 0 0;width:15px;height:15px;accent-color:var(--vh);cursor:pointer;flex:none}',
      '.vanish-rmain{flex:1;min-width:0;display:flex;flex-direction:column;gap:7px}',
      '.vanish-sel{font:500 12px/1.4 var(--mono);word-break:break-all;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;color:#ffd9d9}',
      '.vanish-wtext{font-size:13px;font-weight:600;word-break:break-word}',
      '.vanish-rmeta{display:flex;flex-wrap:wrap;align-items:center;gap:6px}',
      '.pickr.vanish-pick{padding:3px 4px;font-size:11.5px;max-width:150px}',
      '.vanish-restyled{font-size:11.5px;color:var(--mute)}',
      '.vanish-pill{font-size:10.5px;font-weight:700;padding:1px 6px;border-radius:999px;background:rgba(138,180,255,.24);color:#dbe7ff;white-space:nowrap}',
      '.vanish-hits{font-size:11px;color:var(--mute);margin-left:auto;white-space:nowrap}',
      '.vanish-hits.zero{opacity:.6}',
      '.vanish-hits.warn{color:#ffb4b4;opacity:1}',
      '.vanish-ract{display:flex;flex-direction:column;gap:2px}',
      '.vanish-addrow,.vanish-wordrow{display:flex;gap:6px}',
      '.vanish-addrow .in,.vanish-wordrow .in{flex:1}',
      '.vanish-empty{padding:14px 12px;text-align:center;color:var(--mute);border:1px dashed var(--line);border-radius:11px;line-height:1.7;font-size:12.5px}',
      '.vanish-others{font-size:12px;color:var(--mute)}',
      '.vanish-others[hidden]{display:none}',
      '.vanish-others summary{cursor:pointer;padding:4px 2px;font-weight:600;color:var(--fg)}',
      '.vanish-here{position:relative;display:flex;flex-direction:column;gap:9px;min-width:0;border-radius:12px}',
      '.vanish-drophint{display:none;position:absolute;left:0;right:0;top:0;z-index:1;padding:6px;text-align:center;font-size:12px;color:var(--fg);background:var(--bg);border:1px dashed var(--line);border-radius:9px;pointer-events:none}',
      '.vanish-here.vanish-drop{outline:2px dashed var(--line);outline-offset:4px}',
      '.vanish-here.vanish-drop .vanish-drophint{display:block}',
      '.vanish-here.vanish-drop.over{outline-color:var(--vk);background:rgba(61,214,140,.07)}',
      '.vanish-here.vanish-drop.over .vanish-drophint{border-color:var(--vk)}',
      '.vanish-ohelp{padding:0 2px;line-height:1.45;margin-top:4px}',
      '.vanish-otools{display:flex;flex-direction:column;gap:6px;margin:8px 0}',
      '.vanish-obar{display:flex;flex-wrap:wrap;align-items:center;gap:6px}',
      '.vanish-obar .b{flex:none;padding:4px 8px;font-size:11.5px;white-space:nowrap}',
      '.vanish-obar .pickr.vanish-pick{flex:1 1 0;min-width:0;max-width:none}',
      '.vanish-olist{display:flex;flex-direction:column;gap:8px}',
      '.vanish-osite,.vanish-lset{display:flex;flex-direction:column;gap:7px;padding:8px 9px;border-radius:12px;background:rgba(0,0,0,.16);border:1px solid var(--line)}',
      '.vanish-ohead{display:flex;flex-direction:column;gap:5px}',
      '.vanish-orow,.vanish-lhead{display:flex;align-items:center;gap:8px;min-width:0}',
      '.vanish-oh{flex:1;min-width:0;display:flex;align-items:center;gap:7px;padding:2px 0;background:none;border:0;font:inherit;font-size:13px;font-weight:600;line-height:1.3;color:var(--fg);cursor:pointer;text-align:left}',
      '.vanish-oh>svg{flex:none;transition:transform .12s;color:var(--mute)}',
      '.vanish-oh.open>svg{transform:rotate(90deg)}',
      '.vanish-ohn{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.vanish-ico{flex:none;width:18px;height:18px;border-radius:5px;object-fit:contain;display:inline-flex;align-items:center;justify-content:center;font-family:inherit;font-size:10.5px;font-weight:700;line-height:1;color:#fff}',
      '.vanish-ico.l0{background:#b45b5b}.vanish-ico.l1{background:#4f7fb8}.vanish-ico.l2{background:#3f9a72}.vanish-ico.l3{background:#9a6fc0}.vanish-ico.l4{background:#b8873a}.vanish-ico.l5{background:#4b9aa6}',
      '.vanish-ometa{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding-left:19px}',
      '.vanish-counts{display:flex;flex-wrap:wrap;gap:5px;flex:1;min-width:0}',
      '.vanish-cnt,.vanish-kind{display:inline-flex;align-items:center;gap:5px;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px;background:rgba(255,255,255,.08);color:var(--fg);white-space:nowrap}',
      '.vanish-cnt::before,.vanish-kind::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--vh)}',
      '.vanish-cnt.k-p::before,.vanish-kind.k-p::before{background:#f0b44c}',
      '.vanish-cnt.k-t::before,.vanish-kind.k-t::before{background:#8ab4ff}',
      '.vanish-apply{padding:4px 9px;font-size:11.5px;white-space:nowrap}',
      '.vanish-applied,.vanish-linktag{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:600;color:var(--vk);white-space:nowrap}',
      '.vanish-obody{display:flex;flex-direction:column;gap:7px}',
      '.vanish-oitems{display:flex;flex-direction:column;gap:5px;max-height:320px;overflow-y:auto;overscroll-behavior:contain;padding-right:2px}',
      '.vanish-crow{display:flex;gap:8px;align-items:flex-start;padding:7px 8px;border-radius:10px;background:rgba(0,0,0,.2);border:1px solid transparent;cursor:grab;touch-action:none}',
      '.vanish-crow:hover{border-color:var(--line)}',
      '.vanish-crow.dup{cursor:default}',
      '.vanish-crow.dup .vanish-cmain{opacity:.6}',
      '.vanish-crow.dragging{cursor:grabbing;border-color:var(--vk);opacity:.75}',
      '.vanish-lrow{cursor:default;touch-action:auto}',
      '.vanish-lrow.out .vanish-cmain{opacity:.5}',
      '.vanish-cmain{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}',
      '.vanish-ctop{display:flex;align-items:baseline;gap:7px;min-width:0}',
      '.vanish-ct{flex:1;min-width:0;color:var(--fg);font-size:12.5px;line-height:1.35;word-break:break-word}',
      '.vanish-cs{font-size:11px;line-height:1.35}',
      '.vanish-csel{font:500 11px/1.35 var(--mono);color:#ffd9d9;opacity:.8;word-break:break-all;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
      '.vanish-cmeta{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:10.5px}',
      '.vanish-state{color:var(--vk)}',
      '.vanish-state.no{color:#ffb4b4}',
      '.vanish-dup{flex:none;font-size:10.5px}',
      '.vanish-ocopy{display:flex;gap:6px;flex-wrap:wrap}',
      '.vanish-ocopy .b{flex:1 1 0;min-width:0;font-size:12px;white-space:nowrap}',
      '.vanish-ocopy .b:disabled,.vanish-obar .b:disabled{opacity:.5;cursor:default}',
      '.vanish-lset.off .vanish-oh,.vanish-lset.off .vanish-lstat{opacity:.6}',
      '.vanish-lacts{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding-left:38px}',
      '.vanish-lacts .b,.vanish-lask .b{padding:4px 9px;font-size:11.5px}',
      '.vanish-lstat{flex:1;min-width:0;font-size:11.5px;color:var(--mute)}',
      '.vanish-lask{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px;border-radius:9px;background:rgba(255,180,84,.1);border:1px solid rgba(255,180,84,.35)}',
      '.vanish-lq{flex:1 1 100%;font-size:12px;color:var(--fg)}',
      '.vanish-pf{display:flex;gap:6px}',
      '.vanish-pf .b{flex:1 1 0;min-width:0;font-size:12px}',
      '.vanish-pf .b.sure{background:rgba(255,107,107,.28)}',
      '.vanish-import{position:relative;overflow:hidden;cursor:pointer}',
      '.vanish-file{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:0}',
    ].join('\n');

    const whenOn = (fn) => () => (live ? fn(live) : undefined);

    Kit.tool({
      id: 'vanish',
      name: TOOL_NAME,
      blurb: 'Click anything to hide it for good, hide by word, clear pop-ups, and restyle or focus parts of a page.',
      help: HELP,
      frames: false,
      siteMode: 'all',
      defaultOn: true,
      panelFirst: true, // in the menu, the buttons and the lists come before the shortcuts
      keys: [
        { id: 'open', label: 'Open the Hide and edit menu', combo: { code: 'KeyH', alt: true, shift: true } },
        { id: 'open2', label: 'Open the Hide and edit menu (second shortcut)', combo: { code: 'KeyH', ctrl: true, shift: true } },
        // "menu" keys work only while Kit's menu is open, and are shown on the buttons below
        { id: 'hide', label: 'Hide mode, while the Kit menu is open', combo: { code: 'KeyH' }, menu: true },
        { id: 'edit', label: 'Edit mode, while the Kit menu is open', combo: { code: 'KeyE' }, menu: true },
        { id: 'focus', label: 'Focus mode, while the Kit menu is open', combo: { code: 'KeyF' }, menu: true },
        { id: 'popups', label: 'Clear pop-ups, while the Kit menu is open', combo: { code: 'KeyC' }, menu: true },
      ],
      // The buttons at the top of this tool's part of the menu. The chat can offer each of them too.
      actions: [
        { id: 'hide', label: 'Hide mode', run: whenOn((l) => l.toggleMode('hide')), on: () => !!live && live.state().mode === 'hide' },
        { id: 'edit', label: 'Edit mode', run: whenOn((l) => l.toggleMode('edit')), on: () => !!live && live.state().mode === 'edit' },
        { id: 'focus', label: 'Focus mode', run: whenOn((l) => l.toggleFocus()), on: () => !!live && live.state().mode === 'focus', text: () => (live && live.state().focused ? 'Exit focus' : 'Focus mode') },
        { id: 'popups', label: 'Clear pop-ups', run: whenOn((l) => l.clearPopups()) },
        { id: 'peek', label: 'Peek at what is hidden', run: whenOn((l) => l.togglePeek()), on: () => !!live && live.state().peek, text: () => (live && live.state().peek ? 'Stop peeking' : 'Peek at what is hidden') },
        { id: 'undo', label: 'Undo the last change', run: whenOn((l) => l.undo()) },
      ],
      panel: () => (live ? live.panel() : null),
      start(ctx) {
        live = run(ctx);
        return () => {
          const was = live;
          live = null;
          was.stop();
        };
      },
    });
