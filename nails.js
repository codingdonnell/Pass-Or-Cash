// Glossy Tips: Nail Tech Tycoon (a Pass or Cash game). Run a nail salon: manicure tables, pedicure spa chairs and a nail
// art bar; do sets yourself in the nail-art design game (match the customer's shape, color, pattern and accent), hire
// techs with their own skills, collect polish lines, decorate the lounge and earn glowing reviews.
// Pretend "salon cash" only. Built on tycoon-kit.js; test hook window.NailTycoon (design helpers on window.NailArt).
(() => {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (k) => TIcons.svg(k);
  const COLL = [
    { id: 'basics', name: 'Salon Basics', cost: 0, colors: [['Rose', '#ff6fb5'], ['Cherry', '#e0304f'], ['Nude', '#e8b89a'], ['Lilac', '#b89cff'], ['Sky', '#7fd6ff'], ['Ivory', '#f6efe6']] },
    { id: 'neon', name: 'Neon Pop', cost: 300, lvl: 1, colors: [['Neon Pink', '#ff3fa4'], ['Lime Zap', '#b6ff3a'], ['Volt Blue', '#2f7bff'], ['Tangerine', '#ff8a2a']] },
    { id: 'pastel', name: 'Pastel Dream', cost: 450, lvl: 2, colors: [['Mint', '#a8f0d0'], ['Peach', '#ffc2a8'], ['Lavender', '#d9c8ff'], ['Butter', '#fff1a8']] },
    { id: 'chrome', name: 'Chrome & Glitter', cost: 800, lvl: 3, colors: [['Gold Leaf', '#e6b84a'], ['Silver', '#c8cde0'], ['Rose Gold', '#e8a090'], ['Holo', '#9ad8ff']], accent: 'chrome' },
    { id: 'jewel', name: 'Midnight Jewel', cost: 1200, lvl: 4, colors: [['Emerald', '#1fa870'], ['Sapphire', '#2a4ad8'], ['Ruby', '#b0103a'], ['Amethyst', '#7a2ab0']] },
  ];
  const SHAPES = [['round', 'Round'], ['square', 'Square'], ['almond', 'Almond'], ['coffin', 'Coffin'], ['stiletto', 'Stiletto']];
  const PATTERNS = [['solid', 'Solid'], ['french', 'French tip'], ['ombre', 'Ombré'], ['dots', 'Dots'], ['stripes', 'Stripes'], ['stars', 'Stars']];
  const ACCENTS = [['none', 'None'], ['gem', 'Gem'], ['glitter', 'Glitter'], ['chrome', 'Chrome']];
  const ALLCOL = COLL.flatMap((c) => c.colors.map(([n, h]) => ({ name: n, hex: h, coll: c.id })));
  const owned = (S) => COLL.filter((c) => !c.cost || (S.x.coll || []).includes(c.id));
  const palette = (S) => owned(S).flatMap((c) => c.colors.map(([n, h]) => ({ name: n, hex: h, coll: c.id })));
  const accentsFor = (S) => ACCENTS.filter(([id]) => id !== 'chrome' || (S.x.coll || []).includes('chrome'));

  // ---------- hand drawing ----------
  let uid = 0;
  const NAIL = { round: 'M-10 34V14a10 10 0 0 1 20 0v20z', square: 'M-10 34V6h20v28z', almond: 'M-10 34V18Q-10 2 0-3Q10 2 10 18v16z', coffin: 'M-10 34L-8 8L-4-3h8l4 11 2 26z', stiletto: 'M-10 34V20L0-9l10 29v14z' };
  function shade(hex, k) { const n = parseInt(hex.slice(1), 16); return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(Math.min(255, v * k)).toString(16).padStart(2, '0')).join(''); }
  function handSVG(d, skin = ['#f1c6a0', '#c98e62'], cls = '') {
    const id = 'h' + (uid++);
    const F = [{ x: 70, y: 30, h: 100, r: -6 }, { x: 96, y: 14, h: 112, r: -2 }, { x: 122, y: 20, h: 106, r: 2 }, { x: 147, y: 46, h: 84, r: 7 }, { x: 30, y: 122, h: 74, r: -54 }];
    const col = d.color || '#ff6fb5';
    const defs = `<linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${skin[0]}"/><stop offset="1" stop-color="${skin[1]}"/></linearGradient>`
      + `<linearGradient id="${id}n" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="${shade(col, 1.18)}"/><stop offset="1" stop-color="${shade(col, 0.82)}"/></linearGradient>`
      + `<linearGradient id="${id}o" x1="0" y1="1" x2="0" y2="0"><stop offset=".15" stop-color="${col}" stop-opacity="0"/><stop offset="1" stop-color="#ffffff" stop-opacity=".95"/></linearGradient>`
      + `<linearGradient id="${id}c" x1="0" y1="0" x2="1" y2="1"><stop offset=".2" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity=".85"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
    const star = (x, y, R) => { let p = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? R * 0.45 : R; p += (i ? 'L' : 'M') + (x + Math.cos(a) * q).toFixed(1) + ' ' + (y + Math.sin(a) * q).toFixed(1); } return `<path d="${p}Z" fill="#ffe27a"/>`; };
    const pat = {
      solid: '', french: `<path d="M-12-12h24v20q-12-6-24 0z" fill="#fff" opacity=".95"/>`, ombre: `<rect x="-12" y="-12" width="24" height="48" fill="url(#${id}o)"/>`,
      dots: `<circle cx="-4" cy="8" r="2.6" fill="#fff"/><circle cx="4" cy="16" r="2.6" fill="#fff"/><circle cx="-3" cy="25" r="2.6" fill="#fff"/><circle cx="5" cy="1" r="2" fill="#fff"/>`,
      stripes: `<path d="M-14 10l28-14M-14 22l28-14M-14 34l28-14" stroke="#fff" stroke-width="3" opacity=".9"/>`,
      stars: `${star(-2, 10, 5)}${star(4, 24, 4)}`,
    }[d.pattern || 'solid'] || '';
    const parts = F.map((f, i) => {
      const acc = d.accent === 'glitter' ? `<circle cx="-5" cy="6" r="1.2" fill="#fff"/><circle cx="3" cy="12" r="1" fill="#fff"/><circle cx="-2" cy="20" r="1.3" fill="#ffe27a"/><circle cx="5" cy="26" r="1" fill="#fff"/><circle cx="-6" cy="28" r="1" fill="#9ad8ff"/>`
        : d.accent === 'chrome' ? `<rect x="-12" y="-12" width="24" height="48" fill="url(#${id}c)"/>`
          : d.accent === 'gem' && i === 2 ? `<path d="M0 22l5 5-5 5-5-5z" fill="#bff4ff" stroke="#57d8ff" stroke-width="1"/><path d="M0 22l5 5h-10z" fill="#fff" opacity=".8"/>` : '';
      return `<g transform="translate(${f.x} ${f.y}) rotate(${f.r})"><rect x="-12.5" y="0" width="25" height="${f.h}" rx="12.5" fill="url(#${id}s)" stroke="rgba(120,60,40,.22)" stroke-width="1.2"/>`
        + `<clipPath id="${id}k${i}"><path d="${NAIL[d.shape] || NAIL.round}" transform="translate(0 4) scale(.95)"/></clipPath>`
        + `<g transform="translate(0 4) scale(.95)"><path d="${NAIL[d.shape] || NAIL.round}" fill="url(#${id}n)" stroke="rgba(42,15,69,.35)" stroke-width="1.4"/></g>`
        + `<g clip-path="url(#${id}k${i})">${pat}${acc}<ellipse cx="-4" cy="10" rx="2.4" ry="8" fill="#fff" opacity=".45"/></g></g>`;
    });
    const thumb = parts[4], fingers = parts.slice(0, 4).join('');
    return `<svg class="${cls}" viewBox="0 0 200 236" aria-hidden="true"><defs>${defs}</defs>${thumb}<path d="M56 116Q56 100 72 100H146Q160 100 160 116V168Q160 222 108 226Q58 224 56 178Z" fill="url(#${id}s)"/>${fingers}</svg>`;
  }
  function colorDist(a, b) { const p = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; const x = p(a), y = p(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) / 441; }
  function score(want, got) {
    const c = want.color === got.color ? 1 : Math.max(0, 1 - colorDist(want.color, got.color) * 2.6);
    return (want.shape === got.shape ? 0.25 : 0) + c * 0.35 + (want.pattern === got.pattern ? 0.25 : 0) + (want.accent === got.accent ? 0.15 : 0);
  }

  const OUT = {
    manicure: ['Classic mani, perfectly glossy', 'Clean cuticles and a flawless coat', 'A fresh mani for the big interview'],
    pedicure: ['Pedicure done; sandals ready', 'Spa soak and a shiny coat', 'Toes ready for the beach'],
    gel: ['Gel set, cured and chip-proof', 'Gel that will last three weeks', 'High-shine gel set'],
    art: ['Tiny art on every nail', 'A design that got photographed five times', 'Custom nail art, gallery ready'],
    acrylic: ['Sculpted acrylic set', 'Long acrylics, perfectly shaped', 'Acrylic set with a glossy top coat'],
    spa: ['Deluxe spa pedicure, pure bliss', 'Hot stone spa pedi, total calm'],
  };
  const REV = {
    5: ['Obsessed with my nails!! Booking again.', 'The best set I have ever had.', 'So relaxing, and the design is perfect.', 'Matched my inspo pic exactly.'],
    4: ['Really pretty set, a short wait.', 'Lovely salon, great vibes.', 'Nice work, I\'ll be back.'],
    3: ['Nails are fine. Not quite what I asked for.', 'Okay set, the wait was long.'],
    2: ['The design was off and it took forever.', 'Not my color at all.'],
    1: ['Waited ages and left with bare nails.', 'Nobody could take me.'],
  };
  const pickA = (a, r) => a[Math.floor(r() * a.length)];
  const up = (S, id) => S.up[id] || 0;

  const cfg = {
    id: 'nails', name: 'Glossy Tips', apiName: 'NailTycoon', saveKey: 'glossytips_v1', creditsUrl: '/nails/credits',
    logo: 'GLOSSY TIPS<small>Nail Tech Tycoon</small>', tagline: 'Paint, polish and design your way to the glossiest salon in town.',
    newLabel: 'Open my salon', accent: '#ff6fb5', accent2: '#b89cff', heroIcons: ['nailart', 'nailpolish', 'manicure', 'gel', 'brush', 'palette', 'pedicure', 'sparkle'],
    floorTop: '#351a48', floorBottom: '#1a0d2a', bandLabel: 'WAITING LOUNGE', floorLabel: 'Salon floor. Tap a waiting client to do their nails yourself.',
    labels: { customer: 'client', customers: 'clients', services: 'Menu', serve: 'Do nails', staff: 'Techs', shop: 'Shop', floor: 'Salon', cash: 'salon cash', open: 'Open the salon', closed: 'Salon closed', you: 'You' },
    servicesIcon: 'sparkle', servicesTitle: 'Service menu', emptyText: 'Clients are on the way.', suppliesLabel: 'Polish & supplies',
    startCash: 600, dayStart: 540, dayEnd: 1140, msPerMin: 230, baseRate: 0.062, youSpeed: 0.85, youQuality: 0.74,
    how: [
      ['manicure', 'Clients wait in the <em>lounge</em> with the service they want. Tap one (or <em>Do nails</em>) to take them yourself.'],
      ['palette', 'You do the set in the <em>design studio</em>: pick the shape, color, pattern and accent from their request card. The closer the match, the bigger the tip.'],
      ['tech', 'Hire <em>nail techs</em>. Each has speed, art and care skills; they take clients on their own. Train them up.'],
      ['nailpolish', 'Buy <em>polish collections</em>: more colors for the studio, clients who ask for them, and higher prices.'],
      ['chair', 'Add pedicure spa chairs and a nail art bar, unlock gel and acrylic, decorate the lounge so clients wait longer.'],
      ['star', 'Great sets and short waits earn 5-star reviews and more walk-ins. Supplies and wages are paid at closing.'],
    ],
    stations: [
      { id: 'mani', name: 'Manicure table', icon: 'manicure', color: ['#ff9bd0', '#8a2a6a'], start: 1, max: 6, cost: (n) => 350 * Math.pow(n, 1.5), desc: 'Manicure, gel, acrylic' },
      { id: 'pedi', name: 'Pedicure spa chair', icon: 'pedicure', color: ['#a8f0ff', '#1a5a8a'], start: 0, max: 4, lvl: 2, cost: (n) => 900 * Math.pow(n + 1, 1.4), desc: 'Pedicures and spa pedis' },
      { id: 'art', name: 'Nail art bar', icon: 'brush', color: ['#d9c8ff', '#4a2a9a'], start: 0, max: 3, lvl: 3, cost: (n) => 1200 * Math.pow(n + 1, 1.4), desc: 'Custom nail art' },
    ],
    services: [
      { id: 'manicure', name: 'Classic manicure', icon: 'manicure', station: 'mani', mins: 20, price: 25, w: 3, xp: 10, supply: 3 },
      { id: 'pedicure', name: 'Pedicure', icon: 'pedicure', station: 'pedi', mins: 32, price: 42, w: 2.2, xp: 16, lvl: 2, supply: 5 },
      { id: 'gel', name: 'Gel manicure', icon: 'gel', station: 'mani', mins: 28, price: 40, w: 2.2, xp: 16, lvl: 2, buy: 350, supply: 5, desc: 'Buy LED curing lamps for gel sets' },
      { id: 'art', name: 'Nail art set', icon: 'nailart', station: 'art', mins: 36, price: 58, w: 1.8, xp: 24, lvl: 3, supply: 6 },
      { id: 'acrylic', name: 'Acrylic full set', icon: 'acrylic', station: 'mani', mins: 42, price: 62, w: 1.5, xp: 26, lvl: 4, buy: 800, supply: 8, desc: 'Train up and stock acrylic powders' },
      { id: 'spa', name: 'Deluxe spa pedicure', icon: 'pedicure', station: 'pedi', mins: 45, price: 78, w: 1, xp: 30, lvl: 5, buy: 1200, supply: 9, desc: 'Hot stones, scrub and a mask' },
    ],
    roles: [
      { id: 'tech', name: 'Nail tech', plural: 'nail techs', icon: 'tech', works: ['mani', 'pedi', 'art'], wage: 60, desc: 'Does sets at any station', skills: ['speed', 'art', 'care'], skillNames: { speed: 'Speed', art: 'Art', care: 'Care' }, shirt: ['#ff9bd0', '#c0306f'] },
      { id: 'greeter', name: 'Receptionist', plural: 'receptionists', icon: 'greeter', works: [], wage: 38, lvl: 2, desc: 'Greets clients: more patience, happier lounge', passive: 'at the front desk', shirt: ['#fff1a8', '#e0a030'] },
    ],
    skillFor(st, sv) { if (!st.sk) return st.skill; const a = ['art', 'acrylic', 'gel'].includes(sv.id) ? st.sk.art : st.sk.care; return a * 0.7 + st.sk.speed * 0.3; },
    upgrades: [
      { id: 'lamps', name: 'Pro LED lamps', icon: 'lamp', costs: [500, 1100], desc: 'Gel and acrylic sets 15% faster per level', lvl: 2 },
      { id: 'vent', name: 'Pro ventilation', icon: 'sparkle', costs: [600], desc: 'Fresh air: better work, happier clients' },
      { id: 'booking', name: 'Online booking', icon: 'calendar', costs: [700, 1500], desc: 'More clients find you (+12% each)', lvl: 2 },
      { id: 'kits', name: 'Bulk supply deals', icon: 'box', costs: [500], desc: 'Supplies cost 25% less' },
      { id: 'loyalty', name: 'Loyalty cards', icon: 'heart', costs: [400], desc: 'Tips +20%', lvl: 2 },
      { id: 'tablet', name: 'Self check-in tablet', icon: 'kiosk', costs: [900, 1800], desc: 'Techs earn more while you are away (+1 h cap each)', lvl: 3 },
      { id: 'sign', name: 'Neon salon sign', icon: 'sign', cat: 'decor', costs: [300], desc: 'More walk-ins, cuter vibe' },
      { id: 'lounge', name: 'Velvet waiting lounge', icon: 'sofa', cat: 'decor', costs: [400, 900], desc: 'Clients wait 20% longer; more seats' },
      { id: 'plants', name: 'Plant wall', icon: 'decor', cat: 'decor', costs: [350], desc: 'Happier reviews' },
      { id: 'mirror', name: 'Selfie mirror', icon: 'mirror', cat: 'decor', costs: [450], desc: 'Clients post their nails: more walk-ins', lvl: 2 },
      { id: 'chandelier', name: 'Crystal chandelier', icon: 'sparkle', cat: 'decor', costs: [1200], desc: 'Luxury glow: +5% prices, better reviews', lvl: 4 },
    ],
    goals: [
      { id: 'first', text: 'Finish 5 sets', target: 5, val: (S) => S.life.served, reward: 100 },
      { id: 'perfect', text: 'Nail 3 perfect design matches', target: 3, val: (S) => S.x.perfect || 0, reward: 150 },
      { id: 'tech', text: 'Hire your first nail tech', target: 1, val: (S) => S.staff.filter((x) => x.role === 'tech').length, reward: 150 },
      { id: 'coll', text: 'Buy a polish collection', target: 1, val: (S) => (S.x.coll || []).length, reward: 200 },
      { id: 'table2', text: 'Add a second manicure table', target: 2, val: (S) => S.stations.mani, reward: 250 },
      { id: 'pedi', text: 'Do 10 pedicures', target: 10, val: (S) => (S.life.svc.pedicure || 0) + (S.life.svc.spa || 0), reward: 350 },
      { id: 'lvl4', text: 'Reach level 4', target: 4, val: (S) => S.level, reward: 400 },
      { id: 'art', text: 'Create 15 nail art sets', target: 15, val: (S) => S.life.svc.art || 0, reward: 600 },
      { id: 'rep', text: 'Reach a 4.6★ rating', target: 46, val: (S, api) => Math.floor(api.rep() * 10), fmt: (v) => (v / 10).toFixed(1) + ' / 4.6★', reward: 700 },
      { id: 'all', text: 'Own every polish collection', target: 4, val: (S) => (S.x.coll || []).length, reward: 1200 },
    ],
    init(S) { S.x = { coll: [], perfect: 0, matches: 0 }; },
    migrate(S) { S.x = Object.assign({ coll: [], perfect: 0, matches: 0 }, S.x || {}); },
    spawn(S, c, api) {
      const r = api.rnd; const pal = palette(S);
      const col = r() < 0.78 ? pal[Math.floor(r() * pal.length)] : ALLCOL[Math.floor(r() * ALLCOL.length)];
      const fancy = c.svc === 'art' || c.svc === 'acrylic';
      const accs = ACCENTS.map((a) => a[0]);
      c.x2.want = {
        shape: c.svc === 'acrylic' ? api.pick(['coffin', 'stiletto', 'almond', 'square']) : c.svc === 'pedicure' || c.svc === 'spa' ? api.pick(['round', 'square']) : api.pick(['round', 'square', 'almond', fancy ? 'coffin' : 'round']),
        color: col.hex, colorName: col.name,
        pattern: fancy ? api.pick(['french', 'ombre', 'dots', 'stripes', 'stars']) : r() < 0.6 ? 'solid' : api.pick(['french', 'ombre']),
        accent: fancy ? api.pick(accs.slice(1)) : r() < 0.7 ? 'none' : api.pick(['gem', 'glitter']),
      };
    },
    patience: (S) => 70 * (1 + 0.2 * up(S, 'lounge') + 0.2 * Math.min(2, S.staff.filter((x) => x.role === 'greeter').length)),
    rate: (S) => 1 + 0.12 * up(S, 'booking') + 0.06 * up(S, 'sign') + 0.06 * up(S, 'mirror'),
    queueCap: (S) => 7 + 2 * up(S, 'lounge'),
    ambience: (S) => 0.02 * up(S, 'vent') + 0.02 * up(S, 'plants') + 0.015 * up(S, 'lounge') + 0.04 * up(S, 'chandelier') + 0.015 * Math.min(2, S.staff.filter((x) => x.role === 'greeter').length),
    tipMult: (S) => 1.3 * (1 + 0.2 * up(S, 'loyalty')),
    supplyMult: (S) => 1 - 0.25 * up(S, 'kits'),
    idleCapHours: (S) => 2 + up(S, 'tablet'),
    idleRate: (S) => S.staff.filter((x) => x.role === 'tech').length * 1.4 * (1 + 0.25 * up(S, 'tablet')) + 0.2,
    price: (S, sv) => sv.price * (1 + 0.04 * (S.x.coll || []).length + 0.05 * up(S, 'chandelier')),
    speed: (S, sv) => (['gel', 'acrylic'].includes(sv.id) ? 1 - 0.15 * up(S, 'lamps') : 1),
    quality(S, sv, st, c) {
      let q = 0.03 * up(S, 'vent');
      if (c && c.x2.want && st !== 'you' && !palette(S).some((p) => p.hex === c.x2.want.color)) q -= 0.12; // you don't stock their color
      return q;
    },
    manual: () => true,
    minigame(c, sv, api, done) { openStudio(c, sv, api, done); },
    onServed(S, c, stars) { if (c.x2.perfect) S.x.perfect = (S.x.perfect || 0) + 1; },
    outcome: (sv, c, stars, api) => (c.x2.perfect ? 'Perfect match! ' : '') + pickA(OUT[sv.id] || ['All done'], api.rnd),
    reviewText: (stars, sv, c, api) => pickA(REV[stars], api.rnd),
    walkoutText: () => 'Waited too long for my appointment and left.',
    custSub(c, sv, api) { const w = c.x2.want; return `${w.colorName} · ${SHAPES.find((s) => s[0] === w.shape)[1]} · ${PATTERNS.find((p) => p[0] === w.pattern)[1]}${w.accent !== 'none' ? ' + ' + w.accent : ''} · ${api.money(cfg.price(api.state(), sv))}`; },
    dayCosts: (S) => [{ icon: 'chair', label: 'Salon rent', amount: Math.round(35 + 15 * S.stations.mani + 25 * S.stations.pedi + 25 * S.stations.art) }],
    chips: (S) => [['nailpolish', `${palette(S).length} colors`]],
    tabs: [{
      id: 'polish', label: 'Polish', icon: 'nailpolish',
      render(S, api) {
        let h = `<div class="sec">${I('nailpolish')}Polish collections</div><p class="note">Every line adds colors to your studio, lets techs match more requests, and raises prices 4%.</p>`;
        COLL.forEach((c) => {
          const have = !c.cost || (S.x.coll || []).includes(c.id), lock = S.level < (c.lvl || 1);
          const sw = `<span class="swatches">${c.colors.map(([n, hx]) => `<i style="background:${hx}" title="${esc(n)}"></i>`).join('')}</span>`;
          h += `<div class="row ${lock ? 'dim' : ''}"><span class="ic">${I(c.accent ? 'sparkle' : 'nailpolish')}</span><span class="tx"><b>${esc(c.name)}</b><small>${lock ? 'Unlocks at level ' + c.lvl : have ? 'In your studio' : c.accent ? 'Adds the Chrome accent' : c.colors.length + ' shades'}</small>${sw}</span>${lock ? I('lock') : have ? I('check') : `<button class="btn" data-act="coll" data-c="${c.id}" ${S.cash < c.cost ? 'disabled' : ''}>${api.money(c.cost)}</button>`}</div>`;
        });
        h += `<div class="sec">${I('palette')}Design record</div><div class="kv"><span>Perfect matches</span><b>${S.x.perfect || 0}</b><span>Studio sets done</span><b>${S.x.matches || 0}</b><span>Colors owned</span><b>${palette(S).length} / ${ALLCOL.length}</b></div>`;
        return h;
      },
    }],
    onAction(a, b, S, api) {
      if (a === 'coll') { const c = COLL.find((x) => x.id === b.dataset.c); if (!c || (S.x.coll || []).includes(c.id)) return; if (S.cash < c.cost) return; api.addCash(-c.cost); S.x.coll.push(c.id); api.toast('nailpolish', `<b>${esc(c.name)}</b> is on your wall`, '−' + api.money(c.cost), 'good'); api.play('level'); api.confetti(0.5); api.save(); }
    },
    drawStation(ctx, c, t, k) {
      const { x, y, w, h } = c.r;
      if (c.type === 'mani' || c.type === 'art') {
        const g = ctx.createLinearGradient(x, y + h * 0.5, x, y + h * 0.68); g.addColorStop(0, '#fff3fb'); g.addColorStop(1, c.type === 'art' ? '#b89cff' : '#ff9bd0');
        k.rr(x + w * 0.1, y + h * 0.52, w * 0.8, h * 0.15, 8); ctx.fillStyle = g; ctx.fill();
        const cols = ['#ff6fb5', '#57d8ff', '#ffcf64', '#a78bfa', '#5cf2b0'];
        for (let i = 0; i < 4; i++) { const bx = x + w * (0.18 + i * 0.07), by = y + h * 0.47; ctx.fillStyle = cols[(i + c.idx) % 5]; k.rr(bx, by, w * 0.045, h * 0.06, 2); ctx.fill(); ctx.fillStyle = '#2a1436'; ctx.fillRect(bx + w * 0.01, by - h * 0.03, w * 0.025, h * 0.03); }
        if (c.type === 'art') k.iconAt('palette', x + w * 0.78, y + h * 0.45, Math.min(w, h) * 0.16, 0.9);
        else { ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.ellipse(x + w * 0.72, y + h * 0.5, w * 0.08, h * 0.03, 0, 0, Math.PI * 2); ctx.fill(); }
      } else if (c.type === 'pedi') {
        let g = ctx.createLinearGradient(x, y + h * 0.2, x, y + h * 0.6); g.addColorStop(0, '#d9c8ff'); g.addColorStop(1, '#6a4ac0');
        k.rr(x + w * 0.28, y + h * 0.16, w * 0.44, h * 0.42, 12); ctx.fillStyle = g; ctx.fill();
        g = ctx.createLinearGradient(x, y + h * 0.62, x, y + h * 0.74); g.addColorStop(0, '#c9f3ff'); g.addColorStop(1, '#2fa8d8');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x + w / 2, y + h * 0.7, w * 0.2, h * 0.06, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1; for (let i = 0; i < 3; i++) { const yy = y + h * 0.64 - ((t * 8 + i * 6) % 18); ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(x + w * (0.42 + i * 0.08), yy, 2, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1; }
      }
    },
    drawBand(ctx, b, t, k) {
      const sofaW = Math.min(120, b.w * 0.3); const sx = b.x + b.w * 0.34;
      const g = ctx.createLinearGradient(0, b.y + b.h * 0.6, 0, b.y + b.h); g.addColorStop(0, 'rgba(184,156,255,.45)'); g.addColorStop(1, 'rgba(106,74,192,.35)');
      k.rr(sx, b.y + b.h * 0.66, sofaW, b.h * 0.2, 8); ctx.fillStyle = g; ctx.fill();
      k.iconAt('decor', b.x + b.w - 26, b.y + b.h * 0.35, 30, 0.85);
    },
    extraHTML: `<section class="overlay hidden" id="ov-art" aria-label="Nail design studio"><div class="card art-card">
      <p class="kicker" id="art-kicker">Design studio</p><h2 id="art-title">Nail set</h2>
      <div class="art-wrap"><div class="art-ref"><small>Their request</small><div id="art-ref"></div><p id="art-ref-text"></p></div><div class="art-main" id="art-hand"></div></div>
      <div class="art-opts" id="art-opts"></div>
      <div class="art-match"><span>Match</span><span class="pbar work"><i id="art-bar"></i></span><b id="art-pct">0%</b></div>
      <button class="big-btn" id="art-done">Finish the set</button><button class="ghost-btn" id="art-quick">Quick polish (standard set, fewer stars)</button>
    </div></section>`,
  };

  // ---------- design studio ----------
  let studio = null;
  function openStudio(c, sv, api, done) {
    const S = api.state();
    const want = c.x2.want;
    const cur = { shape: 'round', color: palette(S)[0].hex, pattern: 'solid', accent: 'none' };
    studio = { c, sv, api, done, cur, want };
    const $ = (id) => document.getElementById(id);
    $('art-title').textContent = `${c.name}: ${sv.name}`;
    $('art-ref').innerHTML = handSVG(want, c.look.skin, 'hand-ref');
    $('art-ref-text').textContent = `${want.colorName} · ${SHAPES.find((s) => s[0] === want.shape)[1]} · ${PATTERNS.find((p) => p[0] === want.pattern)[1]}${want.accent !== 'none' ? ' · ' + ACCENTS.find((a) => a[0] === want.accent)[1] : ''}`;
    const pal = palette(S);
    const chips = (grp, list) => `<div class="art-row" role="group" aria-label="${grp}"><span class="art-lbl">${grp}</span><div class="art-chips">${list}</div></div>`;
    $('art-opts').innerHTML =
      chips('Shape', SHAPES.map(([id, n]) => `<button class="achip" data-k="shape" data-v="${id}">${n}</button>`).join(''))
      + chips('Color', pal.map((p) => `<button class="aswatch" data-k="color" data-v="${p.hex}" style="--c:${p.hex}" aria-label="${esc(p.name)}" title="${esc(p.name)}"></button>`).join(''))
      + chips('Pattern', PATTERNS.filter(([id]) => sv.id !== 'manicure' || ['solid', 'french', 'ombre'].includes(id) || id === want.pattern).map(([id, n]) => `<button class="achip" data-k="pattern" data-v="${id}">${n}</button>`).join(''))
      + chips('Accent', accentsFor(S).map(([id, n]) => `<button class="achip" data-k="accent" data-v="${id}">${n}</button>`).join(''));
    if (!pal.some((p) => p.hex === want.color)) $('art-ref-text').textContent += ' (not in your polish wall: pick the closest!)';
    paint();
    api.show('ov-art');
  }
  function paint() {
    if (!studio) return;
    const $ = (id) => document.getElementById(id);
    $('art-hand').innerHTML = handSVG(studio.cur, studio.c.look.skin, 'hand-main');
    document.querySelectorAll('#art-opts [data-k]').forEach((b) => { const on = studio.cur[b.dataset.k] === b.dataset.v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    const sc = score(studio.want, studio.cur); $('art-bar').style.width = Math.round(sc * 100) + '%'; $('art-pct').textContent = Math.round(sc * 100) + '%';
  }
  function finishStudio(quick) {
    if (!studio) return;
    const { c, api, done } = studio; const S = api.state();
    const sc = quick ? 0.55 : score(studio.want, studio.cur);
    if (!quick) { S.x.matches = (S.x.matches || 0) + 1; if (sc >= 0.999) { c.x2.perfect = true; api.toast('sparkle', 'Perfect match! Big tip incoming', '', 'good'); api.confetti(0.6); } }
    c.x2.score = sc;
    const q = Math.min(1, 0.3 + 0.7 * sc + (quick ? 0 : 0.02 * (S.up.vent || 0)));
    studio = null;
    api.hide('ov-art');
    done(q);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#art-opts [data-k]');
    if (b && studio) { studio.cur[b.dataset.k] = b.dataset.v; studio.api.play('click'); paint(); }
    if (e.target.closest && e.target.closest('#art-done')) finishStudio(false);
    if (e.target.closest && e.target.closest('#art-quick')) finishStudio(true);
  });
  window.NailArt = { handSVG, score, get: () => studio && { want: studio.want, cur: studio.cur }, set: (d) => { if (studio) { Object.assign(studio.cur, d); paint(); } }, finish: finishStudio };
  window.NailConfig = cfg;
  TycoonKit.start(cfg);
})();
