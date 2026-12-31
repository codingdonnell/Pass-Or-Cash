// Isekai mini-MMO: real-time game server on its own WebSocket path (/game-ws), sharing the app's HTTP server.
// Server authoritative at 10 Hz: clients send only inputs (a direction, a skill slot, "gather this"), the server moves
// everyone, resolves combat, drops, XP, quests, events and property, and broadcasts compact snapshots per zone instance.
// Zone instances hold at most 50 players (G.ZONE_CAP); a new instance opens when one is full.
const { WebSocketServer } = require('ws');
const G = require('./game/data');
const L = require('./game/logic');
const store = require('./game/store');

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
let hooks = { notify: () => {} };

class Instance {
  constructor(zone, n) {
    this.id = zone + '#' + n; this.zone = zone; this.map = MAPS[zone];
    this.players = new Map(); this.monsters = new Map(); this.objs = new Map(); // objs: event props (caravan, meteor, lost traveler, chest)
    this.nodeCd = new Map(); // node id -> ready-at
    this.event = null; this.nextEventAt = Date.now() + rnd(...G.WORLD_EVENT_EVERY) * (zone === 'town' ? 1 : 0.8);
    this.bossDeadUntil = 0;
    for (const a of this.map.spawnAreas) for (let i = 0; i < a.n; i++) this.spawnMonster(a.kinds[i % a.kinds.length], a);
    if (this.map.bossSpot) this.spawnBoss();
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
    bike: L.has(p.ch, 'bicycle'), party: p.party ? p.party.id : null };
}
function monEnt(m) { return { id: m.id, k: 'm', kind: m.kind, name: m.def.name + (m.boss ? '' : ` Lv${m.lvl}`), sprite: m.def.sprite, x: r2(m.x), y: r2(m.y), hp: m.hp, maxhp: m.maxhp, boss: !!m.boss, owner: m.owner || null, ev: m.ev || null, scale: m.def.scale || 1 }; }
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
    buffs: { xpUntil: ch.buffs?.xpUntil || 0 }, festivalUntil };
}
function dirty(p) { p.dirty = true; }
async function saveNow(p) { p.dirty = false; try { p.ch.x = p.x; p.ch.y = p.y; p.ch.hp = p.hp; p.ch.zone = p.inst ? p.inst.zone : p.ch.zone; await store.save(p.ch); } catch (e) { console.error('game save failed:', e.message); p.dirty = true; } }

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
  p.ch.questsDone.push(q.id);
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
function enemiesNear(inst, p, x, y, r) { const out = []; for (const m of inst.monsters.values()) if (m.hp > 0 && visibleTo(m, p) && Math.hypot(m.x - x, m.y - y) <= r) out.push(m); return out; }
function nearestEnemy(inst, p, r, prefer) {
  if (prefer) { const m = inst.monsters.get(prefer); if (m && m.hp > 0 && visibleTo(m, p) && dist(m, p) <= r) return m; }
  let best = null, bd = r;
  for (const m of inst.monsters.values()) { if (m.hp <= 0 || !visibleTo(m, p)) continue; const d = dist(m, p); if (d <= bd) { bd = d; best = m; } }
  return best;
}
function hit(p, m, power, opts = {}) {
  if (!m || m.hp <= 0) return 0;
  const crit = opts.crit || Math.random() < L.critChance(p.stats.luck);
  const dmg = L.damage(p.stats.atk * p.stats.skillPower, m.def.def, power, { crit });
  m.hp = Math.max(0, m.hp - dmg);
  m.dmgBy.set(p.id, (m.dmgBy.get(p.id) || 0) + dmg);
  if (!m.target || m.boss) m.target = m.target || p.id;
  bcast(p.inst, { t: 'hit', id: m.id, by: p.id, dmg, crit, hp: m.hp });
  if (m.hp <= 0) killed(p.inst, m, p);
  return dmg;
}
function killed(inst, m, killer) {
  inst.monsters.delete(m.id);
  bcast(inst, { t: 'die', id: m.id });
  const def = m.def;
  const contributors = m.boss ? [...m.dmgBy.keys()].map((id) => [...inst.players.values()].find((p) => p.id === id)).filter(Boolean) : [killer];
  for (const p of contributors) {
    if (!p || !inst.players.has(p.ch.userId)) continue;
    let xp = m.ev === 'duel' ? 0 : G.monsterXp(def) * (m.ev === 'stampede' ? 2 : 1);
    const gold = G.monsterGold(def) + (m.boss ? 100 : 0);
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
  if (slot === 0) { key = 'basic'; def = L.has(p.ch, 'crossbow') ? { ...G.BASIC, kind: 'bolt', range: 5 } : G.BASIC; }
  else if (slot >= 1 && slot <= 3) { key = p.ch.skills[slot - 1]; def = G.SKILLS[key]; tier = L.skillTier(p.ch.skillUses[key], p.ch.origin); }
  else if (slot === 4) { uniq = L.uniqueUnlocked(p.ch); if (!uniq) return send(p, { t: 'toast', text: 'A hidden condition has not been met yet…' }); key = 'unique'; def = { ...uniq, range: uniq.radius, cd: G.UNIQUE_CD }; }
  else return;
  const cd = Math.round(def.cd * (G.TIER_CD[tier - 1] || 1));
  if ((p.cd[key] || 0) > now) return send(p, { t: 'cd', slot, until: p.cd[key] });
  const power = def.power * (G.TIER_POWER[tier - 1] || 1);
  const inst = p.inst;
  let kind = def.kind, used = false, fx = { t: 'fx', fx: 'skill', id: p.id, skill: key === 'basic' ? 'basic' : key, kind, tier, x: r2(p.x), y: r2(p.y) };
  if (kind === 'copy') {
    // Copy: repeat the last major skill another player used within 8 tiles in the last 10 s; else mimic the target's attack.
    const src = inst.lastCast && inst.lastCast.at > now - 10000 && inst.lastCast.by !== p.id && Math.hypot(inst.lastCast.x - p.x, inst.lastCast.y - p.y) < 8 ? inst.lastCast.skill : null;
    if (src && G.SKILLS[src] && G.SKILLS[src].kind !== 'copy') { def = { ...G.SKILLS[src], power: G.SKILLS[src].power * 0.85 * (G.TIER_POWER[tier - 1] || 1) }; kind = def.kind; fx.copied = src; fx.kind = kind; }
    else { def = { ...def, kind: 'bolt' }; kind = 'bolt'; fx.copied = 'mimic'; }
  }
  const pw = kind === def.kind ? (def.power * (fx.copied ? 1 : (G.TIER_POWER[tier - 1] || 1))) : power;
  switch (kind) {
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
  inst.event = ev;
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
  for (const m of [...inst.monsters.values()]) if (m.evId === ev.id) { inst.monsters.delete(m.id); bcast(inst, { t: 'die', id: m.id, quiet: true }); }
  for (const o of [...inst.objs.values()]) if (o.ev === ev.id) inst.objs.delete(o.id);
  bcast(inst, { t: 'objs', objs: [...inst.objs.values()] });
  bcast(inst, { t: 'event-end', key: ev.key });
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
    send(p, { t: 'panel', panel: 'shop', caravan: true, items: Object.entries(G.CARAVAN_SHOP).map(([k, v]) => ({ id: k, price: L.buyPrice(p.ch, v) })), sell: sellList(p) });
  }
}

// ---------- gather / shop / craft / home ----------
function sellList(p) { return Object.entries(p.ch.bag).filter(([k]) => !G.ITEMS[k].key && G.ITEMS[k].sell).map(([k, n]) => ({ id: k, n, price: L.sellPrice(p.ch, k) })); }
function nearNpc(p, role) { const n = p.inst.map.npcs.find((x) => x.role === role); return n && Math.hypot(n.x + 0.5 - p.x, n.y + 0.5 - p.y) <= 2.6; }
function nearHome(p) { if (!p.homePlot || p.inst.zone !== 'town') return false; const pl = MAPS.town.plots.find((x) => x.id === p.homePlot); return pl && Math.hypot(pl.door[0] + 0.5 - p.x, pl.door[1] + 0.5 - p.y) <= 2.6; }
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
  if (!table[item]) return;
  const cost = L.buyPrice(p.ch, table[item]) * n;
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
  if (!L.takeItem(p.ch.bag, item, n)) return send(p, { t: 'toast', text: 'You don\'t have that many.' });
  const gold = L.sellPrice(p.ch, item) * n; p.ch.gold += gold;
  send(p, { t: 'toast', text: `Sold ${n} ${G.ITEMS[item].name} for ${gold} gold.` }); dirty(p); send(p, meMsg(p));
}
function doCraft(p, bp) {
  if (!nearNpc(p, 'craft') && !nearHome(p)) return send(p, { t: 'toast', text: 'You need a crafting bench: the Workshop in town, or your home.' });
  try {
    const r = L.craft(p.ch, bp);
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
    event: inst.event ? { key: inst.event.key, ...G.WORLD_EVENTS[inst.event.key], until: inst.event.until } : null, festivalUntil, bossDeadUntil: inst.bossDeadUntil });
  bcast(inst, { t: 'add', ents: [fullEnt(p)] }, p);
  if (zone === 'town') send(p, await plotsMsg(p.ch.userId));
}
function leaveZone(p) {
  const inst = p.inst; if (!inst) return;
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
      let tgt = m.target ? [...inst.players.values()].find((p) => p.id === m.target && p.hp > 0) : null;
      if (m.owner) tgt = [...inst.players.values()].find((p) => p.id === m.owner && p.hp > 0) || null;
      if (!tgt && !m.owner) {
        let bd = def.aggro;
        for (const p of inst.players.values()) { if (p.hp <= 0) continue; const ag = def.aggro * (p.ch.origin === 'goblin' && !m.boss ? 0.5 : 1); const d = dist(p, m); if (d < ag && d < bd) { bd = d; tgt = p; } }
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
    if (!inst.event && now >= inst.nextEventAt) { const keys = Object.keys(G.WORLD_EVENTS).filter((k) => G.WORLD_EVENTS[k].zone === inst.zone); startWorldEvent(inst, keys[Math.floor(Math.random() * keys.length)]); }
    if (inst.event && inst.event.key === 'festival') for (const p of inst.players.values()) eventParticipation(p, 'festival', inst.event.id);
    // snapshot (personal monsters only to their owner)
    const ps = [...inst.players.values()].map((p) => [p.id, r2(p.x), r2(p.y), p.hp, p.dir || 1, (p.guardUntil > now ? 1 : 0) | (p.pet ? 2 : 0) | (p.hp <= 0 ? 4 : 0)]);
    const all = [...inst.monsters.values()];
    for (const p of inst.players.values()) {
      const ms = []; for (const m of all) if (visibleTo(m, p)) ms.push([m.id, r2(m.x), r2(m.y), m.hp, m.target ? 1 : 0]);
      send(p, { t: 's', p: ps, m: ms, ts: now });
    }
  }
}
function playerHurt(p, raw, m) {
  if (p.hp <= 0) return;
  const now = Date.now();
  const dmg = Math.max(1, Math.round(raw * p.stats.dmgTaken * (p.guardUntil > now ? 0.5 : 1)));
  p.hp = Math.max(0, p.hp - dmg); p.hurtAt = now;
  bcast(p.inst, { t: 'hurt', id: p.id, dmg, hp: p.hp, by: m.id });
  if (p.hp <= 0) {
    p.respawnAt = now + RESPAWN_MS; p.pet = null;
    const lost = Math.min(p.ch.xp, Math.round(G.xpToNext(p.ch.level) * 0.05)); p.ch.xp -= lost;
    send(p, { t: 'dead', ms: RESPAWN_MS, lostXp: lost, home: !!p.homePlot });
    if (p.personal?.key === 'duel') endPersonal(p);
    for (const mm of p.inst.monsters.values()) if (mm.target === p.id) mm.target = null;
  }
}
function respawn(p) {
  p.hp = p.stats.hp; p.respawnAt = 0;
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
  switch (msg.t) {
    case 'in': { const x = Number(msg.x), y = Number(msg.y); if (Number.isFinite(x) && Number.isFinite(y)) { p.input = { x: L.clamp(x, -1, 1), y: L.clamp(y, -1, 1) }; p.inputAt = now; } break; }
    case 'pos': break; // positions from clients are never accepted (server authoritative)
    case 'skill': useSkill(p, Math.floor(Number(msg.s)), typeof msg.target === 'string' ? msg.target : null); break;
    case 'gather': gather(p, String(msg.id)); break;
    case 'touch': touchObj(p, String(msg.id)); break;
    case 'buy': buy(p, String(msg.item), Number(msg.n) || 1, !!msg.caravan); break;
    case 'sell': sell(p, String(msg.item), Number(msg.n) || 1); break;
    case 'craft': doCraft(p, String(msg.bp)); break;
    case 'use': useItem(p, String(msg.item)); break;
    case 'home': homeMove(p, msg.op === 'withdraw' ? 'withdraw' : 'deposit', String(msg.item), Number(msg.n) || 1); break;
    case 'plot': plotOp(p, msg); break;
    case 'talk': {
      const npc = p.inst.map.npcs.find((n) => n.id === msg.npc);
      if (!npc || Math.hypot(npc.x + 0.5 - p.x, npc.y + 0.5 - p.y) > 2.6) return;
      const greet = npc.role === 'quests' ? G.ORIGINS[p.ch.origin].greet : null;
      if (npc.role === 'shop') send(p, { t: 'panel', panel: 'shop', items: Object.entries(G.SHOP).map(([k, v]) => ({ id: k, price: L.buyPrice(p.ch, v) })), sell: sellList(p) });
      else if (npc.role === 'craft') send(p, { t: 'panel', panel: 'craft' });
      else if (npc.role === 'property') plotsMsg(p.ch.userId).then((m) => { send(p, m); send(p, { t: 'panel', panel: 'property' }); });
      else send(p, { t: 'panel', panel: 'quests', greet });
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
    case 'intro-done': p.ch.introDone = true; dirty(p); break;
    case 'ping': send(p, { t: 'pong', c: msg.c, s: now }); break;
  }
}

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
  const m = MAPS[ch.zone] ? ch.zone : 'town';
  let { x, y } = ch;
  if (!MAPS[m] || L.blocked(MAPS[m], x, y)) { x = MAPS[m].spawn[0] + 0.5; y = MAPS[m].spawn[1] + 0.5; }
  ensureDay(p);
  send(p, meMsg(p));
  await enterZone(p, m, x, y);
  if (!ch.introDone) send(p, { t: 'intro', origin: ch.origin });
  ws.on('message', (raw) => { try { onMessage(p, String(raw)); } catch (e) { console.error('game msg failed:', e.message); } });
  ws.on('close', () => disconnect(p));
}
async function disconnect(p) {
  if (p.gone) return; p.gone = true;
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
  timers.push(setInterval(() => { store.sweepRentals().then(async (ids) => { if (ids.length) { for (const p of online.values()) await refreshHome(p); await broadcastPlots(); } }).catch(() => {}); }, 60000));
  timers.forEach((t) => t.unref && t.unref());
  return wss;
}
function stop() { timers.forEach(clearInterval); timers = []; }

// _internal: used by the tests to set up scenes (teleport, grant XP, trigger events).
const partyInviteById = (fromUid, toUid) => { const a = online.get(fromUid), b = online.get(toUid); if (a && b) partyInvite(a, b.id); };
module.exports = { attach, stop, _internal: { instances, online, instanceFor, startWorldEvent, endWorldEvent, startPersonal, MAPS, tick,
  enter: enterZone, gainXp, recalc: (p) => { recalc(p); send(p, meMsg(p)); }, sendMe: (p) => send(p, meMsg(p)), partyInviteById } };
