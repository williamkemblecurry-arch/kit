# Kit 1.4.0: saved chats in the Claude window

The user's words: "I also want it so chats that I have with the kit claude are saved."

Kit is /home/claude/kit at 1.3.0. Read DEV.md first (especially "Build budget", which you must follow), then the parts of
src/20-assistant.js you need (grep; it is large). You are the only builder; you may edit any file under /home/claude/kit.
Do not touch /home/claude/vanish or /home/claude/kit-release. Do not start other agents. Install nothing.

## What to build
- Every conversation with Kit's Claude is saved in a new saved value `kit:chats`:
  `{ current: id, chats: [{ id, title, at, updated, site, items: [{ role: 'user'|'assistant', text, at }] }] }`.
  Save the person's typed text and Claude's reply text (as received, before parsing), and for the hand-off route the
  pasted answer. NEVER save the page outline, the picked element, the system prompt, or anything else Kit adds around
  the request. The API key is never in a chat (it never is in messages; keep it that way).
- The current conversation follows the person: open the chat on another page or site, or after a reload, and the same
  conversation is there and continues. What is sent to Claude is built from the saved items exactly as now (same number
  of recent turns as today; a later release changes that).
- A "Chats" button in the chat window's header opens a list of saved chats, newest first: title (the first request,
  trimmed to one line), date, site it started on. Click one to open it and continue it. Also: "New chat", delete one
  (with Undo in a message), "Delete all chats" (asks through the browser's own confirm box, captured like the existing
  one). "Copy this chat" copies it as plain text ("You: ..." / "Claude: ...").
- Cards in a reopened chat: replies are shown as text again, and proposal cards are shown again from the saved reply
  text, but cards from an earlier page load are read-only: their buttons ("Do it", "Try it now", "Add to my tools" and so
  on) are replaced by the plain line "From an earlier visit. Ask again to use this." A new tool's code stays viewable.
  Cards made since this page loaded work as now.
- Two tabs: changes made in one tab show in the other while the chat is open there (the core's value-change listener),
  and saving always re-reads first so no message is lost.
- Limits: keep at most 100 chats and about 1.5 MB in total; when over, drop the oldest chats and say so once in a
  message. A single item is capped at 200,000 characters.
- Add one sentence to the Claude tool's `help` (chats are saved in Tampermonkey on this computer; the Chats button
  lists them) and keep "What gets sent" accurate.

## Tests (about 6 to 8 new checks, in a new file test/saved-chats.test.js; follow DEV.md's Build budget)
A sent message and its reply are saved; after a reload and on another site the conversation is there and the next
request carries the earlier turns; the saved value holds no page outline or picked element; Chats lists, opens and
continues an older chat; New chat and delete with Undo; an old proposal card is read-only; Delete all asks through the
confirm box and Cancel keeps everything. Run every existing suite once at the end. One screenshot `saved-chats.png` of
the chat list, looked at once.

## Also
`@version` 1.4.0 in src/00-header.txt (keep the @updateURL and @downloadURL lines), one plain sentence about saved
chats in its comment, then `node build.js`.

## Final report (short)
What was built and any deviation with the reason; check counts for every suite from the final run; existing checks you
changed; what you could not verify.
