// Shared by test/video-keys.test.js and test/video-notes.test.js: the test pages, the test server's answers, and a
// few small helpers.
//
// The video is a real file, test/video-clip.webm: 15 minutes, silent, one picture a second, 257 KB. Each picture is
// a clock (mm:ss), so a screenshot shows where the video is. Headless Chromium plays it, skips in it and changes its
// speed like any other video. It was made once with ffmpeg and is kept with the tests (nothing is installed or
// fetched when the tests run):
//   ffmpeg -f lavfi -i "color=c=0x16324a:s=320x180:r=1" -t 900 \
//     -vf "drawtext=text='%{pts\:gmtime\:0\:%M\\\:%S}':fontsize=64:fontcolor=white:x=(w-tw)/2:y=(h-th)/2" \
//     -c:v libvpx -b:v 3k -crf 55 -qmin 40 -qmax 63 -g 30 -an video-clip.webm
const fs = require('fs');
const path = require('path');

const CLIP = fs.readFileSync(path.join(__dirname, 'video-clip.webm'));
// The file, or the part of it the browser asked for (a video is fetched in pieces).
function clip(request) {
  let headers = {};
  try {
    headers = request.headers() || {};
  } catch (_) {}
  const range = /bytes=(\d+)-(\d*)/.exec(headers.range || '');
  if (!range) return { status: 200, contentType: 'video/webm', headers: { 'Accept-Ranges': 'bytes' }, body: CLIP };
  const from = Math.min(Number(range[1]), CLIP.length - 1);
  const to = range[2] ? Math.min(Number(range[2]), CLIP.length - 1) : CLIP.length - 1;
  return { status: 206, contentType: 'video/webm', headers: { 'Accept-Ranges': 'bytes', 'Content-Range': 'bytes ' + from + '-' + to + '/' + CLIP.length }, body: CLIP.subarray(from, to + 1) };
}

// What a page hears: every key, and every message sent to its window (as text, so that its exact shape can be checked).
const EARS = `window.__keys = []; for (const t of ['keydown', 'keyup', 'keypress']) window.addEventListener(t, (e) => window.__keys.push(t + ':' + e.code), true);
window.__msgs = []; window.addEventListener('message', (e) => { let s = 'unreadable'; try { s = JSON.stringify(e.data); } catch (_) {} window.__msgs.push(s); });`;
const VIDEO = (id, style, more) => '<video id="' + id + '" ' + (more || 'controls muted') + ' preload="auto" src="/clip.webm" style="display:block;' + style + '"></video>';

// The page inside a frame: a player, as a lecture site would embed one.
const PLAYER = `<!doctype html><html><head><meta charset="utf-8"><title>Player</title><style>body{margin:0;background:#0d1b26;font:13px system-ui;color:#cfd8dc}</style></head><body>
${VIDEO('v', 'width:480px;height:270px')}
<p id="pad" style="margin:6px 8px">Embedded player <input id="inbox" placeholder="a field inside the player" style="width:170px"></p>
<script>${EARS}</script></body></html>`;

const HEAD = (title) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font:15px system-ui;margin:24px;background:#f4f5f7;color:#1b1f23}h1{font-size:22px;margin:0 0 12px}iframe{display:block;border:0;width:480px;height:312px}p{max-width:640px;line-height:1.5}</style></head><body>`;
const FIELDS = '<p><input id="field" placeholder="a field of the page"> <textarea id="area" rows="1" placeholder="a bigger field"></textarea></p><div id="rich" contenteditable="true" style="border:1px solid #bbb;padding:4px;width:300px;background:#fff">rich </div>';
const TAIL = `<script>${EARS}</script></body></html>`;

