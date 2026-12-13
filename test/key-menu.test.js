// "API key" in the Claude tool's part of the menu (since 1.46.0).   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/key-menu.test.js
// The saved key is shown only in part; Change key and Remove key (after a confirm) change the one saved value that the chat
// and the Chinese reading helper share. Nothing is sent to Claude by these buttons.
const { launch } = require('./harness');

const KEY = 'sk-ant-api03-OLDKEY-middle-part-0123456789abcdOLD1';
const NEW = 'sk-ant-api03-NEWKEY-middle-part-9876543210zyxwNEW2';
const J = JSON.stringify;
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Keys</title></head><body style="font:24px sans-serif;margin:120px 40px">
<p id="zh"><span>你好世界</span></p>
<script>window.__heard = []; for (const t of ['keydown','keyup','input','beforeinput']) window.addEventListener(t, (e) => window.__heard.push(t + ':' + (e.key || e.data || '')), true);</script></body></html>`;
const whole = (text) => ({ status: 200, body: { id: 'm', type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } } });
const R = J({ words: [{ hanzi: '你好', pinyin: 'nǐ hǎo', meaning: 'hello' }, { hanzi: '世界', pinyin: 'shìjiè', meaning: 'world' }], translation: 'Hello, world.' });

(async () => {
  const calls = [];
  const t = await launch({
    tools: ['zh-helper'],
    GM: { 'kit:ai': J({ key: KEY }) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        calls.push({ headers: request.headers(), raw: request.postData() || '' });
        return whole(R);
      }
      return url.hostname === 'keys.test' ? PAGE : null;
    },
  });
  const { page } = t;
  const saved = () => (JSON.parse(t.GM['kit:ai'] || '{}').key || '');
  const kitText = () => page.evaluate(() => window.__kitRoot.textContent + ' ' + Array.from(window.__kitRoot.querySelectorAll('input')).map((i) => i.placeholder + i.value).join(' '));
  const section = () => t.row('claude').locator('.asst-keyset');

  // 1. the saved key is shown only as its first 7 and last 4 characters
  await page.goto('https://keys.test/');
  const row = await t.expand('claude');
  const shown = await row.locator('.asst-keyshown').textContent();
  await row.locator('.asst-keyset').scrollIntoViewIfNeeded();
  await t.shot('key-menu.png');
  const all1 = await kitText();
  const noNull = !(await section().textContent()).includes('null');
  t.check('the Claude part of the menu shows "API key" with the key masked (sk-ant-...OLD1), never in full',
    shown === 'sk-ant-...OLD1' && noNull && /API key/.test(await section().textContent()) && !all1.includes('OLDKEY') && !all1.includes(KEY),
    { shown });

  // 2. Change key: a bad key is refused; a real one typed into the box (the page hears none of it) is saved and shown masked
  await page.evaluate(() => (window.__heard.length = 0));
  await section().locator('button', { hasText: 'Change key' }).click();
  await section().locator('input.asst-keyin').click();
  await page.keyboard.type('too short');
  await page.keyboard.press('Enter');
  await t.wait(80);
  const refused = await section().locator('.asst-status').textContent().catch(() => '');
  const stillOld = saved() === KEY;
  await section().locator('input.asst-keyin').click();
  await page.keyboard.type(NEW);
  await section().locator('button', { hasText: 'Save key' }).click();
  await t.wait(80);
  const shown2 = await section().locator('.asst-keyshown').textContent();
  const heard = await page.evaluate(() => window.__heard.join(' '));
  const all2 = await kitText();
  t.check('Change key refuses something that is not a key, saves a pasted key in the same saved value, shows it masked; the page hears none of the typing',
    /does not look like an API key/.test(refused) && stillOld && saved() === NEW && shown2 === 'sk-ant-...NEW2' && !heard.includes('N') && !all2.includes('NEWKEY') && calls.length === 0,
    { refused, shown2, heard, calls: calls.length });
  await t.closeMenu();

  // 3. the Chinese reading helper uses the new key at once, sent only as the key header, never in the request body
  const sel = () => page.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.querySelector('#zh span'));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });
  await sel();
  await page.keyboard.press('Alt+Shift+KeyJ');
  for (let i = 0; i < 50 && !calls.length; i++) await t.wait(50);
  const c = calls[0] || { headers: {}, raw: '' };
  const hdrs = J(c.headers);
  t.check('the Chinese reading helper asks with the new key (in a header only), not the old one',
    calls.length === 1 && hdrs.includes(NEW) && !hdrs.includes(KEY) && !c.raw.includes('NEWKEY'),
    { calls: calls.length });
  await page.keyboard.press('Escape');

  // 4. Remove key asks first: Cancel keeps it, "Yes, remove it" removes it, and the reading helper then has no key
  const row4 = await t.expand('claude');
  await row4.locator('.asst-keyset button', { hasText: 'Remove key' }).click();
  const asked = await section().locator('.note').first().textContent();
  await section().locator('button', { hasText: 'Cancel' }).click();
  const kept = saved() === NEW && (await section().locator('.asst-keyshown').textContent()) === 'sk-ant-...NEW2';
  await section().locator('button', { hasText: 'Remove key' }).click();
  await section().locator('button', { hasText: 'Yes, remove it' }).click();
  await t.wait(80);
  const shown4 = await section().locator('.asst-keyshown').textContent();
  await t.closeMenu();
  await sel();
  await page.keyboard.press('Alt+Shift+KeyJ');
  let noKey = false;
  for (let i = 0; i < 40 && !noKey; i++) {
    noKey = (await t.ui('.zh-setup').count()) > 0;
    await t.wait(50);
  }
  t.check('Remove key asks first (Cancel keeps it); confirmed, nothing is saved, the menu says "No key saved" and the reading helper offers to set one up; nothing sent',
    /Remove the saved key/.test(asked) && kept && saved() === '' && shown4 === 'No key saved' && noKey && calls.length === 1,
    { asked, kept, shown4, noKey, calls: calls.length });

  await t.done();
})();
