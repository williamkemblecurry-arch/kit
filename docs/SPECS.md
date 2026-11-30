# Kit tool specs

The user uses Canvas (instructure.com), Claude and ordinary websites, on a Mac and a Windows laptop,
in a Chromium browser with Tampermonkey. He is not a programmer. Each tool must be obvious to use, safe by default,
and quiet when it has nothing to do. Read DEV.md first. Shortcuts listed here are the defaults.

---------------------------------------------------------------------------------------------------
## GROUP A — video

### `_video.js` (shared helper, built by the video-keys author)
A small bridge so the top window can talk to a video that sits inside an embedded frame (lecture players usually do).
- Every frame (top included) keeps track of "the video here": the one playing, else the largest visible `<video>`
  (ignore videos smaller than 150×100 and muted autoplaying background loops with no controls and no user interaction).
- A frame that has a video tells its parent chain with `postMessage({ kitVideo: 'has', … }, '*')`; the top window remembers the
  most recent frame window that reported one. Messages are plain data; validate their shape; ignore everything else.
  Commands flow down the same way: `{ kitVideo: 'cmd', name, arg, id }`; answers come back `{ kitVideo: 'ans', id, value }`.
- Expose to tools: `videoBridgePresent()` (a video here or in a known frame), `videoBridgeCommand(name, arg)` -> Promise
  (runs locally if there is a local video, else forwards to the frame; resolves the answer or null after 600ms).
  Commands: `rate` (set, returns new rate), `rateBy` (delta), `seekBy` (seconds), `seekTo` (seconds), `time` (returns
  `{ t, d, rate, paused }`), `pip`, `toggle` (play/pause).
- The bridge must do nothing at all (no listeners beyond one message listener, no timers) until a tool that uses it starts.

### `video-keys` — Video keys   (frames: true, default on)
Keys (single keys, only when a video is present per the bridge, never while typing):
`D` faster by 0.1, `S` slower by 0.1 (range 0.1 to 4), `R` back to 1×, `G` toggle the preferred speed (option, default 1.8),
`X` forward 10s, `Z` back 10s (option: seconds per skip, default 10), `P` picture-in-picture.
- A small badge in the corner of the video shows the speed (for example "1.50×") or the skip ("+10s") for about 1.2s.
  It is drawn by the frame that owns the video.
- Option "Remember speed per site" (default on): the last speed chosen on a site is applied to new videos there, and
  re-applied when the site resets it (on `loadedmetadata`/`play`/`ratechange`), without fighting the user's own later changes
  made through the site's controls for more than one correction.
- When no video exists the keys must pass through to the site untouched.

### `video-notes` — Video notes   (top window; uses the bridge)
- `N` (when a video is present, not typing) or Alt+Shift+N opens a notes panel docked right: a text box that is stamped with
  the video's current time when you start typing, and the list of notes for this page as `[12:34] text`.
- Clicking a note seeks the video there. Notes can be edited and deleted. Enter saves; Shift+Enter makes a new line.
- Saved per page address (ctx.cleanUrl of the address without the hash; keep the query, since video ids live there).
- "Copy all" copies Markdown: page title, address, then one line per note; for YouTube addresses each timestamp is a link
  with `&t=<seconds>s`. "Export" in the menu panel lists every page with notes and copies them all.
- Pausing: option "Pause the video while I type a note" (default on); resumes when the note is saved if it was playing.

---------------------------------------------------------------------------------------------------
## GROUP B — text out of the page

### `copy-source` — Copy with source   (frames: true, default on)   Alt+Shift+C
Copies the selected text followed by where it came from. With nothing selected, copies just the source line.
- Plain form:  `"selected text"` newline `Title — Site, address (accessed November 30, 2026)`
- Option "Format": Plain / Markdown (`> quote` then `— [Title](address), accessed …`).
- Option "Link straight to the passage" (default on): for selections of 300 characters or fewer on one page, the address gets
  a text-fragment ending (`#:~:text=…`, properly encoded; for longer selections use `start,end` with the first and last
  5 words) so the link jumps to the passage. Never add it when the address already has a `#` part that the page uses.
- Uses ctx.cleanUrl. Title: `og:title`, else `document.title` with a trailing " - Site"/" | Site" removed when it equals the
  site name. Site: `og:site_name`, else the host.
- Toast "Copied with source". Also puts a rich-text version on the clipboard (the title as a link).

