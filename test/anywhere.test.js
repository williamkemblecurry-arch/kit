// "Open it anywhere": Kit's shortcuts pressed where the top window cannot hear them, and the Mac's Control twins.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/anywhere.test.js
//
//   1. Frames that Kit runs in (same site, and another site): the frame's Kit hands the shortcut up to the top window
//      through Tampermonkey's saved values. Made-up keys, messages and DOM events open nothing; another tab ignores it.
//   2. Blank frames the page fills in itself (rich text editors): Tampermonkey runs nothing there, so the Kit of the
//      window that holds the frame listens inside. Keys are sent the way a Mac sends them, carrying a symbol as text.
//   3. On a Mac every shortcut still written Alt+Shift+key also answers to Control+Shift+key; not on Windows.
const { launch } = require('./harness');

const J = JSON.stringify;
const EARS = "window.__keys = []; for (const t of ['keydown', 'keyup', 'keypress']) window.addEventListener(t, (e) => window.__keys.push(t + ':' + e.code), true);";
// The ears of a frame that the page writes itself, put where text editors put theirs: on the frame's document.
const EARS_DOC = "window.__keys = []; for (const t of ['keydown', 'keyup', 'keypress']) document.addEventListener(t, (e) => window.__keys.push(t + ':' + e.code), true);";
// A page inside a frame: a field to type in, ears for every key, and every trick a page could try to open Kit from in there.
const INNER = `<!doctype html><html><head><meta charset="utf-8"><title>Inner</title></head><body style="margin:6px;font:13px system-ui">
<input id="box" placeholder="a field inside the frame" style="width:150px">
<iframe id="nested" style="width:150px;height:40px"></iframe>
<script>${EARS}
  // a blank editor frame inside this frame, written by this frame's own script
  (function () { const d = document.getElementById('nested').contentDocument; d.open(); d.write('<body contenteditable="true" style="margin:4px;font:13px system-ui">nested</body><scr' + 'ipt>${EARS_DOC.replace(/'/g, "\\'")}</scr' + 'ipt>'); d.close(); })();
  window.forge = function () {
    const relay = { at: Date.now(), n: 'forged' + Math.random(), tool: '', key: 'menu' };
    const key = (init) => new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, init));
    const combos = [{ code: 'KeyK', key: 'K', altKey: true, shiftKey: true }, { code: 'KeyM', key: 'M', altKey: true, shiftKey: true }, { code: 'KeyH', key: 'H', altKey: true, shiftKey: true }];
    let n = 0;
    for (const target of [window, parent, top]) {
      try { target.postMessage({ 'kit:relay': relay }, '*'); target.postMessage(JSON.stringify(relay), '*'); target.postMessage({ __kitRelay: relay, __kitToolError: relay }, '*'); n += 3; } catch (_) {}
      for (const c of combos) { try { target.dispatchEvent(key(c)); n++; } catch (_) {} try { target.document.dispatchEvent(key(c)); n++; } catch (_) {} try { target.document.body.dispatchEvent(key(c)); n++; } catch (_) {} }
      try { target.dispatchEvent(new CustomEvent('kit:relay', { detail: relay })); n++; } catch (_) {}
      try { target.localStorage.setItem('kit:relay', JSON.stringify(relay)); n++; } catch (_) {}
    }
    return n;
  };
</script></body></html>`;
const TOP = `<!doctype html><html><head><meta charset="utf-8"><title>Top</title><style>body{font:15px system-ui;margin:16px}iframe{display:block;width:420px;height:74px;margin:6px 0;border:1px solid #999}#rich{border:1px solid #bbb;padding:4px;width:300px}</style></head><body>
<h1 id="head">The top window</h1>
<p><input id="topbox" placeholder="a field of the page's own"> <a id="tracked" href="/item?id=7&utm_source=x">link</a></p>
<div id="rich" contenteditable="true">rich text</div>
<iframe id="same" src="/inner"></iframe>
<iframe id="other" src="http://frame.test/inner"></iframe>
<iframe id="blank"></iframe>
<iframe id="doc" srcdoc="<body contenteditable='true' style='margin:4px;font:13px system-ui'>srcdoc</body>"></iframe>
<script>${EARS}
  const fill = (frame, words, ears) => { const d = frame.contentDocument; d.open(); d.write('<body contenteditable="true" style="margin:4px;font:13px system-ui">' + words + '</body><scr' + 'ipt>' + (ears || '${EARS_DOC.replace(/'/g, "\\'")}') + '</scr' + 'ipt>'); d.close(); };
  fill(document.getElementById('blank'), 'editor');
  window.addLater = () => { const f = document.createElement('iframe'); f.id = 'later'; document.body.append(f); fill(f, 'later'); };
  window.rewrite = () => fill(document.getElementById('blank'), 'again');
  // the hardest case: ears on the frame's own window, put there in the same breath as the frame is written
  window.addEarly = () => { const f = document.createElement('iframe'); f.id = 'early'; document.body.append(f); fill(f, 'early', '${EARS.replace(/'/g, "\\'")}'); };
</script></body></html>`;
const route = (u) => {
  if (u.pathname === '/inner') return INNER;
  if (u.hostname === 'top.test' || u.hostname === 'frame.test') return TOP;
  return null;
};
// Lets the Mac part read the manual Kit would send to Claude.
const HOOK = { name: 'hook', code: '    window.__asst = { manual: asstManual };\n' };

