// Video notes: notes stamped with the video's time, kept per page.
// Run:  NODE_PATH=/opt/npm-tools/node_modules node test/video-notes.test.js          (every part)
//       NODE_PATH=/opt/npm-tools/node_modules node test/video-notes.test.js pages    (one part)
//
//   notes     the panel, typing a note, the stamp, pausing while typing, jumping, editing, deleting, Copy all
//   pages     saved per page address, a site that changes its address by itself, YouTube links, Export, another tab
//   frames    a video inside a frame (same site, other site): N in the top window, N inside the frame
//   liar      a frame that claims a video and answers with nonsense
//   keys      N and Alt+Shift+N, no video, typing, changing a key, the hints on a Mac
//   off       switched off, switched off for one site, a reload
//   strict    a page with strict security settings
//   apart     Kit in a real separate world
//   words     how it reads in the Claude chat
//   pictures  test/shots/video-notes-*.png
//
// The video is a real file (test/video-clip.webm, see test/video-pages.js) that headless Chromium plays.
const { launch } = require('./harness');
const { route, helpers, oddMessages } = require('./video-pages');

const J = JSON.stringify;
const heardAll = (codes) => codes.flatMap((c) => ['keydown:' + c, 'keypress:' + c, 'keyup:' + c]);
const noErrors = async (t, where) => t.pageErrors.length === 0 && t.events.filter((e) => e.type === 'error').length === 0 && (await (where || t.page).evaluate(() => (window.__errors || []).length)) === 0;
const clips = (t) => t.events.filter((e) => e.type === 'clip').map((e) => e.text);

// Looks at the notes panel inside Kit's closed interface (page world).
function panel(t) {
  const { page } = t;
  const n = {};
  n.shown = () => page.evaluate(() => { const r = window.__kitRoot; const p = r && r.querySelector('.video-notes-panel'); return !!p && !p.hidden; });
  n.rows = () => page.evaluate(() => Array.from(window.__kitRoot.querySelectorAll('.video-notes-list .video-notes-row')).map((r) => (r.querySelector('.video-notes-go') ? r.querySelector('.video-notes-at').textContent + ' ' + r.querySelector('.video-notes-text').textContent : 'editing')));
  n.stamp = () => page.evaluate(() => { const s = window.__kitRoot.querySelector('.video-notes-stamp'); return s && !s.hidden ? s.textContent : null; });
  n.box = () => t.ui('.video-notes-write .video-notes-box');
  n.row = (text) => t.ui('.video-notes-row', { hasText: text });
  n.store = () => t.data('video-notes') || { pages: {} };
  n.notes = (address) => ((n.store().pages[address] || {}).notes || []).map((x) => [x.t, x.text]);
  n.active = () => t.kit.active();
  n.place = () => page.evaluate(() => { const r = window.__kitRoot.querySelector('.video-notes-panel').getBoundingClientRect(); return { right: Math.round(window.innerWidth - r.right), top: Math.round(r.top), width: Math.round(r.width), bottom: Math.round(window.innerHeight - r.bottom) }; });
  // Types a note and saves it with Enter.
  n.write = async (text) => {
    await page.keyboard.type(text);
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
  };
  return n;
}

