// Hide and edit as a Kit tool: the checks that are new with the move into Kit.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/vanish-kit.test.js
// (Every check of the old Vanish script's own tests is in test/vanish.test.js.)
//
//   1. Moving over: the REAL separate Vanish 1.2.1 script runs next to Kit on one page. Its own Export button writes
//      the file, Kit imports it, and neither script disturbs the other's tags. Then Kit alone: what the import did.
//   2. Switched off means fully off (for the site, everywhere, Kit paused), no flash at page start, another tab.
//   3. Keys: the shortcut, the keys that work while the menu is open, a stand-in tool with the same single keys,
//      made-up input, boxes that keep their text when the menu is redrawn, the plural.
//   4. The Claude chat with the real tool.
//   5. Kit in a real separate world, driven by coordinates and the keyboard.
//   6. Pictures of the tool at work (test/shots/vanish-*.png).
//   7. Filters from other sites: copying hides and words from one site to another (part "copy").
//   8. Linked sets: a whole site's filters applied here, kept in step, with exceptions, export and import (part "link").
// The standalone script is only read, never changed: test/fixtures/vanish-1.2.1.user.js
const { launch } = require('./harness');
const { route, helpers } = require('./vanish-helpers');
const fs = require('fs');
const path = require('path');

const OLD_SCRIPT = require('path').join(__dirname, 'fixtures', 'vanish-1.2.1.user.js');
const J = JSON.stringify;
const KEY = 'sk-ant-test-' + 'Vn4'.repeat(12);
const reply = (text) => ({ status: 200, body: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } } });
const STRICT_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'self'; connect-src 'self'; require-trusted-types-for 'script'";

// What the old script has saved before the move (its own storage key and shape, "paused" included).
const OLD_DATA = {
  v: 1,
  sites: {
    'old.test': {
      paused: false,
      rules: [
        { id: 'r1', sel: '#ad-banner', mode: 'hide', on: true, at: 1 },
        { id: 'r2', sel: 'aside .trending', mode: 'blank', on: true, at: 2 },
        { id: 'r3', sel: 'header strong', mode: 'style', style: { zoom: 1.3, color: '#ff0000' }, on: true, at: 3 },
        { id: 'r4', sel: '#more', mode: 'hide', on: false, path: '/somewhere', at: 4 },
      ],
      words: [
        { id: 'w1', text: 'Sponsored', on: true, at: 5 },
        { id: 'w2', text: 'dry', on: true, act: 'text', at: 6 },
      ],
    },
    'paused.test': { paused: true, rules: [{ id: 'p1', sel: '#cookie-bar', mode: 'hide', on: true, at: 7 }], words: [] },
    '*': { paused: false, rules: [{ id: 'g1', sel: '#cookie-bar', mode: 'blur', on: true, at: 8 }], words: [{ id: 'gw', text: 'newsletter', on: true, at: 9 }] },
  },
};
// A rule or a word without the parts that are made new on every import.
const bare = (list) => (list || []).map((r) => { const o = {}; for (const k of Object.keys(r).sort()) if (k !== 'id' && k !== 'at') o[k] = r[k]; return o; });

// A page that writes down, the moment each part arrives, how that part looks: before the browser has drawn anything.
const FLASH = `<!doctype html><html><head><meta charset="utf-8"><title>Flash</title><style>body{font:15px system-ui;margin:20px}</style></head><body>
<div id="ad">An advert</div><script>window.__early = { ad: getComputedStyle(document.getElementById('ad')).display };</script>
<ul id="list"><li id="w1">A sponsored thing</li><li id="w2">A plain thing</li><li id="w3">Another plain thing</li></ul><script>window.__early.word = getComputedStyle(document.getElementById('w1')).display;</script>
<h1 id="big">Heading</h1><script>window.__early.zoom = getComputedStyle(document.getElementById('big')).zoom;</script>
<p id="strip">We like tracking here.</p><script>window.__early.strip = document.getElementById('strip').textContent;</script>
</body></html>`;
const FLASH_DATA = { v: 1, sites: { 'flash.test': { rules: [{ id: 'f1', sel: '#ad', mode: 'hide', on: true }, { id: 'f2', sel: '#big', mode: 'style', style: { zoom: 1.5 }, on: true }], words: [{ id: 'fw1', text: 'sponsored', on: true }, { id: 'fw2', text: 'tracking', on: true, act: 'text' }] } } };

// A page that listens, first thing at the window, for everything a site could hear of typing.
const SPY = `<!doctype html><html><head><meta charset="utf-8"><title>Spy</title><style>body{font:15px system-ui;margin:20px}.card{padding:12px;border:1px solid #ccc;margin:8px 0;max-width:520px}</style></head><body>
<h1 id="head">A page that listens</h1><div id="promo" class="promo">Promo box</div><script>window.__early = getComputedStyle(document.getElementById('promo')).display;</script>
<div id="cards"><div class="card" id="c1">A sponsored card</div><div class="card" id="c2">A plain card</div><div class="card" id="c3">Another plain card</div></div>
<p id="line">We like tracking here.</p><p id="other">Something else entirely</p><input id="pagebox" placeholder="a field of the page's own">
<script>
  window.__heard = []; window.__clicks = 0;
  for (const t of ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'textInput', 'change', 'paste', 'copy', 'cut', 'beforecopy', 'beforecut', 'beforepaste', 'dragstart', 'drop', 'compositionstart', 'compositionupdate', 'compositionend']) window.addEventListener(t, (e) => window.__heard.push(t + ':' + (e.code || e.data || '') + ':' + (e.target && e.target.localName)), true);
  for (const t of ['pointerdown', 'mousedown', 'mouseup', 'click']) document.addEventListener(t, () => window.__clicks++, true);
</script></body></html>`;

const testRoute = (api) => (u, request) => {
  if (u.hostname === 'api.anthropic.com') {
    let body = null;
    try {
      body = JSON.parse(request.postData() || 'null');
    } catch (_) {}
    api.calls.push({ headers: request.headers(), body });
    const next = api.queue.shift() || reply('(no reply was scripted)');
    return { status: next.status, body: next.body };
  }
  if (u.hostname === 'flash.test') return FLASH;
  if (u.hostname === 'spy.test') return u.pathname === '/strict' ? { body: SPY, headers: { 'Content-Security-Policy': STRICT_CSP } } : SPY;
  return route(u);
};

