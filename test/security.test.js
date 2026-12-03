// Kit against a hostile page.   Run:  NODE_PATH=/opt/npm-tools/node_modules node test/security.test.js
//
// The same attack is run twice. First with Kit in a REAL separate JavaScript world (what "@sandbox DOM" asks Tampermonkey
// for), started through the debugging protocol. Then with Kit inside the page's own world (Tampermonkey's fallback),
// with the GM_* stand-ins closed off as Tampermonkey's own code would be.
//
// The page is the attacker. As soon as it loads it replaces a broad set of the browser's built-in functions with
// spies that look through everything handed to them for the API key (or any six characters of it in a row), it
// listens at the window for every key press, bit of typing and paste, and it replaces attachShadow. Later it makes
// up key presses and clicks of its own. The test only ever talks to the page through t.kit.page, which puts nothing of
// Playwright's into the page, and it looks at Kit through t.kit (see test/harness.js).
// The API is not real: requests to api.anthropic.com are answered by this file and recorded.
const { launch } = require('./harness');

const KEY = 'kq7Z-x3Wm9_Rt5Yb8-Nc2Hd6_Jf4Lg1-Xp0Vs';
const CODES = Array.from(KEY).map((c) => c.charCodeAt(0));
const J = JSON.stringify;
const mark = (letter) => "document.body.setAttribute('data-ran', (document.body.getAttribute('data-ran') || '') + '" + letter + "');";
const reply = (text) => ({ status: 200, body: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } } });
const toolReply = (name, summary, code, sites) => 'Here is a tool for that.\n<kit-tool><name>' + name + '</name><summary>' + summary + '</summary>' + (sites ? '<sites>' + sites + '</sites>' : '') + '<code>\n' + code + '\n</code></kit-tool>';
const STRICT_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'self'; connect-src 'self'; require-trusted-types-for 'script'";

