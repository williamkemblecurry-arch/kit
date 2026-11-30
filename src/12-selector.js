  /* ── Selector engine: turns an element into a CSS selector that still finds it tomorrow. One copy, used by the
        chat's "Point at something" and by the Hide and edit tool (the same code as the old Vanish script, 1.2.1) ── */
  const ATTRS = ['data-testid', 'data-test-id', 'data-test', 'data-qa', 'data-cy', 'data-component', 'data-section', 'data-type', 'data-name', 'aria-label', 'role', 'name', 'itemprop', 'title', 'alt', 'placeholder', 'for', 'type'];
  const KIND_ATTRS = ['role', 'data-testid', 'data-test', 'data-qa', 'data-component', 'data-type', 'itemprop'];
  const STATE_RE = /^(is-|has-|js-)?(active|open|opened|closed|hover|hovered|focus|focused|selected|current|visible|show|shown|hidden|hide|loaded|loading|ready|animated|animate|fade|in|out|collapsed|expanded|disabled|enabled|checked|sticky|stuck|fixed|scrolled|pressed|dragging)$/i;
  const isDigit = (ch) => ch >= '0' && ch <= '9';
  const dot = (c) => '.' + CSS.escape(c);
  const idSel = (el, id) => (CSS.escape(id) === id ? '#' + id : CSS.escape(el.localName) + '[id=' + str(id) + ']');
  const str = (v) => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\a ') + '"';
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

