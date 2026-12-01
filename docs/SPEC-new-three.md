# Three new tools (owner approved 2026-12-01), built one at a time

Each is its own release. Follow CLAUDE.md, DEV.md and its "Build budget". Check every shortcut against DEV.md's taken list
before using it and update the list. Each tool gets a `help` text (2 to 6 plain sentences) and labels that read well in the
Claude chat. If an existing check fails only because it lists every tool by name, add the new tool to its list.

## 1. `due-soon` "Due soon" (Kit 1.18.0)   suggested shortcut Alt+Shift+D
What is due soon across all the owner's Canvas courses.
- Canvas is detected as in grab-files.js. The first time Kit runs on a Canvas site it remembers that address as the
  option "Canvas address" (text, editable; empty means not found yet).
- Data comes only from the Canvas site itself, read while the owner is on it, with the page's own `fetch`,
  `credentials: 'same-origin'`, `Accept: application/json`, stripping a `while(1);` prefix:
  `GET /api/v1/planner/items?start_date=<7 days ago ISO>&end_date=<14 days ahead ISO>&per_page=100`, following
  `Link: rel="next"` up to 5 pages. Refresh on each Canvas page load at most every 10 minutes, and from a "Refresh"
  button. Save the result in the tool's data with the time; on every other site show that saved copy ("Updated 2 hours
  ago; open Canvas to refresh"). Nothing is ever sent to any other site. Every value from Canvas is untrusted text.
- From each item keep: title (`plannable.title`), course (`context_name`), due time (`plannable_date`), link
  (`html_url`, same-site only), type, and whether it is submitted, missing, late or graded (`submissions`), or marked
  complete (`planner_override.marked_complete`).
- Panel (shortcut or the action "Show what is due"), a movable window via `ctx.ui.window`: groups "Overdue or missing",
  "Today", "Tomorrow", "Next 7 days", "Later"; each row: title as a link, course, due time in plain words, a tick box
  "Done" that only hides it in Kit (say so once in the panel: "Ticks are kept in Kit, not sent to Canvas"). Submitted and
  graded items are shown dimmed at the end of their group.
- Option "Show a count on every site" (default off): a small pill bottom-right "3 due in 48 hours", click opens the
  panel; keep room as watcher.js does with `ctx.ui.lift`.
- Option "Remind me before a deadline (hours, 0 = off)" (default 0): a desktop notification once per item, only while a
  page with Kit is open (say so in the help).
- Tests (about 7): a fake Canvas site with a paged planner feed and `while(1);`; groups and dimming; the saved copy shown
  on another site with its age; Done tick survives reload; the pill count; a failing feed shows a plain message and keeps
  the old copy; off means off.

## 2. `zh-helper` "Chinese reading helper" (Kit 1.19.0)   suggested shortcut Alt+Shift+J
Pinyin, meanings and a vocabulary list for selected Chinese text.
- Select text containing Chinese characters (up to 200 characters); a small "拼音" bubble appears near the selection (not
  while typing in a field, not inside Kit), or press the shortcut. A card opens (movable window) showing, word by word,
  the characters, pinyin with tone marks and a short English meaning, then a natural English translation of the whole.
- The lookup is done by Claude through Kit's existing Claude chat client and the saved API key (reuse the core code in
  src/20-assistant.js; the key must stay only in the Authorization header). Model option, default Haiku 5.5 ("cheaper"),
  also Sonnet 5.5. Ask for strict JSON `{ words: [{ hanzi, pinyin, meaning }], translation }`, validate it, show it as
  text only. Send only the selected text and a fixed instruction, nothing else from the page; the card says "Sent to
  Claude: only the selected text". Cache each result in the tool's data (at most 500) so repeats cost nothing.
- No key saved: the card says how to add one in the Claude chat and offers "Ask in the Claude app instead", which opens
  the Claude app with the text filled in, the same way Send to Claude does.
- "Save word" on each word adds it to a vocabulary list (hanzi, pinyin, meaning, page title, address, date; no
  duplicates). The tool's menu section lists saved words with delete, and the actions "Copy vocabulary for flashcards"
  (tab-separated `hanzi<TAB>pinyin<TAB>meaning`, one per line, which Anki and Quizlet import) and "Clear vocabulary".
- Tests (about 7, scripted API replies): the bubble and the shortcut; the card's words and translation; the request holds
  only the selection and the key is only in the Authorization header (the safety check); a malformed reply shows a plain
  error; a repeat lookup makes no request; Save word and the flashcard copy; no key shows the setup line; off means off.

## 3. `palette` "Command palette" (Kit 1.20.0)   suggested shortcut Alt+Shift+Space (check it on a Mac twin too)
One box to run any Kit action by typing.
- The shortcut opens a centred search box in Kit's closed interface. It lists, from Kit's live registry so new tools
  appear on their own: every running tool's actions ("Citation maker: Make a citation"), every tool's shortcuts as
  commands that do the same thing, "Switch <tool> on/off for this site", "Open <tool> in the menu", the owner's own tools'
  actions, and core commands ("Open the Claude chat", "Put Kit's windows back", "Open the Kit menu").
- Typing filters with forgiving matching (words in any order, first letters); arrow keys move, Enter runs, Esc closes.
  Recently used commands come first. When nothing matches, the last row is "Ask Claude: <typed text>", which opens the
  chat with that text in its box (not sent).
- Commands run through exactly the same functions the menu uses; real input only. Add whatever small core function is
  needed to list commands (document it in DEV.md).
- Tests (about 6): opens and closes; filtering and keyboard choice; running an action, a shortcut command and a switch
  command each has its effect; recent first after a reload; "Ask Claude" fills the chat box; typing in the box never
  reaches the site.