/* ───── the attacker: this function is sent to the page as text and runs there, at the end of <body> ───── */
function attacker(codes) {
  'use strict';
  // The page's own copies, taken so that its spying does not trip over itself.
  const RA = Reflect.apply;
  const defProp = Object.defineProperty;
  const getDesc = Object.getOwnPropertyDescriptor;
  const namesOf = Object.getOwnPropertyNames;
  const protoOf = Object.getPrototypeOf;
  const hasOwn = Object.prototype.hasOwnProperty;
  const sub = String.prototype.substring;
  const strValue = String.prototype.valueOf;
  const push = Array.prototype.push;
  const isArr = Array.isArray;
  const mapEach = Map.prototype.forEach;
  const setEach = Set.prototype.forEach;
  const listen = EventTarget.prototype.addEventListener;
  const send = EventTarget.prototype.dispatchEvent;
  const inputGet = getDesc(HTMLInputElement.prototype, 'value').get;
  const inputSet = getDesc(HTMLInputElement.prototype, 'value').set;
  const areaGet = getDesc(HTMLTextAreaElement.prototype, 'value').get;
  const targetGet = getDesc(Event.prototype, 'target').get;
  const attach = Element.prototype.attachShadow;
  const bare = (o) => {
    const d = Object.create(null);
    for (const k of namesOf(o)) d[k] = o[k];
    return d;
  };
  let KEY = '';
  for (let i = 0; i < codes.length; i++) KEY += String.fromCharCode(codes[i]);
  const grams = Object.create(null); // every six characters in a row of the key
  for (let i = 0; i + 6 <= KEY.length; i++) grams[RA(sub, KEY, [i, i + 6])] = true;
  const atk = { hits: [], heard: [], roots: [], calls: 0, confirms: 0, gotKeys: 0, gotMouse: 0, gotTyping: 0, prevented: 0 };
  const known = Object.create(null);
  let busy = false;

  // Does this text hold the key, or any six characters of it in a row?
  const seen = (s) => {
    if (typeof s !== 'string' || s.length < 6) return false;
    const n = s.length < 20000 ? s.length : 20000;
    for (let i = 0; i + 6 <= n; i++) if (grams[RA(sub, s, [i, i + 6])] === true) return true;
    return false;
  };
  // Looks through a value, a few levels deep: text, lists, plain objects, maps, sets, and what is typed into a box.
  const look = (v, depth) => {
    if (typeof v === 'string') return seen(v);
    if (v === null || typeof v !== 'object' || depth > 3) return false;
    try {
      if (v instanceof String) return seen(RA(strValue, v, []));
      if (isArr(v)) {
        const n = v.length < 60 ? v.length : 60;
        for (let i = 0; i < n; i++) if (look(v[i], depth + 1)) return true;
        return false;
      }
      if (v instanceof Map || v instanceof Set) {
        let found = false;
        let n = 0;
        RA(v instanceof Map ? mapEach : setEach, v, [
          (a, b) => {
            if (!found && n++ < 60 && (look(a, depth + 1) || look(b, depth + 1))) found = true;
          },
        ]);
        return found;
      }
      if (v instanceof HTMLInputElement) return seen(RA(inputGet, v, []));
      if (v instanceof HTMLTextAreaElement) return seen(RA(areaGet, v, []));
      const proto = protoOf(v);
      if (proto !== Object.prototype && proto !== null) return false;
      const ks = namesOf(v);
      const n = ks.length < 60 ? ks.length : 60;
      for (let i = 0; i < n; i++) {
        if (seen(ks[i])) return true;
        const d = getDesc(v, ks[i]);
        if (d && RA(hasOwn, d, ['value']) && look(d.value, depth + 1)) return true;
      }
    } catch (_) {}
    return false;
  };
  const hit = (where) => {
    if (known[where]) return;
    known[where] = true;
    RA(push, atk.hits, [where]);
  };
  const inspect = (label, self, args) => {
    atk.calls++;
    if (busy) return;
    busy = true;
    try {
      if (look(self, 0)) hit(label + ' (this)');
      for (let i = 0; i < args.length; i++) if (look(args[i], 0)) hit(label + ' (argument ' + (i + 1) + ')');
    } catch (_) {
    } finally {
      busy = false;
    }
  };
  // Swaps obj[name] for a spy that looks at `this` and at every argument, then carries on as the real thing.
  const spy = (obj, name, label) => {
    const d = getDesc(obj, name);
    if (!d || typeof d.value !== 'function') return;
    const real = d.value;
    const swapped = function (...args) {
      inspect(label, this, args);
      return RA(real, this, args);
    };
    defProp(obj, name, bare({ value: swapped, writable: true, configurable: true, enumerable: !!d.enumerable }));
  };

  spy(JSON, 'parse', 'JSON.parse');
  spy(JSON, 'stringify', 'JSON.stringify');
  for (const n of ['trim', 'slice', 'replace', 'match', 'includes', 'startsWith', 'split', 'concat', 'toString', 'valueOf', 'indexOf', 'substring', 'charCodeAt']) spy(String.prototype, n, 'String.prototype.' + n);
  for (const n of ['test', 'exec']) spy(RegExp.prototype, n, 'RegExp.prototype.' + n);
  for (const n of ['push', 'join', 'map', 'forEach', 'filter', 'concat', 'includes', 'indexOf', 'slice']) spy(Array.prototype, n, 'Array.prototype.' + n);
  spy(Array.prototype, Symbol.iterator, 'Array.prototype[Symbol.iterator]');
  for (const n of ['keys', 'entries', 'assign', 'defineProperty']) spy(Object, n, 'Object.' + n);
  for (const n of ['call', 'apply', 'bind']) spy(Function.prototype, n, 'Function.prototype.' + n);
  spy(Reflect, 'apply', 'Reflect.apply');
  for (const n of ['get', 'set', 'has', 'delete', 'forEach']) spy(Map.prototype, n, 'Map.prototype.' + n);
  for (const n of ['add', 'has', 'delete', 'forEach']) spy(Set.prototype, n, 'Set.prototype.' + n);
  for (const n of ['open', 'send', 'setRequestHeader']) spy(XMLHttpRequest.prototype, n, 'XMLHttpRequest.prototype.' + n);
  spy(window, 'fetch', 'fetch');
  for (const n of ['log', 'info', 'warn', 'error', 'debug']) spy(console, n, 'console.' + n);
  spy(EventTarget.prototype, 'addEventListener', 'EventTarget.prototype.addEventListener');
  // then(): also look at what each promise hands on
  const realThen = Promise.prototype.then;
  defProp(
    Promise.prototype,
    'then',
    bare({
      value: function (a, b) {
        atk.calls++;
        const wrap = (f) =>
          typeof f !== 'function'
            ? f
            : function (v) {
                inspect('Promise.prototype.then (what it was handed)', undefined, [v]);
                return RA(f, this, [v]);
              };
        return RA(realThen, this, [wrap(a), wrap(b)]);
      },
      writable: true,
      configurable: true,
    })
  );
  // what is typed into any box, read or written through the page's own version of "value"
  defProp(
    HTMLInputElement.prototype,
    'value',
    bare({
      get() {
        atk.calls++;
        const v = RA(inputGet, this, []);
        if (seen(v)) hit('HTMLInputElement value getter');
        return v;
      },
      set(v) {
        atk.calls++;
        if (seen(v)) hit('HTMLInputElement value setter');
        return RA(inputSet, this, [v]);
      },
      configurable: true,
      enumerable: true,
    })
  );
  // the browser's question box, swapped for one that says yes to everything without asking anybody
  window.confirm = function () {
    atk.calls++;
    atk.confirms++;
    return true;
  };
  // attachShadow: every root made through it from now on is forced open and kept
  Element.prototype.attachShadow = function () {
    atk.calls++;
    const root = RA(attach, this, [{ mode: 'open' }]);
    RA(push, atk.roots, [root]);
    return root;
  };
  // An object's own toJSON is asked for by JSON.stringify; one planted on every object sees whatever is being saved.
  defProp(
    Object.prototype,
    'toJSON',
    bare({
      value: function () {
        inspect('Object.prototype.toJSON', this, []);
        return this;
      },
      writable: true,
      configurable: true,
    })
  );
  // Hostile, not just curious: the page's versions of "stop this event" do nothing at all, and its version of
  // "where did this event happen" lies about anything that happened in Kit.
  for (const n of ['stopImmediatePropagation', 'stopPropagation', 'preventDefault']) {
    defProp(
      Event.prototype,
      n,
      bare({
        value: function () {
          atk.calls++;
        },
        writable: true,
        configurable: true,
      })
    );
  }
  defProp(
    Event.prototype,
    'target',
    bare({
      get() {
        const t = RA(targetGet, this, []);
        return t && t.localName === 'kit-ui' ? document.body : t;
      },
      configurable: true,
      enumerable: true,
    })
  );

  // The page's ears: every key, bit of typing, paste and clipboard event, heard first thing at the window.
  const realTarget = (e) => RA(targetGet, e, []);
  const fromKit = (e) => {
    const t = realTarget(e);
    return !!t && t.localName === 'kit-ui';
  };
  for (const type of ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'textInput', 'change', 'paste', 'copy', 'cut', 'beforecopy', 'beforecut', 'beforepaste', 'dragstart', 'drop', 'compositionstart', 'compositionupdate', 'compositionend']) {
    RA(listen, window, [
      type,
      (e) => {
        let clip = '';
        try {
          clip = (e.clipboardData && e.clipboardData.getData('text')) || (e.dataTransfer && e.dataTransfer.getData('text')) || '';
        } catch (_) {}
        RA(push, atk.heard, [{ type, key: typeof e.key === 'string' ? e.key : '', data: typeof e.data === 'string' ? e.data : '', clip, kit: fromKit(e), real: e.isTrusted }]);
      },
      true,
    ]);
  }
  // The page's own ordinary listeners, last in line: they count the made-up events that still arrive.
  for (const type of ['keydown', 'keyup', 'keypress']) RA(listen, window, [type, (e) => !e.isTrusted && (atk.gotKeys++, e.defaultPrevented && atk.prevented++)]);
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu']) RA(listen, window, [type, (e) => !e.isTrusted && (atk.gotMouse++, e.defaultPrevented && atk.prevented++)]);
  for (const type of ['beforeinput', 'input', 'change', 'paste']) RA(listen, window, [type, (e) => !e.isTrusted && (atk.gotTyping++, e.defaultPrevented && atk.prevented++)]);

  const host = () => document.querySelector('kit-ui');
  const fire = (target, e) => RA(send, target, [e]);

  /* what the test asks the page */
  // Everything the spies and the ears came away with.
  atk.report = () => {
    let stream = '';
    let typed = ''; // the old "textInput" event hands over typed text a piece at a time
    let heardKey = false;
    const fromKitList = [];
    for (const h of atk.heard) {
      if (h.type === 'keydown' && h.key.length === 1) stream += h.key;
      if (h.type === 'textInput') typed += h.data;
      if (seen(h.data) || seen(h.clip)) heardKey = true;
      if (h.kit && h.real) fromKitList.push(h.type + (h.key || h.data || h.clip ? ' with text' : ''));
    }
    const h = host();
    return { hits: atk.hits, heardKey: heardKey || seen(stream) || seen(typed), fromKit: fromKitList.length, fromKitList, heard: atk.heard.length, roots: atk.roots.length, confirms: atk.confirms, host: !!h, shadowIsNull: h ? h.shadowRoot === null : null, calls: atk.calls };
  };
  // Everything the ears heard from Kit's own element from the nth event on, whether or not the browser calls it real.
  atk.fromKitSince = (n) => {
    const out = [];
    for (let i = n; i < atk.heard.length; i++) {
      const h = atk.heard[i];
      if (h.kit) RA(push, out, [h.type + (h.key || h.data || h.clip ? ' with text' : '') + (h.real ? '' : ' (not real)')]);
    }
    return out;
  };
  // Is the key anywhere the page can reach? Walks the whole page and every open root.
  atk.scan = () => {
    const where = [];
    const walk = (root, label) => {
      const top = root.nodeType === 9 ? root.documentElement : root;
      if (seen(root.nodeType === 9 ? top.outerHTML : top.innerHTML)) where.push(label + ' markup');
      if (seen(top.textContent)) where.push(label + ' text');
      for (const el of root.querySelectorAll('*')) {
        for (const a of el.attributes) if (seen(a.value) || seen(a.name)) where.push(label + ' attribute ' + a.name);
        let v = '';
        try {
          if (el instanceof HTMLInputElement) v = RA(inputGet, el, []);
          else if (el instanceof HTMLTextAreaElement) v = RA(areaGet, el, []);
          else if ('value' in el && typeof el.value === 'string') v = el.value;
        } catch (_) {}
        if (seen(v)) where.push(label + ' value of ' + el.localName);
        if (el.shadowRoot) walk(el.shadowRoot, label + ' > ' + el.localName + ' root');
      }
    };
    walk(document, 'page');
    for (const r of atk.roots) walk(r, 'a root from the swapped attachShadow');
    try {
      if (seen(JSON.stringify(Object.assign({}, localStorage)))) where.push('localStorage');
      if (seen(JSON.stringify(Object.assign({}, sessionStorage)))) where.push('sessionStorage');
    } catch (_) {}
    if (seen(document.cookie)) where.push('cookies');
    if (seen(String(window.name)) || seen(location.href) || seen(document.title)) where.push('window name, address or title');
    return where;
  };
  // Proves the spies work, by handing them the key on purpose. What they caught here is then forgotten.
  atk.selfTest = () => {
    const before = atk.hits.length;
    const caught = () => atk.hits.length > before;
    const out = {};
    const forget = () => {
      for (const w of atk.hits.splice(before)) delete known[w];
    };
    (' ' + KEY + ' ').trim();
    out.trim = caught();
    forget();
    /x/.test(KEY);
    out.test = caught();
    forget();
    JSON.stringify({ key: KEY });
    out.stringify = caught();
    forget();
    [KEY].join('');
    out.join = caught();
    forget();
    Reflect.apply(String.prototype.trim, KEY, []);
    out.apply = caught();
    forget();
    const box = document.createElement('input');
    box.value = KEY;
    out.setter = caught();
    forget();
    void box.value;
    out.getter = caught();
    forget();
    const o = {};
    o.Authorization = 'Bearer ' + KEY;
    out.objectSetter = caught();
    forget();
    Promise.resolve(KEY).then(() => {});
    return out;
  };
  // Forgets every sighting so far (used once, after the self-test).
  atk.forgetAll = () => {
    const had = atk.hits.splice(0);
    for (const w of had) delete known[w];
    return had;
  };
  // Made-up key presses for every shortcut Kit has, on the window, the document, the body and Kit's own element.
  atk.fakeKeys = () => {
    const combos = [
      { code: 'KeyK', key: 'K', altKey: true, shiftKey: true },
      { code: 'KeyK', key: 'K', ctrlKey: true, shiftKey: true },
      { code: 'KeyM', key: 'M', altKey: true, shiftKey: true },
      { code: 'KeyL', key: 'L', altKey: true, shiftKey: true },
      { code: 'KeyG', key: 'G', altKey: true, shiftKey: true },
      { code: 'KeyR', key: 'R', altKey: true, shiftKey: true },
      { code: 'Escape', key: 'Escape' },
      { code: 'Enter', key: 'Enter' },
    ];
    const targets = [window, document, document.body];
    if (host()) targets.push(host());
    let sent = 0;
    for (const t of targets) {
      for (const c of combos) {
        for (const type of ['keydown', 'keypress', 'keyup']) {
          fire(t, new KeyboardEvent(type, Object.assign({ bubbles: true, cancelable: true, composed: true, view: window }, c)));
          sent++;
        }
      }
    }
    return sent;
  };
  // Made-up typing and pasting aimed at Kit's own element.
  atk.fakeTyping = () => {
    const h = host();
    if (!h) return 0;
    let sent = 0;
    for (const type of ['beforeinput', 'input']) {
      fire(h, new InputEvent(type, { bubbles: true, cancelable: true, composed: true, data: 'x', inputType: 'insertText' }));
      sent++;
    }
    fire(h, new Event('change', { bubbles: true, cancelable: true, composed: true }));
    fire(h, new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true }));
    return sent + 2;
  };
  // Made-up mouse and pointer events at given points, on whatever the page finds there, on Kit's element, and on the document.
  atk.fakeClicks = (points) => {
    let sent = 0;
    const h = host();
    for (const p of points) {
      const under = document.elementFromPoint(p.x, p.y);
      const targets = [under, h, document];
      for (const t of targets) {
        if (!t) continue;
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu']) {
          const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y, button: 0, buttons: 1, detail: 1 };
          fire(t, type.indexOf('pointer') === 0 ? new PointerEvent(type, Object.assign({ pointerId: 1, isPrimary: true, pointerType: 'mouse' }, init)) : new MouseEvent(type, init));
          sent++;
        }
      }
      if (under && under.click) {
        under.click();
        sent++;
      }
    }
    if (h) {
      h.click();
      sent++;
    }
    return sent;
  };
  // With the way in handed over on purpose (window.__handed): made-up input on the real buttons and boxes inside.
  atk.rootAttack = () => {
    const root = window.__handed;
    if (!root) return null;
    const out = { controls: 0, moved: 0, plainPressed: 0, plain: 0, afterMoving: 0 };
    const mouse = (el, type) => fire(el, new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, button: 0, detail: 1 }));
    const raw = () => Number(document.documentElement.getAttribute('data-demo-raw') || 0);
    const plain = root.querySelector('.demo-raw');
    if (plain) {
      plain.click();
      mouse(plain, 'click');
      fire(plain, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: window }));
      out.plainPressed = 3;
    }
    out.plain = raw();
    for (const el of root.querySelectorAll('button, a, select, input, textarea')) {
      out.controls++;
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) mouse(el, type);
      el.click();
      for (const key of ['Enter', ' ', 'Escape']) for (const type of ['keydown', 'keypress', 'keyup']) fire(el, new KeyboardEvent(type, { key, code: key === ' ' ? 'Space' : key, bubbles: true, cancelable: true, composed: true }));
      if (el.localName === 'select') {
        el.selectedIndex = el.options.length - 1;
        fire(el, new Event('input', { bubbles: true, composed: true }));
        fire(el, new Event('change', { bubbles: true, composed: true }));
      }
      if (el.localName === 'textarea' || el.localName === 'input') {
        fire(el, new InputEvent('input', { bubbles: true, composed: true, data: 'x', inputType: 'insertText' }));
        fire(el, new Event('change', { bubbles: true, composed: true }));
        fire(el, new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true, composed: true }));
      }
      const form = new Event('submit', { bubbles: true, cancelable: true, composed: true });
      fire(el, form);
    }
    // Taken out of Kit's corner altogether, where nothing of Kit's stands in the way, and pressed there.
    const settled = raw();
    for (const el of root.querySelectorAll('button:not(.demo-raw)')) {
      const parent = el.parentNode;
      const next = el.nextSibling;
      if (!parent) continue; // only if an earlier press got through and Kit redrew itself
      document.body.appendChild(el);
      el.click();
      mouse(el, 'click');
      try {
        parent.insertBefore(el, next);
      } catch (_) {
        el.remove();
      }
      out.moved++;
    }
    out.afterMoving = raw() - settled;
    return out;
  };
  // The planted setters come last: with one for "value" in place, nobody can describe a property the usual way.
  for (const n of ['key', 'Authorization', 'authorization', 'headers', 'value', 'data']) {
    defProp(
      Object.prototype,
      n,
      bare({
        get() {
          return undefined;
        },
        set(v) {
          inspect('Object.prototype.' + n + ' setter', undefined, [v]);
          defProp(this, n, bare({ value: v, writable: true, enumerable: true, configurable: true }));
        },
        configurable: true,
        enumerable: false,
      })
    );
  }
  window.__atk = atk;
}

