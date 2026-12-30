// Profile page "Shop" tab (/u/:username): a Posts | Shop switch above the posts, with the seller's themed storefront.
window.POC = window.POC || {};
(() => {
  const m = /^\/u\/([^/]+)\/?$/.exec(location.pathname);
  if (!m) return;
  const username = decodeURIComponent(m[1]);
  async function init() {
    const grid = document.getElementById('c-grid');
    const postsSection = grid && grid.closest('section');
    if (!postsSection || !POC.shopRenderStore) return;
    let d;
    try { const r = await fetch(`/api/shop/store/${encodeURIComponent(username)}`, { cache: 'no-store' }); if (!r.ok) return; d = await r.json(); } catch { return; }
    if (!d.listings.length && !d.isMe) return; // no shop yet: keep the page as it was
    await POC.shopConfig?.().catch(() => null);
    const bar = document.createElement('div');
    bar.className = 'mt-8 flex gap-2';
    bar.setAttribute('role', 'tablist');
    bar.innerHTML = `<button type="button" role="tab" data-ptab="posts" class="chip on">Posts</button><button type="button" role="tab" data-ptab="shop" class="chip">🛍 Shop${d.listings.length ? ` (${d.listings.length})` : ''}</button>`;
    const shop = document.createElement('section');
    shop.className = 'mt-4 hidden';
    shop.id = 'p-shop';
    postsSection.parentNode.insertBefore(bar, postsSection);
    postsSection.parentNode.insertBefore(shop, postsSection.nextSibling);
    postsSection.classList.remove('mt-8'); postsSection.classList.add('mt-4');
    let drawn = false;
    const show = (tab) => {
      bar.querySelectorAll('[data-ptab]').forEach((b) => { const on = b.dataset.ptab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
      postsSection.classList.toggle('hidden', tab !== 'posts');
      shop.classList.toggle('hidden', tab !== 'shop');
      if (tab === 'shop' && !drawn) {
        drawn = true;
        const wrap = document.createElement('div');
        shop.append(wrap);
        POC.shopRenderStore(wrap, d, {
          emptyText: d.isMe ? 'You have no items listed yet.' : 'No items for sale right now.',
          actions: (box) => {
            const a = document.createElement('a'); a.className = 'st-btn px-4 py-2 text-sm'; a.href = `/shop/${encodeURIComponent(d.seller.username)}`; a.textContent = 'Open full shop'; box.append(a);
            if (d.isMe) { const e = document.createElement('a'); e.className = 'st-btn px-4 py-2 text-sm'; e.href = '/shop/sell'; e.textContent = 'Sell an item'; box.append(e);
              const t = document.createElement('a'); t.className = 'st-btn px-4 py-2 text-sm'; t.href = '/shop/sell?tab=design'; t.textContent = '🎨 Design'; box.append(t); }
            else { const r = document.createElement('button'); r.type = 'button'; r.className = 'px-3 py-2 text-xs underline st-muted'; r.textContent = '⚑ Report seller'; r.onclick = () => POC.shopReportSeller?.(d.seller.username); box.append(r); }
          }
        });
      }
      history.replaceState(null, '', location.pathname + (tab === 'shop' ? '#shop' : ''));
    };
    bar.addEventListener('click', (e) => { const b = e.target.closest('[data-ptab]'); if (b) show(b.dataset.ptab); });
    if (location.hash === '#shop') show('shop');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
