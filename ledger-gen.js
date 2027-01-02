// Midnight Ledger: city data, procedural generation and rules (no DOM). Shared by ledger.js in the browser and node tests.
// Everything random comes from a seeded generator keyed by what it makes ("case:3", "heist:5:1"), so a save replays the same city.
// All-ages: conflicts resolve as text outcomes; all money is pretend "city cash" with no real-world value.
(function (root) {
  'use strict';
  // ---------- seeded randomness ----------
  function hash(str) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); } h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return (h ^= h >>> 16) >>> 0; }
  function mulberry(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function rng(seed, key) {
    const r = mulberry(hash(seed + ':' + key));
    const api = () => r();
    api.int = (a, b) => a + Math.floor(r() * (b - a + 1));
    api.pick = (arr) => arr[Math.floor(r() * arr.length)];
    api.shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    api.chance = (p) => r() < p;
    return api;
  }

  // ---------- the city ----------
  // Map space is 100 x 100. North row above the river, south row below it.
  const DISTRICTS = [
    { id: 'old', name: 'Old Quarter', tint: '#c9a0ff', tier: 2, poly: [[4, 6], [33, 5], [35, 45], [5, 46]], blurb: 'Cobblestones, clock towers and very old secrets.' },
    { id: 'uptown', name: 'Uptown', tint: '#ffcf64', tier: 3, poly: [[37, 5], [64, 6], [65, 45], [36, 46]], blurb: 'Glass towers, galleries and penthouse parties.' },
    { id: 'neon', name: 'Neon Row', tint: '#ff6fb5', tier: 2, poly: [[67, 6], [96, 5], [95, 46], [67, 45]], blurb: 'Clubs and arcades that never switch off.' },
    { id: 'harbor', name: 'Harborside', tint: '#57d8ff', tier: 1, poly: [[5, 55], [34, 54], [33, 95], [4, 94]], blurb: 'Fog, cranes and crates nobody asks about.' },
    { id: 'market', name: 'Midtown Market', tint: '#5cf2b0', tier: 3, poly: [[36, 54], [65, 55], [64, 95], [37, 94]], blurb: 'The bank, the diner and everything in between.' },
    { id: 'rail', name: 'Rail Yards', tint: '#ff9a62', tier: 1, poly: [[67, 55], [95, 54], [96, 94], [68, 95]], blurb: 'Freight lines, signal lamps and long shadows.' },
  ];
  const VENUES = [
    { id: 'antiques', name: 'Brasswell Antiques', d: 'old', x: 14, y: 17, type: 'shop', witness: 'the shop clerk', prize: 'a jade mantel clock' },
    { id: 'archive', name: 'Clocktower Archive', d: 'old', x: 24, y: 34, type: 'archive', witness: 'the night archivist', prize: 'the city charter ledger' },
    { id: 'gallery', name: 'Aurelia Gallery', d: 'uptown', x: 45, y: 18, type: 'gallery', witness: 'the gallery guard', prize: 'the Opaline Swan sculpture' },
    { id: 'penthouse', name: 'Skyline Penthouse', d: 'uptown', x: 56, y: 35, type: 'penthouse', witness: 'the doorman', prize: 'a moonstone chess set' },
    { id: 'lounge', name: 'Velvet Static Lounge', d: 'neon', x: 76, y: 17, type: 'club', witness: 'the bartender', prize: 'the master jazz reels' },
    { id: 'arcade', name: 'Pixel Palace Arcade', d: 'neon', x: 87, y: 34, type: 'arcade', witness: 'the prize-counter attendant', prize: 'the golden high-score trophy' },
    { id: 'warehouse', name: 'Pier 9 Warehouse', d: 'harbor', x: 14, y: 66, type: 'warehouse', witness: 'the dock foreman', prize: 'a crate of rare vinyl' },
    { id: 'fishmarket', name: 'Lantern Fish Market', d: 'harbor', x: 24, y: 84, type: 'market', witness: 'the early-shift fishmonger', prize: 'the silver harbor bell' },
    { id: 'bank', name: 'Meridian Bank', d: 'market', x: 45, y: 67, type: 'bank', witness: 'the night teller', prize: 'the vault schedule' },
    { id: 'diner', name: 'Midnight Diner', d: 'market', x: 56, y: 84, type: 'diner', witness: 'the waitress', prize: 'the secret recipe book' },
    { id: 'depot', name: 'Union Rail Depot', d: 'rail', x: 76, y: 66, type: 'depot', witness: 'the stationmaster', prize: 'the golden compass' },
    { id: 'signal', name: 'Signal House', d: 'rail', x: 87, y: 84, type: 'office', witness: 'the signal operator', prize: 'the switching codes' },
  ];
  const venue = (id) => VENUES.find((v) => v.id === id);
  const district = (id) => DISTRICTS.find((d) => d.id === id);

  // ---------- people ----------
  const FIRST = ['Ivy', 'Marlo', 'Juno', 'Felix', 'Rosa', 'Dex', 'Nadia', 'Otto', 'Vera', 'Cal', 'Lena', 'Silas', 'Mina', 'Theo', 'Greta', 'Rafe', 'Opal', 'Hugo', 'Esme', 'Nico', 'Pearl', 'Quinn', 'Rory', 'Tess', 'Bram', 'Cleo', 'Idris', 'Wren'];
  const LAST = ['Vance', 'Calloway', 'Moreau', 'Pike', 'Sterling', 'Okafor', 'Lindqvist', 'Duarte', 'Hale', 'Kowal', 'Marchetti', 'Sato', 'Brandt', 'Quill', 'Faraday', 'Ashby', 'Reyes', 'Volkov', 'Adeyemi', 'Thorne', 'Bellamy', 'Ferro', 'Nakano', 'Galloway'];
  const JOBS = ['jazz pianist', 'night manager', 'art appraiser', 'dock foreman', 'bookkeeper', 'florist', 'cab dispatcher', 'arcade owner', 'gallery intern', 'rival collector', 'chauffeur', 'watchmaker', 'radio host', 'pastry chef', 'stage magician', 'locksmith'];
  const LOOK = {
    coats: ['#6b3fa0', '#2d6f8f', '#8f2d5c', '#3a3f7a', '#7a4a2d', '#2d7a5c', '#5a2d7a', '#8f6b2d'],
    skins: ['#f3d2bd', '#e6b596', '#c98e6a', '#a0684a', '#7a4a32', '#5a3624'],
    hairs: ['#1c1424', '#4a2a1a', '#8a5a2a', '#d8b070', '#c0c0d0', '#a02a4a', '#2a3a8a'],
    hairStyle: ['short', 'bob', 'bun', 'curly', 'long', 'shaved'],
    hats: ['none', 'fedora', 'beret', 'cap', 'none', 'cloche'],
    extra: ['none', 'glasses', 'scarf', 'none', 'earring', 'tie'],
  };
  function makePerson(r, used) {
    let name; do { name = r.pick(FIRST) + ' ' + r.pick(LAST); } while (used.has(name) || used.has(name.split(' ')[0]));
    used.add(name); used.add(name.split(' ')[0]);
    return { name, look: { coat: r.pick(LOOK.coats), skin: r.pick(LOOK.skins), hair: r.pick(LOOK.hairs), style: r.pick(LOOK.hairStyle), hat: r.pick(LOOK.hats), extra: r.pick(LOOK.extra), accent: r.pick(['#ff6fb5', '#57d8ff', '#ffcf64', '#a78bfa', '#5cf2b0']) } };
  }

  // ---------- detective cases ----------
  // Physical traces: what the scene shows and what you notice on a suspect at interview.
  const TRACES = [
    { id: 'cinders', clue: 'Black rail-yard cinders ground into the rug', obs: 'Boots dusted with black rail-yard cinders' },
    { id: 'tar', clue: 'A smear of harbor tar on the window latch', obs: 'Harbor tar on their shoe soles' },
    { id: 'glitter', clue: 'Pink stage glitter on the display glass', obs: 'Flecks of pink stage glitter on their collar' },
    { id: 'ink', clue: 'A note blotted with violet ink', obs: 'Violet ink stains on their fingertips' },
    { id: 'jasmine', clue: 'The sweet scent of jasmine perfume by the door', obs: 'Wears a strong jasmine perfume' },
    { id: 'sawdust', clue: 'Fresh sawdust beneath the lock', obs: 'Sawdust caught in their coat cuffs' },
    { id: 'mint', clue: 'A peppermint wrapper tucked under the desk', obs: 'Chews peppermints nonstop' },
    { id: 'chalk', clue: 'Blue billiard chalk on the door frame', obs: 'A smudge of blue billiard chalk on their sleeve' },
  ];
  const trace = (id) => TRACES.find((t) => t.id === id);
  const MOTIVES = [
    'owed {v} {n} city cash and was being pressed to pay it back',
    'was cut out of {v}\'s business plans last month and took it personally',
    'lost {prize} to {v} at auction and swore to get it back',
    'was about to be replaced by {v}\'s new partner',
    'had a bitter falling-out with {v} over a broken deal',
  ];
  const NO_MOTIVES = [
    'was the one {v} trusted with the keys, and now their job is on the line',
    'only gets paid if {prize} turns up safe',
    'has been {v}\'s loyal friend for twenty years',
    'had just signed a big deal with {v} that this crime ruins',
  ];
  const CRIMES = [
    { kind: 'theft', title: 'The Missing {Prize}', line: '{prize} vanished from {venue} around 11 PM.' },
    { kind: 'swap', title: 'The Fake {Prize}', line: 'Someone swapped {prize} at {venue} for a clever fake around 11 PM.' },
    { kind: 'blackout', title: 'Blackout at {venue}', line: 'The lights at {venue} went dark around 11 PM, and {prize} went with them.' },
  ];
  const cap = (s) => s.replace(/^the /i, '').replace(/^a /i, '').replace(/\b\w/g, (c) => c.toUpperCase());

  // A case: 4 suspects, one culprit. Motive: culprit + A. Broken alibi: culprit + B. Physical trace: culprit + C.
  // Each kind of evidence alone points at two people; any two kinds together point at exactly one.
  function makeCase(seed, n, from) {
    const r = rng(seed, 'case:' + n);
    const v = from ? venue(from.venue) : r.pick(VENUES);
    const crime = r.pick(CRIMES);
    const used = new Set();
    const victimP = makePerson(r, used);
    const victim = { name: victimP.name, role: 'owner of ' + v.name };
    const prize = from ? from.prize : v.prize;
    const fill = (s) => s.replace('{prize}', prize).replace('{Prize}', cap(prize)).replace('{venue}', v.name).replace('{v}', victim.name).replace('{n}', (r.int(8, 40) * 500).toLocaleString('en-US'));
    const people = [];
    for (let i = 0; i < 4; i++) {
      const p = makePerson(r, used);
      if (from && from.crew && from.crew[i]) { p.name = from.crew[i].name; if (from.crew[i].look) p.look = from.crew[i].look; }
      people.push(p);
    }
    const roles = r.shuffle(['culprit', 'motiveOnly', 'alibiOnly', 'traceOnly']);
    const traces = r.shuffle(TRACES.map((t) => t.id));
    const shared = traces[0];
    const alibiSpots = r.shuffle(VENUES.filter((x) => x.id !== v.id).map((x) => x.id));
    const jobs = r.shuffle(JOBS);
    const motives = r.shuffle(MOTIVES), clean = r.shuffle(NO_MOTIVES);
    let ti = 1, mi = 0, ci = 0;
    const suspects = people.map((p, i) => {
      const role = roles[i];
      const hasMotive = role === 'culprit' || role === 'motiveOnly';
      const alibiBroken = role === 'culprit' || role === 'alibiOnly';
      const tr = role === 'culprit' || role === 'traceOnly' ? shared : traces[ti++];
      return {
        id: 's' + i, name: p.name, look: p.look, job: jobs[i], role,
        temper: r.pick(['gentle', 'firm']),
        motive: hasMotive, motiveText: fill(hasMotive ? motives[mi++] : clean[ci++]),
        alibi: alibiSpots[i], alibiBroken, trace: tr,
      };
    });
    const culprit = suspects.find((s) => s.role === 'culprit').id;
    // scene hotspots: the trace, a time log, a red herring, and nothing
    const spots = r.shuffle([
      { kind: 'trace', text: trace(shared).clue, trace: shared },
      { kind: 'log', text: 'The door log shows the back entrance opened at 11:12 PM.' },
      { kind: 'herring', text: 'A crumpled Midnight Diner receipt, dated last week. A dead end.' },
      { kind: 'none', text: 'Nothing here but dust and a long-dead fern.' },
    ]);
    const slots = r.shuffle([0, 1, 2, 3, 4]).slice(0, 4);
    spots.forEach((s, i) => { s.slot = slots[i]; s.found = false; });
    return {
      id: 'c' + n, n, venue: v.id, title: fill(crime.title), summary: fill(crime.line).replace(/^./, (ch) => ch.toUpperCase()), victim, prize, suspects, culprit,
      spots, reward: 500 + r.int(0, 6) * 100 + (district(v.d).tier - 1) * 250,
      fromLedger: from ? from.title : null,
      // player progress
      status: 'lead', scene: false, notes: {}, evidence: [], pins: {}, wrong: [], accusations: 0, openedNight: 0,
    };
  }

  // Evidence cards the player has uncovered. applies = which suspects the card truly fits.
  function evidenceCards(c) {
    const cards = [];
    const tr = c.spots.find((s) => s.kind === 'trace');
    if (tr.found) cards.push({ id: 'e-trace', kind: 'physical', title: 'Scene trace', text: tr.text, applies: c.suspects.filter((s) => s.trace === tr.trace).map((s) => s.id) });
    for (const s of c.suspects) {
      const n = c.notes[s.id] || {};
      if (n.motive && s.motive) cards.push({ id: 'e-mot-' + s.id, kind: 'motive', title: 'Motive', text: `${s.name} ${s.motiveText}.`, applies: [s.id] });
      if (n.alibiChecked && s.alibiBroken) cards.push({ id: 'e-ali-' + s.id, kind: 'opportunity', title: 'Alibi broken', text: `${s.name} was not at ${venue(s.alibi).name} as claimed.`, applies: [s.id] });
    }
    return cards;
  }
  // Pure scoring of an accusation: pins = { cardId: suspectId }.
  function judge(c, suspectId) {
    const cards = evidenceCards(c);
    const pinned = cards.filter((k) => c.pins[k.id] === suspectId);
    const valid = pinned.filter((k) => k.applies.includes(suspectId));
    const kinds = new Set(valid.map((k) => k.kind));
    const correct = suspectId === c.culprit;
    return { correct, pinned: pinned.length, valid: valid.length, kinds: kinds.size, stars: correct ? Math.max(1, kinds.size) : 0 };
  }

  const DET_RANKS = [[0, 'Rookie'], [30, 'Detective'], [90, 'Sergeant'], [180, 'Inspector'], [320, 'Chief Inspector']];
  const BOSS_RANKS = [[0, 'Corner Hustler'], [40, 'Fixer'], [110, 'Lieutenant'], [220, 'Underboss'], [380, 'Kingpin of the Night']];
  function rankOf(table, pts) { let i = 0; for (let k = 0; k < table.length; k++) if (pts >= table[k][0]) i = k; return { i, name: table[i][1], next: table[i + 1] ? table[i + 1][0] : null, at: table[i][0] }; }

  const KIT = [
    { id: 'lamp', name: 'UV Lamp', cost: 900, desc: 'Scene hotspots that hold nothing fade out, so you search smarter.' },
    { id: 'coffee', name: 'Bottomless Coffee', cost: 1400, desc: '+2 hours of legwork every night.' },
    { id: 'informant', name: 'Informant Network', cost: 1800, desc: 'Rumor questions never count against an interview.' },
  ];

  // ---------- crime boss ----------
  const ROLES = {
    Planner: { smarts: 3, charm: 1 }, Driver: { nerve: 2, stealth: 2 }, Hacker: { smarts: 2, stealth: 2 },
    Face: { charm: 4 }, Safecracker: { stealth: 3, smarts: 1 }, Lookout: { stealth: 2, nerve: 2 },
  };
  const STATS = ['smarts', 'nerve', 'stealth', 'charm'];
  function makeRecruit(seed, key, used) {
    const r = rng(seed, 'recruit:' + key);
    const p = makePerson(r, used || new Set());
    const role = r.pick(Object.keys(ROLES));
    const st = {}; for (const k of STATS) st[k] = Math.min(10, r.int(2, 5) + (ROLES[role][k] || 0));
    const sum = STATS.reduce((a, k) => a + st[k], 0);
    return { id: 'm' + hash(seed + key).toString(36), name: p.name, look: p.look, role, ...st, xp: 0, lvl: 1, fee: 200 + sum * 25, wage: 30 + sum * 4, away: 0 };
  }
  const APPROACH = {
    quiet: { name: 'Quiet', stats: ['stealth', 'smarts'], pay: 0.8, heat: 0.5, beats: ['Slip past the night watch', 'Work the lock without a sound', 'Fade out the service door'] },
    smooth: { name: 'Smooth', stats: ['charm', 'smarts'], pay: 1.0, heat: 0.8, beats: ['Talk your way through the front desk', 'Keep everyone charmed and busy', 'Stroll out with a smile and a wave'] },
    bold: { name: 'Bold', stats: ['nerve', 'stealth'], pay: 1.35, heat: 1.5, beats: ['Roll up fast in a borrowed van', 'Grab the prize in ninety seconds flat', 'Lose the tail through the back streets'] },
  };
  const HEIST_VERBS = ['Lift', 'Borrow', 'Switch out', 'Make off with'];
  function makeHeist(seed, night, i, ctl) {
    const r = rng(seed, `heist:${night}:${i}`);
    const v = night === 1 && i === 0 ? r.pick(VENUES.filter((x) => district(x.d).tier === 1)) : r.pick(VENUES);
    const d = district(v.d);
    const diff = (night === 1 && i === 0 ? 2 : 3) + d.tier * 4 + (night === 1 && i === 0 ? 0 : r.int(0, 4)) + Math.min(8, Math.floor(night / 3));
    return { id: `h${night}-${i}`, venue: v.id, prize: v.prize, title: `${r.pick(HEIST_VERBS)} ${v.prize} from ${v.name}`, diff, pay: Math.round((500 + d.tier * 600 + r.int(0, 8) * 75) / 25) * 25, heat: 6 + d.tier * 4 };
  }
  // Chance each beat lands, for a crew + approach, and the odds of a clean-or-messy (2+ of 3) job.
  function heistOdds(h, crew, approach, control) {
    const a = APPROACH[approach];
    let score = 0; for (const m of crew) score += m[a.stats[0]] * 0.6 + m[a.stats[1]] * 0.4;
    if (crew.some((m) => m.role === 'Planner')) score += 1.5;
    score += Math.floor((control || 0) / 20);
    const p = Math.max(0.08, Math.min(0.95, 0.6 + (score - h.diff) * 0.06));
    const win = 3 * p * p * (1 - p) + p * p * p;
    return { p, score: Math.round(score * 10) / 10, win };
  }
  function runHeist(seed, key, h, crew, approach, control) {
    const r = rng(seed, 'run:' + key);
    const a = APPROACH[approach];
    const o = heistOdds(h, crew, approach, control);
    const beats = a.beats.map((t) => ({ text: t, ok: r() < o.p }));
    const hits = beats.filter((b) => b.ok).length;
    const grade = hits === 3 ? 'clean' : hits === 2 ? 'messy' : 'blown';
    const pay = grade === 'clean' ? Math.round(h.pay * a.pay) : grade === 'messy' ? Math.round(h.pay * a.pay * 0.5) : 0;
    const heat = Math.round(h.heat * a.heat * (grade === 'clean' ? 1 : grade === 'messy' ? 1.5 : 2));
    const benched = grade === 'blown' ? r.pick(crew).id : null;
    return { beats, grade, pay, heat, cred: grade === 'clean' ? 12 : grade === 'messy' ? 6 : 1, benched, odds: o };
  }
  const FRONTS = [
    { id: 'laundromat', name: 'Saltwind Laundromat', d: 'harbor', cost: 2500, income: 260, cover: 2 },
    { id: 'cabco', name: 'Night Owl Cab Co.', d: 'rail', cost: 2800, income: 300, cover: 2 },
    { id: 'noodles', name: 'Neon Noodle Bar', d: 'neon', cost: 3600, income: 380, cover: 2 },
    { id: 'records', name: 'Vinyl Vault Records', d: 'old', cost: 3400, income: 340, cover: 3 },
    { id: 'lantern', name: 'Lucky Lantern Diner', d: 'market', cost: 4800, income: 480, cover: 3 },
    { id: 'florist', name: 'Opaline Florist', d: 'uptown', cost: 5200, income: 520, cover: 4 },
  ];
  const frontIncome = (f, lvl) => Math.round(f.income * (1 + 0.5 * (lvl - 1)));
  const frontUpgrade = (f, lvl) => Math.round(f.cost * 0.6 * lvl);
  const RIVALS = [
    { id: 'velvet', name: 'Velvet Syndicate', home: 'neon', style: 'proud', color: '#ff6fb5', hint: 'Proud. They fold for anyone who shows them respect.', beats: 'negotiate' },
    { id: 'chrome', name: 'Chrome Saints', home: 'uptown', style: 'cunning', color: '#57d8ff', hint: 'Cunning. Schemes crumble when you simply hold your ground.', beats: 'stand' },
    { id: 'iron', name: 'Ironline Crew', home: 'rail', style: 'brash', color: '#a78bfa', hint: 'Brash. They charge in and can be outthought.', beats: 'outsmart' },
  ];
  const rival = (id) => RIVALS.find((x) => x.id === id);
  const TACTICS = {
    negotiate: { name: 'Negotiate', stat: 'charm', line: 'Your Face sets up a sit-down at the Midnight Diner over pie.' },
    outsmart: { name: 'Outsmart', stat: 'smarts', line: 'Your Planner reroutes their deliveries and books every storefront first.' },
    stand: { name: 'Hold firm', stat: 'nerve', line: 'Your crew keeps every shop open and refuses to budge an inch.' },
  };
  function turfOdds(crew, tactic, rv, night) {
    const st = TACTICS[tactic].stat;
    const vals = crew.map((m) => m[st]).sort((a, b) => b - a);
    const you = (vals[0] || 0) + (vals[1] || 0) * 0.5 + (rival(rv).beats === tactic ? 6 : 0);
    const str = 7 + Math.min(10, Math.floor(night / 2));
    // rival rolls str + 0..8 uniformly; we win when you > roll
    const win = Math.max(0.05, Math.min(0.95, (you - str) / 8));
    return { you: Math.round(you * 10) / 10, str, win };
  }
  function initialControl(seed) {
    const r = rng(seed, 'control');
    const c = {};
    for (const d of DISTRICTS) {
      const row = { you: d.id === 'harbor' ? 12 : 0 };
      for (const rv of RIVALS) row[rv.id] = rv.home === d.id ? 38 : r.int(0, 12);
      c[d.id] = row;
    }
    return c;
  }
  function controller(row) { let best = null, v = 0; for (const k of Object.keys(row)) if (row[k] > v) { v = row[k]; best = k; } return v >= 30 ? best : null; }
  // Move `amt` control in a district to `who`, taking from neutral ground first, then from the biggest other holder.
  function shift(row, who, amt) {
    const total = () => Object.values(row).reduce((a, b) => a + b, 0);
    let left = amt;
    const neutral = Math.max(0, 100 - total());
    const a = Math.min(left, neutral); row[who] += a; left -= a;
    while (left > 0) {
      const others = Object.keys(row).filter((k) => k !== who && row[k] > 0).sort((x, y) => row[y] - row[x]);
      if (!others.length) break;
      const t = Math.min(left, row[others[0]]); row[others[0]] -= t; row[who] += t; left -= t;
    }
    row[who] = Math.min(100, row[who]);
  }

  const API = { hash, rng, DISTRICTS, VENUES, venue, district, TRACES, trace, makeCase, evidenceCards, judge, DET_RANKS, BOSS_RANKS, rankOf, KIT,
    ROLES, STATS, makeRecruit, APPROACH, makeHeist, heistOdds, runHeist, FRONTS, frontIncome, frontUpgrade, RIVALS, rival, TACTICS, turfOdds, initialControl, controller, shift, makePerson };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.LedgerGen = API;
})(typeof window !== 'undefined' ? window : globalThis);
