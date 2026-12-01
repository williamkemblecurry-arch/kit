// Files in the Claude chat (Kit 1.28.0): the paperclip, dropping files on the chat, chips with a picture, plain
// words for a file that cannot go, what the request carries, and a saved chat that keeps only the names.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/chat-files.test.js
// The API is not real here: every request to api.anthropic.com is answered by this file's route callback.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Fl9'.repeat(12);
const J = JSON.stringify;
// The page writes down every drop and dragover it hears, to show that Kit keeps the files to itself.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body><main><h1>Shop</h1><p>Some words</p></main><script>
  window.__drops = 0; window.__files = 0;
  window.addEventListener('drop', (e) => { window.__drops++; window.__files += (e.dataTransfer && e.dataTransfer.files.length) || 0; }, true);
</script></body></html>`;
const reply = (text) => ({ status: 200, body: { id: 'msg_t', type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 7 } } });

// Small real files: a 1-pixel PNG, a PDF (only its first bytes matter to Kit), a text file, and two that cannot go.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const TXT = Buffer.from('Shopping list: apples, pears.\n');
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)]);
const HUGE = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(4 * 1024 * 1024)]); // a "picture" of 4 MB
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-files-'));
// Real files on disk: the browser then reports choosing them as real input (from memory, Playwright's would be made up).
const file = (name, bytes) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, bytes);
  return p;
};
const DROPPED = file('dropped notes.txt', 'Dropped text file.\n');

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
      return /\.test$/.test(url.hostname) ? PAGE : null;
    },
  });
  const { page, check } = t;
  const ui = (sel, o) => page.locator('kit=' + sel, o);
  const input = ui('.asst-win .asst-in');
  const chips = () => ui('.asst-chips .asst-chip.file').allTextContents();
  const note = () => ui('.asst-fnote').textContent();
  const attach = async (files) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), ui('.asst-clip').click()]);
    await chooser.setFiles(files);
    await t.wait(300);
  };

  await page.goto('http://shop.test/');
  await page.keyboard.press('Alt+Shift+M');
  await input.waitFor();

  // 1. The paperclip: three kinds of file become chips (the picture with a small picture of itself); a file of
  //    another kind and one that is too large are refused in plain words; a chip's x removes it.
  await attach([file('photo.png', PNG), file('report.pdf', PDF), file('list.txt', TXT), file('archive.zip', ZIP), file('huge.png', HUGE)]);
  const shown = await chips();
  const thumbs = await ui('.asst-chip.file canvas.asst-thumb').count();
  const said = await note();
  await t.shot('chat-files-chips.png');
  await ui('.asst-chip.file', { hasText: 'list.txt' }).locator('.ib').click();
  check(
    'the paperclip attaches a picture (with a thumbnail), a PDF and a text file, says plainly why the others cannot go, and a chip can be removed',
    J(shown) === J(['photo.png', 'PDFreport.pdf', 'TXTlist.txt']) && thumbs === 1 && /“archive\.zip” cannot be attached: only PDFs, pictures/.test(said) && /“huge\.png” is too large \(4\.0 MB\): pictures can be up to 3\.7 MB/.test(said) && J(await chips()) === J(['photo.png', 'PDFreport.pdf']),
    { shown, thumbs, said, after: await chips() }
  );

  // 2. Dropping a real file on the chat: "Drop to attach" shows while it is over the chat, the drop adds it, and the
  //    site hears no drop at all.
  const box = await t.kit.rect('.asst-body');
  const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  const s = await t.cdp();
  const data = { items: [], files: [DROPPED], dragOperationsMask: 1 };
  await s.send('Input.dispatchDragEvent', { type: 'dragEnter', x: at.x, y: at.y, data });
  await s.send('Input.dispatchDragEvent', { type: 'dragOver', x: at.x, y: at.y, data });
  await t.wait(80);
  const lit = (await t.kit.visible('.asst-drop')) && (await t.kit.text('.asst-drop'));
  await t.shot('chat-files-drop.png');
  await s.send('Input.dispatchDragEvent', { type: 'drop', x: at.x, y: at.y, data });
  await t.wait(300);
  const heard = await page.evaluate(() => [window.__drops, window.__files]);
  check('files dragged over the chat show "Drop to attach", the drop attaches them, and the site hears nothing of it', lit === 'Drop to attach' && !(await t.kit.visible('.asst-drop')) && J(await chips()) === J(['photo.png', 'PDFreport.pdf', 'TXTdropped notes.txt']) && J(heard) === '[0,0]', { lit, chips: await chips(), heard });

  // 3. Sending: the picture goes as an image, the PDF and the text as documents, then the words; the chips are gone
  //    and the message shows the names. The saved chat keeps the names only, never what was in the files.
  api.queue.push(reply('I see a picture, a report and some notes.'));
  await input.fill('What are these?');
  await input.press('Enter');
  await page.waitForFunction(() => /a report and some notes/.test(window.__kitRoot.querySelector('.asst-list').textContent));
  const content = api.calls[api.calls.length - 1].messages.slice(-1)[0].content;
  const shape = Array.isArray(content) && content.map((b) => b.type + ':' + (b.source ? b.source.type + ':' + b.source.media_type : '') + (b.title ? ':' + b.title : ''));
  const last = Array.isArray(content) && content[content.length - 1].text;
  const store = t.saved('kit:chats', {});
  const saved = J(store);
  const item = store.chats && store.chats[0].items[0];
  check(
    'the files go with the message as an image, a PDF document and a text document, and the saved chat keeps only their names',
    J(shape) === J(['image:base64:image/png', 'document:base64:application/pdf:report.pdf', 'document:text:text/plain:dropped notes.txt', 'text:']) &&
      content[0].source.data === PNG.toString('base64') && content[1].source.data === PDF.toString('base64') && content[2].source.data === 'Dropped text file.\n' &&
      /<request>\nWhat are these\?\n<\/request>\n<attached-files>photo\.png, report\.pdf, dropped notes\.txt<\/attached-files>$/.test(last) &&
      (await chips()).length === 0 && (await ui('.asst-msg.me .asst-mfile').allTextContents()).join('|') === 'photo.png|report.pdf|dropped notes.txt' &&
      item && J(item.files) === J(['photo.png', 'report.pdf', 'dropped notes.txt']) && item.text === 'What are these?' && !saved.includes(PNG.toString('base64')) && !saved.includes('Dropped text file') && !saved.includes('%PDF'),
    { shape, last, item }
  );

  // 4. With the Claude app as the route, a file is not attached, and the chat says to add it in the app instead.
  await ui('.asst-head .ib').first().click(); // the gear: how Kit reaches Claude
  await ui('.asst-card.setup .asst-link', { hasText: 'Use the Claude app instead' }).click();
  await t.wait(100);
  await ui('.asst-clip').click();
  const appSaid = await note();
  check('with the Claude app, the paperclip explains that files must be added in the Claude app instead', /Files cannot be handed to the Claude app from here: add them in the Claude app itself/.test(appSaid) && (await chips()).length === 0, appSaid);

  fs.rmSync(dir, { recursive: true, force: true });
  await t.done();
})();