/* ═════ 1. Moving over from the separate Vanish script ═════ */
async function moving(check) {
  const exists = fs.existsSync(OLD_SCRIPT);
  check('[move] the separate Vanish 1.2.1 script is there to be run next to Kit', exists, OLD_SCRIPT);
  if (!exists) return;
  const t = await launch({ tools: ['vanish'], route: testRoute({ calls: [], queue: [] }), GM: { 'vanish:v1': J(OLD_DATA) } });
  await t.context.addInitScript(fs.readFileSync(OLD_SCRIPT, 'utf8')); // the old script, exactly as the user runs it
  const { page } = t;
  const x = helpers(t);
  const oldStore = () => JSON.parse(t.GM['vanish:v1']);
  const marks = () => page.evaluate(() => ({ old: document.querySelectorAll('[data-vanish-word]').length, kit: document.querySelectorAll('[data-kv-word]').length, both: document.querySelectorAll('[data-vanish-word][data-kv-word]').length }));
  const oldMenu = () => page.evaluate(() => window.__menu.find((m) => /^Open the menu:/.test(m.name)).fn());

  await page.goto('http://old.test/');
  await t.wait(200);
  check('[move] the old script is at work on the page; Kit\'s tool has nothing saved and has tagged nothing', (await x.disp('#ad-banner')) === 'none' && (await x.disp('li.card.sponsored')) === 'none' && (await page.evaluate(() => !!document.querySelector('style[data-vanish]'))) && t.data('vanish') === undefined && (await marks()).kit === 0 && (await marks()).old > 0, await marks());

  await x.panelKey(); // both scripts listen for this; Kit hears it first and keeps it, so it is Kit's menu that opens
  await t.wait(150);
  check('[move] with nothing saved, the panel shows the three steps for moving over', (await x.sectionShown()) && (await t.ui('.vanish-move').isVisible()) && (await t.ui('.vanish-move b').textContent()) === 'Moving from the separate Vanish script?' && J(await t.ui('.vanish-move li').allTextContents()) === J(['Open its menu and choose Export.', 'Choose Import here.', 'Switch the old script off in Tampermonkey.']), await t.ui('.vanish-move').textContent());
  check('[move] and one line says the old script is running on this page and should be switched off once the rules are in', (await t.ui('.vanish-old').isVisible()) && (await t.ui('.vanish-old').textContent()) === 'The separate Vanish script is also running on this page. Once your rules are imported here, switch it off in Tampermonkey.' && !(await page.evaluate(() => !!document.querySelector('vanish-ui'))));
  await page.mouse.move(300, 420);
  await t.shot('vanish-migrate.png');

  // The old script's own menu and its own Export button: a real export file, written by Vanish 1.2.1 itself.
  await oldMenu();
  await t.wait(150);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('vanish-ui .pf .b').first().click()]);
  const fileA = path.join(t.shots, 'vanish-old-export.json');
  await dl.saveAs(fileA);
  const A = JSON.parse(fs.readFileSync(fileA, 'utf8'));
  check('[move] the old script\'s own Export writes the file (rules, words, a style rule, a paused site, the every-website list)', A.app === 'vanish' && J(Object.keys(A.sites)) === J(['old.test', 'paused.test', '*']) && A.sites['paused.test'].paused === true && A.sites['old.test'].rules.length === 4 && A.sites['old.test'].words.length === 2 && A.sites['*'].rules.length === 1 && /^vanish-rules-/.test(dl.suggestedFilename()), Object.keys(A.sites));
  await page.locator('vanish-ui .ph .ib').click(); // close the old script's menu
  await t.wait(100);

  // Step 2 of the card: "Choose Import here". A real click on Kit's Import button opens the browser's file chooser.
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), t.ui('.vanish-import').click()]);
  await chooser.setFiles(fileA);
  await t.wait(250);
  const K = t.data('vanish');
  check('[move] Kit\'s Import takes that file: a real click on Import opens the browser\'s file chooser', !!K && J(Object.keys(K.sites).sort()) === J(['*', 'old.test', 'paused.test']), K && Object.keys(K.sites));
  check('[move] it says what came in', (await x.toasts()).includes('Imported 6 rules and 3 words. Hide and edit is now off on 1 site that was paused.'), await x.toasts());
  check('[move] every rule arrives as it was: hide, leave a gap, a page-only rule that was off, and the style rule', J(bare(K.sites['old.test'].rules)) === J(bare(OLD_DATA.sites['old.test'].rules)), K.sites['old.test'].rules);
  check('[move] so do the words, "remove just the word" included', J(bare(K.sites['old.test'].words)) === J(bare(OLD_DATA.sites['old.test'].words)), K.sites['old.test'].words);
  check('[move] and the every-website list', J(bare(K.sites['*'].rules)) === J(bare(OLD_DATA.sites['*'].rules)) && J(bare(K.sites['*'].words)) === J(bare(OLD_DATA.sites['*'].words)));
  check('[move] ids are made new, and "paused" is not part of what Kit saves', K.sites['old.test'].rules.every((r) => /^[a-z0-9]{8}$/.test(r.id) && !/^r\d$/.test(r.id)) && Object.keys(K.sites).every((h) => !('paused' in K.sites[h])), K.sites['paused.test']);
  check('[move] the site that was paused has Hide and edit switched off for it in Kit\'s settings, and no other site has', J(t.settings().tools.vanish.sitesOff) === J(['paused.test']), t.settings().tools.vanish);
  check('[move] the card is gone once something is saved; the line about the old script stays', !(await t.ui('.vanish-move').isVisible()) && (await t.ui('.vanish-old').isVisible()));

  /* the two scripts side by side: each keeps to its own tags */
  await x.away();
  const m1 = await marks();
  // (The old script also tags the whole list here: a fault of its own word scan, set off when anything rewrites a
  // text near a post it has hidden. Kit's copy of that scan has the fault taken out, so Kit tags the two items only.)
  check('[side by side] both have tagged the sponsored post and the newsletter box, each with its own tag; both stylesheets are on the page', m1.kit === 2 && m1.both === 2 && m1.old >= 2 && (await page.evaluate(() => document.querySelector('li.card.sponsored').hasAttribute('data-kv-word') && document.querySelector('.widget.newsletter').hasAttribute('data-kv-word') && !document.querySelector('ul.feed').hasAttribute('data-kv-word'))) && (await page.evaluate(() => !!document.querySelector('style[data-vanish]') && !!document.querySelector('style[data-kit]') && document.querySelector('style[data-vanish]') !== document.querySelector('style[data-kit]'))), m1);
  await x.rowOf('“Sponsored”').locator('.vanish-ck').click();
  await t.wait(150);
  await x.away();
  const m2 = await marks();
  check('[side by side] switching Kit\'s word off takes Kit\'s tags away and leaves the old script\'s alone (the post stays hidden by it)', m2.kit < m1.kit && m2.old === m1.old && (await x.disp('li.card.sponsored')) === 'none' && (await page.evaluate(() => document.querySelector('li.card.sponsored').hasAttribute('data-vanish-word') && !document.querySelector('li.card.sponsored').hasAttribute('data-kv-word'))), m2);
  await x.rowOf('“Sponsored”').locator('.vanish-ck').click();
  await t.wait(150);
  await x.away();
  await oldMenu();
  await t.wait(150);
  await page.locator('vanish-ui .wrow', { hasText: 'Sponsored' }).locator('.ck').click();
  await t.wait(150);
  await page.mouse.move(5, 5);
  await t.wait(120);
  const m3 = await marks();
  check('[side by side] switching the old script\'s word off takes its tags away and leaves Kit\'s alone (the post stays hidden by Kit)', m3.old < m1.old && m3.kit === m1.kit && (await x.disp('li.card.sponsored')) === 'none' && (await page.evaluate(() => !document.querySelector('li.card.sponsored').hasAttribute('data-vanish-word') && document.querySelector('li.card.sponsored').hasAttribute('data-kv-word'))), m3);
  await page.locator('vanish-ui .wrow', { hasText: 'Sponsored' }).locator('.ck').click();
  await t.wait(150);
  await page.locator('vanish-ui .ph .ib').click();
  await t.wait(100);

  // a rule made in Kit goes into Kit's saved value only
  const oldBefore = t.GM['vanish:v1'];
  await x.addIn.fill('#second-feed');
  await x.addIn.press('Enter');
  await t.wait(150);
  check('[side by side] a rule added in Kit is saved by Kit only; the old script\'s saved rules are untouched', t.data('vanish').sites['old.test'].rules.some((r) => r.sel === '#second-feed') && t.GM['vanish:v1'] === oldBefore && (await x.disp('#second-feed')) === 'none');

  /* Kit's Export writes a file the old script can read again */
  const [dl2] = await Promise.all([page.waitForEvent('download'), t.ui('.vanish-pf .b').first().click()]);
  const fileB = path.join(t.shots, 'vanish-kit-export.json');
  await dl2.saveAs(fileB);
  const B = JSON.parse(fs.readFileSync(fileB, 'utf8'));
  check('[export] Kit\'s Export writes the same kind of file: "paused" stands for the tool being off on that site', B.app === 'vanish' && B.v === 1 && B.sites['paused.test'].paused === true && B.sites['old.test'].paused === false && B.sites['*'].paused === false && B.sites['old.test'].rules.length === 5 && B.sites['old.test'].words.length === 2 && /^vanish-rules-\d{4}-\d\d-\d\d\.json$/.test(dl2.suggestedFilename()), { name: dl2.suggestedFilename(), sites: Object.keys(B.sites) });
  await oldMenu();
  await t.wait(150);
  await page.locator('vanish-ui input[type=file]').setInputFiles(fileB);
  await t.wait(250);
  const O = oldStore();
  check('[export] the old script imports Kit\'s file: it gains the one rule that was new, and nothing else changes', O.sites['old.test'].rules.length === 5 && O.sites['old.test'].rules.some((r) => r.sel === '#second-feed') && O.sites['old.test'].words.length === 2 && O.sites['*'].rules.length === 1 && /Imported 1 rule/.test((await page.locator('vanish-ui .toast').allTextContents()).join('|')), { rules: O.sites['old.test'].rules.map((r) => r.sel), toasts: await page.locator('vanish-ui .toast').allTextContents() });
  await page.locator('vanish-ui .ph .ib').click();
  check('[side by side] no uncaught errors with both scripts on one page', t.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, t.pageErrors);
  await t.browser.close();
  return fileA;
}

/* Kit alone: what an import of the old script's file does */
async function imported(check, fileA) {
  const t = await launch({ tools: ['vanish'], route: testRoute({ calls: [], queue: [] }) });
  const { page } = t;
  const x = helpers(t);
  const text = (sel) => page.evaluate((s) => document.querySelector(s).textContent.replace(/\s+/g, ' ').trim(), sel);
  const sitesOff = () => (t.settings().tools.vanish || {}).sitesOff || [];
  await page.goto('http://old.test/');
  await x.panelKey();
  await t.wait(120);
  await t.ui('.vanish-file').setInputFiles(fileA);
  await t.wait(250);
  await x.away();
  check('[import] hide rules hide, "leave a gap" keeps the space, and the rule that was off for another page does nothing', (await x.disp('#ad-banner')) === 'none' && (await x.vis('aside .trending')) === 'hidden' && (await x.disp('aside .trending')) !== 'none' && (await x.disp('#more')) !== 'none');
  check('[import] the style rule restyles', (await x.css('header strong', 'zoom')) === '1.3' && (await x.css('header strong', 'color')) === 'rgb(255, 0, 0)', [await x.css('header strong', 'zoom'), await x.css('header strong', 'color')]);
  check('[import] the word hides its post, and "remove just the word" takes the word out of the text', (await x.disp('li.card.sponsored')) === 'none' && (await text('ul.feed li.card:nth-of-type(3) p')) === 'Keeps kit.' && (await text('ul.feed li.card:nth-of-type(3) h3')) === 'bag', [await text('ul.feed li.card:nth-of-type(3) p'), await text('ul.feed li.card:nth-of-type(3) h3')]);
  check('[import] the every-website rule and word work here too', /blur/.test(await x.css('#cookie-bar', 'filter')) && (await x.disp('.widget.newsletter')) === 'none');
  check('[import] the menu lists them: five rules here (one from the every-website list), three words', (await t.ui('.vanish-list .vanish-row:not(.vanish-wrow)').count()) === 5 && (await t.ui('.vanish-wrow').count()) === 3 && (await t.ui('.vanish-others summary').textContent()) === 'Filters from other sites (1)', [await t.ui('.vanish-row').count(), await t.ui('.vanish-wrow').count()]);
  await t.shot('vanish-menu.png');

  await x.toastBtn('Undo').click();
  await t.wait(200);
  check('[import] Undo takes everything the file added away again, the site switch included', Object.keys(x.store().sites).length === 0 && sitesOff().length === 0 && (await x.disp('#ad-banner')) !== 'none' && (await text('ul.feed li.card:nth-of-type(3) p')) === 'Keeps kit dry.', { sites: x.store().sites, off: sitesOff() });
  await t.ui('.vanish-file').setInputFiles(fileA);
  await t.wait(250);
  await t.ui('.vanish-file').setInputFiles(fileA);
  await t.wait(250);
  check('[import] importing the same file twice adds nothing the second time, and says so', x.rules('old.test').length === 4 && x.words('old.test').length === 2 && (await x.toasts()).includes('Nothing new in that file'), await x.toasts());
  await page.keyboard.press('Escape');

  /* the site that was paused */
  await page.goto('http://paused.test/');
  await t.wait(150);
  check('[paused] on the site that was paused in the old script, the tool is off: nothing is hidden, blurred or tagged', (await x.disp('#cookie-bar')) !== 'none' && (await x.css('#cookie-bar', 'filter')) === 'none' && (await x.disp('.widget.newsletter')) !== 'none' && (await page.evaluate(() => document.querySelectorAll('[data-kv-word]').length)) === 0 && !(await page.evaluate(() => window.__menu.some((m) => m.name === 'Turn on hide mode'))));
  await x.panelKey();
  await t.wait(100);
  check('[paused] its shortcut does nothing there (and goes on to the page), since the tool is not running', !(await x.menuShown()) && (await x.siteKeys()).includes('KeyH'), await x.siteKeys());
  await t.expand('vanish');
  check('[paused] Kit\'s menu says "off on this site", with the switch to turn it back on', (await t.row('vanish').locator('.tname .tag').textContent()) === 'off on this site' && (await t.row('vanish').locator('.vanish-panel').count()) === 0 && (await x.siteSwitch().getAttribute('aria-checked')) === 'false');
  await x.siteSwitch().click();
  await t.wait(150);
  await x.away();
  check('[paused] switched on there, its own rule and the every-website ones apply at once', (await x.disp('#cookie-bar')) === 'none' && (await x.disp('.widget.newsletter')) === 'none' && sitesOff().length === 0 && (await t.row('vanish').locator('.vanish-panel').count()) === 1);
  await page.keyboard.press('Escape');

  /* a file that has THIS site paused */
  await page.goto('http://old.test/');
  await x.panelKey();
  await t.wait(120);
  const fileP = path.join(t.shots, 'vanish-paused-here.json');
  fs.writeFileSync(fileP, J({ app: 'vanish', v: 1, sites: { 'old.test': { paused: true, rules: [{ sel: '#hashed', mode: 'hide', on: true }], words: [] } } }));
  await t.ui('.vanish-file').setInputFiles(fileP);
  await t.wait(250);
  check('[paused] importing a file that has THIS site paused switches the tool off here at once: everything shows again', sitesOff().includes('old.test') && (await x.disp('#ad-banner')) !== 'none' && (await x.disp('#hashed')) !== 'none' && (await x.css('header strong', 'zoom')) === '1' && x.rules('old.test').some((r) => r.sel === '#hashed') && (await t.row('vanish').locator('.vanish-panel').count()) === 0, { off: sitesOff() });
  check('[paused] the message stays up and says so', (await x.toasts()).includes('Imported 1 rule. Hide and edit is now off on 1 site that was paused.'), await x.toasts());
  await x.toastBtn('Undo').click();
  await t.wait(250);
  check('[paused] Undo takes the rule away and switches the tool back on here', !sitesOff().includes('old.test') && !x.rules('old.test').some((r) => r.sel === '#hashed') && (await x.disp('#ad-banner')) === 'none' && (await x.css('header strong', 'zoom')) === '1.3');

  /* round trip: Kit's export, read back by Kit with nothing saved */
  await t.closeMenu();
  await page.goto('http://paused.test/');
  await t.expand('vanish');
  await x.siteSwitch().click(); // off again, as it was in the old script
  await t.wait(100);
  await page.goto('http://old.test/');
  await x.panelKey();
  await t.wait(120);
  const beforeTrip = x.store();
  const [dl] = await Promise.all([page.waitForEvent('download'), t.ui('.vanish-pf .b').first().click()]);
  const fileC = path.join(t.shots, 'vanish-round-trip.json');
  await dl.saveAs(fileC);
  delete t.GM['kit:data:vanish'];
  delete t.GM['kit:settings'];
  await page.reload();
  await t.wait(150);
  const emptied = t.data('vanish') === undefined && (await x.disp('#ad-banner')) !== 'none';
  await x.panelKey();
  await t.wait(120);
  await t.ui('.vanish-file').setInputFiles(fileC);
  await t.wait(250);
  const afterTrip = x.store();
  const sameSites = Object.keys(beforeTrip.sites).sort().every((h) => J(bare(beforeTrip.sites[h].rules)) === J(bare((afterTrip.sites[h] || {}).rules)) && J(bare(beforeTrip.sites[h].words)) === J(bare((afterTrip.sites[h] || {}).words)));
  check('[export] round trip: with everything wiped, Kit\'s own export brings back every rule and word, and the site switch', emptied && J(Object.keys(beforeTrip.sites).sort()) === J(Object.keys(afterTrip.sites).sort()) && sameSites && J(sitesOff()) === J(['paused.test']) && (await x.disp('#ad-banner')) === 'none', { before: Object.keys(beforeTrip.sites), after: Object.keys(afterTrip.sites), off: sitesOff() });
  check('[import] no uncaught errors', t.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, t.pageErrors);
  await t.browser.close();
}