function tools(t) {
  const { page } = t;
  const x = {};
  x.menu = () => page.evaluate(() => { const r = window.__kitRoot; const m = r && r.querySelector('.menu'); return !!m && !m.hidden; });
  x.chat = () => page.evaluate(() => { const r = window.__kitRoot; const w = r && r.querySelector('.asst-win'); return !!w && !w.hidden; });
  x.section = () => page.evaluate(() => { const r = window.__kitRoot; const m = r && r.querySelector('.menu'); const row = r && r.querySelector('.tool[data-tool="vanish"]'); return !!m && !m.hidden && !!row && row.classList.contains('open'); });
  x.frame = async (id) => (await page.$('#' + id)).contentFrame();
  x.heard = async (frame) => (await frame.evaluate(() => window.__keys || [])).filter((k) => !/:(Alt|Shift|Control|Meta)/.test(k));
  x.forget = (frame) => frame.evaluate(() => { window.__keys = []; });
  x.relays = () => t.saves.filter((s) => s.key === 'kit:relay').length;
  x.closeAll = async () => {
    if (await x.chat()) { await page.locator('#head').click(); await page.keyboard.press('Alt+Shift+KeyM'); await t.wait(80); }
    if (await x.menu()) { await page.locator('#head').click(); await page.keyboard.press('Alt+Shift+KeyK'); await t.wait(80); }
  };
  return x;
}

