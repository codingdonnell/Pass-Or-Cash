// Isekai mini-MMO: shared game data (server + browser). Loaded by Node with require() and by the browser as
// /game/data.js (sets window.ISEKAI). Pure data + deterministic map generation; no I/O.
(function (root, factory) {
  const d = factory();
  if (typeof module === 'object' && module.exports) module.exports = d; else root.ISEKAI = d;
})(typeof self !== 'undefined' ? self : this, function () {
  const TILE = 16; // world pixels per tile (art is painted at high resolution by world-art.js)
  const T = (i) => i; // world tile id (ground / objects)
  const D = (i) => 1000 + i; // character / monster / item sprite id (see world-art.js)

  // ---------- Progression ----------
  const MAX_LEVEL = 39; // first release: ranks F, E, D, C
  const RANKS = [
    { id: 'F', min: 1, color: 0x9aa4b8, css: '#9aa4b8', title: 'Rank F · Newcomer' },
    { id: 'E', min: 10, color: 0x48d1a0, css: '#48d1a0', title: 'Rank E · Awakened' },
    { id: 'D', min: 20, color: 0x4aa8ff, css: '#4aa8ff', title: 'Rank D · Ascendant' },
    { id: 'C', min: 30, color: 0xc77dff, css: '#c77dff', title: 'Rank C · Otherworld Hero' }
  ];
  const xpToNext = (lvl) => Math.round(30 + 18 * lvl + 2 * lvl * lvl);
  const rankOf = (lvl) => { let r = RANKS[0]; for (const x of RANKS) if (lvl >= x.min) r = x; return r; };

  const BASE = { hp: 100, atk: 10, def: 2, spd: 4.2, luck: 5 };
  const PER_LEVEL = { hp: 12, atk: 2, def: 0.5 };
  // Each rank evolution multiplies hp/atk/def and adds a little speed.
  const RANK_BONUS = { F: { mult: 1, spd: 0 }, E: { mult: 1.12, spd: 0.15 }, D: { mult: 1.26, spd: 0.3 }, C: { mult: 1.42, spd: 0.45 } };

  // ---------- Origins (rolled at character creation, one reroll) ----------
  const ORIGINS = {
    noble: { name: 'Noble Heir', weight: 8, rarity: 'Rare', sprite: D(99), portrait: 'noble', perk: 'Inheritance', perkText: 'Start with 300 extra gold. Townsfolk bow a little.',
      mods: { hp: 0, atk: 0, def: 0, luck: 2 }, gold: 300, start: 'town', greet: 'Ah! Welcome back, young heir. Your family\'s name still carries weight here.' },
    orphan: { name: 'Poor Orphan', weight: 18, rarity: 'Common', sprite: D(85), portrait: 'orphan', perk: 'Street Luck', perkText: '+8 Luck: more critical hits and better drops.',
      mods: { hp: 0, atk: 0, def: 0, luck: 8 }, gold: 20, start: 'forest', greet: 'Another stray? ...Fine. The guild takes anyone who can swing a stick.' },
    merchant: { name: "Merchant's Child", weight: 16, rarity: 'Common', sprite: D(98), portrait: 'merchant', perk: 'Haggler', perkText: '15% off at every shop, and you sell 10% higher.',
      mods: { hp: 0, atk: 0, def: 0, luck: 3 }, gold: 120, start: 'town', greet: 'You have your parents\' eye for a bargain. Don\'t rob me blind, alright?' },
    goblin: { name: 'Goblin', weight: 14, rarity: 'Uncommon', sprite: 'goblin', portrait: 'goblin', perk: 'Goblin Cunning', perkText: '+3 Attack. Forest monsters notice you later. Townsfolk eye you warily.',
      mods: { hp: 10, atk: 3, def: 0, luck: 2 }, gold: 40, start: 'forest', greet: 'A g-goblin?! ...You have a guild card? Well. Rules are rules. Welcome.' },
    slime: { name: 'Slime', weight: 12, rarity: 'Uncommon', sprite: D(108), portrait: 'slime', perk: 'Absorb', perkText: 'Absorb defeated monsters for small permanent buffs (up to +25).',
      mods: { hp: 30, atk: -1, def: -1, luck: 4 }, gold: 10, start: 'forest', greet: 'Is that... a talking slime? The System registered you, so I suppose you\'re an adventurer.' },
    knight: { name: 'Fallen Knight', weight: 12, rarity: 'Uncommon', sprite: D(96), portrait: 'knight', perk: 'Battle-Hardened', perkText: '+20 HP, +3 Defense, take 10% less damage.',
      mods: { hp: 20, atk: 1, def: 3, luck: 0 }, gold: 60, start: 'forest', greet: 'That crest on your armor... the old order fell years ago. Start over here, Sir Knight.' },
    sage: { name: 'Reincarnated Sage', weight: 6, rarity: 'Legendary', sprite: D(84), portrait: 'sage', perk: 'Ancient Memory', perkText: 'Skills hit 15% harder and evolve 25% faster.',
      mods: { hp: -10, atk: 1, def: 0, luck: 5 }, gold: 80, start: 'town', greet: 'Your eyes... you\'ve lived before, haven\'t you? The System seems almost nervous around you.' },
    farmer: { name: "Farmer's Kid", weight: 14, rarity: 'Common', sprite: D(88), portrait: 'farmer', perk: 'Green Thumb', perkText: 'Gathering sometimes gives +1 material.',
      mods: { hp: 10, atk: 0, def: 1, luck: 3 }, gold: 30, start: 'forest', greet: 'Calloused hands! Good. Folk who can work the land do well out there.' }
  };

  // ---------- Major skills: pick exactly 3, locked forever ----------
  // kind: melee | bolt (single target) | aoe (at nearest target) | chain | dash | heal | guard | pet | pull | copy
  const SKILL_TIERS = [0, 25, 100]; // uses needed for tier 1 / 2 / 3
  const TIER_POWER = [1, 1.35, 1.8], TIER_CD = [1, 0.9, 0.8];
  const SKILLS = {
    blade:     { name: 'Blade',       icon: '⚔️', color: 0xe8eef7, tiers: ['Blade', 'Swift Blade', 'Sword Saint'], kind: 'melee', range: 1.7, power: 1.7, cd: 900, desc: 'A sweeping slash in front of you.' },
    flame:     { name: 'Flame',       icon: '🔥', color: 0xff7a2f, tiers: ['Flame', 'Blaze', 'Inferno Lord'], kind: 'aoe', range: 6, radius: 1.6, power: 1.45, cd: 1800, desc: 'Hurl a fireball that bursts on impact.' },
    shadow:    { name: 'Shadow',      icon: '🌑', color: 0x8a5cff, tiers: ['Shadow', 'Phantom', 'Night Sovereign'], kind: 'dash', range: 4.5, power: 1.6, cd: 2600, desc: 'Blink behind a foe and strike a guaranteed critical.' },
    beast:     { name: 'Beast Tamer', icon: '🐺', color: 0xc9a26b, tiers: ['Beast Tamer', 'Pack Leader', 'Beast King'], kind: 'pet', range: 4, power: 0.55, cd: 14000, dur: 30000, desc: 'Call a spirit wolf that fights at your side.' },
    healer:    { name: 'Healer',      icon: '✨', color: 0x7dffb0, tiers: ['Healer', 'Cleric', 'Saint'], kind: 'heal', range: 5, power: 0.25, cd: 6000, desc: 'Heal yourself and party members nearby.' },
    shield:    { name: 'Shield',      icon: '🛡️', color: 0x7ec8ff, tiers: ['Shield', 'Bulwark', 'Aegis'], kind: 'guard', range: 4, power: 0.5, cd: 10000, dur: 6000, desc: 'Halve damage taken and draw monsters to you.' },
    lightning: { name: 'Lightning',   icon: '⚡', color: 0xfff35c, tiers: ['Lightning', 'Thunder', 'Storm Emperor'], kind: 'chain', range: 6, power: 1.15, cd: 2200, hits: 3, desc: 'Lightning that jumps between up to 3 foes.' },
    summoner:  { name: 'Summoner',    icon: '🔮', color: 0x5ce1ff, tiers: ['Summoner', 'Conjurer', 'Archsummoner'], kind: 'pet', range: 5, power: 0.8, cd: 16000, dur: 15000, desc: 'Summon a spirit that blasts nearby foes.' },
    alchemy:   { name: 'Alchemy',     icon: '⚗️', color: 0xb6ff5c, tiers: ['Alchemy', 'Transmuter', 'Grand Alchemist'], kind: 'aoe', range: 5, radius: 2, power: 1.2, cd: 3000, desc: 'Throw a volatile flask. Crafting costs 1 less material (min 1).' },
    archer:    { name: 'Archer',      icon: '🏹', color: 0xffd27a, tiers: ['Archer', 'Sharpshooter', 'Hawkeye'], kind: 'bolt', range: 8, power: 1.3, cd: 1000, desc: 'A long-range piercing shot.' },
    gravity:   { name: 'Gravity',     icon: '🌀', color: 0xb084ff, tiers: ['Gravity', 'Graviton', 'Singularity'], kind: 'pull', range: 4.5, power: 0.7, cd: 7000, desc: 'Pull nearby foes to you and slow them.' },
    copy:      { name: 'Copy',        icon: '🪞', color: 0xffffff, tiers: ['Copy', 'Mimic', 'Perfect Copy'], kind: 'copy', range: 6, power: 1.0, cd: 3000, desc: 'Copy the last skill used near you (or mimic your target).' }
  };
  const BASIC = { name: 'Attack', icon: '👊', kind: 'melee', range: 1.5, power: 1, cd: 650 };
  // Hidden Unique Skills: a matching combo unlocks once all three major skills reach tier 2.
  const UNIQUES = [
    { id: 'meteor', set: ['flame', 'lightning', 'gravity'], name: 'Meteor Fall', icon: '☄️', kind: 'nova', power: 3.2, radius: 4.5, color: 0xff5a2f },
    { id: 'paladin', set: ['blade', 'shield', 'healer'], name: "Paladin's Oath", icon: '🌟', kind: 'nova', power: 2.2, radius: 3.5, heal: 0.5, color: 0xffe27a },
    { id: 'monarch', set: ['shadow', 'summoner', 'copy'], name: 'Monarch of Shadows', icon: '👑', kind: 'nova', power: 2.8, radius: 4, color: 0x7a4cff },
    { id: 'wildhunt', set: ['beast', 'archer', 'summoner'], name: 'Wild Hunt', icon: '🐾', kind: 'nova', power: 2.8, radius: 5, color: 0xc9a26b },
    { id: 'philosopher', set: ['alchemy', 'flame', 'healer'], name: "Philosopher's Flame", icon: '🜂', kind: 'nova', power: 2.6, radius: 4, heal: 0.35, color: 0xffb84d },
    { id: 'thunderflash', set: ['blade', 'lightning', 'shadow'], name: 'Thunderflash Step', icon: '🌩️', kind: 'nova', power: 3, radius: 3.5, color: 0xfff35c },
    { id: 'horizon', set: ['gravity', 'shield', 'copy'], name: 'Event Horizon', icon: '🕳️', kind: 'nova', power: 2.6, radius: 4.5, color: 0x9b6bff },
    // two-skill resonances (checked after the three-skill sets)
    { id: 'blazeedge', set: ['blade', 'flame'], name: 'Blazing Edge', icon: '🗡️', kind: 'nova', power: 2.4, radius: 3, color: 0xff7a2f },
    { id: 'railgun', set: ['archer', 'lightning'], name: 'Railgun Arrow', icon: '🎯', kind: 'nova', power: 2.6, radius: 3, color: 0xfff35c },
    { id: 'guardian', set: ['healer', 'summoner'], name: 'Guardian Angel', icon: '😇', kind: 'nova', power: 1.6, radius: 4, heal: 0.6, color: 0xbff7ff },
    { id: 'packking', set: ['beast', 'gravity'], name: 'King of the Pack', icon: '🐺', kind: 'nova', power: 2.4, radius: 4, color: 0xc9a26b },
    { id: 'alchemyshadow', set: ['alchemy', 'shadow'], name: 'Venom Mist', icon: '☠️', kind: 'nova', power: 2.3, radius: 4, color: 0x9bff5c },
    { id: 'mirrorguard', set: ['copy', 'shield'], name: 'Mirror Guard', icon: '🪩', kind: 'nova', power: 2, radius: 3.5, color: 0xdfe8ff }
  ];
  const UNIQUE_CD = 30000;

  // ---------- Items, materials, blueprints ----------
  const ITEMS = {
    wood: { name: 'Wood', icon: '🪵', sell: 2 }, stone: { name: 'Stone', icon: '🪨', sell: 2 }, fiber: { name: 'Plant Fiber', icon: '🌾', sell: 2 },
    herb: { name: 'Herb', icon: '🌿', sell: 3 }, iron: { name: 'Iron Ore', icon: '⛓️', sell: 6 }, gel: { name: 'Slime Gel', icon: '💧', sell: 3 },
    fang: { name: 'Fang', icon: '🦷', sell: 4 }, silk: { name: 'Spider Silk', icon: '🕸️', sell: 5 }, ecto: { name: 'Ectoplasm', icon: '👻', sell: 8 },
    crystal: { name: 'Star Crystal', icon: '💎', sell: 30 }, core: { name: 'Titan Core', icon: '🔶', sell: 80 },
    potion: { name: 'Healing Potion', icon: '🧪', sell: 8, use: { heal: 0.45 } }, bandage: { name: 'Bandage', icon: '🩹', sell: 3, use: { heal: 0.25 } },
    soap: { name: 'Soap', icon: '🧼', sell: 40, use: { buff: 'xp', mult: 1.1, ms: 10 * 60000 } }, mayo: { name: 'Mayonnaise', icon: '🥫', sell: 60 },
    lantern: { name: 'Lantern', icon: '🏮', key: true }, filter: { name: 'Water Filter', icon: '🚰', key: true }, compass: { name: 'Compass', icon: '🧭', key: true },
    crossbow: { name: 'Crossbow', icon: '🎯', key: true }, bicycle: { name: 'Bicycle', icon: '🚲', key: true }
  };
  // "Memories from your old world": known from a level (or from Alchemy), crafted at a bench (town workshop or your home).
  const BLUEPRINTS = {
    bandage:  { out: 'bandage', qty: 2, mats: { fiber: 3, herb: 1 }, level: 1, effect: 'Heals 25% HP.' },
    lantern:  { out: 'lantern', qty: 1, mats: { iron: 2, wood: 2, gel: 2 }, level: 1, effect: 'Lights up the night (bigger light radius) and reveals Star Crystal veins.' },
    potion:   { out: 'potion', qty: 1, mats: { herb: 3, gel: 1 }, level: 2, effect: 'Heals 45% HP.' },
    soap:     { out: 'soap', qty: 1, mats: { herb: 2, gel: 2 }, level: 2, effect: 'Use for +10% XP for 10 minutes, or sell for 40 gold.' },
    filter:   { out: 'filter', qty: 1, mats: { stone: 3, fiber: 3, wood: 2 }, level: 3, effect: 'Clean water: HP regenerates 50% faster.' },
    compass:  { out: 'compass', qty: 1, mats: { iron: 3, stone: 2, gel: 1 }, level: 4, effect: 'Points to the raid boss and active world events.' },
    mayo:     { out: 'mayo', qty: 1, mats: { gel: 1, herb: 2, fang: 1 }, level: 5, effect: 'The legendary isekai condiment. Sells for 60 gold.' },
    crossbow: { out: 'crossbow', qty: 1, mats: { wood: 4, iron: 3, silk: 2 }, level: 6, effect: 'Basic attacks fire bolts (range 5) and deal +4 damage.' },
    bicycle:  { out: 'bicycle', qty: 1, mats: { iron: 6, wood: 3, silk: 2, fang: 2 }, level: 8, effect: 'Ride! +45% movement speed.' }
  };
  const SHOP = { potion: 25, bandage: 10, wood: 5, stone: 5, fiber: 5, herb: 7, gel: 7, iron: 16, silk: 14, fang: 10 };
  const CARAVAN_SHOP = { crystal: 70, silk: 9, iron: 10, potion: 15 }; // only during the Merchant Caravan event
  const BAG_SLOTS = 24, HOME_SLOTS = 30, STACK_MAX = 999;

  // ---------- Monsters ----------
  const MONSTERS = {
    slime:  { name: 'Slime', sprite: D(108), lvl: 1, hp: 32, atk: 5, def: 0, spd: 1.6, aggro: 3.5, drops: { gel: [1, 2, 0.9], herb: [1, 1, 0.2] } },
    rat:    { name: 'Thorn Rat', sprite: D(123), lvl: 2, hp: 42, atk: 7, def: 1, spd: 2.4, aggro: 4.5, drops: { fang: [1, 1, 0.5], fiber: [1, 2, 0.4] } },
    bat:    { name: 'Dusk Bat', sprite: D(120), lvl: 3, hp: 48, atk: 8, def: 1, spd: 3, aggro: 5, drops: { fang: [1, 1, 0.4], gel: [1, 1, 0.3] } },
    crab:   { name: 'Ember Crab', sprite: D(110), lvl: 5, hp: 85, atk: 11, def: 4, spd: 1.8, aggro: 4, drops: { iron: [1, 2, 0.6], stone: [1, 2, 0.5] } },
    spider: { name: 'Silk Spider', sprite: D(122), lvl: 6, hp: 95, atk: 13, def: 3, spd: 2.6, aggro: 5.5, drops: { silk: [1, 2, 0.8] } },
    beetle: { name: 'Iron Beetle', sprite: D(124), lvl: 7, hp: 140, atk: 14, def: 7, spd: 1.9, aggro: 4.5, drops: { iron: [1, 3, 0.7], fang: [1, 1, 0.3] } },
    ghost:  { name: 'Wisp', sprite: D(121), lvl: 9, hp: 130, atk: 18, def: 4, spd: 2.8, aggro: 6, drops: { ecto: [1, 1, 0.7], crystal: [1, 1, 0.05] } },
    duelist:{ name: 'Wandering Swordsman', sprite: D(97), lvl: 0, hp: 160, atk: 12, def: 3, spd: 3, aggro: 99, drops: {} },
    // update 2: bandits (a faction: robbable, friendly to outlaws), the wandering elite, townsfolk/travelers (innocents) and guards
    bandit: { name: 'Bandit', sprite: D(112), lvl: 6, hp: 110, atk: 12, def: 3, spd: 2.7, aggro: 5.5, faction: 'bandits', drops: { iron: [1, 1, 0.3], potion: [1, 1, 0.15] }, gold: [6, 18] },
    banditboss: { name: 'Bandit Chief Vex', sprite: D(111), lvl: 12, hp: 600, atk: 20, def: 6, spd: 2.6, aggro: 6.5, faction: 'bandits', scale: 1.5, drops: { crystal: [1, 1, 0.5], iron: [2, 3, 1] }, gold: [40, 80] },
    elite:  { name: 'Dread Ogre (Elite)', sprite: D(109), lvl: 14, hp: 1400, atk: 24, def: 7, spd: 2.0, aggro: 6, scale: 1.9, elite: true, drops: { crystal: [1, 2, 0.9], core: [1, 1, 0.25], iron: [2, 4, 1] } },
    wolf:   { name: 'Rabid Wolf', sprite: D(123), lvl: 5, hp: 80, atk: 11, def: 2, spd: 3.1, aggro: 6, drops: { fang: [1, 2, 0.6] } },
    villager: { name: 'Townsfolk', sprite: D(85), lvl: 1, hp: 60, atk: 0, def: 0, spd: 1.2, aggro: 0, civ: true, drops: {}, gold: [1, 4] },
    traveler: { name: 'Traveler', sprite: D(88), lvl: 1, hp: 70, atk: 0, def: 0, spd: 1.3, aggro: 0, civ: true, drops: {}, gold: [2, 6] },
    guard:  { name: 'Town Guard', sprite: D(96), lvl: 20, hp: 900, atk: 26, def: 9, spd: 3.6, aggro: 9, guard: true, drops: {} },
    titan:  { name: 'Forest Titan Gorgath', sprite: D(109), lvl: 15, hp: 5000, atk: 28, def: 8, spd: 1.4, aggro: 7, boss: true, scale: 3.2,
      drops: { crystal: [1, 2, 1], core: [1, 1, 0.5], iron: [2, 4, 1] } }
  };
  const monsterXp = (m) => Math.round(10 + 6 * m.lvl);
  const monsterGold = (m) => 2 + Math.round(m.lvl * 1.5);
  const BOSS_RESPAWN_MS = 10 * 60000;

  // ---------- Daily System quests (3 a day). tokens: reward tokens (in-app only), max 5 each, 15 a day per player ----------
  const QUEST_POOL = [
    { id: 'kill8', text: 'Defeat 8 monsters', goal: 'kill', n: 8, xp: 140, gold: 40, tokens: 2 },
    { id: 'slime5', text: 'Defeat 5 Slimes', goal: 'kill:slime', n: 5, xp: 90, gold: 25, tokens: 1 },
    { id: 'gather10', text: 'Gather 10 materials', goal: 'gather', n: 10, xp: 100, gold: 35, tokens: 2 },
    { id: 'craft1', text: 'Craft something from your old world', goal: 'craft', n: 1, xp: 120, gold: 30, tokens: 2 },
    { id: 'party5', text: 'Defeat 5 monsters while in a party', goal: 'partykill', n: 5, xp: 160, gold: 40, tokens: 3 },
    { id: 'skill20', text: 'Use your major skills 20 times', goal: 'skill', n: 20, xp: 110, gold: 30, tokens: 2 },
    { id: 'boss1', text: 'Help defeat the Forest Titan', goal: 'boss', n: 1, xp: 400, gold: 120, tokens: 5 },
    { id: 'event1', text: 'Take part in a surprise event', goal: 'event', n: 1, xp: 120, gold: 40, tokens: 2 }
  ];
  const TOKENS_PER_QUEST_MAX = 5, TOKENS_PER_DAY_MAX = 15;

  // ---------- Random events ("random act program") ----------
  const WORLD_EVENTS = {
    caravan:  { zone: 'town', name: 'Merchant Caravan', icon: '🐫', ms: 4 * 60000, text: 'A merchant caravan has arrived in town! Rare goods at the Caravan stall.' },
    festival: { zone: 'town', name: 'Harvest Festival', icon: '🎉', ms: 5 * 60000, text: 'A festival fills the plaza! +50% XP in every zone for 5 minutes.' },
    stampede: { zone: 'forest', name: 'Monster Stampede', icon: '🐗', ms: 3 * 60000, text: 'The ground shakes... a monster stampede is charging through the forest!' },
    meteor:   { zone: 'forest', name: 'Meteor Shower', icon: '🌠', ms: 3 * 60000, text: 'Stars are falling! Meteor fragments with Star Crystals crashed in the forest.' }
  };
  const PERSONAL_EVENTS = {
    lost:  { name: 'Lost Traveler', icon: '🧭', ms: 120000, text: 'A lost traveler nearby is calling for help. Find them!', reward: { xp: 90, gold: 40, tokens: 1 } },
    duel:  { name: 'Sudden Duel', icon: '⚔️', ms: 90000, text: 'A Wandering Swordsman challenges you to a duel!', reward: { xp: 160, gold: 60, tokens: 1 } },
    chest: { name: 'Hidden Chest', icon: '🎁', ms: 90000, text: 'Your luck tingles... a hidden chest appeared nearby.', reward: { xp: 40, gold: 50, items: { herb: 2, iron: 1 } } }
  };
  // Update 2 event randomizer: each zone draws from a weighted table; every event has its own cooldown, so the same
  // thing doesn't fire twice in a row, and an event can fire at any moment after the zone's short gap.
  Object.assign(WORLD_EVENTS, {
    banditraid: { zone: 'town', name: 'Bandit Raid', icon: '🗡️', ms: 3 * 60000, defend: true, text: 'Bandits are raiding Lumina Town! Defend the shops before they burn the market.' },
    monsterraid: { zone: 'town', name: 'Monster Attack', icon: '🐺', ms: 3 * 60000, defend: true, text: 'A pack of monsters broke through the gate! Drive them out of town.' },
    roadbandits: { zone: 'forest', name: 'Road Ambush', icon: '🏹', ms: 3 * 60000, defend: true, text: 'Bandits are ambushing travelers on the forest road!' },
    elite: { zone: 'forest', name: 'Wandering Elite', icon: '👹', ms: 4 * 60000, text: 'A Dread Ogre (Elite) wanders the forest. Huge rewards for whoever brings it down.' }
  });
  const EVENT_TABLE = {
    town: [{ key: 'caravan', w: 3, cd: 10 * 60000 }, { key: 'festival', w: 2, cd: 15 * 60000 }, { key: 'banditraid', w: 3, cd: 12 * 60000 }, { key: 'monsterraid', w: 2, cd: 12 * 60000 }],
    forest: [{ key: 'stampede', w: 3, cd: 8 * 60000 }, { key: 'meteor', w: 2, cd: 10 * 60000 }, { key: 'roadbandits', w: 3, cd: 10 * 60000 }, { key: 'elite', w: 2, cd: 15 * 60000 }]
  };
  const WORLD_EVENT_EVERY = [90000, 5 * 60000]; // random gap between events in one zone instance
  const TOWN_DAMAGE_MS = 10 * 60000; // a failed defense: player shops closed + NPC prices up for 10 minutes
  const TOWN_DAMAGE_PRICE = 1.3;
  const PERSONAL_EVENT_EVERY = [4 * 60000, 8 * 60000];

  // ---------- Property (in-game gold only) ----------
  const GAME_DAY_MS = 60 * 60000; // one in-game day = one real hour
  const RENT_MIN = 5, RENT_MAX = 500, TERM_MAX_DAYS = 7;

  // ---------- Update 2: player shops, land, trade, reputation, crime & law (in-game gold only, never real tokens) ----------
  const STALL_PRICE = [300, 350, 400, 450, 500, 600];
    const SHOPS = { upkeep: 15, maxPrepayDays: 7, seizeDays: 3, maxListings: 8, maxUnitPrice: 9999, maxLog: 30 };
  const LAND = { tax: 20, maxPrepayDays: 7, seizeDays: 3,
    buildings: {
      cabin: { name: 'Cabin', icon: '🛖', gold: 300, mats: { wood: 20, stone: 10 }, text: 'Storage + crafting bench + respawn point (if you have no town home).' },
      farm: { name: 'Farm', icon: '🌾', gold: 150, mats: { wood: 10, fiber: 10 }, text: 'Harvest 5 Herb + 5 Plant Fiber + 3 Wood every in-game day.' },
      workshop: { name: 'Workshop', icon: '⚒️', gold: 250, mats: { wood: 10, iron: 8, stone: 6 }, text: 'Your own crafting bench; crafting there gives back 1 of the materials used 30% of the time.' }
    } };
  const TRADE = { maxItems: 8, maxGold: 1000000, range: 4, idleMs: 120000 };
  const BANK_MAX = 10000000;
  // Factions you have standing with (-1000..1000) plus overall karma (-1000..1000).
  const FACTIONS = { townsfolk: 'Townsfolk', guards: 'Guards', merchants: 'Merchants', bandits: 'Bandits' };
  // What deeds and crimes do to karma and faction standing.
  const DEEDS = {
    defend_kill:   { karma: 2, townsfolk: 2, guards: 1, bandits: -2 },
    defend_win:    { karma: 25, townsfolk: 20, guards: 10, merchants: 10 },
    quest:         { karma: 5, townsfolk: 3 },
    help_traveler: { karma: 15, townsfolk: 10 },
    kill_bandit:   { karma: 3, guards: 2, bandits: -6 },
    rob_bandit:    { karma: 1, bandits: -12 },
    murder:        { karma: -80, townsfolk: -50, guards: -60, merchants: -20, bandits: 15 },
    murder_guard:  { karma: -120, townsfolk: -40, guards: -150, bandits: 25 },
    murder_player: { karma: -70, townsfolk: -30, guards: -40, bandits: 10 },
    theft:         { karma: -15, townsfolk: -10, merchants: -25, guards: -10, bandits: 6 },
    theft_player:  { karma: -20, townsfolk: -8, guards: -10, bandits: 5 },
    trespass:      { karma: -5, townsfolk: -3, guards: -5 },
    unseen:        { karma: -3 },
    bounty_hunt:   { karma: 10, guards: 15, townsfolk: 5 },
    jailed:        { guards: 20 }
  };
  // Crimes: bounty if a witness saw it (NPC, guard or player with line of sight).
  const CRIMES = {
    murder: { name: 'Murder', bounty: 150, deed: 'murder' },
    murder_guard: { name: 'Killing a guard', bounty: 300, deed: 'murder_guard' },
    murder_player: { name: 'Murder of a player', bounty: 200, deed: 'murder_player' },
    theft: { name: 'Theft', bounty: 40, deed: 'theft' },
    theft_player: { name: 'Pickpocketing a player', bounty: 50, deed: 'theft_player' },
    trespass: { name: 'Trespassing', bounty: 15, deed: 'trespass' }
  };
  const LAW = { witnessNpc: 7, witnessPlayer: 8, guardSight: 9, bountyDecayPerMin: 0.03, bountyDecayFlat: 1, maxBounty: 5000,
    jailBaseMs: 30000, jailMsPerGold: 400, jailMaxMs: 5 * 60000, newbieLevel: 5, selfDefenseMs: 30000, huntBonusMax: 50, pvpGoldLossPct: 0.1 };
  const TITLES = [
    { min: 500, id: 'hero', name: 'Hero of Lumina', color: '#ffe27a' }, { min: 200, id: 'champion', name: 'Champion', color: '#9eeaff' },
    { min: 60, id: 'respected', name: 'Respected', color: '#7dffb0' }, { min: -59, id: 'wanderer', name: 'Wanderer', color: '#d0d8ee' },
    { min: -199, id: 'shady', name: 'Shady', color: '#ffb46b' }, { min: -499, id: 'outlaw', name: 'Outlaw', color: '#ff7a7a' }, { min: -1e9, id: 'villain', name: 'Villain', color: '#ff3b5c' }
  ];
  // Lawless zones: player-vs-player killing is not a crime here.
  const PVP_ZONES = [{ zone: 'forest', x0: 40, x1: 70, y0: 0, y1: 50, name: 'Lawless Wilds' }];

  // ---------- Maps ----------
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const GRASS = [T(0), T(0), T(0), T(0), T(0), T(1), T(1), T(1), T(2)];
  const TREES = [T(4), T(16), T(28), T(5), T(27), T(3)];

  function blank(w, h, r) {
    const g = [], o = [], s = [];
    for (let i = 0; i < w * h; i++) { g.push(GRASS[Math.floor(r() * GRASS.length)]); o.push(-1); s.push(0); }
    return { w, h, ground: g, obj: o, solid: s };
  }
  const put = (m, x, y, layer, t, solid) => { if (x < 0 || y < 0 || x >= m.w || y >= m.h) return; m[layer][y * m.w + x] = t; if (solid !== undefined) m.solid[y * m.w + x] = solid ? 1 : 0; };
  function dirt(m, x, y) { put(m, x, y, 'ground', T(25)); m._dirt = m._dirt || new Set(); m._dirt.add(y * m.w + x); }
  function autotileDirt(m) {
    // Grass edges around dirt: dirt tiles next to grass get the matching edge tile.
    const isD = (x, y) => x < 0 || y < 0 || x >= m.w || y >= m.h || m._dirt.has(y * m.w + x);
    for (const i of m._dirt) {
      const x = i % m.w, y = Math.floor(i / m.w);
      const n = isD(x, y - 1), s = isD(x, y + 1), w = isD(x - 1, y), e = isD(x + 1, y);
      let t = T(25);
      if (!n && !w) t = T(12); else if (!n && !e) t = T(14); else if (!s && !w) t = T(36); else if (!s && !e) t = T(38);
      else if (!n) t = T(13); else if (!s) t = T(37); else if (!w) t = T(24); else if (!e) t = T(26);
      m.ground[i] = t;
    }
    delete m._dirt;
  }
  // A cottage w tiles wide (>=3): two roof rows and a wall row with a door in the middle.
  function house(m, x, y, w, red) {
    const L = red ? [52, 53, 54] : [48, 49, 50], L2 = red ? [64, 65, 66] : [60, 61, 62];
    for (let i = 0; i < w; i++) {
      const k = i === 0 ? 0 : i === w - 1 ? 2 : 1;
      put(m, x + i, y, 'obj', T(L[k]), 1); put(m, x + i, y + 1, 'obj', T(L2[k]), 1);
      put(m, x + i, y + 2, 'obj', T(red ? 72 + (i % 2 ? 1 : 3) : 76 + (i % 2 ? 1 : 3)), 1);
    }
    if (w >= 4) put(m, x + 1, y, 'obj', T(red ? 55 : 51), 1); // chimney
    const dx = x + Math.floor(w / 2);
    put(m, dx, y + 2, 'obj', T(red ? 85 : 89), 1);
    if (w >= 4) put(m, x + w - 1, y + 2, 'obj', T(red ? 84 : 88), 1);
    return { door: [dx, y + 3] };
  }
  function fenceRow(m, x0, x1, y) { for (let x = x0; x <= x1; x++) put(m, x, y, 'obj', T(x === x0 ? 44 : x === x1 ? 46 : 45), 1); }

  function buildTown() {
    const r = rng(1337), m = blank(44, 34, r);
    m.id = 'town'; m.name = 'Lumina Town'; m.dark = 0.15;
    // tree border
    for (let x = 0; x < m.w; x++) for (const y of [0, 1, m.h - 1, m.h - 2]) put(m, x, y, 'obj', TREES[Math.floor(r() * 3)], 1);
    for (let y = 0; y < m.h; y++) for (const x of [0, 1]) put(m, x, y, 'obj', TREES[Math.floor(r() * 3)], 1);
    for (let y = 0; y < m.h; y++) if (y < 15 || y > 18) for (const x of [m.w - 1, m.w - 2]) put(m, x, y, 'obj', TREES[Math.floor(r() * 3)], 1);
    // roads
    for (let x = 2; x < m.w; x++) for (const y of [16, 17]) dirt(m, x, y);
    for (let y = 3; y < m.h - 2; y++) for (const x of [21, 22]) dirt(m, x, y);
    for (let x = 4; x < 40; x++) dirt(m, x, 29);
    autotileDirt(m);
    // plaza
    for (let y = 12; y <= 21; y++) for (let x = 15; x <= 28; x++) put(m, x, y, 'ground', T(43));
    put(m, 22, 14, 'obj', T(92), 1); // well / statue base
    // NPC buildings
    const guild = house(m, 17, 4, 6, false); const shop = house(m, 5, 9, 5, true); const smith = house(m, 32, 9, 5, false);
    // decorations
    for (const [x, y, t] of [[9, 13, 107], [10, 13, 106], [36, 13, 130], [37, 13, 131], [25, 8, 83], [14, 15, 94], [29, 15, 94], [15, 21, 107], [28, 21, 107]]) put(m, x, y, 'obj', T(t), 1);
    // flower beds
    for (let i = 0; i < 25; i++) { const x = 2 + Math.floor(r() * 40), y = 2 + Math.floor(r() * 30); if (m.ground[y * m.w + x] === T(0) && m.obj[y * m.w + x] < 0) m.ground[y * m.w + x] = T(2); }
    // property plots: 8 cottages south of the main road, signs at the door
    const plots = [];
    const spots = [[4, 27], [10, 27], [16, 27], [26, 27], [32, 27], [4, 20], [9, 20], [33, 20]];
    spots.forEach(([x, y], i) => {
      const h = house(m, x, y - 2, 4, i % 2 === 0);
      const sx = x + 3, sy = y + 1;
      put(m, sx, sy, 'obj', T(83), 1);
      plots.push({ id: 'P' + (i + 1), x, y: y - 2, w: 4, door: h.door, sign: [sx, sy], price: [400, 450, 500, 700, 750, 900, 1100, 1500][i], name: ['Willow Cottage', 'Brook House', 'Maple Nook', 'Sunny Loft', 'Corner Shop', 'Plaza Cottage', 'Lantern House', 'Hillside Manor'][i] });
    });
    m.plots = plots;
    // update 2: Market Row (6 player stalls), jail, boards, banker, unattended crates
    m.stalls = [25, 28, 31, 34, 37, 40].map((x, i) => { put(m, x, 4, 'obj', T(57), 1); return { id: 'M' + (i + 1), x, y: 4, front: [x, 5], price: STALL_PRICE[i], name: 'Market Stall ' + (i + 1) }; });
    fenceRow(m, 3, 8, 2); fenceRow(m, 3, 8, 6); for (const y of [3, 4, 5]) { put(m, 3, y, 'obj', T(59), 1); put(m, 8, y, 'obj', T(59), 1); }
    m.jail = { x0: 4, y0: 3, x1: 7, y1: 5, cell: [5.5, 4.5], release: [10.5, 7.5] };
    m.stashes = [{ id: 'crate1', x: 4, y: 13, name: "Bram's crates" }, { id: 'crate2', x: 12, y: 12, name: 'Fruit stall' }, { id: 'crate3', x: 40, y: 12, name: 'Smithy supplies' }];
    for (const c of m.stashes) put(m, c.x, c.y, 'obj', T(107), 1);
    m.structures = [{ id: 'bram', name: "Bram's Shop", x: 7, y: 12, hp: 700 }, { id: 'market', name: 'Market Row', x: 32, y: 5, hp: 900 }, { id: 'smithy', name: 'Workshop', x: 34, y: 12, hp: 700 }, { id: 'guild', name: 'Guild Hall', x: 20, y: 7, hp: 900 }];
    m.raidGates = [[41, 16], [21, 30], [3, 16]];
    m.civArea = { x: 22, y: 17, r: 13 };
    m.guardPosts = [[22, 19], [40, 16], [21, 28], [12, 16]];
    m.npcs = [
      { id: 'guild', name: 'Guild Receptionist Mira', sprite: D(99), x: guild.door[0], y: guild.door[1] + 1, role: 'quests' },
      { id: 'shop', name: 'Merchant Bram', sprite: D(86), x: shop.door[0], y: shop.door[1] + 1, role: 'shop' },
      { id: 'smith', name: 'Workshop (Crafting Bench)', sprite: D(87), x: smith.door[0], y: smith.door[1] + 1, role: 'craft' },
      { id: 'clerk', name: 'Property Clerk Odo', sprite: D(100), x: 24, y: 23, role: 'property' },
      { id: 'board', name: 'Market Board', sprite: 83, x: 29, y: 8, role: 'market' },
      { id: 'captain', name: 'Guard Captain Rhea', sprite: D(97), x: 11, y: 7, role: 'bounty' },
      { id: 'bank', name: 'Banker Lys', sprite: D(98), x: 16, y: 8, role: 'bank' }
    ];
    for (const n of m.npcs) put(m, n.x, n.y, 'obj', -1, 1);
    m.portals = [{ x: 43, y: 16, h: 2, to: 'forest', tx: 3, ty: 24 }];
    m.spawn = [22, 19];
    m.spawnAreas = [];
    m.nodes = [];
    return m;
  }

  function buildForest() {
    const r = rng(4242), m = blank(70, 50, r);
    m.id = 'forest'; m.name = 'Whispering Forest'; m.dark = 0.35;
    const keep = (x, y) => (Math.abs(y - 24) <= 1 && x < 40) || (Math.abs(x - 36) <= 1 && y > 8 && y < 44) || ((x - 55) ** 2 + (y - 11) ** 2 < 49) || ((x - 6) ** 2 + (y - 24) ** 2 < 16);
    // path
    for (let x = 0; x < 40; x++) for (const y of [24, 25]) dirt(m, x, y);
    for (let y = 9; y < 44; y++) for (const x of [36, 37]) dirt(m, x, y);
    for (let x = 37; x < 52; x++) for (const y of [11, 12]) dirt(m, x, y);
    autotileDirt(m);
    // boss clearing ring of stone
    for (let a = 0; a < 40; a++) { const ang = (a / 40) * Math.PI * 2; const x = Math.round(55 + Math.cos(ang) * 6.5), y = Math.round(11 + Math.sin(ang) * 6.5); if (!(x < 52 && Math.abs(y - 11.5) < 2)) put(m, x, y, 'ground', T(43)); }
    // trees: border + clusters
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const border = x < 2 || y < 2 || x >= m.w - 2 || y >= m.h - 2;
      if (border && !(x < 2 && Math.abs(y - 24.5) <= 1)) { put(m, x, y, 'obj', TREES[Math.floor(r() * TREES.length)], 1); continue; }
      if (keep(x, y) || border) continue;
      const n = Math.sin(x * 0.35) + Math.cos(y * 0.41) + Math.sin((x + y) * 0.21);
      if ((n > 0.55 && r() < 0.8) || r() < 0.045) put(m, x, y, 'obj', TREES[Math.floor(r() * TREES.length)], 1);
      else if (r() < 0.012) put(m, x, y, 'obj', T(29), 0);
      else if (r() < 0.04) put(m, x, y, 'ground', T(2));
    }
    // update 2: the Outskirts (6 land parcels south-west, reached by a trail) and a bandit camp in the Lawless Wilds
    const clear = (x, y) => { put(m, x, y, 'obj', -1, 0); put(m, x, y, 'ground', GRASS[(x * 7 + y * 3) % GRASS.length]); };
    for (let y = 34; y <= 46; y++) for (let x = 2; x <= 25; x++) clear(x, y);
    for (let y = 26; y <= 46; y++) for (const x of [10, 11]) { clear(x, y); put(m, x, y, 'ground', T(25)); }
    for (let x = 3; x <= 24; x++) for (const y of [40, 41]) { clear(x, y); put(m, x, y, 'ground', T(25)); }
    m.parcels = [[3, 35], [13, 35], [19, 35], [3, 42], [13, 42], [19, 42]].map(([x, y], i) => ({ id: 'L' + (i + 1), x, y, w: 6, h: 4, door: [x + 2, y + (y < 40 ? 4 : -1)], sign: [x + (i % 3 === 0 ? 5 : 0), y + (y < 40 ? 4 : -1)],
      price: [600, 650, 700, 650, 700, 800][i], name: ['Mossy Glade', 'Brookside Field', 'Old Oak Lot', 'Fern Hollow', 'Sunny Acre', 'Hunter\'s Rise'][i] }));
    for (const p of m.parcels) put(m, p.sign[0], p.sign[1], 'obj', T(83), 1);
    for (let y = 22; y <= 29; y++) for (let x = 54; x <= 66; x++) put(m, x, y, 'obj', -1, 0);
    m.banditCamp = { x: 60, y: 26, r: 4 };
    m.stashes = [{ id: 'campchest', x: 63, y: 24, name: 'Bandit loot chest', bandit: true }];
    put(m, 63, 24, 'obj', -1, 1);
    m.roadPath = [[4, 24.5], [36, 24.5]];
    m.portals = [{ x: 0, y: 24, h: 2, to: 'town', tx: 41, ty: 16 }];
    m.spawn = [4, 24];
    m.bossSpot = [55, 11];
    // monster spawn areas (x, y, radius, kinds, count)
    m.spawnAreas = [
      { x: 12, y: 18, r: 6, kinds: ['slime'], n: 6 }, { x: 17, y: 29, r: 4, kinds: ['slime', 'rat'], n: 6 },
      { x: 26, y: 16, r: 6, kinds: ['rat', 'bat'], n: 6 }, { x: 26, y: 36, r: 6, kinds: ['bat', 'crab'], n: 5 },
      { x: 45, y: 30, r: 7, kinds: ['crab', 'spider'], n: 6 }, { x: 58, y: 38, r: 7, kinds: ['spider', 'beetle'], n: 6 },
      { x: 46, y: 20, r: 5, kinds: ['beetle', 'ghost'], n: 4 }, { x: 60, y: 26, r: 4, kinds: ['bandit'], n: 4 }
    ];
    // gather nodes
    const nodes = []; let k = 0;
    const kinds = [['tree', 'wood', 28], ['rock', 'stone', 0], ['herb', 'herb', 0], ['bush', 'fiber', 0], ['ore', 'iron', 0]];
    for (let i = 0; i < 70; i++) {
      const x = 3 + Math.floor(r() * (m.w - 6)), y = 3 + Math.floor(r() * (m.h - 6));
      const idx = y * m.w + x;
      if (m.solid[idx] || keep(x, y)) continue;
      const kk = kinds[i % kinds.length];
      if (kk[0] === 'ore' && x < 25) continue; // iron deeper in
      if ((y >= 26 && x <= 25 && (y >= 34 || x === 10 || x === 11)) || (x >= 54 && x <= 66 && y >= 22 && y <= 29)) continue; // outskirts, trail, bandit camp
      nodes.push({ id: 'n' + (k++), type: kk[0], item: kk[1], x, y });
      m.solid[idx] = 1;
    }
    m.nodes = nodes;
    m.npcs = [];
    return m;
  }

  let MAPS = null;
  function maps() { if (!MAPS) MAPS = { town: buildTown(), forest: buildForest() }; return MAPS; }
  const ZONE_CAP = 50;

  return { TILE, MAX_LEVEL, RANKS, xpToNext, rankOf, BASE, PER_LEVEL, RANK_BONUS, ORIGINS, SKILLS, SKILL_TIERS, TIER_POWER, TIER_CD, BASIC, UNIQUES, UNIQUE_CD,
    ITEMS, BLUEPRINTS, SHOP, CARAVAN_SHOP, BAG_SLOTS, HOME_SLOTS, STACK_MAX, MONSTERS, monsterXp, monsterGold, BOSS_RESPAWN_MS, QUEST_POOL, TOKENS_PER_QUEST_MAX, TOKENS_PER_DAY_MAX,
    WORLD_EVENTS, PERSONAL_EVENTS, WORLD_EVENT_EVERY, EVENT_TABLE, TOWN_DAMAGE_MS, TOWN_DAMAGE_PRICE, SHOPS, LAND, TRADE, BANK_MAX, FACTIONS, DEEDS, CRIMES, LAW, TITLES, PVP_ZONES, PERSONAL_EVENT_EVERY, GAME_DAY_MS, RENT_MIN, RENT_MAX, TERM_MAX_DAYS, maps, ZONE_CAP, rng };
});
