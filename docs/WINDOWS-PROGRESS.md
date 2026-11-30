# Windows (Kit 1.3.0): progress notes
- Plan: one core mechanism `uiWindow` / `ctx.ui.window` in src/10-core.js; used by the menu, the chat, Video notes, the bar.
- Testing cut by the user mid-task: about 6 checks in test/windows.test.js; old suites once at the end.
- Built: core uiWindow + ctx.ui.window; menu, chat, notes panel, bar; toolbar entry; Claude action, help, manual; 1.3.0.
- windows.test.js 7/7 (6 checks + no errors); screenshot looked at. Next: every suite once.
- Header: @updateURL and @downloadURL added (coordinator's request).
- Final run: all suites pass (vanish rerun alone after two minimal test updates: new toolbar entry; T is now remembered). DONE.
