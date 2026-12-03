// Page zoom.   Run:  NODE_PATH=/opt/node22/lib/node_modules node test/zoom.test.js
const { launch } = require('./harness');

// A page like a web app: a frame as tall as the window (100vh), a button inside it, and a box to type in.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>App</title>
<style>body{margin:0;background:#fff;font:16px sans-serif} .app{height:100vh;background:#cde;display:flex;flex-direction:column} .main{flex:1} footer{height:40px;background:#345}</style></head><body>
<div class="app"><div class="main"><h1>Hello</h1><button id="go" style="width:200px;height:40px" onclick="window.__hits=(window.__hits||0)+1">Go</button><input id="box"></div><footer></footer></div>
<script>window.__keys = []; for (const t of ['keydown','keyup']) window.addEventListener(t, (e) => window.__keys.push(e.code), true);</script>
</body></html>`;

(async () => {
  const t = await launch({ tools: ['zoom'], route: (url) => (/\.test$/.test(url.hostname) ? PAGE : null) });
  const { page } = t;
  const zoom = () => page.evaluate(() => getComputedStyle(document.body).zoom);
  const barText = () => t.ui('.zoom-pct').textContent();
  const barBox = () => page.evaluate(() => { const r = window.__kitRoot.querySelector('.zoom-bar').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.left + r.width / 2), Math.round(r.top)]; });

  await page.goto('http://app.test/');
  await t.wait(200);
  const box0 = await barBox();
  t.check('the bar shows at the top centre at 100%, with the page at its normal size', (await barText()) === '100%' && (await zoom()) === '1' && Math.abs(box0[2] - 640) <= 2 && box0[3] <= 12, { box0, z: await zoom() });

  // 1. The + button makes the page bigger, the bar itself keeps its size, and the size is saved for this site.
  await t.ui('.zoom-up').click();
  await t.ui('.zoom-up').click();
  await t.wait(100);
  const box1 = await barBox();
  t.check('+ twice: 125%, page body zoomed, bar and saved value follow, the bar keeps its size', (await barText()) === '125%' && (await zoom()) === '1.25' && box1[0] === box0[0] && box1[1] === box0[1] && JSON.stringify(t.data('zoom')) === JSON.stringify({ sites: { 'app.test': 125 } }), { box1, z: await zoom(), d: t.data('zoom') });

  // 2. The shortcuts, kept from the site; clicking the percentage goes back to 100%.
  await page.click('#box');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Alt+Shift+Minus');
  await t.wait(100);
  const after = await barText();
  await t.ui('.zoom-pct').click();
  await t.wait(80);
  t.check('shortcut smaller three times from 125% gives 90%; the keys never reach the site; the percentage puts it back to 100% and forgets the site', after === '90%' && (await barText()) === '100%' && (await zoom()) === '1' && JSON.stringify(t.data('zoom')) === JSON.stringify({ sites: {} }) && !(await page.evaluate(() => window.__keys.includes('Minus'))), { after, keys: await page.evaluate(() => window.__keys) });

  // 3. Made smaller, the window-tall frame still reaches the bottom of the window, and clicks land.
  for (let i = 0; i < 5; i++) await page.keyboard.press('Alt+Shift+Minus');
  await t.wait(300);
  const shell = await page.evaluate(() => { const r = document.querySelector('.app').getBoundingClientRect(); return { bottom: Math.round(r.bottom), h: innerHeight, sh: document.documentElement.scrollHeight }; });
  await page.click('#go');
  t.check('at 50% the 100vh frame is stretched to the window (no empty band), the page does not scroll, and a click on its button lands', (await barText()) === '50%' && Math.abs(shell.bottom - shell.h) <= 2 && shell.sh <= shell.h && (await page.evaluate(() => window.__hits)) === 1, shell);
  await page.keyboard.press('Alt+Shift+Digit0');
  for (let i = 0; i < 2; i++) await page.keyboard.press('Alt+Shift+Equal');
  await t.wait(300);
  const big = await page.evaluate(() => { const r = document.querySelector('.app').getBoundingClientRect(); return { bottom: Math.round(r.bottom), h: innerHeight, sh: document.documentElement.scrollHeight }; });
  t.check('at 125% the same frame still ends at the bottom of the window instead of past it', (await barText()) === '125%' && Math.abs(big.bottom - big.h) <= 2 && big.sh <= big.h + 1, big);
  await t.shot('zoom-bar.png');

  // 4. Remembered per site: a reload brings 125% back; another site is at 100%. Minimized, the keys still zoom.
  await page.reload();
  await t.wait(250);
  t.check('after a reload the site opens at 125% again', (await zoom()) === '1.25' && (await barText()) === '125%', await zoom());
  await t.ui('.zoom-bar .kit-minb').click();
  await t.wait(60);
  await page.keyboard.press('Alt+Shift+Minus');
  await t.wait(100);
  t.check('minimized to a widget, the shortcut still changes the size (and says it), and the bar stays tucked away', (await zoom()) === '1.1' && (await t.ui('.mini', { hasText: 'Page zoom' }).count()) === 1 && (await t.toasts()).some((x) => /Page size: 110%/.test(x)), await t.toasts());
  await t.expand('zoom');
  t.check('its part of the menu shows the size for this site', /Size on app\.test: 110%/.test(await t.row('zoom').locator('.zoom-panel').textContent()), await t.row('zoom').locator('.zoom-panel').textContent());
  const menuW = await page.evaluate(() => window.__kitRoot.querySelector('.menu').getBoundingClientRect().width);
  await t.closeMenu();
  await page.goto('http://other.test/');
  await t.wait(200);
  t.check('another site opens at its normal size', (await zoom()) === '1' && (await barText()) === '100%', await zoom());

  // 5. Switched off: nothing left on the page.
  await page.goto('http://app.test/');
  await t.wait(300);
  await t.openMenu();
  const menuW2 = await page.evaluate(() => window.__kitRoot.querySelector('.menu').getBoundingClientRect().width);
  await t.toggleTool('zoom');
  await t.wait(100);
  const left = await page.evaluate(() => ({ z: getComputedStyle(document.body).zoom, marks: document.querySelectorAll('[data-kit-zoom-fit]').length, bar: window.__kitRoot.querySelectorAll('.zoom-bar').length }));
  t.check('the menu is the same width at 110% as at 100%', Math.abs(menuW - menuW2) < 1, { menuW, menuW2 });
  t.check('switched off: the page is back at 100%, no marks and no bar left', left.z === '1' && left.marks === 0 && left.bar === 0, left);
  await t.done();
})();
