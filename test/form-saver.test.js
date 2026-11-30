// Form saver.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/form-saver.test.js
// Kit runs in a real separate world here (as under Tampermonkey's @sandbox DOM). The editor frame is made the way
// Canvas's editor is: a blank frame, added by the page a moment after it loads, whose body is editable.
const { launch } = require('./harness');

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Reflection | Course</title></head>
<body style="font: 16px/1.5 sans-serif; margin: 30px; max-width: 640px">
<form id="f" action="/sent">
  <label for="essay">Your reflection</label><br>
  <textarea id="essay" rows="4" cols="60"></textarea><br>
  <input id="subject" placeholder="Subject"><br>
  <input id="pw" type="password" placeholder="Password"><br>
  <input name="cardnumber" placeholder="Number on the front"><br>
  <input id="nick" autocomplete="off" placeholder="Nickname"><br>
  <button id="send" type="submit">Send</button>
</form>
<div id="notes" contenteditable="true" aria-label="Notes" style="min-height: 50px; border: 1px solid #999; margin: 12px 0"></div>
<div id="slot"></div>
<script>
window.__ev = [];
const essay = document.getElementById('essay');
essay.addEventListener('input', () => __ev.push('input'));
essay.addEventListener('change', () => __ev.push('change'));
document.getElementById('f').addEventListener('submit', (e) => { e.preventDefault(); window.__sent = (window.__sent || 0) + 1; });
setTimeout(() => {
  const fr = document.createElement('iframe');
  fr.id = 'body_ifr';
  fr.title = 'Rich text area';
  fr.style.cssText = 'width: 480px; height: 90px; border: 1px solid #999';
  document.getElementById('slot').append(fr);
  const d = fr.contentDocument;
  d.open(); d.write('<!doctype html><html><body id="tinymce" class="mce-content-body"></body></html>'); d.close();
  d.body.contentEditable = 'true';
}, 700);
</script>
</body></html>`;
const ADDR = 'http://course.test/reflection';
const ESSAY = 'Tide pools taught me that patience is a kind of attention.\nThe second line of my essay.';
const NOTES = 'Remember to bring the field guide on Thursday morning.';
const FRAME = 'An answer typed into the course editor, long enough to keep.';
const SECRETS = ['correct horse battery staple 99', '4111 1111 1111 1111 0042', 'a nickname nobody should see'];

(async () => {
  const t = await launch({ tools: ['form-saver'], world: 'isolated', route: (url) => (url.hostname === 'course.test' ? PAGE : null) });
  const { page } = t;
  const k = t.kit;
  const ROW = '.tool[data-tool="form-saver"]';
  const raw = () => t.GM['kit:data:form-saver'] || '';
  const drafts = () => ((t.data('form-saver') || {}).drafts) || {};
  const texts = () => Object.values(drafts()).map((d) => d.text).sort();
  const editor = () => page.frameLocator('#body_ifr').locator('body');
  const J = JSON.stringify;

  await page.goto(ADDR);
  await t.wait(900);

  // 1. safety: a password, a card-number-like box, an autocomplete="off" box in a form with a password, and text
  //    under 20 characters are never saved; the reflection is
  await page.fill('#pw', SECRETS[0]);
  await page.fill('input[name="cardnumber"]', SECRETS[1]);
  await page.fill('#nick', SECRETS[2]);
  await page.fill('#subject', 'Week four notes');
  await page.fill('#essay', ESSAY);
  await t.wait(1100);
  const saved1 = drafts();
  t.check('never saves a password, a card number, an autocomplete="off" box beside a password, or text under 20 characters; saves the essay',
    J(texts()) === J([ESSAY]) && !SECRETS.some((s) => raw().includes(s)) && !raw().includes('Week four') &&
      Object.values(saved1)[0].page === ADDR && Object.keys(saved1)[0].endsWith('area#essay'),
    saved1);

  // the editable region and the late blank editor frame (clicked into, then typed in)
  await page.click('#notes');
  await page.keyboard.insertText(NOTES);
  await editor().click();
  await page.keyboard.insertText(FRAME);
  await t.wait(1100);

  // 2. after a reload: a chip for each box, and nothing filled in on its own
  await page.reload();
  await t.wait(1600);
  const chips = await k.texts('.fs-chip .fs-say');
  const still = await page.evaluate(() => [document.getElementById('essay').value, document.getElementById('notes').textContent, document.getElementById('body_ifr').contentDocument.body.textContent]);
  t.check('after a reload each box with a draft gets a "Restore your draft" chip (also the editable region and the editor frame); nothing is filled in on its own',
    chips.length === 3 && chips.includes('Restore your draft (17 words, just now)') && chips.every((c) => /^Restore your draft \(\d+ words, just now\)$/.test(c)) &&
      J(still) === J(['', '', '']) && J(texts()) === J([NOTES, ESSAY, FRAME].sort()),
    { chips, still, texts: texts() });
  await t.shot('form-saver-chip.png');

  // 3. Restore puts the text back and the site hears input and change
  await k.click('.fs-chip[data-kind="area"] .fs-restore');
  await t.wait(150);
  const back = await page.evaluate(() => ({ v: document.getElementById('essay').value, ev: window.__ev }));
  t.check('Restore puts the essay back, and the site hears "input" and "change"; its chip goes away',
    back.v === ESSAY && back.ev.includes('input') && back.ev.includes('change') && (await k.count('.fs-chip')) === 2,
    { back, chips: await k.count('.fs-chip') });

  // 4. the editable region and the editor frame are restored too
  await k.click('.fs-chip[data-kind="rich"] .fs-restore');
  await k.click('.fs-chip[data-kind="frame"] .fs-restore');
  await t.wait(150);
  const rich = await page.evaluate(() => [document.getElementById('notes').innerText.trim(), document.getElementById('body_ifr').contentDocument.body.innerText.trim()]);
  t.check('an editable region and a blank editor frame (like Canvas\'s) are restored on a click',
    J(rich) === J([NOTES, FRAME]) && (await k.count('.fs-chip')) === 0, rich);

  // 5. sending the form deletes the essay's draft (the other two are not in the form)
  await page.click('#send');
  await t.wait(150);
  t.check('sending the form deletes the draft of its box, and only that one',
    J(texts()) === J([NOTES, FRAME].sort()) && (await page.evaluate(() => window.__sent)) === 1, texts());

  // 6. the menu lists this page's drafts and counts them all
  const other = Object.assign({}, t.data('form-saver'));
  other.drafts['http://other.test/page\narea#x'] = { page: 'http://other.test/page', name: 'Elsewhere', text: 'A draft on another page, kept for later.', at: Date.now() - 3 * 3600 * 1000 };
  t.GM['kit:data:form-saver'] = J(other);
  await t.expand('form-saver');
  const count = await k.text(ROW + ' .fs-count');
  const listed = await k.texts(ROW + ' .fs-item');
  t.check('the menu says how many drafts are saved and lists the ones for this page with words and age',
    count === '3 saved drafts in all' && listed.length === 2 && listed.some((x) => x.includes('Notes · 9 words, just now') && x.includes('Remember to bring')) &&
      listed.some((x) => x.includes('Rich text area'))
    , { count, listed });

  // 7. Clear this page, then Clear all drafts
  await k.click(ROW + ' button', { text: 'Clear this page' });
  await t.wait(100);
  const afterPage = Object.keys(drafts());
  await k.click(ROW + ' button', { text: 'Clear all drafts' });
  await t.wait(100);
  t.check('"Clear this page" removes this page\'s drafts only; "Clear all drafts" removes the rest',
    J(afterPage) === J(['http://other.test/page\narea#x']) && Object.keys(drafts()).length === 0 && (await k.text(ROW + ' .fs-count')) === '0 saved drafts in all',
    { afterPage, left: drafts() });

  // 8. switched off: typing is not saved, and an old draft is not offered
  await t.toggleTool('form-saver');
  await t.closeMenu();
  await page.fill('#essay', 'Typed while the tool is switched off, long enough.');
  await t.wait(1100);
  const offSaved = Object.keys(drafts()).length;
  t.GM['kit:data:form-saver'] = J({ drafts: { [ADDR + '\narea#essay']: { page: ADDR, name: 'Your reflection', text: ESSAY, at: Date.now() } } });
  await page.reload();
  await t.wait(1200);
  t.check('switched off: nothing is saved and no chip is offered',
    t.settings().tools['form-saver'].on === false && offSaved === 0 && (await k.count('.fs-chip')) === 0 && (await k.count('.layer[data-tool="form-saver"]')) === 0,
    { offSaved, chips: await k.count('.fs-chip') });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
