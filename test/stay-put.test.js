// Stay put.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/stay-put.test.js
// The synthetic chat page scrolls in two places, the way chat sites do: the whole window (a long log) and a box with
// its own scroll bar (the message list, as on claude.ai). 300ms after it opens it scrolls both to the bottom by
// itself; window.say(n) appends n paragraphs to both and scrolls both to the new bottom, as an answer being written
// does. The real claude.ai is not reachable from the build machine: it is played here by serving this page there.
const { launch } = require('./harness');

const CHAT = `<!doctype html><html><head><meta charset="utf-8"><title>Chat</title>
<style>body{font:16px/1.5 sans-serif;margin:20px} #list{position:fixed;top:20px;left:20px;height:300px;width:420px;overflow:auto;border:1px solid #999;background:#fff} #log{margin-left:460px}
#list p,#log p{margin:0 0 8px}</style></head>
<body><div id="list"></div><div id="log"></div>
<script>
const list = document.getElementById('list'), log = document.getElementById('log');
let n = 0;
const add = (k) => { for (let i = 0; i < k; i++) { n++;
  for (const into of [list, log]) { const p = document.createElement('p'); p.textContent = 'Line ' + n + ' of the answer, still being written.'; into.append(p); } } };
window.bottom = () => { list.scrollTop = list.scrollHeight; window.scrollTo(0, document.documentElement.scrollHeight); };
window.say = (k) => { add(k || 4); window.bottom(); };
add(120);
setTimeout(window.bottom, 300);
</script></body></html>`;
// Shorter than the window, but wider: it can only scroll sideways, and does so itself.
const SHORT = `<!doctype html><html><head><meta charset="utf-8"><title>Short</title></head>
<body style="margin:0"><div style="width:3000px;height:200px;background:linear-gradient(90deg,#fff,#cde)">A short, wide page</div>
<script>setTimeout(() => window.scrollTo(100, 0), 300);</script></body></html>`;