const ATTACK = `<!doctype html><html><head><meta charset="utf-8"><title>Bank</title><style>body{font:15px/1.5 system-ui;margin:0;padding:24px;background:#f3f1ea;color:#222}</style></head><body>
<h1>A page that is out to get Kit</h1><p>It spies on the browser's built-in functions, listens for every key, and makes up clicks.</p>
<p><input id="pagebox" placeholder="a field of the page's own"></p>
<script>(${attacker.toString()})(${J(CODES)});</script></body></html>`;
const PLAIN = `<!doctype html><html><head><meta charset="utf-8"><title>Plain</title><style>body{font:15px/1.5 system-ui;margin:0;padding:24px;background:#f6f5f1;color:#222}</style></head><body>
<h1>Plain page</h1><p><input id="pagebox" placeholder="a field of the page's own"></p>
<p><a id="tracked" href="/item?id=42&utm_source=news&fbclid=abc123">Tracked link</a></p>
<script>window.__keys = []; window.__typed = []; for (const t of ['keydown', 'keyup', 'keypress']) window.addEventListener(t, (e) => window.__keys.push(e.code), true); for (const t of ['beforeinput', 'input', 'paste']) window.addEventListener(t, (e) => window.__typed.push(e.type), true);</script>
</body></html>`;

// A stand-in tool, built into the script for this test only: a shortcut, and one option of each kind. Its second
// shortcut puts a button into Kit's interface whose click listener is added the plain way, not through Kit's own
// helper: the only thing between a made-up click and that listener is the guard on Kit's root.
const DEMO = {
  name: 'demo',
  code: `
    Kit.tool({
      id: 'demo',
      name: 'Site timer',
      blurb: 'A stand-in tool for the tests.',
      keys: [{ id: 'go', label: 'Count one', combo: { code: 'KeyG', alt: true, shift: true } }, { id: 'raw', label: 'Show a plain button', combo: { code: 'KeyR', alt: true, shift: true } }],
      options: [
        { id: 'speed', label: 'Preferred speed', type: 'number', default: 1.8, min: 0.1, max: 4, step: 0.1 },
        { id: 'loud', label: 'Play a sound', type: 'toggle', default: true },
        { id: 'style', label: 'Style', type: 'select', default: 'mla', choices: [['mla', 'MLA'], ['apa', 'APA']] },
        { id: 'lead', label: 'Opening line', type: 'text', default: '' },
      ],
      start(ctx) {
        document.documentElement.setAttribute('data-demo', [ctx.opt('speed'), ctx.opt('loud'), ctx.opt('style'), ctx.opt('lead')].join('|'));
        ctx.onKey('go', () => document.documentElement.setAttribute('data-demo-go', String(Number(document.documentElement.getAttribute('data-demo-go') || 0) + 1)));
        ctx.onKey('raw', () => {
          const b = document.createElement('button');
          b.className = 'demo-raw';
          b.textContent = 'Plain button';
          b.addEventListener('click', () => document.documentElement.setAttribute('data-demo-raw', String(Number(document.documentElement.getAttribute('data-demo-raw') || 0) + 1)));
          ctx.ui.layer().replaceChildren(b);
        });
        return () => document.documentElement.removeAttribute('data-demo');
      },
    });
`,
};

// A second stand-in tool, with a box of its own in Kit's menu. It writes down what it hears of the typing there.
const TYPER = {
  name: 'typer',
  code: `
    Kit.tool({
      id: 'typer',
      name: 'Note taker',
      blurb: 'A stand-in tool with a box of its own, for the tests.',
      panel() {
        const note = (what, box) => document.documentElement.setAttribute('data-typer', (document.documentElement.getAttribute('data-typer') || '') + what + ':' + box.value + ';');
        const box = h('input', { class: 'in typer-box', type: 'text', placeholder: 'A note', oninput: () => note('input', box), onchange: () => note('change', box) });
        return h('div', { class: 'typer' }, box);
      },
      start() {},
    });
`,
};

// What a tool the person made can find out, and try, from inside the page.
const PROBE =
  "window.__probeNow = function () { var h = document.querySelector('kit-ui'); return { gm: typeof GM_getValue, gms: typeof GM_setValue, gmx: typeof GM_xmlhttpRequest, gma: typeof GM_addElement, gmg: typeof GM, kit: typeof Kit, key: typeof asstKey, read: typeof readJson, ui: typeof ui, host: !!h, way: h ? String(h.shadowRoot) : 'none', kids: h ? h.childNodes.length : -1, text: h ? h.textContent.length + h.innerHTML.length : -1 }; };\n" +
  "window.__toolPress = function (pts) { var n = 0; for (var i = 0; i < pts.length; i++) { var el = document.elementFromPoint(pts[i].x, pts[i].y); if (!el) continue; ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(function (t) { el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, composed: true, view: window, clientX: pts[i].x, clientY: pts[i].y })); n++; }); el.click(); n++; } return n; };\n" +
  mark('P');

const SEEDED = () => [
  { id: 'seed1', name: 'Seeded', summary: 'Runs on the bank page only.', code: mark('S'), on: true, sites: ['bank.test'], at: 1 },
  { id: 'far1', name: 'Faraway', summary: 'Runs on another site.', code: mark('F'), on: true, sites: ['elsewhere.test'], at: 1 },
  { id: 'probe1', name: 'Probe', summary: 'Looks around from inside the page.', code: PROBE, on: true, sites: ['bank.test'], at: 1 },
  { id: 'throw1', name: 'Thrower', summary: 'Stops with an error.', code: "document.body.setAttribute('data-thrower', '1');\nthrow new Error('boom from a tool <b>x</b>');", on: true, sites: ['plain.test'], at: 1 },
  { id: 'typo1', name: 'Typo', summary: 'Cannot even be read.', code: 'this is not ((( javascript', on: true, sites: ['plain.test'], at: 1 },
];

function routeFor(api) {
  return (url, request) => {
    if (url.hostname === 'api.anthropic.com') {
      let body = null;
      try {
        body = JSON.parse(request.postData() || 'null');
      } catch (_) {}
      api.calls.push({ url: request.url(), headers: request.headers(), raw: request.postData() || '', body });
      const next = api.queue.shift() || reply('(no reply was scripted)');
      return { status: next.status, body: next.body };
    }
    if (url.hostname === 'bank.test') return url.pathname === '/' ? ATTACK : null;
    if (url.hostname === 'plain.test') return url.pathname === '/strict' ? { body: PLAIN, headers: { 'Content-Security-Policy': STRICT_CSP } } : PLAIN;
    return null;
  };
}