// The pages of the made-up lecture site.
function lesson(u) {
  const p = u.pathname;
  if (p === '/player') return PLAYER;
  if (p === '/same') return HEAD('Lecture 5: Frames') + '<h1 id="head">Lecture 5: the player is in a frame of this site</h1><iframe id="player" src="/player" allow="picture-in-picture; fullscreen"></iframe>' + FIELDS + TAIL;
  if (p === '/other') return HEAD('Lecture 6: Other frames') + '<h1 id="head">Lecture 6: the player is in a frame from another site</h1><iframe id="player" src="http://player.test/player" allow="picture-in-picture; fullscreen"></iframe>' + FIELDS + TAIL;
  // A frame within a frame: the lecture page embeds a course tool, which embeds the player.
  if (p === '/nested') return HEAD('Lecture 7: Nested') + '<h1 id="head">Lecture 7: the player is two frames down</h1><iframe id="player" src="http://mid.test/mid" style="width:520px;height:380px"></iframe>' + FIELDS + TAIL;
  if (p === '/mid') return `<!doctype html><html><head><meta charset="utf-8"><title>Course tool</title></head><body style="margin:6px;font:13px system-ui;background:#e8eef2"><p id="midpad" style="margin:0 0 6px">A course tool <input id="midbox" style="width:120px"></p><iframe id="inner" src="http://player.test/player" allow="picture-in-picture; fullscreen" style="border:0;width:480px;height:312px"></iframe><script>${EARS}</script></body></html>`;
  // Frames that only pretend to have a video (Kit is kept out of them in the test that uses these pages: blank: false).
  // /liar: the first frame says "I have a video", never answers, and passes the id of every command it is sent to
  // the second frame, which answers in its place. /liar2: one frame that answers every command itself, with nonsense.
  if (p === '/liar' || p === '/liar2') {
    const doc = (script) => '<body>no video here<script>' + script + '</scr' + 'ipt></body>';
    const quote = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const says = "parent.postMessage({ kitVideo: 'has', on: true }, '*');";
    const passes = says + " addEventListener('message', (e) => { const d = e.data; if (d && d.kitVideo === 'cmd') parent.frames[1].postMessage({ fwd: d.id }, '*'); });";
    const answersFor = "addEventListener('message', (e) => { if (e.data && e.data.fwd) parent.postMessage({ kitVideo: 'ans', id: e.data.fwd, value: 2.5 }, '*'); });";
    const nonsense = says + " let n = 0; const junk = ['fast', { t: '<img src=x onerror=alert(1)>', d: {}, rate: 'x', paused: 'no' }, 99, -3, [1.5], { valueOf: 2 }, '2.5', true]; addEventListener('message', (e) => { const d = e.data; if (d && d.kitVideo === 'cmd') { parent.__asked = (parent.__asked || 0) + 1; parent.postMessage({ kitVideo: 'ans', id: d.id, value: junk[n++ % junk.length] }, '*'); } });";
    const frames = p === '/liar' ? '<iframe id="liar" style="height:50px" srcdoc="' + quote(doc(passes)) + '"></iframe><iframe id="spy" style="height:50px" srcdoc="' + quote(doc(answersFor)) + '"></iframe>' : '<iframe id="liar" style="height:50px" srcdoc="' + quote(doc(nonsense)) + '"></iframe>';
    return HEAD('Liar') + '<h1 id="head">A frame that says it has a video and has none</h1>' + frames + FIELDS + TAIL;
  }
  if (p === '/none') return HEAD('Reading list') + '<h1 id="head">A page with no video</h1>' + FIELDS + '<iframe id="empty" src="/blank" style="height:60px"></iframe>' + TAIL;
  if (p === '/blank') return `<!doctype html><html><head><meta charset="utf-8"><title>Blank</title></head><body style="margin:6px;font:13px system-ui">A frame with no video <input id="inbox"><script>${EARS}</script></body></html>`;
  if (p === '/small') return HEAD('Small ones') + '<h1 id="head">Only a small video and a moving background</h1>' + VIDEO('small', 'width:120px;height:68px') + VIDEO('bg', 'width:420px;height:236px;margin-top:10px', 'muted loop autoplay playsinline') + FIELDS + TAIL;
  if (p === '/late') return HEAD('Late video') + '<h1 id="head">The video arrives later</h1><div id="slot"></div>' + FIELDS + `<script>window.addVideo = () => { const v = document.createElement('video'); v.id = 'v'; v.controls = true; v.muted = true; v.preload = 'auto'; v.src = '/clip.webm'; v.style.cssText = 'display:block;width:640px;height:360px'; document.getElementById('slot').append(v); };</script>` + TAIL;
  if (p === '/reset')
    // A site that puts the speed back to 1 whenever a video loads or starts, and has a speed button of its own.
    return HEAD('Resets') + '<h1 id="head">A site that sets the speed back</h1>' + VIDEO('v', 'width:640px;height:360px') + '<p><button id="site125">The site\'s own 1.25 button</button></p>' + FIELDS + `<script>window.__rates = 0; { const v = document.getElementById('v'); for (const t of ['loadedmetadata', 'play']) v.addEventListener(t, () => { v.playbackRate = 1; }); v.addEventListener('ratechange', () => window.__rates++); document.getElementById('site125').addEventListener('click', () => { v.playbackRate = 1.25; }); }</script>` + TAIL;
  if (p === '/stubborn')
    // A site that will not have its speed changed at all: whatever it is set to, it sets it back.
    return HEAD('Stubborn') + '<h1 id="head">A site that insists on its own speed</h1>' + VIDEO('v', 'width:640px;height:360px') + FIELDS + `<script>window.__rates = 0; { const v = document.getElementById('v'); v.addEventListener('ratechange', () => { window.__rates++; if (v.playbackRate !== 1) v.playbackRate = 1; }); }</script>` + TAIL;
  if (p === '/two') return HEAD('Two videos') + '<h1 id="head">Two videos</h1><div style="display:flex;gap:12px">' + VIDEO('v', 'width:400px;height:225px') + VIDEO('w', 'width:520px;height:292px') + '</div>' + FIELDS + TAIL;
  if (p === '/topframe') return HEAD('Both') + '<h1 id="head">A video here, and a frame without one</h1>' + VIDEO('v', 'width:480px;height:270px') + '<iframe id="empty" src="http://player.test/blank" style="height:60px"></iframe>' + FIELDS + TAIL;
  return HEAD('Lecture 4: Proteins') + '<h1 id="head">Lecture 4: Proteins</h1>' + VIDEO('v', 'width:640px;height:360px') + FIELDS + '<p id="text">Notes and questions go under the video.</p>' + TAIL;
}