/* ═════ 1. Frames that Kit runs in ═════ */
async function relayed(check) {
  const t = await launch({ tools: ['vanish'], route });
  const { page } = t;
  const x = tools(t);
  await page.goto('http://top.test/');
  await t.wait(300);
  const same = await x.frame('same');
  const other = await x.frame('other');

  for (const [name, frame] of [['a frame from the same site', same], ['a frame from another site', other]]) {
    await frame.locator('#box').click();
    await x.forget(frame);
    await page.evaluate(() => { window.__keys = []; });
    const before = x.relays();
    await page.keyboard.press('Alt+Shift+KeyK');
    await t.wait(150);
    const opened = await x.menu();
    await page.keyboard.press('Alt+Shift+KeyK');
    await t.wait(150);
    check('[relay] with the cursor in ' + name + ', Kit\'s menu shortcut opens the menu in the top window, and pressed again closes it', opened && !(await x.menu()) && x.relays() === before + 2, { opened, relays: x.relays() - before });
    await page.keyboard.press('Alt+Shift+KeyM');
    await t.wait(150);
    const chat = await x.chat();
    await page.keyboard.press('Alt+Shift+KeyM');
    await t.wait(150);
    check('[relay] the chat\'s shortcut opens the chat from in there, and closes it again', chat && !(await x.chat()));
    await page.keyboard.press('Alt+Shift+KeyH');
    await t.wait(150);
    const section = await x.section();
    await page.keyboard.press('Alt+Shift+KeyH');
    await t.wait(150);
    check('[relay] Hide and edit\'s shortcut opens its part of the menu from in there, and closes it again', section && !(await x.menu()));
    check('[relay] the frame\'s page heard neither the key-downs nor the key-ups, and nothing was typed into its field', (await x.heard(frame)).length === 0 && (await frame.locator('#box').inputValue()) === '' && (await page.evaluate(() => window.__keys.filter((k) => !/:(Alt|Shift|Control|Meta)/.test(k)).length)) === 0, await x.heard(frame));
  }

  /* what must not work */
  await same.locator('#box').click();
  await x.forget(same);
  let before = x.relays();
  await same.evaluate(() => { for (const type of ['keydown', 'keyup']) for (const target of [window, document, document.body, document.getElementById('box')]) target.dispatchEvent(new KeyboardEvent(type, { code: 'KeyK', key: 'K', altKey: true, shiftKey: true, bubbles: true, cancelable: true, composed: true })); });
  await t.wait(200);
  check('[relay] a made-up key press inside the frame hands nothing up, opens nothing, and stays with the frame\'s page', x.relays() === before && !(await x.menu()) && (await x.heard(same)).filter((k) => k === 'keydown:KeyK').length === 4, await x.heard(same));
  const tried = [await same.evaluate(() => window.forge()), await other.evaluate(() => window.forge())];
  await t.wait(300);
  check('[relay] a page inside a frame that posts messages, sends made-up events up the page, or writes to the site\'s own storage cannot open anything', tried[0] > 20 && tried[1] > 5 && x.relays() === before && !(await x.menu()) && !(await x.chat()), tried);
  await page.evaluate(() => window.__gmRemote('kit:relay', null, JSON.stringify({ at: Date.now() - 5000, n: 'stale', tool: '', key: 'menu' })));
  await t.wait(100);
  check('[relay] a hand-up that is older than a moment is ignored', !(await x.menu()));
  await page.evaluate(() => window.__gmRemote('kit:relay', null, JSON.stringify({ at: Date.now(), n: 'single', tool: 'vanish', key: 'hide' })));
  await t.wait(100);
  check('[relay] a hand-up naming a single-key shortcut is ignored, whoever wrote it', !(await page.evaluate(() => { const r = window.__kitRoot; const b = r && r.querySelector('.vanish-bar'); return !!b && !b.hidden; })));

  await x.forget(same);
  before = x.relays();
  await page.keyboard.press('Alt+Shift+KeyJ');
  await page.keyboard.press('KeyH');
  await t.wait(120);
  check('[relay] keys that are no shortcut of Kit\'s are not handed up and not held back: the frame types them and hears them', x.relays() === before && (await same.locator('#box').inputValue()) === 'h' && J(await x.heard(same)) === J(['keydown:KeyJ', 'keyup:KeyJ', 'keydown:KeyH', 'keypress:KeyH', 'keyup:KeyH']), await x.heard(same));
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(150);
  await x.forget(same);
  await page.keyboard.press('KeyE');
  await t.wait(120);
  check('[relay] single keys are never handed up, not even with the menu open: E in the frame is just the letter', (await x.menu()) && (await same.locator('#box').inputValue()) === 'he' && (await x.heard(same)).includes('keydown:KeyE') && !(await page.evaluate(() => { const r = window.__kitRoot; const b = r && r.querySelector('.vanish-bar'); return !!b && !b.hidden; })));
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(120);

  // the tool is switched off for the top site: its shortcut is no longer Kit's there, so the frame keeps it
  await t.expand('vanish');
  await t.row('vanish').locator('.tbody .line', { hasText: 'Use on ' }).locator('.sw').click();
  await t.wait(100);
  await t.closeMenu();
  await same.locator('#box').click();
  await x.forget(same);
  before = x.relays();
  await page.keyboard.press('Alt+Shift+KeyH');
  await t.wait(150);
  const offHeard = await x.heard(same);
  check('[relay] with Hide and edit switched off for the top site, its shortcut is left to the frame\'s page (same-site frame)', x.relays() === before && !(await x.menu()) && offHeard.includes('keydown:KeyH') && offHeard.includes('keyup:KeyH'), offHeard);
  await other.locator('#box').click();
  await x.forget(other);
  await page.keyboard.press('Alt+Shift+KeyH');
  await t.wait(150);
  check('[relay] and to the page of the frame from another site, which is told the top site by the browser', x.relays() === before && (await x.heard(other)).includes('keydown:KeyH'), await x.heard(other));
  await t.expand('vanish');
  await t.row('vanish').locator('.tbody .line', { hasText: 'Use on ' }).locator('.sw').click();
  await t.wait(100);
  await t.closeMenu();

  /* another tab */
  const tab2 = await t.context.newPage();
  await tab2.goto('http://top.test/');
  await tab2.waitForTimeout(250);
  // Headless Chrome tells every tab that it has the focus. A real tab in the background is told that it has not;
  // here the second tab is made to say so.
  await tab2.evaluate(() => { document.hasFocus = () => false; });
  await page.bringToFront();
  await same.locator('#box').click();
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(250);
  const menu2 = await tab2.evaluate(() => { const r = window.__kitRoot; const m = r && r.querySelector('.menu'); return !!m && !m.hidden; });
  check('[relay] a second open tab, which does not have the focus, hears the same hand-up and does not open its menu', (await x.menu()) && menu2 === false);
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(120);
  await tab2.close();

  /* keys as a Mac sends them: Option+Shift+K carries the apple symbol as its text */
  await page.locator('#topbox').click();
  await t.symbolKey('KeyK', '\uF8FF');
  const plainOpened = await x.menu();
  await t.symbolKey('KeyK', '\uF8FF');
  await page.locator('#rich').click();
  await t.symbolKey('KeyH', 'Ó');
  const richOpened = await x.section();
  await t.symbolKey('KeyH', 'Ó');
  check('[symbol] in a plain field and in an editable part of the page itself, the shortcuts work and no symbol is typed', plainOpened && richOpened && !(await x.menu()) && (await page.locator('#topbox').inputValue()) === '' && (await page.locator('#rich').textContent()) === 'rich text', [await page.locator('#topbox').inputValue(), await page.locator('#rich').textContent()]);
  await same.locator('#box').fill('');
  await same.locator('#box').click();
  await x.forget(same);
  await t.symbolKey('KeyK', '\uF8FF');
  await t.wait(120);
  const frameOpened = await x.menu();
  await t.symbolKey('KeyK', '\uF8FF');
  await t.wait(120);
  check('[symbol] in a field inside a same-site frame (through the hand-up) the menu opens and no symbol is typed', frameOpened && !(await x.menu()) && (await same.locator('#box').inputValue()) === '' && (await x.heard(same)).length === 0, [await same.locator('#box').inputValue(), await x.heard(same)]);

  /* frames that DO have a Kit of their own (this harness, unlike Tampermonkey, runs the script in blank frames too) */
  const press = async (frame) => {
    await frame.locator('body').click();
    await x.forget(frame);
    const r0 = x.relays();
    await t.symbolKey('KeyK', '\uF8FF');
    await t.wait(200);
    const once = await x.menu();
    await t.symbolKey('KeyK', '\uF8FF');
    await t.wait(200);
    return { once, closed: !(await x.menu()), relays: x.relays() - r0, text: (await frame.locator('body').innerText()).trim(), heard: await x.heard(frame) };
  };
  const doc = await x.frame('doc');
  const live = await press(doc);
  check('[blank] a frame with a working Kit of its own toggles the menu once per press, not twice: its own Kit deals with the key, the top window\'s listener in there leaves it alone', (await doc.evaluate(() => typeof window.__gmRemote)) === 'function' && live.once && live.closed && live.relays === 2 && live.text === 'srcdoc' && live.heard.length === 0, live);
  const blank = await x.frame('blank');
  const deaf = await press(blank);
  check('[blank] a frame whose own Kit was wiped when the page rewrote the frame: the top window\'s listener deals with the key, once', (await blank.evaluate(() => typeof window.__gmRemote)) === 'function' && deaf.once && deaf.closed && deaf.relays === 0 && deaf.text === 'editor' && deaf.heard.length === 0, deaf);
  check('[relay] no uncaught errors', t.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, t.pageErrors);
  await t.browser.close();
}

