    // Kit zoom: makes the text and details inside all of Kit's windows and panels smaller or bigger together (the
    // menu, the Claude chat, Video notes, the Hide and edit bar, every tool's panel and card, the panels of your own
    // tools, and Kit's messages). Since 1.44.0 the windows themselves keep their width, height and place on screen:
    // at a smaller size more fits in, at a bigger size the content scrolls inside the window. The website itself is
    // never changed: the browser's own Command − and Command = do that.
    //
    // How it works, in plain words: the core draws what is inside every window and panel of Kit's with the CSS
    // "zoom" property set to one shared size (each title bar stays at its normal size), and puts small − 100% +
    // buttons in each title bar (see "Kit zoom" in src/10-core.js). This tool keeps that size: it is saved once for
    // all of Kit, on every site, and nothing leaves the computer.

    const KZOOM_STEPS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200]; // the browser's own steps, in percent
    const KZOOM_CSS = ['.kzoom-panel{font-size:12.5px}', '.kzoom-panel b{font-variant-numeric:tabular-nums}'].join('\n');

    // Saved: { pct: 110 }. At 100% nothing is saved but { pct: 100 }. (Older saves held sizes per site; those are
    // for the website's size, which Kit no longer changes, so they are left aside.)
    const kzoomRead = (d) => (d && typeof d === 'object' && KZOOM_STEPS.includes(d.pct) ? d.pct : 100);
    // The next step up (dir 1) or down (dir -1) from a size.
    function kzoomStep(pct, dir) {
      if (dir > 0) return KZOOM_STEPS.find((s) => s > pct) || KZOOM_STEPS[KZOOM_STEPS.length - 1];
      return KZOOM_STEPS.slice().reverse().find((s) => s < pct) || KZOOM_STEPS[0];
    }

    let kzoomLive = null; // the running tool, for its buttons and its part of the menu

    Kit.tool({
      id: 'zoom',
      name: 'Kit zoom',
      blurb: 'Makes the text and details inside Kit\'s windows smaller or bigger. The windows and the website keep their size.',
      help: 'Kit zoom changes the size of the text and details inside Kit\'s windows and panels (text, buttons, icons, spacing, tiles and cards), not the windows themselves: this menu, the Claude chat, Video notes, the Hide and edit bar, every tool\'s panel and card, the panels of your own tools, and Kit\'s messages. Each window keeps its width, height and place on the screen: at a smaller size more fits in it, and at a bigger size what is inside scrolls if it needs to. Title bars stay at their normal size, so their buttons are always easy to click. It uses the same steps as the browser: 50, 67, 75, 80, 90, 100, 110, 125, 150, 175 and 200%. Each Kit window has small − 100% + buttons in its title bar, next to its – (minimize) button: − makes what is inside smaller, + makes it bigger, and clicking the percentage goes back to 100%. Its shortcuts do the same, and so do the Bigger, Smaller and Normal size buttons in its part of the menu, which also shows the size. The size is the same for all of Kit and is remembered on every site. The website itself never changes size: for that, use the browser\'s own Command − and Command = (Control − and Control = on Windows). Windows still move, resize, minimize and go back to their place (double-click the title bar) as usual at any size, and stay on the screen.',
      keys: [
        { id: 'bigger', label: 'Make Kit bigger', combo: { code: 'Equal', alt: true, shift: true }, repeat: true, restore: false },
        { id: 'smaller', label: 'Make Kit smaller', combo: { code: 'Minus', alt: true, shift: true }, repeat: true, restore: false },
        { id: 'normal', label: 'Put Kit back to its normal size (100%)', combo: { code: 'Digit0', alt: true, shift: true }, restore: false },
      ],
      actions: [
        { id: 'bigger', label: 'Bigger', run: () => kzoomLive && kzoomLive.by(1) },
        { id: 'smaller', label: 'Smaller', run: () => kzoomLive && kzoomLive.by(-1) },
        { id: 'normal', label: 'Normal size', run: () => kzoomLive && kzoomLive.set(100), on: () => !!kzoomLive && kzoomLive.pct() === 100 },
      ],
      panel: (ctx) => {
        if (!kzoomLive) return null;
        const { h } = ctx.ui;
        const pct = kzoomLive.pct();
        return h('div', { class: 'kzoom-panel', 'data-zoom-now': String(pct) }, 'Kit\'s size: ', h('b', { class: 'kzoom-now', text: pct + '%' }), pct === 100 ? ' (normal)' : '');
      },
      panelFirst: true,
      start(ctx) {
        if (!ctx.isTop) return; // Kit's windows live in the top window only
        ctx.ui.css(KZOOM_CSS);
        let pct = kzoomRead(ctx.data.get(null));

        function draw() {
          kitZoomSet(pct, (p) => setPct(p, true)); // the title bars' buttons come back through here
          if (ctx.sectionOpen()) ctx.refreshMenu();
        }
        // quiet: asked from a title bar, which shows the size itself; otherwise a short message says it.
        function setPct(p, quiet) {
          p = KZOOM_STEPS.includes(p) ? p : 100;
          if (p !== pct) {
            pct = p;
            draw();
            ctx.data.set({ pct });
          }
          if (!quiet) ctx.toast('Kit size: ' + pct + '%' + (pct === 100 ? ' (normal)' : ''));
        }

        ctx.onKey('bigger', () => setPct(kzoomStep(pct, 1)));
        ctx.onKey('smaller', () => setPct(kzoomStep(pct, -1)));
        ctx.onKey('normal', () => setPct(100));
        // The size changed in another tab: this one follows.
        ctx.onData(() => {
          const now = kzoomRead(ctx.data.get(null));
          if (now !== pct) {
            pct = now;
            draw();
          }
        });

        kzoomLive = {
          pct: () => pct,
          set: (p) => setPct(p),
          by: (dir) => setPct(kzoomStep(pct, dir)),
        };
        draw();
        return () => {
          kzoomLive = null;
          kitZoomSet(100, null); // switched off: Kit back at its normal size, and the buttons go
        };
      },
    });
