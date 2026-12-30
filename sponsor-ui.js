// Sponsor banners (direct-sold ads managed at /admin). Any element with data-sponsor="home|live|shop_top" gets the
// active banner for that placement, labeled "Sponsored". The link goes through /api/sponsors/:id/click (counts the click,
// then redirects) and opens in a new tab with rel="sponsored noopener nofollow". Nothing shows when no banner is live.
// The "Sponsored" label links to /advertise.
window.POC = window.POC || {};
(() => {
  async function render(box, placement) {
    if (!box || box.dataset.sponsorDone) return;
    box.dataset.sponsorDone = '1';
    let b = null;
    try { b = (await (await fetch('/api/sponsors?placement=' + encodeURIComponent(placement), { cache: 'no-store' })).json()).banner; } catch { return; }
    if (!b) { box.hidden = true; return; }
    const wrap = document.createElement('div');
    wrap.className = 'poc-sponsor';
    wrap.style.cssText = 'max-width:100%;margin:0 auto';
    // "Sponsored" label; it links to /advertise so anyone can see how to advertise here.
    const label = document.createElement('div');
    label.className = 'poc-sponsor-label';
    label.style.cssText = 'display:flex;justify-content:space-between;gap:8px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#c7b9b2;margin:0 0 4px 2px';
    const tag = document.createElement('a');
    tag.href = '/advertise?placement=' + encodeURIComponent(placement);
    tag.textContent = 'Sponsored';
    tag.title = 'Advertise with us';
    tag.style.cssText = 'color:inherit;text-decoration:none';
    const more = document.createElement('a');
    more.href = tag.href;
    more.textContent = 'Advertise here';
    more.className = 'poc-advertise-link';
    more.style.cssText = 'color:inherit;opacity:.75;text-decoration:underline;font-weight:600;letter-spacing:.04em;text-transform:none';
    label.append(tag, more);
    const a = document.createElement('a');
    a.href = b.clickUrl;
    a.target = '_blank';
    a.rel = 'sponsored noopener nofollow';
    a.className = 'poc-sponsor-link';
    a.setAttribute('aria-label', 'Sponsored: ' + b.alt);
    a.style.cssText = 'display:block;border-radius:16px;overflow:hidden;border:1px solid rgba(255,219,154,.22);background:#1a0f2a';
    const img = document.createElement('img');
    img.src = b.imageUrl;
    img.alt = b.alt;
    img.loading = 'lazy';
    img.style.cssText = 'display:block;width:100%;height:auto;max-height:200px;object-fit:cover';
    a.appendChild(img);
    wrap.append(label, a);
    box.replaceChildren(wrap);
    box.hidden = false;
  }
  POC.renderSponsors = (root = document) => root.querySelectorAll('[data-sponsor]').forEach((el) => render(el, el.dataset.sponsor));
  const go = () => POC.renderSponsors();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
