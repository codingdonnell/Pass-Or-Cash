// Isekai mini-MMO: real-time game server on its own WebSocket path (/game-ws), sharing the app's HTTP server.
// Server authoritative at 10 Hz: clients send only inputs (a direction, a skill slot, "gather this"), the server moves
// everyone, resolves combat, drops, XP, quests, events and property, and broadcasts compact snapshots per zone instance.
// Zone instances hold at most 50 players (G.ZONE_CAP); a new instance opens when one is full.
const { WebSocketServer } = require('ws');
const G = require('./game/data');
const L = require('./game/logic');
const store = require('./game/store');
const W = require('./game/law');
const E = require('./game/economy');
const GEAR = require('./game/gear');

const TICK_MS = 100;
const SAVE_MS = 20000;
const INPUT_TTL_MS = 350;
const RESPAWN_MS = 5000;
const DAYNIGHT_MS = 24 * 60000; // one visual day/night cycle every 24 real minutes
const T0 = Date.now();

let nextId = 1;
const nid = (p) => p + (nextId++).toString(36);
const rnd = (a, b) => a + Math.random() * (b - a);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const r2 = (v) => Math.round(v * 100) / 100;

// ---------- static map helpers ----------
const MAPS = G.maps();
const REACH = {};
for (const [z, m] of Object.entries(MAPS)) {
  const seen = new Uint8Array(m.w * m.h); const q = [[m.spawn[0], m.spawn[1]]]; seen[m.spawn[1] * m.w + m.spawn[0]] = 1;
  while (q.length) { const [x, y] = q.pop(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) continue; const i = ny * m.w + nx; if (m.solid[i] || seen[i]) continue; seen[i] = 1; q.push([nx, ny]); } }
  REACH[z] = seen;
}
function freeSpotNear(zone, cx, cy, r, tries = 40) {
  const m = MAPS[zone];
  for (let i = 0; i < tries; i++) {
    const x = Math.floor(cx + rnd(-r, r)), y = Math.floor(cy + rnd(-r, r));
    if (x > 0 && y > 0 && x < m.w && y < m.h && REACH[zone][y * m.w + x]) return { x: x + 0.5, y: y + 0.5 };
  }
  return { x: m.spawn[0] + 0.5, y: m.spawn[1] + 0.5 };
}

// ---------- world state ----------
const instances = new Map(); // id -> Instance
const online = new Map(); // userId -> Player
let festivalUntil = 0;
let townDamagedUntil = 0; // a failed raid defense: player shops closed, NPC prices up
let landCache = new Map(); // parcel id -> { ownerId, ownerName, building, taxStatus }
let shopCache = []; // stall views for labels
let hooks = { notify: () => {} };

class Instance {
  constructor(zone, n) {
    this.id = zone + '#' + n; this.zone = zone; this.map = MAPS[zone];
    this.players = new Map(); this.monsters = new Map(); this.objs = new Map(); // objs: event props (caravan, meteor, lost traveler, chest)
    this.nodeCd = new Map(); // node id -> ready-at
    this.event = null; this.nextEventAt = Date.now() + rnd(...G.WORLD_EVENT_EVERY) * (zone === 'town' ? 1 : 0.8);
    this.lastFired = {}; // event key -> last start (per-event cooldowns)
    this.stashCd = new Map(); this.bossDeadUntil = 0;
    for (const a of this.map.spawnAreas) for (let i = 0; i < a.n; i++) this.spawnMonster(a.kinds[i % a.kinds.length], a);
    if (this.map.bossSpot) this.spawnBoss();
    // update 2: innocents (townsfolk, road travelers) and town guards live in the world as NPC entities
    if (zone === 'town') {
      this.structures = new Map(this.map.structures.map((x) => [x.id, { ...x, maxhp: x.hp }]));
      for (let i = 0; i < 6; i++) this.spawnCivilian('villager', this.map.civArea);
      this.map.guardPosts.forEach(([x, y]) => this.spawnGuard(x, y));
    } else {
      for (let i = 0; i < 2; i++) this.spawnCivilian('traveler', { x: 20, y: 24.5, r: 14, road: true });
    }
  }
  spawnCivilian(kind, area) {
    const m = this.spawnMonster(kind, area);
    const looks = kind === 'villager' ? [1085, 1088, 1098, 1100, 1099, 1084] : [1088, 1085];
    m.sprite = looks[Math.floor(Math.random() * looks.length)];
    if (this.players.size) bcast(this, { t: 'add', ents: [monEnt(m)] });
    return m;
  }
  spawnGuard(x, y, extra = {}) {
    const m = this.spawnMonster('guard', { x, y, r: 3 }, { at: freeSpotNear(this.zone, x, y, 1), post: [x + 0.5, y + 0.5], ...extra });
    if (this.players.size) bcast(this, { t: 'add', ents: [monEnt(m)] });
    return m;
  }
  spawnMonster(kind, area, extra = {}) {
    const def = G.MONSTERS[kind];
    const p = extra.at || freeSpotNear(this.zone, area.x, area.y, area.r);
    const m = { id: nid('m'), kind, def, x: p.x, y: p.y, hx: p.x, hy: p.y, area, hp: def.hp, maxhp: def.hp, target: null, atkAt: 0, wanderAt: 0, wx: p.x, wy: p.y,
      slowUntil: 0, dmgBy: new Map(), lvl: def.lvl, atk: def.atk, ...extra };
    this.monsters.set(m.id, m);
    return m;
  }
  spawnBoss() {
    const [x, y] = this.map.bossSpot;
    const n = Math.max(1, this.players.size);
    const b = this.spawnMonster('titan', { x, y, r: 2 }, { at: { x: x + 0.5, y: y + 0.5 }, boss: true });
    b.maxhp = b.hp = Math.round(1800 + 700 * Math.min(n, 12));
    b.stompAt = Date.now() + 8000;
    this.boss = b;
  }
}
function instanceFor(zone, preferId) {
  if (preferId && instances.has(preferId) && instances.get(preferId).zone === zone && instances.get(preferId).players.size < G.ZONE_CAP) return instances.get(preferId);
  let n = 1;
  for (;;) {
    const id = zone + '#' + n;
    const inst = instances.get(id);
    if (!inst) { const x = new Instance(zone, n); instances.set(id, x); return x; }
    if (inst.players.size < G.ZONE_CAP) return inst;
    n++;
  }
}

// ---------- player helpers ----------
function send(p, msg) { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); }
function bcast(inst, msg, except) { const s = JSON.stringify(msg); for (const p of inst.players.values()) if (p !== except && p.ws.readyState === 1) p.ws.send(s); }
function sys(p, title, text, opts = {}) { send(p, { t: 'sys', title, text, ...opts }); }
function spriteOf(ch) { return G.ORIGINS[ch.origin]?.sprite ?? 1085; }
function fullEnt(p) {
  const rank = G.rankOf(p.ch.level);
  return { id: p.id, k: 'p', name: p.ch.name, sprite: spriteOf(p.ch), lvl: p.ch.level, rank: rank.id, origin: p.ch.origin, x: r2(p.x), y: r2(p.y), hp: p.hp, maxhp: p.stats.hp,
    bike: L.has(p.ch, 'bicycle'), look: GEAR.look(p.ch), party: p.party ? p.party.id : null, title: W.titleFor(st(p).karma).id, wanted: W.wantedLevel(st(p).bounty), jailed: jailed(p) };
}
const st = (p) => p.ch.standing || (p.ch.standing = W.defaultStanding());
const jailed = (p) => (st(p).jailUntil || 0) > Date.now();
function standingView(p) { const s = st(p); const t = W.titleFor(s.karma); return { karma: s.karma, rep: s.rep, bounty: s.bounty, wanted: W.wantedLevel(s.bounty), title: t.id, titleName: t.name, titleColor: t.color, jailUntil: s.jailUntil || 0, bank: s.bank || 0, priceMult: W.priceMult(s, townDamagedUntil > Date.now()) }; }
function lawUpd(p) { if (p.inst) bcast(p.inst, { t: 'upd', id: p.id, title: W.titleFor(st(p).karma).id, wanted: W.wantedLevel(st(p).bounty), jailed: jailed(p) }); }
function monEnt(m) { return { id: m.id, k: 'm', kind: m.kind, name: m.def.name + (m.boss || m.def.civ || m.def.guard ? '' : ` Lv${m.lvl}`), sprite: m.sprite || m.def.sprite, civ: !!m.def.civ, guard: !!m.def.guard, faction: m.def.faction || null, raid: !!m.raid, elite: !!m.def.elite, x: r2(m.x), y: r2(m.y), hp: m.hp, maxhp: m.maxhp, boss: !!m.boss, owner: m.owner || null, ev: m.ev || null, scale: m.def.scale || 1 }; }
function visibleTo(ent, p) { return !ent.owner || ent.owner === p.id; }
function recalc(p) {
  const prev = p.stats?.hp;
  p.stats = L.statsFor(p.ch);
  if (p.hp == null) p.hp = p.stats.hp;
  if (prev && p.stats.hp > prev) p.hp += p.stats.hp - prev;
  p.hp = Math.min(p.hp, p.stats.hp);
}
function meMsg(p) {
  const ch = p.ch, rank = G.rankOf(ch.level);
  const uniq = L.uniqueUnlocked(ch), combo = L.uniqueFor(ch.skills);
  return { t: 'me', id: p.id, name: ch.name, origin: ch.origin, level: ch.level, xp: ch.xp, xpNext: G.xpToNext(ch.level), rank: rank.id, gold: ch.gold, hp: p.hp, stats: p.stats,
    skills: ch.skills.map((k) => ({ id: k, uses: ch.skillUses[k] || 0, tier: L.skillTier(ch.skillUses[k], ch.origin) })),
    unique: uniq ? { id: uniq.id, name: uniq.name, icon: uniq.icon } : { hidden: true, exists: !!combo }, bag: ch.bag, home: ch.home, blueprints: L.knownBlueprints(ch),
    quests: questView(p), tokensToday: p.tokensToday || 0, homePlot: p.homePlot || null, zone: p.inst?.zone, party: p.party ? p.party.members.map((m) => ({ id: m.id, name: m.ch.name, lvl: m.ch.level })) : [],
    buffs: { xpUntil: ch.buffs?.xpUntil || 0 }, festivalUntil, standing: standingView(p), townDamagedUntil, land: myLand(p), trade: p.trade ? tradeView(p.trade, p) : null, gear: GEAR.view(ch) };
}
function dirty(p) { p.dirty = true; }
async function saveNow(p) { if (p.busy) { p.dirty = true; return; } p.dirty = false; try { p.ch.x = p.x; p.ch.y = p.y; p.ch.hp = p.hp; p.ch.zone = p.inst ? p.inst.zone : p.ch.zone; await store.save(p.ch); } catch (e) { console.error('game save failed:', e.message); p.dirty = true; } }

// ---------- quests ----------
function ensureDay(p) {
  const day = L.nyDay();
  if (p.ch.questDay !== day) { p.ch.questDay = day; p.ch.questProgress = {}; p.ch.questsDone = []; dirty(p); }
}
function questView(p) {
  ensureDay(p);
  return L.dailyQuests(p.ch.questDay, p.ch.userId).map((q) => ({ id: q.id, text: q.text, n: q.n, have: Math.min(q.n, p.ch.questProgress[q.id] || 0), done: p.ch.questsDone.includes(q.id), xp: q.xp, gold: q.gold, tokens: q.tokens }));
}
function progress(p, goal, n = 1) {
  ensureDay(p);
  for (const q of L.dailyQuests(p.ch.questDay, p.ch.userId)) {
    if (p.ch.questsDone.includes(q.id)) continue;
    const match = q.goal === goal || (q.goal === 'kill' && goal.startsWith('kill:'));
    if (!match) continue;
    p.ch.questProgress[q.id] = (p.ch.questProgress[q.id] || 0) + n;
    if (p.ch.questProgress[q.id] >= q.n) completeQuest(p, q);
  }
  dirty(p);
}
function completeQuest(p, q) {
  p.ch.questsDone.push(q.id); deed(p, 'quest');
  p.ch.gold += q.gold;
  gainXp(p, q.xp, true);
  const day = p.ch.questDay;
  store.grantTokens(p.ch.userId, 'quest:' + q.id, q.tokens).then((r) => {
    p.tokensToday = r.today ?? p.tokensToday;
    sys(p, 'Quest Complete!', `“${q.text}”\n+${q.xp} XP · +${q.gold} gold` + (r.granted ? ` · +${r.granted} reward token${r.granted > 1 ? 's' : ''}` : r.reason === 'cap' ? ' · (daily token cap reached)' : r.reason === 'not-joined' ? ' · Join Pass or Cash (free) to earn tokens' : ''), { kind: 'quest' });
    send(p, meMsg(p));
  }).catch((e) => console.error('quest tokens failed:', e.message, day));
}

// ---------- XP / levels / ranks ----------
function gainXp(p, amount, silent) {
  let mult = 1;
  if (festivalUntil > Date.now()) mult *= 1.5;
  if ((p.ch.buffs?.xpUntil || 0) > Date.now()) mult *= 1.1;
  mult *= p.stats?.xpMult || 1; // gear set bonus / familiar / talents
  const amt = Math.round(amount * mult);
  const r = L.addXp(p.ch, amt);
  send(p, { t: 'xp', n: amt });
  if (r.levels) {
    recalc(p); p.hp = p.stats.hp;
    bcast(p.inst, { t: 'fx', fx: 'levelup', id: p.id, lvl: p.ch.level });
    bcast(p.inst, { t: 'upd', id: p.id, lvl: p.ch.level, rank: G.rankOf(p.ch.level).id, maxhp: p.stats.hp });
    sys(p, 'Level Up!', `You reached Level ${p.ch.level}.\nHP ${p.stats.hp} · ATK ${p.stats.atk} · DEF ${p.stats.def}` + newBlueprintText(p, p.ch.level - r.levels), { kind: 'level' });
    for (const rk of r.ranks) {
      const R = G.RANKS.find((x) => x.id === rk);
      bcast(p.inst, { t: 'fx', fx: 'evolve', id: p.id, rank: rk });
      sys(p, 'RANK EVOLUTION', `Your existence has evolved.\n${R.title}\nAll stats ×${G.RANK_BONUS[rk].mult} · Speed +${G.RANK_BONUS[rk].spd}`, { kind: 'evolve', rank: rk });
      hooks.notify(p.ch.userId, `Your Isekai character ${p.ch.name} evolved to Rank ${rk}!`);
    }
    saveNow(p);
  }
  if (!silent) dirty(p);
  send(p, meMsg(p));
}
function newBlueprintText(p, fromLevel) {
  const fresh = Object.entries(G.BLUEPRINTS).filter(([, b]) => b.level > fromLevel && b.level <= p.ch.level).map(([k]) => G.ITEMS[G.BLUEPRINTS[k].out].name);
  return fresh.length ? `\n\nA memory from your old world returns: ${fresh.join(', ')}!` : '';
}

