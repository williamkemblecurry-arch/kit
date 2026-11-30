  /* ══════════════════════════════════════════════════════════════════════
     CORE 0. First of all: Kit's own copies of a few of the browser's built-in functions

     A web page is able to swap the browser's built-in functions for versions of its own. Kit asks
     Tampermonkey to run it apart from the page ("@sandbox DOM" in the header), where a page cannot
     do that to Kit. Should Tampermonkey run Kit inside the page anyway, the copies below, taken
     before the page has run any code of its own, are what Kit uses wherever it matters most: where
     your API key passes through, where a made-up click has to be told from a real one, and where
     Kit asks you a yes-or-no question.

     A copy is always called as safeApply(copy, thing, [arguments]) and never as thing.method(),
     because "thing.method" is exactly what a page could have swapped.
     ══════════════════════════════════════════════════════════════════════ */
  const safeApply = Reflect.apply;
  const safeParse = JSON.parse;
  const safeStringify = JSON.stringify;
  const safeTrim = String.prototype.trim;
  const safeHasOwn = Object.prototype.hasOwnProperty;
  const safeGetter = (proto, name) => {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    return d && d.get
      ? d.get
      : function () {
          return this[name];
        };
  };
  const safeInputValue = safeGetter(HTMLInputElement.prototype, 'value'); // what has been typed into a box
  const safeEventTarget = safeGetter(Event.prototype, 'target'); // where an event happened
  const safeActive = safeGetter(ShadowRoot.prototype, 'activeElement'); // the box that has the cursor in it
  const safeTagName = safeGetter(Element.prototype, 'tagName');
  const safeEditable = safeGetter(HTMLElement.prototype, 'isContentEditable');
  const safeAttachShadow = Element.prototype.attachShadow;
  const safeConfirm = window.confirm;
  const safeStopNow = Event.prototype.stopImmediatePropagation;
  const safeStop = Event.prototype.stopPropagation;
  const safePrevent = Event.prototype.preventDefault;

  // The three ways to hold an event back, in the copies taken above.
  const evStopNow = (e) => safeApply(safeStopNow, e, []); // nothing after this listener hears it
  const evStop = (e) => safeApply(safeStop, e, []); // it travels no further up the page
  const evPrevent = (e) => safeApply(safePrevent, e, []); // the browser does not act on it
  const evTarget = (e) => safeApply(safeEventTarget, e, []);
