# Kit 1.5.0: more capable tools made by the chat, and "Send to Claude Code"

The owner's words: "make it so that in the menu when I click on the transcriber tool I can see what is being recorded and
can adjust the transcriber settings", and "can I make it so when I use the chat in the script, it can communicate with
my Claude or you to update the kit's own code".

Work ONLY in /home/claude/kit-release (the GitHub repository; /home/claude/kit is an old copy, do not touch it). Read
CLAUDE.md and DEV.md first and follow DEV.md's "Build budget" strictly. Read only the parts of src/20-assistant.js and
src/10-core.js you need. Do not push to GitHub; the coordinator releases. Do not start other agents. Install nothing.

## Today
Tools the chat makes ("Your tools", saved in `kit:custom`) are plain scripts run in the page's own world through
`GM_addElement`. In the menu they get only a switch, where it runs, View code and Delete. The chat cannot give them
settings, shortcuts, buttons, saved data or a live view, and cannot change one after it is made except by a new tool.

## Build
1. A declared shape for a user tool, stored with it: `options` (same types and limits as built-in tool options),
   `keys` (label and a default combo; modifier combos only, never single keys), `actions` (label), all validated like
   built-in ones. The tool's menu section shows them with the same controls as a built-in tool; values are saved in
   Kit's settings; shortcut chips can be rebound; clashes are refused as today.
2. A small `kit` object handed to the tool's code in its wrapper (page world): `kit.options` (current values),
   `kit.onOptions(fn)`, `kit.onAction(id, fn)`, `kit.onKey(id, fn)`, `kit.status(text)` and `kit.log(line)` (shown as
   plain text in the tool's menu section: a status line and a scrolling live view of the last 200 lines, text nodes
   only, capped), and `kit.data.get(fallback)` / `kit.data.set(value)` (saved per tool AND per site, capped at 200 KB).
   Kit to tool: a randomly named event per page load. Tool to Kit: the same, validated, throttled.
   Safety, by design and stated in the tool's menu section in one plain line: these tools run with the site, so the site
   could see or fake what passes between them and Kit. Therefore: never pass the API key, Kit's settings or other tools'
   data; data is per site so one site cannot read what the tool saved on another; text from a tool is only ever shown as
   text in its own section; shortcuts and actions only fire on sites where the tool runs; nothing a tool sends can switch
   tools, change settings, save code or reach the chat.
3. The chat can make tools with this shape and can UPDATE an existing user tool: new reply block (for example
   `<kit-tool-update id="…">` with the same parts as `<kit-tool>`). The card shows what changes (name, settings,
   shortcuts, buttons, and the new code with "View code"), runs the same warning scan, and has "Update tool" and
   "Discard"; the old version is kept so the toolbar message offers Undo. Changing where it runs to every website still
   asks through the browser's confirm box. To let the chat edit tools, the request carries the declared shape and code of
   the user's tools that run on this site (cap the code at about 30,000 characters in total, newest first), and the
   system prompt explains the `kit` object and the new blocks briefly.
4. "Send to Claude Code": when a request needs a change to Kit itself (its built-in tools, its menu, its core) rather
   than a tool of the owner's, the chat replies with `<kit-code-request><summary>…</summary><request>…</request>
   </kit-code-request>`. The card says plainly that this changes Kit itself and will reach Tampermonkey after the next
   update check, and offers a real link "Open in Claude Code" to
   `https://claude.ai/code?prompt=<encoded text>&repositories=<repo>`, opened in a new tab by the owner's own click.
   The prompt text: the request, the summary, Kit's version, and "Follow CLAUDE.md, test, then release." Keep the link
   under about 8,000 characters. `<repo>` is a new text option of the Claude tool, "GitHub repository for Kit changes",
   default `williamkemblecurry-arch/kit`. Tell the chat in its system prompt what it can and cannot change itself, so it
   offers this card instead of saying it cannot help.
5. Help text and the manual sent to Claude mention all of this in a sentence or two each.

## Tests (about 8 new checks in test/capable-tools.test.js, per the Build budget)
A tool made with an option, a shortcut and an action: the menu section shows them; changing the option reaches the
tool; the action and shortcut reach it; `kit.log` lines appear in the section; `kit.data` survives a reload and is
separate on another site; an update card replaces the tool and Undo brings the old one back; a made-up message from the
page cannot change settings or show text in another tool's section; the code-request card's link has the right address
and prefilled text. Run every existing suite once at the end. One screenshot `capable-tools.png` of a user tool's menu
section with settings and a live view.

## Also
`@version` 1.5.0 in src/00-header.txt (keep the update lines), one plain sentence in its comment, `node build.js`, and
copy `dist/kit.user.js` over `kit.user.js`. Do not commit or push.

## Final report (short)
What was built and any deviation; check counts for every suite from the final run; existing checks you changed; what you
could not verify.
