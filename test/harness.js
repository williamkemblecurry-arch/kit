// Shared test harness: runs the built script in headless Chrome with stand-ins for Tampermonkey's GM_* functions.
//
//   const { launch } = require('./harness');
//   const t = await launch({ tools: ['clean-links'], route: (url, request) => '<html>…</html>' });
//   await t.page.goto('http://shop.test/');
//   t.check('name', condition, detailShownOnFailure);
//   await t.done();          // prints the tally, closes the browser, exits non-zero on any failure
//
// route(url, request) returns a string of HTML, or { body, contentType, status, headers }, or null for a 404.
// What the stand-ins record is in t.events (in Node, survives navigation):
//   { type: 'clip', text } { type: 'tab', url } { type: 'notify', title, text } { type: 'download', url, name } { type: 'menu', name }
//   { type: 'api', url, method, headers, body, timeout, anonymous }   every GM_xmlhttpRequest, exactly as the script asked for it
//   { type: 'element', tag, text }                every GM_addElement (text: the first 300 characters of its textContent)
//   { type: 'error', message }                    an uncaught error in the script's own world (isolated mode only)
// t.GM is the saved-values store (same for every site, like Tampermonkey's). Seed it before goto() to test old data.
// t.saves lists every GM_setValue as { key, at }.
// Tabs and frames: open a second tab with  const other = await t.context.newPage();  it runs the same script on the
// same saved values. A value saved by the script in one frame or tab is announced to the script in every other frame
// and tab (GM_addValueChangeListener, with "remote" true). This works in the ordinary page world (not with sandbox
// or world: 'isolated').
//   platform: 'mac' | 'windows'   what the browser says it is (navigator.platform); the default is Linux
//   blank: false           the script is not run inside blank frames (about:blank, srcdoc), as Tampermonkey does not
//   t.cdp()                the page's debugging session, for what Playwright's keyboard cannot send
//   t.symbolKey(code, text, mods)   one real key press that carries text of its own, the way a Mac sends
//                          Option+Shift+K as the key K with the text "" (mods: { alt, shift, ctrl, meta })
//   t.dragText(from, to)   drags what is selected at one point ({ x, y }) and drops it at another: a real drag, made
//                          through the debugging protocol alone. Gives back the text it carried, or null
//
// GM_xmlhttpRequest is answered by the same route callback: it is called as route(new URL(theAddress), request) where
// request.gm is true and request.method() / .headers() (lower-case names) / .postData() describe what was asked for.
// Besides the usual results it may return { fail: true } (no connection) or add { delay: ms }. Like the real thing, it is
// not held back by the page's own security rules. Set window.__gmMaxTimeout (ms) in the page to make requests give up sooner.
// A streamed answer: return { status, chunks: ['…', '…'], gap: ms } and each chunk is delivered in turn through onprogress
// (responseText is everything so far), then onload. With hang: true the answer never ends (until it is aborted);
// with drop: true the connection breaks after the last chunk (onerror instead of onload).
// GM_xmlhttpRequest returns { abort() }, which stops delivery and calls onabort, as Tampermonkey's does.
//
// More launch options (all optional):
//   sandbox: true          the GM_* functions are visible to the script only, not to the page (as in Tampermonkey)
//   without: ['GM_addElement']   pretend the script manager lacks these functions
//   extra: [{ name, code }]      extra tool sources built into the script for this test only (see build.js)
//   world: 'isolated'      run the script in a real separate JavaScript world (see "Two worlds" below)
//   gmInfo: { script: { version, updateURL } }   a GM_info for the script, as Tampermonkey gives (none by default)
//   hook: false            page world only: do not remember Kit's root for the kit= selector (use t.kit instead)
//
// KIT'S INTERFACE IS CLOSED. It lives in a closed shadow root, which neither the page nor Playwright can look into.
// The script is tested as shipped (no test code in it), so the harness has two ways in of its own:
//
// 1. The kit= selector (page world, the default). Before Kit loads, the harness wraps Element.prototype.attachShadow in
//    the test page and remembers the root Kit makes (it is still made closed: host.shadowRoot stays null). A selector
//    engine named "kit" looks inside that root:
//      t.ui('.menu .tool')                 a Playwright locator, same as page.locator('kit=.menu .tool')
//      t.ui('.tool.custom', { hasText })   locator options work; chain .locator(...) for anything inside
//      page.evaluate(() => window.__kitRoot.querySelector(...))    inside evaluate, use window.__kitRoot
//    Never write page.locator('kit-ui …') or document.querySelector('kit-ui').shadowRoot: both find nothing now.
//
// 2. t.kit (both worlds). It reaches the closed root through the browser's debugging protocol and looks at it from a
//    world of the harness's own, so it needs no hook and never runs in the page's world:
//      await t.kit.count(sel, q)  .text(sel, q)  .texts(sel, q)  .value(sel, q)  .attr(sel, name, q)  .visible(sel, q)
//      await t.kit.rect(sel, q)            scrolls it into view, returns { x, y, width, height }
//      await t.kit.click(sel, q)  .dblclick(sel, q)  .fill(sel, text, q)  .choose(sel, value, q)    real mouse and keys
//      await t.kit.active()                { tag, cls, type } of the box with the cursor, or null
//      await t.kit.root((root, arg, find) => …, arg)   run a function with Kit's root, in the harness's world
//      await t.kit.world((arg) => …, arg)              run a function in the world Kit itself runs in
//      await t.kit.page((arg) => …, arg)               run a function in the page's own world (plays the page; unlike
//                                                      page.evaluate it puts nothing of Playwright's into the page)
//      await t.kit.handRoot('name')        puts Kit's root at window[name] in the PAGE's world (to play an attacker)
//    q narrows the match: { text: 'contains', nth: 0 | 'last', within: { sel, text, nth } }.
//
// REAL INPUT ONLY. Kit ignores every event a script made up. Playwright's click, dblclick, type, press and fill send
// real input. selectOption and dispatchEvent do not, so:
//      await t.choose(locator, value)      changes a <select> with the keyboard (one real "change" event)
//      await t.setClipboard(text)          puts text on the clipboard; then press Control+V for a real paste
//
// QUESTION BOXES. Kit asks about tools for other websites with the browser's own confirm() box.
//      t.answer(true)                      scripts the answer to the next box (OK); t.answer(false) is Cancel
//      t.dialogs                           every box so far: { type, text, answer, scripted }. Unscripted boxes are cancelled.
//
// TWO WORLDS. With world: 'isolated' the stand-ins and the script are started through the debugging protocol in a
// separate JavaScript world named "kit" (what "@sandbox DOM" asks Tampermonkey for). page.evaluate then plays the
// page: it cannot see Kit's variables or the GM_* functions. Locators cannot see into Kit there (nor in the page
// world with hook: false), so drive it with t.kit and the keyboard. t.openMenu, t.closeMenu, t.expand, t.toggleTool
// and t.toasts work either way; t.expand then returns the row's selector instead of a locator.
const { chromium, selectors } = require('playwright');
const path = require('path');
const fs = require('fs');
const { build } = require('../build.js');