/* ═════ 2. Switched off means fully off; no flash at page start; another tab ═════ */
const SWITCH_DATA = {
  v: 1,
  sites: {
    'feed.test': {
      rules: [
        { id: 's1', sel: '#p3', mode: 'hide', on: true },
        { id: 's2', sel: '#title', mode: 'style', style: { zoom: 1.5 }, on: true },
      ],
      words: [
        { id: 'sw1', text: 'sponsored', on: true },
        { id: 'sw2', text: 'fast', on: true, act: 'text' },
      ],
    },
    'flash.test': FLASH_DATA.sites['flash.test'],
  },
};

async function switches(check) {
  const t = await launch({ tools: ['vanish'], route: testRoute({ calls: [], queue: [] }), GM: { 'kit:data:vanish': J(SWITCH_DATA) } });
  const { page } = t;
  const x = helpers(t);
  const text = (sel) => page.evaluate((s) => document.querySelector(s).textContent.replace(/\s+/g, ' ').trim(), sel);
  const marks = () => page.evaluate(() => document.querySelectorAll('[data-kv-word],[data-kv-temp],[data-kv-focus],[data-kv-focus-path],[data-kv-unblock],[data-kv-typing],[data-kv-unlock]').length);
  const sheet = () => page.evaluate(() => { const s = document.querySelector('style[data-kit]'); return s ? s.textContent.trim() : ''; });
  const commands = async () => (await x.menuNames()).filter((n) => /hide mode|Clear pop-ups|Peek at what is hidden|Stop peeking|^Hide and edit:/.test(n)).length;
  const pieces = () => page.evaluate(() => { const r = window.__kitRoot; return r ? r.querySelectorAll('.vanish-bar, .vanish-boxes, .vanish-label, .layer[data-tool="vanish"]').length : 0; });

  /* no flash: everything saved is in place before the page first draws */
  await page.goto('http://flash.test/');
  const early = await page.evaluate(() => window.__early);
  check('[no flash] a saved rule, a word, a style rule and a removed word are all in place before the page first draws', early.ad === 'none' && early.word === 'none' && early.zoom === '1.5' && early.strip === 'We like here.' && !(await x.hasUi()), early);

  // Puts on the page one of every kind of thing the tool can leave there.
  const dress = async () => {
    await x.menuMode('KeyC'); // clear pop-ups: the pop-up is hidden for now, the page unlocked
    await t.wait(150);
    await page.keyboard.press('KeyH'); // the menu is open, so this is hide mode
    await t.wait(120);
    await x.clickAt('#p1 h3', 0.5, 0.5, true); // hidden for now
    await x.menuMode('KeyE');
    await x.clickAt('#p6 h3', 0.3, 0.5);
    await x.tool('Edit text').click();
    await t.wait(100);
    await page.keyboard.type(' XY');
    await page.keyboard.press('Escape');
    await t.wait(120);
  };
  const dressed = async () => ({
    rule: await x.disp('#p3'),
    zoom: await x.css('#title', 'zoom'),
    word: await x.disp('#p2'),
    strip: await text('#p1 p'),
    temp: await x.disp('#p1 h3'),
    typed: await text('#p6 h3'),
    popup: await x.disp('#modal-root'),
    body: await x.css('body', 'position'),
    inert: await page.evaluate(() => document.querySelector('main').inert),
    marks: (await marks()) > 0,
    bar: await x.barShown(),
    commands: await commands(),
  });
  const ON = { rule: 'none', zoom: '1.5', word: 'none', strip: 'Dry and today.', temp: 'none', typed: 'Editor XY', popup: 'none', body: 'static', inert: false, marks: true, bar: true, commands: 4 };
  // exactly as the site made the page
  const OFF = { rule: 'block', zoom: '1', word: 'block', strip: 'Dry and fast today.', temp: 'block', typed: 'Editor', popup: 'block', body: 'fixed', inert: true, marks: false, bar: false, commands: 0 };
  // back on: what is saved applies again; what was only "for now" (and the mode) does not come back
  const BACK = { rule: 'none', zoom: '1.5', word: 'none', strip: 'Dry and today.', temp: 'block', typed: 'Editor', popup: 'block', body: 'fixed', inert: true, marks: true, bar: false, commands: 4 };

  const ways = [
    ['for this site (the tool\'s own switch)', async () => { await t.expand('vanish'); await x.siteSwitch().click(); }, async () => { await t.expand('vanish'); await x.siteSwitch().click(); }],
    ['everywhere (the tool\'s main switch)', () => t.toggleTool('vanish'), () => t.toggleTool('vanish')],
    ['by pausing Kit on the site', async () => { await t.openMenu(); await t.ui('.siterow .sw').click(); }, async () => { await t.openMenu(); await t.ui('.siterow .sw').click(); }],
  ];
  let resting = null;
  for (const [name, off, on] of ways) {
    const first = name === ways[0][0];
    await page.goto('http://feed.test/?modal=2');
    await t.wait(200);
    if (first) {
      // Counts every listener put on the window and the document, and every page-watcher, from here on. The tool
      // is switched off and on once first, so that everything it has after that was added under this count.
      await page.evaluate(() => {
        const live = new Map();
        const name = (target) => (target === window ? 'window' : target === document ? 'document' : target === document.documentElement ? 'html' : target === document.body ? 'body' : window.navigation && target === window.navigation ? 'navigation' : null);
        const ids = new WeakMap();
        let n = 0;
        const key = (target, type, fn, o) => name(target) + '|' + type + '|' + (ids.get(fn) || (ids.set(fn, ++n), n)) + '|' + !!(o === true || (o && o.capture));
        const add = EventTarget.prototype.addEventListener;
        const rem = EventTarget.prototype.removeEventListener;
        EventTarget.prototype.addEventListener = function (type, fn, o) { if (name(this) && typeof fn === 'function') live.set(key(this, type, fn, o), name(this) + ':' + type); return add.apply(this, arguments); };
        EventTarget.prototype.removeEventListener = function (type, fn, o) { if (name(this) && typeof fn === 'function') live.delete(key(this, type, fn, o)); return rem.apply(this, arguments); };
        const Real = window.MutationObserver;
        const watching = new Set();
        window.MutationObserver = class extends Real {
          observe(...a) { watching.add(this); return super.observe(...a); }
          disconnect() { watching.delete(this); return super.disconnect(); }
        };
        window.__count = () => ({ listeners: Array.from(live.values()).sort(), watchers: watching.size });
      });
      await off();
      await t.wait(100);
      resting = await page.evaluate(() => window.__count()); // the tool is off: what is counted now is not its own
      await on();
      await t.wait(100);
      await t.closeMenu();
    }
    await dress();
    const a = await dressed();
    check('[off] ' + name + ': first, one of everything is on the page (a rule, a restyle, a word, a removed word, a "for now" hide, typed text, a cleared pop-up, edit mode)', J(a) === J(ON), a);
    const counted = first ? await page.evaluate(() => window.__count()) : null;
    await page.evaluate(() => { window.__pageKeys.length = 0; });
    await off();
    await t.wait(150);
    await x.away();
    const b = await dressed();
    check('[off] ' + name + ': switched off, everything is undone at once and the page is as the site made it', J(b) === J(OFF) && (await sheet()) === '' && (await pieces()) === 0 && (await page.evaluate(() => document.querySelector('#p6 h3').getAttribute('contenteditable'))) === null && (await page.evaluate(() => getComputedStyle(document.body).cursor)) !== 'crosshair', { b, sheet: await sheet(), pieces: await pieces() });
    if (first) {
      const after = await page.evaluate(() => window.__count());
      check('[off] no listener and no page-watcher of the tool\'s is left behind: the count is back to what it was with the tool off', counted.listeners.length >= resting.listeners.length + 5 && counted.watchers > resting.watchers && J(after) === J(resting), { resting, whileOn: counted, after });
    }
    // and it really is off: new content is not read, keys and clicks are the page's again
    await t.closeMenu();
    await page.evaluate(() => { const d = document.createElement('div'); d.className = 'post'; d.id = 'fresh'; d.textContent = 'Freshly sponsored and fast.'; document.querySelector('main').append(d); });
    await page.keyboard.press('KeyZ');
    await page.keyboard.press('Alt+Shift+KeyK');
    await t.wait(100);
    await page.keyboard.press('KeyH');
    await t.wait(120);
    check('[off] ' + name + ': while off, new content is left alone, and its keys go to the page (Z, and H with the menu open)', (await x.disp('#fresh')) === 'block' && (await text('#fresh')) === 'Freshly sponsored and fast.' && (await marks()) === 0 && !(await x.barShown()) && J(await x.siteKeys()) === J(Array(6).fill('KeyZ').concat(Array(6).fill('KeyH'))), await x.siteKeys());
    await on();
    await t.wait(200);
    await x.away();
    const c = await dressed();
    check('[off] ' + name + ': switched back on, what is saved applies again at once (what was only "for now" stays gone)', J(c) === J(BACK) && (await x.disp('#fresh')) === 'none', c);
    await t.closeMenu();
  }

  /* another tab */
  await page.goto('http://feed.test/');
  await x.panelKey();
  await t.wait(120);
  const tab2 = await t.context.newPage();
  await tab2.goto('http://feed.test/');
  await tab2.waitForTimeout(200);
  const ui2 = (sel, o) => tab2.locator('kit=' + sel, o);
  await tab2.keyboard.press('Alt+Shift+KeyH');
  await tab2.waitForTimeout(150);
  await ui2('.vanish-addrow input').fill('#p6');
  await ui2('.vanish-addrow input').press('Enter');
  await tab2.waitForTimeout(250);
  check('[tabs] a rule added in another tab hides here at once, with no reload, and this tab\'s open menu lists it', (await x.disp('#p6')) === 'none' && (await x.rowOf('#p6').count()) === 1, await x.disp('#p6'));
  await ui2('.vanish-wrow', { hasText: 'sponsored' }).locator('.vanish-ck').click();
  await tab2.waitForTimeout(250);
  check('[tabs] a word switched off in another tab shows its posts here again, and its row here shows it as off', (await x.disp('#p2')) === 'block' && (await page.evaluate(() => document.querySelectorAll('[data-kv-word]').length)) === 0 && (await x.rowOf('“sponsored”').evaluate((r) => r.classList.contains('off'))));
  await tab2.close();
  await page.bringToFront();
  check('[off] no uncaught errors', t.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, t.pageErrors);
  await t.browser.close();
}

