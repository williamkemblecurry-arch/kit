// Saved chats in the Claude window.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/saved-chats.test.js
// The API is not real here: every request to api.anthropic.com is answered by this file's route callback.
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Qw4'.repeat(12);
const PAGE = (name) => `<!doctype html><html><head><meta charset="utf-8"><title>${name} page</title></head><body>
  <main><h1>${name}</h1><div id="target" class="promo-box PICKED-MARK">Promo text</div><p class="OUTLINE-MARK">Some words</p></main></body></html>`;
const reply = (text) => ({ status: 200, body: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } } });
const TOOL = 'Here is a tool for that.\n<kit-tool><name>Title copier</name><summary>Copies the title.</summary><code>\nconsole.log(document.title);\n</code></kit-tool>';
const J = JSON.stringify;

(async () => {
  const api = { calls: [], queue: [] };
  const t = await launch({
    tools: ['clean-links'],
    sandbox: true,
    GM: { 'kit:ai': J({ key: KEY }) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        api.calls.push(JSON.parse(request.postData() || 'null'));
        return api.queue.shift() || reply('(no reply was scripted)');
      }
      return /\.test$/.test(url.hostname) ? PAGE(url.hostname) : null;
    },
  });
  const { page, check } = t;
  const ui = (sel, o) => page.locator('kit=' + sel, o);
  const input = ui('.asst-win .asst-in');
  const chats = () => t.saved('kit:chats', { current: null, chats: [] });
  const current = () => chats().chats.find((c) => c.id === chats().current);
  const lastBody = () => api.calls[api.calls.length - 1];
  const open = async () => {
    await page.keyboard.press('Alt+Shift+M');
    await input.waitFor();
  };
  const send = async (text, answer) => {
    api.queue.push(reply(answer));
    await input.fill(text);
    await input.press('Enter');
    await page.waitForFunction(() => window.__kitRoot && !window.__kitRoot.querySelector('.asst-msg.dim'));
    await t.wait(60);
  };
  const showChats = async () => {
    if (!(await ui('.asst-card.chats').isVisible())) await ui('.asst-head button', { hasText: 'Chats' }).click();
    await t.wait(40);
  };
  const rows = () => ui('.asst-chat .asst-chat-title').allTextContents();

  // 1. A message and its reply are saved, as typed and as received.
  await page.goto('http://shop.test/');
  await open();
  await ui('.asst-win button', { hasText: 'Point at something' }).click();
  await page.click('#target');
  await t.wait(80);
  await send('Make a tool that copies the title\nplease', TOOL);
  const c1 = current();
  check('a sent message and its reply are saved as typed and as received', c1 && c1.items.length === 2 && c1.items[0].role === 'user' && c1.items[0].text === 'Make a tool that copies the title\nplease' && c1.items[1].role === 'assistant' && c1.items[1].text === TOOL && c1.title === 'Make a tool that copies the title please' && c1.site === 'shop.test', J(chats()));

  // 2. Only that: the request did carry the outline and the picked element, the saved value does not (nor the key).
  const raw = t.GM['kit:chats'] || '';
  const sent = J(lastBody());
  check('the saved chat holds no page outline, picked element, instructions or key', sent.includes('PICKED-MARK') && sent.includes('OUTLINE-MARK') && !/page-outline|picked-element|PICKED-MARK|OUTLINE-MARK|<request>/.test(raw) && !raw.includes(lastBody().system.slice(0, 60)) && !raw.includes(KEY), raw.slice(0, 300));
  const liveAdd = await ui('.asst-card.tool button', { hasText: 'Add to my tools' }).count();

  // 3. After a reload the conversation is there, and its proposal card is read-only (its code can still be read).
  await page.reload();
  await open();
  const oldCard = ui('.asst-card.tool').last();
  await oldCard.locator('button', { hasText: 'View code' }).click();
  const oldButtons = await oldCard.locator('button').allTextContents();
  check(
    'after a reload the chat is back and an old proposal card is read-only, its code still viewable',
    liveAdd === 1 && (await ui('.asst-msg.me').allTextContents()).join('|') === 'Make a tool that copies the title\nplease' && (await oldCard.textContent()).includes('From an earlier visit. Ask again to use this.') && J(oldButtons) === '["Hide code"]' && (await oldCard.locator('textarea').inputValue()).includes('console.log(document.title)'),
    J(oldButtons)
  );

  // 4. On another site the same conversation continues, and the next request carries the earlier turns.
  await page.goto('http://other.test/');
  await open();
  await send('And one more thing', 'Sure.');
  const m = lastBody().messages;
  check('on another site the conversation continues and the request carries the earlier turns', m.length === 3 && m[0].content.includes('Make a tool that copies the title') && m[1].content === TOOL && m[2].content.includes('And one more thing') && current().items.length === 4 && chats().chats.length === 1, J(m.map((x) => x.role)));

  // 5. New chat, then Chats lists both (newest first), opens the older one and continues it.
  await showChats();
  await ui('.asst-card.chats button', { hasText: 'New chat' }).click();
  const fresh = (await ui('.asst-msg.hello').count()) === 1 && (await ui('.asst-msg.me').count()) === 0;
  await send('A different question', 'A different answer.');
  const firstOfNew = lastBody().messages.length;
  await showChats();
  const listed = await rows();
  await t.shot('saved-chats.png');
  await ui('.asst-chat-open', { hasText: 'Make a tool' }).click();
  await t.wait(60);
  await send('Back to the first one', 'Welcome back.');
  const m2 = lastBody().messages;
  check('New chat starts empty; Chats lists newest first, opens an older chat and continues it', fresh && firstOfNew === 1 && J(listed) === J(['A different question', 'Make a tool that copies the title please']) && m2.length === 5 && m2[3].content === 'Sure.' && current().items.length === 6 && chats().chats.length === 2, J({ listed, n: m2.length }));

  // 6. Delete one chat, then Undo puts it back.
  await showChats();
  const row = ui('.asst-chat', { hasText: 'A different question' });
  await row.locator('button[title="Delete this chat"]').click();
  await t.wait(60);
  const afterDelete = (await rows()).length === 1 && chats().chats.length === 1;
  await ui('.toast button', { hasText: 'Undo' }).click();
  await t.wait(60);
  check('a chat can be deleted and Undo brings it back', afterDelete && chats().chats.length === 2 && (await rows()).length === 2 && chats().chats.some((c) => c.title === 'A different question' && c.items.length === 2), J(await rows()));

  // 7. Delete all asks in the browser's own box: Cancel keeps everything, OK removes it all.
  t.answer(false);
  await ui('.asst-card.chats button', { hasText: 'Delete all chats' }).click();
  await t.wait(60);
  const kept = chats().chats.length === 2;
  t.answer(true);
  await ui('.asst-card.chats button', { hasText: 'Delete all chats' }).click();
  await t.wait(60);
  const boxes = t.dialogs.filter((d) => d.type === 'confirm' && /Delete all your saved chats/.test(d.text));
  check('Delete all asks through the confirm box; Cancel keeps every chat, OK deletes them', kept && boxes.length === 2 && chats().chats.length === 0 && (await ui('.asst-chat').count()) === 0, J(t.dialogs));

  await t.done();
})();
