# Kit 1.21.0: Kit tells the owner when a new version is ready (owner approved 2026-12-01)

Why: Tampermonkey checks for updates at most every 6 hours. The owner wants new releases sooner, with one click.

Follow CLAUDE.md, DEV.md and its "Build budget".

## Build: tool `updates` "Update notice" (top window only, default on, no shortcut)
- Where to look: the script's own update address (`GM_info.script.updateURL` or `downloadURL` when available, else the
  `@updateURL` written in src/00-header.txt). Add `// @connect raw.githubusercontent.com` to the header.
- How often: option "Check for a new version" (select: every 15 minutes (default), every 30 minutes, every hour, never).
  Shared across tabs through the tool's saved data (`lastCheck`), so many open tabs make one request per interval, not
  one each. Also an action "Check for a Kit update now" (always checks, and says "Kit is up to date (1.21.0)" when so).
- The request: `GM_xmlhttpRequest` GET with `anonymous: true` (no cookies) and a `Range: bytes=0-4095` header; if the
  answer is the whole file, read only its first 4,096 characters. Find the version with a strict match on a line
  `// @version <digits>.<digits>.<digits>`; compare numerically with the installed version (`GM_info.script.version`,
  else the version build.js writes into the code). Nothing in the answer is ever run, stored beyond the version string,
  or shown as anything but that version text. Failures stay quiet (retry at the next interval).
- When newer: a message (toast) "Kit <new> is ready (you have <old>)" with "Update" and "Later". "Update" opens the
  update address in a new tab, which brings up Tampermonkey's own install page; "Later" hides it for that version for
  6 hours. Show the message in only one tab at a time (saved `shownAt`), and also a line at the top of the Kit menu
  "Kit <new> is ready" with the same Update button until it is installed.
- Also: show the installed version next to "Kit" in the menu header, and give the Claude chat's manual one line,
  "Installed Kit version: <x>", so it can answer "what version is this?". Help text says Tampermonkey may ask once to
  let Kit reach raw.githubusercontent.com, and that "Automatic installation" in Tampermonkey's settings makes updates
  install without asking.

## Tests (about 6, test/updates.test.js): newer version found shows the message with the right numbers and Update opens
the address; equal or older shows nothing; the check runs once per interval across two tabs; "Later" hides it; the
request is anonymous with the Range header and a reply containing script text is never run; the menu header shows the
version and the chat manual line holds it. `@version` 1.21.0, one plain sentence in the header comment.