/* ═════ the panel and a note's life ═════ */
async function notes(check) {
  const t = await launch({ tools: ['video-keys', 'video-notes'], route });
  const { page } = t;
  const x = helpers(t);
  const n = panel(t);
  const HERE = 'http://learn.test/';
  await page.goto(HERE);
  await x.ready();
  await page.locator('#head').click();
  await x.setTime(null, 754);
  await x.forget();

  await x.press('KeyN');
  await t.wait(150);
  const place = await n.place();
  check('[notes] N opens the notes panel, docked to the right edge of the window, with the cursor in its box; the site does not hear the key', (await n.shown()) && (await n.active()).tag === 'TEXTAREA' && place.right === 16 && place.top === 16 && place.width === 340 && place.bottom > 0 && (await x.keys()).length === 0, { place, keys: await x.keys() });
  check('[notes] an empty panel says how to begin', (await t.ui('.video-notes-empty').textContent()) === 'No notes for this page yet.Type one above and press Enter.' && (await n.stamp()) === null);

  // the stamp, and the pause while typing
  await page.evaluate(() => document.getElementById('v').play());
  await t.wait(200);
  await page.keyboard.type('Exam hint');
  await t.wait(350);
  const typing = { v: await x.video(), stamp: await n.stamp() };
  check('[notes] at the first character the note is stamped with the video\'s time at that moment, and the video is paused while you type', typing.v.paused === true && typing.stamp === '[12:34]', typing);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('know the four levels');
  await t.wait(100);
  const twoLines = { box: await n.box().inputValue(), saved: n.notes(HERE).length };
  await page.keyboard.press('Enter');
  await t.wait(350);
  const saved = { v: await x.video(), notes: n.notes(HERE), box: await n.box().inputValue(), active: await n.active(), stamp: await n.stamp() };
  check('[notes] Shift+Enter makes a new line; Enter saves the note with its time, empties the box, lets the video carry on, and gives the keyboard back to the page', twoLines.box === 'Exam hint\nknow the four levels' && twoLines.saved === 0 && J(saved.notes) === J([[754, 'Exam hint\nknow the four levels']]) && saved.box === '' && saved.v.paused === false && saved.active === null && saved.stamp === null, { twoLines, saved });
  check('[notes] the site heard nothing of the typing, the Shift+Enter or the Enter', (await x.keys()).length === 0, await x.keys());
  await page.evaluate(() => document.getElementById('v').pause());

  // a paused video stays paused; the letters that are video keys are text in the box
  await x.setTime(null, 30);
  const before = await x.video();
  await x.press('KeyN');
  await t.wait(120);
  await page.keyboard.type('dsrgxzp n');
  await t.wait(300);
  const letters = { box: await n.box().inputValue(), v: await x.video(), stamp: await n.stamp() };
  await page.keyboard.press('Enter');
  await t.wait(300);
  check('[notes] typed into the note box, the letters that are video keys (and N itself) are text: the video keeps its speed and its place, and a video that was paused stays paused after the note is saved', letters.box === 'dsrgxzp n' && J(letters.v) === J(before) && letters.stamp === '[0:30]' && J(await x.video()) === J(before) && n.notes(HERE).length === 2 && (await x.keys()).length === 0, { letters, v: await x.video() });
  await x.setTime(null, 5);
  await x.press('KeyN');
  await n.write('First words');
  check('[notes] the list shows every note of the page as "[time] text", in the order of the video', J(await n.rows()) === J(['[0:05] First words', '[0:30] dsrgxzp n', '[12:34] Exam hint\nknow the four levels']) && (await t.ui('.video-notes-n').textContent()) === '3', await n.rows());

  // after Enter the keyboard is the page's: a video key works at once
  await x.press('KeyD');
  const afterSave = (await x.video()).rate;
  await x.press('KeyR');
  check('[notes] with the note saved, the next key is a video key again (D plays faster)', afterSave === 1.1, afterSave);

  // jumping
  await n.row('Exam hint').locator('.video-notes-go').click();
  await t.wait(200);
  const jumped = (await x.video()).t;
  await n.row('First words').locator('.video-notes-go').click();
  await t.wait(200);
  check('[notes] clicking a note takes the video to that moment', jumped === 754 && (await x.video()).t === 5, [jumped, await x.video()]);

  // editing
  await n.row('dsrgxzp').locator('button[title="Edit this note"]').click();
  await t.wait(120);
  const editing = { rows: await n.rows(), active: await n.active(), value: await t.ui('.video-notes-editing textarea').inputValue() };
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Second note');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('(edited)');
  await page.keyboard.press('Enter');
  await t.wait(200);
  check('[notes] the pencil turns a note into a box with its text; Enter saves the change and keeps the note\'s time', editing.rows[1] === 'editing' && editing.active.tag === 'TEXTAREA' && editing.value === 'dsrgxzp n' && J(n.notes(HERE)[1]) === J([30, 'Second note\n(edited)']) && (await n.rows())[1] === '[0:30] Second note\n(edited)', { editing, rows: await n.rows() });
  await n.row('Second note').locator('button[title="Edit this note"]').click();
  await page.keyboard.type(' and more');
  await page.keyboard.press('Escape');
  await t.wait(150);
  const escaped = await n.rows();
  await n.row('Second note').locator('button[title="Edit this note"]').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await t.wait(150);
  const emptied = { rows: await n.rows(), toasts: await t.toasts() };
  await n.row('Second note').locator('button[title="Edit this note"]').click();
  await page.keyboard.type(' by button');
  await t.ui('.video-notes-editing button', { hasText: 'Save' }).click();
  await t.wait(150);
  check('[notes] Esc leaves the note as it was, saving nothing typed is refused with a reason, and the Save button works like Enter', escaped[1] === '[0:30] Second note\n(edited)' && emptied.rows[1] === '[0:30] Second note\n(edited)' && emptied.toasts.includes('Nothing was typed, so the note is as it was. Use the bin to delete a note.') && (await n.rows())[1] === '[0:30] Second note\n(edited) by button', { escaped, emptied, rows: await n.rows() });
  check('[notes] none of the editing was heard by the site', (await x.keys()).length === 0, await x.keys());

  // deleting, and taking it back
  await n.row('First words').locator('button[title="Delete this note"]').click();
  await t.wait(150);
  const gone = { rows: await n.rows(), notes: n.notes(HERE).length, toasts: await t.toasts() };
  await t.ui('.toast button', { hasText: 'Undo' }).click();
  await t.wait(150);
  check('[notes] the bin deletes a note, and "Undo" on the message brings it back', gone.rows.length === 2 && gone.notes === 2 && gone.toasts.includes('Note deletedUndo') && J(await n.rows()) === J(['[0:05] First words', '[0:30] Second note\n(edited) by button', '[12:34] Exam hint\nknow the four levels']) && n.notes(HERE).length === 3, { gone, rows: await n.rows() });

  // Copy all
  await t.ui('.video-notes-head button', { hasText: 'Copy all' }).click();
  await t.wait(150);
  const md = '# Lecture 4: Proteins\nhttp://learn.test/\n\n- [0:05] First words\n- [0:30] Second note\n  (edited) by button\n- [12:34] Exam hint\n  know the four levels';
  check('[notes] "Copy all" copies Markdown: the page title, the address, then one line per note', clips(t).pop() === md && (await t.toasts()).includes('Copied 3 notes'), clips(t).pop());

  // an empty box saves nothing; emptying the box takes the note back; Esc leaves the box and keeps the text
  await x.press('KeyN');
  await page.keyboard.press('Enter');
  await t.wait(120);
  const nothing = { notes: n.notes(HERE).length, active: await n.active() };
  await x.setTime(null, 100);
  await page.evaluate(() => document.getElementById('v').play());
  await t.wait(150);
  await page.keyboard.type('x');
  await t.wait(350);
  const begun = { paused: (await x.video()).paused, stamp: await n.stamp() };
  await page.keyboard.press('Backspace');
  await t.wait(350);
  const takenBack = { paused: (await x.video()).paused, stamp: await n.stamp() };
  check('[notes] Enter in an empty box saves nothing; deleting what you typed takes the note back: the stamp goes and the video carries on', nothing.notes === 3 && nothing.active.tag === 'TEXTAREA' && begun.paused === true && begun.stamp === '[1:40]' && takenBack.paused === false && takenBack.stamp === null, { nothing, begun, takenBack });
  await page.evaluate(() => document.getElementById('v').pause());
  await page.keyboard.type('half a thought');
  await t.wait(250);
  await page.keyboard.press('Escape');
  await t.wait(120);
  const left = { active: await n.active(), box: await n.box().inputValue(), shown: await n.shown() };
  await x.press('KeyN');
  await t.wait(120);
  check('[notes] Esc leaves the box without closing the panel and keeps what was typed; N puts the cursor back in the box', left.active === null && left.box === 'half a thought' && left.shown && (await n.active()).tag === 'TEXTAREA' && (await n.box().inputValue()) === 'half a thought', left);
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');

  // the option: do not pause
  const row = await t.expand('video-notes');
  await row.locator('.tbody .tset > .line', { hasText: 'Pause the video while I type a note' }).locator('.sw').click();
  await t.wait(120);
  await t.closeMenu();
  await page.locator('#head').click();
  await x.setTime(null, 200);
  await page.evaluate(() => document.getElementById('v').play());
  await t.wait(150);
  await x.press('KeyN');
  await page.keyboard.type('Still playing');
  await t.wait(350);
  const unpaused = { paused: (await x.video()).paused, stamp: await n.stamp() };
  await page.keyboard.press('Enter');
  await t.wait(250);
  check('[notes] with "Pause the video while I type a note" switched off the video keeps playing while you type, and the note still gets its time', t.settings().tools['video-notes'].opts.pause === false && unpaused.paused === false && unpaused.stamp === '[3:20]' && (await x.video()).paused === false && J(n.notes(HERE).pop()) === J([200, 'Still playing']), unpaused);
  await page.evaluate(() => document.getElementById('v').pause());

  // closing, and a reload
  await t.ui('.video-notes-head button[title="Close the notes"]').click();
  await t.wait(120);
  const closed = await n.shown();
  await page.reload();
  await x.ready();
  await page.locator('#head').click();
  const afterLoad = await n.shown().catch(() => false);
  await x.press('KeyN');
  await t.wait(150);
  check('[notes] the cross closes the panel; after a reload it is closed, and N shows the same four notes again', closed === false && afterLoad === false && (await n.rows()).length === 4 && (await n.rows())[3] === '[12:34] Exam hint\nknow the four levels', { closed, afterLoad, rows: await n.rows() });
  check('[notes] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ saved per page ═════ */
async function pages(check) {
  const t = await launch({ tools: ['video-notes'], route });
  const { page } = t;
  const x = helpers(t);
  const n = panel(t);
  await page.goto('http://learn.test/?lesson=2&utm_source=mail&fbclid=abc#part3');
  await x.ready();
  await page.locator('#head').click();
  await x.setTime(null, 61);
  await x.press('KeyN');
  await n.write('Lesson two');
  check('[pages] notes are saved under the page\'s address without tracking tags and without the part after "#", but with the part after "?"', J(Object.keys(n.store().pages)) === J(['http://learn.test/?lesson=2']) && n.store().pages['http://learn.test/?lesson=2'].title === 'Lecture 4: Proteins', n.store());
  await page.goto('http://learn.test/?lesson=2#elsewhere');
  await x.ready();
  await page.locator('#head').click();
  await x.press('KeyN');
  await t.wait(150);
  const same = await n.rows();
  await page.goto('http://learn.test/?lesson=3');
  await x.ready();
  await page.locator('#head').click();
  await x.press('KeyN');
  await t.wait(150);
  check('[pages] the same page with another "#" part shows its note; another page of the site shows none', J(same) === J(['[1:01] Lesson two']) && (await n.rows()).length === 0, { same, other: await n.rows() });

  // a site that changes its address without loading a new page
  await page.keyboard.press('Escape');
  await page.evaluate(() => history.pushState({}, '', '/?lesson=2'));
  await t.wait(1300);
  const moved = await n.rows();
  await page.evaluate(() => history.pushState({}, '', '/?lesson=3'));
  await t.wait(1300);
  await x.setTime(null, 7);
  await x.press('KeyN');
  await n.write('Lesson three');
  check('[pages] when a site changes its address by itself, the open panel follows within about a second, and a new note is saved under the new address', J(moved) === J(['[1:01] Lesson two']) && J(await n.rows()) === J(['[0:07] Lesson three']) && J(n.notes('http://learn.test/?lesson=3')) === J([[7, 'Lesson three']]), { moved, rows: await n.rows() });

  // YouTube: one video, one page of notes; times become links
  await page.goto('https://www.youtube.com/watch?v=abc123&t=30s&list=PL1&si=xyz');
  await x.ready();
  await page.locator('#head').click();
  await x.setTime(null, 754);
  await x.press('KeyN');
  await n.write('Active site');
  await x.setTime(null, 3723);
  await page.goto('https://www.youtube.com/watch?list=PL1&v=abc123');
  await x.ready();
  await page.locator('#head').click();
  await x.setTime(null, 65);
  await x.press('KeyN');
  await n.write('Lock and key');
  await t.ui('.video-notes-head button', { hasText: 'Copy all' }).click();
  await t.wait(150);
  const yt = '# How enzymes work - YouTube\nhttps://www.youtube.com/watch?v=abc123\n\n- [1:05](https://www.youtube.com/watch?v=abc123&t=65s) Lock and key\n- [12:34](https://www.youtube.com/watch?v=abc123&t=754s) Active site';
  check('[pages] on YouTube one video is one page of notes however its address is dressed up, and in "Copy all" every time is a link with &t=<seconds>s', J(n.notes('https://www.youtube.com/watch?v=abc123')) === J([[754, 'Active site'], [65, 'Lock and key']]) && clips(t).pop() === yt, [n.store().pages, clips(t).pop()]);

  // the menu: every page with notes, and Export
  await page.keyboard.press('Escape');
  const row = await t.expand('video-notes');
  const listed = await row.locator('.video-notes-pages .line').evaluateAll((els) => els.map((e) => Array.from(e.children).filter((c) => c.localName === 'span').map((c) => c.textContent).join(' | ')));
  check('[pages] the menu lists every page that has notes, newest first, with its title and how many', J(listed) === J(['How enzymes work - YouTubeyoutube.com/watch?v=abc123 | this page | 2', 'Lecture 4: Proteinslearn.test/?lesson=3 | 1', 'Lecture 4: Proteinslearn.test/?lesson=2 | 1']) && (await row.locator('.video-notes-pages .note').textContent()) === '4 notes on 3 pages' && (await row.locator('.video-notes-pages .line').first().locator('.video-notes-page').getAttribute('title')) === 'https://www.youtube.com/watch?v=abc123', listed);
  await t.shot('video-notes-menu.png');
  await row.locator('.acts [data-action="export"]').click();
  await t.wait(150);
  const all = yt + '\n\n\n# Lecture 4: Proteins\nhttp://learn.test/?lesson=3\n\n- [0:07] Lesson three\n\n\n# Lecture 4: Proteins\nhttp://learn.test/?lesson=2\n\n- [1:01] Lesson two\n';
  check('[pages] "Export all notes" copies the notes of every page, one after the other', (await row.locator('.acts [data-action="export"]').textContent()) === 'Export all notes' && clips(t).pop() === all && (await t.toasts()).includes('Copied the notes of 3 pages'), clips(t).pop());
  await t.row('video-notes').locator('.video-notes-pages .line', { hasText: 'lesson=2' }).locator('button[title="Delete every note for this page"]').click();
  await t.wait(150);
  const deleted = { pages: Object.keys(n.store().pages), toasts: await t.toasts() };
  await t.ui('.toast button', { hasText: 'Undo' }).click();
  await t.wait(150);
  check('[pages] the bin in that list deletes one page\'s notes, and "Undo" brings them back', J(deleted.pages) === J(['http://learn.test/?lesson=3', 'https://www.youtube.com/watch?v=abc123']) && deleted.toasts.some((s) => /^Deleted 1 note for Lecture 4: Proteins/.test(s)) && Object.keys(n.store().pages).length === 3 && J(n.notes('http://learn.test/?lesson=2')) === J([[61, 'Lesson two']]), deleted);
  await row.locator('.video-notes-pages .line', { hasText: 'lesson=3' }).locator('button[title="Open this page in a new tab"]').click();
  await t.wait(100);
  check('[pages] the link button opens that page in a new tab', J(t.events.filter((e) => e.type === 'tab').map((e) => e.url)) === J(['http://learn.test/?lesson=3']), t.events.filter((e) => e.type === 'tab'));
  // the button in the menu closes and opens the panel (it is open now)
  const btn = () => t.row('video-notes').locator('.acts [data-action="open"]');
  const first = { label: await btn().textContent(), on: await btn().evaluate((b) => b.classList.contains('on')), place: await n.place() };
  await btn().click();
  await t.wait(150);
  const closed = { shown: await n.shown(), label: await btn().textContent(), on: await btn().evaluate((b) => b.classList.contains('on')) };
  await btn().click();
  await t.wait(150);
  check('[pages] while the panel is open it sits beside Kit\'s menu, not under it, and the menu\'s button reads "Close the notes"; the button closes the panel and, as "Open the notes", opens it again', first.label === 'Close the notes' && first.on && first.place.right === 448 && closed.shown === false && closed.label === 'Open the notes' && !closed.on && (await n.shown()) && (await n.place()).right === 448, { first, closed, place: await n.place() });
  await t.closeMenu();

  // a note made in another tab shows up here
  await page.goto('http://learn.test/?lesson=2');
  await x.ready();
  await page.locator('#head').click();
  await x.press('KeyN');
  await t.wait(150);
  await page.keyboard.press('Escape');
  const tab2 = await t.context.newPage();
  await tab2.goto('http://learn.test/?lesson=2');
  await tab2.waitForTimeout(600);
  await tab2.locator('#head').click();
  await tab2.evaluate(() => { document.getElementById('v').currentTime = 20; });
  await tab2.waitForTimeout(300);
  await tab2.keyboard.press('KeyN');
  await tab2.waitForTimeout(200);
  await tab2.keyboard.type('From the other tab');
  await tab2.waitForTimeout(300);
  await tab2.keyboard.press('Enter');
  await tab2.waitForTimeout(300);
  await tab2.close();
  await page.bringToFront();
  await t.wait(200);
  check('[pages] a note saved in another tab shows up in the open panel here without a reload', J(await n.rows()) === J(['[0:20] From the other tab', '[1:01] Lesson two']), await n.rows());
  check('[pages] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ a video inside a frame ═════ */
async function frames(check) {
  for (const [name, path, keysOn] of [['a frame of the same site', 'same', true], ['a frame from another site', 'other', true], ['a frame from another site, with Video keys switched off', 'other', false]]) {
    const t = await launch({ tools: ['video-keys', 'video-notes'], route, GM: keysOn ? {} : { 'kit:settings': J({ v: 1, pausedSites: [], tools: { 'video-keys': { on: false } } }) } });
    const { page } = t;
    const x = helpers(t);
    const n = panel(t);
    const HERE = 'http://learn.test/' + path;
    const relays = () => t.saves.filter((s) => s.key === 'kit:relay').length;
    await page.goto(HERE);
    const f = await x.frame();
    await x.ready(f);
    await t.wait(300);
    await page.locator('#head').click();
    await x.setTime(f, 100);
    await x.forget();
    await x.forget(f);

    // from the top window
    await x.press('KeyN');
    await t.wait(150);
    const opened = { shown: await n.shown(), active: await n.active() };
    await f.evaluate(() => document.getElementById('v').play());
    await t.wait(200);
    await page.keyboard.type('From the top');
    await t.wait(400);
    const typing = { v: await x.video(f), stamp: await n.stamp() };
    await page.keyboard.press('Enter');
    await t.wait(400);
    const saved = { v: await x.video(f), notes: n.notes(HERE) };
    await f.evaluate(() => document.getElementById('v').pause());
    check('[frames] ' + name + ': N in the top window opens the notes; the note gets the time of the video in the frame, which is paused while you type and carries on after', opened.shown && opened.active.tag === 'TEXTAREA' && typing.stamp === '[1:40]' && typing.v.paused === true && saved.v.paused === false && J(saved.notes) === J([[100, 'From the top']]), { opened, typing, saved });
    await x.setTime(f, 300);
    await n.row('From the top').locator('.video-notes-go').click();
    await t.wait(250);
    check('[frames] ' + name + ': clicking the note takes the video in the frame back to that moment', (await x.video(f)).t === 100, await x.video(f));

    // from inside the frame
    await t.ui('.video-notes-head button[title="Close the notes"]').click();
    await x.setTime(f, 400);
    await f.locator('#pad').click({ position: { x: 4, y: 4 } });
    await x.forget();
    await x.forget(f);
    const r0 = relays();
    await x.press('KeyN');
    await t.wait(350);
    const inside = { shown: await n.shown(), active: await n.active(), relays: relays() - r0, heard: [await x.keys(), await x.keys(f)] };
    await page.keyboard.type('From inside');
    await t.wait(300);
    const stampIn = await n.stamp();
    await page.keyboard.press('Enter');
    await t.wait(350);
    const back = await page.evaluate(() => document.activeElement && document.activeElement.id);
    check('[frames] ' + name + ': N pressed inside the frame is handed up (through a saved value) and opens the notes in the top window with the cursor in the box; neither page hears the key', inside.shown && inside.active.tag === 'TEXTAREA' && inside.relays === 1 && J(inside.heard) === J([[], []]) && stampIn === '[6:40]', inside);
    check('[frames] ' + name + ': Enter saves the note and gives the keyboard back to the frame it came from', J(n.notes(HERE)) === J([[100, 'From the top'], [400, 'From inside']]) && back === 'player' && (await n.active()) === null, { notes: n.notes(HERE), back });
    if (keysOn) {
      await x.press('KeyD');
      await t.wait(150);
      check('[frames] ' + name + ': and the next key there is a video key again', (await x.video(f)).rate === 1.1 && (await x.keys(f)).length === 0, await x.video(f));
    }
    const r1 = relays();
    await x.press('Alt+Shift+KeyN');
    await t.wait(350);
    const shut = await n.shown();
    await x.press('Alt+Shift+KeyN');
    await t.wait(350);
    check('[frames] ' + name + ': Alt+Shift+N pressed inside the frame closes the panel and opens it again, and the frame\'s page hears none of it', shut === false && (await n.shown()) && relays() - r1 === 2 && (await x.keys(f)).length === 0, { shut, relays: relays() - r1, keys: await x.keys(f) });
    await page.keyboard.press('Escape');
    await f.locator('#inbox').click();
    await page.keyboard.type('n');
    await t.wait(150);
    check('[frames] ' + name + ': typed into a field inside the frame, n is a letter', (await f.locator('#inbox').inputValue()) === 'n' && (await n.active()) === null && n.notes(HERE).length === 2);

    // what must not open the panel or save a note
    await t.ui('.video-notes-head button[title="Close the notes"]').click();
    await t.wait(100);
    const s0 = t.saves.length;
    const junk = () => {
      const relay = { at: Date.now(), n: 'forged' + Math.random(), tool: 'video-notes', key: 'open', own: true };
      let sent = 0;
      for (const w of [window, parent, top]) {
        for (const m of [{ kitVideo: 'cmd', name: 'note', arg: 1, id: 'forged0001' }, { kitVideo: 'cmd', name: 'open', arg: null, id: 'forged0002' }, { kitVideo: 'note', text: 'made up', t: 5 }, { kitVideo: 'has', on: true, open: true }, { 'kit:relay': relay }, relay, JSON.stringify(relay), { kitNotes: 'open' }]) {
          try { w.postMessage(m, '*'); sent++; } catch (_) {}
        }
        try { w.dispatchEvent(new CustomEvent('kit:relay', { detail: relay })); sent++; } catch (_) {}
        try { w.localStorage.setItem('kit:relay', JSON.stringify(relay)); sent++; } catch (_) {}
      }
      for (const type of ['keydown', 'keyup']) for (const target of [window, document, document.body]) for (const init of [{ code: 'KeyN', key: 'n' }, { code: 'KeyN', key: 'N', altKey: true, shiftKey: true }]) { target.dispatchEvent(new KeyboardEvent(type, Object.assign({ bubbles: true, cancelable: true, composed: true }, init))); sent++; }
      return sent;
    };
    const sent = (await f.evaluate(junk)) + (await page.evaluate(junk));
    await t.wait(400);
    check('[frames] ' + name + ': ' + sent + ' made-up messages, events and key presses from the two pages open nothing and save nothing (no note, no hand-up, no setting)', sent > 40 && !(await n.shown()) && t.saves.length === s0 && n.notes(HERE).length === 2 && !(await x.menuShown()), { sent, saved: t.saves.slice(s0) });
    const said = (await x.msgs()).concat(await x.msgs(f));
    check('[frames] ' + name + ': the bridge\'s own messages hold numbers and true/false only: not a word of any note', said.filter((m) => /kitVideo/.test(m) && !/forged|made up|open/.test(m)).length >= 6 && oddMessages(said.filter((m) => !/forged|made up|"open"/.test(m))).length === 0 && !said.some((m) => /From the top|From inside/.test(m)), oddMessages(said.filter((m) => !/forged|made up|"open"/.test(m))));

    // hand-ups Kit itself would refuse (a page cannot write these at all; this plays Tampermonkey announcing one)
    await page.evaluate(() => window.__gmRemote('kit:relay', null, JSON.stringify({ at: Date.now() - 5000, n: 'stale1', tool: 'video-notes', key: 'open', own: true })));
    await page.evaluate(() => window.__gmRemote('kit:relay', null, JSON.stringify({ at: Date.now(), n: 'nokey1', tool: 'video-notes', key: 'export', own: true })));
    await page.evaluate(() => window.__gmRemote('kit:relay', null, JSON.stringify({ at: Date.now(), n: 'plain1', tool: 'video-notes', key: 'quick' })));
    await page.evaluate(() => window.__gmRemote('kit:relay', null, JSON.stringify({ at: Date.now(), n: 'other1', tool: 'video-keys', key: 'faster', own: true })));
    await t.wait(200);
    const speedNow = (await x.video(f)).rate;
    check('[frames] ' + name + ': a hand-up that is old, names something that is no shortcut, lacks the tool\'s own mark, or names a shortcut that was not declared for handing up is ignored', !(await n.shown()) && speedNow === (keysOn ? 1.1 : 1), { shown: await n.shown(), speedNow });
    check('[frames] ' + name + ': no uncaught errors', (await noErrors(t)) && (await noErrors(t, f)));
    await t.browser.close();
  }
}

/* ═════ a frame that lies ═════ */
async function liar(check) {
  // Kit is kept out of blank frames here (as Tampermonkey keeps out), so the frame's page is on its own.
  const t = await launch({ tools: ['video-notes'], route, blank: false });
  const { page } = t;
  const x = helpers(t);
  const n = panel(t);
  await page.goto('http://learn.test/liar2');
  await t.wait(300);
  await page.locator('#head').click();
  const stamps = [];
  for (const text of ['one', 'two', 'three']) {
    await x.press('KeyN');
    await t.wait(120);
    await page.keyboard.type(text);
    await t.wait(300);
    stamps.push(await n.stamp());
    await page.keyboard.press('Enter');
    await t.wait(300);
  }
  const saved = n.store().pages['http://learn.test/liar2'];
  check('[liar] a frame that claims a video and answers "what time is it" with text, or with a record full of text: nothing of it is shown or saved; the notes are saved without a time', J(stamps) === J(Array(3).fill('No video found: this note will have no time')) && J(saved.notes.map((z) => [z.t, z.text])) === J([[null, 'one'], [null, 'two'], [null, 'three']]) && !/img|onerror|fast/.test(J(n.store())) && J(await n.rows()) === J(['[no time] one', '[no time] two', '[no time] three']), { stamps, saved });
  check('[liar] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ the two keys ═════ */
async function keys(check) {
  const t = await launch({ tools: ['video-keys', 'video-notes'], route });
  const { page } = t;
  const x = helpers(t);
  const n = panel(t);
  await page.goto('http://learn.test/none');
  await t.wait(300);
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyN');
  await t.wait(120);
  check('[keys] on a page with no video N is the site\'s key: it is heard in full and nothing opens', J(await x.keys()) === J(heardAll(['KeyN'])) && !(await n.shown()), await x.keys());
  await x.forget();
  await x.press('Alt+Shift+KeyN');
  await t.wait(150);
  const opened = { shown: await n.shown(), active: await n.active(), keys: await x.keys() };
  await page.keyboard.type('No video here');
  await t.wait(800);
  const stamp = await n.stamp();
  await page.keyboard.press('Enter');
  await t.wait(800);
  check('[keys] Alt+Shift+N opens the notes on any page; without a video a note is saved without a time, and says so', opened.shown && opened.active.tag === 'TEXTAREA' && opened.keys.length === 0 && stamp === 'No video found: this note will have no time' && J(n.notes('http://learn.test/none')) === J([[null, 'No video here']]) && J(await n.rows()) === J(['[no time] No video here']), { opened, stamp, rows: await n.rows() });
  await x.forget();
  await x.press('KeyN');
  await t.wait(120);
  const again = { active: await n.active(), keys: await x.keys() };
  await page.keyboard.type('draft');
  await x.press('Alt+Shift+KeyN');
  await t.wait(150);
  const shut = { shown: await n.shown(), active: await n.active(), keys: await x.keys() };
  check('[keys] while the panel is open N puts the cursor in its box, video or not; and Alt+Shift+N closes the panel even while you are typing in it', again.active.tag === 'TEXTAREA' && again.keys.length === 0 && shut.shown === false && shut.active === null && shut.keys.length === 0, { again, shut });
  await x.press('Alt+Shift+KeyN');
  await t.wait(150);
  check('[keys] opened again, the half-typed text is still in the box', (await n.shown()) && (await n.box().inputValue()) === 'draft', await n.box().inputValue());
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await x.press('Alt+Shift+KeyN');

  // a field of the page
  await page.locator('#field').click();
  await page.keyboard.type('n');
  await x.forget();
  await x.press('Alt+Shift+KeyN');
  await t.wait(150);
  check('[keys] in a field of the page n is a letter, and Alt+Shift+N still opens the notes (and types nothing)', (await page.locator('#field').inputValue()) === 'n' && (await n.shown()) && (await x.keys()).length === 0, [await page.locator('#field').inputValue(), await x.keys()]);
  await page.keyboard.press('Escape');
  await t.wait(100);
  check('[keys] Esc in the note box gives the keyboard back to the field it came from', (await page.evaluate(() => document.activeElement.id)) === 'field' && (await n.active()) === null);
  await x.press('Alt+Shift+KeyN');

  // changing the keys
  let row = await t.expand('video-notes');
  check('[keys] its part of the menu lists the two shortcuts, the option and the switch for this site', J(await row.locator('.keychip').allTextContents()) === J(['Alt+Shift+N', 'N']) && (await row.locator('.tbody > .tset > .line').count()) === 7 /* 1.43.0: Pin to top and the count */, [await row.locator('.keychip').allTextContents(), await row.locator('.tbody > .tset > .line').count()]);
  await row.locator('.keychip').nth(0).click();
  await page.keyboard.press('Alt+Shift+KeyJ');
  await t.wait(120);
  await t.row('video-notes').locator('.keychip').nth(1).click();
  await page.keyboard.press('KeyM');
  await t.wait(120);
  await t.closeMenu();
  await page.goto('http://learn.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyN', 'Alt+Shift+KeyN');
  await t.wait(150);
  const old = { shown: await n.shown(), keys: await x.keys() };
  await x.press('KeyM');
  await t.wait(150);
  const byM = { shown: await n.shown(), active: await n.active() };
  await page.keyboard.press('Escape');
  await x.press('Alt+Shift+KeyJ');
  await t.wait(150);
  const hint = await t.ui('.video-notes-hint').evaluate((e) => Array.from(e.children).map((c) => c.textContent)).catch(() => null);
  check('[keys] both shortcuts can be changed (to Alt+Shift+J and M): the old keys are the site\'s again, the new ones work', t.settings().tools['video-notes'].keys.open.code === 'KeyJ' && t.settings().tools['video-notes'].keys.quick.code === 'KeyM' && old.shown === false && J(old.keys) === J(heardAll(['KeyN']).concat('keydown:KeyN', 'keyup:KeyN')) && byM.shown && byM.active.tag === 'TEXTAREA' && !(await n.shown()), { old, byM });
  await x.press('KeyM');
  await t.wait(150);
  const hint2 = await t.ui('.video-notes-hint').evaluate((e) => Array.from(e.children).map((c) => c.textContent));
  check('[keys] and the hints in the panel name the keys as they are now', J(hint2.slice(1)) === J(['M starts a note while a video is on the page.', 'Alt+Shift+J opens and closes this panel.']), { hint, hint2 });
  check('[keys] no uncaught errors', await noErrors(t));
  await t.browser.close();

  // on a Mac
  const u = await launch({ tools: ['video-notes'], route, platform: 'mac' });
  const y = helpers(u);
  const m = panel(u);
  await u.page.goto('http://learn.test/');
  await y.ready();
  await u.page.locator('#head').click();
  await y.forget();
  await y.press('Control+Shift+KeyN');
  await u.wait(150);
  const mac = { shown: await m.shown(), hint: await u.ui('.video-notes-hint').evaluate((e) => Array.from(e.children).map((c) => c.textContent)), caps: await u.ui('.video-notes-hint kbd').allTextContents() };
  await u.page.keyboard.press('Escape');
  await u.symbolKey('KeyN', '˜');
  await u.wait(150);
  const byOption = await m.shown();
  const chips = await (await u.expand('video-notes')).locator('.keychip').allTextContents();
  check('[keys] on a Mac the hints read well: "N starts a note…" and "⌃⇧N or ⌥⇧N opens and closes this panel", each key in its own cap', mac.shown && J(mac.hint.slice(1)) === J(['N starts a note while a video is on the page.', '⌃⇧N or ⌥⇧N opens and closes this panel.']) && J(mac.caps) === J(['N', '⌃⇧N', '⌥⇧N']) && J(chips) === J(['⌃⇧N or ⌥⇧N', 'N']), { mac, chips });
  check('[keys] on a Mac Control+Shift+N opens the notes and Option+Shift+N (which would type a symbol) closes them; the site hears neither', mac.shown && byOption === false && (await y.keys()).length === 0 && (await u.page.locator('#field').inputValue()) === '', { byOption, keys: await y.keys() });
  await u.browser.close();
}

/* ═════ switched off ═════ */
async function off(check) {
  const t = await launch({ tools: ['video-notes'], route });
  const { page } = t;
  const x = helpers(t);
  const n = panel(t);
  const pieces = () => page.evaluate(() => { const r = window.__kitRoot; return r ? r.querySelectorAll('.video-notes-panel, .layer').length : 0; });
  await page.goto('http://learn.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.setTime(null, 42);
  await x.press('KeyN');
  await n.write('Keep me');
  await x.press('KeyN');
  await page.evaluate(() => document.getElementById('v').play());
  await t.wait(150);
  await page.keyboard.type('unfinished');
  await t.wait(300);
  const paused = (await x.video()).paused;
  await t.toggleTool('video-notes');
  await t.closeMenu();
  await t.wait(300);
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyN', 'Alt+Shift+KeyN');
  await t.wait(150);
  check('[off] switched off while a note was being typed: the panel is gone from Kit\'s interface, the video that was paused for the note plays again, and N and Alt+Shift+N are the site\'s', paused === true && (await pieces()) === 0 && (await x.video()).paused === false && J(await x.keys()) === J(heardAll(['KeyN']).concat('keydown:KeyN', 'keyup:KeyN')) && t.settings().tools['video-notes'].on === false, { paused, pieces: await pieces(), v: await x.video(), keys: await x.keys() });
  await page.evaluate(() => document.getElementById('v').pause());
  check('[off] the notes themselves are kept', J(n.notes('http://learn.test/')) === J([[42, 'Keep me']]), n.store());
  await page.reload();
  await x.ready();
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyN');
  check('[off] it stays off after a reload', J(await x.keys()) === J(heardAll(['KeyN'])) && (await pieces()) === 0);
  await t.toggleTool('video-notes');
  await t.closeMenu();
  await page.locator('#head').click();
  await x.press('KeyN');
  await t.wait(150);
  const backOn = { shown: await n.shown(), rows: await n.rows() };
  await page.keyboard.press('Escape');
  const row = await t.expand('video-notes');
  await row.locator('.tbody .tset > .line', { hasText: 'Use on learn.test' }).locator('.sw').click();
  await t.wait(150);
  await t.closeMenu();
  await page.locator('#head').click();
  await x.forget();
  await x.press('KeyN');
  const siteOff = { keys: await x.keys(), pieces: await pieces() };
  await page.goto('http://other.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.press('KeyN');
  await t.wait(150);
  check('[off] switched on again it shows the kept note; switched off for one site, N is that site\'s key and the panel is gone there, while another site still has it', backOn.shown && J(backOn.rows) === J(['[0:42] Keep me']) && J(siteOff.keys) === J(heardAll(['KeyN'])) && siteOff.pieces === 0 && (await n.shown()) && (await n.rows()).length === 0, { backOn, siteOff });

  // off for the site in the address bar: N inside a frame from another site is not handed up
  await page.goto('http://learn.test/other');
  const f = await x.frame();
  await x.ready(f);
  await t.wait(300);
  await f.locator('#pad').click({ position: { x: 4, y: 4 } });
  await x.forget(f);
  const relays = t.saves.filter((s) => s.key === 'kit:relay').length;
  await x.press('KeyN', 'Alt+Shift+KeyN');
  await t.wait(300);
  check('[off] with the tool switched off for the site in the address bar, N and Alt+Shift+N pressed inside a frame from another site are that frame\'s own keys: nothing is handed up', J(await x.keys(f)) === J(heardAll(['KeyN']).concat('keydown:KeyN', 'keyup:KeyN')) && t.saves.filter((s) => s.key === 'kit:relay').length === relays && (await pieces()) === 0, await x.keys(f));
  check('[off] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ strict security settings ═════ */
async function strict(check) {
  const t = await launch({ tools: ['video-notes'], route });
  const { page } = t;
  const x = helpers(t);
  const n = panel(t);
  await page.goto('http://strict.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.setTime(null, 90);
  await x.press('KeyN');
  await n.write('On a strict page');
  const look = await page.evaluate(() => {
    const p = window.__kitRoot.querySelector('.video-notes-panel');
    const s = getComputedStyle(p);
    const at = getComputedStyle(p.querySelector('.video-notes-at'));
    return { display: s.display, position: s.position, width: s.width, radius: s.borderRadius, stamp: at.color };
  });
  await n.row('On a strict page').locator('.video-notes-go').click();
  await t.wait(200);
  check('[strict] on a page with strict security settings a note is saved, the panel is drawn with its own look, and a click on the note moves the video', J(n.notes('http://strict.test/')) === J([[90, 'On a strict page']]) && look.display === 'flex' && look.position === 'fixed' && look.width === '340px' && look.radius === '14px' && look.stamp === 'rgb(79, 209, 197)' && (await x.video()).t === 90, look);
  check('[strict] no uncaught errors', await noErrors(t));
  await t.browser.close();
}

/* ═════ Kit in a real separate world ═════ */
async function apart(check) {
  const t = await launch({ tools: ['video-keys', 'video-notes'], world: 'isolated', route });
  const { page } = t;
  const x = helpers(t);
  const k = t.kit;
  const stored = () => (t.data('video-notes') || { pages: {} }).pages;
  await page.goto('http://learn.test/');
  await x.ready();
  await page.locator('#head').click();
  await x.setTime(null, 754);
  await x.forget();
  await x.press('KeyN');
  await t.wait(150);
  const opened = { shown: await k.visible('.video-notes-panel'), active: await k.active() };
  await page.evaluate(() => document.getElementById('v').play());
  await t.wait(200);
  await page.keyboard.type('Seen from a separate world');
  await t.wait(350);
  const typing = { paused: (await x.video()).paused, stamp: await k.text('.video-notes-stamp') };
  await page.keyboard.press('Enter');
  await t.wait(350);
  const saved = { paused: (await x.video()).paused, rows: await k.texts('.video-notes-row .video-notes-go'), active: await k.active() };
  await page.evaluate(() => document.getElementById('v').pause());
  check('[apart] in a separate world N opens the notes with the cursor in the box, the note is stamped and the video paused while typing, and Enter saves it and lets the video carry on', opened.shown && opened.active.tag === 'TEXTAREA' && typing.paused === true && typing.stamp === '[12:34]' && saved.paused === false && J(saved.rows) === J(['[12:34]Seen from a separate world']) && saved.active === null && J((stored()['http://learn.test/'] || { notes: [] }).notes.map((z) => [z.t, z.text])) === J([[754, 'Seen from a separate world']]), { opened, typing, saved });
  await x.setTime(null, 10);
  await k.click('.video-notes-go');
  await t.wait(250);
  const jumped = (await x.video()).t;
  await k.click('.video-notes-head .b');
  await t.wait(150);
  check('[apart] a click on the note moves the video, and "Copy all" copies the Markdown', jumped === 754 && clips(t).pop() === '# Lecture 4: Proteins\nhttp://learn.test/\n\n- [12:34] Seen from a separate world', [jumped, clips(t).pop()]);
  await x.press('KeyN');
  await page.keyboard.type('dsx');
  await t.wait(250);
  const letters = { v: await x.video(), value: await k.value('.video-notes-write .video-notes-box') };
  await x.press('Alt+Shift+KeyN');
  await t.wait(150);
  check('[apart] letters typed in the note box are text and leave the video alone; Alt+Shift+N closes the panel from inside the box; the page heard nothing of any of it and cannot see into the panel', letters.value === 'dsx' && letters.v.rate === 1 && letters.v.t === 754 && !(await k.visible('.video-notes-panel')) && (await x.keys()).length === 0 && (await page.evaluate(() => { const h = document.querySelector('kit-ui'); return !!h && h.shadowRoot === null && h.textContent === '' && !document.documentElement.textContent.includes('separate world'); })), { letters, keys: await x.keys() });

  // a video in another site's frame: the stamp comes through the bridge
  await page.goto('http://learn.test/other');
  const f = await x.frame();
  await x.ready(f);
  await t.wait(300);
  await page.locator('#head').click();
  await x.setTime(f, 100);
  await x.press('KeyN');
  await t.wait(150);
  await page.keyboard.type('Through the bridge');
  await t.wait(400);
  const stamp = await k.text('.video-notes-stamp');
  await page.keyboard.press('Enter');
  await t.wait(350);
  await x.setTime(f, 5);
  await k.click('.video-notes-go');
  await t.wait(250);
  check('[apart] with the video in another site\'s frame the note gets that video\'s time, and a click on the note moves that video', stamp === '[1:40]' && J((stored()['http://learn.test/other'] || { notes: [] }).notes.map((z) => [z.t, z.text])) === J([[100, 'Through the bridge']]) && (await x.video(f)).t === 100, { stamp, v: await x.video(f) });
  check('[apart] no uncaught errors, in the page or in Kit\'s own world', await noErrors(t), [t.pageErrors, t.events.filter((e) => e.type === 'error')]);
  await t.browser.close();
}

/* ═════ how it reads in the Claude chat ═════ */
async function words(check) {
  const HOOK = { name: 'hook', code: "    window.__asst = { manual: asstManual, card: (block, a) => { const r = asstCheck(block, a); return r.ok ? r.label : 'NO: ' + r.why; }, help: (id) => tools.find((x) => x.id === id).help };\n" };
  const t = await launch({ tools: ['video-notes'], extra: [HOOK], route });
  const { page } = t;
  await page.goto('http://learn.test/');
  await t.wait(300);
  const lines = (await page.evaluate(() => window.__asst.manual())).split('\n').map((s) => s.trim());
  const want = [
    'TOOL video-notes "Video notes"',
    'Shortcut. Open or close the notes (open): Alt+Shift+N',
    'Shortcut. Start a note with one key, while a video is on the page (quick): N',
    'Option. Pause the video while I type a note (pause) = on  [value "true" for on, "false" for off]',
    'Action. Open or close the notes panel (open)',
    'Action. Copy the notes of every page (export)',
  ];
  check('[words] the manual sent to Claude lists the tool, its two shortcuts, its option and its two actions in plain words', want.every((w) => lines.includes(w)), want.filter((w) => !lines.includes(w)));
  const cards = await page.evaluate(() => [
    window.__asst.card('set', { tool: 'video-notes', option: 'pause', value: 'false' }),
    window.__asst.card('set', { tool: 'video-notes', key: 'open', combo: 'Alt+Shift+J' }),
    window.__asst.card('set', { tool: 'video-notes', key: 'quick', combo: 'none' }),
    window.__asst.card('run', { tool: 'video-notes', action: 'open' }),
    window.__asst.card('run', { tool: 'video-notes', action: 'export' }),
  ]);
  check('[words] and the chat\'s cards read as sentences', J(cards) === J(['Change Video notes: Pause the video while I type a note to off', 'Set Video notes: Open or close the notes to Alt+Shift+J', 'Remove the shortcut for Video notes: Start a note with one key, while a video is on the page', 'Run Video notes: Open or close the notes panel', 'Run Video notes: Copy the notes of every page']), cards);
  const help = await page.evaluate(() => window.__asst.help('video-notes'));
  const sentences = help.split(/(?<=[.?])\s+(?=[A-Z"])/).length;
  check('[words] its help text is two to six plain sentences with no exclamation mark, and does not name the keys that can be changed', sentences >= 2 && sentences <= 6 && !/!/.test(help) && !/Alt\+Shift|\bN\b/.test(help), { sentences, help });
  await t.browser.close();
}

/* ═════ pictures ═════ */
async function pictures(check) {
  const t = await launch({ tools: ['video-keys', 'video-notes'], route });
  const { page } = t;
  const x = helpers(t);
  const n = panel(t);
  await page.goto('http://learn.test/');
  await x.ready();
  await page.locator('#head').click();
  for (const [at, text] of [[42, 'Amino acids: 20 kinds, same backbone'], [318, 'Peptide bond = condensation reaction'], [754, 'Exam hint: know the four levels of structure'], [521, 'Alpha helix and beta sheet\n(both held by hydrogen bonds)']]) {
    await x.setTime(null, at);
    await x.press('KeyN');
    await page.keyboard.type(text.split('\n')[0]);
    for (const more of text.split('\n').slice(1)) {
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type(more);
    }
    await t.wait(250);
    await page.keyboard.press('Enter');
    await t.wait(250);
  }
  await x.setTime(null, 812);
  await t.wait(900);
  await x.press('KeyN');
  await page.keyboard.type('Quaternary = several chains');
  await t.wait(400);
  const fits = await page.evaluate(() => {
    const p = window.__kitRoot.querySelector('.video-notes-panel');
    const b = p.getBoundingClientRect();
    const inside = Array.from(p.querySelectorAll('.video-notes-row, .video-notes-box, .video-notes-head > *, .video-notes-hint')).every((e) => { const r = e.getBoundingClientRect(); return r.left >= b.left - 0.5 && r.right <= b.right + 0.5; });
    return { inside, onScreen: b.right <= window.innerWidth && b.bottom <= window.innerHeight && b.top >= 0, scroll: p.querySelector('.video-notes-list').scrollWidth <= p.querySelector('.video-notes-list').clientWidth };
  });
  check('[pictures] the notes panel with four notes and one being typed: everything fits inside it, and it fits in the window', (await n.rows()).length === 4 && (await n.stamp()) === '[13:32]' && fits.inside && fits.onScreen && fits.scroll, { fits, rows: await n.rows() });
  await t.shot('video-notes-panel.png');
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');

  // a narrow window
  await page.setViewportSize({ width: 420, height: 700 });
  await t.wait(200);
  const narrow = await n.place();
  await t.shot('video-notes-narrow.png');
  check('[pictures] in a narrow window the panel shrinks to fit', narrow.width <= 396 && narrow.right >= 12 && narrow.bottom >= 0, narrow);
  await page.setViewportSize({ width: 1280, height: 800 });

  // a video that fills the screen: nothing outside it can be typed in there, so a note leaves full screen first
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.id = 'fs';
    b.textContent = 'Full screen';
    b.onclick = () => document.getElementById('v').requestFullscreen().catch(() => {});
    document.body.append(b);
  });
  await t.ui('.video-notes-head button[title="Close the notes"]').click();
  await page.locator('#fs').click();
  await t.wait(500);
  const full = await page.evaluate(() => document.fullscreenElement === document.getElementById('v'));
  await x.press('KeyN');
  await t.wait(500);
  const out = { full: await page.evaluate(() => !!document.fullscreenElement), shown: await n.shown(), active: await n.active() };
  await n.write('Typed after leaving full screen');
  check('[pictures] with the video full screen, N leaves full screen, opens the panel and puts the cursor in the box, so the note can be typed', full && out.full === false && out.shown && !!out.active && out.active.tag === 'TEXTAREA' && (await n.rows()).includes('[13:32] Typed after leaving full screen'), { full, out, rows: await n.rows() });
  check('[pictures] no uncaught errors', await noErrors(t), [t.pageErrors, await page.evaluate(() => window.__errors)]);
  await t.browser.close();
}

(async () => {
  const results = { pass: 0, fail: 0 };
  const check = (name, ok, detail) => {
    results[ok ? 'pass' : 'fail']++;
    console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (!ok && detail !== undefined ? '   -> ' + JSON.stringify(detail) : ''));
  };
  const parts = { notes, pages, frames, liar, keys, off, strict, apart, words, pictures };
  const only = process.argv[2];
  if (only && !parts[only]) throw new Error('no such part: ' + only + ' (' + Object.keys(parts).join(', ') + ')');
  for (const name of Object.keys(parts)) if (!only || only === name) await parts[name](check);
  console.log('\n' + results.pass + ' / ' + (results.pass + results.fail) + ' checks passed');
  process.exit(results.fail ? 1 : 0);
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
