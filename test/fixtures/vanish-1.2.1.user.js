// ==UserScript==
// @name         Vanish — click to hide anything
// @namespace    vanish.userscript
// @version      1.2.1
// @description  Click anything on any website to hide it for good, hide posts by word, clear pop-ups, and restyle or focus parts of a page. Remembers per site, with undo, peek-and-restore and import/export.
// @icon         data:image/svg+xml,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%2064%2064'%3E%3Crect%20width%3D'64'%20height%3D'64'%20rx%3D'15'%20fill%3D'%2317171b'%2F%3E%3Crect%20x%3D'14'%20y%3D'14'%20width%3D'36'%20height%3D'36'%20rx%3D'7'%20fill%3D'none'%20stroke%3D'%23ff5f5f'%20stroke-width%3D'5'%20stroke-dasharray%3D'7%206'%2F%3E%3Ccircle%20cx%3D'32'%20cy%3D'32'%20r%3D'5'%20fill%3D'%23ff5f5f'%2F%3E%3C%2Fsvg%3E
// @match        *://*/*
// @run-at       document-start
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// ==/UserScript==

/*
  HOW THIS WORKS, IN PLAIN WORDS
  ------------------------------
  1. Tampermonkey runs this file on every page whose address fits the @match line above.
  2. When you click something in hide mode, the script does not remember the element itself
     (it is gone the moment you leave the page). It works out a CSS selector, which is a short
     description of where that element sits, e.g.  #sidebar .promo-box
  3. That selector is saved under the site's name with GM_setValue (Tampermonkey's storage).
  4. On every later visit, before the page has drawn anything, the script writes one stylesheet
     that says  <selector> { display: none }  for each saved selector. The browser does the rest,
     including for content the site loads later.
  5. Words work differently, because CSS cannot read text. For each word you save, the script
     reads the page's text as it arrives, finds the post, row or card that mentions the word and
     tags it; the stylesheet hides anything carrying that tag. This runs on every page of the
     site, so nothing has to be clicked again.
  6. Edit mode saves small style changes (size, colours, dimming, un-sticking) the same way rules
     are saved. Focus mode, "hide for now", typed-in text and "clear pop-ups" last until you reload.

  SHORTCUTS
    Alt+Shift+H  or  Ctrl+Shift+H   open / close the menu   (Option+Shift+H on a Mac)
    With the menu open:  H = hide mode   E = edit mode   F = focus mode   C = clear pop-ups
    In any mode:    M = menu   T = move the bar   Esc = back out one step
    In hide mode:   click = hide   Shift+click = hide just for now
                    ↑ ↓ = grow / shrink the selection (or hold Alt and scroll)
                    S = this one / similar ones   Z = undo   P = peek at hidden things
    In edit mode:   click = select, then use the tools in the bar   Z = undo
    In focus mode:  click = keep only that. Once focused, the page gets the keyboard back;
                    Esc exits focus, and the menu shortcut still works.
  The same commands are in the Tampermonkey toolbar menu.
*/

