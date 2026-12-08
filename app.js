const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');

let cfg, items = [], projects = [], money;
const ICON = {
  video: '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  game: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M6 8h12a4 4 0 0 1 4 4v3a3 3 0 0 1-5.4 1.8L15 15H9l-1.6 1.8A3 3 0 0 1 2 15v-3a4 4 0 0 1 4-4Zm1 2v2H5v2h2v2h2v-2h2v-2H9v-2H7Zm9 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm2 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"/></svg>',
  projection: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M2 18a10 10 0 0 1 20 0h-2.2a7.8 7.8 0 0 0-15.6 0H2Zm5 0a5 5 0 0 1 10 0h-2.2a2.8 2.8 0 0 0-5.6 0H7Z"/></svg>',
  unreal: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 2.3L18.6 8 12 11.7 5.4 8 12 4.3Z"/></svg>',
};

// ---------- api ----------
// Static mode (GitHub Pages): no server. Catalog data comes from data/*.json and
// checkout happens on the shop service each item links to (Payhip, Gumroad...).
const STATIC = !!document.querySelector('meta[name="wf-static"]');
const STATIC_FEEDS = { '/api/config': 'config', '/api/items': 'items', '/api/projects': 'projects', '/api/capabilities': 'capabilities' };
async function api(url, opts = {}) {
  if (STATIC) {
    if (url === '/api/me') return { user: null };
    if (!STATIC_FEEDS[url]) throw new Error('Not available on this site.');
    const r = await fetch(`data/${STATIC_FEEDS[url]}.json`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
    return r.json();
  }
  const r = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data;
}

// ---------- cart ----------
// Each line is { id, lic } where lic is personal | commercial | extended.
const LICENSE_INFO = {
  personal: { name: 'Personal', blurb: 'Prints, wallpapers, personal sites and social posts. No ads or client work.' },
  commercial: { name: 'Commercial', blurb: 'Ads, marketing, client projects, websites, apps and monetized video, up to 500,000 copies or views.' },
  extended: { name: 'Extended', blurb: 'Unlimited copies and views, products for resale (merch, prints, templates), broadcast and film.' },
};
const cart = {
  get lines() {
    try { return JSON.parse(localStorage.getItem('cart') || '[]').map(e => typeof e === 'string' ? { id: e, lic: 'personal' } : e).filter(e => e?.id); }
    catch { return []; }
  },
  set lines(v) { const m = new Map(v.map(e => [e.id, e])); localStorage.setItem('cart', JSON.stringify([...m.values()])); renderCount(); },
  get ids() { return this.lines.map(e => e.id); },
  get payload() { return this.lines.map(e => ({ id: e.id, license: e.lic })); },
  has(id) { return this.ids.includes(id); },
  lic(id) { return this.lines.find(e => e.id === id)?.lic || 'personal'; },
  add(id, lic = 'personal') { this.lines = [...this.lines.filter(e => e.id !== id), { id, lic }]; },
  setLic(id, lic) { this.lines = this.lines.map(e => e.id === id ? { ...e, lic } : e); },
  remove(id) { this.lines = this.lines.filter(e => e.id !== id); },
  clear() { this.lines = []; },
};
const priceOf = (i, lic = 'personal') => i.prices?.[lic] ?? i.price;
function renderCount() {
  const n = cart.ids.length, el = $('#cartcount');
  el.textContent = n; el.classList.toggle('zero', n === 0);
}
function toast(html) {
  const t = $('#toast'); t.innerHTML = html; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- rendering helpers ----------
const catName = c => cfg.categories[c] || c;
const where = i => [i.location, i.trip, i.year].filter(Boolean).join(' · ');
const fmtSize = b => !b ? '' : b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.ceil(b / 1e3) + ' KB';

function media(i, { full = false } = {}) {
  if (i.previewType === 'image') return `<img src="${esc(full ? i.preview : i.thumb)}" alt="${esc(i.title)}" loading="lazy">`;
  if (i.previewType === 'video') return full
    ? `<video src="${esc(i.preview)}" controls playsinline preload="metadata"></video>`
    : `<video src="${esc(i.preview)}#t=0.5" muted loop playsinline preload="metadata"></video>`;
  return `<div class="ph">${esc(catName(i.category))}</div>`;
}

// Catalogue lot numbers: oldest piece is Lot 001.
let LOTS;
const lotNo = i => {
  if (!LOTS) LOTS = new Map([...items].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map((x, n) => [x.id, n + 1]));
  return 'Lot ' + String(LOTS.get(i.id) || 0).padStart(3, '0');
};
const forSale = i => !STATIC || Object.values(i.buy || {}).some(Boolean);
const catLabel = i => i.category === 'projection' ? 'Projection / Dome' : catName(i.category).replace(/s$/, '');
function tile(i, h = 230) {
  const ar = i.aspect || 1.5;
  const badge = ['photo', 'video'].includes(i.category) ? '' : `<span class="badge">${esc(catLabel(i))}</span>`;
  const price = forSale(i) ? `From ${money(i.price)}` : 'Coming soon';
  return `<a class="tile" href="#/item/${i.id}" style="flex-grow:${ar * 100};width:${ar * h}px">
    <div class="timg"><i style="padding-bottom:${100 / ar}%"></i>${media(i)}${badge}${videoList(i).length ? '<span class="vbadge">▶ Film</span>' : ''}</div>
    <div class="tcap"><span class="lot">${lotNo(i)}</span><b>${esc(i.title)}</b>
      <div class="meta"><span>${esc([catLabel(i), i.year].filter(Boolean).join(' · '))}</span><span>${price}${STATIC ? '' : ` · <button class="add ${cart.has(i.id) ? 'in' : ''}" data-add="${i.id}">${cart.has(i.id) ? 'In cart' : '+ Cart'}</button>`}</span></div>
    </div></a>`;
}
const grid = (list, h) => list.length ? `<div class="grid">${list.map(i => tile(i, h)).join('')}</div>` : '';

function search(list, { q = '', cat = '', trip = '', sort = 'new' }) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  let out = list.filter(i => (!cat || i.category === cat) && (!trip || i.trip === trip) &&
    words.every(w => [i.title, i.description, i.trip, i.location, i.year, i.specs, catName(i.category), ...(i.tags || [])].join(' ').toLowerCase().includes(w)));
  if (sort === 'low') out.sort((a, b) => a.price - b.price);
  else if (sort === 'high') out.sort((a, b) => b.price - a.price);
  else if (sort === 'featured') out.sort((a, b) => b.featured - a.featured);
  return out;
}
function tripsOf(list) {
  const m = new Map();
  for (const i of list) if (i.trip) { if (!m.has(i.trip)) m.set(i.trip, []); m.get(i.trip).push(i); }
  return [...m.entries()].map(([name, its]) => ({ name, items: its, cover: (its.find(x => x.featured && x.thumb) || its.find(x => x.thumb))?.thumb }));
}
const coverFor = list => (list.find(x => x.featured && x.preview && x.previewType === 'image') || list.find(x => x.previewType === 'image'));

// ---------- views ----------
function reveal() {
  const els = document.querySelectorAll('.rv:not(.in)');
  if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('in')); return; }
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  els.forEach(e => io.observe(e));
}
// The GRIDtRAVELER Labs wordmark: the lowercase t is set in coral.
const brandMark = name => esc(name).replace('GRIDtRAVELER', 'GRID<span class="t">t</span>RAVELER');
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
function home() {
  const hero = items.find(i => i.id === cfg.heroItem) || items.find(i => i.featured && i.previewType === 'image') || items.find(i => i.category === 'unreal' && i.previewType === 'image' && i.aspect > 1.4) || coverFor(items);
  const years = items.map(i => +i.year).filter(Boolean);
  const span = years.length ? `${Math.min(...years)} — ${Math.max(...years)}` : '';
  const depts = Object.entries(cfg.categories).map(([k, v]) => ({ k, v, its: items.filter(i => i.category === k) })).filter(d => d.its.length >= 3);
  const night = items.filter(i => i.category === 'video' && i.previewType === 'image').slice(0, 9);
  const fresh = items.filter(i => ['art', 'unreal', 'projection'].includes(i.category) && i.previewType === 'image').slice(0, 12);
  const films = items.filter(i => videoList(i).length).length;
  view.innerHTML = `
    <section class="ghero">
      <div class="ghero-bg" style="${hero ? `background-image:url('${esc(hero.preview)}')` : ''}"></div>
      <div class="ghero-inner">
        <div>
          <span class="eyebrow">The <span class="bm">${brandMark(cfg.siteName)}</span> Collection${span ? ` · ${span}` : ''}</span>
          <h1>Worlds,<br><em>rendered in light.</em></h1>
          <p>${esc(cfg.tagline)}</p>
          <div class="gcta"><a class="gbtn solid" href="#/browse">Explore the collection</a><a class="gbtn line" href="#/portfolio">Selected commissions</a></div>
        </div>
        ${hero ? `<a class="ghero-lot" href="#/item/${hero.id}"><span class="lot">On view · ${lotNo(hero)}</span><b>${esc(hero.title)}</b></a>` : ''}
      </div>
    </section>
    <div class="wrap">
      ${items.length ? '' : `<div class="empty"><h3>Your collection is ready</h3><p>Sign in at <a href="/admin">/admin</a> and add your first works.</p></div>`}
      <div class="sec-head rv"><div><span class="eyebrow">Departments</span><h2>The <em>collection</em></h2></div><a href="#/browse">View all ${items.length} works</a></div>
      <div class="depts rv">${depts.map((d, n) => { const c = d.its.find(i => i.thumb); return `<a class="dept" href="#/browse?cat=${d.k}">${c ? `<span class="dept-img" style="background-image:url('${esc(c.preview || c.thumb)}')"></span>` : ''}<span class="num">${ROMAN[n] || n + 1}</span><span><b>${esc(d.v)}</b><small>${d.its.length} work${d.its.length === 1 ? '' : 's'}</small></span></a>`; }).join('')}</div>
      ${fresh.length ? `<section class="gsec"><div class="sec-head rv"><div><span class="eyebrow">Recently catalogued</span><h2>New to the <em>collection</em></h2></div><a href="#/browse?sort=new">See everything</a></div><div class="rv">${grid(fresh, 210)}</div></section>` : ''}
      <section class="statement rv">
        <blockquote>Real-time worlds, simulation and light, <em>made by hand</em> and rendered for the screen, the dome and the stage.</blockquote>
        <dl>
          <div><dt>${items.length}</dt><dd>Works in the collection</dd></div>
          <div><dt>${films}</dt><dd>Films &amp; motion studies</dd></div>
          <div><dt>${projects.length}</dt><dd>Commissions &amp; case studies</dd></div>
          <div><dt>${years.length ? Math.max(...years) - Math.min(...years) + 1 : '—'}</dt><dd>Years of practice</dd></div>
        </dl>
      </section>
    </div>
    ${night.length ? `<section class="afterdark"><div class="afterdark-inner">
      <div class="sec-head rv"><div><span class="eyebrow">Films · Motion · Sound</span><h2>After <em>Dark</em></h2></div><a href="#/browse?cat=video">All films</a></div>
      <p class="ad-intro rv">Neon, simulation and sound in motion: the films of the collection, after hours.</p>
      <div class="rv">${grid(night, 200)}</div>
    </div></section>` : ''}
    <div class="wrap">
      ${projects.length ? `<section class="gsec"><div class="sec-head rv"><div><span class="eyebrow">Commissions</span><h2>Selected <em>work</em></h2></div><a href="#/portfolio">Full portfolio</a></div>
      <div class="works rv">${projects.slice(0, 2).map(workCard).join('')}</div></section>` : ''}
      ${items.length > 12 ? `<section><div class="sec-head rv"><div><span class="eyebrow">The full catalogue</span><h2>Latest <em>additions</em></h2></div><a href="#/browse">Browse all</a></div><div class="rv">${grid(items.filter(i => !fresh.includes(i) && !night.includes(i)).slice(0, 30), 200)}</div></section>` : ''}
    </div>`;
  reveal();
}
const tripCard = t => `<a class="trip" href="#/browse?trip=${encodeURIComponent(t.name)}"><div class="trip-img" style="${t.cover ? `background-image:url('${esc(t.cover)}')` : ''}"></div><b>${esc(t.name)}</b><small>${t.items.length} item${t.items.length === 1 ? '' : 's'}</small></a>`;

