// Kit 1.39.0: Claude Code by default in the Claude chat (a "Make tools here instead of Claude Code" box under the
// message box), and a time estimate on every Claude Code card. Kit 1.40.0: every request has an ID; "// @kit-done"
// lines in Kit's header (its own, and the published copy's, read by the Update notice) say when Claude Code finished
// it; the last 20 records go into Claude's manual and the Claude tool's part of the menu, and correct new estimates.
//   Run:  NODE_PATH=/opt/node22/lib/node_modules node test/code-time.test.js
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Ct7'.repeat(12);
const J = JSON.stringify;
const ADDR = 'https://raw.githubusercontent.com/test-owner/kit/main/kit.user.js';
const reply = (text) => ({ status: 200, body: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } } });
const ASK = (request, lo, hi) => 'That goes to Claude Code.\n<kit-code-request><summary>A change.</summary><request>' + request + '</request>' + (lo ? '<estimate low="' + lo + '" high="' + hi + '"/>' : '') + '</kit-code-request>';
const REQ_A = 'Add a word counter tool that shows how many words the page has in a small badge.';
const REQ_B = 'Make the Kit menu forty pixels wider so long tool names fit on one line.';
const REQ_C = 'Add a small clock tool in the corner of every page that shows the time.';
// The ID Kit gives a request (as asstCodeId in 20-assistant.js): "k" and four characters from its plain words.
const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 3000);
const idOf = (s) => {
  let x = 0x811c9dc5;
  const k = plain(s);
  for (let i = 0; i < k.length; i++) x = Math.imul(x ^ k.charCodeAt(i), 0x01000193) >>> 0;
  return 'k' + (x % 1679616).toString(36).padStart(4, '0');
};
const utc = (ms) => new Date(ms).toISOString().slice(0, 16) + 'Z';
const NOW = Date.now();
const SENT_B = NOW - 50 * 60000; // sent 50 minutes ago with an older Kit; this Kit's header says it finished 30 minutes later
const SENT_C = NOW - 20 * 60000; // sent 20 minutes ago; only the published (not yet installed) Kit says it is done
const META = '// ==UserScript==\n// @name         Kit\n// @version      1.40.0\n// @kit-done ' + idOf(REQ_B) + ' ' + utc(SENT_B + 30 * 60000) + ' 120\n// ==/UserScript==\n';
const PUBLISHED =
  '// ==UserScript==\n// @name         Kit\n// @version      1.41.0\n// @kit-done ' + idOf(REQ_C) + ' ' + utc(SENT_C + 10 * 60000) + ' 40\n' +
  '// @kit-done kzzzz 2026-01-01T00:00Z; window.__ran = 1\n// @kit-done <b>kyyyy</b> 2026-01-01T00:00Z\n// ==/UserScript==\n// @kit-done kxxxx 2026-01-01T00:00Z\nwindow.__ran = 1;\n';

