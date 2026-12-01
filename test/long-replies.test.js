// Long replies in the Claude chat (Kit 1.6.0): streaming, continuing a cut-off reply, Stop, errors mid-stream,
// the whole chat sent along, and the token count under a reply.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/long-replies.test.js
// The API is not real here: every request to api.anthropic.com is answered by this file's route callback, and a
// streamed answer is handed over in pieces by the harness (route result { chunks, gap, hang }).
const { launch } = require('./harness');

const KEY = 'sk-ant-test-' + 'Lr7'.repeat(12);
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body><main><h1>Shop</h1><p>Some words</p></main></body></html>';
const J = JSON.stringify;

// One server-sent event, as the API writes it.
const sse = (o) => 'event: ' + o.type + '\ndata: ' + J(o) + '\n\n';
// A streamed answer. Each text piece is split across two chunks in the middle of its line, to show that
// half a line waits for the rest. A ping, a thinking block and an unknown event are mixed in, and ignored.
function stream(parts, o = {}) {
  const events = [
    sse({ type: 'message_start', message: { id: 'msg_s', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 10, output_tokens: 1 } } }),
    sse({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }),
    sse({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'secret thoughts' } }),
    sse({ type: 'content_block_stop', index: 0 }),
    sse({ type: 'ping' }),
    sse({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }),
    sse({ type: 'something_new', index: 1 }),
  ];
  const chunks = events.slice();
  for (const p of parts) {
    const ev = sse({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: p } });
    const half = Math.floor(ev.length / 2);
    chunks.push(ev.slice(0, half), ev.slice(half));
  }
  if (o.error) chunks.push(sse({ type: 'error', error: o.error }));
  else if (!o.hang) chunks.push(sse({ type: 'content_block_stop', index: 1 }) + sse({ type: 'message_delta', delta: { stop_reason: o.stop || 'end_turn' }, usage: { output_tokens: o.tokens || 5 } }) + sse({ type: 'message_stop' }));
  return { status: 200, chunks, gap: o.gap || 30, hang: !!o.hang };
}
const reply = (text) => ({ status: 200, body: { id: 'msg_t', type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 7 } } });

// A saved chat to start from: `pairs` questions and answers, each answer `size` characters long.
function chatStore(id, pairs, size) {
  const items = [];
  for (let i = 0; i < pairs; i++) items.push({ role: 'user', text: 'question ' + i, at: 1 }, { role: 'assistant', text: ('answer ' + i + ' ').padEnd(size, 'z'), at: 1 });
  return J({ current: id, chats: [{ id, title: 'Old chat', at: 1, updated: 1, site: 'shop.test', items }] });
}

