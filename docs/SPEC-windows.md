# Kit 1.3.0: windows you can move, resize and keep where you put them

The user's words: "I want to be able to move around the kit's menus and UI elements around my screen so they are stuck,
I also want to be able to change their size and window proportions."

Kit is /home/claude/kit, now at 1.2.0. Read DEV.md first, then src/10-core.js (the menu, ui.layer, the root guard,
ctx.on), src/20-assistant.js (the chat window), src/tools/vanish.js (the bar, the T key, --lift) and
src/tools/video-notes.js (the notes panel). You are the only builder; you may edit any file under /home/claude/kit.
Do not touch /home/claude/vanish. Do not start other agents. Chromium and Playwright are installed; install nothing.

## NEW TESTING STANDARD (the user asked for faster releases; this replaces DEV.md's long test list)
- Write ONE new test file, `test/windows.test.js`, with about 12 to 15 checks covering the main paths below. No
  mutation runs, no second run in the separate world, no exhaustive edge cases.
- Run every existing suite ONCE at the end (one after the other, never in parallel). If an existing check fails only
  because it asserted an old fixed position or size, update that check and list it in your report. Anything else that
  fails is a real fault: fix it.
- One screenshot, `windows-moved.png`: the menu and the chat moved away from their corners and resized. Look at it.
- Aim to finish within about an hour. Update DEV.md's Tests section to describe this lighter standard for future tools
  (about 10 to 15 checks per tool; existing suites once at the end; one screenshot; a short safety check only where a
  tool touches the API key, saved tools, or what a website could do to Kit).

## What to build
Four windows become movable and resizable: the Kit menu, the Claude chat, the Video notes panel, and the Hide and edit
bar. Put the mechanism in the core once (for example `ctx.ui.window(el, { id, handle, resize, min, defaults })`, used by
the core for the menu and the chat, and by the two tools for theirs) and document it in DEV.md for future tools.

- Move: press on the window's title bar (not on a button, chip, box or list inside it) and drag. Use pointer capture so
  dragging over an embedded frame keeps working. Esc during a drag puts it back where the drag started. No text gets
  selected while dragging. Cursor shows a move cursor over the title bar.
- Resize: from every edge and corner (a few pixels wide, with resize cursors). Width and height change independently.
  Each window has a sensible minimum size; content inside scrolls as now.
- Stays put: the place and size are saved in a new saved value `kit:layout` = `{ <window id>: { ax, ay, x, y, w, h } }`
  and apply on every page of every site, on reload, and live in other open tabs. Save the position relative to the
  nearest corner (the corner closest to the window's middle when the drag ends), so a window put top-right stays
  top-right on a smaller or larger screen.
- Always reachable: when the browser window is smaller than a saved size or position, the window is shown fully on
  screen (moved in and shrunk to fit) without changing what is saved; it goes back to the saved size when there is room.
- Put back: double-clicking a window's title bar puts that window back to its default place and size. A Tampermonkey
  toolbar entry "Put Kit's windows back where they started" resets all of them (it must work even if a window is
  somehow out of reach), and the same reset is an action of the Claude tool ("Put Kit's windows back where they
  started"), so the chat can offer it. Add one sentence to the Claude tool's `help` and to the manual Claude is sent:
  windows can be dragged by their title bar, resized from any edge, and double-clicked to put back.
- Defaults are unchanged: windows nobody has moved appear exactly where they do in 1.2.0, and the existing rule that
  keeps the menu and the chat from overlapping when both are at their defaults still applies. Once the user has placed
  a window, his placement wins and nothing shifts it automatically.
- The Hide and edit bar: drag by its "Hide and edit" title area; width resizes (height follows its content). The T key
  still works: it moves the bar to top centre or bottom centre (and saves that). The lift that keeps toasts and the chat
  above the bar applies only while the bar is at its default bottom position.
- Real input only: made-up pointer events from the page move or resize nothing (the core's trusted-only rule).

## Tests (test/windows.test.js, about 12 to 15 checks)
Drag the menu: it moves, stays after reload and on another site. Resize the menu from a corner. Drag and resize the
chat. Move the notes panel. Move the bar and press T. A button inside a title bar still works and does not start a drag.
Double-click puts one back. The toolbar entry puts all back. A small browser window shows a moved, enlarged window fully
on screen while `kit:layout` keeps the saved size. Made-up pointer events change nothing. Another open tab picks up a
move. No uncaught errors.

## Also
`@version` 1.3.0 in src/00-header.txt, with one plain sentence about moving and resizing in its comment.

## Final report (plain text, short)
What was built and any deviation with the reason; check counts for every suite from the final run; existing checks you
changed and why; core changes; what you could not verify. Do not claim something works unless a check exercised it.
