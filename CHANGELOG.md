# What changed in Kit

Newest first. Every Claude session that releases Kit adds one line here (see CLAUDE.md).
Format: `## <version> (<date>)`, then one or two plain sentences for the owner, not for programmers.

## 1.46.0 (2026-12-13)
The Claude tool's part of the Kit menu now has an "API key" section: it shows which key is saved (only its first and last
few characters, like sk-ant-...abcd), with "Change key" to paste a new one and "Remove key" (asks first). The chat and the
Chinese reading helper both use that same key, so a change there applies to both.

## 1.45.0 (2026-12-06)
New tool, Spell fixer: in a Google Docs document, press Alt+Shift+O (on a Mac also Control+Shift+O) or "Fix all spelling"
in the Kit menu, and Kit accepts every spelling suggestion in Docs' own spelling panel for you. Each change is listed in
the menu with the words around it, an Undo button and a Show button; grammar suggestions are skipped unless you switch
"Spelling only" off.

## 1.44.0 (2026-12-03)
Kit zoom now changes only the text and details inside Kit's windows, not the windows themselves: each window and panel
keeps its width, height and place, more fits in at a smaller size, and at a bigger size the inside scrolls. Title bars
stay at their normal size, so their buttons are always easy to click.

## 1.43.0 (2026-12-03)
The Kit menu is calmer: tools you use most now come first (recent use counts most), each shows a small use count, and
"Suggested here" at the top offers your 3 favourite tools for the site you are on. Tools that work by themselves sit in
a closed "Working in the background" section at the bottom; each tool's Settings box can pin it to the top, move it in
or out of that section, or reset its count, and Menu settings can hide the counts or go back to your own order.

## 1.42.0 (2026-12-03)
Save page as PDF now saves the page itself, as it looks on screen, on pages that show a document (such as a Canvas file
page): the header, course menu, breadcrumbs and title are kept, nothing is downloaded or opened, and a document that
cannot be printed inside the page is shown as a box with its name and link.

## 1.41.0 (2026-12-03)
Page zoom is now Kit zoom: it no longer changes the website's size (the browser's own Command − and Command = do that)
but makes all of Kit's windows and panels bigger or smaller together, with small − 100% + buttons in every Kit window's
title bar and the same shortcuts; the size is the same for all of Kit on every site, and the separate zoom bar is gone.

## 1.40.0 (2026-12-03)
Every request you send to Claude Code now has a short ID, and the Claude Code session that finishes it notes the ID and
the finish time in the new Kit version, so Kit learns how long each request really took: the estimate, Claude Code's
time, the time until it reached you, and how much of Kit changed. Your last 20 are listed under "Claude Code requests"
in the Claude tool's part of the menu (with "Clear history"; one that never finishes shows as "Not finished"), Claude
sees them so its estimates improve, and each card's estimate is corrected by how far past ones were off.

## 1.39.0 (2026-12-03)
New tool, Save page as PDF (Control+Shift+F on a Mac, Alt+Shift+F elsewhere): it stretches out boxes that scroll, loads
waiting pictures, leaves out floating bars and pop-ups, keeps colours, and opens the browser's Save as PDF box with the
name "Page title - date" filled in; its Downloads list in the menu shows the pages you saved. In the Claude chat, asking
for a new tool now gives a Claude Code card by default (tick "Make tools here instead of Claude Code" under the message
box to make it in the chat as before), and every Claude Code card estimates how long the change takes to reach you,
learning from how long your last 20 requests really took.

## 1.38.0 (2026-12-03)
Hide and edit's "Filters from other sites" is redesigned: each site shows its picture or letter and counts by kind, each
filter says in plain words what it hides, whether it is on there and when it was added, and you can search every site,
show only hidden things or words, sort, and expand or collapse all (open sites are remembered). New "Apply all to this
site" links a whole site's filters here as one set that stays in step with that site, with one switch, a tick to leave
any filter out here only ("12 of 14 applied", Include all), and Unlink to remove the set or keep it as copies. Export and
Import carry linked sets too.

