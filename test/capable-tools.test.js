// Kit 1.5.0: tools made by the chat can declare settings, shortcuts and buttons, talk to Kit through a small `kit`
// object, be updated from a card, and the chat can hand a change to Kit itself to Claude Code.
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Cp4'.repeat(12);
const J = JSON.stringify;
// The page plays a curious site: it writes down every "kit…" event that goes through dispatchEvent.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Capable tools</title><script>
  window.__seen = [];
  const real = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (e) { if (e instanceof CustomEvent && /^kit/.test(e.type)) window.__seen.push([e.type, String(e.detail)]); return real.call(this, e); };
</script></head><body><h1>Hello</h1><p>A plain page.</p></body></html>`;

const COUNTER = [
  'const b = document.body;',
  "b.setAttribute('data-speed', String(kit.options.speed));",
  "kit.onOptions((o) => b.setAttribute('data-speed', String(o.speed)));",
  "kit.onAction('mark', () => b.setAttribute('data-act', String(Number(b.getAttribute('data-act') || 0) + 1)));",
  "kit.onKey('go', () => b.setAttribute('data-key', String(Number(b.getAttribute('data-key') || 0) + 1)));",
  "kit.status('Ready on ' + location.hostname);",
  "kit.log('first line');",
  "kit.log('<b>bold?</b>');",
  'const seen = kit.data.get({ n: 0 });',
  "b.setAttribute('data-seen', String(seen.n));",
  'kit.data.set({ n: seen.n + 1, host: location.hostname });',
].join('\n');
const TOOLS = [
  {
    id: 'cnt1',
    name: 'Counter',
    summary: 'Counts presses.',
    code: COUNTER,
    on: true,
    sites: ['*'],
    at: 2,
    options: [{ id: 'speed', label: 'Speed', type: 'number', default: 2, min: 1, max: 5 }],
    keys: [{ id: 'go', label: 'Count one', combo: { code: 'KeyY', alt: true, shift: true } }],
    actions: [{ id: 'mark', label: 'Mark the page' }],
  },
  { id: 'qt1', name: 'Quiet', summary: 'Only says hello.', code: "kit.status('B here');", on: true, sites: ['*'], at: 1 },
];

const reply = (text) => ({ status: 200, body: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } } });

(async () => {
  const api = { calls: [], queue: [] };
  const t = await launch({
    tools: ['clean-links'],
    sandbox: true,
    GM: { 'kit:custom': J(TOOLS), 'kit:ai': J({ key: KEY }) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        api.calls.push(JSON.parse(request.postData() || 'null'));
        const next = api.queue.shift() || reply('(nothing scripted)');
        return { status: next.status, body: next.body };
      }
      return /\.test$/.test(url.hostname) ? PAGE : null;
    },
  });
  const { page, check } = t;
  const ui = t.ui;
  const attr = (name) => page.evaluate((n) => document.body.getAttribute(n), name);
  const custom = () => t.saved('kit:custom', []);
  const crow = (name) => ui('.tool.custom', { hasText: name }).first();
  const expand = async (name) => {
    await t.openMenu();
    if (!(await crow(name).getAttribute('class')).includes('open')) await crow(name).locator('.tmain').click();
    await t.wait(80);
  };

  await page.goto('http://site.test/');
  await t.wait(300);
  await expand('Counter');
  const row = crow('Counter');
  check(
    '[menu] the tool\'s section shows its setting, its shortcut, its button and the plain safety line',
    (await row.locator('.keychip').textContent()) === 'Alt+Shift+Y' && (await row.locator('input.num').inputValue()) === '2' && (await row.locator('button[data-action="mark"]').textContent()) === 'Mark the page' && /runs with the site, so the site could see or fake what passes between it and Kit\./.test(await row.locator('.asst-trust').textContent())
  );

  await row.locator('input.num').fill('4');
  await row.locator('input.num').press('Enter');
  await t.wait(150);
  check('[options] changing the setting is saved in Kit\'s settings and reaches the running tool', (await attr('data-speed')) === '4' && t.settings().tools['user-cnt1'].opts.speed === 4, [await attr('data-speed'), t.settings().tools['user-cnt1']]);

  await crow('Counter').locator('button[data-action="mark"]').click();
  await t.wait(80);
  await t.closeMenu();
  await page.keyboard.press('Alt+Shift+KeyY');
  await t.wait(80);
  check('[action and key] the button and the shortcut each reach the tool once', (await attr('data-act')) === '1' && (await attr('data-key')) === '1', [await attr('data-act'), await attr('data-key')]);

  await expand('Counter');
  await expand('Quiet');
  const log = crow('Counter').locator('.asst-tlog');
  check('[live] the status line and the logged lines show in the section, as plain text only', (await crow('Counter').locator('.asst-tstatus').textContent()) === 'Ready on site.test' && (await log.textContent()) === 'first line\n<b>bold?</b>' && (await log.locator('*').count()) === 0 && (await crow('Quiet').locator('.asst-tstatus').textContent()) === 'B here', [await crow('Counter').locator('.asst-tstatus').textContent(), await log.textContent(), await crow('Quiet').locator('.asst-tstatus').textContent()]);

  // The site plays an attacker that has learnt the Counter's channel and sends what it can think of.
  const before = { settings: t.GM['kit:settings'], custom: t.GM['kit:custom'] };
  await page.evaluate(() => {
    const out = window.__seen.find((x) => x[1].includes('Ready on'))[0];
    const send = (m) => window.dispatchEvent(new CustomEvent(out, { detail: JSON.stringify(m) }));
    send({ t: 'options', v: '{"speed":5}' });
    send({ t: 'settings', v: '{"pausedSites":["site.test"]}' });
    send({ t: 'code', v: 'alert(1)' });
    send({ t: 'status', v: 'FORGED', id: 'qt1' });
    send({ t: 'log', v: 'FORGED', tool: 'Quiet' });
    window.dispatchEvent(new CustomEvent('kitmadeupname', { detail: JSON.stringify({ t: 'status', v: 'FORGED' }) }));
  });
  await t.wait(400);
  check(
    '[forged] made-up messages change no setting and no tool, and put no text in another tool\'s section',
    t.GM['kit:settings'] === before.settings && t.GM['kit:custom'] === before.custom && (await crow('Quiet').locator('.asst-tstatus').textContent()) === 'B here' && !(await crow('Quiet').textContent()).includes('FORGED') && (await crow('Counter').locator('.asst-tlog').textContent()).endsWith('FORGED')
  );

  await t.wait(700); // the tool's data is saved half a second after it asks
  await page.reload();
  await t.wait(400);
  const second = await attr('data-seen');
  await page.goto('http://other.test/');
  await t.wait(400);
  check('[data] what the tool saved is there after a reload, and kept apart on another site', second === '1' && (await attr('data-seen')) === '0' && t.saved('kit:tooldata:cnt1:site.test', {}).host === 'site.test' && t.saved('kit:tooldata:cnt1:other.test', {}).n === 1, [second, await attr('data-seen'), t.GM['kit:tooldata:cnt1:site.test'], t.GM['kit:tooldata:cnt1:other.test']]);

  // An update from the chat: the request carries the tool's shape and code; the card says what changes.
  await page.goto('http://site.test/');
  await t.wait(300);
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(150);
  const say = async (text, answer) => {
    api.queue.push(reply(answer));
    await ui('.asst-win .asst-in').fill(text);
    await ui('.asst-win .asst-in').press('Enter');
    await t.wait(400);
  };
  await say('Rename the counter and call its setting pace', 'Here is the change.\n<kit-tool-update id="cnt1"><name>Counter two</name><options>[{"id":"speed","label":"Pace","type":"number","default":3,"min":1,"max":9}]</options><code>\nkit.status(\'v2\');\n</code></kit-tool-update>');
  const sys = api.calls[api.calls.length - 1].system;
  const card = ui('.asst-card.update').last();
  const cardText = await card.textContent();
  t.answer(true); // the tool runs on every website, so new code is asked about in the browser's own box
  await card.locator('button', { hasText: 'Update tool' }).click();
  await t.wait(150);
  const updated = custom()[0];
  await ui('.toast button', { hasText: 'Undo' }).last().click();
  await t.wait(150);
  check(
    '[update] the request carries the tool and its code; the card shows the change; Update tool replaces it and Undo brings the old one back',
    sys.includes('<your-tool id="cnt1">') && sys.includes("kit.onAction('mark'") && sys.includes('<kit-tool-update id="ID">') && /New name: Counter two/.test(cardText) && /Settings: Pace/.test(cardText) && /Code: a new version/.test(cardText) && t.dialogs.length === 1 && updated.name === 'Counter two' && updated.code === "kit.status('v2');" && updated.options[0].label === 'Pace' && custom()[0].name === 'Counter' && custom()[0].code === COUNTER && custom()[0].options[0].label === 'Speed',
    { cardText, updated, now: custom()[0].name, dialogs: t.dialogs }
  );

  await say('Make the Kit menu wider', 'That is a change to Kit itself.\n<kit-code-request><summary>Make the menu wider.</summary><request>Make Kit\'s menu 40 pixels wider.</request></kit-code-request>');
  const link = ui('.asst-card.code a', { hasText: 'Open in Claude Code' }).last();
  const want = 'https://claude.ai/code?prompt=' + encodeURIComponent("Make Kit's menu 40 pixels wider.\n\nSummary: Make the menu wider.\n\nKit version: " + require('fs').readFileSync(__dirname + '/../src/00-header.txt', 'utf8').match(/@version\s+(\S+)/)[1] + "\n\nFollow CLAUDE.md, test, then release.") + '&repositories=williamkemblecurry-arch/kit';
  check('[code request] the card says it changes Kit itself, and its link opens Claude Code in a new tab with the request written in', (await link.getAttribute('href')) === want && (await link.getAttribute('target')) === '_blank' && /reaches Tampermonkey after its next update check/.test(await ui('.asst-card.code').last().textContent()), await link.getAttribute('href'));

  // One picture: the tool's section with its settings and its live view.
  await page.keyboard.press('Alt+Shift+KeyM');
  await page.goto('http://site.test/');
  await t.wait(300);
  await expand('Counter');
  await crow('Counter').scrollIntoViewIfNeeded();
  await t.shot('capable-tools.png');
  await t.done();
})();