const GM_NAMES = ['GM_getValue', 'GM_setValue', 'GM_addValueChangeListener', 'GM_removeValueChangeListener', 'GM_registerMenuCommand', 'GM_unregisterMenuCommand', 'GM_setClipboard', 'GM_openInTab', 'GM_notification', 'GM_download', 'GM_xmlhttpRequest', 'GM_addElement', 'GM_info'];

// The stand-ins play the part of Tampermonkey's own code, which a page cannot interfere with. So before the page runs
// anything they take their own copies of the built-ins they need, and use nothing else where a saved value or a
// request passes through. They are made on a private object G; the caller decides who gets to see them.
const shim = (errorsToNode) => `const G = {};
{
  const apply = Reflect.apply;
  const XHR = XMLHttpRequest;
  const xOpen = XHR.prototype.open;
  const xSend = XHR.prototype.send;
  const xText = Object.getOwnPropertyDescriptor(XHR.prototype, 'responseText').get;
  const listen = EventTarget.prototype.addEventListener;
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const hasOwn = Object.prototype.hasOwnProperty;
  const keysOf = Object.keys;
  const later = setTimeout;
  const never = clearTimeout;
  const json = (o) => apply(stringify, undefined, [o]);
  const call = (method, url, body) => { const x = new XHR(); apply(xOpen, x, [method, url, false]); apply(xSend, x, [body || null]); return apply(xText, x, []); };
  const ev = (o) => { try { call('POST', '/__gm_event', json(o)); } catch (e) {} };
  G.GM_getValue = (k, d) => { const all = apply(parse, undefined, [call('GET', '/__gm') || '{}']); return apply(hasOwn, all, [k]) ? all[k] : d; };
  G.GM_setValue = (k, v) => { call('POST', '/__gm', json({ __proto__: null, k, v })); };
  // Saved values changed in ANOTHER tab: Node tells every other open page by calling window.__gmRemote there
  // (see "tabs" in launch). A change made in this same tab is not announced; Kit only listens for the other kind.
  const watchers = [];
  let watchId = 0;
  G.GM_addValueChangeListener = (k, fn) => { const i = ++watchId; watchers.push({ i, k, fn }); return i; };
  G.GM_removeValueChangeListener = (i) => { for (let n = watchers.length - 1; n >= 0; n--) if (watchers[n].i === i) watchers.splice(n, 1); };
  G.__gmRemote = (k, before, now) => { for (const w of watchers.slice()) if (w.k === k) { try { w.fn(k, before, now, true); } catch (e) {} } };
  window.__menu = [];
  let id = 0;
  G.GM_registerMenuCommand = (name, fn) => { const i = ++id; window.__menu.push({ id: i, name, fn }); return i; };
  G.GM_unregisterMenuCommand = (i) => { window.__menu = window.__menu.filter((m) => m.id !== i); };
  G.GM_setClipboard = (text) => ev({ type: 'clip', text: String(text) });
  G.GM_openInTab = (url) => ev({ type: 'tab', url: String(url) });
  G.GM_notification = (o) => ev({ type: 'notify', title: o && o.title, text: o && o.text });
  // Set window.__downloadFails = 'reason' in a test page to make downloads fail.
  G.GM_download = (o) => { ev({ type: 'download', url: String(o.url), name: o.name }); setTimeout(() => (window.__downloadFails ? o.onerror && o.onerror({ error: window.__downloadFails }) : o.onload && o.onload()), 20); };
  // Requests go to Node, which records them and asks the test's route callback for the answer.
  G.GM_xmlhttpRequest = (d) => {
    let done = false;
    let timer = 0;
    const finish = (name, arg) => { if (done) return; done = true; apply(never, window, [timer]); if (typeof d[name] === 'function') d[name](arg); };
    let limit = d.timeout || 1e9;
    if (window.__gmMaxTimeout && window.__gmMaxTimeout < limit) limit = window.__gmMaxTimeout;
    if (limit < 1e9) timer = apply(later, window, [() => finish('ontimeout', {}), limit]);
    const headers = { __proto__: null };
    const given = d.headers || {};
    const names = apply(keysOf, Object, [given]);
    for (let i = 0; i < names.length; i++) headers[names[i]] = given[names[i]];
    const x = new XHR();
    apply(xOpen, x, ['POST', '/__gm_xhr', true]);
    const drip = (r) => {
      let sofar = '';
      let n = 0;
      const step = () => {
        if (done) return;
        if (n < r.chunks.length) {
          sofar += r.chunks[n++];
          if (typeof d.onprogress === 'function') d.onprogress({ status: r.status, readyState: 3, responseText: sofar });
          timer2 = apply(later, window, [step, r.gap || 30]);
        } else if (r.drop) finish('onerror', {});
        else if (!r.hang) finish('onload', { status: r.status, responseText: sofar });
      };
      step();
    };
    let timer2 = 0;
    apply(listen, x, ['load', () => { let r = null; try { r = apply(parse, undefined, [apply(xText, x, [])]); } catch (e) {} if (!r || r.fail) finish('onerror', {}); else if (r.chunks) drip(r); else finish('onload', { status: r.status, responseText: r.responseText }); }]);
    apply(listen, x, ['error', () => finish('onerror', {})]);
    apply(xSend, x, [json({ __proto__: null, method: d.method || 'GET', url: '' + d.url, headers, data: d.data === undefined ? null : d.data, timeout: d.timeout, anonymous: d.anonymous })]);
    return { abort: () => { apply(never, window, [timer2]); finish('onabort', {}); } };
  };
  G.GM_addElement = (a, b, c) => {
    const parent = typeof a === 'string' ? null : a;
    const tag = parent ? b : a;
    const props = (parent ? c : b) || {};
    const el = document.createElement(tag);
    ev({ type: 'element', tag: String(tag), text: String(props.textContent || '').slice(0, 300) });
    for (const k of Object.keys(props)) { if (k in el) el[k] = props[k]; else el.setAttribute(k, props[k]); }
    (parent || document.documentElement).appendChild(el);
    return el;
  };
  window.__errors = [];
  const note = (message) => { window.__errors.push(message); ${errorsToNode ? "ev({ type: 'error', message });" : ''} };
  window.addEventListener('error', (e) => note(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => note('rejection: ' + String(e.reason && e.reason.message || e.reason)));
}`;

