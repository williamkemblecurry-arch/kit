// The menu's search bar, each tool's Settings box (rename, reset) and the menu's own settings (since 1.25.0).
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/menu-settings.test.js
const { launch } = require('./harness');

// The page writes down every key and bit of typing it hears, to show that typing in the search box stays in Kit.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body style="margin:0;height:1200px;background:#ece9e2">
<h1 style="margin:40px">Shop</h1><input id="box">
<script>window.__heard = [];
for (const t of ['keydown', 'keypress']) window.addEventListener(t, (e) => window.__heard.push(t + ':' + e.code), true);
for (const t of ['beforeinput', 'input', 'textInput']) window.addEventListener(t, (e) => window.__heard.push(t + ':' + (e.data || '')), true);</script>
</body></html>`;
const route = (url) => (url.hostname === 'shop.test' ? PAGE : null);
const J = JSON.stringify;
// One of the person's own tools, with an option and a shortcut.
const MINE = [{ id: 'mine1', name: 'Price helper', summary: 'Shows prices in pounds', code: '// nothing', on: true, sites: ['shop.test'], at: 1, options: [{ id: 'cur', label: 'Currency', type: 'select', default: 'gbp', choices: [['gbp', 'Pounds'], ['eur', 'Euros']] }], keys: [{ id: 'go', label: 'Convert prices', combo: { code: 'KeyO', alt: true, shift: true } }] }];
const HOOK = { name: 'hook', code: '    window.__manual = () => asstManual(0);\n' };

// Apart from the page (a separate JavaScript world, as Tampermonkey runs Kit): search, the gear, a theme.
async function apart() {
  const u = await launch({ tools: ['clean-links', 'copy-unlock'], route, world: 'isolated' });
  await u.page.goto('http://shop.test/');
  await u.wait(150);
  await u.page.keyboard.press('Alt+Shift+KeyK');
  await u.wait(100);
  await u.kit.click('.msearch-in');
  await u.page.keyboard.type('unlock');
  await u.wait(80);
  const rows = await u.kit.texts('.menu .tool .tname');
  await u.kit.click('[data-menu-settings]');
  await u.kit.click('[data-pref="theme"] [data-value="light"]');
  await u.wait(80);
  const light = (await u.kit.attr('.menu', 'class')).includes('lt');
  const heard = (await u.kit.page(() => window.__heard)).filter((x) => !/(Alt|Shift)(Left|Right)$/.test(x));
  const errs = u.events.filter((e) => e.type === 'error');
  await u.browser.close();
  return { name: 'apart from the page: the search filters, the gear opens the settings, the light theme applies, and the page hears no typing', ok: J(rows) === J(['Copy unlocker']) && light && heard.length === 0 && !errs.length, detail: { rows, light, heard, errs } };
}

(async () => {
  const iso = await apart();
  const t = await launch({ tools: ['clean-links', 'copy-unlock', 'palette'], route, extra: [HOOK] });
  const { page } = t;
  t.GM['kit:custom'] = J(MINE);
  const names = async () => (await t.ui('.menu .tool .tname').allTextContents()).map((n) => n.replace(/\d+×$/, '')); // without the use counts (1.43.0)
  const settings = () => t.saved('kit:settings', {});
  const menu = async () => {
    await page.keyboard.press('Alt+Shift+KeyK');
    await t.wait(100);
  };
  await page.goto('http://shop.test/');
  await t.wait(150);
  await menu();

  // 1. Search: names, descriptions, options and shortcuts (your own tools too); Enter opens the first; clearing shows all
  const before = (await names()).length;
  await t.ui('.msearch-in').click();
  await page.evaluate(() => (window.__heard = []));
  await page.keyboard.type('unlock');
  await t.wait(60);
  const byName = await names();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('alt+shift+l');
  await t.wait(60);
  const byKey = await names();
  const hit = await t.ui('.tool[data-tool="clean-links"] .thits').textContent().catch(() => '');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('euros');
  await t.wait(60);
  const byOption = await names();
  await page.keyboard.press('Enter');
  await t.wait(80);
  const mineOpen = await t.ui('.tool.custom.open [data-settings="user-mine1"]').count();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('zebra');
  await t.wait(60);
  const none = await t.ui('.mnone').count();
  await t.ui('.msearch-x').click();
  await t.wait(60);
  const after = (await names()).length;
  const heard = (await page.evaluate(() => window.__heard)).filter((x) => !/(Alt|Shift|Control)(Left|Right)$/.test(x));
  t.check('search filters by name, shortcut and option (your own tools too), Enter opens the first match, clearing shows everything, and the page hears none of it', J(byName) === J(['Copy unlocker']) && J(byKey) === J(['Clean links']) && /Matches: .*Copy a clean link/.test(hit) && J(byOption) === J(['Price helper']) && mineOpen === 1 && none === 1 && after === before && before >= 5 && heard.length === 0, { byName, byKey, hit, byOption, mineOpen, none, before, after, heard });

  // 2. A tool's Settings box: name, shortcut, site switch and reset in one place; renaming shows everywhere
  await t.ui('.tool[data-tool="clean-links"] .tmain').click();
  await t.wait(60);
  const box = t.ui('.tool[data-tool="clean-links"] .tset');
  const parts = (await box.locator('.grow').allTextContents()).join('|');
  await box.locator('[data-name]').fill('Tidy links');
  await box.locator('[data-name]').press('Enter');
  await t.wait(80);
  const shown = await t.ui('.tool[data-tool="clean-links"] .tname').textContent();
  const label = (settings().tools['clean-links'] || {}).label;
  const manual = await page.evaluate(() => window.__manual());
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+Shift+KeyP');
  await t.wait(80);
  await page.keyboard.type('tidy');
  await t.wait(60);
  const pal = await t.ui('.palette-row .palette-label').allTextContents();
  await page.keyboard.press('Escape');
  await menu();
  await t.ui('.tool[data-tool="clean-links"] [data-name-back]').click();
  await t.wait(60);
  const back = (await t.ui('.tool[data-tool="clean-links"] .tname').textContent()).replace(/\d+×$/, '');
  t.check('the Settings box gathers name, shortcut, site switch and reset; a new name shows in the menu, the palette and the manual, and "Original name" undoes it', /^Name\|Copy a clean link to this page\|.*Tidy links when you click them.*\|Use on shop\.test\|Pin to top\|(Not used yet|Used \d+ times?)$/.test(parts) && (await box.locator('[data-reset-tool]').count()) === 1 && shown === 'Tidy links' && label === 'Tidy links' && /TOOL clean-links "Clean links" \(renamed by the person; shown in the menu as "Tidy links"\)/.test(manual) && pal.includes('Tidy links: Copy a clean link to this page') && back === 'Clean links' && !(settings().tools['clean-links'] || {}).label, { parts, shown, label, pal, back });

  // 3. Reset to defaults puts name and site switch back, and Undo brings them back again
  await box.locator('[data-name]').fill('Mine');
  await box.locator('[data-name]').press('Enter');
  await t.wait(60);
  await t.ui('.tool[data-tool="clean-links"] .tset .line', { hasText: 'Use on' }).locator('.sw').click();
  await t.wait(60);
  const off = (settings().tools['clean-links'].sitesOff || []).includes('shop.test');
  await t.ui('.tool[data-tool="clean-links"] [data-reset-tool]').click();
  await t.wait(60);
  const reset = settings().tools['clean-links'];
  await t.ui('.toast button', { hasText: 'Undo' }).last().click();
  await t.wait(60);
  const undone = settings().tools['clean-links'];
  t.check('Reset to defaults clears the name and the site switch (the tool stays switched on), and Undo restores them', off && !reset.label && !(reset.sitesOff || []).length && reset.on !== false && undone.label === 'Mine' && undone.sitesOff.includes('shop.test'), { reset, undone });
  await t.ui('.tool[data-tool="clean-links"] [data-reset-tool]').click();
  await t.wait(60);

  // 4. Look: theme, text size, width, accent and spacing, saved in Tampermonkey's storage
  await t.ui('[data-menu-settings]').click();
  await t.wait(60);
  for (const [pref, value] of [['theme', 'light'], ['size', 'l'], ['width', 'l'], ['density', 'compact']]) {
    await t.ui('[data-pref="' + pref + '"] [data-value="' + value + '"]').click();
    await t.wait(40);
  }
  await t.ui('[data-pref="accent"] [data-value="pink"]').click();
  await t.wait(60);
  const look = await page.evaluate(() => {
    const m = window.__kitRoot.querySelector('.menu');
    return { cls: m.className, zoom: getComputedStyle(m.querySelector('.mb')).zoom, width: Math.round(m.getBoundingClientRect().width), acc: m.style.getPropertyValue('--acc'), bg: getComputedStyle(m).backgroundColor };
  });
  t.check('Look: light theme, larger text, a wider menu, a pink accent and compact spacing apply at once and are saved', /\blt\b/.test(look.cls) && /\bdense\b/.test(look.cls) && look.zoom === '1.12' && look.width === 500 && look.acc === '#c2337a' && /250, 251, 252/.test(look.bg) && J(settings().menu) === J({ theme: 'light', size: 'l', width: 'l', density: 'compact', accent: 'pink' }), { look, menu: settings().menu });
  await t.shot('menu-settings-look.png');

  // 5. Behaviour: close on a click outside; tools A to Z, or in an order of your own (arrows and dragging)
  await t.ui('[data-pref="outside"] .sw').click();
  await t.wait(40);
  await t.ui('[data-pref="sort"] [data-value="az"]').click();
  await t.wait(40);
  await t.ui('[data-menu-back]').click();
  await t.wait(40);
  const az = await names();
  await page.mouse.click(60, 400);
  await t.wait(60);
  const closed = !(await t.ui('.menu').isVisible());
  await menu();
  await t.ui('[data-menu-settings]').click();
  await t.ui('[data-pref="sort"] [data-value="custom"]').click();
  await t.wait(40);
  const first = await t.ui('.orow .oname').first().textContent();
  await t.ui('.orow').first().locator('[data-move="down"]').click();
  await t.wait(40);
  const moved = await t.ui('.orow .oname').nth(1).textContent();
  await page.evaluate(() => window.__kitRoot.querySelector('[data-order-list]').scrollIntoView({ block: 'center' }));
  const hb = await t.ui('.orow .ohandle').nth(2).boundingBox();
  const top = await t.ui('.orow').first().boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2, top.y + 4, { steps: 6 });
  await page.mouse.up();
  await t.wait(60);
  const dragged = await t.ui('.orow .oname').allTextContents();
  const stillOpen = await t.ui('.menu').isVisible();
  const order = settings().menu.order || [];
  await t.ui('[data-menu-back]').click();
  await t.wait(40);
  const listed = await names();
  const main = (l) => l.filter((n) => n === 'Claude' || n === 'Command palette'); // background tools are listed apart since 1.43.0
  t.check('Behaviour: A to Z sorts the tools, a click on the page closes the menu, and the arrows and dragging set an order of your own that the menu follows', J(az.slice(0, 3)) === J(az.slice(0, 3).slice().sort((a, b) => a.localeCompare(b))) && closed && moved === first && stillOpen && dragged[0] === 'Copy unlocker' && dragged.length >= 4 && order.length === dragged.length && main(listed).join() === main(dragged).join(), { az, closed, first, moved, dragged, order, listed });

  // 6. Shortcuts: one list with a clash warning; the menu's own shortcut can be changed
  await t.ui('[data-menu-settings]').click();
  await t.wait(40);
  // A clash: Clean links set to the palette's keys (saved by another tab, as the menu itself refuses it)
  const st = settings();
  st.tools['clean-links'] = Object.assign(st.tools['clean-links'] || {}, { keys: { copy: { code: 'KeyP', alt: true, shift: true } } });
  t.GM['kit:settings'] = J(st);
  await page.reload();
  await t.wait(150);
  await menu();
  await t.ui('[data-menu-settings]').click();
  await t.wait(60);
  const clashes = await t.ui('[data-part="shortcuts"] .clash.big').count();
  const lines = await t.ui('[data-part="shortcuts"] .line .grow').allTextContents();
  await t.ui('[data-menu-key]').click();
  await page.keyboard.press('Alt+Shift+KeyE');
  await t.wait(60);
  await page.keyboard.press('Escape');
  await t.wait(40);
  const gone = !(await t.ui('.menu').isVisible());
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(60);
  const oldKey = await t.ui('.menu').isVisible();
  await page.keyboard.press('Alt+Shift+KeyE');
  await t.wait(60);
  const newKey = await t.ui('.menu').isVisible();
  t.check('Shortcuts: every tool\'s shortcut in one list (your own tools too) with a warning on two that clash, and a new menu shortcut replaces Alt+Shift+K', clashes === 1 && ['Open the Kit menu', 'Copy a clean link to this page', 'Convert prices'].every((x) => lines.includes(x)) && gone && !oldKey && newKey && J(settings().menu.keys) === J([{ code: 'KeyE', alt: true, shift: true, ctrl: false, meta: false }]), { clashes, lines, oldKey, newKey, keys: settings().menu.keys });

  // 7. Reset all menu settings, with Undo; tools keep their own settings
  await t.ui('[data-menu-settings]').click();
  await t.wait(40);
  await t.ui('[data-menu-reset]').click();
  await t.wait(60);
  const cleared = settings().menu;
  const dark = !(await t.ui('.menu').getAttribute('class')).includes(' lt');
  const toolKept = !!settings().tools['clean-links'].keys;
  await t.ui('.toast button', { hasText: 'Undo' }).last().click();
  await t.wait(60);
  t.check('Reset all menu settings puts look, behaviour and the menu shortcut back (each tool keeps its own), and Undo restores them', J(cleared) === '{}' && dark && toolKept && settings().menu.theme === 'light' && !!settings().menu.keys, { cleared, after: settings().menu });

  t.check(iso.name, iso.ok, iso.detail);
  await t.done();
})();
