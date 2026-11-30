# Kit 1.1.0: Vanish moves into Kit as the "Hide and edit" tool

The user's words: "The vanish/element hiding tool should be one among other tools, I want it so when I click
option+shift+k to pull up a menu where I can access all the tools with the element hiding tool among them."

Vanish is his finished, standalone Tampermonkey script: /home/claude/vanish/vanish.v1.2.1.js (2,924 lines, read it all,
including the header comment that lists every control). Its tests: /home/claude/vanish/test/run.js (224 checks) and
test/v121.js (37 checks). NEVER edit anything in /home/claude/vanish; it is the reference and the user still runs it.

Kit is /home/claude/kit. Read DEV.md, SPEC-security.md, SECURITY-PROGRESS.md, every file in src/, build.js,
test/harness.js and the three test files first. Current state: `node build.js` OK; clean-links 16/16, assistant 261/261,
security 132/132 (`cd /home/claude/kit && NODE_PATH=/opt/npm-tools/node_modules node test/<name>.test.js`).
You are the only builder: you may edit any file under /home/claude/kit, including the core, but keep core changes small
and keep all three suites green. Chromium and Playwright are installed. Install nothing. No network in tests.
Keep progress notes in /home/claude/kit/VANISH-PROGRESS.md as you go (done, left, current counts).

## The goal
Everything Vanish 1.2.1 does, done by a Kit tool, with nothing lost: click-to-hide with per-site and every-website
rules, undo, peek and restore, hide by word (whole item or just the word, table-aware, label-aware), hide for now
(Shift+click), edit mode (edit text, smaller, bigger, text colour, background, dim, unstick, hide, reset), focus mode,
clear pop-ups, self-repairing rules, export and import, the bar with its hints, hover previews in the rule list. Port
the code; do not rewrite behaviour. Where Vanish and Kit already share a piece (the selector engine in
src/12-selector.js, page styles, toasts, the interface helpers), keep ONE copy in the core, brought up to 1.2.1's
version if they differ.

## Shape
- One tool file `src/tools/vanish.js`: `Kit.tool({ id: 'vanish', name: 'Hide and edit', blurb: 'Click anything to hide
  it for good, hide by word, clear pop-ups, and restyle or focus parts of a page.', frames: false, siteMode: 'all',
  defaultOn: true, ... })`. Keep Vanish's numbered sections and plain-language comments.
- Its menu content is the tool's `panel(ctx)` inside Kit's menu: the four mode buttons (Hide mode, Edit mode, Focus
  mode, Clear pop-ups) first, then hide by word, then this site's rules with their previews and switches, the advanced
  selector box, other sites, export / import, and the rest of what Vanish's menu offers. Kit's menu is narrower than
  Vanish's was: lay it out for that width and look at screenshots. A box being typed in must keep its text and cursor
  when the menu redraws.
- Floating pieces (the bar, highlight boxes, edit tools, labels) live in `ctx.ui.layer()` with `ctx.ui.css`.
- "Pause on this site" is replaced by Kit's own per-site switch for the tool. Kit's whole-site pause also stops it.
  Switched off (globally, for the site, or Kit paused) means fully off at once: everything hidden reappears, removed
  words come back, style edits and marks are gone, no listener or observer is left.
- Saved data: the tool's one saved value (`ctx.data`, key `kit:data:vanish`) with the SAME inner shape as Vanish's
  `vanish:v1` (`{ v, sites: { host: { rules, words }, '*': … } }`), every edit through one read-modify-write function
  with undo snapshots as now, and changes from another tab applied live.
- Saved rules must apply before the page first draws (the tool starts at document-start; no flash of hidden things).
- Marks the tool puts on the page (`data-vanish-*`, class names, style element ids, highlight names) get NEW names
  (for example `data-kv-*`), so the old standalone script and this tool can run side by side without touching each
  other's marks.

## Keys
- `open`: Alt+Shift+H (and Ctrl+Shift+H as a second declared key): opens Kit's menu with the Hide and edit section
  expanded and in view; pressed again with that section showing, closes the menu. Rebindable like any Kit shortcut.
- With Kit's menu open and no box in focus: H = hide mode, E = edit mode, F = focus mode, C = clear pop-ups, as in
  Vanish. Add to the core a key kind for this (for example `menu: true` on a declared key): it fires only while the menu
  is open, wins over every other tool's single-key shortcut, and its key is shown as a hint on the matching button.
- Inside a mode everything works exactly as the Vanish header comment lists (M menu, T move the bar, Esc back one step,
  click, Shift+click, arrows, Alt+scroll, S, Z, P; focus mode gives the keyboard back to the page). Add to the core a
  small "mode" facility (for example `ctx.modal({ key(e) })` returning a release function): while a tool holds it, that
  tool sees every real key press first (after Kit's menu shortcut and typing in Kit's own boxes), and no other tool's
  single-key shortcut fires. Keys the mode does not use still reach the page, as in Vanish.
- No key, key-up or click meant for the tool may reach the site, and nothing is swallowed that it does not use.

