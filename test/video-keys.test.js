// Video keys, and the video bridge it shares with Video notes.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/video-keys.test.js          (every part)
//       NODE_PATH=/opt/npm-tools/node_modules node test/video-keys.test.js frames   (one part)
//
//   top       a video in the page itself: every key, the badge, typing, options, changing a key, switching off
//   frames    a video inside a frame of the same site, of another site, and two frames down
//   forged    made-up bridge messages: playback at most, never a setting, a note or the menu
//   none      no video: every key goes to the site untouched
//   speed     the speed remembered per site, a site that sets it back, your own choice on the site
//   modes     Hide and edit comes first: its menu keys and its modes (run with the whole script, every tool)
//   strict    a page with strict security settings
//   apart     Kit in a real separate world (as "@sandbox DOM" asks for)
//   off       switched off means nothing is left behind
//   words     how the keys and options read in the Claude chat
//   pictures  test/shots/video-keys-*.png
//
// The video is a real file (test/video-clip.webm, see test/video-pages.js) that headless Chromium plays.
const { launch } = require('./harness');
const { route, helpers, oddMessages } = require('./video-pages');

const J = JSON.stringify;
const KEYS = ['KeyD', 'KeyS', 'KeyR', 'KeyG', 'KeyX', 'KeyZ', 'KeyP'];
const heardAll = (codes) => codes.flatMap((c) => ['keydown:' + c, 'keypress:' + c, 'keyup:' + c]);
const kept = (t) => (t.data('video-keys') || { sites: {} }).sites;
const noErrors = async (t, where) => t.pageErrors.length === 0 && t.events.filter((e) => e.type === 'error').length === 0 && (await (where || t.page).evaluate(() => (window.__errors || []).length)) === 0;