// Remembers the root Kit makes, for the kit= selector. Kit still makes it closed.
const HOOK = `(() => {
  const real = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function attachShadow(init) {
    const root = real.apply(this, arguments);
    if (this.localName === 'kit-ui') { window.__kitRoot = root; window.__kitRootMode = init && init.mode; }
    return root;
  };
})();`;

let engine = null;
const kitEngine = () =>
  (engine =
    engine ||
    selectors.register('kit', () => ({
      query(root, selector) {
        const r = window.__kitRoot;
        return r ? r.querySelector(selector) : null;
      },
      queryAll(root, selector) {
        const r = window.__kitRoot;
        return r ? Array.from(r.querySelectorAll(selector)) : [];
      },
    })));

// Runs inside the browser (it is sent there as text): the elements in Kit's root that match q.
const FIND = `function find(root, q) {
  if (!root) return [];
  let base = [root];
  if (q.within) base = find(root, q.within).slice(0, 1);
  let list = [];
  for (const b of base) list = list.concat(Array.from(b.querySelectorAll(q.sel)));
  if (q.text !== undefined) list = list.filter((el) => (el.textContent || '').includes(q.text));
  if (q.nth === 'last') return list.slice(-1);
  if (typeof q.nth === 'number') return list.slice(q.nth, q.nth + 1);
  return list;
}`;

