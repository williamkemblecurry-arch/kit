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
  const t = await launch({ tools: ['copy-unlock'], route });
  const { page } = t;
  const sites = () => ((t.data('copy-unlock') || {}).sites || []);
  const frame = async () => {
    const h = await page.waitForSelector('#fr');
    const f = await h.contentFrame();
    await f.waitForSelector('#box');
    return f;
  };

  // Tries everything once in a page or frame, with real input. Returns what worked and what the site heard.
  async function probe(f, tt) {
    tt = tt || t;
    const p = tt.page;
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

  // 1. before opting in, the site blocks everything
  await page.goto('https://copy.test/');
  await frame();
  const before = await probe(page);
  t.check('before opting in, the site blocks selecting, right-click, copy and paste', before.blocked && sites().length === 0, before);

  // 2. the shortcut unlocks this site, says so, and it holds after a reload; the site hears none of it
  await page.mouse.click(5, 5);
  await page.keyboard.press('Alt+Shift+KeyU');
  await t.wait(120);
  const toast1 = (await t.toasts()).find((x) => x.startsWith('Copy and paste')) || '';
  await page.reload();
  await frame();
  const after = await probe(page);
  t.check('the shortcut unlocks the site with a toast, and after a reload selecting, right-click, copy and paste all work',
    toast1 === 'Copy and paste unlocked on copy.test' && sites().join() === 'copy.test' && after.works, { toast1, sites: sites(), after });

  // 3. a same-site frame is unlocked too; the shortcut pressed inside the frame locks the site again, top and frame
  const f = await frame();
  const inFrame = await probe(f);
  await f.focus('#box');
  await page.keyboard.press('Alt+Shift+KeyU');
  await t.wait(200);
  const toast2 = (await t.toasts()).find((x) => x.includes('locked again')) || '';
  const frameAgain = await probe(f);
  const topAgain = await probe(page);
  t.check('it works inside a same-site frame, and the shortcut there locks the site again everywhere, with a toast',
    inFrame.works && toast2 === 'Copy and paste locked again on copy.test' && sites().length === 0 && frameAgain.blocked && topAgain.blocked,
    { inFrame, toast2, sites: sites(), frameAgain, topAgain });

  // 4. only the opted-in site is affected; the menu lists it with a button that locks it again
  await page.mouse.click(5, 5);
  await page.keyboard.press('Alt+Shift+KeyU');
  await t.wait(120);
  await page.goto('https://other.test/');
  await frame();
  const other = await probe(page);
  await page.goto('https://copy.test/');
  await frame();
  const row = await t.expand('copy-unlock');
  const listed = await row.locator('.cu-row .cu-site').allTextContents();
  const button = (await row.locator('[data-action="here"]').textContent()) || '';
  await t.shot('copy-unlock-menu.png');
  await row.locator('.cu-row .cu-lock').click();
  await t.wait(150);
  const listedAfter = await row.locator('.cu-row').count();
  await t.closeMenu();
  const lockedByMenu = await probe(page);
  t.check('only the unlocked site is affected, and the menu lists it with a button that locks it again',
    other.blocked && listed.join() === 'copy.test' && /Lock this site again/.test(button) && listedAfter === 0 && sites().length === 0 && lockedByMenu.blocked,
    { other, listed, button, listedAfter, lockedByMenu });

  // 5. off means off: an unlocked site is blocking again once the tool is switched off, and nothing of Kit's is left
  await page.mouse.click(5, 5);
  await page.keyboard.press('Alt+Shift+KeyU');
  await t.wait(120);
  await t.toggleTool('copy-unlock');
  await t.closeMenu();
  const offNow = await probe(page);
  await page.reload();
  await frame();
  const offLater = await probe(page);
  const offFrame = await probe(await frame());
  t.check('switched off means off: the unlocked site blocks again, at once and after a reload, frame included',
    t.settings().tools['copy-unlock'].on === false && sites().join() === 'copy.test' && offNow.blocked && offLater.blocked && offFrame.blocked,
    { offNow, offLater, offFrame });
  await t.done().catch(() => {});
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