// ---------- combat ----------
// Innocents and guards are never hit by accident: only when you tap them and choose to attack (explicit target).
const peaceful = (m) => m.def.civ || m.def.guard;
function enemiesNear(inst, p, x, y, r, explicit) { const out = []; for (const m of inst.monsters.values()) if (m.hp > 0 && visibleTo(m, p) && (!peaceful(m) || m.id === explicit) && Math.hypot(m.x - x, m.y - y) <= r) out.push(m); return out; }
function nearestEnemy(inst, p, r, prefer) {
  if (prefer) { const m = inst.monsters.get(prefer); if (m && m.hp > 0 && visibleTo(m, p) && dist(m, p) <= r) return m; }
  let best = null, bd = r;
  for (const m of inst.monsters.values()) { if (m.hp <= 0 || !visibleTo(m, p) || peaceful(m)) continue; const d = dist(m, p); if (d <= bd) { bd = d; best = m; } }
  return best;
}
function hit(p, m, power, opts = {}) {
  if (!m || m.hp <= 0) return 0;
  const crit = opts.crit || Math.random() < L.critChance(p.stats.luck) + (p.stats.crit || 0);
  const dmg = L.damage(p.stats.atk * p.stats.skillPower, m.def.def, power, { crit });
  m.hp = Math.max(0, m.hp - dmg);
  m.dmgBy.set(p.id, (m.dmgBy.get(p.id) || 0) + dmg);
  if (m.def.civ) { m.fleeFrom = p.id; m.fleeUntil = Date.now() + 6000; }
  else if (!m.target || m.boss) m.target = m.target || p.id;
  if (m.def.guard) { m.target = p.id; m.assaulted = m.assaulted || new Set(); m.assaulted.add(p.id); }
  if (m.raid && p.inst.event && m.evId === p.inst.event.id) p.inst.event.participants.add(p.ch.userId);
  bcast(p.inst, { t: 'hit', id: m.id, by: p.id, dmg, crit, hp: m.hp });
  if (m.hp <= 0) killed(p.inst, m, p);
  return dmg;
}
function killed(inst, m, killer) {
  inst.monsters.delete(m.id);
  bcast(inst, { t: 'die', id: m.id });
  const def = m.def;
  if (def.civ || def.guard) {
    // killing an innocent (or a guard) is a crime; only witnesses make it a bounty
    if (killer && inst.players.has(killer.ch.userId)) {
      const g = def.gold ? Math.floor(rnd(def.gold[0], def.gold[1] + 1)) : 0; killer.ch.gold += g;
      commitCrime(killer, def.guard ? 'murder_guard' : 'murder', { x: m.x, y: m.y }, { exclude: m.id });
      dirty(killer); send(killer, meMsg(killer));
    }
    setTimeout(() => { if (instances.get(inst.id) !== inst) return; const n = def.guard ? inst.spawnGuard(...(m.post || [22.5, 19.5]).map(Math.floor)) : inst.spawnCivilian(m.kind, m.area); bcast(inst, { t: 'add', ents: [monEnt(n)] }); }, def.guard ? 60000 : 90000);
    return;
  }
  if (m.raid && inst.event && m.evId === inst.event.id) setTimeout(() => checkRaidDone(inst), 0);
  const contributors = m.boss ? [...m.dmgBy.keys()].map((id) => [...inst.players.values()].find((p) => p.id === id)).filter(Boolean) : [killer];
  for (const p of contributors) {
    if (!p || !inst.players.has(p.ch.userId)) continue;
    let xp = m.ev === 'duel' ? 0 : G.monsterXp(def) * (m.ev === 'stampede' ? 2 : 1);
    const gold = Math.round((G.monsterGold(def) + (m.boss ? 100 : 0) + (def.gold ? Math.floor(rnd(def.gold[0], def.gold[1] + 1)) : 0) + (def.elite ? 150 : 0)) * (p.stats.goldMult || 1));
    if (def.faction === 'bandits') deed(p, 'kill_bandit');
    if (m.raid) deed(p, 'defend_kill');
    if (def.elite && m.evId) { eventParticipation(p, 'elite', m.evId); eventTokens(p, 'elite', m.evId, 2, `${def.name} slain!`); }
    p.ch.gold += gold;
    // party: members nearby share the kill (each gets 70%) and count it for party quests
    if (!m.boss && p.party) for (const o of p.party.members) if (o !== p && o.inst === inst && dist(o, p) < 14 && o.hp > 0) { gainXp(o, Math.round(xp * 0.7)); progress(o, 'partykill'); progress(o, 'kill:' + m.kind); }
    if (p.party) progress(p, 'partykill');
    if (xp) gainXp(p, xp + (p.party ? Math.round(xp * 0.1) : 0));
    const loot = {};
    for (const [item, [a, b, chance]] of Object.entries(def.drops)) {
      if (Math.random() < Math.min(1, chance * (1 + p.stats.luck / 100))) { const n = Math.floor(rnd(a, b + 1)); const got = L.addItem(p.ch.bag, item, n); if (got) loot[item] = got; }
    }
    send(p, { t: 'loot', items: loot, gold, at: { x: r2(m.x), y: r2(m.y) } });
    if (m.boss) { progress(p, 'boss'); sys(p, 'Raid Boss Defeated!', `${def.name} has fallen.\nYour contribution earned +${G.monsterXp(def)} XP, +${gold} gold and rare materials.`, { kind: 'boss' }); }
    else progress(p, 'kill:' + m.kind);
    if (m.ev === 'stampede' || m.ev === 'duel') eventParticipation(p, m.ev, m.evId);
    // Slime origin: absorb the defeated monster for a small permanent buff (cap +25 total)
    if (p.ch.origin === 'slime' && !m.boss && m.ev !== 'duel') {
      const ab = p.ch.absorb || (p.ch.absorb = {});
      const tot = Object.values(ab).reduce((s, v) => s + v, 0);
      if (tot < 25 && Math.random() < 0.35) {
        const st = ['hp', 'atk', 'def', 'luck'][Math.floor(Math.random() * 4)];
        ab[st] = (ab[st] || 0) + 1; recalc(p);
        send(p, { t: 'toast', text: `Absorbed ${def.name}: +1 ${st.toUpperCase()} (${tot + 1}/25)` });
      }
    }
    if (m.ev === 'duel' && m.owner === p.id) { personalReward(p, 'duel', m.evId); p.personal = null; }
    dirty(p); send(p, meMsg(p));
  }
  if (m.boss) { inst.boss = null; inst.bossDeadUntil = Date.now() + G.BOSS_RESPAWN_MS; bcast(inst, { t: 'chat', sys: true, text: `⚔️ ${def.name} was defeated! It will return in ${G.BOSS_RESPAWN_MS / 60000} minutes.` }); }
  else if (!m.ev) setTimeout(() => { if (instances.get(inst.id) === inst) { const n = inst.spawnMonster(m.kind, m.area); bcast(inst, { t: 'add', ents: [monEnt(n)] }); } }, 8000 + Math.random() * 6000);
}
function useSkill(p, slot, targetId) {
  if (p.hp <= 0) return;
  const now = Date.now();
  let key, def, tier = 1, uniq = null;
  if (slot === 0) { key = 'basic'; def = GEAR.basicFor(p.ch, G.BASIC, L.has(p.ch, 'crossbow')); }
  else if (slot >= 1 && slot <= 3) { key = p.ch.skills[slot - 1]; def = G.SKILLS[key]; tier = L.skillTier(p.ch.skillUses[key], p.ch.origin); }
  else if (slot === 4) { uniq = L.uniqueUnlocked(p.ch); if (!uniq) return send(p, { t: 'toast', text: 'A hidden condition has not been met yet…' }); key = 'unique'; def = { ...uniq, range: uniq.radius, cd: G.UNIQUE_CD }; }
  else return;
  const cd = Math.round(def.cd * (G.TIER_CD[tier - 1] || 1));
  if ((p.cd[key] || 0) > now) return send(p, { t: 'cd', slot, until: p.cd[key] });
  const power = def.power * (G.TIER_POWER[tier - 1] || 1);
  const inst = p.inst;
  let kind = def.kind, used = false, fx = { t: 'fx', fx: 'skill', id: p.id, skill: key === 'basic' ? 'basic' : key, kind, tier, x: r2(p.x), y: r2(p.y), w: key === 'basic' ? def.w || null : undefined };
  if (kind === 'copy') {
    // Copy: repeat the last major skill another player used within 8 tiles in the last 10 s; else mimic the target's attack.
    const src = inst.lastCast && inst.lastCast.at > now - 10000 && inst.lastCast.by !== p.id && Math.hypot(inst.lastCast.x - p.x, inst.lastCast.y - p.y) < 8 ? inst.lastCast.skill : null;
    if (src && G.SKILLS[src] && G.SKILLS[src].kind !== 'copy') { def = { ...G.SKILLS[src], power: G.SKILLS[src].power * 0.85 * (G.TIER_POWER[tier - 1] || 1) }; kind = def.kind; fx.copied = src; fx.kind = kind; }
    else { def = { ...def, kind: 'bolt' }; kind = 'bolt'; fx.copied = 'mimic'; }
  }
  const pw = kind === def.kind ? (def.power * (fx.copied ? 1 : (G.TIER_POWER[tier - 1] || 1))) : power;
  if (jailed(p)) return send(p, { t: 'toast', text: 'You are in jail.' });
  // player vs player: only when you explicitly target a player (tap → Attack)
  const pv = typeof targetId === 'string' && targetId[0] === 'p' ? [...inst.players.values()].find((o) => o.id === targetId) : null;
  if (pv && ['melee', 'bolt', 'aoe', 'chain', 'dash', 'nova'].includes(kind)) {
    const reach = (def.range || def.radius || 1.5) + 0.4;
    if (dist(pv, p) > reach) return send(p, { t: 'toast', text: 'Out of range.' });
    if (!pvpAllowed(p, pv)) return;
    fx.tx = r2(pv.x); fx.ty = r2(pv.y); fx.target = pv.id;
    hitPlayer(p, pv, pw * (kind === 'nova' ? 0.5 : 1));
    used = true;
  } else switch (kind) {
    case 'melee': {
      const t = nearestEnemy(inst, p, def.range, targetId);
      if (t) { fx.tx = r2(t.x); fx.ty = r2(t.y); const near = enemiesNear(inst, p, t.x, t.y, key === 'basic' ? 0.1 : 1.2); for (const m of (near.length ? near : [t])) hit(p, m, pw); }
      used = true; break;
    }
    case 'bolt': { const t = nearestEnemy(inst, p, def.range, targetId); if (!t) return send(p, { t: 'toast', text: 'No target in range.' }); fx.tx = r2(t.x); fx.ty = r2(t.y); fx.target = t.id; hit(p, t, pw); used = true; break; }
    case 'aoe': { const t = nearestEnemy(inst, p, def.range, targetId); if (!t) return send(p, { t: 'toast', text: 'No target in range.' }); fx.tx = r2(t.x); fx.ty = r2(t.y); fx.r = def.radius; for (const m of enemiesNear(inst, p, t.x, t.y, def.radius)) hit(p, m, pw); used = true; break; }
    case 'chain': {
      let t = nearestEnemy(inst, p, def.range, targetId); if (!t) return send(p, { t: 'toast', text: 'No target in range.' });
      const chain = [], hitSet = new Set(); let from = p;
      for (let i = 0; i < (def.hits || 3) + (tier - 1) && t; i++) { chain.push([r2(t.x), r2(t.y)]); hitSet.add(t.id); hit(p, t, pw * (1 - i * 0.15)); from = t; t = [...inst.monsters.values()].filter((m) => m.hp > 0 && !hitSet.has(m.id) && visibleTo(m, p) && dist(m, from) < 4).sort((a, b) => dist(a, from) - dist(b, from))[0]; }
      fx.chain = chain; used = true; break;
    }
    case 'dash': {
      const t = nearestEnemy(inst, p, def.range, targetId); if (!t) return send(p, { t: 'toast', text: 'No target in range.' });
      // blink to just behind the target, only onto a free tile
      const ang = Math.atan2(t.y - p.y, t.x - p.x), bx = t.x + Math.cos(ang) * 0.8, by = t.y + Math.sin(ang) * 0.8;
      if (!L.blocked(inst.map, bx, by)) { fx.fromX = r2(p.x); fx.fromY = r2(p.y); p.x = bx; p.y = by; }
      fx.tx = r2(t.x); fx.ty = r2(t.y); hit(p, t, pw, { crit: true }); used = true; break;
    }
    case 'heal': {
      const amt = Math.round(p.stats.hp * def.power * (G.TIER_POWER[tier - 1] || 1));
      const who = [p, ...(p.party ? p.party.members.filter((o) => o !== p && o.inst === inst && dist(o, p) <= def.range && o.hp > 0) : [])];
      for (const o of who) { o.hp = Math.min(o.stats.hp, o.hp + amt); bcast(inst, { t: 'heal', id: o.id, n: amt, hp: o.hp }); }
      fx.r = def.range; used = true; break;
    }
    case 'guard': { p.guardUntil = now + def.dur; for (const m of enemiesNear(inst, p, p.x, p.y, def.range)) if (!m.owner || m.owner === p.id) m.target = p.id; fx.dur = def.dur; used = true; break; }
    case 'pet': { p.pet = { kind: key, until: now + def.dur, power: pw, range: def.range, nextAt: now + 600 }; fx.dur = def.dur; used = true; break; }
    case 'pull': {
      const list = enemiesNear(inst, p, p.x, p.y, def.range).filter((m) => !m.boss);
      for (const m of list) { const a = Math.atan2(p.y - m.y, p.x - m.x); const nx = p.x - Math.cos(a) * 1.1, ny = p.y - Math.sin(a) * 1.1; if (!L.blocked(inst.map, nx, ny)) { m.x = nx; m.y = ny; } m.slowUntil = now + 3000; hit(p, m, pw); }
      if (inst.boss && dist(inst.boss, p) <= def.range) { inst.boss.slowUntil = now + 2000; hit(p, inst.boss, pw); }
      fx.r = def.range; used = true; break;
    }
    case 'nova': {
      for (const m of enemiesNear(inst, p, p.x, p.y, def.radius)) hit(p, m, pw);
      if (def.heal) { const who = [p, ...(p.party ? p.party.members.filter((o) => o !== p && o.inst === inst && dist(o, p) <= def.radius) : [])]; for (const o of who) { o.hp = Math.min(o.stats.hp, o.hp + Math.round(o.stats.hp * def.heal)); bcast(inst, { t: 'heal', id: o.id, n: 0, hp: o.hp }); } }
      fx.r = def.radius; fx.unique = uniq.id; fx.color = uniq.color; used = true; break;
    }
  }
  if (!used) return;
  p.cd[key] = now + cd;
  send(p, { t: 'cd', slot, until: p.cd[key], ms: cd });
  bcast(inst, fx);
  if (slot >= 1 && slot <= 3) {
    inst.lastCast = { by: p.id, skill: key, at: now, x: p.x, y: p.y };
    const before = L.skillTier(p.ch.skillUses[key], p.ch.origin);
    p.ch.skillUses[key] = (p.ch.skillUses[key] || 0) + 1;
    const after = L.skillTier(p.ch.skillUses[key], p.ch.origin);
    progress(p, 'skill');
    if (after > before) {
      const S = G.SKILLS[key];
      bcast(inst, { t: 'fx', fx: 'evolve', id: p.id, rank: 'skill' });
      sys(p, 'Skill Evolution', `${S.tiers[before - 1]} has evolved into“${S.tiers[after - 1]}”!\nPower ×${G.TIER_POWER[after - 1]} · Cooldown −${Math.round((1 - G.TIER_CD[after - 1]) * 100)}%`, { kind: 'skill' });
      const u = L.uniqueUnlocked(p.ch);
      if (u && after === 2) sys(p, '⚠ Hidden Condition Met', `Your three skills resonate...\nUnique Skill unlocked:“${u.name}”`, { kind: 'unique' });
      saveNow(p);
    }
    send(p, meMsg(p));
  }
}

