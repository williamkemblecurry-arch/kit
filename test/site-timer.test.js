// Site timer.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/site-timer.test.js
// Time is sped up with the page's clock (page.clock.runFor fires every one-second tick at once), and history is
// seeded by writing the saved value directly, instead of waiting real minutes.
const { launch } = require('./harness');

const HOST = 'school.test';
const ADDR = 'https://' + HOST + '/course';
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Course</title></head>
<body style="font: 16px/1.5 sans-serif; margin: 30px; height: 2000px">
<h1>Biology 101</h1><p>Reading for this week.</p>
<button id="btn" style="position: fixed; left: 40%; top: 45%; padding: 20px">Next lesson</button>
<script>window.__clicks = 0; document.getElementById('btn').addEventListener('click', () => window.__clicks++);</script>
</body></html>`;

const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const back = (n) => {
  const t = new Date();
  return iso(new Date(t.getFullYear(), t.getMonth(), t.getDate() - n));
};
const TODAY = back(0);

(async () => {
  const t = await launch({ tools: ['site-timer'], route: (url) => (url.hostname.endsWith('.test') ? PAGE : null) });
  const { page } = t;
  const data = () => t.data('site-timer') || {};
  const secs = (host, day) => (((data().days || {})[day || TODAY] || {})[host || HOST]) || 0;
  let mx = 10;
  const move = async (p) => {
    mx = mx > 600 ? 10 : mx + 37;
    await (p || page).mouse.move(mx, 120 + (mx % 50));
  };
  const run = (ms) => page.clock.runFor(ms);
  const lift = () => page.evaluate(() => getComputedStyle(window.__kitRoot.querySelector('.root')).getPropertyValue('--lift').trim());

  await page.clock.install();
  await page.goto(ADDR);
  await t.wait(200);

  // 1. counts only while visible, focused and used in the last minute; made-up input counts for nothing
  await move();
  await run(30000);
  const a = secs();
  await run(120000); // no input: counting stops one minute after the last mouse move
  const b = secs();
  await page.evaluate(() => {
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' }));
  });
  await run(30000);
  const c = secs();
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }));
  await move();
  await run(30000);
  const hidden = secs();
  await page.evaluate(() => {
    delete document.visibilityState;
    document.hasFocus = () => false;
  });
  await move();
  await run(30000);
  const unfocused = secs();
  await page.evaluate(() => delete document.hasFocus);
  t.check('active time counts only while the tab is visible, focused and used in the last minute',
    a >= 28 && a <= 31 && b >= 58 && b <= 61 && c === b && hidden === b && unfocused === b,
    { a, b, c, hidden, unfocused });

  // 2. two tabs of the same site add up
  const other = await t.context.newPage();
  await other.goto(ADDR);
  await other.waitForTimeout(200);
  // The page clock is shared by both tabs, and only the window in front has focus, so the tabs take turns. After its
  // turn a tab loses focus and gets 15 more seconds to save what it counted.
  const focus = (p, on) => p.evaluate((on) => (on ? delete document.hasFocus : (document.hasFocus = () => false)), on);
  const before = secs();
  await focus(other, false);
  await move();
  await run(30000);
  await focus(page, false);
  await run(15000);
  await t.wait(300);
  await focus(other, true);
  await move(other);
  await run(30000);
  await focus(other, false);
  await run(15000);
  await t.wait(300);
  await focus(page, true);
  await other.close();
  const both = secs() - before;
  t.check('two tabs of the same site each add their seconds', both >= 58 && both <= 62, { before, both, data: data().days });

  // 3. the menu: today, this site's last 7 days and today's top 8 sites
  const days = {};
  for (let i = 1; i <= 6; i++) days[back(i)] = { [HOST]: i * 600 };
  days[TODAY] = { [HOST]: 2520 };
  for (let i = 0; i < 10; i++) days[TODAY]['site' + i + '.test'] = (i + 1) * 300;
  days['2000-01-01'] = { [HOST]: 5 }; // far older than 60 days: dropped at the next save
  t.GM['kit:data:site-timer'] = JSON.stringify({ days });
  await page.reload();
  await t.wait(200);
  const row = await t.expand('site-timer');
  const today = await row.locator('.st-today').textContent();
  const week = await row.locator('.st-day').evaluateAll((els) => els.map((e) => [e.getAttribute('data-day'), e.title, e.querySelector('.st-bar').offsetHeight]));
  const sites = await row.locator('.st-site').evaluateAll((els) => els.map((e) => e.getAttribute('data-site') + ' ' + e.querySelector('.st-min').textContent));
  t.check('the menu shows today on this site, a 7-day bar row and today\'s top 8 sites',
    today === 'Today on school.test: 42 min' && week.length === 7 && week[6][0] === TODAY && week[0][0] === back(6) &&
      week[0][1].endsWith(': 1 h') && week[0][2] > week[5][2] && sites.length === 8 && sites[0] === 'site9.test 50 min' &&
      sites[2] === 'school.test 42 min' && sites[7] === 'site3.test 20 min',
    { today, week, sites });

  // 4. a daily limit set in the menu: the card covers the page, "5 more minutes" gives five more
  await row.locator('.st-limit-in').fill('43');
  await row.locator('.st-limit-in').press('Enter');
  await t.wait(100);
  const limitSaved = (data().limits || {})[HOST];
  await t.closeMenu();
  for (let i = 0; i < 2; i++) {
    await move();
    await run(40000);
  }
  const title1 = await t.ui('.st-card .st-title').textContent().catch(() => '');
  const box = await page.locator('#btn').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const clicked = await page.evaluate(() => window.__clicks);
  await t.ui('.st-more').click();
  await t.wait(100);
  const gone = (await t.ui('.st-veil').count()) === 0;
  const grant = (data().grants || {})[HOST] || {};
  t.check('reaching the limit shows the card over a page that cannot be clicked; 5 more minutes gives five more',
    limitSaved === 43 && title1 === 'You have used your 43 minutes on school.test today' && clicked === 0 && gone &&
      grant.day === TODAY && grant.until >= 43 * 60 + 300 && grant.until <= 43 * 60 + 330 && !('2000-01-01' in data().days),
    { limitSaved, title1, clicked, gone, grant });

  // 5. after the five minutes, "Done for today" keeps the card up, also after a reload; the page is never left
  for (let i = 0; i < 7; i++) {
    await move();
    await run(50000);
  }
  const back5 = (await t.ui('.st-more').count()) === 1;
  await t.ui('.st-done').click();
  await t.wait(100);
  await page.reload();
  await t.wait(300);
  const title2 = await t.ui('.st-card .st-title').textContent().catch(() => '');
  const doneState = { veilDone: await t.ui('.st-veil.done').count(), more: await t.ui('.st-more').count(), remove: await t.ui('.st-remove').count() };
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const clicked2 = await page.evaluate(() => window.__clicks);
  await t.shot('site-timer-limit.png');
  const where = page.url();
  const tabs = t.context.pages().length;
  await t.ui('.st-remove').click();
  await t.wait(150);
  t.check('Done for today keeps the card up after a reload; the tab is never closed or sent elsewhere; Remove the limit ends it',
    back5 && title2 === 'Done for today on school.test' && doneState.veilDone === 1 && doneState.more === 0 && doneState.remove === 1 &&
      clicked2 === 0 && where === ADDR && tabs === 1 && (await t.ui('.st-veil').count()) === 0 && !((data().limits || {})[HOST]) &&
      (await t.toasts()).some((x) => x.startsWith('The daily limit on school.test is removed') && x.includes('Undo')),
    { back5, title2, doneState, clicked2, where, tabs, limits: data().limits });

  // 6. the optional pill: today's time, room kept above it for messages, out of the menu's way; Clear history
  const r = await t.expand('site-timer');
  await r.locator('.sw[title="Show a small timer on the page"]').click();
  await t.wait(150);
  await move();
  await run(2000);
  const pillText = await t.ui('.st-pill').textContent().catch(() => '');
  const pillBox = await t.ui('.st-pill').boundingBox();
  const menuBox = await t.ui('.menu').boundingBox();
  await r.locator('[data-action="clear"]').click();
  await t.wait(150);
  const cleared = Object.keys(data().days || {}).length;
  const toastBox = await t.ui('.toast').first().boundingBox();
  const lifted = await lift();
  const overlap = (p, q) => p && q && p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
  t.check('the pill shows today\'s time bottom-right, stays clear of the menu and keeps messages above it; Clear history clears',
    /^\d+ min$|^\d+ h( \d+ min)?$/.test(pillText) && pillBox && !overlap(pillBox, menuBox) &&
      parseFloat(lifted) > pillBox.height && toastBox && toastBox.y + toastBox.height <= pillBox.y && cleared === 0,
    { pillText, pillBox, menuBox, toastBox, lifted, cleared });

  // 7. switched off: nothing counted, nothing on the page, no room kept
  await t.toggleTool('site-timer');
  await t.closeMenu();
  const savedBefore = JSON.stringify(data());
  await move();
  await run(30000);
  t.check('switched off means off: no counting, no pill or card, no room kept along the bottom',
    t.settings().tools['site-timer'].on === false && JSON.stringify(data()) === savedBefore && (await t.ui('.layer[data-tool="site-timer"]').count()) === 0 &&
      ['', '0px'].includes(await lift()),
    { after: data(), lift: await lift() });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
