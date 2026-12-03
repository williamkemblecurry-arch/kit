// Grab all files.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/grab-files.test.js
// Saving goes through the harness's stand-in for GM_download, which writes each request down in t.events. The Canvas
// pages and their data feed are made up here (learn.school.test); no real Canvas site is reached.
const { launch } = require('./harness');

const KEYS = `<script>window.__keys = []; for (const t of ['keydown','keyup']) window.addEventListener(t, (e) => window.__keys.push(e.code), true);</script>`;
const DOCS = `<!doctype html><html><head><meta charset="utf-8"><title>Week 1</title></head><body>
<h1>Week 1</h1>
<a href="/docs/syllabus.pdf">Course syllabus</a>
<a href="/docs/syllabus.pdf#page=2">Syllabus, page 2</a>
<a href="https://cdn.files.test/w1/slides-final.pptx?v=3">Lecture one.pptx</a>
<a href="/dl/a1b2.xlsx" download="Grades sheet.xlsx">Spreadsheet</a>
<a href="/files/Reading%20list.docx">Download</a>
<a href="/get?id=5">Not a file</a>
<a href="mailto:someone@files.test">Write to us</a>
<a href="/pics/map.png">Campus map</a>
<a href="/media/talk.mp4">Talk</a>
${KEYS}</body></html>`;
const CANVAS = (course) => `<!doctype html><html><head><meta charset="utf-8"><title>Course</title><meta name="csrf-token" content="t0k3n"></head><body>
<div id="application"><h1>Course ${course}</h1>
<a href="/courses/${course}/files/101?wrap=1">Week 1 slides.pdf</a>
<a href="https://learn.school.test/courses/${course}/files/102/download">Reading list</a>
<a href="/courses/${course}/files/101/download">Week 1 slides.pdf</a>
<a href="/courses/${course}/files">Files</a>
<a href="/handout.docx">Handout</a>
</div>${KEYS}</body></html>`;
// Outlook on the web, made up: an email list beside the reading pane, the open email's attachment tiles (each with
// a "More actions" menu, built when pressed, as Outlook does), a "Download all" button and a link in the email's text.
const TILE = (name, size, cloud) => `<div role="option"><div title="${name}">${name}</div><div>${size}</div><button aria-label="More actions" data-n="${name}"${cloud ? ' data-cloud="1"' : ''}>v</button></div>`;
const OUTLOOK = `<!doctype html><html><head><meta charset="utf-8"><title>Mail</title></head><body>
<div role="navigation"><div role="option" aria-label="Older email"><div title="Other mail.pdf">Other mail.pdf</div><button aria-label="More actions" data-n="Other mail.pdf">v</button></div></div>
<div id="ReadingPaneContainerId">
<div class="head"><span>Plans for report.pdf</span><button aria-label="Reply">Reply</button><button aria-label="More actions">...</button></div>
<div role="listbox" aria-label="file attachments">${TILE('Q3 report.pdf', '245 KB')}${TILE('Budget 2027.xlsx', '1.2 MB')}${TILE('Shared deck.pptx', 'Shared from OneDrive', 1)}${TILE('Photo 1.jpeg', '2 MB')}</div>
<button>Show all 5 attachments</button><button>Download all</button>
<div class="body"><p>See <a href="/docs/notes.docx">the notes</a>.</p></div>
</div>
<script>
window.__dl = []; window.__zip = 0; window.__opened = [];
const TILE = ${TILE.toString()};
document.addEventListener('click', (e) => {
  const named = e.target.closest('[role=option] [title]');
  if (named) return window.__opened.push(named.title);
  const b = e.target.closest('button');
  if (!b) return;
  if (b.textContent === 'Download all') return window.__zip++;
  if (/^Show all/.test(b.textContent)) {
    b.remove();
    return setTimeout(() => document.querySelector('[role=listbox]').insertAdjacentHTML('beforeend', TILE('Photo 2.jpeg', '3 MB') + TILE('Contract.docx', '80 KB')), 300);
  }
  if (b.getAttribute('aria-label') !== 'More actions' || !b.dataset.n) return;
  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  for (const w of b.dataset.cloud ? ['Preview', 'Open in browser'] : ['Preview', 'Download', 'Save to OneDrive']) {
    const m = document.createElement('button');
    m.setAttribute('role', 'menuitem');
    m.textContent = w;
    m.onclick = () => { if (w === 'Download') window.__dl.push(b.dataset.n); menu.remove(); };
    menu.append(m);
  }
  setTimeout(() => document.body.append(menu), 150);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('[role=menu]').forEach((m) => m.remove()); });
</script>${KEYS}</body></html>`;
const json = (data, extra) => Object.assign({ contentType: 'application/json', body: typeof data === 'string' ? data : JSON.stringify(data) }, extra || {});
const API = 'https://learn.school.test/api/v1/courses/42/';
const asked = []; // every request the browser made: { host, path, accept }

