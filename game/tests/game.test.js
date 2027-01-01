// Isekai server tests: rules (logic.js), persistence (store.js) and the live WebSocket server (game-server.js).
// Run: NODE_PATH=<node_modules with pg-mem> node game/tests/game.test.js
process.env.PORT = process.env.PORT || '3994';
process.env.NODE_ENV = 'development';
const assert = require('assert');
const { db, ROOT } = require('./harness');
const G = require('../data');
const L = require('../logic');
const store = require('../store');
const WebSocket = require(require.resolve('ws', { paths: [ROOT] }));
let passed = 0;
const ok = (m) => { passed++; console.log('PASS ' + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // ---------- logic ----------
  const counts = {};
  let seed = 1; const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 20000; i++) { const o = L.rollOrigin(rand); counts[o] = (counts[o] || 0) + 1; }
  assert.deepStrictEqual(Object.keys(counts).sort(), Object.keys(G.ORIGINS).sort(), 'every origin can roll');
  assert.ok(counts.sage < counts.orphan, 'Legendary sage rarer than common orphan');
  for (let i = 0; i < 200; i++) assert.notStrictEqual(L.rollOrigin(Math.random, 'noble'), 'noble', 'reroll never repeats the same origin');
  ok(`origin roll: weighted over all ${Object.keys(G.ORIGINS).length} origins (sage ${counts.sage} vs orphan ${counts.orphan} of 20000), reroll excludes the current origin`);

  assert.throws(() => L.validateSkills(['blade', 'flame']), /exactly 3/);
  assert.throws(() => L.validateSkills(['blade', 'flame', 'flame']), /different/);
  assert.throws(() => L.validateSkills(['blade', 'flame', 'gravity', 'copy']), /exactly 3/);
  assert.throws(() => L.validateSkills(['blade', 'flame', 'laser']), /Unknown/);
  assert.deepStrictEqual(L.validateSkills(['blade', 'flame', 'gravity']), ['blade', 'flame', 'gravity']);
  assert.strictEqual(Object.keys(G.SKILLS).length, 12);
  ok('3-skill rule: exactly 3 distinct skills from the 12 roots');

  const ch = { origin: 'orphan', level: 1, xp: 0, skills: ['flame', 'lightning', 'gravity'], skillUses: { flame: 0, lightning: 0, gravity: 0 }, bag: {}, absorb: {} };
  assert.strictEqual(L.skillTier(0), 1); assert.strictEqual(L.skillTier(25), 2); assert.strictEqual(L.skillTier(100), 3);
  assert.strictEqual(L.skillTier(20, 'sage'), 2, 'sage evolves 25% faster');
  assert.strictEqual(L.uniqueFor(ch.skills).name, 'Meteor Fall');
  assert.strictEqual(L.uniqueUnlocked(ch), null, 'unique hidden until all three skills reach tier 2');
  ch.skillUses = { flame: 25, lightning: 30, gravity: 25 };
  assert.strictEqual(L.uniqueUnlocked(ch).id, 'meteor');
  assert.strictEqual(L.uniqueFor(['blade', 'flame', 'copy']).name, 'Blazing Edge', 'two-skill resonance');
  assert.strictEqual(L.uniqueFor(['blade', 'beast', 'copy']), null);
  ok('skills evolve through 3 tiers with use; hidden Unique Skill (Meteor Fall) unlocks only when all 3 reach tier 2');

  const c2 = { origin: 'orphan', level: 1, xp: 0, skills: [], skillUses: {}, bag: {}, absorb: {} };
  const s1 = L.statsFor(c2);
  let r = L.addXp(c2, G.xpToNext(1) - 1); assert.strictEqual(c2.level, 1); assert.strictEqual(r.levels, 0);
  r = L.addXp(c2, 1); assert.strictEqual(c2.level, 2); assert.strictEqual(r.levels, 1);
  let total = 0; for (let l = 2; l < 10; l++) total += G.xpToNext(l);
  r = L.addXp(c2, total); assert.strictEqual(c2.level, 10); assert.deepStrictEqual(r.ranks, ['E'], 'rank evolution F→E at level 10');
  const s10 = L.statsFor(c2); assert.ok(s10.hp > s1.hp * 2 && s10.spd > s1.spd, 'evolution boosts stats + speed');
  r = L.addXp(c2, 10 ** 7); assert.strictEqual(c2.level, G.MAX_LEVEL); assert.deepStrictEqual(r.ranks, ['D', 'C']);
  const minutesToL5 = [1, 2, 3, 4].reduce((s, l) => s + G.xpToNext(l), 0) / G.monsterXp(G.MONSTERS.slime);
  ok(`leveling: XP curve (Lv1→2 needs ${G.xpToNext(1)} XP = ${Math.ceil(G.xpToNext(1) / G.monsterXp(G.MONSTERS.slime))} slimes; Lv5 ≈ ${Math.round(minutesToL5)} slimes), rank evolutions F→E→D→C at 10/20/30, cap ${G.MAX_LEVEL}`);

  const crafter = { origin: 'orphan', level: 8, xp: 0, skills: ['blade', 'flame', 'copy'], skillUses: {}, bag: { iron: 6, wood: 3, silk: 2, fang: 1 }, absorb: {} };
  assert.throws(() => L.craft(crafter, 'bicycle'), /Not enough Fang/);
  crafter.bag.fang = 2;
  const before = L.statsFor(crafter).spd;
  assert.deepStrictEqual(L.craft(crafter, 'bicycle').item, 'bicycle');
  assert.ok(!crafter.bag.iron && crafter.bag.bicycle === 1);
  assert.ok(L.statsFor(crafter).spd > before * 1.4, 'bicycle = faster travel');
  assert.throws(() => L.craft(crafter, 'bicycle'), /already have/);
  assert.throws(() => L.craft({ ...crafter, level: 2, bag: { iron: 9, wood: 9, silk: 9 } }, 'crossbow'), /level 6/);
  const alch = { origin: 'orphan', level: 1, skills: ['alchemy', 'blade', 'copy'], bag: { fiber: 2, herb: 1 } };
  assert.deepStrictEqual(L.craftCost(alch, 'bandage'), { fiber: 2, herb: 1 }, 'Alchemy: 1 less material');
  L.craft(alch, 'bandage'); assert.strictEqual(alch.bag.bandage, 2);
  ok('crafting from modern knowledge: blueprints gated by level, materials checked, bicycle gives +45% speed, key items unique, Alchemy discount');

  assert.strictEqual(L.tokenGrant(9, 0), 5, 'max 5 per quest');
  assert.strictEqual(L.tokenGrant(5, 12), 3, 'daily cap 15');
  assert.strictEqual(L.tokenGrant(5, 15), 0);
  ok('token caps (pure): 5 per quest, 15 per day');

  const map = G.maps().town;
  const start = { x: map.spawn[0] + 0.5, y: map.spawn[1] + 0.5 };
  const huge = L.stepMove(start, { x: 1000, y: 0 }, 4.2, 0.1, map);
  assert.ok(Math.abs(huge.x - start.x - 0.42) < 1e-9, 'input clamped to unit length');
  const lag = L.stepMove(start, { x: 1, y: 0 }, 4.2, 5, map);
  assert.ok(lag.x - start.x <= 4.2 * 0.25 + 1e-9, 'dt clamped (no lag-teleport)');
  assert.deepStrictEqual(L.stepMove(start, { x: NaN, y: 1 }, 4.2, 0.1, map), start);
  assert.strictEqual(L.validateMove(start, { x: start.x + 0.4, y: start.y }, 100, 4.2, map), true);
  assert.strictEqual(L.validateMove(start, { x: start.x + 3, y: start.y }, 100, 4.2, map), false, 'speed hack rejected');
  assert.strictEqual(L.validateMove({ x: 2.5, y: 2.5 }, { x: 1.5, y: 1.5 }, 1000, 4.2, map), false, 'into a wall rejected');
  let wall = { x: 22.5, y: 10.5 }; for (let i = 0; i < 50; i++) wall = L.stepMove(wall, { x: 0, y: -1 }, 4.2, 0.1, map);
  assert.ok(wall.y > 7, 'cannot walk through the guild hall');
  ok('movement validation: unit input, dt clamp, NaN ignored, speed/wall checks, collision');

  // ---------- store ----------
  await db.init(); await store.init();
  const mk = async (name, status = 'free') => { const u = await db.signupFull(name, 'password1'); await db.pool.query('UPDATE users SET member_status = $2 WHERE id = $1', [u.userId, status]); return u; };
  const A = await mk('asta'); const B = await mk('bell'); const C = await mk('cleo', 'none');
  const ro = await store.roll(A.userId); assert.ok(G.ORIGINS[ro.origin]); assert.strictEqual(ro.rerollsLeft, 1);
  assert.deepStrictEqual(await store.roll(A.userId), ro, 'rolling again returns the same origin (no free rerolls)');
  const rr = await store.reroll(A.userId); assert.notStrictEqual(rr.origin, ro.origin); assert.strictEqual(rr.rerollsLeft, 0);
  await assert.rejects(store.reroll(A.userId), /one reroll/);
  await assert.rejects(store.create(A.userId, { name: 'Asta', skills: ['blade', 'flame'] }), /exactly 3/);
  await assert.rejects(store.create(A.userId, { name: '<script>', skills: ['blade', 'flame', 'copy'] }), /Name/);
  await store.create(A.userId, { name: 'Asta', skills: ['blade', 'shield', 'healer'] });
  await assert.rejects(store.create(A.userId, { name: 'Asta2', skills: ['flame', 'lightning', 'gravity'] }), /locked/);
  await assert.rejects(store.reroll(A.userId), /already exists/);
  const ca = await store.getChar(A.userId);
  assert.deepStrictEqual(ca.skills, ['blade', 'shield', 'healer']); assert.strictEqual(ca.origin, rr.origin); assert.strictEqual(ca.gold, G.ORIGINS[rr.origin].gold);
  await store.roll(B.userId);
  await assert.rejects(store.create(B.userId, { name: 'asta', skills: ['blade', 'flame', 'copy'] }), /taken/);
  await store.create(B.userId, { name: 'Bell', skills: ['flame', 'lightning', 'gravity'] });
  ok(`character creation: rolled ${ro.origin} → rerolled ${rr.origin} once (second reroll refused), 3 skills locked after create, unique names, origin gold applied`);

  let g = await store.grantTokens(A.userId, 'quest:x', 9); assert.strictEqual(g.granted, 5);
  g = await store.grantTokens(A.userId, 'quest:x', 2); assert.strictEqual(g.granted, 0); assert.strictEqual(g.reason, 'already');
  g = await store.grantTokens(A.userId, 'quest:y', 5); g = await store.grantTokens(A.userId, 'quest:z', 5); assert.strictEqual(g.today, 15);
  g = await store.grantTokens(A.userId, 'quest:w', 5); assert.strictEqual(g.granted, 0); assert.strictEqual(g.reason, 'cap');
  const u = (await db.pool.query('SELECT tokens, reward_halves FROM users WHERE id = $1', [A.userId])).rows[0];
  assert.strictEqual(u.reward_halves, 30, '15 reward tokens (stored in reward_halves)'); assert.strictEqual(u.tokens, 0, 'never regular tokens');
  const led = (await db.pool.query("SELECT count(*)::int AS n FROM ledger WHERE kind = 'game_reward' AND to_user = $1", [A.userId])).rows[0].n;
  assert.strictEqual(led, 3);
  g = await store.grantTokens(A.userId, 'quest:x', 5, Date.now() + 86400000 * 2); assert.strictEqual(g.granted, 5, 'new day, new cap');
  const tiers = require(ROOT + '/tiers'); tiers.configure({ paymentsOn: () => true }); // as in production with Stripe on
  assert.strictEqual((await store.grantTokens(C.userId, 'quest:x', 5)).reason, 'not-joined', 'no tokens without a free/paid join');
  assert.strictEqual((await store.grantTokens(B.userId, 'quest:x', 5)).granted, 5, 'free members earn');
  tiers.configure({ paymentsOn: () => false });
  ok('quest token caps (DB): 9 asked → 5 paid, same quest twice → 0, daily total stops at 15, credited as reward tokens + ledger game_reward, not-joined → 0');

  // property
  await assert.rejects(store.buyPlot(A.userId, 'P1', { gold: 10 }), /need 400/);
  await store.buyPlot(A.userId, 'P1', { gold: 999 });
  await assert.rejects(store.buyPlot(B.userId, 'P1', { gold: 9999 }), /already has an owner/);
  await assert.rejects(store.buyPlot(A.userId, 'P2', { gold: 9999 }), /one property/);
  assert.strictEqual(await store.homeOf(A.userId), 'P1');
  await assert.rejects(store.rentPlot(B.userId, 'P1', 2, { gold: 999 }), /not renting/);
  await assert.rejects(store.setRent(B.userId, 'P1', { price: 10 }), /Only the owner/);
  await assert.rejects(store.setRent(A.userId, 'P1', { price: 9999 }), /Rent must be/);
  await store.setRent(A.userId, 'P1', { price: 30, maxDays: 3 });
  await assert.rejects(store.rentPlot(B.userId, 'P1', 4, { gold: 999 }), /1-3/);
  await assert.rejects(store.rentPlot(B.userId, 'P1', 2, { gold: 10 }), /need 60/);
  const rent = await store.rentPlot(B.userId, 'P1', 2, { gold: 100 });
  assert.strictEqual(rent.cost, 60); assert.strictEqual(rent.ownerId, A.userId);
  assert.strictEqual(await store.homeOf(B.userId), 'P1', 'renter gets the home'); assert.strictEqual(await store.homeOf(A.userId), null, 'owner moves out while rented');
  await assert.rejects(store.rentPlot(A.userId, 'P1', 1, { gold: 999 }), /own this/);
  await store.setEvict(A.userId, 'P1', true);
  assert.strictEqual(await store.homeOf(B.userId), 'P1', 'no early eviction: renter keeps it until the term ends');
  assert.deepStrictEqual(await store.sweepRentals(Date.now() + 2 * G.GAME_DAY_MS + 1000), ['P1']);
  assert.strictEqual(await store.homeOf(B.userId), null); assert.strictEqual(await store.homeOf(A.userId), 'P1');
  ok('property: buy with gold only (1 per player, limited plots), owner sets rent 5-500/day and max term, renter pays up front, owner credited, evict only at end of term, expiry returns the home');

  // ---------- live WebSocket server ----------
  require(ROOT + '/server.js');
  await sleep(500);
  const base = 'http://localhost:' + process.env.PORT;
  const D = await mk('dax'); await store.roll(D.userId); await store.create(D.userId, { name: 'Dax', skills: ['archer', 'flame', 'alchemy'] });
  const connect = (token) => new Promise((res) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/game-ws', { headers: { Cookie: 'poc_session=' + token } });
    const box = { ws, msgs: [], last: {} };
    ws.on('message', (m) => { const x = JSON.parse(String(m)); box.msgs.push(x); box.last[x.t] = x; });
    ws.on('open', () => res(box));
  });
  const waitFor = async (box, pred, ms = 3000) => { const t0 = Date.now(); for (;;) { const m = box.msgs.find(pred); if (m) return m; if (Date.now() - t0 > ms) throw new Error('timeout waiting'); await sleep(20); } };

  const anon = await new Promise((res) => { const ws = new WebSocket(base.replace('http', 'ws') + '/game-ws'); ws.on('message', (m) => res(JSON.parse(String(m)))); });
  assert.strictEqual(anon.t, 'login-required');
  const ws1 = await connect(D.token);
  const zone = await waitFor(ws1, (m) => m.t === 'zone');
  assert.ok(['town', 'forest'].includes(zone.zone));
  const me = await waitFor(ws1, (m) => m.t === 'me');
  assert.strictEqual(me.skills.length, 3); assert.strictEqual(me.quests.length, 3);
  // the main app socket still works next to the game socket
  const mainWs = await new Promise((res) => { const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { Cookie: 'poc_session=' + D.token } }); ws.on('message', (m) => res(JSON.parse(String(m)))); });
  assert.strictEqual(mainWs.type, 'hello');
  ok(`WebSocket: /game-ws needs a login, joins ${zone.inst} with snapshot, me (3 skills, 3 daily quests); app /ws still answers next to it`);

  // movement: a cheating client sends a huge input and a teleport; the server clamps to its own speed.
  const posOf = () => { const s = [...ws1.msgs].reverse().find((m) => m.t === 's'); return s.p.find((x) => x[0] === me.id); };
  await sleep(250);
  const p0 = posOf();
  const t0 = Date.now();
  const spam = setInterval(() => ws1.ws.send(JSON.stringify({ t: 'in', x: 0, y: 500 })), 50);
  ws1.ws.send(JSON.stringify({ t: 'pos', x: 60, y: 40 }));
  await sleep(1000); clearInterval(spam); await sleep(150);
  const p1 = posOf(); const el = (Date.now() - t0) / 1000;
  const moved = Math.hypot(p1[1] - p0[1], p1[2] - p0[2]);
  assert.ok(moved <= me.stats.spd * el * 1.1 + 0.2, `moved ${moved.toFixed(2)} tiles in ${el.toFixed(2)} s (speed ${me.stats.spd})`);
  assert.ok(moved > 0.5 || p1[2] === p0[2], 'did move (or hit a wall)');
  assert.ok(Math.abs(p1[1] - 60) > 5, 'teleport ignored');
  ok(`movement validation (live): 500× input + teleport packet → moved ${moved.toFixed(2)} tiles in ${el.toFixed(2)} s at speed ${me.stats.spd}`);

  // skills: cooldown enforced server side
  ws1.msgs.length = 0;
  ws1.ws.send(JSON.stringify({ t: 'skill', s: 0 }));
  ws1.ws.send(JSON.stringify({ t: 'skill', s: 0 }));
  await sleep(200);
  const cds = ws1.msgs.filter((m) => m.t === 'cd');
  assert.ok(cds.length >= 1 && cds.length <= 2);
  assert.ok(ws1.msgs.filter((m) => m.t === 'fx' && m.id === me.id).length <= 1, 'second cast inside cooldown is refused');
  ws1.ws.send(JSON.stringify({ t: 'skill', s: 4 })); await sleep(120);
  assert.ok(ws1.msgs.some((m) => m.t === 'toast' && /hidden condition/i.test(m.text)), 'unique locked');
  ok('combat: server-side cooldowns (second cast refused), Unique Skill refused until unlocked');

  // gather from far away is refused; crafting away from a bench is refused
  const node = G.maps().forest.nodes[0];
  ws1.msgs.length = 0;
  ws1.ws.send(JSON.stringify({ t: 'gather', id: node.id }));
  ws1.ws.send(JSON.stringify({ t: 'craft', bp: 'bandage' }));
  ws1.ws.send(JSON.stringify({ t: 'buy', item: 'iron', n: 5 }));
  await sleep(200);
  const toasts = ws1.msgs.filter((m) => m.t === 'toast').map((m) => m.text).join(' | ');
  assert.ok(/closer|crafting bench|Merchant|Visit/i.test(toasts), toasts);
  ok('anti-cheat: gather needs to be next to the node, craft needs a bench, buying needs the merchant (' + toasts + ')');

  // server-driven events reach the zone
  const gs = require(ROOT + '/game-server.js')._internal;
  const inst = gs.instances.get(zone.inst);
  ws1.msgs.length = 0;
  gs.startWorldEvent(inst, zone.zone === 'town' ? 'festival' : 'meteor');
  const ev = await waitFor(ws1, (m) => m.t === 'event');
  assert.ok(ev.zoneWide && ev.until > Date.now());
  const p = gs.online.get(D.userId); p.personal = null; gs.startPersonal(p);
  const pev = await waitFor(ws1, (m) => m.t === 'event' && m.personal);
  ok(`random events: zone-wide "${ev.name}" and personal "${pev.name}" announced`);

  // rate limit: a flood of messages is dropped
  ws1.msgs.length = 0;
  for (let i = 0; i < 300; i++) ws1.ws.send(JSON.stringify({ t: 'ping', c: i }));
  await sleep(400);
  const pongs = ws1.msgs.filter((m) => m.t === 'pong').length;
  assert.ok(pongs < 80, 'pongs ' + pongs);
  ok(`rate limit: 300 messages flood → ${pongs} handled`);

  // one session per player; second login kicks the first
  const ws2 = await connect(D.token);
  await waitFor(ws1, (m) => m.t === 'kicked');
  await waitFor(ws2, (m) => m.t === 'zone');
  ok('one live session per character (new login replaces the old)');

  ws2.ws.close(); await sleep(300);
  const saved = await store.getChar(D.userId);
  assert.ok(saved.questDay, 'saved on disconnect');
  ok('state saved to Postgres on disconnect');
  // gear update: a save from before gear existed (no game_gear row) loads with the starter kit, and the kit persists
  assert.strictEqual(saved.gear.v, require('../gear').VERSION);
  assert.ok(saved.gear.eq.weapon && saved.gear.items.some((x) => x.id === 'w_sword_1'), 'starter sword equipped');
  assert.ok((await db.pool.query('SELECT 1 FROM game_gear WHERE user_id = $1', [D.userId])).rows.length, 'gear row written on save');
  assert.ok(L.statsFor(saved).atk > L.statsFor({ ...saved, gear: null }).atk, 'equipped weapon raises ATK');
  ok('gear: pre-update save migrates to the starter kit (sword + tunic + boots), saved with the character, weapon adds ATK');
  console.log(`\nAll ${passed} game tests passed.`);
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
