// Update notice: Kit tells the owner when a newer version is published.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/updates.test.js
const { launch } = require('./harness');

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>News</title></head><body><h1>News</h1><p>Some text.</p></body></html>`;
const ADDR = 'https://raw.githubusercontent.com/test-owner/kit/main/kit.user.js';
const HOOK = { name: 'hook', code: '    window.__asst = { manual: asstManual };\n' }; // test only: read the chat's manual
const KEY = 'kit:data:updates';

// The published script as the "server" has it. Script text after the header must never run; a second @version
// line past the first 4,096 characters must never count.
let remote = '1.20.5';
const published = () =>
  '// ==UserScript==\n// @name         Kit\n// @version      ' + remote + '\n// ==/UserScript==\n' +
  'window.__ran = 1; document.title = "ran";\n' + '/* ' + 'x'.repeat(5000) + ' */\n// @version 9.9.9\n';

(async () => {
  const asked = [];
  const t = await launch({
    tools: ['updates'],
    extra: [HOOK],
    gmInfo: { script: { version: '1.21.0', updateURL: ADDR } },
    route: (url, request) => {
      if (request && request.gm && url.href === ADDR) {
        asked.push({ method: request.method(), headers: request.headers() });
        return { status: 200, body: published() };
      }
      return /\.test$/.test(url.hostname) ? PAGE : null;
    },
  });
  const { page, check } = t;
  const ready = (list) => list.filter((x) => /is ready/.test(x));
  const saved = () => JSON.parse(t.GM[KEY] || '{}');
  const reseed = (fn) => {
    const d = saved();
    fn(d);
    t.GM[KEY] = JSON.stringify(d);
  };

  // Older version published: one request, nothing shown. A second tab within the interval asks nothing.
  await page.goto('http://news.test/');
  await t.wait(3300);
  const page2 = await t.context.newPage();
  await page2.goto('http://news.test/other');
  await t.wait(3300);
  check('the check runs once per interval across two tabs, and an older version shows nothing', asked.length === 1 && ready(await t.toasts()).length === 0 && ready(await page2.locator('kit=.toast').allTextContents()).length === 0 && saved().latest === '1.20.5', { asked: asked.length, data: saved() });

  // Equal version, asked for by hand: says up to date, shows no Update.
  remote = '1.21.0';
  await t.expand('updates');
  await t.row('updates').locator('[data-action="check"]').click();
  await t.wait(400);
  const eq = await t.toasts();
  check('an equal version shows no message; "check now" says Kit is up to date', eq.includes('Kit is up to date (1.21.0)') && ready(eq).length === 0 && (await t.ui('[data-updates]').count()) === 0, eq);
  await t.closeMenu();

  // Newer version: the interval has passed (as if 15 minutes went by) and the page is opened again.
  remote = '1.22.0';
  reseed((d) => { d.lastCheck = 0; d.shownAt = 0; });
  await page.goto('http://news.test/');
  await t.wait(3300);
  const msg = await t.toasts();
  await t.openMenu();
  await t.wait(150);
  await t.shot('updates-message.png');
  const line = await t.ui('[data-updates]').textContent().catch(() => null);
  await t.ui('.toast button', { hasText: 'Update' }).click();
  await t.wait(200);
  const tab = t.events.filter((e) => e.type === 'tab').pop();
  check('a newer version shows "Kit 1.22.0 is ready (you have 1.21.0)", and Update opens the update address', msg.some((x) => x.startsWith('Kit 1.22.0 is ready (you have 1.21.0)')) && !!tab && tab.url === ADDR && /Kit 1\.22\.0 is ready/.test(line || ''), { msg, tab, line });

  // The menu header shows the installed version; the chat's manual carries it in one line.
  const ver = ((await t.ui('.kitver').textContent()) || '').replace('Kit version ', '');
  const manual = await page.evaluate(() => window.__asst.manual(0));
  check('the menu header shows the version and the chat manual line holds it', ver === '1.21.0' && manual.split('\n').some((l) => l.startsWith('Kit version: ' + ver)) && manual.split('\n').includes('TOOL updates "Update notice"'), { ver, line: manual.split('\n').slice(0, 3) });
  await t.closeMenu();

  // "Later" hides it for that version: the next check finds it again and shows nothing.
  reseed((d) => { d.lastCheck = 0; d.shownAt = 0; });
  await page.goto('http://news.test/');
  await t.wait(3300);
  const before = ready(await t.toasts()).length;
  await t.ui('.toast button', { hasText: 'Later' }).click();
  await t.wait(150);
  const n = asked.length;
  reseed((d) => { d.lastCheck = 0; d.shownAt = 0; });
  await page.goto('http://news.test/');
  await t.wait(3300);
  check('"Later" hides the message for that version', before === 1 && asked.length === n + 1 && ready(await t.toasts()).length === 0 && saved().later && saved().later.v === '1.22.0', { before, asked: asked.length - n, data: saved() });

  // Safety: the request carries no cookies and asks for the first 4,096 bytes; nothing in the answer ran or was kept.
  const api = t.events.filter((e) => e.type === 'api');
  const ran = (await page.evaluate(() => window.__ran)) === undefined && (await page2.evaluate(() => window.__ran)) === undefined && (await page.title()) === 'News';
  const keys = Object.keys(saved()).sort().join(',');
  check('the request is anonymous with the Range header, and script text in the reply is never run or kept', api.length === asked.length && api.every((e) => e.url === ADDR && e.method === 'GET' && e.anonymous === true && e.headers.Range === 'bytes=0-4095' && e.body === null) && ran && saved().latest === '1.22.0' && keys === 'by,done,lastCheck,later,latest,shownAt' && JSON.stringify(saved().done) === '{"v":"1.22.0","ids":{}}' && !t.events.some((e) => e.type === 'element' && /__ran|9\.9\.9/.test(e.text)), { api: api.slice(-1), ran, keys });

  await page2.close();
  await t.done();
})();