(function () {
  'use strict';
  if (window.top !== window.self) return;

  /* ══════════════════════════════════════════════════════════════════════
     0. Things you can safely change
     ══════════════════════════════════════════════════════════════════════ */
  const HOTKEYS = {
    // Any of these opens the menu. Hide mode is switched on from inside it.
    menu: [
      { code: 'KeyH', alt: true, shift: true },
      { code: 'KeyH', ctrl: true, shift: true },
    ],
  };
  const MAX_BOXES = 150; // most highlight boxes drawn at once
  const STORE_KEY = 'vanish:v1';

  const HOST = (location.hostname || 'local-file').replace(/^www\./, '');
  const ALL = '*'; // the bucket for rules that apply on every website
  const IS_MAC = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');

  const ui = { host: null, shadow: null, boxes: [], peek: false, previewId: null, previewEls: null, wordPreview: null, quiet: null, mx: -99, my: -99, panelOpen: false, othersOpen: false, top: false };
  const picker = { on: false, mode: 'hide', base: null, depth: 0, breadth: 0, cur: null, x: -1, y: -1, dirty: false };
  const edit = { el: null, sel: '', typing: null, wasEditable: null, orig: new Map() }; // edit mode: what is selected, what is being typed in
  const focused = { el: null, watch: 0 }; // focus mode: the one thing being kept
  const marks = { temp: false, unlock: false }; // which "for now" tags are in use on this page
  const popped = { items: [], inert: [] }; // what the last "clear pop-ups" did, so it can be undone

  /* ══════════════════════════════════════════════════════════════════════
     1. Saved rules and words
     Shape:  { v: 1, sites: { "example.com": { paused: false,
                                               rules: [ {id, sel, mode, on, path?, style?, alt?, fp?} ],
                                               words: [ {id, text, on} ] },
                              "*": {...} } }          ("*" holds what applies on every website)
     ══════════════════════════════════════════════════════════════════════ */
  let db = readDb();
  const past = []; // snapshots for undo

  function readDb() {
    try {
      const raw = GM_getValue(STORE_KEY, '');
      const d = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
      if (d && d.sites && typeof d.sites === 'object') return d;
    } catch (_) {}
    return { v: 1, sites: {} };
  }

  function bucket(host, create) {
    let b = Object.prototype.hasOwnProperty.call(db.sites, host) ? db.sites[host] : null;
    if (!b && create) b = db.sites[host] = { paused: false, rules: [], words: [] };
    if (b && create && !Array.isArray(b.words)) b.words = []; // saved before words existed
    return b;
  }
  const wordsIn = (b) => (b && Array.isArray(b.words) ? b.words : []);
  const okId = (id) => typeof id === 'string' && /^[a-z0-9]{1,24}$/i.test(id);

  // Every edit goes through here: reload (another tab may have changed things), snapshot for undo, edit, save, repaint.
  function change(edit) {
    db = readDb();
    past.push(JSON.stringify(db));
    if (past.length > 40) past.shift();
    edit();
    for (const host of Object.keys(db.sites)) {
      const b = db.sites[host];
      if (!b || !Array.isArray(b.rules)) delete db.sites[host];
      else if (!b.rules.length && !wordsIn(b).length && !b.paused) delete db.sites[host];
    }
    GM_setValue(STORE_KEY, JSON.stringify(db));
    refresh();
  }

  function undo() {
    const snap = past.pop();
    if (!snap) return toast('Nothing to undo');
    db = JSON.parse(snap);
    GM_setValue(STORE_KEY, snap);
    refresh();
    toast('Undone');
  }

  const uid = () => (Math.random().toString(36) + '00000000').slice(2, 10);
  const isPaused = () => !!(bucket(HOST) && bucket(HOST).paused);

  function rulesHere() {
    const out = [];
    for (const host of [HOST, ALL]) {
      const b = bucket(host);
      if (b) for (const rule of b.rules) out.push({ rule, host });
    }
    return out;
  }

  function liveRules() {
    if (isPaused()) return [];
    return rulesHere()
      .map((x) => x.rule)
      .filter((r) => r.on !== false && (!r.path || r.path === location.pathname));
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
    if (isPaused()) return [];
    return wordsHere()
      .map((x) => x.word)
      .filter((w) => w && w.on !== false && okId(w.id) && cleanWord(w.text) === w.text);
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
     ══════════════════════════════════════════════════════════════════════ */
  const PICKING_CSS = ':root,:root *{cursor:crosshair !important}iframe,embed,object,frame{pointer-events:none !important}';
  const sheet = { el: null, css: '', adopted: null, blocked: false };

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

  // The tags this script puts on elements (word matches, "for now" hides, focus, unlocking, typing) and what each does.
  function marksCss() {
    let css = '';
    if (wordScan.active.length) {
      const pv = okId(ui.wordPreview) ? ui.wordPreview : null;
      // A table cell is never collapsed (that would shove its neighbours sideways); it is emptied instead.
      const CELL_GONE = '{visibility:hidden !important}\n';
      if (ui.peek) css += ':root [data-vanish-word]' + REVEAL + '::highlight(vanish-peek){background-color:rgba(61,214,140,.45)}\n';
      else if (pv) css += ':root [data-vanish-word]:not([data-vanish-word="' + pv + '"]):not(td):not(th)' + GONE + ':root :is(td,th)[data-vanish-word]:not([data-vanish-word="' + pv + '"])' + CELL_GONE + ':root [data-vanish-word="' + pv + '"]' + REVEAL;
      else css += ':root [data-vanish-word]:not(td):not(th)' + GONE + ':root :is(td,th)[data-vanish-word]' + CELL_GONE;
    }
    if (marks.temp) css += ':root [data-vanish-temp]' + (ui.peek ? REVEAL : GONE);
    if (focused.el) css += ':root [data-vanish-focus-path] > :not([data-vanish-focus-path]):not([data-vanish-focus])' + GONE;
    if (marks.unlock) {
      css += 'html[data-vanish-unlock~="scroll"]{overflow-y:auto !important}html[data-vanish-unlock~="scroll"] > body{overflow-y:visible !important}html[data-vanish-unlock~="fixed"] > body{position:static !important}';
      css += ':root [data-vanish-unblock~="blur"]{filter:none !important}:root [data-vanish-unblock~="pe"]{pointer-events:auto !important}:root [data-vanish-unblock~="us"]{-webkit-user-select:auto !important;user-select:auto !important}\n';
    }
    if (edit.typing) css += ':root [data-vanish-typing]{outline:2px solid #8ab4ff !important;outline-offset:2px !important}:root [data-vanish-typing],:root [data-vanish-typing] *{cursor:text !important}\n';
    return css;
  }

  function syncCss() {
    let css = '';
    for (const r of liveRules()) css += ruleCss(r, ui.peek || ui.previewId === r.id);
    css += marksCss();
    if (picker.on && !(picker.mode === 'focus' && focused.el)) css += PICKING_CSS;
    writeCss(css);
  }

  function writeCss(css) {
    const root = document.documentElement;
    if (!root) return;
    sheet.css = css;
    if (!sheet.blocked) {
      if (!sheet.el) {
        sheet.el = document.createElement('style');
        sheet.el.setAttribute('data-vanish', '');
      }
      if (sheet.el.textContent !== css) sheet.el.textContent = css;
      if (!sheet.el.isConnected) root.appendChild(sheet.el);
      if (sheet.el.sheet) return;
      // Some sites forbid inline <style> tags (a "Content-Security-Policy"). Then the tag gets no
      // sheet, so we switch for good to a stylesheet object, which those policies do not cover.
      sheet.blocked = true;
      sheet.el.remove();
    }
    try {
      if (!sheet.adopted) sheet.adopted = new CSSStyleSheet();
      sheet.adopted.replaceSync(css);
      if (!document.adoptedStyleSheets.includes(sheet.adopted)) {
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet.adopted];
      }
    } catch (_) {}
  }

  // Keep our stylesheet and interface attached if the site rebuilds the page around them.
  function guard() {
    const root = document.documentElement;
    if (!root) return;
    if (!sheet.blocked && sheet.el && !sheet.el.isConnected) writeCss(sheet.css);
    if (sheet.adopted && !document.adoptedStyleSheets.includes(sheet.adopted)) {
      try {
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet.adopted];
      } catch (_) {}
    }
    if (ui.host && !ui.host.isConnected) root.appendChild(ui.host);
  }

  /* ══════════════════════════════════════════════════════════════════════
     3. Turning the thing you clicked into a CSS selector
     The goal is a selector that still finds the same element tomorrow, so we prefer stable
     hooks (a real id, meaningful class names, labels) and skip machine-generated ones.
     ══════════════════════════════════════════════════════════════════════ */
  const ATTRS = ['data-testid', 'data-test-id', 'data-test', 'data-qa', 'data-cy', 'data-component', 'data-section', 'data-type', 'data-name', 'aria-label', 'role', 'name', 'itemprop', 'title', 'alt', 'placeholder', 'for', 'type'];
  const KIND_ATTRS = ['role', 'data-testid', 'data-test', 'data-qa', 'data-component', 'data-type', 'itemprop'];
  const STATE_RE = /^(is-|has-|js-)?(active|open|opened|closed|hover|hovered|focus|focused|selected|current|visible|show|shown|hidden|hide|loaded|loading|ready|animated|animate|fade|in|out|collapsed|expanded|disabled|enabled|checked|sticky|stuck|fixed|scrolled|pressed|dragging)$/i;
  const isDigit = (ch) => ch >= '0' && ch <= '9';
  const dot = (c) => '.' + CSS.escape(c);
  const idSel = (el, id) => (CSS.escape(id) === id ? '#' + id : CSS.escape(el.localName) + '[id=' + str(id) + ']');
  const str = (v) => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\a ') + '"';

  // True for names a build tool or framework invented (css-1x2y3z, sc-bdVaJa, ember123, :r1:). They change without notice.
  function looksGenerated(tok) {
    if (!tok || tok.length > 50) return true;
    if (/^:|:$/.test(tok)) return true;
    if (/^jss\d+$/i.test(tok)) return true;
    if (/^(ember|ext-gen|yui_|gwt-uid|uid|react-select|headlessui|radix|rc|el-id|mui|tippy|popper|ng-tns|ng-c)[-_:]?\d/i.test(tok)) return true;
    const m = /^(css|sc|jsx|jss\d*|svelte|emotion|styled|makeStyles)-(.+)$/i.exec(tok);
    if (m && /[\dA-Z]/.test(m[2])) return true;
    for (const part of tok.split(/[-_:.\s]+/)) {
      if (part.length < 5) continue;
      let flips = 0;
      for (let i = 1; i < part.length; i++) if (isDigit(part[i - 1]) !== isDigit(part[i])) flips++;
      if (flips >= 2) return true; // letters and digits interleaved: x1lliihq, c50BI
      // random-looking capitals, as in the build suffix of  HideWhenNarrow__nfGOuR  (camelCase words pass)
      if (part.length <= 12 && /^[A-Za-z0-9]+$/.test(part) && /[a-z]/.test(part) && (/[A-Z]{2}/.test(part) || /[a-z][A-Z]$/.test(part) || /[a-z][A-Z][a-z]?(?![a-z])/.test(part))) return true;
    }
    return false;
  }

  const qsa = (sel) => {
    try {
      return Array.from(document.querySelectorAll(sel));
    } catch (_) {
      return [];
    }
  };
  const count = (sel) => {
    try {
      return document.querySelectorAll(sel).length;
    } catch (_) {
      return 0;
    }
  };
  const matches = (el, sel) => {
    try {
      return el.matches(sel);
    } catch (_) {
      return false;
    }
  };
  const isOnly = (sel, el) => {
    try {
      const r = document.querySelectorAll(sel);
      return r.length === 1 && r[0] === el;
    } catch (_) {
      return false;
    }
  };

  function stableClasses(el) {
    const out = [];
    for (const c of el.classList) if (!looksGenerated(c) && !STATE_RE.test(c)) out.push(c);
    // rarest first: the class used by the fewest elements says the most about this one
    return out.sort((a, b) => document.getElementsByClassName(a).length - document.getElementsByClassName(b).length);
  }

  // Ways to describe this element on its own, best first. None of them use its position.
  function ownSelectors(el) {
    const tag = CSS.escape(el.localName);
    const out = [];
    const id = el.getAttribute('id');
    if (id && !looksGenerated(id)) out.push(idSel(el, id));
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && v.length <= 80 && !looksGenerated(v)) out.push(tag + '[' + a + '=' + str(v) + ']');
    }
    if (el.localName === 'a') {
      const href = el.getAttribute('href');
      if (href && href.length <= 120 && href !== '#' && !/^javascript:/i.test(href)) out.push('a[href=' + str(href) + ']');
    }
    if (/^(img|iframe|video|audio|source|embed)$/.test(el.localName)) {
      const src = (el.getAttribute('src') || '').split(/[?#]/)[0];
      if (src.length >= 8 && src.length <= 140 && !/^(data|blob):/i.test(src)) out.push(tag + '[src^=' + str(src) + ']');
    }
    const cls = stableClasses(el).slice(0, 4);
    for (const c of cls.slice(0, 3)) out.push(tag + dot(c));
    if (cls.length > 1) out.push(tag + cls.map(dot).join(''));
    out.push(tag);
    return out;
  }

  // The single most telling description of an element, used as one step in a longer path.
  function describe(el) {
    const tag = CSS.escape(el.localName);
    const id = el.getAttribute('id');
    if (id && !looksGenerated(id)) return idSel(el, id);
    const cls = stableClasses(el).slice(0, 3);
    if (cls.length) return tag + cls.map(dot).join('');
    for (const a of KIND_ATTRS) {
      const v = el.getAttribute(a);
      if (v && v.length <= 60 && !looksGenerated(v)) return tag + '[' + a + '=' + str(v) + ']';
    }
    return tag;
  }

  // Add ":nth-of-type(n)" only when the description alone cannot tell this element from its siblings.
  function positioned(el, seg) {
    const p = el.parentElement;
    if (!p) return seg;
    let sameTag = 0;
    let index = 0;
    let hits = 0;
    for (const sib of p.children) {
      if (sib.localName === el.localName) {
        sameTag++;
        if (sib === el) index = sameTag;
      }
      if (matches(sib, seg)) hits++;
    }
    if (hits <= 1) return seg;
    if (seg[0] === '#' || seg.indexOf('[id=') > 0) seg = CSS.escape(el.localName);
    return seg + ':nth-of-type(' + index + ')';
  }

  // A selector that matches this one element and nothing else.
  function uniqueSelector(el) {
    const own = ownSelectors(el);
    for (const s of own) if (isOnly(s, el)) return s;
    const chain = [];
    let node = el;
    for (let depth = 0; depth < 30 && node && node.parentElement; depth++) {
      chain.unshift(positioned(node, describe(node)));
      const parent = node.parentElement;
      if (parent === document.body || parent === document.documentElement) break;
      // Look for an ancestor we can name outright, then describe the element relative to it.
      for (const anchor of ownSelectors(parent)) {
        if (count(anchor) !== 1) continue;
        for (const s of own) if (isOnly(anchor + ' ' + s, el)) return anchor + ' ' + s;
        const loose = anchor + ' ' + chain[chain.length - 1];
        if (isOnly(loose, el)) return loose;
        return anchor + ' > ' + chain.join(' > ');
      }
      node = parent;
    }
    return 'body > ' + chain.join(' > ');
  }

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
      if (peekRanges.length) CSS.highlights.set('vanish-peek', new Highlight(...peekRanges));
      else CSS.highlights.delete('vanish-peek');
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
    const live = liveWords();
    let sig = live.map((w) => w.id + '=' + w.text + (w.act === 'text' ? '~' : '')).join('\n');
    if (sig && ui.peek && live.some((w) => w.act === 'text')) sig += '\npeek';
    if (!sig && !wordScan.sig) return;
    if (sig === wordScan.sig && !force) return;
    wordScan.sig = sig;
    wordScan.active = live.map((w) => ({ id: w.id, text: w.text, act: w.act === 'text' ? 'text' : 'item', pre: w.text.toLowerCase().split(' ')[0], re: wordRegex(w.text, false), all: wordRegex(w.text, true), strip: stripRegex(w.text) }));
    for (const el of qsa('[data-vanish-word]')) el.removeAttribute('data-vanish-word');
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

  // Which parts of the page are read: never scripts, form fields, text being edited, or this script's own menu.
  function wordFilter(node) {
    if (node.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
    if (SKIP_TAGS.has(node.localName) || node === ui.host || node.hasAttribute('data-vanish-word')) return NodeFilter.FILTER_REJECT;
    const editable = node.getAttribute('contenteditable');
    return editable !== null && editable !== 'false' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
  }

  function scanForWords(root) {
    const active = wordScan.active;
    if (!active.length || !root || root.nodeType !== 1 || root === ui.host) return;
    if (root.closest(SKIP_SEL) || root.closest('[data-vanish-word]')) return;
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
    for (const n of toStrip) if (n.isConnected && !(n.parentElement && n.parentElement.closest('[data-vanish-word]'))) stripWords(n, textCands);

    // A word can be split across tags ("Spon" + "sored"). Look for that only when the text as a
    // whole holds more matches than its pieces did.
    if (!itemCands.some((w) => (text.match(w.all) || []).length > (direct.get(w) || 0))) return;
    const tried = new Set();
    for (const n of loose) {
      if (!n.isConnected || !n.parentElement || n.parentElement.closest('[data-vanish-word]')) continue;
      for (let a = n.parentElement, up = 0; a && up < 4 && !tried.has(a); a = a.parentElement, up++) {
        tried.add(a);
        const t = shortText(a, 200);
        if (t === null) break;
        const hit = itemCands.find((w) => w.re.test(t));
        if (hit) {
          tagItem(a, hit);
          break;
        }
        if (a === root) break;
      }
    }
  }

  const isOffLimits = (el) => el === document.documentElement || el === document.body || el === ui.host || el.localName === 'main' || el.getAttribute('role') === 'main';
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
        if (el === ui.host || isOffLimits(el) || SKIP_TAGS.has(el.localName) || el.closest('[data-vanish-word]') || el.closest(SKIP_SEL)) return;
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
    if (!start || start.closest('[data-vanish-word]')) return;
    const item = itemFor(start);
    if (item) item.setAttribute('data-vanish-word', word.id);
  }

  const wordHits = (id) => (okId(id) ? qsa('[data-vanish-word="' + id + '"]').concat(Array.from(wordScan.textEls.get(id) || []).filter((el) => el.isConnected)) : []);
  const wordCount = (word) => (word.act === 'text' ? wordScan.textHits.get(word.id) || 0 : qsa('[data-vanish-word="' + word.id + '"]').length);

  /* ══════════════════════════════════════════════════════════════════════
     5. Hide mode, edit mode and focus mode
     All three share one "picker": a highlight follows the cursor and a click acts on what it shows.
     Hide mode saves a rule, edit mode selects the element for the tools, focus mode keeps only it.
     ══════════════════════════════════════════════════════════════════════ */
  const fromUi = (e) => !!ui.host && (e.target === ui.host || e.composedPath().includes(ui.host));
  const isRootEl = (el) => el === document.body || el === document.documentElement;

  function climb(el, n) {
    while (n-- > 0 && el.parentElement && !isRootEl(el.parentElement)) el = el.parentElement;
    return el;
  }

  // What the cursor is "on". Frames are click-through while picking, so find one under the cursor by hand.
  function baseAt(el, x, y) {
    if (!el || el.nodeType !== 1) el = document.documentElement;
    if (ui.host && (el === ui.host || ui.host.contains(el))) return null;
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
    const marked = el.closest('[data-vanish-word],[data-vanish-temp]');
    if (marked && marked.hasAttribute('data-vanish-temp')) {
      picker.cur = { kind: 'keep', what: 'temp', el: marked, sel: '', label: 'Hidden for now', els: [marked], options: [] };
      return;
    }
    if (marked) {
      const id = marked.getAttribute('data-vanish-word');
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
        cur.el.removeAttribute('data-vanish-temp');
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
    for (const el of els) el.setAttribute('data-vanish-temp', '');
    marks.temp = true;
    refresh();
    const back = () => {
      for (const el of els) el.removeAttribute('data-vanish-temp');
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
    mode = mode === 'edit' || mode === 'focus' ? mode : 'hide';
    if (picker.on && picker.mode === mode) return;
    ensureUi();
    if (picker.on) leaveMode();
    if (mode !== 'focus' && isPaused()) {
      change(() => {
        bucket(HOST, true).paused = false;
      });
      toast('Hiding resumed on this site');
    }
    picker.on = true;
    picker.mode = mode;
    picker.base = null;
    picker.cur = null;
    picker.depth = 0;
    picker.breadth = 0;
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
    if (!ui.panelOpen) ui.peek = false;
    refresh();
    tick();
  }
  const togglePicker = () => (picker.on && picker.mode === 'hide' ? stopPicker() : startPicker('hide'));
  // From the menu: turning a mode on gets the menu out of the way; turning it off leaves the menu open.
  function toggleMode(mode) {
    if (picker.on && picker.mode === mode) return stopPicker();
    closePanel();
    startPicker(mode);
  }
  const toggleHideMode = () => toggleMode('hide');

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
  function pickColor(key) {
    if (!edit.el) return;
    const r = styleRule(edit.sel);
    const cs = getComputedStyle(edit.el);
    ui.color._key = key;
    ui.color.value = (r && r.style && r.style[key]) || rgbToHex(key === 'color' ? cs.color : cs.backgroundColor) || '#ffffff';
    try {
      ui.color.showPicker();
    } catch (_) {
      ui.color.click();
    }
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
    el.setAttribute('data-vanish-typing', '');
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
    el.removeAttribute('data-vanish-typing');
    if (typeof el.blur === 'function') el.blur();
    picker.dirty = true;
    syncCss();
    renderBar();
    tick();
  }

  /* ---- focus mode ---- */
  function clearFocusMarks() {
    for (const el of qsa('[data-vanish-focus],[data-vanish-focus-path]')) {
      el.removeAttribute('data-vanish-focus');
      el.removeAttribute('data-vanish-focus-path');
    }
  }
  // Keep this one thing: it and everything it sits inside are tagged, and the stylesheet hides the rest.
  function applyFocus(el) {
    clearFocusMarks();
    el.setAttribute('data-vanish-focus', '');
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) a.setAttribute('data-vanish-focus-path', '');
    focused.el = el;
    ui.top = false; // the kept part moves to the top of the window, so the bar belongs at the bottom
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
    const base = fromUi(e) ? null : baseAt(e.target, e.clientX, e.clientY);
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
      const t = e.target;
      if (t && t.nodeType === 1 && edit.typing.contains(t)) {
        e.stopImmediatePropagation(); // the caret moves, the site hears nothing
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
    e.stopImmediatePropagation();
    if (e.type !== 'pointerdown' && e.type !== 'pointerup') e.preventDefault();
    if (e.type === 'click' && e.button === 0) commit(e.shiftKey);
  }

  let wheelAcc = 0;
  let wheelAt = 0;
  function onWheel(e) {
    if (!picker.on || !e.altKey || fromUi(e) || edit.typing || (picker.mode === 'focus' && focused.el)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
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
    if (cs.display === 'none' || cs.visibility === 'hidden' || el.hasAttribute('data-vanish-temp')) return false;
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
    if (did) html.setAttribute('data-vanish-unlock', tokens.join(' '));
    const pageChars = pageTextLength();
    for (const el of [body].concat(Array.from(body.children))) {
      if (el === ui.host || el.hasAttribute('data-vanish-temp')) continue;
      const cs = getComputedStyle(el);
      const t = [];
      if (/blur\(/.test(cs.filter)) t.push('blur');
      if (cs.userSelect === 'none') t.push('us');
      // Clicks are switched back on only for the page itself, not for small click-through decorations.
      if (cs.pointerEvents === 'none' && (el === body || matches(el, 'main,[role="main"]') || el.querySelector('main,[role="main"]') || el.textContent.length > pageChars / 3)) t.push('pe');
      if (t.length) {
        el.setAttribute('data-vanish-unblock', t.join(' '));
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
    for (const it of popped.items) it.el.removeAttribute('data-vanish-temp');
    for (const el of popped.inert) el.inert = true;
    for (const el of qsa('[data-vanish-unblock]')) el.removeAttribute('data-vanish-unblock');
    if (document.documentElement) document.documentElement.removeAttribute('data-vanish-unlock');
    popped.items = [];
    popped.inert = [];
    refresh();
  }

  function clearPopups() {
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
        if (hit === ui.host) continue;
        for (let el = hit; el && !isRootEl(el) && !seen.has(el); el = el.parentElement) {
          seen.add(el);
          if (isPopup(el, vw, vh, pageChars)) found.push(el);
        }
      }
    }
    const outer = found.filter((a) => !found.some((b) => b !== a && b.contains(a)));
    popped.items = outer.map((el) => ({ el, sel: uniqueSelector(el) }));
    popped.inert = [];
    for (const it of popped.items) it.el.setAttribute('data-vanish-temp', '');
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
              for (const it of popped.items) it.el.removeAttribute('data-vanish-temp');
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
    const b = bucket(HOST);
    if (!b || isPaused()) return;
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
     8. The on-page interface: highlight boxes, the bar, the menu
     It lives in a "shadow root", a sealed-off corner of the page, so the site's styles cannot
     disturb it and ours cannot leak out. It is built with createElement (never innerHTML) so it
     also works on sites with strict security settings.
     ══════════════════════════════════════════════════════════════════════ */
  const I = {
    x: 'M6 6l12 12M18 6L6 18',
    undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
    eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
    pencil: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
    target: 'M12 2v4M12 18v4M2 12h4M18 12h4M12 7a5 5 0 100 10 5 5 0 000-10z',
    plus: 'M12 5v14M5 12h14',
    save: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    load: 'M12 15V4M7 9l5-5 5 5M5 20h14',
    flip: 'M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4',
  };

  const UI_CSS = [
    ':host{all:initial}',
    '*,*::before,*::after{box-sizing:border-box}',
    '[hidden]{display:none!important}',
    '.root{--fg:#f5f5f7;--mute:#a4a4b0;--bg:rgba(22,22,27,.95);--raise:rgba(255,255,255,.08);--raise2:rgba(255,255,255,.15);--line:rgba(255,255,255,.12);--hide:#ff5f5f;--keep:#3dd68c;--focus:#8ab4ff;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font:500 13px/1.35 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:var(--fg);color-scheme:dark;-webkit-font-smoothing:antialiased;text-align:left;letter-spacing:normal;text-transform:none}',
    'button,input,select{font:inherit;color:inherit;margin:0}',
    'button{cursor:pointer;border:0;background:none;padding:0}',
    ':focus-visible{outline:2px solid var(--focus);outline-offset:1px}',
    'kbd{font:600 10.5px/1 var(--mono);padding:3px 5px;border-radius:5px;background:rgba(255,255,255,.1);border:1px solid var(--line);color:var(--mute);white-space:nowrap}',
    'svg{flex:none}',

    /* highlight boxes */
    '.layer{position:fixed;inset:0;overflow:hidden;pointer-events:none}',
    '.box{position:fixed;display:none;pointer-events:none;border-radius:3px;outline:1.5px solid rgba(255,95,95,.7);outline-offset:-1px;background:repeating-linear-gradient(-45deg,rgba(255,95,95,.26) 0 6px,rgba(255,95,95,.12) 6px 12px)}',
    '.box.main{outline:2px solid var(--hide);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 6px 24px rgba(255,95,95,.28)}',
    '.box.keep{outline-color:var(--keep);background:rgba(61,214,140,.2)}',
    '.box.keep.main{box-shadow:0 0 0 1px rgba(0,0,0,.35),0 6px 24px rgba(61,214,140,.28)}',
    '.box.poof{display:block;animation:poof .28s cubic-bezier(.3,.7,.3,1) forwards}',
    '@keyframes poof{to{opacity:0;transform:scale(.94);filter:blur(4px)}}',
    '.tag{position:fixed;left:0;top:0;display:none;pointer-events:none;max-width:min(440px,calc(100vw - 8px));padding:3px 7px;border-radius:6px;background:var(--hide);color:#1a0606;font:600 11px/1.4 var(--mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 8px rgba(0,0,0,.35)}',
    '.tag.keep{background:var(--keep);color:#04180d}',

    /* the bar shown while picking, plus toasts */
    '.dock{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:8px;width:min(800px,calc(100vw - 24px));pointer-events:none}',
    '.dock.top{bottom:auto;top:16px;flex-direction:column-reverse}',
    '.toasts{display:flex;flex-direction:column;align-items:center;gap:6px}',
    '.toast{pointer-events:auto;display:flex;align-items:center;gap:10px;padding:7px 7px 7px 14px;border-radius:999px;background:var(--bg);border:1px solid var(--line);box-shadow:0 8px 30px rgba(0,0,0,.4);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);animation:rise .18s ease-out;white-space:nowrap}',
    '.toast.plain{padding:9px 14px}',
    '.toast button{padding:4px 11px;border-radius:999px;background:var(--raise2);font-weight:600}',
    '.toast button:hover{background:rgba(255,255,255,.24)}',
    '@keyframes rise{from{opacity:0;transform:translateY(6px)}}',
    '.bar{pointer-events:auto;width:100%;display:flex;flex-direction:column;gap:7px;padding:8px;border-radius:16px;background:var(--bg);border:1px solid var(--line);box-shadow:0 14px 44px rgba(0,0,0,.5),0 2px 8px rgba(0,0,0,.3);-webkit-backdrop-filter:blur(16px) saturate(1.4);backdrop-filter:blur(16px) saturate(1.4);animation:rise .18s ease-out}',
    '.r1,.r2{display:flex;align-items:center;gap:7px;min-width:0}',
    '.brand{display:flex;align-items:center;gap:8px;font-weight:700;padding:0 4px 0 6px;white-space:nowrap}',
    '.dot{width:9px;height:9px;border-radius:50%;background:var(--hide);box-shadow:0 0 0 3px rgba(255,95,95,.25)}',
    '.chip{flex:1;min-width:0;padding:7px 10px;border-radius:9px;background:rgba(0,0,0,.35);border:1px solid var(--line);font:500 12px/1.3 var(--mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#ffd9d9}',
    '.chip.idle{font-family:inherit;color:var(--mute)}',
    '.chip.keep{color:#c9f7df}',
    '.seg{display:flex;align-items:center;gap:2px;padding:2px;border-radius:9px;background:rgba(0,0,0,.35);border:1px solid var(--line);white-space:nowrap}',
    '.sg{padding:5px 9px;border-radius:7px;color:var(--mute);font-size:12px;display:flex;gap:6px;align-items:center}',
    '.sg.on{background:var(--hide);color:#1a0606;font-weight:700}',
    '.sg i{font-style:normal;font-size:11px;opacity:.75}',
    '.seg kbd{margin:0 4px}',
    '.b{display:inline-flex;align-items:center;gap:6px;padding:6px 9px;border-radius:9px;background:var(--raise);white-space:nowrap;transition:background .12s}',
    '.b:hover{background:var(--raise2)}',
    '.b.on{background:rgba(61,214,140,.24);color:#c9f7df}',
    '.b.danger:hover,.b.sure{background:rgba(255,95,95,.28)}',
    '.b.sq{padding:6px}',
    '.r2 .b{flex:none}',
    '.hint{display:inline-flex;align-items:center;gap:5px;color:var(--mute);font-size:12px;white-space:nowrap;padding:0 2px;min-width:0;overflow:hidden}',
    '.grow{flex:1 1 0;min-width:0}',
    '.n{font-size:11px;font-weight:700;min-width:18px;text-align:center;padding:1px 6px;border-radius:999px;background:rgba(255,255,255,.16)}',
    '.n:empty{display:none}',
    '@media (max-width:860px){.hint{display:none}}',

    /* the rules panel */
    '.panel{position:fixed;top:16px;right:16px;width:min(400px,calc(100vw - 24px));max-height:calc(100vh - 32px);display:flex;flex-direction:column;border-radius:16px;background:var(--bg);border:1px solid var(--line);box-shadow:0 18px 60px rgba(0,0,0,.55);-webkit-backdrop-filter:blur(16px) saturate(1.4);backdrop-filter:blur(16px) saturate(1.4);pointer-events:auto;overflow:hidden;animation:rise .18s ease-out}',
    '.ph{display:flex;align-items:center;gap:8px;padding:11px 9px 10px 10px;border-bottom:1px solid var(--line)}',
    '.sitechip{flex:1;min-width:0;color:var(--mute);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ib{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:8px;color:var(--mute);flex:none}',
    '.ib:hover{background:var(--raise2);color:var(--fg)}',
    '.pb{padding:12px;display:flex;flex-direction:column;gap:10px;overflow:auto;overscroll-behavior:contain}',
    '.primary{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:10px;border-radius:11px;background:var(--hide);color:#1a0606;font-weight:700}',
    '.primary:hover{filter:brightness(1.08)}',
    '.primary kbd{background:rgba(0,0,0,.14);border-color:rgba(0,0,0,.2);color:#3a0d0d}',
    '.primary.on{background:var(--raise2);color:var(--fg);box-shadow:inset 0 0 0 1.5px var(--hide)}',
    '.primary.on kbd{background:rgba(255,255,255,.1);border-color:var(--line);color:var(--mute)}',
    '.help{font-size:12px;line-height:1.45;color:var(--mute);text-align:center;margin-top:-3px}',
    '.sws{display:flex;gap:8px}',
    '.sw{flex:1;display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:var(--raise);font-size:12px;text-align:left}',
    '.sw:hover{background:var(--raise2)}',
    '.track{flex:none;width:28px;height:16px;border-radius:999px;background:rgba(255,255,255,.22);position:relative;transition:background .15s}',
    '.knob{position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:#fff;transition:transform .15s}',
    '.sw[aria-checked=true] .track{background:var(--keep)}',
    '.sw[aria-checked=true] .knob{transform:translateX(12px)}',
    '.sh{display:flex;align-items:center;gap:8px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--mute);margin-top:2px}',
    '.list{display:flex;flex-direction:column;gap:6px}',
    '.row{display:flex;gap:9px;align-items:flex-start;padding:9px;border-radius:11px;background:var(--raise);border:1px solid transparent}',
    '.row:hover{border-color:var(--line);background:rgba(255,255,255,.11)}',
    '.row.off .sel{opacity:.45;text-decoration:line-through}',
    '.ck{margin:2px 0 0;width:15px;height:15px;accent-color:var(--hide);cursor:pointer;flex:none}',
    '.rmain{flex:1;min-width:0;display:flex;flex-direction:column;gap:7px}',
    '.sel{font:500 12px/1.4 var(--mono);word-break:break-all;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;color:#ffd9d9}',
    '.rmeta{display:flex;flex-wrap:wrap;align-items:center;gap:6px}',
    '.pick{padding:3px 4px;border-radius:7px;border:1px solid var(--line);background:rgba(0,0,0,.3);font-size:11.5px;max-width:150px;cursor:pointer}',
    '.hits{font-size:11px;color:var(--mute);margin-left:auto;white-space:nowrap}',
    '.hits.zero{opacity:.6}',
    '.ract{display:flex;flex-direction:column;gap:2px}',
    '.in{flex:1;min-width:0;width:100%;padding:7px 9px;border-radius:9px;border:1px solid var(--line);background:rgba(0,0,0,.35);font-size:12px;outline:none}',
    '.in.mono{font-family:var(--mono)}',
    '.in:focus{border-color:var(--focus)}',
    '.in.bad{border-color:var(--hide)}',
    '.addrow,.wordrow{display:flex;gap:6px}',
    '.empty{padding:18px 12px;text-align:center;color:var(--mute);border:1px dashed var(--line);border-radius:11px;line-height:1.9}',
    'details{font-size:12px;color:var(--mute)}',
    'summary{cursor:pointer;padding:4px 2px}',
    '.orow{display:flex;align-items:center;gap:8px;padding:1px 0 1px 14px}',
    '.oh{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fg)}',
    '.pf{display:flex;gap:6px;padding:10px 12px;border-top:1px solid var(--line)}',
    '.pf .b{flex:1;justify-content:center;font-size:12px}',
    /* v1.2: edit and focus looks, the tools row, mode buttons, word rows */
    '.box.edit{outline-color:rgba(138,180,255,.9);background:rgba(138,180,255,.14)}',
    '.box.edit.main{outline:2px solid var(--focus);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 6px 24px rgba(138,180,255,.28)}',
    '.box.sel{outline:2px solid var(--focus);background:none;box-shadow:0 0 0 1px rgba(0,0,0,.4),0 0 0 5px rgba(138,180,255,.25)}',
    '.box.only{outline-color:var(--keep);background:rgba(61,214,140,.16)}',
    '.box.only.main{outline:2px solid var(--keep);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 6px 24px rgba(61,214,140,.28)}',
    '.tag.edit{background:var(--focus);color:#06122a}',
    '.tag.only{background:var(--keep);color:#04180d}',
    '.mode{font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px;background:var(--raise2)}',
    '.bar.edit .dot{background:var(--focus);box-shadow:0 0 0 3px rgba(138,180,255,.25)}',
    '.bar.focus .dot{background:var(--keep);box-shadow:0 0 0 3px rgba(61,214,140,.25)}',
    '.bar.edit .chip{color:#d7e5ff}',
    '.bar.focus .chip{color:#c9f7df}',
    '.bar .chip.idle{color:var(--mute)}',
    '.tools{position:relative;flex-wrap:wrap;row-gap:6px}',
    '.tools .b{padding:5px 8px;font-size:12px}',
    '.tools .b.on{background:rgba(138,180,255,.26);color:#e4edff}',
    '.say{color:var(--mute);font-size:12px;padding:5px 4px}',
    '.ghost{position:absolute;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0}',
    '.modes{display:flex;gap:6px}',
    '.modes .b{flex:1 1 0;min-width:0;justify-content:center;font-size:12px;padding:8px 4px;gap:5px}',
    '.modes .b.on{background:var(--raise2);color:var(--fg);box-shadow:inset 0 0 0 1.5px var(--focus)}',
    '.wtext{font-size:13px;font-weight:600;word-break:break-word}',
    '.row.off .wtext{opacity:.45;text-decoration:line-through}',
    '.restyled{font-size:11.5px;color:var(--mute)}',
    '.pill{font-size:10.5px;font-weight:700;padding:1px 6px;border-radius:999px;background:rgba(138,180,255,.24);color:#dbe7ff;white-space:nowrap}',
    '.hits.warn{color:#ffb4b4;opacity:1}',
    '@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}',
  ].join('\n');

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const k of Object.keys(props)) {
        const v = props[k];
        if (v === null || v === undefined) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else if (k in el) el[k] = v;
        else if (v !== false) el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
    return el;
  }

  function icon(d, size) {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg');
    const set = { viewBox: '0 0 24 24', width: size || 15, height: size || 15, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
    for (const k of Object.keys(set)) s.setAttribute(k, set[k]);
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    s.append(p);
    return s;
  }

  const keyLabel = (hk) => (IS_MAC ? (hk.ctrl ? '⌃' : '') + (hk.alt ? '⌥' : '') + (hk.shift ? '⇧' : '') + (hk.meta ? '⌘' : '') : (hk.ctrl ? 'Ctrl+' : '') + (hk.alt ? 'Alt+' : '') + (hk.shift ? 'Shift+' : '')) + hk.code.replace(/^Key|^Digit/, '');
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

  function btn(label, d, fn, key, extra) {
    return h('button', { class: 'b ' + (extra || ''), type: 'button', title: label + (key ? '  (' + key + ')' : ''), onclick: fn }, icon(d), h('span', { text: label }), key && h('kbd', { text: key }));
  }

  function ensureUi() {
    if (ui.host) {
      if (!ui.host.isConnected) document.documentElement.appendChild(ui.host);
      return;
    }
    const host = document.createElement('vanish-ui');
    host.style.cssText = 'all:initial!important;position:fixed!important;top:0!important;left:0!important;width:0!important;height:0!important;z-index:2147483647!important;display:block!important;visibility:visible!important;opacity:1!important;filter:none!important;transform:none!important;pointer-events:none!important;';
    const shadow = host.attachShadow({ mode: 'open' });
    try {
      const css = new CSSStyleSheet();
      css.replaceSync(UI_CSS);
      shadow.adoptedStyleSheets = [css];
    } catch (_) {
      shadow.append(h('style', { text: UI_CSS }));
    }

    ui.layer = h('div', { class: 'layer' });
    ui.tag = h('div', { class: 'tag' });
    ui.toasts = h('div', { class: 'toasts' });

    // the bar shown in hide, edit and focus mode
    ui.chip = h('div', { class: 'chip idle' });
    ui.seg = h('div', { class: 'seg', hidden: true });
    ui.modeTag = h('span', { class: 'mode', text: 'Hide' });
    ui.peekBtn = btn('Peek', I.eye, togglePeek, 'P');
    ui.undoBtn = btn('Undo', I.undo, undo, 'Z');
    ui.exitFocusBtn = btn('Exit focus', I.x, () => clearFocus(), 'Esc');
    ui.doneBtn = btn('Done', I.x, () => stopPicker(), 'Esc');
    ui.rulesN = h('span', { class: 'n' });
    const rulesBtn = btn('Menu', I.list, togglePanel, 'M');
    rulesBtn.insertBefore(ui.rulesN, rulesBtn.lastChild);
    ui.menuBtn = rulesBtn;
    ui.hintGrow = h('span', { class: 'hint', title: 'Or hold ' + (IS_MAC ? 'Option' : 'Alt') + ' and scroll' }, h('kbd', { text: '↑' }), h('kbd', { text: '↓' }), 'grow / shrink');
    ui.hintNow = h('span', { class: 'hint', title: 'Hold Shift while clicking to hide something until you reload' }, h('kbd', { text: '⇧ click' }), 'just for now');

    // edit mode's tools (the bar's second row while editing)
    const tool = (label, fn, title) => h('button', { class: 'b', type: 'button', title: title || label, onclick: fn }, label);
    ui.toolSay = h('span', { class: 'say', text: 'Click something on the page to edit it' });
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
    ui.color = h('input', { type: 'color', class: 'ghost', tabIndex: -1, onchange: onColor });
    ui.tools = h('div', { class: 'r2 tools', hidden: true }, ui.toolSay, ui.toolBtns, ui.color);

    ui.bar = h(
      'div',
      { class: 'bar', hidden: true },
      h('div', { class: 'r1' }, h('div', { class: 'brand' }, h('span', { class: 'dot' }), 'Vanish', ui.modeTag), ui.chip, ui.seg),
      ui.tools,
      h(
        'div',
        { class: 'r2' },
        h('button', { class: 'b sq', type: 'button', title: 'Move this bar to the other edge  (T)', onclick: flipDock }, icon(I.flip)),
        ui.hintGrow,
        ui.hintNow,
        h('span', { class: 'grow' }),
        ui.undoBtn,
        ui.peekBtn,
        ui.exitFocusBtn,
        rulesBtn,
        ui.doneBtn
      )
    );
    ui.dock = h('div', { class: 'dock' }, ui.toasts, ui.bar);

    // the menu
    ui.modeLabel = h('span', { text: 'Turn on hide mode' });
    ui.modeBtn = h('button', { class: 'primary', type: 'button', onclick: toggleHideMode }, icon(I.target, 16), ui.modeLabel, h('kbd', { text: 'H' }));
    const modeBtn = (label, key, fn) => {
      const b = h('button', { class: 'b', type: 'button', onclick: fn }, h('span', { text: label }), h('kbd', { text: key }));
      b._label = b.firstChild;
      return b;
    };
    ui.editBtn = modeBtn('Edit mode', 'E', () => toggleMode('edit'));
    ui.focusBtn = modeBtn('Focus mode', 'F', () => toggleFocus());
    ui.popBtn = modeBtn('Clear pop-ups', 'C', () => clearPopups());
    ui.modeHelp = h('div', { class: 'help' });
    ui.pauseSw = switchBtn('Pause on this site', togglePause);
    ui.peekSw = switchBtn('Peek at hidden things', togglePeek);
    ui.count = h('span', { class: 'n' });
    ui.list = h('div', { class: 'list' });
    ui.addIn = h('input', { class: 'in mono', type: 'text', placeholder: 'Advanced: a CSS selector, e.g. .newsletter-popup', spellcheck: false, autocomplete: 'off' });
    ui.addIn._enter = addCustom;
    ui.wordCount = h('span', { class: 'n' });
    ui.wordList = h('div', { class: 'list', hidden: true });
    ui.wordIn = h('input', { class: 'in', type: 'text', placeholder: 'Type a word to hide, e.g. sponsored', spellcheck: false, autocomplete: 'off', maxLength: 80 });
    ui.wordIn._enter = addWordFromBox;
    ui.others = h('div');
    ui.clearBtn = h('button', { class: 'b danger', type: 'button', onclick: clearSite }, icon(I.trash), h('span', { text: 'Clear site' }));
    ui.panel = h(
      'div',
      { class: 'panel', hidden: true },
      h('div', { class: 'ph' }, h('div', { class: 'brand' }, h('span', { class: 'dot' }), 'Vanish'), h('span', { class: 'sitechip', text: HOST, title: HOST }), h('kbd', { text: keyLabel(HOTKEYS.menu[0]), title: 'Opens and closes this menu' }), h('button', { class: 'ib', type: 'button', title: 'Close  (Esc)', onclick: closePanel }, icon(I.x))),
      h(
        'div',
        { class: 'pb' },
        ui.modeBtn,
        h('div', { class: 'modes' }, ui.editBtn, ui.focusBtn, ui.popBtn),
        ui.modeHelp,
        h('div', { class: 'sws' }, ui.pauseSw, ui.peekSw),
        h('div', { class: 'sh' }, 'Hide by word', ui.wordCount),
        h('div', { class: 'wordrow' }, ui.wordIn, h('button', { class: 'b', type: 'button', title: 'Hide every post, row or card that mentions this, on every page of this site', onclick: () => addWordFromBox() }, icon(I.plus), 'Add')),
        ui.wordList,
        h('div', { class: 'sh' }, 'Hidden on this site', ui.count),
        ui.list,
        h('div', { class: 'addrow' }, ui.addIn, h('button', { class: 'b', type: 'button', onclick: addCustom }, icon(I.plus), 'Add')),
        ui.others
      ),
      h('div', { class: 'pf' }, h('button', { class: 'b', type: 'button', title: 'Save every rule and word to a file', onclick: exportRules }, icon(I.save), 'Export'), h('button', { class: 'b', type: 'button', title: 'Add rules and words from an exported file', onclick: () => ui.file.click() }, icon(I.load), 'Import'), ui.clearBtn)
    );
    ui.file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: onImportFile });

    shadow.append(h('div', { class: 'root' }, ui.layer, ui.tag, ui.dock, ui.panel, ui.file));

    // Keep our own clicks from reaching the site, and keep the site's focus where it was.
    for (const t of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'wheel', 'contextmenu', 'input', 'change']) host.addEventListener(t, (e) => e.stopPropagation());
    host.addEventListener('mousedown', (e) => {
      const t = e.composedPath()[0];
      if (!/^(INPUT|TEXTAREA|SELECT|OPTION)$/.test((t && t.tagName) || '')) e.preventDefault();
    });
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

    document.documentElement.appendChild(host);
    ui.host = host;
    ui.shadow = shadow;
  }

  function switchBtn(label, fn) {
    return h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': 'false', onclick: fn }, h('span', { class: 'track' }, h('span', { class: 'knob' })), h('span', { text: label }));
  }

  /* ---- highlight boxes ---- */
  let raf = 0;
  function tick() {
    if (!ui.host) return;
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function frame() {
    raf = 0;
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
    if (!ui.host) return;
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
        box = h('div', { class: 'box' });
        ui.layer.append(box);
        ui.boxes[used] = box;
      }
      box.className = 'box ' + item[1];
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
    ui.tag.className = 'tag ' + kind;
    ui.tag.style.display = 'block';
    let y = mainRect.top - 25;
    if (y < 4) y = mainRect.bottom + 25 < vh ? mainRect.bottom + 4 : Math.max(4, mainRect.top + 4);
    const x = Math.max(4, Math.min(mainRect.left, vw - ui.tag.offsetWidth - 4));
    ui.tag.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
  }

  function poof(rects, kind) {
    if (!ui.host || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    for (const r of rects) {
      if (r.width < 1 || r.height < 1) continue;
      const d = h('div', { class: 'box poof ' + kind });
      place(d, r);
      ui.layer.append(d);
      setTimeout(() => d.remove(), 450);
    }
  }

  // Resting the mouse on a rule or a word in the menu shows what it hides.
  function preview(rule, word) {
    const ruleId = rule ? rule.id : null;
    const wordId = word ? word.id : null;
    if (ruleId === ui.previewId && wordId === ui.wordPreview) return;
    ui.previewId = ruleId;
    ui.wordPreview = wordId;
    syncCss();
    ui.previewEls = rule ? qsa(rule.sel) : word ? wordHits(wordId) : null;
    tick();
  }
  // After you change a row, hold the preview back until the mouse actually moves, so you see the change.
  function hoverRow(rule, e, word) {
    if (ui.quiet) {
      if (Math.abs(e.clientX - ui.quiet.x) < 5 && Math.abs(e.clientY - ui.quiet.y) < 5) return;
      ui.quiet = null;
    }
    preview(rule, word);
  }

  /* ---- toasts ---- */
  // A short message above the bar, with up to two buttons, e.g. toast('Hidden', {label: 'Undo', run: undo}).
  function toast(text, ...actions) {
    ensureUi();
    const acts = actions.filter(Boolean);
    const t = h(
      'div',
      { class: 'toast' + (acts.length ? '' : ' plain') },
      h('span', { text }),
      acts.map((a) =>
        h('button', {
          type: 'button',
          text: a.label,
          onclick: () => {
            t.remove();
            a.run();
          },
        })
      )
    );
    ui.toasts.append(t);
    while (ui.toasts.childElementCount > 2) ui.toasts.firstElementChild.remove();
    setTimeout(() => t.remove(), acts.length > 1 ? 9000 : acts.length ? 6000 : 2600);
  }

  /* ---- the bar ---- */
  function renderBar() {
    if (!ui.host) return;
    ui.bar.hidden = !picker.on;
    ui.dock.classList.toggle('top', ui.top);
    if (!picker.on) return;
    const mode = picker.mode;
    const cur = picker.cur;
    const isFocused = mode === 'focus' && !!focused.el;
    const picked = mode === 'edit' && edit.el && edit.el.isConnected ? edit.el : null;
    ui.bar.className = 'bar ' + mode;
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
    ui.chip.className = 'chip' + look;
    ui.chip.textContent = text;
    ui.chip.title = cur ? cur.sel || cur.label || '' : '';

    ui.seg.replaceChildren();
    if (mode === 'hide' && cur && cur.kind === 'hide' && cur.options.length > 1) {
      for (const o of cur.options) ui.seg.append(h('span', { class: 'sg' + (o === cur.opt ? ' on' : '') }, o.label, o.n > 1 && h('i', { text: String(o.n) })));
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
  }

  function flipDock() {
    ui.top = !ui.top;
    renderBar();
  }

  /* ---- the menu ---- */
  function openPanel() {
    ensureUi();
    ui.panelOpen = true;
    ui.panel.hidden = false;
    refresh();
  }
  function closePanel() {
    if (!ui.panelOpen) return;
    ui.panelOpen = false;
    ui.panel.hidden = true;
    ui.previewId = null;
    ui.wordPreview = null;
    ui.previewEls = null;
    if (!picker.on) ui.peek = false;
    refresh();
    tick();
  }
  const togglePanel = () => (ui.panelOpen ? closePanel() : openPanel());

  function togglePeek() {
    ui.peek = !ui.peek;
    if (ui.peek && !picker.on && !ui.panelOpen) return openPanel();
    picker.dirty = true;
    refresh();
    tick();
  }

  function togglePause() {
    const next = !isPaused();
    change(() => {
      bucket(HOST, true).paused = next;
    });
    toast(next ? 'Paused on ' + HOST + '. Everything is showing again.' : 'Hiding resumed on ' + HOST);
  }

  function select(options, value, onchange) {
    const s = h(
      'select',
      { class: 'pick' },
      options.map((o) => h('option', { value: o[0], text: o[1] }))
    );
    s.value = value;
    s.addEventListener('change', () => onchange(s.value));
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

    const check = h('input', { type: 'checkbox', class: 'ck', checked: rule.on !== false, title: 'Turn this rule on or off', onchange: () => patchRule(rule.id, { on: check.checked }) });
    const selText = h('code', { class: 'sel', text: rule.sel, title: rule.sel });
    const row = h(
      'div',
      { class: 'row' + (rule.on === false ? ' off' : ''), onmouseenter: (e) => hoverRow(rule, e), onmousemove: (e) => hoverRow(rule, e), onmouseleave: () => preview(null) },
      check,
      h(
        'div',
        { class: 'rmain' },
        selText,
        h(
          'div',
          { class: 'rmeta' },
          restyled
            ? h('span', { class: 'restyled', text: styleSummary(rule.style) })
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
          rule.healedFrom ? h('span', { class: 'pill', text: 'repaired', title: 'This site changed, so the rule was repaired. It used to be:  ' + rule.healedFrom }) : null,
          h('span', { class: 'hits' + (n ? '' : ' zero') + (lost ? ' warn' : ''), title: lost ? 'This rule was made on this page but no longer finds anything. Pick the element again.' : '', text: !ok ? 'not valid' : n ? plural(n, 'match') + (elsewhere ? ' (other page)' : '') : lost ? 'not matching' : 'none here now' })
        )
      ),
      h(
        'div',
        { class: 'ract' },
        h('button', { class: 'ib', type: 'button', title: 'Edit the selector', onclick: () => editRow(rule, selText) }, icon(I.pencil, 14)),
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
          icon(I.trash, 14)
        )
      )
    );
    return row;
  }

  function wordRow(entry) {
    const word = entry.word;
    const n = wordCount(word);
    const check = h('input', { type: 'checkbox', class: 'ck', checked: word.on !== false, title: 'Turn this word on or off', onchange: () => patchWord(word.id, { on: check.checked }) });
    return h(
      'div',
      { class: 'row wrow' + (word.on === false ? ' off' : ''), onmouseenter: (e) => hoverRow(null, e, word), onmousemove: (e) => hoverRow(null, e, word), onmouseleave: () => preview(null) },
      check,
      h(
        'div',
        { class: 'rmain' },
        h('span', { class: 'wtext', text: '“' + word.text + '”' }),
        h(
          'div',
          { class: 'rmeta' },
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
          h('span', { class: 'hits' + (n ? '' : ' zero'), text: word.on === false ? 'off' : isPaused() ? 'paused' : n + (word.act === 'text' ? ' removed here' : ' hidden here') })
        )
      ),
      h(
        'div',
        { class: 'ract' },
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
          icon(I.trash, 14)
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

  function editRow(rule, selText) {
    const input = h('input', { class: 'in mono', type: 'text', value: rule.sel, spellcheck: false });
    let closed = false;
    const finish = (save) => {
      if (closed) return;
      const v = input.value.trim();
      if (save && v !== rule.sel) {
        if (!validSel(v) || coversPage(v)) {
          input.classList.add('bad');
          return;
        }
        closed = true;
        patchRule(rule.id, { sel: v });
        return;
      }
      closed = true;
      if (input.isConnected) input.replaceWith(selText);
    };
    input._enter = () => finish(true);
    input._esc = () => finish(false);
    input.addEventListener('blur', () => finish(false));
    selText.replaceWith(input);
    input.focus();
    input.select();
  }

  const coversPage = (sel) => matches(document.documentElement, sel) || (document.body && matches(document.body, sel));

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
    toast('Added. ' + plural(count(v), 'match') + ' on this page', { label: 'Undo', run: undo });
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

  function exportRules() {
    const blob = new Blob([JSON.stringify(Object.assign({ app: 'vanish' }, db), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: 'vanish-rules-' + new Date().toISOString().slice(0, 10) + '.json' });
    ui.shadow.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('Saved every rule to a file');
  }

  function onImportFile() {
    const f = ui.file.files && ui.file.files[0];
    ui.file.value = '';
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const added = mergeImport(JSON.parse(String(reader.result)));
        const bits = [];
        if (added.rules) bits.push(plural(added.rules, 'rule'));
        if (added.words) bits.push(plural(added.words, 'word'));
        if (bits.length) toast('Imported ' + bits.join(' and '), { label: 'Undo', run: undo });
        else toast('Nothing new in that file');
      } catch (_) {
        toast('Could not read that file');
      }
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
  function mergeImport(data) {
    if (!data || !data.sites || typeof data.sites !== 'object') throw new Error('not a Vanish export');
    const added = { rules: 0, words: 0 };
    const goodSel = (v) => typeof v === 'string' && v.length <= 500 && validSel(v);
    change(() => {
      for (const host of Object.keys(data.sites)) {
        const src = data.sites[host];
        if (!/^(\*|[a-z0-9.-]{1,253})$/i.test(host) || !src || typeof src !== 'object') continue;
        for (const r of Array.isArray(src.rules) ? src.rules : []) {
          if (!r || !goodSel(r.sel)) continue;
          const restyled = r.mode === 'style';
          const style = restyled ? cleanStyle(r.style) : null;
          if (restyled && !style) continue;
          const path = typeof r.path === 'string' && r.path.length <= 300 ? r.path : null;
          const dest = bucket(host, true);
          if (dest.rules.some((x) => x.sel === r.sel && (x.path || null) === path && (x.mode === 'style') === restyled)) continue;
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
          added.rules++;
        }
        for (const w of Array.isArray(src.words) ? src.words : []) {
          const text = w && cleanWord(w.text);
          if (!text) continue;
          const dest = bucket(host, true);
          if (dest.words.some((x) => String(x.text).toLowerCase() === text.toLowerCase())) continue;
          const word = { id: uid(), text, on: w.on !== false, at: Date.now() };
          if (w.act === 'text') word.act = 'text';
          dest.words.push(word);
          added.words++;
        }
      }
    });
    if (!added.rules && !added.words) past.pop();
    return added;
  }

  function renderPanel() {
    if (!ui.host || !ui.panelOpen) return;
    ui.previewId = null; // the rows are rebuilt below, so any preview tied to an old row ends here
    ui.wordPreview = null;
    ui.previewEls = null;
    ui.quiet = { x: ui.mx, y: ui.my };
    const mode = picker.on ? picker.mode : '';
    ui.modeLabel.textContent = mode === 'hide' ? 'Turn off hide mode' : 'Turn on hide mode';
    ui.modeBtn.classList.toggle('on', mode === 'hide');
    ui.editBtn.classList.toggle('on', mode === 'edit');
    ui.focusBtn.classList.toggle('on', mode === 'focus');
    ui.focusBtn._label.textContent = focused.el ? 'Exit focus' : 'Focus mode';
    if (mode === 'hide') ui.modeHelp.textContent = 'Hide mode is on. Click anything on the page to remove it.';
    else if (mode === 'edit') ui.modeHelp.textContent = 'Edit mode is on. Click something on the page, then use the tools in the bar.';
    else if (mode === 'focus') ui.modeHelp.textContent = focused.el ? 'Focus is on. Everything except the part you chose is hidden.' : 'Focus mode is on. Click the one thing you want to keep.';
    else ui.modeHelp.textContent = 'Hide mode lets you click anything on the page to remove it.';
    ui.pauseSw.setAttribute('aria-checked', String(isPaused()));
    ui.peekSw.setAttribute('aria-checked', String(ui.peek));
    const rows = rulesHere();
    ui.count.textContent = rows.length ? String(rows.length) : '';
    if (rows.length) ui.list.replaceChildren(...rows.map(ruleRow));
    else ui.list.replaceChildren(h('div', { class: 'empty' }, 'Nothing is hidden here yet.', h('br'), 'Turn on hide mode, then click anything on the page.'));

    const words = wordsHere();
    ui.wordCount.textContent = words.length ? String(words.length) : '';
    ui.wordList.replaceChildren(...words.map(wordRow));
    ui.wordList.hidden = !words.length;

    const saved = (k) => db.sites[k].rules.length + wordsIn(db.sites[k]).length;
    const others = Object.keys(db.sites)
      .filter((k) => k !== HOST && k !== ALL && saved(k))
      .sort();
    ui.others.replaceChildren();
    if (others.length) {
      const d = h(
        'details',
        { open: ui.othersOpen },
        h('summary', { text: 'Other sites (' + others.length + ')' }),
        others.map((k) =>
          h(
            'div',
            { class: 'orow' },
            h('span', { class: 'oh', text: k, title: k }),
            h('span', { class: 'n', text: String(saved(k)) }),
            h(
              'button',
              {
                class: 'ib',
                type: 'button',
                title: 'Forget everything saved for ' + k,
                onclick: () => {
                  change(() => {
                    delete db.sites[k];
                  });
                  toast('Forgot ' + k, { label: 'Undo', run: undo });
                },
              },
              icon(I.trash, 14)
            )
          )
        )
      );
      d.addEventListener('toggle', () => {
        ui.othersOpen = d.open;
      });
      ui.others.append(d);
    }
  }

  /* ══════════════════════════════════════════════════════════════════════
     9. Wiring: repaint, shortcuts, the Tampermonkey menu, start-up
     ══════════════════════════════════════════════════════════════════════ */
  function refresh() {
    syncWords();
    renderPanel();
    syncCss();
    renderBar();
    syncMenu();
    picker.dirty = true;
    tick();
  }

  let menuKey = '';
  const menuIds = [];
  function syncMenu() {
    if (typeof GM_registerMenuCommand !== 'function') return;
    const rulesN = rulesHere().length;
    const wordsN = wordsHere().length;
    const hiding = picker.on && picker.mode === 'hide';
    const key = [hiding, rulesN, wordsN, isPaused(), ui.peek].join('|');
    if (key === menuKey) return;
    if (menuIds.length) {
      if (typeof GM_unregisterMenuCommand !== 'function') return;
      while (menuIds.length) {
        try {
          GM_unregisterMenuCommand(menuIds.pop());
        } catch (_) {}
      }
    }
    menuKey = key;
    menuIds.push(GM_registerMenuCommand('Open the menu: ' + plural(rulesN, 'rule') + (wordsN ? ' and ' + plural(wordsN, 'word') : '') + ' on this site  (' + keyLabel(HOTKEYS.menu[0]) + ')', togglePanel));
    menuIds.push(GM_registerMenuCommand(hiding ? 'Turn off hide mode' : 'Turn on hide mode', togglePicker));
    menuIds.push(GM_registerMenuCommand('Clear pop-ups', () => clearPopups()));
    menuIds.push(GM_registerMenuCommand(isPaused() ? 'Resume hiding on this site' : 'Pause hiding on this site', togglePause));
    menuIds.push(GM_registerMenuCommand(ui.peek ? 'Stop peeking' : 'Peek at what is hidden', togglePeek));
  }

  const isHotkey = (e, hk) => e.code === hk.code && !!hk.alt === e.altKey && !!hk.shift === e.shiftKey && !!hk.ctrl === e.ctrlKey && !!hk.meta === e.metaKey;
  // Keys we have taken for ourselves. Their key-up is kept from the site too, so it never sees half a keystroke.
  const heldKeys = new Set();
  const swallow = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'keydown') heldKeys.add(e.code);
  };

  function isTyping(e) {
    const t = e.composedPath()[0];
    return !!t && t.nodeType === 1 && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
  }

  // Single letters that work while the menu is open.
  const MENU_KEYS = {
    KeyH: () => toggleMode('hide'),
    KeyE: () => toggleMode('edit'),
    KeyF: () => toggleFocus(),
    KeyC: () => clearPopups(),
  };

  function onKeyDown(e) {
    if (HOTKEYS.menu.some((hk) => isHotkey(e, hk))) {
      swallow(e);
      if (!e.repeat) togglePanel();
      return;
    }
    // Typing into the page in edit mode: every key is text, and the site hears none of it.
    if (edit.typing && e.composedPath().includes(edit.typing)) {
      e.stopImmediatePropagation();
      heldKeys.add(e.code);
      if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        finishTyping();
      }
      return;
    }
    const inUi = fromUi(e);
    const t = inUi ? e.composedPath()[0] : null;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '')) {
      // Typing in our menu must never set off the site's own keyboard shortcuts.
      e.stopImmediatePropagation();
      heldKeys.add(e.code);
      if (e.key === 'Enter' && t._enter) {
        e.preventDefault();
        t._enter();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (t._esc) t._esc();
        else t.blur();
      }
      return;
    }
    // Once focused, the page is yours to use again: it gets every key except Esc (and Esc too while you type in a box).
    const idle = picker.on && picker.mode === 'focus' && !!focused.el;
    if (e.key === 'Escape' && (picker.on || ui.panelOpen) && !(idle && !ui.panelOpen && isTyping(e))) {
      swallow(e);
      if (ui.panelOpen) closePanel();
      else backOut();
      return;
    }
    // With the menu open, H / E / F / C switch modes (unless you are typing in a box on the site).
    if (ui.panelOpen && MENU_KEYS[e.code] && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e)) {
      swallow(e);
      if (!e.repeat) MENU_KEYS[e.code]();
      return;
    }
    if (inUi && (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab')) {
      e.stopImmediatePropagation();
      heldKeys.add(e.code);
      return;
    }
    if (!picker.on || idle) return;
    const hide = picker.mode === 'hide';
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyZ') {
        swallow(e);
        undo();
      }
      return;
    }
    switch (e.code) {
      case 'ArrowUp':
        widen();
        break;
      case 'ArrowDown':
        narrow();
        break;
      case 'KeyS':
        if (!hide) return;
        cycleBreadth();
        break;
      case 'KeyZ':
        if (!e.repeat) undo();
        break;
      case 'KeyP':
        if (!hide) return;
        if (!e.repeat) togglePeek();
        break;
      case 'KeyM':
        if (!e.repeat) togglePanel();
        break;
      case 'KeyT':
        if (!e.repeat) flipDock();
        break;
      case 'Enter':
        if (!e.repeat) commit(e.shiftKey);
        break;
      default:
        return;
    }
    swallow(e);
  }

  function onKeyOther(e) {
    const t = fromUi(e) ? e.composedPath()[0] : null;
    if (heldKeys.has(e.code) || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''))) e.stopImmediatePropagation();
    if (e.type === 'keyup') heldKeys.delete(e.code);
  }

  // Registered at document-start, so these run before any listener the site adds.
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyOther, true);
  window.addEventListener('keypress', onKeyOther, true);
  window.addEventListener('mousemove', onMove, { capture: true, passive: true });
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick']) window.addEventListener(type, onPointer, true);
  window.addEventListener('wheel', onWheel, { capture: true, passive: false });
  window.addEventListener(
    'scroll',
    () => {
      if (picker.on || ui.previewEls) tick();
    },
    { capture: true, passive: true }
  );
  window.addEventListener('resize', () => tick(), { passive: true });
  window.addEventListener('blur', () => heldKeys.clear());

  // Rules saved in another tab apply here straight away.
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(STORE_KEY, (name, oldValue, newValue, remote) => {
      if (!remote) return;
      db = readDb();
      refresh();
    });
  }

  // "This page only" rules need to know when a single-page app changes the address without reloading.
  let lastPath = location.pathname;
  function onUrl() {
    if (location.pathname === lastPath) return;
    lastPath = location.pathname;
    syncWords(true); // a new page inside the same tab: read it afresh
    refresh();
    repairSoon();
  }
  window.addEventListener('popstate', onUrl);
  window.addEventListener('hashchange', onUrl);
  try {
    if (window.navigation && window.navigation.addEventListener) window.navigation.addEventListener('currententrychange', onUrl);
    else setInterval(onUrl, 1000);
  } catch (_) {
    setInterval(onUrl, 1000);
  }

  function boot() {
    const moved = migrateWordRules();
    if (moved.length) {
      const say = () => toast('Turned ' + plural(moved.length, 'selector rule') + ' into ' + (moved.length === 1 ? 'a word rule' : 'word rules') + ': ' + moved.map((t) => '“' + t + '”').join(', '), { label: 'Undo', run: undo });
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', say, { once: true });
      else say();
    }
    syncWords();
    syncCss();
    syncMenu();
    new MutationObserver(guard).observe(document.documentElement, { childList: true });
  }
  // Once the page has its own styles in place, move ours to the very end so it has the last word.
  function settle() {
    const root = document.documentElement;
    if (root && sheet.el && !sheet.blocked && root.lastElementChild !== sheet.el) root.appendChild(sheet.el);
    syncWords(true); // the whole page is here now, so judge "how big is this item" again
    syncCss();
  }
  if (document.documentElement) boot();
  else {
    const wait = new MutationObserver(() => {
      if (!document.documentElement) return;
      wait.disconnect();
      boot();
    });
    wait.observe(document, { childList: true });
  }
  document.addEventListener('DOMContentLoaded', settle);
  window.addEventListener('load', settle);
  window.addEventListener('load', repairSoon); // give the page a moment to settle, then check for broken rules
})();
