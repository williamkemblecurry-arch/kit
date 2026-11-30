# Vanish moves into Kit as "Hide and edit" (Kit 1.1.0): progress notes

Source of truth: SPEC-vanish-tool.md. One builder, small steps. Updated at every milestone.
Reference (never edited): /home/claude/vanish/vanish.v1.2.1.js, test/run.js (224 checks), test/v121.js (37 checks).

## Baseline (before any change)
- node build.js OK
- clean-links 16 / 16, assistant 261 / 261, security 132 / 132

## Plan (milestones)
1. Core additions (ctx.on real-only, typing kept from the site for every box, ctx.modal, menu keys, openMenu and
   friends, menuCommand, saveFile, lift, panel-first sections, action extras, focus kept across a redraw).
2. Tool: saved data, stylesheet, words.
3. Tool: hide, edit and focus modes, pop-ups, repair.
4. Tool: floating bar, panel in Kit's menu, import and export, migration card.
5. Chat: Kit.api.vanish, help, actions.
6. Tests: port run.js and v121.js; new checks; separate-world smoke; screenshots.
7. DEV.md, header, final build and every suite.

## Decisions made while reading (so a later reader need not rediscover them)
- The tool file sits in the same script scope as the core, so it uses the selector engine's names from
  src/12-selector.js directly (qsa, count, matches, isOnly, uniqueSelector, ownSelectors, stableClasses, describe,
  looksGenerated, STATE_RE, KIND_ATTRS, str, dot) and the core's evStopNow / evPrevent. One copy, in the core.
- Colour tools use the browser's own chooser through showPicker() (no made-up click). Headless Chrome's chooser can be
  driven by keyboard (ArrowRight a few times, Enter), which gives real input and change events.
- Import: the file box lies over the Import button, so the user's real click opens the browser's file chooser.
  Playwright's setInputFiles gives real (trusted) input and change events.
- Export: a link inside Kit's closed corner, clicked once by Kit itself with an event that does not leave that corner.
  This is the one deliberate made-up action; the root guard lets exactly that one event object through.
- "change" events never leave a closed root (checked by experiment); beforeinput, input and composition events do,
  re-aimed at <kit-ui>. They are now stopped at the window for every box and handed to the box's own handlers.

## Done
- Milestone 1, core (src/10-core.js, 20-assistant.js, 90-boot.js): ctx.on real-only; onUiTyping (typing, pasting,
  copying in any Kit box stopped at the window and handed to the box); ctx.modal + modes (keys, mouse);
  menu keys (fireKey); ctx.openMenu / closeMenu / menuOpen / sectionOpen / onMenu; ctx.menuCommand; ctx.siteOff;
  ctx.saveFile (+ ui.pass in the root guard); ctx.ui.lift (--lift); panelFirst; actionButton (hint, on, text);
  menuTyping / menuTypeOn (a box keeps text and cursor over a redraw; data-keep); settleCss; toast (null buttons
  dropped, 9 s for two buttons); .menu and .toasts z-index; shortcut clash rule knows menu keys.
  Suites after it: clean-links 16/16, assistant 261/261, security 132/132 (one security check rewritten: it used
  to assert the old leak "a list changed, twice"; it now asserts that nothing at all is heard).
- Milestones 2 to 4, tool (src/tools/vanish.js, about 2,700 lines): everything ported in Vanish's own section order.
  test/vanish-pages.js holds the Vanish test pages, copied unchanged.
- test/vanish.test.js: ALL of run.js (224) and v121.js (37) ported: 261 checks, 234 as is, 27 adapted, 0 dropped,
  262 / 262 passing (the extra one is the harness's own "no uncaught errors"). Check names are identical to the
  originals (compared by script). Fixes that the port brought out:
  - core: ctx.ui.pick(box) opens the browser's chooser by showPicker() and keeps the closing key's lone key-up
    (Enter / Esc) from the site; "change" from a color box also counts as owed.
  - tool: a row's preview does not start from a mouse that is lying still when the menu is drawn under it.

- Addendum 1 (from the coordinator, mid-task): "open it anywhere". A shortcut pressed inside a frame Kit runs in
  is handed up to the top window through the saved value kit:relay (relayMenu / relayTool / onRelay in CORE 5;
  listener in BOOT). Never single keys, real key presses only, fresh for 1.5 s, top must have the focus.
- Addendum 2A: frames with no Kit inside (blank, srcdoc, rewritten with document.open): the window that holds the
  frame listens inside every frame of its own site it can reach into (hearFrame / onFrameKeyDown). A frame with a
  working Kit of its own answers the made-up event "kit:here" and is left to deal with the key itself, so nothing
  fires twice. Found by experiment: document.open() changes the frame's address to the parent's, so "is it
  about:blank" cannot be the test; nothing is told synchronously on document.open (no navigation event), so a
  listener the page puts on the frame's WINDOW in the same breath as writing the frame is ahead of Kit (known limit,
  kept in view by a check). Listeners on the frame's document or body, where editors put theirs, come after Kit.
