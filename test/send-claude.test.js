// Send to Claude.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/send-claude.test.js
const { launch } = require('./harness');

const LONG = 'A long passage of many words. '.repeat(450).trim(); // about 13,500 characters
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Rivers &amp; streams | River Notes</title>
<meta property="og:site_name" content="River Notes"></head><body>
<p id="a">The well-known, small river runs north.</p>
<p id="long">${LONG}</p>
<script>window.__keys = []; for (const t of ['keydown','keyup']) window.addEventListener(t, (e) => window.__keys.push(e.code), true);</script>
</body></html>`;

(async () => {
  const t = await launch({ tools: ['send-claude'], route: (url) => (url.hostname === 'notes.test' ? PAGE : null) });
  const { page } = t;
  // The test's own stand-in for the operating system: a claude:// link that Kit follows is written down, not opened.
  await t.context.addInitScript(() => {
    window.__opened = [];
    const follow = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (/^claude:/.test(this.href)) return void window.__opened.push(this.href);
      return follow.call(this);
    };
  });

  const select = (id, text) => page.evaluate(([id, text]) => {
    const node = document.getElementById(id).firstChild;
    const at = text ? node.data.indexOf(text) : 0;
    const r = document.createRange();
    r.setStart(node, at);
    r.setEnd(node, text ? at + text.length : node.data.length);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }, [id, text]);
  const opened = () => page.evaluate(() => window.__opened.slice());
  const send = async () => {
    await page.keyboard.press('Alt+Shift+KeyQ');
    await t.wait(150);
    const list = await opened();
    return list[list.length - 1] || '';
  };
  const text = (link) => decodeURIComponent(link.replace(/^[^?]*\?q=/, ''));
  const FROM = 'From: Rivers & streams — https://notes.test/rivers?id=3';
  const WITH = 'Help me understand this:\n\n"well-known, small river"\n\n' + FROM;

  await page.goto('https://notes.test/rivers?utm_source=x&id=3');
  await t.wait(150);
  await select('a', 'well-known, small river');
  const link = await send();
  t.check('with a selection: opening line, the quote, and the page title with its clean address',
    text(link) === WITH && !(await page.evaluate(() => window.__keys.includes('KeyQ'))), [text(link), await page.evaluate(() => window.__keys)]);

  // the web choice goes to a new tab instead
  await t.expand('send-claude');
  await t.choose(t.row('send-claude').locator('select'), 'web');
  await t.shot('send-claude-menu.png');
  await t.closeMenu();
  await page.goto('https://notes.test/rivers?utm_source=x&id=3');
  await t.wait(150);
  await select('a', 'well-known, small river');
  await page.keyboard.press('Alt+Shift+KeyQ');
  await t.wait(150);
  const tabs = t.events.filter((e) => e.type === 'tab').map((e) => e.url);
  t.check('desktop link is claude://claude.ai/new?q=…; the web choice opens claude.ai in a tab instead',
    link === 'claude://claude.ai/new?q=' + encodeURIComponent(WITH) && tabs.length === 1 && tabs[0] === 'https://claude.ai/new?q=' + encodeURIComponent(WITH) &&
    (await opened()).length === 0, { link, tabs });
  await t.expand('send-claude');
  await t.choose(t.row('send-claude').locator('select'), 'app');
  await t.closeMenu();

  // nothing selected: just the page
  await page.evaluate(() => getSelection().removeAllRanges());
  const bare = await send();
  t.check('with nothing selected: the opening line and the page only', text(bare) === 'Help me understand this:\n\n' + FROM, text(bare));

  // a long selection goes by the clipboard
  await select('long');
  const short = await send();
  const clip = t.events.filter((e) => e.type === 'clip').pop();
  t.check('long text: all of it on the clipboard, a short draft, and a message saying so',
    clip && clip.text === 'Help me understand this:\n\n"' + LONG + '"\n\n' + FROM && text(short).length < 200 && /clipboard/.test(text(short)) &&
    (await t.toasts()).some((x) => x === 'Text was long, so it is on your clipboard. Paste it into Claude.'), [clip && clip.text.length, text(short), await t.toasts()]);

  // switched off: the key does nothing and goes to the site
  await t.toggleTool('send-claude');
  await t.closeMenu();
  const before = (await opened()).length;
  await select('a', 'small river');
  await page.keyboard.press('Alt+Shift+KeyQ');
  await t.wait(150);
  t.check('switched off: nothing opens and the key is the site\'s',
    t.settings().tools['send-claude'].on === false && (await opened()).length === before && (await page.evaluate(() => window.__keys.includes('KeyQ'))), [await opened(), await page.evaluate(() => window.__keys)]);

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
