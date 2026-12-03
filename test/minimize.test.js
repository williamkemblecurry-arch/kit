// Kit 1.32.0: a minimize button (–) on every window and panel, which tucks it away as a widget in the top-left corner.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/minimize.test.js
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Min5'.repeat(10);
const J = JSON.stringify;
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body><h1>Shop</h1>
<input id="box" style="margin:300px 0 0 700px"><script>window.__esc = 0; addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__esc++; });</script></body></html>`;

// A stand-in for Symbol finder: a panel of its own in the page, registered with kit.panel, and a shortcut.
const SYMBOLS = [
  "const p = document.createElement('div'); p.id = 'sym'; p.style.cssText = 'position:fixed;left:320px;top:420px;width:220px;background:#fff;border:1px solid #888';",
  "const bar = document.createElement('div'); bar.id = 'symbar'; bar.textContent = 'Symbols';",
  "const x = document.createElement('button'); x.textContent = 'x'; bar.appendChild(x); p.appendChild(bar);",
  "p.appendChild(document.createTextNode('α β γ')); document.body.appendChild(p);",
  "window.__panel = kit.panel(p, 'Symbol finder', bar);",
  "kit.onKey('show', () => { window.__keyed = (window.__keyed || 0) + 1; });",
].join('\n');
const TOOLS = [{ id: 'tuhxnsnr', name: 'Symbol finder', summary: 'Finds symbols.', code: SYMBOLS, on: true, sites: ['*'], at: 1, keys: [{ id: 'show', label: 'Show the symbols', combo: { code: 'KeyO', alt: true, shift: true } }] }];

(async () => {
  let delay = 0;
  const t = await launch({
    tools: ['cite', 'palette'],
    GM: { 'kit:custom': J(TOOLS), 'kit:ai': J({ key: KEY }) },
    route: (url) => {
      if (url.hostname === 'api.anthropic.com') return { status: 200, delay, body: { id: 'm', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'Here you are.' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } } };
      return /\.test$/.test(url.hostname) ? PAGE : null;
    },
  });
  const { page, check } = t;
  const rect = (sel) =>
    page.evaluate((s) => {
      const el = window.__kitRoot.querySelector(s);
      if (!el || !el.getClientRects().length) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), b: Math.round(r.bottom) };
    }, sel);
  const widgets = () => page.evaluate(() => Array.from(window.__kitRoot.querySelectorAll('.mini')).map((w) => { const r = w.getBoundingClientRect(); return { name: w.querySelector('.mini-name').textContent, dot: !w.querySelector('.mini-dot').hidden, x: Math.round(r.x), y: Math.round(r.y), b: Math.round(r.bottom), buttons: w.querySelectorAll('button').length }; }));
  const restore = (name) => t.ui('.mini', { hasText: name }).locator('.mini-back').click();
  const drag = async (from, dx, dy) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
    await page.mouse.up();
    await t.wait(100);
  };

  await page.goto('http://shop.test/');
  await t.wait(200);

  /* 1. The menu, the chat (moved first) and the Citation maker panel: each – makes a widget; they stack top left; Restore brings each back where it was. */
  // (A shortcut pressed while the cursor is in one of Kit's boxes is text there, so the page is clicked in between.)
  await page.keyboard.press('Alt+Shift+KeyR');
  await page.mouse.click(500, 600);
  await page.keyboard.press('Alt+Shift+KeyM');
  await page.mouse.click(500, 600);
  await t.openMenu();
  await t.wait(250);
  const c0 = await rect('.asst-win');
  await drag({ x: c0.x + 120, y: c0.y + 14 }, -300, -120);
  const before = { menu: await rect('.menu'), chat: await rect('.asst-win'), cite: await rect('.cite-panel') };
  for (const sel of ['.menu', '.asst-win', '.cite-panel']) await t.ui(sel + ' .kit-minb').click();
  await t.wait(150);
  const gone = { menu: await rect('.menu'), chat: await rect('.asst-win'), cite: await rect('.cite-panel') };
  const w1 = await widgets();
  await t.shot('minimize-widgets.png');
  for (const n of ['Kit menu', 'Claude chat', 'Citation maker']) await restore(n);
  await t.wait(300); // panels rise into place for 0.18 seconds when they show again
  const back = { menu: await rect('.menu'), chat: await rect('.asst-win'), cite: await rect('.cite-panel') };
  check('the – button hides the menu, the moved chat and a tool panel; their widgets stack in the top-left corner (name and one Restore button); Restore brings each back at its place and size', !!before.cite && !gone.menu && !gone.chat && !gone.cite && J(w1.map((w) => w.name)) === J(['Kit menu', 'Claude chat', 'Citation maker']) && w1.every((w) => w.x === 12 && w.buttons === 1) && w1[0].y === 12 && w1[1].y >= w1[0].b && w1[2].y >= w1[1].b && J(back) === J(before) && (await widgets()).length === 0, { before, gone, w1, back });

  /* 2. A panel's own shortcut brings it back; while minimized its Esc goes to the site. The palette too. */
  await t.ui('.asst-win .kit-minb').click();
  await t.ui('.cite-panel .kit-minb').click();
  await page.locator('#box').click();
  const esc0 = await page.evaluate(() => window.__esc);
  await t.closeMenu();
  await page.keyboard.press('Escape');
  const esc1 = await page.evaluate(() => window.__esc);
  await page.keyboard.press('Alt+Shift+KeyR');
  await t.wait(100);
  const citeBack = !!(await rect('.cite-panel'));
  const chatStill = !(await rect('.asst-win')) && (await widgets()).some((w) => w.name === 'Claude chat');
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(100);
  const chatBack = !!(await rect('.asst-win'));
  await page.keyboard.press('Escape'); // closes the chat (the cursor is in its box)
  await page.keyboard.press('Alt+Shift+KeyP');
  await t.wait(100);
  await t.ui('.palette-box .kit-minb').click();
  const palGone = !(await rect('.palette-box')) && (await widgets()).some((w) => w.name === 'Command palette');
  await page.keyboard.press('Alt+Shift+KeyP');
  await t.wait(100);
  check('a minimized panel\'s shortcut restores it (Citation maker, the chat, the command palette); Esc goes to the site while the chat is minimized', esc1 === esc0 + 1 && citeBack && chatStill && chatBack && palGone && !!(await rect('.palette-box')) && (await widgets()).length === 0, { esc0, esc1, citeBack, chatStill, chatBack, palGone });
  await page.keyboard.press('Escape');

  /* 3. Replies keep arriving while the chat is minimized, and its widget shows a dot until it is opened. */
  delay = 700;
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(100);
  await page.keyboard.type('hello');
  await page.keyboard.press('Enter');
  await t.ui('.asst-win .kit-minb').click();
  const dot0 = (await widgets()).find((w) => w.name === 'Claude chat');
  await t.wait(1200);
  const dot1 = (await widgets()).find((w) => w.name === 'Claude chat');
  await restore('Claude chat');
  await t.wait(100);
  const said = await t.ui('.asst-list .asst-msg.claude').last().textContent();
  check('the chat keeps receiving while minimized: its widget gets a dot, and the reply is there when it is restored', !!dot0 && !dot0.dot && !!dot1 && dot1.dot && said.includes('Here you are.'), { dot0, dot1, said });

  /* 4. "Put Kit's windows back where they started" restores every minimized panel at its default place. */
  await t.openMenu();
  await t.wait(250);
  await t.ui('.menu .kit-minb').click();
  await t.ui('.asst-win .kit-minb').click();
  await page.evaluate(() => window.__menu.find((m) => m.name === 'Put Kit\'s windows back where they started').fn());
  await t.wait(200);
  const chatReset = await rect('.asst-win');
  check('the windows reset restores every minimized panel and puts it back at its default place', (await widgets()).length === 0 && !!(await rect('.menu')) && !!chatReset && chatReset.x !== before.chat.x && J(t.saved('kit:layout', {})) === '{}', { chatReset, before: before.chat });
  await t.closeMenu();
  await page.keyboard.press('Escape');

  /* 5. Your own tools: kit.panel(el, name, titleBar) puts a – in the title bar; the widget restores it, and so does the tool's shortcut. Made-up clicks do nothing. */
  const shown = () => page.evaluate(() => getComputedStyle(document.getElementById('sym')).display !== 'none');
  const where = await page.evaluate(() => { const b = document.querySelector('#symbar button[aria-label=Minimize]'); return b && b.textContent === '–' && b.nextElementSibling && b.nextElementSibling.textContent === 'x'; });
  await page.evaluate(() => document.querySelector('#symbar button[aria-label=Minimize]').click()); // made up: ignored
  const fake = await shown();
  await page.locator('#symbar button[aria-label=Minimize]').first().click();
  await t.wait(150);
  const hid = !(await shown()) && (await widgets()).some((w) => w.name === 'Symbol finder') && (await page.evaluate(() => window.__panel.minimized));
  await restore('Symbol finder');
  await t.wait(150);
  const back1 = (await shown()) && (await widgets()).length === 0;
  await page.locator('#symbar button[aria-label=Minimize]').first().click();
  await t.wait(150);
  await page.keyboard.press('Alt+Shift+KeyO');
  await t.wait(150);
  const back2 = (await shown()) && (await widgets()).length === 0 && !(await page.evaluate(() => window.__keyed));
  check('kit.panel: the – sits before the panel\'s close button, minimizes it to a widget, and Restore or the tool\'s shortcut brings it back; a made-up click does nothing', where && fake && hid && back1 && back2, { where, fake, hid, back1, back2 });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
