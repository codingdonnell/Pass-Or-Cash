// Isekai mini-MMO, on every page (loaded by pop.js): adds "🎮 Isekai" (and "🛒 Cart Rush") to the header nav (the phone menu copies the
// header nav, so it shows there too) and, on player pages (/u/name), an Isekai rank badge next to the name.
(() => {
  if (window.__isekaiNav) return;
  window.__isekaiNav = true;
  function navLink() {
    const nav = document.querySelector('header nav');
    if (!nav || nav.querySelector('a[href="/game"]')) return;
    const a = document.createElement('a');
    a.href = '/game'; a.className = 'hover:text-white transition isekai-nav'; a.textContent = '🎮 Isekai';
    if (location.pathname.startsWith('/game')) a.classList.add('text-white');
    const after = nav.querySelector('a[href="/live"]') || nav.querySelector('a[href="/reels"]');
    if (after) after.insertAdjacentElement('afterend', a); else nav.appendChild(a);
    // 🛒 Cart Rush (/cart-rush): the arcade mini-game. Header icon from 1280px up, with its name from 1536px (the md/lg
    // header is full); the phone menu copies every header link each time it opens, so phones always see it.
    if (!nav.querySelector('a[href="/cart-rush"]')) {
      const c = document.createElement('a');
      c.href = '/cart-rush'; c.className = 'hover:text-white transition hidden xl:inline cartrush-nav'; c.title = 'Cart Rush'; c.setAttribute('aria-label', 'Cart Rush');
      c.innerHTML = '🛒<span class="hidden 2xl:inline"> Cart Rush</span>'; // icon only until 1536px, like 🔍 Explore
      a.insertAdjacentElement('afterend', c);
    }
  }
  async function badge() {
    const m = /^\/u\/([^/?#]+)/.exec(location.pathname);
    if (!m) return;
    let tries = 0;
    const name = decodeURIComponent(m[1]);
    const r = await fetch('/api/game/rank/' + encodeURIComponent(name)).then((x) => x.json()).catch(() => null);
    const c = r && r.character;
    if (!c) return;
    (function place() {
      const h = document.getElementById('p-name');
      if (!h || !h.textContent) { if (tries++ < 50) setTimeout(place, 120); return; }
      if (document.getElementById('isekai-badge')) return;
      const b = document.createElement('a');
      b.id = 'isekai-badge'; b.href = '/game';
      b.title = `${c.name} · Lv ${c.level} · ${c.title}${c.origin ? ' · ' + c.origin : ''}`;
      b.setAttribute('aria-label', 'Isekai ' + b.title);
      b.style.cssText = `display:inline-flex;align-items:center;gap:.35rem;padding:.15rem .6rem .15rem .2rem;border-radius:999px;font-size:.75rem;font-weight:800;color:#fff;text-decoration:none;
        background:linear-gradient(135deg, ${c.color}55, #0b1020cc);border:1px solid ${c.color};box-shadow:0 0 12px ${c.color}66;`;
      b.innerHTML = `<span style="display:grid;place-items:center;width:1.35rem;height:1.35rem;border-radius:999px;background:${c.color};color:#0b1020;font-weight:900">${c.rank}</span>🎮 Lv ${c.level}`;
      h.insertAdjacentElement('afterend', b);
    })();
  }
  const go = () => { navLink(); badge(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
