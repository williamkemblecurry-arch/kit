// Kit 1.39.0: Claude Code by default in the Claude chat (a "Make tools here instead of Claude Code" box under the
// message box), and a time estimate on every Claude Code card that learns from how long past requests took.
//   Run:  NODE_PATH=/opt/node22/lib/node_modules node test/code-time.test.js
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Ct7'.repeat(12);
const J = JSON.stringify;
const reply = (text) => ({ status: 200, body: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } } });
const ASK = (request, est) => 'That goes to Claude Code.\n<kit-code-request><summary>A change.</summary><request>' + request + '</request>' + (est ? '<estimate>' + est + '</estimate>' : '') + '</kit-code-request>';
const REQ_A = 'Add a word counter tool that shows how many words the page has in a small badge.';
const REQ_B = 'Make the Kit menu forty pixels wider so long tool names fit on one line.';
const key300 = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 300);

(async () => {
  const api = { queue: [], bodies: [] };
  const t = await launch({
    tools: ['updates'],
    sandbox: true,
    GM: { 'kit:ai': J({ key: KEY }), 'kit:settings': J({ v: 1, pausedSites: [], tools: { updates: { opts: { every: '30' } } } }) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        api.bodies.push(request.postData() || '');
        return api.queue.shift() || reply('(nothing scripted)');
      }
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
    after.done.length === 3 && after.done[2].k === key300(REQ_B) && after.done[2].took >= 50 * 60000 && after.wait.length === 1 &&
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
  await t.done();
})();