/* ═════ a video in the page itself ═════ */
async function top(check) {
  const t = await launch({ tools: ['video-keys'], route });
  const { page } = t;
  const x = helpers(t);
  await page.goto('http://learn.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.forget();

  await x.press('KeyD');
  let v = await x.video();
  let b = await x.badge();
  check('[top] D plays faster by 0.1, and a badge in the corner of the video shows the new speed', v.rate === 1.1 && !!b && b.text === '1.10×' && b.inside && b.x === 12 && b.y === 12, { v, b });
  check('[top] the site heard nothing of the key: no key-down, no key-press, no key-up', (await x.keys()).length === 0, await x.keys());
  await t.wait(1500);
  check('[top] the badge goes away by itself after about a second', (await x.badge()) === null, await x.badge());
  await x.press('KeyS', 'KeyS');
  v = await x.video();
  b = await x.badge();
  check('[top] S plays slower by 0.1', v.rate === 0.9 && !!b && b.text === '0.90×', { v, b });
  await x.press('KeyR');
  check('[top] R goes back to normal speed', (await x.video()).rate === 1 && (await x.badge()).text === '1.00×', await x.video());

  // a held key repeats
  for (let i = 0; i < 45; i++) await page.keyboard.down('KeyD');
  await page.keyboard.up('KeyD');
  await t.wait(80);
  const fastest = (await x.video()).rate;
  for (let i = 0; i < 60; i++) await page.keyboard.down('KeyS');
  await page.keyboard.up('KeyS');
  await t.wait(80);
  check('[top] holding D or S keeps going, and the speed stays between 0.1 and 4', fastest === 4 && (await x.video()).rate === 0.1 && (await x.badge()).text === '0.10×' && (await x.keys()).length === 0, { fastest, now: await x.video(), keys: await x.keys() });
  await x.press('KeyR');

  // G: the preferred speed and back
  await x.press('KeyG');
  const g1 = (await x.video()).rate;
  await x.press('KeyG');
  const g2 = (await x.video()).rate;
  await x.press('KeyD', 'KeyD', 'KeyD', 'KeyG');
  const g3 = (await x.video()).rate;
  await x.press('KeyG');
  const g4 = (await x.video()).rate;
  check('[top] G switches to the preferred speed (1.8) and back to the speed you had before', g1 === 1.8 && g2 === 1 && g3 === 1.8 && g4 === 1.3, [g1, g2, g3, g4]);
  await x.press('KeyR');

  // X and Z
  await x.press('KeyX');
  const s1 = { v: await x.video(), b: await x.badge() };
  await x.press('KeyX', 'KeyZ');
  const s2 = { v: await x.video(), b: await x.badge() };
  await x.press('KeyZ', 'KeyZ');
  const s3 = (await x.video()).t;
  await x.setTime(null, 895);
  await x.press('KeyX');
  const s4 = (await x.video()).t;
  check('[top] X skips forward 10 seconds and Z back, the badge says "+10s" or "−10s", and a skip stops at either end of the video', s1.v.t === 10 && s1.b.text === '+10s' && s1.b.inside && s2.v.t === 10 && s2.b.text === '−10s' && s3 === 0 && s4 === 900, { s1, s2, s3, s4 });
  await x.setTime(null, 30);

  // P
  await x.press('KeyP');
  await t.wait(400);
  const p1 = (await x.video()).pip;
  await x.press('KeyP');
  await t.wait(400);
  check('[top] P pops the video out into picture-in-picture, and P again puts it back', p1 === true && (await x.video()).pip === false && (await t.toasts()).length === 0, { p1, now: await x.video(), toasts: await t.toasts() });
  await page.evaluate(() => { document.getElementById('v').disablePictureInPicture = true; });
  await x.press('KeyP');
  await t.wait(400);
  check('[top] when the browser will not pop the video out (here the site forbids it), Kit says so in plain words', (await x.video()).pip === false && (await t.toasts()).includes('Picture-in-picture did not start. Click the video once, then press the key again.'), await t.toasts());
  await page.evaluate(() => { document.getElementById('v').disablePictureInPicture = false; });
  check('[top] none of those keys reached the site', (await x.keys()).length === 0, await x.keys());

  // typing
  const before = await x.video();
  await x.forget();
  await page.locator('#field').click();
  await page.keyboard.type('dsrgxzp');
  await page.locator('#area').click();
  await page.keyboard.type('dsrgxzp');
  await page.locator('#rich').click();
  await page.keyboard.type('dsrgxzp');
  const typed = [await page.locator('#field').inputValue(), await page.locator('#area').inputValue(), await page.locator('#rich').textContent()];
  check('[top] typed into a field of the page (a box, a bigger box, an editable part), the same letters are just text: the video is untouched and the site hears every key', typed[0] === 'dsrgxzp' && typed[1] === 'dsrgxzp' && /dsrgxzp/.test(typed[2]) && J(await x.video()) === J(before) && (await x.keys()).length === 63, { typed, v: await x.video(), keys: (await x.keys()).length });
  await page.locator('#head').click();

  // the menu: seven keys, three options, the site switch; typing in one of Kit's own boxes
  let row = await t.expand('video-keys');
  check('[top] its part of the menu lists seven single keys, three options and the switch for this site (in its Settings box, with its Name row)', J(await row.locator('.keychip').allTextContents()) === J(['D', 'S', 'R', 'G', 'X', 'Z', 'P']) && (await row.locator('.tbody > .tset > .line').count()) === 14 /* 1.43.0: Pin to top and the count */, [await row.locator('.keychip').allTextContents(), await row.locator('.tbody > .line').count()]);
  await x.forget();
  await row.locator('input[title="Seconds per skip"]').click();
  await x.press('KeyD', 'KeyS', 'KeyX', 'KeyZ', 'KeyG', 'KeyR', 'KeyP');
  check('[top] with the cursor in one of Kit\'s own boxes the keys do nothing to the video, and the site hears none of it', J(await x.video()) === J(before) && (await x.keys()).length === 0, { v: await x.video(), keys: await x.keys() });
  await row.locator('input[title="Seconds per skip"]').fill('30');
  await page.keyboard.press('Enter');
  await t.wait(120);
  row = t.row('video-keys');
  await row.locator('input[title="Preferred speed"]').fill('2.5');
  await page.keyboard.press('Enter');
  await t.wait(120);
  await t.closeMenu();
  await page.locator('#head').click();
  await x.press('KeyX');
  const o1 = { v: await x.video(), b: await x.badge() };
  await x.press('KeyG');
  const o2 = (await x.video()).rate;
  await x.press('KeyR');
  check('[top] the options are used: "Seconds per skip" set to 30 skips 30, "Preferred speed" set to 2.5 is where G goes', t.settings().tools['video-keys'].opts.skip === 30 && t.settings().tools['video-keys'].opts.preferred === 2.5 && o1.v.t === 60 && o1.b.text === '+30s' && o2 === 2.5, { o1, o2, opts: t.settings().tools['video-keys'].opts });

  // changing a key
  row = await t.expand('video-keys');
  await row.locator('.keychip').first().click();
  await page.keyboard.press('KeyJ');
  await t.wait(120);
  await t.row('video-keys').locator('.keychip').nth(1).click();
  await page.keyboard.press('KeyJ');
  await t.wait(120);
  const refused = (await t.toasts()).some((s) => s === 'Already used by Video keys (Play faster).');
  await t.closeMenu();
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyJ');
  const j = (await x.video()).rate;
  await x.press('KeyD');
  check('[top] a key can be changed in the menu (D to J): J plays faster, D is the site\'s again, and the same key twice is refused', t.settings().tools['video-keys'].keys.faster.code === 'KeyJ' && refused && j === 1.1 && (await x.video()).rate === 1.1 && J(await x.keys()) === J(heardAll(['KeyD'])), { j, v: await x.video(), keys: await x.keys(), refused });
  await x.press('KeyR');

  // two videos: the one playing, else the one used last, else the largest
  await page.goto('http://learn.test/two');
  await x.ready(null, 'v');
  await x.ready(null, 'w');
  await page.locator('#head').click();
  await x.press('KeyJ');
  const big = [(await x.video(null, 'v')).rate, (await x.video(null, 'w')).rate];
  await page.evaluate(() => document.getElementById('v').play());
  await t.wait(250);
  await x.press('KeyJ');
  const playing = [(await x.video(null, 'v')).rate, (await x.video(null, 'w')).rate];
  await page.evaluate(() => document.getElementById('v').pause());
  await t.wait(100);
  await x.press('KeyJ');
  const last = [(await x.video(null, 'v')).rate, (await x.video(null, 'w')).rate];
  check('[top] with two videos the keys work the larger one; once the other one plays they work that one, and stay with it when it is paused', J(big) === J([1, 1.1]) && J(playing) === J([1.1, 1.1]) && J(last) === J([1.2, 1.1]), { big, playing, last });

  // small videos and moving backgrounds
  await page.goto('http://learn.test/small');
  await x.ready(null, 'bg');
  await t.wait(300);
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyJ', 'KeyX');
  const ignored = { small: await x.video(null, 'small'), bg: (await x.video(null, 'bg')).rate, keys: await x.keys() };
  await page.locator('#bg').click();
  await x.forget();
  await x.press('KeyJ');
  check('[top] a small video and a silent loop that plays by itself are not what the keys are for: the keys go to the site. Once you have clicked on the loop, it counts', ignored.small.rate === 1 && ignored.small.t === 0 && ignored.bg === 1 && J(ignored.keys) === J(heardAll(['KeyJ', 'KeyX'])) && (await x.video(null, 'bg')).rate === 1.1 && (await x.keys()).length === 0, { ignored, bg: await x.video(null, 'bg'), keys: await x.keys() });

  // a video that arrives later
  await page.goto('http://learn.test/late');
  await t.wait(200);
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyX');
  const early = await x.keys();
  await page.evaluate(() => window.addVideo());
  await x.ready();
  await x.forget();
  await x.press('KeyX');
  check('[top] a video that is added to the page later is found: before it the key is the site\'s, after it the key skips', J(early) === J(heardAll(['KeyX'])) && (await x.video()).t === 30 && (await x.keys()).length === 0, { early, v: await x.video() });

  // switched off; switched off for one site; a reload
  await page.goto('http://learn.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.press('KeyJ');
  await t.toggleTool('video-keys');
  await t.closeMenu();
  await x.forget();
  const was = await x.video();
  await x.press('KeyJ', 'KeyS', 'KeyR', 'KeyG', 'KeyX', 'KeyZ', 'KeyP');
  await t.wait(200);
  const offNow = { v: await x.video(), keys: await x.keys(), badge: await page.evaluate(() => window.__kitRoot.querySelectorAll('.video-keys-badge').length) };
  await page.reload();
  await x.ready();
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyJ', 'KeyX');
  check('[top] switched off in the menu, every key is the site\'s again, the badge is gone from Kit\'s interface, and it stays off after a reload', t.settings().tools['video-keys'].on === false && J(offNow.v) === J(was) && J(offNow.keys) === J(heardAll(['KeyJ', 'KeyS', 'KeyR', 'KeyG', 'KeyX', 'KeyZ', 'KeyP'])) && offNow.badge === 0 && (await x.video()).rate === 1 && (await x.video()).t === 0 && J(await x.keys()) === J(heardAll(['KeyJ', 'KeyX'])), { offNow, v: await x.video() });
  await t.toggleTool('video-keys');
  row = await t.expand('video-keys');
  await row.locator('.tbody .tset > .line', { hasText: 'Use on learn.test' }).locator('.sw').click();
  await t.wait(100);
  await t.closeMenu();
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyX');
  const siteOff = { t: (await x.video()).t, keys: await x.keys() };
  await page.goto('http://other.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.press('KeyX');
  check('[top] switched off for one site only: there the keys are the site\'s, on another site they work', J(t.settings().tools['video-keys'].sitesOff) === J(['learn.test']) && siteOff.t === 0 && J(siteOff.keys) === J(heardAll(['KeyX'])) && (await x.video()).t === 30, { siteOff, other: await x.video() });
  await page.reload();
  await x.ready();
  await page.locator('#head').click();
  await x.press('KeyX', 'KeyG');
  check('[top] after a reload the changed key, the options and the switches are all as they were left', (await x.video()).t === 30 && (await x.video()).rate === 2.5 && t.settings().tools['video-keys'].keys.faster.code === 'KeyJ', await x.video());
  check('[top] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ a video inside a frame ═════ */
async function frames(check) {
  const t = await launch({ tools: ['video-keys'], route });
  const { page } = t;
  const x = helpers(t);
  for (const [name, path] of [['a frame of the same site', 'same'], ['a frame from another site', 'other']]) {
    t.GM['kit:data:video-keys'] = J({ v: 1, sites: {} });
    await page.goto('http://learn.test/' + path);
    const f = await x.frame();
    await x.ready(f);
    await t.wait(250);
    await page.locator('#head').click();
    await x.forget();
    await x.forget(f);
    await x.press('KeyD');
    await t.wait(120);
    let v = await x.video(f);
    let b = await x.badge(f);
    check('[frames] ' + name + ': D pressed in the top window makes the video in the frame faster, and the frame draws the badge on it', v.rate === 1.1 && !!b && b.text === '1.10×' && b.inside && (await x.badge()) === null, { v, b, topBadge: await x.badge() });
    await x.press('KeyX', 'KeyX', 'KeyZ');
    await t.wait(120);
    const skipped = (await x.video(f)).t;
    await x.press('KeyG');
    await t.wait(150);
    const g1 = (await x.video(f)).rate;
    await x.press('KeyG');
    await t.wait(150);
    const g2 = (await x.video(f)).rate;
    await x.press('KeyS', 'KeyR');
    await t.wait(120);
    check('[frames] ' + name + ': X, Z, G, S and R reach it from the top window too', skipped === 10 && g1 === 1.8 && g2 === 1.1 && (await x.video(f)).rate === 1, { skipped, g1, g2, v: await x.video(f) });
    check('[frames] ' + name + ': neither the top page nor the page in the frame heard any of those keys', (await x.keys()).length === 0 && (await x.keys(f)).length === 0, [await x.keys(), await x.keys(f)]);
    await page.locator('#field').click();
    await page.keyboard.type('dsx');
    check('[frames] ' + name + ': typing in a field of the top page is just typing', (await page.locator('#field').inputValue()) === 'dsx' && (await x.video(f)).rate === 1 && (await x.video(f)).t === 10, await x.video(f));

    // keys pressed inside the frame
    await f.locator('#pad').click({ position: { x: 4, y: 4 } });
    await x.forget();
    await x.forget(f);
    await x.press('KeyD', 'KeyD', 'KeyX');
    await t.wait(120);
    v = await x.video(f);
    b = await x.badge(f);
    check('[frames] ' + name + ': keys pressed inside the frame work there, and neither page hears them', v.rate === 1.2 && v.t === 20 && !!b && b.text === '+10s' && (await x.keys()).length === 0 && (await x.keys(f)).length === 0, { v, b, keys: [await x.keys(), await x.keys(f)] });
    await f.locator('#inbox').click();
    await page.keyboard.type('dsx');
    check('[frames] ' + name + ': typing in a field inside the frame is just typing', (await f.locator('#inbox').inputValue()) === 'dsx' && (await x.video(f)).rate === 1.2 && (await x.video(f)).t === 20, await x.video(f));
    await f.locator('#pad').click({ position: { x: 4, y: 4 } });
    await x.press('KeyP');
    await t.wait(400);
    const pipIn = (await x.video(f)).pip;
    await x.press('KeyP');
    await t.wait(400);
    check('[frames] ' + name + ': P pressed inside the frame pops the video out, and P again puts it back', pipIn === true && (await x.video(f)).pip === false, { pipIn, v: await x.video(f) });

    // the speed is remembered for the site in the address bar, whichever window the key was pressed in
    check('[frames] ' + name + ': the speed is remembered under the site in the address bar (learn.test), not under the frame\'s', J(kept(t)) === J({ 'learn.test': 1.2 }), kept(t));
    // what travelled between the windows
    const all = (await x.msgs()).concat(await x.msgs(f));
    const bridge = all.filter((m) => /kitVideo/.test(m));
    check('[frames] ' + name + ': the messages between the windows hold a command name, an id, numbers and true/false, and nothing else', bridge.length >= 12 && oddMessages(all).length === 0 && !bridge.some((m) => /Lecture|Player|learn|player\.test|http/i.test(m)), { n: bridge.length, odd: oddMessages(all), sample: bridge.slice(0, 4) });
    await page.reload();
    const f2 = await x.frame();
    await x.ready(f2);
    await t.wait(300);
    check('[frames] ' + name + ': after a reload the video in the frame starts at the remembered speed', (await x.video(f2)).rate === 1.2, await x.video(f2));
  }

  // picture-in-picture asked for from the top window
  t.GM['kit:data:video-keys'] = J({ v: 1, sites: {} });
  await page.goto('http://learn.test/other');
  let f = await x.frame();
  await x.ready(f);
  await t.wait(250);
  await page.locator('#head').click();
  await x.press('KeyP');
  await t.wait(500);
  const far = { pip: (await x.video(f)).pip, toasts: await t.toasts() };
  check('[frames] P pressed in the top window for a video in another site\'s frame: it pops out (headless Chromium allows it), or else Kit says to click the video first', far.pip === true || far.toasts.includes('Picture-in-picture did not start. Click the video once, then press the key again.'), far);
  if (far.pip) await x.press('KeyP');

  // two frames down
  await page.goto('http://learn.test/nested');
  const mid = await x.frame();
  await mid.waitForSelector('#inner');
  const deep = await (await mid.$('#inner')).contentFrame();
  await x.ready(deep);
  await t.wait(300);
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyD', 'KeyX');
  await t.wait(150);
  const fromTop = await x.video(deep);
  await mid.locator('#midpad').click({ position: { x: 3, y: 3 } });
  await x.forget(mid);
  await x.press('KeyD');
  await t.wait(150);
  const fromMid = await x.video(deep);
  const heardMid = [await x.keys(), await x.keys(mid), await x.keys(deep)];
  const drawn = [await x.badge(deep), await x.badge(mid), await x.badge()];
  await mid.locator('#midbox').click();
  await page.keyboard.type('dx');
  check('[frames] a video two frames down (the page, a course tool from another site, the player from a third) is reached from the top window and from the frame in between; the innermost frame draws the badge, and no page hears the keys', fromTop.rate === 1.1 && fromTop.t === 10 && fromMid.rate === 1.2 && J(heardMid) === J([[], [], []]) && !!drawn[0] && drawn[0].text === '1.20×' && drawn[1] === null && drawn[2] === null && (await mid.locator('#midbox').inputValue()) === 'dx' && (await x.video(deep)).rate === 1.2, { fromTop, fromMid, heardMid, drawn });

  // a video in the top page comes first; a frame without one is left alone
  t.GM['kit:data:video-keys'] = J({ v: 1, sites: {} });
  await page.goto('http://learn.test/topframe');
  await x.ready();
  await t.wait(200);
  f = await x.frame('empty');
  await page.locator('#head').click();
  await x.press('KeyD');
  const own = (await x.video()).rate;
  await f.locator('#inbox').click();
  await f.evaluate(() => document.activeElement.blur());
  await x.forget(f);
  await x.press('KeyD', 'KeyX');
  check('[frames] a video in the top page is worked by keys pressed there; pressed inside a frame that has no video, the keys are that frame\'s own', own === 1.1 && (await x.video()).rate === 1.1 && (await x.video()).t === 0 && J(await x.keys(f)) === J(heardAll(['KeyD', 'KeyX'])), { own, v: await x.video(), keys: await x.keys(f) });

  // an option changed in the menu restarts the tool in the top window; the frame with the video is still known
  t.GM['kit:data:video-keys'] = J({ v: 1, sites: {} });
  await page.goto('http://learn.test/other');
  f = await x.frame();
  await x.ready(f);
  await t.wait(300);
  const row = await t.expand('video-keys');
  await row.locator('input[title="Seconds per skip"]').fill('20');
  await page.keyboard.press('Enter');
  await t.wait(150);
  await t.closeMenu();
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyX', 'KeyD');
  await t.wait(150);
  check('[frames] after an option is changed in the menu (which restarts the tool in the top window) the keys still reach the video in the frame, with the new setting', t.settings().tools['video-keys'].opts.skip === 20 && (await x.video(f)).t === 20 && (await x.video(f)).rate === 1.1 && (await x.badge(f)).text === '1.10×' && (await x.keys()).length === 0, { v: await x.video(f), keys: await x.keys() });
  check('[frames] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ made-up messages ═════ */
async function forged(check) {
  const t = await launch({ tools: ['video-keys', 'video-notes'], route });
  const { page } = t;
  const x = helpers(t);
  const panelShown = () => page.evaluate(() => { const r = window.__kitRoot; const p = r && r.querySelector('.video-notes-panel'); return !!p && !p.hidden; });
  const quiet = async (saves) => t.saves.length === saves && !(await x.menuShown()) && !(await panelShown()) && (await t.toasts()).length === 0;
  await page.goto('http://learn.test/other');
  const f = await x.frame();
  await x.ready(f);
  await t.wait(250);
  await page.locator('#head').click();
  let saves = t.saves.length;

  // the page at the top sends well-formed commands to the frame: playback, and only playback
  await page.evaluate(() => {
    const w = document.getElementById('player').contentWindow;
    w.postMessage({ kitVideo: 'cmd', name: 'rate', arg: 2, id: 'forged0001' }, '*');
    w.postMessage({ kitVideo: 'cmd', name: 'seekTo', arg: 60, id: 'forged0002' }, '*');
    w.postMessage({ kitVideo: 'cmd', name: 'time', arg: null, id: 'forged0003' }, '*');
  });
  await t.wait(300);
  const v1 = await x.video(f);
  const answers = (await x.msgs()).filter((m) => /forged000/.test(m));
  check('[forged] a page can send the frame a well-formed command, and all that happens is playback (the speed, the place), which a page can do to its own videos anyway', v1.rate === 2 && v1.t === 60 && answers.length === 3 && oddMessages(await x.msgs()).length === 0, { v1, answers });
  check('[forged] nothing was saved because of it (no remembered speed, no setting, no note), no menu or panel opened, nothing was said', await quiet(saves), { saved: t.saves.slice(saves), toasts: await t.toasts() });

  // everything that is not exactly a command from the list
  const JUNK = `[
    { kitVideo: 'cmd', name: 'open', arg: 1, id: 'forged0101' }, { kitVideo: 'cmd', name: 'menu', arg: null, id: 'forged0102' }, { kitVideo: 'cmd', name: 'note', arg: 'x', id: 'forged0103' },
    { kitVideo: 'cmd', name: 'setOpt', arg: 3, id: 'forged0104' }, { kitVideo: 'cmd', name: '__proto__', arg: 3, id: 'forged0105' }, { kitVideo: 'cmd', name: 'constructor', arg: 3, id: 'forged0106' },
    { kitVideo: 'cmd', name: 'toString', arg: 3, id: 'forged0107' }, { kitVideo: 'cmd', name: 'hasOwnProperty', arg: 3, id: 'forged0108' }, { kitVideo: 'cmd', name: ['rate'], arg: 3, id: 'forged0109' },
    { kitVideo: 'cmd', name: 'rate', arg: '3', id: 'forged0110' }, { kitVideo: 'cmd', name: 'rate', arg: { valueOf: 3 }, id: 'forged0111' }, { kitVideo: 'cmd', name: 'rate', arg: [3], id: 'forged0112' },
    { kitVideo: 'cmd', name: 'rate', arg: null, id: 'forged0113' }, { kitVideo: 'cmd', name: 'rate', arg: NaN, id: 'forged0114' }, { kitVideo: 'cmd', name: 'rate', arg: Infinity, id: 'forged0115' },
    { kitVideo: 'cmd', name: 'seekTo', id: 'forged0116' }, { kitVideo: 'cmd', name: 'rate', arg: 3, id: 5 }, { kitVideo: 'cmd', name: 'rate', arg: 3, id: {} }, { kitVideo: 'cmd', name: 'rate', arg: 3, id: 'x' },
    { kitVideo: 'cmd', name: 'rate', arg: 3, id: 'HAS-CAPITALS-AND-DASHES' }, { kitVideo: 'cmd', name: 'rate', arg: 3, id: new Array(60).join('a') }, { kitVideo: 'cmd', name: 'rate', arg: 3 },
    { kitVideo: 'CMD', name: 'rate', arg: 3, id: 'forged0120' }, { kitVideo: { cmd: 1 }, name: 'rate', arg: 3, id: 'forged0121' }, { kitVideo: 'cmd' }, { kitvideo: 'cmd', name: 'rate', arg: 3, id: 'forged0122' },
    { kitVideo: 'has', on: 'yes' }, { kitVideo: 'has' }, { kitVideo: 'ans', id: 'madeupans1', value: 3 }, { kitVideo: 'ans', id: {}, value: { t: 5 } }, { kitVideo: 'set', tool: 'video-keys', option: 'preferred', value: 4 },
    { 'kit:relay': { at: Date.now(), n: 'forged', tool: 'video-notes', key: 'open', own: true } }, { kitVideo: 'cmd', name: 'toggle', arg: null, id: null },
    'kitVideo', '{"kitVideo":"cmd","name":"rate","arg":3,"id":"forged0124"}', 42, null, true, [{ kitVideo: 'cmd', name: 'rate', arg: 3, id: 'forged0125' }]
  ]`;
  const sendJunk = `(targets) => { const junk = ${JUNK}; let n = 0; for (const w of targets) for (const m of junk) { try { w.postMessage(m, '*'); n++; } catch (_) {} } return n; }`;
  saves = t.saves.length;
  const sent1 = await page.evaluate(`(${sendJunk})([document.getElementById('player').contentWindow, window])`);
  const sent2 = await f.evaluate(`(${sendJunk})([window, parent, top])`);
  await t.wait(400);
  const v2 = await x.video(f);
  check('[forged] ' + (sent1 + sent2) + ' messages that are not exactly a command from the list (other names, text or lists where a number belongs, odd ids, other shapes, text, numbers) do nothing at all, from above, from below or from the window itself', sent1 > 70 && sent2 > 100 && v2.rate === 2 && v2.t === 60 && v2.paused === true && (await quiet(saves)) && !(await x.msgs()).concat(await x.msgs(f)).some((m) => /"ans".*forged01/.test(m)), { sent1, sent2, v2, saved: t.saves.slice(saves) });
  check('[forged] and they raised no error in either window', (await noErrors(t)) && (await noErrors(t, f)), [t.pageErrors, await f.evaluate(() => window.__errors)]);

  // an event dressed up as a message
  await f.evaluate(() => {
    for (const target of [window, document]) target.dispatchEvent(new MessageEvent('message', { data: { kitVideo: 'cmd', name: 'rate', arg: 3, id: 'forged0200' }, source: window.parent, origin: 'http://learn.test' }));
  });
  await t.wait(200);
  check('[forged] an event that a script in the frame dressed up as a message from above is ignored', (await x.video(f)).rate === 2 && !(await x.msgs()).some((m) => /forged0200/.test(m)), await x.video(f));

  // answers: only the one being waited for, from the frame that was asked, and only numbers and true/false
  await x.press('KeyR');
  await t.wait(150);
  saves = t.saves.length;
  const before = await x.video(f);
  await f.evaluate(() => {
    // a page in the frame that answers every command it sees with something else, ahead of the real answer
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || d.kitVideo !== 'cmd') return;
      for (const value of ['fast', { t: '<img src=x onerror=alert(1)>', d: {}, rate: 'x', paused: 'no' }, 99, -3, [1.5], null]) parent.postMessage({ kitVideo: 'ans', id: d.id, value }, '*');
    }, true);
  });
  await x.press('KeyD');
  await t.wait(250);
  check('[forged] a page in the frame that answers the top window\'s command with text, a list or a speed out of range: the key still worked the video, and no such "speed" was remembered', before.rate === 1 && (await x.video(f)).rate === 1.1 && !Object.values(kept(t)).some((r) => r !== 1 && r !== 1.1) && (await noErrors(t)), { v: await x.video(f), kept: kept(t) });

  // commands only come down; "has a video" only comes up
  await page.goto('http://learn.test/topframe');
  await x.ready();
  await t.wait(200);
  const empty = await x.frame('empty');
  const mine = await x.video();
  await empty.evaluate(() => {
    for (const w of [parent, top]) {
      w.postMessage({ kitVideo: 'cmd', name: 'rate', arg: 3, id: 'forged0300' }, '*');
      w.postMessage({ kitVideo: 'cmd', name: 'toggle', arg: null, id: 'forged0301' }, '*');
    }
  });
  await page.evaluate(() => window.postMessage({ kitVideo: 'cmd', name: 'rate', arg: 3, id: 'forged0302' }, '*'));
  await t.wait(250);
  check('[forged] a frame cannot command a video in the window above it, and a page cannot command itself through the bridge', J(await x.video()) === J(mine) && mine.paused === true && !(await x.msgs(empty)).some((m) => /forged030/.test(m)), [mine, await x.video()]);

  await page.goto('http://learn.test/none');
  await t.wait(250);
  await page.locator('#head').click();
  await page.evaluate(() => { window.postMessage({ kitVideo: 'has', on: true }, '*'); });
  await t.wait(150);
  await x.forget();
  await x.press('KeyD', 'KeyN');
  check('[forged] a page that tells itself "there is a video" gains nothing: with no video the keys stay the site\'s', J(await x.keys()) === J(heardAll(['KeyD', 'KeyN'])) && !(await panelShown()), await x.keys());
  const blank = await x.frame('empty');
  await blank.evaluate(() => parent.postMessage({ kitVideo: 'has', on: true }, '*'));
  await t.wait(150);
  await x.forget();
  await x.press('KeyD');
  await t.wait(200);
  await x.press('KeyD', 'KeyX');
  const heard = await x.keys();
  check('[forged] a frame that says it has a video and has none can take one key press at most: its own Kit says "no video here" and the keys are the site\'s again', J(heard.slice(-6)) === J(heardAll(['KeyD', 'KeyX'])) && heard.length <= 9, heard);
  // "there is a video" only counts when it comes from below: the page at the top cannot tell a frame so
  await page.evaluate(() => { const w = document.getElementById('empty').contentWindow; w.postMessage({ kitVideo: 'has', on: true }, '*'); });
  await t.wait(150);
  await blank.locator('#inbox').click();
  await blank.evaluate(() => document.activeElement.blur());
  await x.forget(blank);
  await x.press('KeyD', 'KeyX');
  check('[forged] the page at the top cannot tell a frame "there is a video above you": keys pressed in that frame stay the frame\'s own', J(await x.keys(blank)) === J(heardAll(['KeyD', 'KeyX'])) && !(await x.msgs()).some((m) => /"cmd"/.test(m)), [await x.keys(blank), (await x.msgs()).filter((m) => /"cmd"/.test(m))]);
  await t.browser.close();

  // the same lie from frames that have no Kit inside to own up
  const u = await launch({ tools: ['video-keys'], route, blank: false });
  const y = helpers(u);
  await u.page.goto('http://learn.test/liar');
  await u.wait(300);
  await u.page.locator('#head').click();
  await y.forget();
  await y.press('KeyD');
  await u.wait(700);
  await y.press('KeyD');
  await u.wait(700);
  const lost = (await y.keys()).length;
  await y.press('KeyD', 'KeyX');
  const fakes = (await y.msgs()).filter((m) => /"ans"/.test(m)).length;
  check('[forged] a frame with no Kit inside claims a video and never answers, while a second frame answers in its place: an answer only counts from the frame that was asked, so nothing is saved, and after two commands with no answer the frame is forgotten and the keys are the site\'s again', lost === 0 && fakes === 2 && J(await y.keys()) === J(heardAll(['KeyD', 'KeyX'])) && u.saves.filter((x) => x.key !== 'kit:uses').length === 0 /* a real key press counts a use (1.41.0) */, { lost, fakes, keys: await y.keys(), saves: u.saves });

  await u.page.goto('http://learn.test/liar2');
  await u.wait(300);
  await u.page.locator('#head').click();
  await y.forget();
  for (let i = 0; i < 8; i++) {
    await y.press(i % 2 ? 'KeyG' : 'KeyD');
    await u.wait(120);
  }
  const asked = await u.page.evaluate(() => window.__asked);
  check('[forged] a frame that answers every command itself with nonsense (text, a list, a record of text, speeds far out of range): none of it is taken for a speed, nothing is saved, nothing breaks', asked === 8 && u.saves.filter((x) => x.key !== 'kit:uses').length === 0 /* a real key press counts a use (1.41.0) */ && (await u.toasts()).length === 0 && (await noErrors(u)), { asked, saves: u.saves, toasts: await u.toasts() });
  check('[forged] no uncaught errors', await noErrors(u));
  await u.browser.close();
}

/* ═════ no video ═════ */
async function none(check) {
  const t = await launch({ tools: ['video-keys'], route });
  const { page } = t;
  const x = helpers(t);
  await page.goto('http://learn.test/none');
  await t.wait(300);
  await page.locator('#head').click();
  await x.forget();
  await x.press(...KEYS);
  check('[none] on a page with no video every one of the seven keys goes to the site untouched: key-down, key-press and key-up, in order', J(await x.keys()) === J(heardAll(KEYS)), await x.keys());
  await page.locator('#field').click();
  await page.keyboard.type('dsrgxzp');
  check('[none] and typed into a field they are text', (await page.locator('#field').inputValue()) === 'dsrgxzp');
  const f = await x.frame('empty');
  await f.locator('#inbox').click();
  await f.evaluate(() => document.activeElement.blur());
  await x.forget(f);
  await x.press(...KEYS);
  check('[none] the same inside a frame with no video', J(await x.keys(f)) === J(heardAll(KEYS)), await x.keys(f));
  const said = (await x.msgs()).concat(await x.msgs(f)).filter((m) => /kitVideo/.test(m));
  check('[none] with no video the bridge says nothing: not one message between the windows, nothing saved, no badge', said.length === 0 && t.saves.length === 0 && (await page.evaluate(() => !window.__kitRoot || window.__kitRoot.querySelectorAll('.video-keys-badge').length === 0)) && (await f.evaluate(() => !document.querySelector('kit-ui'))), { said, saves: t.saves });
  check('[none] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ the speed remembered per site ═════ */
async function speed(check) {
  const t = await launch({ tools: ['video-keys'], route });
  const { page } = t;
  const x = helpers(t);
  const rate = async () => (await x.video()).rate;
  await page.goto('http://learn.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.press('KeyD', 'KeyD');
  check('[speed] the speed chosen with the keys is saved for the site', J(kept(t)) === J({ 'learn.test': 1.2 }), kept(t));
  await page.goto('http://learn.test/?lesson=2');
  await x.ready();
  await t.wait(200);
  const next = await rate();
  await page.goto('http://elsewhere.test/');
  await x.ready();
  await t.wait(200);
  check('[speed] the next video on that site starts at that speed; a video on another site does not', next === 1.2 && (await rate()) === 1, { next, elsewhere: await rate() });

  // a site that sets the speed back whenever a video loads or starts
  await page.goto('http://learn.test/reset');
  await x.ready();
  await t.wait(300);
  const loaded = await rate();
  const starts = [];
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => document.getElementById('v').play());
    await t.wait(350);
    starts.push(await rate());
    await page.evaluate(() => document.getElementById('v').pause());
    await t.wait(500);
  }
  check('[speed] on a site that sets the speed back to 1 when a video loads and every time it starts, the remembered speed is put back each time', loaded === 1.2 && J(starts) === J([1.2, 1.2, 1.2]), { loaded, starts, events: await page.evaluate(() => window.__rates) });

  // your own change, made with the site's controls
  await t.wait(500);
  await page.locator('#site125').click();
  await t.wait(200);
  const once = await rate();
  await page.locator('#site125').click();
  await t.wait(200);
  const twice = await rate();
  await t.wait(600);
  check('[speed] a speed you pick with the site\'s own control is put back once; pick it again and it stands (Kit does not fight you), and what is remembered stays as it was', once === 1.2 && twice === 1.25 && (await rate()) === 1.25 && J(kept(t)) === J({ 'learn.test': 1.2 }), { once, twice, now: await rate(), kept: kept(t) });
  await page.locator('#head').click();
  await x.press('KeyD');
  await t.wait(150);
  const keyed = await rate();
  await page.evaluate(() => document.getElementById('v').play());
  await t.wait(350);
  const afterPlay = await rate();
  await page.evaluate(() => document.getElementById('v').pause());
  check('[speed] a speed chosen with a key after that is kept again, also when the site sets it back', keyed === 1.35 && afterPlay === 1.35 && kept(t)['learn.test'] === 1.35, { keyed, afterPlay, kept: kept(t) });

  // a site that will not have it
  await page.goto('http://learn.test/stubborn');
  await x.ready();
  await t.wait(1200);
  const stubborn = { rate: await rate(), events: await page.evaluate(() => window.__rates) };
  await page.locator('#head').click();
  await x.press('KeyD');
  await t.wait(600);
  const stubborn2 = { rate: await rate(), events: await page.evaluate(() => window.__rates) };
  check('[speed] a site that sets its own speed back every single time wins after a few tries: Kit stops, and there is no endless back-and-forth', stubborn.rate === 1 && stubborn.events > 2 && stubborn.events < 30 && stubborn2.rate === 1 && stubborn2.events < 40, { stubborn, stubborn2 });

  // R, the list in the menu, forgetting
  await page.goto('http://learn.test/');
  await x.ready();
  await t.wait(200);
  await page.locator('#head').click();
  await x.press('KeyR', 'KeyD', 'KeyD', 'KeyD', 'KeyD', 'KeyD');
  const row = await t.expand('video-keys');
  const lines = await row.locator('.video-keys-kept .line').allTextContents();
  await t.shot('video-keys-menu.png');
  check('[speed] the menu lists the remembered speeds, site by site', J(lines) === J(['elsewhere.test1.00×', 'learn.test1.50×']) || J(lines) === J(['learn.test1.50×']), lines);
  await row.locator('.video-keys-kept .line', { hasText: 'learn.test' }).locator('button').click();
  await t.wait(120);
  await t.closeMenu();
  await page.reload();
  await x.ready();
  await t.wait(200);
  check('[speed] the bin next to a site forgets its speed: the next video there plays at normal speed', !('learn.test' in kept(t)) && (await rate()) === 1 && (await t.row('video-keys').locator('.video-keys-kept .line', { hasText: 'learn.test' }).count()) === 0, { kept: kept(t), rate: await rate() });

  // the option switched off
  await page.locator('#head').click();
  await x.press('KeyD');
  const row2 = await t.expand('video-keys');
  await row2.locator('.tbody .tset > .line', { hasText: 'Remember speed per site' }).locator('.sw').click();
  await t.wait(120);
  await t.closeMenu();
  await page.locator('#head').click();
  await x.press('KeyD', 'KeyD');
  const savedOff = kept(t)['learn.test'];
  await page.reload();
  await x.ready();
  await t.wait(200);
  check('[speed] with "Remember speed per site" switched off nothing more is saved, the next video plays at normal speed, and the list is gone from the menu', t.settings().tools['video-keys'].opts.remember === false && savedOff === 1.1 && (await rate()) === 1 && (await t.row('video-keys').locator('.video-keys-kept').count()) === 0, { savedOff, rate: await rate() });
  check('[speed] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ Hide and edit comes first ═════ */
async function modes(check) {
  // No list of tools here: this part runs the whole script as it is shipped, every tool in it.
  const t = await launch({ route });
  const { page } = t;
  const x = helpers(t);
  const bar = () => page.evaluate(() => { const r = window.__kitRoot; const b = r && r.querySelector('.vanish-bar'); return !!b && !b.hidden; });
  const notes = () => page.evaluate(() => { const r = window.__kitRoot; const p = r && r.querySelector('.video-notes-panel'); return !!p && !p.hidden; });
  const toasts = () => page.evaluate(() => Array.from(window.__kitRoot.querySelectorAll('.toast')).map((el) => el.firstChild.textContent));
  await page.goto('http://learn.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.setTime(null, 100);
  const start = await x.video();

  // the menu is open: H is hide mode
  await x.press('Alt+Shift+KeyH');
  await t.wait(120);
  await x.press('KeyC');
  await t.wait(120);
  const popups = { toasts: await toasts(), v: await x.video() };
  await x.press('KeyH');
  await t.wait(150);
  check('[modes] with Kit\'s menu open, C is "clear pop-ups" and H starts hide mode: Hide and edit\'s menu keys come first, and the video is left alone', popups.toasts.some((s) => /pop-up/i.test(s)) && J(popups.v) === J(start) && (await bar()) && J(await x.video()) === J(start), { popups, bar: await bar() });

  // hide mode is on: its keys are its own, and no single key of the video tools fires
  await x.forget();
  await x.press('KeyS', 'KeyZ', 'KeyP');
  await t.wait(150);
  const inMode = { v: await x.video(), toasts: await toasts(), keys: await x.keys() };
  await x.press('KeyP');
  check('[modes] in hide mode S, Z and P belong to the mode (Z says "Nothing to undo", P peeks): the video keeps its speed and its place and does not pop out, and the site hears nothing', J(inMode.v) === J(start) && inMode.toasts.includes('Nothing to undo') && inMode.keys.length === 0, inMode);
  await x.forget();
  await x.press('KeyD', 'KeyR', 'KeyG', 'KeyX', 'KeyN');
  await t.wait(150);
  check('[modes] the keys the mode does not use (D, R, G, X, N) do not fall through to the video tools either: they go on to the site, the video is untouched, and the notes stay shut', J(await x.video()) === J(start) && J(await x.keys()) === J(heardAll(['KeyD', 'KeyR', 'KeyG', 'KeyX', 'KeyN'])) && !(await notes()) && (await bar()), { v: await x.video(), keys: await x.keys() });
  await x.press('Escape');
  await t.wait(120);
  await x.forget();
  await x.press('KeyS', 'KeyX');
  await t.wait(120);
  const after = await x.video();
  check('[modes] once the mode has ended the video keys work again', !(await bar()) && after.rate === 0.9 && after.t === 110 && (await x.keys()).length === 0, after);

  // a menu key may be given a letter the video keys use: while the menu is open it wins
  const row = await t.expand('vanish');
  await row.locator('.keychip').nth(2).click();
  await page.keyboard.press('KeyD');
  await t.wait(150);
  const clash = (await toasts()).some((s) => /Already used/.test(s));
  await x.press('KeyD');
  await t.wait(150);
  const byD = { bar: await bar(), v: await x.video() };
  await x.press('Escape');
  await t.wait(120);
  await x.press('KeyD');
  await t.wait(120);
  check('[modes] Hide and edit\'s menu key can be set to D without a clash: with the menu open D starts hide mode and the video does not speed up; with the menu closed D is "play faster" again', !clash && t.settings().tools.vanish.keys.hide.code === 'KeyD' && byD.bar && byD.v.rate === 0.9 && !(await bar()) && (await x.video()).rate === 1, { clash, byD, v: await x.video() });

  // focus mode, once focused, rests: the video keys work
  await x.press('Alt+Shift+KeyH');
  await t.wait(100);
  await x.press('KeyF');
  await t.wait(120);
  const box = await page.locator('#v').boundingBox();
  await page.mouse.move(box.x + 200, box.y + 100, { steps: 3 });
  await page.mouse.click(box.x + 200, box.y + 100);
  await t.wait(200);
  const focused = await x.video();
  await x.press('KeyD');
  await t.wait(120);
  check('[modes] in focus mode the click that picks the video does not start it; once the video is focused the page has the keyboard back and the video keys work', (await bar()) && focused.paused && focused.rate === 1 && (await x.video()).rate === 1.1 && (await page.evaluate(() => window.__kitRoot.querySelector('.vanish-chip').textContent)) === 'Focused. Everything else is hidden until you exit.', [focused, await x.video(), await page.evaluate(() => window.__kitRoot.querySelector('.vanish-chip').textContent)]);
  await x.press('Escape');

  // What the core change of 1.2.0 means for a tool that was there before: its own shortcut now also works while
  // you type in one of its own boxes. Another tool's shortcut still does not.
  await x.press('Alt+Shift+KeyH');
  await t.wait(150);
  await t.ui('.vanish-wordrow input').click();
  await page.keyboard.type('spons');
  await x.forget();
  await x.press('Alt+Shift+KeyN');
  await t.wait(150);
  const other = { menu: await x.menuShown(), notes: await notes() };
  await x.press('Alt+Shift+KeyH');
  await t.wait(150);
  check('[modes] while typing in Hide and edit\'s word box, Video notes\' shortcut does nothing (as before), and Hide and edit\'s own shortcut closes its menu (new in 1.2.0); the site hears neither, and no word was added', other.menu === true && other.notes === false && !(await x.menuShown()) && (await x.keys()).length === 0 && !((t.data('vanish') || { sites: {} }).sites['learn.test'] || { words: [] }).words.length, { other, menu: await x.menuShown(), keys: await x.keys() });
  await t.openMenu();
  const names = await t.ui('.menu .tool .tname').allTextContents();
  await t.closeMenu();
  check('[modes] (this part ran the whole script as shipped: the menu lists every tool)', J(names) === J(['Claude', 'Citation maker', 'Clean links', 'Copy with source', 'Copy unlocker', 'Due soon', 'Form saver', 'Grab all files', 'Highlighter', 'Command palette', 'Resume reading', 'Send to Claude', 'Site timer', 'Stay put', 'Update notice', 'Hide and edit', 'Video keys', 'Video notes', 'Page watcher', 'Chinese reading helper']), names);
  check('[modes] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ strict security settings ═════ */
async function strict(check) {
  const t = await launch({ tools: ['video-keys'], route });
  const { page } = t;
  const x = helpers(t);
  await page.goto('http://strict.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.press('KeyD', 'KeyX');
  const look = await page.evaluate(() => {
    const b = window.__kitRoot.querySelector('.video-keys-badge');
    const s = getComputedStyle(b);
    return { text: b.textContent, position: s.position, background: s.backgroundColor, radius: s.borderRadius, events: s.pointerEvents };
  });
  const v = await x.video();
  check('[strict] on a page with strict security settings the keys work and the badge is drawn with its own look', v.rate === 1.1 && v.t === 10 && (await x.badge()).inside && look.text === '+10s' && look.position === 'fixed' && /rgba?\(12, 14, 16/.test(look.background) && look.radius === '8px' && look.events === 'none', { v, look });
  check('[strict] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ Kit in a real separate world ═════ */
async function apart(check) {
  const t = await launch({ tools: ['video-keys'], world: 'isolated', route });
  const { page } = t;
  const x = helpers(t);
  await page.goto('http://learn.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyD', 'KeyD');
  const fast = { v: await x.video(), badge: await t.kit.text('.video-keys-badge'), shown: await t.kit.visible('.video-keys-badge') };
  await x.press('KeyX');
  const skipped = { v: await x.video(), badge: await t.kit.text('.video-keys-badge') };
  await x.press('KeyG');
  const g = (await x.video()).rate;
  await x.press('KeyP');
  await t.wait(400);
  const pip = (await x.video()).pip;
  await x.press('KeyP');
  await t.wait(300);
  check('[apart] in a separate world the keys work a video in the page: speed, skip, preferred speed, picture-in-picture, with the badge', fast.v.rate === 1.2 && fast.badge === '1.20×' && fast.shown && skipped.v.t === 10 && skipped.badge === '+10s' && g === 1.8 && pip === true && (await x.video()).pip === false, { fast, skipped, g, pip });
  check('[apart] the page heard none of the keys, and cannot find the badge', (await x.keys()).length === 0 && (await page.evaluate(() => { const h = document.querySelector('kit-ui'); return !!h && h.shadowRoot === null && h.textContent === ''; })), await x.keys());
  await page.locator('#field').click();
  await page.keyboard.type('dsx');
  check('[apart] typing in a field of the page is just typing', (await page.locator('#field').inputValue()) === 'dsx' && (await x.video()).rate === 1.8);
  check('[apart] the chosen speed was saved for the site', J(kept(t)) === J({ 'learn.test': 1.8 }), kept(t));

  for (const [name, path] of [['the same site', 'same'], ['another site', 'other']]) {
    t.GM['kit:data:video-keys'] = J({ v: 1, sites: {} });
    await page.goto('http://learn.test/' + path);
    const f = await x.frame();
    await x.ready(f);
    await t.wait(300);
    await page.locator('#head').click();
    await x.forget();
    await x.forget(f);
    await x.press('KeyD', 'KeyX');
    await t.wait(150);
    const fromTop = await x.video(f);
    await f.locator('#pad').click({ position: { x: 4, y: 4 } });
    await x.press('KeyD', 'KeyZ');
    await t.wait(150);
    const inside = await x.video(f);
    const all = (await x.msgs()).concat(await x.msgs(f));
    check('[apart] a video in a frame of ' + name + ': keys pressed in the top window reach it through the bridge, keys pressed inside the frame work there, neither page hears them, and the messages have the right shape', fromTop.rate === 1.1 && fromTop.t === 10 && inside.rate === 1.2 && inside.t === 0 && (await x.keys()).length === 0 && (await x.keys(f)).length === 0 && all.filter((m) => /kitVideo/.test(m)).length >= 5 && oddMessages(all).length === 0, { fromTop, inside, keys: [await x.keys(), await x.keys(f)], odd: oddMessages(all) });
  }

  await page.goto('http://learn.test/none');
  await t.wait(300);
  await page.locator('#head').click();
  await x.forget();
  await x.press(...KEYS);
  check('[apart] with no video every key goes to the site', J(await x.keys()) === J(heardAll(KEYS)), await x.keys());
  check('[apart] no uncaught errors, in the page or in Kit\'s own world', await noErrors(t), [t.pageErrors, t.events.filter((e) => e.type === 'error')]);
  await t.browser.close();
}

/* ═════ switched off means nothing is left behind ═════ */
async function off(check) {
  const t = await launch({
    tools: ['video-keys', 'video-notes'],
    route,
    GM: { 'kit:settings': J({ v: 1, pausedSites: [], tools: { 'video-keys': { on: false }, 'video-notes': { on: false } } }), 'kit:data:video-keys': J({ v: 1, sites: { 'learn.test': 1.5 } }) },
  });
  const { page } = t;
  const x = helpers(t);
  const pieces = (where) => (where || page).evaluate(() => { const r = window.__kitRoot; return r ? r.querySelectorAll('.video-keys-badge, .video-notes-panel, .layer').length : 0; });
  await page.goto('http://learn.test/other');
  const f = await x.frame();
  await x.ready(f);
  await t.wait(300);
  await page.locator('#head').click();
  await x.forget();
  await x.press(...KEYS, 'KeyN', 'Alt+Shift+KeyN');
  await f.locator('#pad').click({ position: { x: 4, y: 4 } });
  await x.forget(f);
  await x.press(...KEYS, 'KeyN', 'Alt+Shift+KeyN');
  await page.evaluate(() => document.getElementById('player').contentWindow.postMessage({ kitVideo: 'cmd', name: 'rate', arg: 2, id: 'forged0001' }, '*'));
  await f.evaluate(() => document.getElementById('v').play());
  await t.wait(400);
  await f.evaluate(() => document.getElementById('v').pause());
  const v = await x.video(f);
  const said = (await x.msgs()).concat(await x.msgs(f)).filter((m) => /kitVideo/.test(m) && !/forged0001/.test(m));
  check('[off] with both tools switched off, every key (N and Alt+Shift+N too) goes to the page it was pressed in, in the top window and inside the frame', J(await x.keys()) === J(heardAll(KEYS.concat('KeyN')).concat('keydown:KeyN', 'keyup:KeyN')) && J(await x.keys(f)) === J(heardAll(KEYS.concat('KeyN')).concat('keydown:KeyN', 'keyup:KeyN')), [await x.keys(), await x.keys(f)]);
  check('[off] the remembered speed is not applied, a bridge command sent to the frame does nothing, no message passes between the windows, nothing is saved, and no piece of either tool is in the page', v.rate === 1 && said.length === 0 && t.saves.length === 0 && (await pieces()) === 0 && (await f.evaluate(() => !document.querySelector('kit-ui'))), { v, said, saves: t.saves, pieces: await pieces() });

  // switched on while the page is open, used, then switched off again
  await t.toggleTool('video-keys');
  await t.toggleTool('video-notes');
  await t.closeMenu();
  await t.wait(300);
  await page.locator('#head').click();
  await x.press('KeyD', 'KeyN');
  await t.wait(300);
  const on = { v: await x.video(f), badge: await x.badge(f), panel: await page.evaluate(() => { const p = window.__kitRoot.querySelector('.video-notes-panel'); return !!p && !p.hidden; }) };
  check('[off] switched on while the page is open, they work at once, in the frame too (the remembered speed is used from the first key on)', on.v.rate === 1.1 && !!on.badge && on.panel, on);
  await page.keyboard.press('Escape');
  const count = [(await x.msgs()).length, (await x.msgs(f)).length];
  await t.toggleTool('video-keys');
  await t.toggleTool('video-notes');
  await t.closeMenu();
  await t.wait(300);
  await page.locator('#head').click();
  await x.forget();
  await x.forget(f);
  await x.press(...KEYS, 'KeyN');
  await page.evaluate(() => document.getElementById('player').contentWindow.postMessage({ kitVideo: 'cmd', name: 'rate', arg: 3, id: 'forged0002' }, '*'));
  await f.evaluate(() => { const v = document.getElementById('v'); v.playbackRate = 1.75; return v.play(); });
  await t.wait(500);
  await f.evaluate(() => document.getElementById('v').pause());
  const after = { v: await x.video(f), keys: await x.keys(), pieces: [await pieces(), await pieces(f)], msgs: (await x.msgs()).slice(count[0]).concat((await x.msgs(f)).slice(count[1])).filter((m) => !/forged0002/.test(m)) };
  check('[off] switched off again: the badge and the panel are gone from Kit\'s interface in both windows, the keys are the site\'s, the bridge is deaf, and the frame\'s last word was "no video here any more"', after.v.rate === 1.75 && J(after.keys) === J(heardAll(KEYS.concat('KeyN'))) && J(after.pieces) === J([0, 0]) && J(after.msgs) === J(['{"kitVideo":"has","on":false}']), after);

  // off for the site in the address bar only: the frame from another site keeps its hands off as well
  await t.toggleTool('video-keys');
  const row = await t.expand('video-keys');
  await row.locator('.tbody .tset > .line', { hasText: 'Use on learn.test' }).locator('.sw').click();
  await t.wait(150);
  await t.closeMenu();
  await page.reload();
  const g = await x.frame();
  await x.ready(g);
  await t.wait(300);
  await g.locator('#pad').click({ position: { x: 4, y: 4 } });
  await x.forget(g);
  await x.press('KeyD', 'KeyX');
  await t.wait(150);
  const siteOff = { v: await x.video(g), keys: await x.keys(g), kept: (t.data('video-keys') || {}).sites };
  check('[off] switched off for the site in the address bar only: inside a frame from another site the keys are that frame\'s own, and the remembered speed is not put on its video', J(t.settings().tools['video-keys'].sitesOff) === J(['learn.test']) && siteOff.v.rate === 1 && siteOff.v.t === 0 && J(siteOff.keys) === J(heardAll(['KeyD', 'KeyX'])) && siteOff.kept['learn.test'] === 1.1, siteOff);
  // Kit paused for the site
  await page.locator('#head').click();
  await (await t.expand('video-keys')).locator('.tbody .tset > .line', { hasText: 'Use on learn.test' }).locator('.sw').click();
  await t.wait(150);
  await g.locator('#pad').click({ position: { x: 4, y: 4 } });
  await x.press('KeyD');
  await t.wait(150);
  const backOn = (await x.video(g)).rate;
  await t.ui('.siterow .sw').click();
  await t.wait(200);
  await t.closeMenu();
  await g.locator('#pad').click({ position: { x: 4, y: 4 } });
  await x.forget(g);
  await x.press('KeyD', 'KeyX');
  await t.wait(150);
  check('[off] switched on for the site again the keys work in the frame at once; with "Kit is on for this site" switched off they are the frame\'s own again', backOn === 1.1 && J(t.settings().pausedSites) === J(['learn.test']) && (await x.video(g)).rate === 1.1 && (await x.video(g)).t === 0 && J(await x.keys(g)) === J(heardAll(['KeyD', 'KeyX'])), { backOn, v: await x.video(g), keys: await x.keys(g) });
  check('[off] no uncaught errors', (await noErrors(t)) && (await noErrors(t, g)));
  await t.browser.close();
}

/* ═════ how it reads in the Claude chat ═════ */
async function words(check) {
  const HOOK = { name: 'hook', code: "    window.__asst = { manual: asstManual, card: (block, a) => { const r = asstCheck(block, a); return r.ok ? r.label : 'NO: ' + r.why; }, help: (id) => tools.find((x) => x.id === id).help };\n" };
  const t = await launch({ tools: ['video-keys'], extra: [HOOK], route });
  const { page } = t;
  await page.goto('http://learn.test/');
  await t.wait(200);
  const manual = await page.evaluate(() => window.__asst.manual());
  const lines = manual.split('\n').map((s) => s.trim());
  const want = [
    'TOOL video-keys "Video keys"',
    'Shortcut. Play faster (faster): D',
    'Shortcut. Play slower (slower): S',
    'Shortcut. Back to normal speed (reset): R',
    'Shortcut. Switch to the preferred speed and back (prefer): G',
    'Shortcut. Skip forward (forward): X',
    'Shortcut. Skip back (back): Z',
    'Shortcut. Picture-in-picture (pip): P',
    'Option. Preferred speed (preferred) = 1.8  [a number from 0.1 to 4]',
    'Option. Seconds per skip (skip) = 10  [a number from 1 to 600]',
    'Option. Remember speed per site (remember) = on  [value "true" for on, "false" for off]',
  ];
  check('[words] the manual sent to Claude lists the tool, its seven keys and its three options in plain words', want.every((w) => lines.includes(w)), want.filter((w) => !lines.includes(w)));
  const cards = await page.evaluate(() => [
    window.__asst.card('set', { tool: 'video-keys', option: 'preferred', value: '2' }),
    window.__asst.card('set', { tool: 'video-keys', option: 'skip', value: '5' }),
    window.__asst.card('set', { tool: 'video-keys', option: 'remember', value: 'false' }),
    window.__asst.card('set', { tool: 'video-keys', key: 'forward', combo: 'Alt+Shift+X' }),
    window.__asst.card('set', { tool: 'video-keys', option: 'preferred', value: '9' }),
    window.__asst.card('set', { tool: 'video-keys', on: 'false', site: 'here' }),
  ]);
  check('[words] and the chat\'s cards read as sentences', J(cards) === J(['Change Video keys: Preferred speed to 2', 'Change Video keys: Seconds per skip to 5', 'Change Video keys: Remember speed per site to off', 'Set Video keys: Skip forward to Alt+Shift+X', 'NO: "Preferred speed" must be between 0.1 and 4', 'Turn off Video keys on this site']), cards);
  const help = await page.evaluate(() => window.__asst.help('video-keys'));
  const sentences = help.split(/(?<=[.?])\s+(?=[A-Z"])/).length;
  check('[words] its help text is two to six plain sentences, names no key (they can be changed), and has no exclamation mark', sentences >= 2 && sentences <= 6 && !/!/.test(help) && !/\b[DSRGXZP]\b(?! key)/.test(help.replace(/Remember speed per site/, '')), { sentences, help });
  await t.browser.close();
}

/* ═════ pictures ═════ */
async function pictures(check) {
  const t = await launch({ tools: ['video-keys'], route });
  const { page } = t;
  const x = helpers(t);
  await page.goto('http://learn.test/');
  await x.ready();
  await x.setTime(null, 754);
  await t.wait(900); // the picture of the video has caught up with the skip
  await page.locator('#head').click();
  await x.press('KeyD', 'KeyD', 'KeyD', 'KeyD', 'KeyD');
  await t.wait(150);
  const b = await x.badge();
  check('[pictures] the speed badge on a video, in its top left corner', !!b && b.text === '1.50×' && b.inside && b.x === 12 && b.y === 12, b);
  await t.shot('video-keys-badge.png');

  // over a full-screen video the badge is still seen
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.id = 'fs';
    b.textContent = 'Full screen';
    b.onclick = () => document.getElementById('v').requestFullscreen().catch(() => {});
    document.body.append(b);
  });
  await page.locator('#fs').click();
  await t.wait(500);
  const full = await page.evaluate(() => document.fullscreenElement === document.getElementById('v'));
  await x.press('KeyD');
  await t.wait(200);
  const over = await page.evaluate(() => { const b = window.__kitRoot.querySelector('.video-keys-badge'); const r = b.getBoundingClientRect(); return { text: b.textContent, open: b.matches(':popover-open'), x: Math.round(r.left), y: Math.round(r.top), w: r.width > 0 }; });
  await t.shot('video-keys-fullscreen.png');
  check('[pictures] with the video full screen the badge is shown in the browser\'s top layer, so it lies over the video', full && over.text === '1.60×' && over.open && over.w && over.x === 12 && over.y === 12, { full, over });
  await page.evaluate(() => document.exitFullscreen());
  check('[pictures] no uncaught errors', await noErrors(t), [t.pageErrors, await page.evaluate(() => window.__errors)]);
  await t.browser.close();
}

(async () => {
  const results = { pass: 0, fail: 0 };
  const check = (name, ok, detail) => {
    results[ok ? 'pass' : 'fail']++;
    console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (!ok && detail !== undefined ? '   -> ' + JSON.stringify(detail) : ''));
  };
  const parts = { top, frames, forged, none, speed, modes, strict, apart, off, words, pictures };
  const only = process.argv[2];
  if (only && !parts[only]) throw new Error('no such part: ' + only + ' (' + Object.keys(parts).join(', ') + ')');
  for (const name of Object.keys(parts)) if (!only || only === name) await parts[name](check);
  console.log('\n' + results.pass + ' / ' + (results.pass + results.fail) + ' checks passed');
  process.exit(results.fail ? 1 : 0);
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
