// The menu's tool views (list, grid, gallery) and colours of your own (since 1.26.0).
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/menu-views.test.js
const { launch } = require('./harness');

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body style="margin:0;height:1200px;background:#ece9e2">
<h1 style="margin:40px">Shop</h1></body></html>`;
const route = (url) => (url.hostname === 'shop.test' ? PAGE : null);
const J = JSON.stringify;
const MINE = [{ id: 'mine1', name: 'Price helper', summary: 'Shows prices in pounds', code: '// nothing', on: true, sites: ['shop.test'], at: 1 }];
const HOOK = { name: 'hook', code: '    window.__manual = () => asstManual(0);\n' };

(async () => {
  const t = await launch({ tools: ['clean-links', 'copy-unlock', 'palette', 'site-timer'], route, extra: [HOOK] });
  const { page } = t;
  t.GM['kit:custom'] = J(MINE);
  const settings = () => t.saved('kit:settings', {});
  const menu = async () => {
    await page.keyboard.press('Alt+Shift+KeyK');
    await t.wait(100);
  };
  const gear = async () => {
    await t.ui('[data-menu-settings]').click();
    await t.wait(60);
  };
  const back = async () => {
    await t.ui('[data-menu-back]').click();
    await t.wait(60);
  };
  // Where each tool's tile is, and what it shows.
  const tiles = () =>
    page.evaluate(() =>
      Array.from(window.__kitRoot.querySelectorAll('.tgrid > .tool')).map((el) => {
        const r = el.getBoundingClientRect();
        const blurb = el.querySelector('.tblurb');
        return { id: el.getAttribute('data-tool') || (el.classList.contains('custom') ? 'mine' : null), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), sw: el.querySelectorAll('.thead > .sw').length, blurb: !!blurb && getComputedStyle(blurb).display !== 'none', view: el.parentElement.getAttribute('data-view') };
      })
    );
  const menuStyle = () =>
    page.evaluate(() => {
      const m = window.__kitRoot.querySelector('.menu');
      return { bg: getComputedStyle(m).backgroundColor, fg: getComputedStyle(m).color, acc: getComputedStyle(m).getPropertyValue('--acc').trim(), line: getComputedStyle(m).getPropertyValue('--line').trim() };
    });
  await page.goto('http://shop.test/');
  await t.wait(150);
  await menu();

  // 1. Grid: small tiles, several to a row, each with its name and switch (your own tools too); saved
  await gear();
  await t.ui('[data-pref="view"] [data-value="grid"]').click();
  await t.wait(60);
  await back();
  const grid = await tiles();
  // (since 1.43.0 the tools that work by themselves are tiles of their own, in the background section)
  const row1 = Math.max(...grid.map((g) => grid.filter((x) => x.y === g.y).length));
  t.check('Grid view: the tools are small tiles, several to a row, each with its name and switch and no description (your own tools too), and the choice is saved', settings().menu.view === 'grid' && grid.length >= 5 && row1 >= 3 && grid.every((x) => x.sw === 1 && !x.blurb && x.view === 'grid') && grid.some((x) => x.id === 'mine'), { grid, row1, menu: settings().menu });

  // 2. A tile's switch works; clicking a tile opens its part across the whole width, with its Settings box
  await t.ui('.tgrid > .tool[data-tool="copy-unlock"] .sw').click();
  await t.wait(60);
  const offNow = settings().tools['copy-unlock'].on === false;
  await t.ui('.tgrid > .tool[data-tool="copy-unlock"] .sw').click();
  await t.wait(60);
  await t.ui('.tgrid > .tool[data-tool="clean-links"] .tmain').click();
  await t.wait(60);
  const open = await page.evaluate(() => {
    const el = window.__kitRoot.querySelector('.tgrid > .tool[data-tool="clean-links"]');
    return { w: Math.round(el.getBoundingClientRect().width), grid: Math.round(el.parentElement.getBoundingClientRect().width), settings: el.querySelectorAll('[data-settings="clean-links"]').length };
  });
  t.check('Grid view: a tile\'s switch turns its tool off and on, and clicking a tile opens that tool\'s part across the whole width with its Settings box', offNow && settings().tools['copy-unlock'].on !== false && open.settings === 1 && open.w === open.grid, open);
  await t.ui('.tgrid > .tool[data-tool="clean-links"] .tmain').click();
  await t.wait(60);

  // 3. Gallery: larger cards with the description; the search and the person's order still apply
  await gear();
  await t.ui('[data-pref="view"] [data-value="gallery"]').click();
  await t.wait(40);
  await t.ui('[data-pref="sort"] [data-value="custom"]').click(); // "Most used" is the default since 1.43.0
  await t.wait(40);
  const firstName = await t.ui('.orow .oname').first().textContent();
  await t.ui('.orow').first().locator('[data-move="down"]').click();
  await t.wait(40);
  const order = settings().menu.order.filter((id) => id === 'claude' || id === 'palette'); // the main list's tools
  await back();
  const gal = await tiles();
    await t.ui('.msearch-in').click();
  await page.keyboard.type('unlock');
  await t.wait(60);
  const found = (await t.ui('.tgrid > .tool .tname').allTextContents()).map((n) => n.replace(/\d+×$/, ''));
  const stray = await page.evaluate(() => /null/.test(window.__kitRoot.querySelector('.mb').textContent));
  await t.ui('.msearch-x').click();
  await t.wait(40);
  t.check('Gallery view: larger cards with the description and a switch, in the person\'s own order, and the search filters them', gal.length === grid.length && gal.every((x) => x.sw === 1 && x.blurb && x.view === 'gallery') && gal[0].w > grid[0].w && gal[0].h > grid[0].h && gal[0].id === order[0] && gal[1].id === order[1] && firstName && J(found) === J(['Copy unlocker']) && !stray, { gal, order, found, stray });

  // 4. Colours: a colour code shows at once (a live preview, not saved yet) and is kept on Enter; a bad code is refused
  await gear();
  const bgBox = t.ui('[data-colour-code="bg"]');
  await bgBox.click();
  await page.keyboard.type('#102030');
  await t.wait(60);
  const live = await menuStyle();
  const unsaved = !settings().menu.colors;
  await page.keyboard.press('Enter');
  await t.wait(60);
  const fgBox = t.ui('[data-colour-code="fg"]');
  await fgBox.click();
  await page.keyboard.type('zz9');
  await page.keyboard.press('Enter');
  await t.wait(60);
  const bad = (await fgBox.getAttribute('class')).includes('bad');
  await fgBox.press('Escape');
  await t.wait(40);
  const accBox = t.ui('[data-colour-code="acc"]');
  await accBox.click();
  await page.keyboard.type('#ff8800');
  await page.keyboard.press('Enter');
  await t.wait(60);
  const kept = await menuStyle();
  const pickVal = await t.ui('[data-colour-pick="bg"]').inputValue();
  const shot = await t.shot('menu-views-colours.png');
  t.check('Colours: a typed colour code changes the menu at once without saving, Enter keeps it, a code that is not a colour is refused, and the colour chooser shows the colour', /rgba\(16, 32, 48, 0\.97\)/.test(live.bg) && unsaved && J(settings().menu.colors) === J({ bg: '#102030', acc: '#ff8800' }) && bad && /rgba\(16, 32, 48/.test(kept.bg) && kept.acc === '#ff8800' && pickVal === '#102030', { live, kept, colors: settings().menu.colors, bad, pickVal, shot: !!shot });

  // 5. A warning when text and background are too alike, live while typing; it goes when they are far apart
  await fgBox.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('#203040');
  await t.wait(60);
  const warn = await t.ui('[data-colour-warn]').isVisible();
  const warnText = await t.ui('[data-colour-warn]').textContent();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('#f5f0e0');
  await page.keyboard.press('Enter');
  await t.wait(60);
  const noWarn = !(await t.ui('[data-colour-warn]').isVisible());
  const textCol = (await menuStyle()).fg;
  t.check('Colours: text too close to the background brings a warning at once; a readable text colour takes it away and is used', warn && /too alike to read/.test(warnText) && noWarn && textCol === 'rgb(245, 240, 224)' && settings().menu.colors.fg === '#f5f0e0', { warn, warnText, noWarn, textCol });

  // 6. Kit's other windows (the chat here) take the colours, unless that switch is off
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(120);
  const chatBg = () => page.evaluate(() => getComputedStyle(window.__kitRoot.querySelector('.asst-win')).backgroundColor);
  const chatOn = await chatBg();
  await page.keyboard.press('Alt+Shift+KeyM');
  await menu();
  await gear();
  await t.ui('[data-pref="colorsAll"] .sw').click();
  await t.wait(60);
  const menuStill = (await menuStyle()).bg;
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(120);
  const chatOff = await chatBg();
  await page.keyboard.press('Alt+Shift+KeyM');
  t.check('Colours: the chat window takes them too, and with that switch off only the menu has them', /rgba\(16, 32, 48/.test(chatOn) && /rgba\(20, 23, 26/.test(chatOff) && /rgba\(16, 32, 48/.test(menuStill) && settings().menu.colorsAll === false, { chatOn, chatOff, menuStill });

  // 7. Kept after a reload; a saved value that is not a colour is ignored; the manual tells Claude
  const st = settings();
  st.menu.colors.line = 'red;background:url(x)';
  t.GM['kit:settings'] = J(st);
  await page.reload();
  await t.wait(150);
  await menu();
  const after = await menuStyle();
  const view = await t.ui('.tgrid').first().getAttribute('data-view');
  const manual = await page.evaluate(() => window.__manual());
  t.check('After a reload the gallery view and the colours are still there, a saved value that is not a colour is ignored, and the manual describes both', view === 'gallery' && /rgba\(16, 32, 48/.test(after.bg) && !/url|red/.test(after.line) && /tool view gallery/.test(manual) && /colours: the person's own \(background #102030, text #f5f0e0, accent #ff8800\), not used in the chat/.test(manual), { view, after, manual: (manual.match(/tool view.{0,400}/) || [''])[0] });

  // 8. "Back to theme colours" (with Undo), and "Reset all menu settings" clears colours and the view
  await gear();
  await t.ui('[data-colour-reset]').click();
  await t.wait(60);
  const themed = !settings().menu.colors && /rgba\(20, 23, 26/.test((await menuStyle()).bg);
  await t.ui('.toast button', { hasText: 'Undo' }).last().click();
  await t.wait(60);
  const undone = !!(settings().menu.colors && settings().menu.colors.bg === '#102030');
  await t.ui('[data-menu-reset]').click();
  await t.wait(60);
  await back();
  const list = await t.ui('.tgrid').count();
  t.check('"Back to theme colours" forgets them (Undo brings them back), and "Reset all menu settings" clears the colours and returns to the list', themed && undone && J(settings().menu) === '{}' && list === 0 && /rgba\(20, 23, 26/.test((await menuStyle()).bg), { themed, undone, menu: settings().menu, list });

  await t.done();
})();
