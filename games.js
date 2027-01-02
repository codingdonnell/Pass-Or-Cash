// Pass or Cash games registry + the "🎮 Games ▾" menu. Loaded on every page with the site header (pop.js adds it).
//
// ADDING A GAME = ONE ENTRY in GAMES below. Fields:
//   id       short unique id ('cart-rush')
//   name     shown in the menu ('Cart Rush')
//   emoji    icon ('🛒')
//   path     where it lives ('/cart-rush'); a page under this path marks the game as current
//   tagline  one short line (keep it under ~60 characters)
//   badge    optional pill such as 'New' (or '' / leave out)
//   modes    optional sub-entries [{ name, emoji, path }], shown as chips under the game
//
// The desktop header gets one "🎮 Games ▾" button with an accessible dropdown; the phone menu (wallet.js) gets a
// collapsible "🎮 Games" section built from the same list via POC.gamesMenuSection().
(() => {
  const GAMES = [
    {
      id: 'cart-rush', name: 'Cart Rush', emoji: '🛒', path: '/cart-rush', badge: 'New',
      tagline: 'Hit the target total, guess prices or race the aisle',
      modes: [
        { name: 'Classic', emoji: '🛒', path: '/cart-rush?mode=classic' },
        { name: 'Price Guess', emoji: '🏷️', path: '/cart-rush?mode=guess' },
        { name: 'Aisle Racer', emoji: '🏁', path: '/cart-rush?mode=racer' },
      ],
    },
    {
      id: 'isekai', name: 'Isekai', emoji: '⚔️', path: '/game', badge: 'Online',
      tagline: 'A tiny online world: level up, pick skills, craft',
    },
    {
      id: 'farm', name: 'Glow Acres', emoji: '🌾', path: '/farm', badge: 'New',
      tagline: 'Grow crops, raise animals and build a glowing farm',
    },
    {
      id: 'pets', name: 'Pocket Pals', emoji: '🐾', path: '/pets', badge: 'New',
      tagline: 'Adopt, raise and pamper puppies, dragons and more',
    },
    {
      id: 'aethelgard', name: 'Aethelgard', emoji: '🏔️', path: '/aethelgard', badge: 'New',
      tagline: 'Explore a 3D open world: awaken, quest, delve a rift',
    },
    {
      id: 'tow', name: 'Tow Tycoon', emoji: '🚛', path: '/tow', badge: 'New',
      tagline: 'Run a 24/7 towing company: hook, haul, grow the fleet',
    },
    {
      id: 'ledger', name: 'Midnight Ledger', emoji: '🕵️', path: '/ledger', badge: 'New',
      tagline: 'Crack cases as a detective or run the city as a boss',
    },
    {
      id: 'fatespark', name: 'Fatespark', emoji: '🌟', path: '/fatespark', badge: 'New',
      tagline: 'Wake up in a random new life, grow up and build it in 3D',
    },
    {
      id: 'courthouse', name: 'Civic Hall', emoji: '⚖️', path: '/courthouse', badge: 'New',
      tagline: 'Run a county courthouse: dockets, judges, clerks',
    },
    {
      id: 'nails', name: 'Glossy Tips', emoji: '💅', path: '/nails', badge: 'New',
      tagline: 'Run a nail salon and design custom nail art',
    },
    {
      id: 'beauty-supply', name: 'Crown & Curl', emoji: '🛍️', path: '/beauty-supply', badge: 'New',
      tagline: 'Stock, price and grow a beauty supply store',
    },
  ];

  if (typeof module !== 'undefined' && module.exports) { module.exports = { GAMES }; return; } // node tests read the list
  window.POC = window.POC || {};
  POC.games = GAMES;
  if (window.__pocGamesMenu) return;
  window.__pocGamesMenu = true;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const here = (g) => location.pathname === g.path || location.pathname.startsWith(g.path + '/');
  const current = () => GAMES.find(here);

  const css = `
  .gm-wrap { display: inline-flex; position: relative; }
  .gm-btn { display: inline-flex; align-items: center; gap: .3rem; background: none; border: 0; padding: 0; color: inherit; font: inherit; cursor: pointer; white-space: nowrap; border-radius: .5rem; }
  .gm-btn:hover, .gm-btn[aria-expanded="true"], .gm-btn.gm-cur { color: #fff; }
  .gm-btn:focus-visible { outline: 2px solid #57d8ff; outline-offset: 3px; }
  .gm-caret { display: inline-block; font-size: .7em; opacity: .8; transition: transform .2s ease; }
  .gm-btn[aria-expanded="true"] .gm-caret { transform: rotate(180deg); }
  .gm-menu { position: fixed; z-index: 60; width: 340px; max-width: calc(100vw - 24px); max-height: calc(100vh - 90px); overflow-y: auto;
    padding: .5rem; border-radius: 1.1rem; color: #e9e3ff; font-size: .875rem; text-align: left;
    background: linear-gradient(150deg, rgba(74, 40, 110, .92), rgba(32, 18, 58, .94)); border: 1px solid rgba(255, 111, 181, .35);
    box-shadow: 0 0 0 1px rgba(87, 216, 255, .10) inset, 0 20px 50px rgba(8, 3, 22, .6), 0 0 34px rgba(255, 111, 181, .22), 0 0 60px rgba(87, 216, 255, .10);
    -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); animation: gmIn .16s ease-out; transform-origin: top center; }
  .gm-menu[hidden] { display: none !important; }
  @keyframes gmIn { from { opacity: 0; transform: translateY(-6px) scale(.98); } to { opacity: 1; transform: none; } }
  .gm-head { display: flex; align-items: center; justify-content: space-between; padding: .25rem .6rem .45rem; font-size: .7rem; letter-spacing: .12em; text-transform: uppercase; color: #c9b8ff; font-weight: 800; }
  .gm-head i { font-style: normal; height: 2px; flex: 1; margin-left: .6rem; border-radius: 2px; background: linear-gradient(90deg, #ff6fb5, #57d8ff 70%, transparent); opacity: .7; }
  .gm-game { border-radius: .85rem; }
  .gm-game + .gm-game { margin-top: .25rem; }
  .gm-item { display: flex; align-items: center; gap: .75rem; padding: .6rem .65rem; border-radius: .85rem; color: inherit; text-decoration: none; outline: none; transition: background .15s ease, box-shadow .15s ease; }
  .gm-item:hover, .gm-item:focus-visible, .gm-chip:hover, .gm-chip:focus-visible { background: rgba(255, 255, 255, .08); box-shadow: 0 0 0 1px rgba(87, 216, 255, .45) inset, 0 0 18px rgba(255, 111, 181, .25); }
  .gm-item[aria-current="page"] { background: rgba(255, 111, 181, .12); }
  .gm-emo { flex: none; display: grid; place-items: center; width: 2.6rem; height: 2.6rem; border-radius: .8rem; font-size: 1.35rem;
    background: radial-gradient(circle at 30% 25%, rgba(255, 255, 255, .22), transparent 60%), linear-gradient(135deg, rgba(255, 111, 181, .55), rgba(87, 216, 255, .45));
    box-shadow: 0 0 14px rgba(255, 111, 181, .35), inset 0 1px 0 rgba(255, 255, 255, .3); }
  .gm-txt { display: grid; min-width: 0; gap: .1rem; }
  .gm-name { display: flex; align-items: center; gap: .45rem; font-weight: 800; color: #fff; font-size: .95rem; }
  .gm-tag { color: #b9acd9; font-size: .78rem; line-height: 1.25; white-space: normal; }
  .gm-badge { display: inline-block; padding: .05rem .45rem; border-radius: 999px; font-size: .62rem; font-weight: 900; letter-spacing: .06em; text-transform: uppercase;
    color: #241438; background: linear-gradient(100deg, #ffcf64, #ff6fb5); box-shadow: 0 0 10px rgba(255, 111, 181, .45); }
  .gm-badge.b-online { background: linear-gradient(100deg, #57d8ff, #a78bfa); box-shadow: 0 0 10px rgba(87, 216, 255, .45); }
  .gm-modes { display: flex; flex-wrap: wrap; gap: .35rem; padding: 0 .65rem .55rem 4rem; }
  .gm-chip { display: inline-flex; align-items: center; gap: .25rem; padding: .28rem .6rem; border-radius: 999px; font-size: .74rem; font-weight: 700; color: #eadfff; text-decoration: none; outline: none;
    background: rgba(255, 255, 255, .06); border: 1px solid rgba(167, 139, 250, .35); transition: background .15s ease, box-shadow .15s ease; white-space: nowrap; }
  .gm-foot { padding: .5rem .65rem .2rem; font-size: .72rem; color: #9d90bf; border-top: 1px solid rgba(255, 255, 255, .07); margin-top: .35rem; }
  /* phone menu section */
  .gm-mm { border-radius: .6rem; }
  .gm-mm > summary { list-style: none; cursor: pointer; }
  .gm-mm > summary::-webkit-details-marker { display: none; }
  .gm-mm > summary .gm-caret { margin-left: auto; font-size: .8em; }
  .gm-mm[open] > summary .gm-caret { transform: rotate(180deg); }
  .gm-mm-list { display: grid; gap: .25rem; padding: .15rem .25rem .5rem .5rem; }
  .gm-mm-list .gm-item { padding: .55rem .6rem; }
  .gm-mm-list .gm-modes { padding-left: 3.85rem; }
  @media (prefers-reduced-motion: reduce) { .gm-menu { animation: none; } .gm-caret { transition: none; } }
  @media (max-width: 767.98px) { .gm-menu { -webkit-backdrop-filter: none; backdrop-filter: none; background: linear-gradient(150deg, #4a286e, #20123a); } }`;

  // One game's markup, shared by the desktop dropdown and the phone section. `role` adds menu roles for the dropdown.
  function gameHTML(g, menu) {
    const r = menu ? ' role="menuitem" tabindex="-1"' : '';
    const cur = here(g) ? ' aria-current="page"' : '';
    const badge = g.badge ? ` <span class="gm-badge b-${esc(String(g.badge).toLowerCase())}">${esc(g.badge)}</span>` : '';
    const modes = (g.modes || []).length
      ? `<div class="gm-modes"${menu ? ` role="group" aria-label="${esc(g.name)} modes"` : ''}>${g.modes.map((m) =>
        `<a class="gm-chip" href="${esc(m.path)}"${r} data-game="${esc(g.id)}" aria-label="${esc(g.name)}: ${esc(m.name)}"><span aria-hidden="true">${esc(m.emoji || '')}</span>${esc(m.name)}</a>`).join('')}</div>`
      : '';
    return `<div class="gm-game"${menu ? ' role="none"' : ''}><a class="gm-item" href="${esc(g.path)}"${r}${cur} data-game="${esc(g.id)}">`
      + `<span class="gm-emo" aria-hidden="true">${esc(g.emoji)}</span><span class="gm-txt"><span class="gm-name">${esc(g.name)}${badge}</span>`
      + `<span class="gm-tag">${esc(g.tagline || '')}</span></span></a>${modes}</div>`;
  }

  // Phone menu (wallet.js calls this while it draws #mobile-menu). `item` is the menu's own row class.
  let mmOpen = !!current();
  POC.gamesMenuSection = (item) => `<details class="gm-mm" id="mm-games"${mmOpen ? ' open' : ''}>`
    + `<summary class="${esc(item || '')}${current() ? ' text-white font-semibold' : ' text-slate-300'}" aria-controls="mm-games-list">🎮 Games <span class="gm-caret" aria-hidden="true">▾</span></summary>`
    + `<div class="gm-mm-list" id="mm-games-list">${GAMES.map((g) => gameHTML(g, false)).join('')}</div></details>`;
  document.addEventListener('toggle', (e) => { if (e.target && e.target.id === 'mm-games') mmOpen = e.target.open; }, true);

  function build() {
    const nav = document.querySelector('header nav');
    if (!nav || document.getElementById('games-btn')) return;
    const st = document.createElement('style'); st.id = 'gm-style'; st.textContent = css; document.head.appendChild(st);
    // Older per-game links (if a page still had them) fold into the menu.
    GAMES.forEach((g) => nav.querySelectorAll(`a[href="${g.path}"]`).forEach((a) => a.remove()));

    const wrap = document.createElement('div');
    wrap.className = 'gm-wrap';
    wrap.innerHTML = `<button type="button" id="games-btn" class="gm-btn hover:text-white transition${current() ? ' gm-cur text-white' : ''}" aria-haspopup="menu" aria-expanded="false" aria-controls="games-menu">`
      + `<span aria-hidden="true">🎮</span> Games <span class="gm-caret" aria-hidden="true">▾</span></button>`;
    const after = nav.querySelector('a[href="/live"]') || nav.querySelector('a[href="/reels"]');
    if (after) after.insertAdjacentElement('afterend', wrap); else nav.appendChild(wrap);
    const btn = wrap.firstElementChild;

    // The list lives on <body>: the header's backdrop blur would trap a fixed panel, and the nav stays one line wide.
    const menu = document.createElement('div');
    menu.id = 'games-menu'; menu.className = 'gm-menu'; menu.hidden = true;
    menu.setAttribute('role', 'menu'); menu.setAttribute('aria-labelledby', 'games-btn');
    menu.innerHTML = `<div class="gm-head" role="none">Play now<i></i></div>${GAMES.map((g) => gameHTML(g, true)).join('')}`
      + '<div class="gm-foot" role="none">Just for fun · play money only · more games coming</div>';
    document.body.appendChild(menu);
    const items = () => [...menu.querySelectorAll('[role="menuitem"]')];

    function place() {
      const r = btn.getBoundingClientRect(), w = menu.offsetWidth || 340;
      const hb = (btn.closest('header') || btn).getBoundingClientRect().bottom; // just under the header bar
      menu.style.top = Math.round(Math.max(r.bottom, hb) + 8) + 'px';
      menu.style.left = Math.round(Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2))) + 'px';
    }
    const isOpen = () => !menu.hidden;
    function open(focus) {
      if (!isOpen()) { menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); place(); }
      const list = items();
      if (focus === 'first') list[0]?.focus();
      else if (focus === 'last') list[list.length - 1]?.focus();
    }
    function close(focusBtn) {
      if (!isOpen()) return;
      menu.hidden = true; btn.setAttribute('aria-expanded', 'false');
      if (focusBtn) btn.focus();
    }
    POC.gamesMenu = { open, close, isOpen };

    // e.detail === 0: the click came from the keyboard (Enter / Space), so move focus into the list.
    btn.addEventListener('click', (e) => { e.stopPropagation(); isOpen() ? close() : open(e.detail === 0 ? 'first' : null); });
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); open('first'); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); open('last'); }
      else if (e.key === 'Escape' && isOpen()) { e.preventDefault(); close(true); }
    });
    menu.addEventListener('keydown', (e) => {
      const list = items(), i = list.indexOf(document.activeElement);
      const go = (n) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus(); };
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') go(i + 1);
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') go(i - 1);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(list.length - 1);
      else if (e.key === 'Escape') { e.preventDefault(); close(true); }
      else if (e.key === 'Tab') close(true); // focus returns to the button, then Tab carries on to the next header item
      else if (e.key === ' ' && document.activeElement?.matches('a[role="menuitem"]')) { e.preventDefault(); document.activeElement.click(); }
    });
    menu.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
    document.addEventListener('click', (e) => { if (isOpen() && !menu.contains(e.target) && !btn.contains(e.target)) close(); });
    addEventListener('resize', () => { if (isOpen()) { if (!btn.offsetParent) close(); else place(); } });
    addEventListener('scroll', () => { if (isOpen()) place(); }, { passive: true });
    POC.renderMobileMenu?.(); // the phone menu may have drawn before this file loaded
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