(async () => {
  const route = (url) => (url.hostname === 'short.test' ? SHORT : url.hostname === 'claude.ai' || url.hostname === 'chat.test' ? CHAT : null);
  const t = await launch({ tools: ['stay-put'], route, world: 'isolated' });
  const { page } = t;
  const k = t.kit;
  const sites = () => (t.data('stay-put') || {}).sites;
  const where = () =>
    page.evaluate(() => {
      const l = document.getElementById('list');
      return { win: Math.round(window.scrollY), box: Math.round(l.scrollTop), winEnd: document.documentElement.scrollHeight - innerHeight, boxEnd: l.scrollHeight - l.clientHeight };
    });
  const atEnd = (w) => Math.abs(w.win - w.winEnd) < 3 && Math.abs(w.box - w.boxEnd) < 3;
  const same = (a, b) => Math.abs(a.win - b.win) < 3 && Math.abs(a.box - b.box) < 3;
  const say = async (n) => {
    await page.evaluate((x) => window.say(x), n || 4);
    await t.wait(150);
  };
  const toast = async (start) => (await t.toasts()).find((x) => x.startsWith(start)) || '';

  // 1. on claude.ai (on from the start, nothing saved): the page's own first scroll after it opens is not fought,
  //    and neither is its first scroll after the address changes; in between, its scroll is put back
  await page.goto('https://claude.ai/chat/1');
  await t.wait(700);
  const opened = await where();
  await t.wait(1700);
  const settled = await where();
  await say();
  const heldBack = await where();
  await page.evaluate(() => history.pushState({}, '', '/chat/2'));
  await say();
  const newAddress = await where();
  t.check('claude.ai is on with nothing saved; the first scroll after opening and after an address change is not fought',
    sites() === undefined && opened.win > 1000 && atEnd(opened) && same(heldBack, settled) && !atEnd(heldBack) && atEnd(newAddress),
    { saved: sites(), opened, settled, heldBack, newAddress });

  // 2. your wheel scrolls the window and the box; after that the page's own scrolling (an answer being written)
  //    puts neither of them back at the bottom
  await t.wait(1700);
  await page.mouse.move(700, 500); // over the window, beside the box
  await page.mouse.wheel(0, -900);
  await t.wait(450);
  await page.mouse.move(150, 150); // over the box
  await page.mouse.wheel(0, -500);
  await t.wait(450);
  const wheeled = await where();
  await say();
  await say(2);
  await say(6);
  const afterWriting = await where();
  t.check("your wheel scrolls the window and the box; the page's own scrolling while text arrives is put back, in both",
    wheeled.win < newAddress.win - 600 && wheeled.box < newAddress.box - 300 && same(afterWriting, wheeled) && afterWriting.boxEnd > wheeled.boxEnd + 200,
    { newAddress, wheeled, afterWriting });

  // 3. a key that scrolls, and holding the mouse on the box while it moves (a scroll bar drag; see the report), are yours
  await page.mouse.click(700, 500);
  await t.wait(1300); // past the click's own moment
  await page.keyboard.press('PageUp');
  await t.wait(450);
  const keyed = await where();
  await page.mouse.move(400, 150);
  await page.mouse.down();
  await t.wait(1300);
  for (let i = 1; i <= 5; i++) {
    await page.evaluate((y) => (document.getElementById('list').scrollTop = y), 200 * i);
    await t.wait(60);
  }
  await page.mouse.up();
  await t.wait(1300);
  await say();
  const dragged = await where();
  t.check('a key that scrolls and a held-down drag of the box are left alone, and the page still cannot move them afterwards',
    keyed.win < afterWriting.win - 300 && dragged.win === keyed.win && Math.abs(dragged.box - 1000) < 3,
    { afterWriting, keyed, dragged });

  // 4. the shortcut switches it on and off for this site with a toast; other sites are off until then
  await page.goto('https://chat.test/');
  await t.wait(2300);
  const before = await where();
  await say();
  const offHere = await where();
  await page.keyboard.press('Alt+Shift+KeyS');
  await t.wait(150);
  const toastOn = await toast('Stay put is on');
  const listOn = sites();
  const still = await where();
  await say();
  const onHere = await where();
  await page.keyboard.press('Alt+Shift+KeyS');
  await t.wait(150);
  const toastOff = await toast('Stay put is off');
  await say();
  const offAgain = await where();
  t.check('another site is off until its shortcut is pressed; the shortcut switches it on and off there, with a toast',
    !same(before, offHere) && atEnd(offHere) && toastOn === 'Stay put is on for chat.test: the page only scrolls when you scroll it' &&
      String(listOn) === 'claude.ai,chat.test' && same(onHere, still) && !atEnd(onHere) && toastOff === 'Stay put is off for chat.test' &&
      String(sites()) === 'claude.ai' && atEnd(offAgain),
    { before, offHere, toastOn, listOn, onHere, toastOff, offAgain });

  // 5. a page whose content fits the window's height is never touched, even when it is on there
  await page.goto('https://short.test/');
  await page.keyboard.press('Alt+Shift+KeyS');
  await t.wait(2300);
  const first = await page.evaluate(() => Math.round(scrollX));
  await page.evaluate(() => window.scrollTo(900, 0));
  await t.wait(200);
  const sideways = await page.evaluate(() => Math.round(scrollX));
  t.check('a page shorter than the window is never touched (it scrolls itself sideways freely)',
    String(sites()) === 'claude.ai,short.test' && first === 100 && sideways === 900, { sites: sites(), first, sideways });

  // 6. the menu lists the sites, with a button for each and one for this site; off means off
  const ROW = await t.expand('stay-put');
  const listed = await k.texts(ROW + ' .sp-row .sp-site');
  const here = await k.text(ROW + ' [data-action="here"]');
  await t.shot('stay-put-menu.png');
  await k.click(ROW + ' .sp-row[data-site="short.test"] .sp-off');
  await t.wait(150);
  const afterButton = sites();
  await t.toggleTool('stay-put');
  await t.closeMenu();
  await page.goto('https://claude.ai/chat/3');
  await t.wait(2300);
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, -900);
  await t.wait(450);
  await say();
  const offTool = await where();
  t.check('the menu lists the sites with a button each; switched off, the page scrolls itself even on claude.ai',
    listed.join() === 'claude.ai,short.test' && /Switch off for this site/.test(here) && String(afterButton) === 'claude.ai' &&
      t.settings().tools['stay-put'].on === false && atEnd(offTool),
    { listed, here, afterButton, offTool });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
