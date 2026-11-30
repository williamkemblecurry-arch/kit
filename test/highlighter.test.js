// Highlighter.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/highlighter.test.js
// Kit runs in a real separate world here (as under Tampermonkey's @sandbox DOM), so the checks also show that what
// Kit paints from its own world reaches the page: the page's own CSS.highlights holds the ranges.
const { launch } = require('./harness');

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Tide pools | Shore Guide</title>
<meta property="og:site_name" content="Shore Guide"></head><body style="font: 18px/1.6 sans-serif; max-width: 640px; margin: 30px">
<h1>Tide pools</h1>
<p id="a">Sea stars cling to the rocks at low tide.</p>
<p id="b">Anemones close up when the water leaves.</p>
<p id="split">Hermit crabs <b>borrow empty</b> shells as they grow.</p>
<textarea id="box" rows="2" cols="30">typing words here</textarea>
<div id="late"></div>
<script>
window.__keys = []; addEventListener('keydown', (e) => window.__keys.push(e.code), true);
setTimeout(() => { const p = document.createElement('p'); p.id = 'lp'; p.textContent = 'Barnacles arrive on the evening ferry.'; document.getElementById('late').append(p); }, 1500);
</script>
</body></html>`;
const ADDR = 'http://shore.test/pools';

(async () => {
  const t = await launch({ tools: ['highlighter'], world: 'isolated', route: (url) => (url.hostname === 'shore.test' ? PAGE : null) });
  const { page } = t;
  const k = t.kit;
  const ROW = '.tool[data-tool="highlighter"]';

  // Selects text inside an element, also across its child elements (the selection itself is not an event).
  const select = (id, text) => page.evaluate(([id, text]) => {
    const w = document.createTreeWalker(document.getElementById(id), NodeFilter.SHOW_TEXT);
    const ns = [];
    let all = '';
    for (let n; (n = w.nextNode()); ) { ns.push([n, all.length]); all += n.data; }
    const s = all.indexOf(text);
    const at = (x, end) => { for (let i = ns.length - 1; i >= 0; i--) if (end ? ns[i][1] < x : ns[i][1] <= x) return [ns[i][0], x - ns[i][1]]; };
    const r = document.createRange();
    r.setStart(...at(s, false));
    r.setEnd(...at(s + text.length, true));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }, [id, text]);
  // The middle of some words on the page, for a real click.
  const point = (id, text) => page.evaluate(([id, text]) => {
    const n = document.getElementById(id).firstChild;
    const r = document.createRange();
    r.setStart(n, n.data.indexOf(text));
    r.setEnd(n, n.data.indexOf(text) + text.length);
    const b = r.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, [id, text]);
  // What the page's own world sees painted, per colour.
  const painted = () => page.evaluate(() => {
    const o = {};
    for (const c of ['yellow', 'green', 'blue', 'pink']) {
      const hl = CSS.highlights.get('kit-hl-' + c);
      if (hl) o[c] = Array.from(hl).map((r) => r.toString().replace(/\s+/g, ' ')).sort();
    }
    return o;
  });
  const items = () => (((t.data('highlighter') || {}).pages || {})[ADDR] || { items: [] }).items;
  const keysHeard = () => page.evaluate(() => window.__keys.filter((c) => c === 'KeyY').length);
  const J = JSON.stringify;

  await page.goto(ADDR);
  await t.wait(300);

  // 1. by the shortcut (yellow), across elements, and from the bubble with a colour (green)
  await select('a', 'Sea stars cling');
  await page.keyboard.press('Alt+Shift+KeyY');
  await select('split', 'crabs borrow empty shells');
  await page.keyboard.press('Alt+Shift+KeyY');
  const w = await point('b', 'Anemones');
  await page.mouse.dblclick(w.x, w.y);
  await t.wait(120);
  const bubbleShown = await k.visible('.hl-bubble');
  await k.click('.hl-bubble .hl-dot[data-color="green"]');
  await t.wait(100);
  let p = await painted();
  const first = items().find((x) => x.text === 'Sea stars cling') || {};
  t.check('highlights by the shortcut and by the bubble with a colour; saved as text with what comes before and after; the key stays Kit\'s',
    bubbleShown && J(p) === J({ yellow: ['Sea stars cling', 'crabs borrow empty shells'], green: ['Anemones'] }) &&
      first.color === 'yellow' && first.before.endsWith('Tide pools ') && first.after.startsWith(' to the rocks') &&
      !(await k.visible('.hl-bubble')) && (await keysHeard()) === 0,
    { bubbleShown, p, items: items(), heard: await keysHeard() });

  // 2. no bubble while typing in a field, and there the shortcut is the site's
  const box = await page.locator('#box').boundingBox();
  await page.mouse.dblclick(box.x + 14, box.y + 12);
  await t.wait(120);
  const typingBubble = await k.visible('.hl-bubble');
  await page.keyboard.press('Alt+Shift+KeyY');
  await t.wait(80);
  t.check('no bubble while selecting in a text box, and the shortcut there goes to the site',
    !typingBubble && items().length === 3 && (await keysHeard()) === 1, { typingBubble, n: items().length, heard: await keysHeard() });

  // late text: highlight it once it has arrived; then a saved highlight whose text is not on the page
  await page.evaluate(() => document.activeElement.blur());
  await t.wait(1500);
  await select('lp', 'Barnacles arrive');
  await page.keyboard.press('Alt+Shift+KeyY');
  await t.wait(80);
  const seeded = t.data('highlighter');
  seeded.pages[ADDR].items.push({ id: 'gone1', color: 'pink', text: 'Octopus ink clouds the pool', before: '', after: '', note: '', at: Date.now() });
  t.GM['kit:data:highlighter'] = J(seeded);

  // 3. after a reload: repainted, also across elements and once the late text has arrived
  await page.reload();
  await t.wait(400);
  const early = await painted();
  await t.wait(1700);
  p = await painted();
  t.check('saved and painted again after a reload, across elements, and for text that arrives late',
    J(early) === J({ yellow: ['Sea stars cling', 'crabs borrow empty shells'], green: ['Anemones'] }) &&
      J(p) === J({ yellow: ['Barnacles arrive', 'Sea stars cling', 'crabs borrow empty shells'], green: ['Anemones'] }),
    { early, p });

  // 4. the menu lists them; the missing one is kept and marked
  await t.expand('highlighter');
  const listed = await k.texts(ROW + ' .hl-item');
  t.check('the menu lists this page\'s highlights; one whose text is not on the page shows "not found on this visit"',
    listed.length === 5 && listed.some((x) => /Octopus ink/.test(x) && /not found on this visit/.test(x)) &&
      listed.filter((x) => /not found/.test(x)).length === 1 && items().some((x) => x.id === 'gone1'),
    listed);
  await t.closeMenu();

  // 5. the popover: colour, note, delete
  const s = await point('a', 'Sea stars');
  await page.mouse.click(s.x, s.y);
  await t.wait(120);
  const popShown = await k.visible('.hl-pop');
  await k.click('.hl-pop .hl-dot[data-color="blue"]');
  await k.fill('.hl-pop textarea', 'Five arms, sometimes more');
  await k.click('.hl-pop .hl-save');
  await t.wait(80);
  const recoloured = (await painted()).blue;
  const saved = items().find((x) => x.text === 'Sea stars cling') || {};
  await t.shot('highlighter-popover.png');

  // 6. Export all copies Markdown grouped by page
  await t.expand('highlighter');
  await k.click(ROW + ' button', { text: 'Export all' });
  await t.wait(120);
  const clip = (t.events.filter((e) => e.type === 'clip').pop() || {}).text || '';
  t.check('Export all copies Markdown: title, address, date, then each highlight as a quote with its note',
    /^# Highlights\n\n## Tide pools\nhttp:\/\/shore\.test\/pools\nHighlighted \w+ \d+, \d{4}\n/.test(clip) &&
      clip.includes('> Sea stars cling\n\nNote: Five arms, sometimes more\n') && clip.includes('> crabs borrow empty shells') && clip.includes('> Octopus ink clouds the pool'),
    clip);
  await t.closeMenu();

  await page.mouse.click(s.x, s.y);
  await t.wait(120);
  await k.click('.hl-pop .hl-delete');
  await t.wait(100);
  p = await painted();
  t.check('clicking a highlight opens its popover, which changes its colour, saves a note and deletes it',
    popShown && J(recoloured) === J(['Sea stars cling']) && saved.color === 'blue' && saved.note === 'Five arms, sometimes more' &&
      !items().some((x) => x.text === 'Sea stars cling') && !J(p).includes('Sea stars') && !(await k.visible('.hl-pop')),
    { popShown, recoloured, saved, p });

  // 7. switched off: nothing painted, no bubble, the key is the site's
  await t.toggleTool('highlighter');
  await t.closeMenu();
  const before = items().length;
  await page.mouse.dblclick(w.x, w.y);
  await t.wait(120);
  const offBubble = await k.visible('.hl-bubble');
  await select('a', 'low tide');
  await page.keyboard.press('Alt+Shift+KeyY');
  await t.wait(80);
  p = await painted();
  t.check('switched off: nothing painted, no bubble, the shortcut goes to the site, the saved highlights are kept',
    t.settings().tools.highlighter.on === false && J(p) === '{}' && !offBubble && items().length === before && before === 4 && (await keysHeard()) === 1,
    { p, offBubble, n: items().length, heard: await keysHeard() });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
