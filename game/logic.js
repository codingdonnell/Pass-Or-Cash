// Isekai mini-MMO: pure game rules (no I/O). Used by the game server and the tests.
const G = require('./data');
const GEAR = require('./gear'); // gear, talents, familiars (adds Enhance Stone + Arcane Essence to G.ITEMS)

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// New York calendar day (daily quests and the daily token cap reset at midnight New York time).
function nyDay(now = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}

// ---------- Origins ----------
function rollOrigin(rand = Math.random, exclude) {
  const list = Object.entries(G.ORIGINS).filter(([k]) => k !== exclude);
  const total = list.reduce((s, [, o]) => s + o.weight, 0);
  let x = rand() * total;
  for (const [k, o] of list) { x -= o.weight; if (x < 0) return k; }
  return list[list.length - 1][0];
}

// ---------- Skills ----------
function validateSkills(skills) {
  if (!Array.isArray(skills) || skills.length !== 3) throw new Error('Pick exactly 3 Major Skills.');
  const s = skills.map((x) => String(x));
  if (new Set(s).size !== 3) throw new Error('Pick 3 different skills.');
  for (const k of s) if (!G.SKILLS[k]) throw new Error('Unknown skill: ' + k);
  return s;
}
function skillTier(uses, origin) {
  const f = origin === 'sage' ? 1.25 : 1; // Ancient Memory: evolve 25% faster
  const u = (uses || 0) * f;
  return u >= G.SKILL_TIERS[2] ? 3 : u >= G.SKILL_TIERS[1] ? 2 : 1;
}
function uniqueFor(skills) {
  const has = new Set(skills || []);
  const three = G.UNIQUES.find((u) => u.set.length === 3 && u.set.every((k) => has.has(k)));
  return three || G.UNIQUES.find((u) => u.set.length === 2 && u.set.every((k) => has.has(k))) || null;
}
// The hidden Unique Skill unlocks once all three major skills have evolved to tier 2.
function uniqueUnlocked(ch) {
  const u = uniqueFor(ch.skills);
  if (!u) return null;
  return ch.skills.every((k) => skillTier(ch.skillUses[k], ch.origin) >= 2) ? u : null;
}

// ---------- Stats / XP / ranks ----------
function statsFor(ch) {
  const o = G.ORIGINS[ch.origin] || G.ORIGINS.orphan;
  const rank = G.rankOf(ch.level);
  const rb = G.RANK_BONUS[rank.id];
  const ab = ch.absorb || {};
  const L = ch.level - 1;
  const gb = GEAR.bonus(ch); // equipped gear + set bonuses + familiar + talents (all zero for a character with no gear)
  const hp = Math.round(((G.BASE.hp + o.mods.hp + G.PER_LEVEL.hp * L + (ab.hp || 0) * 3) * rb.mult + gb.hp) * (1 + gb.hpPct / 100));
  const atk = Math.round(((G.BASE.atk + o.mods.atk + G.PER_LEVEL.atk * L + (ab.atk || 0)) * rb.mult + (has(ch, 'crossbow') ? 4 : 0) + gb.atk) * (1 + gb.atkPct / 100));
  const def = Math.round(((G.BASE.def + o.mods.def + G.PER_LEVEL.def * L + (ab.def || 0)) * rb.mult + gb.def) * 10) / 10;
  const luck = Math.round(G.BASE.luck + o.mods.luck + (ab.luck || 0) + gb.luck);
  const spd = Math.round((G.BASE.spd + rb.spd) * (has(ch, 'bicycle') ? 1.45 : 1) * (1 + gb.spd / 100) * 100) / 100;
  return { hp, atk, def, luck, spd, rank: rank.id, regen: (has(ch, 'filter') ? 1.5 : 1) * (1 + gb.regen / 100), dmgTaken: ch.origin === 'knight' ? 0.9 : 1,
    skillPower: Math.round((ch.origin === 'sage' ? 1.15 : 1) * (1 + gb.sp / 100) * 1000) / 1000, crit: gb.crit / 100, goldMult: 1 + gb.gold / 100, xpMult: 1 + gb.xp / 100 };
}
function has(ch, item) { return (ch.bag && ch.bag[item] > 0) || false; }

// Adds XP; returns { levels, ranks: [new rank ids reached] }. Mutates ch.level / ch.xp.
function addXp(ch, amount) {
  const out = { levels: 0, ranks: [] };
  if (!(amount > 0)) return out;
  if (ch.level >= G.MAX_LEVEL) { ch.xp = 0; return out; }
  ch.xp += Math.round(amount);
  while (ch.level < G.MAX_LEVEL && ch.xp >= G.xpToNext(ch.level)) {
    ch.xp -= G.xpToNext(ch.level);
    const before = G.rankOf(ch.level).id;
    ch.level += 1; out.levels += 1;
    const after = G.rankOf(ch.level).id;
    if (after !== before) out.ranks.push(after);
  }
  if (ch.level >= G.MAX_LEVEL) ch.xp = 0;
  return out;
}