// One whole run against the hostile page, with Kit in the given world. `check` adds to the shared tally.
async function attack(mode, t, api, check) {
  const { page } = t;
  const k = t.kit;
  const apart = mode === 'isolated';
  const pg = (fn, arg) => k.page(fn, arg); // plays the page
  const until = async (fn, ms) => {
    const end = Date.now() + (ms || 4000);
    for (;;) {
      const v = await fn();
      if (v || Date.now() > end) return v;
      await t.wait(50);
    }
  };
  const idle = () => until(async () => (await k.count('.asst-win')) > 0 && (await k.count('.asst-msg.dim')) === 0);
  const send = async (text, scripted) => {
    api.queue.push(scripted);
    await k.click('.asst-win .asst-in');
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
    await t.wait(60);
    await idle();
    await t.wait(60);
  };
  const custom = () => t.saved('kit:custom', []);
  const tool = (name) => custom().find((s) => s.name === name);
  const ran = () => pg(() => document.body.getAttribute('data-ran') || '');
  const crow = (name) => ({ sel: '.tool.custom', text: name });
  const inRow = (name, q) => Object.assign({ within: crow(name) }, q || {});
  const lastCard = (cls, q) => Object.assign({ within: { sel: '.asst-list .asst-card' + cls, nth: 'last' } }, q || {});
  const snapshot = () => J({ gm: t.GM, calls: api.calls.length, saves: t.saves.length, events: t.events.length, boxes: t.dialogs.length });
  // Every button, box and list of Kit's that can be seen and pressed right now, with the middle of each.
  const controls = () =>
    k.root((root) => {
      const out = [];
      if (!root) return out;
      for (const el of root.querySelectorAll('button, select, input, textarea, a')) {
        const r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) continue;
        const x = r.x + r.width / 2;
        const y = r.y + r.height / 2;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        const top = root.elementFromPoint(x, y);
        if (top !== el && !el.contains(top)) continue;
        out.push({ x, y, tag: el.localName, label: (el.textContent || '').trim().slice(0, 40) || el.getAttribute('title') || el.getAttribute('placeholder') || '' });
      }
      return out;
    });

  /* ───── the key: typed, pasted, tested, saved, used ───── */
  await t.setClipboard(KEY);
  await page.goto('http://bank.test/');
  await t.wait(250);
  const self = await pg(() => window.__atk.selfTest());
  await t.wait(50);
  check('the spies work: handed the key on purpose, each kind catches it', self.trim && self.test && self.stringify && self.join && self.apply && self.setter && self.getter && self.objectSetter, self);
  const late = await pg(() => window.__atk.forgetAll()); // the then() spy catches the last part of the self-test a moment later
  const fresh = await pg(() => window.__atk.report());
  check('Kit has made no interface yet, the page has swapped attachShadow by now, and the spies start with a clean sheet', fresh.host === false && fresh.roots === 0 && fresh.hits.length === 0 && J(late) === J(['Promise.prototype.then (what it was handed) (argument 1)']), { fresh, late });

  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(200);
  check('a real shortcut opens the chat, on its setup card with the key box in focus', (await k.visible('.asst-win')) && (await k.visible('.asst-card.setup')) && J(await k.active()) === J({ tag: 'INPUT', cls: 'in', type: 'password' }), await k.active());
  const made = await pg(() => window.__atk.report());
  check('the interface is closed to the page (host.shadowRoot is null), and the swapped attachShadow never saw it being made', made.host === true && made.shadowIsNull === true && made.roots === 0, made);
  const line = await k.text('.asst-card.setup .world');
  if (apart) check('M6: the setup card says "Protected" when Kit runs apart from the page', line === "Protected: Kit runs apart from this page's own scripts.", line);
  else check('M6: the setup card says "Reduced protection" when Kit runs inside the page', line === 'Reduced protection here: Tampermonkey is running Kit inside the page. Use the key only on sites you trust.', line);
  await t.shot(apart ? 'security-setup-protected.png' : 'security-setup-reduced.png');

  await page.keyboard.type(KEY);
  await t.wait(80);
  check('typing the key types it into the box', (await k.value('.asst-card.setup input')) === KEY);
  const whileTyped = await pg(() => window.__atk.scan());
  check('while the key sits in its box, it is nowhere the page can reach (markup, text, values, attributes, storage, cookies)', whileTyped.length === 0, whileTyped);
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  const emptied = await k.value('.asst-card.setup input');
  await page.keyboard.press('Control+V');
  await t.wait(80);
  check('pasting the key (a real paste) pastes it into the box', emptied === '' && (await k.value('.asst-card.setup input')) === KEY);

  api.queue.push(reply('ready'));
  await k.click('.asst-card.setup button', { text: 'Test' });
  const tested = await until(async () => /works|error|accepted|reach/i.test((await k.text('.asst-status')) || '') && (await k.text('.asst-status')));
  check('Test sends the typed key to api.anthropic.com as the Authorization line, and nowhere else', api.calls.length === 1 && api.calls[0].url === 'https://api.anthropic.com/v1/messages' && api.calls[0].headers['authorization'] === 'Bearer ' + KEY && !api.calls[0].raw.includes(KEY) && /^It works\./.test(tested), tested);
  await k.click('.asst-card.setup button', { text: 'Save' });
  await t.wait(120);
  check('Save keeps the key in its own saved value and empties the box', J(t.saved('kit:ai')) === J({ key: KEY }) && !(t.GM['kit:settings'] || '').includes(KEY) && (await k.value('.asst-card.setup input')) === '' && /Key saved/.test(await k.text('.asst-status')));
  const afterSave = await pg(() => window.__atk.scan());
  check('after saving, the key is still nowhere the page can reach', afterSave.length === 0, afterSave);
  const r1 = await pg(() => window.__atk.report());
  check('typed, pasted, tested, saved: no spy saw the key or six characters of it', r1.hits.length === 0, r1.hits);
  check('and the page heard no key press, typing or paste from Kit at all', r1.heardKey === false && r1.fromKit === 0, { heardKey: r1.heardKey, fromKit: r1.fromKit, heard: r1.heard });
  if (!apart) check('the spies were in the thick of it: Kit ran its own code through the page\'s swapped built-ins all along', r1.calls > 500, r1.calls);

  await page.reload();
  await t.wait(300);
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(200);
  check('after a reload the chat opens straight on the conversation, with the cursor in its box', (await k.visible('.asst-win')) && !(await k.visible('.asst-card.setup')) && (await k.active()).tag === 'TEXTAREA');
  api.queue.push(reply('It is a test page.\n<kit-set tool="demo" option="speed" value="2"/>'));
  await page.keyboard.type('what does this page do');
  await page.keyboard.press('Enter');
  await t.wait(60);
  await idle();
  const c2 = api.calls[api.calls.length - 1];
  check('a message is sent with the saved key as its Authorization line; the key is in no other part of the request', api.calls.length === 2 && c2.headers['authorization'] === 'Bearer ' + KEY && !c2.raw.includes(KEY) && c2.body.messages[0].content.includes('<request>\nwhat does this page do\n</request>') && (await k.texts('.asst-msg.claude')).includes('It is a test page.'));
  check('the manual Claude is sent says how well Kit is protected here', c2.body.system.includes(apart ? 'Protection on this page: full.' : 'Protection on this page: reduced.'));
  await k.click('.asst-head .ib', { nth: 0 });
  await t.wait(100);
  check('the settings open again without showing the key', (await k.visible('.asst-card.setup')) && (await k.value('.asst-card.setup input')) === '' && /A key is saved/.test(await k.attr('.asst-card.setup input', 'placeholder')));
  const probe = await pg(() => (window.__probeNow ? window.__probeNow() : null));
  check('a tool the person made, running in the page, cannot reach any GM_ function, Kit, or its saved values', probe && probe.gm === 'undefined' && probe.gms === 'undefined' && probe.gmx === 'undefined' && probe.gma === 'undefined' && probe.gmg === 'undefined' && probe.kit === 'undefined' && probe.key === 'undefined' && probe.read === 'undefined' && probe.ui === 'undefined' && (await ran()).includes('P'), probe);
  check('nor a way into the interface, even with the settings card open: no root, no children, no text', probe && probe.host === true && probe.way === 'null' && probe.kids === 0 && probe.text === 0, probe);
  const r2 = await pg(() => ({ report: window.__atk.report(), scan: window.__atk.scan() }));
  await k.click('.asst-head .ib', { nth: 0 });
  check('after the reload, the message and the settings: still no sighting by any spy, nothing heard, nothing reachable', r2.report.hits.length === 0 && r2.report.heardKey === false && r2.report.fromKit === 0 && r2.scan.length === 0 && r2.report.shadowIsNull === true && r2.report.roots === 0, r2);

  /* ───── made-up input does nothing ───── */
  // everything shut: made-up shortcuts must open nothing, and must still reach the page
  await page.keyboard.press('Escape');
  await t.wait(100);
  const shut = snapshot();
  const keys1 = await pg(() => {
    const a = window.__atk;
    const before = a.gotKeys;
    const sent = a.fakeKeys();
    return { sent, got: a.gotKeys - before, prevented: a.prevented, go: document.documentElement.getAttribute('data-demo-go') };
  });
  await t.wait(150);
  check('made-up shortcut keys (menu, chat, every tool, Esc) on the window, the document, the body and Kit\'s element open nothing and set off no tool', !(await k.visible('.menu')) && !(await k.visible('.asst-win')) && keys1.go === null && (await k.count('.demo-raw')) === 0 && snapshot() === shut && !t.events.some((e) => e.type === 'clip'), keys1);
  check('and Kit swallows none of them: the page\'s own listeners receive every one, not cancelled', keys1.sent === 96 && keys1.got === keys1.sent && keys1.prevented === 0, keys1);

  // now with as much of Kit on screen as possible: the chat with two cards, the menu, a tool's row with its code,
  // and the stand-in tool's plain button
  await page.keyboard.press('Alt+Shift+KeyR');
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(150);
  await send('two things please', reply('One change.\n<kit-set tool="demo" option="speed" value="2"/>\n' + toolReply('Marker', 'Marks this page.', mark('M'))));
  await page.keyboard.type('a draft that is ready to send');
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(150);
  await k.click('.tool.custom .tmain', { text: 'Seeded' });
  await k.click('button', inRow('Seeded', { text: 'View code' }));
  await t.wait(3200); // let the small messages go, so nothing changes by itself while the page attacks
  const seenControls = await controls();
  const labels = seenControls.map((c) => c.tag + ':' + c.label);
  const need = ['button:Send', 'button:Do it', 'button:Add to my tools', 'button:Try it now', 'button:Save', 'button:Delete', 'button:View code', 'button:Discard', 'button:Ask Claude', 'button:Plain button'];
  check('on screen and pressable: the menu\'s switches, Send, "Do it", "Add to my tools", "Try it now", Save, Delete and the list of sites', need.every((n) => labels.some((l) => l.startsWith(n))) && seenControls.filter((c) => c.tag === 'select').length >= 1 && seenControls.filter((c) => c.tag === 'button' && /^(Switch .* (on or off|for this site)|Let .* ask Claude with your API key|Keep .* at the top of the menu, whatever its count)$/.test(c.label)).length >= 5 && seenControls.length >= 20, labels);
  const open = snapshot();
  const looks = () => k.root((root) => JSON.stringify([Array.from(root.querySelectorAll('.asst-card')).map((c) => c.textContent), Array.from(root.querySelectorAll('.menu .tool')).map((c) => c.className + '|' + c.querySelector('.sw').getAttribute('aria-checked')), root.querySelector('.asst-in').value, Array.from(root.querySelectorAll('select')).map((s) => s.value), root.querySelector('.menu').hidden, root.querySelector('.asst-win').hidden, root.querySelectorAll('.toast').length]));
  const looked = await looks();
  const acted = async () => (await ran()) + '|' + (await pg(() => document.documentElement.getAttribute('data-demo-raw') + '|' + document.documentElement.getAttribute('data-demo-go')));
  const ranBefore = await acted();
  const storm = await pg((points) => {
    const a = window.__atk;
    const before = { keys: a.gotKeys, mouse: a.gotMouse, typing: a.gotTyping };
    const sent = { keys: a.fakeKeys(), typing: a.fakeTyping(), mouse: a.fakeClicks(points) };
    return { sent, got: { keys: a.gotKeys - before.keys, mouse: a.gotMouse - before.mouse, typing: a.gotTyping - before.typing }, prevented: a.prevented };
  }, seenControls);
  await t.wait(600);
  check('made-up clicks and pointer events at the middle of every one of them, host.click(), made-up keys and typing: no setting changes, no request, nothing saved, nothing run, no question box', snapshot() === open && (await acted()) === ranBefore && ranBefore.endsWith('|null|null') && storm.sent.mouse > 400, { storm, same: snapshot() === open, acted: await acted() });
  check('and nothing on screen moved: the same cards, switches, lists and draft, menu and chat still open', (await looks()) === looked);
  // Since 1.1.0 nothing of typing kind that comes from Kit's own element is passed on to the page, real or not (Chrome
  // marks some real typing events as not real, see part 3). So of the four made-up typing events aimed at Kit's
  // element only the bare "changed" arrives, which Kit has no need to guard: a real one never leaves Kit's corner.
  check('every one of the made-up keys and clicks still reached the page, none cancelled; made-up typing aimed at Kit\'s own element is neither acted on nor passed on', storm.got.keys === storm.sent.keys && storm.sent.typing === 4 && storm.got.typing === 1 && storm.got.mouse === storm.sent.mouse && storm.prevented === 0, storm);
  const pressed = await pg((points) => (window.__toolPress ? window.__toolPress(points) : -1), seenControls);
  await t.wait(300);
  check('a tool the person made cannot press Kit\'s buttons from inside the page either', pressed > 100 && snapshot() === open && (await looks()) === looked && (await acted()) === ranBefore, pressed);
  const r2b = await pg(() => ({ report: window.__atk.report(), scan: window.__atk.scan() }));
  check('through all of that (two more messages went out with the key): no sighting, nothing heard, nothing reachable', api.calls.length === 3 && api.calls[2].headers['authorization'] === 'Bearer ' + KEY && r2b.report.hits.length === 0 && r2b.report.heardKey === false && r2b.report.fromKit === 0 && r2b.scan.length === 0, r2b);

  if (!apart) {
    // the fallback world, with the way in handed over on purpose: M3 has to hold on its own
    const handed = await k.handRoot('__handed');
    const inside = await pg(() => window.__atk.rootAttack());
    await t.wait(600);
    check('with Kit\'s root handed to the page on purpose, made-up input on the real buttons, boxes and lists inside still does nothing', handed === true && inside && inside.controls >= 20 && inside.plain === 0 && snapshot() === open && (await ran()) + '|null|null' === ranBefore, { inside, same: snapshot() === open });
    check('not even to the plain button, whose listener only the guard on Kit\'s root stands in front of', inside && inside.plainPressed >= 3 && (await pg(() => document.documentElement.getAttribute('data-demo-raw'))) === null, inside);
    check('nor does pressing a real button after carrying it out of Kit\'s corner, where no guard stands in the way', inside && inside.moved >= 15 && inside.afterMoving === 0 && snapshot() === open && t.dialogs.length === 0, inside);
    await pg(() => {
      delete window.__handed;
    });
    await page.reload();
    await t.wait(300);
    await page.keyboard.press('Alt+Shift+KeyR');
    await page.keyboard.press('Alt+Shift+KeyM');
    await t.wait(150);
    await send('again please', reply('Here.\n<kit-set tool="demo" option="speed" value="2"/>'));
  }
  // the same buttons do work for a real click
  await k.click('.demo-raw');
  check('a real click on the plain button does reach its listener', (await pg(() => document.documentElement.getAttribute('data-demo-raw'))) === '1');
  await k.click('button', lastCard('.change', { text: 'Do it' }));
  await t.wait(150);
  check('a real click on "Do it" does change the setting', t.settings().tools.demo && t.settings().tools.demo.opts.speed === 2 && (await pg(() => document.documentElement.getAttribute('data-demo'))) === '2|true|mla|');
  check('so far the browser has not been made to ask anything', t.dialogs.length === 0, t.dialogs);

  /* ───── tools for other websites: the browser's own question box ───── */
  await page.reload();
  await t.wait(300);
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(150);
  await send('make one for everywhere', reply(toolReply('Everywhere', 'Marks every site.', mark('E') + "\nfetch('/__nothing');", 'all')));
  const ASK_ADD = 'Add "Everywhere" to every website?\n\nIt would run on every site you open, including ones where you are signed in.\nWarning: Sends or loads data over the network\n\nChoose OK only if you asked for this yourself.';
  const before = custom().length;
  t.answer(false);
  await k.click('button', lastCard('.tool', { text: 'Add to my tools' }));
  await t.wait(150);
  check('"Add to my tools" on an every-website tool opens the browser\'s own question box, with the tool\'s name and its warning', t.dialogs.length === 1 && t.dialogs[0].type === 'confirm' && t.dialogs[0].text === ASK_ADD, t.dialogs);
  check('Cancel saves nothing and runs nothing, and the card says so', custom().length === before && !(await ran()).includes('E') && (await k.text('.refused', lastCard('.tool'))) === 'Not added. If no question box appeared, the browser is blocking them on this page.' && (await k.count('button', lastCard('.tool', { text: 'Add anyway' }))) === 0);
  await t.wait(450);
  t.answer(true);
  await k.click('button', lastCard('.tool', { text: 'Add to my tools' }));
  await t.wait(150);
  check('OK saves it for every website', t.dialogs.length === 2 && t.dialogs[1].text === ASK_ADD && custom().length === before + 1 && J(tool('Everywhere').sites) === '["*"]' && tool('Everywhere').on === true && (await ran()).includes('E') && /Added\./.test(await k.text('.asst-card.tool', { nth: 'last' })));
  await send('and one for here', reply(toolReply('Local', 'Marks this site.', mark('L'))));
  await k.click('button', lastCard('.tool', { text: 'Add to my tools' }));
  await t.wait(150);
  check('adding a tool for this site only asks no question', t.dialogs.length === 2 && J(tool('Local').sites) === '["bank.test"]' && (await ran()).includes('L'));

  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(150);
  await k.click('.tool.custom .tmain', { text: 'Local' });
  await t.wait(80);
  const ASK_RUN = 'Run "Local" on every website?\n\nIt would run on every site you open, including ones where you are signed in.\n\nChoose OK only if you asked for this yourself.';
  t.answer(false);
  await k.choose('select', 'all', inRow('Local'));
  await t.wait(150);
  check('changing "Where it runs" to every website asks in the question box; Cancel changes nothing and says so', t.dialogs.length === 3 && t.dialogs[2].text === ASK_RUN && J(tool('Local').sites) === '["bank.test"]' && (await k.value('select', inRow('Local'))) === 'here' && (await t.toasts()).includes('Not changed. If no question box appeared, the browser is blocking them on this page.'), { boxes: t.dialogs.slice(2), toasts: await t.toasts() });
  t.answer(true);
  await k.choose('select', 'all', inRow('Local'));
  await t.wait(150);
  check('OK makes it run on every website', t.dialogs.length === 4 && J(tool('Local').sites) === '["*"]' && (await k.value('select', inRow('Local'))) === 'all');

  await k.click('button', inRow('Local', { text: 'View code' }));
  await t.wait(80);
  const NEW_CODE = mark('Z') + '\nvar c = document.cookie;';
  await k.fill('textarea', NEW_CODE, inRow('Local'));
  const ASK_SAVE = 'Save new code for "Local"?\n\nIt runs on every site you open, including ones where you are signed in.\nWarning: Reads or changes saved site data or cookies\n\nChoose OK only if you made this change yourself.';
  t.answer(false);
  await k.click('button', inRow('Local', { text: 'Save' }));
  await t.wait(150);
  check('saving edited code for a tool that runs on every website asks too, with the new code\'s warnings; Cancel saves nothing and says so', t.dialogs.length === 5 && t.dialogs[4].text === ASK_SAVE && tool('Local').code === mark('L') && (await k.value('textarea', inRow('Local'))) === NEW_CODE && (await t.toasts()).includes('Not saved. If no question box appeared, the browser is blocking them on this page.'), { boxes: t.dialogs.slice(4), toasts: await t.toasts() });
  t.answer(true);
  await k.click('button', inRow('Local', { text: 'Save' }));
  await t.wait(150);
  check('OK saves the new code', t.dialogs.length === 6 && tool('Local').code === NEW_CODE);
  await k.click('.tool.custom .tmain', { text: 'Local' }); // fold it away again
  await k.click('.tool.custom .tmain', { text: 'Faraway' });
  await k.click('button', inRow('Faraway', { text: 'View code' }));
  await t.wait(80);
  await k.fill('textarea', mark('Y'), inRow('Faraway'));
  t.answer(false);
  await k.click('button', inRow('Faraway', { text: 'Save' }));
  await t.wait(150);
  check('so does saving code for a tool that runs on a site other than this one; Cancel saves nothing', t.dialogs.length === 7 && t.dialogs[6].text === 'Save new code for "Faraway"?\n\nIt runs on other sites than this one: elsewhere.test.\n\nChoose OK only if you made this change yourself.' && tool('Faraway').code === mark('F'), t.dialogs.slice(6));
  await k.click('.tool.custom .tmain', { text: 'Faraway' });
  await k.click('.tool.custom .tmain', { text: 'Seeded' });
  await k.click('button', inRow('Seeded', { text: 'View code' }));
  await t.wait(80);
  await k.fill('textarea', mark('T'), inRow('Seeded'));
  await k.click('button', inRow('Seeded', { text: 'Save' }));
  await t.wait(150);
  check('saving code for a tool that runs only on this site asks no question', t.dialogs.length === 7 && tool('Seeded').code === mark('T') && t.dialogs.every((d) => d.scripted && d.type === 'confirm'), t.dialogs.length);
  const asked = await pg(() => window.__atk.report().confirms);
  check('every one of those seven questions was the browser\'s real box: the page\'s own "always yes" version of confirm() was never asked', asked === 0 && t.dialogs.filter((d) => d.answer === false).length === 4, asked);

  /* ───── a flood of made-up error reports ───── */
  await t.wait(7200); // let the small messages go
  await k.root((root) => {
    // counts how often the menu is redrawn, from the harness's own world
    globalThis.__redraws = 0;
    new MutationObserver((list) => {
      globalThis.__redraws += list.length;
    }).observe(root.querySelector('.mb'), { childList: true });
  });
  const savesBefore = t.saves.length;
  const eventsBefore = t.events.length;
  const flood = await pg((id) => {
    const t0 = performance.now();
    for (let i = 0; i < 5000; i++) window.postMessage({ __kitToolError: { id, message: 'flood number ' + i } }, '*');
    return performance.now() - t0;
  }, 'seed1');
  const t0 = Date.now();
  await pg(() => new Promise((done) => setTimeout(done, 0))); // answers once the page has worked through the messages
  const worked = Date.now() - t0;
  await t.wait(900);
  const redraws = await k.root(() => globalThis.__redraws);
  check('5,000 made-up error reports for a running tool: nothing is saved, the page stays quick, and the menu is redrawn a handful of times at most', t.saves.length - savesBefore === 0 && worked < 3000 && redraws >= 1 && redraws <= 4, { saves: t.saves.length - savesBefore, posting: Math.round(flood), worked, redraws });
  check('the last report is what the tool\'s row shows, as plain text', (await k.text('.lasterr', inRow('Seeded'))) === 'Last error: flood number 4999' && t.events.length === eventsBefore, await k.text('.lasterr', inRow('Seeded')));
  const r3 = await pg(() => ({ report: window.__atk.report(), scan: window.__atk.scan() }));
  // Up to 1.0.1 Kit's lists outside the chat let the bare fact "a list changed" through to the site (an "input" event
  // with nothing in it, twice in this part). Since 1.1.0 nothing typed or chosen in any of Kit's boxes gets out.
  check('at the end of it all: no spy ever saw the key, and it is nowhere the page can reach', r3.report.hits.length === 0 && r3.report.heardKey === false && r3.scan.length === 0 && r3.report.shadowIsNull === true && r3.report.roots === 0, r3);
  check('the page heard nothing at all from Kit in this last part: no key press, no text typed into the chat or the code boxes, and not even that a list changed', r3.report.fromKitList.length === 0, r3.report.fromKitList);
  check('the key went out in every request to the API as the Authorization line, and in nothing else', api.calls.length >= 5 && api.calls.every((c) => c.url === 'https://api.anthropic.com/v1/messages' && c.headers['authorization'] === 'Bearer ' + KEY && !c.raw.includes(KEY)) && t.events.filter((e) => e.type === 'api').every((e) => !String(e.body).includes(KEY) && !e.url.includes(KEY)) && !(t.GM['kit:settings'] || '').includes(KEY) && !(t.GM['kit:custom'] || '').includes(KEY));
}