(async () => {
  const t = await launch({
    tools: ['grab-files'],
    route: (url, request) => {
      asked.push({ host: url.hostname, path: url.pathname + url.search, accept: request.headers().accept || '' });
      if (url.hostname === 'outlook.office.com') return url.pathname.startsWith('/mail') ? OUTLOOK : null;
      if (url.hostname === 'files.test') return url.pathname === '/class/week1.html' ? DOCS : null;
      if (url.hostname !== 'learn.school.test') return null;
      const p = url.pathname;
      if (p === '/courses/42' || p === '/courses/43') return CANVAS(p.slice(9));
      if (p === '/api/v1/courses/42/modules') {
        if (url.searchParams.get('page') === '2') return json([{ id: 2, items: [{ type: 'File', content_id: 104, title: 'Quiz', url: 'https://other.test/api/v1/courses/42/files/104' }] }]);
        return json('while(1);' + JSON.stringify([{ id: 1, items: [
          { type: 'File', content_id: 101, title: 'Slides', url: API + 'files/101' },
          { type: 'Page', title: 'Introduction', url: API + 'pages/intro' },
          { type: 'File', content_id: 103, title: 'Lab', url: API + 'files/103' },
        ] }]), { headers: { Link: '<' + API + 'modules?include[]=items&per_page=50&page=2>; rel="next", <' + API + 'modules?page=1>; rel="first"' } });
      }
      if (p === '/api/v1/courses/42/files/101') return json({ id: 101, display_name: 'Week 1 slides.pdf', url: 'https://learn.school.test/files/101/download?download_frd=1&verifier=a', size: 5000 });
      if (p === '/api/v1/courses/42/files/103') return json('while(1);' + JSON.stringify({ id: 103, display_name: '<img src=x onerror="window.__pwned=1">lab.pdf', url: 'https://learn.school.test/files/103/download?download_frd=1&verifier=b', size: 2202009 }));
      if (p === '/api/v1/courses/43/modules') return json('while(1);[{"id":9,"items":[{"type":"Page","title":"Welcome"}]}]');
      if (p === '/api/v1/courses/43/files') return { status: 403, contentType: 'application/json', body: '{"status":"unauthorized"}' };
      return null;
    },
  });
  const { page } = t;
  const until = async (fn, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await fn()) return true;
      await t.wait(50);
    }
    return false;
  };
  const rows = () =>
    page.evaluate(() =>
      Array.from(window.__kitRoot.querySelectorAll('.grab-row')).map((r) => ({
        name: r.querySelector('.grab-name').textContent,
        hint: (r.querySelector('.grab-hint') || {}).textContent || '',
        tag: r.querySelector('.tag').textContent,
        url: r.title,
        on: r.querySelector('input').checked,
      }))
    );
  const txt = (sel) => t.ui(sel).textContent().catch(() => '');
  const downloads = () => t.events.filter((e) => e.type === 'download');
  const tick = (name) => t.ui('.grab-row', { hasText: name }).locator('input').click();

  await page.goto('https://files.test/class/week1.html');
  await t.wait(200);

  // 1. the shortcut lists the document links, with names, types and hints, once per address
  await page.keyboard.press('Alt+Shift+KeyG');
  await t.wait(200);
  let r = await rows();
  t.check('the shortcut lists document links once each: name from download, link text or address; type; hint; all ticked',
    JSON.stringify(r.map((x) => [x.name, x.tag, x.hint, x.on])) === JSON.stringify([
      ['syllabus.pdf', 'pdf', 'Course syllabus', true], ['Lecture one.pptx', 'pptx', '', true], ['Grades sheet.xlsx', 'xlsx', 'Spreadsheet', true], ['Reading list.docx', 'docx', 'Download', true],
    ]) && (await txt('.grab-count')) === '4 of 4 ticked' && (await txt('.grab-save')) === 'Save 4 files' && !(await page.evaluate(() => window.__keys.includes('KeyG'))),
    { r, keys: await page.evaluate(() => window.__keys) });

  // 2. pictures, audio and video come in with the option, and go again
  await t.ui('.grab-media').click();
  await t.wait(150);
  const withMedia = (await rows()).map((x) => x.name);
  const saved = t.settings().tools['grab-files'].opts.media;
  await t.ui('.grab-media').click();
  await t.wait(150);
  t.check('the pictures, audio and video option adds those links, is saved, and takes them out again',
    withMedia.length === 6 && withMedia.includes('map.png') && withMedia.includes('talk.mp4') && saved === true && (await rows()).length === 4,
    { withMedia, saved, after: await rows() });

  // 3. save the ticked ones, one at a time; the second fails, and can be opened in a tab instead
  await tick('Lecture one.pptx');
  await page.evaluate(() => {
    // the stand-in reads this twice for a failed save (once to decide, once for the reason): reads 2 and 3 are the second file
    let n = 0;
    Object.defineProperty(window, '__downloadFails', { configurable: true, get: () => (++n === 2 || n === 3 ? 'Forbidden' : '') });
  });
  const button = await txt('.grab-save');
  await t.ui('.grab-save').click();
  const times = [];
  const seen = new Set();
  await until(async () => {
    while (times.length < downloads().length) times.push(Date.now());
    seen.add(await txt('.grab-progress'));
    return /^Saved/.test(await txt('.grab-progress'));
  }, 6000);
  const d = downloads();
  const fails = await txt('.grab-fails');
  await t.ui('.grab-open').click();
  await t.wait(150);
  const tabs = t.events.filter((e) => e.type === 'tab').map((e) => e.url);
  t.check('Save goes through the ticked files one at a time with progress; a failure is listed and opens in a tab',
    button === 'Save 3 files' && JSON.stringify(d.map((x) => x.name)) === JSON.stringify(['syllabus.pdf', 'Grades sheet.xlsx', 'Reading list.docx']) &&
      d[0].url === 'https://files.test/docs/syllabus.pdf' && times[1] - times[0] >= 380 && times[2] - times[1] >= 380 && seen.has('Saving 2 of 3…') &&
      (await txt('.grab-progress')) === 'Saved 2 of 3 files, 1 failed.' && fails.startsWith('Grades sheet.xlsx: Forbidden') && JSON.stringify(tabs) === JSON.stringify(['https://files.test/dl/a1b2.xlsx']),
    { button, d, times, seen: [...seen], progress: await txt('.grab-progress'), fails, tabs });

  // 4. Stop ends it after the file being saved
  await page.evaluate(() => delete window.__downloadFails);
  await t.ui('.grab-all').click();
  const before = downloads().length;
  await t.ui('.grab-save').click();
  await until(() => downloads().length > before, 3000);
  await t.ui('.grab-stop').click();
  await t.wait(1500);
  const stopped = await txt('.grab-progress');
  t.check('Stop ends the saving after the current file and says how far it got',
    downloads().length - before === 1 && /^Stopped\. Saved 1 of 4 files\. 3 not tried\.$/.test(stopped) && (await t.ui('.grab-save').isVisible()) && !(await t.ui('.grab-stop').isVisible()),
    { count: downloads().length - before, stopped });

  // 5. Canvas: file links are saved from their download address; the course's files come from Canvas's feed
  await page.goto('https://learn.school.test/courses/42');
  await t.wait(200);
  await page.keyboard.press('Alt+Shift+KeyG');
  await t.wait(200);
  const fromPage = await rows();
  asked.length = 0;
  await t.ui('.grab-load').click();
  await until(async () => /^Found/.test(await txt('.grab-status')), 5000);
  r = await rows();
  const byName = (n) => r.find((x) => x.name === n) || {};
  const api = asked.filter((x) => x.path.startsWith('/api/'));
  t.check('Canvas: links rewritten to the download address; Load reads every page of the modules (while(1); stripped), same site only, names shown as text',
    JSON.stringify(fromPage.map((x) => [x.name, x.url])) === JSON.stringify([
      ['Week 1 slides.pdf', 'https://learn.school.test/courses/42/files/101/download?download_frd=1'],
      ['Reading list', 'https://learn.school.test/courses/42/files/102/download?download_frd=1'],
      ['handout.docx', 'https://learn.school.test/handout.docx'],
    ]) && r.length === 5 && (await txt('.grab-status')) === 'Found 3 files in this course, 2 of them new to the list.' &&
      byName('<img src=x onerror="window.__pwned=1">lab.pdf').url === 'https://learn.school.test/files/103/download?download_frd=1&verifier=b' &&
      byName('<img src=x onerror="window.__pwned=1">lab.pdf').hint === '2.1 MB · from the course modules' &&
      byName('Quiz').url === 'https://learn.school.test/courses/42/files/104/download?download_frd=1' && byName('Quiz').hint === 'from the course modules' &&
      asked.every((x) => x.host === 'learn.school.test') && api.length === 4 && api.every((x) => x.accept === 'application/json') && api.some((x) => x.path.includes('page=2')) &&
      (await page.evaluate(() => window.__kitRoot.querySelectorAll('.grab-panel img').length === 0 && window.__pwned === undefined)),
    { fromPage, r, status: await txt('.grab-status'), asked });
  await t.shot('grab-files-panel.png');

  // 6. a course whose modules have no files, and whose file list is closed: said quietly, nothing breaks
  await page.goto('https://learn.school.test/courses/43');
  await t.wait(200);
  await page.keyboard.press('Alt+Shift+KeyG');
  await t.wait(200);
  await t.ui('.grab-load').click();
  await until(async () => (await txt('.grab-status')).length > 0 && !(await txt('.grab-load')).startsWith('Loading'), 5000);
  t.check('a 403 on the course file list is handled quietly with a plain message',
    (await txt('.grab-status')) === 'The course modules list no files, and this course\'s file list is closed to students.' && (await rows()).length === 3 &&
      (await t.toasts()).length === 0 && (await txt('.grab-load')) === 'Load every file in this course',
    { status: await txt('.grab-status'), toasts: await t.toasts() });

  // 7. Outlook on the web: the open email's attachments are listed (not other emails', not the header's menu)
  await page.goto('https://outlook.office.com/mail/inbox/id/AAMk1');
  await t.wait(200);
  await page.keyboard.press('Alt+Shift+KeyG');
  await until(async () => /Kit pressed/.test(await txt('.grab-mail')), 4000);
  r = await rows();
  const mailNote = await txt('.grab-mail');
  t.check('Outlook: "Show all 5 attachments" is pressed first; the attachments are listed with name, type and size, pictures left out and counted',
    JSON.stringify(r.map((x) => [x.name, x.tag, x.hint, x.on])) === JSON.stringify([
      ['Q3 report.pdf', 'pdf', '245 KB · attachment of the open email', true], ['Budget 2027.xlsx', 'xlsx', '1.2 MB · attachment of the open email', true],
      ['Shared deck.pptx', 'pptx', 'attachment of the open email', true], ['Contract.docx', 'docx', '80 KB · attachment of the open email', true], ['notes.docx', 'docx', 'the notes', true],
    ]) && (await t.ui('.grab-outlook').isVisible()) &&
      mailNote === 'Kit pressed Outlook\'s "Show all 5 attachments" to list every attachment. 2 picture, audio or video attachments are left out. Tick "Include pictures, audio and video" below to list them.',
    { r, mailNote });

  // 7b. with pictures included, the JPEG attachments are listed too, then left out again
  await t.ui('.grab-media').click();
  await t.wait(200);
  const pics = (await rows()).filter((x) => x.tag === 'jpeg').map((x) => x.name);
  const picNote = await txt('.grab-mail');
  await t.ui('.grab-media').click();
  await t.wait(200);
  t.check('Outlook: with "Include pictures, audio and video" on, the picture attachments are listed',
    JSON.stringify(pics) === JSON.stringify(['Photo 1.jpeg', 'Photo 2.jpeg']) && !/left out/.test(picNote) && (await rows()).length === 5,
    { pics, picNote, after: await rows() });

  // 8. saving uses each attachment's own Outlook menu; one without Download is named, with Outlook's Download all offered
  await tick('notes.docx');
  const dlBefore = downloads().length;
  await t.ui('.grab-save').click();
  await until(async () => /^Saved/.test(await txt('.grab-progress')), 10000);
  const ofails = await txt('.grab-fails');
  const olState = await page.evaluate(() => ({ dl: window.__dl, menus: document.querySelectorAll('[role=menu]').length }));
  const zipShown = await t.ui('.grab-zip').isVisible();
  await t.ui('.grab-zip').click();
  await t.ui('.grab-view').click();
  await t.wait(150);
  const opened = await page.evaluate(() => window.__opened);
  t.check('Outlook: ticked attachments are saved through More actions, Download; a failure is said plainly, can be opened in Outlook, and Download all is offered',
    JSON.stringify(olState.dl) === JSON.stringify(['Q3 report.pdf', 'Budget 2027.xlsx', 'Contract.docx']) && olState.menus === 0 && downloads().length === dlBefore &&
      (await txt('.grab-progress')) === 'Saved 3 of 4 files, 1 failed.' && ofails.startsWith('Shared deck.pptx: its Outlook menu has no Download') &&
      ofails.includes('Open it in Outlook') && JSON.stringify(opened) === JSON.stringify(['Shared deck.pptx']) &&
      zipShown && !ofails.includes('null') && (await t.ui('.grab-open').count()) === 0 && (await page.evaluate(() => window.__zip)) === 1,
    { olState, progress: await txt('.grab-progress'), ofails, zipShown, opened });

  // 9. another email opened: Look again lists its attachments
  await page.evaluate(() => {
    document.querySelector('[role=listbox]').replaceChildren();
    document.querySelector('[role=listbox]').insertAdjacentHTML('beforeend', '<div role="option"><div title="Minutes.docx">Minutes.docx</div><div>12 KB</div><button aria-label="More actions" data-n="Minutes.docx">v</button></div>');
  });
  await t.ui('.grab-again').click();
  await t.wait(150);
  t.check('Outlook: Look again lists the attachments of the email that is open now',
    JSON.stringify((await rows()).map((x) => x.name)) === JSON.stringify(['Minutes.docx', 'notes.docx']), { r: await rows() });
  await t.shot('grab-files-outlook.png');

  // 10. switched off: the panel goes, and the key is the site's
  await t.toggleTool('grab-files');
  await t.closeMenu();
  await page.evaluate(() => (window.__keys = []));
  await page.keyboard.press('Alt+Shift+KeyG');
  await t.wait(200);
  t.check('switched off: no panel, and the key reaches the site',
    t.settings().tools['grab-files'].on === false && (await t.ui('.grab-panel').count()) === 0 && (await page.evaluate(() => window.__keys.includes('KeyG'))),
    { panels: await t.ui('.grab-panel').count(), keys: await page.evaluate(() => window.__keys) });

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
