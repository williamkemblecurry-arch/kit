// Page watcher.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/watcher.test.js
// Checks are made due by changing the saved "at" (when the part was last checked) instead of waiting real minutes.
const { launch } = require('./harness');

const ADDR = 'https://school.test/grades';
const OTHER = 'https://shop.test/item/7';
const GONE = 'The watched part is no longer on the page';
let grade = 'Pending'; // what the page says; changed between loads
let present = true; // whether the watched part is on the page at all
let loads = 0;
const PAGE = () => `<!doctype html><html><head><meta charset="utf-8"><title>Grades</title></head><body>
<h1>Biology 101</h1>
${present ? `<div id="grade">Grade:   ${grade}</div>` : '<div id="other">Nothing here</div>'}
<textarea id="note"></textarea>
<script>window.__keys = []; for (const t of ['keydown','keyup']) window.addEventListener(t, (e) => window.__keys.push(e.code), true);</script>
</body></html>`;

(async () => {
  const t = await launch({
    tools: ['watcher'],
    route: (url) => {
      if (url.hostname !== 'school.test') return null;
      loads++;
      return PAGE();
    },
  });
  const { page } = t;
  const until = async (fn, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await fn()) return true;
      await t.wait(200);
    }
    return false;
  };
  const watch = (addr) => ((t.data('watcher') || {}).watches || {})[addr || ADDR];
  // Change the saved watch directly, as another tab would (the tool reads it fresh every second).
  const edit = (fn, addr) => {
    const d = t.data('watcher');
    fn(d.watches[addr || ADDR], d.watches);
    t.GM['kit:data:watcher'] = JSON.stringify(d);
  };
  // Make the next check due in ms from now.
  const dueIn = (ms) => edit((w) => (w.at = Date.now() - w.every * 60000 + ms));
  const pillText = () => t.ui('.watcher-pill .watcher-text').textContent().catch(() => '');
  const notes = (title) => t.events.filter((e) => e.type === 'notify' && (!title || e.title === title));

  await page.goto(ADDR + '?utm_source=mail#top');
  await t.wait(200);

  // 1. pick a part and save a watch, every minute
  await page.keyboard.press('Alt+Shift+KeyW');
  await t.wait(100);
  await page.click('#grade');
  await t.wait(150);
  await t.ui('.watcher-ev[data-min="1"]').click();
  await t.ui('.watcher-go').click();
  await t.wait(1200);
  let w = watch();
  t.check('picking a part saves a watch for the tidy address, and the pill counts down',
    !!w && w.sel === '#grade' && w.last === 'Grade: Pending' && w.every === 1 && w.on === true && Array.isArray(w.log) &&
      /^Watching · next check in 0:5\d$/.test(await pillText()) && (await t.toasts()).some((x) => x.includes('It reloads itself to check')),
    [w, await pillText(), await t.toasts()]);

  // 2. the page changes; when the check is due the tab reloads itself and tells you
  grade = 'A-';
  let before = loads;
  dueIn(0);
  await until(() => notes().length > 0, 8000);
  w = watch();
  const title = await page.title();
  const toasts = await t.toasts();
  t.check('a change after the reload: notification, dot in the title, log entry, new baseline and a toast with old and new',
    loads === before + 1 && notes().length === 1 && notes()[0].title === 'Changed: Grades' && notes()[0].text === 'Grade: A-' &&
      title === '● Grades' && w.log.length === 1 && w.log[0].from === 'Grade: Pending' && w.log[0].to === 'Grade: A-' && w.last === 'Grade: A-' &&
      toasts.some((x) => x.includes('Was: “Grade: Pending”') && x.includes('Now: “Grade: A-”')),
    [loads - before, notes(), title, w, toasts]);

  // 3. no reload while you type, nor while a box holds text you have not sent
  await page.click('#note');
  await page.keyboard.type('my question');
  before = loads;
  dueIn(0);
  await t.wait(2500);
  const typing = await pillText();
  const typedLoads = loads - before;
  await page.goto(ADDR);
  await until(async () => /next check/.test(await pillText()), 6000);
  await page.evaluate(() => (document.getElementById('note').value = 'a draft put back by the site'));
  before = loads;
  dueIn(0);
  await t.wait(2500);
  t.check('no reload while typing, or while a box holds unsaved text; the pill says why',
    typedLoads === 0 && typing === 'Watching · waiting while you type' && loads === before && (await pillText()) === 'Watching · waiting, a box here holds text you have not sent',
    [typedLoads, typing, loads - before, await pillText()]);

  // 4. Check now reloads and looks at once; Stop ends it, with Undo
  await page.goto(ADDR);
  await until(async () => /next check/.test(await pillText()), 6000);
  before = loads; // the check after this load was just made, so only the button can explain a reload now
  await t.ui('.watcher-now').click();
  await until(async () => loads > before && /next check in 0:5\d/.test(await pillText()), 6000);
  const nowOk = loads === before + 1 && /next check in 0:5\d/.test(await pillText());
  await t.ui('.watcher-stop').click();
  await t.wait(200);
  t.check('Check now reloads and checks; Stop switches the watch off, hides the pill and offers Undo',
    nowOk && watch().on === false && (await t.ui('.watcher-pill').count()) === 0 && (await t.toasts()).some((x) => x.startsWith('Stopped watching this page') && x.includes('Undo')),
    [nowOk, loads - before, watch(), await t.toasts()]);

  // 5. the part disappears: after the third check in a row without it, one alert and watching pauses
  edit((x) => Object.assign(x, { on: true, misses: 2, at: Date.now() }));
  present = false;
  await page.goto(ADDR);
  await until(() => notes(GONE).length > 0, 20000);
  await t.wait(300);
  const pausedToasts = await t.toasts();
  await page.goto(ADDR);
  await t.wait(2500);
  w = watch();
  t.check('missing three checks in a row: one alert, then paused (no pill, no more checks)',
    notes(GONE).length === 1 && w.on === false && w.gone === true && w.misses === 3 && (await t.ui('.watcher-pill').count()) === 0 &&
      pausedToasts.some((x) => x.includes(GONE + '. Watching is paused.')),
    [notes(GONE), w, pausedToasts]);

  // 6. the menu lists every watch on every site, with switches, delete and this page's changes
  present = true;
  t.GM['kit:data:watcher'] = JSON.stringify({ watches: Object.assign(t.data('watcher').watches, { [OTHER]: { sel: '#price', last: '$20', every: 15, on: true, log: [], at: Date.now() } }) });
  await page.goto(ADDR);
  await t.wait(300);
  const row = await t.expand('watcher');
  const items = await row.locator('.watcher-item').allTextContents();
  const logText = await row.locator('.watcher-log').allTextContents();
  await row.locator('.watcher-item[data-address="' + ADDR + '"] .sw').click();
  await t.wait(300);
  const backOn = watch().on === true && !watch().gone && (await t.ui('.watcher-pill').count()) === 1;
  await t.ui('.watcher-item[data-address="' + OTHER + '"] .watcher-del').click();
  await t.wait(300);
  await t.shot('watcher-menu.png');
  t.check('the menu lists watches across sites; on/off and delete work; this page\'s changes are shown',
    items.length === 2 && items[0].includes('school.test/grades') && items[0].includes('Paused, that part was not found') && items[1].includes('shop.test/item/7') &&
      items[1].includes('every 15 min') && logText.length === 1 && logText[0].includes('“Grade: Pending” became “Grade: A-”') &&
      backOn && !watch(OTHER) && (await row.locator('.watcher-item').count()) === 1,
    [items, logText, backOn, t.data('watcher')]);

  // 7. switched off: no pill, no dot, no reloads, and the shortcut is the site's
  await t.toggleTool('watcher');
  await t.closeMenu();
  before = loads;
  dueIn(0);
  await t.wait(2500);
  await page.keyboard.press('Alt+Shift+KeyW');
  await t.wait(200);
  t.check('switched off means off: nothing on the page, no reload, the key reaches the site',
    t.settings().tools.watcher.on === false && (await t.ui('.watcher-pill').count()) === 0 && (await t.ui('.layer[data-tool="watcher"]').count()) === 0 &&
      (await page.title()) === 'Grades' && loads === before && (await page.evaluate(() => window.__keys.includes('KeyW'))),
    [loads - before, await page.title(), await page.evaluate(() => window.__keys)]);

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
