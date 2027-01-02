// Fatespark: Another Life — rules and content (pure logic, no DOM). Loaded in the page (window.FateRules) and in node
// tests (module.exports). Everything here is modular on purpose so the single-region slice scales outward later:
//   ORIGINS + makeBackstory   Fate Roulette: a random origin and a procedural Day-1 backstory that sets how NPCs treat you
//   AGE (4 presets)           Childhood → Youth → Prime → Veteran, with persistent childhood traits
//   CORE (5) + BOARD (10)     one random, evolving Core Power; draft 5 abilities from the board
//   JobMastery                one shared 5-tier framework for every job (Blacksmith, Alchemist, Farmer in the slice)
//   makeWeapon                procedural weapons: archetype × material × catalyst × traits (flaws / masterwork)
//   INVENTIONS                past-life Earth inventions with a prototype → test → perfect loop
//   Roster                    one companion roster for every follower kind (beasts now; hires / family later)
//   LAND                      buyable plots of land (one in the slice)
// All money is pretend in-game "marks". No real money, tokens, purchases or wagering.
(function (root, factory) {
  const R = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = R; else root.FateRules = R;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VERSION = 1;

  // ---------------- seeded random ----------------
  function hash(str) { let h = 1779033703 ^ String(str).length; for (let i = 0; i < String(str).length; i++) { h = Math.imul(h ^ String(str).charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); } return (h >>> 0) || 1; }
  function rng(seed) { let a = typeof seed === 'number' ? seed >>> 0 : hash(seed); return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------------- items ----------------
  const ITEMS = {
    iron_ore: { name: 'Iron Ore', icon: '⛏', price: 8, kind: 'mat' },
    glimmer_ore: { name: 'Glimmer Ore', icon: '💎', price: 30, kind: 'mat' },
    iron_ingot: { name: 'Iron Ingot', icon: '⚙', price: 22, kind: 'mat' },
    glimmer_ingot: { name: 'Glimmersteel Ingot', icon: '🩵', price: 70, kind: 'mat' },
    wood: { name: 'Timber', icon: '🪵', price: 5, kind: 'mat' },
    herb: { name: 'Moonleaf Herb', icon: '🌿', price: 6, kind: 'mat' },
    seed: { name: 'Moonleaf Seeds', icon: '🌱', price: 3, kind: 'mat' },
    wheat: { name: 'Sunwheat', icon: '🌾', price: 7, kind: 'mat' },
    slime_gel: { name: 'Slime Gel', icon: '🫧', price: 9, kind: 'mat' },
    crystal: { name: 'Mana Crystal', icon: '💫', price: 25, kind: 'mat' },
    fang: { name: 'Beast Fang', icon: '🦴', price: 14, kind: 'catalyst' },
    ember_core: { name: 'Ember Core', icon: '🔥', price: 40, kind: 'catalyst' },
    treat: { name: 'Berry Treat', icon: '🍓', price: 6, kind: 'use' },
    tonic: { name: 'Healing Tonic', icon: '💊', price: 18, kind: 'use' },
    nails: { name: 'Iron Nails', icon: '🔗', price: 30, kind: 'goods' },
  };
  const SHOP = ['iron_ore', 'herb', 'seed', 'wood', 'treat', 'tonic', 'slime_gel'];

  // ---------------- age presets ----------------
  // One preset per life stage. scale = body size, the multipliers shape the stage; childhood training raises ceilings.
  const AGE = [
    { id: 'child', name: 'Childhood', alt: 'Hatchling', from: 0, scale: 0.64, hp: 0.7, dmg: 0.6, speed: 0.95, xpMul: 1.3 },
    { id: 'youth', name: 'Youth', alt: 'Juvenile', from: 13, scale: 0.86, hp: 0.9, dmg: 0.85, speed: 1.0, xpMul: 1.15 },
    { id: 'prime', name: 'Prime', alt: 'Alpha', from: 18, scale: 1.0, hp: 1.0, dmg: 1.0, speed: 1.02, xpMul: 1 },
    { id: 'veteran', name: 'Veteran', alt: 'Ancient', from: 45, scale: 1.0, hp: 0.95, dmg: 1.05, speed: 0.92, xpMul: 0.9 },
  ];
  function stageOf(age) { let s = AGE[0]; for (const a of AGE) if (age >= a.from) s = a; return s; }
  // "Train for a year" focuses: early years count double toward your future ceiling
  const FOCUS = {
    mana: { name: 'Mana', icon: '✨', text: 'Meditate at the shrine stones. Raises your magic ceiling and Core Power growth.' },
    combat: { name: 'Combat', icon: '💪', text: 'Spar with the gate guards. Raises max HP and damage.' },
    trade: { name: 'Trade', icon: '🔨', text: 'Help out at the forge and the herb shop. Raises job XP.' },
    wild: { name: 'Wild', icon: '🐾', text: 'Roam Whisperwood with the beasts. Raises taming and speed.' },
  };

  // ---------------- origins (Fate Roulette) ----------------
  const ORIGINS = {
    slime: { id: 'slime', name: 'Dew Slime', status: 'Monster', kind: 'monster', icon: '🫧', coins: 15, attitude: 'wary', priceMul: 1.25, spawn: 'hollow',
      base: { hp: 70, atk: 7 }, gift: { slime_gel: 3 }, blurb: 'A hatchling slime in the glowing depths of Glimmer Hollow.' },
    orphan: { id: 'orphan', name: 'Gate Orphan', status: 'Orphan', kind: 'human', icon: '🧣', coins: 8, attitude: 'ignored', priceMul: 1.1, spawn: 'gate',
      base: { hp: 80, atk: 8 }, gift: { treat: 2 }, blurb: 'A foundling sleeping under the Brightwater gate arch.' },
    commoner: { id: 'commoner', name: "Miller's Child", status: 'Commoner', kind: 'human', icon: '🌾', coins: 60, attitude: 'friendly', priceMul: 1.0, spawn: 'mill',
      base: { hp: 85, atk: 8 }, gift: { seed: 4, wood: 2 }, blurb: 'The youngest child of the Brightwater millers.' },
    noble: { id: 'noble', name: 'Exiled Noble', status: 'Noble', kind: 'human', icon: '👑', coins: 240, attitude: 'deferent', priceMul: 0.9, spawn: 'inn',
      base: { hp: 90, atk: 9 }, gift: { tonic: 2 }, blurb: 'The hidden heir of a fallen house, lying low at the Lantern Inn.' },
  };
  const ORIGIN_IDS = Object.keys(ORIGINS);
  const NAMES = { f: ['Aria', 'Nell', 'Sora', 'Mika', 'Lio', 'Rhea', 'Iris', 'Tamsin', 'Yuna', 'Esme', 'Kaia', 'Wren'], m: ['Kai', 'Theo', 'Ren', 'Jun', 'Bram', 'Emil', 'Rowan', 'Finn', 'Haru', 'Cass', 'Orin', 'Sol'],
    slime: ['Bloop', 'Drip', 'Glimmer', 'Puddle', 'Mochi', 'Dewdrop', 'Jelly', 'Ripple'] };
  const HOUSES = ['Valcrest', 'Ashmoor', 'Silverlake', 'Thornwell', 'Duskmere', 'Highgarden'];
  const EARTH_LIVES = ['a night-shift nurse', 'a bike mechanic', 'a chemistry teacher', 'a delivery driver', 'a software tester', 'a museum guide', 'a tow-truck driver', 'a line cook'];
  const EARTH_ENDS = ['fell asleep on the last train home', 'slipped on a rainy crosswalk', 'dozed off over a stack of unfinished homework', 'followed a strange light behind a vending machine'];
  const STORY = {
    slime: { open: ['You wake as a drop of glowing dew on the floor of Glimmer Hollow.', 'A crystal cracks and you ooze out, tiny, round and very awake.'],
      twist: ['The Glass Crawlers of the hollow treat you as prey.', 'A Mossback wolf pup keeps sniffing at you, curious rather than hungry.', 'Rumors say a slime that learns to speak can become a spirit of the vale.'],
      hook: ['Grow strong enough to leave the hollow.', 'Find out why you remember your old life.', 'Prove to Brightwater that a monster can be a neighbor.'] },
    orphan: { open: ['You wake under the gate arch of Brightwater with a thin blanket and an empty belly.', 'A kind baker left you on the steps of the Lantern Inn as a baby; now you sleep wherever it is warm.'],
      twist: ['Guard Captain Hale pretends not to see you, which is its own kind of kindness.', 'Someone left a locked iron charm with your blanket. It hums near crystals.', 'The street kids say the old smith takes in strays who can swing a hammer.'],
      hook: ['Earn enough marks to buy a place of your own.', 'Discover who left you the humming charm.', 'Become someone the whole town knows by name.'] },
    commoner: { open: ['You wake in the loft of the Brightwater mill to the clack of the water wheel.', 'Flour dust floats in the morning light of your family\'s mill house.'],
      twist: ['Your parents hope you will take over the mill one day.', 'Your older sibling left to become an adventurer and never wrote back.', 'Everyone in town already knows you, for better and worse.'],
      hook: ['Learn a trade that makes your family proud.', 'Find your missing sibling somewhere past Whisperwood.', 'Turn your past-life ideas into something the whole vale uses.'] },
    noble: { open: ['You wake in a rented room of the Lantern Inn, a signet ring hidden in your sock.', 'House {house} fell in a single night; a loyal steward smuggled you to Brightwater.'],
      twist: ['Rival houses would pay well to find the last {house} heir. Keep your head down.', 'The innkeeper knows who you are and quietly charges you less.', 'A letter in a code you don\'t know yet is sewn into your coat.'],
      hook: ['Reclaim the {house} name on your own terms.', 'Decide whether you want a throne at all.', 'Build something that no rival house can take away.'] },
  };
  function makeBackstory(originId, seed) {
    const r = rng('story:' + seed), o = ORIGINS[originId], S = STORY[originId];
    const sex = originId === 'slime' ? 'x' : r() < 0.5 ? 'f' : 'm';
    const name = originId === 'slime' ? pick(r, NAMES.slime) : pick(r, NAMES[sex]);
    const house = pick(r, HOUSES);
    const fill = (s) => s.replace(/\{house\}/g, house);
    const earth = `In your past life on Earth you were ${pick(r, EARTH_LIVES)} who ${pick(r, EARTH_ENDS)}. Now fate has chosen again.`;
    const age = 8 + Math.floor(r() * 2); // everyone starts as a kid (a slime counts its years in moon-cycles)
    return { name, sex, house: originId === 'noble' ? house : null, age, earth, open: fill(pick(r, S.open)), twist: fill(pick(r, S.twist)), hook: fill(pick(r, S.hook)), origin: o.id };
  }
  // how townsfolk and guards react to each origin (Day-1 reality)
  function greet(S, who) {
    const o = ORIGINS[S.origin] || ORIGINS.commoner;
    const L = {
      wary: { guard: 'A slime? Stay where I can see you, little one. No oozing on the market stalls.', shop: 'Er... marks are marks, I suppose. But I charge extra for cleaning the counter.' },
      ignored: { guard: 'Move along, kid. And stay out of the rain tonight.', shop: 'Look with your eyes, not your hands. Prices are prices.' },
      friendly: { guard: 'Morning! Tell your folks the gate wheel needs flour sacks again.', shop: 'Ah, the miller\'s kid! Fair prices for family friends.' },
      deferent: { guard: '...Good day, young master. I didn\'t see anything. Go on through.', shop: 'For a guest of such fine manners, a small discount.' },
    }[o.attitude];
    return L[who] || '';
  }

  // ---------------- Core Powers (one at random, evolves with use) ----------------
  const CORE = {
    hunger: { id: 'hunger', forms: ['Hunger Seed', 'Devourer', 'Maw of Plenty'], color: '#ff7ad9', icon: '🌀', text: 'Pull in a swirl of force. Beasts you knock out with it leave extra materials; each form hits harder.' },
    insight: { id: 'insight', forms: ['Keen Eye', 'Truthsight', 'Thousandfold Eye'], color: '#59d6ff', icon: '💡', text: 'See weak points: your next hits crit and crafting quality rises. Reveals creature stats.' },
    spark: { id: 'spark', forms: ['Ember Spark', 'Stormheart', 'Tempest Crown'], color: '#ffd36b', icon: '⚡', text: 'Throw a crackling bolt at the nearest foe; stronger forms chain between foes.' },
    verdant: { id: 'verdant', forms: ['Sprout Touch', 'Grovecaller', 'Verdant Sovereign'], color: '#6dffb0', icon: '🌱', text: 'Heal yourself and your companions and quicken crops nearby.' },
    echo: { id: 'echo', forms: ['Echo Step', 'Phantom Stride', 'Mirage Lord'], color: '#c77dff', icon: '💨', text: 'Blink forward, leaving a shimmering echo that distracts foes.' },
  };
  const CORE_IDS = Object.keys(CORE);
  const CORE_XP = [0, 60, 180];
  function coreForm(S) { const c = CORE[S.core.id]; let t = 0; for (let i = 0; i < CORE_XP.length; i++) if (S.core.xp >= CORE_XP[i]) t = i; return { tier: t, name: c.forms[t], next: CORE_XP[t + 1] || null }; }
  function coreUse(S, amount = 6) { const before = coreForm(S).tier; S.core.xp += amount * (has(S, 'silent-cast') ? 1.2 : 1) * (1 + (S.traits.mana || 0) * 0.08); const after = coreForm(S).tier; return after > before ? coreForm(S).name : null; }

  // ---------------- the Board (draft 5) ----------------
  const BOARD = [
    { id: 'inner-guide', name: 'Inner Guide', icon: '🗣', text: 'A calm inner voice offers hints. +10% XP for every job.' },
    { id: 'twin-mind', name: 'Twin Mind', icon: '💫', text: 'Think two thoughts at once: crafting timing windows are 35% wider.' },
    { id: 'pocket-realm', name: 'Pocket Realm', icon: '🎁', text: 'A tiny storage realm. Gathering yields +1 material.' },
    { id: 'silent-cast', name: 'Silent Cast', icon: '🌙', text: 'Use your Core Power without words: 35% shorter cooldown, +20% growth.' },
    { id: 'shade-dash', name: 'Shade Dash', icon: '👻', text: 'Dodges cover more ground and you cannot be hit mid-dash.' },
    { id: 'herald-aura', name: "Herald's Aura", icon: '👑', text: 'People listen to you: shop prices −10%, taming +10%.' },
    { id: 'forge-soul', name: 'Forge Soul', icon: '🔥', text: 'The anvil sings for you: Blacksmith XP +25%, masterwork traits more likely.' },
    { id: 'beast-kin', name: 'Beast Kin', icon: '🐾', text: 'Creatures sense a friend: taming +25%, companions hit 20% harder.' },
    { id: 'iron-hide', name: 'Iron Hide', icon: '💪', text: 'Tough as old boots: +25% max HP.' },
    { id: 'fortune-thread', name: 'Fortune Thread', icon: '🌟', text: 'Luck bends your way: +20% marks and loot.' },
  ];
  const BOARD_PICKS = 5;
  const has = (S, id) => !!(S && S.board && S.board.includes(id));
  function validDraft(ids) { return Array.isArray(ids) && ids.length === BOARD_PICKS && new Set(ids).size === BOARD_PICKS && ids.every((id) => BOARD.some((b) => b.id === id)); }

  // ---------------- Job Mastery (one framework, every job) ----------------
  const TIERS = [
    { n: 1, name: 'Apprentice', xp: 0, fail: 0.3, text: 'Basic tasks, frequent mistakes, learning the fundamentals.' },
    { n: 2, name: 'Journeyman', xp: 100, fail: 0.15, text: 'Reliable quality, steady income and custom orders.' },
    { n: 3, name: 'Artisan', xp: 280, fail: 0.07, text: 'Rare materials, advanced techniques, local fame.' },
    { n: 4, name: 'Master', xp: 600, fail: 0.03, text: 'Breakthrough crits: unique named creations.' },
    { n: 5, name: 'Grandmaster', xp: 1100, fail: 0, text: 'World-changing work that blends magic with Earth knowledge.' },
  ];
  const JOBS = {
    smith: { id: 'smith', name: 'Blacksmith', icon: '🔨', station: 'forge', boardBoost: 'forge-soul' },
    alchemy: { id: 'alchemy', name: 'Alchemist', icon: '🫙', station: 'cauldron', boardBoost: null },
    farm: { id: 'farm', name: 'Farmer', icon: '🌾', station: 'field', boardBoost: null },
  };
  const JobMastery = {
    tier(xp) { let t = TIERS[0]; for (const x of TIERS) if (xp >= x.xp) t = x; return t; },
    progress(xp) { const t = this.tier(xp), n = TIERS[t.n]; return n ? (xp - t.xp) / (n.xp - t.xp) : 1; },
    // quality 0..1 from the timing mini-game; returns { xp, tierUp }
    gain(S, job, quality) {
      const J = JOBS[job]; const before = this.tier(S.jobs[job] || 0).n;
      let xp = 10 + 20 * clamp(quality, 0, 1);
      xp *= stageOf(S.age).xpMul * (1 + (S.traits.trade || 0) * 0.06);
      if (has(S, 'inner-guide')) xp *= 1.1; if (J.boardBoost && has(S, J.boardBoost)) xp *= 1.25;
      if (S.flags.mentor && job === 'smith') xp *= 1.15;
      xp = Math.round(xp); S.jobs[job] = (S.jobs[job] || 0) + xp;
      const after = this.tier(S.jobs[job]).n;
      return { xp, tierUp: after > before ? this.tier(S.jobs[job]) : null };
    },
    failChance(S, job, quality) { return Math.max(0, this.tier(S.jobs[job] || 0).fail * (1.3 - quality)); },
  };

  // ---------------- procedural weapons ----------------
  const ARCH = { sword: { name: 'Sword', atk: 12, model: '1H_Sword' }, dagger: { name: 'Dagger', atk: 9, model: 'Knife', speed: 1.2 }, axe: { name: 'Axe', atk: 14, model: '1H_Axe' }, greatsword: { name: 'Greatsword', atk: 17, model: '2H_Sword', speed: 0.85 }, staff: { name: 'Staff', atk: 10, model: '2H_Staff', magic: 1.3 } };
  const MATS = { iron: { name: 'Iron', mul: 1, ingot: 'iron_ingot', tint: null }, glimmer: { name: 'Glimmersteel', mul: 1.45, ingot: 'glimmer_ingot', tint: '#9fe6ff', glow: 0x2aa8ff } };
  const CATALYST = { fang: { el: 'Rending', text: '+10% crit', tint: null }, ember_core: { el: 'Ember', text: 'burns foes', tint: '#ff9a5c', glow: 0xff5a1e } };
  const FLAWS = [{ id: 'brittle', name: 'Brittle', atk: -0.15 }, { id: 'heavy', name: 'Heavy', atk: -0.05, speed: -0.15 }, { id: 'dull', name: 'Dull', atk: -0.1 }];
  const MASTER = [{ id: 'keen', name: 'Keen', atk: 0.12 }, { id: 'weightless', name: 'Weightless', atk: 0.04, speed: 0.2 }, { id: 'selfmend', name: 'Self-Mending', atk: 0.06 }, { id: 'breaker', name: 'Armor-Breaker', atk: 0.18 }];
  function makeWeapon(S, { arch = 'sword', mat = 'iron', catalyst = null, quality = 0.5, seed = 1 } = {}) {
    const r = rng('wpn:' + seed), A = ARCH[arch] || ARCH.sword, M = MATS[mat] || MATS.iron;
    const tier = JobMastery.tier(S.jobs.smith || 0).n;
    const traits = [];
    const flawP = clamp(TIERS[tier - 1].fail * 1.6 * (1.2 - quality), 0, 0.9);
    if (r() < flawP) traits.push(pick(r, FLAWS));
    const mwP = clamp((tier - 1) * 0.14 + quality * 0.2 + (has(S, 'forge-soul') ? 0.12 : 0) - 0.08, 0, 0.9);
    if (r() < mwP) traits.push(pick(r, MASTER));
    let atk = A.atk * M.mul * (0.85 + quality * 0.3 + (tier - 1) * 0.06);
    for (const t of traits) atk *= 1 + (t.atk || 0);
    const C = catalyst && CATALYST[catalyst];
    if (C) atk *= 1.12;
    const stat = Math.max(4, Math.round(atk));
    const prefix = traits.map((t) => t.name).join(' ');
    const name = `${prefix ? prefix + ' ' : ''}${M.name} ${A.name}${C ? ' of ' + C.el : ''}`;
    return { uid: 'w' + seed.toString(36) + Math.floor(r() * 1e6).toString(36), arch, mat, catalyst: catalyst || null, atk: stat, traits: traits.map((t) => t.id), name, model: A.model, tint: (C && C.tint) || M.tint || null, glow: (C && C.glow) || M.glow || null, speed: (A.speed || 1) + traits.reduce((s, t) => s + (t.speed || 0), 0) };
  }

  // ---------------- past-life inventions ----------------
  const INVENTIONS = {
    bicycle: { id: 'bicycle', name: 'Bicycle', icon: '🛞', need: { iron_ingot: 2, slime_gel: 2, wood: 2 }, tests: 3, memory: 'Two wheels, a chain and pedals. Slime gel makes surprisingly good tires.',
      effect: 'Ride anywhere: +45% travel speed (toggle in the HUD).', fails: ['The chain slips off the sprocket. More teeth!', 'The slime tire pops on a pebble. Thicker gel.', 'You crash into a hay bale. Brakes would help.'] },
    lamp: { id: 'lamp', name: 'Mana-Cell Lamp', icon: '🔋', need: { crystal: 2, iron_ingot: 1 }, tests: 3, memory: 'A flashlight: a battery, a bulb and a switch. A mana crystal can be the battery.',
      effect: 'Lights the Hollow and reveals glimmer ore nodes. +1 ore when mining.', fails: ['The crystal overcharges and the lamp glows pink. Pretty, but useless.', 'The switch sticks. Smaller spring.', 'It works for three seconds. Better contact.'] },
    soap: { id: 'soap', name: 'Soap & Antiseptic', icon: '🧴', need: { herb: 3, slime_gel: 1, wheat: 1 }, tests: 3, memory: 'Clean hands save lives. Boil oils with ash, add herb extract.',
      effect: 'Tonics heal 50% more and the town likes you more (shop prices −5%).', fails: ['It foams... and then hardens into a brick.', 'Smells like a swamp. More moonleaf.', 'Too harsh; it stings. Gentler ratio.'] },
  };
  const INVENTION_IDS = Object.keys(INVENTIONS);
  function canBuild(S, id) { const I = INVENTIONS[id]; return !!I && Object.entries(I.need).every(([k, n]) => (S.inv[k] || 0) >= n); }
  function buildPrototype(S, id) {
    const I = INVENTIONS[id]; const st = S.inventions[id] || (S.inventions[id] = { built: false, progress: 0, perfect: false });
    if (st.built) return { ok: false, msg: 'Prototype already built.' };
    if (!canBuild(S, id)) return { ok: false, msg: 'Missing materials.' };
    for (const [k, n] of Object.entries(I.need)) take(S, k, n);
    st.built = true; st.progress = 10; return { ok: true };
  }
  function testPrototype(S, id, quality, r) {
    const I = INVENTIONS[id]; const st = S.inventions[id];
    if (!st || !st.built || st.perfect) return { ok: false };
    const smithT = JobMastery.tier(S.jobs.smith || 0).n;
    const gain = Math.round(22 + 26 * clamp(quality, 0, 1) + smithT * 4 + (has(S, 'twin-mind') ? 6 : 0));
    st.progress = Math.min(100, st.progress + gain); st.tests = (st.tests || 0) + 1;
    const learned = JobMastery.gain(S, 'smith', quality * 0.6);
    if (st.progress >= 100) { st.perfect = true; return { ok: true, perfect: true, gain, learned }; }
    return { ok: true, perfect: false, gain, learned, note: I.fails[(st.tests - 1) % I.fails.length] };
  }

  // ---------------- companion roster (beasts now; hires, family and more later) ----------------
  const SPECIES = {
    fox: { id: 'fox', name: 'Puffhorn Fox', model: 'Fox', hp: 40, atk: 5, tame: 0.55, drops: { fang: 1 }, zone: 'wood', h: 0.7, tint: '#ffb3e0' },
    wolf: { id: 'wolf', name: 'Mossback Wolf', model: 'Wolf', hp: 70, atk: 8, tame: 0.38, drops: { fang: 2 }, zone: 'wood', h: 0.95, tint: '#9fd8a0' },
    stag: { id: 'stag', name: 'Glimmer Stag', model: 'Stag', hp: 90, atk: 9, tame: 0.3, drops: { crystal: 1 }, zone: 'wood', h: 1.7, tint: '#b8e6ff', glow: 0x2a78ff },
    crawler: { id: 'crawler', name: 'Glass Crawler', model: 'Spider', hp: 50, atk: 7, tame: 0.25, drops: { crystal: 1, slime_gel: 1 }, zone: 'hollow', h: 0.75, tint: '#b6f3ff', glow: 0x2299ff },
    slime: { id: 'slime', name: 'Dew Slime', model: 'slime', hp: 30, atk: 4, tame: 0.6, drops: { slime_gel: 2 }, zone: 'hollow', h: 0.7, tint: '#7af0ff' },
  };
  const Roster = {
    max: 6,
    add(S, entry) { if (S.roster.length >= this.max) return null; const e = { id: 'c' + (S.rosterSeq = (S.rosterSeq || 0) + 1), kind: 'beast', level: 1, bond: 10, active: true, ...entry }; for (const x of S.roster) if (e.active && x.kind === e.kind) x.active = false; S.roster.push(e); return e; },
    active(S) { return S.roster.find((c) => c.active) || null; },
    setActive(S, id) { for (const c of S.roster) c.active = c.id === id ? !c.active : false; },
    tameChance(S, species, hpFrac, treat) {
      const sp = SPECIES[species]; let p = sp.tame + (1 - clamp(hpFrac, 0, 1)) * 0.35 + (treat ? 0.2 : 0) + (S.traits.wild || 0) * 0.04;
      if (has(S, 'beast-kin')) p += 0.25; if (has(S, 'herald-aura')) p += 0.1; if (S.origin === 'slime' && species === 'slime') p += 0.25;
      return clamp(p, 0.05, 0.95);
    },
  };

  // ---------------- land ----------------
  const LAND = { hillcrest: { id: 'hillcrest', name: 'Hillcrest Plot', price: 400, text: 'A sunny hillside east of Brightwater with room for a cottage, garden beds and a beast pen.' } };

  // ---------------- state ----------------
  function has2(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function give(S, id, n = 1) { if (!ITEMS[id] || n <= 0) return 0; S.inv[id] = (S.inv[id] || 0) + n; return n; }
  function take(S, id, n = 1) { if ((S.inv[id] || 0) < n) return false; S.inv[id] -= n; if (!S.inv[id]) delete S.inv[id]; return true; }
  function priceOf(S, id, selling = false) {
    const base = ITEMS[id].price; if (selling) return ITEMS[id].kind === 'goods' ? base : Math.max(1, Math.round(base * 0.5));
    let m = (ORIGINS[S.origin] || ORIGINS.commoner).priceMul; if (has(S, 'herald-aura')) m *= 0.9; if (S.inventions.soap && S.inventions.soap.perfect) m *= 0.95;
    return Math.max(1, Math.round(base * m));
  }
  function maxHp(S) { const o = ORIGINS[S.origin] || ORIGINS.commoner; const st = stageOf(S.age); return Math.round((o.base.hp + (S.level - 1) * 8 + (S.traits.combat || 0) * 6) * st.hp * (has(S, 'iron-hide') ? 1.25 : 1) * (S.origin === 'slime' ? 0.8 + 0.2 * AGE.indexOf(st) : 1)); }
  function attack(S) { const o = ORIGINS[S.origin] || ORIGINS.commoner; const st = stageOf(S.age); const w = S.weapon ? S.weapon.atk : 3; return Math.round((o.base.atk + w + (S.level - 1) * 1.5 + (S.traits.combat || 0) * 1.5) * st.dmg); }
  function levelXp(l) { return 40 + l * 30; }
  function gainXp(S, n) { S.xp += Math.round(n * stageOf(S.age).xpMul); let ups = 0; while (S.xp >= levelXp(S.level)) { S.xp -= levelXp(S.level); S.level++; ups++; } return ups; }
  function newGame(seed, forceOrigin, forceCore) {
    const r = rng('fate:' + seed);
    const origin = ORIGINS[forceOrigin] ? forceOrigin : pick(r, ORIGIN_IDS);
    const core = CORE[forceCore] ? forceCore : pick(r, CORE_IDS);
    const story = makeBackstory(origin, seed);
    const O = ORIGINS[origin];
    const S = { v: VERSION, seed: String(seed), created: Date.now(), updatedAt: 0, origin, story, name: story.name, age: story.age, day: 1, hour: 8,
      core: { id: core, xp: 0 }, board: [], drafted: false, level: 1, xp: 0, coins: O.coins, inv: {}, jobs: { smith: 0, alchemy: 0, farm: 0 },
      traits: {}, training: [], inventions: {}, weapon: null, weapons: [], roster: [], rosterSeq: 0, land: {}, flags: {}, stats: { skirmishes: 0, tamed: 0, knockouts: 0, crafted: 0 },
      field: [], hp: 0, pos: null, yaw: 0, riding: false };
    for (const [k, n] of Object.entries(O.gift)) give(S, k, n);
    S.hp = maxHp(S);
    return S;
  }
  // a year passes: Time-Skip Arc ("Train for a year")
  function trainYear(S, focus) {
    if (!FOCUS[focus]) return null;
    const before = stageOf(S.age);
    const w = before.id === 'child' ? 2 : 1; // what you do young counts double, forever
    S.traits[focus] = (S.traits[focus] || 0) + w; S.training.push({ age: S.age, focus });
    S.age += 1; S.day += 30;
    if (focus === 'trade') { S.jobs.smith += 14; S.jobs.alchemy += 8; S.jobs.farm += 8; }
    if (focus === 'mana') coreUse(S, 14);
    gainXp(S, 30);
    const after = stageOf(S.age);
    return { stageUp: after.id !== before.id ? after : null, weight: w };
  }
  // Accept only the known shape (localStorage can hold anything)
  function sanitizeSave(d) {
    if (!d || typeof d !== 'object' || d.v !== VERSION || !ORIGINS[d.origin] || !d.core || !CORE[d.core.id]) return null;
    const S = newGame(d.seed || '1', d.origin, d.core.id);
    const num = (v, a, b, def) => (typeof v === 'number' && isFinite(v) ? clamp(v, a, b) : def);
    S.story = d.story && typeof d.story === 'object' ? d.story : S.story; S.name = String(d.name || S.name).slice(0, 24);
    S.created = num(d.created, 0, 9e15, Date.now()); S.updatedAt = num(d.updatedAt, 0, 9e15, 0);
    S.age = num(d.age, 0, 120, S.age); S.day = num(d.day, 1, 1e6, 1); S.hour = num(d.hour, 0, 24, 8);
    S.core.xp = num(d.core.xp, 0, 1e7, 0); S.board = Array.isArray(d.board) ? d.board.filter((id) => BOARD.some((b) => b.id === id)).slice(0, BOARD_PICKS) : []; S.drafted = !!d.drafted && S.board.length === BOARD_PICKS;
    S.level = num(d.level, 1, 999, 1); S.xp = num(d.xp, 0, 1e7, 0); S.coins = num(d.coins, 0, 1e9, 0);
    S.inv = {}; if (d.inv && typeof d.inv === 'object') for (const [k, n] of Object.entries(d.inv)) if (ITEMS[k] && typeof n === 'number' && n > 0) S.inv[k] = Math.min(9999, Math.floor(n));
    for (const j of Object.keys(JOBS)) S.jobs[j] = num(d.jobs && d.jobs[j], 0, 1e7, 0);
    S.traits = {}; if (d.traits) for (const f of Object.keys(FOCUS)) if (d.traits[f]) S.traits[f] = num(d.traits[f], 0, 200, 0);
    S.training = Array.isArray(d.training) ? d.training.slice(-120) : [];
    S.inventions = {}; if (d.inventions) for (const id of INVENTION_IDS) { const x = d.inventions[id]; if (x) S.inventions[id] = { built: !!x.built, progress: num(x.progress, 0, 100, 0), perfect: !!x.perfect, tests: num(x.tests, 0, 999, 0) }; }
    const okW = (w) => w && typeof w === 'object' && ARCH[w.arch] && MATS[w.mat] && typeof w.atk === 'number';
    S.weapons = Array.isArray(d.weapons) ? d.weapons.filter(okW).slice(0, 40) : []; S.weapon = okW(d.weapon) ? d.weapon : null;
    S.roster = Array.isArray(d.roster) ? d.roster.filter((c) => c && SPECIES[c.species]).slice(0, Roster.max) : []; S.rosterSeq = num(d.rosterSeq, 0, 1e6, S.roster.length);
    S.land = {}; if (d.land) for (const id of Object.keys(LAND)) if (d.land[id]) S.land[id] = true;
    S.flags = d.flags && typeof d.flags === 'object' ? { ...d.flags } : {};
    S.stats = { ...S.stats, ...(d.stats || {}) };
    S.field = Array.isArray(d.field) ? d.field.filter((f) => f && typeof f.plot === 'string').slice(0, 12) : [];
    S.hp = num(d.hp, 1, 1e6, maxHp(S)); S.riding = !!d.riding; S.yaw = num(d.yaw, -100, 100, 0);
    S.pos = d.pos && typeof d.pos.x === 'number' && typeof d.pos.z === 'number' ? { x: clamp(d.pos.x, -200, 200), y: num(d.pos.y, -50, 200, 0), z: clamp(d.pos.z, -200, 200) } : null;
    return S;
  }

  return { VERSION, rng, hash, pick, clamp, ITEMS, SHOP, AGE, stageOf, FOCUS, ORIGINS, ORIGIN_IDS, makeBackstory, greet, CORE, CORE_IDS, CORE_XP, coreForm, coreUse,
    BOARD, BOARD_PICKS, has, validDraft, TIERS, JOBS, JobMastery, ARCH, MATS, CATALYST, makeWeapon, INVENTIONS, INVENTION_IDS, canBuild, buildPrototype, testPrototype,
    SPECIES, Roster, LAND, give, take, priceOf, maxHp, attack, levelXp, gainXp, newGame, trainYear, sanitizeSave, has2 };
});
