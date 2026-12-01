// Due soon.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/due-soon.test.js
// The Canvas site and its planner feed are made up here (learn.school.test); no real Canvas site is reached. Due times
// are made relative to today, so the groups come out the same whenever the test runs.
const { launch } = require('./harness');

const KEYS = `<script>window.__keys = []; for (const t of ['keydown','keyup']) window.addEventListener(t, (e) => window.__keys.push(e.code), true);</script>`;
const CANVAS = `<!doctype html><html><head><meta charset="utf-8"><title>Dashboard</title><meta name="csrf-token" content="t0k3n"></head><body>
<div id="application"><h1>Dashboard</h1></div>${KEYS}</body></html>`;
const OTHER = `<!doctype html><html><head><meta charset="utf-8"><title>News</title></head><body><h1>Some other site</h1>${KEYS}</body></html>`;

// A moment n days from today at hh:mm, local time (the browser runs on the same clock and zone).
const day = (n, hh, mm) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + n);
  d.setHours(hh, mm, 0, 0);
  return d.toISOString();
};
const item = (id, type, title, due, extra) =>
  Object.assign({ plannable_id: id, plannable_type: type, plannable: { id, title }, plannable_date: due, context_name: 'Course ' + (id % 3 + 1), html_url: '/courses/1/' + type + 's/' + id, submissions: { submitted: false, missing: false, late: false, graded: false }, planner_override: null }, extra || {});
const XSS = '<img src=x onerror="window.__pwned=1"> Project plan';
const PAGE1 = [
  item(11, 'assignment', 'Essay draft', day(0, 23, 59)),
  item(12, 'quiz', 'Reading quiz', day(0, 0, 30), { submissions: { submitted: true } }),
  item(13, 'assignment', 'Lab report', day(-2, 23, 59), { submissions: { submitted: false, missing: true } }),
  item(14, 'assignment', 'Problem set 4', day(-3, 23, 59), { submissions: { submitted: true, graded: true } }),
];
const PAGE2 = [
  item(15, 'discussion_topic', 'Discussion post', day(1, 9, 0), { html_url: 'https://elsewhere.test/steal' }),
  item(16, 'assignment', XSS, day(3, 23, 59)),
  item(17, 'calendar_event', 'Midterm review', day(10, 12, 0), { submissions: false }),
  item(18, 'planner_note', 'Read chapter 5', day(1, 20, 0), { planner_override: { marked_complete: true }, submissions: false }),
];
const FEED = 'https://learn.school.test/api/v1/planner/items';
const asked = []; // every request the browser made: { host, path, accept }
let failing = false;

