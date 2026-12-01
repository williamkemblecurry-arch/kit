// The Claude chat never gives up on a timer (Kit 1.29.0): a quiet reply shows "Still working…" with Keep waiting and
// Stop, anything arriving keeps it alive, and a dropped connection is tried again from what already arrived.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/still-working.test.js
// The API is not real here. The waits are shortened by a test-only extra source (a website cannot reach them).
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Sw7'.repeat(12);
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body><main><h1>Shop</h1><p>Some words</p></main></body></html>';
const J = JSON.stringify;
const sse = (o) => 'event: ' + o.type + '\ndata: ' + J(o) + '\n\n';
// A streamed answer: the start, a few keep-alive pings (o.pings), the text pieces, then the end
// (unless o.hang: it never ends, or o.drop: the connection breaks after the last piece).
function stream(parts, o = {}) {
  const chunks = [sse({ type: 'message_start', message: { id: 'msg_s', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 10, output_tokens: 1 } } })];
  for (let i = 0; i < (o.pings || 0); i++) chunks.push(sse({ type: 'ping' }));
  chunks.push(sse({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }));
  for (const p of parts) chunks.push(sse({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } }));
  if (!o.hang && !o.drop) chunks.push(sse({ type: 'content_block_stop', index: 0 }) + sse({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }) + sse({ type: 'message_stop' }));
  return { status: 200, chunks, gap: o.gap || 30, hang: !!o.hang, drop: !!o.drop };
}

(async () => {
  const api = { calls: [], queue: [] };
  const t = await launch({
    tools: ['clean-links'],
    sandbox: true,
    extra: [{ name: 'short-waits', code: 'asstWait.quiet = 400; asstWait.retry = [100, 100, 100];' }],
    GM: { 'kit:ai': J({ key: KEY }) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        api.calls.push({ body: JSON.parse(request.postData() || 'null') });
        return api.queue.shift() || stream(['(no reply was scripted)']);
      }
      return /\.test$/.test(url.hostname) ? PAGE : null;
    },
  });
  const { page, check } = t;
  const ui = (sel, o) => page.locator('kit=' + sel, o);
  const input = ui('.asst-win .asst-in');
  const button = () => ui('.asst-foot .b.acc').textContent();
  const msgs = (cls) => ui('.asst-list .asst-msg' + (cls || '')).allTextContents();
  const lastSaid = async () => (await msgs('.claude:not(.dim)')).pop();
  const quiet = ui('.asst-list .asst-card.quiet');
  const finished = () => page.waitForFunction(() => { const b = window.__kitRoot && window.__kitRoot.querySelector('.asst-foot .b.acc'); return b && b.textContent !== 'Stop'; });
  const send = async (text, ...answers) => {
    api.queue.push(...answers);
    await input.fill(text);
    await input.press('Enter');
    await t.wait(40);
  };

  await page.goto('http://shop.test/');
  await page.keyboard.press('Alt+Shift+M');
  await input.waitFor();

  // 1. Pings and text arriving keep the reply alive: 14 pieces 150 ms apart (far past the 400 ms quiet wait) finish normally.
  await send('slow but alive', stream(['Slow ', 'but ', 'alive.'], { pings: 8, gap: 150 }));
  await finished();
  check('anything arriving, keep-alive pings included, resets the wait: no "Still working…", the reply finishes', (await lastSaid()) === 'Slow but alive.' && !(await msgs('.err')).length && (await quiet.count()) === 0);

  // 2. A reply that goes quiet is not ended: "Still working…" offers Keep waiting and Stop, and waiting is the default.
  await send('build a big tool', stream(['Working on it. '], { hang: true }));
  await quiet.waitFor();
  await t.wait(600); // well past the quiet wait again: still nothing is ended
  const text2 = (await quiet.textContent()) || '';
  check('a quiet reply shows "Still working…" with Keep waiting and Stop, and is not ended', /^Still working…/.test(text2) && (await ui('.asst-card.quiet button', { hasText: 'Keep waiting' }).count()) === 1 && (await ui('.asst-card.quiet button', { hasText: 'Stop' }).count()) === 1 && (await button()) === 'Stop' && !(await msgs('.err')).length && (await lastSaid()) === 'Working on it. ', text2);
  await ui('.asst-card.quiet button', { hasText: 'Keep waiting' }).click();
  await t.wait(100);
  const goneAfterKeep = (await quiet.count()) === 0;
  await quiet.waitFor(); // and it asks again after another quiet stretch
  await ui('.asst-card.quiet button', { hasText: 'Stop' }).click();
  await finished();
  check('Keep waiting hides the note and keeps waiting; its Stop ends the reply and keeps what arrived', goneAfterKeep && (await lastSaid()) === 'Working on it.' && (await msgs()).pop() === 'Stopped.' && (await quiet.count()) === 0 && !(await msgs('.err')).length);

  // 3. A dropped connection is tried again on its own, carrying on from what arrived; nothing is thrown away.
  const before = api.calls.length;
  await send('long answer please', stream(['Part one, '], { drop: true }), stream(['part two.']));
  await page.waitForFunction(() => /Trying again/.test(window.__kitRoot.querySelector('.asst-list').textContent));
  await finished();
  const again = api.calls[before + 1] && api.calls[before + 1].body;
  const ask = again ? again.messages[again.messages.length - 1].content : '';
  check('a dropped connection retries by itself and continues from the text that had arrived', api.calls.length === before + 2 && ask.endsWith('ended with [Part one, ]. Continue from where you left off.') && (await lastSaid()) === 'Part one, part two.' && !(await msgs('.err')).length && !(await msgs('.dim')).length, { calls: api.calls.length - before, ask: ask.slice(-90) });

  // 4. After a few failed tries it stops trying, says so, and keeps the partly written reply on screen.
  const b4 = api.calls.length;
  await send('again', stream(['Kept '], { drop: true }), stream(['words '], { drop: true }), stream(['stay '], { drop: true }), stream(['here.'], { drop: true }));
  await finished();
  check('after 3 retries it gives up with a plain message, and the partly written reply stays', api.calls.length === b4 + 4 && (await lastSaid()) === 'Kept words stay here.' && /connection to Claude was lost/.test((await msgs('.err')).pop() || '') && (await input.inputValue()) === 'again', { calls: api.calls.length - b4, said: await lastSaid() });

  await t.done();
})();
