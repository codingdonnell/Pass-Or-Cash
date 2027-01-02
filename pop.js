// Pass or Cash "pop" layer, loaded on every page (in <head>, before the page's own scripts):
//   POC.fx    celebration effects (heart burst, token-coin burst, confetti, big cheer, counters that count up)
//   POC.pop   helpers (animated numbers, polished empty states, coin burst at an element, milestone confetti)
//   phone bottom tab bar (Home, Reels, + Post, Live, Profile), entrance animations as things scroll into view.
// Effects use transform/opacity only (cheap on phones) and are skipped when the visitor prefers reduced motion.
window.POC = window.POC || {};
(() => {
  // pages of the social app (not the games) get the app-wide polish rules in pop.css
  if (!/^\/(game|aethelgard|farm|pets|tow|cart-rush)(\/|$)/.test(location.pathname)) document.documentElement.classList.add('pop-app');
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
    empty(art, title, sub = '', cta = '') {
      const ico = POC.pop.emojiIcon?.(art);
      return `<div class="pop-empty"><div class="pop-empty-art${ico ? ' pop-empty-svg' : ''}" aria-hidden="true">${ico ? POC.icon(ico, 44) : art}</div><p class="pop-empty-title">${esc(title)}</p>${sub ? `<p class="pop-empty-sub">${sub}</p>` : ''}${cta}</div>`;
    },
    // Milestones: confetti + a cheer. once = a key remembered on this device so it only fires the first time.
    celebrate(text, once) {
      if (once) { try { if (localStorage.getItem('poc_m_' + once)) return false; localStorage.setItem('poc_m_' + once, '1'); } catch {} }
      POC.fx.confetti(); POC.fx.cheer(text);
      return true;
    }
  };


  // ---------- SVG icons (one stroke set for UI chrome; emoji stay for content: reactions, stickers, captions) ----------
  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9v11a1 1 0 0 0 1 1H10v-6h4v6h3.5a1 1 0 0 0 1-1V9"/>',
    reels: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M3 8.5h18M8.5 3l2.5 5.5M14.5 3 17 8.5"/><path d="m10.2 12.2 4.6 2.8-4.6 2.8z" fill="currentColor"/>',
    live: '<circle cx="12" cy="12" r="2.6" fill="currentColor"/><path d="M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8M5.2 5.2a9.6 9.6 0 0 0 0 13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    bell: '<path d="M6 8.5a6 6 0 0 1 12 0c0 6.5 2.5 8.5 2.5 8.5h-17S6 15 6 8.5"/><path d="M10.2 20.5a2 2 0 0 0 3.6 0"/>',
    search: '<circle cx="11" cy="11" r="6.8"/><path d="m20 20-4.2-4.2"/>',
    settings: '<path d="M4 6.5h9M17 6.5h3M4 12h3M11 12h9M4 17.5h11M19 17.5h1"/><circle cx="15" cy="6.5" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17.5" r="2"/>',
    trophy: '<path d="M8 21h8M12 16.5V21M7 3.5h10V9a5 5 0 0 1-10 0z"/><path d="M17 5h3v1.5A3.5 3.5 0 0 1 16.6 10M7 5H4v1.5A3.5 3.5 0 0 0 7.4 10"/>',
    flame: '<path d="M12 21.5c3.9 0 6.8-2.6 6.8-6.6 0-3.8-2.6-6-3.8-9.4-1.6 1.6-2.2 3.2-2.3 4.9C11.2 9.2 10.1 7 10.3 3.6 6.9 5.7 5.2 10 5.2 14.9c0 4 2.9 6.6 6.8 6.6z"/>',
    sparkles: '<path d="M11 3.5 12.7 8l4.5 1.7-4.5 1.7L11 16l-1.7-4.6L4.8 9.7 9.3 8z"/><path d="m18.5 14 .8 2.1 2.2.9-2.2.8-.8 2.2-.9-2.2-2.1-.8 2.1-.9z"/>',
    trend: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    lock: '<rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
    message: '<path d="M20.5 11.6a8.3 8.3 0 0 1-12 7.4L3.5 20.5 5 15.8a8.3 8.3 0 1 1 15.5-4.2z"/>',
    clock: '<circle cx="12" cy="12" r="8.8"/><path d="M12 7v5.2l3.3 2"/>',
    image: '<rect x="3" y="3.5" width="18" height="17" rx="3.5"/><circle cx="8.8" cy="9.2" r="1.8"/><path d="m21 15.5-5-5-10.5 10"/>',
    camera: '<path d="M4 7.5h3.2L9 4.5h6l1.8 3H20a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.3" r="3.8"/>',
    chart: '<path d="M3.5 20.5h17"/><rect x="5" y="11" width="3.2" height="6.5" rx="1"/><rect x="10.4" y="5.5" width="3.2" height="12" rx="1"/><rect x="15.8" y="8.5" width="3.2" height="9" rx="1"/>',
    users: '<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20.5a6.5 6.5 0 0 1 13 0"/><path d="M15.8 4.6a3.6 3.6 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 6.3"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="16" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    heart: '<path d="M12 20.3s-7.3-4.5-9.3-9.2A5.1 5.1 0 0 1 12 6.2a5.1 5.1 0 0 1 9.3 4.9c-2 4.7-9.3 9.2-9.3 9.2z"/>',
    bag: '<path d="M5 8h14l-1.2 12.5a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z"/><path d="M9 10V6.5a3 3 0 0 1 6 0V10"/>',
    gamepad: '<path d="M7 7.5h10a5 5 0 0 1 4.9 6l-.6 3a2.6 2.6 0 0 1-4.4 1.3L14.6 16H9.4l-2.3 1.8a2.6 2.6 0 0 1-4.4-1.3l-.6-3a5 5 0 0 1 4.9-6z"/><path d="M7.5 10.5v3M6 12h3"/><circle cx="15.5" cy="11" r=".9" fill="currentColor"/><circle cx="17.5" cy="13" r=".9" fill="currentColor"/>',
    shield: '<path d="M12 3 19.5 6v5.8c0 4.4-3.2 8-7.5 9.2-4.3-1.2-7.5-4.8-7.5-9.2V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
    hashtag: '<path d="M5 9h15M4 15h15M10.5 3.5 8.5 20.5M15.5 3.5l-2 17"/>',
    video: '<rect x="2.5" y="6" width="13" height="12" rx="3"/><path d="m15.5 10.5 6-3.5v10l-6-3.5z"/>',
    play: '<path d="M7.5 4.8v14.4a.8.8 0 0 0 1.2.7l11.5-7.2a.8.8 0 0 0 0-1.4L8.7 4.1a.8.8 0 0 0-1.2.7z" fill="currentColor"/>',
    star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8L3.5 9.7l5.9-.8z"/>',
    gift: '<rect x="3.5" y="8" width="17" height="4.5" rx="1"/><path d="M5 12.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7.5M12 8v13M12 8S10.7 3.5 8 3.5a2.2 2.2 0 0 0 0 4.5M12 8s1.3-4.5 4-4.5a2.2 2.2 0 0 1 0 4.5"/>',
    inbox: '<path d="M3.5 13.5h5l1.5 2.5h4l1.5-2.5h5"/><path d="M5.8 5.2 3.5 13.5V19a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1v-5.5l-2.3-8.3a1 1 0 0 0-1-.7H6.8a1 1 0 0 0-1 .7z"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    wave: '<path d="M7 11.5V6.5a1.5 1.5 0 0 1 3 0v4M10 10V4.5a1.5 1.5 0 0 1 3 0V10M13 10V5.5a1.5 1.5 0 0 1 3 0v6M16 9.5a1.5 1.5 0 0 1 3 0v4.5a7 7 0 0 1-7 7h-.5a6.5 6.5 0 0 1-5.4-2.9L3.4 14a1.6 1.6 0 0 1 2.5-2l1.1 1"/>',
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
    tag: '<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.2 6.2a1.5 1.5 0 0 1-2.1 0z"/><circle cx="8" cy="8" r="1.4" fill="currentColor"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
    micoff: '<path d="M15 9.5V6a3 3 0 0 0-5.8-1.1M9 9v2a3 3 0 0 0 4.6 2.5"/><path d="M5.5 11a6.5 6.5 0 0 0 10.7 5M18.5 11a6.4 6.4 0 0 1-.6 2.7M12 17.5V21M3.5 3.5l17 17"/>',
    camoff: '<path d="m3.5 3.5 17 17"/><path d="M9 4.5h6l1.8 3H20a1 1 0 0 1 1 1V17M17.5 20H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1h2"/><path d="M9.6 10.8a3.8 3.8 0 0 0 5.2 5.3"/>',
    flip: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5"/><path d="M20 4v4.5h-4.5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5"/><path d="M4 20v-4.5h4.5"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    globe: '<circle cx="12" cy="12" r="8.8"/><path d="M3.2 12h17.6M12 3.2c2.4 2.4 3.6 5.4 3.6 8.8s-1.2 6.4-3.6 8.8c-2.4-2.4-3.6-5.4-3.6-8.8S9.6 5.6 12 3.2z"/>'
  };
  const icon = (name, size = 20, cls = '') => ICONS[name]
    ? `<svg class="pi-svg ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>` : '';
  POC.icon = icon;
  // Emoji that are used as UI icons (headings, buttons, nav) → the matching SVG icon.
  const EMOJI_ICON = { '🏠': 'home', '🎬': 'reels', '🔔': 'bell', '🔍': 'search', '🔎': 'search', '⚙': 'settings', '🏆': 'trophy', '🔥': 'flame', '✨': 'sparkles',
    '📈': 'trend', '🔒': 'lock', '🔐': 'lock', '💬': 'message', '⏰': 'clock', '🕒': 'clock', '🖼': 'image', '📷': 'camera', '📸': 'camera', '📊': 'chart', '👥': 'users', '📅': 'calendar', '🗓': 'calendar',
    '🛍': 'bag', '🛒': 'bag', '🎮': 'gamepad', '🛡': 'shield', '#️⃣': 'hashtag', '🎥': 'video', '📹': 'video', '📭': 'inbox', '📬': 'inbox', '📥': 'inbox', '⭐': 'star', '🎁': 'gift', '👁': 'eye', '👋': 'wave', '🔗': 'link', '🏷': 'tag', '🎙': 'mic', '🌐': 'globe', '📡': 'live' };
  const EMO_RE = new RegExp('^\\s*(' + Object.keys(EMOJI_ICON).join('|') + ')\\uFE0F?(\\s+|$)', 'u');
  POC.pop.emojiIcon = (e) => EMOJI_ICON[String(e || '').replace(/\uFE0F/g, '').trim()] || null;
  // Upgrades a leading UI emoji in headings, buttons, links and tabs to an SVG. Never touches user content (posts, comments,
  // chat, stories, shop listings), the games, or the game rows in the Games menu (each keeps its own emoji badge).
  const GAME_PATH = /^\/(game|aethelgard|farm|pets|tow|cart-rush)(\/|$)/;
  const NO_ICONIZE = '.gm-item, .gm-chip, [data-post], .w2-sv, .soc-sheet .cm-text, .msg-text, #thread, #bd-items, [data-react], [data-e], [data-st], .shop-card, [data-no-icon], textarea, [contenteditable], #pets-root, canvas';
  const ICON_TARGETS = 'main h1, main h2, main h3, main h4, header a, header button, #mobile-menu a, #mobile-menu button, .soc-sheet h2, .soc-sheet h3, main button, main a.rounded-full, main a.rounded-xl, main label > span:first-child, .pop-ico';
  function iconizeEl(el) {
    if (el.__pi || el.closest(NO_ICONIZE)) return;
    // a lone aria-hidden emoji span (e.g. the bell) → icon
    const hid = el.matches('[aria-hidden="true"]') ? el : null;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let tn = walker.nextNode();
    while (tn && !tn.nodeValue.trim()) tn = walker.nextNode();
    if (!tn || tn.parentElement.closest('svg')) return;
    const m = EMO_RE.exec(tn.nodeValue);
    if (!m) return;
    // only when the emoji is the very start of the element's text (not inside a later child like a counter)
    const all = (el.textContent || '').trim();
    if (!all.startsWith(m[1])) return;
    // emoji-only controls (toggles that swap their emoji, like 🔒/🔓) keep their text; only "emoji + label" gets the icon
    if (!all.slice(m[1].length).replace(/\uFE0F/g, '').trim()) return;
    const name = EMOJI_ICON[m[1]];
    const span = document.createElement('span'); span.className = 'pi'; span.setAttribute('aria-hidden', 'true'); span.innerHTML = icon(name, 18);
    tn.nodeValue = tn.nodeValue.slice(m[0].length);
    // keep icon + label together in one inline box, so flex rows (justify-between headings) don't pull them apart
    const wrap = document.createElement('span'); wrap.className = 'pi-wrap';
    tn.parentNode.insertBefore(wrap, tn); wrap.appendChild(span); wrap.appendChild(tn);
    if (m[2] && tn.nodeValue) span.classList.add('pi-gap');
    el.__pi = 1;
    if (hid) hid.__pi = 1;
  }
  function iconize(root) {
    if (GAME_PATH.test(location.pathname) || !root || root.nodeType !== 1) return;
    if (root.matches?.(ICON_TARGETS)) iconizeEl(root);
    root.querySelectorAll?.(ICON_TARGETS).forEach(iconizeEl);
    root.querySelectorAll?.('[aria-hidden="true"]:not(.pi):not(svg)').forEach((s) => {
      if (s.__pi || s.children.length || s.closest(NO_ICONIZE) || s.closest('.av, [class*="avatar"], .soc-n .ic') || /rounded-full|text-[2-9]xl/.test(s.className)) return;
      const name = POC.pop.emojiIcon(s.textContent);
      if (name) { s.innerHTML = icon(name, 20); s.classList.add('pi'); s.__pi = 1; }
    });
  }
  POC.pop.iconize = iconize;
  // sideways-scrolling chip/tab rows get a soft fade on the far edge while there is more to scroll to
  const moreRows = new WeakSet();
  function scrollFades() {
    document.querySelectorAll('main .overflow-x-auto, .soc-sheet .overflow-x-auto').forEach((el) => {
      const upd = () => el.classList.toggle('pop-more', el.scrollWidth - el.clientWidth > 6 && el.scrollLeft + el.clientWidth < el.scrollWidth - 6);
      if (!moreRows.has(el)) { moreRows.add(el); el.addEventListener('scroll', upd, { passive: true }); }
      upd();
    });
  }
  let fadeT = 0;
  const fadesSoon = () => { clearTimeout(fadeT); fadeT = setTimeout(scrollFades, 120); };
  function iconWatch() {
    if (GAME_PATH.test(location.pathname)) return;
    iconize(document.body); fadesSoon(); window.addEventListener('resize', fadesSoon);
    let q = [], queued = false;
    new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach((n) => { if (n.nodeType === 1) q.push(n); else if (n.nodeType === 3 && n.parentElement) q.push(n.parentElement); });
      if (q.length && !queued) { queued = true; requestAnimationFrame(() => { queued = false; const list = q; q = []; list.forEach((n) => { if (n.isConnected) { iconize(n); const t = n.closest?.(ICON_TARGETS); if (t) { t.__pi = 0; iconizeEl(t); } } }); fadesSoon(); }); }
    }).observe(document.body, { childList: true, subtree: true });
  }

  // ---------- Phone bottom tab bar ----------
  const NO_TABBAR = /^\/(admin|advertise\/status|game)/; // /game: full-screen Isekai, no tab bar or social overlays
  function tabbar() {
    if (NO_TABBAR.test(location.pathname) || document.getElementById('pop-tabbar') || !document.querySelector('header')) return;
    const nav = document.createElement('nav');
    nav.id = 'pop-tabbar'; nav.setAttribute('aria-label', 'Main');
    nav.innerHTML = `<a href="/" data-tab="home"><span class="ti" aria-hidden="true">${icon('home', 23)}</span>Home</a>
      <a href="/reels" data-tab="reels"><span class="ti" aria-hidden="true">${icon('reels', 23)}</span>Reels</a>
      <a href="/post" data-tab="post" class="tb-post" aria-label="Post"><span class="plus" aria-hidden="true">${icon('plus', 26, 'pi-bold')}</span><span class="sr-only">Post</span></a>
      <a href="/live" data-tab="live"><span class="ti ti-live" aria-hidden="true">${icon('live', 23)}</span>Live</a>
      <a href="#" data-tab="profile"><span class="ti" aria-hidden="true">${icon('user', 23)}</span>Profile<span class="tb-dot hidden" aria-hidden="true"></span></a>`;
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
  function ready() { tabbar(); entrance(); urlMilestones(); pwa(); try { iconWatch(); } catch (e) {} }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
