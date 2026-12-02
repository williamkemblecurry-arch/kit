    // Citation maker: a small panel with a citation for the page you are on, in MLA 9, APA 7 and Chicago style.
    // It reads what the page says about itself (title, authors, site, date, address), shows those as boxes you can
    // correct, and writes the three citations again as you type. Copy puts one on the clipboard, with real italics
    // for documents and plain text for everything else.

    // ---- Formats: begin ----
    // Everything between "Formats: begin" and "Formats: end" only turns the details into citation text. It uses
    // nothing from the page, which lets the tests check every rule on it directly.

    const CITE_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    // MLA's short months: three letters and a period, but May, June and July in full, and Sept. with four.
    const CITE_MLA_MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
    // Small words in front of a last name that belong to it: Vincent van Gogh is "van Gogh, Vincent".
    const CITE_PARTICLES = ['van', 'von', 'de', 'der', 'den', 'del', 'della', 'di', 'da', 'das', 'dos', 'du', 'la', 'le', 'ten', 'ter', 'bin', 'ibn', 'al', 'el'];
    const CITE_SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i;
    // Words that show an author is an organisation, not a person.
    const CITE_ORG_WORDS = /\b(news|press|times|journal|magazine|inc|llc|ltd|corp|corporation|company|group|agency|association|society|institute|university|college|school|foundation|council|committee|department|ministry|office|bureau|organization|organisation|network|media|staff|editors|editorial|team|board|library|museum|government|club|union|reuters|associated)\b/i;

    // A date as typed or found: "2024-05-03", "2024/05/03", "2024-05-03T10:00:00-07:00" (the day as written, not moved
    // to another time zone), "2024-05", "2024", "May 3, 2024", "3 May 2024", "May 2024". Gives { y, m, d } (m and d
    // may be missing; m counts from 0) or null.
    function citeParseDate(text) {
      const s = String(text || '').trim();
      if (!s) return null;
      const ok = (y, m, d) => (m === undefined || (m >= 0 && m < 12)) && (d === undefined || (d >= 1 && d <= 31)) ? { y, m, d } : null;
      let x = s.match(/^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?(?:[T\s].*)?$/);
      if (x) return ok(+x[1], x[2] ? +x[2] - 1 : undefined, x[3] ? +x[3] : undefined);
      // a month's name, written out or shortened to at least three letters ("Sept" too)
      const month = (w) => {
        const v = w.replace(/\.$/, '').toLowerCase();
        return v.length >= 3 ? CITE_MONTHS.findIndex((n) => n.toLowerCase().indexOf(v) === 0) : -1;
      };
      x = s.match(/^([A-Za-z]+\.?)\s+(\d{1,2}),?\s+(\d{4})$/);
      if (x && month(x[1]) >= 0) return ok(+x[3], month(x[1]), +x[2]);
      x = s.match(/^(\d{1,2})\s+([A-Za-z]+\.?),?\s+(\d{4})$/);
      if (x && month(x[2]) >= 0) return ok(+x[3], month(x[2]), +x[1]);
      x = s.match(/^([A-Za-z]+\.?),?\s+(\d{4})$/);
      if (x && month(x[1]) >= 0) return ok(+x[2], month(x[1]));
      return null;
    }
    // A date in each style's own way of writing it.
    function citeDate(dt, style) {
      if (!dt) return '';
      const hasM = dt.m !== undefined;
      const hasD = hasM && dt.d !== undefined;
      if (style === 'mla') return (hasD ? dt.d + ' ' : '') + (hasM ? CITE_MLA_MONTHS[dt.m] + ' ' : '') + dt.y;
      if (style === 'apa') return dt.y + (hasM ? ', ' + CITE_MONTHS[dt.m] + (hasD ? ' ' + dt.d : '') : '');
      return hasM ? CITE_MONTHS[dt.m] + ' ' + (hasD ? dt.d + ', ' : '') + dt.y : String(dt.y);
    }

    // Splits one author into its parts. "Jane Q. Doe" and "Doe, Jane Q." both give { last: 'Doe', given: 'Jane Q.' }.
    // An organisation (or a single word, such as "Reuters") gives { org: 'Reuters' } and is never turned round.
    function citeName(raw, orgs) {
      const s = String(raw).replace(/\s+/g, ' ').trim();
      const lower = s.toLowerCase();
      if ((orgs || []).some((o) => String(o).toLowerCase() === lower)) return { org: s };
      if (CITE_ORG_WORDS.test(s) || /^the\s/i.test(s) || /[&\d@]/.test(s)) return { org: s };
      // Written last name first already: "Doe, Jane" or "King, Martin Luther, Jr."
      const parts = s.split(/\s*,\s*/).filter(Boolean);
      if (parts.length >= 2) {
        const suffix = parts.length > 2 && CITE_SUFFIX.test(parts[2]) ? parts[2] : '';
        return { last: parts[0], given: parts[1], suffix };
      }
      const words = s.split(' ');
      let suffix = '';
      if (words.length > 2 && CITE_SUFFIX.test(words[words.length - 1])) suffix = words.pop();
      if (words.length < 2) return { org: s };
      // The last name starts at the first small word such as "van" or "de" (never the first word), else it is the last word.
      let at = words.length - 1;
      for (let i = 1; i < words.length - 1; i++) {
        if (CITE_PARTICLES.includes(words[i].toLowerCase())) {
          at = i;
          break;
        }
      }
      return { last: words.slice(at).join(' '), given: words.slice(0, at).join(' '), suffix };
    }
    const citeSuffix = (sfx) => (sfx ? (/^(jr|sr)$/i.test(sfx) ? sfx + '.' : sfx) : '');
    // "Last, Given" (with ", Jr." after it), "Given Last" (", Jr." too), and "Last, G. M." for APA.
    function citeInverted(n) {
      if (n.org) return n.org;
      return n.last + (n.given ? ', ' + n.given : '') + (n.suffix ? ', ' + citeSuffix(n.suffix) : '');
    }
    function citeStraight(n) {
      if (n.org) return n.org;
      return (n.given ? n.given + ' ' : '') + n.last + (n.suffix ? ', ' + citeSuffix(n.suffix) : '');
    }
    function citeInitials(given) {
      // "Mary Ann" -> "M. A."; "Jean-Paul" -> "J.-P."; "J.R.R." -> "J. R. R."
      return given
        .split(/\s+|\.(?=\S)/)
        .filter(Boolean)
        .map((w) => w.split('-').filter(Boolean).map((p) => Array.from(p.replace(/\.$/, ''))[0].toUpperCase() + '.').join('-'))
        .join(' ');
    }
    function citeApaName(n) {
      if (n.org) return n.org;
      return n.last + (n.given ? ', ' + citeInitials(n.given) : '') + (n.suffix ? ', ' + citeSuffix(n.suffix) : '');
    }

    // Adds the punctuation mark at the end unless the text already ends with a full stop, question mark or exclamation mark.
    const citeEnd = (s, mark) => (/[.?!]$/.test(s) ? s : s + mark);
    // A title inside quotation marks gets the full stop inside them, unless it ends with ? or ! already.
    const citeQuoted = (title) => '"' + citeEnd(title.replace(/"/g, "'"), '.') + '"';
    const citeBare = (url) => url.replace(/^https?:\/\//i, '');

    // The citation for one style, as pieces: [text, italic]. info: { authors: [names], orgs: [names that are
    // organisations], title, site, date (text), url, accessed: { y, m, d } }.
    function citeBuild(style, info) {
      const names = (info.authors || []).map((a) => String(a).trim()).filter(Boolean).map((a) => citeName(a, info.orgs));
      const title = String(info.title || '').replace(/\s+/g, ' ').trim();
      const site = String(info.site || '').replace(/\s+/g, ' ').trim();
      const url = String(info.url || '').trim();
      const dt = citeParseDate(info.date);
      const out = [];
      const add = (text, italic) => {
        if (text) out.push([text, !!italic]);
      };
      // a space between the parts, but not at the very start
      const gap = () => (out.length ? ' ' : '');

      if (style === 'mla') {
        let who = '';
        if (names.length === 1) who = citeInverted(names[0]);
        else if (names.length === 2) who = citeInverted(names[0]) + ', and ' + citeStraight(names[1]);
        else if (names.length > 2) who = citeInverted(names[0]) + ', et al';
        if (who) add(citeEnd(who, '.'));
        if (title) add(gap() + citeQuoted(title));
        // the container: site in italics, then the date, then the address, with commas between and a full stop after
        const rest = [];
        if (dt) rest.push(citeDate(dt, 'mla'));
        if (url) rest.push(citeBare(url));
        if (site) {
          add(gap());
          add(site, true);
          add(rest.length ? ', ' + rest.join(', ') + '.' : '.');
        } else if (rest.length) add(gap() + rest.join(', ') + '.');
        if (info.accessed) add(gap() + 'Accessed ' + citeDate(info.accessed, 'mla') + '.');
        return out;
      }

      if (style === 'apa') {
        const list = names.map(citeApaName);
        // Up to 20 authors are all listed, with "&" before the last. With more: the first 19, ". . .", then the last.
        let who = '';
        if (list.length > 20) who = list.slice(0, 19).join(', ') + ', . . . ' + list[list.length - 1];
        else if (list.length === 1) who = list[0];
        else if (list.length > 1) who = list.slice(0, -1).join(', ') + ', & ' + list[list.length - 1];
        const when = '(' + (dt ? citeDate(dt, 'apa') : 'n.d.') + ').';
        const ttl = () => {
          if (!title) return;
          add(gap());
          add(title, true);
          if (!/[.?!]$/.test(title)) add('.');
        };
        if (who) {
          add(citeEnd(who, '.'));
          add(' ' + when);
          ttl();
        } else {
          // No author: the title moves to the front.
          ttl();
          add(gap() + when);
        }
        // The site is left out when it is the author.
        const same = names.length === 1 && citeStraight(names[0]).toLowerCase() === site.toLowerCase();
        if (site && !same) add(gap() + citeEnd(site, '.'));
        if (url) add(gap() + url); // no full stop after the address
        return out;
      }

      // Chicago (notes and bibliography), as a bibliography entry. Up to six authors are all listed; with more, the first
      // three and "et al." (the rule of the 18th edition, 2024).
      let who = '';
      if (names.length === 1) who = citeInverted(names[0]);
      else if (names.length === 2) who = citeInverted(names[0]) + ', and ' + citeStraight(names[1]);
      else if (names.length > 6) who = citeInverted(names[0]) + ', ' + names.slice(1, 3).map(citeStraight).join(', ') + ', et al';
      else if (names.length > 2) who = citeInverted(names[0]) + ', ' + names.slice(1, -1).map(citeStraight).join(', ') + ', and ' + citeStraight(names[names.length - 1]);
      if (who) add(citeEnd(who, '.'));
      if (title) add(gap() + citeQuoted(title));
      if (site) add(gap() + citeEnd(site, '.'));
      if (dt) add(gap() + citeDate(dt, 'chicago') + '.');
      else if (info.accessed) add(gap() + 'Accessed ' + citeDate(info.accessed, 'chicago') + '.');
      if (url) add(gap() + url + '.');
      return out;
    }
    // The plain-text form (italics dropped, no asterisks) and the rich-text form (made safe for HTML, italics as <i>).
    const citePlain = (pieces) => pieces.map((p) => p[0]).join('');
    const citeEsc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const citeHtml = (pieces) => pieces.map((p) => (p[1] ? '<i>' + citeEsc(p[0]) + '</i>' : citeEsc(p[0]))).join('');
    // ---- Formats: end ----

    /* ---- reading the page ---- */

    const CITE_CAP = 300;
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, CITE_CAP);
    const metaOf = (sel) => {
      const m = document.querySelector(sel);
      return m ? clean(m.getAttribute('content')) : '';
    };
    const metasOf = (sel) => Array.from(document.querySelectorAll(sel)).map((m) => clean(m.getAttribute('content'))).filter(Boolean);
    const isAddress = (s) => /^(https?:)?\/\/|^www\./i.test(s);
    // "By Jane Doe" -> "Jane Doe"
    const byline = (s) => clean(s).replace(/^by\s+/i, '');

    // Every object in the page's structured data (JSON-LD), including those inside "@graph" lists.
    function linkedData() {
      const out = [];
      const walk = (x, depth) => {
        if (!x || typeof x !== 'object' || depth > 4 || out.length > 200) return;
        if (Array.isArray(x)) return void x.forEach((y) => walk(y, depth + 1));
        out.push(x);
        if (x['@graph']) walk(x['@graph'], depth + 1);
      };
      for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          walk(JSON.parse(s.textContent || ''), 0);
        } catch (_) {}
      }
      return out;
    }
    const typeIs = (x, re) => [].concat((x && x['@type']) || []).some((t) => re.test(String(t)));

    function gather(ctx) {
      const ld = linkedData();
      const orgs = [];

      // site: og:site_name, the structured data's publisher, else the site's name from the address
      const pub = ld.find((x) => x.publisher && (typeof x.publisher === 'string' || x.publisher.name));
      const site = metaOf('meta[property="og:site_name"]') || (pub ? clean(typeof pub.publisher === 'string' ? pub.publisher : pub.publisher.name) : '') || ctx.host;

      // title: citation_title, og:title, the first main heading, else the tab title without " - Site" at its end
      let title = metaOf('meta[name="citation_title"]') || metaOf('meta[property="og:title"]');
      if (!title) {
        const h1 = document.querySelector('h1');
        title = h1 ? clean(h1.textContent) : '';
      }
      if (!title) {
        const t = clean(document.title);
        const m = t.match(/^(.*\S)\s+[-|–—]\s+([^-|–—]+)$/);
        title = m && m[2].trim().toLowerCase() === String(site).toLowerCase() ? m[1].trim() : t;
      }

      // authors: the first place that names any
      let authors = metasOf('meta[name="citation_author"]');
      if (!authors.length) {
        const art = ld.find((x) => x.author);
        for (const a of art ? [].concat(art.author) : []) {
          const name = byline(typeof a === 'string' ? a : a && a.name);
          if (!name || isAddress(name)) continue;
          if (a && typeof a === 'object' && typeIs(a, /Organization/i)) orgs.push(name);
          authors.push(name);
        }
      }
      if (!authors.length) authors = [byline(metaOf('meta[name="author"]'))].filter(Boolean);
      if (!authors.length) authors = metasOf('meta[property="article:author"]').map(byline).filter((s) => s && !isAddress(s));
      if (!authors.length) {
        authors = Array.from(document.querySelectorAll('[rel~="author"]'))
          .filter((el) => el.tagName !== 'LINK')
          .map((el) => byline(el.textContent));
      }
      if (!authors.length) {
        authors = Array.from(document.querySelectorAll('[itemprop~="author"]')).map((el) => {
          const n = el.querySelector('[itemprop~="name"]');
          const v = n ? n.getAttribute('content') || n.textContent : el.getAttribute('content') || el.textContent;
          return byline(v);
        });
      }
      authors = authors.filter((a, i) => a && !isAddress(a) && authors.indexOf(a) === i).slice(0, 50);

      // the date it was published
      const posted = ld.find((x) => x.datePublished);
      const time = document.querySelector('article time[datetime]');
      const date = metaOf('meta[name="citation_publication_date"]') || metaOf('meta[property="article:published_time"]') || (posted ? clean(posted.datePublished) : '') || metaOf('meta[name="date"]') || (time ? clean(time.getAttribute('datetime')) : '');
      const dt = citeParseDate(date);
      const dateText = dt ? [dt.y, dt.m === undefined ? null : String(dt.m + 1).padStart(2, '0'), dt.d === undefined ? null : String(dt.d).padStart(2, '0')].filter((x) => x !== null).join('-') : date;

      // the address: the page's own preferred address when it is on this site, else this one without tracking tags
      let url = ctx.cleanUrl(location.href);
      const canon = document.querySelector('link[rel~="canonical"]');
      if (canon) {
        try {
          const u = new URL(canon.getAttribute('href') || '', location.href);
          const bare = (h) => h.replace(/^www\./i, '').toLowerCase();
          if (/^https?:$/.test(u.protocol) && bare(u.hostname) === bare(location.hostname)) url = u.href;
        } catch (_) {}
      }
      return { authors, orgs, title, site, date: dateText, url };
    }

    /* ---- the panel ---- */

    const STYLES = [
      ['mla', 'MLA 9'],
      ['apa', 'APA 7'],
      ['chicago', 'Chicago'],
    ];
    const CITE_CSS = [
      '.layer>.cite-panel{position:fixed;top:16px;right:16px;width:min(400px,calc(100vw - 24px));max-height:calc(100vh - 32px);display:flex;flex-direction:column;overflow:hidden;animation:rise .18s ease-out}',
      // make room for Kit's menu and the chat while they are where they start (as Video notes does)
      '.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.cite-panel{right:448px}',
      '.root:has(.asst-win:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.cite-panel{right:412px}',
      '.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])):has(.asst-win:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.cite-panel{right:844px}',
      '@media (max-width:1210px){.root:has(.menu:not([hidden]):not([data-placed]):not([data-kit-min])):has(.asst-win:not([hidden]):not([data-placed]):not([data-kit-min])) .layer>.cite-panel{right:448px}}',
      '@media (max-width:820px){.root .layer>.cite-panel.cite-panel{right:12px}}',
      '.cite-head{display:flex;align-items:center;gap:6px;padding:9px 8px 9px 12px;border-bottom:1px solid var(--line)}',
      '.cite-title{flex:1;min-width:0;display:flex;align-items:center;gap:7px;font-weight:700;white-space:nowrap}',
      '.cite-body{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:10px 12px;display:flex;flex-direction:column;gap:10px}',
      '.cite-fields{display:grid;grid-template-columns:auto 1fr;gap:6px 8px;align-items:start}',
      '.cite-fields>label{font-size:12px;color:var(--mute);padding-top:7px;white-space:nowrap}',
      '.cite-field{display:flex;flex-direction:column;gap:3px;min-width:0}',
      '.cite-field .in{width:100%;box-sizing:border-box;font-size:12.5px;padding:5px 8px}',
      '.cite-field textarea.in{resize:vertical;min-height:40px;line-height:1.4;font-family:inherit}',
      '.cite-flag{align-self:flex-start;font-size:11px;font-weight:700;color:var(--warn)}',
      '.cite-flag[hidden]{display:none}',
      '.cite-styles{display:flex;gap:4px}',
      '.cite-styles .b{flex:1;padding:5px 8px;font-size:12px}',
      '.cite-list{display:flex;flex-direction:column;gap:6px}',
      '.cite-item{border:1px solid var(--line);border-radius:10px;padding:8px 10px;display:flex;flex-direction:column;gap:6px}',
      '.cite-item.first{border-color:var(--acc)}',
      '.cite-item-head{display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:700;color:var(--mute)}',
      '.cite-item-head .b{margin-left:auto;padding:4px 10px;font-size:12px}',
      '.cite-text{font-size:12.5px;line-height:1.5;overflow-wrap:anywhere;user-select:text}',
      '.cite-note{font-size:11.5px;color:var(--mute)}',
    ].join('\n');

    let live = null; // what is running in this tab, for the menu's button

    function run(ctx) {
      const { h, icon, I } = ctx.ui;
      const ui = {};
      let info = null; // the details as they stand, gathered from the page and then as edited
      let gatheredFor = ''; // the address they were gathered on (edits are kept until the page changes)
      let escOff = null;

      const shown = () => !!ui.panel && !ui.panel.hidden;

      function today() {
        const d = new Date();
        return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
      }
      function readFields() {
        info.authors = ui.fields.authors.value.split('\n').map((s) => s.trim()).filter(Boolean);
        info.title = ui.fields.title.value;
        info.site = ui.fields.site.value;
        info.date = ui.fields.date.value;
        info.url = ui.fields.url.value;
      }
      // Each box says so when it is empty (or, for the date, when it cannot be read as one).
      function drawFlags() {
        for (const k of Object.keys(ui.fields)) {
          const v = ui.fields[k].value.trim();
          let flag = v ? '' : 'Not found on the page';
          if (k === 'date' && v && !citeParseDate(v)) flag = 'Not a date Kit can read';
          ui.flags[k].textContent = flag;
          ui.flags[k].hidden = !flag;
        }
      }
      function draw() {
        const first = ctx.opt('style');
        for (const [id] of STYLES) ui.pick[id].classList.toggle('on', id === first);
        const order = STYLES.map((s) => s[0]).sort((a, b) => (a === first ? -1 : b === first ? 1 : 0));
        ui.list.replaceChildren(...order.map((id) => ui.items[id].box));
        const accessed = today();
        for (const [id] of STYLES) {
          const pieces = citeBuild(id, Object.assign({}, info, { accessed }));
          ui.items[id].pieces = pieces;
          ui.items[id].box.classList.toggle('first', id === first);
          ui.items[id].text.replaceChildren(...pieces.map((p) => (p[1] ? h('i', { text: p[0] }) : document.createTextNode(p[0]))));
        }
        drawFlags();
      }
      function onEdit() {
        readFields();
        draw();
      }
      function setFields() {
        ui.fields.authors.value = info.authors.join('\n');
        ui.fields.title.value = info.title;
        ui.fields.site.value = info.site;
        ui.fields.date.value = info.date;
        ui.fields.url.value = info.url;
      }
      async function copyStyle(id) {
        const pieces = ui.items[id].pieces || [];
        const ok = await ctx.copy(citePlain(pieces), citeHtml(pieces));
        ctx.toast(ok ? 'Copied the ' + STYLES.find((s) => s[0] === id)[1] + ' citation' : 'Could not copy');
      }
      function pickStyle(id) {
        ctx.setOpt('style', id);
        draw();
      }

      function build() {
        if (ui.panel) return;
        ctx.ui.css(CITE_CSS);
        ui.fields = {};
        ui.flags = {};
        const rows = [];
        const field = (key, label, box) => {
          ui.fields[key] = box;
          ui.flags[key] = h('span', { class: 'cite-flag', hidden: true });
          rows.push(h('label', { text: label, for: 'cite-' + key }), h('div', { class: 'cite-field' }, box, ui.flags[key]));
        };
        const input = (key, label, placeholder) => field(key, label, h('input', { class: 'in', id: 'cite-' + key, type: 'text', spellcheck: false, placeholder, oninput: onEdit }));
        field('authors', 'Authors', h('textarea', { class: 'in', id: 'cite-authors', rows: 2, spellcheck: false, placeholder: 'One author per line', oninput: onEdit }));
        input('title', 'Title', 'Title of the page');
        input('site', 'Site', 'Name of the website');
        input('date', 'Published', 'For example 2024-05-03, or just 2024');
        input('url', 'Address', 'https://…');

        ui.pick = {};
        for (const [id, label] of STYLES) ui.pick[id] = h('button', { class: 'b', type: 'button', text: label, title: 'Show ' + label + ' first', onclick: () => pickStyle(id) });
        ui.items = {};
        for (const [id, label] of STYLES) {
          const text = h('div', { class: 'cite-text' });
          const box = h(
            'div',
            { class: 'cite-item', 'data-style': id },
            h('div', { class: 'cite-item-head' }, h('span', { text: label }), h('button', { class: 'b', type: 'button', title: 'Copy the ' + label + ' citation', onclick: () => copyStyle(id) }, icon(I.copy, 14), 'Copy')),
            text
          );
          ui.items[id] = { box, text, pieces: null };
        }
        ui.list = h('div', { class: 'cite-list' });
        const head = h(
          'div',
          { class: 'cite-head', title: 'Drag to move. Double-click to put it back.' },
          h('span', { class: 'cite-title' }, icon(I.file), 'Citation'),
          h('button', { class: 'ib', type: 'button', title: 'Close', onclick: close }, icon(I.x))
        );
        ui.panel = h(
          'div',
          { class: 'cite-panel card', hidden: true },
          head,
          h(
            'div',
            { class: 'cite-body' },
            h('div', { class: 'cite-fields' }, rows),
            h('div', { class: 'cite-styles' }, STYLES.map((s) => ui.pick[s[0]])),
            ui.list,
            h('div', { class: 'cite-note', text: 'Check against your style guide; page data is not always right.' })
          )
        );
        ctx.ui.layer().append(ui.panel);
        // Drag the title bar to move the panel, drag an edge to resize it; Kit remembers where (see ctx.ui.window).
        ui.win = ctx.ui.window(ui.panel, { handle: head, min: { w: 300, h: 240 } });
      }

      function open() {
        build();
        // Read the page again unless this is the same page as last time (then your corrections are kept).
        const here = location.href;
        if (!info || gatheredFor !== here) {
          info = gather(ctx);
          gatheredFor = here;
          setFields();
        }
        ui.panel.hidden = false;
        ui.win.apply();
        draw();
        if (!escOff) escOff = ctx.onEsc(close);
        ctx.refreshMenu();
      }
      function close() {
        if (!shown()) return;
        // the cursor leaves the panel with it
        const box = Object.values(ui.fields).find((b) => b.matches(':focus'));
        if (box) box.blur();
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
          close();
          if (ui.panel) ui.panel.remove();
        },
      };
    }

    Kit.tool({
      id: 'cite',
      name: 'Citation maker',
      blurb: 'Makes a citation for the page you are on in MLA 9, APA 7 and Chicago style.',
      help: 'Press its shortcut to open a citation panel for the page you are on. It fills in the authors, title, site, date published and address from what the page says about itself; a box it could not fill is marked, and you can correct any box (one author per line), with the three citations changing as you type. Press Copy next to a citation to copy it: documents and emails get real italics, everything else plain text. The style buttons choose which citation is shown first, and it is remembered. Check the result against your style guide, because pages do not always describe themselves correctly.',
      keys: [{ id: 'open', label: 'Open or close the citation panel', combo: { code: 'KeyR', alt: true, shift: true } }],
      options: [{ id: 'style', label: 'Citation style shown first', type: 'select', default: 'mla', choices: STYLES }],
      actions: [
        {
          id: 'open',
          label: 'Open or close the citation panel',
          run: () => (live ? live.toggle() : undefined),
          on: () => !!live && live.shown(),
          text: () => (live && live.shown() ? 'Close the citation' : 'Make a citation'),
        },
      ],
      start(ctx) {
        live = run(ctx);
        return () => {
          const was = live;
          live = null;
          was.stop();
        };
      },
    });