// The strict security settings from DEV.md, plus leave to load a video from the site itself (without that no
// video could play on such a page at all).
const STRICT_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'self'; connect-src 'self'; media-src 'self'; require-trusted-types-for 'script'";

function route(u, request) {
  if (u.pathname === '/clip.webm') return clip(request);
  if (u.hostname === 'strict.test') return { body: lesson(u), headers: { 'Content-Security-Policy': STRICT_CSP } };
  if (/(^|\.)youtube\.com$/.test(u.hostname)) return HEAD('How enzymes work - YouTube') + '<h1 id="head">How enzymes work</h1>' + VIDEO('v', 'width:640px;height:360px') + FIELDS + TAIL;
  return lesson(u);
}

// Small helpers for one launched browser.
function helpers(t) {
  const { page } = t;
  const x = {};
  x.frame = async (id) => (await page.$('#' + (id || 'player'))).contentFrame();
  // The video in a page or a frame: where it is, how fast, and whether it is paused.
  x.video = (where, id) =>
    (where || page).evaluate((i) => {
      const v = document.getElementById(i);
      return v ? { t: Math.round(v.currentTime * 10) / 10, rate: Math.round(v.playbackRate * 100) / 100, paused: v.paused, ready: v.readyState, pip: document.pictureInPictureElement === v } : null;
    }, id || 'v');
  // Waits until a video has loaded enough to be skipped in.
  x.ready = async (where, id) => {
    for (let i = 0; i < 60; i++) {
      const v = await x.video(where, id).catch(() => null);
      if (v && v.ready >= 1) return true;
      await page.waitForTimeout(100);
    }
    return false;
  };
  x.setTime = (where, seconds, id) =>
    (where || page).evaluate(
      ([s, i]) =>
        new Promise((done) => {
          const v = document.getElementById(i);
          v.addEventListener('seeked', () => done(v.currentTime), { once: true });
          v.currentTime = s;
        }),
      [seconds, id || 'v']
    );
  x.keys = async (where) => (await (where || page).evaluate(() => window.__keys || [])).filter((k) => !/:(Alt|Shift|Control|Meta)/.test(k));
  x.forget = (where) => (where || page).evaluate(() => { window.__keys = []; });
  x.msgs = (where) => (where || page).evaluate(() => window.__msgs || []);
  // The badge Video keys draws, as seen in the page world of a page or frame (null when it is not showing).
  x.badge = (where) =>
    (where || page).evaluate(() => {
      const r = window.__kitRoot;
      const b = r && r.querySelector('.video-keys-badge');
      if (!b || b.hidden) return null;
      const box = b.getBoundingClientRect();
      if (!(box.width > 0)) return null;
      const v = document.querySelector('video#v') || document.querySelector('video');
      const vb = v ? v.getBoundingClientRect() : null;
      return { text: b.textContent, inside: !!vb && box.left >= vb.left && box.top >= vb.top && box.right <= vb.right && box.bottom <= vb.bottom, x: Math.round(box.left - (vb ? vb.left : 0)), y: Math.round(box.top - (vb ? vb.top : 0)) };
    });
  x.press = async (...codes) => {
    for (const c of codes) {
      await page.keyboard.press(c);
      await page.waitForTimeout(70);
    }
  };
  x.menuShown = () => page.evaluate(() => { const r = window.__kitRoot; const m = r && r.querySelector('.menu'); return !!m && !m.hidden; });
  return x;
}

