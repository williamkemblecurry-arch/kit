// Kit 1.3.0: windows you can move, resize and put back.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/windows.test.js
// A short test, by the user's wish: the main paths only. Pages are the Hide and edit test pages (test/vanish-helpers.js).
const { launch } = require('./harness');
const { route, helpers } = require('./vanish-helpers');

const J = JSON.stringify;

(async () => {
  const t = await launch({ tools: ['vanish'], route });
  const { page } = t;
  const x = helpers(t);
  const rect = (sel) =>
    t.kit.root((root, s) => {
      const r = root.querySelector(s).getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) };
    }, sel);
  const layout = () => t.saved('kit:layout', {});
  // A real press, a few real moves, a real release.
  const drag = async (from, dx, dy) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
    await page.mouse.up();
    await t.wait(100);
  };
  // Is a saved place the same as what is on screen (1280 x 800)?
  const matches = (p, r) => !!p && (p.ax === 'left' ? p.x === r.x : p.x === 1280 - r.r) && (p.ay === 'top' ? p.y === r.y : p.y === 800 - r.b);

  /* 1. Drag the menu by its title bar: it moves, and stays there after a reload and on another site. */
  await page.goto('http://shop.test/');
  await t.openMenu();
  await t.wait(250); // windows rise into place for 0.18 seconds when they open
  const m0 = await rect('.menu');
  await drag({ x: m0.x + 70, y: m0.y + 20 }, -700, 150);
  const m1 = await rect('.menu');
  const saved1 = layout().menu;
  await page.reload();
  await t.openMenu();
  await t.wait(250);
  const m2 = await rect('.menu');
  await page.goto('http://feed.test/');
  await t.openMenu();
  await t.wait(250);
  const m3 = await rect('.menu');
  t.check('dragging the menu by its title moves it; the place is saved from its nearest corner and kept after a reload and on another site', m0.x === 1280 - 16 - 420 && m0.y === 16 && m1.x === m0.x - 700 && m1.y === m0.y + 150 && matches(saved1, m1) && saved1.w === null && m2.x === m1.x && m2.y === m1.y && m3.x === m1.x && m3.y === m1.y, { m0, m1, saved1, m2, m3 });

  /* 2. Resize the chat from its top-left corner: wider and taller, its bottom-right corner stays put. */
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(150);
  const c0 = await rect('.asst-win');
  await drag({ x: c0.x + 6, y: c0.y + 6 }, -150, -100);
  const c1 = await rect('.asst-win');
  const chat = layout().chat;
  t.check('the chat (at its usual place, since the menu was moved away) is resized from a corner; the size is saved', c0.r === 1280 - 16 && c1.w === c0.w + 150 && c1.h === c0.h + 100 && c1.r === c0.r && c1.b === c0.b && !!chat && chat.ax === 'right' && chat.ay === 'bottom' && chat.w === c1.w && chat.h === c1.h && matches(chat, c1), { c0, c1, chat });

  // The picture: the menu moved and made bigger, the chat made bigger.
  const mm = await rect('.menu');
  await drag({ x: mm.r - 5, y: mm.b - 5 }, 60, 120);
  await page.mouse.move(640, 300);
  await t.shot('windows-moved.png');

  /* 6. Made-up pointer events from the page move, resize and put back nothing. */
  const before = { menu: await rect('.menu'), chat: await rect('.asst-win'), saved: J(layout()) };
  await page.evaluate(() => {
    const root = window.__kitRoot; // the page is given the way in, to play the worst case
    const host = document.querySelector('kit-ui');
    const fake = (el, type, x, y) => {
      const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, isPrimary: true, detail: 2 };
      el.dispatchEvent(/^pointer/.test(type) ? new PointerEvent(type, init) : new MouseEvent(type, init));
    };
    for (const el of [root.querySelector('.mh'), root.querySelector('.asst-win .kit-rz.nw'), root.querySelector('.menu .kit-rz.se'), host, document.body]) {
      const r = el.getBoundingClientRect();
      for (const step of [[0, 0, 'pointerdown'], [0, 0, 'mousedown'], [200, 150, 'pointermove'], [200, 150, 'mousemove'], [200, 150, 'pointerup'], [200, 150, 'mouseup'], [0, 0, 'dblclick']]) fake(el, step[2], r.x + 8 + step[0], r.y + 8 + step[1]);
    }
  });
  await t.wait(150);
  const after = { menu: await rect('.menu'), chat: await rect('.asst-win'), saved: J(layout()) };
  t.check('made-up pointer events (even sent straight at the title bar and the edges) move, resize and put back nothing', J(after) === J(before) && !!layout().menu, { before, after });

  /* 5. A small browser window: the enlarged chat is shown whole, and what is saved does not change. */
  await page.setViewportSize({ width: 500, height: 400 });
  await t.wait(200);
  const s1 = await rect('.asst-win');
  const savedSmall = layout().chat;
  await page.setViewportSize({ width: 1280, height: 800 });
  await t.wait(200);
  const s2 = await rect('.asst-win');
  t.check('in a smaller browser window the moved, enlarged chat is moved in and shrunk to fit; with room again it has its saved size', s1.x >= 0 && s1.y >= 0 && s1.r <= 500 && s1.b <= 400 && s1.w < chat.w && J(savedSmall) === J(chat) && s2.w === chat.w && s2.h === chat.h && matches(chat, s2), { s1, s2, chat, savedSmall });
  await page.keyboard.press('Escape'); // closes the chat (the cursor is in its box)
  await t.wait(80);
  await t.closeMenu();

  /* 3. The Hide and edit bar: dragged by its title, then T puts it bottom centre and top centre, and saves that. */
  await x.pickKey();
  await t.wait(120);
  const b0 = await rect('.vanish-dock');
  const brand = await rect('.vanish-brand');
  await drag({ x: brand.x + 20, y: brand.y + brand.h / 2 }, -200, -560);
  const b1 = await rect('.vanish-dock');
  const bar1 = layout().vanish;
  await page.mouse.move(640, 400);
  await page.keyboard.press('KeyT');
  await t.wait(120);
  const b2 = await rect('.vanish-dock');
  const bar2 = layout().vanish;
  await page.keyboard.press('KeyT');
  await t.wait(120);
  const b3 = await rect('.vanish-dock');
  const top3 = await page.evaluate(() => window.__kitRoot.querySelector('.vanish-dock').classList.contains('top'));
  t.check('the bar moves by its title; T then puts it bottom centre and top centre again, saved', (await x.barShown()) && b0.b === 800 - 16 && b1.x === b0.x - 200 && b1.y === b0.y - 560 && matches(bar1, b1) && b2.b === 800 - 16 && Math.abs(b2.x - (1280 - b2.r)) <= 1 && J(bar2) === J({ ax: 'center', ay: 'bottom', x: 0, y: 16, w: null, h: null }) && b3.y === 16 && top3 && layout().vanish.ay === 'top', { b0, b1, bar1, b2, bar2, b3, top3 });
  await page.keyboard.press('Escape');
  await t.wait(80);

  /* 4. Double-click the menu's title: the menu goes back. The toolbar entry puts the rest back. */
  await t.openMenu();
  await t.wait(250);
  const d0 = await rect('.menu');
  await page.mouse.dblclick(d0.x + 70, d0.y + 20);
  await t.wait(120);
  const d1 = await rect('.menu');
  const afterDbl = layout();
  await page.evaluate(() => window.__menu.find((m) => m.name === 'Put Kit\'s windows back where they started').fn());
  await t.wait(120);
  t.check('double-clicking the menu\'s title puts it back (only it); the toolbar entry puts every window back', d0.x !== 1280 - 16 - 420 && d1.x === 1280 - 16 - 420 && d1.y === 16 && !afterDbl.menu && !!afterDbl.chat && !!afterDbl.vanish && J(layout()) === '{}', { d0, d1, afterDbl, now: layout() });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