// ---------- Inventory / crafting ----------
function bagCount(bag) { return Object.values(bag).filter((n) => n > 0).length; }
function canAdd(bag, item, slots = G.BAG_SLOTS) { return bag[item] > 0 || bagCount(bag) < slots; }
function addItem(bag, item, n, slots = G.BAG_SLOTS) {
  if (!G.ITEMS[item]) throw new Error('Unknown item.');
  if (!canAdd(bag, item, slots)) return 0;
  const room = G.STACK_MAX - (bag[item] || 0);
  const k = Math.max(0, Math.min(n, room));
  bag[item] = (bag[item] || 0) + k;
  return k;
}
function takeItem(bag, item, n) {
  if (!(n > 0) || (bag[item] || 0) < n) return false;
  bag[item] -= n; if (bag[item] <= 0) delete bag[item];
  return true;
}
function knownBlueprints(ch) {
  return Object.entries(G.BLUEPRINTS).filter(([k, b]) => ch.level >= b.level || (ch.blueprints || []).includes(k)).map(([k]) => k);
}
function craftCost(ch, bpId) {
  const bp = G.BLUEPRINTS[bpId];
  if (!bp) throw new Error('Unknown blueprint.');
  const alch = (ch.skills || []).includes('alchemy');
  return Object.fromEntries(Object.entries(bp.mats).map(([k, n]) => [k, alch ? Math.max(1, n - 1) : n]));
}
// Validates and applies a craft. Throws with a player-facing message when it can't be done.
function craft(ch, bpId) {
  const bp = G.BLUEPRINTS[bpId];
  if (!bp) throw new Error('Unknown blueprint.');
  if (!knownBlueprints(ch).includes(bpId)) throw new Error(`You don't remember how to make that yet (level ${bp.level}).`);
  if (G.ITEMS[bp.out].key && has(ch, bp.out)) throw new Error('You already have one.');
  const cost = craftCost(ch, bpId);
  for (const [k, n] of Object.entries(cost)) if ((ch.bag[k] || 0) < n) throw new Error(`Not enough ${G.ITEMS[k].name} (${ch.bag[k] || 0}/${n}).`);
  const after = { ...ch.bag };
  for (const [k, n] of Object.entries(cost)) takeItem(after, k, n);
  if (!canAdd(after, bp.out)) throw new Error('Your bag is full.');
  for (const [k, n] of Object.entries(cost)) takeItem(ch.bag, k, n);
  addItem(ch.bag, bp.out, bp.qty);
  return { item: bp.out, qty: bp.qty, cost };
}

// ---------- Shop prices ----------
function buyPrice(ch, base) { const o = ch.origin; return Math.max(1, Math.round(base * (o === 'merchant' ? 0.85 : o === 'goblin' ? 1.1 : 1))); }
function sellPrice(ch, item) { const b = G.ITEMS[item]?.sell || 0; return Math.round(b * (ch.origin === 'merchant' ? 1.1 : 1)); }

// ---------- Daily quests ----------
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function dailyQuests(day, userId) {
  const r = G.rng(hash(day + ':' + userId));
  const pool = G.QUEST_POOL.slice();
  const out = [];
  while (out.length < 3) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return out;
}
// How many tokens a reward may actually pay: max 5 per quest/event, max 15 per player per day.
function tokenGrant(requested, alreadyToday) {
  return Math.max(0, Math.min(Math.floor(requested) || 0, G.TOKENS_PER_QUEST_MAX, G.TOKENS_PER_DAY_MAX - (alreadyToday || 0)));
}

// ---------- Movement (server authoritative) ----------
const RADIUS = 0.3; // player collision radius in tiles
function solidAt(map, x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return true;
  return !!map.solid[ty * map.w + tx];
}
function blocked(map, x, y, extra) {
  for (const [dx, dy] of [[-RADIUS, -RADIUS], [RADIUS, -RADIUS], [-RADIUS, RADIUS], [RADIUS, RADIUS]]) {
    if (solidAt(map, x + dx, y + dy)) return true;
    if (extra && extra(Math.floor(x + dx), Math.floor(y + dy))) return true;
  }
  return false;
}
// One movement step from an input direction. The input is clamped to length 1, so speed can't be exceeded.
function stepMove(pos, input, speed, dtSec, map, extra) {
  let dx = Number(input?.x), dy = Number(input?.y);
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { x: pos.x, y: pos.y };
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  const dt = clamp(dtSec, 0, 0.25);
  let x = pos.x, y = pos.y;
  const nx = x + dx * speed * dt; if (!blocked(map, nx, y, extra)) x = nx;
  const ny = y + dy * speed * dt; if (!blocked(map, x, ny, extra)) y = ny;
  return { x, y };
}
// Validates a claimed position (e.g. a client report): within speed * time (+ small tolerance) and not inside a wall.
function validateMove(from, to, dtMs, speed, map) {
  if (![to.x, to.y].every(Number.isFinite)) return false;
  const maxDist = speed * (dtMs / 1000) * 1.2 + 0.15;
  if (Math.hypot(to.x - from.x, to.y - from.y) > maxDist) return false;
  return !(map && blocked(map, to.x, to.y));
}

// ---------- Combat ----------
function damage(atk, def, power, { crit = false, mult = 1 } = {}) {
  const raw = atk * power * mult * (crit ? 1.8 : 1);
  return Math.max(1, Math.round(raw - def * 0.8));
}
const critChance = (luck) => clamp(0.05 + luck * 0.006, 0.05, 0.4);

module.exports = { nyDay, rollOrigin, validateSkills, skillTier, uniqueFor, uniqueUnlocked, statsFor, addXp, has, bagCount, canAdd, addItem, takeItem,
  knownBlueprints, craftCost, craft, buyPrice, sellPrice, dailyQuests, tokenGrant, stepMove, validateMove, solidAt, blocked, damage, critChance, clamp, RADIUS };
