// Reference test: copy this pattern for other tools.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/clean-links.test.js
const { launch } = require('./harness');

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body>
<h1>Links</h1>
<p><a id="tracked" href="/item?id=42&utm_source=news&utm_medium=email&fbclid=abc123">Tracked link</a></p>
<p><a id="redirect" href="http://www.google.com/url?q=http%3A%2F%2Fshop.test%2Flanded%3Fa%3D1%26utm_campaign%3Dx&sa=D">Redirect link</a></p>
<p><a id="plain" href="/plain?page=2">Plain link</a></p>
<input id="box">
<script>window.__keys = []; for (const t of ['keydown','keyup']) window.addEventListener(t, (e) => window.__keys.push(e.code), true);</script>
</body></html>`;

(async () => {
  const seen = [];
  const t = await launch({
    tools: ['clean-links'],
    route: (url) => {
      if (url.hostname === 'shop.test') {
        seen.push(url.pathname + url.search);
        return PAGE;
      }
      return null;
    },
  });
  const { page } = t;

  await page.goto('http://shop.test/?utm_source=ad&keep=1&gclid=zzz');
  await t.wait(150);
  t.check('address bar is tidied after load, real parameters kept', page.url() === 'http://shop.test/?keep=1', page.url());

  await page.click('#tracked');
  await page.waitForURL('**/item**');
  t.check('a clicked link loses its tracking tags', page.url() === 'http://shop.test/item?id=42', page.url());
  t.check('the tidy address is what was requested', seen[seen.length - 1] === '/item?id=42', seen);

  await page.goto('http://shop.test/');
  await page.click('#redirect');
  await page.waitForURL('**/landed**');
  t.check('a redirect link goes straight to the real page, tidied', page.url() === 'http://shop.test/landed?a=1', page.url());

  await page.goto('http://shop.test/');
  await page.click('#plain');
  await page.waitForURL('**/plain**');
  t.check('an ordinary link is left alone', page.url() === 'http://shop.test/plain?page=2', page.url());

  // shortcut: copy a clean link
  await page.goto('http://shop.test/item?id=7&utm_source=x');
  await t.wait(150);
  await page.keyboard.press('Alt+Shift+KeyL');
  await t.wait(150);
  const clip = t.events.filter((e) => e.type === 'clip').pop();
  t.check('shortcut copies a clean link', !!clip && clip.text === 'http://shop.test/item?id=7', clip);
  t.check('and says so', (await t.toasts()).some((x) => /Copied a clean link/.test(x)), await t.toasts());
  t.check('the shortcut never reached the site', (await page.evaluate(() => window.__keys.filter((k) => k === 'KeyL').length)) === 0, await page.evaluate(() => window.__keys));

  // menu: the tool is listed, options show, switching it off stops it
  await t.expand('clean-links');
  t.check('menu lists the tool with its shortcut and three options (plus the Name row of its Settings, since 1.25.0, and Pin to top and its count, since 1.43.0)', (await t.row('clean-links').locator('.keychip').count()) === 1 && (await t.row('clean-links').locator('.tbody .line').count()) === 8, await t.row('clean-links').locator('.tbody .line').count());
  await t.shot('clean-links-menu.png');
  await t.toggleTool('clean-links');
  t.check('switching it off is saved', t.settings().tools['clean-links'].on === false, t.settings());
  await t.closeMenu();
  await page.goto('http://shop.test/?utm_source=ad');
  await t.wait(150);
  t.check('when off, the address bar is left alone', page.url() === 'http://shop.test/?utm_source=ad', page.url());
  await page.click('#tracked');
  await page.waitForURL('**/item**');
  t.check('when off, links are left alone', /utm_source=news/.test(page.url()), page.url());

  // core: rebinding a shortcut, per-site switch, pause
  await t.toggleTool('clean-links');
  const row = await t.expand('clean-links');
  await row.locator('.keychip').click();
  await page.keyboard.press('Alt+Shift+KeyJ');
  await t.wait(100);
  t.check('a shortcut can be changed by pressing new keys', t.settings().tools['clean-links'].keys.copy.code === 'KeyJ' && (await t.row('clean-links').locator('.keychip').textContent()) === 'Alt+Shift+J', t.settings().tools['clean-links']);
  await t.closeMenu();
  const before = t.events.filter((e) => e.type === 'clip').length;
  await page.keyboard.press('Alt+Shift+KeyL');
  await t.wait(80);
  await page.keyboard.press('Alt+Shift+KeyJ');
  await t.wait(120);
  t.check('old keys stop working, new keys work', t.events.filter((e) => e.type === 'clip').length === before + 1);

  await page.focus('#box');
  await page.keyboard.type('link');
  t.check('typing in a page field is untouched', (await page.inputValue('#box')) === 'link');

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
