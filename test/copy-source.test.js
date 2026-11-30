// Copy with source.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/copy-source.test.js
const { launch } = require('./harness');

const LONG = 'One two three four five ' + 'filler words that make this passage long enough '.repeat(8) + 'six seven eight nine ten';
// The page is served over https: the browser only offers the clipboard (and so the rich-text copy) to secure pages.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Rivers &amp; streams | River Notes</title>
<meta property="og:site_name" content="River Notes"></head><body>
<p id="a">The well-known, small river runs north.</p>
<p id="long">${LONG}</p>
<script>window.__keys = []; for (const t of ['keydown','keyup']) window.addEventListener(t, (e) => window.__keys.push(e.code), true);</script>
</body></html>`;

(async () => {
  const t = await launch({ tools: ['copy-source'], route: (url) => (url.hostname === 'notes.test' ? PAGE : null) });
  const { page } = t;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const d = new Date();
  const DATE = MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();

  // Selects part of an element's text (the selection itself is not an event; the key press that follows is real).
  const select = (id, text) => page.evaluate(([id, text]) => {
    const node = document.getElementById(id).firstChild;
    const at = node.data.indexOf(text);
    const r = document.createRange();
    r.setStart(node, at);
    r.setEnd(node, at + text.length);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }, [id, text]);
  // What is on the clipboard now: its plain text and its rich text.
  const board = () => page.evaluate(async () => {
    const out = { text: '', html: '' };
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes('text/plain')) out.text = await (await item.getType('text/plain')).text();
      if (item.types.includes('text/html')) out.html = await (await item.getType('text/html')).text();
    }
    return out;
  });
  const copy = async () => {
    await page.keyboard.press('Alt+Shift+KeyC');
    await t.wait(150);
    return board();
  };

  await page.goto('https://notes.test/rivers?utm_source=x&id=3');
  await t.wait(150);
  await select('a', 'well-known, small river');
  let c = await copy();
  const ADDR = 'https://notes.test/rivers?id=3#:~:text=well%2Dknown%2C%20small%20river';
  t.check('plain form: the quote, then title — site, clean address with the passage, and the date',
    c.text === '"well-known, small river"\nRivers & streams — River Notes, ' + ADDR + ' (accessed ' + DATE + ')', c.text);
  t.check('rich text: the quote, and the title as a link (made safe)',
    c.html.includes('<blockquote>well-known, small river</blockquote>') && c.html.includes('<a href="' + ADDR + '">Rivers &amp; streams</a>'), c.html);
  t.check('says so, and the shortcut never reached the site',
    (await t.toasts()).some((x) => /Copied with source/.test(x)) && !(await page.evaluate(() => window.__keys.includes('KeyC'))), [await t.toasts(), await page.evaluate(() => window.__keys)]);

  // a long passage is linked by its first and last five words; an address with a "#" part the page uses gets nothing
  await page.evaluate(() => getSelection().selectAllChildren(document.getElementById('long')));
  const longLink = (await copy()).text;
  await page.goto('https://notes.test/rivers#/inbox');
  await t.wait(150);
  await select('a', 'small river');
  const routeLink = (await copy()).text;
  t.check('long passages use start,end; a page\'s own # part is left alone',
    longLink.includes('#:~:text=One%20two%20three%20four%20five,six%20seven%20eight%20nine%20ten (accessed') &&
    routeLink.includes(', https://notes.test/rivers#/inbox (accessed'), [longLink, routeLink]);

  // Markdown, and nothing selected
  await t.expand('copy-source');
  await t.choose(t.row('copy-source').locator('select'), 'markdown');
  await t.shot('copy-source-menu.png');
  await t.closeMenu();
  await page.goto('https://notes.test/rivers?id=3');
  await t.wait(150);
  await select('a', 'well-known, small river');
  const md = (await copy()).text;
  await page.evaluate(() => getSelection().removeAllRanges());
  const bare = (await copy()).text;
  t.check('Markdown form, and with nothing selected only the source line',
    md === '> well-known, small river\n\n— [Rivers & streams](' + ADDR + '), accessed ' + DATE &&
    bare === '[Rivers & streams](https://notes.test/rivers?id=3), accessed ' + DATE, [md, bare]);

  // switched off: the key does nothing and goes to the site
  await t.toggleTool('copy-source');
  await t.closeMenu();
  await page.evaluate(() => navigator.clipboard.writeText('before'));
  await select('a', 'small river');
  c = await copy();
  t.check('switched off: nothing is copied and the key is the site\'s',
    t.settings().tools['copy-source'].on === false && c.text === 'before' && (await page.evaluate(() => window.__keys.includes('KeyC'))), [c, await page.evaluate(() => window.__keys)]);

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
