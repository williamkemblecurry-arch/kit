    /* Command palette: one box to run any Kit command by typing a few letters of it.
       The list is not written here. Each time the box opens it asks the core for every command Kit can carry out
       right now (kitCommands in CORE 4): the buttons and shortcuts of every tool running on this page (the owner's
       own tools too), a site switch and an "open in the menu" for every tool, and Kit's own commands. So a new tool
       shows up here by itself. Each command runs through the very function the menu or the key would use.
       What is typed in the box is Kit's own: the core keeps every bit of it from the site. */
    const PAL_ROWS = 60; // lines shown at most; typing narrows the rest down
    const PAL_RECENT = 8; // commands remembered as "used last"

    // Words of a label or of what was typed, in lower case ("Kit's windows" gives kit, s, windows).
    const palWords = (s) => String(s).toLowerCase().split(/[^a-z0-9À-￿]+/).filter(Boolean);
    // Are the letters of `w` found in `s`, in this order (not necessarily side by side)?
    function palInOrder(w, s) {
      let i = 0;
      for (const ch of s) if (ch === w[i]) i++;
      return i === w.length;
    }
    // Forgiving matching: every typed word must fit the label somewhere, in any order. A word that starts one of
    // the label's words fits best, then one found inside the label, then first letters ("cm" fits Citation maker).
    // Gives 0 when the label does not fit.
    function palScore(label, query) {
      const typed = palWords(query);
      if (!typed.length) return 1;
      const words = palWords(label);
      const text = words.join(' ');
      const initials = words.map((w) => w[0]).join('');
      let score = 0;
      for (const w of typed) {
        if (words.some((x) => x.startsWith(w))) score += 3;
        else if (text.includes(w)) score += 2;
        else if (w.length >= 2 && palInOrder(w, initials)) score += 1;
        else return 0;
      }
      return score;
    }

    let palOpen = null; // opens the palette while the tool runs (for its button in the menu)

    Kit.tool({
      id: 'palette',
      name: 'Command palette',
      blurb: 'One box to run any Kit command by typing a few letters of it.',
      help: 'Press its shortcut and type a few letters of what you want: words can come in any order, and first letters work too (typing "cm" finds Citation maker). Use the up and down arrows to choose and Enter to run, or click a line; Esc closes the box. It lists the buttons and shortcuts of every tool running on the page (your own tools included), a switch to turn each tool on or off for this site, a way to open each tool in the menu, and Kit\'s own commands, so new tools appear by themselves. The commands you used last come first. When nothing matches, the last line puts what you typed into the Claude chat\'s box, without sending it.',
      keys: [{ id: 'open', label: 'Open or close the command palette', combo: { code: 'KeyP', alt: true, shift: true } }],
      actions: [{ id: 'open', label: 'Open the command palette', run: () => palOpen && palOpen() }],
      start(ctx) {
        if (!ctx.isTop) return;
        const { h } = ctx.ui;
        ctx.ui.css(`
          .palette-box{position:fixed;left:50%;top:14vh;transform:translateX(-50%);width:min(560px,calc(100vw - 32px));display:flex;flex-direction:column;gap:8px;padding:10px}
          .palette-box[hidden]{display:none}
          .palette-in{font-size:15px;padding:10px 12px}
          .palette-list{display:flex;flex-direction:column;gap:2px;max-height:min(52vh,440px);overflow-y:auto;overscroll-behavior:contain}
          .palette-row{display:flex;align-items:center;gap:10px;width:100%;padding:7px 10px;border-radius:8px;text-align:left;color:var(--fg);cursor:pointer}
          .palette-row:hover{background:var(--raise)}
          .palette-row.sel{background:var(--raise2);box-shadow:inset 3px 0 0 var(--acc)}
          .palette-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
          .palette-row .tag{flex:none}
          .palette-row kbd{flex:none}
          .palette-ask .palette-label{color:var(--acc)}
          .palette-foot{display:flex;gap:12px;font-size:11.5px;color:var(--mute);padding:0 4px}
        `);

        const st = { open: false, all: [], shown: [], sel: 0, escOff: null, before: null, asked: '' };
        const input = h('input', { class: 'in palette-in', type: 'text', placeholder: 'Type a command', spellcheck: false, autocomplete: 'off', 'aria-label': 'Type a command' });
        const list = h('div', { class: 'palette-list', role: 'listbox' });
        const box = h(
          'div',
          { class: 'palette-box card', hidden: true },
          input,
          list,
          h('div', { class: 'palette-foot' }, h('span', { text: '↑ ↓ to choose' }), h('span', { text: 'Enter to run' }), h('span', { text: 'Esc to close' }))
        );
        ctx.ui.layer().append(box);
        // Its "–" button sits at the end of the line of hints; minimized, it waits as a widget in the top-left corner.
        const mini = ctx.ui.minimize(box, { bar: box.lastElementChild });

        // The commands used last, newest first (only their names are kept, never what was typed).
        const recent = () => {
          const d = ctx.data.get({});
          return d && Array.isArray(d.recent) ? d.recent.filter((x) => typeof x === 'string') : [];
        };
        const remember = (id) =>
          ctx.data.update((d) => {
            const out = d && typeof d === 'object' ? d : {};
            out.recent = [id].concat((Array.isArray(out.recent) ? out.recent : []).filter((x) => x !== id)).slice(0, PAL_RECENT);
            return out;
          }, {});

        // What the box lists for what is typed: matches, the ones used last first; else the "Ask Claude" line.
        function filter() {
          const q = input.value.trim();
          const used = recent();
          const rank = (c) => {
            const i = used.indexOf(c.id);
            return i < 0 ? PAL_RECENT : i;
          };
          const hits = st.all
            .map((c, i) => ({ c, i, s: palScore(c.label, q) }))
            .filter((x) => x.s > 0)
            .sort((a, b) => rank(a.c) - rank(b.c) || b.s - a.s || a.i - b.i)
            .map((x) => Object.assign({ recent: rank(x.c) < PAL_RECENT }, x.c));
          st.shown = hits;
          if (!hits.length && q && st.all.some((c) => c.id === 'core:chat')) st.shown = [{ id: '', label: 'Ask Claude: ' + q, ask: q }];
          st.sel = 0;
          draw();
        }
        function draw() {
          const rows = st.shown.slice(0, PAL_ROWS).map((c, i) =>
            h(
              'button',
              { class: 'palette-row' + (i === st.sel ? ' sel' : '') + (c.ask ? ' palette-ask' : ''), type: 'button', role: 'option', 'aria-selected': String(i === st.sel), title: c.label, onclick: () => run(c, null) },
              h('span', { class: 'palette-label', text: c.label }),
              c.recent ? h('span', { class: 'tag', text: 'Recent' }) : null,
              c.hint ? h('kbd', { text: c.hint }) : null
            )
          );
          if (!st.shown.length) rows.push(h('div', { class: 'note', style: 'padding:6px 10px', text: input.value.trim() ? 'Nothing matches.' : 'No commands here.' }));
          else if (st.shown.length > PAL_ROWS) rows.push(h('div', { class: 'note', style: 'padding:6px 10px', text: 'And ' + (st.shown.length - PAL_ROWS) + ' more. Keep typing to narrow the list.' }));
          list.replaceChildren(...rows);
          const on = list.children[st.sel];
          if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
        }
        function move(by) {
          const n = Math.min(st.shown.length, PAL_ROWS);
          if (!n) return;
          st.sel = (st.sel + by + n) % n;
          draw();
        }

        function open() {
          if (st.open) {
            mini.restore(); // opened again while minimized: it comes back
            return input.focus();
          }
          st.open = true;
          const a = document.activeElement;
          st.before = a && a !== document.body && a.tagName !== 'KIT-UI' ? a : null; // the page's own box, to go back to on Esc
          st.all = kitCommands(ctx.id);
          input.value = '';
          box.hidden = false;
          filter();
          st.escOff = ctx.onEsc(() => close(true));
          input.focus();
        }
        // back: put the cursor back where it was on the page (Esc or the shortcut; not after running a command).
        function close(back, e) {
          if (!st.open) return;
          st.open = false;
          box.hidden = true;
          input.value = '';
          list.replaceChildren();
          st.all = [];
          st.shown = [];
          if (st.escOff) st.escOff();
          st.escOff = null;
          const was = back ? st.before : null;
          st.before = null;
          if (was) ctx.afterKey(e, () => was.isConnected && was.focus({ preventScroll: true }));
        }
        // Runs a command on a real click or a real Enter. After Enter it waits for the key to come up, so that a
        // command which puts the cursor somewhere on the page does not hand the page half a key press.
        function run(c, e) {
          if (!c) return;
          close(false);
          if (c.id) remember(c.id);
          ctx.afterKey(e, () => {
            try {
              if (c.ask !== undefined) {
                if (!kitChatDraft(c.ask)) ctx.toast('The Claude chat is switched off on this site.');
              } else c.run();
            } catch (err) {
              console.error('[Kit] palette: a command failed:', err);
              ctx.toast('That command did not work here.');
            }
          });
        }

        input._input = () => filter();
        input._enter = (e) => run(st.shown[st.sel], e);
        input._esc = (e) => close(true, e);
        input._key = (e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return false;
          if (e.key === 'ArrowDown') move(1);
          else if (e.key === 'ArrowUp') move(-1);
          else return false;
          return true; // the cursor stays where it is in the box
        };

        // A click on the page itself closes the box (the click still goes to the page as usual).
        ctx.on(window, 'pointerdown', (e) => st.open && !mini.is() && !ctx.fromUi(e) && close(false), true);

        ctx.onKey('open', (e) => (st.open ? close(true, e) : open()));
        palOpen = () => {
          ctx.closeMenu();
          open();
        };
        return () => {
          palOpen = null;
          if (st.escOff) st.escOff();
          box.remove();
        };
      },
    });