## Core changes this needs (keep each small; document them in DEV.md)
1. The `menu: true` key kind and `ctx.modal`, as above. `ctx.openMenu(toolId)` and a way to ask whether the menu is open.
2. `ctx.on(...)` ignores made-up events (`isTrusted` false) by default; `{ untrusted: true }` in its options opts out.
   A click the page makes up during hide mode must not create a rule.
3. Close the gap SECURITY-PROGRESS.md lists as left open: text typed into ANY box in Kit's interface (option boxes,
   the word box, the selector box, rule fields) must not reach the site as `beforeinput`, `input`, `change` or
   composition events, in either world, while the tool that owns the box still hears it. Add checks to
   test/security.test.js (both worlds) with a spying page.
4. `ctx.menuCommand(label, fn)` (Tampermonkey toolbar menu entries that are removed when the tool stops), used for:
   Turn on / off hide mode, Clear pop-ups, Peek at what is hidden.
5. Anything else you find you need; say what and why in the report.

## Moving from the standalone script
- Import must accept an export file made by standalone Vanish 1.2.1 exactly as that script writes it (produce a real
  one in a test by running the standalone script in the harness, or build it from the export code, and say which). A
  site marked `paused` in the file becomes "Hide and edit is off on that site" in Kit's settings. Export writes a file
  the standalone script could import again.
- Imported style rules and selectors are validated exactly as Vanish validates them.
- When the tool has no rules or words at all, its panel shows a short card: "Moving from the separate Vanish script?
  1. Open its menu and choose Export. 2. Choose Import here. 3. Switch the old script off in Tampermonkey."
- When the old script is running on the page (its `<vanish-ui>` element or its marks are present), the panel shows one
  line saying so and that it should be switched off once the rules are imported.

## The Claude chat
- In `start`, set `Kit.api.vanish` to the real `{ addRule, addWord, validSel, coversPage, cleanWord }` in the shapes
  src/20-assistant.js already calls, and remove it on stop. Hide and word cards from the chat must make ordinary rules.
- Give the tool a `help` text Claude can teach from: how to open it, the four modes and what each key does inside them,
  hide by word and its two actions, peek and restore, export and import. For this tool `help` may run to about 1,200
  characters. Do not hard-code the rebindable shortcuts in it.
- Every option, action and key gets a label that reads well in the chat's sentences. Declare the four modes and
  "Clear pop-ups", "Peek at what is hidden", "Undo the last change" as `actions`, so the chat can offer them.

## Also
- Fix the plural bug ("2 matchs").
- `@version` 1.1.0; update the header description and the plain-words comment (how hiding works, from Vanish's header,
  shortened, and the tool's keys).
- DEV.md: the new core pieces; the taken shortcuts list.

## Tests
- `test/vanish.test.js` (split into two files if it helps): every check in /home/claude/vanish/test/run.js and
  test/v121.js ported to the Kit harness (closed interface, `kit=` selectors, real input, `tools: ['vanish']`), kept or
  replaced by an equivalent. Give the counts: ported as is, adapted (menu and shortcut differences), dropped (each with
  its reason; "pause on this site" checks become per-site switch checks, not drops).
- New checks: import of a standalone 1.2.1 export (rules, words, style rules, a paused site, the every-website bucket)
  and export round trip; switching the tool off for the site, globally, and pausing Kit each undo everything at once and
  switching back on restores it; no flash at page start; another tab's change applies; the `open` shortcut and the
  menu-open keys H/E/F/C; a stand-in tool with single keys S, Z, P, M and H proves the mode wins while a mode is on and
  the stand-in gets its keys back afterwards, and that H/E/F/C win only while the menu is open; made-up clicks and keys
  in every mode do nothing and reach the page; a box keeps its text across a menu redraw; the migration card and the
  old-script line (run the standalone script next to Kit in one test: neither disturbs the other's marks); the plural.
- Chat integration (add to test/assistant.test.js or a new file, with the REAL tool): a hide card and a word card
  create ordinary rules that hide things; the manual sent to Claude contains the tool's help, keys and actions; a
  `<kit-run>` for an action works on click.
- Separate-world smoke (`world: 'isolated'`, driven by coordinates and keyboard): a saved rule hides before first
  draw; a word rule hides an item and "just the word" removes the word; peek draws its highlights without error; hide
  mode with real mouse and keys makes a rule; an edit-mode style change applies and survives reload; the strict
  security headers fixture works; nothing typed into the word box reaches the page.
- Screenshots via `t.shot` (look at each one, fix overflow, overlap, unreadable or off-screen pieces):
  `vanish-menu.png` (the section open with rules and words), `vanish-hide-mode.png` (the bar and a highlighted
  selection), `vanish-edit-mode.png`, `vanish-words.png`, `vanish-migrate.png`, and the menu with the chat open beside it.

Finish with `node build.js` and a final run of every suite (clean-links, assistant, security, vanish).

## Final report (plain text, concise)
1. What was built and every deviation from this spec or from Vanish 1.2.1's behaviour, with the reason.
2. Exact check counts for every suite from the final run; for the ported checks: as is / adapted / dropped.
3. Every core change (file and what).
4. Known limits and everything you could not verify (real Tampermonkey and real sites are untested by necessity).
Do not claim something works unless a check exercised it. If anything is unfinished or failing, say so plainly.
