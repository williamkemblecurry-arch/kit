// Kit 1.30.0: your own tools may ask Claude with kit.ask(prompt, { model, system }), once you allow each one in its
// Settings box. Kit holds the key and asks; the tool and the page never see it.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/tool-ask.test.js
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Ask7'.repeat(10);
const J = JSON.stringify;
// The page plays a curious site: it writes down every "kit…" event that goes through dispatchEvent.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Lecture</title><script>
  window.__seen = [];
  const real = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (e) { if (e instanceof CustomEvent && /^kit/.test(e.type)) window.__seen.push(String(e.detail)); return real.call(this, e); };
</script></head><body><h1>Lecture</h1></body></html>`;

// A stand-in for the Transcriber: asks once as it starts, and again from its button.
const code = (who) =>
  [
    `window.__ans = window.__ans || {}; window.__ans.${who} = [];`,
    `const go = (p, o) => kit.ask(p, o).then((t) => window.__ans.${who}.push(['ok', t]), (e) => window.__ans.${who}.push(['err', e.message]));`,
    `go('hello from ${who}');`,
    `kit.onAction('check', () => go('Check this transcript: helo wrld', { model: 'haiku', system: 'Find transcription mistakes.' }));`,
  ].join('\n');
const TOOLS = [
  { id: 'tr1', name: 'Transcriber', summary: 'Writes down what is said.', code: code('tr'), on: true, sites: ['*'], at: 2, actions: [{ id: 'check', label: 'Check for mistakes' }] },
  { id: 'ot1', name: 'Other', summary: 'Not allowed to ask.', code: code('ot'), on: true, sites: ['*'], at: 1 },
];
const reply = (text) => ({ status: 200, body: { id: 'msg_t', type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } } });

(async () => {
  const api = { calls: [] };
  const t = await launch({
    tools: ['clean-links'],
    sandbox: true,
    GM: { 'kit:custom': J(TOOLS), 'kit:ai': J({ key: KEY }) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        api.calls.push({ headers: request.headers(), raw: request.postData() || '', body: JSON.parse(request.postData() || 'null') });
        return reply('Line 1: "helo wrld" should be "hello world".');
      }
      return /\.test$/.test(url.hostname) ? PAGE : null;
    },
  });
  const { page, check } = t;
  const ans = () => page.evaluate(() => window.__ans || {});
  const until = async (fn, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await fn()) return true;
      await t.wait(40);
    }
    return false;
  };
  const crow = (name) => t.ui('.tool.custom', { hasText: name }).first();
  const expand = async (name) => {
    await t.openMenu();
    if (!(await crow(name).getAttribute('class')).includes('open')) await crow(name).locator('.tmain').click();
    await t.wait(80);
  };
  const settingsTool = (id) => (t.settings().tools || {})['user-' + id] || {};

  // 1. Not allowed yet: both tools' first questions are refused in plain words, and nothing is sent to Claude.
  await page.goto('http://lecture.test/');
  await until(async () => ((await ans()).tr || []).length && ((await ans()).ot || []).length, 3000);
  const a1 = await ans();
  await expand('Transcriber');
  const sw = crow('Transcriber').locator('[data-may-ask] .sw');
  check('[ask] until allowed, kit.ask is refused with a plain reason, nothing goes to Claude, and the Settings box shows "May ask Claude" switched off',
    a1.tr.length === 1 && a1.tr[0][0] === 'err' && /may not ask Claude yet.*Settings box/.test(a1.tr[0][1]) && a1.ot[0][0] === 'err' && api.calls.length === 0 &&
      (await sw.getAttribute('aria-checked')) === 'false',
    { a1, calls: api.calls.length });

  // 2. Allowed with a real click: the tool's question goes out with the key only in the Authorization line, and the answer comes back.
  await sw.click();
  await t.wait(150);
  await crow('Transcriber').locator('button[data-action="check"]').click();
  await until(async () => (await ans()).tr.length === 2, 3000);
  const a2 = await ans();
  const c = api.calls[0] || { body: {}, headers: {}, raw: '' };
  const seen = await page.evaluate(() => window.__seen.join('\n'));
  check('[ask] once allowed, kit.ask returns Claude\'s answer; the request holds only the tool\'s instruction and question, with the model it chose',
    settingsTool('tr1').claude === true && a2.tr[1][0] === 'ok' && a2.tr[1][1] === 'Line 1: "helo wrld" should be "hello world".' && api.calls.length === 1 &&
      c.body.model === 'claude-haiku-5-5' && c.body.system === 'Find transcription mistakes.' && J(c.body.messages) === J([{ role: 'user', content: 'Check this transcript: helo wrld' }]),
    { a2, body: c.body, claude: settingsTool('tr1') });
  check('[key] the key is only in the Authorization line: never in the request body, the events the page can see, the tool\'s saved values or the answer',
    c.headers.authorization === 'Bearer ' + KEY && !c.raw.includes(KEY) && seen.includes('"t":"ask"') && !seen.includes(KEY) &&
      !J(a2).includes(KEY) && !J(t.settings()).includes(KEY) && !J(t.saved('kit:custom', [])).includes(KEY),
    { auth: c.headers.authorization === 'Bearer ' + KEY });
  await t.openMenu();
  await expand('Transcriber');
  check('[ask] its Settings box says it asks with your key and how often it asked on this page',
    /asks with your key, which it never sees/.test(await crow('Transcriber').locator('.tset').textContent()) && /Asked 1 time on this page/.test(await crow('Transcriber').locator('.tset').textContent()));
  await t.shot('tool-ask-settings.png');

  // 3. The other tool is still refused (approval is per tool), and switching it back off refuses the Transcriber again.
  await crow('Transcriber').locator('[data-may-ask] .sw').click();
  await t.wait(150);
  await crow('Transcriber').locator('button[data-action="check"]').click();
  await until(async () => (await ans()).tr.length === 3, 3000);
  const a3 = await ans();
  check('[ask] switched back off, the next question is refused and nothing more goes to Claude; the other tool was never allowed',
    settingsTool('tr1').claude === false && a3.tr[2][0] === 'err' && /may not ask Claude yet/.test(a3.tr[2][1]) && api.calls.length === 1 && settingsTool('ot1').claude === undefined,
    { a3, calls: api.calls.length });

  await t.done();
})();