/* ═════ 3. Keys ═════ */
// A tool with the same single keys the modes use, and one "menu key" of its own.
const STANDIN = {
  name: 'standin',
  code: `
    const bump = (k) => { const a = 'data-si-' + k; document.documentElement.setAttribute(a, String(Number(document.documentElement.getAttribute(a) || 0) + 1)); };
    Kit.tool({
      id: 'standin',
      name: 'Stand-in',
      blurb: 'Single keys, for the tests.',
      keys: [
        { id: 's', label: 'Stand-in S', combo: { code: 'KeyS' } },
        { id: 'z', label: 'Stand-in Z', combo: { code: 'KeyZ' } },
        { id: 'p', label: 'Stand-in P', combo: { code: 'KeyP' } },
        { id: 'm', label: 'Stand-in M', combo: { code: 'KeyM' } },
        { id: 'h', label: 'Stand-in H', combo: { code: 'KeyH' } },
        { id: 'ping', label: 'Ping, while the Kit menu is open', combo: { code: 'KeyQ' }, menu: true },
      ],
      options: [{ id: 'note', label: 'A note', type: 'text', default: '' }],
      actions: [{ id: 'ping', label: 'Ping', run: () => bump('ping') }],
      start(ctx) {
        for (const k of ['s', 'z', 'p', 'm', 'h', 'ping']) ctx.onKey(k, () => bump(k));
      },
    });
`,
};

