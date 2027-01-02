// Aethelgard: Reborn — shared rules (browser + node). Skills, the Awakening combo bonuses, ranks, XP, items, quests and
// save cleaning. The browser loads this as a classic script (window.AethRules); the server and unit tests require() it.
// In-game currency only: gold and Royal Merit are pretend game values. No real money, no tokens, nothing to buy.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./content')); else root.AethRules = factory(root.AethContent);
})(typeof self !== 'undefined' ? self : this, function (Content) {
  const CATEGORIES = [
    { id: 'martial', name: 'Martial & Vanguard', short: 'Martial', color: '#ff7a6b', icon: '⚔️' },
    { id: 'arcane', name: 'Arcane & Elemental', short: 'Arcane', color: '#59d6ff', icon: '✨' },
    { id: 'stealth', name: 'Stealth, Mobility & Survival', short: 'Stealth', color: '#8c7bff', icon: '🌒' },
    { id: 'craft', name: 'Crafting, Utility & Economy', short: 'Crafting', color: '#ffd36b', icon: '⚒️' },
    { id: 'command', name: 'Command, Social & Soulbound', short: 'Command', color: '#ff7ad9', icon: '👑' },
  ];
  // kind: 'active' (button casts it), 'passive' (always on; the button shows its state), 'toggle'.
  // cd = cooldown seconds, mp = mana cost. Every skill has a visible effect in the world (see aethelgard/skills.js).
  const SKILLS = [
    { id: 'devourer', cat: 'martial', name: "Devourer's Maw", kind: 'active', cd: 14, mp: 15, icon: '🦷', desc: 'Consume a nearby foe or incoming projectile: damage it, gain +20% attack and stamina for 15s.' },
    { id: 'bastion', cat: 'martial', name: 'Bastion Ward', kind: 'active', cd: 18, mp: 20, icon: '🛡️', desc: 'Raise an evolving barrier. Once it has absorbed enough, it bursts into a counter-aura that strikes nearby foes.' },
    { id: 'starfall', cat: 'martial', name: 'Starfall Flurry', kind: 'active', cd: 10, mp: 12, icon: '🌠', desc: 'Six rapid strikes on the foe ahead. Each hit staggers and the flurry breaks armor.' },
    { id: 'laststand', cat: 'martial', name: 'Last Stand', kind: 'passive', cd: 0, mp: 0, icon: '🔥', desc: 'Once per encounter, survive a lethal hit at 1 HP and gain 3s of super armor.' },
    { id: 'siegebreaker', cat: 'martial', name: 'Siegebreaker', kind: 'active', cd: 12, mp: 18, icon: '🔨', desc: 'Ground-shattering slam: heavy AoE knockback, double damage to armored foes and barricades.' },
    { id: 'silentcast', cat: 'arcane', name: 'Silent Casting', kind: 'active', cd: 1.6, mp: 8, icon: '🔮', desc: 'Instant tier 1–2 spells with no cast time: alternates Ember Bolt and Frost Shard (slows).' },
    { id: 'cataclysm', cat: 'arcane', name: 'Cataclysm', kind: 'active', cd: 40, mp: 30, icon: '☄️', desc: 'Pour out ALL your mana into a huge blast ahead. Afterwards you are Exhausted for 8s.' },
    { id: 'heartgrip', cat: 'arcane', name: 'Heartgrip', kind: 'active', cd: 16, mp: 20, icon: '🫀', desc: 'Necrotic grip: stun a foe for 2.5s. Non-boss foes under 25% HP are executed.' },
    { id: 'phantomhand', cat: 'arcane', name: 'Phantom Hand', kind: 'active', cd: 6, mp: 10, icon: '🖐️', desc: 'Invisible telekinesis: shove a close foe away or pull a distant one to you, interrupting its attack.' },
    { id: 'riftattune', cat: 'arcane', name: 'Rift Attunement', kind: 'active', cd: 20, mp: 5, icon: '🌀', desc: 'Passive: double mana regen, +15% damage vs rift creatures. Active: Rift Sight reveals hidden rift caches.' },
    { id: 'umbral', cat: 'stealth', name: 'Umbral Step', kind: 'active', cd: 12, mp: 14, icon: '🌑', desc: 'Blink into the shadow behind a foe. Your next strike is a guaranteed ambush crit (x2.5).' },
    { id: 'pilfer', cat: 'stealth', name: 'Pilfer', kind: 'active', cd: 8, mp: 6, icon: '🫳', desc: 'Snatch a consumable or material from a foe — or disarm a bandit (halves its damage). Once per foe.' },
    { id: 'deathecho', cat: 'stealth', name: 'Death Echo', kind: 'passive', cd: 0, mp: 0, icon: '👁️', desc: 'When you fall solo or in a dungeon, replay the fatal strike. Press to recall the last hit you took.' },
    { id: 'blinkgate', cat: 'stealth', name: 'Blink Gate', kind: 'active', cd: 7, mp: 12, icon: '✴️', desc: 'Teleport up to 22m to the spot you are looking at.' },
    { id: 'wayfinder', cat: 'stealth', name: "Wayfinder's Instinct", kind: 'active', cd: 15, mp: 4, icon: '🧭', desc: 'Passive: +10% move speed, foes and unfound places show on the compass. Active: a glowing trail to your quest.' },
    { id: 'oracle', cat: 'craft', name: 'Oracle Mind', kind: 'active', cd: 8, mp: 6, icon: '🧠', desc: 'Analyze a foe: reveals weakness, HP and drops, and you deal +20% damage to it.' },
    { id: 'voidsatchel', cat: 'craft', name: 'Void Satchel', kind: 'active', cd: 20, mp: 0, icon: '🎒', desc: 'Passive: +20 bag slots. Active: eat a field ration from the void (3 a day): heal 40% over 5s.' },
    { id: 'transmute', cat: 'craft', name: 'Transmute', kind: 'active', cd: 10, mp: 15, icon: '⚗️', desc: 'In a fight: conjure a spike trap. Out of combat: turn 3 ores/cores into a piece of gear.' },
    { id: 'appraiser', cat: 'craft', name: "Appraiser's Eye", kind: 'active', cd: 5, mp: 0, icon: '💎', desc: 'Passive: merchants sell 20% cheaper and buy 30% higher. Active: appraise relics to reveal their true value.' },
    { id: 'runic', cat: 'craft', name: 'Runic Engraving', kind: 'active', cd: 25, mp: 15, icon: 'ᚱ', desc: 'Engrave a flame rune on your weapon for 30s: +30% damage as fire.' },
    { id: 'soulnaming', cat: 'command', name: 'Soul Naming', kind: 'active', cd: 6, mp: 0, icon: '🐺', desc: 'Name a weakened beast to bind it as your companion (−20 max mana). It evolves after 5 victories (−10 more).' },
    { id: 'dread', cat: 'command', name: 'Dread Aura', kind: 'toggle', cd: 1, mp: 0, icon: '😱', desc: 'Toggle: nearby foes lose 30% attack speed and 20% defense; weak ones may flee. Drains 2 mana/s.' },
    { id: 'pact', cat: 'command', name: 'Binding Pact', kind: 'active', cd: 10, mp: 0, icon: '📜', desc: 'Offer a non-lethal wager duel to a bandit or duelist. Win for loot and faction favor. In-game items only.' },
    { id: 'partylink', cat: 'command', name: 'Party Link', kind: 'active', cd: 24, mp: 20, icon: '🔗', desc: 'Share buffs and cooldowns with your companion (or call an Echo Squire for 20s). Rally: both heal 15%, +20% attack.' },
    { id: 'merit', cat: 'command', name: 'Merit Multiplier', kind: 'active', cd: 20, mp: 5, icon: '🏅', desc: 'Passive: +10% Royal Merit from bounties and captures. Active: mark a bounty — defeat it in 20s for double merit.' },
  ];
  const SKILL = Object.fromEntries(SKILLS.map((s) => [s.id, s]));
  const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

  // The Awakening combo rules (owner's design doc):
  //  · Versatile Reborn: 3 skills from 3 different categories → +5% XP and +5% Royal Merit.
  //  · Focused Hybrid: a 2 + 1 split across two categories → +8% damage (potency) for skills of the doubled category.
  //  · Three from one category: no combo bonus.
  function comboBonus(ids) {
    const list = (Array.isArray(ids) ? ids : []).filter((id) => SKILL[id]);
    const uniq = [...new Set(list)];
    const out = { valid: uniq.length === 3 && list.length === 3, type: 'none', name: 'No combo bonus', text: '', xpMult: 1, meritMult: 1, focusCat: null, focusDmg: 0 };
    if (!out.valid) { out.text = `Choose ${3 - Math.min(3, uniq.length)} more skill${3 - uniq.length === 1 ? '' : 's'}.`; return out; }
    const counts = {};
    for (const id of uniq) counts[SKILL[id].cat] = (counts[SKILL[id].cat] || 0) + 1;
    const cats = Object.keys(counts);
    if (cats.length === 3) Object.assign(out, { type: 'versatile', name: 'Versatile Reborn', text: '+5% XP and +5% Royal Merit (three different paths)', xpMult: 1.05, meritMult: 1.05 });
    else if (cats.length === 2) {
      const focus = cats.find((c) => counts[c] === 2);
      Object.assign(out, { type: 'focused', name: 'Focused Hybrid', focusCat: focus, focusDmg: 0.08, text: `+8% damage for ${CAT[focus].name} skills` });
    } else out.text = 'All three from one path: no combo bonus.';
    return out;
  }
  // Damage / potency multiplier for one skill under a build.
  function skillPotency(ids, skillId) {
    const b = comboBonus(ids); const s = SKILL[skillId];
    return b.type === 'focused' && s && s.cat === b.focusCat ? 1 + b.focusDmg : 1;
  }

  // Adventurer ranks come from Royal Merit. Rank C unlocks the Astral Ascent respec ritual.
  const RANKS = [{ id: 'F', merit: 0 }, { id: 'E', merit: 25 }, { id: 'D', merit: 80 }, { id: 'C', merit: 160 }];
  const rankOf = (merit) => { let r = RANKS[0]; for (const k of RANKS) if ((merit || 0) >= k.merit) r = k; return r.id; };
  const nextRank = (merit) => RANKS.find((k) => k.merit > (merit || 0)) || null;
  const canRespec = (save) => rankOf(save.merit) === 'C' && (save.inv || []).some((s) => s.id === 'rift_shard' && s.n > 0);
  const xpForLevel = (lv) => Math.round(60 * Math.pow(lv, 1.55)); // XP needed to go from lv to lv+1
  // Apply XP with the build's multiplier; returns { level, xp, gained, levels }.
  function addXp(level, xp, amount, skills) {
    const gained = Math.round(amount * comboBonus(skills).xpMult);
    let lv = level, x = xp + gained, levels = 0;
    while (x >= xpForLevel(lv) && lv < 50) { x -= xpForLevel(lv); lv++; levels++; }
    return { level: lv, xp: x, gained, levels };
  }
  function meritGain(amount, skills, { bounty = false } = {}) {
    let m = amount * comboBonus(skills).meritMult;
    if (bounty && (skills || []).includes('merit')) m *= 1.10;
    return Math.round(m);
  }
  const stats = (level) => ({ maxHp: 90 + level * 14, maxMp: 50 + level * 8, maxSt: 100 + level * 4, atk: 8 + level * 2.2, def: level * 0.8 });

  const RARITY = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  // slot: weapon | armor | use | mat | key | relic. value = base gold value.
  const ITEMS = {
    w_rusty: { name: 'Rusty Shortsword', slot: 'weapon', rarity: 'common', atk: 3, value: 8, icon: '🗡️' },
    w_iron: { name: 'Lumina Iron Sword', slot: 'weapon', rarity: 'uncommon', atk: 7, value: 40, icon: '⚔️' },
    w_fang: { name: 'Wolfang Saber', slot: 'weapon', rarity: 'rare', atk: 11, value: 95, icon: '🗡️' },
    w_staff: { name: 'Oakheart Staff', slot: 'weapon', rarity: 'uncommon', atk: 5, mag: 8, value: 45, icon: '🪄' },
    w_vask: { name: "Vask's Red Cleaver", slot: 'weapon', rarity: 'epic', atk: 16, value: 220, icon: '🪓' },
    w_rift: { name: 'Riftwarden Blade', slot: 'weapon', rarity: 'legendary', atk: 24, mag: 10, value: 600, icon: '🌌' },
    a_cloth: { name: 'Traveler Tunic', slot: 'armor', rarity: 'common', def: 2, value: 6, icon: '👕' },
    a_leather: { name: 'Ranger Leathers', slot: 'armor', rarity: 'uncommon', def: 6, value: 50, icon: '🦺' },
    a_chain: { name: 'Lumina Chainmail', slot: 'armor', rarity: 'rare', def: 11, value: 130, icon: '🥋' },
    a_rift: { name: 'Riftweave Mail', slot: 'armor', rarity: 'epic', def: 17, value: 320, icon: '🛡️' },
    p_health: { name: 'Health Potion', slot: 'use', rarity: 'common', heal: 0.45, value: 12, icon: '🧪' },
    p_mana: { name: 'Mana Potion', slot: 'use', rarity: 'common', mana: 0.5, value: 12, icon: '💧' },
    p_ration: { name: 'Field Ration', slot: 'use', rarity: 'common', heal: 0.25, value: 4, icon: '🍖' },
    m_pelt: { name: 'Wolf Pelt', slot: 'mat', rarity: 'common', value: 6, icon: '🐾' },
    m_ore: { name: 'Iron Ore', slot: 'mat', rarity: 'common', value: 5, icon: '🪨' },
    m_core: { name: 'Rift Core', slot: 'mat', rarity: 'uncommon', value: 18, icon: '🔷' },
    m_insignia: { name: 'Bandit Insignia', slot: 'mat', rarity: 'common', value: 7, icon: '🎖️' },
    r_relic: { name: 'Unappraised Relic', slot: 'relic', rarity: 'uncommon', value: 10, trueValue: 120, icon: '🏺' },
    k_ruin: { name: 'Old Watch Key', slot: 'key', rarity: 'rare', value: 0, icon: '🗝️' },
    k_rift: { name: 'Rift Seal Key', slot: 'key', rarity: 'epic', value: 0, icon: '🔑' },
    lockpick: { name: 'Lockpick', slot: 'use', rarity: 'common', value: 6, icon: '🪛' },
    ring_silver: { name: 'Lumina Silver Band', slot: 'gift', rarity: 'rare', value: 90, icon: '💍' },
    seed_wheat: { name: 'Wheat Seed', slot: 'mat', rarity: 'common', value: 2, icon: '🌱' },
    seed_herb: { name: 'Herb Seed', slot: 'mat', rarity: 'common', value: 6, icon: '🌿' },
    flower: { name: 'Meadow Flowers', slot: 'gift', rarity: 'common', value: 3, icon: '💐' },
    ledger: { name: "Noble's Ledger", slot: 'relic', rarity: 'rare', value: 60, stolen: true, icon: '📒' },
    sigil: { name: 'Aethel Sigil', slot: 'key', rarity: 'legendary', value: 0, icon: '🔆' },
    rift_shard: { name: 'Astral Ascent Rift Shard', slot: 'key', rarity: 'legendary', value: 0, icon: '💠' },
    // Demon Lord arc
    p_purify: { name: 'Purifying Dew', slot: 'use', rarity: 'uncommon', value: 18, icon: '💠', desc: 'Use near a weakened corrupted beast (under half health) to cleanse it. Cleansed beasts can be tamed.' },
    m_ichor: { name: 'Umbral Ichor', slot: 'mat', rarity: 'uncommon', value: 22, icon: '🫧', desc: 'Dark residue from a hunted corrupted beast.' },
    d_pact: { name: "The Regent's Pact", slot: 'key', rarity: 'epic', value: 0, icon: '📜', desc: "Corvin Ashmark's bargain with the Starless King, under his own seal." },
    t_nyx: { name: "Beastcaller's Thorn", slot: 'key', rarity: 'epic', value: 0, icon: '🥀', desc: 'Herald trophy: the black thorn-crown of Nyx the Beastcaller.' },
    charm_heart: { name: 'Heart of the Untamed', slot: 'key', rarity: 'legendary', value: 0, icon: '💜', desc: 'Skill synergy (carried): companions deal +25% damage; Soul Naming and cleansing work on beasts under 65% health; Dread Aura drains half the mana.' },
  };
  const SHOPS = {
    market: { name: "Tobin's Market", stock: ['p_health', 'p_mana', 'p_ration', 'p_purify', 'lockpick', 'ring_silver', 'seed_wheat', 'seed_herb', 'flower'] },
    smithy: { name: "Borin's Smithy", stock: ['w_iron', 'w_staff', 'w_fang', 'a_leather', 'a_chain', 'm_ore'] },
    fence: { name: 'Quiet Coin Fence', stock: ['lockpick'], fence: true },
  };
  const MERCHANT_STOCK = SHOPS.market.stock;
  function price(itemId, { selling = false, appraiser = false } = {}) {
    const it = ITEMS[itemId]; if (!it) return 0;
    const v = it.value;
    if (selling) return Math.max(1, Math.floor(v * 0.4 * (appraiser ? 1.3 : 1)));
    return Math.max(1, Math.ceil(v * (appraiser ? 0.8 : 1)));
  }
  const bagSize = (skills) => 24 + ((skills || []).includes('voidsatchel') ? 20 : 0);

  const QUESTS = Content.QUESTS;

  // Clean a save from the browser (or the database): known keys only, numbers clamped, strings short.
  const num = (v, lo, hi, d = 0) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const str = (v, n, d = '') => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').slice(0, n) : d);
  // Generic JSON cleaner for the data-driven systems sections (world, rep, relations, guilds, companions, economy…):
  // plain objects/arrays/strings/numbers/booleans only, bounded depth, key count, string length and number range.
  function cleanJson(v, depth = 0, budget = { n: 0 }) {
    if (++budget.n > 4000 || depth > 6) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? Math.max(-1e9, Math.min(1e9, v)) : 0;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') return str(v, 80);
    if (Array.isArray(v)) return v.slice(0, 120).map((x) => cleanJson(x, depth + 1, budget)).filter((x) => x !== null);
    if (v && typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v).slice(0, 160)) { if (!/^[A-Za-z0-9_\-]{1,40}$/.test(k)) continue; const c = cleanJson(v[k], depth + 1, budget); if (c !== null) o[k] = c; }
      return o;
    }
    return null;
  }
  const SYSTEM_KEYS = ['world', 'rep', 'rel', 'path', 'guilds', 'companions', 'props', 'business', 'farm', 'careers', 'household', 'settlement', 'events', 'clock', 'stats', 'demon'];
  function sanitizeSave(s) {
    if (!s || typeof s !== 'object') return null;
    const skills = Array.isArray(s.skills) ? [...new Set(s.skills.filter((id) => SKILL[id]))].slice(0, 3) : [];
    const inv = (Array.isArray(s.inv) ? s.inv : []).filter((x) => x && ITEMS[x.id]).slice(0, 80)
      .map((x) => ({ id: x.id, n: Math.floor(num(x.n, 1, 999, 1)), ...(x.appraised ? { appraised: true } : {}) }));
    const quests = {};
    for (const q of Object.keys(QUESTS)) {
      const v = s.quests && s.quests[q];
      if (v && typeof v === 'object') quests[q] = { stage: Math.floor(num(v.stage, 0, QUESTS[q].steps.length, 0)), done: !!v.done, count: Math.floor(num(v.count, 0, 99, 0)) };
    }
    const flags = {};
    if (s.flags && typeof s.flags === 'object') for (const k of Object.keys(s.flags).slice(0, 80)) { const v = s.flags[k]; if (/^[a-z0-9_]{1,40}$/i.test(k) && (typeof v === 'boolean' || typeof v === 'number')) flags[k] = v; }
    const pos = s.pos && typeof s.pos === 'object' ? { x: num(s.pos.x, -6000, 6000), y: num(s.pos.y, -500, 800), z: num(s.pos.z, -6000, 6000) } : null;
    const equip = { weapon: ITEMS[s.equip?.weapon]?.slot === 'weapon' ? s.equip.weapon : null, armor: ITEMS[s.equip?.armor]?.slot === 'armor' ? s.equip.armor : null };
    const comp = s.companion && typeof s.companion === 'object' && s.companion.name ? { name: str(s.companion.name, 20, 'Companion'), wins: Math.floor(num(s.companion.wins, 0, 9999)), evolved: !!s.companion.evolved, kind: str(s.companion.kind, 12, 'wolf') } : null;
    return {
      v: 1, name: str(s.name, 20, 'Reborn') || 'Reborn', preset: Math.floor(num(s.preset, 0, 7, 0)), skills,
      level: Math.floor(num(s.level, 1, 50, 1)), xp: Math.floor(num(s.xp, 0, 1e7)), merit: Math.floor(num(s.merit, 0, 1e6)), gold: Math.floor(num(s.gold, 0, 1e7)),
      hp: num(s.hp, 0, 1e5, 100), mp: num(s.mp, 0, 1e5, 50), pos, yaw: num(s.yaw, -100, 100), inDungeon: !!s.inDungeon,
      time: num(s.time, 0, 24, 9), weather: s.weather === 'rain' ? 'rain' : 'clear', inv, equip, quests, flags, companion: comp,
      discovered: (Array.isArray(s.discovered) ? s.discovered : []).filter((d) => typeof d === 'string' && /^[a-z_]{1,24}$/.test(d)).slice(0, 40),
      rations: Math.floor(num(s.rations, 0, 3, 3)), played: num(s.played, 0, 1e9), updatedAt: num(s.updatedAt, 0, 1e14, 0),
      created: !!s.created && skills.length === 3,
      ...Object.fromEntries(SYSTEM_KEYS.filter((k) => s[k] != null).map((k) => [k, cleanJson(s[k])])),
    };
  }

  return { CATEGORIES, CAT, SKILLS, SKILL, comboBonus, skillPotency, RANKS, rankOf, nextRank, canRespec, xpForLevel, addXp, meritGain, stats,
    RARITY, ITEMS, SHOPS, MERCHANT_STOCK, price, bagSize, QUESTS, sanitizeSave, cleanJson, SYSTEM_KEYS };
});
