// Resume reading.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/resume.test.js
// The article page starts short and grows to 6000px tall 800ms after it opens, the way pages that load their text
// late do. Saved spots are seeded by writing the saved value directly.
const { launch } = require('./harness');

const ADDR = 'https://read.test/article';
const OTHER = 'https://other.test/';
const ARTICLE = `<!doctype html><html><head><meta charset="utf-8"><title>Long read</title></head>
<body style="font: 16px/1.5 sans-serif; margin: 30px">
<h1>A long read</h1><div id="text" style="height: 1000px; background: linear-gradient(#fff, #cde)"></div>
<script>setTimeout(() => { document.getElementById('text').style.height = '6000px'; }, 800);</script>
</body></html>`;
const PLAIN = '<!doctype html><html><body><h1>Another site</h1></body></html>';

(async () => {
  const t = await launch({ tools: ['resume'], route: (url) => (url.hostname === 'read.test' ? ARTICLE : url.hostname === 'other.test' ? PLAIN : null) });
  const { page } = t;
  const pages = () => (t.data('resume') || {}).pages || {};
  const seed = (y, h) => (t.GM['kit:data:resume'] = JSON.stringify({ pages: { [ADDR]: { y, h, t: Date.now() } } }));
  const y = () => page.evaluate(() => Math.round(window.scrollY));
  const picked = async () => (await t.toasts()).some((x) => x.startsWith('Picked up where you left off'));
  const tall = () => page.waitForFunction(() => document.documentElement.scrollHeight > 5000);

  // 1. scrolling down a long page writes the spot down; a fresh visit goes back there (scaled to the new height),
  //    says so, and "Back to top" goes back up
  await page.goto(ADDR);
  await tall();
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 2400);
  await t.wait(1400);
  const first = pages()[ADDR] || {};
  seed(1500, 3000); // as if the page had been half as tall: 1500 of 3000 is 3000 of 6000
  await page.goto(OTHER);
  await page.goto(ADDR);
  const early = await y(); // the page is still short here: Kit waits for it to grow
  await page.waitForFunction(() => window.scrollY > 1000, null, { timeout: 6000 }).catch(() => {});
  await t.wait(150);
  const landed = await y();
  const want = await page.evaluate(() => Math.round((1500 * document.documentElement.scrollHeight) / 3000));
  const toast = (await t.toasts()).find((x) => x.startsWith('Picked up')) || '';
  await t.ui('.toast button', { hasText: 'Back to top' }).click();
  await t.wait(200);
  const topAgain = await y();
  t.check('a long page scrolled down is picked up on a fresh visit, scaled to the page height, with the toast and Back to top',
    Math.abs(first.y - 2400) < 30 && first.h > 5000 && early === 0 && Math.abs(landed - want) < 3 &&
      toast === 'Picked up where you left offBack to top' && topAgain === 0,
    { first, early, landed, want, toast, topAgain });

  // 2. nothing happens on a reload, with back or forward, or with a "#" in the address
  seed(2400, 6000);
  await page.reload();
  await tall();
  await t.wait(600);
  const onReload = [await y(), await picked()];
  await page.goto(OTHER);
  seed(2400, 6000); // leaving the article wrote its spot (the top) down: put the far spot back
  await page.goBack();
  await tall();
  await t.wait(600);
  const onBack = [await y(), await picked()];
  await page.goto(OTHER);
  seed(2400, 6000);
  await page.goto(ADDR + '#notes');
  await tall();
  await t.wait(600);
  const onHash = [await y(), await picked()];
  t.check('nothing happens on reload, on back/forward or with a "#" in the address',
    [onReload, onBack, onHash].every((r) => r[0] === 0 && r[1] === false), { onReload, onBack, onHash });

  // 3. the user scrolling first cancels the jump
  await page.goto(OTHER);
  seed(2400, 6000);
  await page.goto(ADDR);
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 150);
  await tall();
  await t.wait(700);
  const own = await y();
  t.check('scrolling before Kit does cancels the jump', own > 0 && own <= 200 && !(await picked()), { own });

  // 4. reaching the last screen forgets the page; the menu lists remembered pages and "Forget all" forgets them
  await page.mouse.wheel(0, 9000);
  await t.wait(1400);
  const afterBottom = Object.keys(pages());
  const now = Date.now();
  t.GM['kit:data:resume'] = JSON.stringify({
    pages: { 'https://news.test/story': { y: 3000, h: 9000, t: now }, 'https://docs.test/guide/setup': { y: 800, h: 8000, t: now - 1000 } },
  });
  await page.reload(); // a reload: the menu reads the seeded pages, and no jump
  await tall();
  const row = await t.expand('resume');
  const listed = await row.locator('.rs-row').evaluateAll((els) => els.map((e) => e.querySelector('.rs-addr').textContent + ' ' + e.querySelector('.rs-pct').textContent));
  await t.shot('resume-menu.png');
  await row.locator('[data-action="forget-all"]').click();
  await t.wait(150);
  const afterForget = Object.keys(pages());
  const listedAfter = await row.locator('.rs-row').count();
  t.check('reaching the bottom forgets the page; the menu lists remembered pages and Forget all forgets them',
    afterBottom.length === 0 && listed.length === 2 && listed[0] === 'news.test/story 33% down' && listed[1] === 'docs.test/guide/setup 10% down' &&
      afterForget.length === 0 && listedAfter === 0 && (await t.toasts()).some((x) => x.startsWith('Forgot every remembered page')),
    { afterBottom, listed, afterForget, listedAfter });

  // 5. switched off: no jump, nothing written down
  await t.toggleTool('resume');
  await t.closeMenu();
  seed(2400, 6000);
  const seeded = t.GM['kit:data:resume'];
  await page.goto(OTHER);
  await page.goto(ADDR);
  await tall();
  await t.wait(600);
  const offY = await y();
  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 3000);
  await t.wait(1400);
  t.check('switched off means off: no jump, no toast, nothing saved',
    t.settings().tools.resume.on === false && offY === 0 && !(await picked()) && t.GM['kit:data:resume'] === seeded,
    { offY, saved: t.GM['kit:data:resume'] });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