// ---------- events ----------
function startWorldEvent(inst, key) {
  const E = G.WORLD_EVENTS[key]; const now = Date.now();
  const ev = { key, id: nid('ev'), until: now + E.ms, participants: new Set() };
  inst.event = ev; inst.lastFired[key] = now;
  if (['banditraid', 'monsterraid', 'roadbandits', 'elite'].includes(key)) startRaid(inst, ev);
  if (key === 'festival') festivalUntil = Math.max(festivalUntil, ev.until);
  if (key === 'caravan') { const o = { id: nid('o'), type: 'caravan', x: 19.5, y: 13.5, ev: ev.id }; inst.objs.set(o.id, o); }
  if (key === 'stampede') {
    for (let i = 0; i < 10; i++) { const kind = ['rat', 'beetle', 'rat', 'bat'][i % 4]; const a = { x: 30 + rnd(-8, 8), y: 24 + rnd(-6, 6), r: 3 }; const m = inst.spawnMonster(kind, a, { ev: 'stampede', evId: ev.id }); m.lvl += 1; }
  }
  if (key === 'meteor') {
    for (let i = 0; i < 5; i++) { const s = freeSpotNear(inst.zone, 20 + i * 8, 24 + rnd(-12, 12), 5); const o = { id: nid('o'), type: 'meteor', x: s.x, y: s.y, ev: ev.id, left: 3 }; inst.objs.set(o.id, o); }
  }
  bcast(inst, { t: 'event', key, name: E.name, icon: E.icon, text: E.text, until: ev.until, zoneWide: true });
  bcast(inst, { t: 'add', ents: [...inst.monsters.values()].filter((m) => m.evId === ev.id).map(monEnt) });
  bcast(inst, { t: 'objs', objs: [...inst.objs.values()] });
  if (key === 'festival') for (const i2 of instances.values()) if (i2 !== inst) bcast(i2, { t: 'event', key, name: E.name, icon: E.icon, text: 'A festival in Lumina Town! +50% XP everywhere.', until: ev.until, zoneWide: true });
}
function endWorldEvent(inst) {
  const ev = inst.event; if (!ev) return;
  if (G.WORLD_EVENTS[ev.key].defend) { if (!ev.over) ev.over = [...inst.monsters.values()].some((m) => m.raid && m.evId === ev.id && m.hp > 0) ? 'lost' : 'won'; raidOutcome(inst, ev); }
  if (inst.structures) setTimeout(() => { if (inst.event && inst.event !== ev) return; for (const x of inst.structures.values()) x.hp = x.maxhp; bcast(inst, { t: 'structs', structs: [...inst.structures.values()].map((x) => ({ id: x.id, hp: x.hp, maxhp: x.maxhp })) }); }, ev.over === 'lost' ? G.TOWN_DAMAGE_MS : 3000);
  for (const m of [...inst.monsters.values()]) if (m.evId === ev.id) { inst.monsters.delete(m.id); bcast(inst, { t: 'die', id: m.id, quiet: true }); }
  for (const o of [...inst.objs.values()]) if (o.ev === ev.id) inst.objs.delete(o.id);
  bcast(inst, { t: 'objs', objs: [...inst.objs.values()] });
  bcast(inst, { t: 'event-end', key: ev.key, outcome: ev.over || null });
  inst.event = null;
  inst.nextEventAt = Date.now() + rnd(...G.WORLD_EVENT_EVERY);
}
function eventParticipation(p, key, evId) {
  const k = key + ':' + evId;
  p.eventsDone = p.eventsDone || new Set();
  if (p.eventsDone.has(k)) return;
  p.eventsDone.add(k);
  progress(p, 'event');
  if (key !== 'duel') { p.ch.gold += 20; gainXp(p, 60); send(p, { t: 'toast', text: `Event participation: +60 XP, +20 gold` }); }
}
function startPersonal(p) {
  const inst = p.inst; const now = Date.now();
  const options = inst.zone === 'forest' ? ['lost', 'duel', 'chest'] : ['chest', 'lost'];
  const key = options[Math.floor(Math.random() * options.length)];
  const E = G.PERSONAL_EVENTS[key];
  const id = nid('pe');
  p.personal = { key, id, until: now + E.ms };
  if (key === 'duel') {
    const s = freeSpotNear(inst.zone, p.x, p.y, 3);
    const m = inst.spawnMonster('duelist', { x: s.x, y: s.y, r: 2 }, { at: s, owner: p.id, ev: 'duel', evId: id });
    m.lvl = p.ch.level; m.maxhp = m.hp = Math.round(120 + p.ch.level * 28); m.atk = Math.round(6 + p.ch.level * 2.2); m.target = p.id;
    m.def = { ...m.def, def: 1 + p.ch.level * 0.4 };
    p.personal.mon = m.id;
    send(p, { t: 'add', ents: [monEnt(m)] });
  } else {
    const s = freeSpotNear(inst.zone, p.x + rnd(-7, 7), p.y + rnd(-7, 7), 3);
    const o = { id, type: key, x: s.x, y: s.y, owner: p.id };
    inst.objs.set(o.id, o);
    send(p, { t: 'objs', objs: [...inst.objs.values()].filter((x) => !x.owner || x.owner === p.id) });
  }
  send(p, { t: 'event', key, name: E.name, icon: E.icon, text: E.text, until: p.personal.until, personal: true });
}
function endPersonal(p, quiet) {
  const pe = p.personal; if (!pe) return;
  p.personal = null;
  const inst = p.inst;
  if (pe.mon && inst.monsters.has(pe.mon)) { inst.monsters.delete(pe.mon); send(p, { t: 'die', id: pe.mon, quiet: true }); }
  if (inst.objs.has(pe.id)) { inst.objs.delete(pe.id); send(p, { t: 'objs', objs: [...inst.objs.values()].filter((x) => !x.owner || x.owner === p.id) }); }
  if (!quiet) send(p, { t: 'event-end', key: pe.key, personal: true, text: 'The moment has passed…' });
}
function personalReward(p, key, evId) {
  const R = G.PERSONAL_EVENTS[key].reward;
  if (key === 'lost') deed(p, 'help_traveler');
  p.ch.gold += R.gold || 0;
  for (const [it, n] of Object.entries(R.items || {})) L.addItem(p.ch.bag, it, n);
  gainXp(p, R.xp || 0);
  progress(p, 'event');
  const finish = (tok) => { sys(p, G.PERSONAL_EVENTS[key].name + ' — Cleared!', `+${R.xp} XP · +${R.gold} gold` + (R.items ? ' · ' + Object.entries(R.items).map(([k, n]) => `${n} ${G.ITEMS[k].name}`).join(', ') : '') + (tok ? ` · +${tok} reward token` : ''), { kind: 'event' }); send(p, meMsg(p)); };
  if (R.tokens) store.grantTokens(p.ch.userId, `event:${key}:${evId}`, R.tokens).then((r) => { p.tokensToday = r.today ?? p.tokensToday; finish(r.granted); }).catch(() => finish(0));
  else finish(0);
  dirty(p);
}
function touchObj(p, id) {
  const inst = p.inst, o = inst.objs.get(id);
  if (!o || (o.owner && o.owner !== p.id) || Math.hypot(o.x - p.x, o.y - p.y) > 1.8) return;
  if (o.type === 'lost' || o.type === 'chest') {
    inst.objs.delete(o.id);
    send(p, { t: 'objs', objs: [...inst.objs.values()].filter((x) => !x.owner || x.owner === p.id) });
    personalReward(p, o.type, o.id); p.personal = null;
    send(p, { t: 'fx', fx: o.type === 'chest' ? 'chest' : 'rescue', x: r2(o.x), y: r2(o.y) });
  } else if (o.type === 'meteor') {
    if ((p.gatherAt || 0) > Date.now()) return;
    p.gatherAt = Date.now() + 700;
    const got = L.addItem(p.ch.bag, 'crystal', 1) + 0; L.addItem(p.ch.bag, 'iron', 1);
    o.left -= 1; if (o.left <= 0) inst.objs.delete(o.id);
    bcast(inst, { t: 'objs', objs: [...inst.objs.values()].filter((x) => !x.owner) });
    send(p, { t: 'loot', items: { crystal: got, iron: 1 }, gold: 0, at: { x: r2(o.x), y: r2(o.y) } });
    progress(p, 'gather'); eventParticipation(p, 'meteor', o.ev); send(p, meMsg(p));
  } else if (o.type === 'caravan') {
    send(p, { t: 'panel', panel: 'shop', caravan: true, items: Object.entries(G.CARAVAN_SHOP).map(([k, v]) => ({ id: k, price: npcPrice(p, v) })), sell: sellList(p) });
  }
}

// ---------- gather / shop / craft / home ----------
function sellList(p) { return Object.entries(p.ch.bag).filter(([k]) => !G.ITEMS[k].key && G.ITEMS[k].sell).map(([k, n]) => ({ id: k, n, price: npcSell(p, k) })); }
// NPC prices follow your standing with the merchants and go up while the town is damaged
const npcPrice = (p, base) => Math.max(1, Math.round(L.buyPrice(p.ch, base) * W.priceMult(st(p), townDamagedUntil > Date.now())));
const npcSell = (p, item) => Math.max(1, Math.round(L.sellPrice(p.ch, item) * W.sellMult(st(p))));
function nearNpc(p, role) { const n = p.inst.map.npcs.find((x) => x.role === role); return n && Math.hypot(n.x + 0.5 - p.x, n.y + 0.5 - p.y) <= 2.6; }
function nearHome(p) {
  if (nearOwnBuilding(p, 'cabin')) return true;
  if (!p.homePlot || p.inst.zone !== 'town') return false; const pl = MAPS.town.plots.find((x) => x.id === p.homePlot); return pl && Math.hypot(pl.door[0] + 0.5 - p.x, pl.door[1] + 0.5 - p.y) <= 2.6;
}
function myLand(p) { for (const [id, l] of landCache) if (l.ownerId === p.ch.userId) return { id, building: l.building, taxStatus: l.taxStatus, taxUntil: l.taxUntil, overdueDays: l.overdueDays, harvestAt: l.harvestAt }; return null; }
function nearOwnBuilding(p, kind) {
  if (!p.inst || p.inst.zone !== 'forest') return false;
  const l = myLand(p); if (!l || (kind && l.building !== kind) || !l.building) return false;
  const pc = MAPS.forest.parcels.find((x) => x.id === l.id);
  return Math.hypot(pc.door[0] + 0.5 - p.x, pc.door[1] + 0.5 - p.y) <= 3.2 || (p.x >= pc.x && p.x < pc.x + pc.w && p.y >= pc.y && p.y < pc.y + pc.h);
}
function gather(p, nodeId) {
  const node = p.inst.map.nodes.find((n) => n.id === nodeId); const now = Date.now();
  if (!node || p.hp <= 0) return;
  if (Math.hypot(node.x + 0.5 - p.x, node.y + 0.5 - p.y) > 1.9) return send(p, { t: 'toast', text: 'Move closer to gather.' });
  if ((p.inst.nodeCd.get(node.id) || 0) > now) return send(p, { t: 'toast', text: 'Already gathered. It regrows soon.' });
  if ((p.gatherAt || 0) > now) return;
  p.gatherAt = now + 800;
  let n = 1 + (Math.random() < 0.35 ? 1 : 0) + (p.ch.origin === 'farmer' && Math.random() < 0.5 ? 1 : 0);
  n = L.addItem(p.ch.bag, node.item, n);
  if (!n) return send(p, { t: 'toast', text: 'Your bag is full.' });
  p.inst.nodeCd.set(node.id, now + 25000);
  bcast(p.inst, { t: 'node', id: node.id, until: now + 25000 });
  send(p, { t: 'loot', items: { [node.item]: n }, gold: 0, at: { x: node.x + 0.5, y: node.y + 0.5 } });
  progress(p, 'gather', n); send(p, meMsg(p));
}
function buy(p, item, n, caravan) {
  n = Math.floor(n); if (!(n >= 1 && n <= 99)) return;
  const table = caravan ? G.CARAVAN_SHOP : G.SHOP;
  if (caravan) { const ok = [...p.inst.objs.values()].some((o) => o.type === 'caravan' && Math.hypot(o.x - p.x, o.y - p.y) <= 2.6); if (!ok) return send(p, { t: 'toast', text: 'The caravan is not here.' }); }
  else if (!nearNpc(p, 'shop')) return send(p, { t: 'toast', text: 'Visit Merchant Bram to buy.' });
  if (!table[item] || p.busy) return;
  if (W.refuses(st(p), 'shop')) return send(p, { t: 'toast', text: '“I don\'t sell to criminals.”' });
  const cost = npcPrice(p, table[item]) * n;
  if (p.ch.gold < cost) return send(p, { t: 'toast', text: `Not enough gold (${cost}).` });
  const bag = { ...p.ch.bag };
  if (L.addItem(bag, item, n) !== n) return send(p, { t: 'toast', text: 'Your bag is full.' });
  p.ch.gold -= cost; p.ch.bag = bag;
  if (caravan && p.inst.event) eventParticipation(p, 'caravan', p.inst.event.id);
  send(p, { t: 'toast', text: `Bought ${n} ${G.ITEMS[item].name} for ${cost} gold.` }); dirty(p); send(p, meMsg(p));
}
function sell(p, item, n) {
  n = Math.floor(n); if (!(n >= 1 && n <= 999) || !G.ITEMS[item] || G.ITEMS[item].key) return;
  const atCaravan = [...p.inst.objs.values()].some((o) => o.type === 'caravan' && Math.hypot(o.x - p.x, o.y - p.y) <= 2.6);
  if (!nearNpc(p, 'shop') && !atCaravan) return send(p, { t: 'toast', text: 'Visit a merchant to sell.' });
  if (p.busy) return;
  if (W.refuses(st(p), 'shop')) return send(p, { t: 'toast', text: '“Take your stolen goods elsewhere.”' });
  if (!L.takeItem(p.ch.bag, item, n)) return send(p, { t: 'toast', text: 'You don\'t have that many.' });
  const gold = npcSell(p, item) * n; p.ch.gold += gold;
  send(p, { t: 'toast', text: `Sold ${n} ${G.ITEMS[item].name} for ${gold} gold.` }); dirty(p); send(p, meMsg(p));
}
function doCraft(p, bp) {
  if (p.busy) return;
  const own = nearOwnBuilding(p, 'workshop');
  if (!nearNpc(p, 'craft') && !nearHome(p) && !own) return send(p, { t: 'toast', text: 'You need a crafting bench: the Workshop in town, your home, or your own land\'s cabin/workshop.' });
  if (nearNpc(p, 'craft') && !nearHome(p) && !own && W.refuses(st(p), 'craft')) return send(p, { t: 'toast', text: 'The workshop master won\'t let you near the bench.' });
  try {
    const r = L.craft(p.ch, bp);
    if (own && Math.random() < 0.3) { const k = Object.keys(r.cost)[Math.floor(Math.random() * Object.keys(r.cost).length)]; if (L.addItem(p.ch.bag, k, 1)) send(p, { t: 'toast', text: `Your workshop saved 1 ${G.ITEMS[k].name}.` }); }
    recalc(p);
    progress(p, 'craft');
    bcast(p.inst, { t: 'fx', fx: 'craft', id: p.id, item: r.item });
    sys(p, 'Crafted!', `${G.ITEMS[r.item].icon} ${G.ITEMS[r.item].name}${r.qty > 1 ? ' ×' + r.qty : ''}\n${G.BLUEPRINTS[bp].effect}`, { kind: 'craft' });
    if (r.item === 'bicycle') bcast(p.inst, { t: 'upd', id: p.id, bike: true });
    saveNow(p); send(p, meMsg(p));
  } catch (e) { send(p, { t: 'toast', text: e.message }); }
}
function useItem(p, item) {
  const it = G.ITEMS[item]; if (!it || !it.use || p.hp <= 0) return;
  if ((p.useAt || 0) > Date.now()) return; p.useAt = Date.now() + 600;
  if (!L.takeItem(p.ch.bag, item, 1)) return;
  if (it.use.heal) { const n = Math.round(p.stats.hp * it.use.heal); p.hp = Math.min(p.stats.hp, p.hp + n); bcast(p.inst, { t: 'heal', id: p.id, n, hp: p.hp }); }
  if (it.use.buff === 'xp') { p.ch.buffs = p.ch.buffs || {}; p.ch.buffs.xpUntil = Date.now() + it.use.ms; send(p, { t: 'toast', text: 'Fresh and clean! +10% XP for 10 minutes.' }); }
  dirty(p); send(p, meMsg(p));
}
function homeMove(p, op, item, n) {
  n = Math.floor(n); if (!(n >= 1) || !G.ITEMS[item]) return;
  if (!nearHome(p)) return send(p, { t: 'toast', text: 'Stand at your home\'s door to use storage.' });
  const [from, to, slots] = op === 'deposit' ? [p.ch.bag, p.ch.home, G.HOME_SLOTS] : [p.ch.home, p.ch.bag, G.BAG_SLOTS];
  if ((from[item] || 0) < n) return;
  if (!L.canAdd(to, item, slots)) return send(p, { t: 'toast', text: 'No room.' });
  L.takeItem(from, item, n); L.addItem(to, item, n, slots); recalc(p);
  dirty(p); send(p, meMsg(p));
}

