// Pass or Cash "pop" layer, loaded on every page (in <head>, before the page's own scripts):
//   POC.fx    celebration effects (heart burst, token-coin burst, confetti, big cheer, counters that count up)
//   POC.pop   helpers (animated numbers, polished empty states, coin burst at an element, milestone confetti)
//   phone bottom tab bar (Home, Reels, + Post, Live, Profile), entrance animations as things scroll into view.
// Effects use transform/opacity only (cheap on phones) and are skipped when the visitor prefers reduced motion.
window.POC = window.POC || {};
(() => {
  const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Celebration effects ----------
  function fxCss() {
    if (document.getElementById('poc-fx-css')) return;
    const st = document.createElement('style'); st.id = 'poc-fx-css';
    st.textContent = `.poc-fx{position:fixed;pointer-events:none;z-index:120;will-change:transform,opacity}
      .poc-heart{font-size:96px;filter:drop-shadow(0 0 18px #ff6fb5) drop-shadow(0 0 40px rgba(255,111,181,.6));animation:pocHeart .9s cubic-bezier(.34,1.56,.64,1) forwards}
      @keyframes pocHeart{0%{transform:translate(-50%,-50%) scale(.2) rotate(-12deg);opacity:0}25%{transform:translate(-50%,-50%) scale(1.15) rotate(6deg);opacity:1}60%{transform:translate(-50%,-50%) scale(1) rotate(0);opacity:1}100%{transform:translate(-50%,-130%) scale(.9);opacity:0}}
      .poc-spark{width:10px;height:10px;border-radius:9999px;background:#ff6fb5;box-shadow:0 0 12px #ff6fb5;animation:pocSpark .7s ease-out forwards}
      @keyframes pocSpark{from{transform:translate(-50%,-50%);opacity:1}to{transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy))) scale(.3);opacity:0}}
      .poc-coin{width:30px;height:30px;border-radius:9999px;display:grid;place-items:center;font-size:15px;font-weight:900;color:#5b3a00;
        background:radial-gradient(circle at 35% 30%,#fff3b0,#ffcf64 45%,#e59a12);box-shadow:0 0 14px rgba(255,207,100,.9),inset 0 -2px 0 rgba(0,0,0,.2);
        animation:pocCoin 1.1s cubic-bezier(.2,.8,.3,1) forwards}
      @keyframes pocCoin{0%{transform:translate(-50%,-50%) scale(.4);opacity:0}15%{opacity:1}100%{transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy))) rotate(var(--r)) scale(1);opacity:0}}
      .poc-confetti{width:9px;height:14px;border-radius:2px;animation:pocConf var(--t) cubic-bezier(.15,.7,.35,1) forwards}
      @keyframes pocConf{0%{transform:translate(0,0) rotate(0);opacity:1}100%{transform:translate(var(--dx),var(--dy)) rotate(var(--r));opacity:0}}
      .poc-cheer{position:fixed;left:50%;top:22%;z-index:121;transform:translate(-50%,-50%);padding:14px 26px;border-radius:9999px;font-weight:900;font-size:22px;color:#241438;
        background:linear-gradient(100deg,#ff6fb5,#ffcf64 55%,#57d8ff);box-shadow:0 0 30px rgba(255,111,181,.65),0 0 60px rgba(87,216,255,.35);pointer-events:none;
        animation:pocCheer 2.4s cubic-bezier(.34,1.56,.64,1) forwards;white-space:nowrap;max-width:92vw;overflow:hidden;text-overflow:ellipsis}
      @keyframes pocCheer{0%{transform:translate(-50%,-50%) scale(.3);opacity:0}15%{transform:translate(-50%,-50%) scale(1.08);opacity:1}25%{transform:translate(-50%,-50%) scale(1)}80%{opacity:1}100%{transform:translate(-50%,-90%) scale(.95);opacity:0}}
      @media (max-width:480px){.poc-cheer{font-size:17px;padding:12px 18px}}
      @media (prefers-reduced-motion: reduce){.poc-cheer{animation:none;opacity:1}}`;
    document.head.appendChild(st);
  }
  const spawn = (cls, x, y, html, vars) => {
    const el = document.createElement('div'); el.className = 'poc-fx ' + cls; el.style.left = x + 'px'; el.style.top = y + 'px';
    if (html) el.innerHTML = html;
    for (const [k, v] of Object.entries(vars || {})) el.style.setProperty(k, v);
    document.body.appendChild(el); el.addEventListener('animationend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 3000);
    return el;
  };
  POC.fx = {
    reduced,
    heart(x, y) {
      if (reduced()) return; fxCss();
      spawn('poc-heart', x, y, '💖');
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; spawn('poc-spark', x, y, '', { '--dx': Math.cos(a) * 80 + 'px', '--dy': Math.sin(a) * 80 + 'px' }); }
    },
    coins(x, y, n = 12) {
      if (reduced()) return; fxCss();
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, d = 90 + Math.random() * 120;
        spawn('poc-coin', x, y, '¢', { '--dx': Math.cos(a) * d + 'px', '--dy': Math.sin(a) * d + 'px', '--r': (Math.random() * 720 - 360) + 'deg', 'animation-delay': (i * 25) + 'ms' });
      }
    },
    // Coin burst from the middle of an element (a Tip / Send button, a video).
    coinsAt(el, n) {
      if (!el || !el.getBoundingClientRect) return POC.fx.coins(innerWidth / 2, innerHeight / 2, n);
      const r = el.getBoundingClientRect();
      POC.fx.coins(r.left + r.width / 2, r.top + r.height / 2, n);
    },
    confetti(n = 70) {
      if (reduced()) return; fxCss();
      const colors = ['#ff6fb5', '#57d8ff', '#ffcf64', '#a78bfa', '#72e6a5', '#ffffff'];
      const w = innerWidth;
      for (let i = 0; i < n; i++) {
        const el = spawn('poc-confetti', w / 2 + (Math.random() - 0.5) * 80, innerHeight * 0.35, '', {
          '--dx': (Math.random() - 0.5) * w * 0.9 + 'px', '--dy': (Math.random() * 0.6 + 0.2) * innerHeight + 'px',
          '--r': (Math.random() * 900 - 450) + 'deg', '--t': (1.2 + Math.random() * 1.1) + 's' });
        el.style.background = colors[i % colors.length];
      }
    },
    cheer(text) {
      fxCss();
      const el = document.createElement('div'); el.className = 'poc-cheer'; el.setAttribute('role', 'status'); el.textContent = text;
      document.body.appendChild(el); setTimeout(() => el.remove(), reduced() ? 2200 : 2500);
    },
    // Count a number up/down to its new value (and bump the element); instant with reduced motion.
    count(el, to, fmt = String) {
      if (!el) return;
      const from = Number(el.dataset.v ?? to) || 0; el.dataset.v = to;
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
      if (reduced() || from === to) { el.textContent = fmt(to); return; }
      const half = !Number.isInteger(from) || !Number.isInteger(to); // token balances can be x.5
      const t0 = performance.now(), dur = 550;
      const step = (t) => {
        const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3), x = from + (to - from) * e;
        el.textContent = fmt(k >= 1 ? to : half ? Math.round(x * 2) / 2 : Math.round(x));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  };

  // ---------- Helpers ----------
  const fmtTok = (n) => { n = Number(n) || 0; return Number.isInteger(n) ? String(n) : n.toFixed(1); };
  POC.pop = {
    esc,
    stats: { entered: 0 },
    // Set a token balance with a count-up (first paint is instant).
    setNum(el, value, fmt = fmtTok) {
      if (!el) return;
      const v = Number(value) || 0;
      if (el.dataset.v === undefined) { el.dataset.v = v; el.textContent = fmt(v); return; }
      POC.fx.count(el, v, fmt);
    },
    // A friendly empty state: art, title, a line of help and an optional call to action (HTML).
    empty(icon, title, sub = '', cta = '') {
      return `<div class="pop-empty"><div class="pop-empty-art" aria-hidden="true">${icon}</div><p class="pop-empty-title">${esc(title)}</p>${sub ? `<p class="pop-empty-sub">${sub}</p>` : ''}${cta}</div>`;
    },
    // Milestones: confetti + a cheer. once = a key remembered on this device so it only fires the first time.
    celebrate(text, once) {
      if (once) { try { if (localStorage.getItem('poc_m_' + once)) return false; localStorage.setItem('poc_m_' + once, '1'); } catch {} }
      POC.fx.confetti(); POC.fx.cheer(text);
      return true;
    }
  };

  // ---------- Phone bottom tab bar ----------
  const NO_TABBAR = /^\/(admin|advertise\/status|game)/; // /game: full-screen Isekai, no tab bar or social overlays
  function tabbar() {
    if (NO_TABBAR.test(location.pathname) || document.getElementById('pop-tabbar') || !document.querySelector('header')) return;
    const nav = document.createElement('nav');
    nav.id = 'pop-tabbar'; nav.setAttribute('aria-label', 'Main');
    nav.innerHTML = `<a href="/" data-tab="home"><span class="ti" aria-hidden="true">🏠</span>Home</a>
      <a href="/reels" data-tab="reels"><span class="ti" aria-hidden="true">🎬</span>Reels</a>
      <a href="/post" data-tab="post" class="tb-post" aria-label="Post"><span class="plus" aria-hidden="true">＋</span><span class="sr-only">Post</span></a>
      <a href="/live" data-tab="live"><span class="ti" aria-hidden="true">🔴</span>Live</a>
      <a href="#" data-tab="profile"><span class="ti" aria-hidden="true">🙂</span>Profile<span class="tb-dot hidden" aria-hidden="true"></span></a>`;
    document.body.appendChild(nav);
    document.body.classList.add('pop-has-tabbar');
    const p = location.pathname;
    const cur = p === '/' ? 'home' : p.startsWith('/reels') ? 'reels' : p.startsWith('/live') ? 'live' : null;
    if (cur) nav.querySelector(`[data-tab="${cur}"]`).setAttribute('aria-current', 'page');
    nav.querySelector('[data-tab="profile"]').addEventListener('click', (e) => {
      if (POC.me) return;
      e.preventDefault();
      if (POC.openAuth) POC.openAuth('login');
    });
    nav.querySelector('[data-tab="post"]').addEventListener('click', (e) => {
      if (POC.me || !POC.openAuth) return;
      e.preventDefault(); POC.openAuth('signup');
    });
    syncTabbar();
  }
  function syncTabbar() {
    const nav = document.getElementById('pop-tabbar');
    if (!nav) return;
    const prof = nav.querySelector('[data-tab="profile"]');
    const me = POC.me;
    prof.href = me ? '/u/' + encodeURIComponent(me.username) : '#';
    const mine = me && decodeURIComponent(location.pathname).toLowerCase() === ('/u/' + me.username).toLowerCase();
    if (mine) prof.setAttribute('aria-current', 'page'); else if (prof.getAttribute('aria-current')) prof.removeAttribute('aria-current');
    const n = me ? (me.unreadMessages || 0) + (me.friendRequests || 0) : 0;
    const dot = prof.querySelector('.tb-dot'); dot.textContent = n > 99 ? '99+' : n; dot.classList.toggle('hidden', !n);
    prof.setAttribute('aria-label', n ? `Profile, ${n} new` : 'Profile');
  }
  document.addEventListener('poc:me', () => {
    syncTabbar();
    // Logged in after being sent to log in (e.g. tapping + Post while logged out): continue to where they were going.
    const next = new URLSearchParams(location.search).get('next');
    if (POC.me && next && /^\/[a-z0-9/_?=&%-]*$/i.test(next) && !sessionStorage.getItem('poc_next_done')) { sessionStorage.setItem('poc_next_done', '1'); location.href = next; }
  });
  // Calls and full-screen video hide the tab bar.
  POC.pop.immersive = (on) => document.body.classList.toggle('pop-immersive', !!on);

  // ---------- Entrance animations ----------
  const CANDIDATES = 'main > section, main > div > section, main .rounded-2xl, main .rounded-3xl, [data-post], .pop-empty, #pricing .rounded-2xl';
  const SKIP = '#r-feed, .reel, #call, #stage, #pop-tabbar, .fixed, [data-pop-skip]';
  let io = null; const seen = new WeakSet(); let batch = 0, batchT = 0;
  function watch(root) {
    if (!io) return;
    const els = [];
    if (root.matches?.(CANDIDATES)) els.push(root);
    root.querySelectorAll?.(CANDIDATES).forEach((e) => els.push(e));
    for (const el of els) {
      if (seen.has(el) || el.closest(SKIP)) continue;
      seen.add(el); io.observe(el);
    }
  }
  function entrance() {
    if (reduced() || !('IntersectionObserver' in window)) return;
    io = new IntersectionObserver((entries) => {
      const now = performance.now();
      if (now - batchT > 400) batch = 0;
      batchT = now;
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        if (e.target.parentElement?.closest('.pop-in')) continue; // its parent is already animating in
        e.target.style.setProperty('--pop-d', Math.min(batch++ * 55, 330) + 'ms');
        e.target.classList.add('pop-in'); POC.pop.stats.entered++;
        e.target.addEventListener('animationend', function done(ev) { if (ev.target === e.target) { e.target.classList.remove('pop-in'); e.target.removeEventListener('animationend', done); } });
      }
    }, { threshold: 0.08 });
    const main = document.querySelector('main') || document.body;
    watch(main);
    let pending = [], queued = false;
    new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach((n) => { if (n.nodeType === 1) pending.push(n); });
      if (pending.length && !queued) { queued = true; requestAnimationFrame(() => { queued = false; const list = pending; pending = []; list.forEach(watch); }); }
    }).observe(main, { childList: true, subtree: true });
  }

  // ---------- Milestones from the URL (back from checkout) ----------
  function urlMilestones() {
    const q = new URLSearchParams(location.search);
    if (q.get('paid') === 'join') setTimeout(() => POC.pop.celebrate('🎉 Welcome to the club!', 'join-paid'), 600);
    const auth = q.get('auth');
    if (auth === 'login' || auth === 'signup') setTimeout(() => { if (!POC.me) POC.openAuth?.(auth); }, 700);
  }

  // ---------- Installable app (PWA): service worker + "Install app" prompt ----------
  const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent || ''));
  const DISMISS = 'poc_install_dismissed';
  const dismissedRecently = () => { try { return Date.now() - Number(localStorage.getItem(DISMISS) || 0) < 14 * 864e5; } catch { return false; } };
  let deferred = null;
  POC.pop.canInstall = () => !!deferred;
  function installCard(ios) {
    if (document.getElementById('pop-install') || standalone()) return;
    const el = document.createElement('div');
    el.id = 'pop-install'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Install Pass or Cash');
    el.innerHTML = `<div class="pop-install-icon" aria-hidden="true"><img src="/icons/icon-192.png" alt="" width="44" height="44"></div>
      <div class="pop-install-text"><b>Install Pass or Cash</b><span>${ios ? 'Tap <b>Share</b> ⬆︎ then <b>Add to Home Screen</b>. On iPhone, paste links into + Post to share them here.'
        : 'One tap from your home screen, and <b>Share → Pass or Cash</b> from other apps.'}</span></div>
      ${ios ? '' : '<button type="button" class="pop-install-go pop-btn px-4 py-2 text-sm">Install</button>'}
      <button type="button" class="pop-install-x" aria-label="Not now">×</button>`;
    document.body.appendChild(el);
    el.querySelector('.pop-install-x').addEventListener('click', () => { try { localStorage.setItem(DISMISS, String(Date.now())); } catch {} el.remove(); });
    el.querySelector('.pop-install-go')?.addEventListener('click', async () => {
      if (!deferred) { el.remove(); return; }
      deferred.prompt();
      const choice = await deferred.userChoice.catch(() => ({}));
      deferred = null; el.remove();
      if (choice.outcome === 'accepted') POC.fx.cheer('📲 Installed! Share to Pass or Cash from any app');
    });
  }
  POC.pop.showInstall = installCard;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); deferred = e;
    if (!dismissedRecently() && !NO_TABBAR.test(location.pathname)) setTimeout(() => installCard(false), 2500);
  });
  window.addEventListener('appinstalled', () => { deferred = null; document.getElementById('pop-install')?.remove(); });
  function pwa() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }
    // iPhone / iPad Safari has no install prompt (and no Share Target): a one-time hint on the home page.
    if (isIOS() && !standalone() && location.pathname === '/' && !dismissedRecently()) setTimeout(() => installCard(true), 4000);
  }

  // Wave 1 social (bell, comments, follow, save, repost, @mentions) lives in social-ui.js, loaded on every page.
  function social() {
    if (NO_TABBAR.test(location.pathname) || document.getElementById('poc-social-js')) return;
    const s = document.createElement('script'); s.id = 'poc-social-js'; s.src = '/social-ui.js'; s.defer = true; document.head.appendChild(s);
    // Wave 2: stories ring / viewer / camera (stories-ui.js), search button, polls, scheduled lives (wave2-ui.js),
    // duets and stitches on /reels (duet-ui.js).
    const add = (id, src) => { const x = document.createElement('script'); x.id = id; x.src = src; x.defer = true; document.head.appendChild(x); };
    // Shared camera helpers (flip, errors, recorder mixer) for the story camera and duets: only some pages load cam.js
    // themselves, and without it the story / remix Flip button never showed.
    const camJs = () => { if (!(window.POC && POC.Cam) && !document.querySelector('script[src="/cam.js"]')) add('poc-cam-js', '/cam.js'); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', camJs); else camJs();
    add('poc-stories-js', '/stories-ui.js'); add('poc-wave2-js', '/wave2-ui.js');
    add('poc-wave3-js', '/wave3-ui.js'); // wave 3: verified ✓, upload nudity check, fan subscriptions, menu links
    if (location.pathname.startsWith('/reels')) add('poc-duet-js', '/duet-ui.js');
    add('poc-games-js', '/games.js'); // 🎮 Games ▾ header dropdown + phone menu section, from the one games registry
    add('poc-game-nav-js', '/game/nav.js'); // Isekai rank badge on player pages
  }
  social();
  // 📷 Camera (take a photo with the live camera) next to every photo upload: photo-cam.js, on every page.
  if (!document.getElementById('poc-photocam-js') && !(window.POC && POC.PhotoCam)) {
    const pc = document.createElement('script'); pc.id = 'poc-photocam-js'; pc.src = '/photo-cam.js'; pc.defer = true; document.head.appendChild(pc);
  }
  function ready() { tabbar(); entrance(); urlMilestones(); pwa(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
