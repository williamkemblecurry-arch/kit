// Kit 1.45.0: Spell fixer.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/spell-fix.test.js
// The page is a stand-in for a Google Docs document, built the way Docs' own pieces work: menus along the top that
// open on mouse down, a "Spelling and grammar" panel with Accept and Ignore buttons that act on mouse up, and a
// "Find and replace" box that counts matches ("1 of 1"). The document is a string; window.__doc() reads it.
const { launch } = require('./harness');

const TEXT = 'I went to teh store and bougth some bread.\nIt was recieved well by teh family. She has went home.\n';
// The panel's suggestions in order; "has went" is grammar.
const ITEMS = [['teh', 'the'], ['bougth', 'bought'], ['recieved', 'received'], ['teh', 'the'], ['has went', 'has gone']];
const PAGE = (items) => `<!doctype html><html><head><meta charset="utf-8"><title>Trip notes - Google Docs</title>
<style>body{font:14px sans-serif;margin:0} #docs-menubar{display:flex;gap:6px;padding:6px;background:#eee} .menu-button{padding:2px 6px;cursor:default}
.goog-menu{position:absolute;background:#fff;border:1px solid #999;padding:4px 0;min-width:220px} .goog-menuitem{padding:4px 12px;display:flex;justify-content:space-between}
[role=dialog]{position:fixed;right:20px;top:60px;width:300px;background:#fff;border:1px solid #888;padding:10px} .jfk-button{display:inline-block;border:1px solid #666;padding:3px 8px;margin:4px}
#doc{padding:20px;white-space:pre-wrap}</style></head><body>
<div id="docs-menubar"><div class="menu-button goog-control" id="docs-edit-menu">Edit</div><div class="menu-button goog-control" id="docs-tools-menu">Tools</div></div>
<div id="doc"></div>
<script>
let text = ${JSON.stringify(TEXT)};
const items = ${JSON.stringify(items)};
let at = 0, pos = 0, sel = null;
window.__doc = () => text; window.__sel = () => sel; window.__keys = [];
window.addEventListener('keydown', (e) => window.__keys.push(e.code), true);
const draw = () => { document.getElementById('doc').textContent = text; };
draw();
const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
// A Docs-style button: acts on mouse up after a mouse down on it.
const btn = (label, fn) => { const b = mk('div', 'goog-inline-block jfk-button', label); b.setAttribute('role', 'button'); let down = false;
  b.addEventListener('mousedown', () => (down = true)); b.addEventListener('mouseup', () => { if (down) { down = false; fn(); } }); return b; };
function closeMenus() { document.querySelectorAll('.goog-menu').forEach((m) => m.remove()); }
function menu(x, entries) { const m = mk('div', 'goog-menu'); m.setAttribute('role', 'menu'); m.style.left = x + 'px'; m.style.top = '30px';
  for (const [label, fn, accel] of entries) { const it = mk('div', 'goog-menuitem'); it.setAttribute('role', 'menuitem');
    it.append(mk('span', 'goog-menuitem-label', label)); if (accel) it.append(mk('span', 'goog-menuitem-accel', accel));
    it.addEventListener('mouseup', () => fn(it)); m.append(it); } document.body.append(m); return m; }
document.getElementById('docs-tools-menu').addEventListener('mousedown', () => { closeMenus();
  menu(60, [['Spelling and grammar', (it) => { menu(290, [['Spelling and grammar check', () => { closeMenus(); spell(); }, 'Ctrl+Alt+X'], ['Show spelling suggestions', () => {}]]); }]]); });
document.getElementById('docs-edit-menu').addEventListener('mousedown', () => { closeMenus(); menu(10, [['Undo', () => {}, 'Ctrl+Z'], ['Find and replace', () => { closeMenus(); find(); }, 'Ctrl+H']]); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

// The spelling panel: each suggestion in turn, at the next place in the text.
let panel = null;
function spell() {
  if (!panel) { panel = mk('div', 'docs-spellgrammar-dialog'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Spelling and grammar'); document.body.append(panel); }
  const body = [mk('div', 'title', 'Spelling and grammar')];
  const it = items[at];
  if (!it) body.push(mk('div', '', 'No spelling or grammar suggestions'));
  else {
    const row = mk('div'); row.append('Change ', mk('span', 'orig', it[0]), ' to ', mk('span', 'docs-spellgrammar-suggestion', it[1]));
    row.querySelector('.orig').style.textDecoration = 'line-through';
    body.push(row, btn('Accept', () => { const i = text.indexOf(it[0], pos); text = text.slice(0, i) + it[1] + text.slice(i + it[0].length); pos = i + it[1].length; draw(); at++; setTimeout(spell, 60); }),
      btn('Ignore', () => { pos = text.indexOf(it[0], pos) + it[0].length; at++; setTimeout(spell, 60); }));
  }
  panel.replaceChildren(...body);
}
// Find and replace: counts matches of the Find box; Next selects the current one, Replace changes it.
function find() {
  const d = mk('div', 'modal-dialog'); d.setAttribute('role', 'dialog');
  const f = mk('input'); f.setAttribute('aria-label', 'Find'); const r = mk('input'); r.setAttribute('aria-label', 'Replace with');
  const cnt = mk('span', 'count', ''); const mc = mk('div', 'cb'); mc.setAttribute('role', 'checkbox'); mc.setAttribute('aria-checked', 'false');
  mc.addEventListener('mouseup', () => mc.setAttribute('aria-checked', mc.getAttribute('aria-checked') === 'true' ? 'false' : 'true'));
  const x = mk('div', 'modal-dialog-title-close'); x.setAttribute('aria-label', 'Close'); x.setAttribute('role', 'button'); x.textContent = '×';
  x.addEventListener('mouseup', () => d.remove());
  const n = () => { const s = f.value; if (!s) return 0; let k = 0, i = -1; while ((i = text.indexOf(s, i + 1)) >= 0) k++; return k; };
  const upd = () => { const k = n(); cnt.textContent = f.value ? (k ? '1 of ' + k : '0 of 0') : ''; };
  f.addEventListener('input', upd);
  const lab = mk('label'); lab.append(mc, ' Match case');
  d.append(mk('div', 'title', 'Find and replace'), x, f, cnt, r, lab,
    btn('Next', () => { const i = text.indexOf(f.value); sel = i >= 0 ? text.slice(i, i + f.value.length) : null; }),
    btn('Replace', () => { const i = text.indexOf(f.value); if (i >= 0) { text = text.slice(0, i) + r.value + text.slice(i + f.value.length); draw(); } upd(); }));
  window.__mc = mc;
  document.body.append(d);
}
</script></body></html>`;