// ---------- property ----------
async function refreshHome(p) { try { p.homePlot = await store.homeOf(p.ch.userId); } catch { p.homePlot = null; } }
async function plotsMsg(me) { return { t: 'plots', plots: await store.plots(me), plotDefs: MAPS.town.plots }; }
async function broadcastPlots() { for (const inst of instances.values()) if (inst.zone === 'town') for (const p of inst.players.values()) send(p, await plotsMsg(p.ch.userId)); }
async function plotOp(p, msg) {
  const uid = p.ch.userId;
  try {
    if (msg.op === 'list') return send(p, await plotsMsg(uid));
    if (p.inst.zone !== 'town' || !nearNpc(p, 'property') && !MAPS.town.plots.some((pl) => Math.hypot(pl.sign[0] + 0.5 - p.x, pl.sign[1] + 0.5 - p.y) < 3)) return send(p, { t: 'toast', text: 'Talk to Property Clerk Odo or stand by the plot\'s sign.' });
    if (msg.op === 'buy') {
      const r = await store.buyPlot(uid, String(msg.id), { gold: p.ch.gold });
      p.ch.gold -= r.cost; await saveNow(p);
      sys(p, 'Property Acquired!', `You now own ${MAPS.town.plots.find((x) => x.id === msg.id)?.name}.\nYour home has storage, a crafting bench and is your respawn point.\nYou can rent it out to other players for gold.`, { kind: 'property' });
    } else if (msg.op === 'set-rent') {
      await store.setRent(uid, String(msg.id), { price: msg.price, maxDays: msg.maxDays });
      send(p, { t: 'toast', text: msg.price == null ? 'Your property is no longer for rent.' : `Listed for ${Math.floor(msg.price)} gold per in-game day.` });
    } else if (msg.op === 'rent') {
      const r = await store.rentPlot(uid, String(msg.id), msg.days, { gold: p.ch.gold });
      p.ch.gold -= r.cost; await saveNow(p);
      const owner = online.get(r.ownerId);
      if (owner) { owner.ch.gold += r.cost; dirty(owner); send(owner, { t: 'toast', text: `${p.ch.name} rented your property: +${r.cost} gold.` }); send(owner, meMsg(owner)); await refreshHome(owner); }
      else await store.creditGold(r.ownerId, r.cost);
      sys(p, 'Lease Signed', `You rent this home until ${new Date(r.until).toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' })} ET.\nStorage, crafting bench and respawn point are yours for the term.`, { kind: 'property' });
    } else if (msg.op === 'evict') {
      await store.setEvict(uid, String(msg.id), msg.on !== false);
      send(p, { t: 'toast', text: msg.on === false ? 'The lease can renew again.' : 'The renter will move out at the end of the term.' });
    } else return;
    await refreshHome(p); send(p, meMsg(p)); await broadcastPlots();
  } catch (e) { send(p, { t: 'toast', text: e.message }); }
}

// =====================================================================================================================
// Update 2: reputation, crime & law, stealing, PvP, trading, player shops, land, bank, raids
// =====================================================================================================================
function deed(p, key, mult = 1) {
  const before = W.titleFor(st(p).karma).id;
  const d = W.applyDeed(st(p), key, mult);
  dirty(p);
  if (Object.keys(d).length) send(p, { t: 'rep', d, key });
  if (W.titleFor(st(p).karma).id !== before) { const t = W.titleFor(st(p).karma); sys(p, 'Title Changed', `People now call you:\n“${t.name}”`, { kind: st(p).karma >= 0 ? 'level' : 'crime' }); lawUpd(p); }
  return d;
}
// Everyone who could see a crime at `at`: townsfolk/travelers, guards and other players with line of sight.
function observersOf(inst, criminal, excludeId) {
  const out = [];
  for (const m of inst.monsters.values()) if (m.hp > 0 && (m.def.civ || m.def.guard) && m.id !== excludeId) out.push({ id: m.id, kind: m.def.guard ? 'guard' : 'npc', x: m.x, y: m.y, m });
  for (const o of inst.players.values()) if (o !== criminal && o.id !== excludeId && o.hp > 0 && !jailed(o)) out.push({ id: o.id, kind: 'player', x: o.x, y: o.y, p: o });
  return out;
}
function commitCrime(p, key, at, opts = {}) {
  const C = G.CRIMES[key]; const inst = p.inst; if (!inst) return { seen: false };
  const obs = observersOf(inst, p, opts.exclude);
  const seen = W.witnesses(inst.map, at, obs);
  if (opts.noticedBy && !seen.some((o) => o.id === opts.noticedBy.id)) seen.push(opts.noticedBy); // a victim who caught you in the act
  if (!seen.length) { deed(p, 'unseen'); send(p, { t: 'crime', seen: false, crime: C.name, text: `${C.name}… nobody saw it. (karma −3)` }); send(p, meMsg(p)); return { seen: false }; }
  const s = st(p); const before = W.wantedLevel(s.bounty);
  s.bounty = Math.min(G.LAW.maxBounty, s.bounty + C.bounty); p.seenByGuardsAt = Date.now();
  deed(p, C.deed);
  const names = seen.slice(0, 3).map((o) => o.p ? o.p.ch.name : o.m ? o.m.def.name : 'someone');
  send(p, { t: 'crime', seen: true, crime: C.name, bounty: s.bounty, wanted: W.wantedLevel(s.bounty), text: `👁 ${C.name} witnessed by ${names.join(', ')}${seen.length > 3 ? '…' : ''}! Bounty ${s.bounty} gold.` });
  bcast(inst, { t: 'fx', fx: 'witness', ids: seen.map((o) => o.id), x: r2(at.x), y: r2(at.y), crime: C.name });
  for (const o of seen) if (o.p) send(o.p, { t: 'toast', text: `You saw ${p.ch.name} commit ${C.name.toLowerCase()}! A bounty is on their head.` });
  for (const o of seen) if (o.m && o.m.def.civ) { o.m.fleeFrom = p.id; o.m.fleeUntil = Date.now() + 5000; }
  if (W.wantedLevel(s.bounty) > before) sys(p, 'WANTED', `${'★'.repeat(W.wantedLevel(s.bounty))}\nThe guards are after you. Bounty: ${s.bounty} gold.\nGet caught and you pay it from your carried gold, or sit in jail.`, { kind: 'crime' });
  lawUpd(p); dirty(p); send(p, meMsg(p));
  if (W.wantedLevel(s.bounty) >= 3) hooks.notify(p.ch.userId, `Your Isekai character ${p.ch.name} is wanted (${s.bounty} gold bounty).`);
  return { seen: true, witnesses: seen.length };
}
// Arrest: fine from carried gold; whatever can't be paid becomes jail time. Bounty clears.
function arrest(p, by) {
  const s = st(p); const r = W.arrest(p.ch.gold, s.bounty);
  p.ch.gold -= r.paid; s.bounty = 0; deed(p, 'jailed');
  p.hp = p.stats.hp; p.respawnAt = 0; p.pet = null;
  if (p.trade) cancelTrade(p.trade, `${p.ch.name} was arrested.`);
  for (const inst of instances.values()) for (const m of inst.monsters.values()) if (m.target === p.id) m.target = null;
  if (r.unpaid > 0) {
    s.jailUntil = Date.now() + r.jailMs;
    const [cx, cy] = MAPS.town.jail.cell;
    enterZone(p, 'town', cx, cy);
    sys(p, 'ARRESTED', `${by === 'guards' ? 'The guards caught you.' : `Bounty hunter ${by} brought you in.`}\nFine paid: ${r.paid} gold. Unpaid: ${r.unpaid}.\nJail: ${Math.ceil(r.jailMs / 1000)} seconds.`, { kind: 'crime' });
  } else {
    const [rx, ry] = MAPS.town.jail.release;
    enterZone(p, 'town', rx, ry);
    sys(p, 'ARRESTED', `${by === 'guards' ? 'The guards caught you.' : `Bounty hunter ${by} brought you in.`}\nYou paid your ${r.paid} gold fine from your purse. You're free to go.`, { kind: 'crime' });
  }
  lawUpd(p); saveNow(p); send(p, meMsg(p));
  return r;
}
function payFine(p) {
  const s = st(p); if (!s.bounty) return send(p, { t: 'toast', text: 'You have no bounty.' });
  if (!nearNpc(p, 'bounty')) return send(p, { t: 'toast', text: 'Pay your fine to Guard Captain Rhea.' });
  if (p.ch.gold < s.bounty) return send(p, { t: 'toast', text: `You need ${s.bounty} gold to pay your fine.` });
  p.ch.gold -= s.bounty; send(p, { t: 'toast', text: `Paid a ${s.bounty} gold fine. Your record is clean.` }); s.bounty = 0;
  lawUpd(p); saveNow(p); send(p, meMsg(p));
}

// ---------- PvP ----------
function pvpAllowed(a, b) {
  if (b === a || b.hp <= 0) return false;
  if (jailed(a) || jailed(b)) { send(a, { t: 'toast', text: 'Not in jail.' }); return false; }
  if (a.party && a.party === b.party) { send(a, { t: 'toast', text: 'That\'s your party member.' }); return false; }
  if (a.ch.level < G.LAW.newbieLevel || b.ch.level < G.LAW.newbieLevel) { send(a, { t: 'toast', text: `Players under level ${G.LAW.newbieLevel} are protected by the System.` }); return false; }
  return true;
}
function hitPlayer(a, b, power) {
  const crit = Math.random() < L.critChance(a.stats.luck);
  const dmg = L.damage(a.stats.atk * a.stats.skillPower, b.stats.def, power * 0.6, { crit });
  b.hitBy = b.hitBy || new Map(); b.hitBy.set(a.id, Date.now());
  if (b.trade) cancelTrade(b.trade, 'Combat broke out.');
  playerHurt(b, dmg / Math.max(0.01, b.stats.dmgTaken), { id: a.id, player: a });
}
// Returns true when the death was handled here (arrest).
function onPlayerKilled(killer, victim) {
  const now = Date.now(); const vs = st(victim);
  const selfDefense = (killer.hitBy?.get(victim.id) || 0) > now - G.LAW.selfDefenseMs;
  if (vs.bounty > 0) {
    // bounty hunt: the hunter is paid what the outlaw's fine covers, plus a small guard bonus (once per pair per day)
    const bounty = vs.bounty; const r = arrest(victim, killer.ch.name);
    const bonus = Math.min(G.LAW.huntBonusMax, Math.round(bounty * 0.1));
    E.logHunt(killer.ch.userId, victim.ch.userId, r.paid + bonus).then((fresh) => {
      if (!fresh) return send(killer, { t: 'toast', text: `${victim.ch.name} was jailed. (You already claimed a bounty on them today.)` });
      killer.ch.gold += r.paid + bonus; deed(killer, 'bounty_hunt'); dirty(killer);
      sys(killer, 'Bounty Claimed!', `You brought in ${victim.ch.name}.\nReward: ${r.paid + bonus} gold.`, { kind: 'quest' }); send(killer, meMsg(killer));
    }).catch(() => {});
    return true;
  }
  if (W.inPvpZone(victim.inst.zone, victim.x, victim.y) || selfDefense) {
    const loot = Math.floor(victim.ch.gold * G.LAW.pvpGoldLossPct);
    if (loot > 0) { victim.ch.gold -= loot; killer.ch.gold += loot; send(killer, { t: 'toast', text: `${victim.ch.name} dropped ${loot} gold.` }); }
    send(victim, { t: 'toast', text: selfDefense ? `${killer.ch.name} defended themself.` : `Killed in the Lawless Wilds${loot ? ` — lost ${loot} carried gold` : ''}.` });
    dirty(killer); dirty(victim); send(killer, meMsg(killer));
    return false;
  }
  commitCrime(killer, 'murder_player', { x: victim.x, y: victim.y }, { exclude: victim.id });
  return false;
}

