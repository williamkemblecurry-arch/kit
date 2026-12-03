// Kit 1.36.0: a "Change Kit itself" card is marked as sent once its button is pressed, the mark is kept in the saved
// chat, and a new card asking for the same thing says when it was sent.
//   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/code-sent.test.js
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Cs5'.repeat(12);
const J = JSON.stringify;
const reply = (text) => ({ status: 200, body: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } } });
const ASK = (request) => 'That is a change to Kit itself.\n<kit-code-request><summary>Wider menu.</summary><request>' + request + '</request></kit-code-request>';
const REQ = 'Make the Kit menu forty pixels wider so long tool names fit on one line.';

(async () => {
  const api = { queue: [] };
  const t = await launch({
    tools: ['clean-links'],
    sandbox: true,
    GM: { 'kit:ai': J({ key: KEY }) },
    route: (url) => {
      if (url.hostname === 'api.anthropic.com') return api.queue.shift() || reply('(nothing scripted)');
      return /\.test$/.test(url.hostname) ? '<!doctype html><html><head><title>Plain</title></head><body><p>Hello</p></body></html>' : null;
    },
  });
  const { page, check } = t;
  const popups = [];
  t.context.on('page', (p) => {
    popups.push(p.url());
    p.close().catch(() => {});
  });
  const ui = (sel, o) => page.locator('kit=' + sel, o);
  const input = ui('.asst-win .asst-in');
  const chats = () => t.saved('kit:chats', { chats: [] }).chats;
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

  await page.goto('http://site.test/');
  await open();
  await say('Make the menu wider', ASK(REQ));
  const before = await card().locator('a').textContent();
  const href = await card().locator('a').getAttribute('href');
  await card().locator('a').click();
  await t.wait(250);
  const saved = chats()[0];
  check(
    'pressing the button opens Claude Code, marks the card as sent with the time, and keeps the mark in the saved chat',
    before === 'Open in Claude Code' && popups.length === 1 && /^https:\/\/claude\.ai\/code\?prompt=/.test(popups[0]) &&
      /Sent to Claude Code ✓ \S/.test(await card().textContent()) && (await card().getAttribute('class')).includes('sent') &&
      (await card().locator('a').textContent()) === 'Send again' && (await card().locator('a').getAttribute('href')) === href &&
      saved && Array.isArray(saved.sent) && saved.sent.length === 1 && saved.sent[0].k.startsWith('make the kit menu forty') && saved.sent[0].at > 0,
    { before, popups, saved }
  );

  // Send again still opens it, and the mark stays (one entry, a newer time).
  await card().locator('a', { hasText: 'Send again' }).click();
  await t.wait(250);
  check('Send again opens Claude Code once more and keeps one mark', popups.length === 2 && chats()[0].sent.length === 1 && chats()[0].sent[0].at >= saved.sent[0].at, chats()[0].sent);

  // A reload, and a chat in a new tab: the old card is still marked; a new card with the same request says so.
  await page.reload();
  await open();
  const markedAfterReload = /Sent to Claude Code ✓/.test(await card().textContent()) && (await card().locator('a').textContent()) === 'Send again';
  await ui('.asst-tab-new').click();
  await say('Could the menu be wider?', ASK(REQ));
  const same = await card().textContent();
  await ui('.asst-tab-new').click();
  await say('Something close', ASK('Please make the Kit menu forty pixels wider so long tool names fit on one line.'));
  const alike = await card().textContent();
  await ui('.asst-tab-new').click();
  await say('Something else', ASK('Add a dark theme to the Video notes panel with a softer grey background.'));
  const other = await card().textContent();
  check(
    'after a reload the mark is still there; a new card asking the same (or nearly the same) thing says when it was sent, and a different one does not',
    markedAfterReload && /You already sent this on \S/.test(same) && !/Sent to Claude Code/.test(same) && /You sent a request very like this on \S/.test(alike) && !/already sent|very like/.test(other),
    { markedAfterReload, same, alike, other }
  );

  // Switching tabs and opening the chat from Chats: the first chat's card is still marked.
  await ui('.asst-tab-name').first().click();
  await t.wait(80);
  const inTab = /Sent to Claude Code ✓/.test(await card().textContent());
  await ui('.asst-tab-x').first().click();
  await t.wait(80);
  await ui('.asst-head button', { hasText: 'Chats' }).click();
  await t.wait(80);
  await ui('.asst-chat-open', { hasText: 'Make the menu wider' }).click();
  await t.wait(120);
  check('the mark is there when switching tabs and when the chat is opened again from Chats', inTab && /Sent to Claude Code ✓/.test(await card().textContent()) && (await card().locator('a').textContent()) === 'Send again');
  await t.shot('code-sent.png');
  await t.done();
})();
