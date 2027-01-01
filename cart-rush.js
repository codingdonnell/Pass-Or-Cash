// Cart Rush: a Pass or Cash mini-game. Grab products off moving shelves and land your cart on the target total before
// the clock runs out. Exact = PERFECT, inside the green range = good, over the target at checkout = BUST.
// Purely for fun: prices are pretend play money. No real money, no tokens, no purchases, nothing leaves this device
// except the page itself (best score and settings stay in localStorage).
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Seeded random (?seed=123 for repeatable rounds, used by tests) ----------
  let seed = Number(qs.get('seed')) || (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  function rnd() { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  const rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  const money = (c) => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toFixed(2);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- Catalog (prices in cents; shelf 0 fresh & snacks, 1 home & toys, 2 gadgets) ----------
  const CATALOG = [
    ['🍎', 'Apple', 'fresh', 0, 60, 160], ['🍌', 'Bananas', 'fresh', 0, 80, 220], ['🥑', 'Avocado', 'fresh', 0, 100, 260], ['🍓', 'Strawberries', 'fresh', 0, 250, 550],
    ['🥦', 'Broccoli', 'fresh', 0, 150, 320], ['🍉', 'Watermelon', 'fresh', 0, 400, 750], ['🍇', 'Grapes', 'fresh', 0, 200, 480], ['🥕', 'Carrots', 'fresh', 0, 100, 220],
    ['🍪', 'Cookies', 'snack', 0, 200, 480], ['🍩', 'Donut', 'snack', 0, 100, 260], ['🧃', 'Juice box', 'snack', 0, 120, 320], ['🍫', 'Chocolate', 'snack', 0, 150, 350],
    ['🥨', 'Pretzels', 'snack', 0, 200, 420], ['🍿', 'Popcorn', 'snack', 0, 200, 500], ['🧁', 'Cupcake', 'snack', 0, 200, 420], ['🥤', 'Soda', 'snack', 0, 100, 260],
    ['🧸', 'Teddy bear', 'toy', 1, 800, 2000], ['🪀', 'Yo-yo', 'toy', 1, 200, 600], ['🪁', 'Kite', 'toy', 1, 600, 1500], ['🎲', 'Dice set', 'toy', 1, 300, 800],
    ['🦖', 'Dino', 'toy', 1, 700, 1600], ['🚀', 'Rocket toy', 'toy', 1, 1000, 2500], ['🧴', 'Lotion', 'home', 1, 300, 900], ['🕯️', 'Candle', 'home', 1, 400, 1200],
    ['🪴', 'Plant', 'home', 1, 600, 1800], ['🧻', 'Paper towels', 'home', 1, 300, 800], ['☕', 'Mug', 'home', 1, 400, 1100],
    ['🎧', 'Headphones', 'tech', 2, 1800, 4500], ['🔋', 'Batteries', 'tech', 2, 400, 900], ['💡', 'Smart bulb', 'tech', 2, 600, 1400], ['⌚', 'Watch', 'tech', 2, 2500, 6000],
    ['📷', 'Camera', 'tech', 2, 3000, 7500], ['🔌', 'Charger', 'tech', 2, 800, 1800], ['🖱️', 'Mouse', 'tech', 2, 900, 2200], ['🎮', 'Controller', 'tech', 2, 2000, 5000],
  ].map(([emoji, name, cat, shelf, lo, hi]) => ({ emoji, name, cat, shelf, lo, hi }));

  // ---------- Level tuning ----------
  function levelConfig(n) {
    return {
      time: Math.max(28, 46 - 2 * (n - 1)),                       // seconds on the clock
      step: n <= 2 ? 50 : n <= 5 ? 25 : n <= 8 ? 10 : 5,            // price rounding (cents)
      picks: Math.min(7, 3 + Math.floor((n - 1) / 2)),              // items in the hidden solution
      tolPct: Math.max(0.02, 0.10 - 0.012 * (n - 1)),              // size of the green "good" range below the target
      speed: Math.min(150, 52 + 9 * (n - 1)),                       // shelf speed px/s
      flicker: n >= 3 ? Math.min(0.28, 0.1 + 0.03 * (n - 3)) : 0,   // share of items with a flickering decoy tag
      coupons: n >= 2, doubles: n >= 4, golden: n >= 3,
    };
  }

  // ---------- State ----------
  const S = {
    mode: 'start', level: 1, score: 0, hearts: 3, streak: 0, cfg: null,
    target: 0, tol: 0, timeLeft: 0, timeMax: 0, catalog: [], solution: [],
    items: [], cart: [], shelves: [{ next: 0 }, { next: 0.5 }, { next: 0.9 }], powerNext: 0, goldenLeft: 0,
    coupon: false, double: false, combo: 0, lastPick: -9, comboPts: 0, elapsed: 0, lastTickSec: -1, uid: 0,
    shownTotal: 0, shownScore: 0,
  };
  const total = () => S.cart.reduce((s, c) => s + c.price, 0);
  const store = {
    get(k, d) { try { const v = localStorage.getItem('cartrush_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('cartrush_' + k, JSON.stringify(v)); } catch {} },
  };

  // ---------- Sound (WebAudio synth, no files) ----------
  let muted = store.get('muted', false);
  let ac = null;
  function audio() {
    if (muted) return null;
    if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { ac = new C(); } catch { return null; } }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }
  function tone(freq, dur = 0.12, type = 'sine', vol = 0.18, slide = 0, delay = 0) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  const sfx = {
    add(combo) { const b = 520 * Math.pow(1.06, Math.min(combo, 12)); tone(b, 0.09, 'triangle', 0.2); tone(b * 1.5, 0.12, 'sine', 0.14, 0, 0.05); },
    remove() { tone(620, 0.14, 'triangle', 0.16, -300); },
    power() { [660, 880, 1100, 1320].forEach((f, i) => tone(f, 0.1, 'square', 0.07, 0, i * 0.05)); },
    gold() { [784, 988, 1319, 1568].forEach((f, i) => tone(f, 0.16, 'triangle', 0.14, 0, i * 0.06)); },
    tick() { tone(1400, 0.04, 'square', 0.06); },
    over() { tone(220, 0.18, 'sawtooth', 0.09, -60); },
    win(perfect) { const n = perfect ? [523, 659, 784, 1047, 1319] : [523, 659, 784, 1047]; n.forEach((f, i) => tone(f, 0.22, 'triangle', 0.18, 0, i * 0.09)); },
    bust() { tone(300, 0.5, 'sawtooth', 0.14, -220); tone(150, 0.55, 'square', 0.06, -80, 0.05); },
    click() { tone(900, 0.05, 'sine', 0.1); },
  };
  const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch {} };

  // ---------- Particles (canvas) ----------
  const fx = $('fx'), g2 = fx.getContext('2d');
  let parts = [], dpr = 1;
  function sizeFx() { dpr = Math.min(2, window.devicePixelRatio || 1); fx.width = innerWidth * dpr; fx.height = innerHeight * dpr; }
  const COLORS = ['#ff6fb5', '#57d8ff', '#ffcf64', '#a78bfa', '#5cf2b0', '#ffffff'];
  function burst(x, y, n = 14, power = 1, colors = COLORS) {
    if (reduced()) return;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, v = (120 + rnd() * 260) * power;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120 * power, life: 0.6 + rnd() * 0.5, t: 0, s: 3 + rnd() * 4, c: colors[i % colors.length], r: rnd() * 6, spin: (rnd() - 0.5) * 12, sq: rnd() < 0.5 });
    }
  }
  function confetti() {
    if (reduced()) return;
    for (let i = 0; i < 90; i++) parts.push({ x: rnd() * innerWidth, y: -20 - rnd() * 200, vx: (rnd() - 0.5) * 80, vy: 80 + rnd() * 160, life: 2.4 + rnd(), t: 0, s: 5 + rnd() * 5, c: COLORS[i % COLORS.length], r: rnd() * 6, spin: (rnd() - 0.5) * 10, sq: true, g: 60 });
  }
  function drawParts(dt) {
    if (!parts.length) { if (fx._dirty) { g2.clearRect(0, 0, fx.width, fx.height); fx._dirty = false; } return; }
    fx._dirty = true;
    g2.setTransform(dpr, 0, 0, dpr, 0, 0); g2.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => (p.t += dt) < p.life);
    for (const p of parts) {
      p.vy += (p.g || 520) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.spin * dt;
      g2.globalAlpha = 1 - p.t / p.life; g2.fillStyle = p.c;
      g2.save(); g2.translate(p.x, p.y); g2.rotate(p.r);
      if (p.sq) g2.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { g2.beginPath(); g2.arc(0, 0, p.s / 2, 0, 6.283); g2.fill(); }
      g2.restore();
    }
    g2.globalAlpha = 1;
  }

  // ---------- DOM refs ----------
  const field = $('field'), itemsEl = $('items'), cartRow = $('cart-row'), cartIcon = $('cart-icon');
  const el = { level: $('hud-level'), score: $('hud-score'), hearts: $('hud-hearts'), target: $('target'), range: $('range'), total: $('total'), left: $('left'),
    timer: $('timer'), ring: $('timer-ring'), timerWrap: $('timer-wrap'), zone: $('m-zone'), fill: $('m-fill'), chips: $('chips'), count: $('cart-count'), checkout: $('btn-checkout'), sr: $('sr') };
  const RING = 2 * Math.PI * 25;
  let geo = { w: 0, h: 0, shelfH: 0, item: 76, shelfTop: [] };
  function measure() {
    const r = itemsEl.getBoundingClientRect();
    const sh = [...field.querySelectorAll('.shelf')].map((s) => s.getBoundingClientRect());
    geo.w = r.width; geo.h = r.height;
    // Item size follows the shelf: fits between the shelf label and the belt, and about 4.4 across.
    const shelfH = sh.length ? sh[0].height : 150;
    geo.item = Math.round(clamp(Math.min(shelfH - 44, geo.w / 4.4), 48, 92));
    document.documentElement.style.setProperty('--item', geo.item + 'px');
    geo.shelfTop = sh.map((s) => s.top - r.top + 15 + Math.max(0, (s.height - 38 - (geo.item + 4)) / 2));
    sizeFx();
  }

  // ---------- Round setup ----------
  function startRound() {
    const cfg = (S.cfg = levelConfig(S.level));
    const stepPrice = (p) => Math.max(cfg.step, Math.round(rint(p.lo, p.hi) / cfg.step) * cfg.step);
    // 4 products per shelf this round, each with one fixed price (so you can plan).
    S.catalog = [];
    for (let sh = 0; sh < 3; sh++) shuffle(CATALOG.filter((p) => p.shelf === sh)).slice(0, 4).forEach((p) => S.catalog.push({ ...p, price: stepPrice(p) }));
    // Hidden solution: a mix of products (repeats allowed) whose sum is the target, so a PERFECT is always possible.
    S.solution = [];
    const shelvesUsed = shuffle([0, 1, 2]);
    for (let i = 0; i < cfg.picks; i++) {
      let sh = i < 3 ? shelvesUsed[i] : rint(0, 2);
      if (i >= 3 && sh === 2 && rnd() < 0.7) sh = rint(0, 1); // keep big-ticket gadgets from piling up
      S.solution.push(pick(S.catalog.filter((p) => p.shelf === sh)));
    }
    S.target = S.solution.reduce((s, p) => s + p.price, 0);
    S.catalog = S.catalog.filter((p) => p.price <= S.target); // anything pricier than the whole target is just noise (solution items always stay)
    S.tol = Math.max(cfg.step, Math.round((S.target * cfg.tolPct) / cfg.step) * cfg.step);
    S.timeMax = S.timeLeft = cfg.time;
    S.items.forEach((it) => it.el.remove()); S.items = [];
    S.cart = []; S.coupon = false; S.double = false; S.combo = 0; S.comboPts = 0; S.lastPick = -9; S.elapsed = 0; S.lastTickSec = -1;
    S.shelves = [{ next: 0.05 }, { next: 0.45 }, { next: 0.85 }];
    S.powerNext = 6 + rnd() * 5; S.goldenLeft = cfg.golden && rnd() < 0.7 ? 1 : 0; S.goldenAt = 4 + rnd() * (cfg.time * 0.5);
    S.shownTotal = 0;
    measure();
    // Pre-fill the shelves so there is something to grab right away.
    for (let sh = 0; sh < 3; sh++) { let x = (sh % 2 ? geo.w - 30 : 30); for (let k = 0; k < 3; k++) { spawn(sh, x); x += (sh % 2 ? -1 : 1) * (geo.item + 34 + rnd() * 40); } }
    el.target.textContent = money(S.target);
    el.range.textContent = `good ${money(S.target - S.tol)}–${(S.target / 100).toFixed(2)}`;
    el.level.textContent = S.level;
    renderCart(); renderTotals(true); renderHearts(); renderChips();
    setMode('play');
    popText(`Level ${S.level}`);
    announce(`Level ${S.level}. Target ${money(S.target)}. ${S.timeMax} seconds.`);
  }

  // ---------- Shelf items ----------
  function spawn(sh, xOverride) {
    const cfg = S.cfg, dir = sh % 2 ? -1 : 1;
    let it;
    const powerDue = S.elapsed >= S.powerNext && (cfg.coupons || cfg.doubles);
    if (powerDue && xOverride === undefined) {
      const kind = cfg.doubles && rnd() < 0.45 ? 'double' : 'coupon';
      S.powerNext = S.elapsed + 9 + rnd() * 7;
      it = { kind, emoji: kind === 'double' ? '2×' : '-20%', name: kind === 'double' ? '2× deal' : '20% off coupon', price: 0, tagText: kind === 'double' ? 'NEXT ×2' : 'COUPON' };
    } else {
      const pool = S.catalog.filter((p) => p.shelf === sh);
      const sol = S.solution.filter((p) => p.shelf === sh);
      const s = S.shelves[sh];
      let p = sol.length && rnd() < 0.38 ? pick(sol) : pick(pool);
      if (p === s.prev && pool.length > 1) p = pick(pool.filter((x) => x !== p)); // no long runs of the same product
      s.prev = p;
      it = { kind: 'product', emoji: p.emoji, name: p.name, cat: p.cat, price: p.price };
      if (S.goldenLeft && S.elapsed >= S.goldenAt && xOverride === undefined) { it.golden = true; S.goldenLeft = 0; }
      else if (cfg.flicker && rnd() < cfg.flicker) {
        const d = pick([-3, -2, -1, 1, 2, 3]) * Math.max(cfg.step, 50);
        it.fake = Math.max(cfg.step, p.price + d); it.flickT = 0; it.showFake = false;
      }
    }
    it.id = ++S.uid; it.shelf = sh; it.dir = dir;
    it.x = xOverride !== undefined ? xOverride - geo.item / 2 : (dir > 0 ? -geo.item - 8 : geo.w + 8);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'item' + (it.kind === 'product' ? ' c-' + it.cat : ' power p-' + it.kind) + (it.golden ? ' golden' : '') + (it.fake ? ' flick' : '');
    b.dataset.id = it.id; b.dataset.kind = it.kind; b.dataset.price = it.price; if (it.fake) b.dataset.flick = '1';
    b.innerHTML = `<span class="card"><span class="ico">${it.emoji}</span></span><span class="tag">${it.tagText || money(it.price)}</span>`;
    it.tag = b.querySelector('.tag');
    label(it, b);
    it.el = b; itemsEl.appendChild(b); S.items.push(it);
    place(it);
    return it;
  }
  function label(it, b = it.el) {
    b.setAttribute('aria-label', it.kind === 'product' ? `${it.golden ? 'Golden ' : ''}${it.name}, ${money(shownPrice(it))}` : it.name);
  }
  const shownPrice = (it) => (it.fake && it.showFake ? it.fake : it.price);
  function place(it) { it.el.style.transform = `translate3d(${it.x.toFixed(1)}px, ${geo.shelfTop[it.shelf].toFixed(1)}px, 0)`; }

  function update(dt) {
    const cfg = S.cfg;
    S.elapsed += dt; S.timeLeft = Math.max(0, S.timeLeft - dt);
    const sp = cfg.speed * (reduced() ? 0.85 : 1);
    for (let sh = 0; sh < 3; sh++) {
      const s = S.shelves[sh];
      s.next -= dt;
      if (s.next <= 0) { spawn(sh); s.next = (geo.item + 22 + rnd() * 56) / sp; }
    }
    for (const it of S.items) {
      it.x += it.dir * sp * dt;
      if (it.fake) { it.flickT += dt; if (it.flickT > 0.55) { it.flickT = 0; it.showFake = !it.showFake; it.tag.textContent = money(shownPrice(it)); it.el.dataset.price = shownPrice(it); label(it); } }
      place(it);
    }
    S.items = S.items.filter((it) => { const gone = it.dir > 0 ? it.x > geo.w + 10 : it.x < -geo.item - 10; if (gone) it.el.remove(); return !gone; });
    if (S.combo && S.elapsed - S.lastPick > 1.6) { S.combo = 0; renderChips(); }
    // Clock
    const sec = Math.ceil(S.timeLeft);
    el.timer.textContent = sec;
    el.ring.style.strokeDashoffset = (RING * (1 - S.timeLeft / S.timeMax)).toFixed(2);
    el.timerWrap.classList.toggle('warn', S.timeLeft <= 10 && S.timeLeft > 5);
    el.timerWrap.classList.toggle('crit', S.timeLeft <= 5);
    if (S.timeLeft <= 5 && sec !== S.lastTickSec && sec > 0) { S.lastTickSec = sec; sfx.tick(); buzz(8); el.timerWrap.classList.remove('tick'); void el.timerWrap.offsetWidth; el.timerWrap.classList.add('tick'); }
    if (S.timeLeft <= 0) checkout(true);
  }

  // ---------- Picking ----------
  function grab(id) {
    if (S.mode !== 'play') return;
    const i = S.items.findIndex((x) => x.id === id);
    if (i < 0) return;
    const it = S.items[i];
    S.items.splice(i, 1);
    const r = it.el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.width / 2;
    it.el.remove();
    if (it.kind !== 'product') {
      if (it.kind === 'coupon') S.coupon = true; else S.double = true;
      sfx.power(); buzz([10, 30, 10]); burst(cx, cy, 20, 1, ['#ff6fb5', '#57d8ff', '#ffffff']);
      floatPts(cx, cy - 20, it.kind === 'coupon' ? '-20% next item!' : 'Next item ×2!');
      renderChips(); announce(it.kind === 'coupon' ? 'Coupon: 20% off your next item.' : 'Deal: your next item counts twice.');
      return;
    }
    let price = shownPrice(it); const mods = [];
    if (S.double) { price *= 2; mods.push('×2'); S.double = false; }
    if (S.coupon) { price = Math.round(price * 0.8); mods.push('-20%'); S.coupon = false; }
    const entry = { uid: it.id, emoji: it.emoji, name: it.name, price, mods, golden: !!it.golden };
    S.cart.push(entry);
    S.combo = S.elapsed - S.lastPick <= 1.6 ? S.combo + 1 : 1; S.lastPick = S.elapsed;
    const pts = 10 * S.combo; S.comboPts += pts;
    sfx.add(S.combo); if (it.golden) sfx.gold();
    buzz(it.golden ? [15, 40, 15] : 12);
    burst(cx, cy, it.golden ? 28 : 12, it.golden ? 1.3 : 0.8, it.golden ? ['#ffcf64', '#fff7d6', '#ffb84d'] : COLORS);
    floatPts(cx, cy - 24, (it.golden ? '✨ ×1.5 round bonus ' : '') + `+${money(price)}${S.combo > 1 ? `  combo ×${S.combo}` : ''}`);
    fly(it.emoji, cx, cy, () => { renderCart(); bumpCart(); });
    renderTotals(); renderChips();
    announce(`Added ${it.name}, ${money(price)}. Cart ${money(total())}.`);
    if (total() > S.target) { sfx.over(); buzz([30, 40, 30]); }
  }
  function putBack(uid) {
    if (S.mode !== 'play') return;
    const i = S.cart.findIndex((c) => c.uid === uid);
    if (i < 0) return;
    const c = S.cart[i];
    const chip = cartRow.querySelector(`[data-uid="${uid}"]`);
    S.cart.splice(i, 1); S.combo = 0;
    sfx.remove(); buzz(8);
    if (chip) { const r = chip.getBoundingClientRect(); burst(r.left + r.width / 2, r.top, 8, 0.5, ['#a78bfa', '#ffffff']); chip.classList.add('out'); setTimeout(renderCart, reduced() ? 0 : 200); } else renderCart();
    renderTotals(); renderChips();
    announce(`Put back ${c.name}. Cart ${money(total())}.`);
  }
  function fly(emoji, x, y, done) {
    const cr = cartIcon.getBoundingClientRect(), tx = cr.left + cr.width / 2, ty = cr.top + cr.height / 3;
    if (reduced() || !document.body.animate) { done(); return; }
    const f = document.createElement('span'); f.className = 'flyer'; f.textContent = emoji; document.body.appendChild(f);
    const mx = (x + tx) / 2 + (tx > x ? -40 : 40), my = Math.min(y, ty) - 90;
    const a = f.animate([
      { transform: `translate3d(${x - 20}px, ${y - 20}px, 0) scale(1.15) rotate(0deg)` },
      { transform: `translate3d(${mx - 20}px, ${my - 20}px, 0) scale(1) rotate(-160deg)`, offset: 0.45 },
      { transform: `translate3d(${tx - 20}px, ${ty - 20}px, 0) scale(.45) rotate(-340deg)` },
    ], { duration: 460, easing: 'cubic-bezier(.45,.05,.55,.95)' });
    a.onfinish = () => { f.remove(); done(); };
    setTimeout(() => { if (f.isConnected) { f.remove(); done(); } }, 900);
  }
  function bumpCart() {
    cartIcon.classList.remove('wobble', 'shake'); void cartIcon.offsetWidth;
    cartIcon.classList.add(total() > S.target ? 'shake' : 'wobble');
    const r = cartIcon.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + 8, 8, 0.6);
  }
  function floatPts(x, y, text) {
    const f = document.createElement('div'); f.className = 'float-pts'; f.textContent = text;
    f.style.left = clamp(x - 40, 6, innerWidth - 170) + 'px'; f.style.top = y + 'px';
    document.body.appendChild(f); setTimeout(() => f.remove(), 850);
  }
  function popText(text, bad) {
    const p = $('pop-text'); p.textContent = text; p.classList.remove('show', 'bad'); void p.offsetWidth;
    if (bad) p.classList.add('bad'); p.classList.add('show');
  }
  function announce(t) { el.sr.textContent = t; }

  // ---------- Render ----------
  function renderCart() {
    el.count.textContent = S.cart.length;
    if (!S.cart.length) { cartRow.innerHTML = '<span class="cart-empty">Tap items ↑</span>'; }
    else {
      cartRow.innerHTML = S.cart.map((c) => `<button type="button" class="cart-chip${c.golden ? ' gold' : ''}" data-uid="${c.uid}" data-price="${c.price}" aria-label="Put back ${c.name}, ${money(c.price)}">
        <span class="e">${c.emoji}</span><span class="p">${money(c.price)}</span>${c.mods.length ? `<span class="m${c.mods.includes('×2') ? ' x2' : ''}">${c.mods.join(' ')}</span>` : ''}</button>`).join('');
      cartRow.scrollLeft = cartRow.scrollWidth;
    }
  }
  function renderTotals(instant) {
    const t = total(), diff = S.target - t;
    const over = t > S.target, zone = !over && diff <= S.tol && t > 0;
    el.total.classList.toggle('over', over); el.total.classList.toggle('zone', zone);
    el.left.classList.toggle('over', over); el.left.classList.toggle('zone', zone);
    el.left.textContent = over ? `over by ${money(-diff)}!` : diff === 0 ? 'PERFECT — check out!' : zone ? `in range · ${money(diff)} left` : `${money(diff)} to go`;
    const scale = S.target * 1.12 || 1;
    el.fill.style.width = clamp((t / scale) * 100, 0, 100) + '%';
    el.fill.classList.toggle('over', over);
    el.zone.style.left = ((S.target - S.tol) / scale) * 100 + '%';
    el.zone.style.width = (S.tol / scale) * 100 + '%';
    el.total.dataset.cents = t;
    if (instant) { S.shownTotal = t; el.total.textContent = money(t); }
    else { el.total.classList.remove('bump'); void el.total.offsetWidth; el.total.classList.add('bump'); }
    el.checkout.disabled = !S.cart.length || S.mode !== 'play';
    el.checkout.classList.toggle('ready', zone);
    el.checkout.classList.toggle('danger', over);
  }
  function renderChips() {
    const c = [];
    if (S.coupon) c.push('<span class="chip coupon">🎟️ -20% next item</span>');
    if (S.double) c.push('<span class="chip double">⚡ next item ×2</span>');
    if (S.cart.some((x) => x.golden)) c.push('<span class="chip gold">✨ golden ×1.5</span>');
    if (S.combo > 1) c.push(`<span class="chip combo">🔥 combo ×${S.combo}</span>`);
    if (!c.length && S.streak > 1) c.push(`<span class="chip combo">🏆 streak ${S.streak}</span>`);
    el.chips.innerHTML = c.join('');
  }
  function renderHearts(lost) {
    el.hearts.innerHTML = [0, 1, 2].map((i) => `<span class="${i >= S.hearts ? 'off' : ''}${lost && i === S.hearts ? ' lost' : ''}">❤️</span>`).join('');
    el.hearts.setAttribute('aria-label', `${S.hearts} ${S.hearts === 1 ? 'life' : 'lives'} left`);
  }
  // Tickers: total and score count up smoothly.
  function tickers(dt) {
    const t = total();
    if (S.shownTotal !== t) {
      const d = t - S.shownTotal; const step = Math.sign(d) * Math.max(1, Math.abs(d) * Math.min(1, dt * 14));
      S.shownTotal = Math.abs(step) >= Math.abs(d) || reduced() ? t : Math.round(S.shownTotal + step);
      el.total.textContent = money(S.shownTotal);
    }
    if (S.shownScore !== S.score) {
      const d = S.score - S.shownScore; const step = Math.sign(d) * Math.max(1, Math.abs(d) * Math.min(1, dt * 6));
      S.shownScore = Math.abs(step) >= Math.abs(d) || reduced() ? S.score : Math.round(S.shownScore + step);
      el.score.textContent = S.shownScore.toLocaleString('en-US');
    }
  }

  // ---------- Checkout / results ----------
  function checkout(timeUp) {
    if (S.mode !== 'play') return;
    const t = total(), diff = S.target - t;
    const bust = t > S.target, perfect = diff === 0, good = !bust && diff <= S.tol && t > 0;
    setMode('result');
    const box = $('ov-result').querySelector('.card');
    box.classList.remove('bust', 'perfect');
    const stars = perfect ? 3 : good ? (diff <= S.tol * 0.25 ? 3 : diff <= S.tol * 0.6 ? 2 : 1) : 0;
    const starEls = [...$('res-stars').children];
    starEls.forEach((s, i) => s.classList.toggle('on', i < stars));
    const br = [];
    if (good) {
      const acc = Math.round(1000 * (1 - (diff / S.tol) * 0.6));
      const perf = perfect ? 1500 : 0, timeB = Math.ceil(S.timeLeft) * 25;
      let sum = acc + perf + timeB + S.comboPts;
      const gold = S.cart.some((c) => c.golden);
      S.streak += 1;
      const mult = (gold ? 1.5 : 1) * (1 + 0.1 * Math.min(S.streak - 1, 10));
      const roundScore = Math.round((sum * mult) / 5) * 5;
      br.push(['Accuracy', acc], ...(perfect ? [['PERFECT bonus', perf]] : []), ['Time left bonus', timeB], ['Combo picks', S.comboPts]);
      if (gold) br.push(['✨ Golden item', '×1.5']);
      if (S.streak > 1) br.push([`🏆 Streak ${S.streak}`, '×' + (1 + 0.1 * Math.min(S.streak - 1, 10)).toFixed(1)]);
      br.push(['Round score', roundScore, 'total']);
      S.score += roundScore;
      if (!practice) { const st = store.get('stars', {}); st[S.level] = Math.max(st[S.level] || 0, stars); store.set('stars', st); }
      $('res-badge').textContent = perfect ? '🏆' : stars === 3 ? '🤩' : '🛍️';
      $('res-title').textContent = perfect ? 'PERFECT!' : stars === 3 ? 'So close!' : 'Nice haul!';
      if (perfect) box.classList.add('perfect');
      $('res-line').textContent = perfect ? `Exactly ${money(S.target)}. Chef's kiss.` : `${money(t)} of ${money(S.target)} · ${money(diff)} under`;
      $('btn-next').textContent = `Next: level ${S.level + 1} ▸`;
      $('btn-next').dataset.act = 'next';
      sfx.win(perfect); buzz(perfect ? [20, 50, 20, 50, 40] : [20, 40, 20]); confetti();
      popText(perfect ? 'PERFECT!' : 'Checked out!');
    } else {
      S.streak = 0; S.hearts -= 1; renderHearts(true);
      box.classList.add('bust');
      starEls.forEach((s) => s.classList.remove('on'));
      $('res-badge').textContent = bust ? '💥' : timeUp ? '⏰' : '🧺';
      $('res-title').textContent = bust ? 'BUST!' : timeUp ? "Time's up!" : 'Too short!';
      $('res-line').textContent = bust ? `${money(t)} is ${money(-diff)} over ${money(S.target)}.` : t === 0 ? 'Your cart was empty.' : `${money(t)} — needed ${money(S.target - S.tol)} to ${money(S.target)}.`;
      br.push(['Lives left', S.hearts + ' ❤️', 'total']);
      const last = S.hearts <= 0;
      $('btn-next').textContent = last ? 'See final score' : `Retry level ${S.level}`;
      $('btn-next').dataset.act = last ? 'over' : 'retry';
      sfx.bust(); buzz([60, 40, 90]);
      cartIcon.classList.remove('wobble', 'shake'); void cartIcon.offsetWidth; cartIcon.classList.add('shake');
      popText(bust ? 'BUST!' : timeUp ? "TIME'S UP!" : 'SHORT!', true);
    }
    $('res-break').innerHTML = br.map(([k, v, cls]) => `<li class="${cls || ''}"><span>${k}</span><b>${typeof v === 'number' ? v.toLocaleString('en-US') : v}</b></li>`).join('');
    announce(`${$('res-title').textContent} ${$('res-line').textContent}`);
    setTimeout(() => { if (S.mode === 'result') { $('ov-result').classList.remove('hidden'); $('btn-next').focus({ preventScroll: true }); } }, reduced() ? 100 : 650);
  }
  function gameOver() {
    setMode('over');
    const best = store.get('best', 0), isBest = !practice && S.score > best;
    if (isBest) store.set('best', S.score);
    if (!practice) store.set('bestLevel', Math.max(store.get('bestLevel', 0), S.level)); // highest level reached
    $('go-score').textContent = S.score.toLocaleString('en-US');
    $('go-best').classList.toggle('hidden', !isBest);
    const cleared = S.level - startLevel;
    $('go-line').textContent = `You cleared ${cleared} ${cleared === 1 ? 'level' : 'levels'}.` + (practice ? ' Practice run: no best score kept.' : ` Best: ${Math.max(best, S.score).toLocaleString('en-US')}.`);
    $('ov-over').classList.remove('hidden');
    if (isBest) { confetti(); sfx.win(true); }
  }

  // ---------- Modes ----------
  function setMode(m) {
    S.mode = m;
    document.body.classList.toggle('paused', m === 'pause');
    document.body.classList.toggle('idle', m !== 'play' && m !== 'pause');
    ['ov-start', 'ov-pause', 'ov-result', 'ov-over'].forEach((id) => { if (!(m === 'result' && id === 'ov-result')) $(id).classList.add('hidden'); });
    if (m === 'start') $('ov-start').classList.remove('hidden');
    if (m === 'pause') $('ov-pause').classList.remove('hidden');
    el.checkout.disabled = !S.cart.length || m !== 'play';
    document.body.dataset.mode = m;
    if (m !== 'other') document.body.dataset.game = 'classic';
  }
  // ?level=N starts a practice run at level N (handy for trying later levels and for tests). Practice runs keep no
  // best score or stars on this device.
  const startLevel = clamp(Math.floor(Number(qs.get('level')) || 1), 1, 50);
  const practice = startLevel > 1;
  function newGame() { S.level = startLevel; S.score = 0; S.shownScore = 0; el.score.textContent = '0'; S.hearts = 3; S.streak = 0; startRound(); }
  function pause() { if (S.mode === 'play') { setMode('pause'); announce('Paused'); } }
  function resume() { if (S.mode === 'pause') { setMode('play'); last = performance.now(); } }
  function showStart() {
    $('best-score').textContent = store.get('best', 0).toLocaleString('en-US');
    const bl = store.get('bestLevel', 0); $('best-level').textContent = bl ? bl : '–';
    const st = store.get('stars', {}); $('best-stars').textContent = Object.values(st).reduce((a, b) => a + b, 0) + '★';
    Object.values(subs).forEach((m) => m.bests && m.bests());
    setMode('start');
  }
  function setMuted(v) {
    muted = v; store.set('muted', v);
    $('btn-mute').textContent = v ? '🔇' : '🔊'; $('btn-mute').setAttribute('aria-pressed', String(v)); $('btn-mute').setAttribute('aria-label', v ? 'Unmute sound' : 'Mute sound');
    $('btn-mute2').textContent = 'Sound: ' + (v ? 'off' : 'on');
    document.querySelectorAll('.mute-sync').forEach((b) => { b.textContent = v ? '🔇' : '🔊'; b.setAttribute('aria-pressed', String(v)); b.setAttribute('aria-label', v ? 'Unmute sound' : 'Mute sound'); });
    document.querySelectorAll('.mute-label').forEach((b) => { b.textContent = 'Sound: ' + (v ? 'off' : 'on'); });
    if (!v) sfx.click();
  }

  // ---------- Input ----------
  itemsEl.addEventListener('pointerdown', (e) => { const b = e.target.closest('.item'); if (!b) return; e.preventDefault(); grab(Number(b.dataset.id)); });
  itemsEl.addEventListener('click', (e) => { if (e.detail !== 0) return; const b = e.target.closest('.item'); if (b) grab(Number(b.dataset.id)); }); // keyboard Enter/Space
  cartRow.addEventListener('click', (e) => { const b = e.target.closest('.cart-chip'); if (b) putBack(Number(b.dataset.uid)); });
  el.checkout.addEventListener('click', () => checkout(false));
  $('btn-play').addEventListener('click', () => { audio(); sfx.click(); newGame(); });
  $('btn-pause').addEventListener('click', () => (S.mode === 'pause' ? resume() : pause()));
  $('btn-resume').addEventListener('click', resume);
  $('btn-restart').addEventListener('click', () => newGame());
  $('btn-mute').addEventListener('click', () => setMuted(!muted));
  $('btn-mute2').addEventListener('click', () => setMuted(!muted));
  $('btn-again').addEventListener('click', () => { sfx.click(); newGame(); });
  $('btn-next').addEventListener('click', () => {
    const act = $('btn-next').dataset.act;
    $('ov-result').classList.add('hidden');
    if (act === 'next') { S.level += 1; startRound(); } else if (act === 'retry') startRound(); else gameOver();
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'm' || e.key === 'M') && S.mode === 'other') { setMuted(!muted); return; }
    if (S.mode === 'other' || S.mode === 'start' && !$('ov-how').classList.contains('hidden') && e.key === 'Escape') { if (S.mode === 'start') $('ov-how').classList.add('hidden'); return; }
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { S.mode === 'pause' ? resume() : pause(); }
    else if ((e.key === 'm' || e.key === 'M')) setMuted(!muted);
    else if (e.key === 'Enter' && S.mode === 'play' && S.cart.length && !(e.target.closest && e.target.closest('.item, .cart-chip, button'))) checkout(false);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  document.querySelectorAll('[data-act="menu"]').forEach((b) => b.addEventListener('click', () => { sfx.click(); toMenu(); }));
  document.querySelectorAll('.mute-sync').forEach((b) => b.addEventListener('click', () => setMuted(!muted)));
  document.querySelectorAll('.mute-label').forEach((b) => b.addEventListener('click', () => setMuted(!muted)));
  // How-to-play sheet, one per mode (text lives in the start screen as <template>s).
  let howFor = 'classic';
  document.querySelectorAll('.how-btn').forEach((b) => b.addEventListener('click', () => {
    howFor = b.dataset.how; sfx.click();
    $('how-title').textContent = b.dataset.title;
    $('how-body').innerHTML = $('how-' + howFor).innerHTML;
    $('ov-how').classList.remove('hidden'); $('how-play').focus({ preventScroll: true });
  }));
  $('how-back').addEventListener('click', () => $('ov-how').classList.add('hidden'));
  $('how-play').addEventListener('click', () => { $('ov-how').classList.add('hidden'); audio(); sfx.click(); howFor === 'classic' ? newGame() : enter(howFor); });
  $('btn-guess').addEventListener('click', () => { audio(); sfx.click(); enter('guess'); });
  $('btn-racer').addEventListener('click', () => { audio(); sfx.click(); enter('racer'); });
  window.addEventListener('resize', () => { measure(); S.items.forEach(place); });

  // ---------- Other modes (Price Guess, Aisle Racer live in their own files and plug in here) ----------
  const subs = {};
  let active = null;
  function enter(name) {
    const m = subs[name]; if (!m) return;
    S.items.forEach((it) => it.el.remove()); S.items = [];
    setMode('other'); document.body.dataset.game = name;
    $('ov-start').classList.add('hidden'); $('ov-how').classList.add('hidden');
    active = m; m.start();
  }
  function toMenu() {
    if (active) { active.stop(); active = null; }
    document.querySelectorAll('.sub-ov').forEach((o) => o.classList.add('hidden'));
    S.items.forEach((it) => it.el.remove()); S.items = []; S.cart = []; renderCart(); renderTotals(true);
    showStart();
  }
  window.CartRushKit = {
    $, sfx, tone, buzz, burst, confetti, popText, announce, store, reduced, rnd, rint, pick, shuffle, money, clamp, audio,
    noise(dur = 0.25, vol = 0.2, hp = 600) {
      const a = audio(); if (!a) return;
      const n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
      const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      src.buffer = buf; f.type = 'highpass'; f.frequency.value = hp; g.gain.value = vol;
      src.connect(f).connect(g).connect(a.destination); src.start();
    },
    register(name, m) { subs[name] = m; if (m.bests) m.bests(); },
    menu: toMenu,
  };

  // ---------- Loop ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (S.mode === 'play') update(dt);
    tickers(dt); drawParts(dt);
    requestAnimationFrame(frame);
  }
  setMuted(muted); renderHearts(); measure(); showStart();
  requestAnimationFrame(frame);
  // Deep links from the 🎮 Games menu: /cart-rush?mode=classic|guess|racer opens that mode's how-to-play card (Play is one tap).
  const deep = { classic: 'classic', guess: 'guess', racer: 'racer' }[String(qs.get('mode') || '').toLowerCase()];
  if (deep) setTimeout(() => document.querySelector(`.how-btn[data-how="${deep}"]`)?.click(), 0); // after the mode files register

  // Read-only peek for automated tests and debugging (no way to change score from here).
  window.CartRush = Object.freeze({
    guess: () => (subs.guess ? subs.guess.state() : null),
    racer: () => (subs.racer ? subs.racer.state() : null),
    state: () => ({ game: document.body.dataset.game || 'classic', mode: S.mode, level: S.level, score: S.score, hearts: S.hearts, target: S.target, tol: S.tol, total: total(), timeLeft: S.timeLeft, cart: S.cart.map((c) => ({ name: c.name, price: c.price, mods: c.mods.slice() })), solution: S.solution.map((p) => ({ name: p.name, price: p.price })) }),
  });
})();
