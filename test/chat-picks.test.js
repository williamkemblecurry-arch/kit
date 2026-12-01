// The model and effort pickers under the Claude chat's message box (Kit 1.31.0).
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/chat-picks.test.js
// The API is not real here: every request to api.anthropic.com is answered by this file's route callback.
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Pk7'.repeat(12);
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body><main><h1>Shop</h1></main></body></html>';
const J = JSON.stringify;
const reply = (text) => ({ status: 200, body: { id: 'm', type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } } });

(async () => {
  const calls = [];
  const t = await launch({
    tools: ['clean-links'],
    sandbox: true,
    GM: { 'kit:ai': J({ key: KEY }) },
    route: (url, req) => {
      if (url.hostname === 'api.anthropic.com') {
        calls.push(JSON.parse(req.postData()));
        return reply('Fine.');
      }
      return /\.test$/.test(url.hostname) ? PAGE : null;
    },
  });
  const { page, check } = t;
  const ui = (sel, o) => page.locator('kit=' + sel, o);
  const input = ui('.asst-win .asst-in');
  const model = ui('.asst-picks select[aria-label="Model"]');
  const effort = ui('.asst-picks select[aria-label="Effort"]');
  const shown = async () => (await model.inputValue()) + '/' + (await effort.inputValue());
  const opts = () => (t.settings().tools.claude || {}).opts || {};
  const send = async (text) => {
    const n = calls.length;
    await input.fill(text);
    await input.press('Enter');
    await page.waitForFunction(() => !window.__kitRoot.querySelector('.asst-msg.dim'));
    await t.wait(60);
    return calls.length > n ? calls[calls.length - 1] : null;
  };

  await page.goto('http://shop.test/');
  await page.keyboard.press('Alt+Shift+M');
  await input.waitFor();

  // 1. Shown under the message box: Sonnet 5.5 and Medium effort to start, and the request carries both.
  const start = await shown();
  const b1 = await send('first question');
  check('the pickers start at the defaults and the request sends that model with effort medium', start === 'claude-sonnet-5-5/medium' && (await model.locator('option:checked').textContent()) === 'Sonnet 5.5' && (await effort.locator('option:checked').textContent()) === 'Medium effort' && b1 && b1.model === 'claude-sonnet-5-5' && J(b1.output_config) === '{"effort":"medium"}', { start, b1: b1 && [b1.model, b1.output_config] });

  // 2. Changing them in the chat changes the tool's options too, and the next request uses them.
  await t.choose(model, 'claude-haiku-5-5');
  await t.choose(effort, 'high');
  const b2 = await send('second question');
  const saved1 = t.saved('kit:chats', { chats: [] }).chats[0] || {};
  check('a choice in the chat is saved as the Model and Effort options, with the chat, and used for the next request', opts().model === 'claude-haiku-5-5' && opts().effort === 'high' && b2.model === 'claude-haiku-5-5' && J(b2.output_config) === '{"effort":"high"}' && saved1.model === 'claude-haiku-5-5' && saved1.effort === 'high' && (await ui('.asst-route').textContent()) === 'Haiku 5.5', { opts: opts(), b2: [b2.model, b2.output_config], saved1 });

  // 3. Each tab keeps its own: a new tab starts with the last choice, is changed, and the first tab keeps Haiku/high.
  await ui('.asst-tab-new').click();
  const fresh = await shown();
  await t.choose(model, 'claude-opus-5-5');
  await t.choose(effort, 'low');
  const b3 = await send('third question in a new tab');
  await ui('.asst-tab').first().locator('.asst-tab-name').click();
  const back = await shown();
  const backOpts = opts().model + '/' + opts().effort;
  const b4 = await send('back in the first tab');
  check('each tab keeps its own model and effort, and the options follow the tab in front', fresh === 'claude-haiku-5-5/high' && b3.model === 'claude-opus-5-5' && b3.output_config.effort === 'low' && back === 'claude-haiku-5-5/high' && backOpts === back && b4.model === 'claude-haiku-5-5' && b4.output_config.effort === 'high', { fresh, back, backOpts, b3: [b3.model, b3.output_config], b4: [b4.model, b4.output_config] });

  // 4. The other way round: the Effort option changed in the menu changes the chat in front.
  const row = await t.expand('claude');
  await t.choose(row.locator('select[title^="Effort"]'), 'low');
  await t.wait(80);
  const fromMenu = await effort.inputValue();
  const b5 = await send('after the menu change');
  check('the Effort option, changed in the menu, is taken by the chat in front', opts().effort === 'low' && fromMenu === 'low' && b5.output_config.effort === 'low' && b5.model === 'claude-haiku-5-5', { opts: opts(), fromMenu, b5: b5.output_config });
  await t.closeMenu();

  // 5. With "Hand off to the Claude app" the app chooses for itself: the pickers are hidden.
  await ui('.asst-head .ib[title^="Settings"]').click();
  await ui('.asst-link', { hasText: 'Use the Claude app instead' }).click();
  await t.wait(60);
  const hiddenApp = !(await ui('.asst-picks').isVisible());
  await ui('.asst-head .ib[title^="Settings"]').click();
  await ui('.asst-link', { hasText: 'Use my API key instead' }).click();
  await t.wait(60);
  check('the pickers are hidden while the chat hands off to the Claude app, and come back with the key', hiddenApp && (await ui('.asst-picks').isVisible()), hiddenApp);

  await t.shot('chat-picks.png');
  await t.done();
})();
