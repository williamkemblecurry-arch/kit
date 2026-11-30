    // Send to Claude: opens Claude with the text you selected (or just the page's title and address) already filled in,
    // as a draft. Nothing is sent: you read it, change it if you like, and send it yourself.

    // Where the draft goes. The desktop app's link is documented by Anthropic; the web form is not, so it may not work.
    const SEND_APP_LINK = 'claude://claude.ai/new?q=';
    const SEND_WEB_LINK = 'https://claude.ai/new?q=';
    // Claude takes about 14,000 characters of text through such a link. Longer messages go by the clipboard instead.
    const SEND_MAX = 12000;

    // The site's name: what the page calls itself (og:site_name), else the address's site name. (As in Copy with source.)
    function siteName(ctx) {
      const meta = document.querySelector('meta[property="og:site_name"]');
      const v = meta && (meta.getAttribute('content') || '').trim();
      return v || ctx.host;
    }

    // The page's title: og:title, else the tab title without a trailing " - Site" or " | Site" when that part is the site's name.
    function pageTitle(site) {
      const meta = document.querySelector('meta[property="og:title"]');
      const og = meta && (meta.getAttribute('content') || '').replace(/\s+/g, ' ').trim();
      if (og) return og;
      const title = (document.title || '').replace(/\s+/g, ' ').trim();
      const m = title.match(/^(.*\S)\s+[-|–—]\s+([^-|–—]+)$/);
      if (m && m[2].trim().toLowerCase() === String(site).toLowerCase()) return m[1].trim();
      return title;
    }

    // What is selected: in a text box of the page, or anywhere else on the page (in a frame: in that frame).
    function selectedText() {
      const el = document.activeElement;
      if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|url|email)?$/i.test(el.type || '')))) {
        try {
          const a = el.selectionStart, b = el.selectionEnd;
          if (typeof a === 'number' && b > a) return el.value.slice(a, b);
        } catch (_) {}
      }
      const sel = window.getSelection ? window.getSelection() : null;
      return sel ? sel.toString() : '';
    }

    // The message: the opening line, the selection in quotes, and where it came from.
    function message(ctx) {
      const quote = selectedText().replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      const site = siteName(ctx);
      const title = pageTitle(site) || site;
      const parts = [];
      const lead = String(ctx.opt('lead') || '').trim();
      if (lead) parts.push(lead);
      if (quote) parts.push('"' + quote + '"');
      parts.push('From: ' + title + ' — ' + ctx.cleanUrl(location.href));
      return parts.join('\n\n');
    }

    Kit.tool({
      id: 'send-claude',
      name: 'Send to Claude',
      blurb: 'Opens Claude with the text you selected, and the page it came from, filled in as a draft.',
      help: 'Select some text and press its shortcut: Claude opens with your opening line, the text in quotation marks and the page\'s title and address already typed in. Nothing is sent until you press send in Claude, so you can add a question first. With nothing selected, only the page\'s title and address are filled in. A very long selection does not fit in the link, so it is put on your clipboard instead and you paste it into Claude. The desktop app is used unless you choose claude.ai in a new tab, which may not work.',
      frames: true,
      keys: [{ id: 'send', label: 'Send the selection to Claude', combo: { code: 'KeyQ', alt: true, shift: true } }],
      options: [
        { id: 'lead', label: 'Opening line', type: 'text', default: 'Help me understand this:' },
        { id: 'open', label: 'Open Claude in', type: 'select', default: 'app', choices: [['app', 'Claude desktop app'], ['web', 'claude.ai in a new tab (may not work)']] },
      ],
      start(ctx) {
        // In the menu, a text option's box takes the whole row and covers its label; give this box a share of the row only.
        if (ctx.isTop) ctx.ui.css('input[data-keep="send-claude:lead"]{width:auto;flex:0 1 210px}');
        // Only ever called for the user's own key press (the core ignores made-up ones), so opening a link here is allowed.
        ctx.onKey('send', async () => {
          let text = message(ctx);
          if (text.length > SEND_MAX) {
            const ok = await ctx.copy(text);
            if (!ok) {
              ctx.toast('Text was too long to send, and it could not be put on your clipboard.');
              return;
            }
            text = 'The full text is on my clipboard. Pasting it below:\n\n';
            ctx.toast('Text was long, so it is on your clipboard. Paste it into Claude.');
          }
          const q = encodeURIComponent(text);
          if (ctx.opt('open') === 'web') return ctx.openTab(SEND_WEB_LINK + q);
          // An address like claude:// only opens from a real link being followed, as the chat's "Open in Claude" button
          // does. This link is made here and never put on the page, so the site neither sees it nor hears the click.
          const link = ctx.ui.h('a', { href: SEND_APP_LINK + q, rel: 'noopener noreferrer' });
          link.click();
        });
      },
    });
