# Security pass (Kit 1.0.1): progress notes

Source of truth: SPEC-security.md. One builder, working in small steps. Update this file at every milestone.

## Baseline (before any change)
- node build.js OK
- test/clean-links.test.js 16 / 16
- test/assistant.test.js 256 / 256

## Plan
1. Experiments in headless Chromium (what a separate world really changes). [in progress]
2. Source: M1 header, M2 captured built-ins + key path, M3 real input only, M4 closed root, M5 confirm box, M6 mode line.
3. Harness: closed-root selector engine (kit=), keyboard select helper, dialog helper, isolated-world mode over CDP.
4. Old suites updated mechanically and green in real closed mode.
5. New test/security.test.js (isolated world + page world against spies), screenshots.
6. DEV.md, header comment, final build and three suites, report.

## Done
- (nothing yet)

## Left
- everything above

## Milestone 1 (source changes in, clean-links green in closed mode)
- Experiments done. Findings that shaped the work:
  - in a separate world Kit cannot hear the page's "error" events, so a tool with a typo in it would report nothing:
    fixed with a small page-world listener put in before the tool runs (asstRunInPage);
  - RegExp.prototype.test looks up `exec` on the shared prototype, so a captured `test` still leaks: the key's shape
    is now checked one character at a time with no function at all;
  - selectOption sends made-up events; a select opened with Alt+ArrowDown, arrows, Enter gives ONE real change event,
    but leaves a lone Enter key-up for the page: Kit now holds that key-up back (`owed` in CORE 5);
  - the debugging protocol can reach a closed root (DOM.describeNode pierce + DOM.resolveNode), which is how t.kit works.
- Source: src/05-first.js (captured built-ins), 10-core.js (closed root, root guard, fromUi/isTyping/uiTyping, h() real
  input only, owed key-up), 20-assistant.js (key path, asstBlank, asstInject, error relay, throttle, asstWorld,
  asstAsk and the three confirm flows, window listeners), 90-boot.js (isTrusted first), 00-header.txt (1.0.1, @sandbox).
- Harness rewritten: hardened stand-ins, kit= selector, t.kit over CDP, world: 'isolated', dialogs, choose, clipboard.
- clean-links 16 / 16 in closed mode (test file unchanged).

## Left
- assistant.test.js: mechanical update, then green
- security.test.js
- DEV.md, screenshots, final runs

## Milestone 2 (all three suites green once)
- test/clean-links.test.js 16 / 16 (file unchanged)
- test/assistant.test.js 261 / 261 (256 before; every old check kept or replaced one for one; 5 added)
- test/security.test.js 126 / 126 (new: isolated world over CDP, then the page world against the same spies)
- Screenshots security-setup-protected.png and security-setup-reduced.png taken and looked at: fine.

## Left
- Mutation runs: break one protection at a time, confirm the security suite notices, restore.
- DEV.md (closed root rule, real-input rule, harness changes), look at the re-taken old screenshots.
- Check dist/ holds no test code. Final build and three suites. Report.

## Milestone 3 (everything in, final runs)
- Mutation runs done in throwaway copies (not in this folder), each made the security suite fail where expected:
  key read with .value.trim() -> the page-world spies report it; open root -> key found in the page, host.shadowRoot
  not null; boot without the isTrusted check -> made-up shortcuts open things and are swallowed; root guard removed ->
  the "plain button" checks fail; per-handler check in h() removed -> the "carried out of Kit's corner" check fails.
- DEV.md: rule 10 (keeps to itself: no unsafeWindow, closed root, real input only), ctx table, Tests section.
- Screenshots re-taken by the suites and looked at: assistant-setup (now shows the mode line), assistant-your-tools,
  security-setup-protected, security-setup-reduced.
- dist/kit.user.js holds no test code (searched for the harness's names).
- Counts: clean-links 16 / 16, assistant 261 / 261, security 132 / 132.

## Left as it was, on purpose (to be reported)
- Typing (not key presses) into an option box in the menu still reaches the site as "input" events, in both worlds.
  The key box, the chat and the code boxes are covered. Changing this touches how tools hear their own boxes.
- In the page-world fallback a page that replaces the DOM functions Kit builds its interface with can still get at
  elements inside it. Only the key's own path, the typing guard, the event stops and the question box use captured copies.

## Left
- nothing but the final run and the report