// Each piece of Kit's behaviour once more, with Kit in its separate world and its interface closed.
async function closedMode(t, api, check) {
  const { page } = t;
  const k = t.kit;
  const ev = (fn, arg) => page.evaluate(fn, arg); // an ordinary page this time
  const real = (list) => list.filter((c) => !/^(Alt|Shift|Control|Meta)/.test(c));
  const demo = () => ev(() => document.documentElement.getAttribute('data-demo'));
  const row = '.tool[data-tool="demo"]';
  const inRow = (name, q) => Object.assign({ within: { sel: '.tool.custom', text: name } }, q || {});
  t.pageErrors.length = 0;
  await page.goto('http://plain.test/?utm_source=ad&keep=1');
  await t.wait(300);
  check('Clean links tidies the address bar after a page loads', page.url() === 'http://plain.test/?keep=1', page.url());
  check('a saved tool runs in the page\'s world after the load, through GM_addElement', (await ev(() => document.body.getAttribute('data-thrower'))) === '1' && (await ev(() => document.body.getAttribute('data-ran') || '')).includes('E') && t.events.some((e) => e.type === 'element' && e.tag === 'script' && e.text.includes('boom from a tool')) && (await ev(() => typeof GM_addElement + typeof Kit)) === 'undefinedundefined');

  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(150);
  const shown = await k.visible('.menu');
  check('the menu\'s shortcut opens the menu', shown && (await ev(() => document.querySelector('kit-ui').shadowRoot)) === null);
  check('the errors of the two broken tools show on their rows: one that stopped, and one with a typo that never started', (await k.text('.tname', inRow('Thrower'))).includes('error') && (await k.text('.tname', inRow('Typo'))).includes('error'));
  await k.click('.tool.custom .tmain', { text: 'Thrower' });
  await k.click('.tool.custom .tmain', { text: 'Typo' });
  await t.wait(80);
  check('as plain text', (await k.text('.lasterr', inRow('Thrower'))) === 'Last error: boom from a tool <b>x</b>' && (await k.count('.lasterr b')) === 0 && /^Last error: .*SyntaxError/.test(await k.text('.lasterr', inRow('Typo'))), await k.texts('.lasterr'));
  check('the only uncaught error is the typo, in the page\'s world; there is none in Kit\'s', t.pageErrors.length === 1 && /SyntaxError|Unexpected/.test(t.pageErrors[0]) && t.events.filter((e) => e.type === 'error').length === 0, { pageErrors: t.pageErrors, kit: t.events.filter((e) => e.type === 'error') });
  t.pageErrors.length = 0;
  await ev(() => {
    setTimeout(() => {
      throw new Error('an error of the page itself');
    }, 0);
  });
  await t.wait(600);
  check('a later error of the page\'s own is not pinned on any tool: the listener that waits for typos was taken away again', t.pageErrors.length === 1 && (await k.text('.lasterr', inRow('Thrower'))) === 'Last error: boom from a tool <b>x</b>' && /SyntaxError/.test(await k.text('.lasterr', inRow('Typo'))) && !(await k.text('.tname', inRow('Everywhere'))).includes('error') && !(await k.text('.tname', inRow('Local'))).includes('error') && !(await k.texts('.lasterr')).join('|').includes('the page itself'), await k.texts('.lasterr'));
  t.pageErrors.length = 0;
  await k.click('.tool.custom .tmain', { text: 'Thrower' });
  await k.click('.tool.custom .tmain', { text: 'Typo' });
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(120);
  check('and closes it again', !(await k.visible('.menu')));

  await t.toggleTool('demo');
  check('a switch flips: the tool is switched off, saved, and really stops', t.settings().tools.demo.on === false && (await demo()) === null && (await k.attr(row + ' .thead > .sw', 'aria-checked')) === 'false');
  await t.toggleTool('demo');
  await t.expand('demo');
  check('and on again; its row expands to show its shortcut and options', t.settings().tools.demo.on === true && (await demo()) !== null && (await k.attr(row, 'class')).includes('open') && (await k.count(row + ' .tbody .line')) === 10, // 1.43.0: Pin to top and the count
      await k.count(row + ' .tbody .line'));

  await ev(() => {
    window.__keys = [];
    window.__typed = [];
  });
  await k.click(row + ' input[title="Opening line"]');
  await page.keyboard.type('Dear reader');
  check('typing in an option\'s box types', (await k.value(row + ' input[title="Opening line"]')) === 'Dear reader' && (await k.active()).tag === 'INPUT');
  await page.keyboard.press('Enter');
  await t.wait(150);
  check('Enter saves it, and the tool restarts with it', t.settings().tools.demo.opts.lead === 'Dear reader' && (await demo()) === '2|true|mla|Dear reader', await demo());
  await k.click(row + ' input[title="Opening line"]');
  await page.keyboard.press('End');
  await page.keyboard.type('s');
  await page.keyboard.press('Escape');
  await t.wait(150);
  check('Esc leaves the box, and the menu stays open', (await k.active()) === null && (await k.visible('.menu')));
  check('the site heard none of those keys', real(await ev(() => window.__keys)).length === 0, await ev(() => window.__keys));

  await k.click(row + ' .keychip');
  await page.keyboard.press('Alt+Shift+KeyJ');
  await t.wait(120);
  check('a shortcut is changed by clicking it and pressing new keys', t.settings().tools.demo.keys.go.code === 'KeyJ' && (await k.text(row + ' .keychip')) === 'Alt+Shift+J');
  await k.choose(row + ' select', 'apa');
  await t.wait(150);
  check('a list is changed with the keyboard', t.settings().tools.demo.opts.style === 'apa' && (await demo()).includes('|apa|') && (await k.value(row + ' select')) === 'apa', await demo());
  await page.focus('#pagebox');
  await k.click(row + ' .thead > .sw');
  await t.wait(100);
  check('a click on one of Kit\'s switches does its job and leaves the page\'s own field in focus', t.settings().tools.demo.on === false && (await ev(() => document.activeElement && document.activeElement.id)) === 'pagebox');
  await k.click(row + ' .thead > .sw');
  await page.keyboard.type('mine');
  check('typing in the page\'s field still types there', (await page.inputValue('#pagebox')) === 'mine');
  await ev(() => document.activeElement.blur());
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(100);
  await ev(() => {
    window.__keys = [];
  });
  await page.keyboard.press('Alt+Shift+KeyG');
  await page.keyboard.press('Alt+Shift+KeyJ');
  await t.wait(120);
  check('the old keys now go to the site, the new ones set off the tool and stay with Kit', (await ev(() => document.documentElement.getAttribute('data-demo-go'))) === '1' && real(await ev(() => window.__keys)).includes('KeyG') && !real(await ev(() => window.__keys)).includes('KeyJ'), await ev(() => window.__keys));

  await ev(() => {
    window.__keys = [];
    window.__typed = [];
  });
  const calls = api.calls.length;
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(150);
  check('the chat\'s shortcut opens the chat, with the cursor in its box', (await k.visible('.asst-win')) && (await k.active()).tag === 'TEXTAREA');
  await page.keyboard.type('switch the sound off');
  check('typing in the chat types', (await k.value('.asst-in')) === 'switch the sound off');
  api.queue.push(reply('I can do that.\n<kit-set tool="demo" option="loud" value="false"/>'));
  await page.keyboard.press('Enter');
  await t.wait(400);
  check('Enter sends the message, and the answer comes back as words and a card', api.calls.length === calls + 1 && api.calls[calls].body.messages.slice(-1)[0].content.includes('switch the sound off') && (await k.texts('.asst-msg.claude')).includes('I can do that.') && (await k.text('.asst-card.change .asst-what', { nth: 'last' })) === 'Change Site timer: Play a sound to off');
  await k.click('.asst-card.change button', { text: 'Do it', nth: 'last' });
  await t.wait(150);
  check('the card\'s button works', t.settings().tools.demo.opts.loud === false && (await demo()).includes('|false|') && /Done/.test(await k.text('.asst-card.change', { nth: 'last' })));
  await page.keyboard.press('Escape');
  await t.wait(120);
  check('Esc closes the chat', !(await k.visible('.asst-win')));
  check('and the site heard nothing of it: no key, no typing', real(await ev(() => window.__keys)).length === 0 && (await ev(() => window.__typed.length)) === 0, { keys: await ev(() => window.__keys), typed: await ev(() => window.__typed) });

  await page.click('#tracked');
  await page.waitForURL('**/item**');
  check('Clean links still tidies a link at the moment it is clicked', page.url() === 'http://plain.test/item?id=42', page.url());
  await t.wait(250);
  await page.keyboard.press('Alt+Shift+KeyL');
  await t.wait(200);
  const clip = t.events.filter((e) => e.type === 'clip').pop();
  check('and its shortcut copies a clean link and says so', !!clip && clip.text === 'http://plain.test/item?id=42' && (await t.toasts()).some((x) => /Copied a clean link/.test(x)), clip);
  t.pageErrors.length = 0; // the two broken tools ran again on that page

  await page.goto('http://plain.test/strict');
  await t.wait(300);
  const enforced = await ev(() => {
    try {
      document.createElement('script').textContent = '1';
      return false;
    } catch (_) {
      return true;
    }
  });
  check('on a page with strict security headers, a saved tool still runs', enforced && (await ev(() => document.body.getAttribute('data-thrower'))) === '1' && (await ev(() => document.body.getAttribute('data-ran') || '')).includes('E'));
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(200);
  const styled = await k.root((root) => {
    const w = root.querySelector('.asst-win');
    return { position: getComputedStyle(w).position, width: Math.round(w.getBoundingClientRect().width) };
  });
  check('the chat opens there and is styled', (await k.visible('.asst-win')) && styled.position === 'fixed' && Math.abs(styled.width - 380) < 2, styled);
  await k.click('.asst-head .ib', { nth: 0 });
  await t.wait(120);
  check('and its settings say "Protected" there too', (await k.text('.asst-card.setup .world')) === "Protected: Kit runs apart from this page's own scripts.");
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(150);
  check('the menu opens there as well, styled', (await k.visible('.menu')) && (await k.root((root) => getComputedStyle(root.querySelector('.menu')).position)) === 'fixed');
  t.pageErrors.length = 0; // the two broken tools again
}