function go(p) {
  const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v)).toString();
  location.hash = '#/browse' + (qs ? '?' + qs : '');
}

function browse(p) {
  const res = search(items, p);
  const trips = tripsOf(items).map(t => t.name);
  const title = p.q ? `“${esc(p.q)}”` : p.trip ? esc(p.trip) : p.cat ? esc(catName(p.cat)) : 'Everything';
  const link = o => '#/browse?' + new URLSearchParams(Object.entries({ ...p, ...o }).filter(([, v]) => v)).toString();
  view.innerHTML = `<div class="wrap">
    <h1 class="results-title">${title}</h1>
    <p class="results-sub">${res.length} result${res.length === 1 ? '' : 's'}${p.trip && p.cat ? ' in ' + esc(catName(p.cat)) : ''}</p>
    <div class="filters">
      <a class="pill ${!p.cat ? 'on' : ''}" href="${link({ cat: '' })}">All</a>
      ${Object.entries(cfg.categories).map(([k, v]) => `<a class="pill ${p.cat === k ? 'on' : ''}" href="${link({ cat: k })}">${esc(v)}</a>`).join('')}
      <span class="spacer"></span>
      ${trips.length ? `<select id="ftrip"><option value="">All trips</option>${trips.map(t => `<option ${t === p.trip ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>` : ''}
      <select id="fsort">${[['new', 'Newest'], ['featured', 'Featured'], ['low', 'Price: low to high'], ['high', 'Price: high to low']].map(([v, l]) => `<option value="${v}" ${p.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>
    ${grid(res, 240) || `<div class="empty"><h3>Nothing found</h3><p>Try another word, or <a href="#/browse">browse everything</a>.</p></div>`}
  </div>`;
  $('#ftrip') && ($('#ftrip').onchange = e => go({ ...p, trip: e.target.value }));
  $('#fsort').onchange = e => go({ ...p, sort: e.target.value });
  $('#q').value = p.q || ''; $('#qcat').value = p.cat || '';
}

// YouTube / Vimeo links ("video": a link or a list of links) become embedded players.
function videoEmbedUrl(u) {
  const s = String(u || '').trim();
  let m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0`;
  m = s.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  return m ? `https://player.vimeo.com/video/${m[1]}?dnt=1` : '';
}
const videoList = x => (Array.isArray(x.video) ? x.video : [x.video]).map(videoEmbedUrl).filter(Boolean);
function videos(x, title) {
  const list = videoList(x);
  if (!list.length) return '';
  return `<div class="videos">${list.map((src, n) => `<div class="vframe"><iframe src="${esc(src)}" title="${esc(title)}${list.length > 1 ? ` — video ${n + 1}` : ''}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>`).join('')}</div>`;
}

function item(id) {
  const i = items.find(x => x.id === id);
  if (!i) { view.innerHTML = `<div class="wrap empty"><h3>This item isn't available</h3><p><a href="#/browse">Browse the store</a></p></div>`; return; }
  const related = items.filter(x => x.id !== i.id && ((i.trip && x.trip === i.trip) || x.category === i.category)).slice(0, 18);
  const dims = i.width && i.height ? `${i.width} × ${i.height} px` : '';
  const inCart = cart.has(i.id);
  const buy = i.buy || {};
  // In static mode only the licenses with a checkout link are offered.
  const tiers = STATIC ? Object.entries(LICENSE_INFO).filter(([k]) => buy[k]) : Object.entries(LICENSE_INFO);
  let selLic = inCart ? cart.lic(i.id) : (tiers[0]?.[0] || 'personal');
  view.innerHTML = `<div class="wrap">
    <div class="crumbs"><a href="#/browse?cat=${i.category}">${esc(catName(i.category))}</a>${i.trip ? ` / <a href="#/browse?trip=${encodeURIComponent(i.trip)}">${esc(i.trip)}</a>` : ''}</div>
    <div class="item">
      <div>
        <div class="stage">${media(i, { full: true })}</div>
        ${videoList(i).length ? `<div class="demo"><h3>Watch</h3>${videos(i, i.title)}</div>` : ''}
        ${(i.play || i.webBuild) ? `<div class="demo"><h3>Try it live</h3>${player(i.play ? { url: i.play } : i.webBuild, i.category === 'game' ? 'Play the demo in your browser' : 'Explore it in your browser')}</div>` : ''}
        ${i.description ? `<p class="desc">${esc(i.description)}</p>` : ''}
        ${i.tags?.length ? `<div class="tags">${i.tags.map(t => `<a class="tag" href="#/browse?q=${encodeURIComponent(t)}">${esc(t)}</a>`).join('')}</div>` : ''}
      </div>
      <aside class="panel">
        <span class="lot">${lotNo(i)} · ${esc(catLabel(i))}</span>
        <h1>${esc(i.title)}</h1>
        <p class="where">${esc(where(i)) || esc(catName(i.category))}</p>
        <div class="lictiers" role="radiogroup" aria-label="Choose a license">
          ${tiers.map(([k, L]) => `<label class="tier">
            <input type="radio" name="lic" value="${k}" ${k === selLic ? 'checked' : ''}>
            <span class="tier-top"><b>${L.name}</b><span class="tier-price">${money(priceOf(i, k))}</span></span>
            <small>${L.blurb}</small></label>`).join('')}
        </div>
        ${tiers.length ? `<p class="lic">Instant download · full-resolution original file · <a href="#/license">License details</a></p>` : ''}
        ${!tiers.length ? `<div class="soon"><b>Coming soon</b>This work will be offered shortly. ${cfg.contactUrl ? `<a href="${esc(cfg.contactUrl)}" target="_blank" rel="noopener">Enquire about this piece</a>` : ''}</div>`
          : `<button class="btn btn-primary" id="buynow">Buy now · <span id="buyprice">${money(priceOf(i, selLic))}</span></button>`}
        ${STATIC ? (tiers.length ? `<p class="note checkout-note">Secure checkout by ${esc(cfg.checkoutName || 'our shop partner')}. Your download link arrives by email right after payment.</p>` : '')
          : `<button class="btn btn-ghost" id="addcart">${inCart ? 'In cart ✓ — view cart' : 'Add to cart'}</button>`}
        <table class="specs">
          <tr><td>Type</td><td>${esc(catName(i.category))}</td></tr>
          ${i.trip ? `<tr><td>Trip</td><td>${esc(i.trip)}</td></tr>` : ''}
          ${i.location ? `<tr><td>Location</td><td>${esc(i.location)}</td></tr>` : ''}
          ${i.year ? `<tr><td>Year</td><td>${esc(i.year)}</td></tr>` : ''}
          ${i.specs ? `<tr><td>Tech specs</td><td style="white-space:pre-wrap">${esc(i.specs)}</td></tr>` : ''}
          <tr><td>File format</td><td>${esc(i.format || '—')}</td></tr>
          ${i.fileSize ? `<tr><td>File size</td><td>${fmtSize(i.fileSize)}</td></tr>` : ''}
          ${dims ? `<tr><td>Max resolution</td><td>${dims}</td></tr>` : ''}
          <tr><td>License</td><td>${esc(i.license)}</td></tr>
        </table>
      </aside>
    </div>
    ${related.length ? `<div class="sec-head" style="margin-top:48px"><h2>${i.trip ? 'More from ' + esc(i.trip) : 'More ' + esc(catName(i.category))}</h2></div>${grid(related, 200)}` : ''}
  </div>`;
  view.querySelectorAll('input[name=lic]').forEach(r => r.onchange = () => {
    selLic = r.value; $('#buyprice').textContent = money(priceOf(i, selLic));
    if (cart.has(i.id)) cart.setLic(i.id, selLic);
  });
  if (STATIC) {
    if ($('#buynow')) $('#buynow').onclick = () => window.open(buy[selLic], '_blank', 'noopener');
    return;
  }
  $('#buynow').onclick = () => { cart.add(i.id, selLic); location.hash = '#/cart'; };
  $('#addcart').onclick = () => { if (cart.has(i.id)) location.hash = '#/cart'; else { cart.add(i.id, selLic); item(id); toast(`Added to cart <a href="#/cart">View cart</a>`); } };
}

// ---------- playable web builds ----------
const player = (wb, label = 'Play in your browser') => /^https?:/.test(wb.url) ? `<div class="player ext"><a class="btn btn-dark" href="${esc(wb.url)}" target="_blank" rel="noopener">▶ ${label} ↗</a><span class="note">Opens ${esc(wb.host || new URL(wb.url).hostname)} in a new tab</span></div>` : `<div class="player" data-src="${esc(wb.url)}">
  <button class="btn btn-dark play-start">▶ ${label}</button>
  <a class="note" href="${esc(wb.url)}" target="_blank" rel="noopener">Open full screen in a new tab ↗</a></div>`;
document.addEventListener('click', e => {
  const b = e.target.closest('.play-start'); if (!b) return;
  const box = b.closest('.player');
  box.innerHTML = `<iframe src="${esc(box.dataset.src)}" allow="fullscreen; autoplay; gamepad; xr-spatial-tracking; cross-origin-isolated; pointer-lock" allowfullscreen></iframe>
    <div class="player-bar"><button class="mini-btn" data-fs>⛶ Full screen</button><a class="mini-btn" href="${esc(box.dataset.src)}" target="_blank" rel="noopener">New tab ↗</a></div>`;
  box.classList.add('on');
  box.querySelector('[data-fs]').onclick = () => box.querySelector('iframe').requestFullscreen?.();
});

// ---------- portfolio ----------
const workCard = p => `<a class="work" href="#/work/${p.id}">
  ${p.cover ? `<div class="work-img" style="background-image:url('${esc(p.cover.thumb)}')"></div>`
    : `<div class="work-img ph" style="--h:${[...p.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)}"><span>${esc(((isEng(p) ? p.stack : p.channels) || []).slice(0, 4).join('  ·  ') || p.title)}</span></div>`}
  <div class="work-meta"><small>${esc([p.client, p.year].filter(Boolean).join(' · '))}</small><b>${esc(p.title)}</b>
  ${p.summary ? `<p>${esc(p.summary)}</p>` : ''}
  <div class="chans">${(isEng(p) ? p.stack || [] : p.channels || []).map(c => `<span>${esc(c)}</span>`).join('')}</div></div></a>`;
const isEng = p => p.kind === 'engineering';

function portfolio(p) {
  const kind = ['brand', 'engineering'].includes(p.kind) ? p.kind : '';
  const ofKind = kind ? projects.filter(x => (isEng(x) ? 'engineering' : 'brand') === kind) : projects;
  // Brand work filters by channel, engineering work by discipline.
  const facet = kind === 'engineering' ? 'disciplines' : 'channels', key = kind === 'engineering' ? 'discipline' : 'channel';
  const tags = [...new Set(ofKind.flatMap(x => x[facet] || []))];
  const sel = p[key];
  const list = sel ? ofKind.filter(x => (x[facet] || []).includes(sel)) : ofKind;
  const hasEng = projects.some(isEng), hasBrand = projects.some(x => !isEng(x));
  const sub = { '': 'Brand identity, advertising campaigns and engineering, each told from the problem through to what shipped.',
    brand: 'Advertising campaigns and brand identity systems, from strategy and concept through to execution across every channel.',
    engineering: 'Graphics, visualization, real-time 3D and systems work: the problem, the architecture, and how it performed.' }[kind];
  const kindQ = kind ? `kind=${kind}&` : '';
  view.innerHTML = `<div class="wrap">
    <h1 class="results-title">Portfolio</h1>
    <p class="results-sub">${sub} <a href="#/capabilities">See capabilities →</a></p>
    ${hasEng && hasBrand ? `<div class="kindtabs">${[['', 'All work'], ['brand', 'Brand & campaigns'], ['engineering', 'Engineering']].map(([k, l]) => `<a class="${kind === k ? 'on' : ''}" href="#/portfolio${k ? '?kind=' + k : ''}">${l}</a>`).join('')}</div>` : ''}
    ${kind && tags.length ? `<div class="filters"><a class="pill ${!sel ? 'on' : ''}" href="#/portfolio?kind=${kind}">All</a>
      ${tags.map(c => `<a class="pill ${sel === c ? 'on' : ''}" href="#/portfolio?${kindQ}${key}=${encodeURIComponent(c)}">${esc(c)}</a>`).join('')}</div>` : ''}
    ${list.length ? `<div class="works">${list.map(workCard).join('')}</div>` : '<div class="empty"><h3>Case studies coming soon</h3></div>'}
  </div>`;
}

async function capabilities() {
  view.innerHTML = `<div class="wrap"><p class="results-sub">Loading…</p></div>`;
  const c = await api('/api/capabilities').catch(() => ({ groups: [] }));
  view.innerHTML = `<div class="wrap caps">
    <h1 class="results-title">Capabilities</h1>
    ${c.intro ? `<p class="results-sub">${esc(c.intro)}</p>` : ''}
    <div class="capgrid">${c.groups.map(g => {
      const work = projects.filter(p => (p.disciplines || []).includes(g.discipline));
      return `<section class="cap"><h2>${esc(g.discipline)}</h2>${g.blurb ? `<p class="capblurb">${esc(g.blurb)}</p>` : ''}
        <ul>${g.skills.split('\n').filter(s => s.trim()).map(s => `<li>${esc(s)}</li>`).join('')}</ul>
        ${work.length ? `<div class="capwork"><small>Projects</small>${work.map(p => `<a href="#/work/${p.id}">${esc(p.title)} →</a>`).join('')}</div>` : ''}</section>`;
    }).join('')}</div>
    <p class="note" style="margin-top:28px"><a href="#/portfolio?kind=engineering">See the engineering work</a></p></div>`;
}

const para = t => esc(t).split(/\n{2,}/).map(s => `<p>${s.replace(/\n/g, '<br>')}</p>`).join('');
function workMedia(m) {
  return `<figure class="exec" style="--ar:${m.aspect || 1.5}">
    ${m.type === 'video' ? `<video src="${esc(m.src)}" controls playsinline preload="metadata"></video>` : `<img src="${esc(m.src)}" alt="${esc(m.caption || m.channel || '')}" loading="lazy">`}
    ${m.caption ? `<figcaption>${esc(m.caption)}</figcaption>` : ''}</figure>`;
}
function work(id) {
  const idx = projects.findIndex(x => x.id === id), p = projects[idx];
  if (!p) { view.innerHTML = `<div class="wrap empty"><h3>Project not found</h3><p><a href="#/portfolio">See all work</a></p></div>`; return; }
  const next = projects[(idx + 1) % projects.length];
  const groups = new Map();
  for (const m of p.images.filter(m => m.id !== p.coverId)) { const k = m.channel || 'Selected executions'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); }
  const fonts = (p.typography || '').split('\n').map(s => s.trim()).filter(Boolean);
  const eng = isEng(p);
  const steps = (eng ? [['The problem', p.challenge], ['Approach', p.strategy], ['Key idea', p.idea]] : [['Challenge', p.challenge], ['Strategy', p.strategy], ['The idea', p.idea]]).filter(s => s[1]);
  const meta = (eng
    ? [['Client / org', p.client], ['Year', p.year], ['Role', p.role], ['Team', p.agency], ['Disciplines', (p.disciplines || []).join(', ')]]
    : [['Client', p.client], ['Year', p.year], ['Role', p.role], ['Agency / studio', p.agency], ['Channels', (p.channels || []).join(', ')]]).filter(m => m[1]);
  view.innerHTML = `<article class="cs">
    <header class="cs-head wrap">
      <div class="crumbs"><a href="#/portfolio">Portfolio</a>${p.client ? ' / ' + esc(p.client) : ''}</div>
      <h1>${esc(p.title)}</h1>
      ${p.summary ? `<p class="cs-lead">${esc(p.summary)}</p>` : ''}
      ${meta.length ? `<dl class="cs-meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
      ${eng && p.stack?.length ? `<div class="stack">${p.stack.map(s => `<span>${esc(s)}</span>`).join('')}</div>` : ''}
      ${p.links?.length ? `<div class="cs-links">${p.links.map(l => `<a class="btn btn-ghost" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`).join('')}</div>` : ''}
    </header>
    ${videoList(p).length ? `<div class="cs-cover cs-video wrap">${videos(p, p.title)}</div>` : p.cover ? `<div class="cs-cover"><img src="${esc(p.cover.src)}" alt="${esc(p.title)}"></div>` : ''}
    <div class="wrap">
      ${steps.length ? `<section class="cs-steps">${steps.map(([h, t], n) => `<div><span class="num">0${n + 1}</span><h2>${h}</h2>${para(t)}</div>`).join('')}</section>` : ''}
      ${fonts.length || p.palette?.length || p.imagery ? `<section class="cs-sys"><h2 class="cs-h">Identity system</h2><div class="sys-grid">
        ${fonts.length ? `<div class="sys-type"><h3>Typography</h3>${fonts.map(f => { const [name, ...use] = f.split(/\s[—–-]\s/); return `<div class="specimen"><span class="aa" style="font-family:'${esc(name).replace(/'/g, '')}', var(--font)">Aa</span><div><b>${esc(name)}</b>${use.length ? `<small>${esc(use.join(' — '))}</small>` : ''}</div></div>`; }).join('')}</div>` : ''}
        ${p.palette?.length ? `<div class="sys-color"><h3>Colour</h3><div class="swatches">${p.palette.map(c => `<div class="sw"><i style="background:${esc(c)}"></i><code>${esc(c.toUpperCase())}</code></div>`).join('')}</div></div>` : ''}
        ${p.imagery ? `<div class="sys-img"><h3>Imagery &amp; composition</h3>${para(p.imagery)}</div>` : ''}
      </div></section>` : ''}
      ${p.architecture ? `<section class="cs-sys"><h2 class="cs-h">Architecture</h2><div class="cs-text">${para(p.architecture)}</div></section>` : ''}
      ${p.webBuild ? `<section class="cs-exec"><h2 class="cs-h">${eng ? 'Live demo' : 'Interactive experience'}</h2>${player(p.webBuild, eng ? 'Run the demo' : 'Launch the experience')}</section>` : ''}
      ${p.performance ? `<section class="cs-results"><h2 class="cs-h">Performance</h2><div class="cs-text big">${para(p.performance)}</div></section>` : ''}
      ${p.execution || groups.size ? `<section class="cs-exec"><h2 class="cs-h">${eng ? (groups.size ? 'Screens &amp; visualizations' : 'Implementation') : 'Execution across channels'}</h2>${p.execution ? `<div class="cs-text">${para(p.execution)}</div>` : ''}
        ${[...groups].map(([ch, ms]) => `<div class="chgroup"><h3>${esc(ch)}</h3><div class="execs">${ms.map(workMedia).join('')}</div></div>`).join('')}</section>` : ''}
      ${p.results ? `<section class="cs-results"><h2 class="cs-h">Results</h2><div class="cs-text big">${para(p.results)}</div></section>` : ''}
      ${next && next.id !== p.id ? `<a class="cs-next" href="#/work/${next.id}"><small>Next project</small><b>${esc(next.title)} →</b></a>` : ''}
    </div></article>`;
}

function trips() {
  const t = tripsOf(items);
  view.innerHTML = `<div class="wrap"><h1 class="results-title">Trips &amp; collections</h1><p class="results-sub">${t.length} trip${t.length === 1 ? '' : 's'}</p>
    ${t.length ? `<div class="trips">${t.map(tripCard).join('')}</div>` : '<div class="empty"><h3>No trips yet</h3></div>'}</div>`;
}

function cartView(p) {
  const saved = cart.lines;
  const lines = saved.map(e => { const i = items.find(x => x.id === e.id); return i && { ...i, lic: LICENSE_INFO[e.lic] ? e.lic : 'personal' }; }).filter(Boolean);
  if (lines.length !== saved.length) cart.lines = lines.map(i => ({ id: i.id, lic: i.lic }));
  lines.forEach(i => { i.price = priceOf(i, i.lic); });
  const total = lines.reduce((s, i) => s + i.price, 0);
  const none = !cfg.stripe && !cfg.paypalClientId && !cfg.btcpay && !cfg.demo;
  const stripeMethods = ['Visa', 'Mastercard', 'Amex', 'Discover', 'Apple Pay', 'Google Pay', 'Link', 'Cash App Pay', 'Amazon Pay', 'Klarna', 'Affirm', 'Afterpay', 'Bank (ACH)', ...(cfg.stripeCrypto ? ['USDC crypto'] : [])];
  view.innerHTML = `<div class="wrap">
    <h1 class="results-title">Your cart</h1>
    <p class="results-sub">${lines.length} item${lines.length === 1 ? '' : 's'} · digital downloads, delivered instantly</p>
    ${p.error ? `<div class="err">Your payment didn't go through. Nothing was charged; please try again.</div>` : ''}
    ${lines.length ? `<div class="cart">
      <div>${lines.map(i => `<div class="line">
        <a class="thumb" href="#/item/${i.id}" style="${i.thumb ? `background-image:url('${esc(i.thumb)}')` : 'background:#2b2b33'}"></a>
        <div><b>${esc(i.title)}</b><small>${esc(catName(i.category))} · ${esc(i.format)}${i.fileSize ? ' · ' + fmtSize(i.fileSize) : ''}</small>
          <label class="linelic">License <select data-lic="${i.id}">${Object.entries(LICENSE_INFO).map(([k, L]) => `<option value="${k}" ${k === i.lic ? 'selected' : ''}>${L.name} · ${money(priceOf(i, k))}</option>`).join('')}</select></label>
          <button class="rm" data-rm="${i.id}">Remove</button></div>
        <div class="amt">${money(i.price)}</div></div>`).join('')}</div>
      <div class="summary">
        <div class="tot"><span>Total</span><span>${money(total)}</span></div>
        <div id="payerr"></div>
        ${none ? `<div class="err">Checkout isn't switched on yet. (Store owner: add Stripe or PayPal keys to .env.)</div>` : ''}
        ${cfg.stripe ? `<div class="paylabel">Card, wallets, pay later${cfg.stripeCrypto ? ' &amp; crypto' : ''}</div>
          <button class="btn btn-dark" id="paystripe">Pay ${money(total)} by card or wallet</button>
          <div class="payicons">${stripeMethods.map(m => `<span>${m}</span>`).join('')}</div>` : ''}
        ${cfg.paypalClientId ? `<div class="paylabel">PayPal, Venmo &amp; Pay Later</div><div id="paypal-buttons"></div>` : ''}
        ${cfg.btcpay ? `<div class="paylabel">Bitcoin</div>
          <button class="btn btn-btc" id="paybtc"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm3.6 8.6c-.2 1-.9 1.5-1.8 1.7 1.2.6 1.8 1.5 1.3 2.9-.6 1.8-2.1 2-4.1 1.6l-.5 2-1.2-.3.5-2-1-.2-.5 2-1.2-.3.5-2-2.4-.6.6-1.4s.9.2.9.2c.3.1.5-.1.6-.3l1.3-5.2c0-.3-.1-.6-.5-.7l-.9-.2.3-1.3 2.4.6.5-2 1.2.3-.5 2 1 .2.5-2 1.2.3-.5 2c1.6.5 2.7 1.2 2.4 2.7Zm-4.3 3.3-.6 2.4c.8.2 3.1.9 3.4-.5.4-1.4-2-1.7-2.8-1.9Zm.9-3.5-.6 2.2c.6.2 2.6.7 2.9-.6.3-1.3-1.7-1.5-2.3-1.6Z"/></svg>Pay ${money(total)} with Bitcoin</button>
          <div class="payicons"><span>Bitcoin on-chain</span><span>Lightning ⚡</span></div>` : ''}
        ${cfg.demo ? `<div class="paylabel">Test mode</div><button class="btn btn-ghost" id="paydemo">Complete a free test order</button><p class="note">Only visible because DEMO_MODE=true. Turn it off before going live.</p>` : ''}
        ${me?.user ? `<p class="note" style="margin-top:14px">Signed in as <b>${esc(me.user.email || me.user.name)}</b>. This purchase will appear in <a href="#/account">your account</a>.</p>` : (cfg.auth && (Object.keys(cfg.auth.providers || {}).length || cfg.auth.email) ? `<p class="note" style="margin-top:14px"><a href="#/account?return=%23%2Fcart">Sign in</a> to keep all your purchases in one place (optional).</p>` : "")}
        <p class="note" style="margin-top:18px">You'll get download links right after payment (valid ${cfg.downloadDays} days, up to ${cfg.maxDownloads} downloads per file). Secure checkout. We never see your card details.</p>
      </div></div>` : `<div class="empty"><h3>Your cart is empty</h3><p><a href="#/browse">Find something you love</a></p></div>`}
  </div>`;
  view.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { cart.remove(b.dataset.rm); cartView({}); });
  view.querySelectorAll('[data-lic]').forEach(s => s.onchange = () => { cart.setLic(s.dataset.lic, s.value); cartView({}); });
  const fail = e => { $('#payerr').innerHTML = `<div class="err">${esc(e.message)}</div>`; };
  $('#paystripe') && ($('#paystripe').onclick = async e => {
    e.target.disabled = true; e.target.textContent = 'Opening secure checkout…';
    try { const { url } = await api('/api/checkout/stripe', { method: 'POST', body: JSON.stringify({ itemIds: cart.payload }) }); location.href = url; }
    catch (err) { fail(err); e.target.disabled = false; e.target.textContent = `Pay ${money(total)} by card or wallet`; }
  });
  $('#paybtc') && ($('#paybtc').onclick = async e => {
    const b = e.currentTarget, html = b.innerHTML;
    b.disabled = true; b.textContent = 'Creating Bitcoin invoice…';
    try { const { url } = await api('/api/checkout/btcpay', { method: 'POST', body: JSON.stringify({ itemIds: cart.payload }) }); location.href = url; }
    catch (err) { fail(err); b.disabled = false; b.innerHTML = html; }
  });
  $('#paydemo') && ($('#paydemo').onclick = async () => {
    try { const { token } = await api('/api/checkout/demo', { method: 'POST', body: JSON.stringify({ itemIds: cart.payload }) }); cart.clear(); location.hash = `#/order/${token}?new=1`; }
    catch (err) { fail(err); }
  });
  if (cfg.paypalClientId && lines.length) mountPayPal(fail);
}

let paypalLoading;
function loadPayPal() {
  if (window.paypal) return Promise.resolve();
  return paypalLoading ||= new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(cfg.paypalClientId)}&currency=${cfg.currency}&enable-funding=venmo,paylater`;
    s.onload = ok; s.onerror = () => { paypalLoading = null; bad(new Error('Could not load PayPal. Check your connection.')); };
    document.head.appendChild(s);
  });
}
async function mountPayPal(fail) {
  try {
    await loadPayPal();
    const el = $('#paypal-buttons'); if (!el) return;
    window.paypal.Buttons({
      style: { layout: 'vertical', shape: 'rect', label: 'pay', height: 45 },
      createOrder: async () => (await api('/api/checkout/paypal/create', { method: 'POST', body: JSON.stringify({ itemIds: cart.payload }) })).id,
      onApprove: async data => {
        const { token } = await api('/api/checkout/paypal/capture', { method: 'POST', body: JSON.stringify({ orderID: data.orderID }) });
        cart.clear(); location.hash = `#/order/${token}?new=1`;
      },
      onError: err => fail(new Error(err?.message || 'PayPal payment failed')),
    }).render(el);
  } catch (e) { fail(e); }
}