/* ═════ 2. Blank frames with no Kit inside (as under Tampermonkey) ═════ */
async function blankFrames(check) {
  const t = await launch({ tools: ['vanish'], route, blank: false });
  const { page } = t;
  const x = tools(t);
  await page.goto('http://top.test/');
  await t.wait(300);
  const body = async (frame) => (await frame.locator('body').innerText()).trim();
  const tryIn = async (frame, words) => {
    await frame.locator('body').click();
    await x.forget(frame);
    await t.symbolKey('KeyK', '\uF8FF');
    await t.wait(150);
    const opened = await x.menu();
    await t.symbolKey('KeyK', '\uF8FF');
    await t.wait(150);
    return { opened, closed: !(await x.menu()), text: await body(frame), heard: await x.heard(frame), ok: opened && !(await x.menu()) && (await body(frame)) === words && (await x.heard(frame)).length === 0 };
  };
  const blank = await x.frame('blank');
  check('[blank] the test is honest: there is no Kit inside the blank frame (as under Tampermonkey)', (await blank.evaluate(() => typeof window.__gmRemote + typeof window.__kitRoot)) !== 'functionobject' && (await blank.evaluate(() => typeof window.__menu)) === 'object' ? (await blank.evaluate(() => (window.__menu || []).length)) === 0 : true, await blank.evaluate(() => (window.__menu || []).length));
  const r1 = await tryIn(blank, 'editor');
  check('[blank] in a blank editor frame written by the page\'s own script, the menu shortcut opens and closes the menu, no symbol is typed, and the frame hears neither key-down nor key-up', r1.ok, r1);
  await page.keyboard.type('abc');
  await t.wait(80);
  check('[blank] ordinary typing in the frame still types, and the frame hears it', (await body(blank)).includes('abc') && (await x.heard(blank)).includes('keydown:KeyA') && (await x.heard(blank)).includes('keyup:KeyC'), await body(blank));
  await x.forget(blank);
  await t.symbolKey('KeyH', 'Ó');
  await t.wait(150);
  const section = await x.section();
  await t.symbolKey('KeyH', 'Ó');
  await t.symbolKey('KeyM', 'Â');
  await t.wait(150);
  const chat = await x.chat();
  await t.symbolKey('KeyM', 'Â');
  await t.wait(150);
  check('[blank] the shortcuts of running tools work from in there too (Hide and edit, the chat), with nothing typed or heard', section && chat && !(await x.chat()) && !(await x.menu()) && !/[ÓÂ\uF8FF]/.test(await body(blank)) && (await x.heard(blank)).length === 0, { section, chat, text: await body(blank), heard: await x.heard(blank) });
  await blank.locator('body').click(); // (the chat took the cursor while it was open)
  await t.symbolKey('KeyK', '\uF8FF');
  await t.wait(120);
  await x.forget(blank);
  await page.keyboard.press('KeyH');
  await t.wait(120);
  check('[blank] single keys are never taken from such a frame, even with the menu open: H is typed there', (await x.menu()) && (await body(blank)).includes('h') && (await x.heard(blank)).includes('keydown:KeyH') && !(await page.evaluate(() => { const r = window.__kitRoot; const b = r && r.querySelector('.vanish-bar'); return !!b && !b.hidden; })), await body(blank));
  await t.symbolKey('KeyK', '\uF8FF');
  await t.wait(120);
  await x.forget(blank);
  await blank.evaluate(() => { for (const type of ['keydown', 'keyup']) for (const target of [window, document, document.body]) target.dispatchEvent(new KeyboardEvent(type, { code: 'KeyK', key: 'K', altKey: true, shiftKey: true, bubbles: true, cancelable: true, composed: true })); });
  await t.wait(150);
  check('[blank] a made-up key press in the frame does nothing, and stays with the frame', !(await x.menu()) && (await x.heard(blank)).filter((k) => k === 'keydown:KeyK').length === 2, await x.heard(blank));

  await page.evaluate(() => window.addLater());
  await t.wait(200);
  const r2 = await tryIn(await x.frame('later'), 'later');
  check('[blank] a blank frame added after the page loaded is listened in on too', r2.ok, r2);
  await page.evaluate(() => window.rewrite());
  await t.wait(200);
  const r3 = await tryIn(await x.frame('blank'), 'again');
  check('[blank] and so is one the page rewrites from scratch (document.open wipes every listener; Kit puts its own back)', r3.ok, r3);
  // Ears that the page puts on the frame's own window in the same breath as writing it are ahead of Kit in line:
  // nothing tells Kit of the rewrite until the page's script has finished. The shortcut still works and no symbol is
  // typed; such a listener does hear the key go down and come up.
  await page.evaluate(() => window.addEarly());
  await t.wait(200);
  const early = await x.frame('early');
  await early.locator('body').click();
  await x.forget(early);
  await t.symbolKey('KeyK', '\uF8FF');
  await t.wait(150);
  const earlyOpened = await x.menu();
  await t.symbolKey('KeyK', '\uF8FF');
  await t.wait(150);
  check('[blank] known limit, kept in view: a listener put on the frame\'s own window while the page writes the frame is ahead of Kit. The menu still opens and closes and no symbol is typed; that listener hears the key-down and the key-up (no key-press)', earlyOpened && !(await x.menu()) && (await body(early)) === 'early' && J(await x.heard(early)) === J(['keydown:KeyK', 'keyup:KeyK', 'keydown:KeyK', 'keyup:KeyK']), { earlyOpened, text: await body(early), heard: await x.heard(early) });
  const r4 = await tryIn(await x.frame('doc'), 'srcdoc');
  check('[blank] a frame written from its srcdoc works the same', r4.ok, r4);
  // A blank frame inside a real frame: the real frame's own Kit listens inside it and hands the key up. (The frame
  // from another site is used: there the harness starts Kit at the start of the frame's real page, as Tampermonkey
  // does. In a same-site frame headless Chrome starts it in the frame's first, empty page instead.)
  const real = await x.frame('other');
  const nested = await (await real.$('#nested')).contentFrame();
  const before = x.relays();
  const r5 = await tryIn(nested, 'nested');
  check('[blank] a blank frame inside a real frame: that frame\'s Kit listens inside it and hands the shortcut up', r5.ok && x.relays() === before + 2, Object.assign({ relays: x.relays() - before }, r5));
  check('[blank] no uncaught errors', t.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, t.pageErrors);
  await t.browser.close();
}