(async () => {
  const api = { calls: [], queue: [] };
  const t = await launch({
    tools: ['clean-links'],
    sandbox: true,
    GM: { 'kit:ai': J({ key: KEY }), 'kit:chats': chatStore('longchat', 25, 40) },
    route: (url, request) => {
      if (url.hostname === 'api.anthropic.com') {
        const raw = request.postData() || '';
        api.calls.push({ raw, headers: request.headers(), body: JSON.parse(raw || 'null') });
        return api.queue.shift() || reply('(no reply was scripted)');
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
  const lastBody = () => api.calls[api.calls.length - 1].body;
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

  // 1-3. A streamed reply: the request asks for it, the text shows while it arrives, the token note comes after.
  const parts = ['Here is ', 'a long ', 'answer ', 'that arrives ', 'bit by bit.'];
  await send('tell me a lot', stream(parts, { gap: 120, tokens: 3412 }));
  const call1 = api.calls[api.calls.length - 1];
  const b1 = call1.body;
  check('the request asks for a streamed reply of up to 128,000 tokens, with the key only in the Authorization header', b1.stream === true && b1.max_tokens === 128000 && J(Object.keys(b1).sort()) === '["max_tokens","messages","model","output_config","stream","system"]' && !call1.raw.includes(KEY) && call1.headers.authorization === 'Bearer ' + KEY && Object.entries(call1.headers).every(([k, v]) => k === 'authorization' || !String(v).includes(KEY)) && t.events.filter((e) => e.type === 'api').every((e) => e.timeout === undefined && e.anonymous === true), Object.keys(b1));
  await page.waitForFunction(() => /a long/.test((window.__kitRoot.querySelector('.asst-list .asst-msg.claude:not(.dim):last-of-type') || {}).textContent || ''));
  const during = await lastSaid();
  const duringButton = await button();
  await t.shot('long-replies.png');
  await finished();
  check('text shows while the reply arrives, with a Stop button in place of Send', /^Here is a long/.test(during) && during !== parts.join('') && duringButton === 'Stop' && (await lastSaid()) === parts.join('') && (await button()) === 'Send' && !(await msgs()).join('|').includes('secret thoughts'), { during, duringButton });
  check('under the finished reply, a small note says how many tokens it used', (await msgs()).pop() === '3,412 tokens' && (await ui('.asst-list .asst-msg.tokens').count()) === 1);

  // 4. A long chat: every saved turn goes along (25 earlier questions and answers, more than the old 8 or 40).
  check('a long saved chat is sent whole', b1.messages.length === 51 && b1.messages[0].content.includes('question 0') && b1.messages[0].content.includes('<page-outline>'), b1.messages.length);

  // 5. A reply cut off at max_tokens is continued and joined, saying "Continuing…" meanwhile.
  const before = api.calls.length;
  await send('write it all', stream(['First half, '], { stop: 'max_tokens', tokens: 100 }), stream(['second ', 'half.'], { gap: 200, tokens: 50 }));
  await page.waitForFunction(() => /Continuing…/.test(window.__kitRoot.querySelector('.asst-list').textContent));
  const continuing = (await msgs('.dim')).join('|');
  await finished();
  const more = api.calls[before + 1] && api.calls[before + 1].body;
  const ask = more ? more.messages[more.messages.length - 1].content : '';
  check('a reply cut off at the length limit is continued automatically and joined into one', api.calls.length === before + 2 && continuing === 'Continuing…' && ask.includes('<request>\nwrite it all\n</request>') && ask.endsWith('Your previous response was interrupted and ended with [First half, ]. Continue from where you left off.') && more.stream === true && (await lastSaid()) === 'First half, second half.' && (await msgs()).pop() === '150 tokens' && !(await msgs('.dim')).length, { calls: api.calls.length - before, continuing, ask: ask.slice(-120) });

  // 6. Stop keeps what arrived, marks it, and makes no cards, even from a whole tool in the text.
  const half = 'Here is a tool.\n<kit-tool><name>Half</name><summary>S</summary><code>\nconsole.log(1);\n</code></kit-tool>';
  await send('make a tool', stream([half], { hang: true }));
  await page.waitForFunction(() => /kit-tool/.test(window.__kitRoot.querySelector('.asst-list').textContent));
  await ui('.asst-foot .b.acc').click();
  await finished();
  const saved = JSON.parse(t.GM['kit:chats']).chats.find((c) => c.id === 'longchat').items.slice(-2);
  check('Stop keeps the text that arrived, marked Stopped, and makes no cards from it', (await lastSaid()) === half && (await msgs()).pop() === 'Stopped.' && (await ui('.asst-list .asst-card').count()) === 0 && (await button()) === 'Send' && saved[1].text === half && saved[1].stopped === true, saved);

  // 7. An error in the middle of a stream is shown in plain words; what arrived stays as text, your words go back.
  await send('one more', stream(['Partly '], { error: { type: 'overloaded_error', message: 'Overloaded' } }));
  await finished();
  check('an error arriving mid-stream is shown in plain words', (await msgs('.err')).pop() === 'Claude returned an error (529): Overloaded' && (await lastSaid()) === 'Partly' && (await input.inputValue()) === 'one more', await msgs('.err'));
  await input.fill('');

  // 8. A chat past about 400,000 characters: the oldest turns are left out, and the chat says so once.
  t.GM['kit:chats'] = chatStore('bigchat', 6, 90000);
  await page.goto('http://shop.test/');
  await page.keyboard.press('Alt+Shift+M');
  await input.waitFor();
  await send('first', reply('ok one'));
  await finished();
  await send('second', reply('ok two'));
  await finished();
  const big = lastBody().messages;
  const size = big.reduce((n, m) => n + m.content.length, 0);
  const left = (await msgs('.note')).filter((m) => /oldest messages were left out/.test(m)).length;
  check('a very long chat leaves out its oldest turns, and says so once', big.length < 15 && big.length > 4 && size < 420000 && big[big.length - 1].content.includes('second') && left === 1, { n: big.length, size, left });

  await t.done();
})();
