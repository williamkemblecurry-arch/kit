// Shared by test/vanish.test.js and test/vanish-kit.test.js: the test server's answers, and the small helpers that
// look at the Hide and edit tool's pieces inside Kit's closed interface (through the harness's kit= selector).
const { PAGE, page2, CALENDAR, NEWS } = require('./vanish-pages');

const route = (u) => {
  if (u.pathname === '/frame.html') return '<body style="margin:0;background:#99c;font:14px system-ui;padding:20px">framed promo</body>';
  if (u.hostname === 'feed.test') return page2(u);
  if (u.hostname === 'canvas.test') return u.pathname.startsWith('/news') ? NEWS : CALENDAR;
  const headers = {};
  if (u.hostname === 'strict.test') headers['Content-Security-Policy'] = "default-src 'none'; script-src 'unsafe-inline'; style-src 'self'; frame-src 'self'; connect-src 'self'; require-trusted-types-for 'script'";
  return { body: PAGE, headers };
};

// The helpers every part uses, for one launched browser.
function helpers(t) {
  const { page } = t;
  const kit = (fn, arg) => page.evaluate(fn, arg); // inside it, window.__kitRoot is Kit's closed interface
  const x = {};
  x.disp = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).display : 'missing'; }, sel);
  x.vis = (sel) => page.evaluate((s) => getComputedStyle(document.querySelector(s)).visibility, sel);
  x.css = (sel, prop) => page.evaluate(([s, p]) => { const e = document.querySelector(s); return e ? getComputedStyle(e)[p] : 'missing'; }, [sel, prop]);
  x.store = () => t.data('vanish') || { sites: {} };
  x.rules = (host = 'shop.test') => (x.store().sites[host] || { rules: [] }).rules;
  x.words = (host = 'feed.test') => (x.store().sites[host] || {}).words || [];
  x.away = async () => { await page.mouse.move(5, 5); await page.waitForTimeout(90); };
  x.chip = () => kit(() => window.__kitRoot.querySelector('.vanish-chip').textContent);
  x.seg = () => kit(() => Array.from(window.__kitRoot.querySelectorAll('.vanish-seg .vanish-sg')).map((e) => e.textContent + (e.classList.contains('on') ? '*' : '')));
  x.hover = async (sel, dx = 0.5, dy = 0.5) => {
    const b = await page.locator(sel).first().boundingBox();
    await page.mouse.move(b.x + b.width * dx, b.y + b.height * dy, { steps: 3 });
    await page.waitForTimeout(60);
    return b;
  };
  x.clickAt = async (sel, dx = 0.5, dy = 0.5, shift) => { const b = await x.hover(sel, dx, dy); if (shift) await page.keyboard.down('Shift'); await page.mouse.click(b.x + b.width * dx, b.y + b.height * dy); if (shift) await page.keyboard.up('Shift'); await page.waitForTimeout(90); };
  x.hasUi = () => page.evaluate(() => !!document.querySelector('kit-ui'));
  x.barShown = () => kit(() => { const r = window.__kitRoot; const b = r && r.querySelector('.vanish-bar'); return !!b && !b.hidden; });
  x.menuShown = () => kit(() => { const r = window.__kitRoot; const m = r && r.querySelector('.menu'); return !!m && !m.hidden; });
  // Kit's menu is open AND this tool's part of it is expanded: what "the Vanish menu is open" has become
  x.sectionShown = () => kit(() => { const r = window.__kitRoot; const m = r && r.querySelector('.menu'); const row = r && r.querySelector('.tool[data-tool="vanish"]'); return !!m && !m.hidden && !!row && row.classList.contains('open') && !!row.querySelector('.vanish-panel'); });
  x.panelKey = () => page.keyboard.press('Alt+Shift+KeyH');
  // the shortcut opens the menu; H inside the menu turns hide mode on
  x.pickKey = async () => { await x.panelKey(); await page.waitForTimeout(60); await page.keyboard.press('KeyH'); await page.waitForTimeout(40); };
  x.menuMode = async (key) => { if (!(await x.menuShown())) { await x.panelKey(); await page.waitForTimeout(70); } await page.keyboard.press(key); await page.waitForTimeout(80); };
  x.mainBox = () => kit(() => { const b = window.__kitRoot.querySelector('.vanish-box.main'); if (!b || b.style.display === 'none') return null; const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  x.boxCount = () => kit(() => Array.from(window.__kitRoot.querySelectorAll('.vanish-boxes > .vanish-box:not(.poof)')).filter((b) => b.style.display === 'block').length);
  x.toasts = () => kit(() => { const r = window.__kitRoot; return r ? Array.from(r.querySelectorAll('.toast')).map((el) => el.firstChild.textContent) : []; });
  x.toastBtn = (label) => t.ui('.toast button', { hasText: label }).last();
  x.menuNames = () => page.evaluate(() => window.__menu.map((m) => m.name));
  x.runCommand = (name) => page.evaluate((n) => window.__menu.find((m) => m.name === n).fn(), name);
  x.siteKeys = () => page.evaluate(() => window.__pageKeys.filter((k) => !/^(Alt|Shift|Control|Meta)/.test(k)));
  x.hiddenIds = () => page.evaluate(() => Array.from(document.querySelectorAll('.post, #lonely')).filter((e) => getComputedStyle(e).display === 'none').map((e) => e.id).sort().join(','));
  x.fits = () => kit(() => { const bar = window.__kitRoot.querySelector('.vanish-bar'); const b = bar.getBoundingClientRect(); return Array.from(bar.querySelectorAll('.vanish-r1 > *, .vanish-r2 > *')).filter((e) => e.getBoundingClientRect().width > 0).every((e) => { const r = e.getBoundingClientRect(); return r.left >= b.left - 0.5 && r.right <= b.right + 0.5; }) && b.right <= window.innerWidth; });
  x.tool = (label) => t.ui('.vanish-tools .b', { hasText: label });
  x.visibleTools = () => kit(() => Array.from(window.__kitRoot.querySelectorAll('.vanish-tools .b')).filter((b) => !b.hidden).map((b) => b.textContent));
  x.modeTag = () => t.ui('.vanish-bar .vanish-mode').textContent();
  // the buttons Kit draws at the top of this tool's part of the menu (they took the place of Vanish's own four)
  x.act = (id) => t.row('vanish').locator('.acts [data-action="' + id + '"]');
  x.actOn = (id) => x.act(id).evaluate((b) => b.classList.contains('on'));
  x.actText = (id) => x.act(id).locator('span').first().textContent();
  x.rowOf = (text) => t.ui('.vanish-row', { hasText: text });
  // Kit's own switch for this tool on this site: it took the place of Vanish's "Pause on this site"
  x.siteSwitch = () => t.row('vanish').locator('.tbody .line', { hasText: 'Use on ' }).locator('.sw');
  x.wordIn = t.ui('.vanish-wordrow input');
  x.addIn = t.ui('.vanish-addrow input');
  // The browser's own color chooser, worked by keyboard (real input): move the choice until it changes, then accept it.
  x.chooseColor = async (label) => {
    await x.tool(label).click();
    await page.waitForTimeout(450);
    const ghost = t.ui('.vanish-ghost');
    const before = await ghost.inputValue();
    for (let i = 0; i < 40 && (await ghost.inputValue()) === before; i++) { await page.keyboard.press(i % 2 ? 'ArrowRight' : 'ArrowDown'); await page.waitForTimeout(70); }
    for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(30); }
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
    return { before, picked: await ghost.inputValue() };
  };
  x.rgb = (hex) => 'rgb(' + [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ') + ')';
  return x;
}


module.exports = { route, helpers, PAGE, page2 };