## 1.37.0 (2026-12-03)
New tool, Page zoom: a small − 100% + bar at the top of each page makes all of the page's text, buttons and pictures
smaller or bigger together, like Command − and Command =, and Kit remembers the size for each site. Its shortcuts are
Option+Shift+= (bigger), Option+Shift+− (smaller) and Option+Shift+0 (normal size).

## 1.36.0 (2026-12-03)
In the Claude chat, a "Change Kit itself" card is marked "Sent to Claude Code ✓" with the date and time once you press
its button, and the button becomes "Send again" in case Claude Code did not open. The mark stays after a reload, in other
tabs and in Chats, and a new card asking for something you already sent says when you sent it.

## 1.35.0 (2026-12-03)
Grab all files in Outlook: if an email shows only some attachments, Kit presses "Show all" first so every one is listed.
Picture, audio and video attachments are listed only when "Include pictures, audio and video" is on (Kit says how many
it left out), and an attachment that cannot be saved has an "Open it in Outlook" button.

## 1.34.0 (2026-12-03)
Grab all files now works in Outlook on the web: it lists the attachments of the open email (name, type and size) with
tick boxes, and saves the ticked ones through each attachment's own Download in Outlook. If one cannot be saved that
way, it says so plainly and offers Outlook's "Download all" (one zip file) instead. After opening another email, press
"Look again".

## 1.33.0 (2026-12-02)
Every window and panel of Kit's (the menu, the Claude chat, Video notes, the Hide and edit bar, the tools' panels, pills
and the command palette) has a minimize button (–). It shrinks the panel to a small widget in the top-left corner with
its name and a Restore button, which brings it back where it was; its shortcut does too, and the chat keeps receiving
replies (its widget shows a dot). Your own tools can do the same with kit.panel.

## 1.32.0 (2026-12-02)
Hide and edit can copy your filters from one site to another. In its part of the menu, open "Filters from other sites",
open a site, and tick some and click "Copy ticked to this site", click "Copy all to this site", or drag one onto this
site's list. Copies belong to this site only, ones already here are skipped, and if a copied hide finds nothing on the
page you are told, with a button to remove it again.

## 1.31.0 (2026-12-01)
The Claude chat has two small lists under the message box: Model (Sonnet 5.5, Haiku 5.5, Opus 5.5, Fable 5.2) and Effort
(Low, Medium, High: how much Claude thinks before answering; low is faster and cheaper, high slower and more careful).
Each chat tab keeps its own choice, they match the Claude tool's Model and new Effort options in the menu (default
Medium), and they are hidden when the chat hands off to the Claude app, which chooses for itself.

## 1.30.0 (2026-12-01)
Your own tools can now ask Claude with the API key saved in the Claude chat (for example, so the Transcriber can check
for transcription mistakes). Each tool must first be allowed with the new "May ask Claude" switch in its Settings box, and
the key itself is never shown to the tool or the website.

## 1.29.0 (2026-12-01)
The Claude chat no longer gives up with "Claude took too long to answer". It keeps waiting as long as the connection
is alive; after a long quiet stretch it shows "Still working…" with Keep waiting and Stop, and if the connection drops
it tries again by itself and carries on from what had already arrived. Only Stop ends a reply early.

## 1.28.0 (2026-12-01)
You can now give the Claude chat files: drag PDFs, pictures (PNG, JPG, GIF, WebP) or plain text files onto the chat,
or press the new paperclip button. They show as small chips above the message box and go with your next message;
saved chats keep only the file names. With the Claude app, add files in the app instead.

## 1.27.0 (2026-12-01)
The Claude chat has tabs along the top, like a web browser, so several chats can be open at once: + starts a new one,
× closes a tab (the chat stays saved under Chats), and a reply keeps arriving in a tab behind, which shows a dot until
you look. Each tab keeps its scroll position and anything typed but not sent, and the open tabs come back after a reload.

