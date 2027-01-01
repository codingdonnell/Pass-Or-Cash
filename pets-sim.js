// Pass or Cash Pets: the shared pet simulation. The same file runs in the browser (window.PetSim, /pets-sim.js) and on
// the server (require('./pets-sim')), so both sides decay a pet's stats the same way from timestamps.
// Everything here is in-game only: coins are pretend play coins with no cash value; nothing is bought with real money.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PetSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const HOUR = 3600000, DAY = 24 * HOUR;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const STATS = ['hunger', 'happy', 'energy', 'hygiene', 'health'];
  const MAX_PETS = 6;

  // Species: palettes are [body, belly, accent, detail]. Art (pets-art.js) reads `art` to pick parts.
  const SPECIES = [
    { id: 'puppy', name: 'Puppy', kind: 'animal', emoji: '🐶', voice: 520, art: { ears: 'floppy', tail: 'wag', nose: true, spots: true }, palettes: [['#e9b27a', '#fff1dd', '#8a5a35', '#3b2418'], ['#f4f0ea', '#ffffff', '#3b3040', '#221a26'], ['#c98b55', '#f5dcc0', '#5a3a22', '#2d1c12']], tagline: 'Loyal, bouncy, loves fetch' },
    { id: 'kitten', name: 'Kitten', kind: 'animal', emoji: '🐱', voice: 760, art: { ears: 'cat', tail: 'cat', whiskers: true, stripes: true }, palettes: [['#ffb36b', '#fff0dd', '#e07b2e', '#3a2416'], ['#b9b3c9', '#f1eef7', '#7b7390', '#2a2436'], ['#4a4458', '#d9d3e6', '#2b2636', '#15121c']], tagline: 'Curious napper, purrs a lot' },
    { id: 'bunny', name: 'Bunny', kind: 'animal', emoji: '🐰', voice: 880, art: { ears: 'bunny', tail: 'puff', teeth: true }, palettes: [['#f4eef8', '#ffffff', '#ffb0cf', '#3a2d40'], ['#c9a27e', '#f6e6d4', '#ff9ec4', '#3a2616'], ['#9b9aa8', '#e9e8f0', '#ffb0cf', '#2a2836']], tagline: 'Hoppy, gentle, snack fiend' },
    { id: 'hamster', name: 'Hamster', kind: 'animal', emoji: '🐹', voice: 980, art: { ears: 'round', tail: 'none', cheeks: 'big' }, palettes: [['#f2c38f', '#fff4e4', '#d98b4d', '#3a2416'], ['#f7f1e8', '#ffffff', '#c9b59a', '#2e2620']], tagline: 'Tiny cheeks, big dreams' },
    { id: 'parrot', name: 'Parrot', kind: 'animal', emoji: '🦜', voice: 1100, art: { ears: 'none', tail: 'feather', beak: true, wings: 'bird', crest: true }, palettes: [['#3ddc84', '#d8ffe9', '#ff4d6d', '#1c3a2a'], ['#4fb4ff', '#e0f3ff', '#ffd23f', '#15304a'], ['#ff5a5a', '#ffe0d6', '#3d8bff', '#401818']], tagline: 'Chatty, colorful, a mimic' },
    { id: 'turtle', name: 'Turtle', kind: 'animal', emoji: '🐢', voice: 330, art: { ears: 'none', tail: 'nub', shell: true }, palettes: [['#8fdc8a', '#e9f8d5', '#5c8a3a', '#203418'], ['#a6d6c9', '#eefaf5', '#3d7f73', '#173430']], tagline: 'Slow and steady, wise soul' },
    { id: 'fox', name: 'Fox', kind: 'animal', emoji: '🦊', voice: 640, art: { ears: 'pointy', tail: 'fluffy', tip: true }, palettes: [['#ff8a3d', '#fff3e6', '#2e1a12', '#2e1a12'], ['#f3f1f6', '#ffffff', '#8fa7c9', '#1e2330'], ['#5c5266', '#ece6f2', '#2b2433', '#151119']], tagline: 'Clever, sly, secretly soft' },
    { id: 'panda', name: 'Panda', kind: 'animal', emoji: '🐼', voice: 420, art: { ears: 'panda', tail: 'nub', patches: true }, palettes: [['#f7f5f8', '#ffffff', '#2a2530', '#151119'], ['#f3e6ea', '#ffffff', '#6b3b2e', '#2a1612']], tagline: 'Chill bamboo enjoyer' },
    { id: 'penguin', name: 'Penguin', kind: 'animal', emoji: '🐧', voice: 700, art: { ears: 'none', tail: 'nub', beak: true, flippers: true, tux: true }, palettes: [['#2f3550', '#ffffff', '#ffb02e', '#11131d'], ['#4b6b9a', '#f4f8ff', '#ffb02e', '#121a28']], tagline: 'Dapper waddler, loves fish' },
    { id: 'dragon', name: 'Baby Dragon', kind: 'fantasy', emoji: '🐲', voice: 300, art: { ears: 'none', tail: 'dragon', horns: true, wings: 'bat', spikes: true }, palettes: [['#8e6bff', '#ffd9a8', '#ff6fb5', '#1d1238'], ['#35c98b', '#fff1b8', '#ffcf64', '#0f2e20'], ['#ff5a6e', '#ffe0b0', '#ffb02e', '#3a0f18']], tagline: 'Fiery heart, tiny wings' },
    { id: 'unicorn', name: 'Unicorn', kind: 'fantasy', emoji: '🦄', voice: 1040, art: { ears: 'small', tail: 'rainbow', horn: true, mane: true }, palettes: [['#fbf3ff', '#ffffff', '#ffcf64', '#3a2d40'], ['#ffd6ec', '#fff5fb', '#a78bfa', '#3a1d30']], tagline: 'Sparkly, dreamy, a bit dramatic' },
    { id: 'slime', name: 'Slime', kind: 'fantasy', emoji: '🟢', voice: 240, art: { shape: 'blob', ears: 'none', tail: 'none', bubbles: true }, palettes: [['#5cf2b0', '#b8ffe0', '#2bbf85', '#0e3a2a'], ['#57d8ff', '#c4f1ff', '#2a9fcf', '#0e2c3a'], ['#ff6fb5', '#ffd0e8', '#d84a92', '#3a0e24']], tagline: 'Wobbly, squishy, eats anything' },
    { id: 'phoenix', name: 'Phoenix', kind: 'fantasy', emoji: '🔥', voice: 1180, art: { ears: 'none', tail: 'flame', beak: true, wings: 'flame', crest: 'flame', glow: true }, palettes: [['#ff6a3d', '#ffe08a', '#ffcf64', '#3a1206'], ['#5a8bff', '#c8f0ff', '#8ff0ff', '#0c1a3a']], tagline: 'Bright spirit, never gives up' },
    { id: 'kitsune', name: 'Kitsune', kind: 'fantasy', emoji: '🦊', voice: 820, art: { ears: 'pointy', tail: 'kitsune', tip: true, marks: true }, palettes: [['#fff1e0', '#ffffff', '#ff6fb5', '#3a1d2a'], ['#ffd28a', '#fff6e6', '#a78bfa', '#3a2610']], tagline: 'Magic fox, grows more tails' },
    { id: 'axolotl', name: 'Axolotl', kind: 'fantasy', emoji: '🦎', voice: 900, art: { ears: 'none', tail: 'fin', gills: true }, palettes: [['#ffb6d9', '#ffe6f2', '#ff5fa2', '#3a1628'], ['#c9b6ff', '#efe8ff', '#8a63ff', '#20163a'], ['#fff0c2', '#fffaf0', '#ffb02e', '#3a2a0e']], tagline: 'Always smiling, regrows anything' },
    { id: 'robot', name: 'Robo Pup', kind: 'fantasy', emoji: '🤖', voice: 600, art: { shape: 'robot', ears: 'antenna', tail: 'none' }, palettes: [['#a9bde0', '#e6eefc', '#57d8ff', '#1b2740'], ['#f0c6ff', '#fbefff', '#ff6fb5', '#2e1a3a'], ['#ffd780', '#fff5db', '#5cf2b0', '#3a2a10']], tagline: 'Beep boop, battery of love' },
    { id: 'ghost', name: 'Ghostie', kind: 'fantasy', emoji: '👻', voice: 500, art: { shape: 'ghost', ears: 'none', tail: 'none' }, palettes: [['#f4f1ff', '#ffffff', '#a78bfa', '#2a2240'], ['#d8fff3', '#ffffff', '#5cf2b0', '#13302a']], tagline: 'Boo! A friendly floaty' },
    { id: 'owl', name: 'Star Owl', kind: 'fantasy', emoji: '🦉', voice: 460, art: { ears: 'tufts', tail: 'feather', beak: true, wings: 'bird', stars: true }, palettes: [['#6b5bd6', '#e4dcff', '#ffcf64', '#160f3a'], ['#8a6a4a', '#f3e6d6', '#ffcf64', '#2e1f12']], tagline: 'Wise night-sky watcher' },
  ];
  const SPECIES_BY_ID = Object.fromEntries(SPECIES.map((s) => [s.id, s]));

  // Stages: growth points from care (and a little from time spent well cared for).
  const STAGES = [{ id: 'baby', name: 'Baby', at: 0 }, { id: 'teen', name: 'Teen', at: 60 }, { id: 'adult', name: 'Adult', at: 200 }];
  function stageOf(growth) { let s = STAGES[0]; for (const x of STAGES) if (growth >= x.at) s = x; return s.id; }

  // Per-hour rates (awake / asleep).
  const RATE = {
    awake: { hunger: -5, happy: -4, energy: -4, hygiene: -3 },
    asleep: { hunger: -2.5, happy: 0, energy: 28, hygiene: -1 },
  };
  const POOP_EVERY_H = 4; // awake hours between poops (when not starving), up to 3 on the floor

  const ILLNESS = {
    tummy: { name: 'Tummy Rumbles', icon: '🤢', symptoms: ['Grumbly belly', 'Skipping meals', 'Low energy'], cure: 'medicine', cause: 'Going hungry too long' },
    germs: { name: 'Germy Sniffles', icon: '🤧', symptoms: ['Sneezing', 'Stinky fur', 'Itchy'], cure: 'bath', cause: 'Not enough baths / messes left on the floor' },
    blues: { name: 'The Blues', icon: '🌧️', symptoms: ['Won\'t play', 'Droopy ears', 'Sighing'], cure: 'cuddles', cause: 'Lonely or bored' },
    fatigue: { name: 'Sleepy Bones', icon: '🥱', symptoms: ['Yawning', 'Wobbly legs', 'Heavy eyes'], cure: 'rest', cause: 'Not enough sleep' },
  };
  const TREATMENTS = {
    medicine: { name: 'Tummy tonic', icon: '💊' },
    bath: { name: 'Medicated bubble bath', icon: '🛁' },
    cuddles: { name: 'Cuddle therapy + a toy', icon: '🧸' },
    rest: { name: 'Warm blanket & nap', icon: '🛌' },
    vitamins: { name: 'Vitamin chews', icon: '🍬' },
  };

  function newPet({ id, species, name, palette = 0, now = Date.now() }) {
    const sp = SPECIES_BY_ID[species] || SPECIES[0];
    return {
      id: id || ('p' + now.toString(36) + Math.floor(Math.random() * 1e6).toString(36)),
      species: sp.id, name: cleanName(name) || sp.name, palette: clamp(palette | 0, 0, sp.palettes.length - 1),
      born: now, t: now, lastCare: now,
      hunger: 80, happy: 85, energy: 90, hygiene: 90, health: 100,
      asleep: false, sick: null, poops: 0, poopClock: 0,
      growth: 0, stage: 'baby', bond: 0, skills: {}, outfit: {}, away: false, awayAt: null, goodHours: 0,
    };
  }
  function cleanName(s) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>`"\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  }

  // Advance one pet to `now`. Steps in ≤10-minute slices so thresholds (waking up, poops, getting sick) land in order.
  function catchUp(p, now = Date.now()) {
    if (!p || p.away) { if (p) p.t = Math.max(p.t || 0, now); return p; }
    let dt = now - (p.t || now);
    if (!(dt > 0)) { p.t = Math.max(p.t || now, now); return p; }
    dt = Math.min(dt, 30 * DAY);
    const STEP = 10 * 60000;
    let t = now - dt;
    while (dt > 0) {
      const ms = Math.min(STEP, dt); const h = ms / HOUR;
      tick(p, h, t + ms);
      dt -= ms; t += ms;
      if (p.away) break;
    }
    p.t = now;
    return p;
  }
  function tick(p, h, at) {
    const r = p.asleep ? RATE.asleep : RATE.awake;
    const sickMul = p.sick ? 1.4 : 1;
    p.hunger += r.hunger * h * (p.sick === 'tummy' ? 1.3 : 1);
    p.happy += r.happy * h * sickMul;
    p.energy += r.energy * h * (p.sick === 'fatigue' && !p.asleep ? 1.5 : 1);
    p.hygiene += r.hygiene * h - (p.poops * 0.6 * h);
    if (!p.asleep && p.hunger > 15) {
      p.poopClock += h;
      if (p.poopClock >= POOP_EVERY_H - 1e-6) { p.poopClock = 0; if (p.poops < 3) p.poops++; }
    }
    for (const k of ['hunger', 'happy', 'energy', 'hygiene']) p[k] = clamp(p[k], 0, 100);
    if (p.asleep && p.energy >= 100) p.asleep = false; // wakes up rested
    // Health: bad conditions wear it down, good care heals it.
    const bad = (p.hunger < 20) + (p.hygiene < 20) + (p.poops >= 3) + (p.energy < 10) + (p.happy < 15);
    if (bad) p.health -= 1.5 * bad * h;
    else if (!p.sick) p.health += 2 * h;
    if (p.sick) p.health -= 1 * h;
    p.health = clamp(p.health, 0, 100);
    if (!p.sick && p.health < 35) p.sick = illnessFor(p);
    const avg = (p.hunger + p.happy + p.energy + p.hygiene + p.health) / 5;
    if (avg >= 50 && !p.sick) { p.goodHours += h; if (p.goodHours >= 1) { p.growth += Math.floor(p.goodHours); p.goodHours %= 1; } }
    p.stage = stageOf(p.growth);
    // Soft outcome: fully neglected for 3+ days with no health left → safe at the sanctuary, re-adoptable any time.
    if (p.health <= 0 && at - (p.lastCare || p.born) >= 3 * DAY) { p.away = true; p.awayAt = at; p.asleep = false; }
  }
  function illnessFor(p) {
    const worst = [['tummy', p.hunger], ['germs', Math.min(p.hygiene, 100 - p.poops * 30)], ['blues', p.happy], ['fatigue', p.energy]].sort((a, b) => a[1] - b[1]);
    return worst[0][0];
  }

  function mood(p) {
    if (p.away) return 'away';
    if (p.sick) return 'sick';
    if (p.asleep) return 'sleeping';
    const low = Math.min(p.hunger, p.happy, p.energy, p.hygiene);
    if (p.hunger < 20) return 'hungry';
    if (p.energy < 15) return 'tired';
    if (p.hygiene < 20 || p.poops >= 3) return 'dirty';
    if (p.happy < 25) return 'sad';
    const avg = (p.hunger + p.happy + p.energy + p.hygiene + p.health) / 5;
    if (avg >= 82 && low >= 60) return 'ecstatic';
    if (avg >= 55) return 'happy';
    return 'meh';
  }
  const MOOD_TEXT = { away: 'Safe at the sanctuary', sick: 'Feeling sick', sleeping: 'Sleeping', hungry: 'Hungry!', tired: 'Sleepy', dirty: 'Needs a bath', sad: 'Lonely', ecstatic: 'Over the moon', happy: 'Happy', meh: 'Doing okay' };

  // What a pet needs right now (used by the alerts job and the roster dots). lastVisit = owner's last visit (ms).
  const NEED_RULES = {
    hungry: (p) => p.hunger <= 25,
    dirty: (p) => p.hygiene <= 25 || p.poops >= 2,
    sick: (p) => !!p.sick,
    tired: (p) => !p.asleep && p.energy <= 15,
  };
  function needs(p, { now = Date.now(), lastVisit = null } = {}) {
    if (!p || p.away) return [];
    const out = Object.keys(NEED_RULES).filter((k) => NEED_RULES[k](p));
    if (lastVisit && now - lastVisit >= DAY) out.push('lonely');
    return out;
  }

  function newSave(now = Date.now()) {
    return { v: 1, coins: 50, pets: [], active: null, inventory: { food: { kibble: 99 }, wardrobe: [], decor: [] }, room: { wall: 'dusk', floor: 'wood', items: [] },
      counters: {}, achievements: {}, streak: { day: null, count: 0, best: 0, today: 0 }, sanctuary: [], updatedAt: now };
  }
  const uniqStr = (a, max, len = 24) => [...new Set((Array.isArray(a) ? a : []).filter((x) => typeof x === 'string').map((x) => x.slice(0, len)))].slice(0, max);
  const num = (v, d, a, b) => { const n = Number(v); return Number.isFinite(n) ? clamp(n, a, b) : d; };
  // Server-side (and load-time) clean-up of a save from the browser: known keys only, numbers clamped, names cleaned.
  function sanitizeSave(s, now = Date.now()) {
    const out = newSave(now);
    if (!s || typeof s !== 'object') return out;
    out.coins = Math.floor(num(s.coins, 50, 0, 1e7));
    const pet = (x) => {
      if (!x || typeof x !== 'object' || !SPECIES_BY_ID[x.species]) return null;
      const p = newPet({ id: String(x.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 24) || undefined, species: x.species, name: x.name, palette: x.palette, now });
      p.born = num(x.born, now, 0, now); p.t = num(x.t, now, 0, now); p.lastCare = num(x.lastCare, now, 0, now);
      for (const k of STATS) p[k] = num(x[k], p[k], 0, 100);
      p.asleep = !!x.asleep; p.sick = ILLNESS[x.sick] ? x.sick : null; p.poops = Math.floor(num(x.poops, 0, 0, 3)); p.poopClock = num(x.poopClock, 0, 0, POOP_EVERY_H);
      p.growth = Math.floor(num(x.growth, 0, 0, 1e6)); p.stage = stageOf(p.growth); p.bond = num(x.bond, 0, 0, 100); p.goodHours = num(x.goodHours, 0, 0, 1);
      p.skills = {}; if (x.skills && typeof x.skills === 'object') for (const [k, v] of Object.entries(x.skills).slice(0, 20)) if (/^[a-z]{2,12}$/.test(k)) p.skills[k] = num(v, 0, 0, 500);
      p.outfit = {}; if (x.outfit && typeof x.outfit === 'object') for (const slot of ['head', 'face', 'neck']) if (typeof x.outfit[slot] === 'string') p.outfit[slot] = x.outfit[slot].slice(0, 24);
      p.away = !!x.away; p.awayAt = p.away ? num(x.awayAt, now, 0, now) : null;
      return p;
    };
    const ids = new Set();
    const keep = (p) => p && !ids.has(p.id) && ids.add(p.id);
    out.pets = (Array.isArray(s.pets) ? s.pets : []).map(pet).filter(keep).slice(0, MAX_PETS);
    out.sanctuary = (Array.isArray(s.sanctuary) ? s.sanctuary : []).map(pet).filter(keep).slice(0, 24).map((p) => { p.away = true; p.awayAt = p.awayAt || now; return p; });
    out.active = out.pets.some((p) => p.id === s.active) ? s.active : (out.pets[0]?.id || null);
    const inv = s.inventory || {};
    out.inventory.food = {}; if (inv.food && typeof inv.food === 'object') for (const [k, v] of Object.entries(inv.food).slice(0, 30)) if (/^[a-z]{2,16}$/.test(k)) out.inventory.food[k] = Math.floor(num(v, 0, 0, 999));
    out.inventory.food.kibble = 99; // basic kibble is always free and never runs out
    out.inventory.wardrobe = uniqStr(inv.wardrobe, 60); out.inventory.decor = uniqStr(inv.decor, 60);
    const room = s.room || {};
    out.room.wall = typeof room.wall === 'string' ? room.wall.slice(0, 24) : 'dusk';
    out.room.floor = typeof room.floor === 'string' ? room.floor.slice(0, 24) : 'wood';
    out.room.items = uniqStr(room.items, 12);
    out.counters = {}; if (s.counters && typeof s.counters === 'object') for (const [k, v] of Object.entries(s.counters).slice(0, 40)) if (/^[a-z_]{2,20}$/.test(k)) out.counters[k] = Math.floor(num(v, 0, 0, 1e7));
    out.achievements = {}; if (s.achievements && typeof s.achievements === 'object') for (const [k, v] of Object.entries(s.achievements).slice(0, 60)) if (/^[a-z0-9_]{2,24}$/.test(k)) out.achievements[k] = num(v, now, 0, now + DAY);
    const st = s.streak || {};
    out.streak = { day: typeof st.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(st.day) ? st.day : null, count: Math.floor(num(st.count, 0, 0, 1e5)), best: Math.floor(num(st.best, 0, 0, 1e5)), today: Math.floor(num(st.today, 0, 0, 1e4)), todayDay: typeof st.todayDay === 'string' ? st.todayDay.slice(0, 10) : null };
    out.updatedAt = num(s.updatedAt, now, 0, now + DAY);
    return out;
  }

  return { HOUR, DAY, STATS, MAX_PETS, SPECIES, SPECIES_BY_ID, STAGES, stageOf, RATE, ILLNESS, TREATMENTS, newPet, cleanName, catchUp, mood, MOOD_TEXT, needs, newSave, sanitizeSave, clamp };
});
