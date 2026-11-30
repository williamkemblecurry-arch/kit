// Test pages for the Hide and edit tool. Copied unchanged from the Vanish script's own tests
// (/home/claude/vanish/test/run.js and test/v121.js), so both scripts are checked against the same pages.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title>
<style>
  body{font:15px/1.5 system-ui;margin:0;background:#f6f5f1;color:#222}
  header{display:flex;gap:18px;align-items:center;padding:14px 28px;background:#fff;border-bottom:1px solid #ddd}
  header nav a{margin-right:14px;color:#345}
  #ad-banner{margin:18px 28px;padding:26px;background:#ffe9a8;border:1px solid #e0c45c;text-align:center;display:block !important}
  main{display:grid;grid-template-columns:1fr 280px;gap:24px;padding:0 28px 120px}
  ul.feed{list-style:none;margin:0;padding:0;display:grid;gap:12px}
  li.card{background:#fff;border:1px solid #ddd;border-radius:8px;padding:16px}
  li.card.sponsored{background:#fff4f4}
  aside > div{background:#fff;border:1px solid #ddd;border-radius:8px;padding:16px;margin-bottom:12px}
  .frame-wrap{padding:6px;background:#dde}
  iframe{width:100%;height:120px;border:0;display:block}
  #cookie-bar{position:fixed;left:0;right:0;bottom:0;padding:14px 28px;background:#223;color:#fff}
  .css-1x2y3z{padding:12px;background:#e8f0ff}
</style></head><body>
<header><strong>Shoply</strong><nav><a href="/deals">Deals</a><a href="/new">New</a><a href="/careers">Careers</a></nav><button id="more">Load more</button><a id="spa" href="#">Go to /other</a></header>
<div id="ad-banner"><a id="ad-link" href="/clicked-ad">SPRING SALE: 40% off everything</a></div>
<script>window.__earlyDisplay = getComputedStyle(document.getElementById('ad-banner')).display; window.__adClicks = 0;
document.getElementById('ad-banner').addEventListener('click', () => window.__adClicks++);
document.addEventListener('mousedown', () => window.__docMouseDowns = (window.__docMouseDowns || 0) + 1);
window.__pageKeys = []; for (const t of ['keydown','keyup','keypress']) { window.addEventListener(t, (e) => window.__pageKeys.push(e.code), true); document.addEventListener(t, (e) => window.__pageKeys.push(e.code)); }</script>
<main>
  <section>
    <ul class="feed">
      <li class="card"><h3>Trail shoes</h3><p>Grippy and light.</p></li>
      <li class="card sponsored"><h3>Sponsored: energy gel</h3><p>Buy now.</p></li>
      <li class="card"><h3>Dry bag</h3><p>Keeps kit dry.</p></li>
      <li class="card"><h3>Headlamp</h3><p>400 lumens.</p></li>
    </ul>
    <div><div><p>First plain paragraph.</p><p id="plain2">Second plain <span id="inner">paragraph with a span</span>.</p></div></div>
    <div class="css-1x2y3z sc-bdVaJa" id="hashed"><b>Generated class names</b></div>
  </section>
  <aside>
    <div class="widget newsletter"><b>Newsletter</b><p>Sign up!</p></div>
    <div class="widget trending"><b>Trending</b><p>Stuff.</p></div>
    <div class="frame-wrap"><iframe src="/frame.html?slot=1" title="promo"></iframe></div>
  </aside>
</main>
<ul class="picks" id="second-feed" style="padding:0 28px 140px"><li class="card"><h3>Elsewhere card</h3></li><li class="card"><h3>Elsewhere card 2</h3></li></ul>
<div id="cookie-bar">We use cookies. <button>Accept</button></div>
<script>
  document.getElementById('more').addEventListener('click', () => { const li = document.createElement('li'); li.className = 'card'; li.id = 'late'; li.innerHTML = '<h3>Late card</h3>'; document.querySelector('ul.feed').append(li); });
  document.getElementById('spa').addEventListener('click', (e) => { e.preventDefault(); history.pushState({}, '', '/other'); });
</script></body></html>`;

function page2(u) {
  const q = u.searchParams;
  const path = u.pathname;
  const head = `<!doctype html><html><head><meta charset="utf-8"><title>Feed</title><style>
  body{font:15px/1.5 system-ui;margin:0;background:#f4f4f1;color:#222}
  body.locked{overflow:hidden}
  #topbar{position:${q.get('fixedhead') ? 'fixed;left:0;right:0' : 'sticky'};top:0;background:#fff;border-bottom:1px solid #ddd;padding:12px 24px;z-index:5}
  #topbar a{margin:0 10px}
  main{max-width:760px;margin:0 auto;padding:16px 24px 700px}
  .post{background:#fff;border:1px solid #ddd;border-radius:8px;padding:14px;margin:0 0 12px}
  .post h3{margin:0 0 4px}.post p{margin:0}
  .promo-box,.promo-box-v2{background:#e8f0ff;padding:18px;margin:0 0 12px;border-radius:8px}
  #modal-root{position:fixed;inset:0;z-index:50}
  #backdrop{position:absolute;inset:0;background:rgba(0,0,0,.6)}
  #dialog{position:absolute;left:50%;top:120px;transform:translateX(-50%);width:420px;background:#fff;padding:24px;border-radius:10px}
  #consent-bar{position:fixed;left:0;right:0;bottom:0;background:#223;color:#fff;padding:14px 24px}
  #wall{white-space:normal}
  .ad-slot,.ad-slot-v2{width:300px;height:${q.get('big') ? 200 : 100}px;background:#cfd3dd;margin:12px 0}
  ${q.get('modal') === '2' ? 'body{position:fixed;top:-120px;width:100%} main{filter:blur(3px);pointer-events:none;user-select:none}' : ''}
</style></head><body class="${q.get('modal') === '1' ? 'locked' : ''}">
<div id="topbar"><strong>Feedly</strong><a href="/page2">Page 2</a><button id="addpost">Add post</button><button id="count">Count</button></div>
<script>window.__pageKeys = []; for (const t of ['keydown','keyup','keypress']) { window.addEventListener(t, (e) => window.__pageKeys.push(e.code), true); document.addEventListener(t, (e) => window.__pageKeys.push(e.code)); }
window.__siteClicks = 0; document.addEventListener('click', () => window.__siteClicks++);</script>`;
  let main;
  if (path === '/page2') {
    main = `<h1 id="title">Second page</h1><div id="feed">
    <div class="post" id="q1"><h3>Bike fit</h3><p>Saddle height first.</p></div>
    <div class="post" id="q2"><h3>Sponsored: boots</h3><p>Now on sale.</p></div>
    <div class="post" id="q3"><h3>Map reading</h3><p>Contours matter.</p></div></div>
    <script>window.__earlyWord = getComputedStyle(document.getElementById('q2')).display;</script>`;
  } else if (path === '/wall') {
    main = `<h1 id="title">Long read</h1><div id="wall">${'A zebra walked across the long plain while the reader kept reading on and on. '.repeat(40)}</div><ul><li id="zli">One zebra crossing</li><li>Another line</li></ul>`;
  } else {
    const promo = path === '/' && !q.get('gone') ? `<div class="${q.get('v2') ? 'promo-box-v2' : 'promo-box'}"><b>Members save 20 percent this week</b></div>` : '';
    main = `<h1 id="title">Latest posts</h1>${promo}<div id="feed">
    <div class="post" id="p1"><h3>Trail report</h3><p>Dry and fast today.</p></div>
    <div class="post" id="p2"><h3>Sponsored</h3><p>Buy the new energy gel.</p></div>
    <div class="post" id="p3"><h3>Race recap</h3><p>Some unsponsored thoughts, sponsoredish at most.</p></div>
    <div class="post" id="p4"><h3><span>Spon</span><span>sored</span> post</h3><p>Split across two spans.</p></div>
    <div class="post" id="p5"><h3>Gear list</h3><p>This one is sponsored by nobody.</p></div>
    <div class="post" id="p6"><h3>Editor</h3><div id="ce" contenteditable="true">Draft that says Sponsored</div><textarea id="ta">Sponsored text in a box</textarea><button id="inpost">Like</button></div></div>
    <p id="lonely">A lone paragraph that says Sponsored once.</p>${path === '/' ? `<div class="${q.get('v2') ? 'ad-slot-v2' : 'ad-slot'}"></div>` : ''}`;
  }
  const modal = q.get('modal') ? `<div id="modal-root"><div id="backdrop"></div><div id="dialog" role="dialog"><h2>Subscribe to keep reading</h2><button>Subscribe</button></div></div>` : '';
  const consent = q.get('cookie') ? `<div id="consent-bar">We value your privacy. <button>OK</button></div>` : '';
  return head + `<main${q.get('modal') === '2' ? ' inert' : ''}>${main}</main>${modal}${consent}<script>
  document.getElementById('addpost').addEventListener('click', () => { const d = document.createElement('div'); d.className = 'post'; d.id = 'late'; d.innerHTML = '<h3>Late arrival</h3><p>Freshly Sponsored content.</p>'; (document.getElementById('feed') || document.querySelector('main')).append(d); window.__lateSync = getComputedStyle(d).display; requestAnimationFrame(() => { window.__lateFrame = getComputedStyle(d).display; }); });
  const lk = document.getElementById('inpost'); if (lk) lk.addEventListener('click', () => { window.__likes = (window.__likes || 0) + 1; });
</script></body></html>`;
}


const COURSES = { 101: 'Advanced Integrated Math 3', 202: 'Global Hum Modernization: English', 303: 'Chinese 4: Empowerment' };
const ev = (course, time, title, id) =>
  `<a ${id ? `id="${id}" ` : ''}class="fc-day-grid-event fc-h-event fc-event fc-start fc-end group_course_${course} assignment" title="${time}\n${title}\n\nCalendar: ${COURSES[course]} " href="/courses/${course}/assignments/1"><div class="fc-content"><i class="icon-assignment"></i><span class="screenreader-only">Calendar: ${COURSES[course]}</span><span class="fc-time">${time}</span> <span class="fc-title"><span class="screenreader-only">Assignment Title: </span>${title}</span></div></a>`;
const cell = (html) => (html ? `<td class="fc-event-container">${html}</td>` : '<td></td>');
const row = (cells) => `<tr>${cells.map(cell).join('')}</tr>`;

const CALENDAR = `<!doctype html><html><head><meta charset="utf-8"><title>Calendar</title><style>
  body{font:14px system-ui;margin:0;display:flex}
  #main{flex:1;padding:16px;min-width:0}
  #side{width:300px;padding:16px}
  .screenreader-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
  table{border-collapse:collapse;width:100%;table-layout:fixed}
  .fc-row{position:relative;min-height:120px;border:1px solid #ddd}
  .fc-bg{position:absolute;inset:0}.fc-bg td{border:1px solid #ddd;height:120px}
  .fc-content-skeleton{position:relative}
  .fc-day-top{text-align:right;padding:2px 6px}
  a.fc-event{display:block;margin:2px;padding:2px 4px;border:1px solid;border-radius:3px;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-decoration:none}
  .group_course_101{color:#b05;border-color:#b05}.group_course_202{color:#860;border-color:#860}.group_course_303{color:#078;border-color:#078}
  li.context_list_context{list-style:none;padding:6px 0;display:flex;gap:8px}
  .context-list-toggle-box{width:14px;height:14px;display:inline-block;background:currentColor}
</style></head><body>
<div id="main">
  <p id="note">Our English class meets today. English is fun, and nobody dislikes English.</p>
  <p id="plain">Math homework is due Friday.</p>
  <div id="editable" contenteditable="true">Typing about English here must be left alone.</div>
  <input id="field" value="English in a field">
  <div class="fc-view fc-month-view"><div class="fc-day-grid">
    <div class="fc-row fc-week"><div class="fc-bg"><table><tbody><tr>${'<td class="fc-day"></td>'.repeat(7)}</tr></tbody></table></div>
      <div class="fc-content-skeleton"><table>
        <thead><tr>${[1, 2, 3, 4, 5, 6, 7].map((d) => `<td class="fc-day-top"><span class="fc-day-number">${d}</span></td>`).join('')}</tr></thead>
        <tbody id="events"></tbody>
      </table></div>
    </div>
  </div></div>
</div>
<div id="side"><h2>Calendars</h2><ul id="context-list">
  ${Object.entries(COURSES).map(([id, name]) => `<li class="context_list_context checked" data-context="course_${id}"><span class="context-list-toggle-box group_course_${id}" role="checkbox" aria-checked="true" aria-label="${name}"></span><label>${name}</label></li>`).join('')}
</ul></div>
<script>
  // Canvas draws its events with script after the page arrives, and redraws them later.
  const rows = ${JSON.stringify([
    row(['', ev(101, '8a', '2.2 The Algebra of Functions', 'm1'), ev(202, '9a', 'Motif Essay Graphic Organizer', 'e1'), '', ev(303, '4p', 'Vocabulary quiz 3', 'c1'), ev(101, '8a', 'Check-in 2.1', 'm2'), '']),
    row(['', ev(202, '2:23p', 'Metamorphosis reading', 'e2'), '', '', '', ev(202, '9a', 'Reading Check Quiz', 'e3'), '']),
    row(['', '', ev(202, '10a', 'The Stranger chapters', 'e4'), '', '', '', '']),
  ])};
  document.addEventListener('DOMContentLoaded', () => { document.getElementById('events').innerHTML = rows.join(''); });
  setTimeout(() => { const tr = document.createElement('tr'); tr.innerHTML = ${JSON.stringify(row(['', '', '', ev(202, '1p', 'Late English essay event', 'e5'), ev(101, '3p', 'Late math event', 'm3'), '', '']))}.slice(4, -5); document.getElementById('events').append(tr); }, 350);
  setTimeout(() => { const p = document.createElement('p'); p.id = 'late'; p.textContent = 'A late line about English homework.'; document.getElementById('main').append(p); }, 400);
</script></body></html>`;

const NEWS = `<!doctype html><html><head><meta charset="utf-8"><title>News</title></head><body><table id="hn"><tbody>
  ${[['r1', 'Learning English with flashcards'], ['r2', 'A faster sorting network'], ['r3', 'Why tables still matter'], ['r4', 'English spelling reform, again']].map(([id, t], i) => `<tr class="athing" id="${id}"><td class="title" align="right"><span class="rank">${i + 1}.</span></td><td class="votelinks"><center><a href="#">up</a></center></td><td class="title"><span class="titleline"><a href="/item">${t}</a></span></td></tr>`).join('')}
</tbody></table></body></html>`;


module.exports = { PAGE, page2, CALENDAR, NEWS };
