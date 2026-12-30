// Sponsor banners (direct-sold ads managed at /admin). Any element with data-sponsor="home|live|shop_top" gets the
// active banner for that placement, labeled "Sponsored". The link goes through /api/sponsors/:id/click (counts the click,
// then redirects) and opens in a new tab with rel="sponsored noopener nofollow". Nothing shows when no banner is live.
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
    const label = document.createElement('div');
    label.textContent = 'Sponsored';
    label.style.cssText = 'font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#c7b9b2;margin:0 0 4px 2px';
    const a = document.createElement('a');
    a.href = b.clickUrl;
    a.target = '_blank';
    a.rel = 'sponsored noopener nofollow';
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
