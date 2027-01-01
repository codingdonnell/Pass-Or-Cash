// Isekai mini-MMO: gear, armory shop, enhancing, forging, talents and familiars (shared server + browser, pure rules).
// In-game gold only: nothing here touches real money, reward tokens or Pass or Cash balances, and nothing is random
// for a price (no loot boxes, no gambles): every offer shows its exact item and price, and enhancing always succeeds.
// Loaded by Node with require('./gear') and by the browser as /game/gear.js (sets window.ISEKAI_GEAR, after data.js).
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const G = isNode ? require('./data') : root.ISEKAI;
  const d = factory(G);
  if (isNode) module.exports = d; else root.ISEKAI_GEAR = d;
})(typeof self !== 'undefined' ? self : this, function (G) {
  const VERSION = 2;
  // ---------- rarity ----------
  const RARITY = {
    common:    { id: 'common', name: 'Common', color: '#c3cbe0', hex: 0xc3cbe0, glow: 'rgba(195,203,224,.35)', mult: 1, lvl: 1, w: 56, enh: 12, salvage: 1, order: 0 },
    rare:      { id: 'rare', name: 'Rare', color: '#4aa8ff', hex: 0x4aa8ff, glow: 'rgba(74,168,255,.55)', mult: 2.3, lvl: 8, w: 30, enh: 30, salvage: 3, order: 1 },
    epic:      { id: 'epic', name: 'Epic', color: '#c77dff', hex: 0xc77dff, glow: 'rgba(199,125,255,.6)', mult: 4.1, lvl: 18, w: 11, enh: 70, salvage: 8, order: 2 },
    legendary: { id: 'legendary', name: 'Legendary', color: '#ffb13b', hex: 0xffb13b, glow: 'rgba(255,177,59,.7)', mult: 6.6, lvl: 28, w: 3, enh: 140, salvage: 20, order: 3 }
  };
  const RARITIES = ['common', 'rare', 'epic', 'legendary'];
  const SLOTS = ['weapon', 'head', 'body', 'legs', 'feet', 'acc', 'skin'];
  const SLOT_NAME = { weapon: 'Weapon', head: 'Head', body: 'Body', legs: 'Legs', feet: 'Feet', acc: 'Accessory', skin: 'Cosmetic skin' };
  const STAT_NAME = { atk: 'ATK', def: 'DEF', hp: 'HP', luck: 'Luck', spd: 'Speed %', crit: 'Crit %', sp: 'Skill power %', regen: 'Regen %', gold: 'Gold find %', xp: 'XP %', atkPct: 'ATK %', hpPct: 'HP %' };
  const PCT = new Set(['spd', 'crit', 'sp', 'regen', 'gold', 'xp', 'atkPct', 'hpPct']);
  const ARMORY_SLOTS = 60;
  const MAX_PLUS = 10;
  const SHOP_ROTATION_MS = 4 * 60 * 60000; // armory restocks every 4 real hours
  const SHOP_OFFERS = 8, FEATURED_OFF = 0.2;
  const SELL_RATE = 0.25;

  // New crafting materials (added to the shared item table so the bag, trading and selling just work).
  Object.assign(G.ITEMS, {
    estone: { name: 'Enhance Stone', icon: '🔷', sell: 8 },
    essence: { name: 'Arcane Essence', icon: '✨', sell: 15 }
  });
  const MATERIAL_SHOP = { estone: 30 };

  // ---------- weapons: 8 classes x 4 tiers ----------
  // basic: how your basic attack behaves with this weapon (ranged classes shoot, light classes swing faster).
  const WCLASS = {
    sword:    { name: 'Sword', icon: '🗡️', atk: 1.0, extra: { def: 0.6 }, basic: { kind: 'melee', range: 1.6, cd: 650 }, text: 'Balanced. Adds a little DEF.' },
    katana:   { name: 'Katana', icon: '⚔️', atk: 1.08, extra: { crit: 1.2 }, basic: { kind: 'melee', range: 1.7, cd: 620 }, text: 'Hits hard, more critical hits.' },
    spear:    { name: 'Spear', icon: '🔱', atk: 1.02, extra: { hp: 8 }, basic: { kind: 'melee', range: 2.3, cd: 720 }, text: 'Longest melee reach. Adds HP.' },
    bow:      { name: 'Bow', icon: '🏹', atk: 0.9, extra: { luck: 0.8 }, basic: { kind: 'bolt', range: 6, cd: 800 }, text: 'Basic attacks shoot arrows (range 6).' },
    staff:    { name: 'Staff', icon: '🪄', atk: 0.72, extra: { sp: 3 }, basic: { kind: 'bolt', range: 4.5, cd: 850 }, text: 'Boosts Major Skill power; basic attacks fire bolts.' },
    dagger:   { name: 'Dagger', icon: '🔪', atk: 0.82, extra: { crit: 1.8 }, basic: { kind: 'melee', range: 1.4, cd: 480 }, text: 'Very fast swings, lots of crits.' },
    gunblade: { name: 'Gunblade', icon: '🔫', atk: 0.95, extra: { atkPct: 1 }, basic: { kind: 'bolt', range: 5.5, cd: 760 }, text: 'Blade and barrel: basic attacks shoot (range 5.5).' },
    gauntlet: { name: 'Gauntlets', icon: '🥊', atk: 0.88, extra: { def: 0.9 }, basic: { kind: 'melee', range: 1.35, cd: 430 }, text: 'Fastest strikes. Adds DEF.' }
  };
  const WEAPON_NAMES = {
    sword: ['Bronze Shortsword', "Knight's Longsword", 'Dragonbone Greatsword', 'Aurora Sunblade'],
    katana: ['Bamboo Katana', 'Crimson Moon Katana', 'Stormedge Nodachi', 'Eternal Sakura Blade'],
    spear: ['Iron Pike', 'Gale Lance', 'Thunder Halberd', 'Skyrender Spear'],
    bow: ["Hunter's Shortbow", 'Silverleaf Longbow', 'Phoenix Recurve', 'Starfall Bow'],
    staff: ['Apprentice Wand', 'Sapphire Staff', 'Abyssal Rod', 'Staff of the Archsage'],
    dagger: ['Rusty Knife', 'Twin Fang Daggers', 'Shadowfang Kris', 'Void Reaper'],
    gunblade: ['Flintlock Pistol', 'Arcane Revolver', 'Twin-Moon Gunblade', 'Chrono Rail Gunblade'],
    gauntlet: ['Leather Knuckles', 'Iron Fists', 'Tiger Claw Gauntlets', 'Divine Dragon Fists']
  };
  const WEAPON_COLORS = {
    sword: [['#c98b52', '#8a5a33'], ['#dfe8f5', '#3c6fd8'], ['#f1e6cf', '#8e2bd9'], ['#fff2b8', '#ffb13b']],
    katana: [['#d9e2cf', '#6a8f3e'], ['#f4f6fb', '#d62a4a'], ['#cfe6ff', '#5e4bd8'], ['#fff0f6', '#ff7ab8']],
    spear: [['#b9c2cf', '#7a5a3a'], ['#e3f6ff', '#36b3a8'], ['#fff7a8', '#6b4bff'], ['#e8f3ff', '#ffb13b']],
    bow: [['#b9875a', '#6f8f3e'], ['#e9f2f7', '#8fc7a0'], ['#ffb15c', '#e03b2f'], ['#e6ecff', '#ffd36b']],
    staff: [['#b9875a', '#59d6ff'], ['#d2d8e6', '#2f6bff'], ['#473a66', '#b14cff'], ['#fff0c2', '#59ffe0']],
    dagger: [['#a08f7a', '#6b4a33'], ['#e6ebf2', '#46a06a'], ['#3a3350', '#9b5cff'], ['#1a1626', '#ff3b6b']],
    gunblade: [['#a87a4a', '#5b5f6b'], ['#c9d2e0', '#3fb7ff'], ['#2b2f3a', '#c77dff'], ['#e8f3ff', '#ffb13b']],
    gauntlet: [['#a0764a', '#6b4a33'], ['#c2c9d6', '#5b6b80'], ['#ffb84d', '#2b2b2b'], ['#ffe27a', '#d62a4a']]
  };
  const WEAPON_BASE_ATK = [4, 10, 18, 30];
  const PRICE = { common: [60, 90, 130], rare: [420, 520, 640], epic: [1600, 1900, 2300], legendary: [5200, 6000, 7200] };

  const GEAR = {};
  RARITIES.forEach((r, ti) => {
    for (const [cls, C] of Object.entries(WCLASS)) {
      const id = `w_${cls}_${ti + 1}`;
      const stats = { atk: Math.round(WEAPON_BASE_ATK[ti] * C.atk) };
      for (const [k, v] of Object.entries(C.extra)) stats[k] = Math.round(v * RARITY[r].mult * 10) / 10;
      GEAR[id] = { id, name: WEAPON_NAMES[cls][ti], slot: 'weapon', cls, rarity: r, lvl: RARITY[r].lvl, stats, price: PRICE[r][1] + (cls.length % 3) * 10 * (ti + 1), colors: WEAPON_COLORS[cls][ti], shape: cls };
    }
  });

  // ---------- outfits: anime sets (head / body / legs / feet), each visible on your character ----------
  // style = how the paper doll draws the piece; colors = [main, trim].
  const SETS = {
    adventurer: { name: 'Adventurer', rarity: 'common', theme: { def: 1 }, bonus: { hp: 20 }, pieces: [
      ['Leather Cap', 'cap', ['#8a5a33', '#c98b52']], ["Traveler's Tunic", 'tunic', ['#4f7a3e', '#c98b52']], ['Canvas Trousers', 'pants', ['#6b5a45', '#3f3428']], ['Trail Boots', 'boots', ['#5a3f2a', '#8a6a4a']]] },
    school: { name: 'School Uniform', rarity: 'common', theme: { luck: 1 }, bonus: { xp: 5 }, pieces: [
      ['Hair Ribbon', 'ribbon', ['#e0314f', '#ffffff']], ['Sailor Blazer', 'sailor', ['#1f2c52', '#ffffff']], ['Pleated Skirt', 'skirt', ['#1f2c52', '#e0314f']], ['Polished Loafers', 'shoes', ['#2b1d18', '#5a3f2a']]] },
    ninja: { name: 'Ninja Garb', rarity: 'rare', theme: { spd: 1.2, crit: 0.6 }, bonus: { spd: 4, crit: 3 }, pieces: [
      ['Shinobi Hood', 'hood', ['#262a3a', '#c23b3b']], ['Shinobi Vest', 'gi', ['#262a3a', '#c23b3b']], ['Tied Tabi Pants', 'pants', ['#262a3a', '#3a3f55']], ['Silent Tabi', 'boots', ['#1a1d28', '#c23b3b']]] },
    mage: { name: 'Mage Robes', rarity: 'rare', theme: { sp: 1.2 }, bonus: { sp: 8 }, pieces: [
      ['Witch Hat', 'witch', ['#3b2a7a', '#ffd36b']], ['Arcane Robe', 'robe', ['#3b2a7a', '#ffd36b']], ['Runed Leggings', 'pants', ['#2a1f55', '#8c7bff']], ['Star Slippers', 'shoes', ['#3b2a7a', '#ffd36b']]] },
    miko: { name: 'Shrine Maiden', rarity: 'rare', theme: { regen: 2 }, bonus: { regen: 20, luck: 3 }, pieces: [
      ['Kanzashi Pin', 'kanzashi', ['#ffffff', '#e0314f']], ['Miko Haori', 'haori', ['#ffffff', '#e0314f']], ['Scarlet Hakama', 'hakama', ['#d62a3a', '#8a1a24']], ['Zori Sandals', 'sandals', ['#f0e6d2', '#d62a3a']]] },
    samurai: { name: 'Samurai Armor', rarity: 'epic', theme: { def: 1.3, atk: 0.3 }, bonus: { atkPct: 6, def: 4 }, pieces: [
      ['Kabuto Helm', 'kabuto', ['#8a1a24', '#ffd36b']], ['Do Chestplate', 'plate', ['#8a1a24', '#2b2b2b']], ['Haidate Greaves', 'greaves', ['#5a1218', '#2b2b2b']], ['Suneate Boots', 'boots', ['#2b2b2b', '#8a1a24']]] },
    idol: { name: 'Idol Outfit', rarity: 'epic', theme: { luck: 1.4, hp: 2 }, bonus: { luck: 8, gold: 8 }, pieces: [
      ['Star Tiara', 'tiara', ['#ffd36b', '#ff7ad9']], ['Idol Stage Dress', 'dress', ['#ff7ad9', '#ffffff']], ['Frilled Skirt', 'frill', ['#ff9fe3', '#ffffff']], ['Sparkle Heels', 'heels', ['#ff7ad9', '#ffd36b']]] },
    mecha: { name: 'Mecha Suit', rarity: 'legendary', theme: { def: 1.2, atk: 0.35 }, bonus: { hpPct: 10, atkPct: 6, spd: 5 }, pieces: [
      ['Mecha Visor', 'visor', ['#e8eef7', '#59d6ff']], ['Mecha Core Armor', 'mech', ['#e8eef7', '#59d6ff']], ['Thruster Legs', 'mechlegs', ['#c2cad8', '#59d6ff']], ['Jet Boots', 'jet', ['#c2cad8', '#ff7a2f']]] },
    demonlord: { name: 'Demon Lord', rarity: 'legendary', theme: { atk: 0.5, crit: 0.5 }, bonus: { atkPct: 10, crit: 4 }, pieces: [
      ['Demon Crown', 'horns', ['#1a1626', '#ff3b6b']], ['Abyss Coat', 'coat', ['#1a1626', '#ff3b6b']], ['Shadow Greaves', 'greaves', ['#231d33', '#9b5cff']], ['Hellfire Boots', 'boots', ['#1a1626', '#ff7a2f']]] }
  };
  const ARMOR_SLOTS = ['head', 'body', 'legs', 'feet'];
  const SLOT_W = { head: 0.7, body: 1.3, legs: 1, feet: 0.6 };
  const SLOT_PRICE = { head: 0.85, body: 1.25, legs: 1, feet: 0.8 };
  for (const [sid, S] of Object.entries(SETS)) {
    const R = RARITY[S.rarity];
    S.pieces.forEach(([name, style, colors], i) => {
      const slot = ARMOR_SLOTS[i], w = SLOT_W[slot];
      const stats = { def: Math.round(0.9 * R.mult * w * 10) / 10, hp: Math.round(9 * R.mult * w) };
      for (const [k, v] of Object.entries(S.theme)) stats[k] = Math.round((stats[k] || 0) + v * (k === 'def' ? 0.5 : 1) * R.mult * w * 10) / 10;
      const id = `a_${sid}_${slot}`;
      GEAR[id] = { id, name, slot, set: sid, rarity: S.rarity, lvl: R.lvl, stats, price: Math.round(PRICE[S.rarity][0] * SLOT_PRICE[slot] / 5) * 5, colors, shape: slot, style };
    });
  }
  // ---------- accessories ----------
  const ACCS = [
    ['acc_charm', 'Lucky Clover Charm', 'common', { luck: 3 }, ['#5ad17a', '#ffd36b'], 'charm'],
    ['acc_ring', 'Copper Ring', 'common', { atk: 2 }, ['#d98a4a', '#ff7a2f'], 'ring'],
    ['acc_bell', 'Cat Bell Choker', 'common', { spd: 2, luck: 1 }, ['#e0314f', '#ffd36b'], 'bell'],
    ['acc_magatama', 'Jade Magatama', 'rare', { hp: 30, regen: 8 }, ['#3fd19a', '#e8fff4'], 'magatama'],
    ['acc_foxmask', 'Kitsune Mask', 'rare', { luck: 5, crit: 3 }, ['#ffffff', '#e0314f'], 'mask'],
    ['acc_headphones', 'Focus Headphones', 'rare', { sp: 6 }, ['#2b2f3a', '#59d6ff'], 'headphones'],
    ['acc_pendant', 'Silver Moon Pendant', 'rare', { def: 3, hp: 20 }, ['#dfe8f5', '#8c7bff'], 'pendant'],
    ['acc_dragoneye', 'Dragon Eye Amulet', 'epic', { atkPct: 5, crit: 3 }, ['#ffb13b', '#d62a2a'], 'amulet'],
    ['acc_phoenix', 'Phoenix Feather', 'epic', { regen: 25, hp: 45 }, ['#ff7a2f', '#ffd36b'], 'feather'],
    ['acc_wings', 'Seraph Wing Pin', 'epic', { spd: 6, luck: 4 }, ['#ffffff', '#9eeaff'], 'wings'],
    ['acc_worldtree', 'Ring of the World Tree', 'legendary', { hpPct: 8, regen: 30, luck: 6 }, ['#6bdc6b', '#ffd36b'], 'ring'],
    ['acc_starcrown', 'Halo of a Thousand Stars', 'legendary', { sp: 12, atkPct: 4 }, ['#fff2b8', '#c77dff'], 'halo']
  ];
  for (const [id, name, r, stats, colors, style] of ACCS) GEAR[id] = { id, name, slot: 'acc', rarity: r, lvl: RARITY[r].lvl, stats, price: Math.round(PRICE[r][0] * 0.9 / 5) * 5, colors, shape: 'acc', style };
  // ---------- cosmetic skins (no stats: looks only, always in the Wardrobe) ----------
  const SKINS = [
    ['s_yukata', 'Summer Festival Yukata', 'common', 250, ['#3f6bd8', '#ffb6d9'], 'yukata'],
    ['s_beach', 'Beach Day', 'common', 250, ['#59d6ff', '#ffd36b'], 'beach'],
    ['s_maid', 'Maid Café', 'rare', 700, ['#1f1f2b', '#ffffff'], 'maid'],
    ['s_pirate', 'Sky Pirate Captain', 'rare', 800, ['#6b1f2b', '#ffd36b'], 'pirate'],
    ['s_hacker', 'Neon Hacker', 'rare', 800, ['#14141f', '#3dff9a'], 'hacker'],
    ['s_magical', 'Magical Girl', 'epic', 1800, ['#ff7ad9', '#fff2b8'], 'magical'],
    ['s_space', 'Space Cadet', 'epic', 1800, ['#e8eef7', '#ff7a2f'], 'space'],
    ['s_monarch', 'Shadow Monarch', 'legendary', 4500, ['#120f1f', '#7a4cff'], 'monarch'],
    ['s_royal', 'Royal Regalia', 'legendary', 4500, ['#2a2f8a', '#ffd36b'], 'royal']
  ];
  for (const [id, name, r, price, colors, style] of SKINS) GEAR[id] = { id, name, slot: 'skin', rarity: r, lvl: 1, stats: {}, price, colors, shape: 'skin', style, cosmetic: true };

  // ---------- familiars (pets): one active; feed treats (gold) to level them 1-5 ----------
  const PETS = {
    slime:   { name: 'Slime Buddy', icon: '🫧', color: '#6bdc6b', price: 350, lvl: 1, per: { hp: 12, regen: 4 }, text: 'A loyal wobble. HP and regen.' },
    kitsune: { name: 'Kitsune Kit', icon: '🦊', color: '#ff9b3b', price: 600, lvl: 5, per: { luck: 2, crit: 0.6 }, text: 'Brings luck and critical hits.' },
    neko:    { name: 'Lucky Maneki Cat', icon: '🐱', color: '#ffd36b', price: 900, lvl: 8, per: { gold: 3 }, text: 'Finds extra gold on every kill.' },
    owl:     { name: 'Spirit Owl', icon: '🦉', color: '#c9a26b', price: 900, lvl: 8, per: { xp: 2 }, text: 'Wise: extra XP.' },
    golem:   { name: 'Pebble Golem', icon: '🗿', color: '#9aa4b8', price: 1200, lvl: 12, per: { def: 1.2, hp: 10 }, text: 'Sturdy guardian. DEF and HP.' },
    fairy:   { name: 'Lantern Fairy', icon: '🧚', color: '#9eeaff', price: 1500, lvl: 15, per: { sp: 2.5, regen: 3 }, text: 'Empowers your Major Skills.' },
    wolfpup: { name: 'Shadow Wolf Pup', icon: '🐺', color: '#7a4cff', price: 2200, lvl: 18, per: { crit: 1, atk: 1.2 }, text: 'Bites with you. ATK and crits.' },
    dragon:  { name: 'Baby Dragon', icon: '🐉', color: '#ff5a2f', price: 4800, lvl: 25, per: { atkPct: 1.8, hp: 10 }, text: 'Tiny, fiery, fierce. ATK % and HP.' }
  };
  const PET_MAX = 5;
  const petTreatCost = (pet, lv) => Math.round(PETS[pet].price * 0.35 * lv);

  // ---------- talent tree: 1 point per level after 1; node n needs 2 ranks in node n-1 ----------
  const BRANCHES = {
    might: { name: 'Might', icon: '⚔️', color: '#ff7a5c' }, guard: { name: 'Guard', icon: '🛡️', color: '#7ec8ff' },
    fortune: { name: 'Fortune', icon: '🍀', color: '#7dffb0' }, arcana: { name: 'Arcana', icon: '✨', color: '#c77dff' }
  };
  const TALENTS = [
    { id: 'm1', b: 'might', name: 'Sharpen', icon: '🗡️', max: 5, per: { atk: 2 } },
    { id: 'm2', b: 'might', name: 'Ferocity', icon: '💢', max: 5, per: { crit: 1 }, req: 'm1' },
    { id: 'm3', b: 'might', name: 'Weapon Mastery', icon: '⚔️', max: 5, per: { atkPct: 2 }, req: 'm2' },
    { id: 'm4', b: 'might', name: 'Berserker Soul', icon: '🔥', max: 3, per: { atkPct: 4 }, req: 'm3' },
    { id: 'g1', b: 'guard', name: 'Toughness', icon: '❤️', max: 5, per: { hp: 15 } },
    { id: 'g2', b: 'guard', name: 'Iron Skin', icon: '🪨', max: 5, per: { def: 0.8 }, req: 'g1' },
    { id: 'g3', b: 'guard', name: 'Second Wind', icon: '🌬️', max: 5, per: { regen: 10 }, req: 'g2' },
    { id: 'g4', b: 'guard', name: 'Colossus', icon: '🏔️', max: 3, per: { hpPct: 5 }, req: 'g3' },
    { id: 'f1', b: 'fortune', name: 'Lucky Star', icon: '⭐', max: 5, per: { luck: 2 } },
    { id: 'f2', b: 'fortune', name: 'Fleet Foot', icon: '👟', max: 5, per: { spd: 2 }, req: 'f1' },
    { id: 'f3', b: 'fortune', name: 'Treasure Sense', icon: '💰', max: 5, per: { gold: 4 }, req: 'f2' },
    { id: 'f4', b: 'fortune', name: 'Quick Study', icon: '📚', max: 3, per: { xp: 4 }, req: 'f3' },
    { id: 'a1', b: 'arcana', name: 'Focus', icon: '🔮', max: 5, per: { sp: 3 } },
    { id: 'a2', b: 'arcana', name: 'Mana Flow', icon: '💧', max: 5, per: { regen: 6, sp: 1 }, req: 'a1' },
    { id: 'a3', b: 'arcana', name: 'Spellblade', icon: '🌀', max: 5, per: { sp: 2, atk: 1 }, req: 'a2' },
    { id: 'a4', b: 'arcana', name: 'Archmage', icon: '🌟', max: 3, per: { sp: 6 }, req: 'a3' }
  ];
  const TALENT = Object.fromEntries(TALENTS.map((t) => [t.id, t]));
  const REQ_RANKS = 2;
  const talentPoints = (level) => Math.max(0, (level || 1) - 1);
  const respecCost = (level) => 40 * Math.max(1, level || 1);

  // ---------- forge: craft Epic + Legendary gear from monster materials + gold ----------
  const FORGE_MAT = { sword: 'iron', katana: 'iron', spear: 'fang', bow: 'silk', staff: 'ecto', dagger: 'ecto', gunblade: 'iron', gauntlet: 'fang',
    head: 'silk', body: 'iron', legs: 'fang', feet: 'silk', acc: 'ecto' };
  function recipeFor(id) {
    const g = GEAR[id];
    if (!g || g.cosmetic || (g.rarity !== 'epic' && g.rarity !== 'legendary')) return null;
    const leg = g.rarity === 'legendary';
    const key = g.slot === 'weapon' ? g.cls : g.slot;
    const main = FORGE_MAT[key] || 'iron';
    const mats = leg ? { [main]: 12, crystal: 4, core: 1, essence: 12 } : { [main]: 8, crystal: 2, essence: 5 };
    if (g.slot !== 'weapon') for (const k of Object.keys(mats)) if (k !== 'core') mats[k] = Math.max(1, Math.round(mats[k] * 0.7));
    return { gold: Math.round(g.price * (leg ? 0.35 : 0.3) / 10) * 10, mats };
  }

  // ---------- helpers ----------
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  const err = (m) => Object.assign(new Error(m), { status: 400 });
  const r1 = (v) => Math.round(v * 10) / 10;
  const plusMult = (plus) => 1 + 0.06 * (plus || 0); // +10 = +60% of the item's stats
  function itemStats(inst) {
    const g = GEAR[inst.id]; if (!g) return {};
    const m = plusMult(inst.p);
    return Object.fromEntries(Object.entries(g.stats).map(([k, v]) => [k, r1(v * m)]));
  }
  function power(inst) { // one number for sorting / comparing
    const s = itemStats(inst);
    return Math.round((s.atk || 0) * 3 + (s.def || 0) * 4 + (s.hp || 0) * 0.35 + (s.luck || 0) * 1.5 + (s.spd || 0) * 2 + (s.crit || 0) * 2.5 + (s.sp || 0) * 1.6
      + (s.regen || 0) * 0.5 + (s.gold || 0) * 1.2 + (s.xp || 0) * 1.5 + (s.atkPct || 0) * 3 + (s.hpPct || 0) * 2.5);
  }
  function enhanceCost(inst) {
    const g = GEAR[inst.id], n = inst.p || 0;
    if (!g || g.cosmetic || n >= MAX_PLUS) return null;
    const R = RARITY[g.rarity];
    const mats = { estone: 1 + Math.floor(n / 2) };
    if (n >= 6) mats.crystal = n - 5;
    if (n >= 8) mats.essence = 2 * (n - 7);
    return { gold: Math.round(R.enh * Math.pow(n + 1, 1.5)), mats, to: n + 1 };
  }
  function sellValue(inst) {
    const g = GEAR[inst.id]; if (!g) return 0;
    let spent = 0; for (let n = 0; n < (inst.p || 0); n++) spent += enhanceCost({ id: inst.id, p: n }).gold;
    return Math.max(1, Math.round(g.price * SELL_RATE + spent * 0.25));
  }
  function salvageYield(inst) {
    const g = GEAR[inst.id]; if (!g) return {};
    const out = { essence: RARITY[g.rarity].salvage + Math.floor((inst.p || 0) / 2) };
    if ((inst.p || 0) >= 2) out.estone = Math.floor((inst.p || 0) / 2);
    return out;
  }

  // ---------- state + migration ----------
  const STARTER = [['w_sword_1', 'weapon'], ['a_adventurer_body', 'body'], ['a_adventurer_feet', 'feet']];
  function fresh() {
    const s = { v: VERSION, n: 1, items: [], eq: {}, pets: {}, pet: null, tal: {}, shop: { rot: -1, bought: [] }, welcome: true };
    for (const [id, slot] of STARTER) { const u = s.n++; s.items.push({ u, id, p: 0 }); s.eq[slot] = u; }
    return s;
  }
  // Brings any saved shape (missing = a save from before gear existed) up to the current version, dropping what no longer
  // exists and repairing references, so old saves always load.
  function migrate(raw, level) {
    let s = raw;
    if (typeof s === 'string') { try { s = JSON.parse(s); } catch { s = null; } }
    if (!s || typeof s !== 'object') return fresh();
    const out = { v: VERSION, n: Math.max(1, Math.floor(Number(s.n)) || 1), items: [], eq: {}, pets: {}, pet: null, tal: {}, shop: { rot: -1, bought: [] }, welcome: !!s.welcome };
    // v1 (early draft): { inv: [{id, plus}], equip: {slot: index} }
    if (!Array.isArray(s.items) && Array.isArray(s.inv)) {
      s = { ...s, items: s.inv.map((x, i) => ({ u: i + 1, id: x.id, p: x.plus || 0 })), eq: Object.fromEntries(Object.entries(s.equip || {}).map(([k, i]) => [k, Number(i) + 1])), n: s.inv.length + 1 };
      out.n = s.n;
    }
    const seen = new Set();
    for (const it of Array.isArray(s.items) ? s.items : []) {
      const u = Math.floor(Number(it && it.u));
      if (!it || !GEAR[it.id] || !(u > 0) || seen.has(u)) continue;
      seen.add(u); out.items.push({ u, id: it.id, p: Math.max(0, Math.min(MAX_PLUS, Math.floor(Number(it.p)) || 0)) });
      if (u >= out.n) out.n = u + 1;
    }
    out.items = out.items.slice(0, ARMORY_SLOTS + 10);
    for (const slot of SLOTS) { const u = s.eq && s.eq[slot]; const it = out.items.find((x) => x.u === u); if (it && GEAR[it.id].slot === slot) out.eq[slot] = u; }
    for (const [k, v] of Object.entries(s.pets || {})) if (PETS[k]) out.pets[k] = Math.max(1, Math.min(PET_MAX, Math.floor(Number(v)) || 1));
    out.pet = s.pet && out.pets[s.pet] ? s.pet : null;
    let used = 0;
    for (const t of TALENTS) { const r = Math.max(0, Math.min(t.max, Math.floor(Number(s.tal && s.tal[t.id])) || 0)); if (r) { out.tal[t.id] = r; used += r; } }
    const reqOk = TALENTS.every((t) => !out.tal[t.id] || !t.req || (out.tal[t.req] || 0) >= REQ_RANKS);
    if (used > talentPoints(level) || !reqOk) out.tal = {}; // free refund if the tree no longer fits
    if (s.shop && Number.isFinite(Number(s.shop.rot))) out.shop = { rot: Number(s.shop.rot), bought: (Array.isArray(s.shop.bought) ? s.shop.bought : []).filter((x) => typeof x === 'string').slice(0, SHOP_OFFERS) };
    return out;
  }

  // ---------- bonuses (what statsFor adds) ----------
  function bonus(ch) {
    const b = { hp: 0, atk: 0, def: 0, luck: 0, spd: 0, crit: 0, sp: 0, regen: 0, gold: 0, xp: 0, atkPct: 0, hpPct: 0 };
    const s = ch && ch.gear; if (!s) return b;
    const add = (o, m = 1) => { for (const [k, v] of Object.entries(o || {})) if (k in b) b[k] += v * m; };
    const sets = {};
    for (const slot of SLOTS) {
      const it = s.items.find((x) => x.u === s.eq[slot]); if (!it) continue;
      const g = GEAR[it.id]; if (!g || g.cosmetic || (ch.level || 1) < g.lvl) continue;
      add(itemStats(it)); if (g.set) sets[g.set] = (sets[g.set] || 0) + 1;
    }
    for (const [sid, n] of Object.entries(sets)) if (n >= 4) add(SETS[sid].bonus);
    if (s.pet && PETS[s.pet]) add(PETS[s.pet].per, s.pets[s.pet] || 1);
    for (const [id, r] of Object.entries(s.tal || {})) if (TALENT[id]) add(TALENT[id].per, r);
    for (const k of Object.keys(b)) b[k] = r1(b[k]);
    b.spd = Math.min(b.spd, 40); b.crit = Math.min(b.crit, 30);
    return b;
  }
  function activeSets(ch) {
    const s = ch && ch.gear; const out = {}; if (!s) return out;
    for (const slot of ARMOR_SLOTS) { const it = s.items.find((x) => x.u === s.eq[slot]); const g = it && GEAR[it.id]; if (g && g.set) out[g.set] = (out[g.set] || 0) + 1; }
    return out;
  }
  function weaponOf(ch) { const s = ch && ch.gear; if (!s) return null; const it = s.items.find((x) => x.u === s.eq.weapon); return it ? { ...it, g: GEAR[it.id] } : null; }
  // Basic attack for the equipped weapon class (falls back to the game's default, or the crafted crossbow).
  function basicFor(ch, BASIC, hasCrossbow) {
    const w = weaponOf(ch);
    if (w && w.g && (ch.level || 1) >= w.g.lvl) { const b = WCLASS[w.g.cls].basic; return { ...BASIC, kind: b.kind, range: b.range, cd: b.cd, w: w.g.cls }; }
    return hasCrossbow ? { ...BASIC, kind: 'bolt', range: 5 } : BASIC;
  }
  // What other players see: weapon, outfit styles + colors, skin, familiar.
  function look(ch) {
    const s = ch && ch.gear; if (!s) return null;
    const o = {};
    for (const slot of SLOTS) { const it = s.items.find((x) => x.u === s.eq[slot]); if (it) { const g = GEAR[it.id]; o[slot] = slot === 'weapon' ? [g.cls, g.rarity, it.p] : [g.style, g.colors[0], g.colors[1], g.rarity]; } }
    if (s.pet) o.pet = [s.pet, s.pets[s.pet] || 1];
    return o;
  }

  // ---------- armory shop rotation (deterministic per player + 4-hour window; each offer buyable once) ----------
  const rotationOf = (now) => Math.floor(now / SHOP_ROTATION_MS);
  const restockAt = (now) => (rotationOf(now) + 1) * SHOP_ROTATION_MS;
  function offers(userId, level, now = Date.now()) {
    const rot = rotationOf(now);
    let a = hash('armory:' + rot + ':' + userId);
    const rand = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pool = Object.values(GEAR).filter((g) => !g.cosmetic && g.lvl <= Math.max(1, level) + 8);
    const out = [];
    const bySlot = (slot) => pool.filter((g) => g.slot === slot && !out.some((o) => o.id === g.id));
    const pick = (list) => {
      const tot = list.reduce((s2, g) => s2 + RARITY[g.rarity].w, 0); let x = rand() * tot;
      for (const g of list) { x -= RARITY[g.rarity].w; if (x < 0) return g; } return list[list.length - 1];
    };
    // always 3 weapons + 4 armor pieces + 1 accessory, so every restock has something for everyone
    for (const slot of ['weapon', 'weapon', 'weapon', 'head', 'body', 'legs', 'feet', 'acc']) { const l = bySlot(slot); if (l.length) out.push(pick(l)); }
    // featured: the best-rarity offer, 20% off
    let fi = 0; out.forEach((g, i) => { if (RARITY[g.rarity].order > RARITY[out[fi].rarity].order) fi = i; });
    return { rot, restockAt: restockAt(now), list: out.map((g, i) => ({ id: g.id, price: i === fi ? Math.round(g.price * (1 - FEATURED_OFF)) : g.price, featured: i === fi })) };
  }

  // ---------- operations (mutate ch.gear / ch.gold / ch.bag; throw player-facing errors) ----------
  // priceMult: merchants' standing/origin multiplier from the game server (1 in tests).
  function need(ch) { if (!ch.gear) ch.gear = fresh(); return ch.gear; }
  function findItem(s, u) { const it = s.items.find((x) => x.u === Number(u)); if (!it) throw err('You don\'t have that item.'); return it; }
  function equippedSlot(s, u) { return SLOTS.find((k) => s.eq[k] === u) || null; }
  function addGear(s, id, p = 0) { if (s.items.length >= ARMORY_SLOTS) throw err(`Your armory is full (${ARMORY_SLOTS}). Sell or salvage something first.`); const u = s.n++; s.items.push({ u, id, p }); return u; }
  function canPay(ch, gold, mats) {
    if ((ch.gold || 0) < gold) throw err(`Not enough gold (${gold}).`);
    for (const [k, n] of Object.entries(mats || {})) if (((ch.bag || {})[k] || 0) < n) throw err(`Not enough ${G.ITEMS[k].name} (${(ch.bag || {})[k] || 0}/${n}).`);
  }
  function pay(ch, gold, mats) {
    ch.gold -= gold;
    for (const [k, n] of Object.entries(mats || {})) { ch.bag[k] -= n; if (ch.bag[k] <= 0) delete ch.bag[k]; }
  }
  function buy(ch, id, { now = Date.now(), priceMult = 1 } = {}) {
    const s = need(ch); const g = GEAR[id]; if (!g) throw err('Unknown item.');
    let price;
    if (g.cosmetic) { if (s.items.some((x) => x.id === id)) throw err('You already own that look.'); price = g.price; }
    else {
      const o = offers(ch.userId, ch.level, now);
      if (s.shop.rot !== o.rot) s.shop = { rot: o.rot, bought: [] };
      const off = o.list.find((x) => x.id === id);
      if (!off) throw err('That item isn\'t in stock right now. The armory restocks every 4 hours.');
      if (s.shop.bought.includes(id)) throw err('Sold out until the next restock.');
      price = off.price;
    }
    price = Math.max(1, Math.round(price * priceMult));
    if ((ch.level || 1) < g.lvl && !g.cosmetic) { /* allowed: buy ahead, equip at level */ }
    canPay(ch, price, {});
    const u = addGear(s, id);
    pay(ch, price, {});
    if (!g.cosmetic) s.shop.bought.push(id);
    return { u, id, price };
  }
  function buyMaterial(ch, item, n, addItem, { priceMult = 1 } = {}) {
    const base = MATERIAL_SHOP[item]; if (!base) throw err('Not sold here.');
    const k = Math.max(1, Math.min(99, Math.floor(Number(n)) || 1));
    const price = Math.max(1, Math.round(base * priceMult)) * k;
    canPay(ch, price, {});
    const bag = { ...ch.bag }; if (addItem(bag, item, k) !== k) throw err('Your bag is full.');
    ch.bag = bag; pay(ch, price, {});
    return { item, n: k, price };
  }
  function equip(ch, u) {
    const s = need(ch); const it = findItem(s, u); const g = GEAR[it.id];
    if (!g.cosmetic && (ch.level || 1) < g.lvl) throw err(`Requires level ${g.lvl}.`);
    const prev = s.eq[g.slot] || null; s.eq[g.slot] = it.u;
    return { slot: g.slot, prev };
  }
  function unequip(ch, slot) { const s = need(ch); if (!SLOTS.includes(slot)) throw err('Unknown slot.'); if (!s.eq[slot]) throw err('Nothing equipped there.'); delete s.eq[slot]; return { slot }; }
  function enhance(ch, u) {
    const s = need(ch); const it = findItem(s, u); const g = GEAR[it.id];
    if (g.cosmetic) throw err('Cosmetic skins can\'t be enhanced.');
    const c = enhanceCost(it); if (!c) throw err(`Already +${MAX_PLUS}, the maximum.`);
    canPay(ch, c.gold, c.mats); pay(ch, c.gold, c.mats);
    it.p = c.to;
    return { u: it.u, plus: it.p, cost: c };
  }
  function forge(ch, id) {
    const s = need(ch); const g = GEAR[id]; const r = recipeFor(id); if (!r) throw err('That can\'t be forged.');
    if ((ch.level || 1) < g.lvl) throw err(`Requires level ${g.lvl} to forge.`);
    if (s.items.length >= ARMORY_SLOTS) throw err(`Your armory is full (${ARMORY_SLOTS}).`);
    canPay(ch, r.gold, r.mats); pay(ch, r.gold, r.mats);
    return { u: addGear(s, id), id, cost: r };
  }
  function sellGear(ch, u) {
    const s = need(ch); const it = findItem(s, u);
    if (equippedSlot(s, it.u)) throw err('Unequip it first.');
    if (GEAR[it.id].cosmetic) throw err('Skins stay in your wardrobe.');
    const gold = sellValue(it); s.items = s.items.filter((x) => x !== it); ch.gold += gold;
    return { gold };
  }
  function salvage(ch, u, addItem) {
    const s = need(ch); const it = findItem(s, u);
    if (equippedSlot(s, it.u)) throw err('Unequip it first.');
    if (GEAR[it.id].cosmetic) throw err('Skins can\'t be salvaged.');
    const y = salvageYield(it);
    const bag = { ...ch.bag };
    for (const [k, n] of Object.entries(y)) if (addItem(bag, k, n) !== n) throw err('Your bag is full.');
    ch.bag = bag; s.items = s.items.filter((x) => x !== it);
    return { got: y };
  }
  function talent(ch, id) {
    const s = need(ch); const t = TALENT[id]; if (!t) throw err('Unknown talent.');
    const used = Object.values(s.tal).reduce((a, b) => a + b, 0);
    if (used >= talentPoints(ch.level)) throw err('No talent points left. You earn one every level.');
    if ((s.tal[id] || 0) >= t.max) throw err('Already maxed.');
    if (t.req && (s.tal[t.req] || 0) < REQ_RANKS) throw err(`Needs ${REQ_RANKS} ranks in ${TALENT[t.req].name} first.`);
    s.tal[id] = (s.tal[id] || 0) + 1;
    return { id, rank: s.tal[id], left: talentPoints(ch.level) - used - 1 };
  }
  function respec(ch) {
    const s = need(ch); const used = Object.values(s.tal).reduce((a, b) => a + b, 0);
    if (!used) throw err('Nothing to reset.');
    const cost = respecCost(ch.level); canPay(ch, cost, {}); pay(ch, cost, {}); s.tal = {};
    return { cost, refunded: used };
  }
  function buyPet(ch, pet, { priceMult = 1 } = {}) {
    const s = need(ch); const P = PETS[pet]; if (!P) throw err('Unknown familiar.');
    if (s.pets[pet]) throw err('You already have that familiar.');
    if ((ch.level || 1) < P.lvl) throw err(`Requires level ${P.lvl}.`);
    const price = Math.max(1, Math.round(P.price * priceMult)); canPay(ch, price, {}); pay(ch, price, {});
    s.pets[pet] = 1; if (!s.pet) s.pet = pet;
    return { pet, price };
  }
  function setPet(ch, pet) { const s = need(ch); if (pet && !s.pets[pet]) throw err('You don\'t have that familiar.'); s.pet = pet || null; return { pet: s.pet }; }
  function feedPet(ch, pet) {
    const s = need(ch); if (!s.pets[pet]) throw err('You don\'t have that familiar.');
    const lv = s.pets[pet]; if (lv >= PET_MAX) throw err('Already at max bond.');
    const cost = petTreatCost(pet, lv); canPay(ch, cost, {}); pay(ch, cost, {}); s.pets[pet] = lv + 1;
    return { pet, level: lv + 1, cost };
  }

  // Client view (sent with the 'me' message): everything the armory screens need, no secrets.
  function view(ch, now = Date.now()) {
    const s = need(ch); const o = offers(ch.userId, ch.level, now);
    const bought = s.shop.rot === o.rot ? s.shop.bought : [];
    const used = Object.values(s.tal).reduce((a, b) => a + b, 0);
    return { v: s.v, items: s.items, eq: s.eq, pets: s.pets, pet: s.pet, tal: s.tal, points: talentPoints(ch.level) - used, respec: respecCost(ch.level),
      shop: { rot: o.rot, restockAt: o.restockAt, list: o.list.map((x) => ({ ...x, sold: bought.includes(x.id) })) }, bonus: bonus(ch), sets: activeSets(ch), welcome: !!s.welcome };
  }

  return { VERSION, RARITY, RARITIES, SLOTS, SLOT_NAME, STAT_NAME, PCT, ARMOR_SLOTS, ARMORY_SLOTS, MAX_PLUS, SHOP_ROTATION_MS, SHOP_OFFERS, FEATURED_OFF, SELL_RATE, MATERIAL_SHOP,
    WCLASS, GEAR, SETS, PETS, PET_MAX, BRANCHES, TALENTS, TALENT, REQ_RANKS, talentPoints, respecCost, petTreatCost, recipeFor, itemStats, power, enhanceCost, sellValue, salvageYield,
    fresh, migrate, bonus, activeSets, weaponOf, basicFor, look, offers, rotationOf, restockAt, buy, buyMaterial, equip, unequip, enhance, forge, sellGear, salvage, talent, respec,
    buyPet, setPet, feedPet, view, plusMult };
});
