// Tow Tycoon: a Pass or Cash game. Run a 24/7 towing company on a top-down city: take calls off the dispatch board,
// drive (auto-route or take the wheel), do the hookup on scene, haul to the shop or your impound lot, get rated, buy and
// upgrade trucks, hire drivers, sign contracts, level up into new districts. Day/night and weather (snow = more calls).
// Purely for fun: all money is pretend play money. No real money, no tokens, no purchases, no server calls. The company
// saves in localStorage on this device. Test hooks: ?seed=N repeatable calls, ?speed=N faster sim, window.TowTycoon.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  const C = window.TowCity;
  const { SP, WORLD, PLACES, DISTRICTS, TRUCK_SLOTS } = C;
  const SPEED = Math.max(0.25, Math.min(40, Number(qs.get('speed')) || 1));
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  let seed = Number(qs.get('seed')) || ((Date.now() ^ (Math.random() * 1e9)) >>> 0);
  function rnd() { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  const rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const money = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MI = 0.6 / SP; // miles per px

  // ---------- Data ----------
  const TRUCKS = {
    wrecker: { name: 'Light-duty wrecker', short: 'Wrecker', cls: 1, bed: 'wheel-lift', price: 4500, lvl: 1, speed: 118, mpg: 11, tank: 32, ins: 28, rep: 1, livery: '#ff6fb5', desc: 'Boom + wheel-lift. Quick and cheap to run. Cars only; AWD and EVs need dollies.' },
    rollback: { name: 'Flatbed rollback', short: 'Rollback', cls: 2, bed: 'flatbed', price: 7500, lvl: 1, speed: 110, mpg: 9, tank: 40, ins: 38, rep: 1.2, livery: '#57d8ff', desc: 'Tilt-and-slide bed. Hauls anything car-sized: AWD, EVs, wrecks.' },
    medium: { name: 'Medium-duty wrecker', short: 'Medium-duty', cls: 3, bed: 'wheel-lift', price: 26000, lvl: 3, speed: 100, mpg: 7, tank: 60, ins: 62, rep: 1.8, livery: '#ffcf64', desc: 'Box trucks, buses and RVs. Underlift and dollies standard.' },
    rotator: { name: 'Heavy rotator', short: 'Rotator', cls: 4, bed: 'rotator', price: 64000, lvl: 5, speed: 90, mpg: 4.5, tank: 120, ins: 115, rep: 3, livery: '#a78bfa', desc: '50-ton rotating boom. Semis and rollovers: the big tickets.' },
  };
  const CT = {
    jump: { label: 'Jump start', icon: '🔋', color: '#5cf2b0', svc: true, pay: [65, 85], work: 10, xp: 30, lvl: 1, w: 13, why: ['dead battery', 'left the lights on', 'won\'t crank in the cold', 'clicking, no start'] },
    lockout: { label: 'Lockout', icon: '🔑', color: '#57d8ff', svc: true, pay: [60, 80], work: 8, xp: 25, lvl: 1, w: 10, why: ['keys locked inside', 'keys in the ignition, doors locked', 'fob died, locked out'] },
    tire: { label: 'Flat tire', icon: '🛞', color: '#a78bfa', svc: true, pay: [75, 100], work: 18, xp: 35, lvl: 1, w: 10, why: ['flat on the shoulder', 'blowout, has a spare', 'nail in the tire, no lug wrench'] },
    breakdown: { label: 'Breakdown tow', icon: '🚗', color: '#ffcf64', tow: 'shop', pay: [95, 135], mile: 4.5, work: 12, xp: 60, lvl: 1, w: 20, why: ['won\'t start', 'overheated', 'transmission slipping', 'limp mode, check engine', 'alternator died', 'timing belt snapped'] },
    accident: { label: 'Accident', icon: '💥', color: '#ff6fb5', tow: 'body', pay: [165, 240], mile: 5, work: 24, xp: 90, lvl: 1, w: 8, why: ['rear-ended at a light', 'T-bone in the intersection', 'slid into a pole', 'fender-bender, not drivable'] },
    ppi: { label: 'Private-property tow', icon: '🅿️', color: '#ff8a5c', tow: 'yard', pay: [125, 165], mile: 0, work: 12, xp: 55, lvl: 2, w: 8, storage: 50, why: ['parked in a reserved spot', 'blocking the dumpster', 'no permit, warned twice', 'in the fire lane'] },
    winch: { label: 'Winch-out', icon: '🪝', color: '#6c7bff', svc: true, pay: [150, 240], work: 22, xp: 80, lvl: 2, w: 6, why: ['slid into the ditch', 'stuck in the mud', 'off the shoulder'] },
    box: { label: 'Box truck tow', icon: '🚚', color: '#ffcf64', tow: 'heavy', pay: [340, 520], mile: 8, work: 32, xp: 160, lvl: 3, w: 5, cls: 3, why: ['blown turbo', 'air brakes locked up', 'dead on the ramp'] },
    semi: { label: 'Semi rollover', icon: '🚛', color: '#ff4d6d', tow: 'heavy', pay: [900, 1400], mile: 14, work: 60, xp: 320, lvl: 5, w: 3, cls: 4, why: ['rollover on the curve', 'jackknifed in the snow', 'trailer on its side'] },
  };
  const SRC = { cash: ['💵', 'Cash call', ''], motor: ['🛟', 'Club', 'cyan'], police: ['🚓', 'Police', 'pink'], property: ['🅿️', 'Patrol', 'gold'], state: ['🛣️', 'State', 'green'] };
  const DEALS = {
    motor: { name: 'Roadside Club contract', icon: '🛟', lvl: 2, rating: 0, fee: 0, desc: 'Member roadside calls: jump starts, lockouts and flats. About twice as many of them, at flat club rates (−10%).' },
    property: { name: 'Apartment lot patrol', icon: '🅿️', lvl: 2, rating: 0, fee: 500, desc: 'Six complexes call you for private-property tows. Every car earns storage in your lot until the owner pays.' },
    police: { name: 'City police rotation', icon: '🚓', lvl: 3, rating: 4.0, fee: 1500, desc: 'Crash scenes and police impounds. They need you fast: miss 3 calls in a day and you drop off the list until tomorrow.' },
    highway: { name: 'State heavy-duty rotation', icon: '🛣️', lvl: 5, rating: 4.2, fee: 5000, needs: 'rotator', desc: 'Semis and box trucks on the Beltway. Big tickets, +15% state rate.' },
  };
  const YARD = {
    lot: { name: 'Impound lot', icon: '🅿️', caps: [6, 10, 16, 24, 32], cost: [0, 3000, 7000, 14000, 24000], desc: (l) => `${YARD.lot.caps[l]} spaces` },
    office: { name: 'Dispatch office', icon: '📟', cost: [0, 2500, 6000, 12000], desc: (l) => `${4 + l} calls on the board · +${l * 12}% call volume` },
    shop: { name: 'Shop bay', icon: '🔧', cost: [0, 3000, 8000, 15000], desc: (l) => `Service −${l * 20}%` },
    fuel: { name: 'Fuel island', icon: '⛽', cost: [0, 4000, 9000], desc: (l) => `Diesel ${money0(fuelPrice(l))}/gal` },
  };
  const TUPG = {
    engine: { name: 'Engine tune', icon: '⚙️', cost: [1200, 2600, 4800], desc: '+7% speed' },
    winch: { name: 'Winch & cable', icon: '🪝', cost: [900, 2000, 3800], desc: 'Wider green zone, faster crew' },
    tools: { name: 'Lights & tools', icon: '🧰', cost: [700, 1600, 3000], desc: '−15% work time, easier timing' },
    dollies: { name: 'Wheel dollies', icon: '🛞', cost: [750], desc: 'Wheel-lift can take AWD, EVs and wrecks' },
  };
  const XP_AT = [0, 350, 1000, 2100, 3700, 6000, 9000, 13000, 18000, 24000, 31000];
  const UNLOCKS = {
    2: ['🏡 Maple Heights district', '🅿️ Private-property tows and 🪝 winch-outs', '👷 Hire drivers', '🤝 Roadside Club and Apartment patrol contracts'],
    3: ['🏭 Ironworks district', '🚚 Box truck tows', '🟡 Medium-duty wrecker at the dealer', '🚓 City police rotation'],
    4: ['🛣️ Beltway interstate calls', '📈 More calls across the city'],
    5: ['🚛 Semi rollovers', '🟣 Heavy rotator at the dealer', '🛣️ State heavy-duty rotation'],
  };
  const CARS = [{ n: 'sedan', awd: 0.1 }, { n: 'hatchback', awd: 0 }, { n: 'SUV', awd: 0.6 }, { n: 'pickup', awd: 0.5, tag: '4×4' }, { n: 'minivan', awd: 0.15 }, { n: 'coupe', awd: 0 }, { n: 'EV crossover', ev: true }, { n: 'wagon', awd: 0.4 }, { n: 'EV sedan', ev: true }];
  const PAINT = ['#ff6fb5', '#57d8ff', '#ffcf64', '#f4f1ff', '#a78bfa', '#5cf2b0', '#ff8a5c', '#6c7bff', '#e0e6f0', '#3a4058', '#d94a5a'];
  const FIRST = ['Maria', 'DeShawn', 'Tony', 'Keisha', 'Luis', 'Jen', 'Marcus', 'Tasha', 'Ray', 'Ana', 'Dre', 'Bobby', 'Nina', 'Carlos', 'Ty', 'Rosa', 'Jamal', 'Kim', 'Earl', 'Lena', 'Hector', 'Brianna'];
  const QUOTES = {
    5: ['Fastest tow I\'ve ever had. Thank you!', 'You\'re a lifesaver out here.', 'Careful with my car, I noticed. Five stars.', 'Saving your number!', 'Professional start to finish.'],
    4: ['Good job, thanks for coming out.', 'Pretty quick, appreciate it.', 'Solid work.', 'Thanks, that was easy.'],
    3: ['Took a while, but it got done.', 'It was fine.', 'Bit rough, but okay.'],
    2: ['I waited forever.', 'Not happy about the wait.', 'Is that a new scratch?'],
    1: ['Never calling you again.', 'That was a mess.', 'I\'m leaving a review…'],
  };
  const WX = { clear: ['☀️', 'Clear'], rain: ['🌧️', 'Rain'], snow: ['❄️', 'Snow'], fog: ['🌫️', 'Fog'] };
  const WXSPEED = { clear: 1, rain: 0.9, snow: 0.78, fog: 0.88 };
  const fuelPrice = (l) => 3.89 * (1 - 0.1 * l);
  function money0(n) { return '$' + n.toFixed(2); }
  function rollWx() { const r = rnd(); return r < 0.3 ? 'snow' : r < 0.5 ? 'rain' : r < 0.6 ? 'fog' : 'clear'; } // January

  // ---------- Save ----------
  const KEY = 'towtycoon_save_v1';
  const pref = { get(k, d) { try { const v = localStorage.getItem('towtycoon_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('towtycoon_' + k, JSON.stringify(v)); } catch {} } };
  let S = null;
  function newGame() {
    const s = { v: 1, name: 'Neon Hook Towing', cash: 2500, xp: 0, level: 1, day: 1, min: 7 * 60, wx: rnd() < 0.5 ? 'snow' : 'clear', wxNext: rollWx(), uid: 1,
      fleet: [], crew: [], hire: [], deals: {}, yard: { lot: 0, office: 0, shop: 0, fuel: 0 }, lot: [], calls: [], ratings: [], nextCall: 2,
      today: blankDay(), stats: { jobs: 0, tows: 0, svc: 0, miles: 0, earned: 0, tickets: 0, crashes: 0, five: 0 }, auto: true, tab: 'dispatch', drive: 'auto', first: true };
    S = s; s.fleet.push(mkTruck('wrecker', 'you')); s.hire = makeHires(); return s;
  }
  function blankDay() { return { jobs: 0, rev: 0, storage: 0, lien: 0, fuel: 0, repairs: 0, fines: 0, wages: 0, ins: 0, upkeep: 0 }; }
  function mkTruck(type, driver) {
    const T = TRUCKS[type], slot = S.fleet.length, sl = TRUCK_SLOTS[slot] || TRUCK_SLOTS[0];
    return { id: S.uid++, type, name: 'Unit ' + (slot + 1), livery: T.livery, driver, fuel: T.tank, wear: 0, upg: { engine: 0, winch: 0, tools: 0, dollies: type === 'medium' || type === 'rotator' ? 1 : 0 },
      st: 'idle', job: null, pts: null, seg: 0, d: 0, spd: 0, slot, x: sl.x, y: sl.y, rx: sl.x, ry: sl.y, ang: sl.ang, off: true, work: 0, f: 1 };
  }
  function makeHires() { return [0, 1, 2].map(() => { const sk = rint(1, 3); return { id: S.uid++, name: pick(FIRST) + ' ' + 'ABCDGHJKLMPRSTW'[rint(0, 14)] + '.', skill: sk, wage: 100 + sk * 30 + rint(-8, 8), fee: 150 + sk * 150 }; }); }
  function save() { if (!S) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
  function loadSave() { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && v.v === 1 && Array.isArray(v.fleet) ? v : null; } catch { return null; } }
  const abs = () => (S.day - 1) * 1440 + S.min;

  // ---------- Sound ----------
  let muted = pref.get('muted', false), ac = null, winchOsc = null;
  function audio() { if (muted) return null; if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; try { ac = new A(); } catch { return null; } } if (ac.state === 'suspended') ac.resume().catch(() => {}); return ac; }
  function tone(freq, dur = 0.12, type = 'sine', vol = 0.16, slide = 0, delay = 0) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur = 0.15, vol = 0.12, hp = 800) {
    const a = audio(); if (!a) return; const n = Math.floor(a.sampleRate * dur), b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); f.type = 'highpass'; f.frequency.value = hp; g.gain.value = vol; s.buffer = b; s.connect(f).connect(g).connect(a.destination); s.start();
  }
  const sfx = {
    click() { tone(900, 0.05, 'sine', 0.08); },
    pager() { tone(1568, 0.09, 'square', 0.06); tone(1976, 0.09, 'square', 0.06, 0, 0.11); tone(1568, 0.09, 'square', 0.05, 0, 0.22); },
    accept() { [523, 784].forEach((f, i) => tone(f, 0.1, 'triangle', 0.14, 0, i * 0.07)); },
    good() { [659, 880, 1175].forEach((f, i) => tone(f, 0.1, 'triangle', 0.13, 0, i * 0.05)); },
    bad() { tone(240, 0.22, 'sawtooth', 0.09, -80); },
    spark() { noise(0.12, 0.2, 2500); tone(2400, 0.05, 'square', 0.05); },
    ratchet() { for (let k = 0; k < 4; k++) tone(1800 + k * 80, 0.02, 'square', 0.05, 0, k * 0.035); },
    camera() { noise(0.06, 0.15, 3000); tone(1200, 0.04, 'sine', 0.06, 0, 0.05); },
    snap() { noise(0.25, 0.25, 400); tone(160, 0.3, 'sawtooth', 0.1, -60); },
    cash() { [1319, 1568, 2093].forEach((f, i) => tone(f, 0.12, 'triangle', 0.12, 0, i * 0.06)); noise(0.05, 0.05, 5000); },
    horn() { tone(330, 0.25, 'sawtooth', 0.07); tone(415, 0.25, 'sawtooth', 0.06); },
    crash() { noise(0.35, 0.3, 200); tone(90, 0.35, 'square', 0.1, -40); },
    ticket() { tone(880, 0.12, 'square', 0.06); tone(660, 0.2, 'square', 0.06, 0, 0.13); },
    level() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 0.2, 'triangle', 0.14, 0, i * 0.08)); },
    engine() { tone(70, 0.5, 'sawtooth', 0.06, 50); tone(110, 0.4, 'square', 0.03, 30, 0.1); },
    winch(on) {
      const a = on ? audio() : ac; if (!a) return;
      if (on && !winchOsc) { const o = a.createOscillator(), g = a.createGain(); o.type = 'sawtooth'; o.frequency.value = 95; g.gain.value = 0.035; o.connect(g).connect(a.destination); o.start(); winchOsc = { o, g }; }
      if (!on && winchOsc) { try { winchOsc.g.gain.setTargetAtTime(0.0001, a.currentTime, 0.04); winchOsc.o.stop(a.currentTime + 0.2); } catch {} winchOsc = null; }
    },
  };
  const play = (k, arg) => { try { sfx[k] && sfx[k](arg); } catch {} };
  const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch {} };

  // ---------- City / vehicles ----------
  const mapCv = $('map'), g = mapCv.getContext('2d');
  let VW = 0, VH = 0, DPR = 1;
  const cam = { x: PLACES.yard.cx, y: PLACES.yard.cy, z: 1, follow: true };
  let npcs = [], simT = 0;
  const viewCX = () => (innerWidth >= 900 ? (innerWidth - 412) / 2 : innerWidth / 2);
  function sizeMap() { DPR = Math.min(2, devicePixelRatio || 1); VW = innerWidth; VH = innerHeight; mapCv.width = VW * DPR; mapCv.height = VH * DPR; sizeFx(); }
  function segOf(v) { const a = v.pts[v.seg], b = v.pts[Math.min(v.seg + 1, v.pts.length - 1)], len = Math.hypot(b.x - a.x, b.y - a.y); return { a, b, len, ux: len ? (b.x - a.x) / len : 1, uy: len ? (b.y - a.y) / len : 0, off: !!(a.off || b.off) }; }
  function segFactor(v) { const s = segOf(v); if (s.off) return 0.3; const A = C.anchorFromXY((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2); return C.edgeSpeed(A.a[0], A.a[1], A.b[0], A.b[1]); }
  function laneOf(v) {
    const s = segOf(v); if (s.off || !s.len) { v.key = null; return; }
    if (Math.abs(s.uy) > Math.abs(s.ux)) { v.key = 'V' + Math.round(s.a.x) + (s.uy > 0 ? '+' : '-'); v.along = v.ry * Math.sign(s.uy); }
    else { v.key = 'H' + Math.round(s.a.y) + (s.ux > 0 ? '+' : '-'); v.along = v.rx * Math.sign(s.ux); }
  }
  function placeV(v, dt) {
    const s = segOf(v), t = s.len ? clamp(v.d / s.len, 0, 1) : 1;
    v.rx = s.a.x + (s.b.x - s.a.x) * t; v.ry = s.a.y + (s.b.y - s.a.y) * t;
    const hw = !s.off && (Math.abs(s.ux) > Math.abs(s.uy) ? (s.a.y === 0 || s.a.y === WORLD) : (s.a.x === 0 || s.a.x === WORLD));
    const off = s.off ? 0 : hw ? 11 : 7;
    const tx = v.rx - s.uy * off, ty = v.ry + s.ux * off, k = dt ? Math.min(1, dt * 10) : 1;
    v.x = v.x == null ? tx : lerp(v.x, tx, k); v.y = v.y == null ? ty : lerp(v.y, ty, k);
    if (s.len > 0.5) { const ta = Math.atan2(s.uy, s.ux); let da = ta - v.ang; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; v.ang += da * (dt ? Math.min(1, dt * 9) : 1); }
  }
  function spawnNpcs() {
    npcs = [];
    for (let k = 0; k < 34; k++) {
      let i, j, n2; do { i = rint(0, 12); j = rint(0, 12); n2 = pick(C.neighbors(i, j)); } while (!n2);
      const v = { pts: [{ x: i * SP, y: j * SP, n: [i, j] }, { x: n2[0] * SP, y: n2[1] * SP, n: n2 }], seg: 0, d: rnd() * SP * 0.8, spd: 60, max: 72 + rnd() * 26, c: pick(PAINT), ang: 0, x: null, y: null, npc: true };
      v.f = segFactor(v); v.ang = Math.atan2(v.pts[1].y - v.pts[0].y, v.pts[1].x - v.pts[0].x); placeV(v, 0); npcs.push(v);
    }
  }
  function npcNext(v) {
    const b = v.pts[1], prev = v.pts[0].n, opts = C.neighbors(b.n[0], b.n[1]).filter((n) => !(n[0] === prev[0] && n[1] === prev[1]));
    const nx = pick(opts.length ? opts : [prev]); v.pts = [b, { x: nx[0] * SP, y: nx[1] * SP, n: nx }]; v.seg = 0; v.f = segFactor(v);
  }
  const ACC = 150, DEC = 300;
  // Move one vehicle. ctl: { manual, gas, brake } for your truck. Returns events.
  function drive(v, dt, all, ctl) {
    const s = segOf(v); laneOf(v);
    const wx = WXSPEED[S.wx] || 1;
    let target = v.max * v.f * wx;
    if (ctl && ctl.manual) target = ctl.gas ? target * 1.3 : ctl.brake ? 0 : v.spd * 0.985;
    let lim = Infinity;
    const rem = s.len - v.d;
    if (!(ctl && ctl.manual)) {
      if (!s.off && s.b.n && C.isSignal(s.b.n[0], s.b.n[1])) {
        const L = C.light(s.b.n[0], s.b.n[1], Math.abs(s.uy) > Math.abs(s.ux), simT), stop = rem - (C.RW / 2 + 7);
        if (stop > -1 && (L === 'r' || (L === 'y' && stop > 16))) lim = Math.min(lim, Math.sqrt(2 * DEC * Math.max(0, stop)));
      }
      if (v.key) { let gap = Infinity; for (const o of all) if (o !== v && o.key === v.key && o.along > v.along) gap = Math.min(gap, o.along - v.along); if (gap < 90) lim = Math.min(lim, Math.sqrt(2 * DEC * Math.max(0, gap - 24))); }
      if (v.stopAtEnd && v.seg >= v.pts.length - 2) lim = Math.min(lim, Math.sqrt(2 * DEC * Math.max(0, rem)) + 8);
    }
    target = Math.min(target, lim);
    v.brk = target < v.spd - 1;
    v.spd = v.spd < target ? Math.min(target, v.spd + ACC * dt) : Math.max(target, v.spd - (ctl && ctl.brake ? DEC * 1.2 : DEC) * dt);
    const ev = [];
    if (ctl && ctl.manual && v.key && v.spd > 25) { for (const o of all) if (o !== v && o.key === v.key && o.along > v.along && o.along - v.along < 17) { ev.push({ k: 'crash', o }); v.spd = 0; o.spd = 0; break; } }
    v.d += v.spd * dt;
    let guard = 0;
    while (v.d >= segOf(v).len && guard++ < 8) {
      const sg = segOf(v); v.d -= sg.len;
      if (ctl && ctl.manual && sg.b.n && !sg.off && C.isSignal(sg.b.n[0], sg.b.n[1]) && v.spd > 20 && C.light(sg.b.n[0], sg.b.n[1], Math.abs(sg.uy) > Math.abs(sg.ux), simT) === 'r') ev.push({ k: 'red' });
      if (v.npc) { npcNext(v); continue; }
      if (v.seg >= v.pts.length - 2) { v.d = segOf(v).len; v.spd = 0; ev.push({ k: 'arrive' }); break; }
      ev.push({ k: 'node', p: sg.b }); v.seg++; v.f = segFactor(v);
    }
    placeV(v, dt);
    return ev;
  }

  // ---------- Routing for trucks ----------
  function truckSpeed(tr) { const T = TRUCKS[tr.type]; let s = T.speed * (1 + 0.07 * tr.upg.engine); if (tr.wear > 0.7) s *= 0.9; if (tr.fuel <= 0) s *= 0.4; if (tr.job && (tr.job.phase === 'towing')) s *= tr.type === 'rotator' || tr.type === 'medium' ? 0.78 : 0.88; return s; }
  function nearestPlace(x, y) { let best = null, bd = Infinity; for (const [k, p] of Object.entries(PLACES)) { const d = Math.hypot(p.gate.x - x, p.gate.y - y); if (d < bd) { bd = d; best = k; } } return best; }
  function startOf(tr) {
    if (tr.off || !tr.pts) { const pk = tr.st === 'idle' ? 'yard' : nearestPlace(tr.rx, tr.ry), P = PLACES[pk]; return { pre: [{ x: tr.rx, y: tr.ry, off: 1 }, { x: P.gate.x, y: P.gate.y, off: 1 }], A: C.nodeAnchor(P.node), roll: 1.5 }; }
    return { pre: [], A: C.anchorFromXY(tr.rx, tr.ry), roll: 0 };
  }
  function planRoute(tr, toA, placeKey) {
    const st = startOf(tr), r = C.route(st.A, toA);
    let pts = st.pre.concat(r.pts);
    if (placeKey) { const P = PLACES[placeKey], end = placeKey === 'yard' ? TRUCK_SLOTS[tr.slot] || TRUCK_SLOTS[0] : P.spot; pts.push({ x: P.gate.x, y: P.gate.y, off: 1 }, { x: end.x, y: end.y, off: 1 }); }
    pts = pts.filter((p, k) => k === 0 || Math.hypot(p.x - pts[k - 1].x, p.y - pts[k - 1].y) > 0.5 || k === pts.length - 1);
    if (pts.length < 2) pts.push({ ...pts[0] });
    tr.pts = pts; tr.seg = 0; tr.d = 0; tr.off = false; tr.dest = { A: toA, place: placeKey || null }; tr.max = truckSpeed(tr); tr.f = segFactor(tr); tr.stopAtEnd = true;
    return r.cost;
  }
  function etaMin(tr, toA) { // game minutes
    if (!tr) return null;
    const st = startOf(tr), r = C.route(st.A, toA), wx = WXSPEED[S.wx] || 1;
    return Math.round((r.cost / (truckSpeed(tr) * wx)) * 2 * 1.15 + st.roll + (tr.st === 'idle' ? 1 : 0));
  }
  const placeAnchor = (k) => C.nodeAnchor(PLACES[k].node);

  // ---------- Calls ----------
  function boardMax() { return 4 + S.yard.office; }
  function hour() { return Math.floor(S.min / 60) % 24; }
  const isNight = () => { const h = hour(); return h >= 20 || h < 6; };
  function callRate() {
    const h = hour(), tod = h < 5 ? 0.45 : h < 7 ? 0.8 : h < 9 ? 1.5 : h < 16 ? 1 : h < 19 ? 1.45 : h < 22 ? 0.9 : 0.65;
    const wx = { clear: 1, rain: 1.3, snow: 1.7, fog: 1.15 }[S.wx] || 1;
    const crew = S.fleet.filter((t) => t.driver && t.driver !== 'you').length;
    let r = 2.6 + 0.45 * (S.level - 1) + 1.1 * crew;
    for (const k of Object.keys(S.deals)) if (dealOn(k)) r += { motor: 1.2, property: 0.8, police: 1.1, highway: 0.6 }[k];
    return r * tod * wx * (1 + 0.12 * S.yard.office) * (0.7 + 0.06 * rating());
  }
  const dealOn = (k) => S.deals[k] && S.deals[k].on && !(S.deals[k].susp === S.day);
  function typeWeights() {
    const W = {}, n = isNight();
    for (const [k, T] of Object.entries(CT)) {
      if (T.lvl > S.level) continue;
      let w = T.w;
      if (S.wx === 'snow') w *= { winch: 3, accident: 2.5, jump: 1.6 }[k] || 1;
      if (S.wx === 'rain') w *= { accident: 2 }[k] || 1;
      if (n) w *= { lockout: 1.6, ppi: 1.8 }[k] || 1;
      if (dealOn('motor') && T.svc && k !== 'winch') w *= 2;
      if (dealOn('property') && k === 'ppi') w *= 2.5;
      if (dealOn('police') && k === 'accident') w *= 2;
      if (dealOn('highway')) w *= { box: 1.6, semi: 2.5 }[k] || 1;
      W[k] = w;
    }
    return W;
  }
  function pickEdge(districts) {
    const ok = districts.filter((d) => DISTRICTS[d].lvl <= S.level);
    const list = ok.length ? ok : ['midtown', 'downtown'];
    for (let tries = 0; tries < 400; tries++) {
      const i = rint(0, 12), j = rint(0, 12), hz = rnd() < 0.5, i2 = hz ? i + 1 : i, j2 = hz ? j : j + 1;
      if (!C.inb(i2, j2)) continue;
      if (!list.includes(C.edgeDistrict(i, j, i2, j2))) continue;
      const A = { a: [i, j], b: [i2, j2], t: 0.3 + rnd() * 0.4 }, p = C.anchorXY(A);
      if (Math.hypot(p.x - PLACES.yard.node[0] * SP, p.y - PLACES.yard.node[1] * SP) < SP * 1.2 && tries < 300) continue;
      if (S.calls.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 60)) continue;
      if (S.fleet.some((t) => t.job && Math.hypot(t.job.call.x - p.x, t.job.call.y - p.y) < 60)) continue;
      return A;
    }
    return { a: [5, 5], b: [6, 5], t: 0.5 };
  }
  function spawnCall(force, opts = {}) {
    let type = force;
    if (!type) { const W = typeWeights(), tot = Object.values(W).reduce((a, b) => a + b, 0); let r = rnd() * tot; for (const [k, w] of Object.entries(W)) { r -= w; if (r <= 0) { type = k; break; } } type = type || 'breakdown'; }
    const T = CT[type];
    const dists = type === 'semi' ? ['interstate'] : type === 'box' ? ['industrial', 'interstate', 'midtown'] : type === 'ppi' ? ['midtown', 'downtown', 'suburbs'] : type === 'winch' ? ['suburbs', 'interstate', 'industrial', 'midtown'] : Object.keys(DISTRICTS);
    const A = opts.anchor || pickEdge(dists), p0 = C.anchorXY(A), vert = A.a[0] === A.b[0], p = { x: p0.x + (vert ? 19 : 0), y: p0.y + (vert ? 0 : 19) };
    let src = 'cash';
    if (T.svc && type !== 'winch' && dealOn('motor') && rnd() < 0.7) src = 'motor';
    if (type === 'accident' && dealOn('police') && rnd() < 0.65) src = 'police';
    if (type === 'ppi') src = dealOn('police') && rnd() < 0.3 ? 'police' : dealOn('property') && rnd() < 0.75 ? 'property' : 'cash';
    if ((type === 'box' || type === 'semi') && dealOn('highway')) src = 'state';
    // vehicle
    let car;
    if (type === 'box') car = { kind: 'box', name: 'box truck', color: pick(PAINT) };
    else if (type === 'semi') car = { kind: 'semi', name: 'tractor-trailer', color: pick(PAINT) };
    else { const m = pick(CARS); car = { kind: 'car', name: m.n, color: pick(PAINT), awd: !opts.easy && !m.ev && rnd() < m.awd, ev: !opts.easy && !!m.ev, tag: m.tag, wreck: type === 'accident' }; if (opts.easy) { const e = CARS.filter((c) => !c.ev && !c.awd); const m2 = pick(e); car.name = m2.n; } }
    car.year = rint(2006, 2025);
    const severe = type === 'accident' && rnd() < 0.45;
    const needsFlat = car.kind === 'car' && !T.svc && (car.awd || car.ev || severe);
    // destination
    let dest = null;
    if (T.tow === 'shop') dest = pick(['shopA', 'shopB']);
    if (T.tow === 'body') dest = src === 'police' ? 'yard' : 'shopD';
    if (T.tow === 'yard') dest = 'yard';
    if (T.tow === 'heavy') dest = 'shopC';
    const miles = dest ? C.route(A, placeAnchor(dest)).cost * 0.8 * MI : 0; // cost ≈ px at speed 1; scale to road miles
    const base = rint(T.pay[0], T.pay[1]);
    const mult = src === 'motor' ? 0.9 : src === 'state' ? 1.15 : 1;
    const night = isNight() ? (T.svc ? 25 : 35) : 0, snow = S.wx === 'snow' ? 0.15 : 0;
    const est = Math.round((base + (T.mile || 0) * miles + night) * (1 + snow) * mult);
    const fromYard = C.route(placeAnchor('yard'), A).cost;
    const promise = Math.max(20, Math.ceil(((fromYard / (110 * (WXSPEED[S.wx] || 1))) * 2 * 1.5 + 14) / 5) * 5);
    const life = src === 'police' ? rint(55, 75) : rint(80, 120);
    const c = { id: S.uid++, type, src, a: A, x: p.x, y: p.y, ang: A.a[0] === A.b[0] ? Math.PI / 2 : 0, car, why: pick(T.why), needsFlat, severe,
      pay: { base, mile: T.mile || 0, miles, night, snow, mult, est }, dest, promise, born: abs(), exp: abs() + life, life, storage: type === 'accident' ? 40 : T.storage || 0 };
    if (type === 'ppi' && src === 'police') c.storage = 40;
    S.calls.push(c);
    if (!opts.quiet) { play('pager'); buzz(20); toast(T.icon, `<b>${T.label}</b> · ${DISTRICTS[districtOf(c)].name}`, money(est), 'call'); bumpBadge(); }
    dirty = true; return c;
  }
  function districtOf(c) { return C.edgeDistrict(c.a.a[0], c.a.a[1], c.a.b[0], c.a.b[1]); }
  function callTitle(c) { return CT[c.type].label + (c.type === 'ppi' && c.src === 'police' ? ' (police impound)' : ''); }
  function carLine(c) { const k = c.car; return `${k.year} ${k.name}${k.ev ? ' · EV' : k.awd ? ' · ' + (k.tag || 'AWD') : ''} · ${c.why}`; }
  function lotUsed() { return S.lot.length + S.fleet.filter((t) => t.job && t.job.call.dest === 'yard').length; }
  function lotCap() { return YARD.lot.caps[S.yard.lot]; }
  // Can this truck take this call? -> null if yes, else a short reason.
  function why(tr, c) {
    if (!tr.driver) return 'No driver';
    if (!(tr.st === 'idle' || tr.st === 'return')) return 'Busy';
    const T = CT[c.type], TT = TRUCKS[tr.type];
    if (T.cls && TT.cls < T.cls) return T.cls === 4 ? 'Needs a rotator' : 'Needs medium-duty+';
    if (c.needsFlat && !(TT.bed === 'flatbed' || tr.upg.dollies || TT.cls >= 3)) return c.car.ev ? 'EV: flatbed or dollies' : c.severe ? 'Wreck: flatbed or dollies' : 'AWD: flatbed or dollies';
    if (c.dest === 'yard' && lotUsed() >= lotCap()) return 'Impound lot full';
    if (tr.fuel < 1.5) return 'Out of fuel';
    return null;
  }

  // ---------- Jobs ----------
  let hookQueued = false;
  function assign(c, tr) {
    if (why(tr, c)) return false;
    S.calls = S.calls.filter((x) => x.id !== c.id);
    if (tr.st === 'return') tr.rx = tr.rx; // continue from where it is
    tr.job = { call: c, phase: 'enroute', start: abs(), arrive: null, hits: 0, reds: 0, q: null, notes: [] };
    tr.st = 'enroute'; planRoute(tr, c.a, null);
    if (tr.driver === 'you') { play('accept'); play('engine'); cam.follow = true; syncFollow(); if (isPhone()) setSheet(false); toast('🚨', `Rolling to a <b>${callTitle(c).toLowerCase()}</b>`, 'ETA ' + etaMin(tr, c.a) + 'm', ''); }
    dirty = true; save(); return true;
  }
  function arrive(tr) {
    const j = tr.job;
    if (tr.st === 'enroute') {
      j.arrive = abs(); j.phase = 'scene'; tr.st = 'scene'; tr.spd = 0;
      { const sg = segOf(tr); tr.x -= sg.uy * 5; tr.y += sg.ux * 5; }
      const late = Math.round(j.arrive - j.start - j.call.promise); j.late = Math.max(0, late);
      if (tr.driver === 'you') { play('horn'); buzz([30, 30, 30]); hookQueued = true; toast('📍', late > 0 ? `On scene, <b>${late}m late</b>` : '<b>On scene</b>, right on time', '', late > 0 ? 'bad' : 'good'); }
      else { tr.work = CT[j.call.type].work * (1.25 - skillOf(tr) * 0.1) * (1 - 0.15 * tr.upg.tools) * (1 - 0.06 * tr.upg.winch); }
    } else if (tr.st === 'towing') { j.phase = 'drop'; tr.st = 'drop'; tr.work = 6; tr.off = true; }
    else if (tr.st === 'return') { parkAtYard(tr); }
    dirty = true;
  }
  function skillOf(tr) { const d = S.crew.find((x) => x.id === tr.driver); return d ? d.skill : 2; }
  function afterScene(tr, q, notes) {
    const j = tr.job; j.q = q; j.notes = notes || [];
    if (CT[j.call.type].svc) return complete(tr);
    j.phase = 'towing'; tr.st = 'towing'; planRoute(tr, placeAnchor(j.call.dest), j.call.dest);
    if (tr.driver === 'you') toast('🪝', `Loaded. Haul it to <b>${PLACES[j.call.dest].name}</b>`, '', '');
    dirty = true; save();
  }
  function parkAtYard(tr) {
    const sl = TRUCK_SLOTS[tr.slot] || TRUCK_SLOTS[0];
    tr.st = 'idle'; tr.job = null; tr.pts = null; tr.off = true; tr.spd = 0; tr.rx = sl.x; tr.ry = sl.y; tr.x = sl.x; tr.y = sl.y; tr.ang = sl.ang;
    const T = TRUCKS[tr.type], need = T.tank - tr.fuel;
    if (need > 0.2) { const cost = need * fuelPrice(S.yard.fuel); spend(cost, 'fuel'); tr.fuel = T.tank; if (tr.driver === 'you') toast('⛽', `Fueled up at the yard (${need.toFixed(1)} gal)`, '−' + money(cost), ''); }
    dirty = true;
  }
  function goHome(tr) { tr.job = null; tr.st = 'return'; planRoute(tr, placeAnchor('yard'), 'yard'); dirty = true; }
  function complete(tr) {
    const j = tr.job, c = j.call, T = CT[c.type];
    const lines = [], add = (l, v, cls) => { lines.push({ l, v, cls }); return v; };
    let total = 0;
    total += add(T.svc ? 'Service call' : 'Hookup', Math.round(c.pay.base * c.pay.mult));
    if (c.pay.mile && c.pay.miles > 0.05) total += add(`Loaded miles (${c.pay.miles.toFixed(1)} mi × $${c.pay.mile.toFixed(2)})`, Math.round(c.pay.mile * c.pay.miles * c.pay.mult));
    if (c.pay.night) total += add('After-hours', Math.round(c.pay.night * c.pay.mult));
    if (c.pay.snow) total += add('Snow surcharge', Math.round(total * c.pay.snow));
    let stars = 5;
    if (j.late > 0) { stars -= Math.min(2.5, 0.6 + j.late / 14); if (c.src === 'cash') total += add(`Late discount (${j.late}m past ETA)`, -Math.round(total * 0.1), 'neg'); }
    const q = j.q == null ? 0.75 : j.q;
    if (q < 0.45) stars -= 1.3; else if (q < 0.65) stars -= 0.6; else if (q > 0.92) stars += 0.4;
    stars -= j.hits * 1 + j.reds * 0.4;
    stars = clamp(Math.round(stars), 1, 5);
    if (q < 0.35 && !T.svc) total += add('Damage claim (rough hookup)', -rint(120, 260), 'neg');
    if (stars === 5 && c.src === 'cash' && rnd() < 0.45) total += add('Tip', rint(10, 40), 'pos');
    for (const n of j.notes || []) lines.push({ l: '✓ ' + n, note: true });
    gain(total, 'rev'); S.today.jobs++;
    const xp = Math.round(T.xp * (0.5 + stars / 10));
    S.ratings.push(stars); if (S.ratings.length > 40) S.ratings.shift();
    S.stats.jobs++; if (T.svc) S.stats.svc++; else S.stats.tows++; if (stars === 5) S.stats.five++; S.stats.earned += Math.max(0, total);
    if (c.dest === 'yard') S.lot.push({ id: c.id, name: `${c.car.year} ${c.car.name}`, color: c.car.color, wreck: c.car.wreck, day: S.day, rate: c.storage || 45, rel: c.src === 'police' ? rint(2, 8) : rint(1, 5), src: c.src });
    const you = tr.driver === 'you';
    goHome(tr);
    addXp(xp);
    if (you) queue({ kind: 'receipt', title: callTitle(c), icon: T.icon, lines, total, stars, xp, quote: pick(QUOTES[stars]), src: c.src });
    else { const d = S.crew.find((x) => x.id === tr.driver); toast(T.icon, `<b>${d ? d.name : tr.name}</b> finished a ${T.label.toLowerCase()} ${'★'.repeat(stars)}`, '+' + money(total), 'good'); play('cash'); }
    dirty = true; save();
  }
  function gain(n, cat) { S.cash += n; if (n >= 0) S.today[cat || 'rev'] += n; else S.today.fines += -n; flashCash(n); }
  function spend(n, cat) { S.cash -= n; S.today[cat] = (S.today[cat] || 0) + n; flashCash(-n); }
  function rating() { return S.ratings.length ? S.ratings.reduce((a, b) => a + b, 0) / S.ratings.length : 5; }
  function lvlFor(xp) { let l = 1; while (l < XP_AT.length && xp >= XP_AT[l]) l++; if (l === XP_AT.length) l += Math.floor((xp - XP_AT[XP_AT.length - 1]) / 8000); return l; }
  function xpRange(l) { const n = XP_AT.length; if (l < n) return [XP_AT[l - 1], XP_AT[l]]; const last = XP_AT[n - 1]; return [last + (l - n) * 8000, last + (l - n + 1) * 8000]; }
  function addXp(x) {
    S.xp += x; const l = lvlFor(S.xp);
    while (S.level < l) { S.level++; queue({ kind: 'level', lvl: S.level }); }
  }

  // ---------- Economy: end of day ----------
  function endDay() {
    const d = S.today, lines = [];
    // storage, releases, lien sales (the lot is settled each night)
    const keep = [];
    for (const car of S.lot) {
      const days = S.day + 1 - car.day, acc = days * car.rate;
      if (days >= car.rel) { d.storage += acc + 50; S.cash += acc + 50; }
      else if (days >= 10) { const v = rint(300, 900); d.lien += v; S.cash += v; }
      else keep.push(car);
    }
    const released = S.lot.length - keep.length; S.lot = keep;
    for (const t of S.fleet) { d.ins += TRUCKS[t.type].ins; }
    for (const p of S.crew) d.wages += p.wage;
    d.upkeep += 60 + 25 * (S.yard.lot + S.yard.office + S.yard.shop + S.yard.fuel);
    S.cash -= d.ins + d.wages + d.upkeep;
    const accrued = S.lot.reduce((a, c) => a + (S.day + 1 - c.day) * c.rate, 0);
    lines.push({ l: `Jobs done (${d.jobs})`, v: d.rev, cls: 'pos' });
    if (d.storage) lines.push({ l: `Storage & release fees (${released} picked up)`, v: d.storage, cls: 'pos' });
    if (d.lien) lines.push({ l: 'Lien sales (unclaimed)', v: d.lien, cls: 'pos' });
    lines.push({ l: 'Fuel', v: -d.fuel, cls: 'neg' });
    if (d.repairs) lines.push({ l: 'Service & repairs', v: -d.repairs, cls: 'neg' });
    if (d.fines) lines.push({ l: 'Tickets, claims & fuel calls', v: -d.fines, cls: 'neg' });
    if (d.wages) lines.push({ l: `Driver wages (${S.crew.length})`, v: -d.wages, cls: 'neg' });
    lines.push({ l: `Insurance (${S.fleet.length} truck${S.fleet.length > 1 ? 's' : ''})`, v: -d.ins, cls: 'neg' });
    lines.push({ l: 'Yard upkeep', v: -d.upkeep, cls: 'neg' });
    if (accrued) lines.push({ l: `In your lot: ${S.lot.length} cars, ${money(accrued)} storage owed`, note: true });
    const net = d.rev + d.storage + d.lien - d.fuel - d.repairs - d.fines - d.wages - d.ins - d.upkeep;
    const rep = { kind: 'day', day: S.day, lines, net, wx: S.wxNext };
    S.day++; S.wx = S.wxNext; S.wxNext = rollWx(); S.today = blankDay(); S.hire = makeHires();
    for (const k of Object.keys(S.deals)) { S.deals[k].miss = 0; }
    queue(rep); save(); dirty = true;
  }

  // ---------- Modal queue ----------
  const MQ = [];
  function queue(m) { MQ.push(m); }
  const modalOpen = () => !!document.querySelector('.overlay:not(.hidden)');
  function pumpModals() {
    if (modalOpen()) return;
    if (hookQueued) { const tr = youTruck(); if (tr && tr.st === 'scene') { if (!uiBusy()) { hookQueued = false; startHook(tr); } return; } hookQueued = false; }
    const m = MQ.shift(); if (!m) return;
    if (m.kind === 'receipt') showReceipt(m); else if (m.kind === 'level') showLevel(m); else if (m.kind === 'day') showDay(m);
  }
  let lastInteract = 0;
  const uiBusy = () => performance.now() - lastInteract < 350; // don't yank a modal up mid-tap
  const youTruck = () => S && S.fleet.find((t) => t.driver === 'you');
  function show(id) { $(id).classList.remove('hidden'); const b = $(id).querySelector('.big-btn'); if (b) setTimeout(() => b.focus({ preventScroll: true }), 50); }
  function hide(id) { $(id).classList.add('hidden'); }

  function startHook(tr) {
    const c = tr.job.call, T = CT[c.type], TT = TRUCKS[tr.type];
    let kind = c.type;
    if (!T.svc && c.type !== 'semi') kind = 'tow';
    const bed = TT.bed === 'rotator' ? 'wheel-lift' : TT.bed;
    const steps = window.TowHook.plan(kind, bed, { winch: tr.upg.winch, tools: tr.upg.tools, photos: c.type === 'ppi', debris: c.type === 'accident', kind: c.car.kind });
    sfx.winch(false);
    window.TowHook.run({ title: callTitle(c), kicker: `${c.car.year} ${c.car.name} · ${TT.short}`, icon: T.icon, steps, car: c.car, truck: { type: tr.type, livery: tr.livery }, sfx: (k, a) => play(k, a), buzz },
      (res) => { if (tr.job && tr.st === 'scene') afterScene(tr, res.q, res.notes); });
  }

  // ---------- UI: HUD ----------
  const el = { cash: $('hud-cash'), delta: $('hud-delta'), day: $('hud-day'), time: $('hud-time'), wx: $('hud-wx'), level: $('hud-level'), xp: $('hud-xp'), stars: $('hud-stars'), badge: $('badge-calls'), goal: $('goal-text'), panel: $('panel'), sheet: $('sheet') };
  function fmtTime(m) { const h = Math.floor(m / 60) % 24, mm = Math.floor(m % 60), ap = h >= 12 ? 'PM' : 'AM', hh = h % 12 || 12; return `${hh}:${String(mm).padStart(2, '0')} ${ap}`; }
  let shownCash = null;
  function hud() {
    if (shownCash == null) shownCash = S.cash; shownCash = Math.abs(S.cash - shownCash) < 1 ? S.cash : lerp(shownCash, S.cash, 0.18);
    el.cash.textContent = money(shownCash); el.cash.classList.toggle('neg', S.cash < 0);
    el.day.textContent = 'Day ' + S.day; el.time.textContent = fmtTime(S.min); el.wx.textContent = WX[S.wx][0]; el.wx.title = WX[S.wx][1];
    el.level.textContent = S.level; const [lo, hi] = xpRange(S.level); el.xp.style.strokeDashoffset = String(94.25 * (1 - clamp((S.xp - lo) / (hi - lo), 0, 1)));
    el.stars.textContent = '★ ' + rating().toFixed(1);
    const n = S.calls.length; el.badge.textContent = n; el.badge.classList.toggle('zero', n === 0);
  }
  function flashCash(n) { if (!n) return; el.delta.textContent = (n > 0 ? '+' : '−') + money(Math.abs(n)).replace('−', ''); el.delta.className = 'delta show ' + (n > 0 ? 'up' : 'down'); void el.delta.offsetWidth; }
  function bumpBadge() { el.badge.classList.remove('bump'); void el.badge.offsetWidth; el.badge.classList.add('bump'); }
  const GOALS = [
    [(s) => s.stats.jobs >= 1, 'Send your wrecker to a call on the Dispatch board'],
    [(s) => s.stats.jobs >= 3, 'Finish 3 jobs'],
    [(s) => s.level >= 2, 'Reach level 2'],
    [(s) => s.fleet.some((t) => t.type === 'rollback'), 'Buy a flatbed rollback (Fleet)'],
    [(s) => s.crew.length >= 1, 'Hire your first driver (Fleet)'],
    [(s) => Object.values(s.deals).some((d) => d.on), 'Sign a contract (Deals)'],
    [(s) => s.yard.lot >= 1, 'Expand your impound lot (Yard)'],
    [(s) => s.level >= 3, 'Reach level 3: police rotation'],
    [(s) => s.fleet.some((t) => t.type === 'medium'), 'Buy a medium-duty wrecker'],
    [(s) => s.level >= 5, 'Reach level 5'],
    [(s) => s.fleet.some((t) => t.type === 'rotator'), 'Buy a heavy rotator'],
    [(s) => s.stats.earned >= 250000, 'Earn $250,000 lifetime'],
  ];
  let lastGoal = '';
  function goal() {
    const gl = GOALS.find(([ok]) => !ok(S)); const txt = gl ? gl[1] : '🏆 Towing empire. Keep it rolling!';
    if (txt !== lastGoal) { el.goal.textContent = txt; if (lastGoal) { const b = $('goal'); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); play('good'); } lastGoal = txt; }
  }

  // ---------- Toasts ----------
  function toast(ico, html, amt, cls) {
    const box = $('toasts'), t = document.createElement('div');
    t.className = 'toast ' + (cls || ''); t.innerHTML = `<span class="t-ico">${ico}</span><span>${html}</span>${amt ? `<span class="t-amt">${amt}</span>` : ''}`;
    box.prepend(t); while (box.children.length > 3) box.lastChild.remove();
    $('sr').textContent = t.textContent;
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, 3200);
  }

  // ---------- UI: sheet panels ----------
  let dirty = true, lastSig = '', selCall = null; const seenCards = new Set();
  const isPhone = () => innerWidth < 900;
  function setSheet(open) { el.sheet.dataset.open = open ? '1' : '0'; $('app').classList.toggle('sheet-open', !!open && isPhone()); }
  function setTab(t, boot) {
    if (!boot && S.tab === t && isPhone()) { setSheet(el.sheet.dataset.open !== '1'); return; }
    S.tab = t; setSheet(true); dirty = true;
    document.querySelectorAll('.tabs button').forEach((b) => { const on = b.dataset.tab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    el.panel.scrollTop = 0; renderPanel(true);
  }
  function sigOf() {
    const t = S.tab, money = t !== 'dispatch';
    const f = S.fleet.map((x) => [x.id, x.st, x.driver, x.type, x.upg.engine, x.upg.winch, x.upg.tools, x.upg.dollies, money ? Math.round(x.wear * 20) : '', x.fuel < 1.5 ? 'dry' : ''].join(':')).join('|');
    const c = S.calls.map((x) => x.id).join(',');
    const afford = money ? Math.floor(S.cash / 100) : '';
    return [t, c, f, S.crew.length, money ? S.hire.map((h) => h.id).join(',') : '', JSON.stringify(S.deals), JSON.stringify(S.yard), S.lot.length, S.level, S.auto, afford, selCall, S.day, t === 'dispatch' ? lotUsed() >= lotCap() : ''].join('#');
  }
  function renderPanel(force) {
    const sig = sigOf(); if (!force && sig === lastSig) return; lastSig = sig;
    const st = el.panel.scrollTop;
    el.panel.innerHTML = S.tab === 'dispatch' ? pDispatch() : S.tab === 'fleet' ? pFleet() : S.tab === 'yard' ? pYard() : pDeals();
    for (const n of el.panel.querySelectorAll('.cardx')) { const k = S.tab + ':' + (n.dataset.call || n.dataset.truck || n.querySelector('[data-act]')?.dataset.k || ''); if (!seenCards.has(k)) { seenCards.add(k); n.classList.add('enter'); } }
    el.panel.scrollTop = st; etaTick = 0; live();
  }
  const tag = (txt, cls = '') => `<span class="tag ${cls}">${txt}</span>`;
  function pDispatch() {
    let h = `<div class="sec"><h3>Incoming calls</h3><button class="toggle ${S.auto ? 'on' : ''}" data-act="auto" aria-pressed="${S.auto}" title="Crew trucks take matching calls on their own">Crew auto-dispatch <i></i></button></div>`;
    if (!S.calls.length) h += `<div class="empty">📟 Quiet right now. Calls come in all day and night${S.wx === 'snow' ? ', and snow keeps the phone ringing' : ''}.</div>`;
    const sorted = S.calls.slice().sort((a, b) => a.exp - b.exp);
    for (const c of sorted) {
      const T = CT[c.type], s = SRC[c.src], dist = districtOf(c);
      const reasons = {};
      const rows = S.fleet.map((tr) => {
        const w = why(tr, c), you = tr.driver === 'you', d = S.crew.find((x) => x.id === tr.driver);
        if (w && S.fleet.length > 2) { reasons[w] = (reasons[w] || 0) + 1; return ''; }
        const who = you ? 'You' : d ? d.name.split(' ')[0] : 'no driver';
        return `<button class="btn ${w ? '' : you ? 'primary' : 'cyan'}" data-act="send" data-call="${c.id}" data-truck="${tr.id}" ${w ? 'disabled' : ''}><span>${you ? '🧑‍🔧' : '🚛'} ${esc(tr.name)} · ${esc(TRUCKS[tr.type].short)} · ${esc(who)}</span><em data-eta="${c.id}:${tr.id}">${w ? esc(w) : 'ETA …'}</em></button>`;
      }).join('') + (Object.keys(reasons).length ? `<p class="note pick-note">${Object.entries(reasons).map(([r, n]) => `${esc(r)}: ${n}`).join(' · ')}</p>` : '');
      h += `<article class="cardx call ${selCall === c.id ? 'sel' : ''}" data-call="${c.id}" style="--ring:${T.color}">
        <div class="c-top"><span class="c-ico">${T.icon}</span><div class="c-main"><div class="c-title"><span>${esc(callTitle(c))}</span></div><div class="c-sub">${esc(carLine(c))}</div></div>
        <div class="c-pay"><b>${money(c.pay.est)}</b><small>${c.dest ? c.pay.miles.toFixed(1) + ' mi haul' : 'on-site'}</small></div></div>
        <div class="tags">${tag(s[0] + ' ' + s[1], s[2])}${tag('📍 ' + DISTRICTS[dist].name)}${c.dest ? tag('➜ ' + PLACES[c.dest].short, c.dest === 'yard' ? 'pink' : '') : ''}${c.needsFlat ? tag(c.car.ev ? '⚡ EV: flatbed' : c.severe ? '🚫 not rollable' : 'AWD: flatbed', 'gold') : ''}${tag('⏱ wants you ≤' + c.promise + 'm', 'cyan')}${c.storage ? tag('🅿️ ' + money(c.storage) + '/day storage', 'green') : ''}</div>
        <div class="timer-bar"><i data-exp="${c.id}"></i></div>
        <div class="pick">${rows}</div>
        <div class="c-actions"><button class="btn small" data-act="locate" data-call="${c.id}">📍 Show on map</button><button class="btn small" data-act="decline" data-call="${c.id}">Decline</button></div>
      </article>`;
    }
    const busy = S.fleet.filter((t) => t.st !== 'idle');
    h += `<div class="sec"><h3>Your trucks</h3><span class="lbl">${S.fleet.length - busy.length} of ${S.fleet.length} at the yard</span></div>`;
    for (const t of S.fleet) h += jobCard(t);
    return h;
  }
  function statusText(t) {
    const j = t.job;
    if (t.st === 'idle') return 'At the yard, ready';
    if (t.st === 'return') return 'Heading back to the yard';
    if (!j) return '…';
    const T = CT[j.call.type];
    if (t.st === 'enroute') return `En route: ${T.label.toLowerCase()}`;
    if (t.st === 'scene') return t.driver === 'you' ? 'On scene: your hookup' : `On scene: ${T.svc ? 'working' : 'hooking up'}`;
    if (t.st === 'towing') return `Towing to ${PLACES[j.call.dest].short}`;
    if (t.st === 'drop') return `Dropping at ${PLACES[j.call.dest].short}`;
    return t.st;
  }
  function jobCard(t) {
    const d = S.crew.find((x) => x.id === t.driver), who = t.driver === 'you' ? 'You' : d ? d.name : 'No driver';
    return `<article class="cardx job" data-truck="${t.id}"><div class="c-top">${truckArt(t)}<div class="c-main"><div class="c-title"><span>${esc(t.name)} · ${esc(who)}</span></div><div class="c-sub" data-status="${t.id}">${esc(statusText(t))}</div></div>
      ${t.st !== 'idle' ? `<button class="btn small" data-act="track" data-truck="${t.id}">🎯</button>` : ''}</div>
      <div class="bars"><span>⛽</span><div class="bar fuel"><i data-fuel="${t.id}" style="width:${(t.fuel / TRUCKS[t.type].tank) * 100}%"></i></div><b data-fueltxt="${t.id}">${Math.round((t.fuel / TRUCKS[t.type].tank) * 100)}%</b></div></article>`;
  }
  function truckArt(t) { return `<canvas class="truck-art" data-art="${t.type}" data-livery="${t.livery}" width="128" height="80" aria-hidden="true"></canvas>`; }
  function pFleet() {
    let h = `<div class="sec"><h3>Your fleet (${S.fleet.length}/6)</h3><span class="lbl">${S.crew.length} driver${S.crew.length === 1 ? '' : 's'}</span></div>`;
    for (const t of S.fleet) {
      const T = TRUCKS[t.type], d = S.crew.find((x) => x.id === t.driver), atYard = t.st === 'idle';
      const svcCost = serviceCost(t);
      const upg = Object.entries(TUPG).filter(([k]) => k !== 'dollies' || (T.bed === 'wheel-lift' && T.cls < 3)).map(([k, U]) => {
        const lv = t.upg[k], max = U.cost.length, cost = U.cost[lv];
        return `<button class="btn" data-act="tupg" data-truck="${t.id}" data-k="${k}" ${lv >= max || S.cash < cost ? 'disabled' : ''}>${U.icon} ${U.name} <span class="pips">${'●'.repeat(lv)}${'○'.repeat(max - lv)}</span><small>${lv >= max ? 'Maxed' : money(cost) + ' · ' + U.desc}</small></button>`;
      }).join('');
      const you = youTruck();
      const canSwap = t.driver !== 'you' && atYard && you && you.st === 'idle';
      h += `<article class="cardx" data-truck="${t.id}"><div class="c-top">${truckArt(t)}<div class="c-main"><div class="c-title"><span>${esc(t.name)} · ${esc(T.short)}</span></div><div class="c-sub">${t.driver === 'you' ? '🧑‍🔧 You drive this one' : d ? `👷 ${esc(d.name)} ${'★'.repeat(d.skill)}` : '⚠️ No driver'} · <span data-status="${t.id}">${esc(statusText(t))}</span></div></div></div>
        <div class="bars"><span>⛽</span><div class="bar fuel"><i data-fuel="${t.id}" style="width:${(t.fuel / T.tank) * 100}%"></i></div><b data-fueltxt="${t.id}">${Math.round((t.fuel / T.tank) * 100)}%</b>
        <span>🔧</span><div class="bar wear"><i style="width:${t.wear * 100}%"></i></div><b>${Math.round(t.wear * 100)}% wear</b></div>
        <div class="upg">${upg}</div>
        <div class="c-actions"><button class="btn" data-act="service" data-truck="${t.id}" ${!atYard || t.wear < 0.02 || S.cash < svcCost ? 'disabled' : ''}>🔧 Service ${t.wear < 0.02 ? '(fresh)' : money(svcCost)}${!atYard ? '<small>at the yard</small>' : ''}</button>
        ${canSwap ? `<button class="btn" data-act="swap" data-truck="${t.id}">🧑‍🔧 Drive this one</button>` : ''}
        ${d && atYard ? `<button class="btn small" data-act="fire" data-truck="${t.id}">Let ${esc(d.name.split(' ')[0])} go</button>` : ''}</div>
      </article>`;
    }
    h += `<div class="sec"><h3>Truck dealer</h3><span class="lbl">play money</span></div>`;
    for (const [k, T] of Object.entries(TRUCKS)) {
      const locked = T.lvl > S.level, full = S.fleet.length >= 6;
      h += `<article class="cardx ${locked ? 'locked' : ''}"><div class="c-top">${truckArt({ type: k, livery: T.livery })}<div class="c-main"><div class="c-title"><span>${esc(T.name)}</span></div><div class="c-sub" style="white-space:normal">${esc(T.desc)}</div></div><div class="c-pay"><b>${money(T.price)}</b><small>${T.mpg} mpg · ${money(T.ins)}/day ins.</small></div></div>
        <div class="c-actions"><button class="btn ${locked ? '' : 'primary'}" data-act="buy" data-k="${k}" ${locked || full || S.cash < T.price ? 'disabled' : ''}>${locked ? '🔒 Level ' + T.lvl : full ? 'Yard is full (6 stalls)' : S.cash < T.price ? 'Need ' + money(T.price - S.cash) + ' more' : 'Buy ' + T.short}</button></div></article>`;
    }
    h += `<div class="sec"><h3>Hire drivers</h3><span class="lbl">new faces daily</span></div>`;
    if (S.level < 2) h += `<div class="empty">🔒 Drivers unlock at level 2. They take calls for the trucks you're not driving.</div>`;
    else {
      const open = S.fleet.filter((t) => !t.driver).length;
      if (!open) h += `<p class="note">Every truck has a driver. Buy another truck to hire more.</p>`;
      for (const p of S.hire) h += `<article class="cardx"><div class="c-top"><span class="c-ico">👷</span><div class="c-main"><div class="c-title"><span>${esc(p.name)}</span> <span style="color:var(--gold)">${'★'.repeat(p.skill)}${'☆'.repeat(3 - p.skill)}</span></div><div class="c-sub">${p.skill === 3 ? 'Veteran operator, careful hookups' : p.skill === 2 ? 'Solid, a few years on the road' : 'Green but hungry'} · ${money(p.wage)}/day</div></div>
        <button class="btn small ${open ? 'primary' : ''}" data-act="hire" data-id="${p.id}" ${!open || S.cash < p.fee ? 'disabled' : ''}>Hire ${money(p.fee)}</button></div></article>`;
    }
    return h;
  }
  function serviceCost(t) { const f = { wrecker: 1, rollback: 1.2, medium: 1.8, rotator: 3 }[t.type]; return Math.round(t.wear * 100 * 14 * f * (1 - 0.2 * S.yard.shop)); }
  function pYard() {
    const cap = lotCap(), used = S.lot.length;
    let h = `<div class="sec"><h3>Impound lot (${used}/${cap})</h3><span class="lbl">settles nightly</span></div>`;
    h += `<p class="note">Police impounds, crash cars and private-property tows sit here and earn storage every day until the owner pays (+ $50 release fee). Unclaimed after 10 days: lien sale.</p><div class="lot">`;
    for (let k = 0; k < cap; k++) {
      const c = S.lot[k];
      if (!c) { h += `<div class="lot-slot free">open</div>`; continue; }
      const days = S.day - c.day;
      h += `<div class="lot-slot" style="box-shadow:inset 3px 0 0 ${c.color}"><b>${esc(c.name)}</b>${SRC[c.src] ? SRC[c.src][0] : ''} ${days}d · <span class="money">${money(Math.max(1, days) * c.rate)}</span></div>`;
    }
    h += `</div><div class="sec"><h3>Yard upgrades</h3></div>`;
    for (const [k, Y] of Object.entries(YARD)) {
      const lv = S.yard[k], max = Y.cost.length - 1, cost = Y.cost[lv + 1];
      h += `<article class="cardx"><div class="c-top"><span class="c-ico">${Y.icon}</span><div class="c-main"><div class="c-title"><span>${Y.name}</span> <span class="pips">${'●'.repeat(lv)}${'○'.repeat(max - lv)}</span></div><div class="c-sub">Now: ${esc(Y.desc(lv))}${lv < max ? ' → ' + esc(Y.desc(lv + 1)) : ''}</div></div>
        <button class="btn small ${lv < max ? 'primary' : ''}" data-act="yupg" data-k="${k}" ${lv >= max || S.cash < cost ? 'disabled' : ''}>${lv >= max ? 'Maxed' : money(cost)}</button></div></article>`;
    }
    return h;
  }
  function pDeals() {
    let h = `<div class="sec"><h3>Contracts</h3><span class="lbl">rating ★ ${rating().toFixed(1)}</span></div><p class="note">Contracts bring steady calls of one kind. They want a good rating and a fast answer.</p>`;
    for (const [k, D] of Object.entries(DEALS)) {
      const on = S.deals[k] && S.deals[k].on, susp = on && S.deals[k].susp === S.day;
      const lockLvl = D.lvl > S.level, lockRate = rating() < D.rating, lockNeed = D.needs && !S.fleet.some((t) => t.type === D.needs);
      const why = lockLvl ? `🔒 Level ${D.lvl}` : lockRate ? `Needs ★ ${D.rating.toFixed(1)}+` : lockNeed ? 'Needs a rotator' : S.cash < D.fee ? `Need ${money(D.fee)}` : '';
      h += `<article class="cardx ${lockLvl ? 'locked' : ''} ${on ? 'sel' : ''}"><div class="c-top"><span class="c-ico">${D.icon}</span><div class="c-main"><div class="c-title"><span>${esc(D.name)}</span></div><div class="c-sub" style="white-space:normal">${esc(D.desc)}</div></div></div>
        <div class="tags">${on ? tag(susp ? '⏸ Off the list today' : '✅ Active', susp ? 'red' : 'green') : ''}${D.fee ? tag('Sign-on ' + money(D.fee), 'gold') : tag('Free to join', 'green')}${D.rating ? tag('★ ' + D.rating.toFixed(1) + '+', 'cyan') : ''}${on && S.deals[k].miss ? tag(S.deals[k].miss + ' missed today', 'red') : ''}</div>
        <div class="c-actions">${on ? `<button class="btn small" data-act="unsign" data-k="${k}">Cancel contract</button>` : `<button class="btn primary" data-act="sign" data-k="${k}" ${why ? 'disabled' : ''}>${why || 'Sign contract' + (D.fee ? ' · ' + money(D.fee) : '')}</button>`}</div></article>`;
    }
    return h;
  }
  // Live values inside the panel (no re-render).
  let etaTick = 0;
  function live() {
    for (const i of el.panel.querySelectorAll('[data-exp]')) { const c = S.calls.find((x) => x.id === +i.dataset.exp); if (!c) continue; const f = clamp((c.exp - abs()) / c.life, 0, 1); i.style.width = f * 100 + '%'; i.classList.toggle('low', f < 0.25); }
    for (const s of el.panel.querySelectorAll('[data-status]')) { const t = S.fleet.find((x) => x.id === +s.dataset.status); if (t) s.textContent = statusText(t); }
    for (const f of el.panel.querySelectorAll('[data-fuel]')) { const t = S.fleet.find((x) => x.id === +f.dataset.fuel); if (t) f.style.width = (t.fuel / TRUCKS[t.type].tank) * 100 + '%'; }
    for (const f of el.panel.querySelectorAll('[data-fueltxt]')) { const t = S.fleet.find((x) => x.id === +f.dataset.fueltxt); if (t) f.textContent = Math.round((t.fuel / TRUCKS[t.type].tank) * 100) + '%'; }
    if (performance.now() - etaTick > 1000) {
      etaTick = performance.now();
      for (const e of el.panel.querySelectorAll('[data-eta]')) {
        const [cid, tid] = e.dataset.eta.split(':').map(Number), c = S.calls.find((x) => x.id === cid), t = S.fleet.find((x) => x.id === tid);
        if (!c || !t || why(t, c)) continue; const m = etaMin(t, c.a); e.textContent = `ETA ${m}m${m > c.promise ? ' · late' : ''}`;
      }
    }
    for (const cv of el.panel.querySelectorAll('canvas[data-art]:not([data-drawn])')) drawArt(cv);
  }
  function drawArt(cv) {
    const x = cv.getContext('2d'); cv.dataset.drawn = '1'; x.clearRect(0, 0, 128, 80);
    const gr = x.createRadialGradient(64, 40, 4, 64, 40, 60); gr.addColorStop(0, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 80);
    x.save(); x.translate(64, 40); const L = (C.TRUCK_DIMS[cv.dataset.art] || [40])[0]; x.scale(100 / (L + 14), 100 / (L + 14)); C.drawTruck(x, cv.dataset.art, cv.dataset.livery, 0, { beacon: false }); x.restore();
  }

  // ---------- Actions ----------
  function onPanelClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    lastInteract = performance.now();
    const act = b.dataset.act, tr = S.fleet.find((t) => t.id === +b.dataset.truck), c = S.calls.find((x) => x.id === +b.dataset.call);
    play('click');
    if (act === 'send' && c && tr) { if (!assign(c, tr)) toast('⚠️', why(tr, c) || 'Can\'t send that truck', '', 'bad'); }
    else if (act === 'decline' && c) { S.calls = S.calls.filter((x) => x.id !== c.id); missed(c, true); }
    else if (act === 'locate' && c) { cam.follow = false; syncFollow(); cam.tx = c.x; cam.ty = c.y; selCall = c.id; if (isPhone()) setSheet(false); }
    else if (act === 'track' && tr) { cam.followId = tr.id; cam.follow = true; syncFollow(); if (isPhone()) setSheet(false); }
    else if (act === 'auto') S.auto = !S.auto;
    else if (act === 'tupg' && tr) { const U = TUPG[b.dataset.k], lv = tr.upg[b.dataset.k], cost = U.cost[lv]; if (cost != null && S.cash >= cost) { spend(cost, 'repairs'); S.today.repairs -= cost; tr.upg[b.dataset.k]++; play('cash'); toast(U.icon, `<b>${U.name}</b> installed on ${esc(tr.name)}`, '−' + money(cost), ''); } }
    else if (act === 'service' && tr) { const cost = serviceCost(tr); if (S.cash >= cost) { spend(cost, 'repairs'); tr.wear = 0; play('ratchet'); toast('🔧', `${esc(tr.name)} serviced: fresh fluids, brakes, tires`, '−' + money(cost), ''); } }
    else if (act === 'swap' && tr) { const you = youTruck(); if (you && you.st === 'idle' && tr.st === 'idle') { const d = tr.driver; tr.driver = 'you'; you.driver = d || null; cam.followId = null; toast('🧑‍🔧', `You're now driving <b>${esc(tr.name)}</b>`, '', ''); } }
    else if (act === 'fire' && tr) { const d = S.crew.find((x) => x.id === tr.driver); if (d && tr.st === 'idle') { S.crew = S.crew.filter((x) => x !== d); tr.driver = null; toast('👋', `${esc(d.name)} moved on`, '', ''); } }
    else if (act === 'buy') { const k = b.dataset.k, T = TRUCKS[k]; if (S.cash >= T.price && S.fleet.length < 6 && T.lvl <= S.level) { spend(T.price, 'repairs'); S.today.repairs -= T.price; const t = mkTruck(k, null); S.fleet.push(t); play('level'); confetti(); toast('🚛', `<b>${T.name}</b> is in the yard. ${S.level >= 2 ? 'Hire a driver for it, or hop in yourself.' : 'Hop in from the Fleet tab.'}`, '−' + money(T.price), 'good'); } }
    else if (act === 'hire') { const p = S.hire.find((x) => x.id === +b.dataset.id), t = S.fleet.find((x) => !x.driver); if (p && t && S.cash >= p.fee) { spend(p.fee, 'wages'); S.today.wages -= p.fee; S.crew.push(p); S.hire = S.hire.filter((x) => x !== p); t.driver = p.id; play('good'); toast('👷', `<b>${esc(p.name)}</b> hired for ${esc(t.name)}`, '−' + money(p.fee), 'good'); } }
    else if (act === 'yupg') { const k = b.dataset.k, Y = YARD[k], cost = Y.cost[S.yard[k] + 1]; if (cost != null && S.cash >= cost) { spend(cost, 'repairs'); S.today.repairs -= cost; S.yard[k]++; play('cash'); toast(Y.icon, `<b>${Y.name}</b> upgraded: ${esc(Y.desc(S.yard[k]))}`, '−' + money(cost), 'good'); } }
    else if (act === 'sign') { const k = b.dataset.k, D = DEALS[k]; if (S.cash >= D.fee) { if (D.fee) { spend(D.fee, 'repairs'); S.today.repairs -= D.fee; } S.deals[k] = { on: true, miss: 0, susp: 0 }; play('level'); toast(D.icon, `<b>${D.name}</b> signed`, D.fee ? '−' + money(D.fee) : '', 'good'); } }
    else if (act === 'unsign') { const k = b.dataset.k; if (S.deals[k]) S.deals[k].on = false; }
    dirty = true; renderPanel(true); save();
  }
  function missed(c, declined) {
    const key = c.src === 'police' ? 'police' : c.src === 'motor' ? 'motor' : c.src === 'property' ? 'property' : c.src === 'state' ? 'highway' : null;
    if (key && S.deals[key] && S.deals[key].on) {
      S.deals[key].miss = (S.deals[key].miss || 0) + 1;
      if (key === 'police' && S.deals[key].miss >= 3 && S.deals[key].susp !== S.day) { S.deals[key].susp = S.day; toast('🚓', 'Dropped from the police rotation until tomorrow (3 missed calls)', '', 'bad'); play('bad'); }
    }
    if (!declined) toast('📵', `Missed: ${CT[c.type].label.toLowerCase()} went to another company`, '', 'bad');
    dirty = true;
  }

  // ---------- Overlays ----------
  function showReceipt(m) {
    $('rc-kicker').textContent = (m.src === 'cash' ? '💵 Paid on the spot' : SRC[m.src][0] + ' Billed to ' + SRC[m.src][1].toLowerCase()) ;
    $('rc-title').textContent = m.icon + ' ' + m.title;
    const st = $('rc-stars'); st.innerHTML = [1, 2, 3, 4, 5].map(() => '<i>⭐</i>').join(''); st.setAttribute('aria-label', m.stars + ' of 5 stars');
    [...st.children].forEach((s, k) => { if (k < m.stars) setTimeout(() => { s.classList.add('on'); if (k === m.stars - 1) play(m.stars >= 4 ? 'good' : 'bad'); }, reduced() ? 0 : 250 + k * 140); });
    $('rc-quote').textContent = '“' + m.quote + '”';
    $('rc-lines').innerHTML = m.lines.map((l) => l.note ? `<li class="note">${esc(l.l)}</li>` : `<li class="${l.cls || ''}"><span>${esc(l.l)}</span><b>${l.v < 0 ? '−' + money(-l.v) : money(l.v)}</b></li>`).join('');
    const tt = $('rc-total'); tt.classList.toggle('neg', m.total < 0); countUp(tt, m.total);
    $('rc-xp').textContent = `+${m.xp} XP`;
    show('ov-receipt'); play('cash'); buzz([20, 40, 20]); if (m.stars === 5) confetti(40);
  }
  function countUp(node, to) { if (reduced()) { node.textContent = money(to); return; } const t0 = performance.now(); const f = (t) => { const k = Math.min(1, (t - t0) / 700); node.textContent = money(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }
  function showLevel(m) {
    $('lv-num').textContent = m.lvl; $('lv-title').textContent = m.lvl >= 5 ? 'Heavy-duty operator' : m.lvl >= 3 ? 'Rising in the rotation' : 'Word is getting around';
    const list = UNLOCKS[m.lvl] || ['📈 More calls and bigger tips'];
    $('lv-list').innerHTML = list.map((x) => `<li>${esc(x)}</li>`).join('');
    show('ov-level'); play('level'); buzz([30, 50, 30, 50, 60]); confetti(120);
  }
  function showDay(m) {
    $('dy-title').textContent = `Day ${m.day} report`;
    $('dy-lines').innerHTML = m.lines.map((l) => l.note ? `<li class="note">${esc(l.l)}</li>` : `<li class="${l.cls || ''}"><span>${esc(l.l)}</span><b>${l.v < 0 ? '−' + money(-l.v) : money(l.v)}</b></li>`).join('');
    const n = $('dy-net'); n.textContent = money(m.net); n.classList.toggle('neg', m.net < 0);
    $('dy-wx').textContent = `Today's weather: ${WX[m.wx][0]} ${WX[m.wx][1]}${m.wx === 'snow' ? ': expect a busy one. Cold batteries, ditches, fender-benders.' : m.wx === 'rain' ? ': more fender-benders.' : '.'}`;
    $('dy-ok').textContent = `Start day ${m.day + 1}`;
    show('ov-day'); play('good');
  }
  function confirmBox(title, text, yes) { $('cf-title').textContent = title; $('cf-text').textContent = text; show('ov-confirm'); $('cf-yes').onclick = () => { hide('ov-confirm'); yes(); }; $('cf-no').onclick = () => hide('ov-confirm'); }
  function showMenu() {
    $('mn-company').textContent = S.name;
    const st = [['Day', S.day], ['Level', S.level], ['Jobs done', S.stats.jobs], ['Rating', '★ ' + rating().toFixed(1)], ['Lifetime earned', money(S.stats.earned)], ['Miles', Math.round(S.stats.miles).toLocaleString()], ['5-star jobs', S.stats.five], ['Tickets', S.stats.tickets]];
    $('mn-stats').innerHTML = st.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
    show('ov-menu');
  }

  // ---------- FX (confetti) ----------
  const fx = $('fx'), fg = fx.getContext('2d'); let parts = [];
  function sizeFx() { fx.width = innerWidth * DPR; fx.height = innerHeight * DPR; }
  function confetti(n = 90) { if (reduced()) return; const cols = ['#ff6fb5', '#57d8ff', '#ffcf64', '#a78bfa', '#5cf2b0', '#fff']; for (let i = 0; i < n; i++) parts.push({ x: rnd() * innerWidth, y: -20 - rnd() * 200, vx: (rnd() - 0.5) * 80, vy: 80 + rnd() * 160, life: 2.2 + rnd(), t: 0, s: 5 + rnd() * 5, c: cols[i % cols.length], r: rnd() * 6, sp: (rnd() - 0.5) * 10 }); }
  function drawFx(dt) {
    if (!parts.length) { if (fx._d) { fg.clearRect(0, 0, fx.width, fx.height); fx._d = false; } return; }
    fx._d = true; fg.setTransform(DPR, 0, 0, DPR, 0, 0); fg.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => (p.t += dt) < p.life);
    for (const p of parts) { p.vy += 60 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.sp * dt; fg.globalAlpha = 1 - p.t / p.life; fg.fillStyle = p.c; fg.save(); fg.translate(p.x, p.y); fg.rotate(p.r); fg.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); fg.restore(); }
    fg.globalAlpha = 1;
  }

  // ---------- Drive controls ----------
  const ctl = { gas: false, brake: false };
  function syncFollow() { $('btn-follow').setAttribute('aria-pressed', String(cam.follow)); }
  function setDriveMode(m) { S.drive = m; $('d-auto').classList.toggle('on', m === 'auto'); $('d-man').classList.toggle('on', m === 'manual'); $('d-auto').setAttribute('aria-pressed', String(m === 'auto')); $('d-man').setAttribute('aria-pressed', String(m === 'manual')); if (m === 'manual' && isPhone()) setSheet(false); }
  function nextTurn(tr) {
    // first node ahead where the route changes direction
    if (!tr.pts) return null;
    let s = segOf(tr), dist = s.len - tr.d;
    for (let k = tr.seg + 1; k < tr.pts.length - 1; k++) {
      const a = tr.pts[k], b = tr.pts[k + 1], ux = b.x - a.x, uy = b.y - a.y, l = Math.hypot(ux, uy) || 1;
      if (a.off || b.off) return { dir: 'arrive', dist: dist + (k < tr.pts.length - 2 ? 0 : 0) };
      const cross = s.ux * (uy / l) - s.uy * (ux / l), dot = s.ux * (ux / l) + s.uy * (uy / l);
      if (dot < 0.9) return { dir: dot < -0.5 ? 'u' : cross > 0 ? 'R' : 'L', dist, node: a.n };
      dist += l;
    }
    return { dir: 'arrive', dist: pathRemain(tr) };
  }
  function pathRemain(tr) { if (!tr.pts) return 0; let r = segOf(tr).len - tr.d; for (let k = tr.seg + 1; k < tr.pts.length - 1; k++) r += Math.hypot(tr.pts[k + 1].x - tr.pts[k].x, tr.pts[k + 1].y - tr.pts[k].y); return r; }
  function manualTurn(tr, p) {
    // at node p: if the driver queued a turn, take it and let the GPS recalculate
    if (!tr.turn || !p.n) return;
    const s = segOf(tr); // segment we just entered is from p
    const prevDir = tr._lastDir || { ux: s.ux, uy: s.uy };
    const d = tr.turn === 'L' ? [prevDir.uy, -prevDir.ux] : [-prevDir.uy, prevDir.ux];
    const nx = [p.n[0] + Math.round(d[0]), p.n[1] + Math.round(d[1])];
    tr.turn = null; syncTurnBtns();
    if (!C.inb(nx[0], nx[1])) return;
    const dest = tr.dest, r = C.route(C.nodeAnchor(nx), dest.A);
    let pts = [{ x: p.x, y: p.y, n: p.n }, { x: nx[0] * SP, y: nx[1] * SP, n: nx }].concat(r.pts.slice(1));
    if (dest.place) { const P = PLACES[dest.place], end = dest.place === 'yard' ? TRUCK_SLOTS[tr.slot] : P.spot; pts.push({ x: P.gate.x, y: P.gate.y, off: 1 }, { x: end.x, y: end.y, off: 1 }); }
    if (pts.length > 2 && pts[2].x === pts[1].x && pts[2].y === pts[1].y) pts.splice(2, 1);
    tr.pts = pts; tr.seg = 0; tr.d = 0; tr.f = segFactor(tr);
    toast('🧭', 'Recalculating…', '', '');
  }
  function syncTurnBtns() { const tr = youTruck(); $('d-left').classList.toggle('queued', !!tr && tr.turn === 'L'); $('d-right').classList.toggle('queued', !!tr && tr.turn === 'R'); }
  function driveHud() {
    const tr = youTruck(), box = $('drive');
    const moving = tr && ['enroute', 'towing', 'return'].includes(tr.st), scene = tr && tr.st === 'scene';
    box.classList.toggle('hidden', !(moving || scene) || modalOpen());
    if (!tr || !(moving || scene)) return;
    $('d-hook').classList.toggle('hidden', !scene || window.TowHook.isOpen());
    $('d-pedals').classList.toggle('hidden', !(moving && S.drive === 'manual'));
    if (scene) { $('d-step').textContent = 'On scene'; $('d-eta').textContent = 'Tap to start the work'; $('d-arrow').textContent = '🪝'; return; }
    const nt = nextTurn(tr), mi = ((nt ? nt.dist : 0) * MI);
    const arrows = { L: '⬅', R: '➡', u: '↩', arrive: '🏁' };
    $('d-arrow').textContent = nt ? arrows[nt.dir] || '⬆' : '⬆';
    const where = tr.st === 'enroute' ? 'the call' : tr.st === 'towing' ? PLACES[tr.job.call.dest].short : 'the yard';
    $('d-step').textContent = nt && nt.dir !== 'arrive' ? `${nt.dir === 'L' ? 'Left' : nt.dir === 'R' ? 'Right' : 'U-turn'} in ${mi < 0.1 ? Math.round(mi * 5280 / 10) * 10 + ' ft' : mi.toFixed(1) + ' mi'}` : `Arrive at ${where}`;
    const rem = Math.round(pathRemain(tr) / ((truckSpeed(tr) * (WXSPEED[S.wx] || 1)) || 1) * 2 * 1.1);
    const e = $('d-eta');
    if (tr.st === 'enroute') { const left = tr.job.start + tr.job.call.promise - abs(); e.textContent = left >= 0 ? `ETA ${rem}m · promised ${Math.round(left)}m` : `ETA ${rem}m · ${Math.round(-left)}m late`; e.classList.toggle('late', rem > left); }
    else { e.textContent = `ETA ${rem}m to ${where}`; e.classList.remove('late'); }
    $('d-mph').textContent = Math.round(tr.spd * 0.3);
  }

  // ---------- Map input ----------
  const ptrs = new Map(); let dragMoved = 0, pinch0 = null;
  mapCv.addEventListener('pointerdown', (e) => { mapCv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); dragMoved = 0; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.z }; } });
  mapCv.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 2 && pinch0) { const [a, b] = [...ptrs.values()]; cam.z = clamp(pinch0.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d, 0.4, 2.4); dragMoved += 10; return; }
    dragMoved += Math.abs(dx) + Math.abs(dy);
    if (dragMoved > 6) { cam.follow = false; syncFollow(); cam.x -= dx / cam.z; cam.y -= dy / cam.z; cam.tx = null; mapCv.classList.add('drag'); }
  });
  const up = (e) => {
    if (ptrs.has(e.pointerId) && dragMoved <= 6 && ptrs.size === 1) tapMap(e.clientX, e.clientY);
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = null; mapCv.classList.remove('drag');
  };
  mapCv.addEventListener('pointerup', up); mapCv.addEventListener('pointercancel', up);
  mapCv.addEventListener('wheel', (e) => { e.preventDefault(); cam.z = clamp(cam.z * Math.exp(-e.deltaY * 0.0015), 0.4, 2.4); }, { passive: false });
  function tapMap(sx, sy) {
    if (!S) return;
    const wx = (sx - viewCX()) / cam.z + cam.x, wy = (sy - VH / 2) / cam.z + cam.y;
    const c = S.calls.find((k) => Math.hypot(k.x - wx, k.y - 26 - wy) < 24 / cam.z + 6 || Math.hypot(k.x - wx, k.y - wy) < 14);
    if (c) { selCall = c.id; play('click'); if (S.tab !== 'dispatch') setTab('dispatch'); else { setSheet(true); renderPanel(true); } setTimeout(() => { const n = el.panel.querySelector(`[data-call="${c.id}"].cardx`); if (n) n.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'nearest' }); }, 60); return; }
    const t = S.fleet.find((k) => Math.hypot(k.x - wx, k.y - wy) < 26);
    if (t) { cam.followId = t.id; cam.follow = true; syncFollow(); toast('🚛', `${esc(t.name)}: ${esc(statusText(t))}`, '', ''); }
  }

  // ---------- Main loop ----------
  let running = false, last = 0, saveT = 0, dispT = 0, liveT = 0;
  function update(dt) {
    simT += dt;
    S.min += dt * 2;
    if (S.min >= 1440) { S.min -= 1440; endDay(); }
    // calls
    S.nextCall -= dt * 2;
    if (S.nextCall <= 0) { S.nextCall = (-Math.log(1 - rnd()) * 60) / callRate(); if (S.calls.length < boardMax()) spawnCall(); }
    const now = abs();
    for (const c of S.calls.slice()) if (c.exp <= now) { S.calls = S.calls.filter((x) => x !== c); if (selCall === c.id) selCall = null; missed(c, false); }
    // vehicles
    const all = npcs.concat(S.fleet.filter((t) => t.pts && !t.off && ['enroute', 'towing', 'return'].includes(t.st)));
    for (const v of npcs) drive(v, dt, all);
    const you = youTruck();
    for (const tr of S.fleet) {
      if (['enroute', 'towing', 'return'].includes(tr.st) && tr.pts) {
        tr.max = truckSpeed(tr);
        const manual = tr === you && S.drive === 'manual' && tr.st !== 'return' || (tr === you && S.drive === 'manual');
        const x0 = tr.rx, y0 = tr.ry; const prevS = segOf(tr); tr._lastDir = { ux: prevS.ux, uy: prevS.uy };
        const evs = drive(tr, dt, all, manual ? { manual: true, gas: ctl.gas, brake: ctl.brake } : null);
        const dist = Math.hypot(tr.rx - x0, tr.ry - y0), mi = dist * MI, towing = tr.st === 'towing';
        tr.fuel = Math.max(0, tr.fuel - mi / TRUCKS[tr.type].mpg * (towing ? 1.4 : 1)); tr.wear = Math.min(1, tr.wear + mi * 0.004 * (towing ? 1.6 : 1)); S.stats.miles += mi;
        if (tr.fuel <= 0 && !tr._fuelCall) { tr._fuelCall = true; spend(95, 'fines'); tr.fuel = 8; toast('⛽', `${esc(tr.name)} ran dry: mobile fuel delivery`, '−$95', 'bad'); }
        if (tr.fuel > 0) tr._fuelCall = false;
        tr.off = !!(segOf(tr).off);
        for (const ev of evs) {
          if (ev.k === 'arrive') { arrive(tr); break; }
          if (ev.k === 'node' && tr === you && manual) manualTurn(tr, ev.p);
          if (ev.k === 'red' && tr === you) { spend(120, 'fines'); S.stats.tickets++; if (tr.job) tr.job.reds++; play('ticket'); buzz([40, 40, 40]); toast('🚦', 'Ran a red light: <b>ticket</b>', '−$120', 'bad'); }
          if (ev.k === 'crash' && tr === you) { spend(180, 'fines'); S.stats.crashes++; tr.wear = Math.min(1, tr.wear + 0.06); if (tr.job) tr.job.hits++; play('crash'); buzz([80, 40, 120]); shake = 0.5; toast('💥', 'Rear-ended a car: repairs + angry customer', '−$180', 'bad'); }
        }
      } else if (tr.st === 'scene' && tr.driver !== 'you') {
        tr.work -= dt * 2;
        if (tr.work <= 0) { const sk = skillOf(tr); const q = clamp(0.55 + sk * 0.1 + rnd() * 0.2 + tr.upg.winch * 0.02, 0, 1); afterScene(tr, q, []); }
      } else if (tr.st === 'drop') {
        tr.work -= dt * 2;
        if (tr.work <= 0) complete(tr);
      }
    }
    // crew auto-dispatch
    dispT += dt;
    if (S.auto && dispT > 0.6) {
      dispT = 0;
      for (const tr of S.fleet) {
        if (tr.driver === 'you' || !tr.driver || !(tr.st === 'idle' || tr.st === 'return')) continue;
        let best = null, bs = -1;
        for (const c of S.calls) { if (why(tr, c)) continue; const eta = etaMin(tr, c.a); if (eta > c.exp - abs() + 30) continue; const sc = c.pay.est / (eta + 15) * (eta > c.promise ? 0.6 : 1); if (sc > bs) { bs = sc; best = c; } }
        if (best) { const d = S.crew.find((x) => x.id === tr.driver); assign(best, tr); toast('📻', `${esc(d ? d.name : tr.name)} took the ${CT[best.type].label.toLowerCase()}`, '', ''); break; }
      }
    }
  }
  let shake = 0;
  function frame(ts) {
    if (!running) return;
    const now = ts || performance.now(), rdt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
    const paused = modalOpen();
    if (!paused) update(rdt * SPEED);
    pumpModals();
    // camera
    const you = youTruck(), ft = cam.followId ? S.fleet.find((t) => t.id === cam.followId) : you;
    if (cam.follow && ft) { cam.x = lerp(cam.x, ft.x, Math.min(1, rdt * 4)); cam.y = lerp(cam.y, ft.y, Math.min(1, rdt * 4)); }
    else if (cam.tx != null) { cam.x = lerp(cam.x, cam.tx, Math.min(1, rdt * 5)); cam.y = lerp(cam.y, cam.ty, Math.min(1, rdt * 5)); if (Math.hypot(cam.x - cam.tx, cam.y - cam.ty) < 2) cam.tx = null; }
    cam.x = clamp(cam.x, -60, WORLD + 60); cam.y = clamp(cam.y, -60, WORLD + 60);
    render(rdt);
    drawFx(rdt);
    hud(); driveHud();
    if (dirty) { dirty = false; renderPanel(); goal(); }
    liveT += rdt; if (liveT > 0.25) { liveT = 0; live(); }
    saveT += rdt; if (saveT > 5) { saveT = 0; save(); }
    requestAnimationFrame(frame);
  }
  function nightAmt() { const h = S.min / 60; if (h >= 7 && h < 17.5) return 0; if (h >= 17.5 && h < 20) return (h - 17.5) / 2.5; if (h >= 20 || h < 5) return 1; return 1 - (h - 5) / 2; }
  function render(rdt) {
    const you = youTruck();
    const trucks = S.fleet.map((t) => ({ x: t.x, y: t.y, ang: t.ang, type: t.type, livery: t.livery, beacon: t.st !== 'idle' && t.st !== 'return', you: t === you,
      load: t.job && (t.st === 'towing' || t.st === 'drop') ? { color: t.job.call.car.color, kind: t.job.call.car.kind === 'car' ? (TRUCKS[t.type].bed === 'flatbed' ? 'deck' : 'lift') : t.job.call.car.kind, wreck: t.job.call.car.wreck } : null }));
    const calls = S.calls.map((c) => { const T = CT[c.type], f = (c.exp - abs()) / c.life; return { id: c.id, x: c.x, y: c.y, ang: c.ang, icon: T.icon, color: T.color, hot: f < 0.25, sel: selCall === c.id, car: c.car, dim: !S.fleet.some((t) => !why(t, c) || (t.st !== 'idle' && t.st !== 'return' && !whyCap(t, c))) }; });
    for (const t of S.fleet) if (t.job && (t.st === 'enroute' || t.st === 'scene')) { const c = t.job.call, T = CT[c.type]; calls.push({ id: c.id, x: c.x, y: c.y, ang: c.ang, icon: T.icon, color: '#ffb020', car: c.car, sel: true }); }
    let route = null;
    if (you && you.pts && ['enroute', 'towing', 'return'].includes(you.st)) { route = [{ x: you.rx, y: you.ry }].concat(you.pts.slice(you.seg + 1)); }
    const sx = shake > 0 && !reduced() ? (Math.random() - 0.5) * 10 * shake : 0; shake = Math.max(0, shake - rdt);
    C.draw(g, { w: VW, h: VH, cx: viewCX(), dpr: DPR, cam: { x: cam.x + sx, y: cam.y, z: cam.z }, t: simT, night: nightAmt(), weather: S.wx, snowAmt: S.wx === 'snow' ? 1 : 0, level: S.level, calls, trucks, npcs, route, lot: S.lot, lotCap: lotCap(), reduced: reduced() });
  }
  function whyCap(tr, c) { const T = CT[c.type], TT = TRUCKS[tr.type]; if (T.cls && TT.cls < T.cls) return 1; if (c.needsFlat && !(TT.bed === 'flatbed' || tr.upg.dollies || TT.cls >= 3)) return 1; return 0; }

  // ---------- Start / boot ----------
  function begin(fresh) {
    if (fresh || !S) newGame();
    hide('ov-start');
    spawnNpcs();
    for (const t of S.fleet) { if (t.st === 'idle') { const sl = TRUCK_SLOTS[t.slot] || TRUCK_SLOTS[0]; t.x = sl.x; t.y = sl.y; t.rx = sl.x; t.ry = sl.y; t.ang = sl.ang; } else if (t.pts) placeV(t, 0); }
    const you = youTruck(); if (you) { cam.x = you.x; cam.y = you.y; }
    cam.z = isPhone() ? 1.05 : 1.2;
    setDriveMode(S.drive || 'auto');
    setTab(S.tab || 'dispatch', true); if (isPhone()) setSheet(S.first ? true : false);
    if (S.first) {
      S.first = false;
      const yardA = C.nodeAnchor(PLACES.yard.node);
      // first call: an easy breakdown a few blocks away (wheel-lift friendly)
      const A = { a: [4, 7], b: [4, 8], t: 0.5 }; void yardA;
      S.calls = []; spawnCall('breakdown', { anchor: A, easy: true, quiet: true }); S.nextCall = 14;
      toast('🏗️', `Welcome to <b>${esc(S.name)}</b>. One wrecker, ${money(S.cash)} and a phone that never stops.`, '', '');
    }
    running = true; last = 0; requestAnimationFrame(frame); save(); play('engine');
  }
  function bootStart() {
    const sv = loadSave();
    if (sv) { S = sv; $('btn-continue').hidden = false; const ss = $('start-save'); ss.classList.remove('hidden'); ss.innerHTML = `<b>${esc(sv.name)}</b> · Day ${sv.day} · Lv ${sv.level} · ${money(sv.cash)} · ${sv.fleet.length} truck${sv.fleet.length > 1 ? 's' : ''}`; $('btn-new').textContent = 'New company'; }
    heroAnim();
  }
  // Start-screen hero: a wrecker towing a car across a neon city strip.
  function heroAnim() {
    const cv = $('hero'), x = cv.getContext('2d'); let t0 = performance.now();
    const f = (ts) => {
      if ($('ov-start').classList.contains('hidden')) return;
      const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); if (cv.width !== Math.round(r.width * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
      const W = r.width, H = r.height, t = (ts - t0) / 1000; x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, W, H);
      // skyline
      const sky = x.createRadialGradient(W * 0.5, H * 0.62, 10, W * 0.5, H * 0.62, W * 0.7); sky.addColorStop(0, 'rgba(255,111,181,.35)'); sky.addColorStop(1, 'rgba(255,111,181,0)'); x.fillStyle = sky; x.fillRect(0, 0, W, H);
      for (let k = 0; k < 14; k++) { const bw = W / 12, bh = H * (0.25 + ((k * 37) % 10) / 22), bx = k * bw - 8, by = H * 0.62 - bh;
        const bgr = x.createLinearGradient(0, by, 0, H * 0.62); bgr.addColorStop(0, k % 2 ? 'rgba(167,139,250,.32)' : 'rgba(87,216,255,.26)'); bgr.addColorStop(1, 'rgba(36,20,56,.2)'); x.fillStyle = bgr; x.fillRect(bx, by, bw - 6, bh);
        x.fillStyle = k % 3 ? 'rgba(255,207,100,.55)' : 'rgba(87,216,255,.6)'; for (let wy = by + 8; wy < H * 0.6; wy += 9) for (let wx = bx + 5; wx < bx + bw - 12; wx += 7) if (((wx * 7 + wy * 13 + k) | 0) % 5 === 0) x.fillRect(wx, wy, 3, 3);
        x.strokeStyle = k % 2 ? 'rgba(167,139,250,.7)' : 'rgba(87,216,255,.6)'; x.lineWidth = 1; x.beginPath(); x.moveTo(bx, by); x.lineTo(bx + bw - 6, by); x.stroke(); }
      // road
      const ry = H * 0.62; const rg = x.createLinearGradient(0, ry, 0, H); rg.addColorStop(0, '#231c3a'); rg.addColorStop(1, '#140c26'); x.fillStyle = rg; x.fillRect(0, ry, W, H - ry);
      x.strokeStyle = 'rgba(255,207,100,.7)'; x.setLineDash([18, 14]); x.lineDashOffset = reduced() ? 0 : -t * 120; x.lineWidth = 2; x.beginPath(); x.moveTo(0, ry + (H - ry) * 0.5); x.lineTo(W, ry + (H - ry) * 0.5); x.stroke(); x.setLineDash([]);
      x.strokeStyle = 'rgba(87,216,255,.5)'; x.beginPath(); x.moveTo(0, ry); x.lineTo(W, ry); x.stroke();
      // truck (top-down, scaled) cruising
      const s = Math.min(3.2, W / 110), px = reduced() ? W * 0.55 : ((t * 55 + W * 0.45) % (W + 260)) - 130;
      x.save(); x.translate(px, ry + (H - ry) * 0.5); x.scale(s, s); C.drawTruck(x, 'wrecker', '#ff6fb5', t, { beacon: true, load: { color: '#57d8ff', kind: 'lift' } }); x.restore();
      x.save(); x.globalCompositeOperation = 'lighter'; const gl = x.createRadialGradient(px + 4 * s, ry + (H - ry) * 0.5, 0, px + 4 * s, ry + (H - ry) * 0.5, 50 * s / 2); gl.addColorStop(0, `rgba(255,176,32,${0.35 + 0.3 * Math.sin(t * 18)})`); gl.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gl; x.fillRect(px - 80 * s, ry - 40 * s, 160 * s, 80 * s); x.restore();
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }

  // ---------- Wiring ----------
  sizeMap(); addEventListener('resize', () => { sizeMap(); if (S) renderPanel(true); });
  el.panel.addEventListener('click', onPanelClick);
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { play('click'); lastInteract = performance.now(); setTab(b.dataset.tab); }));
  $('btn-new').addEventListener('click', () => { play('click'); if (loadSave()) confirmBox('Start a new company?', 'Your current company will be replaced. This only affects this device.', () => { localStorage.removeItem(KEY); S = null; begin(true); }); else begin(true); });
  $('btn-continue').addEventListener('click', () => { play('click'); begin(false); });
  $('btn-how').addEventListener('click', () => show('ov-how'));
  $('how-ok').addEventListener('click', () => hide('ov-how'));
  $('rc-ok').addEventListener('click', () => { hide('ov-receipt'); lastInteract = performance.now(); });
  $('dy-ok').addEventListener('click', () => hide('ov-day'));
  $('lv-ok').addEventListener('click', () => hide('ov-level'));
  $('btn-pause').addEventListener('click', () => { play('click'); if (S && running) showMenu(); });
  $('mn-resume').addEventListener('click', () => hide('ov-menu'));
  $('mn-how').addEventListener('click', () => { hide('ov-menu'); show('ov-how'); });
  $('mn-new').addEventListener('click', () => { hide('ov-menu'); confirmBox('Start over?', 'Your company, trucks and cash will be wiped from this device.', () => { localStorage.removeItem(KEY); MQ.length = 0; S = null; newGame(); S.first = true; lastSig = ''; begin(false); }); });
  function syncMute() { $('btn-mute').textContent = muted ? '🔇' : '🔊'; $('btn-mute').setAttribute('aria-pressed', String(muted)); }
  $('btn-mute').addEventListener('click', () => { muted = !muted; pref.set('muted', muted); syncMute(); if (muted) sfx.winch(false); else play('click'); });
  syncMute();
  $('btn-follow').addEventListener('click', () => { cam.follow = !cam.follow; cam.followId = null; syncFollow(); });
  $('btn-zin').addEventListener('click', () => { cam.z = clamp(cam.z * 1.25, 0.4, 2.4); });
  $('btn-zout').addEventListener('click', () => { cam.z = clamp(cam.z / 1.25, 0.4, 2.4); });
  $('btn-hook').addEventListener('click', () => { const tr = youTruck(); if (tr && tr.st === 'scene' && !window.TowHook.isOpen()) { hookQueued = false; startHook(tr); } });
  $('goal').addEventListener('click', () => { const t = el.goal.textContent; if (/Fleet/.test(t)) setTab('fleet'); else if (/Deals/.test(t)) setTab('contracts'); else if (/Yard/.test(t)) setTab('yard'); else setTab('dispatch'); });
  $('d-auto').addEventListener('click', () => { play('click'); setDriveMode('auto'); });
  $('d-man').addEventListener('click', () => { play('click'); setDriveMode('manual'); toast('🕹️', 'You have the wheel: gas, brake, and queue your turns. Watch the lights.', '', ''); });
  // pads are captured per finger: a thumb drifting off the pad, or a second thumb on another pad, doesn't let go
  const hold = (id, key) => { const b = $(id); const on = (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch {} ctl[key] = true; b.classList.add('on'); }; const off = () => { ctl[key] = false; b.classList.remove('on'); };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off); };
  hold('d-gas', 'gas'); hold('d-brake', 'brake');
  const queueTurn = (d) => { const tr = youTruck(); if (!tr) return; tr.turn = tr.turn === d ? null : d; syncTurnBtns(); play('click'); };
  $('d-left').addEventListener('click', () => queueTurn('L')); $('d-right').addEventListener('click', () => queueTurn('R'));
  document.addEventListener('keydown', (e) => {
    if (!S || !running || window.TowHook.isOpen()) return;
    if (e.target.closest && e.target.closest('input,textarea')) return;
    const k = e.key;
    if (modalOpen()) { if (k === 'Escape' && !$('ov-menu').classList.contains('hidden')) hide('ov-menu'); return; }
    if (k === 'p' || k === 'P' || k === 'Escape') { showMenu(); e.preventDefault(); }
    else if (k === 'm' || k === 'M') $('btn-mute').click();
    else if (k === 'd' || k === 'D') setTab('dispatch');
    else if (k === 'ArrowUp' || k === 'w') { if (S.drive !== 'manual') setDriveMode('manual'); ctl.gas = true; $('d-gas').classList.add('on'); e.preventDefault(); }
    else if (k === 'ArrowDown' || k === 's') { ctl.brake = true; $('d-brake').classList.add('on'); e.preventDefault(); }
    else if (k === 'ArrowLeft' || k === 'a') { queueTurn('L'); e.preventDefault(); }
    else if (k === 'ArrowRight') { queueTurn('R'); e.preventDefault(); }
    else if (k === ' ' || k === 'Enter') { const tr = youTruck(); if (tr && tr.st === 'scene') { e.preventDefault(); $('btn-hook').click(); } }
  });
  document.addEventListener('keyup', (e) => { if (e.key === 'ArrowUp' || e.key === 'w') { ctl.gas = false; $('d-gas').classList.remove('on'); } if (e.key === 'ArrowDown' || e.key === 's') { ctl.brake = false; $('d-brake').classList.remove('on'); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && S && running) { save(); if (!modalOpen()) showMenu(); } });
  addEventListener('pagehide', save);

  bootStart();

  // Test / debug hooks (in-game state only).
  window.TowTycoon = {
    state: () => S && { cash: S.cash, day: S.day, min: S.min, level: S.level, xp: S.xp, calls: S.calls.map((c) => ({ id: c.id, type: c.type, dest: c.dest, needsFlat: c.needsFlat, est: c.pay.est })),
      fleet: S.fleet.map((t) => ({ id: t.id, type: t.type, st: t.st, driver: t.driver, upg: { ...t.upg }, fuel: t.fuel, wear: t.wear, job: t.job && t.job.call.type })), jobs: S.stats.jobs, lot: S.lot.length, crew: S.crew.length, rating: rating(), wx: S.wx, running },
    spawn: (type, easy, anchor) => S && spawnCall(type, { easy: !!easy, anchor }).id,
    addCash: (n) => { if (S) { S.cash += n; dirty = true; } },
    addXp: (n) => { if (S) { addXp(n); dirty = true; } },
    advance: (gameMin) => { if (S) update(gameMin / 2); },
    save, speed: SPEED,
  };
})();
