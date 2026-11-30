# Kit 1.0.1: security pass (do this before anything else is added to Kit)

Kit (/home/claude/kit) is one Tampermonkey userscript: a core, a built-in Claude chat that can write new tools, and small
tools. Read DEV.md, SPEC-assistant.md, src/10-core.js, src/20-assistant.js, src/90-boot.js, build.js, test/harness.js and
both test files first. Current state: `node build.js` OK; `test/clean-links.test.js` 16/16; `test/assistant.test.js` 256/256.
You are the only builder, so you may edit every file in /home/claude/kit. Do not touch /home/claude/vanish.
Chromium and Playwright are installed. Install nothing. Tests must not use the network.

## Why
Kit now holds two things worth attacking: the user's Claude API key (money), and "Your tools" (saved scripts that run on
sites, possibly every site). A review found that the build assumes the page is friendly. Verified fact (Tampermonkey
docs, `@sandbox`): when `@sandbox` is omitted, a userscript runs in the page's own JavaScript world (MAIN_WORLD);
`@sandbox DOM` asks for the extension's separate world (ISOLATED_WORLD) "or any other enabled context otherwise".
Kit also keeps its interface in an OPEN shadow root and acts on any event, real or made by a script.

## Threat model
The attacker is the page: its own scripts, third-party scripts on it, or a tool Claude wrote after being misled by text
on the page. It knows Kit's source. It must NOT be able to:
1. learn the API key (while typed, while stored, while used);
2. make Kit do anything (open the menu or chat, change a setting, send a chat message, press a card button, save, edit,
   switch on or re-scope a tool) without a real key press or click by the user on Kit's real interface;
3. read Kit's interface (tool names, the sites they run on, chat text) or change it (relabel a button, hide a warning);
4. get a script saved for other websites through a covered-up or disguised button.
Out of scope: the page hiding or removing Kit's interface, or drawing a fake one of its own.

## Measures

### M1. A separate world
- Header: add `// @sandbox      DOM` (Tampermonkey) and `// @inject-into  content` (Violentmonkey's equivalent).
- All of Kit must work both in a separate world and in the page's world (the fallback). No `unsafeWindow`. Code that must
  run in the page's world (the user's tools) keeps going through `GM_addElement('script', { textContent })` with the plain
  `<script>` fallback. Check every cross-world assumption: expando properties on DOM nodes are per world; `postMessage`
  from a user's tool still arrives; `e.source` checks still hold; styles still apply (adoptedStyleSheets fallback).

### M2. The key path uses nothing the page can replace (matters only in the fallback world, but do it)
- At the very top of the script (first statements inside the IIFE, before any other code), capture the built-ins the key
  path needs (`Reflect.apply`, `JSON.parse`, `JSON.stringify`, `String.prototype.trim`, `RegExp.prototype.test`, the
  `value` getter of `HTMLInputElement.prototype`, `Element.prototype.attachShadow`, `window.confirm`, and whatever else you
  find you need) into constants, and call them only as `apply(fn, thisArg, [args])` with the captured `Reflect.apply`.
  Never `fn.call(...)` (the page can replace `Function.prototype.call`).
- Rule for the key string: it may only ever be (a) read from the password box with the captured getter, (b) trimmed and
  shape-checked with captured functions, (c) handed to `GM_setValue`, (d) returned by `GM_getValue`, (e) joined with
  `'Bearer ' + key` and placed in the object literal given to `GM_xmlhttpRequest`. It is never put in an array, never
  passed to a method looked up on a shared prototype (`.trim()`, `.test()`, `.includes()`, template helpers, `h()`,
  `console`, `toast`), never stored on a DOM node, never compared through a library call.
- `readJson`/`writeJson` use the captured `JSON.parse`/`JSON.stringify` through the captured apply.
- `Forget key` and `Save` behave as before.

### M3. Real input only
- Every window-level handler in src/90-boot.js and the picker starts with `if (!e.isTrusted) return;` so a made-up event
  passes straight through to the site and never triggers, or is swallowed by, Kit.
- One capture-phase guard on Kit's shadow root for every interaction event (click, dblclick, auxclick, contextmenu,
  mousedown, mouseup, pointerdown, pointerup, keydown, keyup, keypress, beforeinput, input, change, paste, cut, drop,
  submit) that calls `stopImmediatePropagation()` and `preventDefault()` when `!e.isTrusted`, unless Kit itself is in the
  middle of a deliberate synthetic action (a module flag set and cleared around that one call; keep such calls to the
  minimum and list them in your report).