// ---------- stealing ----------
const STASH_LOOT = { town: [['potion', 1], ['bandage', 2], ['herb', 2], ['iron', 1], ['gel', 2], ['mayo', 1]], bandit: [['crystal', 1], ['iron', 2], ['potion', 2]] };
function steal(p, targetId) {
  const now = Date.now(); const inst = p.inst;
  if (p.hp <= 0 || jailed(p) || p.busy) return;
  if ((p.stealAt || 0) > now) return send(p, { t: 'toast', text: 'Steady your hands…' });
  p.stealAt = now + 2500;
  const shadow = p.ch.skills.includes('shadow') ? L.skillTier(p.ch.skillUses.shadow, p.ch.origin) : 0;
  const chanceFor = (kind) => W.stealChance({ luck: p.stats.luck, shadowTier: shadow, origin: p.ch.origin }, kind);
  p.stolen = p.stolen || new Map();
  if (targetId.startsWith('stash:')) {
    const sid = targetId.slice(6); const sd = inst.map.stashes?.find((x) => x.id === sid);
    if (!sd || Math.hypot(sd.x + 0.5 - p.x, sd.y + 0.5 - p.y) > 1.9) return send(p, { t: 'toast', text: 'Get closer.' });
    if ((inst.stashCd.get(sid) || 0) > now) return send(p, { t: 'toast', text: 'It\'s empty for now.' });
    const ok = Math.random() < chanceFor('stash');
    inst.stashCd.set(sid, now + (ok ? 180000 : 20000));
    if (sd.bandit) {
      // robbing the bandits' own loot chest: no crime, but the bandits remember
      deed(p, 'rob_bandit');
      if (!ok) { for (const m of inst.monsters.values()) if (m.def.faction === 'bandits' && dist(m, p) < 9) m.target = p.id; send(p, { t: 'crime', seen: true, text: 'The bandits caught you at their chest!' }); return send(p, meMsg(p)); }
      const g = Math.floor(rnd(20, 61)); p.ch.gold += g; const [it, n] = STASH_LOOT.bandit[Math.floor(Math.random() * 3)]; const got = L.addItem(p.ch.bag, it, n);
      send(p, { t: 'loot', items: got ? { [it]: got } : {}, gold: g, at: { x: sd.x + 0.5, y: sd.y + 0.5 } }); dirty(p); return send(p, meMsg(p));
    }
    if (!ok) { commitCrime(p, 'theft', { x: p.x, y: p.y }); return send(p, { t: 'toast', text: 'The lid creaks loudly…' }); }
    const [it, n] = STASH_LOOT.town[Math.floor(Math.random() * STASH_LOOT.town.length)]; const got = L.addItem(p.ch.bag, it, n);
    send(p, { t: 'loot', items: got ? { [it]: got } : {}, gold: 0, at: { x: sd.x + 0.5, y: sd.y + 0.5 } });
    commitCrime(p, 'theft', { x: p.x, y: p.y });
    dirty(p); return send(p, meMsg(p));
  }
  const m = inst.monsters.get(targetId);
  if (m) {
    if (m.hp <= 0 || dist(m, p) > 1.7) return send(p, { t: 'toast', text: 'Get closer.' });
    const kind = m.def.civ ? m.kind : m.def.faction === 'bandits' ? m.kind : null;
    if (!kind) return send(p, { t: 'toast', text: 'There is nothing to take.' });
    if ((p.stolen.get(m.id) || 0) > now) return send(p, { t: 'toast', text: 'Their pockets are empty.' });
    if (m.def.faction === 'bandits' && m.target === p.id) return send(p, { t: 'toast', text: 'It sees you coming!' });
    p.stolen.set(m.id, now + 120000);
    const ok = Math.random() < chanceFor(kind);
    if (m.def.civ) {
      if (!ok) { m.fleeFrom = p.id; m.fleeUntil = now + 6000; bcast(inst, { t: 'chat', id: m.id, name: m.def.name, text: 'Thief! Guards! THIEF!', npc: true }); commitCrime(p, 'theft', { x: p.x, y: p.y }, { noticedBy: { id: m.id, kind: 'npc', m } }); return; }
      const g = Math.floor(rnd(m.def.gold[0] * 2, m.def.gold[1] * 3 + 1)); p.ch.gold += g;
      send(p, { t: 'loot', items: {}, gold: g, at: { x: r2(m.x), y: r2(m.y) } });
      commitCrime(p, 'theft', { x: p.x, y: p.y }, { exclude: m.id }); // the mark didn't notice, but others might have
      dirty(p); return send(p, meMsg(p));
    }
    // bandits: robbing robbers is no crime
    deed(p, 'rob_bandit');
    if (!ok) { m.target = p.id; send(p, { t: 'toast', text: 'The bandit catches your wrist!' }); return send(p, meMsg(p)); }
    const g = Math.floor(rnd(m.def.gold[0], m.def.gold[1] + 1)); p.ch.gold += g;
    send(p, { t: 'loot', items: {}, gold: g, at: { x: r2(m.x), y: r2(m.y) } }); dirty(p); return send(p, meMsg(p));
  }
  const v = [...inst.players.values()].find((o) => o.id === targetId);
  if (!v) return;
  if (dist(v, p) > 1.7) return send(p, { t: 'toast', text: 'Get closer.' });
  if (!pvpAllowed(p, v) || v.busy) return;
  const key = 'p:' + v.id; if ((p.stolen.get(key) || 0) > now) return send(p, { t: 'toast', text: `${v.ch.name} is clutching their purse.` });
  p.stolen.set(key, now + 60000);
  const ok = Math.random() < chanceFor('player');
  if (!ok) { send(v, { t: 'toast', text: `🫳 ${p.ch.name} tried to pick your pocket!` }); commitCrime(p, 'theft_player', { x: p.x, y: p.y }, { noticedBy: { id: v.id, kind: 'player', p: v } }); v.hitBy = v.hitBy || new Map(); v.hitBy.set(p.id, now); return; }
  const amt = W.pvpTheftAmount(v.ch.gold); // carried gold only, never the bank or property
  if (!amt) return send(p, { t: 'toast', text: 'Their purse is empty.' });
  v.ch.gold -= amt; p.ch.gold += amt;
  send(p, { t: 'loot', items: {}, gold: amt, at: { x: r2(v.x), y: r2(v.y) } });
  send(v, { t: 'toast', text: 'Your purse feels lighter…' });
  commitCrime(p, 'theft_player', { x: p.x, y: p.y }, { exclude: v.id });
  saveBoth(p, v); send(p, meMsg(p)); send(v, meMsg(v));
}
// Writes two live characters in one transaction (gold moved between them can't be duplicated by a crash).
function saveBoth(a, b) {
  if (a.busy || b.busy) { dirty(a); dirty(b); return Promise.resolve(); }
  const done = store.tx(async (c) => { for (const p of [a, b]) { p.ch.x = p.x; p.ch.y = p.y; p.ch.hp = p.hp; await store.saveWith(c, p.ch); } }).catch((e) => { console.error('game save2 failed:', e.message); dirty(a); dirty(b); });
  a.busy = b.busy = done; return done.finally(() => { a.busy = b.busy = null; });
}

// ---------- economy wrapper: one economy action at a time per player ----------
async function econ(players, fn) {
  if (players.some((p) => p.busy)) { send(players[0], { t: 'toast', text: 'One moment…' }); return; }
  let release; const lock = new Promise((r) => { release = r; });
  for (const p of players) p.busy = lock;
  try { await fn(); } catch (e) { send(players[0], { t: 'toast', text: e.message || 'Something went wrong.' }); }
  finally { for (const p of players) p.busy = null; release(); }
}
function applyChange(p, { gold = 0, add = {}, take = {} }) {
  for (const [k, n] of Object.entries(take)) L.takeItem(p.ch.bag, k, n);
  for (const [k, n] of Object.entries(add)) L.addItem(p.ch.bag, k, n);
  p.ch.gold += gold; recalc(p); send(p, meMsg(p));
}

// ---------- player shops ----------
async function refreshShops() { try { shopCache = await E.shops(null, { townDamagedUntil }); } catch { /* keep */ } }
async function shopsMsg(p) {
  const list = await E.shops(p.ch.userId, { townDamagedUntil });
  const mine = list.find((x) => x.mine);
  return { t: 'shops', shops: list, sales: mine ? await E.shopSales(p.ch.userId, mine.id).catch(() => []) : [], claims: await E.claims(p.ch.userId).catch(() => []), townDamagedUntil };
}
async function broadcastShops() { await refreshShops(); for (const inst of instances.values()) if (inst.zone === 'town') bcast(inst, { t: 'stalls', stalls: shopCache.map((x) => ({ id: x.id, title: x.title, owned: x.owned, open: x.open, why: x.why, n: x.listings.length, price: x.price })) }); }
function nearStall(p, id) { const s = MAPS.town.stalls.find((x) => x.id === id); return s && p.inst.zone === 'town' && Math.hypot(s.front[0] + 0.5 - p.x, s.front[1] + 0.5 - p.y) <= 2.6; }
async function shopOp(p, msg) {
  const id = String(msg.id || ''); const op = String(msg.op || '');
  if (op === 'list') return send(p, await shopsMsg(p));
  if (p.inst.zone !== 'town' || !(nearNpc(p, 'market') || nearStall(p, id))) return send(p, { t: 'toast', text: 'Visit the Market Board or the stall on Market Row.' });
  if (W.refuses(st(p), 'market') && op !== 'claims') return send(p, { t: 'toast', text: '“The market is closed to criminals.”' });
  await econ([p], async () => {
    const now = Date.now();
    if (op === 'buy-stall') { const r = await E.buyStall(p.ch, id, now); applyChange(p, { gold: -r.cost }); sys(p, 'Shop Acquired!', `${MAPS.town.stalls.find((x) => x.id === id).name} is yours.\nStock it from your bag and set prices. An NPC clerk sells while you're away.\nUpkeep: ${G.SHOPS.upkeep} gold per in-game day (prepay up to ${G.SHOPS.maxPrepayDays}).`, { kind: 'property' }); }
    else if (op === 'stock') { const r = await E.stock(p.ch, id, String(msg.item), msg.n, msg.price); applyChange(p, { take: r.take }); send(p, { t: 'toast', text: `Stocked ${msg.n} ${G.ITEMS[msg.item]?.name} at ${Math.floor(msg.price)}g each.` }); }
    else if (op === 'unstock') { const r = await E.unstock(p.ch, id, String(msg.item), msg.n); applyChange(p, { add: r.add }); }
    else if (op === 'reprice') { await E.reprice(p.ch.userId, id, String(msg.item), msg.price); }
    else if (op === 'buy') {
      const r = await E.buyFromShop(p.ch, id, String(msg.item), msg.n, { now, townDamagedUntil });
      applyChange(p, { gold: -r.total, add: r.add });
      send(p, { t: 'toast', text: `Bought ${msg.n} ${G.ITEMS[msg.item].name} from ${r.shopTitle} for ${r.total} gold.` });
      const owner = online.get(r.ownerId); if (owner) send(owner, { t: 'toast', text: `🛒 ${p.ch.name} bought ${msg.n} ${G.ITEMS[msg.item].name} (+${r.total} gold in your till).` });
    }
    else if (op === 'collect') { const r = await E.collectTill(p.ch, id); applyChange(p, { gold: r.gold }); send(p, { t: 'toast', text: `Collected ${r.gold} gold from the till.` }); }
    else if (op === 'upkeep') { const r = await E.payUpkeep(p.ch, id, msg.days, now); applyChange(p, { gold: -r.cost }); send(p, { t: 'toast', text: `Upkeep paid: ${r.cost} gold.` }); }
    else if (op === 'rename') { await E.renameShop(p.ch.userId, id, msg.title); }
    else if (op === 'claim') { const r = await E.takeClaim(p.ch, Math.floor(Number(msg.claim))); applyChange(p, { gold: r.gold, add: r.add }); send(p, { t: 'toast', text: 'Collected.' }); }
    else return;
  });
  send(p, await shopsMsg(p)); broadcastShops();
}

// ---------- land ----------
async function refreshLand() {
  try {
    const list = await E.lands(null); const m = new Map();
    for (const l of list) m.set(l.id, { ownerId: l.ownerId, ownerName: l.ownerName, building: l.building, taxStatus: l.taxStatus, taxUntil: l.taxUntil, overdueDays: l.overdueDays, harvestAt: l.harvestAt, price: l.price, name: l.name });
    landCache = m;
  } catch { /* keep */ }
}
function landList() { return [...landCache.entries()].map(([id, l]) => ({ id, ...l })); }
async function broadcastLand() { await refreshLand(); const msg = { t: 'land', land: landList() }; for (const inst of instances.values()) bcast(inst, msg); for (const p of online.values()) send(p, meMsg(p)); }
async function landOp(p, msg) {
  const id = String(msg.id || ''); const op = String(msg.op || '');
  if (op === 'list') return send(p, { t: 'land', land: landList() });
  const pc = MAPS.forest.parcels.find((x) => x.id === id);
  const atParcel = pc && p.inst.zone === 'forest' && Math.hypot(pc.sign[0] + 0.5 - p.x, pc.sign[1] + 0.5 - p.y) <= 3.5 || (pc && p.inst.zone === 'forest' && p.x >= pc.x - 1 && p.x < pc.x + pc.w + 1 && p.y >= pc.y - 1 && p.y < pc.y + pc.h + 1);
  const atClerk = p.inst.zone === 'town' && nearNpc(p, 'property');
  if (!pc || !(atParcel || (atClerk && ['buy', 'tax'].includes(op)))) return send(p, { t: 'toast', text: 'Stand on the parcel (or see Property Clerk Odo to buy and pay taxes).' });
  if (W.refuses(st(p), 'property')) return send(p, { t: 'toast', text: '“No deeds for criminals.”' });
  await econ([p], async () => {
    if (op === 'buy') { const r = await E.buyLand(p.ch, id); applyChange(p, { gold: -r.cost }); sys(p, 'Land Acquired!', `${pc.name} in the Outskirts is yours.\nBuild a Cabin, Farm or Workshop on it.\nLand tax: ${G.LAND.tax} gold per in-game day. Unpaid for ${G.LAND.seizeDays} days and the town seizes it.`, { kind: 'property' }); }
    else if (op === 'build') { const r = await E.build(p.ch, id, String(msg.kind)); applyChange(p, { gold: -r.cost, take: r.take }); const B = G.LAND.buildings[msg.kind]; bcast(p.inst, { t: 'fx', fx: 'craft', id: p.id, item: 'wood' }); sys(p, `${B.icon} ${B.name} built!`, B.text, { kind: 'craft' }); }
    else if (op === 'tax') { const r = await E.payTax(p.ch, id, msg.days); applyChange(p, { gold: -r.cost }); send(p, { t: 'toast', text: `Land tax paid: ${r.cost} gold.` }); }
    else if (op === 'harvest') { const r = await E.harvest(p.ch, id); applyChange(p, { add: r.add }); send(p, { t: 'loot', items: r.add, gold: 0, at: { x: pc.x + 3, y: pc.y + 2 } }); progress(p, 'gather', 13); }
  });
  await broadcastLand();
}
// Trespassing: lingering on someone else's land (not their party) for 5 s is a crime if witnessed.
function checkTrespass(p, now) {
  if (p.inst.zone !== 'forest' || jailed(p) || p.hp <= 0) { p.tresp = null; return; }
  const pc = MAPS.forest.parcels.find((x) => p.x >= x.x && p.x < x.x + x.w && p.y >= x.y && p.y < x.y + x.h);
  const l = pc && landCache.get(pc.id);
  const owner = l && l.ownerId && l.ownerId !== p.ch.userId && !(p.party && p.party.members.some((m) => m.ch.userId === l.ownerId)) ? l : null;
  if (!owner) { p.tresp = null; return; }
  if (!p.tresp || p.tresp.id !== pc.id) { p.tresp = { id: pc.id, since: now }; send(p, { t: 'toast', text: `⚠ Private land: ${owner.ownerName}'s ${pc.name}. Leave or it's trespassing.` }); return; }
  if (now - p.tresp.since > 5000 && (p.trespAt || 0) < now) {
    p.trespAt = now + 120000;
    commitCrime(p, 'trespass', { x: p.x, y: p.y });
  }
}