### `cite` — Citation maker   (top window, default on)   Alt+Shift+R
Opens a small panel with a citation for the current page in MLA 9, APA 7 and Chicago (notes-bibliography) style.
- Gather: title (`citation_title`, `og:title`, first `h1`, `document.title` cleaned as above); authors (`citation_author`
  metas, JSON-LD `author` (string, object or array; `name`), `meta[name=author]`, `article:author` when it is not an address,
  `[rel=author]`, `[itemprop=author]`); site name (`og:site_name`, JSON-LD `publisher.name`, host); published date
  (`citation_publication_date`, `article:published_time`, JSON-LD `datePublished`, `meta[name=date]`, first `time[datetime]`
  in the article); address (`link[rel=canonical]` if same site, else ctx.cleanUrl); accessed = today.
- The panel shows editable fields (authors one per line, title, site, date, address) because page data is often missing or
  wrong; fields it could not find are flagged. The three citations update as you edit. Each has "Copy" (plain text) and the
  panel has a style picker remembered as an option. Copy also puts rich text on the clipboard with real italics.
- Formats (get these exactly right; write unit-style checks for each rule):
  - MLA 9:  `Last, First. "Title." *Site*, Day Mon. Year, address-without-https://. Accessed Day Mon. Year.`
    Months abbreviated to 3 letters with a period except May, June, July; Sept. is 4. Two authors: `Last, First, and First Last.`
    Three or more: `Last, First, et al.` No author: start with the title. No date: omit it. Title ending in ? or ! takes no
    extra period inside the quotes.
  - APA 7:  `Last, F. M., & Last, F. M. (Year, Month Day). *Title*. Site. address`   Up to 20 authors listed, `&` before the
    last. No date: `(n.d.).` No author: `*Title*. (Year, Month Day). Site. address`. Omit Site when it equals the author.
    No period after the address.
  - Chicago:  `Last, First, and First Last. "Title." Site. Month Day, Year. address.`   No date: `Accessed Month Day, Year.`
    in its place.
  - Names: "First Middle Last" -> Last, First Middle; keep particles sensibly (van, de, von stay with the last name);
    a single-word or clearly organisational author ("Reuters", "BBC News", anything in JSON-LD with `@type: Organization`)
    is never inverted. In plain-text copies italics are dropped (no asterisks).
- A one-line note in the panel: "Check against your style guide; page data is not always right."

### `send-claude` — Send to Claude   (frames: true, default on)   Alt+Shift+Q
Opens Claude with the selected text (or just the page, if nothing is selected) already filled in, unsent.
- Message: the option "Opening line" (default "Help me understand this:"), a blank line, the selection in quotes, a blank
  line, `From: Title — address` (ctx.cleanUrl).
- Option "Open in": "Claude desktop app" (default) uses the documented link `claude://claude.ai/new?q=<encoded text>`;
  "claude.ai in a new tab" uses `https://claude.ai/new?q=<encoded text>` (this web form is NOT documented by Anthropic; the
  option label must say "may not work").
- The documented limit is about 14,000 characters of text. If the message is longer than 12,000 characters: put the full
  text on the clipboard, send a short message that says the text is on the clipboard, and toast "Text was long, so it is on
  your clipboard. Paste it into Claude."
- Open the desktop link by clicking a temporary real `<a href>` (custom address schemes need a real link click); open the web
  form with ctx.openTab. In a frame, the selection is read in that frame.
- Never send anything automatically; this only opens a pre-filled draft.

---------------------------------------------------------------------------------------------------
## GROUP C — things you leave on a page

### `highlighter` — Highlighter   (top window, default on)   Alt+Shift+Y
- Select text, then press the shortcut or click the small "Highlight" bubble that appears near a selection of 3+ characters
  (4 colour dots: yellow default, green, blue, pink). The bubble must not appear while typing in a field.
- Paint with the CSS Custom Highlight API (`CSS.highlights`, `::highlight(kit-hl-yellow)` rules added with ctx.css). Do NOT
  wrap text in elements: that breaks sites built with React and friends. If the API is missing, toast once that a newer
  browser is needed and do nothing else.
- Save per page (ctx.cleanUrl without hash) as text anchors: `{ id, color, text, before (32 chars), after (32 chars), note, at }`
  (text up to 2,000 characters). On every visit find each anchor again in the page's text (exact text, disambiguated by
  before/after; search across text-node boundaries) and repaint; retry as content arrives (observer, debounced, give up
  after 15s of no success). Anchors that cannot be found are kept and shown as "not found on this visit".
- Clicking a highlight (hit-test with `document.caretPositionFromPoint`/`caretRangeFromPoint` against the saved ranges) opens
  a small popover: change colour, add or edit a note, "Copy with source" (same line format as the copy-source tool; write
  your own small formatter), delete.
- Menu panel: highlights on this page (click one to scroll to it), and "Export all" which copies Markdown grouped by page
  (title, address, date, then each highlight as a quote with its note).
