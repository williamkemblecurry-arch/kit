    // Clean links: takes tracking tags (utm_source, fbclid and friends) off addresses, and skips
    // "redirect" pages that exist only to record your click.
    const REDIRECTS = [
      [/(^|\.)google\.[a-z.]+$/, '/url', ['q', 'url']],
      [/^l[m]?\.facebook\.com$/, '/l.php', ['u']],
      [/^l\.instagram\.com$/, '/', ['u']],
      [/(^|\.)youtube\.com$/, '/redirect', ['q']],
      [/^out\.reddit\.com$/, null, ['url']],
      [/^steamcommunity\.com$/, '/linkfilter/', ['u', 'url']],
      [/^vk\.com$/, '/away.php', ['to']],
    ];
    // If this address is a click-recording redirect, return where it really leads.
    function unwrap(href) {
      try {
        const u = new URL(href);
        for (const [host, pathName, params] of REDIRECTS) {
          if (!host.test(u.hostname) || (pathName && u.pathname !== pathName)) continue;
          for (const p of params) {
            const v = u.searchParams.get(p);
            if (v && /^https?:\/\//i.test(v)) return v;
          }
        }
      } catch (_) {}
      return href;
    }

    Kit.tool({
      id: 'clean-links',
      name: 'Clean links',
      blurb: 'Removes tracking tags from links you open, and from the address bar.',
      help: 'It works by itself: there is nothing to press. When a page loads, tracking tags such as utm_source and fbclid are taken off the address in the address bar, and the same happens to a link at the moment you click it. Links that pass through a click-recording page (Google, Facebook and a few others) go straight to where they really lead. Press the shortcut to copy a clean link to the page you are on. Each of the three behaviours can be switched off in its options.',
      frames: true,
      keys: [{ id: 'copy', label: 'Copy a clean link to this page', combo: { code: 'KeyL', alt: true, shift: true } }],
      options: [
        { id: 'bar', label: 'Tidy the address bar after a page loads', type: 'toggle', default: true },
        { id: 'clicks', label: 'Tidy links when you click them', type: 'toggle', default: true },
        { id: 'unwrap', label: 'Skip click-recording redirect pages', type: 'toggle', default: true },
      ],
      start(ctx) {
        const tidy = (href) => ctx.cleanUrl(ctx.opt('unwrap') ? unwrap(href) : href);

        if (ctx.isTop && ctx.opt('bar')) {
          ctx.whenLoaded(() => {
            const clean = ctx.cleanUrl(location.href);
            if (clean === location.href) return;
            try {
              history.replaceState(history.state, '', clean); // changes what the address bar shows; the page does not reload
            } catch (_) {}
          });
        }

        if (ctx.opt('clicks')) {
          // Just before a link is followed, swap its address for the tidy one.
          const fix = (e) => {
            if (ctx.fromUi(e) || (e.type === 'keydown' && e.key !== 'Enter')) return;
            const start = e.composedPath ? e.composedPath()[0] : e.target;
            const a = start && start.closest ? start.closest('a[href]') : null;
            if (!a || !/^https?:/i.test(a.href)) return;
            const out = tidy(a.href);
            if (out !== a.href) a.href = out;
          };
          for (const type of ['mousedown', 'auxclick', 'click', 'keydown']) ctx.on(window, type, fix, true);
        }

        ctx.onKey('copy', async () => {
          const ok = await ctx.copy(tidy(location.href));
          ctx.toast(ok ? 'Copied a clean link to this page' : 'Could not copy the link');
        });
      },
    });