// ---------- bank (carried gold can be stolen or lost; banked gold never) ----------
function bankOp(p, msg) {
  if (!nearNpc(p, 'bank')) return send(p, { t: 'toast', text: 'Visit Banker Lys.' });
  if (W.refuses(st(p), 'bank')) return send(p, { t: 'toast', text: '“Your account is frozen.”' });
  if (p.busy) return;
  const n = Math.floor(Number(msg.n)); const s = st(p);
  if (!(n >= 1)) return;
  if (msg.op === 'deposit') { if (p.ch.gold < n) return send(p, { t: 'toast', text: 'Not enough gold.' }); if (s.bank + n > G.BANK_MAX) return; p.ch.gold -= n; s.bank += n; }
  else if (msg.op === 'withdraw') { if (s.bank < n) return send(p, { t: 'toast', text: 'Not that much in the bank.' }); s.bank -= n; p.ch.gold += n; }
  else return;
  saveNow(p); send(p, meMsg(p)); send(p, { t: 'toast', text: msg.op === 'deposit' ? `Deposited ${n} gold.` : `Withdrew ${n} gold.` });
}

// ---------- bounty board ----------
async function bountyMsg(p) {
  const live = [...online.values()].filter((o) => st(o).bounty > 0).map((o) => ({ name: o.ch.name, level: o.ch.level, bounty: st(o).bounty, wanted: W.wantedLevel(st(o).bounty), online: true, zone: o.inst?.zone || null, me: o === p }));
  const off = (await E.wantedList(20).catch(() => [])).filter((r) => !online.has(r.user_id)).map((r) => ({ name: r.name, level: r.level, bounty: r.bounty, wanted: W.wantedLevel(r.bounty), online: false }));
  return { t: 'panel', panel: 'bounty', list: [...live, ...off].sort((a, b) => b.bounty - a.bounty).slice(0, 20) };
}

// ---------- trading ----------
function tradeView(T, me) {
  const other = T.a === me ? T.b : T.a;
  return { id: T.id, with: other.ch.name, withId: other.id, mine: T.offer.get(me), theirs: T.offer.get(other), locked: { me: T.locked.has(me), them: T.locked.has(other) }, confirmed: { me: T.confirmed.has(me), them: T.confirmed.has(other) }, stage: T.locked.size === 2 ? 'confirm' : 'offer' };
}
function tradeSend(T) { for (const p of [T.a, T.b]) send(p, { t: 'trade', trade: tradeView(T, p) }); }
function cancelTrade(T, why) { if (!T || T.done) return; T.done = true; for (const p of [T.a, T.b]) { if (p.trade === T) p.trade = null; send(p, { t: 'trade', trade: null, text: why || 'Trade cancelled.' }); } }
function tradeOp(p, msg) {
  const now = Date.now(); const op = String(msg.op || '');
  if (op === 'request') {
    const o = [...p.inst.players.values()].find((x) => x.id === msg.id);
    if (!o || o === p) return;
    if (p.trade || o.trade) return send(p, { t: 'toast', text: 'One trade at a time.' });
    if (jailed(p) || jailed(o) || p.hp <= 0) return;
    if (dist(o, p) > G.TRADE.range * 2) return send(p, { t: 'toast', text: 'Get closer to trade.' });
    p.tradeReqAt = p.tradeReqAt || 0; if (p.tradeReqAt > now) return send(p, { t: 'toast', text: 'Wait a moment before asking again.' }); p.tradeReqAt = now + 3000;
    o.tradeInv = o.tradeInv || new Map(); o.tradeInv.set(p.id, now + 60000);
    send(o, { t: 'trade-invite', from: p.id, name: p.ch.name }); return send(p, { t: 'toast', text: `Trade request sent to ${o.ch.name}.` });
  }
  if (op === 'accept') {
    const o = [...p.inst.players.values()].find((x) => x.id === msg.from);
    if (!o || !(p.tradeInv?.get(o.id) > now) || p.trade || o.trade) return send(p, { t: 'toast', text: 'That trade request expired.' });
    p.tradeInv.delete(o.id);
    if (dist(o, p) > G.TRADE.range * 2) return send(p, { t: 'toast', text: 'Get closer to trade.' });
    const T = { id: nid('tr'), a: o, b: p, offer: new Map([[o, { items: {}, gold: 0 }], [p, { items: {}, gold: 0 }]]), locked: new Set(), confirmed: new Set(), at: now };
    o.trade = p.trade = T; return tradeSend(T);
  }
  if (op === 'decline') { const o = [...online.values()].find((x) => x.id === msg.from); p.tradeInv?.delete(msg.from); if (o) send(o, { t: 'toast', text: `${p.ch.name} declined to trade.` }); return; }
  const T = p.trade; if (!T || T.done) return;
  const other = T.a === p ? T.b : T.a;
  T.at = now;
  if (op === 'cancel') return cancelTrade(T, `${p.ch.name} cancelled the trade.`);
  if (op === 'offer') {
    if (T.locked.size === 2) return send(p, { t: 'toast', text: 'Both sides locked: cancel to change your offer.' });
    try { T.offer.set(p, W.validateOffer(p.ch, msg.offer)); } catch (e) { return send(p, { t: 'toast', text: e.message }); }
    T.locked.clear(); T.confirmed.clear(); // any change unlocks both sides
    return tradeSend(T);
  }
  if (op === 'lock') { try { T.offer.set(p, W.validateOffer(p.ch, T.offer.get(p))); } catch (e) { return send(p, { t: 'toast', text: e.message }); } T.locked.add(p); return tradeSend(T); }
  if (op === 'unlock') { T.locked.delete(p); T.confirmed.clear(); return tradeSend(T); }
  if (op === 'confirm') {
    if (T.locked.size !== 2) return send(p, { t: 'toast', text: 'Both players must lock their offers first.' });
    T.confirmed.add(p); tradeSend(T);
    if (T.confirmed.size === 2) commitTradeNow(T);
  }
}
async function commitTradeNow(T) {
  const { a, b } = T;
  if (a.busy || b.busy) { T.confirmed.clear(); tradeSend(T); return send(a, { t: 'toast', text: 'One moment… confirm again.' }); }
  if (a.inst !== b.inst || dist(a, b) > G.TRADE.range * 2) return cancelTrade(T, 'Too far apart to trade.');
  let settled;
  try { settled = W.settleTrade(a.ch, b.ch, T.offer.get(a), T.offer.get(b)); } catch (e) { return cancelTrade(T, 'Trade failed: ' + e.message); }
  T.done = true; let ok = false;
  await econ([a, b], async () => {
    // outgoing items + gold leave both live characters first (nothing can be spent twice while the DB commits)
    applyChange(a, { gold: -settled.oa.gold, take: settled.oa.items }); applyChange(b, { gold: -settled.ob.gold, take: settled.ob.items });
    try { await E.commitTrade({ ...a.ch, x: a.x, y: a.y }, { ...b.ch, x: b.x, y: b.y }, settled); }
    catch (e) { applyChange(a, { gold: settled.oa.gold, add: settled.oa.items }); applyChange(b, { gold: settled.ob.gold, add: settled.ob.items }); throw e; }
    applyChange(a, { gold: settled.ob.gold, add: settled.ob.items }); applyChange(b, { gold: settled.oa.gold, add: settled.oa.items });
    ok = true;
  });
  for (const p of [a, b]) { if (p.trade === T) p.trade = null; send(p, { t: 'trade', trade: null, done: ok, text: ok ? 'Trade complete!' : 'Trade failed. Nothing changed hands.' }); if (ok && p.inst) bcast(p.inst, { t: 'fx', fx: 'craft', id: p.id, item: 'crystal' }); }
}

// ---------- event randomizer: raids, elites ----------
function raidSpawn(inst, ev, list) {
  for (const [kind, x, y, extra] of list) { const at = freeSpotNear(inst.zone, x, y, 2); const m = inst.spawnMonster(kind, { x: at.x, y: at.y, r: 40 }, { at, ev: ev.key, evId: ev.id, raid: true, ...(extra || {}) }); m.hx = at.x; m.hy = at.y; }
}
function startRaid(inst, ev) {
  const g = inst.map.raidGates || [];
  if (ev.key === 'banditraid') { const list = []; for (let i = 0; i < 6; i++) { const [x, y] = g[i % g.length]; list.push(['bandit', x, y]); } list.push(['banditboss', g[0][0], g[0][1]]); raidSpawn(inst, ev, list); }
  if (ev.key === 'monsterraid') { const k = ['wolf', 'wolf', 'beetle', 'rat', 'wolf', 'spider', 'wolf', 'beetle']; raidSpawn(inst, ev, k.map((kind, i) => [kind, g[i % g.length][0], g[i % g.length][1]])); }
  if (ev.key === 'roadbandits') {
    raidSpawn(inst, ev, [12, 18, 24, 30, 34].map((x) => ['bandit', x, 23 + (x % 3)]));
    for (let i = 0; i < 2; i++) { const c = inst.spawnCivilian('traveler', { x: 22, y: 24.5, r: 8, road: true }); c.ev = ev.key; c.evId = ev.id; }
  }
  if (ev.key === 'elite') { const s = freeSpotNear(inst.zone, 28 + rnd(-6, 12), 30 + rnd(-6, 6), 4); const m = inst.spawnMonster('elite', { x: s.x, y: s.y, r: 10 }, { at: s, ev: 'elite', evId: ev.id }); m.wanderR = 10; }
  if (inst.structures) { for (const x of inst.structures.values()) x.hp = x.maxhp; bcast(inst, { t: 'structs', structs: [...inst.structures.values()].map((x) => ({ id: x.id, hp: x.hp, maxhp: x.maxhp })) }); }
}
function checkRaidDone(inst) {
  const ev = inst.event; if (!ev || !G.WORLD_EVENTS[ev.key].defend || ev.over) return;
  const left = [...inst.monsters.values()].filter((m) => m.raid && m.evId === ev.id && m.hp > 0).length;
  if (!left) { ev.over = 'won'; endWorldEvent(inst); }
}
function raidOutcome(inst, ev) {
  const E2 = G.WORLD_EVENTS[ev.key];
  const won = ev.over === 'won';
  const parts = [...ev.participants].map((uid) => online.get(uid)).filter(Boolean);
  if (won) {
    bcast(inst, { t: 'chat', sys: true, text: `🛡️ ${E2.name} repelled! ${parts.length ? 'Defenders: ' + parts.map((p) => p.ch.name).join(', ') : ''}` });
    for (const p of parts) { deed(p, 'defend_win'); p.ch.gold += 50; gainXp(p, 150); eventTokens(p, 'raid', ev.id, 2, `${E2.name} repelled!`); }
  } else {
    bcast(inst, { t: 'chat', sys: true, text: `🔥 The defense failed. ${inst.zone === 'town' ? 'The market is damaged: player shops closed and prices up for 10 minutes.' : 'The road is unsafe.'}` });
    if (inst.zone === 'town') {
      townDamagedUntil = Date.now() + G.TOWN_DAMAGE_MS;
      for (const i2 of instances.values()) { bcast(i2, { t: 'town', damagedUntil: townDamagedUntil }); for (const p of i2.players.values()) send(p, meMsg(p)); }
      broadcastShops();
    }
  }
}
function eventTokens(p, kind, evId, n, title) {
  store.grantTokens(p.ch.userId, `event:${kind}:${evId}`, n).then((r) => { p.tokensToday = r.today ?? p.tokensToday; if (r.granted) send(p, { t: 'toast', text: `${title} +${r.granted} reward token${r.granted > 1 ? 's' : ''}` }); send(p, meMsg(p)); }).catch(() => {});
}
// Raid attackers with nobody to fight hit the town's buildings; road bandits go for travelers.
function raidTarget(inst, m, now, dt) {
  if (inst.structures && m.raid) {
    let best = null, bd = 1e9; for (const x of inst.structures.values()) if (x.hp > 0) { const d = Math.hypot(x.x + 0.5 - m.x, x.y + 1.5 - m.y); if (d < bd) { bd = d; best = x; } }
    if (!best) return false;
    if (bd > 1.6) { const tx = best.x + 0.5, ty = best.y + 1.5, d = bd; const pos = L.stepMove(m, { x: (tx - m.x) / d, y: (ty - m.y) / d }, m.def.spd, dt, inst.map); if (Math.hypot(pos.x - m.x, pos.y - m.y) < 0.01) { const s = freeSpotNear(inst.zone, tx, ty, 2, 6); m.x = (m.x * 3 + s.x) / 4; m.y = (m.y * 3 + s.y) / 4; } else { m.x = pos.x; m.y = pos.y; } }
    else if (now >= m.atkAt) {
      m.atkAt = now + 1200; best.hp = Math.max(0, best.hp - m.atk);
      bcast(inst, { t: 'structs', structs: [{ id: best.id, hp: best.hp, maxhp: best.maxhp }], hitBy: m.id });
      if (best.hp <= 0) { bcast(inst, { t: 'chat', sys: true, text: `🔥 ${best.name} has been wrecked by the raiders!` }); const down = [...inst.structures.values()].filter((x) => x.hp <= 0).length; if (down >= 2 && inst.event && !inst.event.over) { inst.event.over = 'lost'; endWorldEvent(inst); } }
    }
    return true;
  }
  if (m.raid && m.def.faction === 'bandits') {
    const c = [...inst.monsters.values()].filter((x) => x.def.civ && x.hp > 0 && dist(x, m) < 8).sort((a, b) => dist(a, m) - dist(b, m))[0];
    if (!c) return false;
    const d = dist(c, m);
    if (d > 1.05) { const pos = L.stepMove(m, { x: (c.x - m.x) / d, y: (c.y - m.y) / d }, m.def.spd, dt, inst.map); m.x = pos.x; m.y = pos.y; }
    else if (now >= m.atkAt) { m.atkAt = now + 1200; c.hp = Math.max(0, c.hp - m.atk); bcast(inst, { t: 'hit', id: c.id, by: m.id, dmg: m.atk, hp: c.hp }); if (c.hp <= 0) { inst.monsters.delete(c.id); bcast(inst, { t: 'die', id: c.id }); } }
    return true;
  }
  return false;
}
// Townsfolk wander, travelers walk the road; both run from attackers and from wanted outlaws.
function civAI(inst, m, now, dt) {
  let flee = null;
  if (m.fleeUntil > now) flee = [...inst.players.values()].find((p) => p.id === m.fleeFrom) || [...inst.monsters.values()].find((x) => x.id === m.fleeFrom);
  if (!flee) for (const p of inst.players.values()) if (p.hp > 0 && W.wantedLevel(st(p).bounty) >= 2 && dist(p, m) < 3.5) { flee = p; break; }
  if (!flee) for (const b of inst.monsters.values()) if (b.raid && b.hp > 0 && dist(b, m) < 4) { flee = b; break; }
  if (flee) { const d = Math.max(0.01, dist(flee, m)); const pos = L.stepMove(m, { x: (m.x - flee.x) / d, y: (m.y - flee.y) / d }, m.def.spd * 2.2, dt, inst.map); m.x = pos.x; m.y = pos.y; return; }
  if (now >= m.wanderAt) {
    m.wanderAt = now + rnd(2500, 6000);
    if (m.area?.road) { m.wx = rnd(5, 35); m.wy = 24.5 + rnd(-0.4, 0.4); }
    else { const s = freeSpotNear(inst.zone, m.area.x, m.area.y, m.area.r, 8); m.wx = s.x; m.wy = s.y; }
  }
  const d = Math.hypot(m.wx - m.x, m.wy - m.y);
  if (d > 0.2) { const pos = L.stepMove(m, { x: (m.wx - m.x) / d, y: (m.wy - m.y) / d }, m.def.spd, dt, inst.map); if (Math.hypot(pos.x - m.x, pos.y - m.y) < 0.005) m.wanderAt = 0; m.x = pos.x; m.y = pos.y; }
}
// Guards chase wanted (or guard-hated) players they can see, and anyone who attacked them; otherwise patrol their post.
function guardAI(inst, m, now, dt) {
  let tgt = m.target ? [...inst.players.values()].find((p) => p.id === m.target && p.hp > 0 && !jailed(p)) : null;
  if (tgt && !(W.guardsHostile(st(tgt)) || m.assaulted?.has(tgt.id))) tgt = null;
  if (!tgt) {
    let bd = G.LAW.guardSight;
    for (const p of inst.players.values()) {
      if (p.hp <= 0 || jailed(p) || !(W.guardsHostile(st(p)) || m.assaulted?.has(p.id))) continue;
      const d = dist(p, m); if (d < bd && W.lineOfSight(inst.map, m.x, m.y, p.x, p.y)) { bd = d; tgt = p; }
    }
  }
  if (!tgt && m.target) { const p = [...inst.players.values()].find((x) => x.id === m.target); if (p) m.assaulted?.delete(p.id); }
  m.target = tgt ? tgt.id : null;
  if (tgt) {
    tgt.seenByGuardsAt = now;
    if (!m.shoutAt || m.shoutAt < now) { m.shoutAt = now + 9000; bcast(inst, { t: 'chat', id: m.id, name: m.def.name, text: W.wantedLevel(st(tgt).bounty) ? `Halt, ${tgt.ch.name}! You're under arrest!` : 'Stop right there!', npc: true }); }
    const d = dist(tgt, m);
    if (d > 1.05) { const pos = L.stepMove(m, { x: (tgt.x - m.x) / d, y: (tgt.y - m.y) / d }, m.def.spd * (m.slowUntil > now ? 0.45 : 1), dt, inst.map); m.x = pos.x; m.y = pos.y; }
    else if (now >= m.atkAt) { m.atkAt = now + 1100; playerHurt(tgt, L.damage(m.atk, tgt.stats.def, 1), m); }
    return;
  }
  if (m.posse && m.posseUntil < now) { inst.monsters.delete(m.id); bcast(inst, { t: 'die', id: m.id, quiet: true }); return; }
  const [px, py] = m.post || [m.hx, m.hy];
  if (now >= m.wanderAt) { m.wanderAt = now + rnd(3000, 7000); const s = freeSpotNear(inst.zone, px, py, 3, 6); m.wx = s.x; m.wy = s.y; }
  const d = Math.hypot(m.wx - m.x, m.wy - m.y);
  if (d > 0.2) { const pos = L.stepMove(m, { x: (m.wx - m.x) / d, y: (m.wy - m.y) / d }, m.def.spd * 0.45, dt, inst.map); m.x = pos.x; m.y = pos.y; }
}
// Once a minute: bounties fade for outlaws lying low (not seen by guards for 30 s); big bounties send a posse into the forest.
function lawMinute(now) {
  for (const p of online.values()) {
    const s = st(p);
    if (s.bounty > 0 && now - (p.seenByGuardsAt || 0) > 30000) { const b = W.decayBounty(s.bounty, 1); if (W.wantedLevel(b) !== W.wantedLevel(s.bounty)) { s.bounty = b; lawUpd(p); send(p, { t: 'toast', text: b ? `Your bounty fades: ${b} gold.` : 'Your bounty has faded. The guards have forgotten you.' }); } s.bounty = b; dirty(p); send(p, meMsg(p)); }
    if (p.inst && p.inst.zone === 'forest' && W.wantedLevel(s.bounty) >= 3 && p.hp > 0 && !jailed(p) && (p.posseAt || 0) < now) {
      p.posseAt = now + 120000;
      for (let i = 0; i < 2; i++) { const at = freeSpotNear('forest', p.x, p.y, 5); const g = p.inst.spawnGuard(Math.floor(at.x), Math.floor(at.y), { posse: true, posseUntil: now + 100000 }); g.target = p.id; bcast(p.inst, { t: 'add', ents: [monEnt(g)] }); }
      sys(p, 'A Posse Is Hunting You', 'The guards followed your trail into the forest!', { kind: 'crime' });
    }
  }
}

