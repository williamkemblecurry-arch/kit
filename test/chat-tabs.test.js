// Tabs in the Claude chat (Kit 1.27.0): several chats open at once, like a web browser's tabs.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/chat-tabs.test.js
// The API is not real here: every request to api.anthropic.com is answered by this file's route callback, and a
// streamed answer is handed over in pieces by the harness (route result { chunks, gap }).
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Tb5'.repeat(12);
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body><main><h1>Shop</h1><p>Some words</p></main></body></html>';
const J = JSON.stringify;
const sse = (o) => 'event: ' + o.type + '\ndata: ' + J(o) + '\n\n';
function stream(parts, gap) {
  const chunks = [sse({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 1, output_tokens: 1 } } }), sse({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })];
  for (const p of parts) chunks.push(sse({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } }));
  chunks.push(sse({ type: 'content_block_stop', index: 0 }) + sse({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }) + sse({ type: 'message_stop' }));
  return { status: 200, chunks, gap };
}
const reply = (text) => ({ status: 200, body: { id: 'm', type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } } });

// A long saved chat to start from, so its tab has somewhere to scroll.
const items = [];
for (let i = 0; i < 20; i++) items.push({ role: 'user', text: 'question ' + i, at: 1 }, { role: 'assistant', text: 'answer ' + i + ' '.padEnd(300, 'z'), at: 1 });
const STORE = J({ current: 'oldchat', chats: [{ id: 'oldchat', title: 'An old long chat', at: 1, updated: 1, site: 'shop.test', items }] });