(async () => {
  const api = { queue: [], bodies: [] };
  let publish = false; // the published copy is only "online" from step 4 on
  const t = await launch({
    tools: ['updates'],
    sandbox: true,
    gmInfo: { script: { version: '1.40.0', updateURL: ADDR }, scriptMetaStr: META },
    GM: { 'kit:ai': J({ key: KEY }), 'kit:settings': J({ v: 1, pausedSites: [], tools: { updates: { opts: { every: '30' } } } }) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        api.bodies.push(request.postData() || '');
        return api.queue.shift() || reply('(nothing scripted)');
      }
      if (url.href === ADDR) return publish ? { status: 200, body: PUBLISHED } : { status: 404, body: '' };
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
  const recs = () => (t.saved('kit:codetimes', {}).recs || []);

  await page.goto('http://site.test/');
  await open();

  // 1. Off by default: the instructions send new tools and tool changes to Claude Code, and the card estimates.
  const offAtFirst = !(await box.isChecked()) && /Make tools here instead of Claude Code/.test(await ui('.asst-under').textContent());
  await say('Make me a word counter', ASK(REQ_A, 20, 30));
  const sys1 = last();
  const est1 = await card().locator('.asst-est').textContent();
  check(
    'the box is off by default; the instructions then ask for Claude Code requests (with an estimate based on past requests) instead of tools made here; the card shows the estimate with the 30-minute update check',
    offAtFirst && /NEW TOOLS AND CHANGES TO TOOLS GO TO CLAUDE CODE/.test(sys1) && !/<kit-tool><name>/.test(sys1) && /<estimate low=\\"20\\" high=\\"40\\"\/>/.test(sys1) && /how many past requests you based it on/.test(sys1) && est1 === 'About 20–30 min, plus up to 30 min for the update check',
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

  // 3. The request text names its ID and asks for the @kit-done line; sending writes a record.
  const href = decodeURIComponent(await card().locator('a').getAttribute('href'));
  await card().locator('a').click();
  await t.wait(250);
  const a = recs()[0] || {};
  check(
    'the request text names its ID and asks Claude Code for a "@kit-done" line; pressing the button records the ID, summary, estimate, time, version and update interval',
    href.includes('Kit request ID: ' + idOf(REQ_A)) && href.includes('// @kit-done ' + idOf(REQ_A) + ' <finish time in UTC') && recs().length === 1 &&
      a.id === idOf(REQ_A) && a.s === 'A change.' && a.lo === 20 && a.hi === 30 && a.u === 30 && a.v === '1.40.0' && a.at > NOW - 60000 && !a.fin && !a.arr,
    { href: href.slice(-400), recs: recs() }
  );

  // 4. History: two old requests that took twice their estimate, one 3 days old that never finished, B (sent with an
  //    older Kit; this Kit's header says it finished) and C (only the published copy, read by the Update notice, says
  //    so). After a reload B has arrived, C is finished but not here, and new estimates are corrected.
  const old = (n) => ({ id: 'kold' + n, s: 'Old request ' + n, lo: 20, hi: 20, at: NOW - 86400000, v: '1.30.0', u: 30, fin: NOW - 86400000 + 40 * 60000, arr: NOW - 86400000 + 50 * 60000, gv: '1.31.0' });
  const seeded = [
    old(1),
    old(2),
    { id: 'kstal', s: 'A request that never came', lo: 10, hi: 20, at: NOW - 3 * 86400000, v: '1.35.0', u: 30 },
    { id: idOf(REQ_B), s: 'Wider menu', lo: 20, hi: 20, at: SENT_B, v: '1.0.0', u: 30 },
    { id: idOf(REQ_C), s: 'Clock', lo: 10, hi: 10, at: SENT_C, v: '1.40.0', u: 30 },
  ].concat(recs());
  t.GM['kit:codetimes'] = J({ recs: seeded });
  t.GM['kit:data:updates'] = J({ lastCheck: 0 });
  publish = true;
  await page.reload();
  await t.wait(3400);
  const after = recs();
  const B = after.find((r) => r.id === idOf(REQ_B)) || {};
  const C = after.find((r) => r.id === idOf(REQ_C)) || {};
  const upd = t.saved('kit:data:updates', {}).done || {};
  await open();
  await say('Wider menu please', ASK(REQ_B, 20, 20));
  const arrived = await card().locator('.asst-est').textContent();
  await say('And a clock tool', ASK(REQ_C, 10, 10));
  const finished = await card().locator('.asst-est').textContent();
  await say('And a timer', ASK('Add a kitchen timer tool with a start button and a bell when the time is up.', 10, 20));
  const learned = await card().locator('.asst-est').textContent();
  check(
    'B is finished (its time and size from this Kit\'s header) and arrived; C is finished from the published copy\'s line (other lines there are ignored) but not here yet; cards say so, and a new estimate is corrected by the average past error',
    B.fin === Math.floor((SENT_B + 30 * 60000) / 60000) * 60000 && B.n === 120 && B.gv === '1.40.0' && B.arr >= NOW &&
      C.fin === Math.floor((SENT_C + 10 * 60000) / 60000) * 60000 && C.n === 40 && !C.arr && upd.v === '1.41.0' && J(Object.keys(upd.ids || {})) === J([idOf(REQ_C)]) &&
      /^Arrived with Kit 1\.40\.0: Claude Code took (29|30) min, 5\d min in all$/.test(arrived) && /^Claude Code finished it (9|10|11) min after it was sent; it arrives with the next update$/.test(finished) &&
      learned === 'About 15–30 min, plus up to 30 min for the update check (based on your last 4 requests)' && !(await page.evaluate(() => window.__ran)),
    { after, upd, arrived, finished, learned }
  );

  // 5. Claude's manual lists the history; the menu's Claude part lists it too, with "Clear history".
  const sys5 = (() => {
    const sys = JSON.parse(last()).system;
    return Array.isArray(sys) ? sys.map((x) => x.text).join('\n') : String(sys);
  })();
  const row = await t.expand('claude');
  const items = row.locator('.asst-times-item');
  const listText = await row.locator('.asst-times').textContent();
  await row.locator('.asst-times').scrollIntoViewIfNeeded();
  await t.shot('code-time-history.png');
  const manualOk =
    sys5.includes('PAST CLAUDE CODE REQUESTS') && sys5.includes('"Wider menu" (' + idOf(REQ_B) + '): estimate 20 min; Claude Code took ') && /reached the person after 5\d min in all; 120 lines of Kit changed/.test(sys5) &&
    sys5.includes('"A request that never came" (kstal): estimate 10–20 min; not finished.') && sys5.includes('"Old request 1" (kold1): estimate 20 min; Claude Code took 40 min; reached the person after 50 min in all.');
  const shown = (await items.count()) === 6 && /estimate 10–20 min; not finished(?! yet)/i.test(listText) && /reached you after 5\d min in all; 120 lines of Kit changed/.test(listText) && /Claude Code requests/.test(listText);
  await row.locator('button', { hasText: 'Clear history' }).click();
  await t.wait(150);
  check('Claude\'s manual lists past requests (estimate, Claude Code time, total time, "not finished"); the Claude tool\'s part of the menu lists them and "Clear history" empties it', manualOk && shown && recs().length === 0 && (await t.row('claude').locator('.asst-times-item').count()) === 0, { manualOk, shown, listText, sys: sys5.slice(sys5.indexOf('PAST CLAUDE'), sys5.indexOf('PAST CLAUDE') + 900) });

  // 6. Chats lists the estimate too (the history is empty now, so it is the plain estimate).
  await t.closeMenu();
  await ui('.asst-head button', { hasText: 'Chats' }).click();
  await t.wait(100);
  const line = await ui('.asst-chat-code').first().textContent();
  check('Chats shows the Claude Code request with its estimate', /^Claude Code request sent .+\. (Not timed|About \d+–\d+ min, plus up to 30 min for the update check)/.test(line), line);
  await t.done();
})();