// ---------- parties (max 4) ----------
function partyInvite(p, targetId) {
  const o = [...p.inst.players.values()].find((x) => x.id === targetId);
  if (!o || o === p) return;
  if (o.party) return send(p, { t: 'toast', text: `${o.ch.name} is already in a party.` });
  if (p.party && p.party.members.length >= 4) return send(p, { t: 'toast', text: 'Parties hold up to 4.' });
  o.invites = o.invites || new Map(); o.invites.set(p.id, Date.now() + 60000);
  send(o, { t: 'invite', from: p.id, name: p.ch.name });
  send(p, { t: 'toast', text: `Party invite sent to ${o.ch.name}.` });
}
function partyAccept(p, fromId) {
  if (p.party || !(p.invites?.get(fromId) > Date.now())) return;
  const leader = [...online.values()].find((x) => x.id === fromId);
  if (!leader) return;
  if (!leader.party) leader.party = { id: nid('party'), members: [leader] };
  if (leader.party.members.length >= 4) return send(p, { t: 'toast', text: 'That party is full.' });
  leader.party.members.push(p); p.party = leader.party; p.invites.delete(fromId);
  for (const m of p.party.members) { send(m, { t: 'toast', text: `${p.ch.name} joined the party.` }); send(m, meMsg(m)); if (m.inst) bcast(m.inst, { t: 'upd', id: m.id, party: m.party.id }); }
}
function partyLeave(p) {
  const pt = p.party; if (!pt) return;
  pt.members = pt.members.filter((m) => m !== p); p.party = null;
  if (p.inst) bcast(p.inst, { t: 'upd', id: p.id, party: null });
  if (pt.members.length === 1) { const last = pt.members[0]; last.party = null; if (last.inst) bcast(last.inst, { t: 'upd', id: last.id, party: null }); send(last, meMsg(last)); }
  for (const m of pt.members) { send(m, { t: 'toast', text: `${p.ch.name} left the party.` }); send(m, meMsg(m)); }
  if (p.ws.readyState === 1) send(p, meMsg(p));
}

// ---------- zone join / leave ----------
async function enterZone(p, zone, x, y) {
  if (p.inst) leaveZone(p);
  const prefer = p.party ? p.party.members.find((m) => m !== p && m.inst && m.inst.zone === zone)?.inst.id : null;
  const inst = instanceFor(zone, prefer);
  p.inst = inst; p.x = x; p.y = y; p.ch.zone = zone; p.input = { x: 0, y: 0 };
  inst.players.set(p.ch.userId, p);
  if (inst.boss && inst.players.size > 1) { const b = inst.boss; if (b.hp === b.maxhp) { b.maxhp = b.hp = Math.round(1800 + 700 * Math.min(inst.players.size, 12)); } }
  const t = Date.now();
  send(p, { t: 'zone', zone, inst: inst.id, name: inst.map.name, x: r2(x), y: r2(y), you: p.id, dayT0: T0, dayMs: DAYNIGHT_MS, now: t,
    ents: [...[...inst.players.values()].map(fullEnt), ...[...inst.monsters.values()].filter((m) => visibleTo(m, p)).map(monEnt)],
    nodes: Object.fromEntries([...inst.nodeCd.entries()].filter(([, v]) => v > t)), objs: [...inst.objs.values()].filter((o) => !o.owner || o.owner === p.id),
    event: inst.event ? { key: inst.event.key, ...G.WORLD_EVENTS[inst.event.key], until: inst.event.until } : null, festivalUntil, bossDeadUntil: inst.bossDeadUntil,
    structs: inst.structures ? [...inst.structures.values()].map((x) => ({ id: x.id, hp: x.hp, maxhp: x.maxhp })) : [], townDamagedUntil, land: landList(),
    stalls: shopCache.map((x) => ({ id: x.id, title: x.title, owned: x.owned, open: x.open, why: x.why, n: x.listings.length, price: x.price })) });
  bcast(inst, { t: 'add', ents: [fullEnt(p)] }, p);
  if (zone === 'town') send(p, await plotsMsg(p.ch.userId));
}
function leaveZone(p) {
  const inst = p.inst; if (!inst) return;
  if (p.trade) cancelTrade(p.trade, 'Trade cancelled.');
  inst.players.delete(p.ch.userId);
  if (p.personal) endPersonal(p, true);
  bcast(inst, { t: 'del', ids: [p.id] });
  p.inst = null;
  // empty extra instances close after a while
  if (!inst.players.size && !inst.id.endsWith('#1')) setTimeout(() => { if (!inst.players.size) instances.delete(inst.id); }, 60000);
}

// ---------- tick ----------
function tick() {
  const now = Date.now(), dt = TICK_MS / 1000;
  for (const inst of instances.values()) {
    if (!inst.players.size) continue;
    const map = inst.map;
    // players
    for (const p of inst.players.values()) {
      if (p.hp <= 0) { if (p.respawnAt && now >= p.respawnAt) respawn(p); continue; }
      if (st(p).jailUntil && !jailed(p) && !p.releasing) { p.releasing = true; setTimeout(() => { p.releasing = false; st(p).jailUntil = 0; dirty(p); if (p.inst) { const j = MAPS.town.jail; if (p.inst.zone === 'town' && p.x >= j.x0 && p.x <= j.x1 + 1 && p.y >= j.y0 && p.y <= j.y1 + 1) enterZone(p, 'town', ...j.release); sys(p, 'Released', 'You served your time. Stay out of trouble.', {}); lawUpd(p); send(p, meMsg(p)); } }, 0); }
      if (now >= (p.trespCheckAt || 0)) { p.trespCheckAt = now + 500; checkTrespass(p, now); }
      if (p.trade && p.trade.a === p) { const T = p.trade; if (T.a.inst !== T.b.inst || dist(T.a, T.b) > G.TRADE.range * 3) cancelTrade(T, 'Too far apart: trade cancelled.'); else if (now - T.at > G.TRADE.idleMs) cancelTrade(T, 'Trade timed out.'); }
      const inp = now - p.inputAt < INPUT_TTL_MS ? p.input : { x: 0, y: 0 };
      if (inp.x || inp.y) {
        const pos = L.stepMove(p, inp, p.stats.spd, dt, map);
        p.x = pos.x; p.y = pos.y; p.dir = inp.x < 0 ? -1 : inp.x > 0 ? 1 : p.dir;
        // portals
        for (const pt of map.portals) if (Math.floor(p.x) === pt.x && p.y >= pt.y && p.y < pt.y + pt.h) { enterZone(p, pt.to, pt.tx + 0.5, pt.ty + 0.5); break; }
        if (p.inst !== inst) continue;
      }
      // regen every second, faster out of combat
      if (now >= (p.regenAt || 0)) { p.regenAt = now + 1000; if (p.hp < p.stats.hp) { const ooc = now - (p.hurtAt || 0) > 5000; p.hp = Math.min(p.stats.hp, p.hp + Math.max(1, Math.round(p.stats.hp * (ooc ? 0.03 : 0.006) * p.stats.regen))); } }
      // pets / summons
      if (p.pet) {
        if (p.pet.until < now) p.pet = null;
        else if (now >= p.pet.nextAt) { p.pet.nextAt = now + 1000; const t = nearestEnemy(inst, p, p.pet.range); if (t) { bcast(inst, { t: 'fx', fx: 'pet', id: p.id, skill: p.pet.kind, tx: r2(t.x), ty: r2(t.y) }); hit(p, t, p.pet.power); } }
      }
      // personal events
      if (p.personal && p.personal.until < now) endPersonal(p);
      if (!p.personal && now >= p.nextPersonalAt) { p.nextPersonalAt = now + rnd(...G.PERSONAL_EVENT_EVERY); if (inst.zone === 'forest' || Math.random() < 0.4) startPersonal(p); }
    }
    // monsters
    for (const m of inst.monsters.values()) {
      if (m.hp <= 0) continue;
      const def = m.def;
      if (def.civ) { civAI(inst, m, now, dt); continue; }
      if (def.guard) { guardAI(inst, m, now, dt); continue; }
      let tgt = m.target ? [...inst.players.values()].find((p) => p.id === m.target && p.hp > 0) : null;
      if (m.owner) tgt = [...inst.players.values()].find((p) => p.id === m.owner && p.hp > 0) || null;
      if (!tgt && !m.owner) {
        let bd = def.aggro;
        for (const p of inst.players.values()) { if (p.hp <= 0 || jailed(p)) continue; if (def.faction === 'bandits' && W.banditsFriendly(st(p)) && !m.dmgBy.has(p.id)) continue; const ag = def.aggro * (p.ch.origin === 'goblin' && !m.boss ? 0.5 : 1); const d = dist(p, m); if (d < ag && d < bd) { bd = d; tgt = p; } }
        for (const p of inst.players.values()) if (p.guardUntil > now && p.hp > 0 && dist(p, m) < 4) tgt = p;
      }
      const spd = def.spd * (m.slowUntil > now ? 0.45 : 1) * (m.ev === 'stampede' ? 1.5 : 1);
      if (tgt) {
        m.target = tgt.id;
        const d = dist(tgt, m);
        const leash = m.boss ? 12 : m.area ? m.area.r + 9 : 12;
        if (!m.owner && Math.hypot(m.x - m.hx, m.y - m.hy) > leash) { m.target = null; m.returning = true; continue; }
        const reach = m.boss ? 2.2 : 1.05;
        if (d > reach) { const pos = L.stepMove(m, { x: (tgt.x - m.x) / d, y: (tgt.y - m.y) / d }, spd, dt, map); m.x = pos.x; m.y = pos.y; }
        else if (now >= m.atkAt) {
          m.atkAt = now + (m.boss ? 1600 : 1200);
          playerHurt(tgt, L.damage(m.atk, tgt.stats.def, 1), m);
        }
        if (m.boss && now >= m.stompAt) {
          m.stompAt = now + 9000;
          const sx = m.x, sy = m.y;
          bcast(inst, { t: 'fx', fx: 'telegraph', x: r2(sx), y: r2(sy), r: 3.2, ms: 1300 });
          setTimeout(() => { if (m.hp <= 0) return; bcast(inst, { t: 'fx', fx: 'stomp', x: r2(sx), y: r2(sy), r: 3.2 }); for (const p of inst.players.values()) if (p.hp > 0 && Math.hypot(p.x - sx, p.y - sy) < 3.2) playerHurt(p, L.damage(m.atk * 1.7, p.stats.def, 1), m); }, 1300);
        }
      } else {
        m.target = null;
        if (m.raid && raidTarget(inst, m, now, dt)) continue;
        if (m.returning || Math.hypot(m.x - m.hx, m.y - m.hy) > (m.area?.r || 3) + 2) {
          const d = Math.hypot(m.hx - m.x, m.hy - m.y);
          if (d < 0.3) { m.returning = false; m.hp = m.maxhp; } else { const pos = L.stepMove(m, { x: (m.hx - m.x) / d, y: (m.hy - m.y) / d }, spd * 1.3, dt, map); m.x = pos.x; m.y = pos.y; }
        } else if (!m.boss) {
          if (now >= m.wanderAt) { m.wanderAt = now + rnd(1500, 4000); const s = freeSpotNear(inst.zone, m.hx, m.hy, Math.min(3, m.area?.r || 2), 5); m.wx = s.x; m.wy = s.y; }
          const d = Math.hypot(m.wx - m.x, m.wy - m.y);
          if (d > 0.2) { const pos = L.stepMove(m, { x: (m.wx - m.x) / d * 0.5, y: (m.wy - m.y) / d * 0.5 }, spd, dt, map); m.x = pos.x; m.y = pos.y; }
        }
      }
    }
    // boss respawn
    if (map.bossSpot && !inst.boss && now >= inst.bossDeadUntil) { inst.spawnBoss(); bcast(inst, { t: 'add', ents: [monEnt(inst.boss)] }); bcast(inst, { t: 'event', key: 'boss', name: 'Raid Boss', icon: '👹', text: 'The Forest Titan Gorgath has awakened in the northeast clearing!', until: now + 60000, zoneWide: true }); }
    // world events
    if (inst.event && inst.event.until < now) endWorldEvent(inst);
    if (!inst.event && now >= inst.nextEventAt) { const key = W.pickEvent(inst.zone, inst.lastFired, now); if (key) startWorldEvent(inst, key); else inst.nextEventAt = now + 30000; }
    if (inst.event && inst.event.key === 'festival') for (const p of inst.players.values()) eventParticipation(p, 'festival', inst.event.id);
    // snapshot (personal monsters only to their owner)
    const ps = [...inst.players.values()].map((p) => [p.id, r2(p.x), r2(p.y), p.hp, p.dir || 1, (p.guardUntil > now ? 1 : 0) | (p.pet ? 2 : 0) | (p.hp <= 0 ? 4 : 0) | (jailed(p) ? 8 : 0)]);
    const all = [...inst.monsters.values()];
    for (const p of inst.players.values()) {
      const ms = []; for (const m of all) if (visibleTo(m, p)) ms.push([m.id, r2(m.x), r2(m.y), m.hp, m.target ? 1 : 0]);
      send(p, { t: 's', p: ps, m: ms, ts: now });
    }
  }
}
function playerHurt(p, raw, m) {
  if (p.hp <= 0 || jailed(p)) return;
  const now = Date.now();
  const dmg = Math.max(1, Math.round(raw * p.stats.dmgTaken * (p.guardUntil > now ? 0.5 : 1)));
  p.hp = Math.max(0, p.hp - dmg); p.hurtAt = now;
  bcast(p.inst, { t: 'hurt', id: p.id, dmg, hp: p.hp, by: m.id });
  if (p.hp <= 0) {
    if (m.player) { if (onPlayerKilled(m.player, p)) return; }
    else if (m.def && m.def.guard && W.guardsHostile(st(p))) { arrest(p, 'guards'); return; }
    if (p.trade) cancelTrade(p.trade, `${p.ch.name} fell in battle.`);
    p.respawnAt = now + RESPAWN_MS; p.pet = null;
    const lost = Math.min(p.ch.xp, Math.round(G.xpToNext(p.ch.level) * 0.05)); p.ch.xp -= lost;
    send(p, { t: 'dead', ms: RESPAWN_MS, lostXp: lost, home: !!p.homePlot });
    if (p.personal?.key === 'duel') endPersonal(p);
    for (const mm of p.inst.monsters.values()) if (mm.target === p.id) mm.target = null;
  }
}
function respawn(p) {
  p.hp = p.stats.hp; p.respawnAt = 0;
  const cabin = !p.homePlot && myLand(p)?.building === 'cabin' ? MAPS.forest.parcels.find((x) => x.id === myLand(p).id) : null;
  if (cabin) { enterZone(p, 'forest', cabin.door[0] + 0.5, cabin.door[1] + 0.5); send(p, { t: 'toast', text: 'You wake up in your cabin.' }); send(p, meMsg(p)); return; }
  const pl = p.homePlot && MAPS.town.plots.find((x) => x.id === p.homePlot);
  const [x, y] = pl ? [pl.door[0] + 0.5, pl.door[1] + 0.5] : [MAPS.town.spawn[0] + 0.5, MAPS.town.spawn[1] + 0.5];
  enterZone(p, 'town', x, y);
  send(p, { t: 'toast', text: pl ? 'You wake up at home.' : 'You wake up in the town plaza.' });
  send(p, meMsg(p));
}

