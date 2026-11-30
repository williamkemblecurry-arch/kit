    // Video keys: single keys that work whatever video is on the page. Faster, slower, back to normal, your
    // preferred speed, skip forward and back, and picture-in-picture. A small badge on the video shows what
    // happened. The keys only exist while there is a video: on any other page they are left to the site.
    //
    // The video may sit inside an embedded frame (lecture players usually do), so this tool runs in every frame,
    // and reaches a video in another frame through the video bridge (see _video.js, just above the tools).

    const KEYS_CSS = [
      // The badge is shown in the browser's "top layer" (as a popover), so it is also seen over a full-screen video.
      '.layer>.video-keys-badge{position:fixed;inset:auto;left:0;top:0;margin:0;border:0;padding:5px 10px;width:auto;height:auto;overflow:visible;border-radius:8px;background:rgba(12,14,16,.84);color:#fff;font:700 15px/1.25 var(--mono);letter-spacing:.02em;white-space:nowrap;pointer-events:none;box-shadow:0 2px 10px rgba(0,0,0,.45),0 0 0 1px rgba(255,255,255,.14)}',
      '.video-keys-kept{display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.video-keys-kept .line{min-height:24px}',
      '.video-keys-site{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    ].join('\n');

    const sameSpeed = (a, b) => Math.abs(a - b) < 0.005;
    // The speeds remembered so far, as { site: speed }. Anything that is not a sensible speed is left out.
    function keptSpeeds(ctx) {
      const d = ctx.data.get(null);
      const out = {};
      const sites = d && typeof d === 'object' && d.sites && typeof d.sites === 'object' ? d.sites : {};
      for (const site of Object.keys(sites)) {
        const r = sites[site];
        if (typeof r === 'number' && r >= videoBridgeSlowest && r <= videoBridgeFastest) out[site] = r;
      }
      return out;
    }

    // A key is taken only while there is a video for it (and, inside a frame, only if the tool is on for the
    // site in the address bar). Otherwise it goes to the site untouched.
    const whenVideo = () => videoBridgeTopRuns(DEF) && videoBridgePresent();

    const DEF = {
      id: 'video-keys',
      name: 'Video keys',
      blurb: 'Single keys to speed up, slow down and skip through any video.',
      help: 'While a video is on the page, its single keys change the speed, skip forward and back, and pop the video out into a small floating window (picture-in-picture). A small badge on the video shows the new speed or the skip. The keys do nothing while you are typing, and on a page with no video they are left to the site. One key switches to your preferred speed and back to the speed you had before; the preferred speed and the length of a skip are options. With "Remember speed per site" on, the speed you chose last on a site is used for the next video there, even when the site sets it back; speeds remembered so far are listed in the menu. It also works for a video inside an embedded player; if picture-in-picture does not start there, click the video once and press the key again.',
      frames: true,
      keys: [
        { id: 'faster', label: 'Play faster', combo: { code: 'KeyD' }, when: whenVideo, repeat: true },
        { id: 'slower', label: 'Play slower', combo: { code: 'KeyS' }, when: whenVideo, repeat: true },
        { id: 'reset', label: 'Back to normal speed', combo: { code: 'KeyR' }, when: whenVideo },
        { id: 'prefer', label: 'Switch to the preferred speed and back', combo: { code: 'KeyG' }, when: whenVideo },
        { id: 'forward', label: 'Skip forward', combo: { code: 'KeyX' }, when: whenVideo, repeat: true },
        { id: 'back', label: 'Skip back', combo: { code: 'KeyZ' }, when: whenVideo, repeat: true },
        { id: 'pip', label: 'Picture-in-picture', combo: { code: 'KeyP' }, when: whenVideo },
      ],
      options: [
        { id: 'preferred', label: 'Preferred speed', type: 'number', default: 1.8, min: 0.1, max: 4, step: 0.1 },
        { id: 'skip', label: 'Seconds per skip', type: 'number', default: 10, min: 1, max: 600, step: 1 },
        { id: 'remember', label: 'Remember speed per site', type: 'toggle', default: true },
      ],
      // In the menu: the speeds remembered so far, each with a button to forget it.
      panel(ctx) {
        if (!ctx.opt('remember')) return null;
        const h = ctx.ui.h;
        const kept = keptSpeeds(ctx);
        const sites = Object.keys(kept).sort();
        if (!sites.length) return h('div', { class: 'note', text: 'No speed is remembered yet. Change the speed of a video and it is kept for that site.' });
        ctx.ui.css(KEYS_CSS);
        return h(
          'div',
          { class: 'video-keys-kept' },
          h('div', { class: 'note', text: 'Remembered speeds' }),
          sites.map((site) =>
            h(
              'div',
              { class: 'line' },
              h('span', { class: 'grow video-keys-site', text: site, title: site }),
              h('span', { class: 'mono', text: kept[site].toFixed(2) + '×' }),
              h(
                'button',
                {
                  class: 'ib',
                  type: 'button',
                  title: 'Forget the speed for ' + site,
                  onclick: () => {
                    ctx.data.update((d) => {
                      if (d && d.sites) delete d.sites[site];
                    }, { v: 1, sites: {} });
                    ctx.refreshMenu();
                  },
                },
                ctx.ui.icon(ctx.ui.I.trash, 14)
              )
            )
          )
        );
      },
      start(ctx) {
        ctx.cleanup(videoBridgeUse());
        // "Per site" means the site in the address bar, also for a video inside a frame from somewhere else.
        const site = topHost() || ctx.host;

        /* ---- the remembered speed ---- */
        const remembered = () => {
          if (!ctx.opt('remember')) return null;
          const kept = keptSpeeds(ctx);
          return Object.prototype.hasOwnProperty.call(kept, site) ? kept[site] : null;
        };
        // Saved only by the window in which you really pressed the key, never because a message asked for it.
        function remember(speed) {
          if (!ctx.opt('remember') || typeof speed !== 'number' || !(speed >= videoBridgeSlowest && speed <= videoBridgeFastest)) return;
          try {
            ctx.data.update((d) => {
              if (!d.sites || typeof d.sites !== 'object') d.sites = {};
              d.sites[site] = videoBridgeSpeed(speed);
            }, { v: 1, sites: {} });
          } catch (_) {}
          if (ctx.isTop) ctx.refreshMenu();
        }

        // What Kit knows about each video in this window:
        //   want       the speed it should play at (the remembered one, or the one you chose last with a key)
        //   corrected  the site changed the speed once and Kit has put it back
        //   yielded    the speed was changed again after that: it was you, using the site's own controls, so Kit lets it be
        const kept = new WeakMap();
        const fresh = () => ({ want: remembered(), corrected: false, yielded: false, yieldedAt: 0, mediaAt: 0, burst: 0, burstAt: 0 });
        function putBack(v, st) {
          const now = Date.now();
          if (now - st.burstAt > 2000) {
            st.burstAt = now;
            st.burst = 0;
          }
          if (++st.burst > 6) {
            // The site insists, over and over. Kit never fights: it stops until the next video.
            st.yielded = true;
            st.yieldedAt = 0;
            return;
          }
          try {
            v.playbackRate = st.want;
          } catch (_) {}
        }
        // A video has loaded, started to play, or had its speed changed.
        function keep(e) {
          const v = e.target;
          if (!v || v.localName !== 'video' || !ctx.opt('remember') || !videoBridgeTopRuns(DEF)) return;
          let st = kept.get(v);
          if (!st || e.type === 'loadedmetadata') {
            st = fresh(); // a new video, or a new film in the same player: start from what is remembered
            kept.set(v, st);
          }
          if (st.want === null || !videoBridgeCounts(v)) return;
          const now = Date.now();
          if (e.type !== 'ratechange') {
            st.mediaAt = now;
            // A change of speed a moment before a video starts is the site setting it back, not you.
            if (st.yielded && now - st.yieldedAt < 400) st.yielded = false;
            if (!st.yielded && !sameSpeed(v.playbackRate, st.want)) putBack(v, st);
            return;
          }
          if (st.yielded || sameSpeed(v.playbackRate, st.want)) return;
          if (now - st.mediaAt < 400) return putBack(v, st); // the site setting it back as the video starts
          if (!st.corrected) {
            st.corrected = true; // one correction...
            return putBack(v, st);
          }
          st.yielded = true; // ...and after that the speed you picked on the site stands
          st.yieldedAt = now;
        }
        // (caught at the window, on their way down to the video: these do not travel up the page as a click does)
        for (const type of ['loadedmetadata', 'play', 'ratechange']) ctx.on(window, type, keep, true);

        /* ---- the badge on the video ---- */
        let badge = null;
        let badgeTimer = 0;
        function hideBadge() {
          if (!badge) return;
          try {
            if (badge.matches(':popover-open')) badge.hidePopover();
          } catch (_) {}
          badge.hidden = true;
        }
        function showBadge(v, text) {
          if (!badge) {
            ctx.ui.css(KEYS_CSS);
            badge = ctx.ui.h('div', { class: 'video-keys-badge', role: 'status' });
            ctx.ui.layer().append(badge);
          }
          hideBadge();
          badge.textContent = text;
          badge.hidden = false;
          try {
            // shown anew each time, so that it lies over whatever went full screen in the meantime
            badge.popover = 'manual';
            badge.showPopover();
          } catch (_) {
            badge.removeAttribute('popover'); // an older browser: an ordinary floating piece will do
          }
          const r = v.getBoundingClientRect();
          badge.style.left = Math.round(videoBridgeClamp(r.left + 12, 8, Math.max(8, window.innerWidth - badge.offsetWidth - 8))) + 'px';
          badge.style.top = Math.round(videoBridgeClamp(r.top + 12, 8, Math.max(8, window.innerHeight - badge.offsetHeight - 8))) + 'px';
          clearTimeout(badgeTimer);
          badgeTimer = setTimeout(hideBadge, 1200);
        }
        ctx.cleanup(() => clearTimeout(badgeTimer));

        // Every command carried out on a video of this window, whichever window the key was pressed in.
        ctx.cleanup(
          videoBridgeWatch((name, v, answer, amount) => {
            if (name === 'rate' || name === 'rateBy') {
              if (typeof answer !== 'number') return;
              const st = kept.get(v) || fresh();
              st.want = answer; // the speed chosen with a key is the one to keep on this video
              st.corrected = false;
              st.yielded = false;
              kept.set(v, st);
              showBadge(v, answer.toFixed(2) + '×');
            } else if (name === 'seekBy' && typeof answer === 'number') {
              showBadge(v, (amount < 0 ? '−' : '+') + Math.round(Math.abs(amount) * 10) / 10 + 's');
            }
          })
        );

        /* ---- the keys ---- */
        const speed = async (name, amount) => {
          const now = await videoBridgeCommand(name, amount);
          if (typeof now === 'number') remember(now);
        };
        const skip = () => {
          const s = Number(ctx.opt('skip'));
          return s > 0 && isFinite(s) ? videoBridgeClamp(s, 1, 600) : 10;
        };
        let before = null; // the speed you had before switching to the preferred one
        ctx.onKey('faster', () => speed('rateBy', 0.1));
        ctx.onKey('slower', () => speed('rateBy', -0.1));
        ctx.onKey('reset', () => speed('rate', 1));
        ctx.onKey('prefer', async () => {
          const now = await videoBridgeCommand('time');
          if (!now) return;
          const p = Number(ctx.opt('preferred'));
          const preferred = videoBridgeSpeed(p > 0 && isFinite(p) ? p : 1.8);
          if (sameSpeed(now.rate, preferred)) return speed('rate', before !== null && !sameSpeed(before, preferred) ? before : 1);
          before = now.rate;
          return speed('rate', preferred);
        });
        ctx.onKey('forward', () => void videoBridgeCommand('seekBy', skip()));
        ctx.onKey('back', () => void videoBridgeCommand('seekBy', -skip()));
        ctx.onKey('pip', async () => {
          const shown = await videoBridgeCommand('pip');
          if (shown === null) ctx.toast('Picture-in-picture did not start. Click the video once, then press the key again.');
        });
      },
    };
    Kit.tool(DEF);
