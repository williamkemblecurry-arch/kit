  /* ══════════════════════════════════════════════════════════════════════
     BOOT. Listeners are added at the very start of the page, so they run before the site's own.
     Every one of them begins by letting go of anything a script made up (event.isTrusted is false):
     such an event is not acted on and not held back, it simply carries on to the site.
     ══════════════════════════════════════════════════════════════════════ */
  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.isTrusted) return;
      if (uiCopyKey(e)) return; // Ctrl+C on text selected in Kit's interface: the browser copies it
      if (uiTyping(e)) evStopNow(e); // typing in one of Kit's boxes: the site does not hear it, whatever comes next
      if (onPickKey(e)) return;
      onKeyDown(e);
    },
    true
  );
  window.addEventListener('keyup', onKeyOther, true);
  window.addEventListener('keypress', onKeyOther, true);
  window.addEventListener('blur', (e) => {
    if (!e.isTrusted) return;
    held.clear();
    keysUp(null); // nothing is held any more: whatever was waiting for a key to come up is done now
  });
  // What you type, paste or copy in any of Kit's boxes is not handed to the site: scripts on a page can listen for
  // typing and pasting anywhere on it. These listeners run before the site's own and stop the event right here.
  // The box itself is then told directly (see onUiTyping in CORE 4).
  for (const type of UI_TYPING) window.addEventListener(type, onUiTyping, true);
  for (const type of UI_QUIET) window.addEventListener(type, onUiQuiet, true);
  // Pressing on, or right-clicking, Kit's text and boxes is not handed to the site (see "Text you can select").
  for (const type of ['mousedown', 'contextmenu']) window.addEventListener(type, onUiSelect, true);
  window.addEventListener('mousemove', onPickMove, { capture: true, passive: true });
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick']) window.addEventListener(type, onPickPointer, true);
  window.addEventListener(
    'scroll',
    (e) => {
      if (!e.isTrusted) return;
      if (picking.on) drawPick();
    },
    { capture: true, passive: true }
  );

  // Settings changed in another tab apply here straight away.
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(SETTINGS_KEY, (name, oldValue, newValue, remote) => {
      if (!remote) return;
      settings = loadSettings();
      syncTools();
      renderMenu();
      paintColours();
      syncGmMenu();
    });
  }

  // Answers the window that holds this one when it asks whether a Kit is at work in here (see kitLives in CORE 5).
  window.addEventListener(HERE, evPrevent);
  // A shortcut pressed inside an embedded frame is handed up to the top window through this saved value.
  if (IS_TOP && typeof GM_addValueChangeListener === 'function') GM_addValueChangeListener(RELAY_KEY, (name, oldValue, newValue) => onRelay(newValue));

  function boot() {
    syncTools();
    syncGmMenu();
    new MutationObserver(guard).observe(document.documentElement, { childList: true });
    // Frames that the page fills in by itself (most text editors) have no Kit inside them: listen for the
    // shortcuts in there too.
    for (const f of document.querySelectorAll('iframe,frame')) hearSoon(f);
    new MutationObserver(hearFramesIn).observe(document, { childList: true, subtree: true });
  }
  // Styles a tool adds to the page go to the very end once the page's own are in, so that they have the last word.
  document.addEventListener('DOMContentLoaded', settleCss);
  window.addEventListener('load', settleCss);
  if (document.documentElement) boot();
  else {
    const wait = new MutationObserver(() => {
      if (!document.documentElement) return;
      wait.disconnect();
      boot();
    });
    wait.observe(document, { childList: true });
  }