/* ═════ 3. A Mac: Control+Shift as a twin of every Option+Shift default ═════ */
async function macTwins(check) {
  const t = await launch({ tools: ['clean-links', 'vanish'], extra: [HOOK], route, platform: 'mac' });
  const { page } = t;
  const x = tools(t);
  await page.goto('http://top.test/');
  await t.wait(250);
  const clips = () => t.events.filter((e) => e.type === 'clip').length;
  const pageKeys = () => page.evaluate(() => window.__keys.filter((k) => !/:(Alt|Shift|Control|Meta)/.test(k)));
  check('[mac] the harness is a Mac for this part', (await page.evaluate(() => navigator.platform)) === 'MacIntel');

  await page.locator('#topbox').click();
  await page.keyboard.press('Control+Shift+KeyK');
  await t.wait(120);
  const menuOpened = await x.menu();
  check('[mac] the menu shows the Control form as its hint, and the Tampermonkey entry names both, Control first', menuOpened && (await t.ui('.mh kbd').textContent()) === '⌃⇧K' && (await page.evaluate(() => window.__menu.map((m) => m.name))).includes('Open the Kit menu  (⌃⇧K or ⌥⇧K)'), await page.evaluate(() => window.__menu.map((m) => m.name)));
  await page.keyboard.press('Control+Shift+KeyK');
  await t.wait(120);
  await page.keyboard.press('Control+Shift+KeyM');
  await t.wait(150);
  const chat = await x.chat();
  await page.locator('#topbox').click();
  await page.keyboard.press('Control+Shift+KeyM');
  await t.wait(150);
  await page.keyboard.press('Control+Shift+KeyH');
  await t.wait(150);
  const section = await x.section();
  await page.keyboard.press('Control+Shift+KeyH');
  await t.wait(120);
  const c0 = clips();
  await page.keyboard.press('Control+Shift+KeyL');
  await t.wait(200);
  check('[mac] Control+Shift+K, M, H and L all work', menuOpened && chat && !(await x.chat()) && section && !(await x.menu()) && clips() === c0 + 1, { menuOpened, chat, section, clips: clips() - c0 });
  check('[mac] and type nothing into the field the cursor is in, nor reach the page', (await page.locator('#topbox').inputValue()) === '' && (await pageKeys()).length === 0, await pageKeys());

  await t.symbolKey('KeyM', 'Â');
  await t.wait(150);
  const chat2 = await x.chat();
  await page.locator('#topbox').click();
  await t.symbolKey('KeyM', 'Â');
  await t.symbolKey('KeyH', 'Ó');
  await t.wait(150);
  const section2 = await x.section();
  await t.symbolKey('KeyH', 'Ó');
  const c1 = clips();
  await t.symbolKey('KeyL', 'Ò');
  await t.wait(200);
  check('[mac] the Option forms still work, and their symbols are not typed', chat2 && !(await x.chat()) && section2 && !(await x.menu()) && clips() === c1 + 1 && (await page.locator('#topbox').inputValue()) === '' && (await pageKeys()).length === 0, { chat2, section2, value: await page.locator('#topbox').inputValue() });

  await t.expand('claude');
  await t.expand('clean-links');
  await t.expand('vanish');
  const chip = (id) => t.row(id).locator('.keychip').first().textContent();
  check('[mac] the shortcut chips show both forms, Control first; so do the hints', (await chip('claude')) === '⌃⇧M or ⌥⇧M' && (await chip('clean-links')) === '⌃⇧L or ⌥⇧L' && (await chip('vanish')) === '⌃⇧H or ⌥⇧H' && (await t.ui('.asst-ask kbd').textContent()) === '⌃⇧M' && (await page.evaluate(() => window.__menu.map((m) => m.name))).includes('Hide and edit: 0 rules on this site  (⌃⇧H or ⌥⇧H)'), [await chip('claude'), await chip('clean-links'), await chip('vanish'), await page.evaluate(() => window.__menu.map((m) => m.name))]);
  const manual = await page.evaluate(() => window.__asst.manual(0));
  check('[mac] the manual sent to Claude says it in words, Control first', manual.includes('Kit menu shortcut: Control+Shift+K or Option+Shift+K.') && manual.includes('Shortcut. Open or close the chat (open): Control+Shift+M or Option+Shift+M') && manual.includes('Shortcut. Copy a clean link to this page (copy): Control+Shift+L or Option+Shift+L') && manual.includes('Shortcut. Hide mode, while the Kit menu is open (hide): H'), manual.split('\n').filter((l) => /shortcut/i.test(l)));

  // the clash rule counts twins
  await t.row('clean-links').locator('.keychip').click();
  await page.keyboard.press('Control+Shift+KeyM');
  await t.wait(120);
  check('[mac] the clash rule counts twins: Control+Shift+M cannot be given to another tool while it is the chat\'s twin', (await t.toasts()).some((s) => /Already used by Claude/.test(s)) && !((t.settings().tools['clean-links'] || {}).keys || {}).copy, await t.toasts());
  // a shortcut you set yourself has no twin
  await t.row('claude').locator('.keychip').click();
  await page.keyboard.press('Alt+Shift+KeyY');
  await t.wait(150);
  check('[mac] a shortcut you set yourself is exactly what you pressed: its chip shows the one form', (await chip('claude')) === '⌥⇧Y' && J(t.settings().tools.claude.keys.open) === J({ code: 'KeyY', alt: true, shift: true, ctrl: false, meta: false }), await chip('claude'));
  await t.closeMenu();
  await page.locator('#topbox').click();
  await page.evaluate(() => { window.__keys = []; });
  await page.keyboard.press('Control+Shift+KeyY');
  await page.keyboard.press('Control+Shift+KeyM');
  await t.wait(150);
  const noTwin = !(await x.chat());
  await page.keyboard.press('Alt+Shift+KeyY');
  await t.wait(150);
  check('[mac] its twin is gone (Control+Shift+Y and the old Control+Shift+M do nothing and reach the page); the new keys work', noTwin && (await x.chat()) && J(await pageKeys()) === J(['keydown:KeyY', 'keyup:KeyY', 'keydown:KeyM', 'keyup:KeyM']), await pageKeys());
  check('[mac] no uncaught errors', t.pageErrors.length === 0 && (await page.evaluate(() => window.__errors.length)) === 0, t.pageErrors);
  await t.browser.close();

  /* Windows: no twins */
  const w = await launch({ tools: ['clean-links', 'vanish'], route, platform: 'windows' });
  const y = tools(w);
  await w.page.goto('http://top.test/');
  await w.wait(250);
  await w.page.locator('#head').click();
  const c2 = w.events.filter((e) => e.type === 'clip').length;
  await w.page.keyboard.press('Control+Shift+KeyM');
  await w.page.keyboard.press('Control+Shift+KeyL');
  await w.wait(200);
  const heard = await w.page.evaluate(() => window.__keys.filter((k) => !/:(Alt|Shift|Control|Meta)/.test(k)));
  w.check = check;
  check('[windows] there the Control forms of tool shortcuts do nothing and reach the page (Control+Shift+M, Control+Shift+L)', (await w.page.evaluate(() => navigator.platform)) === 'Win32' && !(await y.chat()) && w.events.filter((e) => e.type === 'clip').length === c2 && J(heard) === J(['keydown:KeyM', 'keyup:KeyM', 'keydown:KeyL', 'keyup:KeyL']), heard);
  await w.page.keyboard.press('Alt+Shift+KeyM');
  await w.wait(150);
  const chatW = await y.chat();
  await w.page.locator('#head').click();
  await w.page.keyboard.press('Alt+Shift+KeyM');
  await w.expand('claude');
  await w.expand('vanish');
  check('[windows] the Alt forms work, chips show the one form, and the menu keeps its two declared shortcuts', chatW && (await w.row('claude').locator('.keychip').first().textContent()) === 'Alt+Shift+M' && (await w.ui('.mh kbd').textContent()) === 'Alt+Shift+K' && (await w.page.evaluate(() => window.__menu.map((m) => m.name))).includes('Open the Kit menu  (Alt+Shift+K)'), await w.row('claude').locator('.keychip').first().textContent());
  await w.closeMenu();
  await w.page.keyboard.press('Control+Shift+KeyH');
  await w.wait(150);
  check('[windows] Control+Shift+H is not a twin but Hide and edit\'s own second shortcut (as in the Vanish script), so it works on every system', (await y.section()) && (await w.row('vanish').locator('.keychip').nth(1).textContent()) === 'Ctrl+Shift+H');
  await w.browser.close();
}

(async () => {
  const results = { pass: 0, fail: 0 };
  const check = (name, ok, detail) => {
    results[ok ? 'pass' : 'fail']++;
    console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (!ok && detail !== undefined ? '   -> ' + JSON.stringify(detail) : ''));
  };
  await relayed(check);
  await blankFrames(check);
  await macTwins(check);
  console.log('\n' + results.pass + ' / ' + (results.pass + results.fail) + ' checks passed');
  process.exit(results.fail ? 1 : 0);
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
