// Kit 1.39.0: Save page as PDF.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/save-pdf.test.js
// The page stands in for the browser's print box: its window.print() writes down what the page looked like at that
// moment (the box itself cannot be driven in a test), and the check after it looks at what was put back.
const { launch } = require('./harness');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Report: Q4/Plans</title>
<style>html,body{height:100%;margin:0;overflow:hidden;font:16px sans-serif} .app{height:100vh;display:flex;flex-direction:column}
.top{position:sticky;top:0;height:40px;background:#345;color:#fff} .scroll{flex:1;overflow:auto;background:#eef} .long{height:3000px}
#cookie{position:fixed;left:0;right:0;bottom:0;height:50px;background:#fc0}</style></head><body>
<div class="app"><div class="top" id="sticky">Header</div><div class="scroll" id="box"><img id="lazy" width="20" height="20" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/pic.png"><div class="long">Long text</div></div></div>
<div id="cookie">We use cookies <button>OK</button></div>
<script>
window.__keys = []; window.addEventListener('keydown', (e) => window.__keys.push(e.code), true);
window.__prints = [];
window.print = () => {
  const box = document.getElementById('box'), img = document.getElementById('lazy');
  const css = Array.from(document.querySelectorAll('style[data-kit]')).map((s) => s.textContent).join('\\n');
  window.__prints.push({ title: document.title, boxH: box.clientHeight, boxFull: box.scrollHeight, cookie: getComputedStyle(document.getElementById('cookie')).display,
    sticky: getComputedStyle(document.getElementById('sticky')).position, src: img.getAttribute('src'), loaded: img.complete && img.naturalWidth > 0,
    hideKit: /kit-ui\\{display:none/.test(css), colors: /print-color-adjust:exact/.test(css) });
};
</script></body></html>`;

(async () => {
  const t = await launch({
    tools: ['save-pdf'],
    route: (url) => (url.pathname === '/pic.png' ? { body: PNG, contentType: 'image/png' } : /\.test$/.test(url.hostname) ? PAGE : null),
  });
  const { page, check } = t;
  const today = await page.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
  const prints = () => page.evaluate(() => window.__prints);
  const now = () => page.evaluate(() => ({ title: document.title, boxH: document.getElementById('box').clientHeight, boxStyle: document.getElementById('box').getAttribute('style'), cookie: getComputedStyle(document.getElementById('cookie')).display, css: Array.from(document.querySelectorAll('style[data-kit]')).map((s) => s.textContent).join('') }));

  await page.goto('http://docs.test/report?id=7');
  await t.wait(200);
  const before = await now();

  // 1. The shortcut: the page is made ready, then the print box opens with the file name as the page's title.
  await page.keyboard.press('Alt+Shift+KeyF');
  await page.waitForFunction(() => window.__prints.length === 1, null, { timeout: 8000 });
  const p = (await prints())[0];
  check(
    'the shortcut opens the print box once, named "Page title - date", with the scrolling box stretched, the cookie bar left out, the sticky bar in place, the waiting picture loaded, colours kept and Kit hidden',
    p.title === 'Report Q4 Plans - ' + today && p.boxH >= p.boxFull && p.boxFull > 3000 && p.cookie === 'none' && p.sticky === 'static' && p.src === '/pic.png' && p.loaded && p.colors && p.hideKit &&
      !(await page.evaluate(() => window.__keys.includes('KeyF'))),
    { p, before }
  );

  // 2. Afterwards everything is put back (here the browser's own "afterprint" is missing, so Kit's fallback does it).
  await t.wait(1400);
  const after = await now();
  check('afterwards the title, the box, the cookie bar and the styles are as they were', after.title === before.title && after.boxH === before.boxH && after.boxStyle === before.boxStyle && after.cookie === 'block' && !/print-color-adjust/.test(after.css), { before, after });

  // 3. The list of saved pages, in the menu under Downloads, with a link; "Clear the list" empties it.
  const saved = t.data('save-pdf');
  const row = await t.expand('save-pdf');
  const item = row.locator('.save-pdf-item');
  check(
    'the saved page is listed (title, time, address) with a link to open it',
    Array.isArray(saved) && saved.length === 1 && saved[0].title === 'Report: Q4/Plans' && saved[0].url === 'http://docs.test/report?id=7' && (await item.count()) === 1 &&
      (await item.locator('a').getAttribute('href')) === 'http://docs.test/report?id=7' && (await row.locator('.save-pdf-head').textContent()) === 'Downloads',
    saved
  );
  await t.shot('save-pdf-menu.png');
  await row.locator('button', { hasText: 'Clear the list' }).click();
  await t.wait(100);
  check('Clear the list empties it', JSON.stringify(t.data('save-pdf')) === '[]' && (await t.row('save-pdf').locator('.save-pdf-item').count()) === 0 && /No saved pages yet/.test(await t.row('save-pdf').textContent()), t.data('save-pdf'));

  // 4. Both options off: floating bars stay, colours are left to the browser. The menu's button does the same job.
  const st = t.settings();
  st.tools['save-pdf'] = Object.assign(st.tools['save-pdf'] || {}, { opts: { floating: false, colors: false } });
  t.GM['kit:settings'] = JSON.stringify(st);
  await page.reload();
  await t.wait(200);
  const row2 = await t.expand('save-pdf');
  await row2.locator('button', { hasText: 'Save this page as PDF' }).click();
  await page.waitForFunction(() => window.__prints.length === 1, null, { timeout: 8000 });
  const q = (await prints())[0];
  check('with both options off the cookie bar stays and no colour rule is added; the box is still stretched', q.cookie === 'block' && !q.colors && q.hideKit && q.boxH >= q.boxFull, q);

  await t.wait(1300);
  await t.done();
})();
