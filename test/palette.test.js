// Command palette.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/palette.test.js
const { launch } = require('./harness');

// The page writes down every key and every bit of typing it hears, to show that typing in the palette stays in Kit.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body>
<h1>Shop</h1><input id="box">
<script>window.__heard = [];
for (const t of ['keydown', 'keyup', 'keypress']) window.addEventListener(t, (e) => window.__heard.push(t + ':' + e.code), true);
for (const t of ['beforeinput', 'input', 'textInput', 'compositionend']) window.addEventListener(t, (e) => window.__heard.push(t + ':' + (e.data || '')), true);</script>
</body></html>`;

const route = (url) => (url.hostname === 'shop.test' ? PAGE : null);
const MODS = /^key(down|up):(Alt|Shift|Control|Meta)(Left|Right)$/;

// Apart from the page (a separate JavaScript world, as Tampermonkey runs Kit): run first, reported with the rest.
async function apart() {
  const u = await launch({ tools: ['palette', 'clean-links'], route, world: 'isolated' });
  await u.page.goto('http://shop.test/');
  await u.wait(150);
  await u.page.keyboard.press('Alt+Shift+KeyP');
  await u.wait(80);
  await u.page.keyboard.type('copy clean');
  await u.wait(60);
  const one = await u.kit.texts('.palette-row .palette-label');
  await u.page.keyboard.press('Enter');
  await u.wait(150);
  const c2 = u.events.filter((e) => e.type === 'clip').pop();
  const heard2 = (await u.kit.page(() => window.__heard)).filter((x) => !/^key(down|up):(Alt|Shift)(Left|Right)$/.test(x));
  const errs = u.events.filter((e) => e.type === 'error');
  await u.browser.close();
  return { name: 'apart from the page: the palette filters, runs the command, and the page hears nothing typed', ok: one.length === 1 && !!c2 && c2.text === 'http://shop.test/' && heard2.length === 0 && !errs.length, detail: { one, c2, heard2, errs } };
}

(async () => {
  const iso = await apart();
  const t = await launch({ tools: ['palette', 'clean-links', 'copy-unlock'], route });
  const { page } = t;
  const box = () => t.ui('.palette-box');
  const shown = () => box().isVisible().catch(() => false);
  const rows = () => t.ui('.palette-row .palette-label').allTextContents();
  const pal = async (text) => {
    await page.keyboard.press('Alt+Shift+KeyP');
    await t.wait(80);
    if (text) await page.keyboard.type(text);
    await t.wait(60);
  };

  await page.goto('http://shop.test/?utm_source=x');
  await t.wait(150);

  // 1. Opens and closes; it lists commands from the live registry
  await page.focus('#box');
  await pal('');
  const all = await rows();
  const want = ['Open the Kit menu', 'Put Kit\'s windows back where they started', 'Open the Claude chat', 'Copy unlocker: Unlock or lock this site', 'Clean links: Copy a clean link to this page', 'Switch Clean links off for this site', 'Open Clean links in the menu'];
  const open1 = (await shown()) && (await t.kit.active()).cls.includes('palette-in') && want.every((w) => all.includes(w)) && !all.some((r) => /Command palette|Claude: Open the chat/.test(r));
  await page.keyboard.press('Escape');
  await t.wait(80);
  const esc = !(await shown());
  await page.keyboard.type('a');
  await pal('');
  await page.keyboard.press('Alt+Shift+KeyP');
  await t.wait(80);
  await page.evaluate(() => (window.__heard = [])); // from here on the page should hear nothing typed in Kit
  t.check('opens with its shortcut listing every kind of command; Esc and the shortcut close it, and the cursor goes back to the page', open1 && esc && !(await shown()) && (await page.inputValue('#box')) === 'a', { all, esc });

  // 2. Filtering and keyboard choice: words in any order, first letters, arrows and Enter
  await pal('site unlock');
  const any = await rows();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await t.wait(150);
  const unlocked = ((t.data('copy-unlock') || {}).sites || []).includes('shop.test');
  await pal('ccl');
  const initials = await rows();
  await page.keyboard.press('Enter');
  await t.wait(150);
  const clip = t.events.filter((e) => e.type === 'clip').pop();
  t.check('words in any order and first letters filter the list; Enter runs an action (unlock) and a shortcut command (clean link)', any.length === 3 && any[0] === 'Copy unlocker: Unlock or lock this site' && initials.length === 1 && /Copy a clean link/.test(initials[0]) && unlocked && !!clip && clip.text === 'http://shop.test/', { any, initials, data: t.data('copy-unlock'), clip });

  await pal('clean');
  const clean = await rows();
  await page.keyboard.press('ArrowDown');
  await t.wait(40);
  const sel = await t.ui('.palette-row.sel .palette-label').textContent();
  await page.keyboard.press('Enter');
  await t.wait(150);
  const off = ((t.settings().tools['clean-links'] || {}).sitesOff || []).includes('shop.test');
  t.check('the down arrow moves the choice and a switch command switches the tool off for this site', clean[0] === 'Clean links: Copy a clean link to this page' && sel === 'Switch Clean links off for this site' && off && !(await shown()), { clean, sel, s: t.settings().tools['clean-links'] });

  // 3. The commands used last come first, also after a reload
  const heardBefore = await page.evaluate(() => window.__heard);
  await page.reload();
  await t.wait(150);
  await pal('');
  const after = await rows();
  const tags = await t.ui('.palette-row .tag').count();
  t.check('after a reload the commands used last come first, marked Recent', after[0] === 'Switch Clean links on for this site' && after[1] === 'Copy unlocker: Unlock or lock this site' && tags === 2 && !after.some((r) => /Clean links: Copy/.test(r)), { after, tags, saved: t.data('palette') });
  await t.shot('palette-open.png');

  // 4. Nothing matches: "Ask Claude" puts the text in the chat's box, unsent
  await page.keyboard.type('zzqq when is it due');
  await t.wait(60);
  const ask = await rows();
  await page.keyboard.press('Enter');
  await t.wait(200);
  const chatBox = t.ui('.asst-win .asst-in');
  t.check('when nothing matches, "Ask Claude" opens the chat with the text in its box and sends nothing', ask.length === 1 && ask[0] === 'Ask Claude: zzqq when is it due' && (await chatBox.isVisible()) && (await chatBox.inputValue()) === 'zzqq when is it due' && !t.events.some((e) => e.type === 'api' || e.type === 'tab'), { ask, value: await chatBox.inputValue().catch(() => null) });
  await page.keyboard.press('Escape');
  await t.wait(60);

  // 5. Typing in the box never reaches the site; and switched off, it is gone
  const heard = heardBefore.concat(await page.evaluate(() => window.__heard)).filter((x) => !MODS.test(x));
  await t.toggleTool('palette');
  await t.closeMenu();
  await pal('');
  t.check('the site heard none of the typing, arrows or Enter in the palette; switched off, its shortcut does nothing and goes to the site', heard.length === 0 && !(await shown()) && (await t.ui('.palette-box').count()) === 0 && (await page.evaluate(() => window.__heard.includes('keydown:KeyP'))), heard.slice(0, 12));
  t.check(iso.name, iso.ok, iso.detail);
  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