- Keep at most 2,000 highlights overall; drop the oldest pages' first and say so once.

### `form-saver` — Form saver   (frames: true, default on)
- Saves what you type in `textarea`, text-like `input` (text, search, email, url, tel, number) and `[contenteditable]`
  regions, per page address + a fingerprint of the field (id, else name, else placeholder/label text, else its index).
  Also reaches same-site embedded editors: an accessible `iframe.contentDocument` whose body is editable (rich-text editors
  such as the one Canvas uses) is treated as one field of the parent page.
- NEVER save: password fields; fields whose name, id, autocomplete or label matches card/cvv/cvc/security code/otp/one-time/
  ssn/social security/passport/pin; fields with `autocomplete="off"` inside a form that also has a password field; anything
  under 20 characters; anything over 100,000 characters.
- Save on `input`, debounced 800ms, and on `visibilitychange`/`pagehide`. Keep 14 days, at most 200 drafts (oldest go first).
- On a later visit, if a saved draft exists for a field that is now empty (or shorter than the draft and a prefix of it), show
  a small chip anchored to the field: "Restore your draft (230 words, 2 hours ago)" with "Restore" and "Dismiss". Restoring
  sets the value through the native setter and fires `input` and `change` so the site notices. Never restore on its own.
- When the field's form is submitted, or the field becomes empty after having had text and the page did not just load,
  delete that draft.
- Menu panel: number of saved drafts, a list for this page, "Clear this page" and "Clear all drafts".

---------------------------------------------------------------------------------------------------
## GROUP D — watching and fetching

### `watcher` — Page watcher   (top window, default on)   Alt+Shift+W
Tells you when one part of a page changes (a grade posted, a price, a status). It works while that tab stays open.
- Shortcut or the menu action "Watch part of this page": ctx.pickElement, then a small card asks how often to check
  (1, 2, 5 (default), 15, 30, 60 minutes) and confirms. Saved per address (ctx.cleanUrl, no hash): `{ sel, last, every, on,
  log: [{ at, from, to }] (last 10), at }` where `sel` is ctx.selectorFor and `last` is the element's normalized text
  (first 2,000 characters).
- While a watched page is open: a small pill bottom-right "Watching · next check in 3:12" with "Check now" and "Stop".
  When the time is up the tab reloads itself — but not while the user is typing or has typed in the last 60 seconds, and not
  while a field holds unsaved text (then try again in 30 seconds).
- After each load (wait for the element up to 15s, then let it settle for 2s): if the text differs from `last`, alert:
  desktop notification (title "Changed: <page title>", the new text trimmed to 120 chars), a tone (option, default on), the tab
  title prefixed with "● ", and a toast showing old and new with "OK". Record it in the log and make the new text the baseline.
  If the element cannot be found three checks in a row, alert once "The watched part is no longer on the page" and pause.
- Menu panel: every watch across sites (address, last change, on/off, delete) and this page's change log.
- Be honest in the UI: "Keep this tab open. It reloads itself to check."