(async () => {
  let items = ITEMS;
  const t = await launch({
    tools: ['spell-fix'],
    route: (url) =>
      /\/export$/.test(url.pathname) ? { body: TEXT, contentType: 'text/plain' } : url.hostname === 'docs.google.com' ? PAGE(items) : url.hostname === 'news.test' ? '<p>Hello</p>' : null,
  });
  const { page, check } = t;
  const DOC = 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit';
  const KEY = 'docs.google.com/document/d/1AbCdEfGhIjKlMnOp';
  const doc = () => page.evaluate(() => window.__doc());
  const list = () => ((t.data('spell-fix') || {}).docs || {})[KEY];
  const lastToast = async () => ((await t.toasts()) || []).slice(-1)[0] || '';

  // 1. The shortcut opens the panel through the Tools menu and accepts every spelling suggestion; grammar is skipped.
  await page.goto(DOC);
  await t.wait(300);
  await page.keyboard.press('Alt+Shift+KeyO');
  await t.wait(400);
  const pill = await t.ui('.spell-fix-pill').textContent().catch(() => '');
  await page.waitForFunction(() => /No spelling/.test((document.querySelector('[role=dialog]') || {}).textContent || ''), null, { timeout: 15000 });
  await t.wait(600);
  const after = await doc();
  const toast = await lastToast();
  check(
    'the shortcut opens Docs\' spelling panel from the Tools menu, accepts the 4 spelling suggestions, skips the grammar one and says so; the progress line had a Stop button; the key never reached the page',
    after === 'I went to the store and bought some bread.\nIt was received well by the family. She has went home.\n' &&
      /Fixed 4 words\. See the list in Kit to undo any\. Skipped 1 grammar suggestion\./.test(toast) && /Stop/.test(pill) &&
      (await t.ui('.spell-fix-pill').count()) === 0 && !(await page.evaluate(() => window.__keys.includes('KeyO'))),
    { after, toast, pill }
  );

  // 2. The list: saved per document with the words around each change, shown newest first in the menu.
  const saved = list();
  const row = await t.expand('spell-fix');
  const shown = await row.locator('.spell-fix-words').allTextContents();
  check(
    'each change is saved for this document with the words around it and listed newest first as "old → new"',
    saved && saved.title === 'Trip notes' && saved.items.length === 4 && saved.items[3].before === 'received well by ' && saved.items[3].after === ' family. She has' &&
      saved.items[0].before === 'I went to ' && saved.items[0].after === ' store and bought' && shown[0] === 'teh → the' && shown[3] === 'teh → the' && shown[1] === 'recieved → received' &&
      /…received well by the family\. She has…/.test(await row.locator('.spell-fix-item').first().textContent()),
    { saved, shown }
  );
  await t.shot('spell-fix-list.png');

  // 3. Undo one: the second "the" goes back to "teh" at its own place (found through Find and replace with the words
  // around it), the item is marked undone, and Match case is put back. Show selects a spot.
  await row.locator('.spell-fix-item').first().locator('button', { hasText: 'Undo' }).click();
  await page.waitForFunction(() => /by teh family/.test(window.__doc()), null, { timeout: 8000 });
  await t.wait(500);
  const undone = await doc();
  check(
    'Undo changes that one word back at the right place, marks it undone, and leaves Find and replace closed and Match case as it was',
    undone === 'I went to the store and bought some bread.\nIt was received well by teh family. She has went home.\n' && list().items[3].undone === true &&
      list().items[0].undone === false && (await page.evaluate(() => !document.querySelector('.modal-dialog') && window.__mc.getAttribute('aria-checked') === 'false')) &&
      /Changed "the" back to "teh"/.test(await lastToast()),
    { undone, items: list().items }
  );
  const row2 = await t.expand('spell-fix');
  await row2.locator('.spell-fix-item', { hasText: 'bougth' }).locator('button', { hasText: 'Show' }).click();
  await page.waitForFunction(() => window.__sel() === 'the store and bought some bread.', null, { timeout: 8000 }).catch(() => {});
  check('Show finds and selects the spot of a change, with the words around it', (await page.evaluate(() => window.__sel())) === 'the store and bought some bread.', await page.evaluate(() => window.__sel()));

  // 4. "Spelling only" off accepts grammar too; a document with nothing left says so; a page that is not a document says so.
  const st = t.settings();
  st.tools['spell-fix'] = Object.assign(st.tools['spell-fix'] || {}, { opts: { spellingOnly: false } });
  t.GM['kit:settings'] = JSON.stringify(st);
  items = [['has went', 'has gone']];
  await page.reload();
  await t.wait(300);
  const row3 = await t.expand('spell-fix');
  await row3.locator('button', { hasText: 'Fix all spelling' }).click();
  await page.waitForFunction(() => /No spelling/.test((document.querySelector('[role=dialog]') || {}).textContent || ''), null, { timeout: 10000 });
  await t.wait(600);
  const g = await doc();
  const gToast = await lastToast();
  items = [];
  await page.reload();
  await t.wait(300);
  await page.keyboard.press('Alt+Shift+KeyO');
  await t.wait(2500);
  const none = await lastToast();
  check(
    'with "Spelling only" off the grammar suggestion is accepted and listed; with nothing left Kit says there is nothing to fix',
    /She has gone home/.test(g) && /Fixed 1 word\./.test(gToast) && list().items.length === 5 && list().items[4].orig === 'has went' && /Nothing to fix/.test(none),
    { g, gToast, none }
  );

  // 5. Switched off, it leaves nothing behind and the key goes to the page.
  await t.toggleTool('spell-fix');
  await t.closeMenu();
  await page.keyboard.press('Alt+Shift+KeyO');
  await t.wait(300);
  check('switched off: no progress line, and the key reaches the page', (await t.ui('.spell-fix-pill').count()) === 0 && (await page.evaluate(() => window.__keys.includes('KeyO'))));

  await t.done();
})();