async function order(token, p) {
  view.innerHTML = `<div class="wrap"><p class="results-sub">Loading your order…</p></div>`;
  try {
    const o = await api(`/api/orders/${encodeURIComponent(token)}`);
    if (p.new) cart.clear();
    view.innerHTML = `<div class="wrap"><div class="order">
      ${p.new ? `<div class="ok">Payment received. Thank you!</div>` : ''}
      <h1>Your downloads</h1>
      <p class="results-sub">Order <b>${esc(o.code)}</b> · ${money(o.amount)} · ${new Date(o.createdAt).toLocaleDateString()}</p>
      <p class="note">Bookmark this page. Links work until <b>${new Date(o.expiresAt).toLocaleDateString()}</b>, up to ${cfg.maxDownloads} downloads per file. ${o.provider !== 'demo' ? 'A copy of this link was sent to your email if the store has email set up. You can also find this order later under “My downloads” with your email and order number.' : ''}</p>
      ${o.expired ? `<div class="err">These links have expired. Please contact the store for new ones.</div>` : ''}
      ${o.items.map(i => `<div class="dl">
        <div class="thumb" style="${i.thumb ? `background-image:url('${esc(i.thumb)}')` : 'background:#2b2b33'}"></div>
        <div><b>${esc(i.title)}</b>${i.license ? ` <span class="licbadge">${esc(i.license)} license</span>` : ''}<br><small class="note">${esc(i.format || '')}${i.fileSize ? ' · ' + fmtSize(i.fileSize) : ''}${i.downloadUrl ? ` · ${i.downloadsLeft} downloads left` : ''}</small></div>
        ${i.downloadUrl && !o.expired && i.downloadsLeft > 0 ? `<a class="btn btn-primary" href="${esc(i.downloadUrl)}">Download</a>` : '<span class="note">Unavailable</span>'}
      </div>`).join('')}
    </div></div>`;
  } catch (e) {
    view.innerHTML = `<div class="wrap empty"><h3>Order not found</h3><p>${esc(e.message)}</p><p><a href="#/orders">Look up your order</a></p></div>`;
  }
}

