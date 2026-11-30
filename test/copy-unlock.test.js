// Copy unlocker.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/copy-unlock.test.js
// The fixture page blocks everything the tool unlocks, the usual ways: listeners on the window (added by the page's
// own script, which runs after Kit starts) that refuse copy, cut, paste, right-click, selecting and dragging, refuse
// Ctrl+C/V/X/A, and put "no copying" on the clipboard instead; plus a style rule that makes the text unselectable.
// Each probe tries for real: drag-selects the text, right-clicks it, copies a box with Ctrl+A and Ctrl+C, pastes.
const { launch } = require('./harness');

const BLOCKER = `<!doctype html><html><head><meta charset="utf-8"><title>No copying</title>
<style>body{font:16px/1.5 sans-serif;margin:30px} #text{user-select:none;-webkit-user-select:none} textarea{display:block;margin:8px 0}</style></head>
<body><p id="text">Words that this site does not want anyone to copy at all.</p>
<textarea id="src">secret words</textarea><textarea id="box"></textarea>
FRAME
<script>
window.__blocked = [];
for (const t of ['copy', 'cut', 'paste', 'contextmenu', 'selectstart', 'dragstart'])
  window.addEventListener(t, (e) => {
    window.__blocked.push(t);
    e.preventDefault();
    if (t === 'copy' && e.clipboardData) e.clipboardData.setData('text/plain', 'no copying');
  }, true);
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && /^[cvxa]$/i.test(e.key)) { window.__blocked.push('key-' + e.key.toLowerCase()); e.preventDefault(); }
}, true);
document.oncontextmenu = () => false;
</script></body></html>`;
const TOP = BLOCKER.replace('FRAME', '<iframe id="fr" src="/frame" style="width:560px;height:230px;border:1px solid #ccc"></iframe>');
const INNER = BLOCKER.replace('FRAME', '');