// ---------- messages ----------
function onMessage(p, raw) {
  const now = Date.now();
  // rate limit: 40 messages / second burst bucket
  p.bucket = Math.min(40, (p.bucket ?? 40) + (now - (p.bucketAt || now)) * 0.03); p.bucketAt = now;
  if (p.bucket < 1) return; p.bucket -= 1;
  if (raw.length > 2000) return;
  let msg; try { msg = JSON.parse(raw); } catch { return; }
  if (!msg || typeof msg.t !== 'string' || !p.inst) return;
  // economy/law actions hit the database: at most one every 250 ms per player (on top of the 40 msg/s bucket)
  if (['shop', 'land', 'bank', 'fine', 'bounty', 'plot'].includes(msg.t)) { if ((p.econMsgAt || 0) > now) return send(p, { t: 'toast', text: 'Slow down a little.' }); p.econMsgAt = now + 250; }
  switch (msg.t) {
    case 'in': { const x = Number(msg.x), y = Number(msg.y); if (Number.isFinite(x) && Number.isFinite(y)) { p.input = { x: L.clamp(x, -1, 1), y: L.clamp(y, -1, 1) }; p.inputAt = now; } break; }
    case 'pos': break; // positions from clients are never accepted (server authoritative)
    case 'skill': useSkill(p, Math.floor(Number(msg.s)), typeof msg.target === 'string' ? msg.target : null); break;
    case 'gather': if (!jailed(p)) gather(p, String(msg.id)); break;
    case 'touch': if (!jailed(p)) touchObj(p, String(msg.id)); break;
    case 'buy': buy(p, String(msg.item), Number(msg.n) || 1, !!msg.caravan); break;
    case 'sell': sell(p, String(msg.item), Number(msg.n) || 1); break;
    case 'craft': doCraft(p, String(msg.bp)); break;
    case 'use': if (!p.busy) useItem(p, String(msg.item)); break;
    case 'home': if (!p.busy) homeMove(p, msg.op === 'withdraw' ? 'withdraw' : 'deposit', String(msg.item), Number(msg.n) || 1); break;
    case 'plot': if (!jailed(p) && !p.busy) plotOp(p, msg); break;
    case 'shop': if (!jailed(p) || msg.op === 'list') shopOp(p, msg).catch((e) => send(p, { t: 'toast', text: e.message })); break;
    case 'land': if (!jailed(p) || msg.op === 'list') landOp(p, msg).catch((e) => send(p, { t: 'toast', text: e.message })); break;
    case 'trade': if (!jailed(p)) tradeOp(p, msg); break;
    case 'gear': gearSrv.op(p, msg); break;
    case 'steal': steal(p, String(msg.id || '')); break;
    case 'bank': if (!jailed(p)) bankOp(p, msg); break;
    case 'fine': payFine(p); break;
    case 'bounty': if (nearNpc(p, 'bounty')) bountyMsg(p).then((m) => send(p, m)); break;
    case 'talk': {
      if (jailed(p)) return send(p, { t: 'toast', text: 'You are in jail.' });
      const npc = p.inst.map.npcs.find((n) => n.id === msg.npc);
      if (!npc || Math.hypot(npc.x + 0.5 - p.x, npc.y + 0.5 - p.y) > 2.6) return;
      const greet = npc.role === 'quests' ? G.ORIGINS[p.ch.origin].greet : null;
      const say = W.greeting(npc.role, st(p));
      if (W.refuses(st(p), npc.role)) { send(p, { t: 'panel', panel: 'refused', npc: npc.name, greet: say }); break; }
      if (npc.role === 'shop') send(p, { t: 'panel', panel: 'shop', greet: say, items: Object.entries(G.SHOP).map(([k, v]) => ({ id: k, price: npcPrice(p, v) })), sell: sellList(p) });
      else if (npc.role === 'market') { shopsMsg(p).then((m) => { send(p, m); send(p, { t: 'panel', panel: 'market', greet: say }); }); }
      else if (npc.role === 'bounty') { bountyMsg(p).then((m) => send(p, { ...m, greet: say })); }
      else if (npc.role === 'bank') send(p, { t: 'panel', panel: 'bank', greet: say });
      else if (npc.role === 'craft') send(p, { t: 'panel', panel: 'craft' });
      else if (npc.role === 'property') plotsMsg(p.ch.userId).then((m) => { send(p, m); send(p, { t: 'panel', panel: 'property' }); });
      else send(p, { t: 'panel', panel: 'quests', greet: say || greet });
      break;
    }
    case 'chat': {
      const text = String(msg.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 140);
      if (!text) return;
      p.chatTimes = (p.chatTimes || []).filter((t) => t > now - 30000);
      if (p.chatTimes.length >= 8 || now - (p.chatTimes[p.chatTimes.length - 1] || 0) < 900) return send(p, { t: 'toast', text: 'Slow down a little.' });
      p.chatTimes.push(now);
      if (text.startsWith('/p ') && p.party) { for (const m of p.party.members) send(m, { t: 'chat', id: p.id, name: p.ch.name, text: text.slice(3), party: true }); }
      else bcast(p.inst, { t: 'chat', id: p.id, name: p.ch.name, text });
      break;
    }
    case 'party-invite': partyInvite(p, String(msg.id)); break;
    case 'party-accept': partyAccept(p, String(msg.from)); break;
    case 'party-leave': partyLeave(p); break;
    case 'intro-done': p.ch.introDone = true; dirty(p); gearSrv.welcome(p); break;
    case 'ping': send(p, { t: 'pong', c: msg.c, s: now }); break;
  }
}

// ---------- armory (gear, talents, familiars; in-game gold only) ----------
const gearSrv = require('./game/gear-server').make({ send, meMsg: (p) => meMsg(p), dirty, saveNow, recalc, bcast, nearNpc, nearHome, nearOwnBuilding, jailed, st,
  priceMult: (p) => L.buyPrice(p.ch, 1000) / 1000 * W.priceMult(st(p), townDamagedUntil > Date.now()) });

// ---------- connection ----------
async function onConnection(ws, req, user) {
  const ch = await store.getChar(user.id).catch(() => null);
  if (!ch || !ch.created) { ws.send(JSON.stringify({ t: 'need-character' })); ws.close(); return; }
  const old = online.get(user.id);
  if (old) { try { old.ws.send(JSON.stringify({ t: 'kicked', text: 'You logged in somewhere else.' })); old.ws.close(); } catch {} await disconnect(old); }
  const p = { id: 'p' + user.id, ws, ch, cd: {}, input: { x: 0, y: 0 }, inputAt: 0, dir: 1, nextPersonalAt: Date.now() + rnd(60000, 150000) };
  online.set(user.id, p);
  recalc(p);
  if (ch.hp != null && ch.hp > 0) p.hp = Math.min(ch.hp, p.stats.hp); else p.hp = p.stats.hp;
  p.tokensToday = await store.tokensToday(user.id).catch(() => 0);
  await refreshHome(p);
  let m = MAPS[ch.zone] ? ch.zone : 'town';
  let { x, y } = ch;
  if (!MAPS[m] || L.blocked(MAPS[m], x, y)) { x = MAPS[m].spawn[0] + 0.5; y = MAPS[m].spawn[1] + 0.5; }
  if (jailed(p)) { m = 'town'; [x, y] = MAPS.town.jail.cell; }
  ensureDay(p);
  send(p, meMsg(p));
  await enterZone(p, m, x, y);
  if (!ch.introDone) send(p, { t: 'intro', origin: ch.origin });
  else gearSrv.welcome(p);
  ws.on('message', (raw) => { try { onMessage(p, String(raw)); } catch (e) { console.error('game msg failed:', e.message); } });
  ws.on('close', () => disconnect(p));
}
async function disconnect(p) {
  if (p.gone) return; p.gone = true;
  if (p.trade) cancelTrade(p.trade, `${p.ch.name} left.`);
  if (p.busy) await p.busy.catch(() => {});
  partyLeave(p);
  leaveZone(p);
  if (online.get(p.ch.userId) === p) online.delete(p.ch.userId);
  await saveNow(p);
}

let timers = [];
function attach(server, opts = {}) {
  hooks = { ...hooks, ...opts };
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  // The app's own WebSocketServer (/ws) rejects any other path, so route /game-ws here first and pass the rest on.
  const others = server.listeners('upgrade');
  server.removeAllListeners('upgrade');
  server.on('upgrade', (req, socket, head) => {
    const path = (req.url || '').split('?')[0];
    if (path !== '/game-ws') { for (const l of others) l.call(server, req, socket, head); return; }
    Promise.resolve(opts.userFromReq ? opts.userFromReq(req) : null).then((user) => {
      wss.handleUpgrade(req, socket, head, (ws) => {
        if (!user) { ws.send(JSON.stringify({ t: 'login-required' })); ws.close(); return; }
        onConnection(ws, req, user).catch((e) => { console.error('game connect failed:', e.message); try { ws.close(); } catch {} });
      });
    }).catch(() => socket.destroy());
  });
  store.init().catch((e) => console.error('game tables failed:', e.message));
  timers.push(setInterval(tick, TICK_MS));
  timers.push(setInterval(() => { for (const p of online.values()) if (p.dirty) saveNow(p); }, SAVE_MS));
  store.init().then(() => Promise.all([refreshShops(), refreshLand()])).catch(() => {});
  timers.push(setInterval(() => lawMinute(Date.now()), 60000));
  timers.push(setInterval(() => { E.sweepShops().then((r) => { for (const x of r) { const o = online.get(x.ownerId); if (o) sys(o, 'Shop Repossessed', 'Your stall\'s upkeep went unpaid too long. Your stock and till are waiting at the Market Board (claims).', {}); } if (r.length) broadcastShops(); else refreshShops(); }).catch(() => {});
    E.sweepLand().then((r) => { for (const x of r) { const o = online.get(x.ownerId); if (o) sys(o, 'Land Seized', `${x.name} was seized for unpaid taxes.`, {}); } refreshLand(); }).catch(() => {}); }, 60000));
  timers.push(setInterval(() => { store.sweepRentals().then(async (ids) => { if (ids.length) { for (const p of online.values()) await refreshHome(p); await broadcastPlots(); } }).catch(() => {}); }, 60000));
  timers.forEach((t) => t.unref && t.unref());
  return wss;
}
function stop() { timers.forEach(clearInterval); timers = []; }

// _internal: used by the tests to set up scenes (teleport, grant XP, trigger events).
const partyInviteById = (fromUid, toUid) => { const a = online.get(fromUid), b = online.get(toUid); if (a && b) partyInvite(a, b.id); };
module.exports = { attach, stop, _internal: { instances, online, instanceFor, startWorldEvent, endWorldEvent, startPersonal, MAPS, tick, commitCrime, arrest, lawMinute, deed, refreshLand, refreshShops, broadcastLand, broadcastShops, checkRaidDone,
  get townDamagedUntil() { return townDamagedUntil; }, set townDamagedUntil(v) { townDamagedUntil = v; },
  enter: enterZone, gainXp, recalc: (p) => { recalc(p); send(p, meMsg(p)); }, sendMe: (p) => send(p, meMsg(p)), partyInviteById } };