async function keys(check) {
  const t = await launch({ tools: ['vanish'], extra: [STANDIN], route: testRoute({ calls: [], queue: [] }) });
  const { page } = t;
  const x = helpers(t);
  const si = () => page.evaluate(() => ['s', 'z', 'p', 'm', 'h', 'ping'].map((k) => Number(document.documentElement.getAttribute('data-si-' + k) || 0)).join(''));
  const press = async (...codes) => { for (const c of codes) { await page.keyboard.press(c); await t.wait(50); } };
  const forget = () => page.evaluate(() => { window.__pageKeys.length = 0; window.__siteClicks = 0; });
  const inView = () => page.evaluate(() => { const r = window.__kitRoot; const row = r.querySelector('.tool[data-tool="vanish"]').getBoundingClientRect(); const body = r.querySelector('.mb').getBoundingClientRect(); return row.top >= body.top - 1 && row.top < body.top + 40; });
  const peekOn = () => page.evaluate(() => { const r = window.__kitRoot; return Array.from(r.querySelectorAll('.vanish-bar .b.on')).some((b) => /Peek/.test(b.textContent)); });

  await page.goto('http://feed.test/');
  await t.wait(150);
  await press('KeyS', 'KeyZ', 'KeyP', 'KeyM', 'KeyH');
  check('[keys] with no mode on and the menu closed, the single keys S, Z, P, M and H belong to the other tool', (await si()) === '111110' && !(await x.barShown()) && !(await x.menuShown()) && (await x.siteKeys()).length === 0, await si());

  await x.panelKey();
  await t.wait(150);
  check('[keys] the shortcut opens Kit\'s menu with Hide and edit expanded and in view', (await x.sectionShown()) && (await inView()));
  await x.panelKey();
  await t.wait(120);
  check('[keys] pressed again with that part showing, it closes the menu', !(await x.menuShown()));
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(120);
  await t.row('vanish').locator('.tmain').click(); // fold Hide and edit away, leaving Kit's menu open on its other parts
  await t.wait(80);
  const folded = (await x.menuShown()) && !(await x.sectionShown());
  await x.panelKey();
  await t.wait(150);
  check('[keys] with Kit\'s menu open but Hide and edit folded away, the shortcut unfolds it and brings it into view instead of closing the menu', folded && (await x.sectionShown()) && (await inView()));
  check('[keys] the keys that work while the menu is open are shown on the buttons, for any tool (H E F C here, Q on the stand-in\'s)', J(await t.row('vanish').locator('.acts .b kbd').allTextContents()) === J(['H', 'E', 'F', 'C']) && (await t.row('standin').locator('.thead').count()) === 1 && (await (await t.expand('standin')).locator('.acts [data-action="ping"] kbd').textContent()) === 'Q');
  await forget();
  await press('KeyQ');
  const pinged = await si();
  await press('KeyH');
  await t.wait(100);
  check('[keys] with the menu open, a menu key of another tool works (Q), and H is hide mode, not the other tool\'s H', pinged === '111111' && (await si()) === '111111' && (await x.barShown()) && !(await x.menuShown()) && (await x.siteKeys()).length === 0, { pinged, si: await si() });

  /* a mode is on: its keys come first */
  await press('KeyS', 'KeyZ', 'KeyP');
  const peeked = await peekOn();
  await press('KeyP', 'KeyM');
  const menuByM = await x.sectionShown();
  await press('KeyM');
  check('[keys] in hide mode S, Z, P and M belong to the mode (Z answers "Nothing to undo", P peeks and stops, M opens and shuts the menu): the other tool gets none of them, and neither does the page', (await si()) === '111111' && peeked && !(await peekOn()) && menuByM && !(await x.menuShown()) && (await x.barShown()) && (await x.toasts()).includes('Nothing to undo') && (await x.siteKeys()).length === 0, { si: await si(), peeked, menuByM, keys: await x.siteKeys() });
  await press('KeyH', 'KeyE');
  check('[keys] a key the mode does not use (H, E with the menu closed) is not handed to another tool either: it goes on to the page', (await si()) === '111111' && (await x.barShown()) && J(await x.siteKeys()) === J(Array(6).fill('KeyH').concat(Array(6).fill('KeyE'))), await x.siteKeys());
  await press('Escape');
  await forget();
  await press('KeyS', 'KeyZ', 'KeyP', 'KeyM', 'KeyH');
  check('[keys] once the mode has ended the other tool has its keys back, H included (H is hide mode only while the menu is open)', (await si()) === '222221' && !(await x.barShown()) && (await x.siteKeys()).length === 0, await si());
  await press('KeyE', 'KeyF', 'KeyC');
  check('[keys] E, F and C with the menu closed are the page\'s', !(await x.barShown()) && J(Array.from(new Set(await x.siteKeys()))) === J(['KeyE', 'KeyF', 'KeyC']), await x.siteKeys());

  // focus mode, once focused, gives the keyboard back: to the page and to other tools
  await x.menuMode('KeyF');
  await page.keyboard.press('KeyT');
  await x.clickAt('#p6 h3', 0.9, 0.5);
  await t.wait(120);
  await forget();
  await press('KeyS', 'KeyX');
  check('[keys] once focused, focus mode is resting: another tool\'s S works again, and an unused key goes to the page', (await si()) === '322221' && (await x.chip()) === 'Focused. Everything else is hidden until you exit.' && J(Array.from(new Set(await x.siteKeys()))) === J(['KeyX']), { si: await si(), keys: await x.siteKeys() });
  await press('Escape', 'Escape');
  await page.locator('#ta').click();
  await page.keyboard.type('szpmh');
  check('[keys] typed into a field of the page, the same letters are just text', /szpmh$/.test(await page.locator('#ta').inputValue()) && (await si()) === '322221');
  await page.evaluate(() => document.activeElement.blur());

  /* changing the shortcuts */
  await t.expand('vanish');
  const chips = t.row('vanish').locator('.keychip');
  check('[keys] its part of the menu lists the two shortcuts and the four menu keys, each of which can be changed', J(await chips.allTextContents()) === J(['Alt+Shift+H', 'Ctrl+Shift+H', 'H', 'E', 'F', 'C']) && (await t.row('vanish').locator('.tbody > .vanish-panel + .tset').count()) === 1, await chips.allTextContents());
  await chips.nth(0).click();
  await page.keyboard.press('Alt+Shift+KeyY');
  await t.wait(150);
  await t.closeMenu();
  await forget();
  await press('Alt+Shift+KeyH');
  const oldKeys = { menu: await x.menuShown(), heard: await x.siteKeys() };
  await press('Alt+Shift+KeyY');
  await t.wait(120);
  check('[keys] the shortcut can be changed: the old keys go to the page, the new ones open the menu, and the Tampermonkey entry shows them', t.settings().tools.vanish.keys.open.code === 'KeyY' && !oldKeys.menu && oldKeys.heard.includes('KeyH') && (await x.sectionShown()) && (await x.menuNames()).some((n) => /^Hide and edit: .*\(Alt\+Shift\+Y\)$/.test(n)), { oldKeys, names: await x.menuNames() });
  await chips.nth(2).click();
  await page.keyboard.press('KeyS');
  await t.wait(150);
  check('[keys] a menu key can be given a letter another tool uses every day (S): they do not clash, and the button shows the new key', J(t.settings().tools.vanish.keys.hide) === J({ code: 'KeyS', alt: false, shift: false, ctrl: false, meta: false }) && (await x.act('hide').locator('kbd').textContent()) === 'S' && !(await x.toasts()).some((s) => /Already used/.test(s)), await x.toasts());
  await chips.nth(3).click();
  await page.keyboard.press('KeyS');
  await t.wait(150);
  check('[keys] two menu keys cannot be the same: that is refused, with the reason', !t.settings().tools.vanish.keys.edit && (await x.toasts()).includes('Already used by Hide and edit (Hide mode, while the Kit menu is open).'), await x.toasts());
  await press('KeyS');
  await t.wait(100);
  const byNewKey = (await x.barShown()) && (await si()) === '322221';
  await press('Escape', 'KeyS');
  check('[keys] the new menu key starts hide mode while the menu is open; with the menu closed S is the other tool\'s again', byNewKey && !(await x.barShown()) && (await si()) === '422221', await si());

  /* made-up input: nothing happens, and the page gets it */
  delete t.GM['kit:settings']; // the shortcuts as they come
  await page.goto('http://feed.test/');
  await t.wait(150);
  // every made-up way to "click" one element, at its own place on the page
  const fakeClick = (sel) => page.evaluate((s) => {
    const el = document.querySelector(s);
    const r = el.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + 6, clientY: r.top + 6, button: 0, detail: 1 };
    for (const type of ['pointermove', 'mousemove', 'mouseover']) (type === 'pointermove' ? [el, window] : [el, window, document]).forEach((target) => target.dispatchEvent(type === 'pointermove' ? new PointerEvent(type, init) : new MouseEvent(type, init)));
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) el.dispatchEvent(type.indexOf('pointer') === 0 ? new PointerEvent(type, init) : new MouseEvent(type, init));
    el.click();
    return window.__siteClicks;
  }, sel);
  const fakeKeys = (codes, mods) => page.evaluate(([list, m]) => {
    let n = 0;
    for (const code of list) for (const target of [window, document, document.body]) for (const type of ['keydown', 'keyup']) { target.dispatchEvent(new KeyboardEvent(type, Object.assign({ code, key: code.replace(/^Key/, '').toLowerCase(), bubbles: true, cancelable: true, composed: true }, m || {}))); n++; }
    return n;
  }, [codes, mods]);
  const MODE_KEYS = ['KeyZ', 'KeyS', 'KeyP', 'KeyM', 'KeyT', 'Enter', 'Escape', 'ArrowUp'];
  const state = async () => ({ bar: await x.barShown(), menu: await x.menuShown(), chip: await x.chip(), peek: await peekOn(), top: await page.evaluate(() => window.__kitRoot.querySelector('.vanish-dock').classList.contains('top')), rules: x.rules('feed.test').length, toasts: (await x.toasts()).length, focus: await page.evaluate(() => document.querySelectorAll('[data-kv-focus]').length), tools: (await x.visibleTools()).length });

  await x.menuMode('KeyH');
  await x.away();
  await forget();
  const h0 = await state();
  const clicksH = await fakeClick('#p3');
  const sentH = await fakeKeys(MODE_KEYS);
  await t.wait(150);
  const h1 = await state();
  check('[made-up] hide mode: a click a script makes up creates no rule and highlights nothing; made-up keys do nothing; the page gets every one of them', J(h0) === J(h1) && h1.bar && h1.rules === 0 && !/p3/.test(h1.chip) && (await x.disp('#p3')) === 'block' && clicksH === 2 && (await x.siteKeys()).length === (sentH / 6) * 10, { h0, h1, clicksH, heard: (await x.siteKeys()).length, sentH });
  await x.hover('#p1 p', 0.3, 0.5);
  const wide0 = await x.chip();
  await page.evaluate(() => { const el = document.querySelector('#p1 p'); const r = el.getBoundingClientRect(); for (const target of [el, window]) target.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, altKey: true, bubbles: true, cancelable: true, composed: true, clientX: r.left + 6, clientY: r.top + 6 })); });
  await t.wait(200);
  check('[made-up] a made-up Alt+scroll does not grow the selection', (await x.chip()) === wide0 && /p1/.test(wide0), [wide0, await x.chip()]);
  await x.away();

  await x.menuMode('KeyE');
  await x.away();
  await forget();
  const e0 = await state();
  const clicksE = await fakeClick('#title');
  await fakeKeys(MODE_KEYS);
  await t.wait(150);
  const e1 = await state();
  check('[made-up] edit mode: a made-up click selects nothing, made-up keys do nothing, the page gets them', J(e0) === J(e1) && e1.bar && e1.tools === 0 && clicksE === 2 && (await x.siteKeys()).length === 80, { e0, e1, clicksE });

  await x.menuMode('KeyF');
  await x.away();
  await forget();
  const f0 = await state();
  const clicksF = await fakeClick('#p6');
  await fakeKeys(MODE_KEYS);
  await t.wait(150);
  const f1 = await state();
  check('[made-up] focus mode: a made-up click keeps nothing, made-up keys do nothing, the page gets them', J(f0) === J(f1) && f1.bar && f1.focus === 0 && (await x.disp('#p1')) === 'block' && clicksF === 2 && (await x.siteKeys()).length === 80, { f0, f1, clicksF });
  await press('Escape');

  await x.panelKey();
  await t.wait(120);
  await forget();
  await fakeKeys(['KeyH', 'KeyE', 'KeyF', 'KeyC']);
  await fakeKeys(['KeyH', 'KeyK'], { altKey: true, shiftKey: true });
  await fakeKeys(['KeyH'], { ctrlKey: true, shiftKey: true });
  await t.wait(150);
  check('[made-up] with the menu open: made-up H, E, F, C start nothing, and made-up shortcuts neither close the menu nor are kept from the page', (await x.sectionShown()) && !(await x.barShown()) && (await x.siteKeys()).length === 70, (await x.siteKeys()).length);

  /* a box being typed in keeps its text and its cursor when the menu is redrawn */
  const redraw = async () => { await x.runCommand('Clear pop-ups'); await t.wait(150); }; // repaints the tool and Kit's menu
  const active = () => page.evaluate(() => { const a = window.__kitRoot.activeElement; return a ? (a.className || a.tagName) + '|' + a.value + '|' + a.selectionStart : null; });
  await x.wordIn.click();
  await page.keyboard.type('sponsored');
  await press('ArrowLeft', 'ArrowLeft', 'ArrowLeft');
  await redraw();
  const wordKept = await active();
  await page.keyboard.type('X');
  check('[redraw] the word box keeps what was typed, the cursor and its place in the text when the menu is redrawn', wordKept === 'in|sponsored|6' && (await x.wordIn.inputValue()) === 'sponsoXred' && (await x.toasts()).some((s) => /No pop-up found/.test(s)), [wordKept, await x.wordIn.inputValue()]);
  await x.wordIn.fill('');
  await x.addIn.click();
  await page.keyboard.type('#p1,');
  await redraw();
  await page.keyboard.type(' #p2');
  const selKept = await x.addIn.inputValue();
  await page.keyboard.press('Enter');
  await t.wait(150);
  check('[redraw] so does the selector box', selKept === '#p1, #p2' && x.rules('feed.test').some((r) => r.sel === '#p1, #p2'), selKept);
  check('[plural] it says "2 matches" (the old script said "2 matchs")', (await x.toasts()).includes('Added. 2 matches on this page') && /2 matches$/.test(await x.rowOf('#p1, #p2').locator('.vanish-hits').textContent()) && !/matchs/.test((await x.toasts()).join(' ') + (await t.ui('.vanish-panel').textContent())), await x.toasts());
  await x.addIn.fill('#p3');
  await x.addIn.press('Enter');
  await t.wait(150);
  check('[plural] and "1 match" for one', (await x.toasts()).includes('Added. 1 match on this page') && /1 match$/.test(await x.rowOf('#p3').locator('.vanish-hits').textContent()));
  await x.rowOf('#p1, #p2').locator('.ib').first().click(); // the pencil: edit the selector
  await t.wait(80);
  await page.keyboard.type('#p1, #p');
  await redraw();
  const editKept = await active();
  await page.keyboard.type('4');
  const editBox = t.ui('.vanish-row input.in');
  const editValue = (await editBox.count()) ? await editBox.inputValue() : null;
  await page.keyboard.press('Enter');
  await t.wait(150);
  check('[redraw] a rule\'s selector being edited survives a redraw too, although its row is rebuilt: text, cursor and all', editKept === 'in mono|#p1, #p|7' && editValue === '#p1, #p4' && x.rules('feed.test').some((r) => r.sel === '#p1, #p4') && (await x.disp('#p4')) === 'none', [editKept, editValue, x.rules('feed.test').map((r) => r.sel), await x.disp('#p4'), await x.toasts()]);
  const note = (await t.expand('standin')).locator('input[title="A note"]');
  await note.click();
  await page.keyboard.type('hel');
  await redraw();
  await page.keyboard.type('lo');
  const noteKept = await note.inputValue();
  const unsaved = !((t.settings().tools.standin || {}).opts || {}).note;
  await page.keyboard.press('Enter');
  await t.wait(150);
  check('[redraw] and an option box of any tool keeps text that was typed but not yet saved', noteKept === 'hello' && unsaved && t.settings().tools.standin.opts.note === 'hello', [noteKept, unsaved, t.settings().tools.standin]);
  check('[keys] no uncaught errors', t.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, t.pageErrors);
  await t.browser.close();
}