function orders() {
  view.innerHTML = `<div class="wrap"><h1 class="results-title">Find my downloads</h1>
    <p class="results-sub">Enter the email you paid with and your order number (it starts with ORD-).</p>
    <form class="form" id="lookup"><div id="lerr"></div>
      <label>Email</label><input name="email" type="email" required>
      <label>Order number</label><input name="code" required placeholder="ORD-XXXXXX">
      <button class="btn btn-dark" style="margin-top:18px">Find my order</button></form></div>`;
  $('#lookup').onsubmit = async e => {
    e.preventDefault();
    try { const { token } = await api('/api/orders/lookup', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) }); location.hash = `#/order/${token}`; }
    catch (err) { $('#lerr').innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}

function license() {
  view.innerHTML = `<div class="wrap prose"><h1 class="results-title">Licenses</h1>
    <p>Every item comes in three licenses. You pay once for the license you pick. It is worldwide, never expires, and has no fees per use (that is what “royalty-free” means). The more ways you use a piece, the higher the license.</p>
    <div class="lictable">${Object.entries(LICENSE_INFO).map(([, L]) => `<div class="tier"><span class="tier-top"><b>${L.name}</b></span><small>${L.blurb}</small></div>`).join('')}</div>
    <h3>Every license</h3>
    <ul><li>Worldwide, no time limit, one payment.</li>
    <li>You may not resell, share or give away the original file itself, or claim it as your own work.</li>
    <li>Not for use in trademarks or logos, or in ways that are defamatory or illegal.</li>
    <li>Games and Unreal assets: use inside your own projects. Don't resell the source files or assets on their own; Extended allows shipping them in commercial games for sale.</li>
    <li>Projection &amp; dome content: Personal covers private screenings; Commercial covers paid events and venues; Extended covers permanent installations and touring shows.</li></ul>
    <h3>Need something bigger?</h3>
    <p>Exclusive rights, buyouts, or custom work: contact the store owner for a quote.</p></div>`;
}

