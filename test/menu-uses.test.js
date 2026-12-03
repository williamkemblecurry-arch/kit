// The menu sorted by use, use counts, "Suggested here", pinning and the background section (since 1.43.0).
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/menu-uses.test.js
const { launch } = require('./harness');

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body style="margin:0;height:1200px;background:#ece9e2">
<h1 style="margin:40px">Shop</h1><p id="p">Some words to copy.</p></body></html>`;
const route = (url) => (/^(shop|other)\.test$/.test(url.hostname) ? PAGE : null);
const J = JSON.stringify;
const NOW = Date.now();
const DAY = 864e5;
const MINE = [
  { id: 'mv1', name: 'Move windows', summary: 'Moves windows around', code: '// nothing', on: true, sites: ['*'], at: 1 },
  { id: 'pr1', name: 'Price helper', summary: 'Shows prices in pounds', code: '// nothing', on: true, sites: ['shop.test'], at: 2 },
];
// Cite is used most lately; Copy with source was used a lot, but 200 days ago (an old habit that has faded);
// Clean links is used most of all on this site, but works in the background.
const USES = {
  v: 1,
  t: {
    cite: { n: 12, s: 12, at: NOW, h: { 'shop.test': [6, 6, NOW] } },
    highlighter: { n: 4, s: 4, at: NOW, h: { 'shop.test': [4, 4, NOW] } },
    'copy-source': { n: 40, s: 40, at: NOW - 200 * DAY, h: { 'shop.test': [40, 40, NOW - 200 * DAY] } },
    'clean-links': { n: 30, s: 30, at: NOW, h: { 'shop.test': [30, 30, NOW] } },
  },
};
const HOOK = { name: 'hook', code: '    window.__manual = () => asstManual(0);\n' };

(async () => {
  const t = await launch({ tools: ['clean-links', 'copy-source', 'cite', 'highlighter', 'video-keys', 'palette'], route, extra: [HOOK], GM: { 'kit:menu-bg': 'false' } });
  const { page } = t;
  t.GM['kit:custom'] = J(MINE);
  t.GM['kit:uses'] = J(USES);
  const uses = () => t.saved('kit:uses', {});
  const settings = () => t.saved('kit:settings', { tools: {} });
  const menu = async () => {
    await t.openMenu();
    await t.wait(60);
  };
  const reopen = async () => {
    await t.closeMenu();
    await menu();
  };
  // The rows of the main list (built-in tools), and what the background section holds.
  const mainIds = () => page.evaluate(() => Array.from(window.__kitRoot.querySelectorAll('.mb > .tool[data-tool]')).map((el) => el.getAttribute('data-tool')));
  const bgIds = () => page.evaluate(() => Array.from(window.__kitRoot.querySelectorAll('[data-bg-section] .tool')).map((el) => el.getAttribute('data-tool') || 'custom:' + el.getAttribute('data-custom')));
  const click = async (sel) => {
    await t.ui(sel).first().click();
    await t.wait(80);
  };

  await page.goto('http://shop.test/');
  await t.wait(150);
  await menu();

  // 1. Most used comes first, recent use counting most; counts on the rows; the background section is closed.
  const order1 = await mainIds();
  const citeTag = await t.row('cite').locator('[data-uses-tag]').textContent();
  const bgHead = await t.ui('[data-bg-section] .bghead').textContent();
  t.check(
    'Most used is the default order: Cite (12 uses lately) and Highlighter come before Copy with source (40 uses long ago), each row shows a quiet count, and the background tools are in a closed section at the bottom',
    J(order1.slice(0, 3)) === J(['cite', 'highlighter', 'copy-source']) && citeTag === '12×' && !order1.includes('clean-links') && !order1.includes('video-keys') && bgHead === 'Working in the background (3)' && (await bgIds()).length === 0 && (await t.ui('.tool.custom').count()) === 1,
    { order1, citeTag, bgHead }
  );

  await page.evaluate(() => (window.__kitRoot.querySelector('.mb').scrollTop = 9999));
  await t.shot('menu-uses-closed.png');
  // 2. Suggested here: the tools used most on this site, background tools left out; a click opens the tool.
  const sugg = await page.evaluate(() => Array.from(window.__kitRoot.querySelectorAll('[data-suggest-tool]')).map((b) => b.getAttribute('data-suggest-tool')));
  await click('[data-suggest-tool="cite"]');
  const citeOpen = (await t.row('cite').getAttribute('class')).includes('open');
  const citeUses = uses().t.cite;
  await t.closeMenu();
  await page.goto('http://other.test/');
  await t.wait(150);
  await menu();
  const otherRow = await t.ui('[data-suggest]').count();
  await t.closeMenu();
  t.check(
    'Suggested here shows Cite and Highlighter on shop.test (not Clean links, which works in the background, nor the faded Copy with source), a click opens Cite and counts a use, and a site with no history has no row',
    J(sugg) === J(['cite', 'highlighter']) && citeOpen && citeUses.n === 13 && citeUses.h['shop.test'][0] === 7 && otherRow === 0,
    { sugg, citeOpen, citeUses, otherRow }
  );

  // 3. A shortcut counts as a use, here and for this site.
  await page.goto('http://shop.test/');
  await t.wait(150);
  await page.evaluate(() => getSelection().selectAllChildren(document.getElementById('p')));
  await page.keyboard.press('Alt+Shift+KeyC');
  await t.wait(150);
  const cs = uses().t['copy-source'];
  t.check('Pressing a tool\'s shortcut counts one use, in all and on this site', cs.n === 41 && cs.h['shop.test'][0] === 41 && cs.s > 1 && cs.s < 2, cs);

  // 4. The background section: it opens with a click and remembers that; search finds its tools while it is closed.
  await menu();
  await click('[data-bg-section] .bghead');
  const openIds = await bgIds();
  const savedOpen = t.saved('kit:menu-bg', null);
  await page.reload();
  await t.wait(150);
  await menu();
  const stillOpen = (await bgIds()).length;
  await click('[data-bg-section] .bghead');
  const closedAgain = (await bgIds()).length === 0 && t.saved('kit:menu-bg', null) === false;
  await t.ui('.msearch-in').fill('clean');
  await t.wait(100);
  const found = await mainIds();
  const noSection = (await t.ui('[data-bg-section]').count()) === 0;
  await t.ui('.msearch-in').fill('');
  await t.wait(80);
  t.check(
    'The background section holds Clean links, Video keys and your own Move windows; it opens with a click, stays open after a reload, closes again, and the search finds Clean links while it is closed',
    J(openIds.slice().sort()) === J(['clean-links', 'custom:mv1', 'video-keys']) && savedOpen === true && stillOpen === 3 && closedAgain && found.includes('clean-links') && noSection,
    { openIds, savedOpen, stillOpen, closedAgain, found }
  );

  // 5. Each tool's Settings box: pin to top, move to the background section and back, reset its count; Menu
  // settings: hide the counts, reset all counts (with Undo).
  await t.expand('palette');
  await click('[data-pin="palette"] .sw');
  const pinnedFirst = (await mainIds())[0] === 'palette' && (await t.row('palette').locator('[data-uses-tag]').count()) === 1;
  await t.expand('highlighter');
  await click('[data-move-bg="highlighter"]');
  const hlMoved = settings().tools.highlighter.bg === true && (await bgIds()).includes('highlighter') && !(await mainIds()).includes('highlighter');
  await t.expand('clean-links');
  await click('[data-move-bg="clean-links"]');
  const clMain = settings().tools['clean-links'].bg === false && (await mainIds()).includes('clean-links');
  await t.expand('cite');
  await click('[data-reset-count="cite"]');
  const citeGone = !uses().t.cite && (await t.ui('[data-uses="cite"]').textContent()).includes('Not used yet');
  await click('[data-menu-settings]');
  await click('[data-pref="counts"] .sw');
  const countsOff = settings().menu.counts === false;
  await click('[data-reset-counts]');
  const allGone = J(uses().t) === '{}';
  await t.ui('.toast button', { hasText: 'Undo' }).last().click();
  await t.wait(80);
  const undone = !!uses().t['copy-source'] && uses().t['copy-source'].n === 41;
  await click('[data-menu-back]');
  const tags = await page.evaluate(() => Array.from(window.__kitRoot.querySelectorAll('[data-uses-tag]')).map((x) => x.textContent));
  t.check(
    'Pin to top puts a tool first with a pin; Move to background section and Move to main list change where a tool is listed and are saved; Reset its count and Reset all counts (with Undo) work; hiding the counts leaves only the pin',
    pinnedFirst && hlMoved && clMain && citeGone && countsOff && allGone && undone && J(tags) === J(['']),
    { pinnedFirst, hlMoved, clMain, citeGone, countsOff, allGone, undone, tags, tools: settings().tools }
  );

  // 6. The manual tells Claude the same.
  const manual = await page.evaluate(() => window.__manual());
  t.check(
    'The manual describes Suggested here, the background section, pinning and the counts, and says where each tool is',
    /Suggested here/.test(manual) && /Working in the background \(N\)/.test(manual) && /Pin to top/.test(manual) && /tool order most used/.test(manual) && /TOOL palette[^]*?In the menu: used 1 time, pinned to the top, in the main list\./.test(manual) && /TOOL highlighter[^]*?In the menu: used 5 times, in the "Working in the background" section\./.test(manual) && /Move windows \(id mv1\)[^\n]*In the menu: used 0 times, in the "Working in the background" section\./.test(manual),
    manual.slice(0, 1500)
  );
  await menu();
  await t.shot('menu-uses.png');
  await t.done();
})();