/* ═════ 4. The Claude chat, with the real tool ═════ */
async function chat(check) {
  const api = { calls: [], queue: [] };
  const t = await launch({ tools: ['vanish'], route: testRoute(api), GM: { 'kit:ai': J({ key: KEY }) } });
  const { page } = t;
  const x = helpers(t);
  const input = t.ui('.asst-win .asst-in');
  const last = (cls) => t.ui('.asst-list .asst-card' + (cls || '')).last();
  const rejects = () => t.ui('.asst-list .asst-msg.reject').allTextContents();
  const idle = async () => { await page.waitForFunction(() => { const r = window.__kitRoot; return !!r && !r.querySelector('.asst-msg.dim'); }); await t.wait(60); };
  const send = async (words, answer) => { api.queue.push(reply(answer)); await input.fill(words); await input.press('Enter'); await t.wait(60); await idle(); };
  const site = () => (t.data('vanish') || { sites: {} }).sites['shop.test'] || { rules: [], words: [] };

  await page.goto('http://shop.test/');
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(200);
  await send('hide the sale banner', 'That only needs a rule.\n<kit-hide><selector>#ad-banner</selector><summary>Hides the sale banner.</summary></kit-hide>');
  const manual = api.calls[0].body.system;
  const help = (/TOOL vanish "Hide and edit"[\s\S]*?How to use it: (.*)/.exec(manual) || [])[1] || '';
  check('[chat] the manual sent to Claude names the tool, with its shortcuts and the keys that work while the menu is open', manual.includes('TOOL vanish "Hide and edit"') && ['Shortcut. Open the Hide and edit menu (open): Alt+Shift+H', 'Shortcut. Open the Hide and edit menu (second shortcut) (open2): Ctrl+Shift+H', 'Shortcut. Hide mode, while the Kit menu is open (hide): H', 'Shortcut. Edit mode, while the Kit menu is open (edit): E', 'Shortcut. Focus mode, while the Kit menu is open (focus): F', 'Shortcut. Clear pop-ups, while the Kit menu is open (popups): C'].every((s) => manual.includes(s)), manual.split('\n').filter((l) => /Shortcut\./.test(l)));
  check('[chat] and its actions: the four modes, peek and undo', ['Action. Hide mode (hide)', 'Action. Edit mode (edit)', 'Action. Focus mode (focus)', 'Action. Clear pop-ups (popups)', 'Action. Peek at what is hidden (peek)', 'Action. Undo the last change (undo)'].every((s) => manual.includes(s)), manual.split('\n').filter((l) => /Action\./.test(l)));
  check('[chat] and its help: how to open it, the modes and their keys, hide by word, peek, export and import; about 1,200 characters, with none of the changeable shortcuts written into it', help.length > 900 && help.length <= 1550 && ['Hide mode:', 'Edit mode:', 'Focus mode:', 'Clear pop-ups', 'Hide by word:', 'remove just the word', 'peeks at what is hidden', 'Export and Import', 'Open it with its shortcut', 'S switches', 'Z undoes', 'M opens the menu', 'T moves the bar'].every((s) => help.includes(s)) && !/Alt\+|Ctrl\+|Shift\+H|Option/.test(help), { length: help.length });
  check('[chat] with the tool running, Claude is told it can propose hide rules and word rules', manual.includes('Hide something here: <kit-hide>') && manual.includes('<kit-word><word>'));

  check('[chat] a hide card shows the selector and what it matches, checked by the real tool', (await last('.hide').locator('.asst-ctitle').textContent()) === 'Hide rule' && (await last('.hide').locator('.asst-sel').textContent()) === '#ad-banner' && /1 match on this page\./.test(await last('.hide').textContent()) && site().rules.length === 0);
  await last('.hide').locator('button', { hasText: 'Add to this site' }).click();
  await t.wait(150);
  const r0 = site().rules[0] || {};
  check('[chat] its button makes an ordinary rule: saved in the tool\'s own data like any other, and hiding at once', site().rules.length === 1 && r0.sel === '#ad-banner' && r0.mode === 'hide' && r0.on === true && /^[a-z0-9]{8}$/.test(r0.id) && (await x.disp('#ad-banner')) === 'none' && /Added\./.test(await last('.hide').textContent()), r0);
  await send('and sponsored things', '<kit-word><word>  sponsored </word><summary>Hides sponsored posts.</summary></kit-word>');
  await last('.hide').locator('button', { hasText: 'Add to this site' }).click();
  await t.wait(150);
  const w0 = site().words[0] || {};
  check('[chat] a word card makes an ordinary word rule, tidied by the real tool, hiding its post at once', site().words.length === 1 && w0.text === 'sponsored' && w0.on === true && (await x.disp('li.card.sponsored')) === 'none' && (await page.evaluate(() => document.querySelectorAll('[data-kv-word]').length)) === 1, w0);
  await send('hide everything', '<kit-hide><selector>body</selector><summary>All of it.</summary></kit-hide>');
  const whole = await last('.hide').textContent();
  await send('broken', '<kit-hide><selector>div[[[</selector><summary>Broken.</summary></kit-hide>');
  const broken = await last('.hide').textContent();
  await send('too short', '<kit-word><word>x</word><summary>One letter.</summary></kit-word>');
  check('[chat] the real tool\'s own checks refuse a rule for the whole page, a broken selector and a one-letter word', /would hide the entire page/.test(whole) && /selector is not valid/.test(broken) && /That word cannot be used/.test(await last('.hide').textContent()) && site().rules.length === 1 && site().words.length === 1);

  await send('start hide mode', 'Here you go.\n<kit-run tool="vanish" action="hide"/>');
  check('[chat] an action card reads well', (await last('.change').locator('.asst-what').textContent()) === 'Run Hide and edit: Hide mode' && !(await x.barShown()));
  await last('.change').locator('button', { hasText: 'Do it' }).click();
  await t.wait(200);
  const lifted = await page.evaluate(() => { const r = window.__kitRoot; const w = r.querySelector('.asst-win').getBoundingClientRect(); const b = r.querySelector('.vanish-bar').getBoundingClientRect(); return { chatBottom: Math.round(w.bottom), barTop: Math.round(b.top), chatTop: Math.round(w.top) }; });
  check('[chat] pressing its button starts hide mode; the chat stays open and sits above the bar instead of under it', (await x.barShown()) && (await x.modeTag()) === 'Hide' && (await t.ui('.asst-win').isVisible()) && lifted.chatBottom <= lifted.barTop && lifted.chatTop >= 0, lifted);
  await t.shot('vanish-chat-mode.png');
  await t.ui('.vanish-bar .b', { hasText: 'Done' }).click();
  await t.wait(120);
  await send('undo that', '<kit-run tool="vanish" action="undo"/>');
  await last('.change').locator('button', { hasText: 'Do it' }).click();
  await t.wait(150);
  check('[chat] "Undo the last change" from a card takes back the word rule', (await last('.change').locator('.asst-what').textContent()) === 'Run Hide and edit: Undo the last change' && site().words.length === 0 && (await x.disp('li.card.sponsored')) !== 'none' && site().rules.length === 1);
  await send('show me what is hidden', '<kit-run tool="vanish" action="peek"/>');
  await last('.change').locator('button', { hasText: 'Do it' }).click();
  await t.wait(200);
  check('[chat] "Peek at what is hidden" from a card shows the hidden banner again and opens the menu, where peeking can be stopped', (await x.disp('#ad-banner')) === 'block' && (await x.sectionShown()) && (await x.actOn('peek')) && (await x.actText('peek')) === 'Stop peeking');
  const beside = await page.evaluate(() => { const r = window.__kitRoot; const w = r.querySelector('.asst-win').getBoundingClientRect(); const m = r.querySelector('.menu').getBoundingClientRect(); return { chatRight: Math.round(w.right), menuLeft: Math.round(m.left), chatLeft: Math.round(w.left) }; });
  check('[chat] the menu and the chat sit side by side', beside.chatRight <= beside.menuLeft && beside.chatLeft >= 0, beside);
  await page.mouse.move(300, 300);
  await t.shot('vanish-menu-chat.png');
  await x.act('peek').click();
  await t.wait(120);

  // with the tool switched off here, the chat says so instead of offering rules it cannot add
  await x.siteSwitch().click();
  await t.wait(150);
  await send('hide the cookie bar', '<kit-hide><selector>#cookie-bar</selector><summary>The cookie bar.</summary></kit-hide>');
  check('[chat] with the tool switched off for the site, a hide rule is turned down in words, and Claude is told hiding rules are not there', /hiding rules are not available here/.test((await rejects()).pop() || '') && api.calls[api.calls.length - 1].body.system.includes('Hiding rules are not available here') && (await x.disp('#ad-banner')) === 'block', await rejects());
  check('[chat] no uncaught errors', t.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, t.pageErrors);
  await t.browser.close();
}

/* ═════ 5. Kit in a real separate world: driven by coordinates and the keyboard ═════ */
async function apart(check) {
  const seed = { v: 1, sites: { 'spy.test': { rules: [{ id: 'a1', sel: '#promo', mode: 'hide', on: true }], words: [{ id: 'aw1', text: 'sponsored', on: true }, { id: 'aw2', text: 'tracking', on: true, act: 'text' }] } } };
  const t = await launch({ tools: ['vanish'], world: 'isolated', route: testRoute({ calls: [], queue: [] }), GM: { 'kit:data:vanish': J(seed) } });
  const { page } = t;
  const k = t.kit;
  const ev = (fn, arg) => page.evaluate(fn, arg); // plays the page: it cannot see into Kit's world
  const disp = (sel) => ev((s) => getComputedStyle(document.querySelector(s)).display, sel);
  const text = (sel) => ev((s) => document.querySelector(s).textContent.replace(/\s+/g, ' ').trim(), sel);
  const site = () => (t.data('vanish') || { sites: {} }).sites['spy.test'] || { rules: [], words: [] };
  const heard = () => ev(() => window.__heard.filter((h) => !/^key(down|up|press):(Alt|Shift|Control|Meta)/.test(h)));
  const hover = async (sel, dx = 0.5, dy = 0.5) => { const b = await page.locator(sel).boundingBox(); await page.mouse.move(b.x + b.width * dx, b.y + b.height * dy, { steps: 3 }); await t.wait(80); return { x: b.x + b.width * dx, y: b.y + b.height * dy }; };
  const kitErrors = () => t.events.filter((e) => e.type === 'error');

  await page.goto('http://spy.test/');
  await t.wait(200);
  check('[apart] the page cannot see Kit: no GM functions, no way into the interface', await ev(() => typeof GM_getValue === 'undefined' && typeof Kit === 'undefined' && (!document.querySelector('kit-ui') || document.querySelector('kit-ui').shadowRoot === null)));
  check('[apart] a saved rule hides before the page first draws', (await ev(() => window.__early)) === 'none' && (await disp('#promo')) === 'none');
  check('[apart] a word rule hides its card, and "just the word" takes the word out of the sentence', (await disp('#c1')) === 'none' && (await disp('#c2')) === 'block' && (await text('#line')) === 'We like here.', await text('#line'));

  await page.keyboard.press('Alt+Shift+KeyH');
  await t.wait(200);
  check('[apart] the shortcut opens Kit\'s menu at Hide and edit, with its rule and its two words listed', (await k.visible('.menu')) && (await k.count('.vanish-panel')) === 1 && (await k.count('.vanish-list .vanish-row:not(.vanish-wrow)')) === 1 && (await k.count('.vanish-wrow')) === 2);
  await k.click('.tool[data-tool="vanish"] .acts [data-action="peek"]');
  await t.wait(200);
  const tinted = await ev(() => !!(window.CSS && CSS.highlights && CSS.highlights.has('kv-peek') && CSS.highlights.get('kv-peek').size >= 1));
  check('[apart] peek shows everything again and draws its green highlights, without an error', (await disp('#promo')) === 'block' && (await disp('#c1')) === 'block' && (await text('#line')) === 'We like tracking here.' && tinted && kitErrors().length === 0 && t.pageErrors.length === 0, { tinted, errors: kitErrors() });
  await k.click('.tool[data-tool="vanish"] .acts [data-action="peek"]');
  await t.wait(200);
  check('[apart] ending peek hides it all again', (await disp('#promo')) === 'none' && (await text('#line')) === 'We like here.' && (await ev(() => !CSS.highlights.has('kv-peek'))));

  /* nothing typed into the word box reaches the page */
  await ev(() => { window.__heard = []; });
  await k.click('.vanish-wordrow input');
  await page.keyboard.type('plain');
  await page.keyboard.insertText(' ca');
  const cdp = await t.cdp();
  await cdp.send('Input.imeSetComposition', { text: 'rd', selectionStart: 2, selectionEnd: 2 }); // an input method, part way through
  await t.wait(60);
  await page.keyboard.press('Enter'); // this Enter belongs to the input method: it must not add the half-made word
  await t.wait(120);
  const midWay = site().words.length === 2 && (await k.value('.vanish-wordrow input')) === 'plain card';
  await cdp.send('Input.insertText', { text: 'rd' }); // the input method hands over the finished text
  await t.wait(80);
  const typed = await k.value('.vanish-wordrow input');
  await page.keyboard.press('Enter');
  await t.wait(200);
  check('[apart] typing in the word box types (keys, inserted text, and text put together with an input method); Enter adds the word, but not the Enter that only accepts the input method\'s text', midWay && typed === 'plain card' && site().words.some((w) => w.text === 'plain card') && (await disp('#c2')) === 'none', { midWay, typed, words: site().words.map((w) => w.text) });
  await t.setClipboard('#other');
  await k.click('.vanish-addrow input');
  await page.keyboard.press('Control+V');
  await t.wait(80);
  const pasted = await k.value('.vanish-addrow input');
  await page.keyboard.press('Escape');
  await t.wait(80);
  check('[apart] none of it reached the page: no key, no typing, no paste, no change, and nothing of the text put together (its last event, which carries the text, is one Chrome marks as not real)', pasted === '#other' && (await heard()).length === 0, await heard());

  /* hide mode with the real mouse and keys */
  await ev(() => { window.__heard = []; window.__clicks = 0; });
  await page.keyboard.press('KeyH');
  await t.wait(150);
  const at = await hover('#other', 0.2, 0.5);
  const chip = await k.text('.vanish-chip');
  await page.mouse.click(at.x, at.y);
  await t.wait(150);
  check('[apart] hide mode: H in the menu starts it, the bar names what the mouse is on, and a real click makes a rule and hides it', chip === '#other' && site().rules.some((r) => r.sel === '#other' && r.fp && r.alt) && (await disp('#other')) === 'none' && !(await k.visible('.menu')), { chip, rules: site().rules.map((r) => r.sel) });
  await page.keyboard.press('KeyZ');
  await t.wait(120);
  const undone = (await disp('#other')) === 'block';
  await page.keyboard.press('Escape');
  await t.wait(100);
  check('[apart] Z undoes it, Esc ends the mode, and the page got neither the click nor a key', undone && !(await k.visible('.vanish-bar')) && (await ev(() => window.__clicks)) === 0 && (await heard()).length === 0, { clicks: await ev(() => window.__clicks), heard: await heard() });

  /* an edit-mode style change applies and survives a reload */
  await page.keyboard.press('Alt+Shift+KeyH');
  await t.wait(150);
  await page.keyboard.press('KeyE');
  await t.wait(150);
  const head = await hover('#head', 0.1, 0.5);
  await page.mouse.click(head.x, head.y);
  await t.wait(120);
  await k.click('.vanish-tools .b', { text: 'Bigger' });
  await k.click('.vanish-tools .b', { text: 'Bigger' });
  await t.wait(120);
  const zoomed = await ev(() => getComputedStyle(document.getElementById('head')).zoom);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.reload();
  await t.wait(200);
  check('[apart] edit mode: a click selects, "Bigger" twice restyles, and the change is still there after a reload', zoomed === '1.2' && (await ev(() => getComputedStyle(document.getElementById('head')).zoom)) === '1.2' && site().rules.some((r) => r.mode === 'style' && r.sel === '#head' && r.style.zoom === 1.2), zoomed);

  /* the strict security headers page */
  await page.goto('http://spy.test/strict');
  await t.wait(200);
  const strict = await ev(() => { try { document.createElement('script').textContent = '1'; return false; } catch (_) { return true; } });
  check('[apart] on a page with strict security headers the saved rules, the restyle and the words still apply, before the first draw', strict && (await ev(() => window.__early)) === 'none' && (await disp('#c1')) === 'none' && (await text('#line')) === 'We like here.' && (await ev(() => getComputedStyle(document.getElementById('head')).zoom)) === '1.2' && (await ev(() => !document.querySelector('style[data-kit]'))));
  await page.keyboard.press('Alt+Shift+KeyH');
  await t.wait(150);
  await page.keyboard.press('KeyH');
  await t.wait(150);
  const o2 = await hover('#other', 0.2, 0.5);
  const styled = await k.root((root) => { const b = root.querySelector('.vanish-bar'); const cs = getComputedStyle(b); return cs.borderRadius + '|' + cs.display; });
  await page.mouse.click(o2.x, o2.y);
  await t.wait(150);
  await page.keyboard.press('Escape');
  check('[apart] and hide mode works there: the bar is styled, a click hides', styled === '16px|flex' && (await disp('#other')) === 'none' && site().rules.some((r) => r.sel === '#other'), [styled, site().rules.map((r) => r.sel)]);
  check('[apart] no uncaught errors, in the page\'s world or in Kit\'s', t.pageErrors.length === 0 && kitErrors().length === 0, { page: t.pageErrors, kit: kitErrors() });
  await t.browser.close();
}