- Addendum 2B: on a Mac every shortcut still at its Alt+Shift default also answers to Control+Shift (combosFor);
  hints, chips, the Tampermonkey label and the manual show Control first. Not on Windows or Linux.
- Harness: saved-value changes are announced to every other frame and tab; platform: 'mac' | 'windows';
  blank: false (no script in blank frames, as Tampermonkey); t.cdp(); t.symbolKey() (a key that carries a symbol).
  Headless Chrome facts found: every tab says it has the focus (the "other tab" check makes tab 2 say it has not);
  in a same-site frame the start-of-page script runs in the frame's first empty page and survives into the real
  one, so "Kit at the start of the real frame page" is only exercised in the frame from another site.
- test/anywhere.test.js: 48 / 48 (relay 21, blank frames 12, Mac and Windows 15).
- test/vanish-kit.test.js, all six parts: 1 moving over (the real Vanish 1.2.1 next to Kit, its own Export, Kit's
  Import, round trip), 2 switched off / no flash / another tab, 3 keys (stand-in tool, made-up input, redraws, the
  plural), 4 the Claude chat with the real tool, 5 Kit in a real separate world, 6 pictures.
  What the new checks brought out, and what was done about it:
  - A fault of the old script's word scan (a small list that holds a hidden item could be hidden whole after any
    rewrite of nearby text): taken out of Kit's copy (one line in scanForWords).
  - A redraw of the menu takes a focused box away, and the browser then tells that box "blur" and "changed" as if
    the user had left it. A half-typed option was saved, and a rule being edited lost its "being edited" state (the
    text stayed, but Enter did nothing). Core: ui.drawing while the menu is redrawn, the option box skips it.
    Tool: the same flag around its own row rebuild.
  - The Tampermonkey entry kept the old shortcut after the shortcut was changed: it is rewritten now.
  - Text put together with an input method (Chinese, Japanese, accents on some keyboards): Chrome marks the last
    event (compositionend, which carries the text) as not real, and Kit's guard let "not real" events pass. So that
    text reached the site from every Kit box, the chat's included (this was so before this work too). Fixed in
    onUiTyping: typing events from Kit's own corner are kept from the site whether real or not; only real ones are
    acted on. Also: the Enter that only accepts such text no longer sends or saves the box.
  - The old "textInput" event: Chrome still sends it for every bit of text typed or inserted, with the text in it,
    and it left Kit's closed corner like any other. So a site could read what was typed into any Kit box, the
    chat and the key box included (so before this work too; the security pass did not listen for it). Now stopped
    at the window with the rest (UI_TYPING).
  - Dragging text: the start of a drag out of a Kit box and a drop onto one both carry the text and both reached
    the site. Now kept from it (UI_QUIET: dragstart, drop, and the old beforecopy / beforecut / beforepaste).
    The site can still tell that something is being dragged across Kit, without the text.
  - Because of the first of these four, typing events that come from Kit's own element are no longer passed on
    even when made up by the page. One older security check said the opposite ("made-up typing still reaches
    the page") and was changed to say what is now true; made-up keys and clicks still reach the page as before.
- test/security.test.js part 3: typing into every kind of box (a tool's options, a box a tool builds itself, the word
  box, the selector box, a rule being edited, lists and tick boxes, the chat's box), in both worlds, on the hostile
  page: keys, inserted text, an input method, paste, cut. The page's ears also listen for "change" now.
  Dragging text between two Kit boxes and in from the page's own field is checked too (harness: t.dragText).
  Checked that these checks can fail: with each guard taken out again, 10 to 14 of them do.
- src/00-header.txt: 1.1.0, description, plain-words comment (how hiding works, the tool's keys, the Mac and frames).
- DEV.md: all of the above.
- Pictures looked at: vanish-menu, vanish-hide-mode, vanish-edit-mode, vanish-words, vanish-migrate,
  vanish-menu-chat (and vanish-chat-mode: the chat sitting above the bar).

## Left
- Nothing.

## Final run (node build.js, then every suite)
- clean-links 16 / 16, assistant 261 / 261, security 160 / 160, vanish 262 / 262 (ported: 234 as is, 27 adapted,
  0 dropped), vanish-kit 115 / 115, anywhere 48 / 48.