(async () => {
  const t = await launch({
    tools: ['due-soon'],
    route: (url, request) => {
      asked.push({ host: url.hostname, path: url.pathname + url.search, accept: request.headers().accept || '' });
      if (url.hostname === 'news.test') return OTHER;
      if (url.hostname !== 'learn.school.test') return null;
      if (url.pathname === '/') return CANVAS;
      if (url.pathname === '/api/v1/planner/items') {
        if (failing) return { status: 500, contentType: 'application/json', body: '{"errors":[{"message":"oops"}]}' };
        if (url.searchParams.get('page') === '2') return { contentType: 'application/json', body: JSON.stringify(PAGE2) };
        return { contentType: 'application/json', body: 'while(1);' + JSON.stringify(PAGE1), headers: { Link: '<' + FEED + '?page=1&per_page=100>; rel="current",<' + FEED + '?page=2&per_page=100>; rel="next"' } };
      }
      return null;
    },
  });
  const { page } = t;
  const until = async (fn, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await fn()) return true;
      await t.wait(50);
    }
    return false;
  };
  const api = () => asked.filter((x) => x.path.startsWith('/api/'));
  const txt = (sel) => t.ui(sel).first().textContent().catch(() => '');
  const groups = () =>
    page.evaluate(() =>
      Array.from(window.__kitRoot.querySelectorAll('.due-group')).map((g) => [
        g.querySelector('.due-gname').firstChild.textContent,
        Array.from(g.querySelectorAll('.due-row')).map((r) => ({
          title: r.querySelector('.due-name').textContent,
          link: r.querySelector('a.due-name') ? r.querySelector('a.due-name').href : '',
          dim: r.classList.contains('due-dim'),
          ticked: r.querySelector('input').checked,
          meta: r.querySelector('.due-meta').textContent,
        })),
      ])
    );
  const titles = (gs) => gs.map(([name, rows]) => [name, rows.map((r) => r.title)]);
  const lift = () => page.evaluate(() => (window.__kitRoot ? window.__kitRoot.querySelector('.root').style.getPropertyValue('--lift') : ''));
  const notes = () => t.events.filter((e) => e.type === 'notify');
  const setOpts = (o) => {
    const s = t.settings();
    const me = s.tools['due-soon'] || (s.tools['due-soon'] = {});
    me.opts = Object.assign({}, me.opts || {}, o);
    t.GM['kit:settings'] = JSON.stringify(s);
  };
  const age = (ms) => {
    const d = t.data('due-soon');
    d.at = Date.now() - ms;
    d.tried = Date.now() - ms;
    t.GM['kit:data:due-soon'] = JSON.stringify(d);
  };

  // 1. on the Canvas site the planner is read: every page, while(1); stripped, same site, the address remembered
  const t0 = Date.now();
  await page.goto('https://learn.school.test/');
  await until(() => (t.data('due-soon') || {}).at, 5000);
  const d1 = t.data('due-soon') || {};
  const first = api()[0] ? new URL('https://x.test' + api()[0].path) : null;
  const near = (iso, want) => Math.abs(Date.parse(iso) - want) < 120000;
  const byId = (id) => (d1.items || []).find((x) => x.id === id) || {};
  t.check('on Canvas the planner is read page by page (while(1); stripped, Accept json, same site), dates a week back to two weeks ahead, address remembered',
    api().length === 2 && asked.every((x) => x.host === 'learn.school.test') && api().every((x) => x.accept === 'application/json') &&
      first && near(first.searchParams.get('start_date'), t0 - 7 * 86400000) && near(first.searchParams.get('end_date'), t0 + 14 * 86400000) && first.searchParams.get('per_page') === '100' &&
      api()[1].path.includes('page=2') && (d1.items || []).length === 8 && t.settings().tools['due-soon'].opts.address === 'https://learn.school.test' &&
      byId('assignment:11').link === 'https://learn.school.test/courses/1/assignments/11' && byId('discussion_topic:15').link === '' &&
      byId('assignment:13').missing === true && byId('planner_note:18').complete === true,
    { asked, d1 });

  // 2. the shortcut opens the panel: groups, submitted and graded dimmed at the end, Canvas text shown as text
  await page.keyboard.press('Alt+Shift+KeyD');
  await t.wait(250);
  let gs = await groups();
  const want = [
    ['Overdue or missing', ['Lab report']],
    ['Today', ['Essay draft', 'Reading quiz']],
    ['Tomorrow', ['Discussion post', 'Read chapter 5']],
    ['Next 7 days', [XSS]],
    ['Later', ['Midterm review']],
  ];
  const flat = gs.flatMap(([, rows]) => rows);
  const row = (title) => flat.find((r) => r.title === title) || {};
  t.check('groups in order; submitted, graded and marked-done items dimmed at the end; old finished work left out; links same-site only; nothing run',
    JSON.stringify(titles(gs)) === JSON.stringify(want) && row('Reading quiz').dim && row('Read chapter 5').dim && !row('Essay draft').dim && !row('Lab report').dim &&
      row('Essay draft').link === 'https://learn.school.test/courses/1/assignments/11' && row('Discussion post').link === '' &&
      /^Course \d · Due today at 11:59 PM$/.test(row('Essay draft').meta) && /missing/.test(row('Lab report').meta) && / · Was due .* · missing$/.test(row('Lab report').meta) &&
      (await txt('.due-status')) === 'Updated just now.' && (await t.ui('.due-panel', { hasText: 'Ticks are kept in Kit, not sent to Canvas.' }).count()) === 1 &&
      (await page.evaluate(() => window.__kitRoot.querySelectorAll('.due-panel img').length === 0 && window.__pwned === undefined && !window.__keys.includes('KeyD'))),
    { gs, status: await txt('.due-status'), note: await t.ui('.due-panel', { hasText: 'Ticks are kept in Kit, not sent to Canvas.' }).count(), page: await page.evaluate(() => [window.__kitRoot.querySelectorAll('.due-panel img').length, window.__pwned, window.__keys]) });
  await t.shot('due-soon-panel.png');

  // 3. reloading Canvas within 10 minutes asks nothing; on another site the saved copy shows with its age, and the pill
  const before = api().length;
  await page.goto('https://learn.school.test/');
  await t.wait(400);
  const again = api().length - before;
  age(2 * 3600000 + 60000);
  setOpts({ pill: true, remind: 48 });
  asked.length = 0;
  await page.goto('https://news.test/today');
  await t.wait(300);
  const pillText = await txt('.due-pill');
  const lifted = await lift();
  await t.ui('.due-pill').click();
  await t.wait(200);
  gs = await groups();
  const link = await page.evaluate(() => (window.__kitRoot.querySelector('.due-status a') || {}).href);
  t.check('within 10 minutes Canvas is not asked again; elsewhere the saved copy shows its age with a link to Canvas, no Refresh, nothing asked',
    again === 0 && (await txt('.due-status')) === 'Updated 2 hours ago; open Canvas to refresh.' && link === 'https://learn.school.test/' &&
      !(await t.ui('.due-refresh').isVisible()) && gs.flatMap(([, r]) => r).length === 7 && asked.every((x) => x.host === 'news.test') && api().length === 0,
    { again, status: await txt('.due-status'), link, asked });
  t.check('the count pill shows what is due in 48 hours, keeps room at the bottom, and opens the panel',
    pillText === '2 due in 48 hours' && parseInt(lifted, 10) > 20 && (await t.ui('.due-panel').isVisible()), { pillText, lifted });

  // 4. reminders: one desktop notification per item, not again after a reload
  const told = notes().map((n) => n.title).sort();
  await page.reload();
  await t.wait(300);
  t.check('reminders come once per item due within the set hours, not again after a reload',
    JSON.stringify(told) === JSON.stringify(['Due soon: Discussion post', 'Due soon: Essay draft']) && notes().length === 2, { told, all: notes() });

  // 5. a Done tick hides the item in Kit only, and survives a reload
  await page.keyboard.press('Alt+Shift+KeyD');
  await t.wait(200);
  await t.ui('.due-row[data-id="assignment:11"] .due-tick input').click();
  await t.wait(150);
  await page.reload();
  await t.wait(300);
  await page.keyboard.press('Alt+Shift+KeyD');
  await t.wait(200);
  const hidden = !(await groups()).flatMap(([, r]) => r).some((r) => r.title === 'Essay draft');
  const foot = await txt('.due-foot');
  await t.ui('.due-show').click();
  await t.wait(150);
  const back = (await groups()).find(([n]) => n === 'Today')[1];
  t.check('Done hides the item after a reload, says so, and "Show them" brings it back ticked and dimmed; the pill counts one less',
    hidden && foot.startsWith('1 ticked as done is hidden.') && (t.data('due-soon').done || {})['assignment:11'] === 1 &&
      JSON.stringify(back.map((r) => [r.title, r.dim, r.ticked])) === JSON.stringify([['Reading quiz', true, false], ['Essay draft', true, true]]) &&
      (await txt('.due-pill')) === '1 due in 48 hours' && api().length === 0,
    { hidden, foot, back, pill: await txt('.due-pill') });

  // 6. a failing feed: a plain message, and the saved copy stays
  failing = true;
  await page.goto('https://learn.school.test/');
  await until(async () => api().length > 0, 3000);
  await t.wait(300);
  await page.keyboard.press('Alt+Shift+KeyD');
  await t.wait(200);
  const err = await txt('.due-error');
  t.check('a failing feed shows a plain message and keeps the old copy',
    err === 'Canvas did not hand over the list (error 500). Showing the copy from 2 hours ago.' && (t.data('due-soon').items || []).length === 8 &&
      (await groups()).flatMap(([, r]) => r).length === 6 && (await t.toasts()).length === 0,
    { err, n: (t.data('due-soon').items || []).length });

  // 7. switched off: nothing on the page, the key is the site's, and Canvas is not asked
  failing = false;
  await t.toggleTool('due-soon');
  await t.closeMenu();
  age(3 * 3600000);
  const n0 = api().length;
  await page.goto('https://learn.school.test/');
  await t.wait(400);
  await page.keyboard.press('Alt+Shift+KeyD');
  await t.wait(200);
  t.check('switched off: no panel, no pill, no room kept, the key reaches the site and Canvas is not asked',
    t.settings().tools['due-soon'].on === false && (await t.ui('.due-panel').count()) === 0 && (await t.ui('.due-pill').count()) === 0 &&
      !parseInt((await lift()) || '0', 10) && (await page.evaluate(() => window.__keys.includes('KeyD'))) && api().length === n0,
    { lift: await lift(), keys: await page.evaluate(() => window.__keys), n: api().length - n0 });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
