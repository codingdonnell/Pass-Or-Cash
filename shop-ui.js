// Pass or Cash Shop UI: /shop, /shop/item/:id, /shop/sell, /shop/orders, /shop/board, /shop/:username,
// plus POC.shopRenderStore() used by the profile "Shop" tab. Anything a user typed is inserted with textContent or esc().
// Item descriptions are plain text (links are never made clickable) and there are no "buy elsewhere" links anywhere.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (c) => '$' + (Math.round(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const api = async (method, path, body, raw) => {
    const res = await fetch(path, { method, cache: 'no-store', headers: raw ? { 'Content-Type': raw.type || 'application/octet-stream' } : { 'Content-Type': 'application/json' },
      body: raw ? raw : body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status, data });
    return data;
  };
  const toast = (t, good = true) => (POC.toast ? POC.toast(t, good) : alert(t));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const avatar = (u, size = 'w-8 h-8 text-base') => (u.avatarUrl
    ? `<img src="${esc(u.avatarUrl)}" alt="" class="${size} rounded-full object-cover border border-dark-700">`
    : `<span class="${size} rounded-full bg-dark-700 grid place-items-center">${esc(u.avatar || '🙂')}</span>`);
  const revealed = new Set(JSON.parse(sessionStorage.getItem('poc_adult_ok') || '[]'));
  const reveal = (id) => { revealed.add(id); sessionStorage.setItem('poc_adult_ok', JSON.stringify([...revealed])); };
  // Media with the "Adult" blur cover the viewer taps to reveal (per listing, remembered for this browser session).
  function mediaBox(l, inner, cls = '') {
    if (!l.adult) return `<div class="${cls}">${inner}</div>`;
    const cov = !revealed.has(l.id);
    return `<div class="adult-wrap ${cov ? 'covered' : ''} ${cls}" data-adult="${l.id}">${inner}
      <button type="button" class="adult-cover" data-reveal="${l.id}" aria-label="Adult item, tap to reveal"><span><span class="block text-2xl">🔞</span>Adult<span class="block text-xs font-semibold opacity-80">Tap to reveal</span></span></button></div>`;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-reveal]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const id = parseInt(b.dataset.reveal, 10);
    reveal(id);
    document.querySelectorAll(`[data-adult="${id}"]`).forEach((w) => w.classList.remove('covered'));
  }, true);

  let cfg = null;
  async function loadConfig() { cfg = await api('GET', '/api/shop/config'); return cfg; }
  const root = () => $('shop-root');
  const subnav = (active) => `<div class="flex items-center gap-2 mb-5 scroll-x">
    ${[['/shop', 'Browse'], ['/shop/board', '🏆 View Board'], ['/shop/sell', 'Sell'], ['/shop/orders', 'My orders']].map(([h, t]) => `<a href="${h}" class="chip ${active === h ? 'on' : ''}">${t}</a>`).join('')}</div>`;
  const notice = (html, tone = '') => `<div class="mb-4 rounded-xl border ${tone === 'warn' ? 'border-amber-300/50 text-amber-100' : 'border-dark-700'} bg-dark-800 p-4 text-sm">${html}</div>`;
  const photoOf = (l) => (l.photos && l.photos[0] ? l.photos[0].url : '');
  function card(l) {
    const img = photoOf(l) ? `<img src="${esc(photoOf(l))}" alt="" loading="lazy" class="w-full h-full object-cover">` : '<div class="w-full h-full grid place-items-center text-4xl">📦</div>';
    return `<a href="/shop/item/${l.id}" class="relative block rounded-2xl bg-dark-800 border ${l.sponsored ? 'border-amber-200/50' : 'border-dark-700'} overflow-hidden hover:border-amber-200/60 transition"${l.sponsored ? ' data-sponsored="1"' : ''}>
      ${l.sponsored ? '<span class="sponsored-tag absolute top-2 left-2 z-20 text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-black/75 text-amber-100">Sponsored</span>' : ''}
      ${mediaBox(l, img, 'aspect-square bg-dark-900')}
      <div class="p-3 space-y-1">
        <p class="font-bold leading-snug line-clamp-2">${esc(l.title)}</p>
        <p class="text-lg font-extrabold text-amber-200">${money(l.priceCents)} <span class="text-xs font-semibold text-slate-400">${l.shippingCents ? '+ ' + money(l.shippingCents) + ' ship' : 'Free shipping'}</span></p>
        <div class="flex items-center gap-1.5 text-xs text-slate-400 min-w-0">${avatar(l.seller, 'w-5 h-5 text-xs')}<span class="truncate">$${esc(l.seller.username)}</span>${l.seller.trusted ? '<span title="Trusted seller">✓</span>' : ''}</div>
        <div class="flex flex-wrap gap-1">${l.topItem ? '<span class="badge-top">🏆 Top Seller</span>' : ''}${l.soldOut ? '<span class="badge-soft">Sold out</span>' : ''}</div>
      </div></a>`;
  }

  // ---------------- Boosts (paid sponsored placement for sellers) ----------------
  const when = (d) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
  let adsCache = null;
  async function loadAds() { try { adsCache = await api('GET', '/api/ads/my'); } catch { adsCache = { enabled: false, products: [], listingBoosts: {}, shopSpotlight: null, canSpotlight: false }; } return adsCache; }
  const boostStatus = (b) => (b ? `<p class="text-xs ${b.showing ? 'text-emerald-300' : 'text-amber-200'}">🚀 ${b.scheduled ? 'Boost queued: starts ' + esc(when(b.startsAt)) + ', ends ' : 'Sponsored until '}${esc(when(b.endsAt))}${b.showing || b.scheduled ? '' : ` · <b>not showing: ${esc(b.reason)}</b>`}</p>` : '');
  // Buttons for one listing ('listing') or the whole shop ('shop'). canBuy = listing is live and in stock.
  function boostButtons(ads, kind, listingId, canBuy) {
    if (!ads || !ads.enabled) return '<p class="text-xs text-slate-400">🚀 Boosts coming soon</p>';
    if (!canBuy) return '';
    const active = kind === 'listing' ? ads.listingBoosts[listingId] : ads.shopSpotlight;
    return `<div class="flex flex-wrap gap-2">${ads.products.filter((p) => p.kind === kind).map((p) => `<button type="button" data-boost="${esc(p.id)}" ${listingId ? `data-lid="${listingId}"` : ''}
      class="text-xs font-bold px-3 py-1.5 rounded-lg bg-amber-300/90 hover:bg-amber-200 text-dark-900">${active ? 'Add' : kind === 'shop' ? 'Spotlight' : 'Boost'} ${p.days} days · ${money(p.cents)}</button>`).join('')}</div>`;
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-boost]');
    if (!b || !adsCache) return;
    const p = adsCache.products.find((x) => x.id === b.dataset.boost);
    if (!p) return;
    if (!confirm(`${p.name} for ${money(p.cents)}? Your ${p.kind === 'shop' ? 'shop shows in “Featured shops”' : 'item shows in the Sponsored row at the top of the Shop and on the View Board'}, labeled “Sponsored”, for ${p.days} days. Paid by card through Stripe; not refundable once it starts.`)) return;
    b.disabled = true;
    try { location.href = (await api('POST', '/api/ads/boost/checkout', { product: p.id, listingId: b.dataset.lid ? +b.dataset.lid : undefined })).url; }
    catch (err) { b.disabled = false; if (POC.handleGate?.(err.data)) return; toast(err.message, false); }
  });
  (() => {
    const q = new URLSearchParams(location.search);
    const v = q.get('boost');
    if (!v) return;
    q.delete('boost');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
    setTimeout(() => toast(v === 'paid' ? 'Payment received. Your boost starts in a moment.' : 'Checkout canceled. You were not charged.', v === 'paid'), 300);
  })();

  // ---------------- Report seller modal ----------------
  function reportSeller(username, { orderId, listingId } = {}) {
    if (!cfg.loggedIn) { POC.openAuth?.('login'); return; }
    const bg = el('div', 'modal-bg');
    bg.innerHTML = `<form class="max-w-md w-full bg-dark-800 border border-dark-700 rounded-2xl p-5 space-y-3 shadow-2xl max-h-[92vh] overflow-y-auto">
      <div class="flex justify-between items-center"><h2 class="text-lg font-bold">Report $${esc(username)}</h2><button type="button" data-x class="text-2xl text-slate-400">×</button></div>
      ${orderId ? `<p class="text-xs text-slate-400">About order #${esc(orderId)}</p>` : ''}
      <fieldset class="space-y-1.5 text-sm">${Object.entries(cfg.sellerReportReasons).map(([k, t], i) => `<label class="flex items-center gap-2"><input type="radio" name="rs" value="${k}" ${i === 0 ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</fieldset>
      <textarea maxlength="${cfg.reportDetailsMax}" rows="3" placeholder="Details (optional)" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm"></textarea>
      <p class="text-xs text-slate-400">The Pass or Cash team reviews every report. Sellers reported by several buyers are paused while we look into it.</p>
      <p data-msg class="text-sm text-rose-300 hidden"></p>
      <button class="w-full bg-rose-600 hover:bg-rose-500 text-white font-semibold py-2 rounded-lg">Send report</button></form>`;
    document.body.appendChild(bg);
    const close = () => bg.remove();
    bg.querySelector('[data-x]').onclick = close;
    bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
    bg.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api('POST', `/api/shop/sellers/${encodeURIComponent(username)}/report`, { reason: bg.querySelector('input[name=rs]:checked').value, details: bg.querySelector('textarea').value, orderId, listingId });
        close(); toast('Thanks. We got your report.');
      } catch (err) { const m = bg.querySelector('[data-msg]'); m.textContent = err.message; m.classList.remove('hidden'); }
    };
  }

  // ---------------- Browse ----------------
  async function pageBrowse() {
    const q = new URLSearchParams(location.search);
    const state = { q: q.get('q') || '', category: q.get('category') || '', sort: q.get('sort') || 'newest', adult: localStorage.getItem('poc_shop_adult') === '1', page: 0 };
    root().innerHTML = `
      ${cfg.explainer ? `<div id="shop-explainer" class="relative mb-5 rounded-2xl overflow-hidden border border-dark-700 bg-black max-w-3xl">
        <video id="shop-explainer-video" src="/shop-explainer.mp4" ${cfg.explainerPoster ? 'poster="/shop-explainer-poster.jpg"' : ''} autoplay muted loop playsinline preload="metadata" class="w-full max-h-[60vh] object-contain" aria-label="How the Shop works"></video>
        <button id="shop-explainer-sound" type="button" class="absolute bottom-2 right-2 text-xs font-semibold bg-black/70 hover:bg-black/90 rounded-lg px-3 py-1.5">🔊 Tap for sound</button></div>` : ''}
      <div class="flex flex-wrap items-end justify-between gap-3 mb-4"><div><h1 class="text-3xl font-extrabold tracking-tight">Shop</h1>
        <p class="text-slate-400 text-sm">Real items from members, shipped by the seller. Pay securely on Pass or Cash; sellers are paid after they ship with tracking.</p></div></div>
      ${subnav('/shop')}
      ${cfg.sellingOpen ? '' : notice('🛍 <b>Selling opens soon.</b> You can browse and buy now.')}
      <div data-sponsor="shop_top" class="mb-4" hidden></div>
      <form id="sh-search" class="flex gap-2 mb-3"><input id="sh-q" type="search" placeholder="Search items" value="${esc(state.q)}" class="flex-1 min-w-0 bg-dark-900 border border-dark-700 rounded-lg px-3 py-2">
        <select id="sh-sort" aria-label="Sort" class="bg-dark-900 border border-dark-700 rounded-lg px-2 py-2 text-sm">
          ${[['newest', 'Newest'], ['price_low', 'Price: low'], ['price_high', 'Price: high'], ['popular', 'Most viewed']].map(([v, t]) => `<option value="${v}" ${state.sort === v ? 'selected' : ''}>${t}</option>`).join('')}</select></form>
      <div id="sh-cats" class="flex gap-2 scroll-x mb-3"></div>
      <label class="inline-flex items-center gap-2 text-sm text-slate-300 mb-4"><input id="sh-adult" type="checkbox" ${state.adult ? 'checked' : ''}> Show Adult items (18+, blurred until you tap)</label>
      <section id="sh-featured" class="hidden mb-4"></section>
      <section id="sh-sponsored" class="hidden mb-5"></section>
      <div id="sh-grid" class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3"></div>
      <div class="text-center mt-5"><button id="sh-more" class="hidden px-5 py-2 rounded-lg bg-dark-700 hover:bg-dark-600">Load more</button></div>`;
    POC.renderSponsors?.(root());
    const v = $('shop-explainer-video');
    if (v) {
      v.addEventListener('error', () => $('shop-explainer').remove());
      $('shop-explainer-sound').onclick = () => { v.muted = !v.muted; if (!v.muted) v.play().catch(() => {}); $('shop-explainer-sound').textContent = v.muted ? '🔊 Tap for sound' : '🔇 Mute'; };
    }
    const cats = ['', ...cfg.categories];
    const drawCats = () => { $('sh-cats').innerHTML = cats.map((c) => `<button type="button" class="chip ${state.category === c ? 'on' : ''}" data-cat="${esc(c)}">${c ? esc(c) : 'All'}</button>`).join(''); };
    drawCats();
    async function load(append) {
      const p = new URLSearchParams({ q: state.q, category: state.category, sort: state.sort, page: String(state.page) });
      if (state.adult) p.set('adult', '1');
      const r = await api('GET', '/api/shop/listings?' + p);
      const g = $('sh-grid');
      const html = r.listings.map(card).join('');
      if (append) g.insertAdjacentHTML('beforeend', html); else g.innerHTML = html || (POC.pop ? `<div class="col-span-full">${POC.pop.empty('🛍️', 'No items found yet.', 'Try another category, or check back soon.')}</div>` : '<p class="col-span-full text-slate-500 text-sm">No items found yet.</p>');
      $('sh-more').classList.toggle('hidden', !r.more);
      if (!append) loadSponsored().catch(() => {});
      history.replaceState(null, '', '/shop?' + new URLSearchParams(Object.entries({ q: state.q, category: state.category, sort: state.sort === 'newest' ? '' : state.sort }).filter(([, x]) => x)));
    }
    // Paid placements: "Featured shops" strip + up to 4 sponsored items, first page only, hidden while searching.
    async function loadSponsored() {
      const fs = $('sh-featured'), sp = $('sh-sponsored');
      if (state.q || state.page) { fs.classList.add('hidden'); sp.classList.add('hidden'); return; }
      const p = new URLSearchParams({ category: state.category });
      if (state.adult) p.set('adult', '1');
      const d = await api('GET', '/api/shop/sponsored?' + p);
      fs.innerHTML = d.shops.length ? `<div class="flex items-center gap-2 mb-2"><h2 class="font-bold">Featured shops</h2><span class="badge-soft">Sponsored</span></div>
        <div class="flex gap-2 scroll-x pb-1">${d.shops.map((x) => `<a href="/shop/${encodeURIComponent(x.username)}" data-featured-shop="${esc(x.username)}" class="shrink-0 flex items-center gap-2 rounded-2xl bg-dark-800 border border-amber-200/40 px-3 py-2 hover:border-amber-200/80 max-w-[15rem]">
          ${avatar(x, 'w-9 h-9 text-lg')}<span class="min-w-0"><span class="block font-bold truncate">$${esc(x.username)}${x.trusted ? ' ✓' : ''}</span><span class="block text-xs text-slate-400 truncate">${x.items} item${x.items === 1 ? '' : 's'}${x.headline ? ' · ' + esc(x.headline) : ''}</span></span></a>`).join('')}</div>` : '';
      fs.classList.toggle('hidden', !d.shops.length);
      sp.innerHTML = d.listings.length ? `<div class="flex items-center gap-2 mb-2"><h2 class="font-bold">Sponsored items</h2><span class="text-xs text-slate-400">Paid placement by sellers</span></div>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-3">${d.listings.map(card).join('')}</div>` : '';
      sp.classList.toggle('hidden', !d.listings.length);
    }
    $('sh-cats').onclick = (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; state.category = b.dataset.cat; state.page = 0; drawCats(); load(); };
    $('sh-search').onsubmit = (e) => { e.preventDefault(); state.q = $('sh-q').value.trim(); state.page = 0; load(); };
    $('sh-sort').onchange = () => { state.sort = $('sh-sort').value; state.page = 0; load(); };
    $('sh-adult').onchange = () => { state.adult = $('sh-adult').checked; localStorage.setItem('poc_shop_adult', state.adult ? '1' : '0'); state.page = 0; load(); };
    $('sh-more').onclick = () => { state.page += 1; load(true); };
    await load();
  }

  // ---------------- Item ----------------
  async function pageItem(id) {
    let r;
    try { r = await api('GET', `/api/shop/listings/${id}`); } catch (e) { root().innerHTML = subnav('') + notice(esc(e.message), 'warn'); return; }
    const l = r.listing;
    const paused = !!(await (POC.paymentsPausedReady || Promise.resolve(false))); // card payments paused (admin switch)
    document.title = `${l.title} · Shop · Pass or Cash`;
    const photos = l.photos.length ? l.photos : [{ url: '' }];
    const media = `<div class="relative aspect-square bg-black rounded-2xl overflow-hidden"><img id="it-main" src="${esc(photos[0].url)}" alt="" class="w-full h-full object-contain"></div>`;
    root().innerHTML = `${subnav('')}
      ${new URLSearchParams(location.search).get('canceled') ? notice('Checkout canceled. Nothing was charged.') : ''}
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div class="space-y-2 min-w-0">
          ${mediaBox(l, media, 'rounded-2xl')}
          <div class="flex gap-2 scroll-x">${l.photos.length > 1 ? l.photos.map((p, i) => `<button type="button" data-ph="${i}" class="w-16 h-16 shrink-0 rounded-lg overflow-hidden border border-dark-700">${mediaBox(l, `<img src="${esc(p.url)}" alt="" class="w-full h-full object-cover">`, 'w-full h-full')}</button>`).join('') : ''}</div>
          ${l.video ? mediaBox(l, `<video src="${esc(l.video.url)}" controls playsinline muted preload="metadata" class="w-full rounded-2xl bg-black max-h-[60vh]"></video>`, 'rounded-2xl') : ''}
        </div>
        <div class="space-y-4 min-w-0">
          <div><div class="flex flex-wrap gap-1 mb-2">${l.topItem ? '<span class="badge-top">🏆 Top Seller</span>' : ''}${l.adult ? '<span class="badge-soft">🔞 Adult · 18+</span>' : ''}<span class="badge-soft">${esc(l.category)}</span><span class="badge-soft">${esc(l.condition)}</span></div>
            <h1 id="it-title" class="text-2xl sm:text-3xl font-extrabold leading-tight"></h1>
            <p class="text-3xl font-extrabold text-amber-200 mt-2">${money(l.priceCents)}</p>
            <p class="text-sm text-slate-300">${l.shippingCents ? money(l.shippingCents) + ' shipping' : 'Free shipping'} · ${l.shipsIntl ? 'Ships to the US and select countries' : 'Ships within the US'} · ${l.soldOut ? '<b class="text-rose-300">Sold out</b>' : `${l.quantity} available`}</p></div>
          ${l.isMine ? `<div class="rounded-xl bg-dark-800 border border-dark-700 p-4 text-sm space-y-2">
              <p>This is your listing. <a class="underline font-semibold" href="/shop/sell?edit=${l.id}">Edit it</a>${l.hidden ? ' · <span class="text-amber-200">Hidden while under review</span>' : ''}</p>
              <div id="it-boost" class="border-t border-dark-700 pt-2 space-y-1.5"><p class="font-semibold">🚀 Boost this item <span class="badge-soft">Sponsored</span></p>
                <p class="text-xs text-slate-400">Shows in the Sponsored row at the top of the Shop and on the View Board.</p><div id="it-boost-body" class="space-y-1.5"></div></div></div>`
            : `<div class="rounded-2xl bg-dark-800 border border-dark-700 p-4 space-y-3">
              <div class="flex items-center gap-3"><label class="text-sm text-slate-300" for="it-qty">Quantity</label>
                <select id="it-qty" class="bg-dark-900 border border-dark-700 rounded-lg px-2 py-1.5">${Array.from({ length: Math.max(1, Math.min(l.quantity, cfg.buyQtyMax)) }, (_, i) => `<option>${i + 1}</option>`).join('')}</select>
                <span id="it-total" class="ml-auto text-sm text-slate-300"></span></div>
              <button id="it-buy" class="match-btn w-full py-3 rounded-xl font-extrabold text-lg disabled:opacity-40" ${r.canBuy && !paused ? '' : 'disabled'}>${l.soldOut ? 'Sold out' : paused ? 'Checkout paused' : 'Buy now'}</button>
              ${paused ? POC.pausedBanner(true) : `<p id="it-buy-note" class="text-xs text-slate-400">${!cfg.stripeEnabled ? 'Payments are coming soon.' : !r.loggedIn ? 'Log in to buy.' : 'Secure checkout by Stripe. You enter your shipping address at checkout. The seller is paid only after they ship with tracking (or you confirm you got it). Not shipped in ' + cfg.cancelAfterDays + ' days? Cancel for a full refund.'}</p>`}
            </div>`}
          <a href="/shop/${encodeURIComponent(l.seller.username)}" class="flex items-center gap-3 rounded-2xl bg-dark-800 border border-dark-700 p-3 hover:border-amber-200/60">${avatar(l.seller, 'w-11 h-11 text-xl')}
            <div class="min-w-0"><p class="font-bold truncate">$${esc(l.seller.username)}</p><div class="flex flex-wrap gap-1 mt-0.5">${(l.badges || []).map((b) => `<span class="badge-soft">${esc(b.label)}</span>`).join('')}</div></div><span class="ml-auto text-sm text-slate-400">Visit shop ›</span></a>
          <div><h2 class="font-bold mb-1">Description</h2><p id="it-desc" class="text-slate-300 whitespace-pre-line break-words text-sm leading-relaxed"></p></div>
          <div id="it-tags" class="flex flex-wrap gap-1"></div>
          ${l.isMine ? '' : `<div class="flex gap-4 text-xs text-slate-400"><button id="it-report" type="button" class="underline">⚑ Report listing</button><button id="it-report-seller" type="button" class="underline">⚑ Report seller</button></div>`}
        </div>
      </div>`;
    $('it-title').textContent = l.title;
    if (l.isMine && $('it-boost-body')) {
      const ads = await loadAds();
      $('it-boost-body').innerHTML = boostStatus(ads.listingBoosts[l.id]) + boostButtons(ads, 'listing', l.id, l.status === 'active' && !l.hidden && !l.soldOut && !ads.suspended);
    }
    $('it-desc').textContent = l.description; // plain text: URLs are never turned into links
    $('it-tags').append(...l.tags.map((t) => el('span', 'badge-soft', '#' + t)));
    root().querySelectorAll('[data-ph]').forEach((b) => b.addEventListener('click', () => { $('it-main').src = l.photos[+b.dataset.ph].url; }));
    const total = () => { const q = +($('it-qty')?.value || 1); if ($('it-total')) $('it-total').textContent = `Total ${money(l.priceCents * q + l.shippingCents)}`; };
    $('it-qty')?.addEventListener('change', total); total();
    $('it-buy')?.addEventListener('click', async () => {
      if (paused) { toast(POC.pausedMessage?.() || 'Card payments are briefly paused.', false); return; }
      if (!cfg.loggedIn) { POC.openAuth?.('login'); return; }
      const b = $('it-buy'); b.disabled = true; b.textContent = 'Opening checkout…';
      try { const x = await api('POST', '/api/shop/checkout', { listingId: l.id, quantity: +$('it-qty').value }); location.href = x.url; }
      catch (e) { toast(e.message, false); b.disabled = false; b.textContent = 'Buy now'; }
    });
    if (!r.loggedIn && $('it-buy') && !paused) { $('it-buy').disabled = false; }
    $('it-report')?.addEventListener('click', async () => {
      if (!cfg.loggedIn) { POC.openAuth?.('login'); return; }
      const why = prompt('Why are you reporting this listing? (prohibited item, explicit photos, scam, other)');
      if (why === null) return;
      try { const x = await api('POST', `/api/shop/listings/${l.id}/report`, { reason: why }); toast(x.already ? 'You already reported this listing.' : 'Thanks. We got your report.'); } catch (e) { toast(e.message, false); }
    });
    $('it-report-seller')?.addEventListener('click', () => reportSeller(l.seller.username, { listingId: l.id }));
  }

  // ---------------- Storefront renderer (also used by the editor's live preview and the profile Shop tab) ----------------
  const fontLoaded = new Set();
  function loadFont(key) {
    const f = cfg?.themeOptions?.fonts?.[key] || (window.ShopTheme && ShopTheme.FONTS[key]);
    if (!f || !f.google || fontLoaded.has(key)) return;
    fontLoaded.add(key);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${f.google}&display=swap`; // fixed per font key, never user text
    document.head.appendChild(link);
  }
  function renderStore(container, data, opts = {}) {
    const T = window.ShopTheme;
    const t = T.validateTheme(data.theme || {}, { strict: false }); // the browser re-applies the same whitelist before drawing
    const s = el('div', `store shape-${t.buttonShape} card-${t.cardStyle} layout-${t.layout} pat-${t.pattern}${t.entrance && !opts.noAnim ? ' entrance' : ''}`);
    s.style.setProperty('--st-bg', t.colors.bg); s.style.setProperty('--st-text', t.colors.text); s.style.setProperty('--st-accent', t.colors.accent);
    s.style.setProperty('--st-btn', t.colors.button); s.style.setProperty('--st-btn-text', T.buttonTextColor(t.colors.button));
    s.style.setProperty('--st-font', T.FONTS[t.font].stack); loadFont(t.font);
    if (t.announcement) s.append(el('div', 'st-announce', t.announcement));
    const banner = el('div', 'st-banner');
    if (t.banner.type === 'image' && data.bannerUrl) banner.style.backgroundImage = `url("${encodeURI(data.bannerUrl)}")`;
    else banner.style.background = T.BANNER_GRADIENTS[t.banner.type === 'gradient' ? t.banner.preset : 'sunset'];
    s.append(banner);
    const head = el('div', 'px-4 sm:px-6 pb-4 relative');
    let logo;
    if (t.logo === 'upload' && data.logoUrl) { logo = el('img', 'st-logo'); logo.src = data.logoUrl; logo.alt = ''; }
    else if (t.logo === 'none') logo = null;
    else if (data.seller.avatarUrl) { logo = el('img', 'st-logo'); logo.src = data.seller.avatarUrl; logo.alt = ''; }
    else logo = el('div', 'st-logo', data.seller.avatar || '🙂');
    if (logo) head.append(logo);
    const titleRow = el('div', 'flex flex-wrap items-center gap-2 mt-2');
    const h = el('h1', 'text-2xl sm:text-3xl font-extrabold tracking-tight st-accent', t.storeName || `$${data.seller.username}'s shop`);
    titleRow.append(h);
    if (t.showBadges) for (const b of data.badges || []) titleRow.append(el('span', 'st-badge', b.label));
    head.append(titleRow);
    if (t.storeName) head.append(el('p', 'text-sm st-muted', `$${data.seller.username}`));
    if (t.tagline) head.append(el('p', 'mt-1 font-medium', t.tagline));
    if (t.vibe) { const v = el('span', 'st-vibe mt-2'); v.innerHTML = '<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>'; v.append(document.createTextNode('Now playing: ' + t.vibe)); head.append(v); }
    const actions = el('div', 'flex flex-wrap gap-2 mt-3');
    if (opts.actions) opts.actions(actions);
    head.append(actions);
    s.append(head);
    t.stickers.forEach((st, i) => { const sp = el('span', 'st-sticker', st); sp.setAttribute('aria-hidden', 'true'); Object.assign(sp.style, [{ top: '12px', right: '16px' }, { top: '120px', left: '12px' }, { top: '60px', right: '38%' }][i]); s.append(sp); });
    const body = el('div', 'px-4 sm:px-6 pb-6');
    const listings = data.listings || [];
    const featured = data.featured || (t.featuredListingId ? listings.find((x) => x.id === t.featuredListingId) : null);
    const itemCard = (l, big) => {
      const a = el('a', 'st-card block');
      a.href = `/shop/item/${l.id}`;
      const img = photoOf(l) ? `<img src="${esc(photoOf(l))}" alt="" loading="lazy">` : '<div class="w-full h-full grid place-items-center text-4xl">📦</div>';
      a.innerHTML = `${mediaBox(l, img, 'st-img')}<div class="p-3 min-w-0"><p class="font-bold leading-snug ${big ? 'text-xl' : ''}" data-t></p>
        <p class="font-extrabold st-accent ${big ? 'text-2xl' : 'text-lg'}">${money(l.priceCents)}</p><p class="text-xs st-muted">${l.shippingCents ? '+ ' + money(l.shippingCents) + ' shipping' : 'Free shipping'}</p>
        ${l.topItem ? '<span class="badge-top inline-block mt-1">🏆 Top Seller</span>' : ''}</div>`;
      a.querySelector('[data-t]').textContent = l.title;
      return a;
    };
    if (featured) {
      body.append(el('p', 'text-xs font-extrabold uppercase tracking-widest st-muted mb-2', '★ Featured'));
      const f = itemCard(featured, true); f.classList.add('mb-5'); body.append(f);
    }
    const grid = el('div', 'st-grid');
    for (const l of listings.filter((x) => !featured || x.id !== featured.id)) grid.append(itemCard(l));
    if (!listings.length) grid.append(el('p', 'st-muted text-sm', opts.emptyText || 'No items for sale right now.'));
    body.append(grid);
    s.append(body);
    container.replaceChildren(s);
    return s;
  }
  POC.shopRenderStore = renderStore;
  POC.shopReportSeller = (u, o) => reportSeller(u, o);

  async function pageStore(username) {
    let d;
    try { d = await api('GET', `/api/shop/store/${encodeURIComponent(username)}`); } catch (e) { root().innerHTML = subnav('') + notice(esc(e.message), 'warn'); return; }
    document.title = `${d.theme.storeName || '$' + d.seller.username + "'s shop"} · Pass or Cash`;
    root().innerHTML = subnav('') + (d.seller.suspended ? notice('Selling suspended — under review. Your shop is hidden from buyers for now.', 'warn') : '') + '<div id="st-wrap"></div>';
    renderStore($('st-wrap'), d, {
      actions: (box) => {
        const prof = el('a', 'st-btn px-4 py-2 text-sm', 'Profile'); prof.href = `/u/${encodeURIComponent(d.seller.username)}`; box.append(prof);
        if (d.isMe) { const e = el('a', 'st-btn px-4 py-2 text-sm', '🎨 Design your store'); e.href = '/shop/sell?tab=design'; box.append(e); }
        else { const rb = el('button', 'px-3 py-2 text-xs underline st-muted', '⚑ Report seller'); rb.type = 'button'; rb.onclick = () => reportSeller(d.seller.username); box.append(rb); }
      }
    });
  }

  // ---------------- Board ----------------
  async function pageBoard() {
    const adult = localStorage.getItem('poc_board_adult') === '1';
    const b = await api('GET', '/api/shop/board' + (adult ? '?adult=1' : ''));
    root().innerHTML = `<h1 class="text-3xl font-extrabold tracking-tight mb-1">🏆 View Board</h1>
      <p class="text-slate-400 text-sm mb-4">Top items and most-viewed shops over the last ${b.days} days. Every Monday the #1 item's seller and the #1 most-viewed seller each win ${b.awardTokens} reward tokens.</p>
      ${subnav('/shop/board')}
      <label class="inline-flex items-center gap-2 text-sm text-slate-300 mb-4"><input id="bd-adult" type="checkbox" ${adult ? 'checked' : ''}> Include Adult items</label>
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section class="lg:col-span-2 min-w-0"><h2 class="text-xl font-bold mb-3">Top items (by purchases)</h2><ol id="bd-items" class="space-y-2"></ol></section>
        <section class="min-w-0"><h2 class="text-xl font-bold mb-3">Most-viewed shops</h2><ol id="bd-sellers" class="space-y-2"></ol>
          <h2 class="text-lg font-bold mt-6 mb-2">Recent winners</h2><ul id="bd-awards" class="space-y-1 text-sm text-slate-300"></ul></section>
      </div>`;
    $('bd-adult').onchange = () => { localStorage.setItem('poc_board_adult', $('bd-adult').checked ? '1' : '0'); pageBoard(); };
    const spon = (b.sponsored || []).map((l) => `<li><a href="/shop/item/${l.id}" data-sponsored="1" class="flex items-center gap-3 rounded-2xl bg-dark-800 border border-amber-200/50 p-2 hover:border-amber-200/80">
      <span class="sponsored-tag shrink-0 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-black/60 text-amber-100">Sponsored</span>
      ${mediaBox(l, photoOf(l) ? `<img src="${esc(photoOf(l))}" alt="" class="w-full h-full object-cover">` : '📦', 'w-14 h-14 rounded-lg overflow-hidden bg-dark-900 shrink-0')}
      <div class="min-w-0 flex-1"><p class="font-bold truncate">${esc(l.title)}</p><p class="text-xs text-slate-400 truncate">$${esc(l.seller.username)} · ${money(l.priceCents)}</p></div></a></li>`).join('');
    $('bd-items').innerHTML = spon + b.items.map((x) => `<li><a href="/shop/item/${x.listing.id}" class="flex items-center gap-3 rounded-2xl bg-dark-800 border border-dark-700 p-2 hover:border-amber-200/60">
      <span class="w-8 text-center text-xl font-extrabold ${x.rank <= 3 ? 'text-amber-200' : 'text-slate-400'}">${x.rank}</span>
      ${mediaBox(x.listing, photoOf(x.listing) ? `<img src="${esc(photoOf(x.listing))}" alt="" class="w-full h-full object-cover">` : '📦', 'w-14 h-14 rounded-lg overflow-hidden bg-dark-900 shrink-0')}
      <div class="min-w-0 flex-1"><p class="font-bold truncate">${esc(x.listing.title)}</p><p class="text-xs text-slate-400 truncate">$${esc(x.listing.seller.username)} · ${money(x.listing.priceCents)}</p></div>
      <div class="text-right shrink-0"><p class="font-extrabold">${x.purchases}</p><p class="text-[11px] text-slate-400">sold</p>${x.topSeller ? '<span class="badge-top">🏆 Top Seller</span>' : ''}</div></a></li>`).join('') || (spon ? '' : '<p class="text-slate-500 text-sm">No sales yet. Be the first!</p>');
    $('bd-sellers').innerHTML = b.sellers.map((x) => `<li><a href="/shop/${encodeURIComponent(x.seller.username)}" class="flex items-center gap-3 rounded-2xl bg-dark-800 border border-dark-700 p-2 hover:border-amber-200/60">
      <span class="w-7 text-center font-extrabold ${x.rank <= 3 ? 'text-amber-200' : 'text-slate-400'}">${x.rank}</span>${avatar(x.seller, 'w-9 h-9 text-lg')}
      <span class="font-semibold truncate flex-1">$${esc(x.seller.username)}${x.seller.trusted ? ' ✓' : ''}</span><span class="text-sm text-slate-300 shrink-0">👁 ${x.views}</span></a></li>`).join('') || '<p class="text-slate-500 text-sm">No shop views yet.</p>';
    $('bd-awards').innerHTML = b.recentAwards.map((a) => `<li>Week of ${esc(a.week)}: <b>$${esc(a.username)}</b> — ${a.kind === 'top_item' ? 'top item' : 'most-viewed shop'}</li>`).join('') || '<li class="text-slate-500">First winners are announced Monday.</li>';
  }

  // ---------------- Orders ----------------
  async function pageOrders() {
    if (!cfg.loggedIn) { root().innerHTML = subnav('/shop/orders') + notice('<button type="button" id="o-login" class="underline font-semibold">Log in</button> to see your orders.'); $('o-login').onclick = () => POC.openAuth?.('login'); return; }
    const d = await api('GET', '/api/shop/orders');
    const tab = new URLSearchParams(location.search).get('tab') === 'sold' || (!d.bought.length && d.sold.length) ? 'sold' : 'bought';
    root().innerHTML = `<h1 class="text-3xl font-extrabold tracking-tight mb-3">My orders</h1>${subnav('/shop/orders')}
      ${new URLSearchParams(location.search).get('paid') ? notice('✅ Payment received. The seller has been told to ship your item. Your money is held until it ships with tracking.') : ''}
      <div class="flex gap-2 mb-4"><button data-tab="bought" class="chip ${tab === 'bought' ? 'on' : ''}">Bought (${d.bought.length})</button><button data-tab="sold" class="chip ${tab === 'sold' ? 'on' : ''}">Sold (${d.sold.length})</button></div>
      <div id="o-list" class="space-y-3"></div>`;
    root().querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { history.replaceState(null, '', '/shop/orders?tab=' + b.dataset.tab); pageOrders(); });
    const list = tab === 'sold' ? d.sold : d.bought;
    $('o-list').innerHTML = list.map((o) => orderCard(o, d)).join('') || `<p class="text-slate-500 text-sm">${tab === 'sold' ? 'No sales yet.' : 'No orders yet. <a class="underline" href="/shop">Browse the shop</a>.'}</p>`;
    bindOrders(list);
  }
  function orderCard(o, d) {
    const other = o.role === 'seller' ? o.buyer : o.seller;
    const addr = o.shipTo?.address || {};
    const tone = o.status === 'refunded' ? 'text-slate-400' : o.status === 'disputed' ? 'text-rose-300' : o.status === 'paid' ? 'text-amber-200' : 'text-emerald-300';
    const tracking = o.tracking ? `<p class="text-sm">📦 ${esc(o.carrier === 'Other' ? o.carrierOther : o.carrier)} <span class="font-mono select-all">${esc(o.tracking)}</span></p>` : '';
    const sellerBox = o.role === 'seller' ? `<div class="text-sm text-slate-300 space-y-0.5">
        <p>Item ${money(o.subtotalCents)} + shipping ${money(o.shippingCents)} − ${o.feePercent}% fee ${money(o.feeCents)} = <b>you get ${money(o.payoutCents)}</b></p>
        <p class="${o.payoutReleased ? 'text-emerald-300 font-semibold' : 'text-amber-200'}">${esc(o.payoutText)}</p>
        ${o.status !== 'refunded' ? `<details class="mt-1"><summary class="cursor-pointer text-slate-400">Ship to</summary><p class="mt-1 whitespace-pre-line" data-addr></p></details>` : ''}
        ${o.oversold ? '<p class="text-rose-300">⚠ This sold more than you had in stock. Refund it if you can’t ship.</p>' : ''}</div>` : `<p class="text-sm ${o.payoutReleased ? 'text-slate-400' : 'text-amber-200'}">${o.status === 'paid' ? 'Your payment is held until the seller ships with tracking.' : esc(o.payoutText)}</p>`;
    const acts = [];
    if (o.role === 'seller') {
      if (o.status === 'paid') acts.push(`<form data-ship="${o.id}" class="flex flex-wrap gap-2 w-full"><select name="carrier" class="bg-dark-900 border border-dark-700 rounded-lg px-2 py-2 text-sm">${cfg.carriers.map((c) => `<option>${c}</option>`).join('')}</select>
          <input name="other" placeholder="Carrier name" class="hidden w-32 bg-dark-900 border border-dark-700 rounded-lg px-2 py-2 text-sm"><input name="tracking" required placeholder="Tracking number" class="flex-1 min-w-[10rem] bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm font-mono">
          <button class="match-btn px-4 py-2 rounded-lg font-bold text-sm">Mark shipped & get paid</button></form>`);
      if (o.canHandoff) acts.push(`<button data-act="handoff" data-id="${o.id}" class="px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-sm font-semibold">Mark delivered / handed off (no tracking)</button>`);
      if (['failed', 'blocked'].includes(o.payoutStatus) && o.status !== 'refunded') acts.push(`<button data-act="retry-payout" data-id="${o.id}" class="px-3 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 text-sm">Retry payout</button>`);
      if (!['refunded', 'disputed'].includes(o.status)) acts.push(`<button data-act="refund" data-id="${o.id}" class="px-3 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 text-sm">Refund buyer</button>`);
    } else {
      if (['paid', 'shipped'].includes(o.status)) acts.push(`<button data-act="received" data-id="${o.id}" class="px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-sm font-semibold">Received — release payment</button>`);
      if (o.status === 'paid' && !o.buyerTrusted && !o.payoutReleased && o.seller?.trusted) acts.push(`<button data-act="trust" data-id="${o.id}" class="px-3 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 text-sm">I trust this seller — release payment</button>`);
      if (o.buyerTrusted && !o.payoutReleased && o.status === 'paid') acts.push('<span class="text-xs text-slate-400 self-center">You trust this seller on this order: they can hand it off without tracking.</span>');
      if (o.canCancel) acts.push(`<button data-act="cancel" data-id="${o.id}" class="px-3 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-sm font-semibold">Not shipped — cancel for a full refund</button>`);
      else if (o.status === 'paid' && !o.buyerTrusted) acts.push(`<span class="text-xs text-slate-400 self-center">Not shipped by ${esc(new Date(o.canCancelAt).toLocaleDateString())}? You can cancel for a full refund.</span>`);
      acts.push(`<button data-report="${esc(o.seller.username)}" data-order="${o.id}" class="px-3 py-2 text-xs underline text-slate-400">⚑ Report seller</button>`);
    }
    const msg = o.friends ? `<a href="/messages/${encodeURIComponent(other.username)}" class="text-sm underline">Message $${esc(other.username)}</a>`
      : `<button data-msgs="${o.id}" class="text-sm underline">Messages about this order</button>`;
    return `<article class="rounded-2xl bg-dark-800 border border-dark-700 p-4 space-y-2" data-order-card="${o.id}">
      <div class="flex items-start gap-3"><a href="/shop/item/${o.listingId}" class="min-w-0 flex-1"><p class="font-bold truncate" data-title></p>
        <p class="text-xs text-slate-400">Order ${esc(o.ref)} · ${esc(new Date(o.createdAt).toLocaleDateString())} · ${o.quantity} × ${money(o.unitCents)} · total ${money(o.totalCents)}</p></a>
        <span class="text-sm font-bold ${tone} text-right">${esc(o.statusText)}</span></div>
      <div class="flex items-center gap-2 text-sm">${avatar(other, 'w-6 h-6 text-sm')}<span>${o.role === 'seller' ? 'Buyer' : 'Seller'} $${esc(other.username)}${o.role === 'buyer' && o.seller.trusted ? ' · Trusted seller ✓' : ''}</span></div>
      ${tracking}${sellerBox}
      <div class="flex flex-wrap gap-2 pt-1">${acts.join('')}</div>
      <div>${msg}<div data-thread="${o.id}" class="hidden mt-2"></div></div>
    </article>`;
  }
  const CONFIRM = {
    received: 'Release payment to the seller now? Only do this once you have the item (or are sure it is on its way). This ends your 7-day cancel option.',
    trust: 'Trust this seller and let them hand the item off without a tracking number?\n\nYou give up tracking protection and the 7-day cancel for this order. The seller can then mark it delivered, which releases your payment to them.',
    cancel: 'Cancel this order? You get a full refund to your card.',
    refund: 'Refund the buyer in full? If you were already paid, that payout is taken back first.',
    handoff: 'Mark this order delivered/handed off without tracking? This releases your payout.'
  };
  function bindOrders(list) {
    const reload = () => pageOrders();
    root().querySelectorAll('[data-order-card]').forEach((c) => {
      const o = list.find((x) => String(x.id) === c.dataset.orderCard);
      c.querySelector('[data-title]').textContent = o.title;
      const a = c.querySelector('[data-addr]');
      if (a) { const ad = o.shipTo.address || {}; a.textContent = [o.shipTo.name, ad.line1, ad.line2, [ad.city, ad.state, ad.postal_code].filter(Boolean).join(' '), ad.country].filter(Boolean).join('\n'); }
    });
    root().querySelectorAll('[data-ship]').forEach((f) => {
      const sel = f.querySelector('[name=carrier]'), other = f.querySelector('[name=other]');
      sel.onchange = () => other.classList.toggle('hidden', sel.value !== 'Other');
      f.onsubmit = async (e) => {
        e.preventDefault();
        const btn = f.querySelector('button'); btn.disabled = true;
        try {
          const r = await api('POST', `/api/shop/orders/${f.dataset.ship}/ship`, { carrier: sel.value, tracking: f.querySelector('[name=tracking]').value, carrierOther: other.value });
          toast(r.payout?.released ? `Shipped! Payout released: ${money(r.payout.amountCents)}` : r.payout?.blocked ? 'Shipped. Your payout is held while your account is reviewed.' : 'Shipped. ' + (r.payout?.error || 'Payout will be sent shortly.'));
          reload();
        } catch (err) { toast(err.message, false); btn.disabled = false; }
      };
    });
    root().querySelectorAll('[data-act]').forEach((b) => b.onclick = async () => {
      const act = b.dataset.act;
      if (CONFIRM[act] && !confirm(CONFIRM[act])) return;
      b.disabled = true;
      try {
        const r = await api('POST', `/api/shop/orders/${b.dataset.id}/${act}`, {});
        toast(act === 'trust' ? 'Saved. The seller can now hand it off without tracking.' : r.payout?.released ? 'Payment released to the seller.' : r.refunded ? 'Refunded.' : 'Done.');
        reload();
      } catch (err) { toast(err.message, false); b.disabled = false; }
    });
    root().querySelectorAll('[data-report]').forEach((b) => b.onclick = () => reportSeller(b.dataset.report, { orderId: +b.dataset.order }));
    root().querySelectorAll('[data-msgs]').forEach((b) => b.onclick = () => openThread(+b.dataset.msgs));
  }
  async function openThread(id) {
    const box = root().querySelector(`[data-thread="${id}"]`);
    box.classList.toggle('hidden');
    if (box.classList.contains('hidden')) return;
    const draw = async () => {
      const t = await api('GET', `/api/shop/orders/${id}/messages`);
      box.innerHTML = `<ul class="space-y-1 max-h-60 overflow-y-auto text-sm mb-2"></ul><form class="flex gap-2"><input maxlength="1000" placeholder="Write a message" class="flex-1 min-w-0 bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm"><button class="px-3 rounded-lg bg-indigo-600 text-sm">Send</button></form>`;
      const ul = box.querySelector('ul');
      for (const m of t.messages) { const li = el('li', ''); const b = el('b', '', '$' + m.from + ': '); li.append(b, document.createTextNode(m.text)); ul.append(li); }
      if (!t.messages.length) ul.append(el('li', 'text-slate-500', 'No messages yet.'));
      box.querySelector('form').onsubmit = async (e) => { e.preventDefault(); const i = box.querySelector('input'); try { await api('POST', `/api/shop/orders/${id}/messages`, { text: i.value }); draw(); } catch (err) { toast(err.message, false); } };
    };
    draw();
  }

  // ---------------- Sell (listings + store design) ----------------
  async function pageSell() {
    const q = new URLSearchParams(location.search);
    root().innerHTML = `<h1 class="text-3xl font-extrabold tracking-tight mb-3">Sell</h1>${subnav('/shop/sell')}<div id="sell-status"></div><div id="sell-body"></div>`;
    if (!cfg.loggedIn) { $('sell-status').innerHTML = notice('<button type="button" id="s-login" class="underline font-semibold">Log in</button> to sell.'); $('s-login').onclick = () => POC.openAuth?.('login'); return; }
    if (q.get('onboard') === 'done' || q.get('onboard') === 'refresh') { try { await api('POST', '/api/shop/seller/refresh', {}); await loadConfig(); } catch {} }
    const s = cfg.seller || {};
    const st = $('sell-status');
    if (s.suspended) st.innerHTML = notice('<b>Selling suspended — under review.</b> Your listings are hidden and any payouts are held while the Pass or Cash team reviews reports. Contact codingdonnell@gmail.com if you think this is a mistake.', 'warn');
    else if (!cfg.sellingOpen) st.innerHTML = notice('🛍 <b>Selling opens soon.</b> We’re finishing payment setup. You can still browse and buy.');
    else if (!cfg.member) {
      st.innerHTML = notice('Selling is for paid members. You can browse and buy now. <button type="button" id="s-upgrade" class="underline font-semibold">Upgrade to unlock</button> selling.');
      $('s-upgrade')?.addEventListener('click', () => POC.showUpgrade?.('sell'));
    }
    else if (!s.ready) {
      st.innerHTML = notice(`<p class="font-semibold mb-1">Get paid for what you sell</p><p class="text-slate-300 mb-3">Set up payouts with Stripe (our payment partner). It takes a few minutes: your name, date of birth, last 4 of SSN and a bank account. ${s.connected ? 'You started already. Finish where you left off.' : ''}</p>
        <button id="s-onboard" class="match-btn px-5 py-2 rounded-lg font-bold">${s.connected ? 'Continue seller setup' : 'Start selling'}</button>`);
      $('s-onboard').onclick = async () => {
        $('s-onboard').disabled = true;
        try { location.href = (await api('POST', '/api/shop/seller/onboard', {})).url; }
        catch (e) { if (e.data?.sellingOpensSoon) { await loadConfig(); pageSell(); return; } if (POC.handleGate?.(e.data)) { $('s-onboard').disabled = false; return; } toast(e.message, false); $('s-onboard').disabled = false; }
      };
    } else {
      st.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-4 text-sm"><span class="badge-soft">✅ Payouts set up</span>${s.trusted ? '<span class="badge-soft">Trusted seller ✓</span>' : ''}
        <button id="s-dash" class="underline text-slate-300">Payouts & bank (Stripe)</button><a class="underline text-slate-300" href="/shop/${encodeURIComponent(cfg.username)}">View my shop</a></div>`;
      $('s-dash').onclick = async () => { try { location.href = (await api('POST', '/api/shop/seller/dashboard', {})).url; } catch (e) { toast(e.message, false); } };
    }
    if (s.warned && !s.suspended) st.insertAdjacentHTML('beforeend', notice('⚠ The Pass or Cash team sent your shop a warning. Please review the marketplace rules in the <a class="underline" href="/terms#marketplace">Terms</a>.', 'warn'));
    const canSell = cfg.sellingOpen && cfg.member && s.ready && !s.suspended;
    const tab = q.get('tab') === 'design' ? 'design' : 'listings';
    $('sell-body').innerHTML = `<div class="flex gap-2 mb-4"><button data-stab="listings" class="chip ${tab === 'listings' ? 'on' : ''}">Listings</button><button data-stab="design" class="chip ${tab === 'design' ? 'on' : ''}">🎨 Design your store</button></div><div id="sell-tab"></div>`;
    $('sell-body').querySelectorAll('[data-stab]').forEach((b) => b.onclick = () => { history.replaceState(null, '', '/shop/sell' + (b.dataset.stab === 'design' ? '?tab=design' : '')); pageSell(); });
    if (tab === 'design') return designTab();
    return listingsTab(canSell, q.get('edit'));
  }

  function prohibitedHtml() {
    return `<details class="rounded-xl border border-rose-300/30 bg-rose-950/20 p-3 text-sm"><summary class="cursor-pointer font-semibold text-rose-200">Prohibited items (read before listing)</summary>
      <ul class="list-disc ml-5 mt-2 space-y-0.5 text-slate-300">${cfg.prohibited.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      <p class="mt-2 text-slate-400">Adult category: adult toys, novelties and lingerie are allowed (18+, US shipping only; fees are on the <a href="/#pricing" class="underline">Pricing</a> fine print). Photos must not be sexually explicit. No adult media or services of any kind.</p></details>`;
  }
  async function listingsTab(canSell, editId) {
    const box = $('sell-tab');
    const mine = (await api('GET', '/api/shop/my/listings')).listings;
    const ads = await loadAds();
    const editing = editId ? mine.find((l) => String(l.id) === String(editId)) : null;
    const f = editing || {};
    box.innerHTML = `${canSell ? `<form id="lf" class="rounded-2xl bg-dark-800 border border-dark-700 p-4 sm:p-5 space-y-3 mb-8">
      <div class="flex items-center justify-between"><h2 class="text-xl font-bold">${editing ? 'Edit listing' : 'New listing'}</h2>${editing ? '<a href="/shop/sell" class="text-sm underline text-slate-400">Cancel</a>' : ''}</div>
      ${editing ? '' : `<div class="rounded-xl bg-dark-900/60 border border-dark-700 p-3 space-y-2"><p class="text-sm font-semibold">Import from a link <span class="font-normal text-slate-400">(optional: paste your item from another site to fill this form)</span></p>
        <div class="flex gap-2"><input id="lf-url" type="url" inputmode="url" placeholder="https://…" class="flex-1 min-w-0 bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm"><button type="button" id="lf-import" class="px-3 rounded-lg bg-dark-700 hover:bg-dark-600 text-sm font-semibold">Import</button></div>
        <p id="lf-import-msg" class="text-xs text-slate-400">We copy the title, price, description and photos. Check everything before you list. Buyers can only buy here.</p></div>`}
      <label class="block text-sm font-semibold">Title<input id="lf-title" maxlength="${cfg.titleMax}" required class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal"></label>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <label class="text-sm font-semibold">Price ($)<input id="lf-price" type="number" inputmode="decimal" min="1" max="5000" step="0.01" required class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal"></label>
        <label class="text-sm font-semibold">Shipping ($)<input id="lf-ship" type="number" inputmode="decimal" min="0" max="500" step="0.01" required placeholder="0 = free" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal"></label>
        <label class="text-sm font-semibold">Quantity<input id="lf-qty" type="number" min="1" max="999" value="1" required class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal"></label>
        <label class="text-sm font-semibold">Condition<select id="lf-cond" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-2 py-2 font-normal">${cfg.conditions.map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>
      </div>
      <p id="lf-fee" class="text-xs text-emerald-300"></p>
      <div class="grid sm:grid-cols-2 gap-2">
        <label class="text-sm font-semibold">Category<select id="lf-cat" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-2 py-2 font-normal"><option value="">Choose…</option>${cfg.categories.map((c) => `<option>${esc(c)}</option>`).join('')}<option value="__new">+ Suggest a new category</option></select></label>
        <label id="lf-newcat-row" class="hidden text-sm font-semibold">New category<input id="lf-newcat" maxlength="30" placeholder="e.g. Plants" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal"><span class="block text-xs font-normal text-slate-400">Listed under Other until we approve it.</span></label>
      </div>
      <label class="block text-sm font-semibold">Labels <span class="font-normal text-slate-400">(optional, up to ${cfg.maxTags}, comma separated)</span><input id="lf-tags" placeholder="vintage, nintendo" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal"></label>
      <label class="block text-sm font-semibold">Description<textarea id="lf-desc" rows="5" maxlength="${cfg.descMax}" required class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal" placeholder="Size, brand, flaws, what's included, how you ship it"></textarea></label>
      <label id="lf-intl-row" class="flex items-center gap-2 text-sm"><input id="lf-intl" type="checkbox"> Also ship outside the US (Canada, UK, EU, Australia and a few more)</label>
      <div><p class="text-sm font-semibold mb-1">Photos <span class="font-normal text-slate-400">(at least 1, up to ${cfg.maxPhotos}; location data is removed)</span></p>
        <div id="lf-photos" class="flex flex-wrap gap-2"></div>
        <label class="inline-block mt-2 px-4 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 cursor-pointer text-sm font-semibold">Add photos<input id="lf-photo-in" type="file" accept="image/jpeg,image/png,image/webp" multiple class="hidden"></label></div>
      <div><p class="text-sm font-semibold mb-1">Promo video <span class="font-normal text-slate-400">(optional, up to 15 MB)</span></p><div id="lf-video" class="text-sm"></div>
        <label class="inline-block mt-1 px-4 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 cursor-pointer text-sm font-semibold">Add video<input id="lf-video-in" type="file" accept="video/mp4,video/webm,video/quicktime" class="hidden"></label>
        <label class="flex items-center gap-2 text-sm mt-1"><input id="lf-postvideo" type="checkbox"> Also post the video on my page</label></div>
      ${prohibitedHtml()}
      <label class="flex items-start gap-2 text-sm"><input id="lf-attest" type="checkbox" class="mt-1"> <span>I confirm this item is not on the prohibited list, the photos are not sexually explicit, I own it, and I will ship it myself with tracking. I'm responsible for the item, shipping and any taxes.</span></label>
      <p id="lf-msg" class="text-sm hidden"></p>
      <button id="lf-save" class="match-btn w-full sm:w-auto px-8 py-3 rounded-xl font-extrabold">${editing ? 'Save changes' : 'List item'}</button>
    </form>` : ''}
      <div id="spotlight" class="rounded-2xl bg-dark-800 border border-amber-200/40 p-4 mb-5 space-y-2">
        <div class="flex items-center gap-2"><h2 class="text-lg font-bold">🚀 Boost your sales</h2><span class="badge-soft">Sponsored ads</span></div>
        <p class="text-sm text-slate-300">Boost a listing to show it in the <b>Sponsored</b> row at the top of the Shop and on the View Board, or spotlight your shop in <b>Featured shops</b>. Ads are labeled “Sponsored”. Boosts pause while an item is sold out, removed or hidden; time isn’t paused or refunded.</p>
        ${boostStatus(ads.shopSpotlight)}
        ${ads.enabled ? (ads.canSpotlight ? boostButtons(ads, 'shop', null, true) : '<p class="text-xs text-slate-400">List an item to spotlight your shop.</p>') : boostButtons(ads, 'shop', null, false)}
      </div>
      <h2 class="text-xl font-bold mb-3">My listings (${mine.length})</h2><div id="my-list" class="space-y-2"></div>
      ${canSell ? '' : prohibitedHtml()}`;
    $('my-list').innerHTML = mine.map((l) => `<div class="rounded-2xl bg-dark-800 border border-dark-700 p-2" data-my-listing="${l.id}"><div class="flex items-center gap-3">
      <div class="w-14 h-14 rounded-lg overflow-hidden bg-dark-900 shrink-0">${photoOf(l) ? `<img src="${esc(photoOf(l))}" alt="" class="w-full h-full object-cover">` : ''}</div>
      <a href="/shop/item/${l.id}" class="min-w-0 flex-1"><p class="font-bold truncate">${esc(l.title)}</p><p class="text-xs text-slate-400">${money(l.priceCents)} · ${l.quantity} left · 👁 ${l.views || 0}${l.hidden ? ' · <span class="text-amber-200">hidden for review</span>' : ''}${l.proposedCategory ? ` · category “${esc(l.proposedCategory)}” pending` : ''}</p></a>
      ${canSell ? `<a href="/shop/sell?edit=${l.id}" class="text-sm underline">Edit</a>` : ''}<button data-del="${l.id}" class="text-sm underline text-rose-300">Remove</button></div>
      <div class="mt-2 pl-1 space-y-1.5">${boostStatus(ads.listingBoosts[l.id])}${boostButtons(ads, 'listing', l.id, l.status === 'active' && !l.hidden && !l.soldOut && !(cfg.seller || {}).suspended)}</div></div>`).join('') || '<p class="text-slate-500 text-sm">Nothing listed yet.</p>';
    $('my-list').querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (!confirm('Remove this listing?')) return; try { await api('DELETE', `/api/shop/listings/${b.dataset.del}`); pageSell(); } catch (e) { toast(e.message, false); } });
    if (!canSell) return;
    const media = { photos: (f.photos || []).map((p) => ({ id: p.id, url: p.url })), video: f.video ? { id: f.video.id, url: f.video.url } : null };
    const drawMedia = () => {
      $('lf-photos').innerHTML = media.photos.map((p, i) => `<div class="relative w-20 h-20 rounded-lg overflow-hidden border border-dark-700"><img src="${esc(p.url)}" alt="" class="w-full h-full object-cover">
        <button type="button" data-rm="${i}" class="absolute top-0.5 right-0.5 w-6 h-6 rounded-full bg-black/70 text-white text-sm" aria-label="Remove photo">×</button>${i === 0 ? '<span class="absolute bottom-0 left-0 right-0 text-[10px] text-center bg-black/60">Cover</span>' : ''}</div>`).join('');
      $('lf-photos').querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { media.photos.splice(+b.dataset.rm, 1); drawMedia(); });
      $('lf-video').innerHTML = media.video ? `<div class="flex items-center gap-2"><video src="${esc(media.video.url)}" muted playsinline class="w-28 rounded-lg bg-black"></video><button type="button" id="lf-vrm" class="underline text-slate-400">Remove video</button></div>` : '';
      $('lf-vrm')?.addEventListener('click', () => { media.video = null; drawMedia(); });
    };
    const fill = (x) => {
      if (x.title != null) $('lf-title').value = x.title;
      if (x.priceCents != null) $('lf-price').value = (x.priceCents / 100).toFixed(2);
      if (x.shippingCents != null) $('lf-ship').value = (x.shippingCents / 100).toFixed(2);
      if (x.quantity != null) $('lf-qty').value = x.quantity;
      if (x.condition) $('lf-cond').value = x.condition;
      if (x.category) $('lf-cat').value = x.category;
      if (x.tags) $('lf-tags').value = x.tags.join(', ');
      if (x.description != null) $('lf-desc').value = x.description;
      if (x.shipsIntl != null) $('lf-intl').checked = !!x.shipsIntl;
    };
    fill(f);
    if (f.proposedCategory) { $('lf-cat').value = '__new'; $('lf-newcat').value = f.proposedCategory; }
    const toCents = (v) => Math.round(parseFloat(String(v).replace(/[^0-9.]/g, '')) * 100);
    const fee = () => {
      const p = toCents($('lf-price').value), sh = toCents($('lf-ship').value) || 0, adult = $('lf-cat').value === 'Adult';
      $('lf-newcat-row').classList.toggle('hidden', $('lf-cat').value !== '__new');
      $('lf-intl-row').classList.toggle('opacity-40', adult); $('lf-intl').disabled = adult; if (adult) $('lf-intl').checked = false;
      if (!(p > 0)) { $('lf-fee').textContent = `Fee: ${cfg.feePercent}% of the item price (${cfg.adultFeePercent}% for Adult). Shipping is yours.`; return; }
      const pct = adult ? cfg.adultFeePercent : cfg.feePercent, feeC = Math.round(p * pct / 100);
      $('lf-fee').textContent = `Per item sold: ${money(p)} + ${money(sh)} shipping − ${pct}% fee ${money(feeC)} = you get ${money(p + sh - feeC)}, paid when you add tracking.`;
    };
    ['lf-price', 'lf-ship', 'lf-cat'].forEach((i) => $(i).addEventListener('input', fee)); $('lf-cat').addEventListener('change', fee); fee();
    drawMedia();
    const upload = async (file) => {
      const r = await fetch('/api/shop/media', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Upload failed.');
      return d;
    };
    const shrink = (file) => new Promise((res) => { // phone photos: resize to ≤1600 px JPEG before uploading
      if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 900 * 1024) return res(file);
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); c.toBlob((b) => { URL.revokeObjectURL(url); res(b ? new File([b], 'photo.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.86); };
      img.onerror = () => res(file); img.src = url;
    });
    $('lf-photo-in').onchange = async (e) => {
      for (const file of [...e.target.files].slice(0, cfg.maxPhotos - media.photos.length)) {
        try { const d = await upload(await shrink(file)); media.photos.push(d); drawMedia(); } catch (err) { toast(err.message, false); }
      }
      e.target.value = '';
    };
    $('lf-video-in').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      if (file.size > 15 * 1024 * 1024) { toast('Videos must be under 15 MB.', false); return; }
      try { $('lf-video').textContent = 'Uploading…'; media.video = await upload(file); } catch (err) { toast(err.message, false); }
      drawMedia(); e.target.value = '';
    };
    $('lf-import')?.addEventListener('click', async () => {
      const m = $('lf-import-msg'); m.textContent = 'Importing…'; $('lf-import').disabled = true;
      try {
        const r = await api('POST', '/api/shop/import', { url: $('lf-url').value });
        fill({ title: r.title, priceCents: r.priceCents, description: r.description });
        for (const img of r.images) if (media.photos.length < cfg.maxPhotos) media.photos.push(img);
        drawMedia(); fee();
        m.textContent = `Filled in ${[r.title && 'title', r.priceCents && 'price', r.description && 'description', r.images.length && r.images.length + ' photo(s)'].filter(Boolean).join(', ') || 'nothing (that page had no product info)'}. ${r.note || ''} Check everything, then pick a category and condition.`;
      } catch (err) { m.textContent = err.message; }
      $('lf-import').disabled = false;
    });
    $('lf').onsubmit = async (e) => {
      e.preventDefault();
      const msg = $('lf-msg'); msg.classList.add('hidden');
      const body = { title: $('lf-title').value, priceCents: toCents($('lf-price').value), shippingCents: toCents($('lf-ship').value || '0'), quantity: parseInt($('lf-qty').value, 10),
        condition: $('lf-cond').value, category: $('lf-cat').value === '__new' ? '' : $('lf-cat').value, newCategory: $('lf-cat').value === '__new' ? $('lf-newcat').value : '',
        tags: $('lf-tags').value.split(',').map((x) => x.trim()).filter(Boolean), description: $('lf-desc').value, shipsIntl: $('lf-intl').checked, attest: $('lf-attest').checked,
        postVideo: $('lf-postvideo').checked, mediaIds: [...media.photos.map((p) => p.id), ...(media.video ? [media.video.id] : [])] };
      $('lf-save').disabled = true;
      try {
        const r = await api(editing ? 'PUT' : 'POST', editing ? `/api/shop/listings/${editing.id}` : '/api/shop/listings', body);
        toast(r.proposedCategory ? `Listed! It shows under Other until “${r.proposedCategory}” is approved.` : editing ? 'Saved.' : 'Listed!');
        location.href = `/shop/item/${r.id}`;
      } catch (err) { msg.textContent = err.message; msg.className = 'text-sm text-rose-300'; $('lf-save').disabled = false; }
    };
  }

  // ---------------- Store design editor with live preview ----------------
  async function designTab() {
    const T = window.ShopTheme;
    const box = $('sell-tab');
    const d = await api('GET', '/api/shop/theme');
    const o = d.options;
    let theme = JSON.parse(JSON.stringify(d.theme));
    let bannerUrl = d.bannerUrl, logoUrl = d.logoUrl;
    const store = await api('GET', `/api/shop/store/${encodeURIComponent(cfg.username)}`).catch(() => ({ seller: { username: cfg.username }, listings: [], badges: [] }));
    const sw = (slot) => `<div class="flex flex-wrap items-center gap-2" data-slot="${slot}">${Object.entries(o.colorPresets[slot]).map(([k, hex]) => `<button type="button" class="swatch" title="${k}" data-color="${hex}" style="background:${hex}"></button>`).join('')}
      <label class="text-xs text-slate-400 flex items-center gap-1">Custom <input type="color" data-picker="${slot}" class="w-9 h-8 bg-transparent"></label></div>`;
    const seg = (key, list, labels = {}) => `<div class="flex flex-wrap gap-1.5" data-seg="${key}">${list.map((v) => `<button type="button" class="chip" data-v="${v}">${esc(labels[v] || v[0].toUpperCase() + v.slice(1))}</button>`).join('')}</div>`;
    box.innerHTML = `<div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <form id="te" class="min-w-0 space-y-4 rounded-2xl bg-dark-800 border border-dark-700 p-4 order-2 lg:order-1">
        <div class="flex items-center justify-between"><h2 class="text-xl font-bold">Design your store</h2><button type="button" id="te-reset" class="text-sm underline text-slate-400">Reset to default</button></div>
        <label class="block text-sm font-semibold">Store name<input id="te-name" maxlength="${o.textLimits.storeName}" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal" placeholder="$${esc(cfg.username)}'s shop"></label>
        <label class="block text-sm font-semibold">Tagline<input id="te-tag" maxlength="${o.textLimits.tagline}" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal" placeholder="Vintage finds, shipped fast"></label>
        <label class="block text-sm font-semibold">Announcement bar<input id="te-ann" maxlength="${o.textLimits.announcement}" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal" placeholder="Free shipping this weekend!"></label>
        <div><p class="text-sm font-semibold mb-1">Background</p>${sw('bg')}</div>
        <div><p class="text-sm font-semibold mb-1">Text</p>${sw('text')}</div>
        <div><p class="text-sm font-semibold mb-1">Accent</p>${sw('accent')}</div>
        <div><p class="text-sm font-semibold mb-1">Buttons</p>${sw('button')}</div>
        <p id="te-contrast" class="text-xs"></p>
        <div><p class="text-sm font-semibold mb-1">Button shape</p>${seg('buttonShape', o.buttonShapes)}</div>
        <div><p class="text-sm font-semibold mb-1">Font</p><select id="te-font" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-2 py-2">${Object.entries(o.fonts).map(([k, f]) => `<option value="${k}">${esc(f.name)}</option>`).join('')}</select></div>
        <div><p class="text-sm font-semibold mb-1">Banner</p><div class="grid grid-cols-4 gap-2" data-banner>${Object.entries(o.bannerGradients).map(([k, g]) => `<button type="button" data-grad="${k}" class="h-10 rounded-lg border-2 border-transparent" style="background:${g}" title="${k}"></button>`).join('')}</div>
          <div class="flex flex-wrap items-center gap-2 mt-2"><label class="px-3 py-1.5 rounded-lg bg-dark-700 hover:bg-dark-600 cursor-pointer text-sm">Upload banner image<input id="te-banner-in" type="file" accept="image/jpeg,image/png,image/webp" class="hidden"></label>
          <button type="button" id="te-banner-use" class="hidden text-sm underline">Use my banner image</button><span class="text-xs text-slate-400">JPEG/PNG/WebP up to 5 MB</span></div></div>
        <div><p class="text-sm font-semibold mb-1">Logo</p>${seg('logo', o.logos, { avatar: 'My profile picture', upload: 'Uploaded logo', none: 'No logo' })}
          <label class="inline-block mt-2 px-3 py-1.5 rounded-lg bg-dark-700 hover:bg-dark-600 cursor-pointer text-sm">Upload logo<input id="te-logo-in" type="file" accept="image/jpeg,image/png,image/webp" class="hidden"></label></div>
        <div><p class="text-sm font-semibold mb-1">Layout</p>${seg('layout', o.layouts, { big: 'Big cards' })}</div>
        <div><p class="text-sm font-semibold mb-1">Card style</p>${seg('cardStyle', o.cardStyles)}</div>
        <div><p class="text-sm font-semibold mb-1">Background pattern</p>${seg('pattern', o.patterns)}</div>
        <div><p class="text-sm font-semibold mb-1">Featured item</p><select id="te-feat" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-2 py-2"><option value="">None</option>${d.listings.map((l) => `<option value="${l.id}">${esc(l.title)}</option>`).join('')}</select></div>
        <div><p class="text-sm font-semibold mb-1">Stickers <span class="font-normal text-slate-400">(up to ${o.maxStickers})</span></p><div class="flex flex-wrap gap-1.5" id="te-stickers">${o.stickers.map((s2) => `<button type="button" class="chip text-lg" data-st="${s2}">${s2}</button>`).join('')}</div></div>
        <label class="block text-sm font-semibold">“Now playing” vibe<input id="te-vibe" maxlength="${o.textLimits.vibe}" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-normal" placeholder="Lo-fi beats 🎧"></label>
        <label class="flex items-center gap-2 text-sm"><input id="te-entrance" type="checkbox"> Animated entrance</label>
        <label class="flex items-center gap-2 text-sm"><input id="te-badges" type="checkbox"> Show my badges (Trusted, Top Seller, Fast Shipper)</label>
        <p id="te-msg" class="text-sm hidden"></p>
        <button class="match-btn w-full py-3 rounded-xl font-extrabold">Save design</button>
      </form>
      <div class="min-w-0 order-1 lg:order-2 lg:sticky lg:top-20 self-start"><p class="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">Live preview</p><div id="te-preview" class="max-h-[75vh] overflow-y-auto rounded-3xl"></div></div></div>`;
    const preview = () => {
      const c = T.contrast(theme.colors.text, theme.colors.bg), ac = T.contrast(theme.colors.accent, theme.colors.bg);
      const okT = c >= o.minTextContrast, okA = ac >= o.minAccentContrast;
      $('te-contrast').textContent = `Text contrast ${c.toFixed(1)}:1 ${okT ? '✓ readable' : `✗ needs ${o.minTextContrast}:1`} · Accent ${ac.toFixed(1)}:1 ${okA ? '✓' : `✗ needs ${o.minAccentContrast}:1`}`;
      $('te-contrast').className = 'text-xs ' + (okT && okA ? 'text-emerald-300' : 'text-rose-300');
      renderStore($('te-preview'), { ...store, theme, bannerUrl, logoUrl, featured: null }, { noAnim: false, emptyText: 'Your items will show here.' });
      // reflect selection state
      for (const slot of ['bg', 'text', 'accent', 'button']) box.querySelectorAll(`[data-slot="${slot}"] [data-color]`).forEach((b) => b.classList.toggle('on', b.dataset.color === theme.colors[slot]));
      for (const slot of ['bg', 'text', 'accent', 'button']) { const p = box.querySelector(`[data-picker="${slot}"]`); if (p) p.value = theme.colors[slot]; }
      box.querySelectorAll('[data-seg]').forEach((g) => g.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', theme[g.dataset.seg] === b.dataset.v)));
      box.querySelectorAll('[data-grad]').forEach((b) => b.style.borderColor = theme.banner.type === 'gradient' && theme.banner.preset === b.dataset.grad ? '#ffcf64' : 'transparent');
      $('te-banner-use').classList.toggle('hidden', !bannerUrl || theme.banner.type === 'image');
      box.querySelectorAll('[data-st]').forEach((b) => b.classList.toggle('on', theme.stickers.includes(b.dataset.st)));
    };
    const fillForm = () => {
      $('te-name').value = theme.storeName; $('te-tag').value = theme.tagline; $('te-ann').value = theme.announcement; $('te-vibe').value = theme.vibe;
      $('te-font').value = theme.font; $('te-feat').value = theme.featuredListingId || ''; $('te-entrance').checked = theme.entrance; $('te-badges').checked = theme.showBadges;
    };
    fillForm(); preview();
    for (const [id, key] of [['te-name', 'storeName'], ['te-tag', 'tagline'], ['te-ann', 'announcement'], ['te-vibe', 'vibe']]) $(id).addEventListener('input', () => { theme[key] = T.cleanText($(id).value, o.textLimits[key]); preview(); });
    $('te-font').onchange = () => { theme.font = $('te-font').value; preview(); };
    $('te-feat').onchange = () => { theme.featuredListingId = $('te-feat').value ? +$('te-feat').value : null; preview(); };
    $('te-entrance').onchange = () => { theme.entrance = $('te-entrance').checked; preview(); };
    $('te-badges').onchange = () => { theme.showBadges = $('te-badges').checked; preview(); };
    box.querySelectorAll('[data-slot] [data-color]').forEach((b) => b.onclick = () => { theme.colors[b.closest('[data-slot]').dataset.slot] = b.dataset.color; preview(); });
    box.querySelectorAll('[data-picker]').forEach((p) => p.addEventListener('input', () => { const h = T.hexOf(p.value); if (h) { theme.colors[p.dataset.picker] = h; preview(); } }));
    box.querySelectorAll('[data-seg] [data-v]').forEach((b) => b.onclick = () => { theme[b.closest('[data-seg]').dataset.seg] = b.dataset.v; preview(); });
    box.querySelectorAll('[data-grad]').forEach((b) => b.onclick = () => { theme.banner = { type: 'gradient', preset: b.dataset.grad }; preview(); });
    $('te-banner-use').onclick = () => { theme.banner = { type: 'image' }; preview(); };
    box.querySelectorAll('[data-st]').forEach((b) => b.onclick = () => {
      const s2 = b.dataset.st, i = theme.stickers.indexOf(s2);
      if (i >= 0) theme.stickers.splice(i, 1); else if (theme.stickers.length < o.maxStickers) theme.stickers.push(s2); else toast(`Up to ${o.maxStickers} stickers.`, false);
      preview();
    });
    const imgUpload = (input, which) => $(input).addEventListener('change', async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const r = await fetch(`/api/shop/theme/${which}`, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
        const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Upload failed.');
        if (which === 'banner') { bannerUrl = j.url; theme.banner = { type: 'image' }; } else { logoUrl = j.url; theme.logo = 'upload'; }
        preview(); toast('Uploaded. Save design to keep it.');
      } catch (err) { toast(err.message, false); }
      e.target.value = '';
    });
    imgUpload('te-banner-in', 'banner'); imgUpload('te-logo-in', 'logo');
    $('te-reset').onclick = async () => {
      if (!confirm('Reset your store design to the default?')) return;
      const r = await api('DELETE', '/api/shop/theme'); theme = r.theme; fillForm(); preview(); toast('Back to the default design.');
    };
    $('te').onsubmit = async (e) => {
      e.preventDefault();
      const m = $('te-msg'); m.classList.add('hidden');
      try { const r = await api('PUT', '/api/shop/theme', { theme }); theme = r.theme; preview(); m.textContent = 'Saved! Your shop page is updated.'; m.className = 'text-sm text-emerald-300'; }
      catch (err) { m.textContent = err.message; m.className = 'text-sm text-rose-300'; }
    };
  }

  // ---------------- Router ----------------
  async function route() {
    if (!root()) return;
    try { await loadConfig(); } catch (e) { root().innerHTML = notice(esc(e.message), 'warn'); return; }
    const p = location.pathname.replace(/\/+$/, '') || '/shop';
    let m;
    try {
      if (p === '/shop') await pageBrowse();
      else if (p === '/shop/sell') await pageSell();
      else if (p === '/shop/orders') await pageOrders();
      else if (p === '/shop/board') await pageBoard();
      else if ((m = /^\/shop\/item\/(\d+)$/.exec(p))) await pageItem(+m[1]);
      else if ((m = /^\/shop\/([A-Za-z0-9_.-]+)$/.exec(p))) await pageStore(decodeURIComponent(m[1]));
    } catch (e) { root().insertAdjacentHTML('afterbegin', notice(esc(e.message), 'warn')); }
  }
  POC.shopConfig = async () => cfg || loadConfig();
  window.addEventListener('poc:shop', () => { if (location.pathname === '/shop/orders') pageOrders(); });
  if (/^\/shop(\/|$)/.test(location.pathname)) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', route); else route(); }
})();
