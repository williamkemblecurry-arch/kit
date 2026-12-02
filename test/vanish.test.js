// Hide and edit: every check of the separate Vanish script's own tests, run against the Kit tool.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/vanish.test.js
//
// PART A is /home/claude/vanish/test/run.js (224 checks) and PART B is /home/claude/vanish/test/v121.js (37 checks),
// in the same order and on the same test pages (test/vanish-pages.js). Each check is written with one of:
//   same(...)     the check as it was: only names changed (kit= selectors, data-kv-* tags, the saved value's name),
//                 and made-up input replaced by real input (lists are changed by keyboard)
//   adapted(...)  the same thing checked through Kit's menu or Kit's switches, where those differ from Vanish's
// Checks that could not be carried over are listed in DROPPED with the reason. The tally is printed at the end.
// New checks for the Kit tool (import of an old export, switches, keys, the chat, a separate world) are in
// test/vanish-kit.test.js.
const { launch } = require('./harness');
const { route, helpers } = require('./vanish-helpers');
const fs = require('fs');
const path = require('path');

const DROPPED = [];
const tally = { same: 0, adapted: 0 };

(async () => {
  const t = await launch({ tools: ['vanish'], route });
  const { page } = t;
  const same = (name, ok, detail) => { tally.same++; t.check(name, ok, detail); };
  const adapted = (name, ok, detail) => { tally.adapted++; t.check(name, ok, detail); };
  const consoleErrors = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push('PAGEERROR ' + e.message));
  const x = helpers(t);
  const { disp, vis, css, store, rules, words, away, chip, seg, hover, clickAt, barShown, menuShown, sectionShown, panelKey, pickKey, menuMode, mainBox, boxCount, toasts, toastBtn, siteKeys, hiddenIds, fits, tool, visibleTools, wordIn } = x;
  const add = x.addIn;
  const ACTS = '["Hide mode","Edit mode","Focus mode","Clear pop-ups","Peek at what is hidden","Undo the last change"]';
  const actTexts = async () => JSON.stringify(await t.row('vanish').locator('.acts .b > span').allTextContents());

  /* ═════ PART A: run.js ═════ */
  /* ───── 1. basics ───── */
  await page.goto('http://shop.test/');
  same('page loads with nothing hidden', (await disp('#ad-banner')) === 'block' && (await page.evaluate(() => window.__earlyDisplay)) === 'block');
  adapted('menu commands registered', (await x.menuNames()).length === 7 && JSON.stringify(await x.menuNames()) === JSON.stringify(['Hide and edit: 0 rules on this site  (Alt+Shift+H)', 'Turn on hide mode', 'Clear pop-ups', 'Peek at what is hidden', 'Open the Kit menu  (Alt+Shift+K)', 'Put Kit\'s windows back where they started', 'Pause Kit on this site']), await x.menuNames());
  same('no UI injected until asked', (await x.hasUi()) === false);

  await panelKey();
  await page.waitForTimeout(80);
  adapted('Alt+Shift+H opens the menu, not hide mode', (await sectionShown()) && !(await barShown()));
  adapted('menu offers the hide-mode switch', (await x.actText('hide')) === 'Hide mode' && (await x.act('hide').locator('kbd').textContent()) === 'H' && !(await x.actOn('hide')), await x.act('hide').textContent());
  await t.shot('vanish-0-menu-first.png');
  await page.keyboard.press('KeyH');
  await page.waitForTimeout(80);
  same('H in the menu turns hide mode on and gets the menu out of the way', (await barShown()) && !(await menuShown()));
  await page.keyboard.press('Control+Shift+KeyH');
  await page.waitForTimeout(80);
  adapted('Ctrl+Shift+H opens the menu too, and it shows hide mode is on', (await sectionShown()) && (await barShown()) && (await x.actOn('hide')) && /^Hide mode is on/.test(await t.ui('.vanish-help').textContent()));
  await x.act('hide').click();
  await page.waitForTimeout(80);
  adapted('the switch turns hide mode off and leaves the menu open', (await sectionShown()) && !(await barShown()) && !(await x.actOn('hide')));
  await x.act('hide').click();
  await page.waitForTimeout(80);
  adapted('clicking the switch turns hide mode on', (await barShown()) && !(await menuShown()));

  const adBox = await hover('#ad-banner', 0.1, 0.2);
  const mb = await mainBox();
  same('highlight box sits exactly on the hovered element', mb && Math.abs(mb.x - adBox.x) < 1 && Math.abs(mb.y - adBox.y) < 1 && Math.abs(mb.w - adBox.width) < 1 && Math.abs(mb.h - adBox.height) < 1, { mb, adBox });
  same('selector for an element with an id is the id', (await chip()) === '#ad-banner', await chip());
  await t.shot('vanish-1-picker-hover.png');

  await page.mouse.click(adBox.x + adBox.width * 0.1, adBox.y + adBox.height * 0.2);
  await page.waitForTimeout(80);
  same('click hides the element (beats the site\'s own !important)', (await disp('#ad-banner')) === 'none');
  same('rule saved under the site name', JSON.stringify(rules().map((r) => r.sel)) === '["#ad-banner"]', rules());
  same('the site never saw the click or mousedown', (await page.evaluate(() => window.__adClicks)) === 0 && (await page.evaluate(() => window.__docMouseDowns || 0)) === 0);

  /* link under cursor must not navigate */
  await hover('header nav a[href="/careers"]');
  same('nav link gets a readable selector', (await chip()) === 'a[href="/careers"]', await chip());
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(80);
  same('clicking a link while picking does not navigate', page.url() === 'http://shop.test/' && (await disp('a[href="/careers"]')) === 'none', page.url());

  /* undo */
  await page.keyboard.press('KeyZ');
  await page.waitForTimeout(60);
  same('Z undoes the last hide', (await disp('a[href="/careers"]')) !== 'none' && rules().length === 1);

  /* ───── 2. persistence + no flash ───── */
  await page.reload();
  same('after reload the element is hidden before the page first paints it', (await page.evaluate(() => window.__earlyDisplay)) === 'none', await page.evaluate(() => window.__earlyDisplay));
  same('picker is off after reload', (await x.hasUi()) === false);

  /* ───── 3. similar / everywhere ───── */
  await pickKey();
  await hover('ul.feed li.card:nth-of-type(3) p');
  same('plain <p> inside a card: unique selector found', (await page.evaluate((s) => document.querySelectorAll(s).length, await chip())) === 1, await chip());
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(60);
  const s1 = await chip();
  same('↑ widens to the card', (await page.evaluate((s) => { const e = document.querySelectorAll(s); return e.length === 1 && e[0].matches('li.card'); }, s1)), s1);
  same('breadth options offered', (await seg()).length === 3, await seg());
  await page.keyboard.press('KeyS');
  await page.waitForTimeout(60);
  const s2 = await chip();
  same('S switches to "similar nearby" (same list only)', s2 === 'ul.feed > li.card' && (await boxCount()) >= 4, { s2, boxes: await boxCount(), seg: await seg() });
  await t.shot('vanish-2-similar.png');
  await page.keyboard.press('KeyS');
  await page.waitForTimeout(60);
  same('S again switches to "all like it"', (await chip()) === 'li.card', await chip());
  await page.keyboard.press('KeyS');
  await page.keyboard.press('KeyS');
  await page.waitForTimeout(60);
  same('S cycles back round', (await chip()) === 'ul.feed > li.card', await chip());
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  same('Enter hides all similar', (await page.evaluate(() => Array.from(document.querySelectorAll('ul.feed > li.card')).every((e) => getComputedStyle(e).display === 'none'))));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(60);
  same('Esc leaves picking', !(await barShown()));
  await page.click('#more');
  same('a card the site adds later is hidden too', (await disp('#late')) === 'none');
  same('page works normally again after picking', (await page.evaluate(() => !!document.getElementById('late'))));

  /* ───── 4. generated class names, frames, structure ───── */
  await pickKey();
  await hover('#hashed b');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(60);
  same('generated classes are ignored in favour of the id', (await chip()) === '#hashed', await chip());
  await page.evaluate(() => document.getElementById('hashed').removeAttribute('id'));
  await page.mouse.move(5, 300); await hover('.css-1x2y3z b');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(60);
  const hs = await chip();
  same('with no id, selector still avoids generated classes', !/css-1x2y3z|sc-bdVaJa/.test(hs) && (await page.evaluate((s) => document.querySelectorAll(s).length, hs)) === 1, hs);

  await hover('#inner');
  const ins = await chip();
  same('span with id', ins === '#inner', ins);
  await hover('#plain2', 0.02, 0.5);
  same('id wins for plain paragraph', (await chip()) === '#plain2', await chip());

  await hover('iframe');
  const fs1 = await chip();
  same('hovering an embedded frame selects the frame', /^iframe/.test(fs1), fs1);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(60);
  same('↑ from the frame selects its wrapper', (await chip()) === 'div.frame-wrap', await chip());
  await page.keyboard.press('Enter');
  await page.waitForTimeout(60);
  same('frame wrapper hidden', (await disp('.frame-wrap')) === 'none');

  await hover('aside .newsletter b');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(60);
  same('widget selector uses its distinctive class', (await chip()) === 'div.newsletter', await chip());
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(60);
  same('↓ narrows back', (await page.evaluate((s) => document.querySelector(s).tagName, await chip())) === 'B', await chip());

  /* cookie bar under the picking bar: flip with T */
  await page.keyboard.press('KeyT');
  await page.waitForTimeout(60);
  same('T moves the bar to the top', await page.evaluate(() => window.__kitRoot.querySelector('.vanish-dock').classList.contains('top')));
  await hover('#cookie-bar', 0.5, 0.5);
  same('cookie bar reachable once the bar is moved', (await chip()) === '#cookie-bar', await chip());
  await t.shot('vanish-3-cookie-top.png');
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(60);
  same('cookie bar hidden', (await disp('#cookie-bar')) === 'none');
  await page.keyboard.press('KeyT');

  /* ───── 5. peek and restore ───── */
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(80);
  same('P reveals hidden things', (await disp('#ad-banner')) === 'block' && (await disp('#cookie-bar')) !== 'none');
  await hover('#ad-banner', 0.1, 0.2);
  same('hovering a peeked element offers to bring it back', /^Hidden by:/.test(await chip()), await chip());
  await t.shot('vanish-4-peek.png');
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(80);
  same('click in peek mode removes that rule', !rules().some((r) => r.sel === '#ad-banner'));
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(60);
  same('ad banner stays visible after peeking ends', (await disp('#ad-banner')) === 'block' && (await disp('#cookie-bar')) === 'none');
  await page.keyboard.press('Control+KeyZ');
  await page.waitForTimeout(60);
  same('Ctrl+Z restores the removed rule', (await disp('#ad-banner')) === 'none');

  /* Alt+wheel widen */
  await hover('aside .trending p');
  const before = await chip();
  await page.keyboard.down('Alt');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Alt');
  await page.waitForTimeout(120);
  same('Alt+scroll widens the selection', (await chip()) === 'div.trending', { before, after: await chip() });
  await page.keyboard.press('Escape');

  same('picker keys never reached the site', (await siteKeys()).length === 0, await page.evaluate(() => window.__pageKeys));
  same('cursor back to normal after picking', (await page.evaluate(() => getComputedStyle(document.body).cursor)) !== 'crosshair');

  /* the site tears out our stylesheet and interface: both come back */
  await page.evaluate(() => { document.querySelector('style[data-kit]').remove(); document.querySelector('kit-ui').remove(); });
  await page.waitForTimeout(80);
  same('stylesheet and interface re-attach if the site removes them', (await disp('#ad-banner')) === 'none' && (await page.evaluate(() => !!document.querySelector('kit-ui') && !!document.querySelector('style[data-kit]'))));

  /* Tampermonkey menu commands */
  await x.runCommand('Turn on hide mode');
  await page.waitForTimeout(60);
  same('menu command starts picking', (await barShown()) && (await x.menuNames()).includes('Turn off hide mode'), await x.menuNames());
  const bare = await page.evaluate(() => { for (let y = 90; y < 700; y += 6) for (let x = 2; x < 1270; x += 12) { const e = document.elementFromPoint(x, y); if (e === document.body || e === document.documentElement) return { x, y }; } return null; });
  if (bare) { await page.mouse.move(640, 60); await page.mouse.move(bare.x, bare.y, { steps: 2 }); await page.waitForTimeout(80); }
  same('pointing at bare page background selects nothing', !!bare && (await mainBox()) === null && /Point at anything/.test(await chip()), { bare, chip: await chip() });
  await x.runCommand('Turn off hide mode');
  await page.waitForTimeout(60);
  adapted('menu shows the rule count', (await x.menuNames()).some((n) => /^Hide and edit: 4 rules on this site/.test(n)), await x.menuNames());

  /* ───── 6. rules panel ───── */
  await panelKey();
  await page.waitForTimeout(100);
  const panel = t.ui('.vanish-panel');
  adapted('panel opens', (await panel.isVisible()) && (await sectionShown()));
  const rowCount = await t.ui('.vanish-row').count();
  same('panel lists every rule for this site', rowCount === rules().length && rowCount === 4, { rowCount, rules: rules().map((r) => r.sel) });
  await t.shot('vanish-5-panel.png');

  const adRow = () => x.rowOf('#ad-banner');
  await adRow().locator('.vanish-ck').click();
  await page.waitForTimeout(120);
  same('unticking a rule shows the element again', (await disp('#ad-banner')) === 'block');
  await adRow().locator('.vanish-ck').click();
  await page.waitForTimeout(120);
  same('ticking it hides again, with the mouse still resting on the row', (await disp('#ad-banner')) === 'none');

  await t.choose(adRow().locator('select').first(), 'blank');
  await page.waitForTimeout(120);
  same('"Leave a gap" keeps the space but hides the content', (await disp('#ad-banner')) === 'block' && (await vis('#ad-banner')) === 'hidden');
  await t.choose(adRow().locator('select').first(), 'blur');
  await page.waitForTimeout(120);
  same('"Blur" blurs', /blur/.test(await page.evaluate(() => getComputedStyle(document.getElementById('ad-banner')).filter)));
  await t.choose(adRow().locator('select').first(), 'hide');
  await away();
  same('back to "Remove"', (await disp('#ad-banner')) === 'none');

  /* row hover preview */
  await x.rowOf('#cookie-bar').hover();
  await page.waitForTimeout(100);
  same('hovering a rule row previews what it hides', (await disp('#cookie-bar')) !== 'none' && (await boxCount()) === 1, { d: await disp('#cookie-bar'), b: await boxCount() });
  await page.mouse.move(5, 5); await page.waitForTimeout(80);
  same('preview ends when the mouse leaves', (await disp('#cookie-bar')) === 'none');

  /* custom selector */
  await add.fill('this is ((( not valid');
  await add.press('Enter');
  await page.waitForTimeout(60);
  same('invalid selector is refused', rules().length === 4);
  await add.fill('body');
  await add.press('Enter');
  await page.waitForTimeout(60);
  same('a selector that would hide the whole page is refused', rules().length === 4 && (await disp('body')) !== 'none');
  await add.fill('');
  await add.pressSequentially('header nav a[href="/deals"]');
  await add.press('Enter');
  await page.waitForTimeout(60);
  same('custom selector is added and applied', rules().length === 5 && (await disp('a[href="/deals"]')) === 'none');
  same('typing in the panel did not leak keys to the picker', (await barShown()) === false);

  /* typing S / Z / P in the panel while the picker is on must type, not trigger picker commands */
  await x.act('hide').click();
  await page.waitForTimeout(60);
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(60);
  await add.pressSequentially('span.zph');
  await page.waitForTimeout(60);
  same('letters typed in the panel are text, not picker commands', (await add.inputValue()) === 'span.zph' && rules().length === 5 && (await panel.isVisible()) && (await barShown()));
  await add.fill('');
  await x.act('hide').click();
  await page.waitForTimeout(60);
  adapted('hide mode off again, menu still open', (await sectionShown()) && !(await barShown()));

  /* edit */
  const dealsRow = x.rowOf('/deals');
  await dealsRow.locator('.ib').first().click();
  const editBox = t.ui('.vanish-row input.in');
  await editBox.fill('header nav a[href="/new"]');
  await editBox.press('Enter');
  await page.waitForTimeout(120);
  same('editing a selector re-targets the rule', (await disp('a[href="/deals"]')) !== 'none' && (await disp('a[href="/new"]')) === 'none');

  /* scope: this page only + SPA navigation */
  await t.choose(x.rowOf('/new').locator('select').nth(1), 'page');
  await page.waitForTimeout(60);
  same('page-only rule still applies on this page', (await disp('a[href="/new"]')) === 'none' && rules().find((r) => /new/.test(r.sel)).path === '/');
  await page.evaluate(() => history.pushState({}, '', '/other'));
  await page.waitForTimeout(150);
  same('page-only rule lifts after an in-app address change', (await disp('a[href="/new"]')) !== 'none' && (await disp('#ad-banner')) === 'none');
  await page.evaluate(() => history.pushState({}, '', '/'));
  await page.waitForTimeout(150);
  same('and applies again when you come back', (await disp('a[href="/new"]')) === 'none');

  same('nothing typed in the panel reached the site', (await siteKeys()).length === 0, await page.evaluate(() => window.__pageKeys));

  /* scope: every website */
  await t.choose(x.rowOf('#cookie-bar').locator('select').nth(1), 'all');
  await page.waitForTimeout(60);
  same('"Every website" moves the rule to the global list', rules('*').length === 1 && rules().length === 4);

  /* pause: in Kit this is the tool's own switch for the site */
  await x.siteSwitch().click();
  await page.waitForTimeout(100);
  adapted('pause shows everything on this site', (await disp('#ad-banner')) === 'block' && (await disp('#cookie-bar')) !== 'none' && (t.settings().tools.vanish.sitesOff || []).includes('shop.test'), t.settings().tools.vanish);
  await x.siteSwitch().click();
  await page.waitForTimeout(100);
  adapted('resume hides again', (await disp('#ad-banner')) === 'none' && !(t.settings().tools.vanish.sitesOff || []).includes('shop.test'));

  /* export */
  const [dl] = await Promise.all([page.waitForEvent('download'), t.ui('.vanish-pf .b').first().click()]);
  const exported = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  same('export produces a readable file', exported.app === 'vanish' && exported.sites['shop.test'].rules.length === 4 && /^vanish-rules-\d{4}-\d\d-\d\d\.json$/.test(dl.suggestedFilename()), dl.suggestedFilename());

  /* delete + clear + undo */
  await x.rowOf('#ad-banner').locator('.ib').nth(1).click();
  await page.waitForTimeout(60);
  same('delete removes a rule', (await disp('#ad-banner')) === 'block' && rules().length === 3);
  await t.ui('.vanish-pf .b.bad').click();
  await page.waitForTimeout(60);
  same('clear asks for a second click', rules().length === 3);
  await t.ui('.vanish-pf .b.bad').click();
  await page.waitForTimeout(60);
  same('second click clears the site', rules().length === 0 && rules('*').length === 1);

  /* import (merge) */
  const tmp = path.join(t.shots, 'vanish-import.json');
  exported.sites['other.test'] = { paused: false, rules: [{ sel: '#ad-banner', mode: 'hide', on: true }, { sel: '}} body{display:none', on: true }] };
  exported.sites['__proto__x'] = { rules: [{ sel: 'div' }] };
  fs.writeFileSync(tmp, JSON.stringify(exported));
  await t.ui('.vanish-file').setInputFiles(tmp);
  await page.waitForTimeout(150);
  const st = store();
  same('import merges rules back in', (st.sites['shop.test'] || { rules: [] }).rules.length === 4 && st.sites['other.test'].rules.length === 1 && !st.sites['__proto__x'], Object.fromEntries(Object.entries(st.sites).map(([k, v]) => [k, v.rules.map((r) => r.sel)])));
  same('other sites listed in the panel', (await t.ui('.vanish-others summary').textContent()) === 'Filters from other sites (1)');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(60);
  adapted('Esc closes the panel', !(await panel.isVisible()) && !(await menuShown()));

  /* ───── 7. a second site keeps its own list; global rule applies ───── */
  await page.goto('http://other.test/');
  same('rules are per site (only the one imported for this site applies)', (await disp('#ad-banner')) === 'none' && (await disp('ul.feed > li.card')) !== 'none' && (await disp('.frame-wrap')) !== 'none');
  same('"Every website" rule applies on another site', (await disp('#cookie-bar')) === 'none');
  same('second site hides before first paint too', (await page.evaluate(() => window.__earlyDisplay)) === 'none');

  /* ───── 8. strict security headers (CSP + Trusted Types) ───── */
  consoleErrors.length = 0;
  await page.goto('http://strict.test/');
  await pickKey();
  await hover('aside .newsletter b');
  const strictSel = await chip();
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(80);
  same('works on a site that blocks inline styles and enforces Trusted Types', strictSel.length > 2 && (await disp(strictSel)) === 'none', strictSel);
  const barStyled = await page.evaluate(() => getComputedStyle(window.__kitRoot.querySelector('.vanish-bar')).borderRadius);
  same('interface is still styled there', barStyled === '16px', barStyled);
  await page.reload();
  same('and persists there across reload', (await disp(strictSel)) === 'none');
  const ourErrors = consoleErrors.filter((e) => !/Refused to apply inline style|Applying inline style violates/.test(e));
  same('no script errors on the strict site', ourErrors.length === 0, ourErrors);
  const cspNoise = consoleErrors.filter((e) => /inline style/.test(e)).length;
  console.log('      (CSP inline-style notices logged on strict site: ' + cspNoise + ')');

  /* ═════ v1.2 ═════ */
  consoleErrors.length = 0;

  /* ───── 9. hide by word ───── */
  await page.goto('http://feed.test/');
  same('[words] feed page starts with every post showing', (await hiddenIds()) === '', await hiddenIds());
  same('[words] no page-watching is set up while there are no words', (await page.evaluate(() => !document.querySelector('[data-kv-word]'))));
  await panelKey();
  await page.waitForTimeout(100);
  adapted('[menu] three new buttons and the word box are there', (await actTexts()) === ACTS && (await wordIn.getAttribute('placeholder')) === 'Type a word to hide, e.g. sponsored', await actTexts());
  await wordIn.fill('x');
  await wordIn.press('Enter');
  await page.waitForTimeout(60);
  same('[words] a one-letter word is refused', words().length === 0);
  await wordIn.fill('');
  await wordIn.pressSequentially('  sponsored ');
  await wordIn.press('Enter');
  await page.waitForTimeout(150);
  await away();
  same('[words] word saved under the site, tidied', words().length === 1 && words()[0].text === 'sponsored', words());
  same('[words] hides the posts that mention it: whole words only, any case, split across tags; editable text and form fields ignored', (await hiddenIds()) === 'lonely,p2,p4,p5', await hiddenIds());
  same('[words] toast reports how many were hidden', (await toasts()).some((s) => /mentions “sponsored”\. 4 hidden on this page/.test(s)), await toasts());
  same('[words] row shows the word and its count', (await t.ui('.vanish-wrow .vanish-wtext').textContent()) === '“sponsored”' && /4 hidden here/.test(await t.ui('.vanish-wrow .vanish-hits').textContent()), await t.ui('.vanish-wrow').textContent());
  await t.shot('vanish-6-menu-v12.png');

  await page.click('#addpost');
  await page.waitForTimeout(120);
  same('[words] a post added later is hidden before the next frame is drawn', (await page.evaluate(() => window.__lateFrame)) === 'none' && (await disp('#late')) === 'none', await page.evaluate(() => [window.__lateSync, window.__lateFrame]));
  await page.evaluate(() => { document.querySelector('#p1 p').firstChild.nodeValue = 'Now Sponsored as well.'; });
  await page.waitForTimeout(80);
  same('[words] text that changes to mention the word gets hidden', (await disp('#p1')) === 'none');
  await page.evaluate(() => { document.querySelector('#p1 p').firstChild.nodeValue = 'Dry and fast today.'; });

  await t.ui('.vanish-wrow').hover();
  await page.waitForTimeout(120);
  same('[words] resting on the word row previews what it hides', (await disp('#p2')) !== 'none' && (await boxCount()) >= 4, { d: await disp('#p2'), b: await boxCount() });
  await away();
  same('[words] preview ends when the mouse leaves', (await disp('#p2')) === 'none');

  await t.ui('.vanish-wrow .vanish-ck').click();
  await page.waitForTimeout(120);
  await away();
  same('[words] unticking a word shows its posts again', (await disp('#p2')) !== 'none' && (await disp('#lonely')) !== 'none' && (await page.evaluate(() => document.querySelectorAll('[data-kv-word]').length)) === 0);
  await t.ui('.vanish-wrow .vanish-ck').click();
  await page.waitForTimeout(120);
  await away();
  same('[words] ticking it hides them again', (await disp('#p2')) === 'none' && (await disp('#p4')) === 'none');

  await x.siteSwitch().click();
  await page.waitForTimeout(100);
  adapted('[words] pausing the site shows everything', ((await hiddenIds()) === '' || (await hiddenIds()) === 'p1') && (await page.evaluate(() => document.querySelectorAll('[data-kv-word]').length)) === 0, await hiddenIds());
  await x.siteSwitch().click();
  await page.waitForTimeout(100);
  adapted('[words] resuming hides again', (await disp('#p2')) === 'none');
  same('[words] nothing typed in the word box reached the site', (await siteKeys()).length === 0, await siteKeys());

  await page.goto('http://feed.test/page2');
  same('[words] works on another page of the site without opening anything, hidden before first paint', (await page.evaluate(() => window.__earlyWord)) === 'none' && (await disp('#q2')) === 'none' && (await disp('#q1')) !== 'none' && (await disp('#q3')) !== 'none' && !(await x.hasUi()), await page.evaluate(() => window.__earlyWord));

  /* never most of a page */
  await page.goto('http://feed.test/wall');
  await panelKey();
  await page.waitForTimeout(80);
  await wordIn.fill('zebra');
  await wordIn.press('Enter');
  await page.waitForTimeout(150);
  await away();
  same('[words] never hides something holding most of the page text', (await disp('#wall')) !== 'none' && (await disp('#zli')) === 'none', { wall: await disp('#wall'), li: await disp('#zli') });
  await t.ui('.vanish-wrow', { hasText: 'zebra' }).locator('.ib').click();
  await page.waitForTimeout(100);
  same('[words] deleting a word brings its items back', (await disp('#zli')) !== 'none' && words().length === 1, words());
  await page.keyboard.press('Escape');

  /* peek and restore */
  await page.goto('http://feed.test/');
  await pickKey();
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(100);
  same('[words] peek shows word-hidden posts', (await disp('#p2')) !== 'none');
  await hover('#p2', 0.3, 0.5);
  same('[words] hovering one names the word', (await chip()) === 'Hidden by the word “sponsored”', await chip());
  same('[words] and the tag offers to stop hiding it', (await page.evaluate(() => window.__kitRoot.querySelector('.vanish-label').textContent)) === 'Click to stop hiding “sponsored”');
  await t.shot('vanish-9-words-peek.png');
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(120);
  same('[words] clicking removes the word', words().length === 0 && (await toasts()).some((s) => /Stopped hiding “sponsored”/.test(s)), await toasts());
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(80);
  same('[words] posts stay visible once the word is gone', (await hiddenIds()) === '', await hiddenIds());
  await page.keyboard.press('KeyZ');
  await page.waitForTimeout(120);
  same('[words] Z brings the word back', words().length === 1 && (await disp('#p2')) === 'none');

  /* hide just for now */
  await clickAt('#p1', 0.5, 0.5, true);
  same('[for now] Shift+click hides without saving', (await disp('#p1')) === 'none' && rules('feed.test').length === 0 && (await toasts()).some((s) => s === 'Hidden until you reload'), { t: await toasts(), r: rules('feed.test') });
  await toastBtn('Undo').click();
  await page.waitForTimeout(100);
  same('[for now] Undo brings it back', (await disp('#p1')) !== 'none');
  await clickAt('#p1', 0.5, 0.5, true);
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(100);
  await hover('#p1', 0.5, 0.5);
  same('[for now] peek shows it and names it', (await disp('#p1')) !== 'none' && (await chip()) === 'Hidden for now', await chip());
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(80);
  same('[for now] hide-mode bar still fits at 1280 wide', await fits());
  await page.keyboard.press('Escape');
  same('[for now] no hide-mode key reached the site', (await siteKeys()).length === 0, await siteKeys());
  await page.reload();
  same('[for now] gone after a reload, nothing was saved', (await disp('#p1')) !== 'none' && rules('feed.test').length === 0);
  await pickKey();
  await clickAt('#p1', 0.5, 0.5, true);
  await toastBtn('Always hide').click();
  await page.waitForTimeout(120);
  same('[for now] "Always hide" turns it into a saved rule', rules('feed.test').length === 1 && (await disp('#p1')) === 'none', rules('feed.test'));
  await page.keyboard.press('KeyZ');
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');

  /* every website */
  await panelKey();
  await page.waitForTimeout(100);
  await t.choose(t.ui('.vanish-wrow select').nth(1), 'all');
  await page.waitForTimeout(120);
  same('[words] "Every website" moves the word to the global list', words('*').length === 1 && words().length === 0);
  await page.goto('http://other.test/');
  same('[words] an every-website word works on another site', (await disp('li.card.sponsored')) === 'none' && (await disp('ul.feed li.card')) !== 'none');
  await page.goto('http://feed.test/');
  await panelKey();
  await page.waitForTimeout(100);
  adapted('[words] menu command counts words too', (await x.menuNames()).some((n) => /^Hide and edit: \d+ rules? and 1 word on this site/.test(n)), await x.menuNames());
  await t.ui('.vanish-wrow .ib').click();
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  same('[words] word removed for the rest of the run', words('*').length === 0 && (await hiddenIds()) === '');

  /* ───── 10. clear pop-ups ───── */
  await page.goto('http://feed.test/?modal=1');
  same('[pop-ups] the test page starts covered and locked', (await disp('#modal-root')) === 'block' && (await css('body', 'overflowY')) === 'hidden');
  await menuMode('KeyC');
  same('[pop-ups] C removes the pop-up and its backdrop', (await disp('#modal-root')) === 'none' && (await toasts()).some((s) => s === 'Removed 1 pop-up and unlocked scrolling'), await toasts());
  await page.evaluate(() => window.scrollTo(0, 240));
  same('[pop-ups] the page scrolls again', (await page.evaluate(() => window.scrollY)) === 240 && (await css('body', 'overflowY')) !== 'hidden', { y: await page.evaluate(() => window.scrollY), o: await css('body', 'overflowY') });
  same('[pop-ups] nothing was saved', rules('feed.test').length === 0);
  same('[menu] a rule from another site that applies everywhere is not flagged as broken here', !/not matching/.test(await x.rowOf('#cookie-bar').textContent()), await x.rowOf('#cookie-bar').textContent());
  await page.evaluate(() => window.scrollTo(0, 0));
  await t.shot('vanish-10-popups.png');
  await toastBtn('Undo').click();
  await page.waitForTimeout(120);
  same('[pop-ups] Undo puts the pop-up and the lock back', (await disp('#modal-root')) === 'block' && (await css('body', 'overflowY')) === 'hidden');
  await x.runCommand('Clear pop-ups');
  await page.waitForTimeout(120);
  same('[pop-ups] Tampermonkey menu command does the same', (await disp('#modal-root')) === 'none');
  await toastBtn('Always hide').click();
  await page.waitForTimeout(120);
  same('[pop-ups] "Always hide" saves a rule for it', JSON.stringify(rules('feed.test').map((r) => r.sel)) === '["#modal-root"]', rules('feed.test'));
  await page.reload();
  same('[pop-ups] the saved rule hides it on the next visit', (await disp('#modal-root')) === 'none');

  await page.goto('http://feed.test/?modal=2');
  same('[pop-ups] second test page: the saved rule already hides the pop-up, but the page is still frozen, blurred, click-proof and inert', (await disp('#modal-root')) === 'none' && (await css('body', 'position')) === 'fixed' && (await page.evaluate(() => document.querySelector('main').inert)) && /blur/.test(await css('main', 'filter')));
  await panelKey();
  await page.waitForTimeout(100);
  await x.act('popups').click();
  await page.waitForTimeout(150);
  adapted('[pop-ups] the menu button undoes every kind of lock, and says that is what it did', (await toasts()).some((s) => s === 'Unlocked scrolling') && (await css('body', 'position')) === 'static' && !(await page.evaluate(() => document.querySelector('main').inert)) && (await css('main', 'filter')) === 'none' && (await css('main', 'pointerEvents')) === 'auto' && (await css('main', 'userSelect')) === 'auto', { pos: await css('body', 'position'), f: await css('main', 'filter'), pe: await css('main', 'pointerEvents'), us: await css('main', 'userSelect') });
  same('[pop-ups] and puts you back where you were on the page', (await page.evaluate(() => window.scrollY)) === 120, await page.evaluate(() => window.scrollY));
  await toastBtn('Undo').click();
  await page.waitForTimeout(120);
  const undone = { modal: await disp('#modal-root'), pos: await css('body', 'position'), inert: await page.evaluate(() => document.querySelector('main').inert), filter: await css('main', 'filter'), pe: await css('main', 'pointerEvents') };
  same('[pop-ups] Undo restores all of it', undone.modal === 'none' && undone.pos === 'fixed' && undone.inert && /blur/.test(undone.filter) && undone.pe === 'none', undone);
  await page.keyboard.press('Escape');

  await page.goto('http://feed.test/?cookie=1');
  await menuMode('KeyC');
  same('[pop-ups] a bar fixed to the bottom edge is removed', (await disp('#consent-bar')) === 'none' && (await toasts()).some((s) => s === 'Removed 1 pop-up'), await toasts());
  await page.goto('http://feed.test/?fixedhead=1');
  await menuMode('KeyC');
  same('[pop-ups] a fixed site header is left alone, and it says nothing was found', (await disp('#topbar')) !== 'none' && (await toasts()).some((s) => s === 'No pop-up found. Use hide mode to click it away.'), await toasts());
  same('[pop-ups] C never reached the site', (await siteKeys()).length === 0, await siteKeys());
  await page.keyboard.press('Escape');

  /* ───── 11. edit mode ───── */
  await page.goto('http://feed.test/');
  await panelKey();
  await page.waitForTimeout(100);
  await page.locator('#ta').click();
  await page.locator('#ta').press('End');
  await page.keyboard.type(' hefc');
  same('[menu] H / E / F / C typed into one of the site\'s own boxes are just text', /hefc$/.test(await page.locator('#ta').inputValue()) && !(await barShown()) && (await menuShown()), await page.locator('#ta').inputValue());
  await page.evaluate(() => { document.activeElement.blur(); window.__pageKeys.length = 0; window.__siteClicks = 0; });
  await page.keyboard.press('Escape');
  await menuMode('KeyE');
  same('[edit] E in the menu starts edit mode and closes the menu', (await barShown()) && !(await menuShown()) && (await page.evaluate(() => window.__kitRoot.querySelector('.vanish-bar').classList.contains('edit'))));
  same('[edit] the bar names the mode', (await x.modeTag()) === 'Edit');
  same('[edit] with nothing selected the tools row asks you to click', (await t.ui('.vanish-tools .vanish-say').textContent()) === 'Click something on the page to edit it' && (await visibleTools()).length === 0, await visibleTools());
  await hover('#p1 p', 0.3, 0.5);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(80);
  same('[edit] ↑ grows the highlight, as in hide mode', (await chip()) === '#p1', await chip());
  await hover('#title', 0.2, 0.5);
  same('[edit] hovering highlights in blue', await page.evaluate(() => !!window.__kitRoot.querySelector('.vanish-box.edit.main')));
  await clickAt('#title', 0.2, 0.5);
  same('[edit] click selects and shows the tools (no Unstick for a normal heading)', (await chip()) === 'Selected:  #title' && JSON.stringify(await visibleTools()) === '["Edit text","Smaller","Bigger","Text color","Background","Dim","Hide","Reset"]', { chip: await chip(), tools: await visibleTools() });
  same('[edit] nothing saved by selecting', rules('feed.test').length === 1);
  await tool('Bigger').click();
  await tool('Bigger').click();
  await page.waitForTimeout(80);
  same('[edit] Bigger twice', (await css('#title', 'zoom')) === '1.2', await css('#title', 'zoom'));
  await tool('Smaller').click();
  await page.waitForTimeout(80);
  same('[edit] Smaller once', (await css('#title', 'zoom')) === '1.1', await css('#title', 'zoom'));
  // Vanish's test swapped the browser's color chooser for a stand-in and sent a made-up "change". Kit hears real input
  // only, so here the browser's real chooser is opened and worked by keyboard, and the color it reports is compared.
  const ink = await x.chooseColor('Text color');
  adapted('[edit] Text color', ink.picked !== ink.before && /^#[0-9a-f]{6}$/.test(ink.picked) && (await css('#title', 'color')) === x.rgb(ink.picked), { ink, now: await css('#title', 'color') });
  const paper = await x.chooseColor('Background');
  adapted('[edit] Background', paper.picked !== paper.before && (await css('#title', 'backgroundColor')) === x.rgb(paper.picked), { paper, now: await css('#title', 'backgroundColor') });
  await tool('Dim').click();
  await page.waitForTimeout(80);
  same('[edit] Dim', (await css('#title', 'opacity')) === '0.4' && (await tool('Dim').evaluate((b) => b.classList.contains('on'))), await css('#title', 'opacity'));
  const styleRules = () => rules('feed.test').filter((r) => r.mode === 'style');
  await tool('Dim').click();
  await page.waitForTimeout(80);
  const undimmed = await css('#title', 'opacity');
  await tool('Dim').click();
  await page.waitForTimeout(80);
  same('[edit] Dim again undoes it (and once more redoes it)', undimmed === '1' && (await css('#title', 'opacity')) === '0.4', undimmed);
  await panelKey();
  await page.waitForTimeout(100);
  adapted('[menu] shows edit mode as on, and says so', (await x.actOn('edit')) && /^Edit mode is on/.test(await t.ui('.vanish-help').textContent()) && !(await x.actOn('hide')));
  // "Pause on this site" is Kit's switch for the tool now, and switching the tool off also ends the mode it was in.
  await x.siteSwitch().click();
  await page.waitForTimeout(100);
  const pausedZoom = await css('#title', 'zoom');
  const pausedBar = await barShown();
  await x.siteSwitch().click();
  await page.waitForTimeout(100);
  adapted('[edit] pausing the site switches restyles off too', pausedZoom === '1' && pausedBar === false && (await css('#title', 'zoom')) === '1.1', { pausedZoom, pausedBar });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  adapted('[edit] one saved restyle rule holds all of it', styleRules().length === 1 && JSON.stringify(styleRules()[0].style) === JSON.stringify({ zoom: 1.1, color: ink.picked, background: paper.picked, opacity: 0.4 }), styleRules());
  await menuMode('KeyE'); // back into edit mode with the heading selected, where Vanish's test still was
  await clickAt('#title', 0.2, 0.5);
  await t.shot('vanish-7-edit.png');
  same('[edit] bar with the tools row fits at 1280 wide', await fits());

  /* unstick */
  await clickAt('#topbar strong');
  same('[edit] Unstick is offered for something inside a sticky bar', (await visibleTools()).includes('Unstick'), await visibleTools());
  await tool('Unstick').click();
  await page.waitForTimeout(100);
  same('[edit] Unstick turns sticky into relative', (await css('#topbar', 'position')) === 'relative' && styleRules().some((r) => r.sel === '#topbar' && r.style.position === 'relative'), styleRules());

  /* edit text */
  await clickAt('#p1 h3', 0.5, 0.5);
  await tool('Edit text').click();
  await page.waitForTimeout(100);
  const rulesBefore = rules('feed.test').length;
  await page.keyboard.type(' szphe');
  await page.waitForTimeout(80);
  same('[edit] typed letters (S, Z, P, H, E) become text, not commands', (await page.evaluate(() => document.querySelector('#p1 h3').textContent)) === 'Trail report szphe' && rules('feed.test').length === rulesBefore && (await barShown()) && !(await menuShown()), await page.evaluate(() => document.querySelector('#p1 h3').textContent));
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('x');
  same('[edit] Shift+Enter makes a new line and typing carries on', /szphe\n?x$/.test(await page.evaluate(() => document.querySelector('#p1 h3').innerText.replace(/\r/g, ''))) && (await page.evaluate(() => document.querySelector('#p1 h3').isContentEditable)), await page.evaluate(() => JSON.stringify(document.querySelector('#p1 h3').innerText)));
  const h3box = await page.locator('#p1 h3').boundingBox();
  await page.mouse.click(h3box.x + 20, h3box.y + 8);
  await page.keyboard.type('Q');
  same('[edit] clicking inside the text moves the caret and keeps typing', /Q/.test(await page.evaluate(() => document.querySelector('#p1 h3').textContent)) && (await page.evaluate(() => window.__siteClicks)) === 0, await page.evaluate(() => [document.querySelector('#p1 h3').textContent, window.__siteClicks]));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  same('[edit] Esc finishes typing and keeps the selection', !(await page.evaluate(() => document.querySelector('#p1 h3').isContentEditable)) && (await visibleTools()).length > 0 && (await barShown()));
  await tool('Edit text').click();
  await page.keyboard.type('!');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  same('[edit] Enter finishes typing', !(await page.evaluate(() => document.querySelector('#p1 h3').isContentEditable)) && /szphe/.test(await page.evaluate(() => document.querySelector('#p1 h3').textContent)));
  same('[edit] nothing typed reached the site', (await siteKeys()).length === 0, await siteKeys());
  await tool('Reset').click();
  await page.waitForTimeout(100);
  same('[edit] Reset restores the original text', (await page.evaluate(() => document.querySelector('#p1 h3').textContent)) === 'Trail report');

  /* hide from edit mode, then back out */
  await clickAt('#p3', 0.9, 0.5);
  await tool('Hide').click();
  await page.waitForTimeout(100);
  same('[edit] the Hide tool saves a normal rule', (await disp('#p3')) === 'none' && rules('feed.test').some((r) => r.sel === '#p3' && r.mode === 'hide' && r.fp && r.alt.length > 0), rules('feed.test'));
  await page.keyboard.press('Control+KeyZ');
  await page.waitForTimeout(100);
  same('[edit] Ctrl+Z undoes it', (await disp('#p3')) !== 'none');
  await clickAt('#p5', 0.9, 0.5);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  same('[edit] Esc first deselects', (await barShown()) && (await visibleTools()).length === 0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  same('[edit] Esc again leaves the mode', !(await barShown()));
  same('[edit] no edit-mode key reached the site', (await siteKeys()).length === 0, await siteKeys());

  await page.reload();
  adapted('[edit] restyles are still applied after a reload, with no menu opened', (await css('#title', 'zoom')) === '1.1' && (await css('#title', 'color')) === x.rgb(ink.picked) && (await css('#title', 'backgroundColor')) === x.rgb(paper.picked) && (await css('#title', 'opacity')) === '0.4' && (await css('#topbar', 'position')) === 'relative' && !(await x.hasUi()));
  same('[edit] typed text is gone after a reload, as promised', (await page.evaluate(() => document.querySelector('#p1 h3').textContent)) === 'Trail report');
  await pickKey();
  await hover('#title', 0.2, 0.5);
  same('[edit] a restyled element is a normal target in hide mode, not "hidden"', (await chip()) === '#title', await chip());
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(80);
  same('[edit] peek does not disturb restyles', (await css('#title', 'opacity')) === '0.4');
  await page.keyboard.press('Escape');
  await panelKey();
  await page.waitForTimeout(100);
  same('[edit] the menu describes the restyle', /Restyled: bigger, text color, background, dimmed/.test(await x.rowOf('#title').textContent()) && /Restyled: unstuck/.test(await x.rowOf('#topbar').textContent()), await x.rowOf('#title').textContent());
  await page.keyboard.press('Escape');
  await menuMode('KeyE');
  await clickAt('#title', 0.2, 0.5);
  await tool('Reset').click();
  await page.waitForTimeout(100);
  same('[edit] Reset removes the saved restyle', (await css('#title', 'zoom')) === '1' && (await css('#title', 'opacity')) === '1' && !styleRules().some((r) => r.sel === '#title'), styleRules());
  await clickAt('#topbar strong');
  await tool('Reset').click();
  await page.waitForTimeout(100);
  same('[edit] Reset on something inside an unstuck bar re-sticks it', (await css('#topbar', 'position')) === 'sticky' && styleRules().length === 0, styleRules());
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  /* import must not trust style values */
  const evil = path.join(t.shots, 'vanish-evil.json');
  fs.writeFileSync(evil, JSON.stringify({ app: 'vanish', sites: { 'feed.test': {
    rules: [
      { sel: '#title', mode: 'style', style: { color: 'red;} body{display:none', zoom: 99, background: '#00FF00', opacity: '0.5', position: 'fixed' } },
      { sel: '#lonely', mode: 'style', style: { color: 'url(javascript:alert(1))', zoom: 'big' } },
      { sel: '#p2', mode: 'hide', alt: ['}} *{display:none', 'body > main:nth-of-type(1)'], fp: { tag: 'DIV onclick=x', txt: 'x', w: 1, h: 1, path: '/' }, healedFrom: '}}' },
    ],
    words: [{ text: 'x' }, { text: '  Free   Shipping ' }, { text: 42 }],
  } } }));
  await panelKey();
  await page.waitForTimeout(100);
  await t.ui('.vanish-file').setInputFiles(evil);
  await page.waitForTimeout(200);
  const afterEvil = store().sites['feed.test'];
  const evilTitle = afterEvil.rules.find((r) => r.sel === '#title');
  const evilP2 = afterEvil.rules.find((r) => r.sel === '#p2');
  same('[import] unsafe style values are dropped, safe ones kept', !!evilTitle && JSON.stringify(evilTitle.style) === '{"background":"#00ff00"}' && !afterEvil.rules.some((r) => r.sel === '#lonely'), afterEvil.rules);
  same('[import] bad backups and fingerprints are dropped', !!evilP2 && !evilP2.fp && !evilP2.healedFrom && !evilP2.alt, evilP2);
  same('[import] words are tidied and checked', JSON.stringify(afterEvil.words.map((w) => w.text)) === '["Free Shipping"]', afterEvil.words);
  same('[import] the page is intact and nothing leaked into the stylesheet', (await disp('body')) !== 'none' && (await css('#title', 'backgroundColor')) === 'rgb(0, 255, 0)' && (await css('#title', 'color')) !== 'rgb(255, 0, 0)' && !(await page.evaluate(() => /body\{display/.test((document.querySelector('style[data-kit]') || {}).textContent || ''))));
  await toastBtn('Undo').click();
  await page.waitForTimeout(120);
  same('[import] Undo removes everything the file added', !(store().sites['feed.test'] || { rules: [] }).rules.some((r) => r.sel === '#p2') && words().length === 0);
  await page.keyboard.press('Escape');

  /* ───── 12. focus mode ───── */
  await page.waitForTimeout(2700); // let earlier messages clear
  await menuMode('KeyF');
  same('[focus] F in the menu starts focus mode', (await barShown()) && !(await menuShown()) && /keep/.test(await chip()), await chip());
  await page.keyboard.press('KeyT'); // the bar would sit on top of the last post, so move it first
  await page.waitForTimeout(60);
  await hover('#p6 h3', 0.9, 0.5);
  await page.keyboard.press('ArrowUp'); // from the heading up to the whole post
  await page.waitForTimeout(80);
  same('[focus] ↑ widens the choice, as in hide mode', (await chip()) === '#p6' && (await page.evaluate(() => window.__kitRoot.querySelector('.vanish-label').textContent)) === 'Click to keep only this', await chip());
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(120);
  await page.keyboard.press('ArrowUp'); // once focused these belong to the page
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(60);
  same('[focus] M does not open our menu while focused', !(await menuShown()));
  same('[focus] everything but the chosen post is hidden', (await disp('#p6')) !== 'none' && (await disp('#p1')) === 'none' && (await disp('#topbar')) === 'none' && (await disp('#title')) === 'none' && (await disp('#lonely')) === 'none', { p6: await disp('#p6'), p1: await disp('#p1'), top: await disp('#topbar') });
  same('[focus] our own bar is still there and says so', (await barShown()) && (await chip()) === 'Focused. Everything else is hidden until you exit.' && (await page.evaluate(() => getComputedStyle(document.querySelector('kit-ui')).display)) === 'block' && (await t.ui('.vanish-bar .b', { hasText: 'Exit focus' }).isVisible()));
  same('[focus] nothing was saved', rules('feed.test').every((r) => r.sel !== '#p6'));
  await t.shot('vanish-8-focus.png');
  same('[focus] bar fits at 1280 wide, and has moved clear of the kept part', (await fits()) && !(await page.evaluate(() => window.__kitRoot.querySelector('.vanish-dock').classList.contains('top'))));
  await page.click('#inpost');
  same('[focus] the kept part works normally (its button gets the click)', (await page.evaluate(() => window.__likes)) === 1);
  await panelKey();
  await page.waitForTimeout(100);
  adapted('[focus] the menu button reads "Exit focus"', (await x.actText('focus')) === 'Exit focus' && (await x.actOn('focus')) && (await x.actText('edit')) === 'Edit mode' && (await x.actText('popups')) === 'Clear pop-ups', await actTexts());
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  same('[focus] Esc exits focus but stays in the mode', (await disp('#p1')) !== 'none' && (await disp('#topbar')) !== 'none' && (await barShown()) && (await page.evaluate(() => document.querySelectorAll('[data-kv-focus],[data-kv-focus-path]').length)) === 0);
  await clickAt('#p2', 0.95, 0.2);
  await page.evaluate(() => document.getElementById('p2').remove());
  await page.waitForTimeout(1000);
  same('[focus] if the kept part leaves the page, the rest comes back', (await disp('#p1')) !== 'none' && (await page.evaluate(() => document.querySelectorAll('[data-kv-focus-path]').length)) === 0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  same('[focus] Esc leaves the mode', !(await barShown()));
  same('[focus] while focused the page gets ordinary keys back (↑ and M went to the site), and nothing else leaked', JSON.stringify(Array.from(new Set(await siteKeys())).sort()) === '["ArrowUp","KeyM"]', await siteKeys());

  /* ───── 13. rules that repair themselves ───── */
  await page.goto('http://feed.test/');
  await pickKey();
  await clickAt('.promo-box', 0.9, 0.5);
  await page.keyboard.press('KeyT');
  await page.evaluate(() => document.querySelector('.ad-slot').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(80);
  await clickAt('.ad-slot', 0.5, 0.5);
  await page.keyboard.press('KeyT'); // since 1.3.0 T is remembered: put the bar back at the bottom for the checks below
  await page.keyboard.press('Escape');
  const slotRule = () => rules('feed.test').find((r) => r.fp && r.fp.txt === '');
  same('[repair] an element with no text is fingerprinted by size', slotRule().sel === 'div.ad-slot' && slotRule().fp.w === 300 && slotRule().fp.h === 100, slotRule());
  const promoRule = () => rules('feed.test').find((r) => r.fp && r.fp.txt !== '');
  same('[repair] a clicked rule keeps backups and a fingerprint', promoRule().sel === 'div.promo-box' && promoRule().alt.length === 2 && promoRule().fp.txt === 'Members save 20 percent this week' && promoRule().fp.path === '/', promoRule());
  await page.goto('http://feed.test/nopromo');
  await page.waitForTimeout(2100);
  same('[repair] on a different page where the element does not exist: no repair, nothing else hidden', promoRule().sel === 'div.promo-box' && (await disp('#feed')) !== 'none' && (await hiddenIds()) === '' && (await disp('#title')) !== 'none', { rule: promoRule(), feed: await disp('#feed') });
  await page.goto('http://feed.test/?gone=1');
  await page.waitForTimeout(2100);
  same('[repair] same page, element gone, a backup points at something else: refused, nothing else hidden', promoRule().sel === 'div.promo-box' && !promoRule().healedFrom && (await disp('#feed')) !== 'none' && (await hiddenIds()) === '', { rule: promoRule(), feed: await disp('#feed') });
  await panelKey();
  await page.waitForTimeout(100);
  same('[repair] the menu flags the rule as not matching', /not matching/.test(await x.rowOf('promo-box').textContent()), await x.rowOf('promo-box').textContent());
  await page.keyboard.press('Escape');
  await page.goto('http://feed.test/?v2=1&big=1');
  same('[repair] the renamed element shows at first (the old rule no longer matches)', (await disp('.promo-box-v2')) !== 'none');
  await page.waitForTimeout(2100);
  same('[repair] a text-less element whose size changed by more than 15% is not repaired', slotRule().sel === 'div.ad-slot' && (await disp('.ad-slot-v2')) !== 'none', slotRule());
  same('[repair] then the rule repairs itself and hides it again', (await disp('.promo-box-v2')) === 'none' && promoRule().healedFrom === 'div.promo-box' && /nth-of-type/.test(promoRule().sel), promoRule());
  same('[repair] it says so once, with Undo', (await toasts()).some((s) => s === 'Repaired 1 rule after this site changed') && (await toastBtn('Undo').count()) === 1, await toasts());
  same('[repair] nothing else was hidden by the repair', (await hiddenIds()) === '' && (await disp('#feed')) !== 'none' && (await disp('#title')) !== 'none');
  await panelKey();
  await page.waitForTimeout(100);
  same('[repair] the menu marks the rule as repaired', (await t.ui('.vanish-row .vanish-pill').textContent()) === 'repaired' && /div\.promo-box/.test(await t.ui('.vanish-row .vanish-pill').getAttribute('title')));
  await page.keyboard.press('Escape');
  await page.goto('http://feed.test/?v2=1');
  await page.waitForTimeout(2100);
  same('[repair] with the same size, the text-less element is repaired by its size', (await disp('.ad-slot-v2')) === 'none' && slotRule().healedFrom === 'div.ad-slot' && (await hiddenIds()) === '' && (await disp('#feed')) !== 'none', slotRule());

  /* ───── 14. old saved data (from before words existed) still loads ───── */
  t.GM['kit:data:vanish'] = JSON.stringify({ v: 1, sites: { 'feed.test': { paused: false, rules: [{ id: 'old1', sel: '#p5', mode: 'hide', on: true }] } } });
  await page.goto('http://feed.test/');
  same('[old data] a v1.1 save without words loads and applies', (await disp('#p5')) === 'none');
  await panelKey();
  await page.waitForTimeout(100);
  await wordIn.fill('Race recap');
  await wordIn.press('Enter');
  await page.waitForTimeout(150);
  await away();
  same('[old data] words can be added to it (a two-word phrase)', words().length === 1 && (await disp('#p3')) === 'none' && rules('feed.test').length === 1, { w: words(), d: await disp('#p3') });
  await t.ui('.vanish-pf .b.bad').click();
  await t.ui('.vanish-pf .b.bad').click();
  await page.waitForTimeout(120);
  same('[old data] Clear site removes rules and words together', !store().sites['feed.test'] && (await disp('#p3')) !== 'none' && (await disp('#p5')) !== 'none', store().sites);
  await page.keyboard.press('Escape');

  /* ───── 15. switching modes, and a narrow window ───── */
  await page.goto('http://feed.test/');
  await pickKey();
  same('[modes] hide mode shows its name in the bar', (await x.modeTag()) === 'Hide');
  await menuMode('KeyE');
  same('[modes] E from the menu switches straight from hide to edit (one mode at a time)', (await x.modeTag()) === 'Edit' && (await barShown()) && !(await menuShown()));
  await clickAt('#title', 0.2, 0.5);
  await menuMode('KeyF');
  same('[modes] F switches to focus and drops the edit selection', (await x.modeTag()) === 'Focus' && (await page.evaluate(() => window.__kitRoot.querySelector('.vanish-tools').hidden)));
  await menuMode('KeyH');
  await panelKey();
  await page.waitForTimeout(100);
  adapted('[modes] H switches back to hide, and the menu shows it', (await x.modeTag()) === 'Hide' && (await x.actOn('hide')) && !(await x.actOn('edit')) && !(await x.actOn('focus')));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 820, height: 700 });
  await pickKey();
  await hover('#p1', 0.5, 0.5);
  same('[narrow] at 820 wide the hints are dropped and the hide bar still fits', (await fits()) && (await page.evaluate(() => Array.from(window.__kitRoot.querySelectorAll('.vanish-hint')).every((e) => getComputedStyle(e).display === 'none'))));
  await menuMode('KeyE');
  await clickAt('#title', 0.2, 0.5);
  same('[narrow] the edit bar with its tools fits too', (await fits()) && (await visibleTools()).length === 8);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });
  same('[modes] no mode key reached the site', (await siteKeys()).length === 0, await siteKeys());

  same('[v1.2] no script errors in any of the new checks', consoleErrors.length === 0, consoleErrors);

  same('no uncaught errors anywhere', (await page.evaluate(() => window.__errors.length)) === 0 && t.pageErrors.length === 0, await page.evaluate(() => window.__errors));

  /* ═════ PART B: v121.js ═════ */
  // A copy of Canvas's calendar markup, words typed into the selector box, the one-time rule conversion, and
  // "remove just the word". As in the original, each half starts in a fresh browser with nothing saved.
  {
    const u = await launch({ tools: ['vanish'], route, context: { viewport: { width: 1360, height: 860 } } });
    const page = u.page;
    const y = helpers(u);
    const site = () => (u.data('vanish') || { sites: {} }).sites['canvas.test'] || { rules: [], words: [] };
    const disp = (sel) => page.evaluate((s) => Array.from(document.querySelectorAll(s)).map((e) => getComputedStyle(e).display), sel);
    const box = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.x * 2) / 2, Math.round(r.y * 2) / 2, Math.round(r.width * 2) / 2]; }, sel);
    const text = (sel) => page.evaluate((s) => document.querySelector(s).textContent.replace(/\s+/g, ' ').trim(), sel);
    const allGone = (list) => list.length > 0 && list.every((d) => d === 'none');
    const noneGone = (list) => list.length > 0 && list.every((d) => d !== 'none');
    const settle = () => page.waitForTimeout(650);

    /* ── 1. the exact mistake from the screenshot: a word typed into the selector box ── */
    await page.goto('http://canvas.test/calendar');
    await settle();
    same('fixture: 5 English events, 4 others, nothing hidden', (await disp('a.group_course_202')).length === 5 + 0 && noneGone(await disp('a.fc-event')), await disp('a.fc-event'));
    const before = { m1: await box('#m1'), c1: await box('#c1'), m2: await box('#m2'), m3: await box('#m3') };
    await page.keyboard.press('Alt+Shift+KeyH');
    await page.waitForTimeout(120);
    const selBox = y.addIn;
    await selBox.fill('english');
    await selBox.press('Enter');
    await page.waitForTimeout(200);
    same('"english" in the selector box becomes a word rule, not a dead selector', site().rules.length === 0 && site().words.length === 1 && site().words[0].text === 'english', site());
    same('a message explains what happened', /is a word, not a CSS selector/.test(await u.ui('.toast').last().textContent()), await u.ui('.toast').allTextContents());
    same('every English event is hidden, including the one drawn late', allGone(await disp('a.group_course_202')), await disp('a.group_course_202'));
    same('other courses stay visible', noneGone(await disp('a.group_course_101')) && noneGone(await disp('a.group_course_303')));
    same('no table cell or row was collapsed', (await page.evaluate(() => Array.from(document.querySelectorAll('#events td, #events tr')).filter((e) => getComputedStyle(e).display === 'none' || e.hasAttribute('data-kv-word')).length)) === 0);
    const after = { m1: await box('#m1'), c1: await box('#c1'), m2: await box('#m2'), m3: await box('#m3') };
    same('other events did not move sideways (same day columns)', ['m1', 'c1', 'm2', 'm3'].every((k) => before[k][0] === after[k][0] && before[k][2] === after[k][2]), { before, after });
    same('the English entry in the sidebar list is hidden, the others stay', (await disp('li[data-context="course_202"]'))[0] === 'none' && (await disp('li[data-context="course_101"]'))[0] !== 'none');
    same('the note that mentions English is hidden as a whole item, the plain one stays', (await disp('#note'))[0] === 'none' && (await disp('#plain'))[0] !== 'none' && (await disp('#late'))[0] === 'none');
    same('text being typed, and form fields, are left alone', (await disp('#editable'))[0] !== 'none' && (await disp('#field'))[0] !== 'none');
    same('word row is first in the menu and shows its count', (await u.ui('.vanish-wrow .vanish-hits').textContent()).trim().endsWith('hidden here') && (await page.evaluate(() => { const r = window.__kitRoot; const a = r.querySelector('.vanish-wordrow'), b = r.querySelector('.vanish-addrow'); return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); })), await u.ui('.vanish-wrow .vanish-hits').textContent());
    await page.mouse.move(600, 500);
    await page.waitForTimeout(150);
    await u.shot('vanish-11-canvas-word.png');

    /* real selectors still work in that box; a phrase becomes a word */
    await selBox.fill('#plain');
    await selBox.press('Enter');
    await page.waitForTimeout(120);
    same('a real selector typed in the box is still a selector rule', site().rules.length === 1 && site().rules[0].sel === '#plain' && (await disp('#plain'))[0] === 'none');
    await selBox.fill('nav');
    await selBox.press('Enter');
    await page.waitForTimeout(120);
    same('a real tag name such as nav stays a selector', site().rules.some((r) => r.sel === 'nav') && site().words.length === 1);
    await selBox.fill('math homework');
    await selBox.press('Enter');
    await page.waitForTimeout(120);
    same('a phrase becomes a word rule', site().words.some((w) => w.text === 'math homework'), site().words);
    await page.keyboard.press('Escape');

    /* ── 2. site-wide without reopening anything ── */
    await page.goto('http://canvas.test/calendar/week');
    await settle();
    same('on another page of the site the events are hidden with no further action', allGone(await disp('a.group_course_202')) && noneGone(await disp('a.group_course_101')));

    /* a record-style table hides the row, not a cell */
    await page.goto('http://canvas.test/news');
    await page.waitForTimeout(250);
    same('in a list-style table the whole row is hidden', (await disp('#r1'))[0] === 'none' && (await disp('#r4'))[0] === 'none' && (await disp('#r2'))[0] !== 'none' && (await disp('#r3'))[0] !== 'none', await disp('#hn tr'));
    same('and no cell inside it was tagged', (await page.evaluate(() => document.querySelectorAll('td[data-kv-word]').length)) === 0);

    /* ── 3. remove just the word ── */
    await page.goto('http://canvas.test/calendar');
    await settle();
    await page.keyboard.press('Alt+Shift+KeyH');
    await page.waitForTimeout(120);
    const englishRow = () => u.ui('.vanish-wrow', { hasText: '“english”' });
    await u.choose(englishRow().locator('select').first(), 'text');
    await page.waitForTimeout(250);
    same('"Remove just the word" is saved', site().words.find((w) => w.text === 'english').act === 'text', site().words);
    same('events and the note come back', noneGone(await disp('a.group_course_202')) && (await disp('#note'))[0] !== 'none' && (await disp('li[data-context="course_202"]'))[0] !== 'none');
    same('the word is gone from the sentence, the rest stays', (await text('#note')) === 'Our class meets today. is fun, and nobody dislikes.', await text('#note'));
    same('the word is gone from the sidebar label', (await text('li[data-context="course_202"] label')) === 'Global Hum Modernization:', await text('li[data-context="course_202"] label'));
    same('late text is cleaned too', (await text('#late')) === 'A late line about homework.', await text('#late'));
    same('typed text and fields keep the word', /English/.test(await text('#editable')) && (await page.inputValue('#field')) === 'English in a field');
    same('the row counts removals', /^\d+ removed here$/.test((await englishRow().locator('.vanish-hits').textContent()).trim()) && parseInt(await englishRow().locator('.vanish-hits').textContent(), 10) >= 5, await englishRow().locator('.vanish-hits').textContent());
    await page.evaluate(() => { document.getElementById('plain2') || document.getElementById('main').insertAdjacentHTML('beforeend', '<p id="plain2">x</p>'); document.getElementById('plain2').firstChild.nodeValue = 'Fresh English text from the site'; });
    await page.waitForTimeout(120);
    same('if the site rewrites a text, the word is removed again', (await text('#plain2')) === 'Fresh text from the site', await text('#plain2'));
    await page.mouse.move(600, 500);
    await u.shot('vanish-12-word-only.png');

    /* peek shows the words again (Vanish's "Peek" switch is Kit's "Peek at what is hidden" button now) */
    await y.act('peek').click();
    await page.waitForTimeout(200);
    adapted('peek puts the words back', /Our English class/.test(await text('#note')) && /English$/.test(await text('li[data-context="course_202"] label')) && (await y.actOn('peek')), await text('#note'));
    same('peek tints them', await page.evaluate(() => !!(window.CSS && CSS.highlights && CSS.highlights.has('kv-peek') && CSS.highlights.get('kv-peek').size >= 5)));
    await y.act('peek').click();
    await page.waitForTimeout(200);
    adapted('ending peek removes them again', (await text('#note')) === 'Our class meets today. is fun, and nobody dislikes.' && (await page.evaluate(() => !CSS.highlights.has('kv-peek'))) && !(await y.actOn('peek')), await text('#note'));

    /* back to whole-item, then off */
    await u.choose(englishRow().locator('select').first(), 'item');
    await page.waitForTimeout(250);
    same('switching back hides items and restores the text', allGone(await disp('a.group_course_202')) && (await page.evaluate(() => document.getElementById('note').textContent)).includes('Our English class'));
    await u.choose(englishRow().locator('select').first(), 'text');
    await page.waitForTimeout(200);
    await englishRow().locator('.vanish-ck').click();
    await page.waitForTimeout(250);
    same('switching the word off restores every text', /Our English class/.test(await text('#note')) && /English$/.test(await text('li[data-context="course_202"] label')) && noneGone(await disp('a.group_course_202')));
    await englishRow().locator('.vanish-ck').click();
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.reload();
    await settle();
    same('word-only removal survives a reload', (await text('#note')) === 'Our class meets today. is fun, and nobody dislikes.' && noneGone(await disp('a.group_course_202')), await text('#note'));
    same('no page errors so far', u.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, u.pageErrors);
    await u.browser.close();
  }

  /* ── 4. the two dead rules from the screenshot are converted on start-up ── */
  {
    const seeded = { 'kit:data:vanish': JSON.stringify({ v: 1, sites: { 'canvas.test': { paused: false, rules: [{ id: 'a1', sel: 'english', mode: 'hide', on: true }, { id: 'a2', sel: 'English', mode: 'hide', on: true }, { id: 'a3', sel: '#plain', mode: 'hide', on: true }, { id: 'a4', sel: 'nav', mode: 'hide', on: true }, { id: 'a5', sel: 'ytd-ad', mode: 'hide', on: true }] } } }) };
    const v = await launch({ tools: ['vanish'], route, GM: seeded, context: { viewport: { width: 1360, height: 860 } } });
    const page = v.page;
    const settle = () => page.waitForTimeout(650);
    await page.goto('http://canvas.test/calendar');
    await settle();
    const s2 = v.data('vanish').sites['canvas.test'];
    same('old "english" and "English" selector rules become one word rule', s2.words.length === 1 && s2.words[0].text === 'english' && JSON.stringify(s2.rules.map((r) => r.sel)) === '["#plain","nav","ytd-ad"]', s2);
    same('and it works straight away', await page.evaluate(() => Array.from(document.querySelectorAll('a.group_course_202')).every((e) => getComputedStyle(e).display === 'none')) && (await page.evaluate(() => getComputedStyle(document.querySelector('#m1')).display)) !== 'none');
    same('a message says so, with Undo', /Turned 1 selector rule into a word rule: “english”/.test((await v.ui('.toast').allTextContents()).join(' | ')) && (await v.ui('.toast button', { hasText: 'Undo' }).count()) === 1, await v.ui('.toast').allTextContents());
    await page.reload();
    await settle();
    same('the conversion happens once', v.data('vanish').sites['canvas.test'].words.length === 1 && (await page.evaluate(() => (window.__kitRoot ? window.__kitRoot.querySelectorAll('.toast').length : 0))) === 0);
    same('no page errors', v.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, v.pageErrors);
    await v.browser.close();
  }

  console.log('\nPorted checks: ' + tally.same + ' as is, ' + tally.adapted + ' adapted, ' + DROPPED.length + ' dropped' + (DROPPED.length ? ':' : '.'));
  for (const d of DROPPED) console.log('  dropped: ' + d[0] + '  (' + d[1] + ')');
  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