- The `message` listener for `__kitToolError`: keep validating the shape and the id; cap the text; make sure a page that
  posts thousands of them cannot write to storage each time or slow the page (throttle, and only store when it changed).

### M4. A closed interface
- `ensureUi` attaches the root with `{ mode: 'closed' }` using the captured `attachShadow`. Nothing else in Kit may
  expose the root (no property on the host, no global).
- Events from inside a closed root reach window listeners retargeted to the host, and `composedPath()` there stops at the
  host. Fix every place that relies on `composedPath()[0]` or on `e.target` being an inner element from a listener outside
  the root: `fromUi`, `isTyping`, the `_enter`/`_esc` handling, the host `mousedown` focus rule (move it onto the root),
  the picker, the assistant, toasts. Suggested shape: `fromUi(e)` is `e.target === ui.host`; for such events the element
  being typed in is the root's deepest `activeElement`. Tools keep calling `ctx.isTyping(e)` / `ctx.fromUi(e)`; add a rule
  to DEV.md that tools must never use `composedPath()` to look inside Kit's interface.
- Behaviour must be unchanged for the user: typing in Kit's boxes types and never reaches the site; Enter and Esc in
  boxes work; single-key shortcuts never fire while typing in Kit or the page; clicking Kit's buttons does not take
  focus away from the page; shortcut rebinding works.

### M5. An unfakeable question for the one dangerous step
A script saved for other websites is the only real escalation. Use the browser's own `confirm()` box (captured at start),
which the page cannot cover, restyle or answer:
- adding a tool for every website, changing a tool's "Where it runs" to every website, and saving edited code for a tool
  that runs on every website or on a site other than the current one all ask through `confirm()`. Wording, plain and
  short, for example: `Add "<name>" to every website?` / blank line / `It would run on every site you open, including
  ones where you are signed in.` / the warning lines if any / blank line / `Choose OK only if you asked for this yourself.`
- This replaces the in-card second click for the every-website case (keep the in-card "Add anyway" / "Run anyway" second
  click for risky warnings on this-site tools). Cancel, or a browser that suppresses the box, means nothing is saved and
  the card says so: "Not added. If no question box appeared, the browser is blocking them on this page."
- "Try it now" and this-site-only adds stay as they are: they give the page nothing it could not already do.

### M6. Tell the user which mode Kit is in
- In the chat's setup card, one line under the storage note: either "Protected: Kit runs apart from this page's own
  scripts." or "Reduced protection here: Tampermonkey is running Kit inside the page. Use the key only on sites you
  trust." or, when it cannot tell, nothing. Work it out on demand (only when the setup card is shown): set an expando on
  `document` under a random name, run a tiny page-world snippet through `GM_addElement` that reports whether it can see
  that expando (through a DOM attribute on its own element or an event with the random name), then remove both. A page
  can lie to this probe only when it already shares Kit's world, so treat "no answer" as unknown, not as protected.
- Add the same fact to the manual Claude is sent (one short line), so the chat can answer "is my key safe here?".

### Also
- `@version` 1.0.1. Update the plain-words header comment (a short paragraph: Kit keeps to itself; real clicks only; the
  question box for every-website tools). Update DEV.md (closed root rule, trusted-input rule, any harness changes).
- Fix nothing else, add no features.

## Tests
The harness must test the script as shipped: no test-only branches or hooks in src/, and `dist/kit.user.js` must contain
no test code.
1. Existing suites in real closed mode. Playwright cannot see into closed roots, so teach the harness instead: before
   Kit loads, wrap `Element.prototype.attachShadow` in the test page to remember Kit's root (still created closed),
   register a custom selector engine (for example `kit=`) that queries inside that root, and make `t.ui()`, `t.row()`,
   `t.toasts()` and friends use it. Update the tests mechanically (`page.locator('kit-ui …')`, and every
   `document.querySelector('kit-ui').shadowRoot` inside `evaluate`). Playwright's `click`, `type`, `press`, `fill` send
   real (trusted) input; `selectOption` and `dispatchEvent` do not, so drive selects with the keyboard (add a harness
   helper) and rewrite checks that used made-up events, unless the check is precisely that a made-up event is ignored.
   `confirm()` boxes: handle with `page.on('dialog')`; add a harness helper to script the next answer and record the text.
   Both suites must end green with every former check kept or replaced by an equivalent (list any you had to drop, with
   the reason). Count checks before and after.
