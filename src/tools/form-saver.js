    // Form saver: keeps a copy of what you type into the text boxes and editors of a page, and offers it back when you
    // come back and the box is empty (after a closed tab, a crash, or a page that threw your text away).
    //
    // How it works, in plain words: a moment after you stop typing, the text of that one box is saved inside
    // Tampermonkey on this computer, under the page's address and a name for the box (its id, else its name, else the
    // words of its label, else its place on the page). Nothing is ever sent anywhere. On a later visit a small chip
    // next to an empty box offers the text back; the box is only filled when you press Restore. Passwords, card
    // numbers, codes and ID numbers are never saved, and neither is anything shorter than 20 characters.

    const FS_WAIT = 800; // save this long after the last bit of typing
    const FS_KEEP = 14 * 24 * 3600 * 1000; // drafts are kept 14 days
    const FS_MAX = 200; // drafts kept overall; the oldest go first
    const FS_MIN = 20; // shorter text is never saved
    const FS_LONG = 100000; // longer text is never saved
    const FS_LATE = 20000; // how long after the page has loaded to keep looking for boxes that arrive late
    const FS_TYPES = /^(text|search|email|url|tel|number)$/;
    // Words that mark a box as private. Matched inside the box's name, id, autocomplete, label and placeholder.
    const FS_SECRET = /password|passwd|passcode|card|cvv|cvc|security.?code|one.?time|social.?security|passport/;
    // Short ones that must stand as a word of their own ("pin", but not "shipping").
    const FS_SECRET_WORD = /(^|[^a-z0-9])(pin|otp|ssn|csc|totp|mfa|2fa)([^a-z0-9]|$)/;

    const FS_CSS = `
      .fs-chip { position: fixed; z-index: 3; display: flex; align-items: center; gap: 6px; padding: 5px 6px 5px 11px;
        border-radius: 11px; font-size: 12.5px; max-width: min(460px, calc(100vw - 16px)); pointer-events: auto; }
      .fs-chip .fs-say { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .fs-chip .b { padding: 3px 9px; }
      .fs-list { display: flex; flex-direction: column; gap: 4px; margin: 4px 0; }
      .fs-item { padding: 5px 7px; border-radius: 8px; border: 1px solid var(--line); background: var(--raise); }
      .fs-name { font-weight: 600; overflow-wrap: anywhere; }
      .fs-peek { font-size: 12px; color: var(--mute); overflow-wrap: anywhere; }
    `;

    const fsShort = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
    const fsSquash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const fsWords = (s) => (String(s).match(/\S+/g) || []).length;
    const fsEmpty = () => ({ drafts: {} });

    // "just now", "5 minutes ago", "2 hours ago", "3 days ago"
    function fsAgo(at) {
      const s = Math.max(0, (Date.now() - at) / 1000);
      const say = (n, one) => n + ' ' + one + (n === 1 ? '' : 's') + ' ago';
      if (s < 60) return 'just now';
      if (s < 3600) return say(Math.floor(s / 60), 'minute');
      if (s < 86400) return say(Math.floor(s / 3600), 'hour');
      return say(Math.floor(s / 86400), 'day');
    }
    const fsSize = (d) => {
      const n = fsWords(d.text);
      return n.toLocaleString('en-US') + (n === 1 ? ' word, ' : ' words, ') + fsAgo(d.at);
    };

    // The saved drafts, without the ones that are too old or broken.
    function fsDrafts(ctx) {
      const all = (ctx.data.get(fsEmpty()) || {}).drafts;
      const out = {};
      const now = Date.now();
      if (all && typeof all === 'object') for (const [k, d] of Object.entries(all)) if (d && typeof d.text === 'string' && now - (d.at || 0) <= FS_KEEP) out[k] = d;
      return out;
    }
    // Drops drafts older than 14 days, then the oldest until there are at most 200.
    function fsPrune(d) {
      if (!d.drafts || typeof d.drafts !== 'object') d.drafts = {};
      const now = Date.now();
      for (const [k, v] of Object.entries(d.drafts)) if (!v || typeof v.text !== 'string' || now - (v.at || 0) > FS_KEEP) delete d.drafts[k];
      const keys = Object.keys(d.drafts);
      if (keys.length > FS_MAX) keys.sort((a, b) => d.drafts[a].at - d.drafts[b].at).slice(0, keys.length - FS_MAX).forEach((k) => delete d.drafts[k]);
    }
    // A frame with no address of its own: no src, or about:blank, or text handed in through srcdoc.
    const fsBlankFrame = (frame) => {
      const src = (frame.getAttribute('src') || '').trim();
      return frame.hasAttribute('srcdoc') || !src || /^(about|javascript):/i.test(src);
    };
    const fsPageKey = (ctx) => ctx.cleanUrl(location.href).replace(/#.*$/, '');

    // Clears the drafts for one page (or all of them), with a way back. Works from the saved value alone.
    function fsClear(ctx, page) {
      const gone = {};
      ctx.data.update((d) => {
        fsPrune(d);
        for (const [k, v] of Object.entries(d.drafts)) {
          if (page && v.page !== page) continue;
          gone[k] = v;
          delete d.drafts[k];
        }
      }, fsEmpty());
      const n = Object.keys(gone).length;
      if (fsLive) fsLive.changed();
      if (!n) return ctx.toast(page ? 'There are no saved drafts for this page' : 'There are no saved drafts');
      ctx.toast((n === 1 ? '1 draft' : n + ' drafts') + ' cleared', [
        {
          label: 'Undo',
          run: () => {
            ctx.data.update((d) => {
              if (!d.drafts || typeof d.drafts !== 'object') d.drafts = {};
              for (const [k, v] of Object.entries(gone)) if (!d.drafts[k]) d.drafts[k] = v;
              fsPrune(d);
            }, fsEmpty());
            if (fsLive) fsLive.changed();
          },
        },
      ]);
    }

    let fsLive = null;

    function fsRun(ctx) {
      const { h } = ctx.ui;
      // A blank frame (one with no address of its own, which the page fills in itself, as most text editors are)
      // belongs to the window that holds it: that one treats the editor as one of its own boxes, and Kit inside the
      // frame leaves it alone. Checked on every event, because a frame's window can be reused for the real page
      // that loads into it later. (Once the page has written into a blank frame, the frame takes on the page's own
      // address, so the frame element is asked, not the address.)
      const blank = () => {
        if (/^about:/i.test(location.href)) return true;
        if (ctx.isTop) return false;
        try {
          return !!window.frameElement && fsBlankFrame(window.frameElement);
        } catch (_) {
          return false;
        }
      };
      const startedAt = Date.now();
      const timers = new Map(); // box -> { timer, f }
      const seen = new Set(); // boxes that have had text in them during this visit: { f }
      const offers = new Map(); // draft key -> { f, chip }
      const dismissed = new Set(); // draft keys answered during this visit
      const hooks = new Map(); // editor frame element -> { win, fn }
      let lookWatch = null;
      let lookSoon = null;
      let placeSoon = 0;

      /* ---- the boxes ---- */
      // f = { kind, el }:  kind 'area' (textarea), 'line' (a one-line input), 'rich' (an editable region), 'frame'
      // (a blank frame whose body is an editor; el is the frame element).
      const frameDoc = (frame) => {
        try {
          const doc = frame.contentDocument;
          return doc && fsBlankFrame(frame) ? doc : null;
        } catch (_) {
          return null;
        }
      };
      const frameBody = (frame) => {
        const doc = frameDoc(frame);
        const b = doc && doc.body;
        return b && (b.isContentEditable || doc.designMode === 'on') ? b : null;
      };
      const isLine = (el) => el.tagName === 'INPUT' && FS_TYPES.test(el.type || 'text');
      // The box an element belongs to, in this window's document, or null.
      function boxOf(node) {
        let el = node && node.nodeType === 1 ? node : node && node.parentElement;
        if (!el || el.ownerDocument !== document) return null;
        if (el.tagName === 'TEXTAREA') return { kind: 'area', el };
        if (el.tagName === 'INPUT') return isLine(el) ? { kind: 'line', el } : null;
        if (!el.isContentEditable) return null;
        while (el.parentElement && el.parentElement.isContentEditable) el = el.parentElement;
        return { kind: 'rich', el };
      }
      const SEL = { area: 'textarea', line: 'input', rich: '[contenteditable]:not([contenteditable="false"])', frame: 'iframe' };
      // Every box of one kind on the page, in page order.
      function allOf(kind) {
        let list = Array.from(document.querySelectorAll(SEL[kind]));
        if (kind === 'line') list = list.filter(isLine);
        if (kind === 'rich') list = list.filter((el) => el.isContentEditable && !(el.parentElement && el.parentElement.isContentEditable));
        if (kind === 'frame') list = list.filter((el) => !!frameBody(el));
        return list;
      }
      function boxes() {
        const out = [];
        for (const kind of ['area', 'line', 'rich', 'frame']) for (const el of allOf(kind)) out.push({ kind, el });
        return out;
      }

      // The words a page shows for a box: its label, aria-label, placeholder or title.
      function labelOf(el) {
        const parts = [];
        try {
          for (const l of Array.from(el.labels || [])) parts.push(l.textContent);
        } catch (_) {}
        const by = el.getAttribute('aria-labelledby');
        if (by) for (const id of by.split(/\s+/)) {
          const x = id && document.getElementById(id);
          if (x) parts.push(x.textContent);
        }
        for (const a of ['aria-label', 'placeholder', 'title']) if (el.getAttribute(a)) parts.push(el.getAttribute(a));
        return fsShort(fsSquash(parts.join(' ')), 80);
      }
      // What the box is called in the menu's list.
      function nameOf(f) {
        const el = f.el;
        const named = labelOf(el) || el.getAttribute('name') || el.getAttribute('id');
        if (named) return fsShort(fsSquash(named), 60);
        return f.kind === 'area' ? 'Text box' : f.kind === 'line' ? 'One-line box' : 'Editor';
      }
      // A name for the box that stays the same from one visit to the next: id, else name, else label, else place.
      function printOf(f) {
        const el = f.el;
        const id = el.getAttribute('id');
        if (id && !looksGenerated(id)) return f.kind + '#' + id;
        const name = el.getAttribute('name');
        if (name) return f.kind + '[name=' + name + ']';
        const label = labelOf(el);
        if (label) return f.kind + '[label=' + label + ']';
        return f.kind + ':' + allOf(f.kind).indexOf(el);
      }

      // Never saved: passwords; boxes whose name, id, autocomplete or label speaks of a card, a security or
      // one-time code, a PIN, a social security number or a passport; and a box that asks the browser not to fill it
      // in (autocomplete="off") inside a form that also has a password box.
      function secret(f) {
        const el = f.el;
        if (f.kind === 'line' && el.type === 'password') return true;
        const auto = (el.getAttribute('autocomplete') || '').toLowerCase();
        if (/(^|\s)cc-/.test(auto)) return true;
        const words = [el.getAttribute('name'), el.getAttribute('id'), auto, labelOf(el)]
          .map((s) => String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2'))
          .join(' ')
          .toLowerCase();
        if (FS_SECRET.test(words) || FS_SECRET_WORD.test(words)) return true;
        if (auto === 'off') {
          const form = el.form || el.closest('form');
          if (form && form.querySelector('input[type="password"]')) return true;
        }
        return false;
      }

      const textOf = (f) => {
        if (f.kind === 'frame') {
          const b = frameBody(f.el);
          return b ? b.innerText : '';
        }
        return f.kind === 'rich' ? f.el.innerText : f.el.value;
      };
      const keyOf = (f) => fsPageKey(ctx) + '\n' + printOf(f);

      /* ---- saving ---- */
      function changed() {
        if (ctx.isTop && ctx.sectionOpen()) ctx.refreshMenu();
      }
      function drop(key) {
        let had = false;
        ctx.data.update((d) => {
          fsPrune(d);
          had = !!d.drafts[key];
          delete d.drafts[key];
        }, fsEmpty());
        if (had) changed();
      }
      function save(f) {
        if (!f.el.isConnected || secret(f)) return;
        const key = keyOf(f);
        if (offers.has(key)) return; // the earlier draft is kept while it is being offered back
        const raw = textOf(f);
        const text = raw.trim();
        if (!text) {
          // Emptied by you, or by the page after you sent it: the draft has done its job.
          if (seen.has(f.el) && Date.now() - startedAt > 2000) drop(key);
          return;
        }
        seen.add(f.el);
        if (text.length < FS_MIN || raw.length > FS_LONG) return;
        ctx.data.update((d) => {
          fsPrune(d);
          d.drafts[key] = { page: fsPageKey(ctx), name: nameOf(f), text: raw, at: Date.now() };
          fsPrune(d);
        }, fsEmpty());
        changed();
      }
      function later(f) {
        const was = timers.get(f.el);
        if (was) clearTimeout(was.timer);
        timers.set(f.el, {
          f,
          timer: setTimeout(() => {
            timers.delete(f.el);
            save(f);
          }, FS_WAIT),
        });
      }
      // Leaving the page or switching tabs: save what is waiting, and forget drafts of boxes the page has emptied.
      function flush() {
        for (const [el, w] of Array.from(timers)) {
          clearTimeout(w.timer);
          timers.delete(el);
          save(w.f);
        }
        if (Date.now() - startedAt < 2000) return;
        for (const el of Array.from(seen)) {
          if (!el.isConnected) continue;
          const f = boxOf(el) || (el.tagName === 'IFRAME' ? { kind: 'frame', el } : null);
          if (f && !textOf(f).trim()) {
            seen.delete(el);
            drop(keyOf(f));
          }
        }
      }
      function typed(f) {
        if (!f || secret(f)) return;
        later(f);
      }

      /* ---- editor frames ---- */
      // A blank frame of this site whose body is an editor (Canvas's, for one) is listened in on from here. The page
      // may rewrite the frame, which takes every listener away, so this is safe to call again and again.
      function hookFrame(frame) {
        const doc = frameDoc(frame);
        if (!doc || !doc.defaultView) return;
        const win = doc.defaultView;
        const was = hooks.get(frame);
        const fn = was ? was.fn : (e) => {
          if (!e.isTrusted) return;
          if (frameBody(frame)) typed({ kind: 'frame', el: frame });
        };
        if (was) was.win.removeEventListener('input', fn, true);
        win.addEventListener('input', fn, true);
        hooks.set(frame, { win, fn });
      }
      function hookFrames() {
        for (const frame of Array.from(document.querySelectorAll('iframe'))) if (frameDoc(frame)) hookFrame(frame);
      }

      /* ---- the chip that offers a draft back ---- */
      function place(o) {
        const r = o.f.el.getBoundingClientRect();
        const off = !o.f.el.isConnected || (r.width === 0 && r.height === 0) || r.bottom < 0 || r.top > innerHeight;
        o.chip.hidden = off;
        if (off) return;
        const size = kitZoomSize(o.chip); // its size on screen, at Kit zoom's size
        const w = size.w || 300;
        const ch = size.h || 32;
        // Inside the box's lower right corner when the box is big enough (it is empty, so nothing is covered),
        // else just below it (or above it, at the bottom of the window).
        const inside = r.width >= w + 28 && r.height >= ch + 16;
        const left = inside ? r.right - w - 18 : r.left;
        const top = inside ? r.bottom - ch - 8 : r.bottom + ch + 12 < innerHeight ? r.bottom + 6 : r.top - ch - 6;
        kitZoomPlace(o.chip, Math.max(8, Math.min(innerWidth - w - 8, left)), Math.max(8, Math.min(innerHeight - ch - 8, top)));
      }
      function placeAll() {
        placeSoon = 0;
        for (const o of offers.values()) place(o);
      }
      function unoffer(key) {
        const o = offers.get(key);
        if (o) o.chip.remove();
        offers.delete(key);
      }
      function offer(key, f, d) {
        let o = offers.get(key);
        if (o && o.f.el !== f.el) {
          unoffer(key);
          o = null;
        }
        if (!o) {
          o = { f, chip: null };
          o.chip = h(
            'div',
            { class: 'fs-chip card', role: 'group', 'aria-label': 'Saved draft', 'data-kind': f.kind, 'data-kz': '' },
            h('span', { class: 'fs-say' }),
            h('button', { class: 'b acc fs-restore', type: 'button', text: 'Restore', title: 'Put the saved text back into this box', onclick: () => restore(key) }),
            h('button', { class: 'b fs-dismiss', type: 'button', text: 'Dismiss', title: 'Leave this box as it is', onclick: () => dismiss(key) })
          );
          ctx.ui.layer().append(o.chip);
          offers.set(key, o);
        }
        o.chip.firstChild.textContent = 'Restore your draft (' + fsSize(d) + ')';
        place(o);
      }
      // Looks for boxes that have a saved draft and are empty now (or hold only the start of it), and offers it.
      function look() {
        lookSoon = null;
        if (blank()) return;
        hookFrames();
        const drafts = fsDrafts(ctx);
        const page = fsPageKey(ctx);
        const wanted = new Set();
        if (Object.values(drafts).some((d) => d.page === page)) {
          for (const f of boxes()) {
            if (secret(f)) continue;
            const key = keyOf(f);
            const d = drafts[key];
            if (!d || dismissed.has(key) || wanted.has(key)) continue;
            const now = textOf(f).trim();
            const was = d.text.trim();
            if (now === was || (now && !(now.length < was.length && was.startsWith(now)))) continue;
            wanted.add(key);
            offer(key, f, d);
          }
        }
        for (const key of Array.from(offers.keys())) if (!wanted.has(key)) unoffer(key);
      }
      function lookLater() {
        if (!lookSoon) lookSoon = ctx.after(400, look);
      }
      // Boxes and editors that the page builds after it has loaded: look again when the page changes, for a while.
      function watchLate() {
        if (lookWatch || !document.body || Date.now() - startedAt > FS_LATE) return;
        if (!Object.values(fsDrafts(ctx)).some((d) => d.page === fsPageKey(ctx))) return;
        lookWatch = ctx.observe(document.body, { childList: true, subtree: true }, () => {
          if (Date.now() - startedAt > FS_LATE) {
            lookWatch.disconnect();
            return;
          }
          lookLater();
        });
      }

      // Puts the text back the way the site expects: through the box's own setter, then "input" and "change", so
      // that the site notices it as if it had been typed.
      function fill(f, text) {
        let target = f.el;
        if (f.kind === 'area' || f.kind === 'line') {
          const proto = f.kind === 'area' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(f.el, text);
        } else {
          target = f.kind === 'frame' ? frameBody(f.el) : f.el;
          if (!target) return false;
          const doc = target.ownerDocument;
          const block = f.kind === 'frame' ? 'p' : 'div';
          target.replaceChildren(
            ...text.split(/\n{2,}/).map((para) => {
              const b = doc.createElement(block);
              para.split('\n').forEach((line, i) => {
                if (i) b.append(doc.createElement('br'));
                if (line) b.append(doc.createTextNode(line));
              });
              if (!b.firstChild) b.append(doc.createElement('br'));
              return b;
            })
          );
        }
        target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
      function restore(key) {
        const o = offers.get(key);
        const d = fsDrafts(ctx)[key];
        dismissed.add(key);
        unoffer(key);
        if (!o || !d) return ctx.toast('That draft is no longer saved');
        if (!o.f.el.isConnected || !fill(o.f, d.text)) return ctx.toast('The box for that draft is no longer on the page');
        seen.add(o.f.el);
      }
      function dismiss(key) {
        dismissed.add(key);
        unoffer(key);
      }

      /* ---- the list in Kit's menu ---- */
      function panel() {
        const drafts = fsDrafts(ctx);
        const all = Object.values(drafts);
        const page = fsPageKey(ctx);
        const here = all.filter((d) => d.page === page).sort((a, b) => b.at - a.at);
        const wrap = h('div', { class: 'fs-panel' });
        wrap.append(h('div', { class: 'mute fs-count', text: all.length === 1 ? '1 saved draft in all' : all.length.toLocaleString('en-US') + ' saved drafts in all' }));
        if (!here.length) {
          wrap.append(h('div', { class: 'note', text: 'No saved drafts for this page.' }));
          return wrap;
        }
        wrap.append(
          h(
            'div',
            { class: 'fs-list' },
            here.map((d) =>
              h(
                'div',
                { class: 'fs-item' },
                h('div', { class: 'fs-name', text: (d.name || 'Text box') + ' · ' + fsSize(d) }),
                h('div', { class: 'fs-peek', text: fsShort(fsSquash(d.text), 90) })
              )
            )
          )
        );
        return wrap;
      }

      /* ---- start ---- */
      ctx.ui.css(FS_CSS);
      if (ctx.isTop) {
        // Drafts older than 14 days are cleared away once per page.
        const d = ctx.data.get(fsEmpty()) || {};
        const n = d.drafts && typeof d.drafts === 'object' ? Object.keys(d.drafts).length : 0;
        if (n && Object.keys(fsDrafts(ctx)).length !== n) ctx.data.update(fsPrune, fsEmpty());
      }
      ctx.on(window, 'input', (e) => {
        if (blank() || ctx.fromUi(e)) return;
        typed(boxOf(e.composedPath ? e.composedPath()[0] : e.target));
      }, true);
      // Sending a form deletes the drafts of its boxes.
      ctx.on(window, 'submit', (e) => {
        if (blank()) return;
        const form = e.target;
        if (!form || form.tagName !== 'FORM') return;
        const keys = [];
        for (const el of Array.from(form.querySelectorAll('textarea, input, [contenteditable]'))) {
          const f = boxOf(el);
          if (!f || f.el !== el) continue;
          const w = timers.get(el);
          if (w) {
            clearTimeout(w.timer);
            timers.delete(el);
          }
          seen.delete(el);
          keys.push(keyOf(f));
        }
        if (!keys.length) return;
        let gone = 0;
        ctx.data.update((d) => {
          fsPrune(d);
          for (const k of keys) {
            if (!d.drafts[k]) continue;
            delete d.drafts[k];
            gone++;
          }
        }, fsEmpty());
        if (gone) changed();
      }, true);
      ctx.on(window, 'pagehide', () => flush());
      ctx.on(window, 'visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush();
      }, true);
      // The cursor went into a frame: if it is an editor, listen in on it.
      ctx.on(window, 'blur', () => {
        const a = document.activeElement;
        if (!blank() && a && a.tagName === 'IFRAME' && frameDoc(a)) hookFrame(a);
      });
      ctx.on(window, 'scroll', () => {
        if (offers.size && !placeSoon) placeSoon = requestAnimationFrame(placeAll);
      }, true);
      ctx.on(window, 'resize', () => {
        if (offers.size && !placeSoon) placeSoon = requestAnimationFrame(placeAll);
      });
      ctx.on(window, 'load', () => {
        look();
        watchLate();
      });
      ctx.whenLoaded(() => {
        look();
        watchLate();
      });
      ctx.onData(() => {
        look();
        changed();
      });
      ctx.cleanup(() => {
        for (const w of timers.values()) clearTimeout(w.timer);
        timers.clear();
        for (const { win, fn } of hooks.values()) {
          try {
            win.removeEventListener('input', fn, true);
          } catch (_) {}
        }
        hooks.clear();
        if (placeSoon) cancelAnimationFrame(placeSoon);
        offers.clear(); // the chips go with Kit's layer for this tool
      });

      return {
        panel,
        changed() {
          look();
          changed();
        },
      };
    }

    Kit.tool({
      id: 'form-saver',
      name: 'Form saver',
      blurb: 'Keeps a copy of what you type into text boxes and editors, and offers it back if the page is closed or reloaded.',
      help: 'Form saver quietly keeps a copy of what you type into text boxes, comment fields and editors (also the one Canvas uses), a moment after you stop typing. When you come back to the page and the box is empty, a small "Restore your draft" chip appears next to it: press Restore to put the text back, or Dismiss to leave the box as it is; nothing is ever filled in on its own, and while the chip is showing your earlier draft is kept. A draft is deleted when you send the form or empty the box, and drafts go away by themselves after 14 days. Passwords, card numbers, security and one-time codes, PINs, ID numbers and anything shorter than 20 characters are never saved, and drafts stay in Tampermonkey on this computer; they are never sent anywhere, Claude included. The tool\'s part of the menu lists the drafts for the page you are on and has buttons to clear them.',
      frames: true,
      actions: [
        { id: 'clear-page', label: 'Clear the saved drafts for this page', text: () => 'Clear this page', run: (ctx) => fsClear(ctx, fsPageKey(ctx)) },
        { id: 'clear-all', label: 'Clear all saved drafts', text: () => 'Clear all drafts', run: (ctx) => fsClear(ctx, null) },
      ],
      panel: () => (fsLive ? fsLive.panel() : null),
      start(ctx) {
        const live = fsRun(ctx);
        if (ctx.isTop) fsLive = live;
        return () => {
          if (fsLive === live) fsLive = null;
        };
      },
    });