(async () => {
  const api = { queue: [] };
  const t = await launch({
    tools: ['clean-links'],
    sandbox: true,
    GM: { 'kit:ai': J({ key: KEY }), 'kit:chats': STORE },
    route: (url) => {
      if (url.hostname === 'api.anthropic.com') return api.queue.shift() || reply('(no reply was scripted)');
      return /\.test$/.test(url.hostname) ? PAGE : null;
    },
  });
  const { page, check } = t;
  const ui = (sel, o) => page.locator('kit=' + sel, o);
  const input = ui('.asst-win .asst-in');
  const tabs = () => ui('.asst-tab .asst-tab-text').allTextContents();
  const front = () => ui('.asst-tab.on .asst-tab-text').textContent();
  const tab = (text) => ui('.asst-tab', { hasText: text });
  const chats = () => t.saved('kit:chats', { current: null, open: [], chats: [] });
  const bodyTop = () => page.evaluate(() => window.__kitRoot.querySelector('.asst-body').scrollTop);
  const open = async () => {
    await page.keyboard.press('Alt+Shift+M');
    await input.waitFor();
  };

  await page.goto('http://shop.test/');
  await open();

  // 1. The saved chat is the one tab; + starts a new chat in a new tab, titled from its first message.
  const first = await tabs();
  await ui('.asst-tab-new').click();
  const fresh = (await tabs()).length === 2 && (await front()) === 'New chat' && (await ui('.asst-msg.hello').count()) === 1 && (await input.inputValue()) === '';
  api.queue.push(reply('Second answer.'));
  await input.fill('A second question about colours');
  await input.press('Enter');
  await page.waitForFunction(() => !window.__kitRoot.querySelector('.asst-msg.dim'));
  await t.wait(60);
  const s1 = chats();
  check('+ opens a new chat in a new tab, titled from its first message, and the open tabs are saved', J(first) === '["An old long chat"]' && fresh && J(await tabs()) === J(['An old long chat', 'A second question about colours']) && s1.open.length === 2 && s1.open[0] === 'oldchat' && s1.current === s1.open[1] && s1.chats.length === 2, J({ first, tabs: await tabs(), s1: { open: s1.open, current: s1.current } }));

  // 2. Switching tabs keeps each one's scroll position and its words typed but not sent.
  await tab('An old long chat').locator('.asst-tab-name').click();
  await page.evaluate(() => (window.__kitRoot.querySelector('.asst-body').scrollTop = 333));
  await input.fill('half typed in the old chat');
  await tab('A second question').locator('.asst-tab-name').click();
  const otherBox = await input.inputValue();
  const otherMsgs = await ui('.asst-msg.me').allTextContents();
  await tab('An old long chat').locator('.asst-tab-name').click();
  const top = await bodyTop();
  check('switching tabs shows each chat, and keeps its scroll position and unsent words', otherBox === '' && J(otherMsgs) === '["A second question about colours"]' && (await input.inputValue()) === 'half typed in the old chat' && Math.abs(top - 333) <= 2, J({ otherBox, otherMsgs, top }));

  // 3. A reply still arriving keeps going while another tab is in front, and its tab shows a dot until looked at.
  await input.fill('tell me a story');
  api.queue.push(stream(['Once ', 'upon ', 'a ', 'time ', 'it ended.'], 120));
  await input.press('Enter');
  await t.wait(150);
  await tab('A second question').locator('.asst-tab-name').click();
  const backButton = await ui('.asst-foot .b.acc').textContent(); // this tab has no reply on its way: Send, not Stop
  await page.waitForFunction(() => window.__kitRoot.querySelector('.asst-tab.unread'));
  await t.wait(900);
  const saved = chats().chats.find((c) => c.id === 'oldchat');
  const dotBefore = await tab('An old long chat').locator('.asst-dot').count();
  await tab('An old long chat').locator('.asst-tab-name').click();
  const lastReply = (await ui('.asst-msg.claude:not(.dim)').allTextContents()).pop();
  check('a reply keeps arriving in a tab behind, is saved, and its tab shows a dot until you look', backButton === 'Send' && dotBefore === 1 && saved.items.length === 42 && saved.items[41].text === 'Once upon a time it ended.' && /Once upon a time it ended\.$/.test(lastReply) && (await ui('.asst-tab.unread').count()) === 0, J({ backButton, dotBefore, n: saved.items.length, lastReply }));

  // 4. Closing a tab only closes it; Chats opens it again in a new tab, or goes to its tab if it is open.
  await tab('A second question').locator('.asst-tab-x').click();
  const afterClose = await tabs();
  const stillSaved = chats().chats.length === 2 && chats().open.length === 1;
  await ui('.asst-head button', { hasText: 'Chats' }).click();
  await ui('.asst-chat-open', { hasText: 'A second question' }).click();
  await t.wait(60);
  const reopened = await tabs();
  const reMsgs = await ui('.asst-msg.me').allTextContents();
  await ui('.asst-head button', { hasText: 'Chats' }).click();
  await ui('.asst-chat-open', { hasText: 'An old long chat' }).click();
  await t.wait(60);
  check('closing a tab keeps the chat saved; Chats reopens it in a new tab, or switches to it if open', J(afterClose) === '["An old long chat"]' && stillSaved && J(reopened) === J(['An old long chat', 'A second question about colours']) && J(reMsgs) === '["A second question about colours"]' && (await tabs()).length === 2 && (await front()) === 'An old long chat', J({ afterClose, reopened, reMsgs }));

  // 5. Many tabs scroll sideways inside the window; after a reload the same tabs are open, the same one in front.
  for (let i = 0; i < 7; i++) await ui('.asst-tab-new').click();
  const row = await page.evaluate(() => {
    const r = window.__kitRoot.querySelector('.asst-tabs');
    const w = window.__kitRoot.querySelector('.asst-win');
    const on = window.__kitRoot.querySelector('.asst-tab.on').getBoundingClientRect();
    const box = r.getBoundingClientRect();
    return { scrolls: r.scrollWidth > r.clientWidth + 20, left: r.scrollLeft, fits: w.getBoundingClientRect().width <= 400, inView: on.left >= box.left - 1 && on.right <= box.right + 1 };
  });
  await t.shot('chat-tabs.png');
  await tab('A second question').locator('.asst-tab-name').click();
  const before = await tabs();
  await page.reload();
  await open();
  check('many tabs scroll sideways; after a reload the same tabs are open with the same one in front', row.scrolls && row.left > 0 && row.fits && row.inView && before.length === 9 && J(await tabs()) === J(before) && (await front()) === 'A second question about colours' && J(await ui('.asst-msg.me').allTextContents()) === '["A second question about colours"]', J({ row, before, after: await tabs() }));

  await t.done();
})();