2. New `test/security.test.js`, where Kit runs in a REAL separate world: start it with a CDP session and
   `Page.addScriptToEvaluateOnNewDocument({ source, worldName })` (shim + script), track that world's execution context
   to evaluate inside it when the test needs to (the page-side `evaluate` then plays the attacker). Add this as a harness
   mode (`launch({ world: 'isolated' })`); report uncaught errors from that world through the event channel so `t.done()`
   still sees them. If you find a dependable way to make locators work there too, use it; otherwise drive by coordinates
   and keyboard with small helpers (`rect`, `click`, `text`, `count` inside Kit's world).
   The attacker page runs a script that, after load, replaces a broad set of built-ins with spies that search `this` and
   every argument (deep, bounded) for the key string and record hits: JSON.parse/stringify, String.prototype trim, slice,
   replace, match, includes, startsWith, split, concat, toString, valueOf; RegExp.prototype test, exec; Array.prototype
   push, join, map, forEach, filter, concat, includes, indexOf, slice and Symbol.iterator; Object.keys, entries, assign,
   defineProperty; Function.prototype call, apply, bind; Reflect.apply; the HTMLInputElement value getter and setter;
   Element.prototype.attachShadow; EventTarget.prototype.addEventListener; Promise.prototype.then; Map and Set methods;
   XMLHttpRequest open/send/setRequestHeader; fetch; console methods; plus setters on Object.prototype for `key`,
   `Authorization`, `authorization`, `headers`, `value`, `data`. It also listens at window capture for every key, input,
   beforeinput, paste and clipboard event. Then, with real input: open the chat, type and paste a key, Test, Save,
   reload, open the chat, send a message (scripted reply), open settings again. Checks:
   - the spies and listeners never saw the key or any part of it of 6 or more characters; `host.shadowRoot === null`;
     nothing reachable from the page (walk the whole DOM and every open root; innerHTML, textContent, every field's value,
     attributes, localStorage, sessionStorage, cookies) contains the key, while typed and after saving;
   - run the same flow once more with Kit in the PAGE world (the fallback) against the same spies, with the GM stand-ins
     hardened the same way (they stand in for Tampermonkey's own code): still no sighting from Kit's code;
   - made-up input does nothing: dispatch untrusted keydown for the menu and chat shortcuts and every tool shortcut on
     window, document and the host (nothing opens, nothing swallowed: the page's own listeners still receive them);
     `host.click()`, untrusted mouse and pointer events at the coordinates of every visible Kit button (menu switches, Send,
     "Do it", "Add to my tools", "Try it now", Save, Delete, the scope select): no setting changes, no request, nothing
     saved, nothing run. Include a case where the page first swaps `attachShadow` (too late, Kit captured it) and one in
     the page-world mode where the test hands the attacker the root on purpose: untrusted clicks on the real buttons
     inside it still do nothing (this proves M3 on its own);
   - every-website flows: the card's button opens the browser's question box with the tool's name and the warning lines;
     Cancel saves nothing and says so; OK saves with `sites: ['*']`; the same for changing scope in "Your tools" and for
     saving edited code of a tool that runs elsewhere; a this-site add asks no question;
   - a user's tool running in the page world cannot see the key or Kit's saved values, and cannot press Kit's buttons;
   - a flood of 5,000 `__kitToolError` messages causes at most a handful of saves and no error;
   - closed-mode behaviour in the separate world, each once: menu shortcut opens and closes; a switch flips; a row
     expands; typing in an option's text box types, Enter and Esc work, and the site hears no key; rebinding a shortcut;
     a select changed by keyboard; the chat opens, a message is typed and sent, a card button works, Esc closes; a click on
     Kit leaves the page's focused field focused; a saved tool runs in the page world after reload (through the
     `GM_addElement` stand-in) and its runtime error shows on its row; Clean links still cleans a clicked link and its
     shortcut copies; the strict-security-headers fixture still works;
   - M6: the setup card says "Protected" in the separate world and "Reduced protection" in the page world.
3. Screenshots with `t.shot` (look at each, fix anything visually off): `security-setup-protected.png`,
   `security-setup-reduced.png`. Re-take the existing assistant and clean-links screenshots so they match the new build.

Finish with `node build.js` and a final run of all three suites.

## Final report (plain text, concise)
1. What changed, per measure, and every deviation from this spec with the reason.
2. Exact check counts for the three suites from the final run, and the before/after count for the two old suites.
3. The list of deliberate synthetic actions left in Kit, and anything in the fallback (page-world) mode that you know is
   still exposed.
4. Everything you could not verify. Real Tampermonkey is untested by necessity; say what else.
Do not claim something works unless a check exercised it. If anything is unfinished or failing, say so plainly.
