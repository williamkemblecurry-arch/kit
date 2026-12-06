# Kit: how to write a tool

Kit is one Tampermonkey userscript made of a core plus many small tools. You write ONE tool as ONE file,
`src/tools/<id>.js`, plus ONE test file, `test/<id>.test.js`. Study the reference pair first:
`src/tools/clean-links.js` and `test/clean-links.test.js`.

- Build everything: `node build.js` (writes `dist/kit.user.js`, fails on a syntax error).
- Run your test: `NODE_PATH=/opt/npm-tools/node_modules node test/<id>.test.js` (the harness builds core + only your tools).
- Chromium and Playwright are already installed. Do not install anything. No network is needed or allowed in tests.

## Hard rules

1. Touch only your own files: `src/tools/<your ids>.js`, `test/<your ids>.test.js`, and screenshots under `test/shots/<id>-*.png`.
   Do NOT edit the core files (`src/05-first.js`, `src/10-core.js`, `src/12-selector.js`, `src/20-assistant.js`,
   `src/90-boot.js`), `build.js`, `test/harness.js`, or anyone else's tool.
   If you truly need something from the core, write the request to `core-requests/<your-first-tool-id>.md`, work around it
   inside your own file, and mention it in your report.
2. Your tool file is wrapped in `{ ... }` by the build, so its top-level `const`/`let`/`function` names are private. The whole
   script runs in strict mode. A file whose name starts with `_` is a shared helper: it is included first and NOT wrapped,
   so prefix every name in it (for example `videoBridge…`).
