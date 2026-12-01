// Copying and pasting in the Claude chat (Kit 1.22.0) on a page that blocks it, the way Google Docs does: the page
// listens at the very top for presses of the mouse, right-clicks, the start of a selection, Ctrl+C / Ctrl+V and
// copy / paste, and says no to every one. Kit's text and boxes must still work, and each reply has a Copy button.
// Run:  node test/chat-copy.test.js
const { launch } = require('./harness');

const J = JSON.stringify;
const REPLY = 'Press Alt+Shift+Y to highlight the words you selected.';
// The page: says no to everything it hears, and counts what it heard from Kit's interface.
const PAGE =
  '<!doctype html><html><head><meta charset="utf-8"><title>Doc</title></head><body><p>A document</p><script>' +
  'window.heard = []; window.pageHeard = 0;' +
  "for (const type of ['mousedown','contextmenu','selectstart','copy','paste','keydown']) for (const where of [window, document]) where.addEventListener(type, (e) => {" +
  "  if (type === 'keydown' && !(e.ctrlKey || e.metaKey)) return;" +
  "  if (e.target && e.target.localName === 'kit-ui') heard.push(type); else pageHeard++;" +
  '  e.preventDefault(); e.stopImmediatePropagation();' +
  '}, true);' +
  '</script></body></html>';

(async () => {
  const t = await launch({
    tools: ['clean-links'],
    sandbox: true,
    GM: { 'kit:chats': J({ current: 'c1', chats: [{ id: 'c1', title: 'Old chat', at: 1, updated: 1, site: 'docs.test', items: [{ role: 'user', text: 'how do I highlight?', at: 1 }, { role: 'assistant', text: REPLY, at: 1 }] }] }) },
    route: (url) => (/\.test$/.test(url.hostname) ? PAGE : null),
  });
  const { page, check } = t;
  const ui = (sel, o) => page.locator('kit=' + sel, o);
  const input = ui('.asst-win .asst-in');
  const words = ui('.asst-list .asst-msg.claude .asst-words').last();
  const heard = () => page.evaluate(() => window.heard.slice());
  const selected = () => t.kit.root((root) => (root.getSelection ? String(root.getSelection()) : ''));
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());

  await page.goto('https://docs.test/');
  await page.keyboard.press('Alt+Shift+M');
  await input.waitFor();
  await words.waitFor();

  // 1. The Copy button copies the reply, and only the reply (its own word is not part of the text).
  await ui('.asst-list .asst-msg.claude .asst-copy').last().click();
  await t.wait(100);
  await page.evaluate(() => (window.heard.length = 0)); // count from here: a press on a button is left as it always was
  const clip = t.events.filter((e) => e.type === 'clip').pop();
  check('each reply has a Copy button that copies its words', !!clip && clip.text === REPLY && (await ui('.asst-list .asst-msg.claude').last().textContent()) === REPLY, clip);

  // 2. The reply's words can be selected with the mouse (a triple-click selects the paragraph).
  const box = await words.boundingBox();
  await page.mouse.click(box.x + 20, box.y + 5, { clickCount: 3 });
  const sel = await selected();
  check('a reply can be selected with the mouse although the page says no', sel.includes('highlight the words'), sel);

  // 3. Ctrl+C copies the selection.
  await page.keyboard.press('Control+C');
  await t.wait(100);
  const copied = await clipboard();
  check('Ctrl+C copies the selected reply text', copied.includes('highlight the words') && !copied.includes('Copy'), copied);

  // 4. Ctrl+V pastes into the chat's box.
  await input.click();
  await page.keyboard.press('Control+V');
  await t.wait(100);
  const typed = await input.inputValue();
  check('Ctrl+V pastes into the chat box', typed.includes('highlight the words'), typed);

  // 5. Selecting in the box and copying from it, then right-clicking it.
  await input.fill('copy me please');
  await input.press('Control+A');
  await input.press('Control+C');
  await t.wait(100);
  const fromBox = await clipboard();
  check('text in the chat box can be selected and copied', fromBox === 'copy me please', fromBox);
  await input.click({ button: 'right' });

  // 6. The page heard none of it, so it could not say no.
  const h = await heard();
  check('the page heard no press, right-click, selection, key, copy or paste on the chat\'s text and box', h.length === 0, h);

  // 7. Text on the page itself is still the page's business: its own listeners still hear a press there.
  const before = await page.evaluate(() => window.pageHeard);
  await page.mouse.click(5, 5);
  check("a press on the page's own text still reaches the page", (await page.evaluate(() => window.pageHeard)) > before);

  await t.shot('chat-copy.png');
  await t.done();
})();