### `grab-files` — Grab all files   (top window, default on)   Alt+Shift+G
Lists every document linked on a page and saves the ones you tick. Includes a Canvas mode.
- Shortcut or menu action "Find files on this page" opens a panel listing links whose address ends in (before any `?`):
  pdf, doc, docx, ppt, pptx, xls, xlsx, csv, txt, rtf, md, epub, zip, key, pages, numbers, ipynb, and (option "Include
  pictures, audio and video", default off) png, jpg, jpeg, gif, webp, svg, mp3, m4a, wav, mp4, mov. De-duplicate by address.
  Each row: checkbox, file name (from the `download` attribute, else the link text if it looks like a name, else the last
  path part, decoded), type tag, and the link text as a hint. "Select all", a count, and "Save N files".
- Canvas mode (when the host ends with `instructure.com` or the page has Canvas's `#application` element and `ENV` hints —
  detect by `link[href*="instructure"]`, `meta[name="csrf-token"]` plus a `/courses/<id>` path): also list
  (a) links matching `/courses/<id>/files/<fileId>` (with or without `/download`), saving from
  `/courses/<id>/files/<fileId>/download?download_frd=1`;
  (b) on a course page, a button "Load every file in this course" that calls Canvas's own data feed with the user's existing
  login: `GET /api/v1/courses/<id>/modules?include[]=items&per_page=50` (follow `Link: rel="next"` pages, at most 10), take
  items with `type === "File"`, fetch each item's `url` (same site) to get `display_name`, `url` (the download address) and
  `size`; if modules give nothing, try `GET /api/v1/courses/<id>/files?per_page=100` (may be forbidden for students: handle
  401/403 quietly). Use same-site `fetch` with `credentials: 'same-origin'` and `Accept: application/json`. Canvas prefixes
  some JSON with `while(1);` — strip it. I cannot test against real Canvas: build defensively, show a clear message when a
  step fails, and never throw.
- Saving: one at a time with ctx.download, 400ms apart, a progress line "Saving 3 of 12…", and a final summary with any
  failures listed by name and reason. "Stop" cancels the rest. If ctx.download fails for a file, offer "Open the ones that
  failed in tabs".
- Only ever touches links already on the page or files the logged-in user can already open.

---------------------------------------------------------------------------------------------------
## GROUP E — background helpers

### `site-timer` — Site timer   (top window, default on)
- Counts active seconds per site per day: the tab is visible and focused, and the user did something in the last 60 seconds
  (or a video on the page is playing). Tick once a second in memory; write to storage every 15s and on hide, with
  `ctx.data.update` adding the delta (so two tabs add up correctly). Keep 60 days.
- Menu panel: "Today on <site>: 42 min", this site's last 7 days as a small bar row, and today's top 8 sites.
  "Clear history". All local.
- Option per site "Daily limit (minutes, 0 = none)" stored in data, set from the panel. When reached: a full-window gentle
  card "You have used your 30 minutes on example.com today" with "5 more minutes", "Done for today" (keeps the card up; the
  page behind is dimmed and not clickable) and "Remove the limit". Never close tabs or navigate.
- Option "Show a small timer on the page" (default off): a tiny pill bottom-right with today's time.

### `resume` — Resume reading   (top window, default on)
- For pages taller than 3 screens: remember how far down you were (pixel offset and page height), per address
  (ctx.cleanUrl without hash), saved on scroll (debounced 1s) and on hide. Keep 300 pages, 30 days.
- On a later visit by ordinary navigation (use `performance.getEntriesByType('navigation')[0].type === 'navigate'`; do
  nothing on reload or back/forward, where the browser restores position itself, and nothing if the address has a `#` part),
  if the saved spot is more than 1.5 screens down: once the page is tall enough (retry up to 5s) scroll there, scaled by the
  height ratio, and toast "Picked up where you left off" with "Back to top". If the user scrolls before that, cancel.
- Reaching within one screen of the bottom forgets the page (it was finished).

### `copy-unlock` — Copy unlocker   (frames: true, siteMode: 'optin', default on)   Alt+Shift+U toggles it for this site
- On sites the user opts in: stop the site from blocking copy, cut, paste, right-click, text selection and drag: capture
  `copy`, `cut`, `paste`, `contextmenu`, `selectstart`, `dragstart`, and Ctrl/Cmd+C/V/X/A key-downs at the window before the
  site and call `stopImmediatePropagation()` (never `preventDefault`), and add page CSS
  `*,*::before,*::after{user-select:text !important;-webkit-user-select:text !important}` plus
  `[unselectable]{-webkit-user-select:text !important}`.
- The shortcut works on any site (it is how you opt in) and toasts "Copy and paste unlocked on <site>" / "…locked again".
  Because the shortcut must work before the tool is running on a site, register the tool so that it always starts, and make
  the unlocking itself depend on the site being opted in: use `siteMode: 'all'` and keep your own list of unlocked sites in
  ctx.data (ignore the 'optin' note in the heading). Events inside Kit's own interface are never touched.

### `stay-put` — Stay put   (top window, siteMode: 'all', default on, active only on chosen sites)   Alt+Shift+S toggles for this site
- "The page only scrolls when you scroll it." Stops a page from scrolling itself while new text arrives (chat answers being
  written). On by default for claude.ai; the shortcut toggles it for the current site, with a toast. Keep your own list of
  sites in ctx.data (default `['claude.ai']`).
- How: watch `scroll` events (capture, on the document: they do not bubble) for the window and for any scrollable element.
  Remember each scroller's last position. A scroll counts as the user's if it happens within 250ms of a wheel or touch move,
  within 1,200ms of a pointer press or of a key that scrolls or sends (arrows, PageUp/PageDown, Home, End, Space outside a
  field, Enter), or while a pointer is held down (scrollbar drag). Any other scroll is the page's own: put the scroller back
  where it was (set scrollTop/scrollLeft inside the scroll handler; guard against your own correction re-entering).
- Never fight the first scroll after a page loads or after the address changes (allow 1.5s), and never interfere when the
  page is shorter than the window.
- I could not open claude.ai from the build machine: test on a synthetic chat page that appends text and scrolls itself, and
  say plainly in your report that the real site is untested.
