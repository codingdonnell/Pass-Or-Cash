// Tow Tycoon: the city (road grid, districts, places, traffic lights, routing) and the canvas renderer (map, vehicles,
// day/night lighting, weather). No image files: everything is drawn with vector paths. Exposes window.TowCity.
(() => {
  'use strict';
  const N = 13, SP = 150, WORLD = (N - 1) * SP, RW = 28, HW = 40, NB = N - 1;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const inb = (i, j) => i >= 0 && j >= 0 && i < N && j < N;
  const isHwyEdge = (i1, j1, i2, j2) => (i1 === i2 && (i1 === 0 || i1 === N - 1)) || (j1 === j2 && (j1 === 0 || j1 === N - 1));

  const DISTRICTS = {
    downtown: { name: 'Downtown', lvl: 1, speed: 0.82, tint: '#a78bfa' },
    midtown: { name: 'Midtown', lvl: 1, speed: 0.94, tint: '#57d8ff' },
    suburbs: { name: 'Maple Heights', lvl: 2, speed: 1.06, tint: '#5cf2b0' },
    industrial: { name: 'Ironworks', lvl: 3, speed: 1.0, tint: '#ffcf64' },
    interstate: { name: 'Beltway', lvl: 4, speed: 1.5, tint: '#ff6fb5' },
  };
  function blockDistrict(bx, by) {
    if (bx >= 4 && bx <= 7 && by >= 4 && by <= 7) return 'downtown';
    if (bx >= 2 && bx <= 9 && by >= 2 && by <= 9) return 'midtown';
    if (bx >= 6 && by >= 6) return 'industrial';
    return 'suburbs';
  }
  function edgeDistrict(i1, j1, i2, j2) {
    if (isHwyEdge(i1, j1, i2, j2)) return 'interstate';
    if (i1 === i2) return blockDistrict(Math.min(i1, NB - 1), Math.min(j1, j2));
    return blockDistrict(Math.min(i1, i2), Math.min(j1, NB - 1));
  }
  const edgeSpeed = (i1, j1, i2, j2) => DISTRICTS[edgeDistrict(i1, j1, i2, j2)].speed;
  const isSignal = (i, j) => i >= 2 && i <= 10 && j >= 2 && j <= 10 && (i + j) % 2 === 0;
  // Each signal cycles 14s: 7s north-south green (last 1.4s yellow), then 7s east-west. Offsets keep the grid from syncing.
  function light(i, j, vertical, t) {
    const c = (t + ((i * 3 + j * 5) % 4) * 1.75) % 14;
    const ns = c < 7, y = (c % 7) > 5.6;
    return (vertical ? ns : !ns) ? (y ? 'y' : 'g') : 'r';
  }

  // ---------- Places ----------
  const PLACES = {
    yard: { name: 'Your tow yard', short: 'Yard', bx: 5, by: 9, node: [6, 9], icon: '🏗️', kind: 'yard' },
    shopA: { name: 'Gearhead Garage', short: 'Gearhead', bx: 2, by: 3, node: [3, 3], icon: '🔧', kind: 'shop' },
    shopB: { name: 'Eastside Auto Care', short: 'Eastside', bx: 8, by: 4, node: [8, 4], icon: '🔧', kind: 'shop' },
    shopD: { name: 'Maple Collision & Body', short: 'Maple Body', bx: 1, by: 7, node: [2, 7], icon: '🎨', kind: 'shop', body: true },
    shopC: { name: 'Ironworks Truck Center', short: 'Truck Center', bx: 9, by: 10, node: [9, 10], icon: '🛠️', kind: 'shop', heavy: true },
  };
  const blockRect = (bx, by) => ({ x: bx * SP + RW / 2 + 5, y: by * SP + RW / 2 + 5, w: SP - RW - 10, h: SP - RW - 10 });
  for (const p of Object.values(PLACES)) {
    const r = blockRect(p.bx, p.by), cx = r.x + r.w / 2, cy = r.y + r.h / 2, nx = p.node[0] * SP, ny = p.node[1] * SP;
    p.gate = { x: nx + Math.sign(cx - nx) * 26, y: ny + Math.sign(cy - ny) * 26 };
    p.spot = { x: nx + Math.sign(cx - nx) * 44, y: ny + Math.sign(cy - ny) * 44 };
    p.rect = r; p.cx = cx; p.cy = cy;
  }
  const yr = PLACES.yard.rect;
  // Yard: truck stalls along the top (facing down), impound rows below.
  const TRUCK_SLOTS = [0, 1, 2, 3, 4, 5].map((k) => ({ x: yr.x + 10 + k * 18.5, y: yr.y + 30, ang: Math.PI / 2 }));
  const LOT_SLOTS = []; for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) LOT_SLOTS.push({ x: yr.x + 12 + c * 12.6, y: yr.y + 66 + r * 12.5 });

  // ---------- Routing (Dijkstra on the node grid, cost = travel time) ----------
  const nid = (i, j) => j * N + i;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  function neighbors(i, j) { return DIRS.map(([dx, dy]) => [i + dx, j + dy]).filter(([a, b]) => inb(a, b)); }
  function anchorFromXY(x, y) {
    const fx = x / SP, fy = y / SP, ix = Math.round(fx), iy = Math.round(fy);
    const onV = Math.abs(fx - ix) < 0.02, onH = Math.abs(fy - iy) < 0.02;
    if (onV && onH) return { a: [ix, iy], b: [ix, iy], t: 0 };
    if (onV) { const j = clamp(Math.floor(fy), 0, NB - 1); return { a: [ix, j], b: [ix, j + 1], t: fy - j }; }
    const i = clamp(Math.floor(fx), 0, NB - 1); return { a: [i, iy], b: [i + 1, iy], t: fx - i };
  }
  const anchorXY = (A) => ({ x: (A.a[0] + (A.b[0] - A.a[0]) * A.t) * SP, y: (A.a[1] + (A.b[1] - A.a[1]) * A.t) * SP });
  const nodeAnchor = (n) => ({ a: [n[0], n[1]], b: [n[0], n[1]], t: 0 });
  const sameEdge = (A, B) => (A.a + '' === B.a + '' && A.b + '' === B.b + '') || (A.a + '' === B.b + '' && A.b + '' === B.a + '');
  // Returns { pts: [{x,y,n?}], cost } where cost is in px at speed factor 1.
  function route(A, B) {
    const ax = anchorXY(A), bx = anchorXY(B);
    if (sameEdge(A, B) || (A.t === 0 && B.t === 0 && A.a + '' === B.a + '')) {
      const E = A.t !== 0 ? A : B, f = E.t !== 0 ? edgeSpeed(E.a[0], E.a[1], E.b[0], E.b[1]) : 1;
      return { pts: [{ ...ax }, { ...bx }], cost: Math.hypot(bx.x - ax.x, bx.y - ax.y) / (f || 1) };
    }
    const dist = new Float64Array(N * N).fill(Infinity), prev = new Int32Array(N * N).fill(-1), done = new Uint8Array(N * N);
    const elen = (n1, n2) => SP / edgeSpeed(n1[0], n1[1], n2[0], n2[1]);
    const seedNode = (n, c) => { const k = nid(n[0], n[1]); if (c < dist[k]) dist[k] = c; };
    if (A.t === 0) seedNode(A.a, 0); else { const l = elen(A.a, A.b); seedNode(A.a, A.t * l); seedNode(A.b, (1 - A.t) * l); }
    for (;;) {
      let u = -1, best = Infinity;
      for (let k = 0; k < N * N; k++) if (!done[k] && dist[k] < best) { best = dist[k]; u = k; }
      if (u < 0) break;
      done[u] = 1;
      const ui = u % N, uj = (u / N) | 0;
      for (const [vi, vj] of neighbors(ui, uj)) {
        const v = nid(vi, vj), c = dist[u] + elen([ui, uj], [vi, vj]);
        if (c < dist[v]) { dist[v] = c; prev[v] = u; }
      }
    }
    let endNode, endCost;
    if (B.t === 0) { endNode = nid(B.a[0], B.a[1]); endCost = dist[endNode]; } else {
      const l = elen(B.a, B.b), ca = dist[nid(B.a[0], B.a[1])] + B.t * l, cb = dist[nid(B.b[0], B.b[1])] + (1 - B.t) * l;
      if (ca <= cb) { endNode = nid(B.a[0], B.a[1]); endCost = ca; } else { endNode = nid(B.b[0], B.b[1]); endCost = cb; }
    }
    const chain = []; for (let k = endNode; k >= 0; k = prev[k]) chain.unshift(k);
    const pts = [];
    if (A.t !== 0) pts.push({ ...ax });
    for (const k of chain) pts.push({ x: (k % N) * SP, y: ((k / N) | 0) * SP, n: [k % N, (k / N) | 0] });
    if (B.t !== 0) pts.push({ ...bx });
    if (pts.length === 1) pts.push({ ...pts[0] });
    return { pts, cost: endCost };
  }
  const pathLen = (pts) => { let s = 0; for (let k = 1; k < pts.length; k++) s += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y); return s; };

  // ---------- City art (fixed seed so the map is the same for everyone) ----------
  function mkRng(s) { return () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const R = mkRng(20270101);
  const rr = (a, b) => a + R() * (b - a);
  const rp = (arr) => arr[Math.floor(R() * arr.length)];
  const PARKS = new Set(['6,2', '3,6', '8,7', '10,3', '1,10', '4,11']);
  const TOWER = [['#5b4a8f', '#8d78d8'], ['#3f4f86', '#6f8ad8'], ['#5a3f7e', '#b07ad8'], ['#3c5878', '#63a7c9']];
  const MID = [['#4a5878', '#7590b8'], ['#56507a', '#8a80b8'], ['#4d6070', '#7fa0b0'], ['#5e5670', '#9a8fb0']];
  const ROOF = ['#b06a8a', '#7a6ac0', '#c0806a', '#6a8ac0', '#9a7ab8', '#5f9a8a'];
  const CARC = ['#ff6fb5', '#57d8ff', '#ffcf64', '#f4f1ff', '#a78bfa', '#5cf2b0', '#ff8a5c', '#6c7bff', '#e0e6f0', '#2e3448'];
  const BLOCKS = [];
  for (let by = 0; by < NB; by++) for (let bx = 0; bx < NB; bx++) {
    const d = blockDistrict(bx, by), r = blockRect(bx, by), it = [];
    const place = Object.entries(PLACES).find(([, p]) => p.bx === bx && p.by === by);
    const park = PARKS.has(bx + ',' + by);
    if (place) { BLOCKS.push({ bx, by, d, r, it, place: place[0] }); continue; }
    if (park) {
      it.push({ k: 'grass', x: r.x, y: r.y, w: r.w, h: r.h });
      it.push({ k: 'path', x: r.x, y: r.y, w: r.w, h: r.h });
      if (R() < 0.6) it.push({ k: 'pond', x: r.x + r.w * 0.5 + rr(-14, 14), y: r.y + r.h * 0.5 + rr(-14, 14), rx: rr(16, 24), ry: rr(11, 17) });
      for (let k = 0; k < 14; k++) it.push({ k: 'tree', x: r.x + rr(8, r.w - 8), y: r.y + rr(8, r.h - 8), r: rr(5, 9) });
      BLOCKS.push({ bx, by, d, r, it, park: true }); continue;
    }
    if (d === 'downtown') {
      const splits = R() < 0.5 ? [[0, 0, 1, 1]] : R() < 0.5 ? [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]] : [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 1, 0.5]];
      for (const [fx, fy, fw, fh] of splits) {
        const pad = 5, c = rp(TOWER);
        const x = r.x + fx * r.w + pad, y = r.y + fy * r.h + pad, w = fw * r.w - pad * 2, h = fh * r.h - pad * 2;
        it.push({ k: 'bld', x, y, w, h, c: c[0], hi: c[1], sh: rr(16, 30), neon: rp(['#a78bfa', '#57d8ff', '#ff6fb5']), pad: R() < 0.2 ? 'heli' : R() < 0.5 ? 'ac' : 'garden' });
      }
    } else if (d === 'midtown') {
      const lot = R() < 0.35;
      if (lot) it.push({ k: 'lot', x: r.x + 4, y: r.y + r.h * 0.52, w: r.w - 8, h: r.h * 0.44, cars: Array.from({ length: 7 }, () => R() < 0.6 ? rp(CARC) : null) });
      const rows = lot ? [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5]] : [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]];
      for (const [fx, fy, fw, fh] of rows) {
        if (R() < 0.15) { it.push({ k: 'tree', x: r.x + (fx + fw / 2) * r.w, y: r.y + (fy + fh / 2) * r.h, r: 10 }); continue; }
        const c = rp(MID), pad = 4;
        it.push({ k: 'bld', x: r.x + fx * r.w + pad, y: r.y + fy * r.h + pad, w: fw * r.w - pad * 2, h: fh * r.h - pad * 2, c: c[0], hi: c[1], sh: rr(7, 14), neon: rp(['#57d8ff', '#ffcf64', '#ff6fb5']), pad: R() < 0.5 ? 'ac' : '' });
      }
    } else if (d === 'suburbs') {
      it.push({ k: 'lawn', x: r.x, y: r.y, w: r.w, h: r.h });
      for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) {
        const w = r.w / 3, h = r.h / 2, x = r.x + col * w, y = r.y + row * h;
        it.push({ k: 'house', x: x + 7, y: y + (row ? 18 : 8), w: w - 14, h: h - 28, c: rp(ROOF), vert: R() < 0.3 });
        if (R() < 0.25) it.push({ k: 'pool', x: x + w / 2 - 7, y: y + (row ? 4 : h - 14), w: 14, h: 9 });
        it.push({ k: 'tree', x: x + rr(4, w - 4), y: y + (row ? h - 6 : 6), r: rr(4, 7) });
        if (R() < 0.4) it.push({ k: 'car', x: x + w - 9, y: y + (row ? h - 10 : 10), c: rp(CARC), ang: Math.PI / 2 });
      }
    } else { // industrial
      it.push({ k: 'pave', x: r.x, y: r.y, w: r.w, h: r.h });
      if (R() < 0.6) it.push({ k: 'ware', x: r.x + 6, y: r.y + 6, w: r.w - 12, h: r.h * 0.55, sh: 10 });
      else { it.push({ k: 'tank', x: r.x + 30, y: r.y + 32, r: 20 }); it.push({ k: 'tank', x: r.x + 78, y: r.y + 32, r: 16 }); }
      for (let k = 0; k < 6; k++) it.push({ k: 'cont', x: r.x + 8 + (k % 3) * 34, y: r.y + r.h * 0.66 + Math.floor(k / 3) * 14, w: 30, h: 11, c: rp(['#ff6fb5', '#57d8ff', '#ffcf64', '#8a7aff', '#ff8a5c']) });
    }
    BLOCKS.push({ bx, by, d, r, it });
  }
  const blockAt = (bx, by) => BLOCKS[by * NB + bx];

  // ---------- Drawing helpers ----------
  function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16); let r = n >> 16, gg = (n >> 8) & 255, b = n & 255;
    const m = (c) => clamp(Math.round(f < 0 ? c * (1 + f) : c + (255 - c) * f), 0, 255);
    return '#' + ((1 << 24) + (m(r) << 16) + (m(gg) << 8) + m(b)).toString(16).slice(1);
  }
  const CAR_CACHE = new Map(), TR_CACHE = new Map();
  // Top-down car facing +x.
  function drawCar(g, color, L = 19, W = 9.5, opts = {}) {
    g.fillStyle = 'rgba(0,0,0,.35)'; rrect(g, -L / 2 + 1.5, -W / 2 + 2, L, W, 3); g.fill();
    const ck = color + W, cc = CAR_CACHE.get(ck) || (() => { const body = g.createLinearGradient(0, -W / 2, 0, W / 2); body.addColorStop(0, shade(color, 0.25)); body.addColorStop(0.5, color); body.addColorStop(1, shade(color, -0.3)); const o = { body, roof: shade(color, -0.35) }; CAR_CACHE.set(ck, o); return o; })();
    g.fillStyle = cc.body; rrect(g, -L / 2, -W / 2, L, W, 3.2); g.fill();
    g.fillStyle = cc.roof; rrect(g, -L * 0.24, -W / 2 + 1.3, L * 0.46, W - 2.6, 2.2); g.fill();
    g.fillStyle = 'rgba(190,235,255,.85)'; rrect(g, L * 0.2, -W / 2 + 1.6, L * 0.11, W - 3.2, 1.2); g.fill();
    g.fillStyle = 'rgba(160,210,240,.6)'; rrect(g, -L * 0.33, -W / 2 + 1.8, L * 0.08, W - 3.6, 1); g.fill();
    g.fillStyle = '#fff6c8'; g.fillRect(L / 2 - 1.4, -W / 2 + 1, 1.4, 2); g.fillRect(L / 2 - 1.4, W / 2 - 3, 1.4, 2);
    g.fillStyle = opts.brake ? '#ff2a55' : '#c2193f'; g.fillRect(-L / 2, -W / 2 + 1, 1.3, 2); g.fillRect(-L / 2, W / 2 - 3, 1.3, 2);
    if (opts.wreck) { g.strokeStyle = 'rgba(20,10,30,.8)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(L / 2 - 4, -W / 2); g.lineTo(L / 2 - 1, 0); g.lineTo(L / 2 - 5, W / 2); g.stroke(); }
  }
  const TRUCK_DIMS = { wrecker: [36, 15], rollback: [44, 15], medium: [46, 17], rotator: [58, 19] };
  // Top-down tow truck facing +x. load: null | {color, kind:'lift'|'deck'|'semi'|'box'}.
  function drawTruck(g, type, livery, t, opts = {}) {
    const [L, W] = TRUCK_DIMS[type] || TRUCK_DIMS.wrecker;
    const load = opts.load;
    if (load && (type === 'wrecker' || type === 'medium' || type === 'rotator') ) {
      g.save(); g.translate(-L / 2 - (load.kind === 'semi' ? 20 : load.kind === 'box' ? 17 : 9), 0);
      if (load.kind === 'semi') drawSemiCab(g, load.color); else if (load.kind === 'box') drawBoxTruck(g, load.color); else drawCar(g, load.color, 19, 9.5, { wreck: load.wreck });
      g.restore();
    }
    g.fillStyle = 'rgba(0,0,0,.4)'; rrect(g, -L / 2 + 2, -W / 2 + 3, L, W, 3); g.fill();
    const cabL = type === 'rotator' ? 15 : 13;
    // chassis / body
    if (type === 'rollback') {
      let deck = TR_CACHE.get('deck' + W); if (!deck) { deck = g.createLinearGradient(0, -W / 2, 0, W / 2); deck.addColorStop(0, '#9aa6c4'); deck.addColorStop(0.5, '#6f7b98'); deck.addColorStop(1, '#4c5670'); TR_CACHE.set('deck' + W, deck); }
      g.fillStyle = deck; rrect(g, -L / 2, -W / 2, L - cabL - 1, W, 2); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 0.7;
      for (let k = -L / 2 + 4; k < L / 2 - cabL - 4; k += 4) { g.beginPath(); g.moveTo(k, -W / 2 + 1.5); g.lineTo(k, W / 2 - 1.5); g.stroke(); }
      g.fillStyle = '#2a2f40'; g.fillRect(L / 2 - cabL - 3.5, -W / 2, 2.5, W); // headboard
      g.fillStyle = '#ffcf64'; g.fillRect(-L / 2, -W / 2, 1.5, W); // rear chevron strip
    } else {
      g.fillStyle = '#262a3a'; rrect(g, -L / 2, -W / 2 + 1, L - cabL, W - 2, 2); g.fill();
      g.fillStyle = shade(livery, -0.35); g.fillRect(-L / 2 + 5, -W / 2 + 1, L - cabL - 8, 3); g.fillRect(-L / 2 + 5, W / 2 - 4, L - cabL - 8, 3); // toolboxes
      // boom
      const boomAng = type === 'rotator' ? Math.sin(t * 0.6) * 0.25 : 0;
      g.save(); g.translate(-L / 2 + (L - cabL) * 0.62, 0); g.rotate(boomAng);
      const bl = type === 'rotator' ? L * 0.62 : L * 0.5;
      let bg = TR_CACHE.get('boom'); if (!bg) { bg = g.createLinearGradient(0, -2, 0, 2); bg.addColorStop(0, '#e6ebf5'); bg.addColorStop(1, '#8e98b0'); TR_CACHE.set('boom', bg); }
      g.fillStyle = bg; rrect(g, -bl, -2.2, bl, 4.4, 1.5); g.fill();
      if (type !== 'wrecker') { g.fillStyle = '#ffcf64'; g.fillRect(-bl, -2.2, 3, 4.4); }
      g.restore();
      if (type === 'rotator') { g.fillStyle = '#ffcf64'; for (const s of [-1, 1]) { g.fillRect(-L / 2 + 8, s * (W / 2 + 1) - 1.5, 4, 3); g.fillRect(L / 2 - cabL - 10, s * (W / 2 + 1) - 1.5, 4, 3); } }
      // wheel-lift crossbar
      g.fillStyle = '#3a3f52'; g.fillRect(-L / 2 - 3, -W / 2 + 2, 2.5, W - 4);
    }
    // cab
    const tk = livery + W; let cab = TR_CACHE.get(tk); if (!cab) { cab = g.createLinearGradient(0, -W / 2, 0, W / 2); cab.addColorStop(0, shade(livery, 0.3)); cab.addColorStop(0.5, livery); cab.addColorStop(1, shade(livery, -0.35)); TR_CACHE.set(tk, cab); }
    g.fillStyle = cab; rrect(g, L / 2 - cabL, -W / 2, cabL, W, [2, 4.5, 4.5, 2]); g.fill();
    g.fillStyle = 'rgba(190,235,255,.9)'; rrect(g, L / 2 - 4.2, -W / 2 + 1.8, 2.4, W - 3.6, 1); g.fill();
    g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(L / 2 - cabL + 1.5, -W / 2 + 1.5, cabL - 7, 1.6);
    g.fillStyle = '#fff6c8'; g.fillRect(L / 2 - 1, -W / 2 + 1, 1, 2.5); g.fillRect(L / 2 - 1, W / 2 - 3.5, 1, 2.5);
    // amber light bar
    const on = opts.beacon && (Math.floor(t * 6) % 2 === 0);
    g.fillStyle = '#1b1d28'; g.fillRect(L / 2 - cabL + 2.5, -W / 2 + 1, 2.6, W - 2);
    g.fillStyle = opts.beacon ? (on ? '#ffb020' : '#7a4a10') : '#5a4a2a'; g.fillRect(L / 2 - cabL + 3, -W / 2 + 1.5, 1.6, W / 2 - 2);
    g.fillStyle = opts.beacon ? (!on ? '#ffb020' : '#7a4a10') : '#5a4a2a'; g.fillRect(L / 2 - cabL + 3, 0.5, 1.6, W / 2 - 2);
    if (load && type === 'rollback') { g.save(); g.translate(-3, 0); drawCar(g, load.color, 20, 9.8, { wreck: load.wreck }); g.restore(); }
  }
  function drawSemiCab(g, color) {
    g.fillStyle = 'rgba(0,0,0,.35)'; rrect(g, -12, -8, 26, 17, 3); g.fill();
    g.fillStyle = '#30364a'; g.fillRect(-14, -7, 14, 14);
    g.fillStyle = color; rrect(g, -1, -8, 14, 16, [2, 4, 4, 2]); g.fill();
    g.fillStyle = 'rgba(190,235,255,.85)'; g.fillRect(9, -6, 2.4, 12);
  }
  function drawBoxTruck(g, color) {
    g.fillStyle = 'rgba(0,0,0,.35)'; rrect(g, -14, -7, 30, 15, 3); g.fill();
    g.fillStyle = '#e9ecf5'; rrect(g, -16, -7.5, 22, 15, 2); g.fill();
    g.fillStyle = color; rrect(g, 6, -7, 9, 14, [2, 4, 4, 2]); g.fill();
    g.fillStyle = 'rgba(190,235,255,.85)'; g.fillRect(12, -5, 2, 10);
  }

  // Sprites for glows (made once).
  function glowSprite(color, size = 64) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d'), gr = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, size, size); return c;
  }
  let SPR = null;
  const sprites = () => SPR || (SPR = { warm: glowSprite('rgba(255,196,120,.55)'), amber: glowSprite('rgba(255,170,40,.9)'), red: glowSprite('rgba(255,40,80,.8)'),
    cyan: glowSprite('rgba(87,216,255,.7)'), pink: glowSprite('rgba(255,111,181,.75)'), white: glowSprite('rgba(255,250,230,.8)'), green: glowSprite('rgba(92,242,176,.8)'), cone: coneSprite() });
  function coneSprite() { const c = document.createElement('canvas'); c.width = 128; c.height = 96; const x = c.getContext('2d'); const gr = x.createRadialGradient(0, 48, 4, 60, 48, 120); gr.addColorStop(0, 'rgba(255,245,200,.5)'); gr.addColorStop(1, 'rgba(255,245,200,0)'); x.fillStyle = gr; x.beginPath(); x.moveTo(0, 44); x.lineTo(128, 0); x.lineTo(128, 96); x.lineTo(0, 52); x.closePath(); x.fill(); return c; }

  // ---------- Frame renderer ----------
  // V = view { cam:{x,y,z}, w, h, dpr, t, night(0..1), weather, level, snowAmt, calls, trucks, npcs, route, selCall, lot, places }
  function draw(g, V) {
    const { w, h, cam } = V, z = cam.z, CX = V.cx == null ? w / 2 : V.cx;
    g.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
    g.fillStyle = '#141024'; g.fillRect(0, 0, w, h);
    g.save();
    g.translate(CX, h / 2); g.scale(z, z); g.translate(-cam.x, -cam.y);
    const x0 = cam.x - CX / z - 60, x1 = cam.x + (w - CX) / z + 60, y0 = cam.y - h / 2 / z - 60, y1 = cam.y + h / 2 / z + 60;
    const vis = (x, y, m = 0) => x > x0 - m && x < x1 + m && y > y0 - m && y < y1 + m;
    // ground
    g.fillStyle = '#1f1a33'; g.fillRect(-80, -80, WORLD + 160, WORLD + 160);
    // blocks
    for (const B of BLOCKS) {
      const r = B.r; if (r.x > x1 || r.x + r.w < x0 || r.y > y1 || r.y + r.h < y0) continue;
      g.fillStyle = '#3a3556'; rrect(g, r.x - 5, r.y - 5, r.w + 10, r.h + 10, 8); g.fill(); // sidewalk
      g.fillStyle = B.d === 'suburbs' ? '#27403f' : B.d === 'industrial' ? '#2e3040' : '#2b2745'; rrect(g, r.x, r.y, r.w, r.h, 5); g.fill();
      if (B.place) drawPlace(g, B.place, V); else for (const it of B.it) drawItem(g, it, V);
    }
    // roads
    drawRoads(g, V, x0, x1, y0, y1);
    if (V.snowAmt > 0) { g.fillStyle = `rgba(230,238,255,${0.1 * V.snowAmt})`; g.fillRect(x0, y0, x1 - x0, y1 - y0); }
    // locked districts
    drawLocks(g, V);
    // route line
    if (V.route && V.route.length > 1) {
      g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
      g.strokeStyle = 'rgba(87,216,255,.22)'; g.lineWidth = 9; g.beginPath(); V.route.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
      g.strokeStyle = '#57d8ff'; g.lineWidth = 3; g.setLineDash([10, 9]); g.lineDashOffset = -V.t * 40; g.stroke(); g.restore();
    }
    // call markers
    for (const c of V.calls) if (vis(c.x, c.y, 40)) drawCallMarker(g, c, V);
    // vehicles
    for (const v of V.npcs) if (vis(v.x, v.y, 30)) { g.save(); g.translate(v.x, v.y); g.rotate(v.ang); drawCar(g, v.c, 18, 9, { brake: v.brk }); g.restore(); }
    for (const tr of V.trucks) if (vis(tr.x, tr.y, 60)) {
      g.save(); g.translate(tr.x, tr.y); g.rotate(tr.ang); drawTruck(g, tr.type, tr.livery, V.t, { beacon: tr.beacon, load: tr.load }); g.restore();
      if (tr.you) { g.save(); g.translate(tr.x, tr.y); g.strokeStyle = 'rgba(255,111,181,.85)'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 30 + Math.sin(V.t * 4) * 2, 0, 6.283); g.stroke(); g.restore(); }
    }
    // stop-lights
    if (z > 0.55) for (let i = 2; i <= 10; i++) for (let j = 2; j <= 10; j++) {
      if (!isSignal(i, j) || !vis(i * SP, j * SP)) continue;
      const sv = light(i, j, true, V.t), sh = light(i, j, false, V.t), col = (s) => (s === 'g' ? '#5cf2b0' : s === 'y' ? '#ffcf64' : '#ff4d6d');
      const o = RW / 2 + 3;
      for (const [dx, dy, s] of [[-o, -o, sv], [o, o, sv], [o, -o, sh], [-o, o, sh]]) { g.fillStyle = '#0d0b16'; g.beginPath(); g.arc(i * SP + dx, j * SP + dy, 3.4, 0, 6.283); g.fill(); g.fillStyle = col(s); g.beginPath(); g.arc(i * SP + dx, j * SP + dy, 2.2, 0, 6.283); g.fill(); }
    }
    g.restore();
    // ---- lighting pass ----
    const night = V.night;
    if (night > 0.01) {
      g.fillStyle = `rgba(6,8,34,${0.58 * night})`; g.fillRect(0, 0, w, h);
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = night;
      g.translate(CX, h / 2); g.scale(z, z); g.translate(-cam.x, -cam.y);
      const S = sprites();
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const x = i * SP, y = j * SP; if (vis(x, y, 40)) g.drawImage(S.warm, x - 40, y - 40, 80, 80); }
      for (const B of BLOCKS) { const r = B.r; if (r.x > x1 || r.x + r.w < x0 || r.y > y1 || r.y + r.h < y0) continue; for (const it of B.it) if (it.k === 'bld') { g.strokeStyle = it.neon; g.globalAlpha = night * 0.7; g.lineWidth = 1.5; rrect(g, it.x + 2, it.y + 2, it.w - 4, it.h - 4, 3); g.stroke(); g.globalAlpha = night; } else if (it.k === 'house') { g.drawImage(S.warm, it.x + it.w / 2 - 9, it.y + it.h / 2 - 9, 18, 18); } }
      const heads = (v, L) => { const ca = Math.cos(v.ang), sa = Math.sin(v.ang);
        g.save(); g.translate(v.x + ca * L / 2, v.y + sa * L / 2); g.rotate(v.ang); g.drawImage(S.cone, 0, -24, 64, 48); g.restore();
        g.drawImage(S.red, v.x - ca * L / 2 - 6, v.y - sa * L / 2 - 6, 12, 12); };
      for (const v of V.npcs) if (vis(v.x, v.y, 60)) heads(v, 18);
      for (const tr of V.trucks) if (vis(tr.x, tr.y, 60)) { heads(tr, (TRUCK_DIMS[tr.type] || [36])[0]); if (tr.beacon) { const a = 0.6 + 0.4 * Math.sin(V.t * 18); g.globalAlpha = night * a; g.drawImage(S.amber, tr.x - 34, tr.y - 34, 68, 68); g.globalAlpha = night; } }
      for (const c of V.calls) if (vis(c.x, c.y, 60)) g.drawImage(c.hot ? S.pink : S.cyan, c.x - 36, c.y - 36, 72, 72);
      for (const p of Object.values(PLACES)) g.drawImage(p.kind === 'yard' ? S.pink : S.cyan, p.cx - 50, p.cy - 50, 100, 100);
      g.restore();
    } else {
      // daytime beacons still glow a little
      const S = sprites();
      g.save(); g.globalCompositeOperation = 'lighter'; g.translate(CX, h / 2); g.scale(z, z); g.translate(-cam.x, -cam.y);
      for (const tr of V.trucks) if (tr.beacon && vis(tr.x, tr.y, 60)) { g.globalAlpha = 0.35 + 0.35 * Math.sin(V.t * 18); g.drawImage(S.amber, tr.x - 26, tr.y - 26, 52, 52); }
      g.restore();
    }
    // place labels (screen space, crisp)
    g.save();
    for (const [key, p] of Object.entries(PLACES)) {
      const sx = (p.cx - cam.x) * z + CX, sy = (p.rect.y - 6 - cam.y) * z + h / 2;
      if (sx < -80 || sx > w + 80 || sy < -20 || sy > h + 40) continue;
      label(g, sx, sy, (p.icon + ' ' + (z < 0.7 ? p.short : p.name)), key === 'yard' ? '#ff6fb5' : '#57d8ff');
    }
    if (z < 0.75) for (const [k, D] of Object.entries(DISTRICTS)) {
      const c = DCENTER[k]; const sx = (c[0] - cam.x) * z + CX, sy = (c[1] - cam.y) * z + h / 2;
      g.font = '900 13px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = D.tint; g.globalAlpha = 0.75; g.fillText(D.name.toUpperCase(), sx, sy); g.globalAlpha = 1;
    }
    g.restore();
    drawWeather(g, V);
  }
  const DCENTER = { downtown: [6 * SP, 6 * SP], midtown: [3 * SP, 8.5 * SP], suburbs: [1 * SP, 1.2 * SP], industrial: [10.5 * SP, 9 * SP], interstate: [6 * SP, 0.35 * SP] };
  function label(g, x, y, text, color) {
    g.font = '800 11px Inter, system-ui, sans-serif'; const tw = g.measureText(text).width + 16;
    g.fillStyle = 'rgba(24,14,44,.82)'; rrect(g, x - tw / 2, y - 18, tw, 20, 10); g.fill();
    g.strokeStyle = color; g.globalAlpha = 0.6; g.lineWidth = 1; g.stroke(); g.globalAlpha = 1;
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; if (window.MiniIcons) MiniIcons.fillText(g, text, x, y - 8); else g.fillText(text, x, y - 8); g.textBaseline = 'alphabetic';
  }
  function drawRoads(g, V, x0, x1, y0, y1) {
    // asphalt
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (const [di, dj] of [[1, 0], [0, 1]]) {
      const i2 = i + di, j2 = j + dj; if (!inb(i2, j2)) continue;
      const hw = isHwyEdge(i, j, i2, j2), W = hw ? HW : RW, ax = i * SP, ay = j * SP, bx = i2 * SP, by = j2 * SP;
      if (Math.max(ax, bx) < x0 - W || Math.min(ax, bx) > x1 + W || Math.max(ay, by) < y0 - W || Math.min(ay, by) > y1 + W) continue;
      if (pass === 0) { g.fillStyle = hw ? '#2a2342' : '#2a2540'; g.fillRect(Math.min(ax, bx) - W / 2 - 2, Math.min(ay, by) - W / 2 - 2, Math.abs(bx - ax) + W + 4, Math.abs(by - ay) + W + 4); continue; }
      g.fillStyle = hw ? '#16131f' : '#1a1728'; g.fillRect(Math.min(ax, bx) - W / 2, Math.min(ay, by) - W / 2, Math.abs(bx - ax) + W, Math.abs(by - ay) + W);
    }
    // markings (batched into one path per style)
    g.save(); g.lineCap = 'butt';
    const paths = { center: new Path2D(), hwyY: new Path2D(), hwyW: new Path2D(), hwyC: new Path2D() };
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (const [di, dj] of [[1, 0], [0, 1]]) {
      const i2 = i + di, j2 = j + dj; if (!inb(i2, j2)) continue;
      const hw = isHwyEdge(i, j, i2, j2), W = hw ? HW : RW, ax = i * SP, ay = j * SP, bx = i2 * SP, by = j2 * SP;
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
      const ux = (bx - ax) / SP, uy = (by - ay) / SP, s0 = W / 2 + 4, e0 = SP - W / 2 - 4;
      const line = (P, off) => { P.moveTo(ax + ux * s0 - uy * off, ay + uy * s0 + ux * off); P.lineTo(ax + ux * e0 - uy * off, ay + uy * e0 + ux * off); };
      if (hw) { line(paths.hwyY, -1.5); line(paths.hwyY, 1.5); line(paths.hwyW, -10); line(paths.hwyW, 10); line(paths.hwyC, -W / 2 + 2); line(paths.hwyC, W / 2 - 2); }
      else line(paths.center, 0);
    }
    g.strokeStyle = 'rgba(255,207,100,.75)'; g.lineWidth = 1.1; g.setLineDash([7, 6]); g.stroke(paths.center);
    g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 1; g.setLineDash([8, 8]); g.stroke(paths.hwyW);
    g.setLineDash([]); g.strokeStyle = 'rgba(255,207,100,.85)'; g.lineWidth = 1.2; g.stroke(paths.hwyY);
    g.strokeStyle = 'rgba(87,216,255,.5)'; g.lineWidth = 1; g.stroke(paths.hwyC);
    // crosswalks at signals
    g.fillStyle = 'rgba(255,255,255,.35)';
    for (let i = 2; i <= 10; i++) for (let j = 2; j <= 10; j++) {
      if (!isSignal(i, j)) continue; const x = i * SP, y = j * SP; if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      for (let k = -10; k <= 10; k += 5) { g.fillRect(x + k - 1.2, y - RW / 2 - 7, 2.4, 6); g.fillRect(x + k - 1.2, y + RW / 2 + 1, 2.4, 6); g.fillRect(x - RW / 2 - 7, y + k - 1.2, 6, 2.4); g.fillRect(x + RW / 2 + 1, y + k - 1.2, 6, 2.4); }
    }
    g.restore();
  }
  function drawLocks(g, V) {
    for (const B of BLOCKS) {
      if (DISTRICTS[B.d].lvl <= V.level) continue;
      g.fillStyle = 'rgba(10,6,22,.55)'; g.fillRect(B.r.x - 6, B.r.y - 6, B.r.w + 12, B.r.h + 12);
    }
    if (DISTRICTS.interstate.lvl > V.level) { g.strokeStyle = 'rgba(10,6,22,.55)'; g.lineWidth = HW + 6; g.strokeRect(0, 0, WORLD, WORLD); }
    g.font = '900 12px Inter, system-ui, sans-serif'; g.textAlign = 'center';
    for (const [k, D] of Object.entries(DISTRICTS)) if (D.lvl > V.level) { const c = DCENTER[k]; g.fillStyle = 'rgba(255,255,255,.55)'; (window.MiniIcons ? MiniIcons.fillText(g, '🔒 ' + D.name + ' · Lv ' + D.lvl, c[0], c[1] + 18) : g.fillText('🔒 ' + D.name + ' · Lv ' + D.lvl, c[0], c[1] + 18)); }
  }
  function drawItem(g, it, V) {
    switch (it.k) {
      case 'grass': g.fillStyle = '#24483d'; rrect(g, it.x, it.y, it.w, it.h, 5); g.fill(); break;
      case 'lawn': g.fillStyle = '#284a40'; rrect(g, it.x, it.y, it.w, it.h, 5); g.fill(); break;
      case 'pave': g.fillStyle = '#303446'; rrect(g, it.x, it.y, it.w, it.h, 5); g.fill(); break;
      case 'path': g.strokeStyle = 'rgba(230,220,200,.22)'; g.lineWidth = 3; g.beginPath(); g.moveTo(it.x, it.y + it.h); g.quadraticCurveTo(it.x + it.w * 0.2, it.y + it.h * 0.2, it.x + it.w, it.y); g.moveTo(it.x, it.y); g.quadraticCurveTo(it.x + it.w * 0.7, it.y + it.h * 0.5, it.x + it.w, it.y + it.h); g.stroke(); break;
      case 'pond': { const gr = it._g || (it._g = g.createRadialGradient(it.x - 4, it.y - 4, 2, it.x, it.y, it.rx)); if (!it._gd) { gr.addColorStop(0, '#5fe0f5'); gr.addColorStop(1, '#1f7fa8'); it._gd = 1; } g.fillStyle = gr; g.beginPath(); g.ellipse(it.x, it.y, it.rx, it.ry, 0, 0, 6.283); g.fill(); break; }
      case 'tree': g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.arc(it.x + 2.5, it.y + 3, it.r, 0, 6.283); g.fill();
        { const sn = V.snowAmt > 0.5, key = sn ? '_gs' : '_g'; let gr = it[key]; if (!gr) { gr = it[key] = g.createRadialGradient(it.x - it.r * 0.35, it.y - it.r * 0.35, 1, it.x, it.y, it.r); gr.addColorStop(0, sn ? '#e8f0ff' : '#5cc48f'); gr.addColorStop(1, sn ? '#7aa0a0' : '#25684d'); } g.fillStyle = gr; g.beginPath(); g.arc(it.x, it.y, it.r, 0, 6.283); g.fill(); } break;
      case 'pool': g.fillStyle = '#3fd0ec'; rrect(g, it.x, it.y, it.w, it.h, 3); g.fill(); g.strokeStyle = '#e8f8ff'; g.lineWidth = 1; g.stroke(); break;
      case 'car': g.save(); g.translate(it.x, it.y); g.rotate(it.ang); drawCar(g, it.c, 15, 7.5); g.restore(); break;
      case 'bld': {
        g.fillStyle = 'rgba(0,0,0,.34)'; rrect(g, it.x + it.sh * 0.35, it.y + it.sh * 0.5, it.w, it.h, 4); g.fill();
        let gr = it._g; if (!gr) { gr = it._g = g.createLinearGradient(it.x, it.y, it.x + it.w, it.y + it.h); gr.addColorStop(0, it.hi); gr.addColorStop(1, it.c); }
        g.fillStyle = gr; rrect(g, it.x, it.y, it.w, it.h, 4); g.fill();
        g.fillStyle = 'rgba(255,255,255,.12)'; rrect(g, it.x + 3, it.y + 3, it.w - 6, it.h - 6, 3); g.fill();
        if (V.snowAmt > 0.3) { g.fillStyle = `rgba(240,245,255,${0.22 * V.snowAmt})`; rrect(g, it.x + 3, it.y + 3, it.w - 6, it.h - 6, 3); g.fill(); }
        if (it.pad === 'heli') { g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1.5; g.beginPath(); g.arc(it.x + it.w / 2, it.y + it.h / 2, 10, 0, 6.283); g.stroke(); g.font = '900 11px sans-serif'; g.fillStyle = 'rgba(255,255,255,.7)'; g.textAlign = 'center'; g.fillText('H', it.x + it.w / 2, it.y + it.h / 2 + 4); }
        else if (it.pad === 'ac') { g.fillStyle = 'rgba(20,16,36,.45)'; g.fillRect(it.x + 8, it.y + 8, 10, 8); g.fillRect(it.x + 22, it.y + 8, 8, 8); g.fillStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.arc(it.x + 13, it.y + 12, 2.5, 0, 6.283); g.fill(); }
        else if (it.pad === 'garden') { g.fillStyle = '#2f6a52'; rrect(g, it.x + it.w - 26, it.y + it.h - 22, 18, 14, 3); g.fill(); }
        break;
      }
      case 'house': {
        g.fillStyle = 'rgba(0,0,0,.3)'; rrect(g, it.x + 3, it.y + 4, it.w, it.h, 2); g.fill();
        const snow = V.snowAmt > 0.4;
        g.fillStyle = snow ? '#eef3ff' : shade(it.c, 0.12); rrect(g, it.x, it.y, it.w, it.h, 2); g.fill();
        g.fillStyle = snow ? '#c7d3ea' : shade(it.c, -0.25);
        if (it.vert) g.fillRect(it.x + it.w / 2, it.y, it.w / 2, it.h); else g.fillRect(it.x, it.y + it.h / 2, it.w, it.h / 2);
        g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath();
        if (it.vert) { g.moveTo(it.x + it.w / 2, it.y + 1); g.lineTo(it.x + it.w / 2, it.y + it.h - 1); } else { g.moveTo(it.x + 1, it.y + it.h / 2); g.lineTo(it.x + it.w - 1, it.y + it.h / 2); }
        g.stroke(); break;
      }
      case 'lot': g.fillStyle = '#242033'; rrect(g, it.x, it.y, it.w, it.h, 3); g.fill(); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 0.8;
        for (let k = 0; k <= 7; k++) { const x = it.x + 4 + k * ((it.w - 8) / 7); g.beginPath(); g.moveTo(x, it.y + 3); g.lineTo(x, it.y + 20); g.stroke(); }
        it.cars.forEach((c, k) => { if (!c) return; g.save(); g.translate(it.x + 4 + (k + 0.5) * ((it.w - 8) / 7), it.y + 12); g.rotate(Math.PI / 2); drawCar(g, c, 14, 7); g.restore(); }); break;
      case 'ware': {
        g.fillStyle = 'rgba(0,0,0,.35)'; rrect(g, it.x + 4, it.y + 6, it.w, it.h, 3); g.fill();
        let gr = it._g; if (!gr) { gr = it._g = g.createLinearGradient(it.x, it.y, it.x, it.y + it.h); gr.addColorStop(0, '#6a7290'); gr.addColorStop(1, '#474e66'); } g.fillStyle = gr; rrect(g, it.x, it.y, it.w, it.h, 3); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1; for (let x = it.x + 5; x < it.x + it.w - 2; x += 6) { g.beginPath(); g.moveTo(x, it.y + 2); g.lineTo(x, it.y + it.h - 2); g.stroke(); }
        if (V.snowAmt > 0.3) { g.fillStyle = `rgba(240,245,255,${0.25 * V.snowAmt})`; rrect(g, it.x, it.y, it.w, it.h, 3); g.fill(); }
        break;
      }
      case 'tank': { g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(it.x + 4, it.y + 5, it.r, 0, 6.283); g.fill();
        let gr = it._g; if (!gr) { gr = it._g = g.createRadialGradient(it.x - it.r * 0.4, it.y - it.r * 0.4, 2, it.x, it.y, it.r); gr.addColorStop(0, '#e6ebf5'); gr.addColorStop(1, '#7d879e'); } g.fillStyle = gr; g.beginPath(); g.arc(it.x, it.y, it.r, 0, 6.283); g.fill(); break; }
      case 'cont': g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(it.x + 2, it.y + 2, it.w, it.h); g.fillStyle = it.c; g.fillRect(it.x, it.y, it.w, it.h); g.fillStyle = 'rgba(0,0,0,.18)'; for (let x = it.x + 3; x < it.x + it.w; x += 4) g.fillRect(x, it.y, 1, it.h); break;
    }
  }
  function drawPlace(g, key, V) {
    const p = PLACES[key], r = p.rect;
    g.fillStyle = '#25223a'; rrect(g, r.x, r.y, r.w, r.h, 5); g.fill();
    if (p.kind === 'yard') {
      // fence + office + stalls + impound rows
      g.strokeStyle = 'rgba(255,111,181,.6)'; g.lineWidth = 1.5; g.setLineDash([3, 2]); rrect(g, r.x + 2, r.y + 2, r.w - 4, r.h - 4, 4); g.stroke(); g.setLineDash([]);
      const og = p._g || (p._g = (() => { const o = g.createLinearGradient(r.x, r.y, r.x + 30, r.y + 20); o.addColorStop(0, '#ff8fc6'); o.addColorStop(1, '#a04a86'); return o; })());
      g.fillStyle = 'rgba(0,0,0,.35)'; rrect(g, r.x + r.w - 34, r.y + 8, 28, 16, 3); g.fill();
      g.fillStyle = og; rrect(g, r.x + r.w - 36, r.y + 5, 28, 16, 3); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 0.8;
      for (let k = 0; k < 6; k++) { const x = r.x + 10 + k * 18.5 - 9; g.beginPath(); g.moveTo(x, r.y + 20); g.lineTo(x, r.y + 48); g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,.05)'; rrect(g, r.x + 6, r.y + 58, r.w - 12, r.h - 62, 3); g.fill();
      const cap = V.lotCap || 6;
      LOT_SLOTS.forEach((s, k) => {
        if (k >= cap) return;
        g.strokeStyle = 'rgba(255,255,255,.16)'; g.strokeRect(s.x - 5.5, s.y - 5, 11, 10);
        const car = V.lot && V.lot[k]; if (car) { g.save(); g.translate(s.x, s.y); g.rotate(-Math.PI / 2); drawCar(g, car.color, 11, 5.6, { wreck: car.wreck }); g.restore(); }
      });
    } else {
      const gr = p._g || (p._g = (() => { const o = g.createLinearGradient(r.x, r.y, r.x + r.w, r.y + 40); o.addColorStop(0, p.heavy ? '#7a86a8' : '#5d7fb0'); o.addColorStop(1, p.heavy ? '#4d566e' : '#3b4f78'); return o; })());
      g.fillStyle = 'rgba(0,0,0,.35)'; rrect(g, r.x + 12, r.y + 12, r.w - 16, 44, 4); g.fill();
      g.fillStyle = gr; rrect(g, r.x + 8, r.y + 8, r.w - 16, 44, 4); g.fill();
      g.fillStyle = 'rgba(87,216,255,.55)'; for (let k = 0; k < 3; k++) g.fillRect(r.x + 18 + k * 28, r.y + 44, 20, 8); // bay doors
      g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 0.8; for (let k = 0; k < 5; k++) { const x = r.x + 14 + k * 20; g.beginPath(); g.moveTo(x, r.y + 64); g.lineTo(x, r.y + 86); g.stroke(); }
    }
  }
  function drawCallMarker(g, c, V) {
    const pulse = (V.t * 1.4 + c.id * 0.37) % 1;
    g.save(); g.translate(c.x, c.y);
    if (c.car) { g.save(); g.rotate(c.ang || 0); if (c.car.kind === 'semi') { g.rotate(0.5); drawSemiCab(g, c.car.color); } else if (c.car.kind === 'box') drawBoxTruck(g, c.car.color); else drawCar(g, c.car.color, 19, 9.5, { wreck: c.car.wreck }); g.restore(); }
    const col = c.hot ? '#ff4d6d' : c.color;
    if (!c.dim) { g.strokeStyle = col; g.globalAlpha = 1 - pulse; g.lineWidth = 2.5; g.beginPath(); g.arc(0, -26, 14 + pulse * 20, 0, 6.283); g.stroke(); g.globalAlpha = 1; }
    const sel = c.sel ? 1.2 : 1;
    g.scale(sel, sel);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(0, 0, 6, 3, 0, 0, 6.283); g.fill();
    g.fillStyle = c.dim ? 'rgba(40,30,60,.85)' : 'rgba(30,18,52,.92)'; g.strokeStyle = c.dim ? 'rgba(255,255,255,.25)' : col; g.lineWidth = 2;
    g.beginPath(); g.arc(0, -26, 15, 0, 6.283); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(-6, -13); g.lineTo(0, -3); g.lineTo(6, -13); g.closePath(); g.fillStyle = c.dim ? 'rgba(255,255,255,.25)' : col; g.fill();
    g.font = '15px "Apple Color Emoji","Segoe UI Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.globalAlpha = c.dim ? 0.5 : 1; if (!(window.MiniIcons && MiniIcons.text(g, c.icon, 0, -26, 18))) g.fillText(c.icon, 0, -25.5); g.globalAlpha = 1;
    g.restore();
  }
  // Screen-space weather.
  let flakes = null;
  function drawWeather(g, V) {
    const { w, h } = V;
    if (V.weather === 'fog') { const gr = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.75); gr.addColorStop(0, 'rgba(200,200,230,0)'); gr.addColorStop(1, 'rgba(200,200,230,.38)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); return; }
    if (V.weather !== 'snow' && V.weather !== 'rain') return;
    if (V.reduced) { g.fillStyle = V.weather === 'snow' ? 'rgba(230,240,255,.06)' : 'rgba(120,160,220,.06)'; g.fillRect(0, 0, w, h); return; }
    if (!flakes || flakes.length !== 140) flakes = Array.from({ length: 140 }, (_, k) => ({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random(), p: Math.random() * 6 }));
    g.save();
    if (V.weather === 'snow') { g.fillStyle = 'rgba(255,255,255,.85)'; for (const f of flakes) { const x = ((f.x + Math.sin(V.t * 0.8 + f.p) * 0.02 + V.t * 0.01 * f.s) % 1) * w, y = ((f.y + V.t * 0.06 * f.s) % 1) * h; g.globalAlpha = 0.4 + f.s * 0.4; g.beginPath(); g.arc(x, y, 1 + f.s * 1.4, 0, 6.283); g.fill(); } }
    else { g.strokeStyle = 'rgba(170,200,255,.45)'; g.lineWidth = 1; g.beginPath(); for (const f of flakes) { const x = ((f.x + V.t * 0.05) % 1) * w, y = ((f.y + V.t * 0.9 * f.s) % 1) * h; g.moveTo(x, y); g.lineTo(x - 4, y + 12); } g.stroke(); }
    g.restore();
  }

  window.TowCity = { N, SP, WORLD, RW, HW, DISTRICTS, PLACES, TRUCK_SLOTS, LOT_SLOTS, TRUCK_DIMS, blockDistrict, edgeDistrict, edgeSpeed, isHwyEdge, isSignal, light,
    neighbors, inb, route, pathLen, anchorFromXY, anchorXY, nodeAnchor, draw, drawCar, drawTruck, drawSemiCab, drawBoxTruck, shade, rrect };
})();
