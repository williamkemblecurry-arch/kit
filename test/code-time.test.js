// Kit 1.39.0: Claude Code by default in the Claude chat (a "Make tools here instead of Claude Code" box under the
// message box), and a time estimate on every Claude Code card that learns from how long past requests took.
// Kit 1.40.0: every request carries an ID; "// @kit-done ID finish-time lines" header lines (read by the Update notice
// in the published copy, and by Kit in its own installed header) give finish and arrival times; the history is in
// the Claude tool's part of the menu (Clear history) and in the manual sent to the chat.
//   Run:  NODE_PATH=/opt/node22/lib/node_modules node test/code-time.test.js
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Ct7'.repeat(12);
const J = JSON.stringify;
const reply = (text) => ({ status: 200, body: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } } });
const ASK = (request, est) => 'That goes to Claude Code.\n<kit-code-request><summary>A change.</summary><request>' + request + '</request>' + (est ? '<estimate>' + est + '</estimate>' : '') + '</kit-code-request>';
const REQ_A = 'Add a word counter tool that shows how many words the page has in a small badge.';
const REQ_B = 'Make the Kit menu forty pixels wider so long tool names fit on one line.';
const key300 = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 300);

// Part 7 runs in a second browser with a different installed header: the file runs itself again for it ("ids").
if (process.argv[2] === 'ids') second();
else (async () => {
  const api = { queue: [], bodies: [] };
  let published = null; // the published Kit's header, as the Update notice reads it
  const t = await launch({
    tools: ['updates'],
    sandbox: true,
    GM: { 'kit:ai': J({ key: KEY }), 'kit:settings': J({ v: 1, pausedSites: [], tools: { updates: { opts: { every: '30' } } } }) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        api.bodies.push(request.postData() || '');
        return api.queue.shift() || reply('(nothing scripted)');
      }
      if (url.hostname === 'raw.githubusercontent.com') return published;
      return /\.test$/.test(url.hostname) ? '<!doctype html><html><head><title>Plain</title></head><body><p>Hello</p></body></html>' : null;
    },
  });
  const { page, check } = t;
  t.context.on('page', (p) => p.close().catch(() => {}));
  const ui = (sel, o) => page.locator('kit=' + sel, o);
  const input = ui('.asst-win .asst-in');
  const box = ui('.asst-self input');
  const open = async () => {
    await page.keyboard.press('Alt+Shift+M');
    await input.waitFor();
    await t.wait(80);
  };
  const say = async (text, answer) => {
    api.queue.push(reply(answer));
    await input.fill(text);
    await input.press('Enter');
    await page.waitForFunction(() => window.__kitRoot && !window.__kitRoot.querySelector('.asst-msg.dim'));
    await t.wait(80);
  };
  const card = () => ui('.asst-card.code').last();
  const last = () => api.bodies[api.bodies.length - 1];

  await page.goto('http://site.test/');
  await open();

  // 1. Off by default: the instructions send new tools and tool changes to Claude Code, and the card estimates.
  const offAtFirst = !(await box.isChecked()) && /Make tools here instead of Claude Code/.test(await ui('.asst-under').textContent());
  await say('Make me a word counter', ASK(REQ_A, '20-30'));
  const sys1 = last();
  const est1 = await card().locator('.asst-est').textContent();
  check(
    'the box is off by default; the instructions then ask for Claude Code requests (with an estimate) instead of tools made here; the card shows the estimate with the 30-minute update check',
    offAtFirst && /NEW TOOLS AND CHANGES TO TOOLS GO TO CLAUDE CODE/.test(sys1) && !/<kit-tool><name>/.test(sys1) && /<estimate>/.test(sys1) && est1 === 'About 20–30 min, plus up to 30 min for the update check',
    { offAtFirst, est1 }
  );

  // 2. Ticked: remembered, and the next message asks Claude to make tools here as before.
  await box.click();
  await t.wait(100);
  await say('Now make it here', 'Sure.');
  const sys2 = last();
  check('ticking the box saves it and the next message lets Claude make tools here', t.settings().tools.claude.opts.selfmake === true && /<kit-tool><name>/.test(sys2) && !/GO TO CLAUDE CODE/.test(sys2), t.settings().tools.claude);
  await box.click(); // off again for the rest
  await t.wait(100);

  // 3. Sending records the request as waiting for the next Kit version.
  await card().locator('a').click();
  await t.wait(250);
  const times = t.saved('kit:codetimes', {});
  const w = (times.wait || [])[0];
  check('pressing the button records when it was sent, with Kit\'s version, the estimate and the update interval', !!w && w.k === key300(REQ_A) && w.lo === 20 && w.hi === 30 && w.u === 30 && /^\d+\.\d+\.\d+$/.test(w.v) && w.at > Date.now() - 60000, times);

  // 3b. The request text carries the request's ID and asks Claude Code for the kit-done line.
  const href = decodeURIComponent(await card().locator('a').getAttribute('href'));
  check(
    'the request has an ID, written into its text with the request for a "// @kit-done ID finish-time lines" header line',
    !!w && /^k[0-9a-z]{4}$/.test(w.id) && href.includes('Kit request ID: ' + w.id) && href.includes('"// @kit-done ' + w.id + ' <finish time> <lines changed>"') && href.includes('src/00-header.txt'),
    { id: w && w.id, href: href.slice(-700) }
  );

  // 4. History: two past requests that took twice the estimated work, and one sent 50 minutes ago with an older Kit.
  //    After a reload (a newer Kit has "arrived") that one is timed, its card says so, and new estimates are doubled.
  const now = Date.now();
  const done = (n) => ({ k: 'old request ' + n, at: now - 86400000, took: (15 + 40) * 60000, lo: 20, hi: 20, u: 30, gv: '1.30.0' });
  t.GM['kit:codetimes'] = J({ wait: [{ k: key300(REQ_B), at: now - 50 * 60000, v: '1.0.0', lo: 20, hi: 20, u: 30 }].concat(times.wait), done: [done(1), done(2)] });
  await page.reload();
  await t.wait(2300);
  const after = t.saved('kit:codetimes', {});
  await open();
  const oldCard = await card().locator('.asst-est').textContent();
  await say('Wider menu please', ASK(REQ_B, '20'));
  const arrived = await card().locator('.asst-est').textContent();
  await say('And a clock tool', ASK('Add a small clock tool in the corner of every page that shows the time.', '10-20'));
  const learned = await card().locator('.asst-est').textContent();
  check(
    'the request sent before the newer Kit is timed on arrival; its card says how long it took; estimates are adjusted by past requests, saying how many',
    after.done.length === 3 && after.done[2].k === key300(REQ_B) && after.done[2].arr - after.done[2].at >= 50 * 60000 && after.wait.length === 1 &&
      /^Arrived with Kit \d+\.\d+\.\d+, 50 min after it was sent$/.test(arrived) &&
      learned === 'About 20–40 min, plus up to 30 min for the update check (based on your last 3 requests)' &&
      oldCard === 'About 40–60 min, plus up to 30 min for the update check (based on your last 3 requests)',
    { after, arrived, learned, oldCard }
  );

  // 5. Chats lists the estimate too.
  await ui('.asst-head button', { hasText: 'Chats' }).click();
  await t.wait(100);
  const line = await ui('.asst-chat-code').first().textContent();
  check('Chats shows the Claude Code request with its estimate', /^Claude Code request sent .+\. About 40–60 min, plus up to 30 min for the update check \(based on your last 3 requests\)$/.test(line), line);
  await ui('.asst-head button', { hasText: 'Chats' }).click();
  await t.wait(80);
  await t.shot('code-time.png');

  // 6. The Update notice reads the published copy's kit-done lines as data: REQ_A is finished, not installed yet.
  const fin = new Date(Date.now() + 60000).toISOString().slice(0, 16) + 'Z'; // within the next minute, after the sending
  published = '// ==UserScript==\n// @name Kit\n// @version 1.0.0\n// @kit-done k0000 2026-01-01T00:00Z 5\n// @kit-done ' + w.id + ' ' + fin + ' 240\n// @kit-done ' + w.id + 'x bad line\n// ==/UserScript==\nalert(1)\n';
  await t.expand('updates');
  await t.row('updates').locator('[data-action="check"]').click();
  await t.wait(400);
  await t.closeMenu();
  const seen = (t.saved('kit:codetimes', {}).wait || []).find((e) => e.id === w.id);
  const cardA = await ui('.asst-card.code .asst-est').first().textContent();
  check('the Update notice picks the finish time and size out of the published header; the card says it is finished', !!seen && seen.fin === Date.parse(fin) && seen.size === 240 && /^Finished \d+ min after it was sent, not installed yet\. It comes with the next update$/.test(cardA), { seen, cardA });
  const part7 = require('child_process').spawnSync(process.execPath, [__filename, 'ids'], { stdio: 'inherit', env: process.env });
  check('part 7 (arrival by ID, the menu history, the manual, Clear history) passed', part7.status === 0, part7.status);
  await t.done();
})();