/* ═════ 6. Pictures of the tool at work, each looked at by a person: test/shots/vanish-*.png ═════ */
async function pictures(check) {
  const seed = { v: 1, sites: { 'shop.test': { rules: [{ id: 'k1', sel: '#cookie-bar', mode: 'hide', on: true }], words: [{ id: 'kw1', text: 'sponsored', on: true }, { id: 'kw2', text: 'dry', on: true, act: 'text' }, { id: 'kw3', text: 'headlamp', on: false }] } } };
  const t = await launch({ tools: ['vanish'], route: testRoute({ calls: [], queue: [] }), GM: { 'kit:data:vanish': J(seed) } });
  const { page } = t;
  const x = helpers(t);
  await page.goto('http://shop.test/');
  await t.wait(150);
  await x.panelKey();
  await t.wait(150);
  await page.mouse.move(300, 420);
  await t.wait(120);
  check('[pictures] hide by word: the menu lists three words (one hides its card, one is taken out of the text, one is switched off)', (await t.ui('.vanish-wrow').count()) === 3 && (await t.ui('.vanish-wrow.off').count()) === 1 && (await x.disp('li.card.sponsored')) === 'none' && (await page.evaluate(() => document.querySelector('ul.feed li.card:nth-of-type(3) p').textContent)) === 'Keeps kit.' && (await x.disp('ul.feed li.card:nth-of-type(4)')) !== 'none', await page.evaluate(() => document.querySelector('ul.feed li.card:nth-of-type(3) p').textContent));
  await t.shot('vanish-words.png');
  await page.keyboard.press('KeyH');
  await t.wait(120);
  await x.hover('ul.feed li.card:nth-of-type(1)', 0.5, 0.5);
  await t.wait(120);
  check('[pictures] hide mode: the bar is up, and what the mouse is on is outlined and named', (await x.barShown()) && (await x.modeTag()) === 'Hide' && !!(await x.mainBox()) && /card/.test(await x.chip()), await x.chip());
  await t.shot('vanish-hide-mode.png');
  await x.menuMode('KeyE');
  await x.clickAt('header strong', 0.5, 0.5);
  await x.tool('Bigger').click();
  await t.wait(120);
  await x.hover('header strong', 0.5, 0.5); // back on what is selected, so the picture shows one thing
  await t.wait(120);
  check('[pictures] edit mode: something is selected, the tools are in the bar, and "Bigger" has made it bigger', (await x.modeTag()) === 'Edit' && (await x.visibleTools()).length >= 8 && (await x.css('header strong', 'zoom')) === '1.1', [await x.visibleTools(), await x.css('header strong', 'zoom')]);
  await t.shot('vanish-edit-mode.png');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  check('[pictures] no uncaught errors', t.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, t.pageErrors);
  await t.browser.close();
}

// 7. Filters from other sites (1.32.0): copy ticked ones, all of them, or one dragged onto this site's list.
const COPY_DATA = {
  v: 1,
  sites: {
    'feed.test': {
      rules: [
        { id: 'c1', sel: '#cookie-bar', mode: 'hide', on: true, fp: { tag: 'div', txt: 'We use cookies. Accept', w: 300, h: 30, path: '/' }, alt: ['div#cookie-bar'] },
        { id: 'c2', sel: '#gone-here', mode: 'blur', on: true },
        { id: 'c3', sel: '#ad-banner', mode: 'hide', on: true },
      ],
      words: [
        { id: 'cw1', text: 'sale', on: true, act: 'text' },
        { id: 'cw2', text: 'Careers', on: true },
      ],
    },
    'shop.test': { rules: [{ id: 'h1', sel: '#ad-banner', mode: 'hide', on: true }], words: [] },
  },
};

async function copying(check) {
  const t = await launch({ tools: ['vanish'], route: testRoute({ calls: [], queue: [] }), GM: { 'kit:data:vanish': J(COPY_DATA) } });
  const { page } = t;
  const x = helpers(t);
  await page.goto('http://shop.test/');
  await x.panelKey();
  await t.wait(150);
  await t.ui('.vanish-others summary').click();
  await t.ui('.vanish-oh', { hasText: 'feed.test' }).click();
  await t.wait(100);
  const row = (text) => t.ui('.vanish-crow', { hasText: text });
  const rows = await t.kit.texts('.vanish-crow');
  check(
    '[copy] the other site opens to its five filters, each described plainly, and the one already here is marked',
    (await t.ui('.vanish-others summary').textContent()) === 'Filters from other sites (1)' && rows.length === 5 && /Clicked: “We use cookies\. Accept”/.test(rows[0]) && /^Removes word“sale”Takes just this word out/.test(rows[4]) && /^Hidden thingThe part called “ad banner”.*already here/.test(rows[2]) && (await row('#ad-banner').locator('input').isDisabled()),
    rows
  );

  // tick two, copy them; then change the copy here and the original stays as it was
  await row('We use cookies').locator('input').check();
  await row('sale').locator('input').check();
  await t.ui('.vanish-ocopy .b', { hasText: 'Copy ticked' }).click();
  await t.wait(150);
  const here = () => x.store().sites['shop.test'];
  const feed = () => x.store().sites['feed.test'];
  const cookieRule = here().rules.find((r) => r.sel === '#cookie-bar');
  check('[copy] "Copy ticked" copies just those two, as new filters of this site, and the cookie bar is hidden', !!cookieRule && cookieRule.id !== 'c1' && !cookieRule.fp && here().words.length === 1 && here().words[0].act === 'text' && (await x.disp('#cookie-bar')) === 'none', here());
  await x.rowOf('#cookie-bar').locator('button[title="Delete this rule"]').click();
  await t.wait(120);
  check('[copy] deleting the copy here leaves the original on the other site alone', !here().rules.some((r) => r.sel === '#cookie-bar') && J(feed()) === J(COPY_DATA.sites['feed.test']), feed());

  // drag one filter onto this site's list
  const src = row('Careers');
  await src.scrollIntoViewIfNeeded();
  const a = await src.boundingBox();
  const b = await t.ui('.vanish-here').boundingBox();
  const to = { x: b.x + b.width / 2, y: Math.max(b.y + 10, Math.min(b.y + b.height / 2, 780)) };
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 - 20, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  const lit = await t.kit.count('.vanish-here.vanish-drop.over');
  await page.mouse.up();
  await t.wait(150);
  check('[copy] dragging a word onto this site\'s list copies it (the list lights up while it is held over it)', lit === 1 && here().words.some((w) => w.text === 'Careers') && (await t.kit.count('.vanish-here.vanish-drop')) === 0, [lit, here().words]);

  // copy all: what is already here is skipped; a copied hide that finds nothing here is named, and can go again
  await t.ui('.vanish-ocopy .b', { hasText: 'Copy all' }).click();
  await t.wait(150);
  const said = (await x.toasts()).pop() || '';
  check('[copy] "Copy all" adds the rest, skips the three already here, and warns that one copied hide matches nothing', /Copied 2 filters from feed\.test\. Skipped 3 already here\. One copied hide matches nothing on this page\./.test(said) && here().rules.length === 3, [said, here().rules]);
  await x.toastBtn('Remove it').click();
  await t.wait(150);
  check('[copy] its "Remove it" button takes that copy away again, and the original stays', !here().rules.some((r) => r.sel === '#gone-here') && here().rules.length === 2 && J(feed()) === J(COPY_DATA.sites['feed.test']) && t.pageErrors.length === 0, [here(), t.pageErrors]);
  await t.shot('vanish-copy.png');
  await t.browser.close();
}

