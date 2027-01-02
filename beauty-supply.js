// Crown & Curl: Beauty Supply Shop Tycoon (a Pass or Cash game). Run a neighborhood beauty supply store: stock shelves
// (hair care, wigs & braiding hair, nail supplies, skincare, accessories; generic products, no real brands), order from
// suppliers, set your own prices, ring up shoppers, hire cashiers, stockers and beauty advisors, expand the floor and ride
// the seasons. Pretend "shop cash" only. Built on tycoon-kit.js; test hook window.BeautyTycoon (+ window.BeautyShop).
(() => {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (k) => TIcons.svg(k);
  const CATS = [
    { id: 'hair', name: 'Hair care', icon: 'haircare', color: ['#b8ffe0', '#1a6a5a'] },
    { id: 'nailsup', name: 'Nail supplies', icon: 'nailkit', color: ['#ff9bd0', '#8a2a6a'] },
    { id: 'acc', name: 'Accessories', icon: 'accessory', color: ['#fff1a8', '#8a6a1a'] },
    { id: 'wigs', name: 'Wigs & braiding hair', icon: 'braid', color: ['#d9c8ff', '#4a2a9a'], unlock: 'wigwall' },
    { id: 'skin', name: 'Skincare', icon: 'skincare', color: ['#ffd1ea', '#9a3a6a'], unlock: 'skinbar' },
  ];
  const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));
  const PRODUCTS = [
    { id: 'curl-cream', cat: 'hair', name: 'Coconut curl cream', cost: 6, base: 12, w: 3 },
    { id: 'shampoo', cat: 'hair', name: 'Moisture shampoo', cost: 4, base: 9, w: 3 },
    { id: 'edge-gel', cat: 'hair', name: 'Edge control gel', cost: 3, base: 7, w: 2.5 },
    { id: 'leave-in', cat: 'hair', name: 'Leave-in conditioner', cost: 5, base: 11, w: 2 },
    { id: 'press-on', cat: 'nailsup', name: 'Press-on nail set', cost: 4, base: 10, w: 3 },
    { id: 'polish-duo', cat: 'nailsup', name: 'Nail polish duo', cost: 3, base: 7, w: 2.5 },
    { id: 'cuticle', cat: 'nailsup', name: 'Cuticle oil pen', cost: 2, base: 5, w: 2 },
    { id: 'file-kit', cat: 'nailsup', name: 'Nail file kit', cost: 2, base: 5, w: 1.5 },
    { id: 'bonnet', cat: 'acc', name: 'Satin bonnet', cost: 3, base: 9, w: 3 },
    { id: 'claw-clips', cat: 'acc', name: 'Claw clip set', cost: 2, base: 6, w: 2.5 },
    { id: 'hoops', cat: 'acc', name: 'Gold-tone hoops', cost: 4, base: 12, w: 2 },
    { id: 'scrunchies', cat: 'acc', name: 'Silk scrunchies', cost: 2, base: 6, w: 2 },
    { id: 'braid-pack', cat: 'wigs', name: 'Braiding hair pack', cost: 3, base: 8, w: 3.5 },
    { id: 'crochet', cat: 'wigs', name: 'Crochet curls', cost: 7, base: 16, w: 2 },
    { id: 'lace-wig', cat: 'wigs', name: 'Lace front wig', cost: 30, base: 68, w: 1.2 },
    { id: 'wig-cap', cat: 'wigs', name: 'Stretch wig caps', cost: 1.5, base: 4, w: 2 },
    { id: 'body-butter', cat: 'skin', name: 'Shea body butter', cost: 5, base: 12, w: 2.5 },
    { id: 'face-wash', cat: 'skin', name: 'Gentle face wash', cost: 4, base: 10, w: 2.5 },
    { id: 'glow-serum', cat: 'skin', name: 'Glow serum', cost: 9, base: 22, w: 1.5 },
    { id: 'lip-balm', cat: 'skin', name: 'Lip balm trio', cost: 2, base: 6, w: 2.5 },
  ];
  const PR = Object.fromEntries(PRODUCTS.map((p) => [p.id, p]));
  const SEASONS = [
    { name: 'Winter Care', icon: 'snow', boost: { skin: 1.9, hair: 1.3 } },
    { name: 'Prom Season', icon: 'flower', boost: { nailsup: 1.8, acc: 1.6 } },
    { name: 'Summer Braids', icon: 'sun', boost: { wigs: 2.1, acc: 1.3 } },
    { name: 'Back to School', icon: 'backpack', boost: { hair: 1.7, acc: 1.3, nailsup: 1.2 } },
  ];
  const CASE = 12;
  const season = (S) => SEASONS[Math.floor((S.day - 1) / 5) % 4];
  const daysLeft = (S) => 5 - ((S.day - 1) % 5);
  const up = (S, id) => S.up[id] || 0;
  const cap = (S) => 8 + 4 * up(S, 'shelves');
  const openCats = (S) => CATS.filter((c) => !c.unlock || up(S, c.unlock));
  const inv = (S, pid) => (S.x.inv[pid] = S.x.inv[pid] || { shelf: 0, back: 0, price: PR[pid].base });
  const caseCost = (S, pid, express) => Math.round(PR[pid].cost * CASE * (1 - 0.1 * up(S, 'bulk')) * (express ? 1.3 : 1));
  const money = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
  function stockCat(S, cat) { const ps = PRODUCTS.filter((p) => p.cat === cat); return { shelf: ps.reduce((a, p) => a + inv(S, p.id).shelf, 0), cap: ps.length * cap(S) }; }
  function seedCat(S, cat) { PRODUCTS.filter((p) => p.cat === cat).forEach((p) => { const v = inv(S, p.id); v.shelf = Math.max(v.shelf, 6); v.back = Math.max(v.back, 6); }); }
  const REV = {
    5: ['Found everything I needed. Great prices!', 'Cleanest beauty supply in town. Staff knew their stuff.', 'Fully stocked and fast checkout. Love it.', 'My go-to store now.'],
    4: ['Good selection, short line.', 'Nice shop, friendly cashier.', 'Pretty good, will be back.'],
    3: ['Okay. A little pricey.', 'Had most of what I needed.'],
    2: ['Shelves were half empty.', 'Too pricey for what it is.'],
    1: ['Waited forever at the register and left.', 'Nothing in stock.'],
  };
  const pickA = (a, r) => a[Math.floor(r() * a.length)];

  const cfg = {
    id: 'beauty', name: 'Crown & Curl', apiName: 'BeautyTycoon', saveKey: 'crowncurl_v1', creditsUrl: '/beauty-supply/credits',
    logo: 'CROWN &amp; CURL<small>Beauty Supply Tycoon</small>', tagline: 'Stock the shelves, set the prices, crown the neighborhood.',
    newLabel: 'Open my shop', accent: '#ff6fb5', accent2: '#57d8ff', heroIcons: ['shelf', 'wig', 'haircare', 'nailkit', 'skincare', 'accessory', 'braid', 'tag'],
    floorTop: '#2c1a46', floorBottom: '#170d2a', bandLabel: 'CHECKOUT LINE', floorLabel: 'Shop floor. Tap a shopper in the checkout line to ring them up.',
    labels: { customer: 'shopper', customers: 'shoppers', services: 'Shoppers', serve: 'Ring up', staff: 'Staff', shop: 'Build', floor: 'Store', cash: 'shop cash', open: 'Open the store', closed: 'Store closed', you: 'You' },
    servicesIcon: 'queue', servicesTitle: 'Shopper types', emptyText: 'Shoppers are browsing.', expandLabel: 'Registers',
    upgradeCats: [['floor', 'Floor space', 'expand'], ['upgrade', 'Upgrades', 'up'], ['decor', 'Decor', 'decor']],
    startCash: 700, dayStart: 540, dayEnd: 1200, msPerMin: 220, baseRate: 0.085, youSpeed: 0.8,
    closeNote: 'Orders placed now arrive in the morning.',
    how: [
      ['shelf', 'Shoppers walk in, browse a shelf and grab what they came for. Then they line up at the <em>checkout</em>. Tap one (or <em>Ring up</em>) to check them out.'],
      ['box', 'Empty shelf = lost sale (and a grumpy review). In <em>Stock</em>, restock shelves from the back room and order cases from suppliers: standard arrives next morning, express in 90 minutes.'],
      ['tag', 'Set your own <em>prices</em>. Cheaper sells more and earns better reviews; too pricey and shoppers put it back.'],
      ['cashier', 'Hire <em>cashiers</em> for the registers, <em>stockers</em> to refill shelves for you, and later <em>beauty advisors</em> for bigger baskets.'],
      ['expand', 'Expand the floor: a wig &amp; braiding wall, a skincare bar, more registers, bigger shelves.'],
      ['snow', 'Seasons change every 5 days (Winter Care, Prom, Summer Braids, Back to School) and shift what sells.'],
    ],
    stations: [{ id: 'register', name: 'Checkout counter', icon: 'register', color: ['#a8f0ff', '#1a4a7a'], start: 1, max: 4, cost: (n) => 500 * Math.pow(n, 1.5), desc: 'Ring up more shoppers at once' }],
    services: [
      { id: 'quick', name: 'Quick grab', icon: 'tag', station: 'register', mins: 3, price: 0, w: 3, xp: 6, desc: 'One item, in and out' },
      { id: 'basket', name: 'Basket shopper', icon: 'haircare', station: 'register', mins: 5, price: 0, w: 2.2, xp: 10, desc: 'Two or three items' },
      { id: 'pro', name: 'Salon pro (bulk)', icon: 'box', station: 'register', mins: 8, price: 0, w: 1, xp: 18, lvl: 3, buy: 800, desc: 'Open pro accounts: stylists buy in bulk' },
    ],
    roles: [
      { id: 'cashier', name: 'Cashier', plural: 'cashiers', icon: 'cashier', works: ['register'], wage: 40, desc: 'Runs a register', shirt: ['#a8f0ff', '#2fa8d8'] },
      { id: 'stocker', name: 'Stocker', plural: 'stockers', icon: 'stocker', works: [], wage: 34, desc: 'Refills shelves from the back room', passive: 'restocking', shirt: ['#b8ffe0', '#2fbf86'] },
      { id: 'advisor', name: 'Beauty advisor', plural: 'beauty advisors', icon: 'advisor', works: [], wage: 55, lvl: 3, desc: 'Helps shoppers: bigger baskets, better reviews', passive: 'helping shoppers', shirt: ['#d9c8ff', '#7c5ce0'] },
    ],
    playerStations: ['register'],
    upgrades: [
      { id: 'wigwall', name: 'Wig & braiding wall', icon: 'wig', cat: 'floor', costs: [900], lvl: 2, desc: 'New aisle: braiding hair, crochet curls, lace wigs', onBuy: (S, api) => { seedCat(S, 'wigs'); api.relayout(); } },
      { id: 'skinbar', name: 'Skincare bar', icon: 'skincare', cat: 'floor', costs: [1400], lvl: 3, desc: 'New aisle: body butter, face wash, serums', onBuy: (S, api) => { seedCat(S, 'skin'); api.relayout(); } },
      { id: 'shelves', name: 'Taller shelves', icon: 'shelf', cat: 'floor', costs: [400, 900, 1800], desc: (l) => `Shelf space ${8 + 4 * l} → ${12 + 4 * l} per product` },
      { id: 'bulk', name: 'Bulk supplier deals', icon: 'box', costs: [500, 1200], desc: 'Cases cost 10% less per level' },
      { id: 'scanner', name: 'Fast scanners', icon: 'register', costs: [450, 1000], desc: 'Checkout 15% faster per level' },
      { id: 'autoorder', name: 'Supplier auto-reorder', icon: 'truck', costs: [800], lvl: 3, desc: 'At closing, low items reorder a case automatically' },
      { id: 'loyalty', name: 'Loyalty cards', icon: 'heart', costs: [600], lvl: 2, desc: 'More repeat shoppers (+10%)' },
      { id: 'backroom', name: 'Back-room cameras', icon: 'chart', costs: [700, 1500], lvl: 2, desc: 'Staff sell more while you are away (+1 h cap each)' },
      { id: 'lights', name: 'Bright display lighting', icon: 'bolt', cat: 'decor', costs: [300, 700], desc: 'Products pop: better reviews' },
      { id: 'mirror', name: 'Try-on mirror station', icon: 'mirror', cat: 'decor', costs: [450], desc: 'Shoppers grab an extra accessory sometimes' },
      { id: 'sign', name: 'Neon crown sign', icon: 'sign', cat: 'decor', costs: [350], desc: 'More walk-ins (+8%)' },
      { id: 'music', name: 'Good music', icon: 'sparkle', cat: 'decor', costs: [150], desc: 'Shoppers wait a bit longer' },
    ],
    goals: [
      { id: 'first', text: 'Ring up 5 shoppers', target: 5, val: (S) => S.life.served, reward: 100 },
      { id: 'price', text: 'Set your own price on a product', target: 1, val: (S) => S.x.priced || 0, reward: 100 },
      { id: 'order', text: 'Receive a supplier delivery', target: 1, val: (S) => S.x.deliveries || 0, reward: 150 },
      { id: 'cashier', text: 'Hire a cashier', target: 1, val: (S) => S.staff.filter((x) => x.role === 'cashier').length, reward: 150 },
      { id: 'units', text: 'Sell 150 items', target: 150, val: (S) => S.x.units || 0, reward: 300 },
      { id: 'wigs', text: 'Open the wig & braiding wall', target: 1, val: (S) => up(S, 'wigwall'), reward: 300 },
      { id: 'reg2', text: 'Add a second register', target: 2, val: (S) => S.stations.register, reward: 350 },
      { id: 'lvl4', text: 'Reach level 4', target: 4, val: (S) => S.level, reward: 500 },
      { id: 'rep', text: 'Reach a 4.5★ rating', target: 45, val: (S, api) => Math.floor(api.rep() * 10), fmt: (v) => (v / 10).toFixed(1) + ' / 4.5★', reward: 600 },
      { id: 'sales', text: 'Make $15,000 in sales', target: 15000, val: (S) => S.life.revenue, fmt: (v, t) => `$${Math.floor(v).toLocaleString()} / $${t.toLocaleString()}`, reward: 1500 },
    ],
    init(S) {
      S.x = { inv: {}, orders: [], units: 0, priced: 0, deliveries: 0, sold: {}, oos: 0, restockAcc: 0 };
      ['hair', 'nailsup', 'acc'].forEach((c) => seedCat(S, c));
    },
    migrate(S) { S.x = Object.assign({ inv: {}, orders: [], units: 0, priced: 0, deliveries: 0, sold: {}, oos: 0, restockAcc: 0 }, S.x || {}); },
    spawn(S, c, api) {
      const cats = openCats(S); const sea = season(S);
      const cat = api.rnd() < 0.15 && c.svc !== 'pro' ? api.pick(cats) : pickW(cats, (x) => (sea.boost[x.id] || 1) * (c.svc === 'pro' && ['hair', 'wigs'].includes(x.id) ? 3 : 1), api.rnd);
      const n = c.svc === 'quick' ? 1 : c.svc === 'basket' ? api.rint(2, 3) : api.rint(3, 4);
      const ps = PRODUCTS.filter((p) => p.cat === cat.id);
      const want = [];
      for (let i = 0; i < n; i++) { const p = api.rnd() < 0.75 ? pickW(ps, (x) => x.w, api.rnd) : pickW(PRODUCTS.filter((x) => cats.includes(CAT[x.cat])), (x) => x.w, api.rnd); want.push({ pid: p.id, qty: c.svc === 'pro' ? api.rint(2, 3) : 1 }); }
      c.x2.want = want; c.x2.deco = cat.id; c.bdur = 3 + n * 1.5;
    },
    browse: () => true,
    arrive(S, c, api) {
      const basket = []; let missed = 0, pricey = 0, oosName = '', priceyName = '';
      const advisors = Math.min(2, S.staff.filter((x) => x.role === 'advisor').length);
      c.x2.want.forEach((w) => {
        const v = inv(S, w.pid); const ratio = v.price / PR[w.pid].base;
        if (v.shelf <= 0) { missed++; oosName = PR[w.pid].name; return; }
        const ok = ratio <= 1 ? 1 : ratio <= 1.2 ? 0.88 : ratio <= 1.45 ? 0.55 : ratio <= 1.8 ? 0.22 : 0.04;
        if (api.rnd() > Math.min(1, ok + 0.06 * advisors)) { pricey++; priceyName = PR[w.pid].name; return; }
        const q = Math.min(w.qty, v.shelf); v.shelf -= q; basket.push({ pid: w.pid, qty: q, price: v.price });
      });
      // impulse buys: try-on mirror / advisors
      const impulse = 0.12 * up(S, 'mirror') + 0.1 * advisors;
      if (basket.length && api.rnd() < impulse) { const opts = PRODUCTS.filter((p) => p.cat === 'acc' && inv(S, p.id).shelf > 0 && inv(S, p.id).price <= p.base * 1.2); if (opts.length) { const p = api.pick(opts); inv(S, p.id).shelf--; basket.push({ pid: p.id, qty: 1, price: inv(S, p.id).price, impulse: true }); } }
      if (missed) { S.x.oos = (S.x.oos || 0) + missed; S.today.extra.oos = (S.today.extra.oos || 0) + missed; }
      if (!basket.length) {
        api.toast(missed ? 'box' : 'tag', `<b>${esc(c.name)}</b> left empty-handed: ${missed ? esc(oosName) + ' is out of stock' : esc(priceyName) + ' is too pricey'}`, '', 'bad'); api.play('bad');
        return { leave: true, stars: missed ? 2 : api.rint(2, 3), text: missed ? `Came for ${oosName.toLowerCase()} and the shelf was empty.` : `${priceyName} costs way too much here.` };
      }
      c.x2.basket = basket; c.x2.missed = missed + pricey * 0.5;
      c.x2.total = basket.reduce((a, b) => a + b.qty * b.price, 0);
      c.x2.cheap = basket.every((b) => b.price <= PR[b.pid].base * 0.95);
      c.x2.durMult = 0.7 + 0.15 * basket.reduce((a, b) => a + b.qty, 0);
      return null;
    },
    price: (S, sv, c) => (c && c.x2.total != null ? c.x2.total : sv.id === 'quick' ? 9 : sv.id === 'basket' ? 24 : 60),
    patience: (S) => 55 * (1 + 0.1 * up(S, 'music')),
    rate: (S) => (1 + 0.08 * up(S, 'sign') + 0.1 * up(S, 'loyalty')) * (0.8 + 0.08 * openCats(S).length),
    queueCap: () => 10,
    ambience: (S) => 0.02 * up(S, 'lights') + 0.02 * up(S, 'mirror') + 0.015 * up(S, 'music') + 0.02 * Math.min(2, S.staff.filter((x) => x.role === 'advisor').length),
    speed: (S) => 1 - 0.15 * up(S, 'scanner'),
    quality: (S, sv, st, c) => (c ? -0.12 * (c.x2.missed || 0) + (c.x2.cheap ? 0.06 : 0) : 0),
    idleCapHours: (S) => 2 + up(S, 'backroom'),
    idleRate: (S) => S.staff.filter((x) => x.role === 'cashier').length * 1.3 * (1 + 0.25 * up(S, 'backroom')) + 0.2,
    onServed(S, c) { (c.x2.basket || []).forEach((b) => { S.x.units = (S.x.units || 0) + b.qty; S.x.sold[b.pid] = (S.x.sold[b.pid] || 0) + b.qty; S.today.extra.units = (S.today.extra.units || 0) + b.qty; const cost = PR[b.pid].cost * b.qty; S.today.extra.cogs = (S.today.extra.cogs || 0) + cost; }); },
    outcome: (sv, c) => { const b = c.x2.basket || []; const n = b.reduce((a, x) => a + x.qty, 0); return n === 1 ? PR[b[0].pid].name : `${n} items${b.some((x) => x.impulse) ? ' (+ an impulse buy)' : ''}`; },
    reviewText: (stars, sv, c, api) => pickA(REV[stars], api.rnd),
    walkoutText: () => 'The checkout line was way too long. Put my stuff back.',
    onLost(S, c) { (c.x2.basket || []).forEach((b) => { inv(S, b.pid).shelf += b.qty; }); c.x2.basket = []; },
    custTitle: (c, sv) => sv.name,
    custSub(c, sv, api) { const b = c.x2.basket || []; const n = b.reduce((a, x) => a + x.qty, 0); return `${n} item${n === 1 ? '' : 's'}: ${b.slice(0, 2).map((x) => PR[x.pid].name).join(', ')}${b.length > 2 ? '…' : ''} · ${api.money(c.x2.total || 0)}`; },
    bubbleIcon: (c) => c.phase === 'browse' ? CAT[c.x2.deco].icon : 'register',
    onTick(S, dm, api) {
      // express deliveries
      const now = S.t; let got = 0;
      S.x.orders = S.x.orders.filter((o) => { if (o.express && o.day === S.day && now >= o.at) { inv(S, o.pid).back += o.qty; got++; return false; } return true; });
      if (got) { S.x.deliveries = (S.x.deliveries || 0) + got; api.toast('truck', `Express delivery: ${got} case${got > 1 ? 's' : ''} in the back room`, '', 'info'); api.dirty(); }
      // stockers refill the emptiest shelves
      const stockers = S.staff.filter((x) => x.role === 'stocker');
      if (stockers.length) {
        S.x.restockAcc = (S.x.restockAcc || 0) + dm * stockers.reduce((a, s) => a + 0.12 + 0.05 * s.skill, 0);
        let moved = 0;
        while (S.x.restockAcc >= 1) {
          S.x.restockAcc -= 1;
          const list = PRODUCTS.filter((p) => openCats(S).includes(CAT[p.cat]) && inv(S, p.id).back > 0 && inv(S, p.id).shelf < cap(S)).sort((a, b) => inv(S, a.id).shelf - inv(S, b.id).shelf);
          if (!list.length) { S.x.restockAcc = 0; break; }
          const v = inv(S, list[0].id); v.back--; v.shelf++; moved++;
        }
        if (moved) api.dirty();
      }
    },
    onDayStart(S, api) {
      const arriving = S.x.orders.filter((o) => !o.express || o.day < S.day);
      arriving.forEach((o) => { inv(S, o.pid).back += o.qty; });
      S.x.orders = S.x.orders.filter((o) => !arriving.includes(o));
      if (arriving.length) { S.x.deliveries = (S.x.deliveries || 0) + arriving.length; api.toast('truck', `Sunrise Wholesale delivered ${arriving.length} case${arriving.length > 1 ? 's' : ''}`, '', 'info'); }
      if (daysLeft(S) === 5) api.toast(season(S).icon, `New season: <b>${season(S).name}</b>`, '', 'info');
      S.x.sold = {};
    },
    onClose(S, waiting, api) {
      // shoppers still in line put their items back
      waiting.forEach((c) => (c.x2.basket || []).forEach((b) => { inv(S, b.pid).shelf += b.qty; }));
      if (up(S, 'autoorder')) {
        let n = 0;
        PRODUCTS.filter((p) => openCats(S).includes(CAT[p.cat])).forEach((p) => { const v = inv(S, p.id); const pending = S.x.orders.some((o) => o.pid === p.id); if (v.back + v.shelf < 6 && !pending && S.cash >= caseCost(S, p.id)) { S.cash -= caseCost(S, p.id); S.today.extra.spend = (S.today.extra.spend || 0) + caseCost(S, p.id); S.x.orders.push({ pid: p.id, qty: CASE, day: S.day + 1 }); n++; } });
        S.today.extra.auto = n;
      }
    },
    dayCosts: (S) => [{ icon: 'shelf', label: 'Rent & lights', amount: Math.round(45 + 20 * S.stations.register + 18 * openCats(S).length) }],
    reportExtra(S, T) {
      const top = Object.entries(S.x.sold).sort((a, b) => b[1] - a[1])[0];
      const out = [['tag', 'Items sold', String(T.extra.units || 0), ''], ['box', 'Out-of-stock misses', String(T.extra.oos || 0), T.extra.oos ? 'down' : '']];
      if (top) out.push(['star', 'Top seller', `${PR[top[0]].name} ×${top[1]}`, '']);
      if (T.extra.spend) out.push(['truck', `Supplier orders${T.extra.auto ? ` (${T.extra.auto} auto)` : ''}`, '−' + money(T.extra.spend), 'down']);
      const pend = S.x.orders.length; if (pend) out.push(['truck', 'Arriving tomorrow', `${pend} case${pend > 1 ? 's' : ''}`, '']);
      return out;
    },
    chips: (S) => [[season(S).icon, `${season(S).name} · ${daysLeft(S)}d`]],
    decoCells: (S) => openCats(S).map((c) => ({ id: c.id, name: c.name, icon: c.icon, color: c.color })),
    tabs: [{
      id: 'stock', label: 'Stock', icon: 'box',
      render(S, api) {
        const sea = season(S);
        let h = `<div class="row hot"><span class="ic">${I(sea.icon)}</span><span class="tx"><b>${sea.name}</b><small>${Object.entries(sea.boost).map(([k, v]) => `${CAT[k].name} ×${v}`).join(' · ')} · ${daysLeft(S)} day${daysLeft(S) > 1 ? 's' : ''} left</small></span></div>`;
        h += `<div style="display:flex;gap:6px;margin:8px 0"><button class="btn alt" data-act="restock-all" style="flex:1">${I('shelf')}Restock all shelves</button></div>`;
        openCats(S).forEach((c) => {
          h += `<div class="sec">${I(c.icon)}${esc(c.name)}${sea.boost[c.id] ? ' · hot' : ''}</div>`;
          PRODUCTS.filter((p) => p.cat === c.id).forEach((p) => {
            const v = inv(S, p.id); const f = v.shelf / cap(S); const pend = S.x.orders.filter((o) => o.pid === p.id).reduce((a, o) => a + o.qty, 0);
            const ratio = v.price / p.base; const tag = ratio < 0.95 ? '<small class="ok">bargain</small>' : ratio > 1.25 ? '<small class="bad">pricey</small>' : ratio > 1.05 ? '<small class="warn">above usual</small>' : '';
            h += `<div class="prow ${v.shelf === 0 ? 'out' : ''}" data-p="${p.id}"><div class="p-top"><span class="ic">${I(c.icon)}</span><span class="tx"><b>${esc(p.name)}</b><small class="${v.shelf === 0 ? 'bad' : v.shelf < 3 ? 'warn' : ''}">Shelf ${v.shelf}/${cap(S)} · Back ${v.back}${pend ? ` · +${pend} coming` : ''} · cost ${money(p.cost)}</small><span class="pbar ${f < 0.3 ? 'low' : ''}"><i style="width:${Math.round(f * 100)}%"></i></span></span></div>`
              + `<div class="p-act"><span class="price"><button class="btn sm alt" data-act="price-dn" data-p="${p.id}" aria-label="Lower price of ${esc(p.name)}">−</button><b>${money(v.price)}</b><button class="btn sm alt" data-act="price-up" data-p="${p.id}" aria-label="Raise price of ${esc(p.name)}">+</button>${tag}</span>`
              + `<span class="p-btns"><button class="btn sm ghost" data-act="restock" data-p="${p.id}" ${v.back && v.shelf < cap(S) ? '' : 'disabled'}>Restock</button><button class="btn sm" data-act="order" data-p="${p.id}" ${S.cash >= caseCost(S, p.id) ? '' : 'disabled'} title="Standard: arrives next morning">Order ${CASE} · ${money(caseCost(S, p.id))}</button><button class="btn sm alt" data-act="express" data-p="${p.id}" ${S.cash >= caseCost(S, p.id, true) && S.open ? '' : 'disabled'} title="Express: arrives in 90 minutes, +30%">${I('bolt')}</button></span></div></div>`;
          });
        });
        const locked = CATS.filter((c) => c.unlock && !up(S, c.unlock));
        locked.forEach((c) => { const u = cfg.upgrades.find((x) => x.id === c.unlock); h += `<div class="row dim" style="margin-top:8px"><span class="ic">${I(c.icon)}</span><span class="tx"><b>${esc(c.name)}</b><small>Build the ${esc(u.name)} in Build${S.level < u.lvl ? ` (level ${u.lvl})` : ''}</small></span>${I('lock')}</div>`; });
        return h;
      },
    }],
    onAction(a, b, S, api) {
      const pid = b.dataset.p;
      if (a === 'price-up' || a === 'price-dn') { const v = inv(S, pid); const step = PR[pid].base >= 30 ? 2 : 1; v.price = Math.max(1, Math.min(PR[pid].base * 3, v.price + (a === 'price-up' ? step : -step))); S.x.priced = (S.x.priced || 0) + 1; api.play('click'); api.save(); }
      if (a === 'restock') { restock(S, pid); api.play('click'); api.save(); }
      if (a === 'restock-all') { let n = 0; PRODUCTS.forEach((p) => { if (openCats(S).includes(CAT[p.cat])) n += restock(S, p.id); }); api.toast('shelf', n ? `Moved ${n} items onto the shelves` : 'Nothing to restock (order more stock)', '', n ? 'good' : 'info'); api.play('click'); api.save(); }
      if (a === 'order' || a === 'express') {
        const ex = a === 'express'; const cost = caseCost(S, pid, ex); if (S.cash < cost) return;
        api.addCash(-cost); S.today.extra.spend = (S.today.extra.spend || 0) + cost;
        S.x.orders.push(ex ? { pid, qty: CASE, express: true, day: S.day, at: S.t + 90 } : { pid, qty: CASE, day: S.day + 1 });
        api.toast(ex ? 'bolt' : 'truck', `${ex ? 'Express' : 'Standard'} order: ${CASE} × ${esc(PR[pid].name)} ${ex ? 'arrives in 90 min' : 'arrives tomorrow morning'}`, '−' + money(cost), 'info'); api.play('cash'); api.save();
      }
    },
    drawDeco(ctx, c, t, k) {
      const { x, y, w, h } = c.r; const S = k.S;
      let g = ctx.createLinearGradient(x, y, x, y + h); g.addColorStop(0, k.hexA(c.color[0], 0.3)); g.addColorStop(1, k.hexA(c.color[1], 0.25));
      k.rr(x, y, w, h, Math.min(14, w * 0.1)); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1; ctx.stroke();
      const st = stockCat(S, c.id); const fill = st.cap ? st.shelf / st.cap : 0;
      const rows = 3, sx = x + w * 0.08, sw = w * 0.84, top = y + h * 0.2, rowH = (h * 0.62) / rows;
      const cols = ['#ff6fb5', '#57d8ff', '#ffcf64', '#a78bfa', '#5cf2b0', '#ff9bd0'];
      const per = Math.max(3, Math.floor(sw / 10)); const total = rows * per; const show = Math.round(total * fill);
      for (let r = 0; r < rows; r++) {
        const yy = top + r * rowH;
        ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(sx, yy + rowH - 3, sw, 3);
        for (let i = 0; i < per; i++) { const idx = r * per + i; if (idx >= show) break; const bw = sw / per * 0.7; const bh = rowH * (0.45 + ((i * 7 + r * 3) % 5) * 0.08); ctx.fillStyle = cols[(i + r * 2 + c.id.length) % 6]; k.rr(sx + i * (sw / per) + 1, yy + rowH - 3 - bh, bw, bh, 2); ctx.fill(); }
      }
      const isz = Math.max(14, Math.min(28, Math.min(w, h) * 0.24));
      k.iconAt(c.icon, x + isz * 0.5 + 4, y + isz * 0.5 + 3, isz, 0.95);
      if (w > 80) { ctx.font = `800 ${Math.max(9, Math.min(12, w * 0.08))}px Inter, system-ui, sans-serif`; ctx.fillStyle = 'rgba(255,244,251,.85)'; ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText(c.name, x + w - 6, y + 5, w - isz - 14); }
      if (fill < 0.25) { ctx.font = `900 ${Math.max(9, Math.min(12, w * 0.08))}px Inter, system-ui, sans-serif`; ctx.fillStyle = fill === 0 ? '#ff5a7a' : '#ffcf64'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(fill === 0 ? 'EMPTY' : 'LOW STOCK', x + w / 2, y + h - 4); }
    },
    drawStation(ctx, c, t, k) {
      const { x, y, w, h } = c.r;
      const g = ctx.createLinearGradient(x, y + h * 0.5, x, y + h * 0.7); g.addColorStop(0, '#f3ecff'); g.addColorStop(1, '#8a6ae0');
      k.rr(x + w * 0.08, y + h * 0.52, w * 0.84, h * 0.16, 7); ctx.fillStyle = g; ctx.fill();
      k.iconAt('register', x + w * 0.74, y + h * 0.46, Math.min(w, h) * 0.2, 1);
    },
  };
  function pickW(arr, wf, rnd) { const ws = arr.map(wf); const tot = ws.reduce((a, b) => a + b, 0); let x = rnd() * tot; for (let i = 0; i < arr.length; i++) { x -= ws[i]; if (x <= 0) return arr[i]; } return arr[arr.length - 1]; }
  function restock(S, pid) { const v = inv(S, pid); const n = Math.max(0, Math.min(v.back, cap(S) - v.shelf)); v.back -= n; v.shelf += n; return n; }
  window.BeautyShop = { PRODUCTS, CATS, inv: (pid) => inv(window.BeautyTycoon.state(), pid), season: () => season(window.BeautyTycoon.state()), restock: (pid) => restock(window.BeautyTycoon.state(), pid) };
  window.BeautyConfig = cfg;
  TycoonKit.start(cfg);
})();
