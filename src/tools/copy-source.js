    // Copy with source: copies the text you selected, followed by a line that says where it came from
    // (the page's title, the site, its address and today's date), ready to paste into notes or an essay.

    // The site's name: what the page calls itself (og:site_name), else the address's site name.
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

    // What is selected: in a text box of the page, or anywhere else on the page. inBox says which.
    function selected() {
      const el = document.activeElement;
      if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|url|email)?$/i.test(el.type || '')))) {
        try {
          const a = el.selectionStart, b = el.selectionEnd;
          if (typeof a === 'number' && b > a) return { text: el.value.slice(a, b), inBox: true };
        } catch (_) {}
      }
      const sel = window.getSelection ? window.getSelection() : null;
      return { text: sel ? sel.toString() : '', inBox: false };
    }

    // Text-fragment links (#:~:text=…) need a few more characters encoded than usual: "-", "," and "&" mean something there.
    const fragEnc = (s) => encodeURIComponent(s).replace(/[-!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

    // The address, plus an ending that makes the browser scroll to and mark the passage.
    function linkTo(ctx, quote, useFragment) {
      let u;
      try {
        u = new URL(ctx.cleanUrl(location.href));
      } catch (_) {
        return ctx.cleanUrl(location.href);
      }
      let hash = u.hash.replace(/:~:.*$/, '');
      const words = quote.replace(/\s+/g, ' ').trim();
      if (!useFragment || !words || !/^https?:$/.test(u.protocol)) return u.href;
      // A "#" part the page uses for itself (a route such as #/inbox) is left alone. One that only names a spot
      // on the page (an element's id) may carry the passage after it.
      if (hash && hash !== '#') {
        let id = hash.slice(1);
        try {
          id = decodeURIComponent(id);
        } catch (_) {}
        if (!document.getElementById(id)) return u.href;
      } else hash = '';
      let directive;
      // A short passage within one paragraph is matched word for word; a long one, or one that runs over more than
      // one paragraph, by its first and last five words.
      if (words.length <= 300 && !/\n/.test(quote.trim())) directive = fragEnc(words);
      else {
        const list = words.split(' ');
        const n = Math.min(5, Math.floor(list.length / 2));
        directive = n < 1 ? fragEnc(words) : fragEnc(list.slice(0, n).join(' ')) + ',' + fragEnc(list.slice(-n).join(' '));
      }
      u.hash = '';
      return u.href + (hash || '#') + ':~:text=' + directive;
    }

    // For the rich-text copy: make text safe to put inside HTML.
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

    Kit.tool({
      id: 'copy-source',
      name: 'Copy with source',
      blurb: 'Copies the text you selected together with the page title, site, address and date it came from.',
      help: 'Select some text on a page and press its shortcut: the text is copied in quotation marks, with a line under it giving the page title, the site, the address and today\'s date. With nothing selected, only that source line is copied. The address normally ends with a part that makes the browser jump to and mark the passage when the link is opened; switch off "Link straight to the passage" if you do not want it. Choose Markdown as the format for notes apps that use it. When you paste into a document or an email, the title shows as a link.',
      frames: true,
      keys: [{ id: 'copy', label: 'Copy the selection with its source', combo: { code: 'KeyC', alt: true, shift: true } }],
      options: [
        { id: 'format', label: 'Format of the copied text', type: 'select', default: 'plain', choices: [['plain', 'Plain'], ['markdown', 'Markdown']] },
        { id: 'fragment', label: 'Link straight to the passage', type: 'toggle', default: true },
      ],
      start(ctx) {
        ctx.onKey('copy', async () => {
          const { text, inBox } = selected();
          // Keep the line breaks of the selection, but not runs of blank lines or spaces at the ends.
          const quote = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
          const site = siteName(ctx);
          const title = pageTitle(site) || site;
          // A passage inside a text box cannot be linked to: the browser does not look there.
          const address = linkTo(ctx, quote, ctx.opt('fragment') && !inBox);
          const date = ctx.fmtDate(new Date(), 'long');
          const named = title.toLowerCase() === String(site).toLowerCase() ? title : title + ' — ' + site;

          let plain;
          if (ctx.opt('format') === 'markdown') {
            const label = title.replace(/([\\[\]])/g, '\\$1');
            const target = address.replace(/[()\s]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
            const source = '[' + label + '](' + target + '), accessed ' + date;
            plain = quote ? quote.split('\n').map((l) => (l ? '> ' + l : '>')).join('\n') + '\n\n— ' + source : source;
          } else {
            const source = named + ', ' + address + ' (accessed ' + date + ')';
            plain = quote ? '"' + quote + '"\n' + source : source;
          }

          // The rich-text version, for documents and emails: the quote, then the title as a link.
          const sourceHtml = '<a href="' + esc(address) + '">' + esc(title) + '</a>' +
            (named === title ? '' : ' — ' + esc(site)) + ', accessed ' + esc(date);
          const html = quote
            ? '<blockquote>' + quote.split('\n').map(esc).join('<br>') + '</blockquote><p>' + sourceHtml + '</p>'
            : sourceHtml;

          const ok = await ctx.copy(plain, html);
          ctx.toast(ok ? 'Copied with source' : 'Could not copy');
        });
      },
    });