## 1.26.0 (2026-12-01)
Menu settings has a "Tool view" choice: a list as before, a grid of small tiles, or a gallery of larger cards with
each tool's description. It also has a Colours part where you can pick any colour for the background, text, accent
and borders, with a preview and a warning when text would be hard to read; the chat, Video notes and the Hide and
edit bar take the same colours unless you switch that off. Also fixed: the word "null" showing at the bottom of the menu.

## 1.25.0 (2026-12-01)
The Kit menu has a search bar at the top, a Settings box in every tool (rename it, its shortcuts, options, site
switch and a reset), and a gear button for the menu's own settings: light or dark, text size, width, colour,
spacing, where it opens, closing on a click outside, tool order, the menu's shortcut and a list of every shortcut.

## 1.24.0 (2026-12-01)
The update message and the menu's "Kit X is ready" line have a "What's new" button that opens this page. This page
now exists, and a check runs on GitHub after every upload.

## 1.23.0 (2026-12-01)
Update notice: Kit looks for a newer version about every 15 minutes and offers a one-click Update.

## 1.22.0 (2026-12-01)
Copy and paste work in the Claude chat on every site, each reply has a Copy button, and the version is read from
Tampermonkey.

## 1.21.0 (2026-12-01)
Kit's version is shown at the bottom of the menu, and the Claude chat knows it.

## 1.20.0 (2026-12-01)
Command palette (Control+Shift+P): type to run any Kit tool or action.

## 1.19.0 (2026-12-01)
Chinese reading helper (Control+Shift+J): pinyin, meanings and a vocabulary list for selected Chinese.

## 1.18.0 (2026-12-01)
Due soon (Control+Shift+D): what is due across your Canvas courses.

## 1.17.0 (2026-11-30)
Stay put (Control+Shift+S): claude.ai and chosen sites only scroll when you scroll.

## 1.16.0 (2026-11-30)
Copy unlocker (Control+Shift+U): undo copy, paste and right-click blocks on chosen sites.

## 1.15.0 (2026-11-30)
Resume reading: long pages open where you stopped.

## 1.14.0 (2026-11-30)
Site timer: time per site and optional daily limits.

## 1.13.0 (2026-11-30)
Form saver: drafts of what you type come back after a reload; never passwords or card numbers.

## 1.12.0 (2026-11-30)
Highlighter (Control+Shift+Y): highlights and notes that stay on the page.

## 1.11.0 (2026-11-30)
Grab all files (Control+Shift+G): list and save a page's documents, with a Canvas course mode.

## 1.10.0 (2026-11-30)
Page watcher (Control+Shift+W): alerts when part of a page changes.

## 1.9.0 (2026-11-30)
Send to Claude (Control+Shift+Q): open the Claude app with your selection filled in.

## 1.8.0 (2026-11-30)
Citation maker (Control+Shift+R): MLA 9, APA 7 and Chicago.

## 1.7.0 (2026-11-30)
Copy with source (Control+Shift+C).

## 1.6.0 (2026-11-30)
Claude's replies stream in with no practical length limit, with a Stop button.

## 1.5.0 (2026-11-30)
Tools the chat makes can have settings, shortcuts, buttons and a live view; "Send to Claude Code" for changes to Kit.

## 1.4.0 (2026-11-30)
Chats with Kit's Claude are saved.

## 1.3.0 (2026-11-30)
Kit's windows can be moved, resized and put back.

## 1.2.0 (2026-11-30)
Video keys and Video notes.

## 1.1.0 (2026-11-30)
Hide and edit (the old Vanish script) moved into Kit; shortcuts work from embedded boxes; Control+Shift on a Mac.

## 1.0.1 (2026-11-30)
Security pass: Kit runs apart from the page, accepts real clicks only, and protects the API key.

## 1.0.0 (2026-11-30)
The Kit menu, the Claude chat and Clean links.
