# GROUP A (video): progress notes

Task: build `src/tools/_video.js` (the bridge), `video-keys` and `video-notes` from SPECS.md GROUP A, with tests,
all existing suites green, Kit 1.2.0. One builder. STATUS: FINISHED (see "Check counts").

## Baseline (before any change)
- clean-links 16, assistant 261, security 160, vanish 262, vanish-kit 115, anywhere 48: all passing.

## Decisions (so a later reader need not rediscover them)
- Test video: a real file, `test/video-clip.webm` (VP8, 320x180, 1 frame a second, 15 minutes, silent, 257 KB), made
  once with ffmpeg and kept in the repository. It shows a clock (mm:ss), so a screenshot shows where the video is.
  Served by the test's route with byte ranges. The command that made it is at the top of test/video-pages.js.
- Bridge: a frame with a video posts { kitVideo: 'has', on } to every window above it; a window with no video of
  its own sends commands straight to the frame that reported last. Only playback commands; shapes checked; only
  numbers and true/false travel. A frame takes commands only from a window above it; "has" and answers only from a
  window below (answers only from the frame that was asked). A frame that misses two commands is forgotten.
- video-notes is registered with frames: true (the spec says top window). Inside a frame it only keeps the bridge
  going (so notes still reach a framed video when Video keys is off) and hands its two shortcuts up.
- Remembered speed is kept per site of the top window (what the address bar shows), saved only by the window that
  got the real key press; the frame that owns the video applies it.
- Inside frames both tools ask videoBridgeTopRuns(def): off for the top site (or Kit paused there) means hands off
  in frames from other sites too.
- N starts a note (opens the panel, cursor in the box, never closes it); Alt+Shift+N opens and closes. Enter saves
  and gives the keyboard back to where it was (the frame, if the key came from there).
- Full screen: the browser makes everything outside a full-screen element inert (cannot be clicked or typed in),
  top-layer popovers included. So a note leaves full screen first. The speed badge is display only and is shown as
  a popover, which IS drawn over a full-screen video.

## Facts found by experiment
- Headless Chromium plays the clip, skips in it exactly, changes speed; picture-in-picture and full screen both
  work after a real click or key press (picture-in-picture even when asked for from the top window for a frame of
  another site; a real browser may refuse that, which is why Kit then says "click the video once").
- The harness runs Kit inside frames in both worlds (same site and other site).
- HARNESS QUIRK: in a same-site frame the script runs once, in the frame's first empty page (about:blank), and the
  window is then reused for the real page. Listeners put on `document` at that time are lost; listeners on
  `window` live on. So the bridge and the tools listen at the window (capture) for what a video says about itself
  (loadedmetadata, play, ratechange). With `blank: false` Kit does not run in same-site frames at all in the harness.
- After Enter in a Kit box, moving the cursor into a frame at once lets the frame's page hear "keyup Enter".
  Hence ctx.afterKey.
- Running all eight suites at the same time once gave 5 timing failures in vanish.test.js (mouse-hover checks);
  run one after the other everything passes, repeatedly. Runs for the record are one at a time.

## Done
- src/tools/_video.js, src/tools/video-keys.js, src/tools/video-notes.js.
- test/video-pages.js (pages, route, helpers), test/video-keys.test.js (11 parts), test/video-notes.test.js
  (10 parts), test/video-clip.webm. One part alone: `node test/video-keys.test.js frames`.
- Core, three small additions (src/10-core.js, plus one line in src/90-boot.js), 82 lines with comments:
  1. ctx.handUp(keyId) + onRelay accepts an "own" hand-up for a key declared handUp: true (frames: true tools).
  2. ownKey(): a tool's own Alt/Ctrl/Cmd shortcut works while typing in that tool's own box.
  3. ctx.afterKey(event, fn): run fn once a taken key has come up.
- Mutation checks: 16 safeguards taken out one at a time; 14 made a check fail. The other two are doubled
  elsewhere (see the report): "has" from a window that is not below, and cleaning of a speed answer.
- Screenshots looked at: video-keys-badge, video-keys-fullscreen, video-keys-menu, video-notes-panel,
  video-notes-menu, video-notes-narrow.
- DEV.md (taken shortcuts, handUp, afterKey, own-box shortcuts, the video bridge, test notes), header 1.2.0 with a
  plain-words section on the video tools, node build.js.

## Left
- Nothing. Untested by necessity: real Tampermonkey, real video sites, Firefox, a real Mac.

## Check counts (final run, one suite after the other)
- clean-links 16 / 16, assistant 261 / 261, security 160 / 160, vanish 262 / 262, vanish-kit 115 / 115,
  anywhere 48 / 48, video-keys 108 / 108, video-notes 96 / 96.