// 8. Linked sets (1.37.0): the redesigned list, "Apply all to this site", a set that stays in step, exceptions.
const DAY = 864e5;
const LINK_DATA = {
  v: 1,
  sites: {
    'feed.test': {
      rules: [
        { id: 'k1', sel: '#cookie-bar', mode: 'hide', on: true, at: Date.UTC(2026, 9, 2), fp: { tag: 'div', txt: 'We use cookies. Accept', w: 300, h: 30, path: '/' }, alt: ['div#cookie-bar'] },
        { id: 'k2', sel: '.side-promo', mode: 'blur', on: false, at: Date.UTC(2026, 9, 3) },
      ],
      words: [
        { id: 'kw1', text: 'Careers', on: true, at: Date.UTC(2026, 9, 4) },
        { id: 'kw2', text: 'SPRING', on: true, act: 'text', at: Date.UTC(2026, 9, 5) },
      ],
    },
    'news.test': { rules: [{ id: 'n1', sel: 'aside.newsletter-box', mode: 'hide', on: true, at: Date.UTC(2026, 10, 20) }], words: [] },
    'shop.test': { rules: [{ id: 's1', sel: '#more', mode: 'hide', on: true }], words: [] },
  },
};

async function linking(check) {
  const t = await launch({ tools: ['vanish'], route: testRoute({ calls: [], queue: [] }), GM: { 'kit:data:vanish': J(LINK_DATA) } });
  const { page } = t;
  const x = helpers(t);
  await page.goto('http://shop.test/');
  await x.panelKey();
  await t.wait(150);
  await t.ui('.vanish-others summary').click();
  const site = (host) => t.ui('.vanish-osite[data-site="' + host + '"]');
  const head = (host) => t.kit.texts('.vanish-osite[data-site="' + host + '"] .vanish-cnt');
  await site('feed.test').locator('.vanish-oh').click();
  await t.wait(100);
  const rows = await t.kit.texts('.vanish-osite[data-site="feed.test"] .vanish-crow');
  check(
    '[link] each site has a header with its letter, name and counts by kind; each filter its kind, plain words, on or off there, and the date',
    J(await head('feed.test')) === J(['2 hidden things', '1 word hides posts', '1 word removed']) && (await t.kit.text('.vanish-osite[data-site="feed.test"] .vanish-ico')) === 'F' && rows.length === 4 && /^Hidden thingThe part marked “side promo”|^Hidden thingParts marked “side promo”/.test(rows[1]) && /Off at feed\.test/.test(rows[1]) && /Added Oct 3, 2026/.test(rows[1]) && /^Hides posts“Careers”/.test(rows[2]),
    [await head('feed.test'), rows]
  );

  // search across every site, a kind filter, newest first, and the open sites remembered
  await t.ui('.vanish-otools input').fill('newsletter');
  await t.wait(80);
  const found = await t.kit.texts('.vanish-osite');
  await t.ui('.vanish-otools input').fill('');
  await t.choose(t.ui('.vanish-obar select').first(), 'w');
  await t.wait(80);
  const words = await t.kit.count('.vanish-osite');
  await t.choose(t.ui('.vanish-obar select').first(), 'all');
  await t.choose(t.ui('.vanish-obar select').nth(1), 'date');
  await t.wait(80);
  const order = await page.evaluate(() => Array.from(window.__kitRoot.querySelectorAll('.vanish-osite')).map((e) => e.dataset.site));
  check(
    '[link] search finds a filter on any site and opens it; Words shows only sites with words; Newest first puts the newest site first; the open site is remembered',
    found.length === 1 && /news\.test/.test(found[0]) && /Parts marked “newsletter box”|Side panels marked “newsletter box”/.test(found[0]) && words === 1 && J(order) === J(['news.test', 'feed.test']) && J(x.store().view.open) === J(['feed.test']) && x.store().view.sort === 'date',
    [found, words, order, x.store().view]
  );

  // Apply all: one linked set, read from feed.test, which stays as it was
  await site('feed.test').locator('.vanish-apply').click();
  await t.wait(200);
  const here = () => x.store().sites['shop.test'];
  const tagged = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-kv-word]')).map((e) => e.textContent.trim()));
  const stat = () => t.kit.text('.vanish-lset[data-link="feed.test"] .vanish-lstat');
  check(
    '[link] "Apply all to this site" links the set: its filters work here, nothing is copied, feed.test is untouched, and the set shows "3 of 4 applied"',
    J(here().links.map((l) => [l.from, l.on, l.skip.length])) === J([['feed.test', true, 0]]) && here().rules.length === 1 && !here().words.length && (await x.disp('#cookie-bar')) === 'none' && (await tagged()).some((s) => s.includes('Careers')) && (await stat()) === '3 of 4 applied · 1 off at feed.test' && J(x.store().sites['feed.test']) === J(LINK_DATA.sites['feed.test']) && (await t.kit.text('.vanish-osite[data-site="feed.test"] .vanish-applied')) === 'Linked here',
    [here(), await stat()]
  );

  // a word added on feed.test later (in another tab) applies here too
  const other = await t.context.newPage();
  await other.goto('http://feed.test/');
  await other.keyboard.press('Alt+Shift+KeyH');
  await other.waitForTimeout(150);
  await other.locator('kit=.vanish-wordrow input').fill('Headlamp');
  await other.keyboard.press('Enter');
  await other.waitForTimeout(300);
  await other.close();
  await page.bringToFront();
  await t.wait(200);
  check('[link] a word added on feed.test later applies here too, without touching this site\'s own list', (await tagged()).some((s) => s.startsWith('Headlamp')) && !here().words.length && (await stat()).startsWith('4 of 5 applied'), [await tagged(), await stat()]);

  // exceptions: leave the cookie bar out here only, then include all again; then switch the whole set off
  await t.ui('.vanish-lset[data-link="feed.test"] .vanish-oh').click();
  await t.wait(100);
  await t.ui('.vanish-lrow', { hasText: 'We use cookies' }).locator('input').uncheck();
  await t.wait(150);
  const left = [await x.disp('#cookie-bar'), await stat(), here().links[0].skip];
  await t.ui('.vanish-lacts .b', { hasText: 'Include all' }).click();
  await t.wait(150);
  const back = await x.disp('#cookie-bar');
  await t.ui('.vanish-lset[data-link="feed.test"] .sw').click();
  await t.wait(150);
  const off = [await x.disp('#cookie-bar'), (await tagged()).length, await stat()];
  check(
    '[link] a tick leaves one filter out here only ("3 of 5 applied"), Include all brings it back, and the switch turns the whole set off here',
    left[0] !== 'none' && /^3 of 5 applied/.test(left[1]) && J(left[2]) === J(['r:k1']) && back === 'none' && off[0] !== 'none' && off[1] === 0 && /^Switched off here/.test(off[2]) && J(x.store().sites['feed.test'].rules) === J(LINK_DATA.sites['feed.test'].rules),
    [left, back, off]
  );
  await t.ui('.vanish-lset[data-link="feed.test"] .sw').click();
  await t.ui('.vanish-lrow', { hasText: 'SPRING' }).locator('input').uncheck();
  await t.wait(150);
  await t.shot('vanish-link.png');

  // export carries the set and its exception; unlink keeping copies; import into an empty browser brings the set back
  const [dl] = await Promise.all([page.waitForEvent('download'), t.ui('.vanish-pf .b').first().click()]);
  const file = path.join(t.shots, 'vanish-link-export.json');
  await dl.saveAs(file);
  const E = JSON.parse(fs.readFileSync(file, 'utf8'));
  await t.ui('.vanish-lacts .b', { hasText: 'Unlink' }).click();
  await t.ui('.vanish-lask .b', { hasText: 'Keep as copies' }).click();
  await t.wait(150);
  const kept = here();
  check(
    '[link] Export carries the linked set with what is left out; Unlink can keep its filters as this site\'s own copies (the left-out one is not kept)',
    J(E.sites['shop.test'].links) === J([{ from: 'feed.test', on: true, skip: ['w:kw2'] }]) && !kept.links && kept.rules.some((r) => r.sel === '#cookie-bar' && r.on) && kept.rules.some((r) => r.sel === '.side-promo' && r.on === false) && J(kept.words.map((w) => w.text).sort()) === J(['Careers', 'Headlamp']) && (await t.kit.count('.vanish-lset')) === 0,
    [E.sites['shop.test'], kept]
  );
  await t.browser.close();

  const t2 = await launch({ tools: ['vanish'], route: testRoute({ calls: [], queue: [] }) });
  await t2.page.goto('http://shop.test/');
  await t2.page.keyboard.press('Alt+Shift+KeyH');
  await t2.wait(150);
  await t2.ui('.vanish-file').setInputFiles(file);
  await t2.wait(300);
  const s2 = (t2.data('vanish') || { sites: {} }).sites;
  const kw2 = (s2['feed.test'].words || []).find((w) => w.text === 'SPRING');
  check(
    '[link] Import brings the linked set back, its exception still pointing at the same word, and the set works here',
    !!kw2 && J(s2['shop.test'].links.map((l) => [l.from, l.on, l.skip])) === J([['feed.test', true, ['w:' + kw2.id]]]) && (await t2.page.evaluate(() => getComputedStyle(document.querySelector('#cookie-bar')).display)) === 'none' && t2.pageErrors.length === 0,
    [s2['shop.test'], kw2]
  );
  await t2.browser.close();
}

(async () => {
  const results = { pass: 0, fail: 0 };
  const check = (name, ok, detail) => {
    results[ok ? 'pass' : 'fail']++;
    console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (!ok && detail !== undefined ? '   -> ' + JSON.stringify(detail) : ''));
  };
  // Every part runs unless one is named:  node test/vanish-kit.test.js keys   (move, switches, keys, chat, apart, pictures, copy)
  const only = process.argv[2];
  if (!only || only === 'move') {
    const fileA = await moving(check);
    if (fileA) await imported(check, fileA);
  }
  for (const [name, part] of [['switches', switches], ['keys', keys], ['chat', chat], ['apart', apart], ['pictures', pictures], ['copy', copying], ['link', linking]]) if (!only || only === name) await part(check);
  console.log('\n' + results.pass + ' / ' + (results.pass + results.fail) + ' checks passed');
  process.exit(results.fail ? 1 : 0);
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
