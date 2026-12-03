# Kit: instructions for Claude

Kit is one Tampermonkey userscript: a menu of small tools for every website, plus a Claude chat inside it. Its owner is
not a programmer. He installs Kit from `kit.user.js` in this repository, and Tampermonkey updates it from there
(the `@updateURL` / `@downloadURL` lines in `src/00-header.txt`). So `kit.user.js` on `main` is what he runs.

## Layout
- `src/` the source. `node build.js` joins it into `dist/kit.user.js` (not committed).
- `kit.user.js` the published script: a copy of `dist/kit.user.js` after a release.
- `test/` Playwright tests, one file per tool, with a shared harness (`test/harness.js`, read its header comment).
- `DEV.md` the contract for writing a tool: read it first. `docs/` specs and build notes from earlier work.

## Making a change
1. Read `DEV.md`, then only the parts of the source you need (grep and line ranges; some files are large).
2. Follow DEV.md's "Build budget" (lightened at the owner's request, 1.26.0): about 3 to 5 new checks for a change,
   run only your test file while working, and before releasing only the suites for the parts you touched (not every
   suite). A screenshot only when the change is something you see. Keep it quick and cheap; the owner asked.
3. Keep Kit's safety rules (DEV.md rule 10 and the security notes): it runs apart from the page, its interface is a
   closed shadow root, it acts on real input only, the API key never reaches the page, a request body other than the
   Authorization header, or any saved value but its own, and nothing Claude writes runs or is saved without a click.
   Never use innerHTML, insertAdjacentHTML, eval or new Function in `src/`. Never commit a key or personal data.
4. Run tests: `npm i playwright` if it is missing, then `node test/<name>.test.js`. If Chromium cannot be installed in
   the session, say so plainly, run `node build.js` (it checks syntax), and do not claim the change was tested.

## Releasing (every change the owner should receive)
0. Several Claude sessions may work on Kit at the same time. Before raising the version, fetch the newest `main`
   (`git fetch --depth=20 origin main`) and rebase onto it; use a version higher than the one on `main`, and fetch
   again right before pushing.
1. Raise `@version` in `src/00-header.txt` (Tampermonkey only updates to a higher number). Keep the update lines.
2. `node build.js`, then copy `dist/kit.user.js` over `kit.user.js`.
3. Commit source and `kit.user.js` together and push to `main`. If pushing to `main` is refused, push a branch, open a
   pull request, and tell the owner that merging it is the one click that releases the change.
4. If the request carries a "Kit request ID", add `// @kit-done <ID> <finish time> <lines changed>` to the header in
   `src/00-header.txt`, just above `// ==/UserScript==` (UTC, like `2026-12-03T14:05Z`; lines changed = insertions plus
   deletions from `git diff --shortstat`, not counting `kit.user.js`). Keep only the 20 newest such lines. Kit reads
   them as data to time requests (see "how long a Claude Code request takes" in `src/20-assistant.js`).
5. Add a section at the top of `CHANGELOG.md` (`## <version> (<date>)`, one or two plain sentences for the owner) in the
   same commit. Kit's update message links to it as "What's new".
6. After pushing, the "Check Kit" workflow on GitHub builds and quick-tests the upload. If it fails, fix it at once.
7. Tell the owner, in plain words, what changed and that Kit's update message or Tampermonkey's update check will bring it.
