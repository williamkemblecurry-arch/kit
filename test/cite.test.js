// Citation maker.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/cite.test.js
const fs = require('fs');
const path = require('path');
const { launch } = require('./harness');

// The page is served over https: the browser only offers the clipboard (and so the rich-text copy) to secure pages.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Why rivers bend | Rivers &amp; Streams</title>
<meta property="og:site_name" content="Rivers &amp; Streams">
<meta name="citation_title" content="Why do rivers bend?">
<meta property="article:published_time" content="2024-05-03T23:30:00-07:00">
<link rel="canonical" href="https://www.notes.test/rivers/bend">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"NewsArticle","headline":"x",
 "author":[{"@type":"Person","name":"Vincent van Gogh"},{"@type":"Organization","name":"Delta Watchers Collective"}],
 "publisher":{"@type":"Organization","name":"Rivers Inc."}}</script></head><body>
<h1>Rivers</h1><p>Rivers bend because water is lazy.</p>
<script>window.__keys = []; for (const t of ['keydown','keyup']) window.addEventListener(t, (e) => window.__keys.push(e.code), true);</script>
</body></html>`;

// The tool's formatting part, read straight from its source (between "Formats: begin" and "Formats: end").
const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'cite.js'), 'utf8');
const FORMATS = SRC.slice(SRC.indexOf('// ---- Formats: begin ----'), SRC.indexOf('// ---- Formats: end ----'));

(async () => {
  const t = await launch({ tools: ['cite'], route: (url) => (url.hostname === 'notes.test' ? PAGE : null) });
  const { page } = t;
  await page.goto('https://notes.test/rivers/bend?utm_source=x');
  await t.wait(150);

  /* ---- the three formats, checked on the formatting code itself, in this one page ---- */
  const A = { y: 2026, m: 8, d: 5 }; // accessed 5 September 2026
  const U = 'https://www.example.com/a/b';
  // Runs every case in the page in one go. Each case: ['plain' | 'html', style, info] or ['date', text, style] or ['months'].
  const run = (cases) =>
    page.evaluate(`(() => { ${FORMATS}
      return ${JSON.stringify(cases)}.map((c) => {
        if (c[0] === 'months') return [0,1,2,3,4,5,6,7,8,9,10,11].map((m) => citeDate({ y: 2024, m }, 'mla').split(' ')[0]).join(' ');
        if (c[0] === 'date') { const d = citeParseDate(c[1]); return d ? citeDate(d, c[2]) : null; }
        const p = citeBuild(c[1], c[2]);
        return c[0] === 'html' ? citeHtml(p) : citePlain(p);
      }); })()`);
  const same = (name, cases, want) => run(cases).then((got) => t.check(name, JSON.stringify(got) === JSON.stringify(want), { got, want }));
  const all3 = (info) => [['plain', 'mla', info], ['plain', 'apa', info], ['plain', 'chicago', info]];
  const who = (style, authors, orgs) => ['plain', style, { authors, orgs }];

  await same('one author with a middle name, in all three full forms', all3({ authors: ['Jane Quinn Doe'], title: 'Rivers', site: 'River Notes', date: '2024-05-03', url: U, accessed: A }), [
    'Doe, Jane Quinn. "Rivers." River Notes, 3 May 2024, www.example.com/a/b. Accessed 5 Sept. 2026.',
    'Doe, J. Q. (2024, May 3). Rivers. River Notes. https://www.example.com/a/b',
    'Doe, Jane Quinn. "Rivers." River Notes. May 3, 2024. https://www.example.com/a/b.',
  ]);
  await same('names: particles stay with the last name, Jr., hyphenated initials, already written last name first',
    [who('mla', ['Vincent van Gogh']), who('apa', ['Vincent van Gogh']), who('mla', ['Ludwig von Mises']), who('mla', ['Robert De Niro']),
      who('mla', ['Martin Luther King Jr.']), who('apa', ['Martin Luther King Jr.']), who('apa', ['Jean-Paul Sartre']), who('mla', ['Doe, Jane'])],
    ['van Gogh, Vincent.', 'van Gogh, V. (n.d.).', 'von Mises, Ludwig.', 'De Niro, Robert.', 'King, Martin Luther, Jr.', 'King, M. L., Jr. (n.d.).', 'Sartre, J.-P. (n.d.).', 'Doe, Jane.']);
  await same('organisations are never turned round (one word, a news name, one the page marks as an organisation)',
    [who('mla', ['Reuters']), who('mla', ['BBC News']), who('apa', ['BBC News']), who('chicago', ['BBC News']),
      who('mla', ['Delta Watchers Collective'], ['Delta Watchers Collective']), who('mla', ['Delta Watchers Collective'])],
    ['Reuters.', 'BBC News.', 'BBC News. (n.d.).', 'BBC News.', 'Delta Watchers Collective.', 'Collective, Delta Watchers.']);
  await same('two authors', [who('mla', ['Jane Doe', 'John Smith']), who('apa', ['Jane Doe', 'John Smith']), who('chicago', ['Jane Doe', 'John Smith'])],
    ['Doe, Jane, and John Smith.', 'Doe, J., & Smith, J. (n.d.).', 'Doe, Jane, and John Smith.']);
  const many = (n) => Array.from({ length: n }, (_, i) => 'Ann Writer' + String.fromCharCode(65 + i));
  const apa21 = many(19).map((n) => 'Writer' + n.slice(-1) + ', A.').join(', ') + ', . . . WriterU, A. (n.d.).';
  await same('three or more authors (MLA et al., Chicago all with "and", seven or more in Chicago and 21 in APA)',
    [who('mla', ['Jane Doe', 'John Smith', 'Ann Lee']), who('apa', ['Jane Doe', 'John Smith', 'Ann Lee']), who('chicago', ['Jane Doe', 'John Smith', 'Ann Lee']),
      who('chicago', many(7)), who('apa', many(21))],
    ['Doe, Jane, et al.', 'Doe, J., Smith, J., & Lee, A. (n.d.).', 'Doe, Jane, John Smith, and Ann Lee.', 'WriterA, Ann, Ann WriterB, Ann WriterC, et al.', apa21]);
  await same('no author: each starts with the title', all3({ title: 'Rivers', site: 'River Notes', date: '2024-05-03', url: U, accessed: A }), [
    '"Rivers." River Notes, 3 May 2024, www.example.com/a/b. Accessed 5 Sept. 2026.',
    'Rivers. (2024, May 3). River Notes. https://www.example.com/a/b',
    '"Rivers." River Notes. May 3, 2024. https://www.example.com/a/b.',
  ]);
  await same('no date: MLA leaves it out, APA n.d., Chicago "Accessed" in its place', all3({ authors: ['Jane Doe'], title: 'Rivers', site: 'River Notes', url: U, accessed: A }), [
    'Doe, Jane. "Rivers." River Notes, www.example.com/a/b. Accessed 5 Sept. 2026.',
    'Doe, J. (n.d.). Rivers. River Notes. https://www.example.com/a/b',
    'Doe, Jane. "Rivers." River Notes. Accessed September 5, 2026. https://www.example.com/a/b.',
  ]);
  await same('MLA months: May, June, July in full, Sept. with four letters', [['months']], ['Jan. Feb. Mar. Apr. May June July Aug. Sept. Oct. Nov. Dec.']);
  await same('a title ending in ? takes no extra full stop', all3({ authors: ['Jane Doe'], title: 'Why do rivers bend?', site: 'River Notes', url: U }), [
    'Doe, Jane. "Why do rivers bend?" River Notes, www.example.com/a/b.',
    'Doe, J. (n.d.). Why do rivers bend? River Notes. https://www.example.com/a/b',
    'Doe, Jane. "Why do rivers bend?" River Notes. https://www.example.com/a/b.',
  ]);
  await same('APA leaves the site out when it is the author; month-only date', [['plain', 'apa', { authors: ['Reuters'], title: 'Rivers rise', site: 'Reuters', date: '2024-06', url: U }]],
    ['Reuters. (2024, June). Rivers rise. https://www.example.com/a/b']);
  await same('Chicago with two authors and a year only', [['plain', 'chicago', { authors: ['Jane Doe', 'John Smith'], title: 'Rivers', site: 'River Notes', date: '2024', url: U }]],
    ['Doe, Jane, and John Smith. "Rivers." River Notes. 2024. https://www.example.com/a/b.']);
  await same('dates are read in the usual ways, the day as written; nonsense is not a date',
    [['date', '2024/05/03', 'chicago'], ['date', '2024-05-03T23:30:00-07:00', 'chicago'], ['date', 'May 3, 2024', 'apa'], ['date', '3 May 2024', 'mla'], ['date', 'Sept 2024', 'mla'], ['date', 'soon', 'mla']],
    ['May 3, 2024', 'May 3, 2024', '2024, May 3', '3 May 2024', 'Sept. 2024', null]);
  await same('rich text is made safe and has real italics; plain text has no asterisks',
    [['html', 'mla', { title: 'A <b> & "c"', site: 'R&D Notes' }], ['plain', 'mla', { title: 'A <b> & "c"', site: 'R&D Notes' }]],
    ['&quot;A &lt;b&gt; &amp; &#39;c&#39;.&quot; <i>R&amp;D Notes</i>.', '"A <b> & \'c\'." R&D Notes.']);

  /* ---- the tool itself ---- */
  const MLA_MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
  const d = new Date();
  const TODAY = d.getDate() + ' ' + MLA_MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  const board = () => page.evaluate(async () => {
    const out = { text: '', html: '' };
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes('text/plain')) out.text = await (await item.getType('text/plain')).text();
      if (item.types.includes('text/html')) out.html = await (await item.getType('text/html')).text();
    }
    return out;
  });
  const val = (id) => t.ui('#cite-' + id).inputValue();
  const text = (style) => t.ui('.cite-item[data-style="' + style + '"] .cite-text').textContent();

  await page.keyboard.press('Alt+Shift+KeyR');
  await t.wait(150);
  const fields = [await val('authors'), await val('title'), await val('site'), await val('date'), await val('url')];
  t.check('the shortcut opens the panel with the details the page gives, nothing flagged, and the key stays from the site',
    (await t.ui('.cite-panel').isVisible()) &&
      JSON.stringify(fields) === JSON.stringify(['Vincent van Gogh\nDelta Watchers Collective', 'Why do rivers bend?', 'Rivers & Streams', '2024-05-03', 'https://www.notes.test/rivers/bend']) &&
      (await t.ui('.cite-flag:not([hidden])').count()) === 0 && !(await page.evaluate(() => window.__keys.includes('KeyR'))),
    { fields, keys: await page.evaluate(() => window.__keys) });

  await t.ui('.cite-item[data-style="mla"] .cite-item-head .b').click();
  await t.wait(150);
  const c = await board();
  const MLA = 'van Gogh, Vincent, and Delta Watchers Collective. "Why do rivers bend?" Rivers & Streams, 3 May 2024, www.notes.test/rivers/bend. Accessed ' + TODAY + '.';
  // (the browser hands back the rich text written out again, so its quotation marks come back as plain ones)
  t.check('Copy puts the plain citation and the rich one (italics, made safe) on the clipboard',
    c.text === MLA && c.text === (await text('mla')) && c.html.includes('"Why do rivers bend?" <i>Rivers &amp; Streams</i>, 3 May 2024'), c);

  await t.ui('#cite-title').fill('Rivers in spring');
  await t.ui('#cite-date').fill('');
  await t.ui('.cite-styles .b', { hasText: 'APA 7' }).click();
  await t.wait(100);
  const apa = await text('apa');
  const first = await page.evaluate(() => window.__kitRoot.querySelector('.cite-list').firstElementChild.getAttribute('data-style'));
  t.check('editing updates the citations and flags the empty date; the style picked comes first and is remembered',
    apa === 'van Gogh, V., & Delta Watchers Collective. (n.d.). Rivers in spring. Rivers & Streams. https://www.notes.test/rivers/bend' &&
      (await text('mla')).includes('"Rivers in spring." Rivers & Streams, www.notes.test') &&
      (await t.ui('.cite-flag:not([hidden])').count()) === 1 && first === 'apa' && t.settings().tools.cite.opts.style === 'apa',
    { apa, first, settings: t.settings().tools.cite });
  await t.shot('cite-panel.png');

  // switched off: the panel goes, and the key does nothing and goes to the site
  await t.toggleTool('cite');
  await t.closeMenu();
  await page.evaluate(() => (window.__keys = []));
  await page.keyboard.press('Alt+Shift+KeyR');
  await t.wait(150);
  t.check('switched off: no panel, and the key is the site\'s',
    t.settings().tools.cite.on === false && (await t.ui('.cite-panel').count()) === 0 && (await page.evaluate(() => window.__keys.includes('KeyR'))),
    { panels: await t.ui('.cite-panel').count(), keys: await page.evaluate(() => window.__keys) });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