(async () => {
  const route = (url) => (url.hostname === 'copy.test' || url.hostname === 'other.test' ? (url.pathname === '/frame' ? INNER : TOP) : null);
  const frameOf = async (p) => {
    const h = await p.waitForSelector('#fr');
    const f = await h.contentFrame();
    await f.waitForSelector('#box');
    return f;
  };

  // Tries everything once in a page or frame, with real input. Returns what worked and what the site heard.
  async function probe(tt, f) {
    const p = tt.page;
    f = f || p;
    await f.evaluate(() => {
      window.__blocked = [];
      window.getSelection().removeAllRanges();
    });
    const r = await f.locator('#text').boundingBox();
    await p.mouse.move(r.x + 4, r.y + r.height / 2);
    await p.mouse.down();
    await p.mouse.move(r.x + r.width - 4, r.y + r.height / 2, { steps: 6 });
    await p.mouse.up();
    const sel = await f.evaluate(() => window.getSelection().toString());
    await p.mouse.click(r.x + 20, r.y + r.height / 2, { button: 'right' });
    await tt.setClipboard('before');
    await f.focus('#src');
    await p.keyboard.press('Control+A');
    await p.keyboard.press('Control+C');
    await tt.wait(80);
    const copied = await p.evaluate(() => navigator.clipboard.readText()).catch((e) => 'error ' + e.message);
    await f.fill('#box', '');
    await f.focus('#box');
    await p.keyboard.press('Control+V');
    await tt.wait(80);
    const pasted = await f.inputValue('#box');
    const heard = await f.evaluate(() => window.__blocked.slice());
    const look = await f.evaluate(() => getComputedStyle(document.getElementById('text')).userSelect);
    const works = sel.length > 20 && copied === 'secret words' && pasted === 'secret words' && heard.length === 0 && look === 'text';
    const blocked = sel === '' && copied !== 'secret words' && pasted === '' && heard.includes('contextmenu') && look === 'none';
    return { works, blocked, sel, copied, pasted, heard, look };
  }

  // A same-site frame, in the ordinary page world (where frames hear changes to saved values, as under
  // Tampermonkey). The site starts unlocked; the shortcut pressed inside the frame is handed up to the top window.
  const t2 = await launch({ tools: ['copy-unlock'], route, GM: { 'kit:data:copy-unlock': JSON.stringify({ sites: ['copy.test'] }) } });
  await t2.page.goto('https://copy.test/');
  const f2 = await frameOf(t2.page);
  const inFrame = await probe(t2, f2);
  await f2.focus('#box');
  await t2.page.keyboard.press('Alt+Shift+KeyU');
  await t2.wait(200);
  const toastF = (await t2.toasts()).find((x) => x.includes('locked again')) || '';
  const frameAgain = await probe(t2, f2);
  const topAgain = await probe(t2);
  const frameSites = (t2.data('copy-unlock') || {}).sites || [];
  await t2.browser.close();

  // Everything else runs with Kit in a separate JavaScript world, as Tampermonkey runs it.
  const t = await launch({ tools: ['copy-unlock'], route, world: 'isolated' });
  const { page } = t;
  const k = t.kit;
  const sites = () => ((t.data('copy-unlock') || {}).sites || []);

  // 1. before opting in, the site blocks everything
  await page.goto('https://copy.test/');
  await frameOf(page);
  const before = await probe(t);
  t.check('before opting in, the site blocks selecting, right-click, copy and paste', before.blocked && sites().length === 0, before);

  // 2. the shortcut unlocks this site, says so, and it holds after a reload; the site hears none of it
  await page.mouse.click(5, 5);
  await page.keyboard.press('Alt+Shift+KeyU');
  await t.wait(120);
  const toast1 = (await t.toasts()).find((x) => x.startsWith('Copy and paste')) || '';
  const now = await probe(t);
  await page.reload();
  await frameOf(page);
  const after = await probe(t);
  t.check('the shortcut unlocks the site with a toast; selecting, right-click, copy and paste work at once and after a reload',
    toast1 === 'Copy and paste unlocked on copy.test' && sites().join() === 'copy.test' && now.works && after.works, { toast1, sites: sites(), now, after });

  // 3. (from the page-world run above)
  t.check('it works inside a same-site frame, and the shortcut there locks the site again, top and frame, with a toast',
    inFrame.works && toastF === 'Copy and paste locked again on copy.test' && frameSites.length === 0 && frameAgain.blocked && topAgain.blocked,
    { inFrame, toastF, frameSites, frameAgain, topAgain });

  // 4. only the opted-in site is affected; the menu lists it with a button that locks it again
  await page.goto('https://other.test/');
  await frameOf(page);
  const other = await probe(t);
  await page.goto('https://copy.test/');
  await frameOf(page);
  const ROW = await t.expand('copy-unlock');
  const listed = await k.texts(ROW + ' .cu-row .cu-site');
  const button = await k.text(ROW + ' [data-action="here"]');
  await t.shot('copy-unlock-menu.png');
  await k.click(ROW + ' .cu-lock');
  await t.wait(150);
  const listedAfter = await k.count(ROW + ' .cu-row');
  const toast2 = (await t.toasts()).find((x) => x.includes('locked again')) || '';
  await t.closeMenu();
  const lockedByMenu = await probe(t);
  t.check('only the unlocked site is affected, and the menu lists it with a button that locks it again',
    other.blocked && listed.join() === 'copy.test' && /Lock this site again/.test(button) && listedAfter === 0 && sites().length === 0 &&
      toast2 === 'Copy and paste locked again on copy.test' && lockedByMenu.blocked,
    { other, listed, button, listedAfter, toast2, lockedByMenu });

  // 5. off means off: an unlocked site blocks again once the tool is switched off, at once and after a reload
  await page.mouse.click(5, 5);
  await page.keyboard.press('Alt+Shift+KeyU');
  await t.wait(120);
  await t.toggleTool('copy-unlock');
  await t.closeMenu();
  const offNow = await probe(t);
  await page.reload();
  await frameOf(page);
  const offLater = await probe(t);
  t.check('switched off means off: the unlocked site blocks again, at once and after a reload',
    t.settings().tools['copy-unlock'].on === false && sites().join() === 'copy.test' && offNow.blocked && offLater.blocked,
    { offNow, offLater });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