async function launch(opts) {
  opts = opts || {};
  const isolated = opts.world === 'isolated';
  const built = build(opts.tools || opts.extra ? Object.assign({}, opts.tools ? { only: opts.tools } : {}, opts.extra ? { extra: opts.extra } : {}) : undefined);
  // Tampermonkey does not run scripts inside blank frames; with blank: false neither does the harness.
  const script = opts.blank === false ? `if (!/^(about:|javascript:)/i.test(location.href)) {\n${built}\n}` : built;
  const GM = opts.GM || {};
  // Since 1.43.0 the tools that work by themselves sit in a menu section that starts closed. The older suites expect
  // every tool's row in view, so in tests the section starts open, unless a test sets kit:menu-bg itself ('false').
  if (!Object.prototype.hasOwnProperty.call(GM, 'kit:menu-bg')) GM['kit:menu-bg'] = 'true';
  const events = [];
  const saves = [];
  await kitEngine();
  const browser = await chromium.launch();
  const context = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, acceptDownloads: true }, opts.context || {}));
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const without = opts.without || [];
  // As in Tampermonkey: the GM_* functions are names inside the script's own scope. The page cannot see them.
  // gmInfo: { script: { version, updateURL } } gives the script a GM_info, as Tampermonkey does (left out by default).
  const info = opts.gmInfo ? 'G.GM_info = ' + JSON.stringify(opts.gmInfo) + ';' : '';
  const sealed = `(() => {\n${shim(isolated)}\n${info}\n${without.map((n) => 'delete G.' + n + ';').join('')}\n${isolated ? 'window.__gmRemote = G.__gmRemote;' : ''}\nconst { ${GM_NAMES.join(', ')} } = G;\n${script}\n})();`;
  if (!isolated) {
    if (opts.hook !== false) await context.addInitScript(HOOK);
    if (opts.sandbox) await context.addInitScript(sealed);
    else {
      await context.addInitScript(`(() => {\n${shim(false)}\n${info}\nfor (const k of Object.keys(G)) window[k] = G[k];\n${without.map((n) => 'delete window.' + n + ';').join('')}\n})();`);
      await context.addInitScript(script);
    }
  }
  await context.route('**/*', async (route) => {
    const request = route.request();
    const u = new URL(request.url());
    if (u.pathname === '/__gm') {
      if (request.method() === 'POST') {
        const { k, v } = JSON.parse(request.postData());
        const before = GM[k];
        GM[k] = v;
        saves.push({ key: k, at: Date.now() });
        // Tabs and frames: every other frame of every open page is told that the value changed (page world only).
        let from = null;
        try {
          from = request.frame(); // the frame whose script saved it is the one that is not told
        } catch (_) {}
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(GM) });
        if (!isolated) {
          for (const p of context.pages()) {
            for (const f of p.frames()) {
              if (f !== from) f.evaluate(([key, a, b]) => typeof window.__gmRemote === 'function' && window.__gmRemote(key, a, b), [k, before === undefined ? null : before, v]).catch(() => {});
            }
          }
        }
        return;
      }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(GM) });
    }
    if (u.pathname === '/__gm_event') {
      events.push(JSON.parse(request.postData()));
      return route.fulfill({ body: 'ok' });
    }
    if (u.pathname === '/__gm_xhr') {
      const d = JSON.parse(request.postData());
      events.push({ type: 'api', url: d.url, method: d.method, headers: d.headers, body: d.data, timeout: d.timeout, anonymous: d.anonymous });
      const low = {};
      for (const k of Object.keys(d.headers || {})) low[k.toLowerCase()] = String(d.headers[k]);
      const asked = { gm: true, method: () => d.method, url: () => d.url, headers: () => low, postData: () => d.data };
      let res = null;
      try {
        res = opts.route ? await opts.route(new URL(d.url), asked) : null;
      } catch (_) {
        res = { fail: true };
      }
      if (res === null || res === undefined) res = { status: 404, body: 'not found' };
      if (typeof res === 'string') res = { body: res };
      if (res.delay) await new Promise((r) => setTimeout(r, res.delay));
      const answer = res.fail ? { fail: true } : Array.isArray(res.chunks) ? { status: res.status || 200, chunks: res.chunks, gap: res.gap, hang: !!res.hang, drop: !!res.drop } : { status: res.status || 200, responseText: typeof res.body === 'string' ? res.body : JSON.stringify(res.body === undefined ? '' : res.body) };
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(answer) }).catch(() => {});
    }
    let res = opts.route ? await opts.route(u, request) : null;
    if (res === null || res === undefined) return route.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html><title>404</title>not found' });
    if (typeof res === 'string') res = { body: res };
    return route.fulfill({ status: res.status || 200, contentType: res.contentType || 'text/html', headers: res.headers || {}, body: res.body });
  });
  const page = await context.newPage();
  if (opts.platform === 'mac' || opts.platform === 'windows') {
    // What the browser says it is. Kit reads navigator.platform once, at the start of every page.
    const mac = opts.platform === 'mac';
    const s0 = await context.newCDPSession(page);
    await s0.send('Emulation.setUserAgentOverride', { userAgent: mac ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36' : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', platform: mac ? 'MacIntel' : 'Win32' });
  }
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  // Question boxes: answered as scripted with t.answer(), otherwise cancelled. Every one is written down.
  const dialogs = [];
  const answers = [];
  page.on('dialog', async (d) => {
    const scripted = answers.length > 0;
    const yes = scripted ? answers.shift() : false;
    dialogs.push({ type: d.type(), text: d.message(), answer: yes, scripted });
    try {
      if (yes) await d.accept();
      else await d.dismiss();
    } catch (_) {}
  });

  /* ---- the debugging protocol: starting Kit in a world of its own, and looking into its closed root ---- */
  let cdp = null;
  const session = async () => (cdp = cdp || (await context.newCDPSession(page)));
  if (isolated) {
    await (await session()).send('Page.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: sealed, worldName: 'kit' });
  }
  // A JavaScript world of the main frame, by name. Asking again for the same name gives the same world.
  const worldId = async (name) => {
    const s = await session();
    const tree = await s.send('Page.getFrameTree');
    return (await s.send('Page.createIsolatedWorld', { frameId: tree.frameTree.frame.id, worldName: name })).executionContextId;
  };
  const value = (r) => {
    if (r.exceptionDetails) throw new Error('in the browser: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
    return r.result.value;
  };
  // Kit's closed root as the debugger sees it. `into` is a world to hand it to (leave out for the page's own world).
  const rootIn = async (into) => {
    const s = await session();
    const host = await s.send('Runtime.evaluate', Object.assign({ expression: 'document.querySelector("kit-ui")' }, into ? { contextId: into } : {}));
    if (!host.result || !host.result.objectId) return null;
    const d = await s.send('DOM.describeNode', { objectId: host.result.objectId, depth: 1, pierce: true });
    const r = d.node.shadowRoots && d.node.shadowRoots[0];
    if (!r) return null;
    return (await s.send('DOM.resolveNode', Object.assign({ backendNodeId: r.backendNodeId }, into ? { executionContextId: into } : {}))).object.objectId;
  };
  const args = (arg) => [arg === undefined ? {} : { value: arg }];
  const kit = {
    // fn(root, arg, find) with Kit's root (null if Kit has not made its interface yet), run in the harness's own world.
    async root(fn, arg) {
      const s = await session();
      const ctx = await worldId('kit-test');
      const id = await rootIn(ctx);
      const body = `${FIND}\nreturn (${fn.toString()})(ROOT, arg, find);`;
      if (!id) return value(await s.send('Runtime.callFunctionOn', { executionContextId: ctx, functionDeclaration: `function (arg) { const ROOT = null; ${body} }`, arguments: args(arg), returnByValue: true, awaitPromise: true }));
      return value(await s.send('Runtime.callFunctionOn', { objectId: id, functionDeclaration: `function (arg) { const ROOT = this; ${body} }`, arguments: args(arg), returnByValue: true, awaitPromise: true }));
    },
    // fn(arg) in the world Kit itself runs in.
    async world(fn, arg) {
      if (!isolated) return page.evaluate(fn, arg);
      const s = await session();
      return value(await s.send('Runtime.callFunctionOn', { executionContextId: await worldId('kit'), functionDeclaration: `function (arg) { return (${fn.toString()})(arg); }`, arguments: args(arg), returnByValue: true, awaitPromise: true }));
    },
    // fn(arg) in the PAGE's own world, sent through the debugging protocol. Unlike page.evaluate it runs nothing of
    // Playwright's inside the page, so it still works on a test page that has replaced the browser's built-ins.
    async page(fn, arg) {
      const s = await session();
      return value(await s.send('Runtime.evaluate', { expression: `(${fn.toString()})(${JSON.stringify(arg === undefined ? null : arg)})`, returnByValue: true, awaitPromise: true }));
    },
    // Gives the page's own world a way into Kit's root, at window[name]. Only for tests that play an attacker.
    async handRoot(name) {
      const s = await session();
      const id = await rootIn(null);
      if (!id) return false;
      await s.send('Runtime.callFunctionOn', { objectId: id, functionDeclaration: 'function (name) { window[name] = this; }', arguments: [{ value: name }] });
      return true;
    },
    count: (sel, q) => kit.root((root, a, find) => find(root, a).length, Object.assign({ sel }, q)),
    text: (sel, q) => kit.root((root, a, find) => (find(root, a)[0] ? find(root, a)[0].textContent : null), Object.assign({ sel }, q)),
    texts: (sel, q) => kit.root((root, a, find) => find(root, a).map((el) => el.textContent), Object.assign({ sel }, q)),
    value: (sel, q) => kit.root((root, a, find) => (find(root, a)[0] ? String(find(root, a)[0].value) : null), Object.assign({ sel }, q)),
    attr: (sel, name, q) => kit.root((root, a, find) => (find(root, a)[0] ? find(root, a)[0].getAttribute(a.name) : null), Object.assign({ sel, name }, q)),
    visible: (sel, q) =>
      kit.root((root, a, find) => {
        const el = find(root, a)[0];
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return (r.width > 0 || r.height > 0) && getComputedStyle(el).visibility !== 'hidden';
      }, Object.assign({ sel }, q)),
    rect: (sel, q) =>
      kit.root((root, a, find) => {
        const el = find(root, a)[0];
        if (!el) return null;
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }, Object.assign({ sel }, q)),
    active: () =>
      kit.root((root) => {
        const el = root && root.activeElement;
        return el ? { tag: el.tagName, cls: el.className, type: el.type || '' } : null;
      }),
    async point(sel, q) {
      const r = await kit.rect(sel, q);
      if (!r || !(r.width > 0 && r.height > 0)) throw new Error('t.kit: nothing to click for ' + sel + ' ' + JSON.stringify(q || {}));
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
    // A real click in the middle of it.
    async click(sel, q) {
      const p = await kit.point(sel, q);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(40);
    },
    async dblclick(sel, q) {
      const p = await kit.point(sel, q);
      await page.mouse.dblclick(p.x, p.y);
      await page.waitForTimeout(40);
    },
    // Clicks into a box, selects what is there and types over it (real typing events, no key presses).
    async fill(sel, text, q) {
      await kit.click(sel, q);
      await page.keyboard.press('Control+A');
      if (text) await page.keyboard.insertText(text);
      else await page.keyboard.press('Backspace');
      await page.waitForTimeout(40);
    },
    // Changes a <select> the way a person would with the keyboard: open the list, move, press Enter.
    async choose(sel, wanted, q) {
      const at = await kit.root((root, a, find) => {
        const s = find(root, a)[0];
        if (!s) return null;
        s.focus();
        return { from: s.selectedIndex, to: Array.from(s.options).findIndex((o) => o.value === a.wanted) };
      }, Object.assign({ sel, wanted }, q));
      if (!at || at.to < 0) throw new Error('t.kit.choose: no such choice ' + wanted + ' in ' + sel);
      await steps(at);
    },
  };
  const steps = async (at) => {
    if (at.from === at.to) return;
    await page.keyboard.press('Alt+ArrowDown');
    await page.waitForTimeout(80);
    for (let i = 0; i < Math.abs(at.to - at.from); i++) await page.keyboard.press(at.to > at.from ? 'ArrowDown' : 'ArrowUp');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(80);
  };

  const results = [];
  // Without the kit= selector (the isolated world, or hook: false) everything goes through t.kit.
  const blind = isolated || opts.hook === false;
  const noLocators = () => {
    throw new Error('Locators cannot see into Kit in the isolated world or with hook: false. Use t.kit there.');
  };
  const menuShown = () => (blind ? kit.visible('.menu') : page.locator('kit=.menu').isVisible().catch(() => false));
  const t = {
    browser,
    context,
    page,
    GM,
    events,
    saves,
    dialogs,
    pageErrors,
    kit,
    world: isolated ? 'isolated' : 'page',
    shots: path.join(__dirname, 'shots'),
    settings: () => JSON.parse(GM['kit:settings'] || '{"tools":{}}'),
    data: (toolId) => (GM['kit:data:' + toolId] ? JSON.parse(GM['kit:data:' + toolId]) : undefined),
    // Any other saved value, parsed:  t.saved('kit:custom', [])
    saved: (key, fallback) => (GM[key] ? JSON.parse(GM[key]) : fallback),
    check(name, ok, detail) {
      results.push(!!ok);
      console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (!ok && detail !== undefined ? '   -> ' + JSON.stringify(detail) : ''));
    },
    wait: (ms) => page.waitForTimeout(ms),
    // Kit's own interface lives in a closed shadow root; the kit= selector looks into it (page world only).
    ui: (sel, o) => (blind ? noLocators() : page.locator('kit=' + sel, o)),
    toasts: () => (blind ? kit.texts('.toast') : page.locator('kit=.toast').allTextContents()),
    // The answer to the next question box: true is OK, false is Cancel.
    answer: (yes) => answers.push(!!yes),
    async openMenu() {
      if (!(await menuShown())) await page.keyboard.press('Alt+Shift+KeyK');
      await page.waitForTimeout(80);
    },
    async closeMenu() {
      if (await menuShown()) await page.keyboard.press('Alt+Shift+KeyK');
      await page.waitForTimeout(60);
    },
    row: (toolId) => (blind ? noLocators() : page.locator('kit=.tool[data-tool="' + toolId + '"]')),
    async expand(toolId) {
      await t.openMenu();
      const sel = '.tool[data-tool="' + toolId + '"]';
      if (blind) {
        if (!(await kit.attr(sel, 'class')).includes('open')) await kit.click(sel + ' .tmain');
        await page.waitForTimeout(60);
        return sel;
      }
      const row = t.row(toolId);
      if (!(await row.getAttribute('class')).includes('open')) await row.locator('.tmain').click();
      await page.waitForTimeout(60);
      return t.row(toolId);
    },
    // Flip a tool's main switch from the menu.
    async toggleTool(toolId) {
      await t.openMenu();
      if (blind) await kit.click('.tool[data-tool="' + toolId + '"] .thead > .sw');
      else await t.row(toolId).locator('.thead > .sw').click();
      await page.waitForTimeout(80);
    },
    // Changes a <select> with the keyboard, which gives one real "change" event (selectOption gives a made-up one).
    async choose(locator, wanted) {
      const at = await locator.evaluate((s, v) => ({ from: s.selectedIndex, to: Array.from(s.options).findIndex((o) => o.value === v) }), wanted);
      if (at.to < 0) throw new Error('t.choose: no such choice ' + wanted);
      if (at.from === at.to) return;
      await locator.focus();
      await steps(at);
    },
    cdp: () => session(),
    // One real key press that carries text of its own. On a Mac, Option+Shift+K arrives as the key K with the
    // symbol "\uF8FF" as its text, and the symbol is typed unless something stops the key.
    async symbolKey(code, text, mods) {
      const m = mods || { alt: true, shift: true };
      const modifiers = (m.alt ? 1 : 0) | (m.ctrl ? 2 : 0) | (m.meta ? 4 : 0) | (m.shift ? 8 : 0);
      const vk = /^Key[A-Z]$/.test(code) ? code.charCodeAt(3) : 0;
      const s = await session();
      await s.send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers, code, key: text, text, unmodifiedText: text, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await s.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers, code, key: text, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await page.waitForTimeout(60);
    },
    // Drags what is selected at one point and drops it at another: a real drag, done through the debugging protocol
    // alone. Chrome reports that a drag has begun and what it carries, and the drop is then made with exactly that.
    // (Playwright's own mouse cannot do this for Kit's boxes: it learns of a drag by listening for "dragstart" in
    // the page, and Kit keeps that event to itself.) Gives back the text the drag carried, or null if none began.
    async dragText(from, dest) {
      const s = await session();
      await s.send('Input.setInterceptDrags', { enabled: true });
      let data = null;
      const began = (ev) => {
        data = ev.data;
      };
      s.on('Input.dragIntercepted', began);
      await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y });
      await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 8 && !data; i++) {
        await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + i * 4, y: from.y + i * 2, button: 'left', buttons: 1 });
        await page.waitForTimeout(40);
      }
      await page.waitForTimeout(100);
      if (data) for (const type of ['dragEnter', 'dragOver', 'drop']) await s.send('Input.dispatchDragEvent', { type, x: dest.x, y: dest.y, data });
      await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dest.x, y: dest.y, button: 'left', buttons: 0, clickCount: 1 });
      s.off('Input.dragIntercepted', began);
      await s.send('Input.setInterceptDrags', { enabled: false });
      await page.waitForTimeout(150);
      const text = data && (data.items || []).find((i) => i.mimeType === 'text/plain');
      return text ? text.data : null;
    },
    // Puts text on the clipboard with a real copy, made in a browser window of its own that the test page never sees.
    async setClipboard(text) {
      const other = await browser.newContext();
      const p = await other.newPage();
      await p.setContent('<textarea id="clip"></textarea>');
      await p.fill('#clip', text);
      await p.focus('#clip');
      await p.keyboard.press('Control+A');
      await p.keyboard.press('Control+C');
      await other.close();
      await page.bringToFront();
    },
    async shot(name) {
      fs.mkdirSync(t.shots, { recursive: true });
      await page.screenshot({ path: path.join(t.shots, name) });
    },
    async done() {
      const stray = await page.evaluate(() => window.__errors || []).catch(() => []);
      const inWorld = events.filter((e) => e.type === 'error');
      t.check('no uncaught errors on the last page', stray.length === 0 && pageErrors.length === 0 && inWorld.length === 0, { stray, pageErrors, inWorld });
      await browser.close();
      const failed = results.filter((r) => !r).length;
      console.log('\n' + (results.length - failed) + ' / ' + results.length + ' checks passed');
      process.exit(failed ? 1 : 0);
    },
  };
  return t;
}

module.exports = { launch };
