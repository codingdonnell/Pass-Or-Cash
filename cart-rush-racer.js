// Cart Rush · Aisle Racer. Push your cart down an endless store aisle: switch between 3 lanes to dodge wet-floor signs,
// spilled boxes, other carts and stock ladders, grab groceries, coupons (2× points) and boosts (smash through anything).
// Speed ramps up; 3 hits and you crash. A 5-item shopping list gives +1,000 and a heart back when complete.
// Drawn on one canvas (vector art + emoji, no images). Play for fun only: no money, no server calls; bests in localStorage.
(() => {
  'use strict';
  const K = window.CartRushKit; if (!K) return;
  const { $, sfx, tone, buzz, burst, confetti, popText, announce, store, reduced, rnd, rint, pick, shuffle, clamp } = K;

  const GOODS = [['🍎', 'Apple'], ['🍌', 'Bananas'], ['🥑', 'Avocado'], ['🍓', 'Strawberries'], ['🥦', 'Broccoli'], ['🥕', 'Carrots'], ['🥛', 'Milk'], ['🧀', 'Cheese'],
    ['🍞', 'Bread'], ['🥚', 'Eggs'], ['🍪', 'Cookies'], ['🍩', 'Donut'], ['🧃', 'Juice'], ['🍕', 'Pizza'], ['🍉', 'Watermelon'], ['🍇', 'Grapes'], ['🥨', 'Pretzels'], ['🍫', 'Chocolate']]
    .map(([emoji, name]) => ({ emoji, name }));
  const OBST = ['wet', 'boxes', 'cart', 'ladder'];
  const OBST_NAME = { wet: 'wet-floor sign', boxes: 'spilled boxes', cart: 'runaway cart', ladder: 'stock ladder' };
  const LANES = 3, MAX_HITS = 3;

  const cv = $('r-canvas'), ctx = cv.getContext('2d'), wrap = $('r-wrap');
  const R = { mode: 'idle', raf: 0, last: 0 };
  let W = 0, H = 0, dpr = 1, sc = 1, side = 40, road = 300, laneW = 100, py = 0;

  function resize() {
    const r = wrap.getBoundingClientRect(); if (!r.width) return;
    dpr = Math.min(2, window.devicePixelRatio || 1); W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    sc = clamp(H / 700, 0.7, 1.25);
    side = Math.max(30, Math.round(W * 0.12)); road = W - side * 2; laneW = road / LANES; py = H - Math.max(86, H * 0.16);
  }
  const laneX = (l) => side + laneW * (l + 0.5);

  function bests() {
    $('best-racer-dist').textContent = store.get('racerBestDist', 0).toLocaleString('en-US') + ' m';
    $('best-racer-score').textContent = store.get('racerBestScore', 0).toLocaleString('en-US');
  }
  function newList() {
    R.list = shuffle(GOODS.slice()).slice(0, 5).map((g) => ({ ...g, got: false }));
    renderList();
  }
  function start() {
    $('scr-racer').classList.remove('hidden');
    $('ov-racer-done').classList.add('hidden'); $('ov-pause2').classList.add('hidden');
    resize();
    Object.assign(R, { mode: 'run', lane: 1, x: laneX(1), tilt: 0, scroll: 0, dist: 0, pts: 0, hits: 0, inv: 0, slow: 0, boost: 0, coupon: 0, shake: 0, t: 0,
      ents: [], nextRow: 220, items: 0, coupons: 0, boosts: 0, smashed: 0, lists: 0, uid: 0, crashT: 0, lastLaneT: 0 });
    newList(); renderHearts(); renderChips(); hud();
    $('r-hint').classList.remove('gone'); clearTimeout(R.hintT); R.hintT = setTimeout(() => $('r-hint').classList.add('gone'), 3200);
    R.last = performance.now(); cancelAnimationFrame(R.raf); R.raf = requestAnimationFrame(loop);
    popText('GO!'); tone(440, 0.12, 'triangle', 0.16); tone(880, 0.2, 'triangle', 0.16, 0, 0.12);
    announce('Aisle Racer. Go! Use left and right to change lanes.');
  }
  function stop() { R.mode = 'idle'; cancelAnimationFrame(R.raf); $('scr-racer').classList.add('hidden'); $('ov-pause2').classList.add('hidden'); $('ov-racer-done').classList.add('hidden'); }

  // ---------- Spawning ----------
  function spawnRow() {
    const lanes = shuffle([0, 1, 2]);
    const nObs = R.dist > 120 && rnd() < clamp(0.2 + R.dist / 2500, 0.2, 0.45) ? 2 : 1;
    const y = -80 * sc;
    for (let i = 0; i < nObs; i++) {
      const kind = R.dist < 40 ? pick(['wet', 'boxes']) : pick(OBST);
      R.ents.push({ id: ++R.uid, type: 'obstacle', kind, lane: lanes[i], y: y - (kind === 'ladder' ? 20 * sc : 0), h: (kind === 'ladder' ? 110 : kind === 'cart' ? 74 : 60) * sc, wob: rnd() * 6 });
    }
    for (let i = nObs; i < LANES; i++) {
      if (rnd() > 0.62) continue;
      const need = R.list.filter((g) => !g.got);
      const roll = rnd();
      let e;
      if (roll < 0.06 && !R.boost) e = { kind: 'boost' };
      else if (roll < 0.16) e = { kind: 'coupon' };
      else if (roll < 0.5 && need.length) { const g = pick(need); e = { kind: 'item', emoji: g.emoji, name: g.name, listed: true }; }
      else { const g = pick(GOODS); e = { kind: 'item', emoji: g.emoji, name: g.name, listed: R.list.some((x) => !x.got && x.name === g.name) }; }
      R.ents.push({ id: ++R.uid, type: 'pickup', lane: lanes[i], y, h: 52 * sc, bob: rnd() * 6, ...e });
    }
    R.nextRow = (clamp(255 - R.dist * 0.06, 165, 255) + rnd() * 90) * sc;
  }

  // ---------- Update ----------
  const baseSpeed = () => (300 + Math.min(560, R.dist * 0.9)) * sc; // px/s, ramps with distance
  function update(dt) {
    R.t += dt;
    if (R.mode === 'crash') { R.crashT += dt; R.shake = Math.max(0, R.shake - dt); return; }
    let v = baseSpeed();
    if (R.boost > 0) { v *= 1.6; R.boost -= dt; if (R.boost <= 0) { R.boost = 0; renderChips(); } }
    if (R.slow > 0) { v *= 0.55 + 0.45 * (1 - R.slow / 0.9); R.slow -= dt; }
    if (R.coupon > 0) { R.coupon -= dt; if (R.coupon <= 0) { R.coupon = 0; renderChips(); } }
    R.inv = Math.max(0, R.inv - dt); R.shake = Math.max(0, R.shake - dt);
    R.speed = v;
    const dy = v * dt;
    R.scroll += dy;
    const m = dy / (42 * sc); R.dist += m; // distance scores 1 point per meter (see score())
    R.nextRow -= dy; if (R.nextRow <= 0) spawnRow();
    // Steering: ease toward the lane, tilt with the move.
    const tx = laneX(R.lane), k = reduced() ? 1 : Math.min(1, dt * 16);
    const prevX = R.x; R.x += (tx - R.x) * k; R.tilt = clamp((R.x - prevX) / (dt || 1) / 900, -0.35, 0.35);
    for (const e of R.ents) { e.y += dy; if (e.kind === 'cart') e.wob += dt * 4; if (e.type === 'pickup') e.bob += dt * 4; }
    // Collisions
    const ph = 74 * sc;
    for (const e of R.ents) {
      if (e.dead) continue;
      const ex = laneX(e.lane);
      const overlapX = Math.abs(ex - R.x) < (e.type === 'pickup' ? laneW * 0.55 : laneW * 0.5);
      const overlapY = Math.abs(e.y - py) < (e.h + ph) * 0.42;
      if (!overlapX || !overlapY) continue;
      if (e.type === 'pickup') collect(e);
      else if (R.boost > 0) smash(e);
      else if (!R.inv) hit(e);
    }
    R.ents = R.ents.filter((e) => !e.dead && e.y < H + 140 * sc);
    hud();
  }
  const score = () => Math.floor(R.dist) + R.pts;
  function screenPt(x, y) { const r = cv.getBoundingClientRect(); return [r.left + x, r.top + y]; }

  function collect(e) {
    e.dead = true;
    const [sx, sy] = screenPt(laneX(e.lane), e.y);
    const mult = R.coupon ? 2 : 1;
    if (e.kind === 'boost') {
      R.boost = 3; R.boosts += 1; R.inv = Math.max(R.inv, 0.3);
      [330, 440, 660, 880, 1320].forEach((f, i) => tone(f, 0.12, 'sawtooth', 0.06, 200, i * 0.04)); buzz([10, 20, 30]);
      burst(sx, sy, 26, 1.2, ['#57d8ff', '#ffffff', '#a78bfa']); floatAt(sx, sy, '⚡ BOOST!'); announce('Boost! Smash through anything for 3 seconds.');
    } else if (e.kind === 'coupon') {
      R.coupon = 6; R.coupons += 1; R.pts += 100;
      sfx.power(); buzz([10, 30, 10]); burst(sx, sy, 20, 1, ['#ff6fb5', '#ffcf64', '#ffffff']); floatAt(sx, sy, '🎟️ +100 · 2× points!'); announce('Coupon: double points for 6 seconds.');
    } else {
      R.items += 1;
      let gain = 50;
      const li = R.list.find((g) => !g.got && g.name === e.name);
      if (li) { li.got = true; gain = 150; renderList(li.name); }
      gain *= mult; R.pts += gain;
      sfx.add(Math.min(R.items % 8, 8)); buzz(12);
      burst(sx, sy, li ? 18 : 10, li ? 1 : 0.7, li ? ['#ffcf64', '#5cf2b0', '#ffffff'] : undefined);
      floatAt(sx, sy, `${li ? '✓ ' : ''}+${gain}`);
      if (li && R.list.every((g) => g.got)) listDone();
    }
    renderChips();
  }
  function listDone() {
    R.lists += 1; R.pts += 1000 * (R.coupon ? 2 : 1);
    const healed = R.hits > 0; if (healed) { R.hits -= 1; renderHearts(); }
    sfx.gold(); sfx.win(true); buzz([20, 50, 20, 50, 40]); confetti();
    popText('LIST DONE! +1,000');
    announce(`Shopping list complete! Plus 1000${healed ? ' and a heart back' : ''}.`);
    setTimeout(() => { if (R.mode === 'run' || R.mode === 'paused') newList(); }, 700);
  }
  function smash(e) {
    e.dead = true; R.smashed += 1; R.pts += 25;
    const [sx, sy] = screenPt(laneX(e.lane), e.y);
    K.noise(0.18, 0.18, 1200); tone(180, 0.15, 'square', 0.08, -80); buzz(20);
    burst(sx, sy, 22, 1.2, ['#57d8ff', '#ffffff', '#ffcf64']); floatAt(sx, sy, 'SMASH +25');
  }
  function hit(e) {
    e.dead = true; R.hits += 1; R.inv = 1.3; R.slow = 0.9; R.shake = reduced() ? 0 : 0.35;
    const [sx, sy] = screenPt(laneX(e.lane), e.y);
    K.noise(0.35, 0.3, 300); tone(140, 0.35, 'sawtooth', 0.12, -70); buzz([60, 40, 60]);
    burst(sx, sy, 20, 1.1, ['#ff5a7a', '#ff6fb5', '#ffffff']);
    renderHearts(true);
    if (!reduced()) { wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake'); }
    if (R.hits >= MAX_HITS) return crash();
    popText(pick(['OOF!', 'WHOA!', 'CLEANUP!']), true);
    announce(`Hit a ${OBST_NAME[e.kind]}. ${MAX_HITS - R.hits} ${MAX_HITS - R.hits === 1 ? 'hit' : 'hits'} left.`);
  }
  function crash() {
    R.mode = 'crash'; R.crashT = 0; R.boost = 0; R.coupon = 0; renderChips();
    sfx.bust(); buzz([80, 40, 120]);
    popText('CRASH!', true);
    const d = Math.floor(R.dist), s = score();
    const bd = store.get('racerBestDist', 0), bs = store.get('racerBestScore', 0);
    const newD = d > bd, newS = s > bs;
    if (newD) store.set('racerBestDist', d); if (newS) store.set('racerBestScore', s);
    R.final = { d, s, newD, newS, bd: Math.max(bd, d), bs: Math.max(bs, s) };
    announce(`Crashed! ${d} meters, score ${s}.`);
    setTimeout(() => { if (R.mode === 'crash') results(); }, reduced() ? 150 : 1100);
  }
  function results() {
    R.mode = 'done';
    const f = R.final;
    $('rd-title').textContent = f.d >= 1000 ? 'Legendary run!' : f.d >= 400 ? 'Great run!' : 'Crashed!';
    $('rd-best').classList.toggle('hidden', !(f.newD || f.newS));
    $('rd-best').textContent = f.newD && f.newS ? 'New best distance & score!' : f.newD ? 'New best distance!' : 'New best score!';
    $('rd-dist').textContent = f.d.toLocaleString('en-US') + ' m';
    $('rd-score').textContent = f.s.toLocaleString('en-US');
    $('rd-break').innerHTML = [['🛍️ Items grabbed', R.items], ['📝 Lists completed', R.lists], ['🎟️ Coupons', R.coupons], ['⚡ Boosts', R.boosts], ...(R.smashed ? [['💥 Smashed', R.smashed]] : []),
      ['Best distance', f.bd.toLocaleString('en-US') + ' m'], ['Best score', f.bs.toLocaleString('en-US'), 'total']].map(([k, v, c]) => `<li class="${c || ''}"><span>${k}</span><b>${v}</b></li>`).join('');
    $('ov-racer-done').classList.remove('hidden'); $('rd-again').focus({ preventScroll: true });
    if (f.newD || f.newS) { confetti(); sfx.win(true); }
  }

  // ---------- HUD ----------
  let shownS = -1, shownD = -1;
  function hud() {
    const d = Math.floor(R.dist), s = score();
    if (d !== shownD) { shownD = d; $('r-dist').textContent = d.toLocaleString('en-US'); }
    if (s !== shownS) { shownS = s; $('r-score').textContent = s.toLocaleString('en-US'); }
  }
  function renderHearts(lost) {
    const left = MAX_HITS - R.hits;
    $('r-hearts').innerHTML = [0, 1, 2].map((i) => `<span class="${i >= left ? 'off' : ''}${lost && i === left ? ' lost' : ''}">❤️</span>`).join('');
    $('r-hearts').setAttribute('aria-label', `${left} ${left === 1 ? 'hit' : 'hits'} left`);
  }
  function renderList(popName) {
    $('r-list').innerHTML = '<span class="lbl">List</span>' + R.list.map((g) => `<span class="r-item${g.got ? ' got' : ''}${g.name === popName ? ' pop' : ''}" title="${g.name}" aria-label="${g.name}${g.got ? ', got it' : ''}">${g.emoji}</span>`).join('');
  }
  function renderChips() {
    const c = [];
    if (R.boost > 0) c.push('<span class="chip double">⚡ BOOST</span>');
    if (R.coupon > 0) c.push('<span class="chip coupon">🎟️ 2× points</span>');
    $('r-chips').innerHTML = c.join('');
  }
  function floatAt(x, y, text) {
    const f = document.createElement('div'); f.className = 'float-pts'; f.textContent = text;
    f.style.left = clamp(x - 40, 6, innerWidth - 150) + 'px'; f.style.top = (y - 30) + 'px';
    document.body.appendChild(f); setTimeout(() => f.remove(), 850);
  }

  // ---------- Drawing ----------
  const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); };
  const SHELF_COLS = ['#ff6fb5', '#57d8ff', '#ffcf64', '#a78bfa', '#5cf2b0', '#ff9b6b'];
  function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n = n ^ (n >>> 4); n = Math.imul(n, 0x27d4eb2d); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let sx = 0, sy = 0;
    if (R.shake > 0) { sx = (Math.random() - 0.5) * 12 * R.shake / 0.35; sy = (Math.random() - 0.5) * 8 * R.shake / 0.35; }
    ctx.save(); ctx.translate(sx, sy);
    // Floor
    const fg = ctx.createLinearGradient(0, 0, 0, H); fg.addColorStop(0, '#221338'); fg.addColorStop(1, '#2d1a4a');
    ctx.fillStyle = fg; ctx.fillRect(-20, -20, W + 40, H + 40);
    // Floor tiles (1×)
    const tile = 64 * sc, off = R.scroll % tile;
    ctx.strokeStyle = 'rgba(167,139,250,.10)'; ctx.lineWidth = 1;
    for (let y = -tile + off; y < H + tile; y += tile) { ctx.beginPath(); ctx.moveTo(side, y); ctx.lineTo(W - side, y); ctx.stroke(); }
    for (let i = 1; i < 6; i++) { const x = side + (road * i) / 6; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    // Far layer (0.45×): overhead aisle banners glowing on the floor
    const bgap = 520 * sc, boff = (R.scroll * 0.45) % bgap;
    for (let y = -bgap + boff; y < H + bgap; y += bgap) {
      const n = Math.floor((R.scroll * 0.45 - y) / bgap);
      const g = ctx.createRadialGradient(W / 2, y, 0, W / 2, y, road * 0.6); g.addColorStop(0, n % 2 ? 'rgba(255,111,181,.16)' : 'rgba(87,216,255,.14)'); g.addColorStop(1, 'transparent');
      ctx.fillStyle = g; ctx.fillRect(side, y - road * 0.6, road, road * 1.2);
      ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.font = `900 ${13 * sc}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`AISLE ${((Math.abs(n) % 12) + 1)}`, W / 2, y);
    }
    // Lane dashes (1×)
    ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 3 * sc; ctx.setLineDash([22 * sc, 26 * sc]); ctx.lineDashOffset = -R.scroll;
    for (let l = 1; l < LANES; l++) { const x = side + laneW * l; ctx.beginPath(); ctx.moveTo(x, -50); ctx.lineTo(x, H + 50); ctx.stroke(); }
    ctx.setLineDash([]);
    // Shelves both sides (1×) with product blocks
    drawShelves(0); drawShelves(1);
    // Speed lines while boosting
    if (R.boost > 0 && !reduced()) {
      ctx.strokeStyle = 'rgba(87,216,255,.35)'; ctx.lineWidth = 2;
      for (let i = 0; i < 14; i++) { const x = side + hash(i * 7 + 1) * road, len = 40 + hash(i * 13) * 60, y = ((R.scroll * 1.5 + hash(i * 31) * H * 2) % (H + 100)) - 100; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + len); ctx.stroke(); }
    }
    // Entities (sorted by y so nearer ones draw on top)
    const ents = R.ents.slice().sort((a, b) => a.y - b.y);
    for (const e of ents) e.type === 'pickup' ? drawPickup(e) : drawObstacle(e);
    drawPlayer();
    // Near layer (1.3×): ceiling light streaks crossing the top
    const lgap = 300 * sc, loff = (R.scroll * 1.3) % lgap;
    for (let y = -lgap + loff; y < H + lgap; y += lgap) {
      const g = ctx.createLinearGradient(0, y - 6, 0, y + 6); g.addColorStop(0, 'transparent'); g.addColorStop(0.5, 'rgba(255,255,255,.07)'); g.addColorStop(1, 'transparent');
      ctx.fillStyle = g; ctx.fillRect(0, y - 6, W, 12);
    }
    // Vignette
    const vg = ctx.createRadialGradient(W / 2, H * 0.6, H * 0.3, W / 2, H * 0.6, H * 0.9); vg.addColorStop(0, 'transparent'); vg.addColorStop(1, 'rgba(10,5,25,.55)');
    ctx.fillStyle = vg; ctx.fillRect(-20, -20, W + 40, H + 40);
    if (R.inv > 0 && R.hits && !R.boost) { ctx.fillStyle = `rgba(255,90,122,${0.12 * (R.inv / 1.3)})`; ctx.fillRect(-20, -20, W + 40, H + 40); }
    ctx.restore();
  }
  function drawShelves(right) {
    const x0 = right ? W - side : 0;
    const g = ctx.createLinearGradient(x0, 0, x0 + side, 0);
    g.addColorStop(0, right ? 'rgba(36,20,56,.9)' : 'rgba(66,38,92,.95)'); g.addColorStop(1, right ? 'rgba(66,38,92,.95)' : 'rgba(36,20,56,.9)');
    ctx.fillStyle = g; ctx.fillRect(x0, -20, side, H + 40);
    // neon edge
    ctx.fillStyle = right ? 'rgba(87,216,255,.55)' : 'rgba(255,111,181,.55)';
    ctx.fillRect(right ? x0 : x0 + side - 2, -20, 2, H + 40); ctx.globalAlpha = 0.18; ctx.fillRect(right ? x0 : x0 + side - 8, -20, 8, H + 40); ctx.globalAlpha = 1;
    const gap = 46 * sc, off = R.scroll % gap, base = Math.floor(R.scroll / gap);
    for (let i = -1, y = -gap + off; y < H + gap; y += gap, i++) {
      const n = base - i + (right ? 999 : 0);
      ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(x0 + 3, y + gap - 4, side - 6, 3);
      const cols = 2;
      for (let c = 0; c < cols; c++) {
        const hsh = hash(n * 5 + c);
        if (hsh < 0.18) continue;
        const bw = (side - 10) / cols - 3, bh = (gap - 12) * (0.55 + hash(n * 11 + c) * 0.4);
        ctx.fillStyle = SHELF_COLS[Math.floor(hsh * SHELF_COLS.length)];
        ctx.globalAlpha = 0.55; rr(x0 + 5 + c * (bw + 3), y + gap - 5 - bh, bw, bh, 3); ctx.fill(); ctx.globalAlpha = 1;
      }
    }
  }
  function drawPickup(e) {
    const x = laneX(e.lane), y = e.y + (reduced() ? 0 : Math.sin(e.bob) * 3), s = 46 * sc;
    ctx.save();
    if (e.kind === 'boost') {
      ctx.shadowColor = '#57d8ff'; ctx.shadowBlur = 22;
      const g = ctx.createRadialGradient(x - s * 0.15, y - s * 0.15, 2, x, y, s * 0.55); g.addColorStop(0, '#fff'); g.addColorStop(1, '#57d8ff');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, s * 0.5, 0, 6.283); ctx.fill(); ctx.shadowBlur = 0;
      ctx.font = `${s * 0.55}px "Noto Color Emoji", "Apple Color Emoji", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; if (!(window.MiniIcons && MiniIcons.text(ctx, '⚡', x, y, s * 0.6))) ctx.fillText('⚡', x, y + 1);
    } else if (e.kind === 'coupon') {
      ctx.translate(x, y); ctx.rotate(-0.12);
      ctx.shadowColor = '#ff6fb5'; ctx.shadowBlur = 20;
      const g = ctx.createLinearGradient(-s * 0.6, 0, s * 0.6, 0); g.addColorStop(0, '#ff6fb5'); g.addColorStop(1, '#ffcf64');
      ctx.fillStyle = g; rr(-s * 0.62, -s * 0.36, s * 1.24, s * 0.72, 8); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillStyle = '#241438'; ctx.beginPath(); ctx.arc(-s * 0.62, 0, s * 0.11, 0, 6.283); ctx.arc(s * 0.62, 0, s * 0.11, 0, 6.283); ctx.fill();
      ctx.font = `1000 ${s * 0.34}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('2× PTS', 0, 1);
    } else {
      ctx.shadowColor = e.listed ? '#ffcf64' : 'rgba(167,139,250,.8)'; ctx.shadowBlur = e.listed ? 22 : 14;
      const g = ctx.createLinearGradient(x, y - s / 2, x, y + s / 2); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#ece2ff');
      ctx.fillStyle = g; rr(x - s / 2, y - s / 2, s, s, 14 * sc); ctx.fill(); ctx.shadowBlur = 0;
      if (e.listed) { ctx.strokeStyle = '#ffcf64'; ctx.lineWidth = 3; rr(x - s / 2, y - s / 2, s, s, 14 * sc); ctx.stroke(); }
      ctx.font = `${s * 0.62}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; if (!(window.MiniIcons && MiniIcons.text(ctx, e.emoji, x, y, s * 0.7))) ctx.fillText(e.emoji, x, y + 2);
      if (e.listed) { ctx.fillStyle = '#ffcf64'; ctx.beginPath(); ctx.arc(x + s / 2 - 2, y - s / 2 + 2, 8 * sc, 0, 6.283); ctx.fill(); ctx.fillStyle = '#241438'; ctx.font = `900 ${10 * sc}px Inter, sans-serif`; ctx.fillText('★', x + s / 2 - 2, y - s / 2 + 3); }
    }
    ctx.restore();
  }
  function drawObstacle(e) {
    const x = laneX(e.lane), y = e.y, w = Math.min(laneW * 0.66, 78 * sc);
    ctx.save();
    // soft shadow
    ctx.fillStyle = 'rgba(10,5,25,.4)'; ctx.beginPath(); ctx.ellipse(x, y + e.h * 0.42, w * 0.55, 8 * sc, 0, 0, 6.283); ctx.fill();
    if (e.kind === 'wet') {
      ctx.fillStyle = 'rgba(87,216,255,.28)'; ctx.beginPath(); ctx.ellipse(x + 6, y + e.h * 0.3, w * 0.62, 12 * sc, 0.1, 0, 6.283); ctx.fill();
      ctx.shadowColor = '#ffcf64'; ctx.shadowBlur = 16;
      const g = ctx.createLinearGradient(x, y - e.h / 2, x, y + e.h / 2); g.addColorStop(0, '#ffe08a'); g.addColorStop(1, '#ffb84d');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - w * 0.18, y - e.h * 0.45); ctx.lineTo(x + w * 0.18, y - e.h * 0.45); ctx.lineTo(x + w * 0.4, y + e.h * 0.38); ctx.lineTo(x - w * 0.4, y + e.h * 0.38); ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0; ctx.fillStyle = '#241438';
      ctx.beginPath(); ctx.moveTo(x, y - e.h * 0.22); ctx.lineTo(x + w * 0.17, y + e.h * 0.16); ctx.lineTo(x - w * 0.17, y + e.h * 0.16); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffcf64'; ctx.font = `1000 ${14 * sc}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', x, y + e.h * 0.02);
    } else if (e.kind === 'boxes') {
      const bx = [[-0.32, 0.05, 0.15, 0.55], [0.12, -0.12, -0.2, 0.5], [-0.05, -0.38, 0.35, 0.36]];
      for (const [dx, dy, rot, sz] of bx) {
        ctx.save(); ctx.translate(x + dx * w, y + dy * e.h); ctx.rotate(rot);
        const s = w * sz; const g = ctx.createLinearGradient(0, -s / 2, 0, s / 2); g.addColorStop(0, '#d9a66b'); g.addColorStop(1, '#a8733f');
        ctx.fillStyle = g; rr(-s / 2, -s / 2, s, s, 5); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(-s / 2, -3, s, 6);
        ctx.restore();
      }
      ctx.font = `${16 * sc}px "Noto Color Emoji", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      [['🥫', x + w * 0.42, y + e.h * 0.3], ['🍝', x - w * 0.45, y - e.h * 0.25]].forEach(([t, tx, ty]) => { if (!(window.MiniIcons && MiniIcons.text(ctx, t, tx, ty, 18 * sc))) ctx.fillText(t, tx, ty); });
    } else if (e.kind === 'cart') {
      const dx = reduced() ? 0 : Math.sin(e.wob) * 4;
      ctx.translate(x + dx, y); ctx.rotate(reduced() ? 0 : Math.sin(e.wob * 0.7) * 0.06);
      const bw = w * 0.86, bh = e.h * 0.62;
      ctx.shadowColor = '#ff5a7a'; ctx.shadowBlur = 18; ctx.strokeStyle = '#ff6fb5'; ctx.lineWidth = 4 * sc;
      ctx.fillStyle = 'rgba(255,111,181,.18)'; rr(-bw / 2, -bh / 2, bw, bh, 8); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
      ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,.35)';
      for (let i = 1; i < 4; i++) { const gx = -bw / 2 + (bw * i) / 4; ctx.beginPath(); ctx.moveTo(gx, -bh / 2 + 4); ctx.lineTo(gx, bh / 2 - 4); ctx.stroke(); }
      for (let i = 1; i < 3; i++) { const gy = -bh / 2 + (bh * i) / 3; ctx.beginPath(); ctx.moveTo(-bw / 2 + 4, gy); ctx.lineTo(bw / 2 - 4, gy); ctx.stroke(); }
      ctx.strokeStyle = '#ff6fb5'; ctx.lineWidth = 4 * sc; ctx.beginPath(); ctx.moveTo(-bw * 0.42, -bh / 2 - 12 * sc); ctx.lineTo(bw * 0.42, -bh / 2 - 12 * sc); ctx.stroke(); // handle (faces you: it's coming back up the aisle)
      ctx.fillStyle = '#ffcf64'; for (const [cx, cy] of [[-bw / 2 + 5, bh / 2 + 4], [bw / 2 - 5, bh / 2 + 4]]) { ctx.beginPath(); ctx.arc(cx, cy, 5 * sc, 0, 6.283); ctx.fill(); }
    } else { // ladder
      const lw = w * 0.62;
      ctx.shadowColor = '#a78bfa'; ctx.shadowBlur = 14; ctx.strokeStyle = '#c9b6ff'; ctx.lineWidth = 5 * sc; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - lw / 2, y - e.h / 2); ctx.lineTo(x - lw / 2, y + e.h / 2); ctx.moveTo(x + lw / 2, y - e.h / 2); ctx.lineTo(x + lw / 2, y + e.h / 2); ctx.stroke();
      ctx.shadowBlur = 0; ctx.lineWidth = 3.5 * sc; ctx.strokeStyle = '#ece2ff';
      for (let i = 0; i < 6; i++) { const ly = y - e.h / 2 + 10 + (i * (e.h - 20)) / 5; ctx.beginPath(); ctx.moveTo(x - lw / 2, ly); ctx.lineTo(x + lw / 2, ly); ctx.stroke(); }
      ctx.fillStyle = '#ffcf64'; rr(x - lw / 2 - 4, y - e.h / 2 - 6, lw + 8, 10 * sc, 4); ctx.fill();
    }
    ctx.restore();
  }
  function drawPlayer() {
    if (R.inv > 0 && !R.boost && R.mode === 'run' && Math.floor(R.inv * 12) % 2 === 0) return; // blink while recovering
    const w = Math.min(laneW * 0.68, 80 * sc), h = 74 * sc;
    ctx.save(); ctx.translate(R.x, py); ctx.rotate(R.mode === 'crash' ? Math.min(1.2, R.crashT * 3) * (R.lane === 0 ? -1 : 1) : R.tilt);
    // boost flame trail
    if (R.boost > 0) {
      const fl = ctx.createLinearGradient(0, h * 0.4, 0, h * 1.6); fl.addColorStop(0, 'rgba(87,216,255,.9)'); fl.addColorStop(1, 'transparent');
      ctx.fillStyle = fl; ctx.beginPath(); ctx.moveTo(-w * 0.35, h * 0.4); ctx.lineTo(w * 0.35, h * 0.4); ctx.lineTo(0, h * (1.3 + (reduced() ? 0 : Math.random() * 0.3))); ctx.closePath(); ctx.fill();
    }
    // glow under
    const gl = ctx.createRadialGradient(0, h * 0.1, 4, 0, h * 0.1, w); gl.addColorStop(0, R.boost ? 'rgba(87,216,255,.55)' : 'rgba(255,111,181,.4)'); gl.addColorStop(1, 'transparent');
    ctx.fillStyle = gl; ctx.fillRect(-w, -h, w * 2, h * 2);
    // basket
    const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0); g.addColorStop(0, '#57d8ff'); g.addColorStop(1, '#ff6fb5');
    ctx.shadowColor = R.boost ? '#57d8ff' : '#ff6fb5'; ctx.shadowBlur = 20;
    ctx.strokeStyle = g; ctx.lineWidth = 4.5 * sc; ctx.fillStyle = 'rgba(36,20,56,.85)';
    rr(-w / 2, -h / 2, w, h * 0.72, 10); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1.5;
    for (let i = 1; i < 4; i++) { const gx = -w / 2 + (w * i) / 4; ctx.beginPath(); ctx.moveTo(gx, -h / 2 + 5); ctx.lineTo(gx, -h / 2 + h * 0.72 - 5); ctx.stroke(); }
    // goods peeking out
    ctx.font = `${18 * sc}px "Noto Color Emoji", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const got = R.list.filter((x) => x.got).slice(0, 3);
    got.forEach((x, i) => { const tx = -w * 0.25 + i * w * 0.25, ty = -h * 0.2; if (!(window.MiniIcons && MiniIcons.text(ctx, x.emoji, tx, ty, 20 * sc))) ctx.fillText(x.emoji, tx, ty); });
    // handle (you push from the bottom)
    ctx.strokeStyle = g; ctx.lineWidth = 5 * sc; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-w * 0.45, h * 0.36); ctx.lineTo(w * 0.45, h * 0.36); ctx.stroke();
    ctx.fillStyle = '#ffcf64'; for (const cx of [-w / 2 + 6, w / 2 - 6]) { ctx.beginPath(); ctx.arc(cx, h * 0.26, 5 * sc, 0, 6.283); ctx.fill(); ctx.beginPath(); ctx.arc(cx, -h / 2 - 1, 4.5 * sc, 0, 6.283); ctx.fill(); }
    ctx.restore();
  }

  // ---------- Loop ----------
  function loop(now) {
    const dt = Math.min(0.08, (now - R.last) / 1000); R.last = now; // slow devices still move at real speed (0.08s × max speed < one obstacle)
    if (R.mode === 'run' || R.mode === 'crash') update(dt);
    if (R.mode !== 'idle') draw();
    R.raf = requestAnimationFrame(loop);
  }

  // ---------- Input ----------
  function steer(d) {
    if (R.mode !== 'run') return;
    const nl = clamp(R.lane + d, 0, LANES - 1);
    if (nl === R.lane) { tone(200, 0.05, 'sine', 0.05); buzz(4); return; }
    R.lane = nl; tone(d < 0 ? 520 : 600, 0.07, 'triangle', 0.08, d < 0 ? -120 : 120); buzz(6);
    $('r-hint').classList.add('gone');
  }
  // one swipe/tap per finger (by pointerId), so a second thumb never hijacks or cancels the first one's swipe
  const downs = new Map();
  wrap.addEventListener('pointerdown', (e) => { e.preventDefault(); try { wrap.setPointerCapture(e.pointerId); } catch {} downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), done: false }); });
  wrap.addEventListener('pointermove', (e) => {
    const down = downs.get(e.pointerId);
    if (!down || down.done) return;
    const dx = e.clientX - down.x;
    if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(e.clientY - down.y)) { steer(dx < 0 ? -1 : 1); down.done = true; }
  });
  wrap.addEventListener('pointerup', (e) => {
    const down = downs.get(e.pointerId);
    if (!down) return;
    if (!down.done) {
      const dx = e.clientX - down.x;
      if (Math.abs(dx) > 28) steer(dx < 0 ? -1 : 1);
      else { const r = wrap.getBoundingClientRect(); steer(e.clientX < r.left + r.width / 2 ? -1 : 1); }
    }
    downs.delete(e.pointerId);
  });
  wrap.addEventListener('pointercancel', (e) => { downs.delete(e.pointerId); });
  function pause() { if (R.mode !== 'run') return; R.mode = 'paused'; $('p2-line').textContent = 'Your cart is parked.'; $('ov-pause2').classList.remove('hidden'); announce('Paused'); }
  function resume() { if (R.mode !== 'paused') return; R.mode = 'run'; $('ov-pause2').classList.add('hidden'); R.last = performance.now(); }
  $('r-pause').addEventListener('click', () => (R.mode === 'paused' ? resume() : pause()));
  $('rd-again').addEventListener('click', () => { sfx.click(); start(); });
  $('p2-resume').addEventListener('click', () => { if (document.body.dataset.game === 'racer') resume(); });
  $('p2-restart').addEventListener('click', () => { if (document.body.dataset.game === 'racer') { $('ov-pause2').classList.add('hidden'); start(); } });
  document.addEventListener('keydown', (e) => {
    if (document.body.dataset.game !== 'racer' || R.mode === 'idle' || R.mode === 'done') return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { R.mode === 'paused' ? resume() : pause(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { e.preventDefault(); steer(-1); }
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { e.preventDefault(); steer(1); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && document.body.dataset.game === 'racer') pause(); });
  window.addEventListener('resize', () => { if (R.mode !== 'idle') { const lane = R.lane; resize(); R.x = laneX(lane); } });

  K.register('racer', {
    start, stop, bests,
    state: () => ({ mode: R.mode, lane: R.lane, x: R.x, hits: R.hits, dist: R.dist, score: R.mode === 'idle' ? 0 : score(), items: R.items, coupons: R.coupons, boosts: R.boosts,
      boost: R.boost, coupon: R.coupon, inv: R.inv, speed: R.speed, playerY: py, laneW, lists: R.lists,
      list: (R.list || []).map((g) => ({ name: g.name, got: g.got })),
      ents: (R.ents || []).filter((e) => !e.dead).map((e) => ({ id: e.id, type: e.type, kind: e.kind, lane: e.lane, y: e.y, name: e.name })) }),
  });
})();