3. Never use `innerHTML`, `outerHTML =`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function`. Build interface with
   `ctx.ui.h()` and `ctx.ui.icon()`. Sites with strict security settings break the others. Reading `textContent` is fine.
4. Everything you add must be undone when the tool is switched off. Use the `ctx` helpers (they clean up automatically), or
   return a function from `start` / call `ctx.cleanup(fn)`.
5. No key, key-up, click or typing meant for Kit may reach the site; and Kit must never swallow keys the user is typing into a
   field. Declare shortcuts in `keys` (the core handles all of this). Single-key shortcuts never fire while typing.
6. Save nothing sensitive: never passwords, never fields whose name/autocomplete suggests a card number, security code, one-time
   code or government ID. Everything saved stays in Tampermonkey storage on the computer; nothing is sent anywhere.
7. User-facing words: plain, sentence case, no exclamation marks, no jargon ("address" not "URL" where it reads naturally).
   Comment the code in plain language; the reader is a curious non-programmer.
8. Performance: nothing heavy at page start. No polling faster than 1 second unless a video is playing. Observe the page
   (MutationObserver) only when the tool needs it, and debounce.
9. `frames: true` only if the tool must also run inside embedded frames (videos, form fields, clicked links). The menu exists only
   in the top window (`ctx.isTop`).
10. Kit keeps to itself (since 1.0.1). The header asks the script manager to run Kit apart from the page (`@sandbox DOM`,
    `@inject-into content`), so write every tool to work both apart from the page and inside it:
    - No `unsafeWindow`, and no reaching for the page's own variables. A property you set on a page element
      (`el._mine = 1`) is seen by Kit only, not by the page's scripts, and the other way round. The DOM itself, events,
      attributes and `postMessage` are shared.
    - Kit's interface is a CLOSED shadow root. Nothing outside it can look in, and seen from `window` or `document`
      every event from inside it looks as if it happened on the `<kit-ui>` element. So never use `event.composedPath()`
      (or `event.target`) to find out what inside Kit's interface an event came from. Ask `ctx.fromUi(event)` and
      `ctx.isTyping(event)` instead; inside your own pieces (a listener on an element you made) `event.target` is fine.
      Never put Kit's root, or anything inside it, where the page could find it (no property on a page element, no global).
    - Real input only. Kit ignores every click, key press and bit of typing that a script made up (`event.isTrusted` is
      false): the core's own listeners let such events pass, a guard on Kit's root stops them from reaching anything
      inside, and a handler you add with `ctx.ui.h(tag, { onclick: … })` (or any other click, key, typing, paste or
      change event) is only called for the real thing. So never call `.click()` on, or `dispatchEvent` at, anything in
      Kit's interface: call the function you want directly. `ctx.on(...)` drops made-up events for you (since 1.1.0);
      a listener you add any other way on `window` or `document` must begin with `if (!event.isTrusted) return;`.
      To open the browser's color, date or file chooser for a box of yours, call `ctx.ui.pick(box)`; to save a file,
      `ctx.saveFile(name, text)`. Both work without a made-up click.
    - What is typed, pasted or copied in any box of Kit's never reaches the site (since 1.1.0 this holds for every
      box, not only the chat's). The core stops `beforeinput`, `input`, the old `textInput` (Chrome still sends it for
      every bit of typed or inserted text, with the text in it), `paste`, `cut`, `copy` and the composition
      events at the window, before the site's listeners, so they never arrive at your box as events either. Text
      dragged out of a box or dropped onto one is kept from the site too (`dragstart` and `drop`, which carry it;
      the site can still tell that something is being dragged across Kit, without the text). Since 1.28.0 a real drop on
      one of Kit's elements is handed by the core to the nearest element under the pointer with `el._drop = fn`; `fn` returns
      `true` when it took the drop (files), and the browser then does not open it (the chat's attached files use this). Say what
      to do on typing with `ctx.ui.h('input', { oninput: fn })` (or `el._input = fn`): the core calls it directly.
      The event you are handed is the one seen at the window, so use your own reference to the box, not
      `event.target`. `change` events never leave Kit's interface, so `onchange` works as an ordinary listener.
      These events are kept from the site even when the browser does not call them real: Chrome marks the last
      event of text put together with an input method (`compositionend`, which carries that text) as not real. Only
      real ones are passed to your handler. An Enter that only accepts such text (`event.isComposing`) does not
      call `_enter`.
    - A step that reaches beyond the site the user is on (saving something that will run on other websites) is not
      confirmed with a button of Kit's. The chat does this with the browser's own `confirm()` box; ask in
      `core-requests/` before adding another such step.

## Registering a tool

```js
Kit.tool({
  id: 'my-tool',                 // lower-case, hyphens; also the file name
  name: 'My tool',               // shown in the menu
  blurb: 'One sentence on what it does.',
  help: 'How to use it, for the user.', // optional, see "The help text" below
  defaultOn: true,               // default true; false = the user must switch it on
  siteMode: 'all',               // 'all' (default): runs everywhere unless switched off for a site
                                 // 'optin': runs only on sites the user switches it on for, plus defaultSites
  defaultSites: ['example.com'], // optin only: sites where it is on from the start (also matches subdomains)
  frames: false,                 // true = also run inside embedded frames
  keys: [                        // shortcuts; the user can change each one in the menu
    { id: 'go', label: 'Do the thing', combo: { code: 'KeyG', alt: true, shift: true },
      when: (ctx, event) => true,   // optional: return false to let the key through to the site
      repeat: false,                // optional: true = fire again while the key is held
      menu: false,                  // optional: true = a "menu key", see "Shortcuts" below
      handUp: false },              // optional: true = the tool's part in a frame may hand this key up, see "Frames" below
                                    // restore: false (optional, since 1.37.0): pressing it does its job even while a panel of
                                    // the tool is minimized, instead of bringing the panel back (Kit zoom's keys)
  ],
  options: [                     // shown in the menu; changing one restarts the tool
    { id: 'speed', label: 'Preferred speed', type: 'number', default: 1.8, min: 0.1, max: 4, step: 0.1 },
    { id: 'loud',  label: 'Play a sound', type: 'toggle', default: true },
    { id: 'style', label: 'Style', type: 'select', default: 'mla', choices: [['mla', 'MLA'], ['apa', 'APA']] },
    { id: 'lead',  label: 'Opening line', type: 'text', default: '' },
  ],
  actions: [ { id: 'find', label: 'Find files on this page', run: (ctx) => {},     // buttons in the tool's menu section
               on: (ctx) => false,            // optional: true draws the button as switched on
               text: (ctx) => 'Stop' } ],     // optional: what the button reads right now (label is the fallback)
  panel: (ctx) => node,          // optional: extra content for the tool's menu section (top window, tool running)
  panelFirst: false,             // optional: true = buttons and panel come before the shortcuts and options
  start(ctx) { /* set up; may return a stop function */ },
});
```

Modifier shortcuts already taken (do not reuse): Alt+Shift+K and Ctrl+Shift+K (Kit menu), Alt+Shift+H and Ctrl+Shift+H
(Hide and edit; the old separate Vanish script uses the same two), Alt+Shift+L (clean links), Alt+Shift+M (the Claude
chat), Alt+Shift+N (Video notes), Alt+Shift+C (Copy with source), Alt+Shift+R (Citation maker), Alt+Shift+Q (Send to
Claude), Alt+Shift+W (Page watcher), Alt+Shift+G (Grab all files), Alt+Shift+Y (Highlighter), Alt+Shift+U (Copy unlocker), Alt+Shift+S (Stay put), Alt+Shift+D (Due soon), Alt+Shift+J (Chinese reading helper), Alt+Shift+P (Command palette), Alt+Shift+=, Alt+Shift+- and Alt+Shift+0 (Kit zoom), Alt+Shift+F (Save page as PDF), Alt+Shift+O (Spell fixer). On a
Mac every Alt+Shift default also answers to Control+Shift with the same letter (see below), so there Control+Shift+K, H, L,
M, N, C, R, Q, W, G, Y, U, S, D, J, P, F, O, =, - and 0 are taken too. Avoid Alt+Shift+T, B, A, I (browser shortcuts on
Windows). Your spec lists yours. Menu keys taken (single keys that work only while Kit's menu is open): H, E, F, C
(Hide and edit). Single keys taken while a video is on the page, and never while typing: D, S, R, G, X, Z, P (Video
keys) and N (Video notes); with no video they go to the site untouched.

### Shortcuts: what the core does with a key press (since 1.1.0)

In this order, for real key presses only: a shortcut being changed in the menu takes the key; then Kit's menu
shortcut; then typing in one of Kit's own boxes (the site hears none of it); then **menu keys**; then the tool that
holds a **mode**; then Esc (`ctx.onEsc`); then every other declared shortcut.

- **Typing in one of Kit's own boxes.** No shortcut fires there, with one exception (since 1.2.0): a shortcut with
  Alt, Ctrl or Cmd in it that belongs to the tool the box belongs to (a box inside that tool's `ctx.ui.layer()` or
  inside its part of the menu). So the keys that opened a tool's panel also close it while you type in it. Your
  handler is called as usual; nothing to declare.
- **Menu keys.** A key declared with `menu: true` works only while Kit's menu is open, and is looked at before every
  everyday shortcut, so a single letter there beats the same letter of any other tool. It never fires while the user is
  typing in a field. If the tool has an action with the same id, the key is shown on that action's button as a hint.
  When shortcuts are changed in the menu, a menu key can only clash with another menu key.
- **Modes.** `const release = ctx.modal({ key(e), pointer(e), move(e) })` takes the keyboard and mouse for a job of
  the tool's own (hide mode is the example). While it is held, `key` is asked about every real key press that got this
  far, and answers: `true` = used (the site neither hears the key nor its key-up, and the browser does not act on it);
  `'typed'` = the browser may type it but the site hears nothing; `'free'` = not used and the mode is resting, so every
  other shortcut works as usual; anything else = not used: the key carries on to the site, but no other tool's
  single-key shortcut fires while the mode is on. `pointer` is handed every real pointerdown, pointerup, mousedown,
  mouseup, click, dblclick and auxclick, and `move` every real mouse move, before the site (use Kit's own `evStopNow(e)`
  and `evPrevent(e)` to keep them from it). These come from listeners Kit added at the very start of the page, so they
  are ahead of the site's own even when the tool was switched on later. Call `release()` when the mode ends.
- **On a Mac**, Option+Shift+letter types a symbol wherever nobody catches it, and Control+Shift+letter never types
  anything. So there a shortcut that is still at its default, and is written Alt+Shift+key, also answers to
  Control+Shift+key, and that form is shown first (chips, hints, `ctx.keyLabel`, the manual sent to Claude). A shortcut
  the user has set is exactly what they pressed. Not on Windows or Linux.
- **Frames.** The menu, and tools without `frames: true`, live in the top window. A real press of Kit's menu shortcut,
  or of a shortcut with Alt, Ctrl or Cmd in it that belongs to such a tool, also works with the cursor inside a frame:
  the frame's Kit keeps the key from the frame's page and hands it up through the saved value `kit:relay` (a page
  cannot write Tampermonkey's saved values; messages and DOM events are never used for this). Frames that have no Kit
  inside (blank frames the page fills in itself, as most text editors are) are listened in on by the window that
  holds them. Single keys are never taken from a frame. A key with `when` is not handed up. Your handler is then
  called with no event, so do not rely on its argument.
  A tool with `frames: true` runs inside the frame itself, so the core hands nothing up for it. If such a tool keeps
  its interface in the top window (Video notes does: its panel), it declares the key with `handUp: true` and, in the
  frame, sets the handler to `() => ctx.handUp('keyId')`. The same key's handler is then called in the top window
  (again with no event). This travels through `kit:relay` like every hand-up, never through a message, and the top
  window accepts it only for a key declared that way. Single keys may be handed up like this, because the tool's
  own part in the frame has already decided that the key was meant for it (give it a `when`).

### The help text (`help`, optional)

Kit has a built-in chat with Claude (`src/20-assistant.js`, a core file). With every message it sends Claude a manual
written on the spot from the registry: each tool's id, name, whether it is on, its `blurb`, its `help`, every shortcut with
its current keys, every option with its current value and what it allows, and every action. That manual is all Claude
knows about your tool, so:

- `help` is 2 to 6 plain sentences on how to use the tool, written for the user, not for a programmer. Say what to press
  or click, what the user will see, and anything that is easy to miss. Do not repeat the shortcut keys themselves (the
  manual lists the current ones, and the user may have changed them); write "press its shortcut". (Hide and edit, which
  is several tools in one, has about 1,200 characters; keys that cannot be changed, such as the ones inside its
  modes, may be named.)
- Give every key, option and action a `label` that makes sense on its own. The chat shows them in sentences such as
  "Change Video keys: Preferred speed to 2" and "Set Copy with source: Copy to Ctrl+Shift+C".
- The chat can propose switching your tool on or off, changing an option (checked against its `type`, `min`/`max` and
  `choices`), changing a shortcut, and running an action. Nothing happens until the user presses the button on the card.
  An option change restarts your tool, exactly as it does from the menu, so no extra work is needed.

### Offering functions to other tools (`Kit.api`, rarely needed)

A tool may put a few functions at `Kit.api.<its id>` in `start` for other parts of Kit to call, and must delete them again
in its stop function. Callers must cope with the entry being absent. The chat uses this for hiding rules: when a tool with
id `vanish` is running and `Kit.api.vanish` has `addRule(sel)`, `addWord(text)`, `validSel(sel)`, `coversPage(sel)` and
`cleanWord(text)`, Claude may propose hide rules and word rules, which are handed to those functions on a click.

### Asking Claude from a tool (`kitClaudeAsk`, since 1.19.0, rarely needed)

A built-in tool that needs one short answer from Claude (the Chinese reading helper does) uses the chat's own
connection through two core functions in `src/20-assistant.js`, never a copy of its own. The key stays where it is: read
in one place, sent only as the Authorization line, and never handed to the tool.

| Call | What it does |
|---|---|
| `kitClaudeReady()` | true when an API key is saved in the Claude chat. Says yes or no, never the key |
| `kitClaudeAsk(instruction, text, model)` | one request: `instruction` (fixed, written in the tool) as the system text and `text` as the only message, nothing else (no page outline, no manual, no chat history). `model` must be one the chat offers, else the chat's own choice is used. Resolves `{ ok: true, text }`, `{ ok: false, error }` (plain words) or `{ ok: false, noKey: true }` |

Send only what the user chose to send, say so in the tool's interface, treat the answer as untrusted text (check its
shape, show it with `text:` only), and ask only on a real click or key press.

The person's own tools (made in the chat, run in the page's world) ask through `kit.ask(prompt, { model, system })`
since 1.30.0 (`asstToolAsk` in `src/20-assistant.js`, test `test/tool-ask.test.js`). The question travels over the
tool's own channel to Kit, which asks with the key and hands the answer back; the key never reaches the page or the tool.
A tool may ask only after the person switches on "May ask Claude" in its Settings box (`settings.tools['user-<id>'].claude`,
which neither the tool nor the site can write). The site can see, and could fake, what passes on that channel, so asks
are capped: 3 waiting and 20 a minute per tool, 100,000 characters per question.

Since 1.33.0 a tool registers a floating panel of its own with `kit.panel(panelElement, name, titleBar)`: a minimize
button (–) goes into the title bar (or the panel's top-right corner), the tool's code hides the panel and tells Kit
("min" on its channel), Kit shows the same widget as for its own panels, and Restore or the tool's shortcut tells the
tool to show it again (`asstPanel` in `src/20-assistant.js`; at most 10 panels per tool, names cut to 40 characters).

### Listing and running Kit's commands (`kitCommands`, `kitChatDraft`, since 1.20.0, rarely needed)

The command palette (`src/tools/palette.js`) is built on two core functions. Call them only on a real click or key press.

| Call | What it does |
|---|---|
| `kitCommands(skipToolId)` | (`src/10-core.js`) every command Kit can carry out right now, read fresh from the registry: `[{ id, label, hint, run }]`. It holds Kit's own commands (open the menu, put the windows back, open the Claude chat), every action and shortcut of each tool running in this window (the person's own tools too; a menu key or a key whose `when` says no is left out), and for every built-in tool that is on "Switch <tool> off/on for this site" and "Open <tool> in the menu". `run()` goes through exactly what the menu or the key uses (an action's `run(ctx)`, a shortcut's handler with no event, `useHere(def, on)` for the site switch, `openMenu(id)`). `id` stays the same between pages (`act:`, `key:`, `site:`, `menu:` and `core:` with the tool and action or key id); `hint` is the key as text, or empty. Another core part adds a command with `coreCommands.push({ id, label, run, ok, covers })` |
| `kitChatDraft(text)` | (`src/20-assistant.js`) opens the Claude chat with `text` in its box after anything already typed there, not sent. False when the chat is switched off on this site |

### The menu's search, Settings boxes and settings page (since 1.25.0, core)

Each tool's part of the menu draws its name, shortcuts, options and site switch inside one Settings box
(`toolSettings(def, ctx, extraLines, siteLine)` in `src/10-core.js`; the person's own tools use it too). The person may
rename a tool there: show a tool's name to the person with `toolName(def)`, never `def.name` (the chat's manual gives
both). The search bar matches names, blurbs, and the labels of keys, options (and their choices) and actions, so keep
those labels meaningful. The gear opens the menu's own settings, saved as `settings.menu` in `kit:settings`; read one
with `menuPref(id)`. The menu's shortcut can be changed: use `menuKeys()` / `menuShown()`, not fixed keys.
Since 1.26.0 the tools may be shown as a list, grid or gallery (`menuPref('view')`, drawn by `toolList(rows)`; keep a
tool's name and `blurb` short, as tiles show them), and the person may choose colours of their own
(`menuPref('colors')`), which Kit's other windows take too. So colour your windows with `var(--bg)`, `--fg`, `--mute`,
`--raise`, `--line` and `--acc`, not fixed colours.
Since 1.43.0 the menu sorts by use ("Most used", the default; `rankTools` in `src/10-core.js`). A use is counted by the
core with `kitUse(toolId)` (saved as `kit:uses`, never in the settings): a declared shortcut, an action's button, opening
the tool's part of the menu, or one of its commands in `kitCommands`. So a tool needs to do nothing to be counted; a
button inside a tool's own panel is not counted. Each tool row shows a small count, "Suggested here" shows up to 3 tools
used most on the site, and tools that mostly work by themselves sit in "Working in the background" at the bottom
(`BG_TOOLS` lists where built-in tools start; the person moves them with their Settings box, saved as
`settings.tools[id].bg`, and pins with `settings.tools[id].pin`). That section starts closed (`kit:menu-bg`); the test
harness opens it unless a test sets `kit:menu-bg` to `'false'` (test `test/menu-uses.test.js`).

## The `ctx` object

| Call | What it does |
|---|---|
| `ctx.id`, `ctx.isTop`, `ctx.host`, `ctx.mac` | tool id; true in the top window; site name without `www.`; true on a Mac |
| `ctx.opt(id)` / `ctx.setOpt(id, value)` | read / save one of your options |
| `ctx.data.get(fallback)` / `.set(value)` / `.update(fn, fallback)` | your tool's one saved JSON value. `update` re-reads first (safe across tabs); `fn` may mutate and return nothing |
| `ctx.onData(fn)` | called when another tab changed your saved value |
| `ctx.on(target, type, handler, options)` | addEventListener that is removed when the tool stops. Made-up events (`isTrusted` false) are not passed on, unless the options say `{ untrusted: true }` |
| `ctx.onKey(keyId, handler)` | what a declared shortcut does (the handler may be called without an event, see "Frames" above) |
| `ctx.keyLabel(keyId)` | the shortcut as text ("Alt+Shift+C"; on a Mac "⌃⇧C or ⌥⇧C"), for hints |
| `ctx.handUp(keyId)` | in a frame: hand a shortcut declared with `handUp: true` up to this tool in the top window (see "Frames" above). Returns false in the top window |
| `ctx.afterKey(event, fn)` | run `fn` once the key of this key press has come up again (at once if Kit did not take the key, or without an event). Use it before moving the cursor into a frame after Enter or a shortcut: moved at once, the frame's page would hear the key come up |
| `ctx.modal({ key, pointer, move })` | take the keyboard and mouse for a mode of your own; returns the function that lets go (see "Shortcuts" above) |
| `ctx.openMenu(toolId)` / `ctx.closeMenu()` | open Kit's menu with that tool's part (yours if left out) expanded and in view / close the menu |
| `ctx.menuOpen()` / `ctx.sectionOpen()` | is the menu open / is it open with your tool's part expanded |
| `ctx.onMenu(fn)` | `fn(true)` when the menu opens, `fn(false)` when it closes |
| `ctx.menuCommand(label, fn)` | an entry in the Tampermonkey toolbar menu; removed when the tool stops, or by calling what it returns |
| `ctx.siteOff(host)` / `ctx.siteOff(host, true or false)` | is your tool switched off for that site / switch it (this is the "Use on …" switch of the menu) |
| `ctx.every(ms, fn)` / `ctx.after(ms, fn)` | timers that are cleared when the tool stops |
| `ctx.observe(target, options, fn)` | a MutationObserver that is disconnected when the tool stops |
| `ctx.cleanup(fn)` | run `fn` when the tool stops |
| `ctx.onEsc(fn)` | while registered, Esc calls `fn` (latest registered wins) and is kept from the site. Returns an "unregister" function |
| `ctx.whenBody(fn)` / `ctx.whenLoaded(fn)` | run once `<body>` exists / once the page's HTML has arrived |
| `ctx.css(text)` | add CSS to the PAGE (works on strict sites). Returns `{ set(text), remove() }` |
| `ctx.ui.layer()` | a container in Kit's closed interface for your floating pieces (fixed, full-window, click-through; its children are clickable) |
| `ctx.ui.css(text)` | CSS for your pieces inside Kit's interface. Prefix class names with your tool id |
| `ctx.ui.window(el, { handle, resize, min, id, changed })` | makes a floating piece of yours (position: fixed) a window the user can move by `handle` (its title bar; buttons and boxes in it keep working), resize from its edges (`resize`: `'both'`, `'x'` for width only, or `false`) and double-click to put back. `min`: `{ w, h }`. Its place is saved in `kit:layout` under your tool id (or `id`) and applies on every site, after reloads and live in other tabs; a place that does not fit is shown fitted. Returns `{ apply(), place(p), get(), reset() }`: call `apply()` after showing it. A placed window has the attribute `data-placed`: make room for Kit's other windows only with `:not([data-placed])` rules. The menu (`menu`), the chat (`chat`), Video notes and the Hide and edit bar use it Since 1.33.0 it also gets a minimize button (–) in `handle` (before its last button, the close button): see `ctx.ui.minimize`. `minimize: false` leaves it out; `minimize: { el, bar, name }` names the part to hide, where the button goes and the widget's name (default: the tool's name). The returned object then also has `minimize()`, `restore()`, `minimized()` |
| `ctx.ui.minimize(el, { bar, end, name, id })` | (since 1.33.0) a minimize button (–) for a floating piece that is not a window (a pill, the command palette), put in `bar` before its last button (at its very end with `end: true`). Pressing it hides `el` (the attribute `data-kit-min`, `display: none`) and shows a widget in the top-left corner with the name and one Restore button; the widgets stack. Restore, any of the tool's shortcuts (not menu keys), or putting Kit's windows back brings it back as it was. While minimized, the tool's Esc is left to the site. A piece the tool hides (`hidden`) or removes takes its widget with it. Nothing is saved. A rule that makes room for another window should add `:not([data-kit-min])`. Returns `{ min(), restore(), is(), off() }`. Since 1.41.0 every window and panel given a "–" (except with `end: true`) also gets Kit zoom's − 100% + buttons next to it, and is marked `data-kz`. Since 1.44.0 Kit zoom never changes the window itself: its children (except the resize edges and the title bar, which gets `data-kz-bar` and stays at its normal size) are drawn at Kit's size with CSS `zoom`, so the window keeps its width, height and place and its body should scroll (`overflow:auto`) when the content is bigger. Inside a zoomed part `100vh`/`100vw` in your CSS still mean the whole browser window (the core divides them by the zoom). A card you place next to something on the page gets `data-kz` and is placed with `kitZoomPlace(el, left, top)` and measured with `kitZoomSize(el)`, both in screen pixels (the highlighter's bubble does this). Core: `uiMini`, `miniShow(id)`, `miniDot(id)` (the chat's dot) in `src/10-core.js` |
| `ctx.ui.lift(px)` | keep that much room free along the bottom edge for a bar of your own: Kit's messages and the chat sit above it. `0` gives it back |
| `ctx.ui.pick(box)` | open the browser's own chooser for a color, date or file box of yours (no made-up click). Returns false if the browser would not |
| `ctx.ui.h(tag, props, ...children)` | make an element. props: `class`, `text`, `on<event>` (clicks, keys and typing: real input only, see rule 10), any property, else an attribute |
| `ctx.ui.icon(path, size)` / `ctx.ui.I` | a line icon from an SVG path; `I` has x, chev, check, plus, trash, copy, save, eye, play, pause, link, clock, pencil, file, note, send |
| `ctx.toast(text, actions)` | small message bottom-left. `actions`: `[{ label, run }]`. Returns `{ close() }` |
| `ctx.copy(text, html)` | copy to the clipboard (rich text if `html` is given). Resolves true/false |
| `ctx.openTab(url)` | open a new tab |
| `ctx.notify(title, text)` | desktop notification |
| `ctx.download(url, name)` | save a file. Resolves `{ ok }` or `{ ok: false, error }` |
| `ctx.saveFile(name, text, type)` | save text as a file through the browser's own download. The page sees neither the click nor the file |
| `ctx.beep()` | a short tone |
| `ctx.pickElement(label)` | lets the user click an element; resolves the element or null (top window only; closes the menu) |
| `ctx.selectorFor(el)` | a CSS selector that finds that one element again |
| `ctx.cleanUrl(url)` | the address without tracking tags |
| `ctx.fmtDate(date, 'long'|'short'|'iso')` | "November 30, 2026" / "Nov 30, 2026" / "2026-11-30" |
| `ctx.isTyping(event)` / `ctx.fromUi(event)` | is the user typing in a field (of the page or of Kit) / did the event come from Kit's own interface. The only way to ask, now that the interface is closed |
| `ctx.refreshMenu()` | redraw the menu (after your saved data changed) |

A text box in the menu keeps its text and its cursor when the menu is redrawn, if it is the same element as before
(keep your panel's node and return it again from `panel`), or if the new box has the same `data-keep="name"` as the old.
Mind one thing if your box acts on `blur` or `change`: when a redraw takes a focused box away, the browser tells it
"blur" (and "changed", if it was typed in) all the same, while the box is still in the menu. That is not the user
leaving the box. The core's own option boxes skip it (the core sets `ui.drawing` while it redraws); a tool that
rebuilds rows of its own keeps a flag of its own around the rebuild, as Hide and edit does for a rule being edited.

The selector engine and a few of the core's own helpers are plain names in the script, which a built-in tool may use
directly (Hide and edit does): `uniqueSelector`, `ownSelectors`, `describe`, `stableClasses`, `looksGenerated`,
`STATE_RE`, `KIND_ATTRS`, `qsa`, `count`, `matches`, `isOnly`, `str`, `dot` (all in `src/12-selector.js`), and
`evStopNow`, `evStop`, `evPrevent`, `evTarget` (`src/05-first.js`: Kit's own copies, which a page cannot swap), and
from the core `IS_TOP`, `topHost()` (the site of the top window as far as a frame can tell, or null) and
`toolState(def, host, asTop)`. Do not give a name of your own the same name as one of these.

### The video bridge (`src/tools/_video.js`, a shared helper)

For any tool that needs "the video on this page", also when it sits inside an embedded frame. The helper does nothing
until a tool uses it. Start with `ctx.cleanup(videoBridgeUse());` (in every frame the tool runs in), then:

| Call | What it does |
|---|---|
| `videoBridgePresent()` | is there a video in this window, or in a frame below it that has reported one |
| `videoBridgeCommand(name, arg)` | a promise of the answer, or of null after 600ms. Runs on the video in this window if there is one, else in the frame. Names: `rate`, `rateBy`, `seekBy`, `seekTo` (each with a number), `time` (gives `{ t, d, rate, paused }`), `pip`, `toggle` (with 1: play only, with 0: pause only) |
| `videoBridgeLocal()` / `videoBridgeCounts(video)` | the video in this window the keys are for (playing, else used last, else largest in view), or null / is this one worth counting (not small, not a silent background loop) |
| `videoBridgeWatch(fn)` | `fn(name, video, answer, number)` after every command carried out in this window, whoever asked. Returns the function that stops it |
| `videoBridgeTopRuns(def)` | in a frame: is this tool running in the top window too (use it in `when`, so that "Use on this site" and pausing Kit also hold inside frames from other sites) |

The windows talk in messages (`postMessage`), which any page can imitate. So the bridge carries playback commands and
nothing else, checks every message's shape, takes commands only from a window above and reports only from a window
below, and lets only numbers and true/false through. Never add a command that saves, opens or changes anything, and
never save something just because a command arrived: save in the window where the real key was pressed.

Ready-made classes inside Kit's interface: `.card` (dark rounded panel), `.b` (button), `.b.on` (a button that is switched on), `.b.acc` (main button), `.b.bad`,
`.ib` (icon button), `.in` (text input), `.mute`, `.mono`, `.note`, `.tag`, `.line` (a row; give one child `.grow`), `.acts`.
Colours: `var(--fg)`, `--mute`, `--bg`, `--raise`, `--raise2`, `--line`, `--acc` (teal), `--acc-ink`, `--warn`, `--bad`.
An `<input>`/`<textarea>` inside Kit's interface can have `el._enter = fn` and `el._esc = fn` for Enter and Esc, and
(since 1.20.0) `el._key = fn` for any other key without Alt, Ctrl or Cmd (the arrows, say): return `true` when the
box used the key, and the browser then does not act on it. The site hears none of these keys either way.

## Build budget (the user's standing instruction: keep builds cheap and quick; lightened in 1.26.0)
- New checks per change: about 3 to 5, on the main job and that switching it off leaves nothing behind. A short safety
  check only where a change touches the API key, saved tools, or what a website could do to Kit.
- Reuse existing fixture pages and harness helpers. Write a new test page or helper only when none fits.
- While working, run only your own test file. Before releasing, run it again plus only the existing suites for the
  parts you touched (a menu change: `menu-settings`; the chat: `assistant`; a core safety rule: `security`), one
  after the other. Not every suite: the "Check Kit" workflow quick-tests each upload.
- An old check that fails only because it expected the old look, position or count: fix it in the smallest way.
- No browser experiments unless a failure cannot be understood from its error. No mutation runs. No separate-world runs.
- Read only what you need: grep and line ranges, not whole files.
- A screenshot only when the change is something you see, looked at once. Short progress notes and a short report.

## Tests

**The standard since 1.26.0 (the user wants faster releases).** The "Build budget" above wins over anything below.
One new test file per tool, or new checks in the file that fits, with about 3 to 5 checks on the main paths. No
mutation runs and no exhaustive edge cases. While working, run only your own file; before releasing, the suites for
the parts you touched, one after the other (never in parallel). If an old check fails only because it expected an
old fixed position, size or count, update it in the smallest way and say so in your report. A short safety check only where a
tool touches the API key, saved tools, or what a website could do to Kit (for example made-up input). What follows
describes the suites and the harness; the long lists below are now a menu to pick from, not a requirement.

The test files: `clean-links`, `assistant`, `security`, `vanish` (every check of the old Vanish script's own tests),
`vanish-kit` (what is new with Hide and edit as a Kit tool), `anywhere` (shortcuts inside frames, and on a Mac),
`video-keys` (with the video bridge), `video-notes`, `windows` (moving and resizing Kit's windows), `copy-source` and
`cite` (which checks the citation formats by running the formatting part of `src/tools/cite.js` directly in the page).
Some of them can run one part alone while you work on it: `node test/vanish-kit.test.js keys` (the parts are `move`,
`switches`, `keys`, `chat`, `apart`, `pictures`), `node test/security.test.js typing` (typing into every kind of
box, in both worlds), `node test/video-keys.test.js frames` (`top`, `frames`, `forged`, `none`, `speed`, `modes`,
`strict`, `apart`, `off`, `words`, `pictures`) and `node test/video-notes.test.js pages` (`notes`, `pages`, `frames`,
`liar`, `keys`, `off`, `strict`, `apart`, `words`, `pictures`). A run for the record is always the whole file.

A real video for tests: `test/video-clip.webm` (15 minutes, silent, a clock as its picture) is served by
`test/video-pages.js`, which also has the lecture pages with the video in the page, in a same-site frame, in another
site's frame and two frames down. Headless Chromium plays it, skips in it, and does picture-in-picture and full
screen after a real click or key press.

One thing to know about frames in the harness: in a frame of the SAME site the script is started once, in the frame's
first, empty page, and that window is then reused for the real page. A listener put on `document` at start is lost
there; a listener on `window` lives on. Listen at the window (in the capture phase for events that do not travel up,
such as a video's `play`). With `blank: false` the script is not started in same-site frames at all.

Use `test/harness.js` (read its header comment). Kit is tested exactly as shipped, with its interface closed, so:

- Look into Kit's interface with `t.ui('<selector>')` (a Playwright locator through the harness's `kit=` selector), `t.row('<id>')`
  and `t.toasts()`. `page.locator('kit-ui …')` and `document.querySelector('kit-ui').shadowRoot` find nothing any more; inside
  `page.evaluate` use `window.__kitRoot` (put there by the harness, not by Kit).
- Send real input: Playwright's `click`, `dblclick`, `type`, `press` and `fill` are real. `selectOption` and `dispatchEvent`
  are made up and Kit ignores them: change a list with `await t.choose(locator, value)`, paste with
  `await t.setClipboard(text)` and then `Control+V`.
- A question box from the browser (`confirm()`) is answered with `t.answer(true)` or `t.answer(false)` before the click that
  opens it, and is written down in `t.dialogs`.
- `launch({ world: 'isolated' })` starts Kit in a real separate JavaScript world, as `@sandbox DOM` asks for. Locators cannot
  see into Kit there: use `t.kit` (`t.kit.click(sel)`, `.text(sel)`, `.count(sel)`, `.value(sel)`, `.choose(sel, value)` and
  friends, which also work in the ordinary mode). `test/security.test.js` is the core's own test of all of this and shows
  each of them in use. If your tool has pieces in Kit's interface or listens for keys, give it one run in this mode.

Things a test may cover (pick the ones that matter for the tool, within the standard above):

- Fixture pages are plain HTML strings served through `route`; use made-up hosts ending in `.test`.
- Check real behaviour through the page, not internals. Read saved state with `t.data('<id>')` and `t.settings()`.
- Cover: the main job; each option; each shortcut; switched off means fully off (nothing left on the page); the per-site
  switch if it matters; a reload (state survives); no keys leaking to the site (the fixture can record key events as the
  reference does); typing in a page field still types; no uncaught errors (`t.done()` checks the last page).
- Where it applies: content that arrives late, an embedded frame, and a page with strict security headers
  (`Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'self'; connect-src 'self'; require-trusted-types-for 'script'`).
- Take at least one screenshot of the tool visibly working (`await t.shot('<id>-something.png')`), LOOK at it with your
  image viewer, and fix anything that looks broken (overflow, overlap, unreadable text, off-screen pieces).
- The Claude chat is part of the core, so its row and its "Ask Claude" button are in the menu during every test. Scope what
  you count to your own row (`t.row('<id>')`), as the reference test does.
- Optional extras in the harness (see its header): `sandbox: true` hides the GM_* functions from the page as Tampermonkey
  does, `extra: [{ name, code }]` builds a stand-in tool into the script for one test, `t.saved(key, fallback)` reads any
  saved value, `t.saves` lists every write to saved values, and `GM_xmlhttpRequest` / `GM_addElement` have stand-ins that
  record what was asked of them in `t.events`. A second tab (`await t.context.newPage()`) and every frame hear changes
  to saved values, as under Tampermonkey. `platform: 'mac'` or `'windows'` sets what the browser says it is,
  `blank: false` keeps the script out of blank frames (as Tampermonkey does), `t.symbolKey(code, text)` sends a
  key that carries a symbol as its text, the way a Mac sends Option+Shift+letter, and `t.dragText(from, to)` drags
  selected text from one point to another (Playwright's own mouse cannot drag out of Kit's boxes: it waits to hear
  "dragstart" in the page, which Kit keeps to itself).

## Report format (your final message)

1. Per tool: what it does as built, and every deviation from the spec with the reason.
2. Exact check counts per test file.
3. Known limits and anything you could not verify. Do not claim something works unless a check exercised it.
4. Any core request you filed.