function processing(p = {}) {
  const btc = p.method === 'btc';
  view.innerHTML = `<div class="wrap empty"><h3>Your payment is processing</h3><p>${btc
    ? 'Your Bitcoin payment was received and is waiting for a network confirmation (usually 10–60 minutes; Lightning is instant). Your downloads unlock as soon as it confirms.'
    : 'Some payment methods (bank transfers, buy-now-pay-later) take a few minutes to confirm.'}
    Your download link will be emailed to you when it clears, or find it later under <a href="#/orders">My downloads</a>.</p></div>`;
}

function staticHelp(page) {
  view.innerHTML = `<div class="wrap empty"><h3>${page === 'cart' ? 'Buy each piece from its page' : 'Your downloads come by email'}</h3>
    <p>Checkout is handled by ${esc(cfg.checkoutName || 'our shop partner')}. Pick a license on any item and press <b>Buy now</b>. Right after payment you get an email with your download link, and you can download again from that email at any time.</p>
    <p><a class="btn btn-dark" href="#/browse">Browse the store</a></p></div>`;
}

// ---------- router ----------
function route() {
  const [pathPart, qs = ''] = location.hash.replace(/^#/, '').split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const p = Object.fromEntries(new URLSearchParams(qs));
  document.body.classList.toggle('home', parts.length === 0);
  document.querySelectorAll('#mainnav a').forEach(a => a.classList.toggle('on',
    (parts[0] === 'browse' && a.dataset.cat && a.dataset.cat === p.cat) || (parts[0] === 'trips' && a.dataset.nav === 'trips') || (['portfolio', 'work'].includes(parts[0]) && a.dataset.nav === 'portfolio') || (parts[0] === 'capabilities' && a.dataset.nav === 'capabilities')));
  window.scrollTo(0, 0);
  if (STATIC && ['cart', 'order', 'orders', 'account', 'processing'].includes(parts[0])) return staticHelp(parts[0]);
  switch (parts[0]) {
    case undefined: return home();
    case 'browse': return browse(p);
    case 'item': return item(parts[1]);
    case 'trips': return trips();
    case 'portfolio': return portfolio(p);
    case 'capabilities': return capabilities();
    case 'work': return work(parts[1]);
    case 'cart': return cartView(p);
    case 'order': return order(parts[1], p);
    case 'orders': return orders();
    case 'account': return account(p);
    case 'license': return license();
    case 'processing': return processing(p);
    default: return home();
  }
}

document.addEventListener('click', e => {
  const add = e.target.closest('[data-add]');
  if (add) {
    e.preventDefault(); e.stopPropagation();
    const id = add.dataset.add;
    if (cart.has(id)) { location.hash = '#/cart'; return; }
    cart.add(id); add.classList.add('in'); add.textContent = 'In cart ✓';
    toast(`Added to cart <a href="#/cart">View cart</a>`);
  }
});
document.addEventListener('mouseover', e => { const v = e.target.closest('.tile')?.querySelector('video'); if (v) v.play().catch(() => {}); });
document.addEventListener('mouseout', e => { const t = e.target.closest('.tile'); if (t && !t.contains(e.relatedTarget)) t.querySelector('video')?.pause(); });

async function init() {
  [cfg, items, projects] = await Promise.all([api('/api/config'), api('/api/items'), api('/api/projects')]);
  const fmt = new Intl.NumberFormat(undefined, { style: 'currency', currency: cfg.currency });
  money = c => fmt.format(c / 100);
  document.title = `${cfg.siteName} — Collection`;
  $('#logo').innerHTML = `<b>${brandMark(cfg.siteName)}</b><small>Collection · fine art, film, real-time worlds</small>`;
  $('#footname').innerHTML = brandMark(cfg.siteName); $('#footyear') && ($('#footyear').textContent = new Date().getFullYear()); $('#foottag').textContent = cfg.tagline;
  $('#mainnav').innerHTML = Object.entries(cfg.categories).filter(([k]) => items.filter(i => i.category === k).length >= 3).map(([k, v]) => `<a href="#/browse?cat=${k}" data-cat="${k}">${esc(v)}</a>`).join('') + (tripsOf(items).length > 1 ? `<a href="#/trips" data-nav="trips">Trips</a>` : '') + `<a href="#/portfolio" data-nav="portfolio">Portfolio</a><a href="#/capabilities" data-nav="capabilities">Capabilities</a>`;
  $('#qcat').innerHTML = `<option value="">Everything</option>` + Object.entries(cfg.categories).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  $('#searchbar').onsubmit = e => { e.preventDefault(); go({ q: $('#q').value.trim(), cat: $('#qcat').value }); };
  if (STATIC) document.body.classList.add('static');
  renderCount();
  refreshMe();
  window.addEventListener('hashchange', route);
  route();
}

// ---------- buyer accounts (optional) ----------
let me = null;
async function refreshMe() {
  me = await api('/api/me').catch(() => ({ user: null }));
  const u = me.user, link = $('#acctlink');
  link.textContent = u ? (u.name ? u.name.split(' ')[0] : 'Account') : 'Sign in';
  link.classList.toggle('in', !!u);
  return me;
}
const PROVIDER_BTN = {
  google: { label: 'Continue with Google', cls: 'sso-google', icon: '<svg viewBox="0 0 48 48" width="18" height="18"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.8 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.5 5.8c4.4-4 6.8-10 6.8-17.2z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.8-6.1a24 24 0 0 0 0 21.6l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.8 6.1C6.6 42.6 14.6 48 24 48z"/></svg>' },
  apple: { label: 'Continue with Apple', cls: 'sso-apple', icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4.1zM13.9 5c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.6-.7.8-1.3 2-1.1 3.1 1.1.1 2.3-.6 3.1-1.5z"/></svg>' },
  microsoft: { label: 'Continue with Microsoft', cls: 'sso-ms', icon: '<svg viewBox="0 0 23 23" width="17" height="17"><path fill="#F25022" d="M1 1h10v10H1z"/><path fill="#7FBA00" d="M12 1h10v10H12z"/><path fill="#00A4EF" d="M1 12h10v10H1z"/><path fill="#FFB900" d="M12 12h10v10H12z"/></svg>' },
};
async function account(p = {}) {
  view.innerHTML = `<div class="wrap"><p class="results-sub">Loading…</p></div>`;
  await refreshMe();
  const ret = p.return && p.return.startsWith('#/') ? p.return : '#/account';
  if (!me.user) {
    const prov = Object.keys(cfg.auth?.providers || {});
    view.innerHTML = `<div class="wrap"><div class="authcard">
      <h1>Sign in</h1>
      <p class="results-sub">Optional. You can always check out as a guest. Signing in keeps every purchase and download in one place, on any device.</p>
      ${p.error ? `<div class="err">${esc(p.error)}</div>` : ''}
      ${prov.map(k => `<a class="sso ${PROVIDER_BTN[k].cls}" href="/auth/${k}?return=${encodeURIComponent(ret)}">${PROVIDER_BTN[k].icon}<span>${PROVIDER_BTN[k].label}</span></a>`).join('')}
      ${cfg.auth?.email ? `${prov.length ? '<div class="or"><span>or</span></div>' : ''}
        <form id="maglink" class="form" style="max-width:none"><label>Email me a sign-in link</label>
          <div class="maglink-row"><input name="email" type="email" required placeholder="you@example.com" autocomplete="email"><button class="btn btn-dark">Send link</button></div></form>
        <div id="magmsg"></div>` : ''}
      ${!prov.length && !cfg.auth?.email ? '<p class="note">Sign-in isn\'t switched on yet. (Store owner: add Google, Apple or Microsoft keys to .env.)</p>' : ''}
      <p class="note" style="margin-top:18px">We only use your name and email to show your purchases. No passwords to remember.</p>
    </div></div>`;
    $('#maglink') && ($('#maglink').onsubmit = async e => {
      e.preventDefault();
      const b = e.target.querySelector('button'); b.disabled = true;
      try {
        const r = await api('/api/auth/email', { method: 'POST', body: JSON.stringify({ email: e.target.email.value, return: ret }) });
        $('#magmsg').innerHTML = r.sent ? `<div class="ok">Check your inbox: we sent you a sign-in link (valid 15 minutes).</div>`
          : `<div class="ok">Test mode (no email set up): <a href="${esc(r.demoLink)}">open your sign-in link</a></div>`;
      } catch (err) { $('#magmsg').innerHTML = `<div class="err">${esc(err.message)}</div>`; b.disabled = false; }
    });
    return;
  }
  const u = me.user;
  view.innerHTML = `<div class="wrap">
    <div class="acct-head"><div><h1 class="results-title">${u.name ? `Hi, ${esc(u.name.split(' ')[0])}` : 'Your account'}</h1>
      <p class="results-sub">${esc(u.email || '')}${u.providers?.length ? ` · signed in with ${u.providers.map(x => x === 'email' ? 'email link' : x[0].toUpperCase() + x.slice(1)).join(', ')}` : ''}</p></div>
      <button class="btn btn-ghost" id="signout" style="width:auto">Sign out</button></div>
    <h2 class="cs-h" style="margin-top:8px">Your purchases</h2>
    ${me.orders.length ? me.orders.map(o => `<a class="acct-order" href="#/order/${encodeURIComponent(o.token)}">
        <div class="thumbs">${o.items.slice(0, 4).map(i => `<span style="${i.thumb ? `background-image:url('${esc(i.thumb)}')` : ''}"></span>`).join('')}</div>
        <div><b>${esc(o.items.map(i => i.title).join(', '))}</b><small class="note">${esc(o.code)} · ${new Date(o.createdAt).toLocaleDateString()} · ${money(o.amount)}${new Date(o.expiresAt) < new Date() ? ' · links expired' : ''}</small></div>
        <span class="go">Downloads →</span></a>`).join('')
      : `<div class="empty"><h3>No purchases yet</h3><p><a href="#/browse">Browse the store</a></p></div>`}
  </div>`;
  $('#signout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); await refreshMe(); toast('Signed out'); account({}); };
}
init().catch(e => { view.innerHTML = `<div class="wrap empty"><h3>Couldn't load the store</h3><p>${esc(e.message)}</p></div>`; });
