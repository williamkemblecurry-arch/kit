// Kit zoom (1.41.0): one size for all of Kit, never the website's. Since 1.44.0 only what is inside each window
// changes size: the windows keep their width, height and place, and title bars stay at their normal size.
// Run:  NODE_PATH=/opt/node22/lib/node_modules node test/zoom.test.js
const { launch } = require('./harness');

const J = JSON.stringify;
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>App</title>
<style>body{margin:0;font:16px sans-serif}</style></head><body><h1>Hello</h1><input id="box">
<script>window.__keys = []; for (const t of ['keydown','keyup']) window.addEventListener(t, (e) => window.__keys.push(e.code), true);</script>
</body></html>`;
// A stand-in for one of the person's own tools with a panel (as in minimize.test.js).
const SYMBOLS = [
  "const p = document.createElement('div'); p.id = 'sym'; p.style.cssText = 'position:fixed;left:320px;top:420px;width:220px;background:#fff;border:1px solid #888';",
  "const bar = document.createElement('div'); bar.id = 'symbar'; bar.textContent = 'Symbols';",
  "const x = document.createElement('button'); x.textContent = 'x'; bar.appendChild(x); p.appendChild(bar);",
  "const body = document.createElement('div'); body.textContent = 'α β γ'; p.appendChild(body); document.body.appendChild(p);",
  "kit.panel(p, 'Symbol finder', bar);",
].join('\n');
const TOOLS = [{ id: 'tuhxnsnr', name: 'Symbol finder', summary: 'Finds symbols.', code: SYMBOLS, on: true, sites: ['*'], at: 1 }];

(async () => {
  const t = await launch({ tools: ['zoom'], GM: { 'kit:custom': J(TOOLS) }, route: (url) => (/\.test$/.test(url.hostname) ? PAGE : null) });
  const { page } = t;
  // z: the zoom of what is inside the menu (its list); mz: of the menu itself; hz/hh: its title bar's zoom and height.
  const menu = () => page.evaluate(() => { const m = window.__kitRoot.querySelector('.menu'); const r = m.getBoundingClientRect(); const hd = m.querySelector('.mh'); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom), z: getComputedStyle(m.querySelector('.mb')).zoom, mz: getComputedStyle(m).zoom, hz: hd.currentCSSZoom, hh: Math.round(hd.getBoundingClientRect().height), row: Math.round(m.querySelector('.mb .tool').getBoundingClientRect().height), vw: innerWidth, vh: innerHeight }; });
  const pctText = () => t.ui('.menu .mh .kz-pct').textContent();
  const sym = () => page.evaluate(() => { const p = document.getElementById('sym'); return { z: p.style.zoom, w: Math.round(p.getBoundingClientRect().width), kids: Array.from(p.children).map((c) => c.style.zoom).join(','), pct: document.querySelector('#symbar span button:nth-child(2)').textContent }; });

  await page.goto('http://app.test/');
  await t.wait(250);
  await t.openMenu();
  await t.wait(250); // (the menu slides in as it opens)
  const m0 = await menu();
  const s0 = await sym();

  // 1. The title bar's + makes what is inside Kit's windows bigger (the menu's, the person's own panels'), saved
  //    once; the windows keep their place and width, the title bars their size, and the page is untouched.
  await t.ui('.menu .mh .kz-up').click();
  await t.ui('.menu .mh .kz-up').click();
  await t.wait(120);
  const m1 = await menu();
  await page.evaluate(() => { const d = document.createElement('div'); d.textContent = 'later'; document.getElementById('sym').appendChild(d); }); // added by the tool later
  await t.wait(50);
  const s1 = await sym();
  const pageZ = await page.evaluate(() => getComputedStyle(document.body).zoom);
  t.check('+ twice in the menu\'s title bar: 125% inside the menu and the own tool\'s panel, both windows the same size and place, title bars unchanged, saved once, the page untouched', (await pctText()) === '125%' && m1.z === '1.25' && m1.mz === '1' && m1.x === m0.x && m1.y === m0.y && m1.w === m0.w && m1.h === m0.h && m1.hz === 1 && m1.hh === m0.hh && Math.abs(m1.row - m0.row * 1.25) <= 2 && s1.z === '' && s1.w === s0.w && s1.kids === ',1.25,1.25' && s1.pct === '125%' && pageZ === '1' && J(t.data('zoom')) === J({ pct: 125 }), { m0, m1, s0, s1, pageZ, d: t.data('zoom') });

  // 2. The shortcuts act on Kit's size and never reach the site; the percentage puts it back to 100%.
  await page.click('#box');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Alt+Shift+Minus');
  await t.wait(100);
  const after = await pctText();
  const toast = (await t.toasts()).some((x) => /Kit size: 90%/.test(x));
  await t.ui('.menu .mh .kz-pct').click();
  await t.wait(80);
  const m2 = await menu();
  t.check('smaller three times from 125% gives 90% (and says so), the keys never reach the site, the percentage gives 100%', after === '90%' && toast && (await pctText()) === '100%' && m2.w === m0.w && !(await page.evaluate(() => window.__keys.includes('Minus'))), { after, toast, m2 });

  // 3. Zoomed windows move and resize exactly with the mouse, keep their place, and stay on screen.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Alt+Shift+Equal');
  await t.wait(100);
  const a = await menu();
  const head = await t.ui('.menu .mh .brand').boundingBox();
  await page.mouse.move(head.x + 10, head.y + 10);
  await page.mouse.down();
  await page.mouse.move(head.x - 90, head.y + 40, { steps: 5 });
  await page.mouse.move(head.x - 190, head.y + 70, { steps: 5 });
  await page.mouse.up();
  await t.wait(80);
  const b = await menu();
  const edge = await t.ui('.menu > .kit-rz.w').boundingBox();
  await page.mouse.move(edge.x + edge.width / 2, edge.y + 40);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2 - 80, edge.y + 40, { steps: 6 });
  await page.mouse.up();
  await t.wait(80);
  const c = await menu();
  await page.reload();
  await t.wait(250);
  await t.openMenu();
  await t.wait(250); // (the menu slides in as it opens)
  const d = await menu();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Alt+Shift+Equal');
  await t.wait(150);
  const e = await menu();
  t.check('at 150% a drag moves the menu exactly with the mouse, the left edge widens it by the 80 pixels dragged, a reload keeps its place and size, and at 200% it keeps them and stays on screen', a.z === '1.5' && a.w === m0.w && Math.abs(b.x - (a.x - 200)) <= 2 && Math.abs(b.y - (a.y + 60)) <= 2 && Math.abs(c.x - (b.x - 80)) <= 2 && Math.abs(c.w - (b.w + 80)) <= 2 && Math.abs(d.x - c.x) <= 2 && Math.abs(d.y - c.y) <= 2 && d.z === '1.5' && e.z === '2' && e.x === d.x && e.w === d.w && e.h === d.h && e.hh === m0.hh && e.x >= 0 && e.r <= e.vw && e.b <= e.vh, { a, b, c, d, e });

  // 4. Minimized and back at 200%; another site opens at the same size.
  await t.ui('.menu .mh .kit-minb').click();
  await t.wait(80);
  const gone = await t.ui('.mini', { hasText: 'Kit menu' }).count();
  await t.ui('.mini .mini-back').click();
  await t.wait(120);
  const f = await menu();
  await t.closeMenu();
  await page.goto('http://other.test/');
  await t.wait(250);
  await t.openMenu();
  t.check('minimized at 200% the menu comes back where it was; another site opens Kit at 200% too', gone === 1 && Math.abs(f.x - e.x) <= 2 && Math.abs(f.w - e.w) <= 2 && (await menu()).z === '2' && (await menu()).w === f.w && (await pctText()) === '200%', { gone, e, f });

  // 5. Switched off: Kit at its normal size, no − 100% + left, the own tool's panel back to normal.
  await t.toggleTool('zoom');
  await t.wait(150);
  const off = await page.evaluate(() => ({ z: getComputedStyle(window.__kitRoot.querySelector('.menu .mb')).zoom, shown: Array.from(window.__kitRoot.querySelectorAll('.kit-zoom')).filter((g) => g.getClientRects().length).length, sym: Array.from(document.getElementById('sym').children).map((c) => c.style.zoom).join(','), symBtns: getComputedStyle(document.querySelector('#symbar span')).display }));
  t.check('switched off: inside the menu is at 100%, no zoom buttons show, and inside the own tool\'s panel is back at its normal size without them', off.z === '1' && off.shown === 0 && off.sym === ',' && off.symBtns === 'none', off);
  await t.done();
})();