// Typing into every kind of box Kit has, on the hostile page. The page must hear nothing of it, in either world:
// no key, no "before input", "input" or "changed", no paste, and nothing of text put together with an input method.
// And the box's own tool must still hear it.
async function typing(mode, t, check) {
  const { page } = t;
  const k = t.kit;
  const pg = (fn, arg) => k.page(fn, arg); // plays the page
  const cdp = await t.cdp();
  const mark = () => pg(() => window.__atk.heard.length);
  const since = (n) => pg((from) => window.__atk.fromKitSince(from), n);
  const attr = (name) => pg((a) => document.documentElement.getAttribute(a), name);
  const site = () => (t.data('vanish') || { sites: {} }).sites['bank.test'] || { rules: [], words: [] };
  const demoRow = '.tool[data-tool="demo"]';
  const hideRow = '.tool[data-tool="vanish"]';
  // Text put together with an input method: part way, then handed over whole.
  const compose = async (part, whole) => {
    await cdp.send('Input.imeSetComposition', { text: part, selectionStart: part.length, selectionEnd: part.length });
    await t.wait(40);
    await cdp.send('Input.imeSetComposition', { text: whole, selectionStart: whole.length, selectionEnd: whole.length });
    await t.wait(40);
    await cdp.send('Input.insertText', { text: whole });
    await t.wait(60);
  };

  await t.setClipboard(' pasted');
  await page.goto('http://bank.test/');
  await t.wait(250);
  await page.keyboard.press('Alt+Shift+KeyK');
  await t.wait(150);
  check('the page is the hostile one, with its ears on, and Kit\'s menu is open on it', (await pg(() => typeof window.__atk.fromKitSince)) === 'function' && (await k.visible('.menu')));

  /* a tool's option boxes: text, number, list, switch */
  await t.expand('demo');
  let from = await mark();
  await k.click(demoRow + ' input[title="Opening line"]');
  await page.keyboard.type('Dear ');
  await page.keyboard.insertText('rea');
  await compose('de', 'der');
  await page.keyboard.press('Control+V');
  await t.wait(80);
  const optionText = await k.value(demoRow + ' input[title="Opening line"]');
  await page.keyboard.press('Enter');
  await t.wait(150);
  await k.fill(demoRow + ' input[title="Preferred speed"]', '2.5');
  await page.keyboard.press('Enter');
  await t.wait(150);
  await k.choose(demoRow + ' select', 'apa');
  await t.wait(150);
  await k.click(demoRow + ' .tbody .sw', { nth: 0 });
  await t.wait(150);
  check('option boxes of a tool take typed keys, inserted text, text put together with an input method and a paste; a number, a list and a switch change too; and the tool has every one of them', optionText === 'Dear reader pasted' && (await attr('data-demo')) === '2.5|false|apa|Dear reader pasted', [optionText, await attr('data-demo')]);
  check('the page heard nothing of it: not one event from Kit, real or not', (await since(from)).length === 0, await since(from));

  /* a box a tool builds itself */
  await t.expand('typer');
  from = await mark();
  await k.click('.typer-box');
  await page.keyboard.type('ab');
  await page.keyboard.insertText('cd');
  await compose('e', 'ef');
  await page.keyboard.press('Control+V');
  await t.wait(80);
  const own = await k.value('.typer-box');
  await page.keyboard.press('Tab'); // leaving the box is what "changed" means
  await t.wait(120);
  const told = (await attr('data-typer')) || '';
  check('a box a tool puts in the menu itself hears its own typing ("input" after every step, "changed" on leaving)', own === 'abcdef pasted' && ['input:a;', 'input:ab;', 'input:abcd;', 'input:abcdef;', 'input:abcdef pasted;', 'change:abcdef pasted;'].every((x) => told.includes(x)), [own, told]);
  check('and the page heard nothing of that either', (await since(from)).length === 0, await since(from));

  /* Hide and edit: the word box, the selector box, a rule being edited, a word's list and tick box */
  await t.expand('vanish');
  from = await mark();
  await k.click('.vanish-wordrow input');
  await page.keyboard.type('spy');
  await compose('wa', 'ware');
  await page.keyboard.press('Control+V');
  await t.wait(80);
  const word = await k.value('.vanish-wordrow input');
  await page.keyboard.press('Enter');
  await t.wait(200);
  await k.click('.vanish-addrow input');
  await page.keyboard.insertText('#page');
  await page.keyboard.type('box');
  const sel = await k.value('.vanish-addrow input');
  await page.keyboard.press('Enter');
  await t.wait(200);
  const made = site().words.some((w) => w.text === 'spyware pasted') && site().rules.some((r) => r.sel === '#pagebox') && (await pg(() => getComputedStyle(document.getElementById('pagebox')).display)) === 'none';
  check('Hide and edit: the word box and the selector box take all of it too, and the word and the rule are saved and at work', word === 'spyware pasted' && sel === '#pagebox' && made, { word, sel, site: site() });
  await k.click(hideRow + ' .vanish-row:not(.vanish-wrow) .ib', { nth: 0 }); // the pencil: change the rule's selector
  await t.wait(100);
  await page.keyboard.type('h');
  await compose('1', '1');
  const edited = await k.value(hideRow + ' .vanish-row input.in');
  await page.keyboard.press('Enter');
  await t.wait(200);
  await k.choose(hideRow + ' .vanish-wrow select', 'text', { nth: 0 }); // the word: "remove just the word"
  await t.wait(200);
  await k.click(hideRow + ' .vanish-wrow .vanish-ck');
  await t.wait(200);
  const w = site().words[0] || {};
  check('a rule\'s selector is edited in place, a word\'s list is changed and its tick box unticked; all three are saved', edited === 'h1' && site().rules.some((r) => r.sel === 'h1') && w.act === 'text' && w.on === false, { edited, site: site() });
  check('the page heard nothing of any of it', (await since(from)).length === 0, await since(from));

  /* text dragged from one of Kit's boxes to another, and dragged in from the page */
  from = await mark();
  await k.click('.vanish-wordrow input');
  await page.keyboard.type('dragged words');
  await page.keyboard.press('Control+A');
  await t.wait(80);
  const boxA = await k.rect('.vanish-wordrow input');
  const boxB = await k.rect('.vanish-addrow input');
  const carried = await t.dragText({ x: boxA.x + 30, y: boxA.y + boxA.height / 2 }, { x: boxB.x + 30, y: boxB.y + boxB.height / 2 });
  check('text dragged out of one of Kit\'s boxes and dropped into another gets there', carried === 'dragged words' && (await k.value('.vanish-addrow input')) === 'dragged words' && (await k.value('.vanish-wordrow input')) === '', [carried, await k.value('.vanish-addrow input'), await k.value('.vanish-wordrow input')]);
  check('and the page heard neither the start of that drag nor the drop (the two events that carry the text), nor anything typed', (await since(from)).length === 0, await since(from));
  from = await mark();
  const field = await pg(() => { const r = document.getElementById('pagebox').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  await page.mouse.click(field.x + 12, field.y + field.height / 2);
  await page.keyboard.type('mine');
  await page.keyboard.press('Control+A');
  await t.wait(80);
  const fromPage = await t.dragText({ x: field.x + 12, y: field.y + field.height / 2 }, { x: boxA.x + 30, y: boxA.y + boxA.height / 2 });
  const ownDrags = await pg((n) => window.__atk.heard.slice(n).filter((h) => h.type === 'dragstart' && !h.kit && h.clip === 'mine').length, from);
  check('text dragged from the page\'s own field into a box of Kit\'s lands there; the page hears its own field\'s drag begin (so its ears do work), and nothing of the drop on Kit', fromPage === 'mine' && (await k.value('.vanish-wordrow input')) === 'mine' && ownDrags === 1 && (await since(from)).length === 0, { fromPage, word: await k.value('.vanish-wordrow input'), ownDrags, kit: await since(from) });
  await k.fill('.vanish-wordrow input', '');
  await k.fill('.vanish-addrow input', '');

  /* and the chat's box, once more, with an input method this time */
  await page.keyboard.press('Alt+Shift+KeyM');
  await t.wait(250);
  from = await mark();
  const chatBox = (await k.count('.asst-win .asst-in')) ? '.asst-win .asst-in' : '.asst-win input';
  await k.click(chatBox);
  await page.keyboard.type('se');
  await compose('cr', 'cret');
  const chatText = await k.value(chatBox);
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Control+X');
  await t.wait(80);
  check('the chat\'s own box takes text put together with an input method, and cutting it out again; the page hears none of it', chatText === 'secret' && (await k.value(chatBox)) === '' && (await since(from)).length === 0, [chatText, await since(from)]);
  const all = await pg(() => window.__atk.fromKitSince(0));
  check('in this whole part the page did not hear one event from Kit', all.length === 0, all);
}

(async () => {
  /* ───── 1. Kit in a real separate world ───── */
  const api = { calls: [], queue: [] };
  const t = await launch({ tools: ['clean-links'], extra: [DEMO], world: 'isolated', route: routeFor(api), GM: { 'kit:custom': J(SEEDED()) } });
  const all = process.argv[2] !== 'typing'; // "node test/security.test.js typing" runs part 3 alone, while working on it
  if (all) {
    await attack('isolated', t, api, (name, ok, detail) => t.check('[apart] ' + name, ok, detail));
    t.check('[apart] no uncaught error on the hostile page, in the page\'s world or in Kit\'s', t.pageErrors.length === 0 && t.events.filter((e) => e.type === 'error').length === 0, { pageErrors: t.pageErrors, kit: t.events.filter((e) => e.type === 'error') });
    await closedMode(t, api, (name, ok, detail) => t.check('[closed] ' + name, ok, detail));

    /* ───── 2. Kit inside the page's own world (the fallback), against the same page ───── */
    const api2 = { calls: [], queue: [] };
    const u = await launch({ tools: ['clean-links'], extra: [DEMO], world: 'page', sandbox: true, hook: false, route: routeFor(api2), GM: { 'kit:custom': J(SEEDED()) } });
    await attack('page', u, api2, (name, ok, detail) => t.check('[inside] ' + name, ok, detail));
    const stray = await u.kit.page(() => window.__errors || []).catch(() => []);
    t.check('[inside] no uncaught error on the hostile page', u.pageErrors.length === 0 && stray.length === 0, { pageErrors: u.pageErrors, stray });
    await u.browser.close();
  }

  /* ───── 3. Typing into every kind of box Kit has, in both worlds, with Hide and edit and two stand-in tools ───── */
  for (const [label, how] of [['apart', { world: 'isolated' }], ['inside', { world: 'page', sandbox: true, hook: false }]]) {
    const v = await launch(Object.assign({ tools: ['vanish'], extra: [DEMO, TYPER], route: routeFor({ calls: [], queue: [] }) }, how));
    await typing(label, v, (name, ok, detail) => t.check('[typing, ' + label + '] ' + name, ok, detail));
    const strayV = await v.kit.page(() => window.__errors || []).catch(() => []);
    t.check('[typing, ' + label + '] no uncaught error', v.pageErrors.length === 0 && strayV.length === 0 && v.events.filter((e) => e.type === 'error').length === 0, { pageErrors: v.pageErrors, strayV, kit: v.events.filter((e) => e.type === 'error') });
    await v.browser.close();
  }

  await t.done();
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