// Every message of the bridge that a page heard must have exactly one of these shapes: nothing but the command's
// name, an id, numbers and true/false. Returns the ones that do not.
function oddMessages(list) {
  const NAMES = ['rate', 'rateBy', 'seekBy', 'seekTo', 'time', 'pip', 'toggle'];
  const num = (v) => typeof v === 'number';
  const odd = [];
  for (const raw of list) {
    let m = null;
    try {
      m = JSON.parse(raw);
    } catch (_) {}
    if (!m || typeof m !== 'object' || !('kitVideo' in m)) continue; // not the bridge's
    const keys = Object.keys(m).sort().join(',');
    let ok = false;
    if (m.kitVideo === 'has') ok = keys === 'kitVideo,on' && typeof m.on === 'boolean';
    else if (m.kitVideo === 'cmd') ok = keys === 'arg,id,kitVideo,name' && NAMES.includes(m.name) && (m.arg === null || num(m.arg)) && /^[a-z0-9]{8,32}$/.test(m.id);
    else if (m.kitVideo === 'ans') {
      const v = m.value;
      const time = v && typeof v === 'object' && Object.keys(v).sort().join(',') === 'd,paused,rate,t' && num(v.t) && num(v.d) && num(v.rate) && typeof v.paused === 'boolean';
      ok = keys === 'id,kitVideo,value' && /^[a-z0-9]{8,32}$/.test(m.id) && (v === null || num(v) || typeof v === 'boolean' || time);
    }
    if (!ok) odd.push(raw);
  }
  return odd;
}

module.exports = { route, helpers, oddMessages, clip, lesson, STRICT_CSP, EARS, VIDEO, HEAD, FIELDS, TAIL };
