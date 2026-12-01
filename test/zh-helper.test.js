// Chinese reading helper.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/zh-helper.test.js
// The API is not real here: every request to api.anthropic.com is answered from this file's queue and recorded.
const { launch } = require('./harness');

const KEY = 'sk-ant-api03-TESTKEY-zh-helper-0123456789abcdefABCDEF';
const J = JSON.stringify;
const KEYS = `<script>window.__keys = []; for (const t of ['keydown','keyup']) window.addEventListener(t, (e) => window.__keys.push(e.code), true);</script>`;
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Reading practice</title>
<style>body{font:24px sans-serif;margin:120px 40px 40px} p{margin:0 0 28px}</style></head><body>
<p id="zh"><span>我们今天学习中文。</span></p>
<p id="zh2"><span>你好世界</span></p>
<p id="zh3"><span>学生很多</span></p>
<p id="zh4"><span>天气很好</span></p>
<p id="en"><span>Plain English words only here.</span></p>
<p id="other"><span>PAGE-SECRET-42 other words on the page 秘密</span></p>
<textarea id="box" style="font:24px sans-serif;width:400px">文本框里的中文</textarea>
${KEYS}</body></html>`;

// A streamed answer, as the API sends it, and an answer in one piece.
const sse = (ev) => 'event: ' + ev.type + '\ndata: ' + J(ev) + '\n\n';
const streamed = (text) => ({
  status: 200,
  chunks: [
    sse({ type: 'message_start', message: { id: 'msg_1', usage: { output_tokens: 1 } } }) + sse({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    sse({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text.slice(0, 20) } }),
    sse({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text.slice(20) } }) + sse({ type: 'content_block_stop', index: 0 }),
    sse({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 40 } }) + sse({ type: 'message_stop' }),
  ],
  gap: 20,
});
const whole = (text) => ({ status: 200, body: { id: 'msg_2', type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } } });
const XSS = 'world <img src=x onerror="window.__pwned=1">';
const R1 = J({ words: [{ hanzi: '我们', pinyin: 'wǒmen', meaning: 'we' }, { hanzi: '今天', pinyin: 'jīntiān', meaning: 'today' }, { hanzi: '学习', pinyin: 'xuéxí', meaning: 'study' }, { hanzi: '中文', pinyin: 'Zhōngwén', meaning: 'Chinese' }], translation: 'We are studying Chinese today.' });
const R2 = '```json\n' + J({ words: [{ hanzi: '你好', pinyin: 'nǐ hǎo', meaning: 'hello' }, { hanzi: '世界', pinyin: 'shìjiè', meaning: XSS }], translation: 'Hello, world.' }) + '\n```';
const R3 = J({ words: [{ hanzi: '学生', pinyin: 'xuésheng', meaning: 'students' }, { hanzi: '很多', pinyin: 'hěn duō', meaning: 'many' }], translation: 'There are many students.' });

(async () => {
  const api = { calls: [], queue: [] };
  const t = await launch({
    tools: ['zh-helper'],
    GM: { 'kit:ai': J({ key: KEY }) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        let body = null;
        try {
          body = JSON.parse(request.postData() || 'null');
        } catch (_) {}
        api.calls.push({ url: request.url(), headers: request.headers(), raw: request.postData() || '', body, gm: !!request.gm });
        return api.queue.shift() || whole('(no reply was scripted)');
      }
      return url.hostname === 'reading.test' ? PAGE : null;
    },
  });
  const { page } = t;
  // The test's own stand-in for the operating system: a claude:// link that Kit follows is written down, not opened.
  await t.context.addInitScript(() => {
    window.__opened = [];
    const follow = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (/^claude:/.test(this.href)) return void window.__opened.push(this.href);
      return follow.call(this);
    };
  });
  const until = async (fn, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await fn()) return true;
      await t.wait(40);
    }
    return false;
  };
  // A real mouse drag across the text of one paragraph (or inside the text box).
  const drag = async (sel) => {
    const r = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      const b = (el.firstElementChild || el).getBoundingClientRect();
      return { x0: b.left + 2, x1: b.right - 2, y: b.top + b.height / 2 };
    }, sel);
    await page.mouse.move(r.x0, r.y);
    await page.mouse.down();
    await page.mouse.move(r.x1, r.y, { steps: 6 });
    await page.mouse.up();
    await t.wait(120);
  };
  // A selection made by the page's own script (no event), then the shortcut.
  const select = (sel) =>
    page.evaluate((sel) => {
      const r = document.createRange();
      r.selectNodeContents(document.querySelector(sel + ' span'));
      getSelection().removeAllRanges();
      getSelection().addRange(r);
    }, sel);
  const shortcut = async (sel) => {
    await select(sel);
    await page.keyboard.press('Alt+Shift+KeyJ');
  };
  const bubble = () => t.ui('.zh-bubble').isVisible().catch(() => false);
  const card = () => t.ui('.zh-card').isVisible().catch(() => false);
  const words = () => page.evaluate(() => Array.from(window.__kitRoot.querySelectorAll('.zh-card .zh-word')).map((w) => [w.querySelector('.zh-h').textContent, w.querySelector('.zh-p').textContent, w.querySelector('.zh-m').textContent, w.querySelector('.zh-save').textContent]));
  const txt = (sel) => t.ui(sel).first().textContent().catch(() => '');
  const shownWords = (n) => until(async () => (await words()).length === n, 3000);

  // 1. the bubble: shown for Chinese, not for English, not inside a text box; it and the shortcut both open the card
  await page.goto('https://reading.test/lesson');
  await drag('#en');
  const noEn = !(await bubble());
  await drag('#box');
  const noBox = !(await bubble());
  await page.mouse.click(5, 5);
  await drag('#zh');
  const zhBubble = (await bubble()) && (await txt('.zh-bubble')) === '拼音';
  const q1 = await page.evaluate(() => getSelection().toString().replace(/\s+/g, ' ').trim());
  api.queue.push(streamed(R1));
  await t.ui('.zh-bubble .zh-go').click();
  const fromBubble = await shownWords(4);
  await page.keyboard.press('Escape');
  await t.wait(80);
  const closed = !(await card());
  api.queue.push(whole(R2));
  await shortcut('#zh2');
  const fromKey = await shownWords(2);
  t.check('the 拼音 bubble shows for selected Chinese (not English, not in a text box); it and the shortcut open the card; Esc closes it; the key stays with Kit',
    noEn && noBox && zhBubble && q1.includes('学习') && fromBubble && closed && fromKey && api.calls.length === 2 && !(await page.evaluate(() => window.__keys.includes('KeyJ'))),
    { noEn, noBox, zhBubble, q1, fromBubble, closed, fromKey, calls: api.calls.length });

  // 2. the card: word by word with pinyin and meaning, then the translation, all as text
  const w2 = await words();
  t.check('the card shows each word, its pinyin and meaning, then the translation, as text only, and says what was sent',
    J(w2) === J([['你好', 'nǐ hǎo', 'hello', 'Save word'], ['世界', 'shìjiè', XSS, 'Save word']]) && (await txt('.zh-tr')) === 'Hello, world.' &&
      (await txt('.zh-quote')) === '你好世界' && (await txt('.zh-privacy')) === 'Sent to Claude: only the selected text.' &&
      (await page.evaluate(() => window.__kitRoot.querySelectorAll('.zh-card img').length === 0 && window.__pwned === undefined)),
    { w2, tr: await txt('.zh-tr') });
  await t.shot('zh-helper-card.png');

  // 3. safety: the request holds the fixed instruction and the selected text only; the key is only in the Authorization header
  const [c1, c2] = api.calls;
  const okBody = (c, q) =>
    c.url === 'https://api.anthropic.com/v1/messages' && c.gm && J(Object.keys(c.body).sort()) === '["max_tokens","messages","model","stream","system"]' &&
    c.body.model === 'claude-haiku-5-5' && J(c.body.messages) === J([{ role: 'user', content: q }]) && c.body.system === c1.body.system &&
    /^You help someone read Chinese\./.test(c.body.system) && !/PAGE-SECRET|秘密|Reading practice|reading\.test|lesson|English words|文本框/.test(c.raw) &&
    !c.raw.includes(KEY) && J(Object.keys(c.headers).sort()) === '["anthropic-version","authorization","content-type"]' &&
    Object.entries(c.headers).every(([k, v]) => (k === 'authorization') === String(v).includes(KEY)) && c.headers.authorization === 'Bearer ' + KEY;
  const leaks = Object.entries(t.GM).filter(([k, v]) => k !== 'kit:ai' && String(v).includes(KEY)).map(([k]) => k);
  t.check('safety: each request holds only the fixed instruction and the selected text (no page outline or other page text), and the key only as the Authorization header and in no other saved value',
    okBody(c1, q1) && okBody(c2, '你好世界') && leaks.length === 0 && t.events.filter((e) => e.type === 'api').every((e) => !String(e.body).includes(KEY)),
    { b1: c1 && c1.body, h1: c1 && c1.headers, leaks });

  // 4. a malformed reply: a plain error, nothing kept; "Try again" asks once more
  api.queue.push(whole('Here are the words: 学生 (students), 很多 (many).'));
  await shortcut('#zh3');
  await until(async () => (await t.ui('.zh-error').count()) > 0, 3000);
  const err = await txt('.zh-error');
  const keptBad = ((t.data('zh-helper') || {}).cache || []).some((c) => c.q === '学生很多');
  api.queue.push(whole(R3));
  await t.ui('.zh-retry').click();
  const retried = await shownWords(2);
  t.check('a malformed reply shows a plain error and is not kept; Try again asks once more and shows the words',
    err === 'Claude\'s answer was not in the expected form, so nothing is shown. Try again.' && !keptBad && retried && api.calls.length === 4,
    { err, keptBad, retried, calls: api.calls.length });

  // 5. a repeat lookup, even after a reload, sends nothing
  await page.reload();
  await shortcut('#zh2');
  const again = await shownWords(2);
  t.check('looking up the same text again (after a reload) shows the kept answer and makes no request',
    again && api.calls.length === 4 && (await txt('.zh-cached')) === 'From an earlier lookup, so nothing was sent this time.' && (t.data('zh-helper').cache || []).length === 3,
    { again, calls: api.calls.length, n: (t.data('zh-helper').cache || []).length });

  // 6. Save word, no duplicates, the menu list with delete, and the flashcard copy
  await t.ui('.zh-word .zh-save').nth(0).click();
  await t.wait(60);
  await t.ui('.zh-word .zh-save').nth(1).click();
  await t.wait(60);
  await t.ui('.zh-word .zh-save').nth(0).click({ force: true }).catch(() => {});
  await t.wait(60);
  const vocab = (t.data('zh-helper') || {}).vocab || [];
  const saves = (await words()).map((w) => w[3]);
  await page.keyboard.press('Escape');
  const row = await t.expand('zh-helper');
  const listed = await row.locator('.zh-vrow .zh-vh').allTextContents();
  await row.locator('button', { hasText: 'Copy vocabulary for flashcards' }).click();
  await t.wait(100);
  const clip = t.events.filter((e) => e.type === 'clip').map((e) => e.text).pop();
  await row.locator('.zh-vrow .zh-del').first().click();
  await t.wait(100);
  const after = ((t.data('zh-helper') || {}).vocab || []).map((v) => v.hanzi);
  t.check('Save word keeps each word once with page title, address and date; the menu lists them with delete; the flashcard copy is tab-separated',
    vocab.length === 2 && vocab[0].hanzi === '你好' && vocab[0].pinyin === 'nǐ hǎo' && vocab[0].title === 'Reading practice' && vocab[0].url === 'https://reading.test/lesson' &&
      /^\d{4}-\d\d-\d\d$/.test(vocab[0].at) && J(saves) === J(['Saved', 'Saved']) && J(listed) === J(['世界', '你好']) &&
      clip === '你好\tnǐ hǎo\thello\n世界\tshìjiè\t' + XSS && J(after) === J(['你好']),
    { vocab, saves, listed, clip, after });
  await t.closeMenu();

  // 7. no key: the card says how to add one and offers the Claude app with the text filled in; nothing is sent
  delete t.GM['kit:ai'];
  await page.reload();
  await shortcut('#zh4');
  await until(async () => (await t.ui('.zh-setup').count()) > 0, 2000);
  const setup = await txt('.zh-setup');
  await t.ui('.zh-app').click();
  await t.wait(100);
  const opened = await page.evaluate(() => window.__opened.slice());
  t.check('no key: the card says how to add one in the Claude chat and "Ask in the Claude app instead" opens the app with the text; nothing is sent',
    /save your Claude API key in the Claude chat/.test(setup) && opened.length === 1 && opened[0].startsWith('claude://claude.ai/new?q=') &&
      decodeURIComponent(opened[0].slice('claude://claude.ai/new?q='.length)).endsWith('\n\n天气很好') && api.calls.length === 4,
    { setup, opened, calls: api.calls.length });

  // 8. switched off: no bubble, no card, the key is the site's
  await t.toggleTool('zh-helper');
  await t.closeMenu();
  await page.evaluate(() => (window.__keys.length = 0));
  await drag('#zh');
  const offBubble = await bubble();
  await page.keyboard.press('Alt+Shift+KeyJ');
  await t.wait(150);
  t.check('switched off: no bubble, no card, nothing of the tool left, and the key reaches the site',
    t.settings().tools['zh-helper'].on === false && !offBubble && (await t.ui('.zh-card').count()) === 0 && (await t.ui('.zh-bubble').count()) === 0 &&
      (await page.evaluate(() => window.__keys.includes('KeyJ'))) && api.calls.length === 4,
    { offBubble, keys: await page.evaluate(() => window.__keys) });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