// 7. Arrival by ID: a Kit whose own header lists a request has brought it; one with no sign after 48 hours is "not
//    finished"; the menu lists the history with Clear history, and the manual sent to Claude includes it.
async function second() {
  const api = { bodies: [] };
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString().slice(0, 16) + 'Z';
  const sentA = Math.floor((now - 60 * 60000) / 60000) * 60000; // on a whole minute, as finish times are
  const rec = (id, at, s) => ({ id, k: 'request ' + id, s, at, v: '1.39.0', lo: 20, hi: 20, u: 30 });
  const t = await launch({
    tools: ['updates'],
    sandbox: true,
    gmInfo: { script: { version: '1.40.0' }, scriptMetaStr: '// ==UserScript==\n// @version 1.40.0\n// @kit-done kaaaa ' + iso(sentA + 30 * 60000) + ' 120\n// ==/UserScript==\n' },
    GM: { 'kit:ai': J({ key: KEY }), 'kit:codetimes': J({ wait: [rec('kaaaa', sentA, 'Word counter'), rec('kbbbb', now - 50 * 3600000, 'Wider menu'), rec('kcccc', now - 10 * 60000, 'Clock')], done: [] }) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        api.bodies.push(request.postData() || '');
        return reply('Fine.');
      }
      return /\.test$/.test(url.hostname) ? '<!doctype html><html><body><p>Hello</p></body></html>' : null;
    },
  });
  const { page, check } = t;
  await page.goto('http://site.test/');
  await t.wait(2300);
  const s = t.saved('kit:codetimes', {});
  const a = (s.done || []).find((e) => e.id === 'kaaaa');
  const b = (s.done || []).find((e) => e.id === 'kbbbb');
  check(
    'the request listed in the installed header has arrived (finish time and size taken from it); one with no sign after 48 hours is not finished; a recent one still waits',
    !!a && a.gv === '1.40.0' && a.size === 120 && a.fin === sentA + 30 * 60000 && a.arr >= now && !!b && !b.arr && !b.fin && s.wait.length === 1 && s.wait[0].id === 'kcccc',
    s
  );
  const row = await t.expand('claude');
  const panel = await row.locator('.asst-hist').textContent();
  check(
    'the Claude tool\'s part of the menu lists every request with its ID, times, size and where it stands',
    /kcccc.*Waiting\. About 30 min, plus/.test(panel) && /kaaaa.*120 lines changed.*Arrived with Kit 1\.40\.0, (1 hour|61 min) after it was sent \(finished after 30 min\)/.test(panel) && /kbbbb.*Not finished/.test(panel),
    panel
  );
  await row.locator('.asst-hist').scrollIntoViewIfNeeded();
  await t.shot('code-time-history.png');
  await t.closeMenu();
  await page.keyboard.press('Alt+Shift+M');
  await t.ui('.asst-win .asst-in').waitFor();
  await t.ui('.asst-win .asst-in').fill('How long will a new tool take?');
  await t.ui('.asst-win .asst-in').press('Enter');
  await t.wait(600);
  const sys = api.bodies[api.bodies.length - 1] || '';
  check(
    'the manual sent to Claude includes the history with an instruction to base new estimates on it',
    /PAST CLAUDE CODE REQUESTS/.test(sys) && /Base every new <estimate> on these/.test(sys) && /- kaaaa \\"Word counter\\": estimated 20-20; work 30 \(sent to finished\); arrived 6[01] after sending; 120 lines changed/.test(sys) && /- kbbbb \\"Wider menu\\": estimated 20-20; not finished/.test(sys),
    sys.slice(sys.indexOf('PAST CLAUDE'), sys.indexOf('PAST CLAUDE') + 900)
  );
  await page.keyboard.press('Alt+Shift+M');
  const row2 = await t.expand('claude');
  await row2.locator('.asst-hist button', { hasText: 'Clear history' }).click();
  await t.wait(150);
  const cleared = t.saved('kit:codetimes', {});
  check('Clear history forgets every request', (cleared.wait || []).length === 0 && (cleared.done || []).length === 0 && /None yet/.test(await t.row('claude').locator('.asst-hist').textContent()), cleared);
  await t.done();
}
