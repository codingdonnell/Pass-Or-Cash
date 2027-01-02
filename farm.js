// Glow Acres: the Pass or Cash farm game (/farm). Till, plant, water and harvest crops through seasons and a day/night
// cycle, raise animals, run processing buildings, sell at the market and fill orders, level up to unlock more.
// Purely for fun: coins are pretend and exist only in this game. No real money, no Pass or Cash tokens, no purchases,
// no wagering, nothing leaves this device (the farm is saved in localStorage). Time runs on timestamps, so the farm
// keeps growing while the page is closed. ?speed=N runs the clock N times faster (tests / demos) and adds a debug hook.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const SPEED = clamp(Number(qs.get('speed')) || 1, 0.1, 5000);
  const DEBUG = qs.has('debug') || qs.has('speed');
  const SAVE_KEY = 'glowacres_save_v1', PREF_KEY = 'glowacres_prefs';
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const COIN = '<span class="coin" aria-hidden="true"></span>';

  // ---------- World layout (tiles) ----------
  const T = 64, COLS = 18, ROWS = 16, MARGIN = 4; // MARGIN tiles of scenery around the farm
  const DAY = 600;               // one in-game day = 10 real minutes at speed 1
  const SEASON_DAYS = 3;
  const SEASONS = [
    { id: 'sp', name: 'Spring', icon: '🌸', grass: ['#63d69a', '#3fb07e'] },
    { id: 'su', name: 'Summer', icon: '☀️', grass: ['#6fdc8a', '#3aa868'] },
    { id: 'fa', name: 'Fall', icon: '🍂', grass: ['#c9c46a', '#a0904a'] },
    { id: 'wi', name: 'Winter', icon: '❄️', grass: ['#cfe3f2', '#9fbad6'] },
  ];
  const FIELD = { c: 1, r: 5 };
  const FIELD_SIZES = [[4, 4], [6, 4], [6, 6], [8, 6], [8, 8], [10, 8]];
  const EXPANSIONS = [null, { lvl: 2, cost: 150 }, { lvl: 3, cost: 400 }, { lvl: 5, cost: 900 }, { lvl: 7, cost: 1800 }, { lvl: 9, cost: 3500 }];
  const GH = { c: 1, r: 14, w: 6, h: 2 };

  // ---------- Items ----------
  // Crops: seed cost, base sell, grow seconds (game time, while wet), xp, level, seasons, regrow seconds, yield.
  const CROPS = {
    wheat: { e: '🌾', n: 'Wheat', seed: 2, sell: 5, grow: 60, xp: 1, lvl: 1, s: ['sp', 'su', 'fa'], y: 2, leaf: '#d8c75a' },
    carrot: { e: '🥕', n: 'Carrot', seed: 5, sell: 12, grow: 110, xp: 2, lvl: 1, s: ['sp', 'fa', 'wi'], y: 1, leaf: '#4fcf6a' },
    corn: { e: '🌽', n: 'Corn', seed: 8, sell: 19, grow: 170, xp: 3, lvl: 2, s: ['su', 'fa'], y: 1, leaf: '#58c95a' },
    potato: { e: '🥔', n: 'Potato', seed: 10, sell: 23, grow: 190, xp: 3, lvl: 3, s: ['sp', 'fa', 'wi'], y: 1, leaf: '#5bbf62' },
    tomato: { e: '🍅', n: 'Tomato', seed: 20, sell: 17, grow: 230, xp: 4, lvl: 4, s: ['su'], regrow: 110, y: 1, leaf: '#3fb85e' },
    strawberry: { e: '🍓', n: 'Strawberry', seed: 30, sell: 21, grow: 280, xp: 5, lvl: 5, s: ['sp'], regrow: 140, y: 1, leaf: '#46c46b' },
    cabbage: { e: '🥬', n: 'Cabbage', seed: 15, sell: 33, grow: 290, xp: 5, lvl: 5, s: ['sp', 'fa', 'wi'], y: 1, leaf: '#7ee08a' },
    sugarcane: { e: '🎋', n: 'Sugarcane', seed: 12, sell: 25, grow: 230, xp: 4, lvl: 6, s: ['su', 'fa'], y: 1, leaf: '#72d66a' },
    sunflower: { e: '🌻', n: 'Sunflower', seed: 25, sell: 58, grow: 400, xp: 7, lvl: 7, s: ['su'], y: 1, leaf: '#4cbf55' },
    blueberry: { e: '🫐', n: 'Blueberry', seed: 40, sell: 29, grow: 350, xp: 7, lvl: 8, s: ['su'], regrow: 170, y: 1, leaf: '#3aa866' },
    pumpkin: { e: '🎃', n: 'Pumpkin', seed: 50, sell: 135, grow: 700, xp: 12, lvl: 9, s: ['fa'], y: 1, leaf: '#4fae4a' },
    grapes: { e: '🍇', n: 'Grapes', seed: 60, sell: 44, grow: 460, xp: 9, lvl: 11, s: ['fa'], regrow: 230, y: 1, leaf: '#56b860' },
  };
  const ANIMALS = {
    chicken: { e: '🐔', pl: 'Chickens', n: 'Chicken', cost: 60, lvl: 2, prod: 'egg', time: 120, feed: 1, xp: 2, pen: 'coop' },
    cow: { e: '🐄', pl: 'Cows', n: 'Cow', cost: 300, lvl: 4, prod: 'milk', time: 240, feed: 2, xp: 4, pen: 'pasture' },
    sheep: { e: '🐑', pl: 'Sheep', n: 'Sheep', cost: 450, lvl: 6, prod: 'wool', time: 330, feed: 2, xp: 5, pen: 'sheepfold' },
    pig: { e: '🐖', pl: 'Pigs', n: 'Pig', cost: 700, lvl: 8, prod: 'truffle', time: 460, feed: 3, xp: 7, pen: 'sty' },
  };
  const PENS = {
    coop: { n: 'Chicken Coop', e: '🐔', animal: 'chicken', c: 12, r: 5, w: 3, h: 3, cost: 100, lvl: 2, house: '#ffb36b' },
    pasture: { n: 'Cow Pasture', e: '🐄', animal: 'cow', c: 15, r: 5, w: 3, h: 3, cost: 400, lvl: 4, house: '#8fd3ff' },
    sheepfold: { n: 'Sheepfold', e: '🐑', animal: 'sheep', c: 12, r: 9, w: 3, h: 3, cost: 650, lvl: 6, house: '#d7b8ff' },
    sty: { n: 'Pig Sty', e: '🐖', animal: 'pig', c: 15, r: 9, w: 3, h: 3, cost: 900, lvl: 8, house: '#ff9ec7' },
  };
  const GOODS = {
    egg: { e: '🥚', n: 'Egg', sell: 14, kind: 'animal' }, milk: { e: '🥛', n: 'Milk', sell: 34, kind: 'animal' },
    wool: { e: '🧶', n: 'Wool', sell: 52, kind: 'animal' }, truffle: { e: '🍄', n: 'Truffle', sell: 105, kind: 'animal' },
    feed: { e: '🥣', n: 'Feed', sell: 3, kind: 'feed', buy: 6 },
    bread: { e: '🍞', n: 'Bread', sell: 38, kind: 'good' }, cookies: { e: '🍪', n: 'Cookies', sell: 92, kind: 'good' }, pie: { e: '🥧', n: 'Pumpkin Pie', sell: 330, kind: 'good' },
    butter: { e: '🧈', n: 'Butter', sell: 96, kind: 'good' }, cheese: { e: '🧀', n: 'Cheese', sell: 150, kind: 'good' },
    sweater: { e: '🧥', n: 'Sweater', sell: 175, kind: 'good' }, scarf: { e: '🧣', n: 'Scarf', sell: 112, kind: 'good' },
    jam: { e: '🫙', n: 'Berry Jam', sell: 118, kind: 'good' }, sauce: { e: '🥫', n: 'Tomato Sauce', sell: 86, kind: 'good' }, juice: { e: '🧃', n: 'Grape Juice', sell: 140, kind: 'good' },
  };
  const BUILDINGS = {
    feedmill: { n: 'Feed Mill', e: '🏭', c: 10, r: 1, w: 2, h: 2, cost: 250, lvl: 3, wall: ['#ffe29a', '#e0a64c'], roof: ['#ff8a5c', '#d95a3c'],
      recipes: [{ out: 'feed', q: 4, in: { wheat: 2, corn: 1 }, time: 60, xp: 2 }, { out: 'feed', q: 2, in: { wheat: 3 }, time: 45, xp: 1 }] },
    bakery: { n: 'Bakery', e: '🥐', c: 12, r: 1, w: 2, h: 2, cost: 600, lvl: 4, wall: ['#ffd6e7', '#f29ac0'], roof: ['#a78bfa', '#7a5ce0'],
      recipes: [{ out: 'bread', q: 1, in: { wheat: 3 }, time: 120, xp: 3 }, { out: 'cookies', q: 1, in: { wheat: 2, egg: 1, sugarcane: 1 }, time: 180, xp: 6 }, { out: 'pie', q: 1, in: { pumpkin: 1, wheat: 2, egg: 2 }, time: 300, xp: 14 }] },
    dairy: { n: 'Dairy', e: '🧀', c: 14, r: 1, w: 2, h: 2, cost: 900, lvl: 6, wall: ['#e6f6ff', '#9fd6f5'], roof: ['#57d8ff', '#3a8fe0'],
      recipes: [{ out: 'butter', q: 1, in: { milk: 2 }, time: 150, xp: 6 }, { out: 'cheese', q: 1, in: { milk: 3 }, time: 240, xp: 9 }] },
    loom: { n: 'Loom', e: '🧵', c: 16, r: 1, w: 2, h: 2, cost: 1400, lvl: 8, wall: ['#f1e4ff', '#c6a6f7'], roof: ['#ff6fb5', '#d1428a'],
      recipes: [{ out: 'scarf', q: 1, in: { wool: 1, blueberry: 1 }, time: 240, xp: 8 }, { out: 'sweater', q: 1, in: { wool: 2 }, time: 300, xp: 11 }] },
    jam: { n: 'Jam Kitchen', e: '🍯', c: 12, r: 13, w: 2, h: 2, cost: 1800, lvl: 10, wall: ['#fff0d6', '#ffc27a'], roof: ['#ff5a7a', '#c9345a'],
      recipes: [{ out: 'sauce', q: 1, in: { tomato: 3 }, time: 180, xp: 7 }, { out: 'jam', q: 1, in: { strawberry: 3, sugarcane: 1 }, time: 240, xp: 9 }, { out: 'juice', q: 1, in: { grapes: 2 }, time: 200, xp: 9 }] },
  };
  const FIXED = {
    house: { n: 'Farmhouse', c: 0, r: 0, w: 3, h: 3 }, barn: { n: 'Barn', c: 3, r: 0, w: 3, h: 3 }, silo: { n: 'Silo', c: 6, r: 0, w: 2, h: 3 },
    market: { n: 'Market', c: 8, r: 1, w: 2, h: 2 }, board: { n: 'Orders', c: 11, r: 4, w: 1, h: 1 }, pond: { c: 14, r: 13, w: 4, h: 3 },
  };
  const TOOLS_SHOP = {
    bigcan: { n: 'Big Watering Can', e: '🚿', lvl: 3, cost: 200, d: 'Waters 3 plots in a row with one tap.' },
    sprinkler: { n: 'Sprinkler', e: '💦', lvl: 5, cost: 350, d: 'Place on a field plot. Keeps the 8 plots around it wet, day and night.', place: 1 },
    tractor: { n: 'Tractor', e: '🚜', lvl: 5, cost: 1200, d: 'Till, plant, water and harvest a 3×3 area at once (🚜 in the tool bar).' },
    greenhouse: { n: 'Greenhouse', e: '🏡', lvl: 7, cost: 2500, d: '12 glass plots: always watered, any crop in any season, 25% faster.' },
    qsprinkler: { n: 'Quality Sprinkler', e: '⛲', lvl: 9, cost: 900, d: 'Place on a field plot. Keeps a 5×5 area wet.', place: 2 },
    autofeeder: { n: 'Auto-Feeder', e: '🤖', lvl: 10, cost: 1600, d: 'Hungry animals eat from the barn by themselves, even while you are away.' },
  };
  const itemInfo = (k) => CROPS[k] ? { e: CROPS[k].e, n: CROPS[k].n, sell: CROPS[k].sell, kind: 'crop' } : GOODS[k];
  const xpFor = (L) => Math.round(18 * Math.pow(L, 1.6)); // xp needed to go from level L to L+1
  const MAX_LEVEL = 25;

  // ---------- Seeded helpers ----------
  function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = (n + (n << 3)) | 0; n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; }
  let fxSeed = 12345;
  const rnd = () => { fxSeed = (fxSeed * 16807) % 2147483647; return fxSeed / 2147483647; };

  // ---------- State ----------
  let S = null;
  function freshState() {
    const s = {
      v: 1, t: DAY * 7 / 24, coins: 120, xp: 0, level: 1, inv: {}, seeds: { wheat: 8, carrot: 2 }, tiles: {}, fieldLvl: 0,
      siloLvl: 1, barnLvl: 1, owned: {}, sprinklers: [], buildings: {}, pens: {}, animals: [], orders: [], orderSeq: 0, aid: 0,
      sel: 'wheat', tool: 'auto', tractorOn: false,
      stats: { harvested: 0, sold: 0, earned: 0, orders: 0, made: 0, collected: 0, days: 1 }, tut: 0, hintOff: false,
      created: Date.now(), savedAt: Date.now(),
    };
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) s.tiles[key(FIELD.c + 1 + c, FIELD.r + 1 + r)] = { till: 1, wet: 0, crop: null };
    for (const b in BUILDINGS) s.buildings[b] = { built: 0, q: [], out: [] };
    for (const p in PENS) s.pens[p] = { built: 0, cap: 3 };
    return s;
  }
  const key = (c, r) => c + ',' + r;
  const dayOf = (t) => Math.floor(t / DAY) + 1;
  const seasonIdx = (t) => Math.floor((dayOf(t) - 1) / SEASON_DAYS) % 4;
  const season = (t) => SEASONS[seasonIdx(t)];
  const hourOf = (t) => ((t % DAY) / DAY) * 24;
  // Weather by day number: repeatable, so offline catch-up uses the same weather the player would have seen.
  function weatherOf(d) {
    if (d <= 1) return 'sun';
    const si = Math.floor((d - 1) / SEASON_DAYS) % 4, x = hash(d * 7919 + 17);
    if (si === 3) return x < 0.3 ? 'snow' : x < 0.55 ? 'cloud' : 'sun';
    if (si === 1 && x < 0.14) return 'heat';
    if (x < 0.22) return 'rain';
    if (x < 0.29) return 'storm';
    if (x < 0.5) return 'cloud';
    return 'sun';
  }
  const WX = { sun: { i: '☀️', n: 'Sunny' }, cloud: { i: '⛅', n: 'Cloudy' }, rain: { i: '🌧️', n: 'Rain: every plot is watered' }, storm: { i: '⛈️', n: 'Storm: watered, crops grow 10% faster' },
    heat: { i: '🔥', n: 'Heat wave: soil dries twice as fast' }, snow: { i: '🌨️', n: 'Snow: every plot is watered' } };
  const wetWeather = (w) => w === 'rain' || w === 'storm' || w === 'snow';

  const fieldSize = () => FIELD_SIZES[S.fieldLvl];
  const inField = (c, r) => { const [w, h] = fieldSize(); return c >= FIELD.c && c < FIELD.c + w && r >= FIELD.r && r < FIELD.r + h; };
  const inGH = (c, r) => !!S.owned.greenhouse && c >= GH.c && c < GH.c + GH.w && r >= GH.r && r < GH.r + GH.h;
  const isPlot = (c, r) => inField(c, r) || inGH(c, r);
  const tileAt = (c, r) => S.tiles[key(c, r)];
  let covered = new Set();
  function recomputeCover() {
    covered = new Set();
    for (const sp of S.sprinklers) { const R = sp.q === 2 ? 2 : 1; for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) covered.add(key(sp.c + dc, sp.r + dr)); }
  }
  const sprinklerAt = (c, r) => S.sprinklers.find((s) => s.c === c && s.r === r);
  function isWet(tl, c, r, t = S.t) { return inGH(c, r) || covered.has(key(c, r)) || wetWeather(weatherOf(dayOf(t))) || (tl && tl.wet > t); }
  const cropNeed = (cr) => (cr.n > 0 && CROPS[cr.k].regrow) ? CROPS[cr.k].regrow : CROPS[cr.k].grow;
  const ripe = (cr) => cr && cr.g >= cropNeed(cr);
  const cropStage = (cr) => { const p = cr.g / cropNeed(cr); return p >= 1 ? 3 : p >= 0.5 ? 2 : p >= 0.18 || cr.n > 0 ? 1 : 0; };
  const siloCap = () => 40 + 30 * (S.siloLvl - 1);
  const barnCap = () => 30 + 25 * (S.barnLvl - 1);
  const siloUsed = () => Object.keys(S.inv).filter((k) => CROPS[k]).reduce((a, k) => a + S.inv[k], 0);
  const barnUsed = () => Object.keys(S.inv).filter((k) => !CROPS[k]).reduce((a, k) => a + S.inv[k], 0);
  const roomFor = (k, n) => CROPS[k] ? siloUsed() + n <= siloCap() : barnUsed() + n <= barnCap();
  const storageCost = (lvl) => Math.round(120 * Math.pow(1.7, lvl - 1));
  const inCount = (k) => S.inv[k] || 0;
  const addInv = (k, n) => { S.inv[k] = (S.inv[k] || 0) + n; if (S.inv[k] <= 0) delete S.inv[k]; };

  // ---------- Market prices (change daily) ----------
  function unlockedSellables() {
    const ks = Object.keys(CROPS).filter((k) => CROPS[k].lvl <= S.level);
    for (const a in ANIMALS) if (ANIMALS[a].lvl <= S.level) ks.push(ANIMALS[a].prod);
    for (const b in BUILDINGS) if (S.buildings[b].built) for (const r of BUILDINGS[b].recipes) if (r.out !== 'feed' && !ks.includes(r.out)) ks.push(r.out);
    return ks;
  }
  function hotItem(d = dayOf(S.t)) { const ks = unlockedSellables().filter((k) => k !== 'feed'); return ks[Math.floor(hash(d * 31 + 5) * ks.length)]; }
  function priceMod(k, d = dayOf(S.t)) { let h = 0; for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) | 0; return 0.88 + hash(d * 131 + h) * 0.24; }
  function price(k) { const i = itemInfo(k); if (!i) return 0; if (k === 'feed') return i.sell; return Math.max(1, Math.round(i.sell * priceMod(k) * (hotItem() === k ? 1.5 : 1))); }

  // ---------- Simulation ----------
  let live = false; // true once the player is in the game (events announce themselves)
  function simulate(dt) {
    const t0 = S.t, d0 = dayOf(t0), t1 = t0 + dt;
    const wet0 = wetWeather(weatherOf(d0));
    const sIdx = seasonIdx(t0);
    for (const k in S.tiles) {
      const tl = S.tiles[k], cr = tl.crop; if (!cr || ripe(cr)) continue;
      const [c, r] = k.split(',').map(Number);
      const gh = inGH(c, r);
      const always = gh || covered.has(k) || wet0;
      const wetSec = always ? dt : clamp(tl.wet - t0, 0, dt);
      if (wetSec <= 0) continue;
      const inSeason = gh || CROPS[cr.k].s.includes(SEASONS[sIdx].id);
      const f = (gh ? 1.25 : 1) * (inSeason ? 1 : 0.5) * (weatherOf(d0) === 'storm' && !gh ? 1.1 : 1);
      const was = ripe(cr);
      cr.g = Math.min(cropNeed(cr), cr.g + wetSec * f);
      if (!was && ripe(cr)) events.ripened++;
    }
    for (const a of S.animals) {
      const A = ANIMALS[a.k];
      if (a.st === 'hungry' && S.owned.autofeeder && inCount('feed') >= A.feed) { addInv('feed', -A.feed); a.st = 'prod'; a.p = 0; }
      if (a.st === 'prod') { a.p += dt; if (a.p >= A.time) { a.st = 'ready'; a.p = A.time; events.products++; } }
    }
    for (const b in S.buildings) {
      const B = S.buildings[b]; let left = dt;
      while (left > 0 && B.q.length) {
        const job = B.q[0], R = BUILDINGS[b].recipes[job.r];
        const need = R.time - job.p;
        if (left >= need) { left -= need; B.q.shift(); B.out.push(job.r); events.goods++; } else { job.p += left; left = 0; }
      }
    }
    for (const o of S.orders) if (o.wait > 0) { o.wait -= dt; if (o.wait <= 0) Object.assign(o, makeOrder(), { wait: 0 }); }
    S.t = t1;
    const d1 = dayOf(t1);
    if (d1 !== d0) { S.stats.days = d1; if (live) onNewDay(d1, seasonIdx(t0) !== seasonIdx(t1)); }
  }
  const events = { ripened: 0, products: 0, goods: 0 };
  function advance(sec) { // fast-forward in chunks (offline catch-up, debug)
    let left = sec;
    while (left > 0) { const step = Math.min(left, 15); simulate(step); left -= step; }
  }

  // ---------- Orders ----------
  const FOLKS = [['🧑‍🌾', 'Rosa'], ['👩‍🍳', 'Chef Mina'], ['🧔', 'Theo'], ['👵', 'Granny June'], ['🧑‍🎨', 'Kai'], ['👨‍🔧', 'Marco'], ['👩‍🚀', 'Nova'], ['🧙', 'Old Wen'], ['🦸', 'Jules'], ['👧', 'Pip']];
  function orderPool() {
    const pool = Object.keys(CROPS).filter((k) => CROPS[k].lvl <= S.level);
    for (const p in PENS) if (S.pens[p].built) pool.push(ANIMALS[PENS[p].animal].prod);
    for (const b in S.buildings) if (S.buildings[b].built) for (const r of BUILDINGS[b].recipes) if (r.out !== 'feed' && !pool.includes(r.out)) pool.push(r.out);
    return pool;
  }
  function makeOrder() {
    const pool = orderPool(), n = Math.min(pool.length, S.level < 2 ? 1 : 1 + Math.floor(Math.random() * Math.min(3, 1 + S.level / 3)));
    const items = [], used = new Set();
    while (items.length < n) {
      const k = pool[Math.floor(Math.random() * pool.length)]; if (used.has(k)) continue; used.add(k);
      const i = itemInfo(k), q = CROPS[k] ? 2 + Math.floor(Math.random() * (S.level < 3 ? 3 : 6)) : i.kind === 'animal' ? 1 + Math.floor(Math.random() * 3) : 1 + Math.floor(Math.random() * 2);
      items.push({ k, q });
    }
    const value = items.reduce((a, it) => a + itemInfo(it.k).sell * it.q, 0);
    const f = FOLKS[Math.floor(Math.random() * FOLKS.length)];
    return { id: ++S.orderSeq, items, coins: Math.round(value * 1.45 + 6), xp: Math.max(2, Math.round(value / 7) + 2), av: f[0], who: f[1], wait: 0 };
  }
  function ensureOrders() { while (S.orders.length < 3) S.orders.push(makeOrder()); }
  const canFill = (o) => o.wait <= 0 && o.items.every((it) => inCount(it.k) >= it.q);

  // ---------- Sound (WebAudio synth, no files) ----------
  const prefs = (() => { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; } })();
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch {} };
  let ac = null, noiseBuf = null;
  function audio() {
    if (prefs.muted) return null;
    if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { ac = new C(); } catch { return null; } }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }
  function tone(freq, dur = 0.12, type = 'sine', vol = 0.16, slide = 0, delay = 0) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur = 0.25, vol = 0.12, freq = 1200, q = 0.8, delay = 0, type = 'bandpass') {
    const a = audio(); if (!a) return;
    if (!noiseBuf) { noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const t = a.currentTime + delay, s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(a.destination); s.start(t); s.stop(t + dur + 0.05);
  }
  const sfx = {
    till() { noise(0.16, 0.2, 380, 1.2); tone(110, 0.12, 'triangle', 0.12, -40); },
    plant() { tone(660, 0.07, 'sine', 0.13); tone(990, 0.09, 'triangle', 0.1, 0, 0.05); },
    water() { noise(0.45, 0.13, 2600, 0.6); noise(0.3, 0.06, 5200, 1, 0.08); },
    harvest(n = 0) { const b = 700 * Math.pow(1.05, Math.min(n, 10)); tone(b, 0.09, 'triangle', 0.16); tone(b * 1.5, 0.14, 'sine', 0.12, 0, 0.06); },
    coin() { tone(1319, 0.08, 'square', 0.06); tone(1760, 0.16, 'square', 0.06, 0, 0.07); },
    cash() { [988, 1319, 1568, 1976].forEach((f, i) => tone(f, 0.12, 'triangle', 0.12, 0, i * 0.05)); },
    cluck() { tone(900, 0.06, 'square', 0.05, 300); tone(700, 0.08, 'square', 0.05, -200, 0.08); },
    moo() { tone(150, 0.5, 'sawtooth', 0.06, -40); },
    build() { [0, 0.1, 0.2].forEach((d) => noise(0.08, 0.2, 900, 2, d)); tone(523, 0.2, 'triangle', 0.12, 0, 0.3); tone(784, 0.3, 'triangle', 0.12, 0, 0.4); },
    level() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 0.24, 'triangle', 0.16, 0, i * 0.08)); },
    err() { tone(220, 0.16, 'sawtooth', 0.08, -60); },
    click() { tone(880, 0.04, 'sine', 0.08); },
    thunder() { noise(1.6, 0.22, 120, 0.7, 0, 'lowpass'); },
    day() { [659, 880, 1175].forEach((f, i) => tone(f, 0.3, 'sine', 0.08, 0, i * 0.12)); },
  };
  const buzz = (p) => { try { if (navigator.vibrate && !reduced()) navigator.vibrate(p); } catch {} };

  // ---------- World FX (particles + floating text in world coords) ----------
  let parts = [], floats = [];
  function burst(x, y, n = 12, colors = ['#ffcf64', '#ff6fb5', '#57d8ff', '#5cf2b0', '#ffffff'], power = 1, grav = 380) {
    if (reduced()) return;
    for (let i = 0; i < n; i++) { const a = rnd() * 6.283, v = (50 + rnd() * 130) * power; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90 * power, t: 0, life: 0.5 + rnd() * 0.5, s: 2 + rnd() * 3.5, c: colors[i % colors.length], g: grav }); }
  }
  function dirt(x, y) { burst(x, y, 10, ['#8a5a36', '#b07a4c', '#6b4328', '#d0a070'], 0.8); }
  function splash(x, y) { burst(x, y, 14, ['#8fe3ff', '#57d8ff', '#ffffff', '#b5f0ff'], 0.9); }
  function floatText(x, y, text, color = '#fff') { floats.push({ x, y, text, color, t: 0, life: 1.3 }); if (floats.length > 40) floats.shift(); }
  const tc = (c, r) => ({ x: (c + 0.5) * T, y: (r + 0.5) * T });

  // ---------- Progress / XP ----------
  const levelQueue = [];
  function gainXP(n) {
    if (S.level >= MAX_LEVEL) return;
    S.xp += n;
    while (S.level < MAX_LEVEL && S.xp >= xpFor(S.level)) { S.xp -= xpFor(S.level); S.level++; const bonus = S.level * 10; S.coins += bonus; levelQueue.push({ L: S.level, bonus }); }
    if (S.level >= MAX_LEVEL) S.xp = 0;
  }
  function unlocksAt(L) {
    const u = [];
    for (const k in CROPS) if (CROPS[k].lvl === L) u.push(CROPS[k].e + ' ' + CROPS[k].n);
    for (const p in PENS) if (PENS[p].lvl === L) u.push(PENS[p].e + ' ' + PENS[p].n);
    for (const b in BUILDINGS) if (BUILDINGS[b].lvl === L) u.push(BUILDINGS[b].e + ' ' + BUILDINGS[b].n);
    for (const k in TOOLS_SHOP) if (TOOLS_SHOP[k].lvl === L) u.push(TOOLS_SHOP[k].e + ' ' + TOOLS_SHOP[k].n);
    EXPANSIONS.forEach((x, i) => { if (x && x.lvl === L) u.push('🌱 Field expansion ' + i); });
    return u;
  }

  // ---------- Actions ----------
  let msgQuiet = false;
  function fail(msg) { if (msg && !msgQuiet) { toast(msg, 'bad'); sfx.err(); buzz(20); } return false; }
  function spend(n) { if (S.coins < n) return false; S.coins -= n; bumpCoins(); return true; }
  function earn(n) { S.coins += n; S.stats.earned += n; bumpCoins(); }

  function till(c, r) {
    if (!isPlot(c, r)) return fail('You can only farm inside your field.');
    if (sprinklerAt(c, r)) return fail();
    let tl = tileAt(c, r);
    if (tl && tl.till) return false;
    S.tiles[key(c, r)] = tl = { till: 1, wet: 0, crop: null };
    const p = tc(c, r); dirt(p.x, p.y + 8);
    return true;
  }
  function plant(c, r, k = S.sel) {
    const tl = tileAt(c, r), C = CROPS[k];
    if (!tl || !tl.till || tl.crop || sprinklerAt(c, r)) return false;
    if (C.lvl > S.level) return fail(`${C.e} ${C.n} unlocks at level ${C.lvl}.`);
    if (!inGH(c, r) && !C.s.includes(season(S.t).id)) return fail(`${C.e} ${C.n} grows in ${C.s.map((x) => SEASONS.find((s) => s.id === x).name).join(', ')}. Try the greenhouse.`);
    const p = tc(c, r);
    if ((S.seeds[k] || 0) > 0) S.seeds[k]--;
    else if (spend(C.seed)) floatText(p.x, p.y - 20, '-' + C.seed, '#ffcf64');
    else return fail(`Not enough coins for ${C.n} seeds (${C.seed}).`);
    tl.crop = { k, g: 0, n: 0 };
    burst(p.x, p.y, 6, ['#5cf2b0', '#a6f7c5', '#ffffff'], 0.5);
    return true;
  }
  function water(c, r, spread = true) {
    const tl = tileAt(c, r);
    let ok = false;
    if (tl && tl.till && !sprinklerAt(c, r) && !isWet(tl, c, r)) {
      tl.wet = S.t + (weatherOf(dayOf(S.t)) === 'heat' ? 150 : 300);
      const p = tc(c, r); splash(p.x, p.y); ok = true;
    }
    if (spread && S.owned.bigcan && !S.tractorOn) { ok = water(c - 1, r, false) || ok; ok = water(c + 1, r, false) || ok; }
    return ok;
  }
  let harvestCombo = 0, lastHarvest = 0;
  function harvest(c, r) {
    const tl = tileAt(c, r); if (!tl || !ripe(tl.crop)) return false;
    const cr = tl.crop, C = CROPS[cr.k], y = C.y + (inGH(c, r) ? 0 : 0);
    if (!roomFor(cr.k, y)) { return fail('🌾 Silo is full! Sell crops or upgrade the silo.'); }
    addInv(cr.k, y); gainXP(C.xp); S.stats.harvested += y;
    const p = tc(c, r);
    floatText(p.x, p.y - 24, `+${y} ${C.e}`, '#fff'); floatText(p.x + 14, p.y - 4, `+${C.xp} xp`, '#57d8ff');
    burst(p.x, p.y - 6, 14);
    if (C.regrow) { cr.g = 0; cr.n++; } else tl.crop = null;
    const now = performance.now(); harvestCombo = now - lastHarvest < 900 ? harvestCombo + 1 : 0; lastHarvest = now;
    return true;
  }
  const ACT = { till, plant, water, harvest };
  function autoKind(c, r) {
    if (!isPlot(c, r)) return null;
    if (sprinklerAt(c, r)) return 'info';
    const tl = tileAt(c, r);
    if (!tl || !tl.till) return 'till';
    if (!tl.crop) return 'plant';
    if (ripe(tl.crop)) return 'harvest';
    if (!isWet(tl, c, r)) return 'water';
    return 'info';
  }
  const TOOL_KIND = { hoe: 'till', seed: 'plant', water: 'water', harvest: 'harvest' };
  // Apply an action kind at a tile (3×3 with the tractor). Returns how many tiles changed.
  function applyKind(kind, c, r) {
    if (!ACT[kind]) return 0;
    let n = 0;
    if (S.tractorOn && S.owned.tractor) {
      msgQuiet = true;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (ACT[kind](c + dc, r + dr)) n++;
      msgQuiet = false;
      if (!n && kind === 'harvest' && siloUsed() >= siloCap()) fail('🌾 Silo is full! Sell crops or upgrade the silo.');
      else if (!n && kind === 'plant') ACT.plant(c, r); // let a single plant report why it failed
    } else if (ACT[kind](c, r)) n = 1;
    if (n) {
      sfx[kind === 'harvest' ? 'harvest' : kind](harvestCombo); buzz(kind === 'harvest' ? 12 : 8);
      if (kind === 'harvest') checkTut(); else checkTut();
      dirtySave();
    }
    return n;
  }

  // Animals
  function animalTap(a) {
    const A = ANIMALS[a.k];
    if (a.st === 'ready') {
      const G = GOODS[A.prod];
      if (!roomFor(A.prod, 1)) return fail('📦 Barn is full! Sell goods or upgrade the barn.');
      addInv(A.prod, 1); gainXP(A.xp); S.stats.collected++; a.st = 'hungry'; a.p = 0;
      floatText(a.x, a.y - 30, '+1 ' + G.e, '#fff'); floatText(a.x + 12, a.y - 12, `+${A.xp} xp`, '#57d8ff'); burst(a.x, a.y - 16, 12);
      (a.k === 'cow' ? sfx.moo : a.k === 'chicken' ? sfx.cluck : sfx.harvest)(); sfx.harvest(1); buzz(12);
      if (S.owned.autofeeder && inCount('feed') >= A.feed) { addInv('feed', -A.feed); a.st = 'prod'; }
      dirtySave(); return true;
    }
    if (a.st === 'hungry') return feedAnimal(a);
    return false;
  }
  function feedAnimal(a, quiet) {
    const A = ANIMALS[a.k];
    if (a.st !== 'hungry') return false;
    if (inCount('feed') < A.feed) { if (!quiet) fail(`${A.e} needs ${A.feed} 🥣 feed. Buy feed at the Market or make it at the Feed Mill.`); return false; }
    addInv('feed', -A.feed); a.st = 'prod'; a.p = 0;
    floatText(a.x, a.y - 30, '-' + A.feed + ' 🥣', '#ffcf64'); burst(a.x, a.y - 10, 8, ['#e8c27a', '#fff3c4', '#c79a4a'], 0.6);
    if (!quiet) { (a.k === 'cow' ? sfx.moo : a.k === 'chicken' ? sfx.cluck : sfx.plant)(); buzz(8); dirtySave(); }
    return true;
  }
  function penFeedAll(p) { let n = 0; for (const a of S.animals) if (ANIMALS[a.k].pen === p && feedAnimal(a, true)) n++; if (n) { sfx.plant(); toast(`Fed ${n} ${n === 1 ? 'animal' : 'animals'}`, 'good'); dirtySave(); } else { const any = S.animals.some((a) => ANIMALS[a.k].pen === p && a.st === 'hungry'); fail(any ? 'Not enough 🥣 feed. Buy some at the Market.' : 'Nobody is hungry right now.'); } refreshUI(); }
  function penCollectAll(p) { let n = 0; for (const a of S.animals) if (ANIMALS[a.k].pen === p && a.st === 'ready') { if (!animalTap(a)) break; n++; } if (!n) fail('Nothing to collect yet.'); refreshUI(); }
  function penAnimals(p) { return S.animals.filter((a) => ANIMALS[a.k].pen === p); }
  function randomSpot(p) { const P = PENS[p]; return { x: (P.c + 0.45 + rnd() * (P.w - 0.9)) * T, y: (P.r + 1.1 + rnd() * (P.h - 1.55)) * T }; }
  function buyAnimal(k) {
    const A = ANIMALS[k], p = A.pen;
    if (A.lvl > S.level) return fail(`${A.pl} unlock at level ${A.lvl}.`);
    if (!S.pens[p].built) return fail(`Build the ${PENS[p].n} first.`);
    if (penAnimals(p).length >= S.pens[p].cap) return fail(`The ${PENS[p].n} is full.`);
    if (!spend(A.cost)) return fail(`You need ${fmt(A.cost)} coins.`);
    const sp = randomSpot(p);
    S.animals.push({ id: ++S.aid, k, st: 'hungry', p: 0, x: sp.x, y: sp.y, tx: sp.x, ty: sp.y, face: 1, wait: 1 });
    burst(sp.x, sp.y - 10, 18); floatText(sp.x, sp.y - 34, 'Welcome! ' + A.e, '#fff'); sfx.build(); buzz([10, 40, 10]);
    toast(`${A.e} A new ${A.n.toLowerCase()} joined your farm! Feed it to start production.`, 'good');
    dirtySave(); refreshUI(); return true;
  }
  function buildPen(p) {
    const P = PENS[p];
    if (P.lvl > S.level) return fail(`Unlocks at level ${P.lvl}.`);
    if (S.pens[p].built) return false;
    if (!spend(P.cost)) return fail(`You need ${fmt(P.cost)} coins.`);
    S.pens[p].built = 1; const c = tc(P.c + 1, P.r + 1); burst(c.x, c.y, 30, undefined, 1.4); sfx.build(); buzz([10, 50, 20]);
    toast(`${P.e} ${P.n} built!`, 'good'); gainXP(5); dirtySave(); refreshUI(); return true;
  }
  const penExpandCost = (p) => Math.round(PENS[p].cost * 1.5);
  function expandPen(p) {
    if (S.pens[p].cap >= 6 || !S.pens[p].built) return false;
    if (!spend(penExpandCost(p))) return fail(`You need ${fmt(penExpandCost(p))} coins.`);
    S.pens[p].cap = 6; sfx.build(); toast(`${PENS[p].n} now fits 6 animals`, 'good'); dirtySave(); refreshUI(); return true;
  }

  // Buildings
  function buildBuilding(b) {
    const B = BUILDINGS[b];
    if (B.lvl > S.level) return fail(`Unlocks at level ${B.lvl}.`);
    if (S.buildings[b].built) return false;
    if (!spend(B.cost)) return fail(`You need ${fmt(B.cost)} coins.`);
    S.buildings[b].built = 1; const c = tc(B.c + 1, B.r + 1); burst(c.x, c.y, 34, undefined, 1.5); sfx.build(); buzz([10, 50, 20]);
    toast(`${B.e} ${B.n} built!`, 'good'); gainXP(8); dirtySave(); refreshUI(); return true;
  }
  const SLOTS = 3;
  function startRecipe(b, ri) {
    const B = S.buildings[b], R = BUILDINGS[b].recipes[ri];
    if (!B.built) return false;
    if (B.q.length + B.out.length >= SLOTS) return fail('All 3 slots are busy. Collect finished goods first.');
    for (const k in R.in) if (inCount(k) < R.in[k]) return fail(`Need ${R.in[k]} ${itemInfo(k).e} ${itemInfo(k).n}.`);
    for (const k in R.in) addInv(k, -R.in[k]);
    B.q.push({ r: ri, p: 0 });
    sfx.plant(); buzz(8); const c = tc(BUILDINGS[b].c + 1, BUILDINGS[b].r + 1); burst(c.x, c.y - 20, 10, ['#fff', '#57d8ff', '#a78bfa'], 0.6);
    dirtySave(); refreshUI(); return true;
  }
  function collectBuilding(b) {
    const B = S.buildings[b], BB = BUILDINGS[b]; let n = 0;
    while (B.out.length) {
      const R = BB.recipes[B.out[0]];
      if (!roomFor(R.out, R.q)) { fail('📦 Barn is full! Sell goods or upgrade the barn.'); break; }
      B.out.shift(); addInv(R.out, R.q); gainXP(R.xp); S.stats.made += R.q; n++;
      const c = tc(BB.c + 1, BB.r + 1); floatText(c.x, c.y - 40 - n * 14, `+${R.q} ${itemInfo(R.out).e}`, '#fff'); floatText(c.x + 16, c.y - 20 - n * 14, `+${R.xp} xp`, '#57d8ff'); burst(c.x, c.y - 30, 16);
    }
    if (n) { sfx.cash(); buzz(14); dirtySave(); refreshUI(); }
    return n > 0;
  }

  // Market
  function sell(k, n) {
    n = Math.min(n, inCount(k)); if (n <= 0) return false;
    const pr = price(k) * n; addInv(k, -n); earn(pr); S.stats.sold += n;
    sfx.coin(); buzz(8); coinFly(pr); dirtySave(); checkTut(); refreshUI(); return true;
  }
  function buySeeds(k, n) {
    const C = CROPS[k]; if (C.lvl > S.level) return fail(`Unlocks at level ${C.lvl}.`);
    if (!spend(C.seed * n)) return fail(`You need ${fmt(C.seed * n)} coins.`);
    S.seeds[k] = (S.seeds[k] || 0) + n; sfx.coin(); buzz(6); dirtySave(); refreshUI(); return true;
  }
  function buyFeed(n) {
    if (!roomFor('feed', n)) return fail('📦 Barn is full!');
    if (!spend(GOODS.feed.buy * n)) return fail(`You need ${fmt(GOODS.feed.buy * n)} coins.`);
    addInv('feed', n); sfx.coin(); buzz(6); dirtySave(); refreshUI(); return true;
  }
  function expandField() {
    const nx = EXPANSIONS[S.fieldLvl + 1]; if (!nx) return false;
    if (nx.lvl > S.level) return fail(`Unlocks at level ${nx.lvl}.`);
    if (!spend(nx.cost)) return fail(`You need ${fmt(nx.cost)} coins.`);
    S.fieldLvl++; const [w, h] = fieldSize(); const c = tc(FIELD.c + w / 2, FIELD.r + h / 2); burst(c.x, c.y, 40, undefined, 1.8);
    sfx.build(); buzz([10, 50, 20]); toast(`🌱 Field is now ${w}×${h}!`, 'good'); gainXP(6); dirtySave(); refreshUI(); return true;
  }
  function upgradeStorage(which) {
    const lvlKey = which === 'silo' ? 'siloLvl' : 'barnLvl';
    if (S[lvlKey] >= 12) return false;
    const cost = storageCost(S[lvlKey]);
    if (!spend(cost)) return fail(`You need ${fmt(cost)} coins.`);
    S[lvlKey]++; sfx.build(); buzz([10, 40, 10]);
    toast(which === 'silo' ? `🌾 Silo holds ${siloCap()} crops` : `📦 Barn holds ${barnCap()} goods`, 'good'); dirtySave(); refreshUI(); return true;
  }
  let placing = 0; // 1 sprinkler, 2 quality sprinkler
  function buyTool(id) {
    const X = TOOLS_SHOP[id];
    if (X.lvl > S.level) return fail(`Unlocks at level ${X.lvl}.`);
    if (!X.place && S.owned[id]) return false;
    if (!spend(X.cost)) return fail(`You need ${fmt(X.cost)} coins.`);
    if (X.place) { S.owned['stock' + X.place] = (S.owned['stock' + X.place] || 0) + 1; startPlacing(X.place); }
    else {
      S.owned[id] = 1;
      if (id === 'greenhouse') { for (let r = GH.r; r < GH.r + GH.h; r++) for (let c = GH.c; c < GH.c + GH.w; c++) if (!tileAt(c, r)) S.tiles[key(c, r)] = { till: 1, wet: 0, crop: null }; const p = tc(GH.c + 3, GH.r + 1); burst(p.x, p.y, 40, undefined, 1.6); }
      if (id === 'tractor') { S.tractorOn = true; }
      toast(`${X.e} ${X.n} is yours!`, 'good');
    }
    sfx.build(); buzz([10, 40, 10]); gainXP(5); dirtySave(); refreshUI(); return true;
  }
  function startPlacing(q) { placing = q; closeSheet(); $('place-text').textContent = `Tap a field plot to place the ${q === 2 ? 'quality sprinkler' : 'sprinkler'}`; $('place-bar').classList.remove('hidden'); }
  function stopPlacing() { placing = 0; $('place-bar').classList.add('hidden'); }
  function placeSprinkler(c, r) {
    if (!inField(c, r)) return fail('Place sprinklers inside your field.');
    if (sprinklerAt(c, r)) return fail('There is already a sprinkler there.');
    const tl = tileAt(c, r); if (tl && tl.crop) return fail('Pick an empty plot (no crop on it).');
    S.owned['stock' + placing]--; S.sprinklers.push({ c, r, q: placing });
    S.tiles[key(c, r)] = { till: 0, wet: 0, crop: null };
    recomputeCover(); const p = tc(c, r); splash(p.x, p.y); burst(p.x, p.y, 20, ['#57d8ff', '#ffffff', '#a78bfa'], 1.2); sfx.water(); sfx.build(); buzz([10, 30, 10]);
    toast('💦 Sprinkler placed', 'good');
    if (!(S.owned['stock' + placing] > 0)) stopPlacing();
    dirtySave(); refreshUI(); return true;
  }

  // Orders
  function fillOrder(id) {
    const o = S.orders.find((x) => x.id === id); if (!o || !canFill(o)) return fail('You do not have everything yet.');
    for (const it of o.items) addInv(it.k, -it.q);
    const reward = o.coins;
    earn(reward); gainXP(o.xp); S.stats.orders++;
    Object.assign(o, { wait: 40, items: [], coins: 0, xp: 0 });
    sfx.cash(); buzz([10, 30, 10]); coinFly(reward); toast('📋 Order delivered!', 'gold');
    dirtySave(); checkTut(); refreshUI(); return true;
  }
  function skipOrder(id) { const o = S.orders.find((x) => x.id === id); if (!o || o.wait > 0) return false; Object.assign(o, { wait: 60, items: [], coins: 0, xp: 0 }); sfx.click(); dirtySave(); refreshUI(); return true; }

  // ---------- Canvas + camera ----------
  const cv = $('world'), g = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  const HUD_TOP = 62, DOCK_H = 128;
  const cam = { x: (FIELD.c + 5) * T, y: (FIELD.r + 2) * T, z: 1, tx: 0, ty: 0, tz: 1 };
  const viewCY = () => HUD_TOP + (H - HUD_TOP - DOCK_H) / 2;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  const Z_MAX = 2.2;
  let Z_MIN = 0.42;
  const zMin = () => (Z_MIN = Math.max(0.42, W / ((COLS + 2 * MARGIN - 1.2) * T), (H - HUD_TOP - DOCK_H * 0.2) / ((ROWS + 2 * MARGIN - 1.2) * T)));
  function fitCamera(instant) {
    const usable = H - HUD_TOP - DOCK_H, [fw, fh] = FIELD_SIZES[S ? S.fieldLvl : 0];
    if (W < 700) { cam.tz = clamp(Math.min(W / ((fw + 1.6) * T), usable / ((fh + 2.6) * T)), Z_MIN, 1.15); cam.tx = (FIELD.c + fw / 2) * T; cam.ty = (FIELD.r + fh / 2 - 0.3) * T; }
    else { cam.tz = clamp(Math.min(W / (15 * T), usable / (11 * T)), Z_MIN, 1.2); cam.tx = (FIELD.c + 7.5) * T; cam.ty = (FIELD.r + 1.6) * T; }
    clampCam(); if (instant) { cam.x = cam.tx; cam.y = cam.ty; cam.z = cam.tz; }
  }
  function clampCam() {
    zMin(); cam.tz = clamp(cam.tz, Z_MIN, Z_MAX);
    const hw = W / 2 / cam.tz, hh = (H - HUD_TOP - DOCK_H) / 2 / cam.tz;
    const minX = -MARGIN * T * 0.6 + hw, maxX = (COLS + MARGIN * 0.6) * T - hw, minY = -MARGIN * T * 0.6 + hh, maxY = (ROWS + MARGIN * 0.6) * T - hh;
    cam.tx = minX > maxX ? COLS * T / 2 : clamp(cam.tx, minX, maxX);
    cam.ty = minY > maxY ? ROWS * T / 2 : clamp(cam.ty, minY, maxY);
  }
  const toWorld = (sx, sy) => ({ x: (sx - W / 2) / cam.z + cam.x, y: (sy - viewCY()) / cam.z + cam.y });
  const toScreen = (wx, wy) => ({ x: (wx - cam.x) * cam.z + W / 2, y: (wy - cam.y) * cam.z + viewCY() });

  // ---------- Sprite caches ----------
  const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Segoe UI Symbol",sans-serif';
  const emoCache = new Map();
  function emojiSprite(e, size) {
    const k = e + '|' + size; let c = emoCache.get(k);
    if (!c) {
      const S3 = 3, s = Math.ceil(size * 1.4 * S3); c = document.createElement('canvas'); c.width = c.height = s;
      const x = c.getContext('2d'); x.font = `${size * S3}px ${EMOJI_FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(e, s / 2, s / 2 + size * S3 * 0.08);
      emoCache.set(k, c);
    }
    return c;
  }
  function emoji(e, x, y, size, flip) {
    if (window.MiniIcons && MiniIcons.draw(g, e, x, y, size * 1.12, flip)) return;
    const c = emojiSprite(e, Math.round(size)), w = c.width / 3;
    if (flip) { g.save(); g.translate(x, y); g.scale(-1, 1); g.drawImage(c, -w / 2, -w / 2, w, w); g.restore(); }
    else g.drawImage(c, x - w / 2, y - w / 2, w, w);
  }
  function rr(x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else { g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); } }
  function lin(x0, y0, x1, y1, stops) { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c)); return gr; }
  function rad(x, y, r0, r1, stops, ctx = g) { const gr = ctx.createRadialGradient(x, y, r0, x, y, r1); stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c)); return gr; }
  function shadow(x, y, rx, ry, a = 0.25) { g.fillStyle = `rgba(20,10,40,${a})`; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 6.283); g.fill(); }

  // Soil plots (dry / wet), rendered once at 3× and reused.
  const soilCache = {};
  function soilSprite(wet) {
    if (soilCache[wet]) return soilCache[wet];
    const s = 3, c = document.createElement('canvas'); c.width = c.height = T * s; const x = c.getContext('2d'); x.scale(s, s);
    const p = 3, w = T - 2 * p;
    x.shadowColor = 'rgba(30,12,10,.35)'; x.shadowBlur = 4; x.shadowOffsetY = 2;
    x.beginPath(); x.roundRect ? x.roundRect(p, p, w, w, 13) : x.rect(p, p, w, w);
    const gr = x.createLinearGradient(0, p, 0, p + w);
    if (wet) { gr.addColorStop(0, '#6f4a33'); gr.addColorStop(1, '#4a2f22'); } else { gr.addColorStop(0, '#c48d5c'); gr.addColorStop(1, '#93603c'); }
    x.fillStyle = gr; x.fill(); x.shadowColor = 'transparent';
    x.save(); x.clip();
    for (let i = 0; i < 4; i++) { const yy = p + 10 + i * 13; x.strokeStyle = wet ? 'rgba(25,12,8,.45)' : 'rgba(90,50,25,.45)'; x.lineWidth = 3; x.beginPath(); x.moveTo(p + 6, yy); x.quadraticCurveTo(T / 2, yy + 2, T - p - 6, yy); x.stroke();
      x.strokeStyle = wet ? 'rgba(160,120,100,.22)' : 'rgba(255,220,170,.28)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(p + 6, yy + 2.5); x.quadraticCurveTo(T / 2, yy + 4.5, T - p - 6, yy + 2.5); x.stroke(); }
    if (wet) { const sh = x.createLinearGradient(p, p, p + w, p + w); sh.addColorStop(0, 'rgba(150,210,255,.28)'); sh.addColorStop(0.45, 'rgba(150,210,255,0)'); x.fillStyle = sh; x.fillRect(p, p, w, w); }
    x.restore();
    x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = 1.2; x.beginPath(); x.roundRect ? x.roundRect(p + 0.6, p + 0.6, w - 1.2, w - 1.2, 12.5) : x.rect(p, p, w, w); x.stroke();
    return (soilCache[wet] = c);
  }

  // ---------- Ground (static scenery, rebuilt when the season changes) ----------
  let groundCv = null, groundSeason = -1;
  const GS = 1.25;
  function sRand(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
  const RESERVED = () => {
    const a = [[FIELD.c, FIELD.r, 10, 8], [GH.c, GH.r, GH.w, GH.h], [0, 0, 18, 3]];
    for (const p in PENS) a.push([PENS[p].c, PENS[p].r, PENS[p].w, PENS[p].h]);
    a.push([FIXED.pond.c, FIXED.pond.r, FIXED.pond.w, FIXED.pond.h], [12, 13, 2, 2]);
    return a;
  };
  function buildGround(si) {
    const SE = SEASONS[si], Wd = (COLS + 2 * MARGIN) * T, Hd = (ROWS + 2 * MARGIN) * T;
    if (!groundCv) { groundCv = document.createElement('canvas'); groundCv.width = Math.round(Wd * GS); groundCv.height = Math.round(Hd * GS); }
    const x = groundCv.getContext('2d'); x.setTransform(GS, 0, 0, GS, MARGIN * T * GS, MARGIN * T * GS);
    const R = sRand(99), ox = -MARGIN * T, oy = -MARGIN * T;
    const bg = x.createLinearGradient(ox, oy, ox + Wd, oy + Hd); bg.addColorStop(0, SE.grass[0]); bg.addColorStop(1, SE.grass[1]);
    x.fillStyle = bg; x.fillRect(ox, oy, Wd, Hd);
    for (let i = 0; i < 70; i++) { const px = ox + R() * Wd, py = oy + R() * Hd, r = 60 + R() * 160, light = R() < 0.5;
      x.fillStyle = rad(px, py, 0, r, [light ? 'rgba(255,255,230,.13)' : 'rgba(10,60,40,.12)', 'rgba(0,0,0,0)'], x); x.fillRect(px - r, py - r, 2 * r, 2 * r); }
    const res = RESERVED(), free = (px, py) => !res.some(([c, r, w, h]) => px > c * T - 4 && px < (c + w) * T + 4 && py > r * T - 4 && py < (r + h) * T + 4);
    const blade = si === 3 ? ['rgba(255,255,255,.5)', 'rgba(140,170,200,.45)'] : si === 2 ? ['rgba(120,90,30,.35)', 'rgba(255,230,150,.3)'] : ['rgba(20,110,60,.35)', 'rgba(210,255,200,.28)'];
    x.lineCap = 'round';
    for (let i = 0; i < 2400; i++) { const px = ox + R() * Wd, py = oy + R() * Hd; if (!free(px, py)) continue; x.strokeStyle = blade[i % 2]; x.lineWidth = 1.3;
      x.beginPath(); for (let b = -1; b <= 1; b++) { x.moveTo(px + b * 2, py); x.quadraticCurveTo(px + b * 3, py - 4, px + b * 4 + (R() - 0.5) * 2, py - 6 - R() * 3); } x.stroke(); }
    const fl = si === 3 ? ['#ffffff', '#e4f2ff'] : si === 2 ? ['#ffb347', '#ff7f50', '#ffd166'] : ['#ff8fc8', '#ffffff', '#ffe066', '#c6a6ff', '#8fe3ff'];
    for (let i = 0; i < 150; i++) { const px = ox + R() * Wd, py = oy + R() * Hd; if (!free(px, py)) continue; const n = 3 + Math.floor(R() * 4);
      for (let j = 0; j < n; j++) { const fx = px + (R() - 0.5) * 18, fy = py + (R() - 0.5) * 12; x.fillStyle = fl[Math.floor(R() * fl.length)]; x.beginPath(); x.arc(fx, fy, 2 + R() * 1.6, 0, 6.283); x.fill(); x.fillStyle = 'rgba(255,240,120,.9)'; x.beginPath(); x.arc(fx, fy, 0.9, 0, 6.283); x.fill(); } }
    // Paths
    const path = (px, py, w, h) => { x.save(); x.shadowColor = 'rgba(40,20,10,.25)'; x.shadowBlur = 6; x.shadowOffsetY = 2; x.beginPath(); x.roundRect ? x.roundRect(px, py, w, h, 18) : x.rect(px, py, w, h);
      const gr = x.createLinearGradient(px, py, px, py + h); gr.addColorStop(0, si === 3 ? '#eef3fa' : '#f1deb4'); gr.addColorStop(1, si === 3 ? '#cfd8e6' : '#d9b985'); x.fillStyle = gr; x.fill(); x.restore();
      for (let i = 0; i < (w * h) / 500; i++) { x.fillStyle = `rgba(${R() < 0.5 ? '160,120,70' : '255,255,255'},${0.18 + R() * 0.2})`; x.beginPath(); x.ellipse(px + 6 + R() * (w - 12), py + 6 + R() * (h - 12), 1.5 + R() * 2.5, 1 + R() * 1.8, R() * 3, 0, 6.283); x.fill(); } };
    path(ox + 20, 3 * T + 10, Wd - 40, T - 20);
    path(11 * T + 10, 3 * T + 10, T - 20, 13 * T - 20);
    path(12 * T, 8 * T + 12, 6 * T - 10, T - 24);
    path(12 * T, 12 * T + 12, 2 * T, T - 24);
    path(FIELD.c * T, 13 * T + 14, 10 * T, T - 28);
    // Pond
    const P = FIXED.pond, pcx = (P.c + P.w / 2) * T, pcy = (P.r + P.h / 2) * T;
    x.save(); x.beginPath(); x.ellipse(pcx, pcy + 4, P.w * T / 2 - 4, P.h * T / 2 - 6, 0, 0, 6.283); x.fillStyle = si === 3 ? '#e7eef8' : '#e8d4a6'; x.fill();
    x.beginPath(); x.ellipse(pcx, pcy + 4, P.w * T / 2 - 16, P.h * T / 2 - 18, 0, 0, 6.283);
    const pg = x.createRadialGradient(pcx - 30, pcy - 20, 10, pcx, pcy, P.w * T / 2); if (si === 3) { pg.addColorStop(0, '#f4fbff'); pg.addColorStop(1, '#b9d9f2'); } else { pg.addColorStop(0, '#8ff0ff'); pg.addColorStop(0.6, '#35b6e0'); pg.addColorStop(1, '#2178b8'); }
    x.fillStyle = pg; x.fill(); x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 2; x.stroke(); x.restore();
    if (si !== 3) for (let i = 0; i < 4; i++) { const lx = pcx - 70 + i * 45 + R() * 10, ly = pcy - 20 + R() * 50; x.fillStyle = '#4fcf7a'; x.beginPath(); x.arc(lx, ly, 9, 0.3, 6.0); x.lineTo(lx, ly); x.fill(); if (i % 2) { x.fillStyle = '#ff9ed0'; x.beginPath(); x.arc(lx + 3, ly - 2, 3.5, 0, 6.283); x.fill(); } }
    for (let i = 0; i < 10; i++) { const a = R() * 6.283, rx = pcx + Math.cos(a) * (P.w * T / 2 - 12), ry = pcy + Math.sin(a) * (P.h * T / 2 - 14); if (ry < pcy) continue; x.strokeStyle = si === 3 ? '#8aa' : '#3e9a55'; x.lineWidth = 2;
      for (let j = 0; j < 3; j++) { x.beginPath(); x.moveTo(rx + j * 3, ry); x.quadraticCurveTo(rx + j * 3 + 2, ry - 10, rx + j * 4 - 2, ry - 18 - R() * 6); x.stroke(); } }
    // Trees around the farm (and a few inside)
    const trees = [];
    for (let i = 0; i < 90; i++) { const px = ox + R() * Wd, py = oy + R() * Hd; const inside = px > -20 && px < COLS * T + 20 && py > -20 && py < ROWS * T + 20; if (inside) continue; trees.push([px, py, 26 + R() * 18]); }
    [[7.4, 14.2], [8.8, 14.9], [10.2, 14.3], [0.35, 6], [0.35, 9.5], [0.4, 12.6], [7.9, 15.4], [9.8, 15.5]].forEach(([c, r]) => trees.push([c * T, r * T, 22 + R() * 8]));
    trees.sort((a, b) => a[1] - b[1]);
    for (const [px, py, s] of trees) drawTree(x, px, py, s, si, R);
    x.setTransform(1, 0, 0, 1, 0, 0);
    groundSeason = si;
  }
  function drawTree(x, px, py, s, si, R) {
    x.fillStyle = 'rgba(20,10,40,.22)'; x.beginPath(); x.ellipse(px + s * 0.25, py + s * 0.55, s * 0.95, s * 0.42, 0, 0, 6.283); x.fill();
    x.fillStyle = '#7a4e34'; x.beginPath(); x.roundRect ? x.roundRect(px - s * 0.12, py, s * 0.24, s * 0.55, 3) : x.rect(px - s * 0.12, py, s * 0.24, s * 0.55); x.fill();
    const pal = [['#7fe3a0', '#2f9e6a', '#ffb3d9'], ['#5fd68a', '#1f8a58', null], ['#ffc46b', '#e0663c', null], ['#4f8f7a', '#27584b', '#ffffff']][si];
    if (si === 3 && R() < 0.5) { // snowy pine
      for (let i = 0; i < 3; i++) { const yy = py - i * s * 0.42, ww = s * (1 - i * 0.24); x.fillStyle = lin2(x, px, yy - s * 0.6, px, yy, ['#3f7f6c', '#24524a']); x.beginPath(); x.moveTo(px, yy - s * 0.75); x.lineTo(px + ww * 0.8, yy + 4); x.lineTo(px - ww * 0.8, yy + 4); x.closePath(); x.fill();
        x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.moveTo(px, yy - s * 0.75); x.lineTo(px + ww * 0.32, yy - s * 0.42); x.lineTo(px - ww * 0.32, yy - s * 0.42); x.closePath(); x.fill(); }
      return;
    }
    const blobs = [[0, -s * 0.55, s * 0.62], [-s * 0.42, -s * 0.2, s * 0.48], [s * 0.42, -s * 0.22, s * 0.5], [0, -s * 0.05, s * 0.52]];
    for (const [dx, dy, r] of blobs) { x.fillStyle = rad(px + dx - r * 0.35, py + dy - r * 0.4, r * 0.1, r * 1.1, [pal[0], pal[1]], x); x.beginPath(); x.arc(px + dx, py + dy, r, 0, 6.283); x.fill(); }
    x.fillStyle = 'rgba(255,255,255,.18)'; x.beginPath(); x.arc(px - s * 0.2, py - s * 0.75, s * 0.22, 0, 6.283); x.fill();
    if (pal[2]) for (let i = 0; i < 7; i++) { x.fillStyle = pal[2]; x.globalAlpha = 0.85; x.beginPath(); x.arc(px + (R() - 0.5) * s * 1.3, py - s * 0.2 - R() * s * 0.7, 2.4, 0, 6.283); x.fill(); x.globalAlpha = 1; }
  }
  function lin2(x, x0, y0, x1, y1, stops) { const gr = x.createLinearGradient(x0, y0, x1, y1); stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c)); return gr; }

  // ---------- Crops ----------
  const GRASSY = { wheat: 1, corn: 1, sugarcane: 1 };
  function leaf(x, y, len, w, ang, col, col2) {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = lin(0, 0, 0, -len, [col2 || col, col]); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(w, -len * 0.5, 0, -len); g.quadraticCurveTo(-w, -len * 0.5, 0, 0); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(0, -1); g.lineTo(0, -len * 0.85); g.stroke();
    g.restore();
  }
  function drawCrop(cr, cx, cy, time, wet, gh) {
    const C = CROPS[cr.k], st = cropStage(cr), p = Math.min(1, cr.g / cropNeed(cr));
    const sway = reduced() ? 0 : Math.sin(time * 1.8 + cx * 0.05 + cy * 0.03) * 0.07;
    const dark = '#1f7a45';
    if (st === 0) {
      g.fillStyle = 'rgba(60,30,15,.45)'; g.beginPath(); g.ellipse(cx, cy + 6, 12, 5, 0, 0, 6.283); g.fill();
      g.fillStyle = '#f3dcb0'; for (const [dx, dy] of [[-5, 5], [1, 7], [6, 4]]) { g.beginPath(); g.ellipse(cx + dx, cy + dy, 2.2, 1.6, 0.4, 0, 6.283); g.fill(); }
      const s = 0.4 + p * 2; leaf(cx, cy + 6, 6 * s, 3, -0.5 + sway, C.leaf, dark); leaf(cx, cy + 6, 6 * s, 3, 0.5 + sway, C.leaf, dark);
    } else {
      const k = st === 1 ? 0.45 + p : st === 2 ? 0.75 + (p - 0.5) * 0.5 : 1.05;
      const base = cy + 14;
      shadow(cx + 2, base + 2, 13 * k, 4.5 * k, 0.22);
      if (GRASSY[cr.k]) {
        const n = cr.k === 'wheat' ? 7 : 5, len = (cr.k === 'wheat' ? 30 : 38) * k;
        for (let i = 0; i < n; i++) { const a = (i - (n - 1) / 2) * 0.2 + sway; leaf(cx + (i - (n - 1) / 2) * 2.2, base, len * (0.75 + ((i * 37) % 10) / 40), 3.2, a, st === 3 && cr.k === 'wheat' ? '#f1d36b' : C.leaf, st === 3 && cr.k === 'wheat' ? '#b99b3a' : dark); }
        if (st >= 2 && cr.k === 'wheat') for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.2 + sway, hx = cx + (i - 2) * 2.2 + Math.sin(a) * len * 0.9, hy = base - Math.cos(a) * len * 0.9; g.fillStyle = st === 3 ? '#ffd873' : '#c7d66b'; g.beginPath(); g.ellipse(hx, hy, 2.6, 6, a, 0, 6.283); g.fill(); }
      } else {
        const n = st === 1 ? 2 : 5, len = 20 * k;
        g.strokeStyle = dark; g.lineWidth = 2.2; g.beginPath(); g.moveTo(cx, base); g.lineTo(cx + sway * 30, base - len * 0.6); g.stroke();
        for (let i = 0; i < n; i++) { const a = (n === 2 ? (i ? 0.75 : -0.75) : (i - 2) * 0.55) + sway; leaf(cx + sway * 12, base - (n === 2 ? 4 : 2 + (i % 2) * 5), len * (i === 2 ? 1.15 : 1), 7 * k, a, C.leaf, dark); }
      }
      if (st === 2 && !GRASSY[cr.k]) { g.globalAlpha = 0.55; emoji(C.e, cx + sway * 20, base - 20 * k, 12); g.globalAlpha = 1; }
      if (st === 3) {
        const pulse = reduced() ? 0.5 : 0.5 + Math.sin(time * 3 + cx) * 0.5;
        g.fillStyle = rad(cx, cy - 4, 2, 30, [`rgba(255,220,120,${0.35 + pulse * 0.25})`, 'rgba(255,200,100,0)']); g.beginPath(); g.arc(cx, cy - 4, 30, 0, 6.283); g.fill();
        const bob = reduced() ? 0 : Math.sin(time * 2.2 + cx * 0.1) * 1.5;
        emoji(C.e, cx + sway * 24, cy - 6 + bob, cr.k === 'pumpkin' ? 34 : 28);
        if (!reduced()) { const sp = (time * 1.3 + cx * 0.013) % 1; g.fillStyle = `rgba(255,255,255,${1 - sp})`; star(cx + 14, cy - 18 - sp * 6, 3.5 * (1 - sp * 0.5)); }
      }
    }
    if (!wet && st < 3) { const bob = reduced() ? 0 : Math.sin(time * 3 + cx) * 2; bubble(cx + 18, cy - 20 + bob, 10, '💧', 'rgba(87,216,255,.9)'); }
  }
  function star(x, y, r) { g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr2 = i % 2 ? r * 0.35 : r; g.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); } g.closePath(); g.fill(); }
  function bubble(x, y, r, e, glow, prog) {
    g.save(); g.shadowColor = glow || 'rgba(255,255,255,.6)'; g.shadowBlur = 10;
    g.fillStyle = 'rgba(40,22,70,.78)'; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); g.restore();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.3; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.stroke();
    g.fillStyle = 'rgba(40,22,70,.78)'; g.beginPath(); g.moveTo(x - 3, y + r - 1); g.lineTo(x, y + r + 5); g.lineTo(x + 3, y + r - 1); g.fill();
    if (prog != null) { g.strokeStyle = '#57d8ff'; g.lineWidth = 2.5; g.lineCap = 'round'; g.beginPath(); g.arc(x, y, r - 3.5, -Math.PI / 2, -Math.PI / 2 + prog * 6.283); g.stroke(); }
    if (e) emoji(e, x, y, r * 1.2);
  }

  // ---------- Buildings ----------
  function house(x, y, w, h, o) {
    const bodyTop = y + h * 0.42, bx = x + 8, bw = w - 16, bh = y + h - 8 - bodyTop;
    shadow(x + w / 2 + 6, y + h - 6, w * 0.5, 12, 0.28);
    g.fillStyle = lin(0, bodyTop, 0, bodyTop + bh, o.wall); rr(bx, bodyTop, bw, bh, 10); g.fill();
    g.fillStyle = 'rgba(40,10,60,.16)'; rr(bx + bw * 0.68, bodyTop, bw * 0.32, bh, 10); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.2; rr(bx + 0.6, bodyTop + 0.6, bw - 1.2, bh - 1.2, 9.5); g.stroke();
    // roof
    g.fillStyle = lin(0, y, 0, bodyTop + 8, o.roof);
    g.beginPath(); g.moveTo(x, bodyTop + 10); g.lineTo(x + 16, y + 6); g.quadraticCurveTo(x + 18, y + 2, x + 24, y + 2); g.lineTo(x + w - 24, y + 2); g.quadraticCurveTo(x + w - 18, y + 2, x + w - 16, y + 6); g.lineTo(x + w, bodyTop + 10); g.closePath(); g.fill();
    g.save(); g.clip(); g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1; for (let yy = y + 10; yy < bodyTop + 10; yy += 7) { g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke(); }
    g.fillStyle = lin(x, y, x + w, y, ['rgba(255,255,255,.28)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0)']); g.fillRect(x, y, w, bodyTop - y + 10); g.restore();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 24, y + 3); g.lineTo(x + w - 24, y + 3); g.stroke();
    // door + windows
    const night = nightness();
    const dw = Math.min(26, bw * 0.28), dh = bh * 0.62, dx = x + w / 2 - dw / 2, dy = y + h - 8 - dh;
    g.fillStyle = o.barnDoor ? '#fff2f6' : '#3b2358'; rr(dx, dy, dw, dh, 6); g.fill();
    if (o.barnDoor) { g.strokeStyle = o.wall[1]; g.lineWidth = 2.5; g.beginPath(); g.moveTo(dx + 3, dy + 3); g.lineTo(dx + dw - 3, dy + dh - 3); g.moveTo(dx + dw - 3, dy + 3); g.lineTo(dx + 3, dy + dh - 3); g.stroke(); g.strokeRect(dx + 2, dy + 2, dw - 4, dh - 4); }
    else { g.strokeStyle = o.glow || 'rgba(255,111,181,.8)'; g.lineWidth = 1.5; rr(dx, dy, dw, dh, 6); g.stroke(); }
    const win = (wx, wy, s) => { g.fillStyle = rad(wx + s / 2, wy + s / 2, 1, s, [`rgba(255,240,190,${0.75 + night * 0.25})`, `rgba(255,190,110,${0.55 + night * 0.35})`]); rr(wx, wy, s, s, 4); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.2; g.stroke(); g.beginPath(); g.moveTo(wx + s / 2, wy); g.lineTo(wx + s / 2, wy + s); g.moveTo(wx, wy + s / 2); g.lineTo(wx + s, wy + s / 2); g.strokeStyle = 'rgba(90,60,120,.35)'; g.stroke(); };
    const ws = Math.min(14, bh * 0.36);
    if (bw > 70) { win(bx + 10, bodyTop + 10, ws); win(bx + bw - 10 - ws, bodyTop + 10, ws); }
    if (o.icon) { const iy = y + (bodyTop - y) * 0.55 + 4; g.save(); g.shadowColor = o.glow || 'rgba(255,111,181,.8)'; g.shadowBlur = 12; g.fillStyle = 'rgba(30,16,56,.72)'; g.beginPath(); g.arc(x + w / 2, iy, 15, 0, 6.283); g.fill(); g.restore();
      g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1.2; g.beginPath(); g.arc(x + w / 2, iy, 15, 0, 6.283); g.stroke(); emoji(o.icon, x + w / 2, iy, 18); }
    return { bodyTop };
  }
  function chimneySmoke(x, y, time) {
    if (reduced()) return;
    for (let i = 0; i < 4; i++) { const t = (time * 0.35 + i / 4) % 1; g.fillStyle = `rgba(255,255,255,${0.35 * (1 - t)})`; g.beginPath(); g.arc(x + Math.sin(t * 5 + i) * 6 + t * 10, y - t * 40, 4 + t * 9, 0, 6.283); g.fill(); }
  }
  function drawSilo(x, y, w, h) {
    const cx = x + w / 2, rx = w * 0.36, top = y + 20, bot = y + h - 10;
    shadow(cx + 8, bot + 2, rx + 10, 10, 0.28);
    g.fillStyle = lin(cx - rx, 0, cx + rx, 0, ['#c9b8f2', '#f3ecff', '#b59ce8', '#7d63c4']); g.fillRect(cx - rx, top, rx * 2, bot - top);
    g.beginPath(); g.ellipse(cx, bot, rx, rx * 0.35, 0, 0, Math.PI); g.fill();
    g.strokeStyle = 'rgba(80,50,140,.25)'; g.lineWidth = 1.5; for (let yy = top + 18; yy < bot; yy += 18) { g.beginPath(); g.ellipse(cx, yy, rx, rx * 0.3, 0, 0, Math.PI); g.stroke(); }
    g.fillStyle = lin(cx - rx, 0, cx + rx, 0, ['#57d8ff', '#a9f0ff', '#3aa3e0']); g.beginPath(); g.ellipse(cx, top, rx, rx * 0.9, 0, Math.PI, 0); g.fill();
    g.fillStyle = 'rgba(255,255,255,.6)'; g.beginPath(); g.ellipse(cx - rx * 0.35, top - rx * 0.45, rx * 0.2, rx * 0.12, -0.5, 0, 6.283); g.fill();
    const fill = siloUsed() / siloCap(); g.fillStyle = 'rgba(30,16,56,.6)'; rr(cx - 6, top + 16, 12, bot - top - 30, 6); g.fill();
    g.fillStyle = fill >= 1 ? '#ff5a7a' : '#5cf2b0'; const fh = (bot - top - 34) * Math.min(1, fill); rr(cx - 4, bot - 16 - fh, 8, fh, 4); g.fill();
    emoji('🌾', cx, y + h - 18, 16);
  }
  function drawMarket(x, y, w, h, time) {
    shadow(x + w / 2 + 4, y + h - 8, w * 0.48, 10, 0.25);
    g.fillStyle = lin(0, y + h * 0.5, 0, y + h - 8, ['#ffe7c2', '#e6b884']); rr(x + 8, y + h * 0.55, w - 16, h * 0.45 - 10, 8); g.fill();
    for (let i = 0; i < 3; i++) { g.fillStyle = '#b57a4a'; rr(x + 14 + i * 34, y + h * 0.5, 28, 18, 4); g.fill(); emoji(['🍅', '🥕', '🌽'][i], x + 28 + i * 34, y + h * 0.5 + 2, 16); }
    g.fillStyle = '#7c4f93'; g.fillRect(x + 12, y + 14, 4, h * 0.5); g.fillRect(x + w - 16, y + 14, 4, h * 0.5);
    const aw = y + 6, stripes = 6;
    for (let i = 0; i < stripes; i++) { g.fillStyle = i % 2 ? '#fff6fb' : '#ff6fb5'; g.beginPath(); const sx = x + 4 + i * (w - 8) / stripes, ew = (w - 8) / stripes; g.moveTo(sx, aw); g.lineTo(sx + ew, aw); g.lineTo(sx + ew, aw + 22); g.quadraticCurveTo(sx + ew / 2, aw + 32, sx, aw + 22); g.closePath(); g.fill(); }
    g.fillStyle = lin(0, aw, 0, aw + 30, ['rgba(255,255,255,.35)', 'rgba(255,255,255,0)']); g.fillRect(x + 4, aw, w - 8, 14);
    g.save(); g.shadowColor = '#57d8ff'; g.shadowBlur = 14; g.fillStyle = 'rgba(30,16,56,.85)'; rr(x + w / 2 - 30, y - 12, 60, 20, 10); g.fill(); g.restore();
    g.fillStyle = '#fff'; g.font = '900 11px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('MARKET', x + w / 2, y - 2);
  }
  function ghostTag(x, y, w, h, text, sub) {
    g.save(); g.setLineDash([8, 7]); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; rr(x + 6, y + 6, w - 12, h - 12, 14); g.stroke(); g.restore();
    g.fillStyle = 'rgba(255,255,255,.07)'; rr(x + 6, y + 6, w - 12, h - 12, 14); g.fill();
    tag(x + w / 2, y + h / 2, text, sub);
  }
  function tag(cx, cy, text, sub) {
    g.font = '800 12px Inter, system-ui, sans-serif'; const tw = Math.max(g.measureText(text).width, sub ? g.measureText(sub).width : 0) + 22, th = sub ? 38 : 24;
    g.save(); g.shadowColor = 'rgba(255,111,181,.6)'; g.shadowBlur = 12; g.fillStyle = 'rgba(30,16,56,.82)'; rr(cx - tw / 2, cy - th / 2, tw, th, 12); g.fill(); g.restore();
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; rr(cx - tw / 2, cy - th / 2, tw, th, 12); g.stroke();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; if (window.MiniIcons) MiniIcons.fillText(g, text, cx, sub ? cy - 7 : cy + 0.5); else g.fillText(text, cx, sub ? cy - 7 : cy + 0.5);
    if (sub) { g.fillStyle = '#ffcf64'; g.font = '800 11px Inter, system-ui, sans-serif'; g.fillText(sub, cx, cy + 9); }
  }
  function drawProcessing(id, time) {
    const B = BUILDINGS[id], st = S.buildings[id], x = B.c * T, y = B.r * T - 26, w = B.w * T, h = B.h * T + 26;
    if (!st.built) { ghostTag(B.c * T, B.r * T, w, B.h * T, `${B.e} ${B.n}`, B.lvl > S.level ? `🔒 Level ${B.lvl}` : `🔨 ${fmt(B.cost)} coins`); return; }
    house(x, y, w, h, { wall: B.wall, roof: B.roof, icon: B.e, glow: B.roof[0] });
    if (st.q.length) {
      const job = st.q[0], R = B.recipes[job.r]; chimneySmoke(x + w - 24, y + 14, time);
      bubble(x + w / 2, y - 14, 15, itemInfo(R.out).e, 'rgba(87,216,255,.8)', job.p / R.time);
    }
    if (st.out.length) { const bob = reduced() ? 0 : Math.sin(time * 4) * 3; bubble(x + w - 14, y + 18 + bob, 15, itemInfo(B.recipes[st.out[0]].out).e, 'rgba(92,242,176,1)');
      if (st.out.length > 1) { g.fillStyle = '#ff6fb5'; g.beginPath(); g.arc(x + w - 2, y + 6 + bob, 8, 0, 6.283); g.fill(); g.fillStyle = '#fff'; g.font = '900 10px Inter, system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(st.out.length, x + w - 2, y + 6.5 + bob); } }
  }

  // ---------- Pens + animals ----------
  function fence(x, y, w, h) {
    const post = (px, py) => { g.fillStyle = '#e9dcff'; rr(px - 3.5, py - 14, 7, 16, 3); g.fill(); g.fillStyle = 'rgba(80,50,120,.3)'; g.fillRect(px + 1, py - 13, 2.5, 14); };
    g.strokeStyle = '#f7f0ff'; g.lineWidth = 3; g.lineCap = 'round';
    const rail = (x0, y0, x1, y1) => { for (const o of [-10, -4]) { g.beginPath(); g.moveTo(x0, y0 + o); g.lineTo(x1, y1 + o); g.stroke(); } };
    g.save(); g.shadowColor = 'rgba(30,10,50,.25)'; g.shadowOffsetY = 3; g.shadowBlur = 3;
    rail(x, y, x + w, y); rail(x, y, x, y + h); rail(x + w, y, x + w, y + h);
    rail(x, y + h, x + w * 0.4, y + h); rail(x + w * 0.6, y + h, x + w, y + h);
    g.restore();
    for (let i = 0; i <= 6; i++) { post(x + (w * i) / 6, y); }
    for (let i = 1; i <= 4; i++) { post(x, y + (h * i) / 4); post(x + w, y + (h * i) / 4); }
    for (const px of [x + w * 0.13, x + w * 0.26, x + w * 0.4, x + w * 0.6, x + w * 0.74, x + w * 0.87]) post(px, y + h);
  }
  function drawPenBase(id) {
    const P = PENS[id], st = S.pens[id], x = P.c * T + 8, y = P.r * T + 14, w = P.w * T - 16, h = P.h * T - 22;
    if (!st.built) { ghostTag(P.c * T, P.r * T, P.w * T, P.h * T, `${P.e} ${P.n}`, P.lvl > S.level ? `🔒 Level ${P.lvl}` : `🔨 ${fmt(P.cost)} coins`); return; }
    const si = seasonIdx(S.t);
    g.fillStyle = lin(x, y, x + w, y + h, si === 3 ? ['#eef4fb', '#d3e0ee'] : id === 'sty' ? ['#d9a57a', '#b98258'] : ['#f3df9a', '#d9bc6a']); rr(x, y, w, h, 14); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1; rr(x + 1, y + 1, w - 2, h - 2, 13); g.stroke();
    if (id === 'sty' && si !== 3) { g.fillStyle = 'rgba(110,70,45,.55)'; g.beginPath(); g.ellipse(x + w * 0.65, y + h * 0.7, 30, 14, 0.2, 0, 6.283); g.fill(); }
    // shelter
    const hx = x + 6, hy = y - 6;
    shadow(hx + 30, hy + 50, 30, 7, 0.2);
    g.fillStyle = lin(0, hy + 18, 0, hy + 50, ['#fff7fb', '#e8d6f2']); rr(hx + 4, hy + 20, 50, 30, 6); g.fill();
    g.fillStyle = lin(0, hy, 0, hy + 24, [P.house, shade(P.house)]); g.beginPath(); g.moveTo(hx, hy + 24); g.lineTo(hx + 29, hy + 2); g.lineTo(hx + 58, hy + 24); g.closePath(); g.fill();
    g.fillStyle = '#3b2358'; rr(hx + 22, hy + 30, 14, 20, 7); g.fill();
    // trough
    const tx = x + w - 52, ty = y + h - 20; g.fillStyle = '#a77a56'; rr(tx, ty, 44, 12, 5); g.fill();
    const fedAny = penAnimals(id).some((a) => a.st === 'prod'); g.fillStyle = fedAny ? '#f3d27a' : '#6e4d36'; rr(tx + 3, ty + 2, 38, 5, 3); g.fill();
  }
  function shade(hex) { const n = parseInt(hex.slice(1), 16), r = (n >> 16) * 0.72, gg = ((n >> 8) & 255) * 0.72, b = (n & 255) * 0.72; return `rgb(${r | 0},${gg | 0},${b | 0})`; }
  function drawAnimal(a, time) {
    const A = ANIMALS[a.k], moving = a.wait <= 0 && !reduced();
    const bob = moving ? -Math.abs(Math.sin(time * 9 + a.id)) * 2.5 : Math.sin(time * 1.5 + a.id) * 0.6;
    const size = a.k === 'chicken' ? 34 : a.k === 'cow' ? 46 : 42;
    shadow(a.x, a.y + size * 0.36, size * 0.4, size * 0.13, 0.25);
    emoji(A.e, a.x, a.y + bob, size, a.face > 0);
    if (a.st === 'ready') { const b = reduced() ? 0 : Math.sin(time * 4 + a.id) * 2.5; bubble(a.x, a.y - size * 0.75 + b, 13, GOODS[A.prod].e, 'rgba(92,242,176,1)'); }
    else if (a.st === 'hungry') { g.globalAlpha = 0.9; bubble(a.x, a.y - size * 0.72, 11, '🥣', 'rgba(255,207,100,.9)'); g.globalAlpha = 1; }
    else if (a.st === 'prod') { g.globalAlpha = 0.85; bubble(a.x, a.y - size * 0.7, 8, null, 'rgba(87,216,255,.7)', a.p / A.time); g.globalAlpha = 1; }
  }
  function updateAnimals(dt) {
    for (const a of S.animals) {
      if (a.wait > 0) { a.wait -= dt; if (a.wait <= 0) { const sp = randomSpot(ANIMALS[a.k].pen); a.tx = sp.x; a.ty = sp.y; } continue; }
      const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy), sp = a.k === 'chicken' ? 26 : 14;
      if (d < 2 || reduced()) { a.wait = 1.5 + Math.random() * 4; if (reduced()) { a.x = a.tx; a.y = a.ty; } continue; }
      a.x += (dx / d) * sp * dt; a.y += (dy / d) * sp * dt; if (Math.abs(dx) > 1) a.face = dx > 0 ? 1 : -1;
    }
  }

  // ---------- Day / night / weather ----------
  function nightness(t = S.t) { const h = hourOf(t); if (h < 4.5 || h >= 21) return 1; if (h < 7) return 1 - (h - 4.5) / 2.5; if (h >= 18.5) return (h - 18.5) / 2.5; return 0; }
  function warmth(t = S.t) { const h = hourOf(t); const d1 = Math.max(0, 1 - Math.abs(h - 6.6) / 1.6), d2 = Math.max(0, 1 - Math.abs(h - 19) / 1.8); return Math.max(d1, d2); }
  const LAMPS = [[2.5, 3.9], [7.5, 3.9], [10.6, 4.3], [11.5, 8.4], [11.5, 12.4], [15, 3.9], [7.2, 13.5]];
  let rainDrops = [], flash = 0, nextBolt = 4, fireflies = [];
  function initWeatherFx() { rainDrops = Array.from({ length: 220 }, () => ({ x: Math.random(), y: Math.random(), s: 0.6 + Math.random() * 0.8 })); fireflies = Array.from({ length: 26 }, () => ({ x: Math.random() * COLS * T, y: Math.random() * ROWS * T, p: Math.random() * 6 })); }

  function render(time, dt) {
    const si = seasonIdx(S.t); if (si !== groundSeason) buildGround(si);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = SEASONS[si].grass[1]; g.fillRect(0, 0, W, H);
    const z = cam.z * dpr;
    g.setTransform(z, 0, 0, z, dpr * (W / 2 - cam.x * cam.z), dpr * (viewCY() - cam.y * cam.z));
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(groundCv, -MARGIN * T, -MARGIN * T, groundCv.width / GS, groundCv.height / GS);
    const vis = { x0: cam.x - W / 2 / cam.z - T, x1: cam.x + W / 2 / cam.z + T, y0: cam.y - viewCY() / cam.z - T, y1: cam.y + (H - viewCY()) / cam.z + T };
    const see = (x, y) => x > vis.x0 && x < vis.x1 && y > vis.y0 && y < vis.y1;
    // pond shimmer
    if (!reduced()) { const P = FIXED.pond, pcx = (P.c + P.w / 2) * T, pcy = (P.r + P.h / 2) * T; for (let i = 0; i < 3; i++) { const k = (time * 0.25 + i / 3) % 1; g.strokeStyle = `rgba(255,255,255,${0.35 * (1 - k)})`; g.lineWidth = 1.5; g.beginPath(); g.ellipse(pcx + 20 - i * 30, pcy + 8 + i * 6, 8 + k * 30, 3 + k * 10, 0, 0, 6.283); g.stroke(); }
      if (si !== 3) { const dx = pcx + Math.sin(time * 0.2) * 60, dy = pcy + Math.cos(time * 0.14) * 16; emoji('🦆', dx, dy, 22, Math.cos(time * 0.2) > 0); } }
    // field glow border
    const [fw, fh] = fieldSize();
    g.save(); g.shadowColor = 'rgba(87,216,255,.55)'; g.shadowBlur = 16; g.strokeStyle = 'rgba(160,240,255,.55)'; g.lineWidth = 2; rr(FIELD.c * T - 3, FIELD.r * T - 3, fw * T + 6, fh * T + 6, 16); g.stroke(); g.restore();
    // next expansion
    const nx = EXPANSIONS[S.fieldLvl + 1];
    if (nx) { const [nw, nh] = FIELD_SIZES[S.fieldLvl + 1]; g.save(); g.setLineDash([9, 8]); g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 2; rr(FIELD.c * T + 2, FIELD.r * T + 2, nw * T - 4, nh * T - 4, 14); g.stroke(); g.restore();
      const ex = nw > fw ? (FIELD.c + fw + (nw - fw) / 2) * T : (FIELD.c + nw / 2) * T, ey = nw > fw ? (FIELD.r + nh / 2) * T : (FIELD.r + fh + (nh - fh) / 2) * T;
      tag(ex, ey, '🌱 Expand field', nx.lvl > S.level ? `🔒 Level ${nx.lvl}` : `${fmt(nx.cost)} coins`); }
    // greenhouse floor
    const ghx = GH.c * T, ghy = GH.r * T, ghw = GH.w * T, ghh = GH.h * T;
    if (S.owned.greenhouse) { g.fillStyle = lin(ghx, ghy, ghx, ghy + ghh, ['#d9f3ff', '#a9d8f0']); rr(ghx - 6, ghy - 10, ghw + 12, ghh + 16, 14); g.fill(); }
    // plots
    const hoverSet = hoverTiles();
    for (let r = FIELD.r; r < FIELD.r + 8; r++) for (let c = FIELD.c; c < FIELD.c + 10; c++) { if (!inField(c, r)) continue; drawPlot(c, r, time, hoverSet); }
    if (S.owned.greenhouse) for (let r = GH.r; r < GH.r + GH.h; r++) for (let c = GH.c; c < GH.c + GH.w; c++) drawPlot(c, r, time, hoverSet);
    // crops (after plots so tall plants overlap the row above)
    for (let r = FIELD.r; r < GH.r + GH.h; r++) for (let c = FIELD.c; c < FIELD.c + 10; c++) { const tl = tileAt(c, r); if (!tl || !tl.crop || !isPlot(c, r)) continue; const p = tc(c, r); if (!see(p.x, p.y)) continue; drawCrop(tl.crop, p.x, p.y, time, isWet(tl, c, r), inGH(c, r)); }
    // greenhouse glass
    if (S.owned.greenhouse) {
      g.fillStyle = 'rgba(160,230,255,.13)'; rr(ghx - 6, ghy - 10, ghw + 12, ghh + 16, 14); g.fill();
      g.strokeStyle = 'rgba(220,250,255,.8)'; g.lineWidth = 2.5; rr(ghx - 6, ghy - 10, ghw + 12, ghh + 16, 14); g.stroke();
      g.strokeStyle = 'rgba(220,250,255,.35)'; g.lineWidth = 1.2; for (let c = 1; c < GH.w; c++) { g.beginPath(); g.moveTo(ghx + c * T, ghy - 10); g.lineTo(ghx + c * T, ghy + ghh + 6); g.stroke(); }
      g.save(); rr(ghx - 6, ghy - 10, ghw + 12, ghh + 16, 14); g.clip(); const sh = (time * 30) % (ghw + 200) - 100; g.fillStyle = lin(ghx + sh - 40, 0, ghx + sh + 40, 0, ['rgba(255,255,255,0)', 'rgba(255,255,255,.22)', 'rgba(255,255,255,0)']); g.fillRect(ghx - 6, ghy - 10, ghw + 12, ghh + 16); g.restore();
      tag(ghx + ghw / 2, ghy - 12, '🏡 Greenhouse');
    } else ghostTag(ghx, ghy, ghw, ghh, '🏡 Greenhouse', TOOLS_SHOP.greenhouse.lvl > S.level ? `🔒 Level ${TOOLS_SHOP.greenhouse.lvl}` : `🔨 ${fmt(TOOLS_SHOP.greenhouse.cost)} coins`);
    // pens
    for (const p in PENS) drawPenBase(p);
    // y-sorted objects: buildings, animals, fences, lamps, board
    const objs = [];
    for (const p in PENS) if (S.pens[p].built) { const P = PENS[p]; objs.push([P.r * T + 20, () => fenceBack(P)]); objs.push([(P.r + P.h) * T - 4, () => fenceFront(P)]); }
    for (const a of S.animals) if (see(a.x, a.y)) objs.push([a.y + 10, () => drawAnimal(a, time)]);
    const F = FIXED;
    objs.push([(F.house.r + F.house.h) * T, () => { const x = F.house.c * T, y = F.house.r * T - 30, w = F.house.w * T, h = F.house.h * T + 20; house(x + 6, y, w - 12, h, { wall: ['#fff3e6', '#f1d3ff'], roof: ['#8d6cf0', '#5b3fc4'], icon: '🏠', glow: 'rgba(167,139,250,.9)' }); g.fillStyle = '#7b5ad6'; g.fillRect(x + w - 56, y + 10, 14, 26); chimneySmoke(x + w - 49, y + 6, time); }]);
    objs.push([(F.barn.r + F.barn.h) * T, () => house(F.barn.c * T + 4, F.barn.r * T - 30, F.barn.w * T - 8, F.barn.h * T + 20, { wall: ['#ff7ea6', '#d13c6a'], roof: ['#5c3a8a', '#35204f'], icon: '📦', barnDoor: 1, glow: 'rgba(255,111,181,.9)' })]);
    objs.push([(F.silo.r + F.silo.h) * T, () => drawSilo(F.silo.c * T, F.silo.r * T - 20, F.silo.w * T, F.silo.h * T + 20)]);
    objs.push([(F.market.r + F.market.h) * T, () => drawMarket(F.market.c * T, F.market.r * T, F.market.w * T, F.market.h * T, time)]);
    objs.push([(F.board.r + 1) * T, () => drawBoard(F.board.c * T, F.board.r * T, time)]);
    for (const b in BUILDINGS) { const B = BUILDINGS[b]; objs.push([(B.r + B.h) * T, () => drawProcessing(b, time)]); }
    for (const [lc, lr] of LAMPS) objs.push([lr * T + 4, () => drawLamp(lc * T, lr * T)]);
    objs.sort((a, b) => a[0] - b[0]); for (const o of objs) o[1]();
    // sprinklers spray on top
    for (const sp of S.sprinklers) drawSprinklerSpray(sp, time);
    // placement highlight
    if (placing) { const pulse = 0.35 + Math.sin(time * 5) * 0.2; for (let r = FIELD.r; r < FIELD.r + fh; r++) for (let c = FIELD.c; c < FIELD.c + fw; c++) { const tl = tileAt(c, r); if (sprinklerAt(c, r) || (tl && tl.crop)) continue; g.strokeStyle = `rgba(87,216,255,${pulse})`; g.lineWidth = 2; rr(c * T + 5, r * T + 5, T - 10, T - 10, 11); g.stroke(); } }
    // cloud shadows
    const wx = weatherOf(dayOf(S.t));
    if (wx !== 'sun' && wx !== 'heat') for (let i = 0; i < 5; i++) { const cx = ((time * 14 + i * 420) % (COLS * T + 800)) - 400, cy = (i * 260) % (ROWS * T); g.fillStyle = rad(cx, cy, 20, 260, [`rgba(20,20,60,${wx === 'cloud' ? 0.1 : 0.16})`, 'rgba(20,20,60,0)']); g.fillRect(cx - 260, cy - 260, 520, 520); }
    // particles
    if (parts.length) { parts = parts.filter((p) => (p.t += dt) < p.life); for (const p of parts) { p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; g.globalAlpha = 1 - p.t / p.life; g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.s, 0, 6.283); g.fill(); } g.globalAlpha = 1; }
    // fireflies
    const night = nightness();
    if (night > 0.3 && !reduced() && si !== 3) for (const f of fireflies) { f.p += dt; const fx = f.x + Math.sin(f.p * 0.7) * 30, fy = f.y + Math.cos(f.p * 0.5) * 20, a = (0.5 + Math.sin(f.p * 3) * 0.5) * night; g.fillStyle = rad(fx, fy, 0, 9, [`rgba(220,255,140,${a})`, 'rgba(220,255,140,0)']); g.fillRect(fx - 9, fy - 9, 18, 18); }

    // ----- screen space: light, weather, floating text -----
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const warm = warmth();
    let tint = [255, 255, 255];
    const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
    if (wx === 'rain' || wx === 'storm') tint = mix(tint, [190, 200, 225], 0.8); else if (wx === 'cloud') tint = mix(tint, [225, 228, 240], 0.8); else if (wx === 'snow') tint = mix(tint, [225, 235, 255], 0.6); else if (wx === 'heat') tint = mix(tint, [255, 226, 190], 0.7);
    tint = mix(tint, [255, 170, 140], warm * 0.55);
    tint = mix(tint, [78, 66, 150], night * 0.7);
    if (tint.some((v) => v < 254)) { g.globalCompositeOperation = 'multiply'; g.fillStyle = `rgb(${tint.map((v) => v | 0).join(',')})`; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; }
    if (night > 0.05) {
      g.globalCompositeOperation = 'lighter';
      const glow = (wxp, wyp, r, col, a) => { const s = toScreen(wxp, wyp), rr2 = r * cam.z; if (s.x < -rr2 || s.x > W + rr2 || s.y < -rr2 || s.y > H + rr2) return; g.fillStyle = rad(s.x, s.y, 0, rr2, [`rgba(${col},${a})`, `rgba(${col},0)`]); g.fillRect(s.x - rr2, s.y - rr2, rr2 * 2, rr2 * 2); };
      for (const [lc, lr] of LAMPS) glow(lc * T, lr * T - 34, 120, '255,200,120', 0.42 * night);
      glow(1.5 * T, 1.6 * T, 110, '255,190,120', 0.3 * night); glow(4.5 * T, 1.6 * T, 100, '255,140,190', 0.25 * night); glow(9 * T, 1.2 * T, 90, '87,216,255', 0.3 * night);
      for (const b in BUILDINGS) if (S.buildings[b].built) glow((BUILDINGS[b].c + 1) * T, (BUILDINGS[b].r + 0.8) * T, 100, '255,180,220', 0.25 * night);
      if (S.owned.greenhouse) glow((GH.c + 3) * T, (GH.r + 1) * T, 220, '120,230,255', 0.22 * night);
      for (const k in S.tiles) { const tl = S.tiles[k]; if (tl.crop && ripe(tl.crop)) { const [c, r] = k.split(',').map(Number); if (isPlot(c, r)) glow((c + 0.5) * T, (r + 0.4) * T, 40, '255,220,120', 0.35 * night); } }
      g.globalCompositeOperation = 'source-over';
    }
    if ((wx === 'rain' || wx === 'storm') && !reduced()) {
      g.strokeStyle = 'rgba(190,225,255,.5)'; g.lineWidth = 1.2; g.beginPath(); const n = wx === 'storm' ? 220 : 140;
      for (let i = 0; i < n; i++) { const d = rainDrops[i]; d.y += dt * 1.3 * d.s; d.x += dt * 0.25 * d.s; if (d.y > 1) { d.y -= 1; d.x = Math.random(); } if (d.x > 1) d.x -= 1; const x = d.x * W, y = d.y * H; g.moveTo(x, y); g.lineTo(x - 5 * d.s, y - 16 * d.s); }
      g.stroke();
      if (wx === 'storm') { nextBolt -= dt; if (nextBolt <= 0) { flash = 1; nextBolt = 6 + Math.random() * 10; if (live && !document.hidden) sfx.thunder(); } }
    }
    if (wx === 'snow' && !reduced()) { g.fillStyle = 'rgba(255,255,255,.9)'; for (let i = 0; i < 120; i++) { const d = rainDrops[i]; d.y += dt * 0.08 * d.s; if (d.y > 1) d.y -= 1; const x = (d.x + Math.sin(time * 0.8 + i) * 0.01) * W, y = d.y * H; g.beginPath(); g.arc(x, y, 1.2 + d.s * 1.6, 0, 6.283); g.fill(); } }
    if (wx === 'heat' && !reduced()) { g.fillStyle = lin(0, 0, 0, H, ['rgba(255,170,90,.16)', 'rgba(255,120,80,0)']); g.fillRect(0, 0, W, H * 0.5); }
    if (flash > 0) { g.fillStyle = `rgba(235,240,255,${flash * 0.55})`; g.fillRect(0, 0, W, H); flash = Math.max(0, flash - dt * 3); }
    // floating texts
    if (floats.length) {
      floats = floats.filter((f) => (f.t += dt) < f.life);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${Math.round(clamp(15 * cam.z, 13, 20))}px Inter, system-ui, sans-serif`;
      for (const f of floats) { const s = toScreen(f.x, f.y), k = f.t / f.life, y = s.y - (reduced() ? 0 : k * 34); g.globalAlpha = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
        g.lineWidth = 4; g.strokeStyle = 'rgba(25,10,45,.85)'; g.fillStyle = f.color; if (window.MiniIcons) MiniIcons.fillText(g, f.text, s.x, y, true); else { g.strokeText(f.text, s.x, y); g.fillText(f.text, s.x, y); } }
      g.globalAlpha = 1;
    }
  }
  function fenceFront(P) { /* front rail drawn after animals above it for depth */
    const x = P.c * T + 8, y = P.r * T + 14, w = P.w * T - 16, h = P.h * T - 22;
    g.strokeStyle = '#f7f0ff'; g.lineWidth = 3; g.lineCap = 'round';
    for (const o of [-10, -4]) { g.beginPath(); g.moveTo(x, y + o); g.lineTo(x, y + h + o); g.moveTo(x + w, y + o); g.lineTo(x + w, y + h + o); g.moveTo(x, y + h + o); g.lineTo(x + w * 0.4, y + h + o); g.moveTo(x + w * 0.6, y + h + o); g.lineTo(x + w, y + h + o); g.stroke(); }
    const post = (px, py) => { g.fillStyle = '#e9dcff'; rr(px - 3.5, py - 14, 7, 16, 3); g.fill(); g.fillStyle = 'rgba(80,50,120,.3)'; g.fillRect(px + 1, py - 13, 2.5, 14); };
    for (let i = 1; i <= 4; i++) { post(x, y + (h * i) / 4); post(x + w, y + (h * i) / 4); }
    for (const px of [x + w * 0.13, x + w * 0.26, x + w * 0.4, x + w * 0.6, x + w * 0.74, x + w * 0.87]) post(px, y + h);
  }
  function drawPlot(c, r, time, hoverSet) {
    const x = c * T, y = r * T, tl = tileAt(c, r), sp = sprinklerAt(c, r);
    if (sp) { g.drawImage(soilSprite(0), x, y, T, T); g.fillStyle = 'rgba(80,200,255,.18)'; rr(x + 3, y + 3, T - 6, T - 6, 13); g.fill(); drawSprinklerBase(sp, x, y); }
    else if (tl && tl.till) g.drawImage(soilSprite(isWet(tl, c, r) ? 1 : 0), x, y, T, T);
    else { g.fillStyle = 'rgba(255,255,255,.08)'; rr(x + 4, y + 4, T - 8, T - 8, 12); g.fill(); g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1.2; g.stroke(); }
    if (hoverSet && hoverSet.has(key(c, r))) { g.save(); g.shadowColor = 'rgba(255,111,181,.9)'; g.shadowBlur = 10; g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2.5; rr(x + 3, y + 3, T - 6, T - 6, 13); g.stroke(); g.restore(); }
  }
  function drawSprinklerBase(sp, x, y) {
    const cx = x + T / 2, cy = y + T / 2 + 6;
    shadow(cx, cy + 8, 14, 5, 0.3);
    g.fillStyle = lin(cx - 10, 0, cx + 10, 0, sp.q === 2 ? ['#ffe29a', '#fff8dd', '#e0a64c'] : ['#9ab0c9', '#eef5ff', '#7f93ad']); rr(cx - 8, cy - 14, 16, 22, 5); g.fill();
    g.fillStyle = sp.q === 2 ? '#ffcf64' : '#57d8ff'; g.beginPath(); g.arc(cx, cy - 16, 6, 0, 6.283); g.fill();
  }
  function drawSprinklerSpray(sp, time) {
    if (reduced()) return;
    const cx = (sp.c + 0.5) * T, cy = (sp.r + 0.5) * T - 4, R = (sp.q === 2 ? 2.4 : 1.4) * T, a = time * 2.2;
    for (let i = 0; i < 3; i++) { const ang = a + i * 2.09; g.strokeStyle = 'rgba(170,235,255,.55)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, R * 0.6, ang, ang + 0.35); g.stroke();
      for (let j = 0; j < 5; j++) { const rr2 = R * (0.3 + j * 0.15), aa = ang + 0.15 + Math.sin(time * 6 + j) * 0.05; g.fillStyle = `rgba(200,245,255,${0.7 - j * 0.12})`; g.beginPath(); g.arc(cx + Math.cos(aa) * rr2, cy + Math.sin(aa) * rr2 * 0.8, 2, 0, 6.283); g.fill(); } }
  }
  function drawLamp(x, y) {
    shadow(x + 4, y + 2, 8, 3, 0.25);
    g.fillStyle = '#4a3370'; rr(x - 2, y - 40, 4, 42, 2); g.fill();
    const n = nightness();
    g.save(); g.shadowColor = `rgba(255,210,140,${0.4 + n * 0.6})`; g.shadowBlur = 8 + n * 14; g.fillStyle = n > 0.2 ? '#fff3c4' : '#f4e9ff'; g.beginPath(); g.arc(x, y - 42, 6, 0, 6.283); g.fill(); g.restore();
    g.fillStyle = '#6b4fa0'; rr(x - 7, y - 50, 14, 5, 2.5); g.fill();
  }
  function drawBoard(x, y, time) {
    const cx = x + T / 2; shadow(cx + 4, y + T - 6, 24, 6, 0.25);
    g.fillStyle = '#7c5aa8'; g.fillRect(cx - 18, y + 20, 5, T - 24); g.fillRect(cx + 13, y + 20, 5, T - 24);
    g.save(); g.shadowColor = 'rgba(255,111,181,.7)'; g.shadowBlur = 12; g.fillStyle = 'rgba(40,22,70,.9)'; rr(cx - 28, y - 10, 56, 42, 10); g.fill(); g.restore();
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 1.2; rr(cx - 28, y - 10, 56, 42, 10); g.stroke();
    emoji('📋', cx, y + 5, 18);
    g.fillStyle = '#fff'; g.font = '900 8.5px Inter, system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ORDERS', cx, y + 24);
    const n = S.orders.filter(canFill).length;
    if (n) { const b = reduced() ? 0 : Math.sin(time * 5) * 2; g.save(); g.shadowColor = '#5cf2b0'; g.shadowBlur = 12; g.fillStyle = '#5cf2b0'; g.beginPath(); g.arc(cx + 26, y - 4 + b, 9, 0, 6.283); g.fill(); g.restore(); g.fillStyle = '#0e2a24'; g.font = '900 11px Inter, system-ui'; g.textBaseline = 'middle'; g.fillText(n, cx + 26, y - 3.5 + b); }
  }

  function fenceBack(P) {
    const x = P.c * T + 8, y = P.r * T + 14, w = P.w * T - 16;
    g.save(); g.shadowColor = 'rgba(30,10,50,.25)'; g.shadowOffsetY = 3; g.shadowBlur = 3; g.strokeStyle = '#f7f0ff'; g.lineWidth = 3; g.lineCap = 'round';
    for (const o of [-10, -4]) { g.beginPath(); g.moveTo(x, y + o); g.lineTo(x + w, y + o); g.stroke(); } g.restore();
    for (let i = 0; i <= 6; i++) { const px = x + (w * i) / 6; g.fillStyle = '#e9dcff'; rr(px - 3.5, y - 14, 7, 16, 3); g.fill(); g.fillStyle = 'rgba(80,50,120,.3)'; g.fillRect(px + 1, y - 13, 2.5, 14); }
  }

  // ---------- Time formatting ----------
  function fmtDur(gameSec) { const s = Math.max(0, Math.ceil(gameSec / SPEED)); if (s < 60) return s + 's'; const m = Math.floor(s / 60); if (m < 60) return m + 'm ' + String(s % 60).padStart(2, '0') + 's'; return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; }
  function clockText(t = S.t) { const h = hourOf(t), hh = Math.floor(h), mm = Math.floor((h - hh) * 6) * 10; const h12 = ((hh + 11) % 12) + 1; return `${h12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`; }

  // ---------- HUD ----------
  const hud = { coins: $('hud-coins'), level: $('hud-level'), ring: $('xp-ring'), xp: $('xp-fill'), time: $('hud-time'), day: $('hud-day'), wx: $('hud-wx'), badge: $('orders-badge'), lvlBtn: $('btn-level') };
  let shownCoins = 0, lastLvl = 0;
  function bumpCoins() { const p = $('hud-coins-pill'); p.classList.remove('bump'); void p.offsetWidth; p.classList.add('bump'); }
  function coinFly(n) { if (!n) return; const el = document.createElement('div'); el.className = 'coinfly'; el.textContent = '+' + fmt(n); document.body.appendChild(el); setTimeout(() => el.remove(), 1200); }
  function updateHUD(dt) {
    shownCoins += (S.coins - shownCoins) * Math.min(1, dt * 10); if (Math.abs(S.coins - shownCoins) < 0.5) shownCoins = S.coins;
    hud.coins.textContent = fmt(shownCoins);
    if (lastLvl !== S.level) { hud.level.textContent = S.level; hud.lvlBtn.setAttribute('aria-label', `Level ${S.level}. Open farm level`); if (lastLvl) { hud.lvlBtn.classList.remove('pop'); void hud.lvlBtn.offsetWidth; hud.lvlBtn.classList.add('pop'); } lastLvl = S.level; }
    const frac = S.level >= MAX_LEVEL ? 1 : S.xp / xpFor(S.level);
    hud.ring.style.strokeDashoffset = String(125.66 * (1 - frac)); hud.xp.style.width = (frac * 100).toFixed(1) + '%';
    hud.time.textContent = clockText(); const d = dayOf(S.t), se = season(S.t); hud.day.textContent = `${se.name} · Day ${d}`;
    const wxk = weatherOf(d); hud.wx.textContent = wxk === 'sun' && nightness() > 0.5 ? '🌙' : WX[wxk].i;
    const n = S.orders.filter(canFill).length; hud.badge.textContent = n; hud.badge.classList.toggle('hidden', !n);
    $('seed-ico').textContent = CROPS[S.sel].e; $('seed-count').textContent = S.seeds[S.sel] || 0;
    $('btn-tractor').classList.toggle('hidden', !S.owned.tractor);
  }

  // ---------- Toasts / tips ----------
  function toast(text, kind = '') { const el = document.createElement('div'); el.className = 'toast ' + kind; el.textContent = text; const box = $('toasts'); box.appendChild(el); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => el.remove(), 2900); $('sr').textContent = text; }
  let tipTimer = 0;
  function showTip(html, sx, sy) { const t = $('tip'); t.innerHTML = html; t.classList.remove('hidden'); t.style.left = clamp(sx, 120, W - 120) + 'px'; t.style.top = Math.max(HUD_TOP + 70, sy - 20) + 'px'; clearTimeout(tipTimer); tipTimer = setTimeout(hideTip, 2600); }
  function hideTip() { $('tip').classList.add('hidden'); }
  function plotTip(c, r) {
    const tl = tileAt(c, r), sp = sprinklerAt(c, r);
    if (sp) return `<b>${sp.q === 2 ? '⛲ Quality sprinkler' : '💦 Sprinkler'}</b><br>Keeps the ${sp.q === 2 ? '5×5' : '3×3'} area around it wet.`;
    if (!tl || !tl.crop) return null;
    const cr = tl.crop, C = CROPS[cr.k], need = cropNeed(cr), p = Math.min(1, cr.g / need), wet = isWet(tl, c, r);
    const gh = inGH(c, r), inSeason = gh || C.s.includes(season(S.t).id), f = (gh ? 1.25 : 1) * (inSeason ? 1 : 0.5);
    const left = ripe(cr) ? 'Ready to harvest!' : `${fmtDur((need - cr.g) / f)} of wet growing left`;
    const w = wet ? (gh ? 'Greenhouse: always watered' : covered.has(key(c, r)) ? 'Sprinkler watered' : wetWeather(weatherOf(dayOf(S.t))) ? 'Watered by the weather' : `Wet for ${fmtDur(tl.wet - S.t)}`) : '<span class="dry">Dry: water it to keep growing</span>';
    return `<b>${C.e} ${C.n}</b>${cr.n ? ' · regrowth ' + cr.n : ''}<br>${left}<br>${w}${inSeason ? '' : '<br><span class="dry">Out of season: half speed</span>'}<div class="bar"><i style="width:${(p * 100).toFixed(0)}%"></i></div>`;
  }

  // ---------- Tutorial ----------
  const TUT = [
    { t: '👆 Tap a brown plot to plant 🌾 wheat. Drag across plots to do a whole row.', done: () => S.stats.harvested > 0 || Object.values(S.tiles).some((x) => x.crop) },
    { t: '💧 Crops only grow while the soil is wet. Tap a crop with a 💧 bubble to water it.', done: () => S.stats.harvested > 0 || Object.entries(S.tiles).some(([k, x]) => x.crop && isWet(x, ...k.split(',').map(Number))) },
    { t: '✨ When a crop sparkles, tap it to harvest. Wheat needs about a minute of wet soil.', done: () => S.stats.harvested > 0 },
    { t: '🏪 Open the Market to sell your harvest for coins.', done: () => S.stats.sold > 0 || S.stats.orders > 0 },
    { t: '📋 Orders pay extra coins and XP. Deliver one from the Orders board.', done: () => S.stats.orders > 0 },
    { t: '🔨 Level up to unlock new crops, animals and buildings in Build. Have fun!', done: () => S.level >= 3 },
  ];
  function checkTut() {
    while (S.tut < TUT.length && TUT[S.tut].done()) S.tut++;
    const h = $('hint');
    if (S.tut >= TUT.length || S.hintOff || !live) { h.classList.add('hidden'); return; }
    if ($('hint-text').textContent !== TUT[S.tut].t) { $('hint-text').textContent = TUT[S.tut].t; h.classList.remove('hidden'); h.style.animation = 'none'; void h.offsetWidth; h.style.animation = ''; }
  }

  // ---------- Day changes ----------
  function onNewDay(d, seasonChanged) {
    const w = weatherOf(d);
    if (seasonChanged) toast(`${season(S.t).icon} ${season(S.t).name} is here! New crops are in season.`, 'gold');
    toast(`${WX[w].i} Day ${d}: ${WX[w].n}`, w === 'sun' ? '' : 'good');
    const hot = hotItem(d); if (hot) setTimeout(() => toast(`🔥 Hot today: ${itemInfo(hot).e} ${itemInfo(hot).n} sells for 1.5×`, 'gold'), 900);
    sfx.day(); dirtySave();
  }

  // ---------- Sheets ----------
  const sheet = { el: $('sheet'), body: $('sheet-body'), tabs: $('sheet-tabs'), kind: null, arg: null, tab: null };
  const SHEETS = {
    market: { t: 'Market', i: '🏪', tabs: [['sell', 'Sell'], ['seeds', 'Seeds'], ['supplies', 'Supplies']] },
    storage: { t: 'Storage', i: '📦', tabs: [['silo', '🌾 Silo'], ['barn', '📦 Barn']] },
    orders: { t: 'Orders', i: '📋' },
    build: { t: 'Build & Upgrade', i: '🔨', tabs: [['farm', 'Farm'], ['machines', 'Machines'], ['buildings', 'Buildings'], ['animals', 'Animals']] },
    building: { t: '', i: '' }, pen: { t: '', i: '' }, menu: { t: 'Farm menu', i: '🌾' }, level: { t: 'Farm level', i: '⭐' }, clock: { t: 'Season & weather', i: '🌤️' },
  };
  function openSheet(kind, arg, tab) {
    closeSeedPick(); hideTip();
    sheet.kind = kind; sheet.arg = arg; const D = SHEETS[kind]; sheet.tab = tab || (D.tabs ? D.tabs[0][0] : null);
    sheet.el.classList.remove('hidden'); document.body.classList.add('sheet-open'); sheet.body.scrollTop = 0;
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('open', b.dataset.open === kind));
    renderSheet(); sfx.click();
  }
  function closeSheet() { if (!sheet.kind) return; sheet.kind = null; sheet.el.classList.add('hidden'); document.body.classList.remove('sheet-open'); document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('open')); }
  function refreshUI() { if (sheet.kind) renderSheet(); if (!$('seedpick').classList.contains('hidden')) renderSeedPick(); }
  const btn = (act, label, attrs = '', cls = '', dis = false) => `<button class="btn ${cls}" data-act="${act}" ${attrs} ${dis ? 'disabled' : ''}>${label}</button>`;
  const priceLbl = (n) => `${COIN}${fmt(n)}`;
  function capBlock(which) {
    const used = which === 'silo' ? siloUsed() : barnUsed(), cap = which === 'silo' ? siloCap() : barnCap(), lvl = which === 'silo' ? S.siloLvl : S.barnLvl;
    return `<div class="cap"><div class="capline"><span>${which === 'silo' ? '🌾 Silo' : '📦 Barn'} · level ${lvl}</span><span>${used} / ${cap}</span></div><div class="capbar"><i class="${used >= cap ? 'full' : ''}" style="width:${Math.min(100, (used / cap) * 100)}%"></i></div></div>`;
  }
  function renderSheet() {
    const D = SHEETS[sheet.kind]; let title = D.t, icon = D.i, html = '';
    const st = sheet.body.scrollTop;
    sheet.tabs.innerHTML = D.tabs ? D.tabs.map(([id, l]) => `<button class="tab ${sheet.tab === id ? 'on' : ''}" role="tab" aria-selected="${sheet.tab === id}" data-tab="${id}">${l}</button>`).join('') : '';
    const k = sheet.kind, tab = sheet.tab;
    if (k === 'market' && tab === 'sell') {
      const hot = hotItem(); const items = Object.keys(S.inv).filter((x) => S.inv[x] > 0).sort((a, b) => (CROPS[a] ? 0 : 1) - (CROPS[b] ? 0 : 1) || price(b) - price(a));
      html += `<div class="sec"><p class="note">Prices change every day. ${hot ? `🔥 Hot today: <b>${itemInfo(hot).e} ${itemInfo(hot).n}</b> sells for 1.5×.` : ''}</p>`;
      if (!items.length) html += '<div class="empty">Nothing to sell yet. Harvest crops or collect from animals first.</div>';
      else { const anyCrop = items.some((x) => CROPS[x]); if (anyCrop) html += `<div class="row" style="justify-content:flex-end;margin-bottom:8px">${btn('sellcrops', 'Sell all crops', '', 'go')}</div>`;
        html += '<div class="rows">' + items.map((x) => { const i = itemInfo(x), pm = priceMod(x), trend = x === hot ? '<span class="hot">🔥 1.5×</span>' : pm > 1.04 ? '<span class="ok">▲ ' + Math.round((pm - 1) * 100) + '%</span>' : pm < 0.96 ? '<span class="no">▼ ' + Math.round((1 - pm) * 100) + '%</span>' : '';
          return `<div class="r ${x === hot ? 'hotrow' : ''}" data-item="${x}"><span class="e">${i.e}</span><div class="m"><b>${i.n} ×${S.inv[x]}</b><small>${priceLbl(price(x))} each ${trend}</small></div><div class="acts">${btn('sell', 'Sell 1', `data-k="${x}" data-n="1"`, 'alt')}${btn('sell', 'All ' + fmt(price(x) * S.inv[x]), `data-k="${x}" data-n="${S.inv[x]}"`)}</div></div>`; }).join('') + '</div>'; }
      html += '</div>';
    } else if (k === 'market' && tab === 'seeds') {
      const se = season(S.t);
      html += `<div class="sec"><p class="note">Out of seeds? Planting buys one for you automatically. ${se.icon} It's ${se.name}: crops marked ✓ grow outdoors now.</p><div class="rows">` + Object.keys(CROPS).map((x) => {
        const C = CROPS[x], lock = C.lvl > S.level, ok = C.s.includes(se.id);
        const seasons = C.s.map((s) => SEASONS.find((q) => q.id === s).icon).join('');
        return `<div class="r ${lock ? 'locked' : ''}"><span class="e">${C.e}</span><div class="m"><b>${C.n} <small style="display:inline">· ${S.seeds[x] || 0} seeds</small></b><small>${lock ? `🔒 Level ${C.lvl}` : `${fmtDur(C.grow)} · sells ~${C.sell}${C.y > 1 ? ' ×' + C.y : ''}${C.regrow ? ' · regrows' : ''} · ${seasons} ${ok ? '<span class="ok">✓ now</span>' : '<span class="no">not now</span>'}`}</small></div>
          <div class="acts">${lock ? '' : btn('seed', `+1 ${priceLbl(C.seed)}`, `data-k="${x}" data-n="1"`, 'alt') + btn('seed', `+10 ${priceLbl(C.seed * 10)}`, `data-k="${x}" data-n="10"`)}</div></div>`; }).join('') + '</div></div>';
    } else if (k === 'market' && tab === 'supplies') {
      html += `<div class="sec"><h3>Animal feed</h3><p class="note">Fed animals produce. 🐔 eats 1 · 🐄 2 · 🐑 2 · 🐖 3 per cycle. The Feed Mill makes it cheaper from wheat and corn.</p><div class="rows"><div class="r"><span class="e">🥣</span><div class="m"><b>Feed ×${inCount('feed')}</b><small>${priceLbl(GOODS.feed.buy)} each · stored in the barn</small></div><div class="acts">${btn('feed', '+5', 'data-n="5"', 'alt')}${btn('feed', `+20 ${priceLbl(GOODS.feed.buy * 20)}`, 'data-n="20"')}</div></div></div></div>`;
    } else if (k === 'storage') {
      const silo = tab === 'silo', items = Object.keys(S.inv).filter((x) => (silo ? !!CROPS[x] : !CROPS[x]) && S.inv[x] > 0);
      html += capBlock(tab);
      html += items.length ? '<div class="grid">' + items.map((x) => `<div class="cell"><span class="e">${itemInfo(x).e}</span><b>${S.inv[x]}</b><small>${itemInfo(x).n}</small></div>`).join('') + '</div>' : `<div class="empty">${silo ? 'Your silo is empty. Harvest some crops!' : 'Your barn is empty. Animal products, feed and goods go here.'}</div>`;
      const lvl = silo ? S.siloLvl : S.barnLvl;
      html += `<div class="sec" style="margin-top:14px"><div class="rows"><div class="r"><span class="e">⬆️</span><div class="m"><b>Upgrade ${silo ? 'silo' : 'barn'}</b><small>${lvl >= 12 ? 'Fully upgraded' : `+${silo ? 30 : 25} space`}</small></div><div class="acts">${lvl >= 12 ? '' : btn('storage', priceLbl(storageCost(lvl)), `data-k="${tab}"`, '', S.coins < storageCost(lvl))}</div></div></div></div>`;
      html += `<div class="row" style="margin-top:6px">${btn('open', '🏪 Go to Market', 'data-k="market"', 'cy')}</div>`;
    } else if (k === 'orders') {
      html += '<p class="note" style="font-size:12px;color:var(--muted);margin:0 0 10px">Orders pay about 45% more than the market, plus XP.</p>';
      html += S.orders.map((o) => {
        if (o.wait > 0) return `<div class="order wait">🚚 A new order arrives in ${fmtDur(o.wait)}</div>`;
        const ready = canFill(o);
        return `<div class="order ${ready ? 'ready' : ''}"><div class="who"><span class="av">${o.av}</span>${esc(o.who)} wants:</div><div class="needs">${o.items.map((it) => { const have = inCount(it.k), ok = have >= it.q; return `<span class="need ${ok ? 'ok' : 'no'}"><span class="e">${itemInfo(it.k).e}</span>${it.q} <small>${ok ? '✓' : have + '/' + it.q}</small></span>`; }).join('')}</div>
          <div class="foot"><span class="rew">${priceLbl(o.coins)} <span class="xp">+${o.xp} xp</span></span>${btn('skip', '🗑', `data-id="${o.id}" aria-label="Skip order"`, 'alt')}${btn('fill', 'Deliver', `data-id="${o.id}"`, 'go', !ready)}</div></div>`;
      }).join('');
    } else if (k === 'build' && tab === 'farm') {
      const nx = EXPANSIONS[S.fieldLvl + 1], [w, h] = fieldSize();
      html += `<div class="sec"><h3>Field</h3><div class="rows"><div class="r ${nx && nx.lvl > S.level ? 'locked' : ''}"><span class="e">🌱</span><div class="m"><b>Expand field</b><small>Now ${w}×${h}${nx ? ` → ${FIELD_SIZES[S.fieldLvl + 1].join('×')}${nx.lvl > S.level ? ` · 🔒 Level ${nx.lvl}` : ''}` : ' · maximum size'}</small></div><div class="acts">${nx ? btn('expand', priceLbl(nx.cost), '', '', nx.lvl > S.level || S.coins < nx.cost) : ''}</div></div></div></div>`;
      html += `<div class="sec"><h3>Storage</h3>${capBlock('silo')}${capBlock('barn')}<div class="rows">` + ['silo', 'barn'].map((x) => { const lvl = x === 'silo' ? S.siloLvl : S.barnLvl; return `<div class="r"><span class="e">${x === 'silo' ? '🌾' : '📦'}</span><div class="m"><b>Upgrade ${x}</b><small>${lvl >= 12 ? 'Fully upgraded' : `+${x === 'silo' ? 30 : 25} space`}</small></div><div class="acts">${lvl >= 12 ? '' : btn('storage', priceLbl(storageCost(lvl)), `data-k="${x}"`, '', S.coins < storageCost(lvl))}</div></div>`; }).join('') + '</div></div>';
    } else if (k === 'build' && tab === 'machines') {
      html += '<div class="sec"><div class="rows">' + Object.keys(TOOLS_SHOP).map((x) => { const X = TOOLS_SHOP[x], lock = X.lvl > S.level, own = !X.place && S.owned[x], stock = X.place ? S.owned['stock' + X.place] || 0 : 0, placed = X.place ? S.sprinklers.filter((s) => s.q === X.place).length : 0;
        return `<div class="r ${lock ? 'locked' : ''}"><span class="e">${X.e}</span><div class="m"><b>${X.n}${X.place && (placed || stock) ? ` · ${placed} placed` : ''}</b><small>${lock ? `🔒 Level ${X.lvl} · ` : ''}${X.d}</small></div><div class="acts">${own ? '<span class="chip ok">Owned ✓</span>' : (stock ? btn('place', `Place (${stock})`, `data-k="${X.place}"`, 'cy') : '') + (lock ? '' : btn('tool', priceLbl(X.cost), `data-k="${x}"`, '', S.coins < X.cost))}</div></div>`; }).join('') + '</div></div>';
    } else if (k === 'build' && tab === 'buildings') {
      html += '<div class="sec"><p class="note">Buildings turn what you grow into pricier goods. Tap a building on the farm to cook.</p><div class="rows">' + Object.keys(BUILDINGS).map((x) => { const B = BUILDINGS[x], lock = B.lvl > S.level, built = S.buildings[x].built;
        return `<div class="r ${lock ? 'locked' : ''}"><span class="e">${B.e}</span><div class="m"><b>${B.n}</b><small>${lock ? `🔒 Level ${B.lvl} · ` : ''}Makes ${B.recipes.map((r) => itemInfo(r.out).e).filter((v, i, a) => a.indexOf(v) === i).join(' ')}</small></div><div class="acts">${built ? btn('openb', 'Open', `data-k="${x}"`, 'cy') : lock ? '' : btn('build', priceLbl(B.cost), `data-k="${x}"`, '', S.coins < B.cost)}</div></div>`; }).join('') + '</div></div>';
    } else if (k === 'build' && tab === 'animals') {
      html += '<div class="sec"><div class="rows">' + Object.keys(PENS).map((p) => { const P = PENS[p], A = ANIMALS[P.animal], lock = P.lvl > S.level, built = S.pens[p].built, n = penAnimals(p).length;
        return `<div class="r ${lock ? 'locked' : ''}"><span class="e">${A.e}</span><div class="m"><b>${P.n}${built ? ` · ${n}/${S.pens[p].cap}` : ''}</b><small>${lock ? `🔒 Level ${P.lvl} · ` : ''}${A.pl} make ${GOODS[A.prod].e} ${GOODS[A.prod].n} every ${fmtDur(A.time)} · eat ${A.feed} 🥣</small></div><div class="acts">${built ? btn('openp', 'Open', `data-k="${p}"`, 'cy') + (n < S.pens[p].cap ? btn('animal', `+1 ${priceLbl(A.cost)}`, `data-k="${P.animal}"`, '', S.coins < A.cost) : '') : lock ? '' : btn('pen', priceLbl(P.cost), `data-k="${p}"`, '', S.coins < P.cost)}</div></div>`; }).join('') + '</div></div>';
    } else if (k === 'building') {
      const B = BUILDINGS[sheet.arg], st = S.buildings[sheet.arg]; title = B.n; icon = B.e;
      const slots = [];
      for (const r of st.out) slots.push(`<div class="slot done" data-act="collect" data-k="${sheet.arg}"><span class="e">${itemInfo(B.recipes[r].out).e}</span>Collect</div>`);
      st.q.forEach((j, i) => { const R = B.recipes[j.r]; slots.push(`<div class="slot busy"><span class="e">${itemInfo(R.out).e}</span>${i === 0 ? fmtDur(R.time - j.p) : 'Queued'}<i class="fill" style="width:${i === 0 ? (j.p / R.time) * 100 : 0}%"></i></div>`); });
      while (slots.length < SLOTS) slots.push('<div class="slot">Empty slot</div>');
      html += `<div class="queue">${slots.join('')}</div>`;
      if (st.out.length) html += `<div class="row" style="margin:-4px 0 12px">${btn('collect', 'Collect all', `data-k="${sheet.arg}"`, 'go')}</div>`;
      html += '<div class="sec"><h3>Recipes</h3><div class="rows">' + B.recipes.map((R, ri) => { const can = Object.keys(R.in).every((x) => inCount(x) >= R.in[x]); const O = itemInfo(R.out);
        return `<div class="r"><span class="e">${O.e}</span><div class="m"><b>${O.n}${R.q > 1 ? ' ×' + R.q : ''}</b><small>${fmtDur(R.time)} · worth ~${O.sell * R.q} · +${R.xp} xp</small><div class="chips">${Object.keys(R.in).map((x) => `<span class="chip ${inCount(x) >= R.in[x] ? 'ok' : 'no'}">${itemInfo(x).e} ${inCount(x)}/${R.in[x]}</span>`).join('')}</div></div><div class="acts">${btn('make', 'Make', `data-k="${sheet.arg}" data-n="${ri}"`, '', !can || st.q.length + st.out.length >= SLOTS)}</div></div>`; }).join('') + '</div></div>';
    } else if (k === 'pen') {
      const P = PENS[sheet.arg], A = ANIMALS[P.animal], st = S.pens[sheet.arg], list = penAnimals(sheet.arg); title = P.n; icon = P.e;
      html += `<div class="sec"><p class="note">${A.pl} eat ${A.feed} 🥣 feed, then make ${GOODS[A.prod].e} ${GOODS[A.prod].n} in ${fmtDur(A.time)}. You have ${inCount('feed')} feed.${S.owned.autofeeder ? ' 🤖 Auto-feeder is on.' : ''}</p>
        <div class="row" style="justify-content:flex-start;margin-bottom:10px">${btn('feedall', '🥣 Feed all', `data-k="${sheet.arg}"`, 'cy', !list.some((a) => a.st === 'hungry'))}${btn('collectall', '🧺 Collect all', `data-k="${sheet.arg}"`, 'go', !list.some((a) => a.st === 'ready'))}${btn('open', '+ Feed', 'data-k="market" data-tab="supplies"', 'alt')}</div>`;
      html += list.length ? '<div class="rows">' + list.map((a, i) => `<div class="r"><span class="e">${A.e}</span><div class="m"><b>${A.n} ${i + 1}</b><small>${a.st === 'ready' ? `<span class="ok">${GOODS[A.prod].e} Ready to collect</span>` : a.st === 'hungry' ? '<span class="no">Hungry</span>' : `Making ${GOODS[A.prod].e} · ${fmtDur(A.time - a.p)}`}</small>${a.st === 'prod' ? `<div class="prog"><i style="width:${(a.p / A.time) * 100}%"></i></div>` : ''}</div></div>`).join('') + '</div>' : `<div class="empty">No ${A.pl.toLowerCase()} yet.</div>`;
      html += `</div><div class="sec"><div class="rows">${list.length < st.cap ? `<div class="r"><span class="e">${A.e}</span><div class="m"><b>Buy a ${A.n.toLowerCase()}</b><small>${list.length}/${st.cap} in the pen</small></div><div class="acts">${btn('animal', priceLbl(A.cost), `data-k="${P.animal}"`, '', S.coins < A.cost)}</div></div>` : ''}${st.cap < 6 ? `<div class="r"><span class="e">🪵</span><div class="m"><b>Bigger pen</b><small>Room for 6 ${A.pl.toLowerCase()}</small></div><div class="acts">${btn('penx', priceLbl(penExpandCost(sheet.arg)), `data-k="${sheet.arg}"`, '', S.coins < penExpandCost(sheet.arg))}</div></div>` : ''}</div></div>`;
    } else if (k === 'menu') {
      const s = S.stats;
      html += `<div class="sec"><h3>Your farm</h3><div class="statgrid"><div class="stat"><b>${fmt(s.harvested)}</b><small>crops harvested</small></div><div class="stat"><b>${fmt(s.collected)}</b><small>animal goods</small></div><div class="stat"><b>${fmt(s.made)}</b><small>goods made</small></div><div class="stat"><b>${fmt(s.orders)}</b><small>orders delivered</small></div><div class="stat"><b>${fmt(s.earned)}</b><small>coins earned</small></div><div class="stat"><b>${dayOf(S.t)}</b><small>days on the farm</small></div></div></div>
        <div class="sec menu-list"><div class="rows"><div class="r" data-act="how"><span class="e">❓</span><div class="m"><b>How to play</b><small>Tools, watering, animals, buildings</small></div></div>
        <div class="r" data-act="recenter"><span class="e">🎯</span><div class="m"><b>Recenter camera</b><small>Back to your field</small></div></div>
        <div class="r" data-act="mute"><span class="e">${prefs.muted ? '🔇' : '🔊'}</span><div class="m"><b>Sound ${prefs.muted ? 'off' : 'on'}</b><small>Tap to toggle (M)</small></div></div>
        <div class="r" data-act="hints"><span class="e">💡</span><div class="m"><b>Tips ${S.hintOff ? 'off' : 'on'}</b><small>Show the helper tips</small></div></div>
        ${DEBUG ? `<div class="r" data-act="ff"><span class="e">⏩</span><div class="m"><b>Debug: skip 2 minutes</b><small>Clock ×${SPEED}</small></div></div>` : ''}
        <div class="r" data-act="reset"><span class="e">🗑️</span><div class="m"><b>Start a new farm</b><small>Erases this farm on this device</small></div></div></div></div>
        <p class="note" style="font-size:11.5px;color:var(--muted);line-height:1.45">Glow Acres is just for fun. Coins are pretend and only exist in this game: no real money, no Pass or Cash tokens, nothing to buy or cash out. Your farm is saved on this device.</p>`;
    } else if (k === 'level') {
      const frac = S.level >= MAX_LEVEL ? 1 : S.xp / xpFor(S.level);
      html += `<div class="cap"><div class="capline"><span>⭐ Level ${S.level}</span><span>${S.level >= MAX_LEVEL ? 'Max level' : `${fmt(S.xp)} / ${fmt(xpFor(S.level))} xp`}</span></div><div class="capbar"><i style="width:${frac * 100}%"></i></div></div>`;
      html += '<p class="note" style="font-size:12px;color:var(--muted)">Earn XP by harvesting, collecting from animals, making goods and delivering orders.</p>';
      for (let L = S.level + 1; L <= Math.min(MAX_LEVEL, S.level + 4); L++) { const u = unlocksAt(L); if (u.length) html += `<div class="sec"><h3>Level ${L}</h3><div class="chips">${u.map((x) => `<span class="chip">${x}</span>`).join('')}</div></div>`; }
    } else if (k === 'clock') {
      const d = dayOf(S.t), si = seasonIdx(S.t), hot = hotItem();
      html += `<div class="sec"><div class="season-strip">${SEASONS.map((s, i) => `<span class="${i === si ? 'on' : ''}">${s.icon} ${s.name}</span>`).join('')}</div><p class="note" style="margin-top:8px">Seasons last ${SEASON_DAYS} days. A day is ${fmtDur(DAY)}. Day ${((d - 1) % SEASON_DAYS) + 1} of ${SEASON_DAYS}.</p></div>`;
      html += '<div class="sec"><h3>Forecast</h3><div class="rows">' + [0, 1, 2, 3].map((i) => { const w = weatherOf(d + i); return `<div class="r"><span class="e">${WX[w].i}</span><div class="m"><b>${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : 'Day ' + (d + i)}</b><small>${WX[w].n}</small></div></div>`; }).join('') + '</div></div>';
      if (hot) html += `<div class="sec"><h3>Market</h3><div class="r hotrow"><span class="e">${itemInfo(hot).e}</span><div class="m"><b>🔥 ${itemInfo(hot).n}</b><small>Sells for 1.5× today</small></div></div></div>`;
    }
    $('sheet-title').textContent = title; $('sheet-ico').textContent = icon;
    const onTab = sheet.tabs.querySelector('.tab.on'); if (onTab) { const tb = sheet.tabs, l = onTab.offsetLeft - tb.offsetLeft; if (l < tb.scrollLeft) tb.scrollLeft = l - 8; else if (l + onTab.offsetWidth > tb.scrollLeft + tb.clientWidth) tb.scrollLeft = l + onTab.offsetWidth - tb.clientWidth + 8; }
    sheet.body.innerHTML = html; sheet.body.scrollTop = st;
  }
  sheet.tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; sheet.tab = b.dataset.tab; sheet.body.scrollTop = 0; renderSheet(); sfx.click(); });
  sheet.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    const a = b.dataset.act, k2 = b.dataset.k, n = Number(b.dataset.n), id = Number(b.dataset.id);
    audio();
    switch (a) {
      case 'sell': sell(k2, n); break;
      case 'sellcrops': { let tot = 0; for (const x of Object.keys(S.inv)) if (CROPS[x]) { tot += price(x) * S.inv[x]; addInv(x, -S.inv[x]); S.stats.sold++; } if (tot) { earn(tot); sfx.cash(); coinFly(tot); dirtySave(); checkTut(); } refreshUI(); break; }
      case 'seed': buySeeds(k2, n); break;
      case 'feed': buyFeed(n); break;
      case 'storage': upgradeStorage(k2); break;
      case 'fill': fillOrder(id); break;
      case 'skip': skipOrder(id); break;
      case 'expand': expandField(); break;
      case 'tool': buyTool(k2); break;
      case 'place': startPlacing(Number(k2)); break;
      case 'build': buildBuilding(k2); break;
      case 'openb': openSheet('building', k2); break;
      case 'openp': openSheet('pen', k2); break;
      case 'pen': buildPen(k2); break;
      case 'animal': buyAnimal(k2); break;
      case 'penx': expandPen(k2); break;
      case 'make': startRecipe(k2, n); break;
      case 'collect': collectBuilding(k2); break;
      case 'feedall': penFeedAll(k2); break;
      case 'collectall': penCollectAll(k2); break;
      case 'open': openSheet(k2, null, b.dataset.tab); break;
      case 'how': closeSheet(); $('ov-how').classList.remove('hidden'); break;
      case 'recenter': closeSheet(); fitCamera(); break;
      case 'mute': toggleMute(); renderSheet(); break;
      case 'hints': S.hintOff = !S.hintOff; checkTut(); dirtySave(); renderSheet(); break;
      case 'ff': advance(120 * SPEED); toast('⏩ Skipped ahead'); refreshUI(); break;
      case 'reset': confirmBox('Start a new farm?', 'This erases your farm, coins and progress on this device. It cannot be undone.', () => { try { localStorage.removeItem(SAVE_KEY); } catch {} location.reload(); }); break;
    }
  });
  $('sheet-close').addEventListener('click', closeSheet);
  document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => { audio(); if (sheet.kind === b.dataset.open) closeSheet(); else openSheet(b.dataset.open); }));
  $('btn-level').addEventListener('click', () => openSheet('level'));
  $('btn-clock').addEventListener('click', () => openSheet('clock'));
  $('btn-menu').addEventListener('click', () => (sheet.kind === 'menu' ? closeSheet() : openSheet('menu')));
  function confirmBox(title, text, yes) { $('cf-title').textContent = title; $('cf-text').textContent = text; $('ov-confirm').classList.remove('hidden'); $('cf-yes').onclick = () => { $('ov-confirm').classList.add('hidden'); yes(); }; }
  $('cf-no').addEventListener('click', () => $('ov-confirm').classList.add('hidden'));

  // ---------- Tools + seed picker ----------
  function setTool(t) {
    S.tool = t; document.querySelectorAll('.tool[data-tool]').forEach((b) => { const on = b.dataset.tool === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    cv.style.cursor = t === 'move' ? 'grab' : 'pointer'; sfx.click(); buzz(5);
  }
  function setTractor(on) { S.tractorOn = !!on && !!S.owned.tractor; const b = $('btn-tractor'); b.classList.toggle('on', S.tractorOn); b.setAttribute('aria-pressed', S.tractorOn); }
  document.querySelectorAll('.tool[data-tool]').forEach((b) => b.addEventListener('click', () => {
    audio(); const t = b.dataset.tool;
    if (t === 'seed') { if (S.tool === 'seed' && !$('seedpick').classList.contains('hidden')) closeSeedPick(); else { setTool('seed'); openSeedPick(); } return; }
    closeSeedPick(); setTool(t);
  }));
  $('btn-tractor').addEventListener('click', () => { setTractor(!S.tractorOn); sfx.click(); toast(S.tractorOn ? '🚜 Tractor on: tools work on 3×3' : '🚜 Tractor off'); dirtySave(); });
  function openSeedPick() { closeSheet(); renderSeedPick(); $('seedpick').classList.remove('hidden'); }
  function closeSeedPick() { $('seedpick').classList.add('hidden'); }
  function renderSeedPick() {
    const se = season(S.t).id;
    $('seedpick').innerHTML = Object.keys(CROPS).map((x) => { const C = CROPS[x], lock = C.lvl > S.level, off = !C.s.includes(se);
      return `<button class="sp ${S.sel === x ? 'on' : ''} ${lock ? 'locked' : off ? 'off' : ''}" role="option" aria-selected="${S.sel === x}" data-k="${x}" ${lock ? 'disabled' : ''}><span class="e">${lock ? '🔒' : C.e}</span><span class="n">${C.n}</span><span class="c">${lock ? 'Lv ' + C.lvl : (S.seeds[x] || 0) ? '×' + S.seeds[x] : C.seed + ' coins'}${!lock && off ? ' · 🏡' : ''}</span></button>`; }).join('');
  }
  $('seedpick').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (!b || b.disabled) return; S.sel = b.dataset.k; sfx.plant(); renderSeedPick(); setTimeout(closeSeedPick, 160); dirtySave();
    if (!CROPS[S.sel].s.includes(season(S.t).id)) toast(`${CROPS[S.sel].e} ${CROPS[S.sel].n} is out of season outdoors. It grows in the greenhouse.`); });
  $('place-cancel').addEventListener('click', stopPlacing);

  // ---------- Input: tap, paint-drag, pan, pinch, wheel ----------
  const ptrs = new Map();
  let gesture = null; // {mode:'paint'|'pan'|'pinch', ...}
  let hover = null;
  function hitTest(wx, wy) {
    const c = Math.floor(wx / T), r = Math.floor(wy / T);
    if (placing) return isPlot(c, r) || inField(c, r) ? { type: 'plot', c, r } : { type: 'none' };
    if (isPlot(c, r)) return { type: 'plot', c, r };
    let best = null, bd = 30;
    for (const a of S.animals) { const d = Math.hypot(a.x - wx, a.y - 8 - wy); if (d < bd) { bd = d; best = a; } }
    if (best) return { type: 'animal', a: best };
    const inR = (o, top = 0) => wx >= o.c * T && wx < (o.c + o.w) * T && wy >= o.r * T - top && wy < (o.r + o.h) * T;
    for (const b in BUILDINGS) if (inR(BUILDINGS[b], S.buildings[b].built ? 30 : 0)) return { type: 'building', id: b };
    for (const p in PENS) if (inR(PENS[p])) return { type: 'pen', id: p };
    const F = FIXED;
    if (inR(F.barn, 30)) return { type: 'open', k: 'storage', tab: 'barn' };
    if (inR(F.silo, 20)) return { type: 'open', k: 'storage', tab: 'silo' };
    if (inR(F.market, 14)) return { type: 'open', k: 'market' };
    if (inR(F.board, 10)) return { type: 'open', k: 'orders' };
    if (inR(F.house, 30)) return { type: 'open', k: 'menu' };
    if (!S.owned.greenhouse && inR(GH)) return { type: 'open', k: 'build', tab: 'machines' };
    const nx = FIELD_SIZES[S.fieldLvl + 1]; if (nx && c >= FIELD.c && c < FIELD.c + nx[0] && r >= FIELD.r && r < FIELD.r + nx[1]) return { type: 'open', k: 'build', tab: 'farm' };
    return { type: 'none' };
  }
  function hoverTiles() {
    if (!hover || S.tool === 'move' || gesture) return null;
    const set = new Set(); const R = S.tractorOn && S.owned.tractor && !placing ? 1 : 0;
    for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) if (isPlot(hover.c + dc, hover.r + dr) || (placing && inField(hover.c + dc, hover.r + dr))) set.add(key(hover.c + dc, hover.r + dr));
    return set;
  }
  function tapObject(h, sx, sy) {
    if (h.type === 'animal') { if (!animalTap(h.a)) { const A = ANIMALS[h.a.k]; if (h.a.st === 'prod') showTip(`<b>${A.e} ${A.n}</b><br>Making ${GOODS[A.prod].e} · ${fmtDur(A.time - h.a.p)} left<div class="bar"><i style="width:${(h.a.p / A.time) * 100}%"></i></div>`, sx, sy); } refreshUI(); return; }
    if (h.type === 'building') { const st = S.buildings[h.id]; if (st.built && st.out.length) { collectBuilding(h.id); return; } if (st.built) openSheet('building', h.id); else openSheet('build', null, 'buildings'); return; }
    if (h.type === 'pen') { if (!S.pens[h.id].built) { openSheet('build', null, 'animals'); return; } const rdy = penAnimals(h.id).some((a) => a.st === 'ready'); if (rdy) penCollectAll(h.id); else openSheet('pen', h.id); return; }
    if (h.type === 'open') openSheet(h.k, null, h.tab);
  }
  function paintAt(c, r, sx, sy) {
    if (!gesture || gesture.mode !== 'paint') return;
    const k2 = key(c, r); if (gesture.done.has(k2)) return; gesture.done.add(k2);
    if (placing) { placeSprinkler(c, r); return; }
    if (!gesture.kind) return;
    if (gesture.kind === 'info') return;
    applyKind(gesture.kind, c, r);
  }
  cv.addEventListener('pointerdown', (e) => {
    audio(); hideTip(); closeSeedPick();
    cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gesture = { mode: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.tz, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; return; }
    if (ptrs.size > 2) return;
    const w = toWorld(e.clientX, e.clientY), h = hitTest(w.x, w.y);
    if (e.button === 1 || e.button === 2 || S.tool === 'move' || h.type !== 'plot') { gesture = { mode: 'pan', h, moved: 0, lx: e.clientX, ly: e.clientY }; return; }
    let kind = S.tool === 'auto' ? autoKind(h.c, h.r) : TOOL_KIND[S.tool];
    gesture = { mode: 'paint', kind, done: new Set(), moved: 0, sx: e.clientX, sy: e.clientY, first: h };
    if (kind === 'info' && !placing) { const tip = plotTip(h.c, h.r); if (tip) showTip(tip, e.clientX, e.clientY); gesture.kind = null; gesture.mode = 'pan'; gesture.h = { type: 'none' }; gesture.lx = e.clientX; gesture.ly = e.clientY; gesture.keepTip = true; return; }
    paintAt(h.c, h.r, e.clientX, e.clientY);
  });
  cv.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) { if (e.pointerType === 'mouse') { const w = toWorld(e.clientX, e.clientY); const c = Math.floor(w.x / T), r = Math.floor(w.y / T); hover = isPlot(c, r) || (placing && inField(c, r)) ? { c, r } : null; } return; }
    p.x = e.clientX; p.y = e.clientY;
    if (!gesture) return;
    if (gesture.mode === 'pinch' && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const before = toWorld(mx, my); cam.tz = cam.z = clamp(gesture.z * (d / gesture.d), Z_MIN, Z_MAX);
      const after = toWorld(mx, my); cam.tx = cam.x = cam.x + before.x - after.x; cam.ty = cam.y = cam.y + before.y - after.y;
      cam.tx -= (mx - gesture.mx) / cam.z; cam.ty -= (my - gesture.my) / cam.z; cam.x = cam.tx; cam.y = cam.ty; gesture.mx = mx; gesture.my = my; clampCam(); cam.x = cam.tx; cam.y = cam.ty; return;
    }
    if (gesture.mode === 'pan') {
      const dx = e.clientX - gesture.lx, dy = e.clientY - gesture.ly; gesture.lx = e.clientX; gesture.ly = e.clientY; gesture.moved += Math.abs(dx) + Math.abs(dy);
      if (gesture.moved > 6) { cv.classList.add('panning'); cam.tx -= dx / cam.z; cam.ty -= dy / cam.z; clampCam(); cam.x = cam.tx; cam.y = cam.ty; if (!gesture.keepTip || gesture.moved > 20) hideTip(); }
      return;
    }
    if (gesture.mode === 'paint') {
      const w = toWorld(e.clientX, e.clientY), c = Math.floor(w.x / T), r = Math.floor(w.y / T);
      if (isPlot(c, r)) paintAt(c, r, e.clientX, e.clientY);
    }
  });
  function endPtr(e) {
    if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId);
    if (gesture && gesture.mode === 'pan' && ptrs.size === 0) { if (gesture.moved <= 6 && gesture.h && gesture.h.type !== 'none' && gesture.h.type !== 'plot') tapObject(gesture.h, e.clientX, e.clientY); }
    if (ptrs.size === 0) { gesture = null; cv.classList.remove('panning'); if (sheet.kind) renderSheet(); }
    else if (gesture && gesture.mode === 'pinch') { const [a] = [...ptrs.values()]; gesture = { mode: 'pan', h: { type: 'none' }, moved: 99, lx: a.x, ly: a.y }; }
  }
  cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
  cv.addEventListener('pointerleave', () => { hover = null; });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const before = toWorld(e.clientX, e.clientY); cam.tz = cam.z = clamp(cam.z * Math.exp(-e.deltaY * 0.0015), Z_MIN, Z_MAX); const after = toWorld(e.clientX, e.clientY); cam.tx = cam.x = cam.x + before.x - after.x; cam.ty = cam.y = cam.y + before.y - after.y; clampCam(); cam.x = cam.tx; cam.y = cam.ty; }, { passive: false });
  const held = new Set();
  window.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input,textarea')) return;
    const k2 = e.key.toLowerCase();
    if (k2 === 'escape') { if (!$('ov-confirm').classList.contains('hidden')) $('ov-confirm').classList.add('hidden'); else if (!$('ov-how').classList.contains('hidden')) $('ov-how').classList.add('hidden'); else if (placing) stopPlacing(); else if (!$('seedpick').classList.contains('hidden')) closeSeedPick(); else closeSheet(); return; }
    if (!$('ov-start').classList.contains('hidden') || !$('ov-level').classList.contains('hidden')) return;
    const tools = ['auto', 'hoe', 'seed', 'water', 'harvest', 'move'];
    if (k2 >= '1' && k2 <= '6') { setTool(tools[+k2 - 1]); if (k2 === '3') openSeedPick(); else closeSeedPick(); return; }
    if (k2 === 't' && S.owned.tractor) { setTractor(!S.tractorOn); return; }
    if (k2 === 'm') { toggleMute(); return; }
    if (k2 === '+' || k2 === '=') { cam.tz = clamp(cam.tz * 1.2, Z_MIN, Z_MAX); clampCam(); return; }
    if (k2 === '-' || k2 === '_') { cam.tz = clamp(cam.tz / 1.2, Z_MIN, Z_MAX); clampCam(); return; }
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'w', 'a', 's', 'd'].includes(k2)) { held.add(k2); e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
  function toggleMute() { prefs.muted = !prefs.muted; savePrefs(); const b = $('btn-mute'); b.textContent = prefs.muted ? '🔇' : '🔊'; b.setAttribute('aria-pressed', prefs.muted); b.setAttribute('aria-label', prefs.muted ? 'Unmute sound' : 'Mute sound'); if (!prefs.muted) sfx.click(); }
  $('btn-mute').addEventListener('click', toggleMute);

  // ---------- Save / load ----------
  let dirty = false, lastSave = 0;
  function dirtySave() { dirty = true; }
  function save() { if (!S) return; S.savedAt = Date.now(); try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch {} dirty = false; lastSave = performance.now(); }
  function load() {
    let raw = null; try { raw = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch {}
    if (!raw || raw.v !== 1 || typeof raw.t !== 'number') return null;
    const base = freshState();
    const s = Object.assign(base, raw);
    s.stats = Object.assign(freshState().stats, raw.stats || {});
    for (const b in BUILDINGS) s.buildings[b] = Object.assign({ built: 0, q: [], out: [] }, (raw.buildings || {})[b]);
    for (const p in PENS) s.pens[p] = Object.assign({ built: 0, cap: 3 }, (raw.pens || {})[p]);
    if (!CROPS[s.sel]) s.sel = 'wheat';
    return s;
  }
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); else lastWall = Date.now(); });

  // ---------- Level-up overlay ----------
  function showLevelUp() {
    if (!levelQueue.length || !$('ov-level').classList.contains('hidden') || !live) return;
    const { L, bonus } = levelQueue.shift();
    $('lu-num').textContent = L; $('lu-title').textContent = `Level ${L}`; $('lu-bonus').innerHTML = `+${bonus} coins`;
    const u = unlocksAt(L); $('lu-unlocks').innerHTML = u.length ? u.map((x, i) => `<span style="animation-delay:${0.15 + i * 0.08}s">${x}</span>`).join('') : '<span>More orders and bigger rewards</span>';
    $('ov-level').classList.remove('hidden'); sfx.level(); buzz([20, 60, 20, 60, 40]); ensureOrders();
    const c = toWorld(W / 2, H / 2); for (let i = 0; i < 4; i++) burst(c.x + (Math.random() - 0.5) * 200, c.y + (Math.random() - 0.5) * 120, 24, undefined, 1.8, 200);
    dirtySave();
  }
  $('lu-ok').addEventListener('click', () => { $('ov-level').classList.add('hidden'); refreshUI(); setTimeout(showLevelUp, 200); });

  // ---------- Main loop ----------
  let lastFrame = performance.now(), lastWall = Date.now(), tAnim = 0, sheetTick = 0, hudAcc = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now; tAnim += dt;
    const wall = Date.now(), wdt = (wall - lastWall) / 1000; lastWall = wall;
    if (wdt > 2) advance(wdt * SPEED); else if (wdt > 0) simulate(wdt * SPEED);
    // keyboard pan + smooth camera
    if (held.size) { const v = 520 / cam.z * dt; if (held.has('arrowleft') || held.has('a')) cam.tx -= v; if (held.has('arrowright') || held.has('d')) cam.tx += v; if (held.has('arrowup') || held.has('w')) cam.ty -= v; if (held.has('arrowdown') || held.has('s')) cam.ty += v; clampCam(); }
    const k = reduced() ? 1 : Math.min(1, dt * 10); cam.x += (cam.tx - cam.x) * k; cam.y += (cam.ty - cam.y) * k; cam.z += (cam.tz - cam.z) * k;
    updateAnimals(dt);
    render(tAnim, dt);
    hudAcc += dt; updateHUD(dt);
    sheetTick += dt; if (sheetTick > 1 && sheet.kind && !gesture) { sheetTick = 0; if (['building', 'pen', 'orders', 'clock'].includes(sheet.kind)) renderSheet(); }
    if (hudAcc > 0.5) { hudAcc = 0; checkTut(); showLevelUp(); }
    if (dirty && now - lastSave > 1500) save(); else if (now - lastSave > 10000) save();
    requestAnimationFrame(frame);
  }

  // ---------- Boot ----------
  function boot() {
    resize(); initWeatherFx();
    const saved = load();
    const away = document.getElementById('away');
    if (saved) {
      S = saved; recomputeCover();
      const gone = Math.max(0, (Date.now() - (S.savedAt || Date.now())) / 1000);
      events.ripened = 0; events.products = 0; events.goods = 0;
      const d0 = dayOf(S.t);
      advance(Math.min(gone * SPEED, DAY * 14));
      const lines = [];
      if (events.ripened) lines.push(`🌾 ${events.ripened} ${events.ripened === 1 ? 'crop is' : 'crops are'} ready to harvest`);
      if (events.products) lines.push(`🥚 ${events.products} animal ${events.products === 1 ? 'product' : 'products'} to collect`);
      if (events.goods) lines.push(`🥐 ${events.goods} ${events.goods === 1 ? 'good' : 'goods'} finished baking`);
      if (dayOf(S.t) > d0) lines.push(`📅 ${dayOf(S.t) - d0} ${dayOf(S.t) - d0 === 1 ? 'day' : 'days'} went by`);
      if (lines.length && gone > 20) { away.innerHTML = '<li class="h">While you were away</li>' + lines.map((l) => `<li>${l}</li>`).join(''); away.classList.remove('hidden'); }
      $('btn-start').textContent = 'Continue farming';
      $('start-lead').textContent = `Welcome back! Level ${S.level} · ${season(S.t).name}, day ${dayOf(S.t)}.`;
    } else { S = freshState(); recomputeCover(); }
    ensureOrders();
    fitCamera(true); lastLvl = 0; shownCoins = S.coins; updateHUD(1);
    $('btn-mute').textContent = prefs.muted ? '🔇' : '🔊'; $('btn-mute').setAttribute('aria-pressed', !!prefs.muted);
    setTool(S.tool || 'auto'); setTractor(S.tractorOn);
    buildGround(seasonIdx(S.t));
    requestAnimationFrame((t) => { lastFrame = t; frame(t); });
    document.body.classList.remove('booting');
  }
  $('btn-start').addEventListener('click', () => { audio(); sfx.day(); $('ov-start').classList.add('hidden'); live = true; checkTut(); save(); });
  $('btn-how').addEventListener('click', () => $('ov-how').classList.remove('hidden'));
  $('how-ok').addEventListener('click', () => $('ov-how').classList.add('hidden'));
  $('hint-x').addEventListener('click', () => { S.hintOff = true; $('hint').classList.add('hidden'); dirtySave(); });
  window.addEventListener('resize', () => { resize(); clampCam(); });

  // ---------- Test / debug hook ----------
  window.GlowAcres = {
    state: () => JSON.parse(JSON.stringify(Object.assign({}, S, { _: { siloUsed: siloUsed(), siloCap: siloCap(), barnUsed: barnUsed(), barnCap: barnCap(), field: fieldSize(), day: dayOf(S.t), season: season(S.t).id, weather: weatherOf(dayOf(S.t)), speed: SPEED, sheet: sheet.kind } }))),
    tileScreen: (c, r) => toScreen((c + 0.5) * T, (r + 0.5) * T),
    worldScreen: (x, y) => toScreen(x, y),
    objScreen: (name) => { const o = BUILDINGS[name] || PENS[name] || FIXED[name]; return o ? toScreen((o.c + o.w / 2) * T, (o.r + o.h / 2) * T) : null; },
    price, save, isWet: (c, r) => isWet(tileAt(c, r), c, r), ripe: (c, r) => ripe((tileAt(c, r) || {}).crop),
    focus: (c, r, z) => { cam.tx = cam.x = (c + 0.5) * T; cam.ty = cam.y = (r + 0.5) * T; if (z) cam.tz = cam.z = z; },
  };
  if (DEBUG) { window.GlowAcres.advance = (sec) => { advance(sec); refreshUI(); }; window.GlowAcres.addCoins = (n) => { S.coins += n; refreshUI(); }; window.GlowAcres.debug = { S: () => S, recomputeCover, buyTool, buildBuilding, buildPen, buyAnimal, expandField, fitCamera, placeSprinkler: (c, r, q) => { placing = q; S.owned['stock' + q] = 1; placeSprinkler(c, r); } }; }

  boot();
})();
