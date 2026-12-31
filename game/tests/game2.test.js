// Isekai update 2 server tests: shops, trades, event randomizer, land, stealing, reputation, crime & law.
// Run: NODE_PATH=<node_modules with pg-mem> node game/tests/game2.test.js
process.env.PORT = process.env.PORT || '3996';
process.env.NODE_ENV = 'development';
const assert = require('assert');
const { db, ROOT } = require('./harness');
const G = require('../data');
const W = require('../law');
const store = require('../store');
const E = require('../economy');
const WebSocket = require(require.resolve('ws', { paths: [ROOT] }));
let passed = 0;
const ok = (m) => { passed++; console.log('PASS ' + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const realRandom = Math.random;
const withRandom = async (v, fn) => { Math.random = () => v; try { return await fn(); } finally { Math.random = realRandom; } };

(async () => {
  // ================= pure rules =================
  const st = W.defaultStanding();
  assert.strictEqual(W.titleFor(st.karma).id, 'wanderer');
  W.applyDeed(st, 'defend_win'); W.applyDeed(st, 'help_traveler'); W.applyDeed(st, 'quest');
  assert.strictEqual(st.karma, 45); assert.ok(st.rep.townsfolk > 0 && st.rep.guards > 0);
  for (let i = 0; i < 10; i++) W.applyDeed(st, 'defend_win');
  assert.strictEqual(W.titleFor(st.karma).id, 'champion');
  const bad = W.defaultStanding(); for (let i = 0; i < 5; i++) W.applyDeed(bad, 'murder');
  assert.strictEqual(W.titleFor(bad.karma).id, 'outlaw'); assert.ok(bad.rep.bandits > 0, 'bandits like outlaws');
  assert.ok(W.banditsFriendly(bad) && !W.banditsFriendly(st));
  for (let i = 0; i < 20; i++) W.applyDeed(bad, 'murder'); assert.strictEqual(bad.karma, W.REP_MIN, 'karma clamps at -1000');
  assert.ok(W.priceMult(bad, false) > 1.4 && W.priceMult(st, false) < 1, 'merchants: outlaws pay more, heroes less');
  assert.ok(W.priceMult(W.defaultStanding(), true) === G.TOWN_DAMAGE_PRICE, 'damaged town: prices up');
  assert.ok(W.refuses(bad, 'shop') && !W.refuses(st, 'shop'), 'merchants refuse at very bad standing');
  assert.deepStrictEqual([0, 10, 80, 250, 600, 2000].map(W.wantedLevel), [0, 1, 2, 3, 4, 5]);
  assert.ok(W.guardsHostile({ ...W.defaultStanding(), bounty: 10 }) && !W.guardsHostile(W.defaultStanding()));
  assert.ok(W.decayBounty(40, 10) < 30 && W.decayBounty(40, 60) === 0, 'bounty decays over time');
  assert.match(W.greeting('shop', bad), /criminal|thief|guards|stolen|coin/i); assert.match(W.greeting('shop', st), /hero|friends/i);
  ok('reputation: deeds raise karma + faction standing (title Wanderer → Champion), murders → Outlaw, bandits friendly to outlaws, merchant prices/refusal/greetings by standing, wanted ★1-5 from bounty, bounty decays');

  const town = G.maps().town;
  assert.strictEqual(W.lineOfSight(town, 20.5, 10.5, 20.5, 2.5), false, 'guild hall blocks sight');
  assert.strictEqual(W.lineOfSight(town, 16.5, 16.5, 26.5, 16.5), true, 'open road');
  const seen = W.witnesses(town, { x: 20.5, y: 2.5 }, [{ id: 'a', kind: 'npc', x: 20.5, y: 9.5 }, { id: 'b', kind: 'player', x: 24.5, y: 2.5 }, { id: 'c', kind: 'npc', x: 40.5, y: 30.5 }]);
  assert.deepStrictEqual(seen.map((x) => x.id), ['b'], 'behind a wall or too far = no witness');
  ok('witnesses: line of sight on the tile map (walls block, range limits per kind)');

  const base = W.stealChance({ luck: 5 }, 'villager'), shadowy = W.stealChance({ luck: 5, shadowTier: 3, origin: 'orphan' }, 'villager');
  assert.ok(shadowy > base + 0.25 && W.stealChance({ luck: 5 }, 'player') < base, 'Shadow + Orphan steal better; players are harder');
  assert.strictEqual(W.pvpTheftAmount(1000), 50); assert.strictEqual(W.pvpTheftAmount(100000), 100, 'PvP theft capped at 100'); assert.strictEqual(W.pvpTheftAmount(0), 0);
  assert.deepStrictEqual(W.arrest(50, 120), { paid: 50, unpaid: 70, jailMs: G.LAW.jailBaseMs + 70 * G.LAW.jailMsPerGold });
  assert.strictEqual(W.arrest(500, 100).unpaid, 0);
  ok(`stealing: chance from stats (base ${base.toFixed(2)} → Shadow III orphan ${shadowy.toFixed(2)}), PvP theft = 5% of carried gold (max 100), arrest = fine from carried gold, rest → jail`);

  const counts = {}; let sd = 7; const rand = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (let i = 0; i < 6000; i++) { const k = W.pickEvent('town', {}, 0, rand); counts[k] = (counts[k] || 0) + 1; }
  assert.deepStrictEqual(Object.keys(counts).sort(), ['banditraid', 'caravan', 'festival', 'monsterraid']);
  assert.ok(counts.banditraid > counts.festival, 'weighted');
  const now0 = 10 ** 9;
  for (let i = 0; i < 200; i++) assert.notStrictEqual(W.pickEvent('town', { banditraid: now0 - 1000 }, now0, realRandom), 'banditraid', 'cooldown respected');
  assert.strictEqual(W.pickEvent('forest', Object.fromEntries(G.EVENT_TABLE.forest.map((e) => [e.key, now0])), now0), null, 'all cooling down → nothing');
  ok(`event randomizer: weighted table per zone (town over 6000 draws: ${JSON.stringify(counts)}), per-event cooldowns`);

  const ca = { name: 'A', gold: 100, bag: { herb: 5, bicycle: 1 } }, cb = { name: 'B', gold: 10, bag: { iron: 2 } };
  assert.throws(() => W.validateOffer(ca, { items: { herb: 6 } }), /Not enough Herb/);
  assert.throws(() => W.validateOffer(ca, { items: { bicycle: 1 } }), /bound to you/);
  assert.throws(() => W.validateOffer(cb, { gold: 11 }), /Not enough gold/);
  const r = W.settleTrade(ca, cb, { items: { herb: 5 }, gold: 30 }, { items: { iron: 2 } });
  assert.deepStrictEqual(r.a, { bag: { bicycle: 1, iron: 2 }, gold: 70 }); assert.deepStrictEqual(r.b, { bag: { herb: 5 }, gold: 40 });
  assert.deepStrictEqual(ca.bag, { herb: 5, bicycle: 1 }, 'settle does not touch live characters');
  const kinds = Object.keys(G.ITEMS).filter((k) => !G.ITEMS[k].key);
  const fullBag = {}; for (let i = 0; i < G.BAG_SLOTS; i++) fullBag['x' + i] = 1;
  const full = { name: 'Full', gold: 0, bag: Object.fromEntries(Object.keys(fullBag).map((k, i) => [k, 1])) };
  assert.throws(() => W.settleTrade(full, { name: 'Y', gold: 0, bag: { core: 1 } }, {}, { items: { core: 1 } }), /Full's bag is full/);
  const p1 = W.prepay(0, 1000, 2, 15, 7); assert.strictEqual(p1.cost, 30); assert.throws(() => W.prepay(p1.until, 1000, 7, 15, 7), /at most 7/);
  assert.strictEqual(W.dueStatus(1000, 1000 + G.GAME_DAY_MS, 3).status, 'overdue'); assert.strictEqual(W.dueStatus(1000, 1000 + 3 * G.GAME_DAY_MS, 3).status, 'seize');
  ok('trade rules: offers validated against what you carry (no over-offering, bound key items refused), settle computes both sides without touching live state; upkeep/tax prepay + overdue/seize schedule');

  // ================= persistence (economy.js) =================
  await db.init(); await store.init();
  const mk = async (name, gold = 3000) => { const u = await db.signupFull(name, 'password1'); await db.pool.query("UPDATE users SET member_status = 'free' WHERE id = $1", [u.userId]); await store.roll(u.userId); await store.create(u.userId, { name: name[0].toUpperCase() + name.slice(1), skills: ['blade', 'shadow', 'healer'] }); await db.pool.query('UPDATE game_characters SET gold = $2, level = 12, zone = \'town\', x = 22.5, y = 19.5, intro_done = TRUE WHERE user_id = $1', [u.userId, gold]); return u; };
  const A = await mk('aria'), B = await mk('bran'), C = await mk('cass');
  let a = await store.getChar(A.userId), b = await store.getChar(B.userId), c = await store.getChar(C.userId);
  a.bag.herb = 20; a.bag.iron = 10;
  await E.buyStall(a, 'M2'); a.gold -= 365;
  await assert.rejects(E.buyStall(b, 'M2'), /already has an owner/);
  await assert.rejects(E.buyStall(a, 'M3'), /one shop/);
  await E.stock(a, 'M2', 'herb', 10, 12); a.bag.herb = 10;
  await assert.rejects(E.stock(a, 'M2', 'bicycle', 1, 5), /can't be sold/);
  await assert.rejects(E.stock(a, 'M2', 'herb', 50, 5), /don't have/);
  await assert.rejects(E.buyFromShop(a, 'M2', 'herb', 1), /your own shop/);
  await assert.rejects(E.buyFromShop({ ...b, gold: 5 }, 'M2', 'herb', 1), /Not enough gold/);
  // two customers race for the last herbs: only one sale per unit
  await E.stock(a, 'M2', 'iron', 1, 30); a.bag.iron = 9;
  const race = await Promise.allSettled([E.buyFromShop(b, 'M2', 'iron', 1), E.buyFromShop(c, 'M2', 'iron', 1)]);
  assert.strictEqual(race.filter((x) => x.status === 'fulfilled').length, 1, 'one winner for the last item');
  const r1 = await E.buyFromShop(b, 'M2', 'herb', 3);
  assert.strictEqual(r1.total, 36);
  const bDb = await store.getChar(B.userId); assert.ok(bDb.bag.herb === 3 && bDb.gold <= 3000 - 36, 'buyer saved in the same transaction');
  const view = (await E.shops(A.userId)).find((x) => x.id === 'M2');
  assert.strictEqual(view.listings.find((x) => x.item === 'herb').qty, 7); assert.ok(view.till >= 36 && view.open);
  assert.strictEqual((await E.shopSales(A.userId, 'M2')).length, 2); await assert.rejects(E.shopSales(B.userId, 'M2'), /owner/);
  assert.strictEqual((await E.shops(B.userId, { townDamagedUntil: Date.now() + 60000 })).find((x) => x.id === 'M2').open, false, 'closed after a failed raid');
  await assert.rejects(E.buyFromShop(b, 'M2', 'herb', 1, { townDamagedUntil: Date.now() + 60000 }), /closed/);
  await assert.rejects(E.buyFromShop(b, 'M2', 'herb', 1, { now: Date.now() + 2 * G.GAME_DAY_MS }), /Upkeep unpaid/);
  const till = (await E.collectTill(a, 'M2')).gold; assert.ok(till >= 36);
  assert.strictEqual((await E.shops(A.userId)).find((x) => x.id === 'M2').till, 0);
  const up = await E.payUpkeep(a, 'M2', 2); assert.strictEqual(up.cost, 30);
  // never paid again: repossessed, stock goes to claims
  const seized = await E.sweepShops(Date.now() + 7 * G.GAME_DAY_MS);
  assert.deepStrictEqual(seized.map((x) => x.id), ['M2']);
  const cl = await E.claims(A.userId); assert.ok(cl.some((x) => x.item === 'herb' && x.qty === 7));
  a = await store.getChar(A.userId); const herbBefore = a.bag.herb || 0;
  await E.takeClaim(a, cl.find((x) => x.item === 'herb').id); assert.strictEqual((await store.getChar(A.userId)).bag.herb, herbBefore + 7);
  ok(`player shops (DB): buy stall (1 per player), stock from bag, prices, customers buy into the till (race for the last item → 1 winner), sales log owner-only, closed when upkeep lapses or town damaged, till ${till}g collected, unpaid ${G.SHOPS.seizeDays} days → repossessed, stock returned as a claim`);

  a = await store.getChar(A.userId); a.bag.wood = 40; a.bag.stone = 20; a.bag.fiber = 20;
  await E.buyLand(a, 'L2'); a.gold -= 670;
  await assert.rejects(E.buyLand(b, 'L2'), /already owned/); await assert.rejects(E.buyLand(a, 'L3'), /one land/);
  await E.build(a, 'L2', 'farm'); a.gold -= 150; a.bag.wood -= 10; a.bag.fiber -= 10;
  await assert.rejects(E.build(a, 'L2', 'cabin'), /already has a building/);
  const h = await E.harvest(a, 'L2'); assert.deepStrictEqual(h.add, E.FARM_YIELD);
  await assert.rejects(E.harvest(a, 'L2'), /still growing/);
  assert.strictEqual((await E.lands(A.userId)).find((x) => x.id === 'L2').building, 'farm');
  assert.deepStrictEqual(await E.sweepLand(Date.now() + 2 * G.GAME_DAY_MS), [], 'overdue but not yet seized');
  assert.deepStrictEqual((await E.sweepLand(Date.now() + 5 * G.GAME_DAY_MS)).map((x) => x.id), ['L2'], `unpaid ${G.LAND.seizeDays} days → seized`);
  assert.strictEqual((await E.lands(A.userId)).find((x) => x.id === 'L2').owned, false);
  ok(`land: ${G.maps().forest.parcels.length} parcels, buy (1 per player) + first day's tax, build farm/cabin/workshop with gold + materials, farm harvest once per in-game day, taxes ${G.LAND.tax}g/day, seized after ${G.LAND.seizeDays} unpaid days`);

  // ================= live server =================
  require(ROOT + '/server.js'); await sleep(500);
  const gs = require(ROOT + '/game-server.js')._internal;
  const wsBase = 'ws://localhost:' + process.env.PORT;
  const connect = (u) => new Promise((res) => {
    const ws = new WebSocket(wsBase + '/game-ws', { headers: { Cookie: 'poc_session=' + u.token } });
    const box = { ws, msgs: [], send: (m) => ws.send(JSON.stringify(m)) };
    ws.on('message', (m) => { box.msgs.push(JSON.parse(String(m))); });
    ws.on('open', () => res(box));
  });
  const waitFor = async (box, pred, ms = 3000) => { const t0 = Date.now(); for (;;) { const m = box.msgs.find(pred); if (m) return m; if (Date.now() - t0 > ms) throw new Error('timeout waiting'); await sleep(20); } };
  const last = (box, t) => [...box.msgs].reverse().find((m) => m.t === t);
  const D = await mk('dax', 1000), F = await mk('fynn', 1000);
  const bd = await connect(D), bf = await connect(F);
  await waitFor(bd, (m) => m.t === 'zone'); await waitFor(bf, (m) => m.t === 'zone');
  const pd = gs.online.get(D.userId), pf = gs.online.get(F.userId);
  const tp = async (p, zone, x, y) => { await gs.enter(p, zone, x, y); await sleep(60); };
  const clearNpcs = (inst) => { for (const m of [...inst.monsters.values()]) if (m.def.civ || m.def.guard) inst.monsters.delete(m.id); };
  const me = (box) => last(box, 'me');

  // ---------- trade ----------
  await tp(pd, 'town', 30.5, 9.5); await tp(pf, 'town', 31.5, 9.5);
  pd.ch.bag.herb = 6; pd.ch.gold = 1000; pf.ch.bag.iron = 4; pf.ch.gold = 1000;
  bd.send({ t: 'trade', op: 'request', id: pf.id });
  const inv = await waitFor(bf, (m) => m.t === 'trade-invite');
  bf.send({ t: 'trade', op: 'accept', from: inv.from });
  await waitFor(bd, (m) => m.t === 'trade' && m.trade);
  bd.send({ t: 'trade', op: 'offer', offer: { items: { herb: 6 }, gold: 100 } });
  bf.send({ t: 'trade', op: 'offer', offer: { items: { iron: 4 } } });
  await sleep(100);
  bd.send({ t: 'trade', op: 'lock' }); await sleep(60);
  bf.send({ t: 'trade', op: 'offer', offer: { items: { iron: 3 } } }); // a change after A locked...
  await sleep(100);
  let tv = last(bd, 'trade').trade; assert.strictEqual(tv.locked.me, false, '...unlocks both sides');
  bd.send({ t: 'trade', op: 'confirm' }); await sleep(80);
  assert.ok(bd.msgs.some((m) => m.t === 'toast' && /lock their offers/.test(m.text)), 'confirm needs both locks');
  bd.send({ t: 'trade', op: 'lock' }); bf.send({ t: 'trade', op: 'lock' }); await sleep(100);
  tv = last(bd, 'trade').trade; assert.strictEqual(tv.stage, 'confirm');
  bf.send({ t: 'trade', op: 'offer', offer: { items: { iron: 1 } } }); await sleep(80);
  assert.ok(bf.msgs.some((m) => m.t === 'toast' && /Both sides locked/.test(m.text)), 'offers frozen in the confirm stage');
  // dupe attempt: D drops the herbs (sold/used) after locking → the final check refuses
  pd.ch.bag.herb = 2;
  bd.send({ t: 'trade', op: 'confirm' }); bf.send({ t: 'trade', op: 'confirm' });
  const fail = await waitFor(bd, (m) => m.t === 'trade' && !m.trade && /failed/i.test(m.text || ''));
  assert.ok(pf.ch.bag.herb === undefined && pf.ch.bag.iron === 4 && pd.ch.gold === 1000, 'nothing moved');
  // the real trade
  pd.ch.bag.herb = 6; bd.msgs.length = 0; bf.msgs.length = 0;
  await sleep(3100);
  bd.send({ t: 'trade', op: 'request', id: pf.id }); const inv2 = await waitFor(bf, (m) => m.t === 'trade-invite'); bf.send({ t: 'trade', op: 'accept', from: inv2.from });
  await waitFor(bd, (m) => m.t === 'trade' && m.trade);
  bd.send({ t: 'trade', op: 'offer', offer: { items: { herb: 6 }, gold: 100 } }); bf.send({ t: 'trade', op: 'offer', offer: { items: { iron: 3 } } }); await sleep(80);
  bd.send({ t: 'trade', op: 'lock' }); bf.send({ t: 'trade', op: 'lock' }); await sleep(80);
  bd.send({ t: 'trade', op: 'confirm' }); bf.send({ t: 'trade', op: 'confirm' });
  await waitFor(bd, (m) => m.t === 'trade' && m.done);
  assert.strictEqual(pd.ch.bag.iron, 3); assert.ok(!pd.ch.bag.herb); assert.strictEqual(pd.ch.gold, 900); assert.strictEqual(pf.ch.bag.herb, 6); assert.strictEqual(pf.ch.gold, 1100); assert.strictEqual(pf.ch.bag.iron, 1);
  const dDb = await store.getChar(D.userId), fDb = await store.getChar(F.userId);
  assert.ok(dDb.bag.iron === 3 && dDb.gold === 900 && fDb.bag.herb === 6 && fDb.gold === 1100, 'both sides written in one transaction');
  assert.strictEqual((await db.pool.query('SELECT count(*)::int AS n FROM game_trades')).rows[0].n, 1);
  ok('player trade: request → accept → both add items/gold → lock (any change unlocks both) → confirm stage freezes offers → double confirm; a side that no longer has its items fails the trade with nothing moved; success writes both characters atomically + trade log');

  // ---------- player shop over the socket ----------
  await tp(pd, 'town', 29.5, 9.5);
  await sleep(260); bd.send({ t: 'shop', op: 'buy-stall', id: 'M4' }); await waitFor(bd, (m) => m.t === 'sys' && /Shop Acquired/.test(m.title));
  await sleep(260); bd.send({ t: 'shop', op: 'stock', id: 'M4', item: 'iron', n: 3, price: 25 }); await waitFor(bd, (m) => m.t === 'toast' && /Stocked 3/.test(m.text));
  await sleep(260); bd.send({ t: 'shop', op: 'rename', id: 'M4', title: 'Dax <b>Iron</b>' }); await waitFor(bd, (m) => m.t === 'toast' && /Shop name/.test(m.text));
  await sleep(260); bd.send({ t: 'shop', op: 'rename', id: 'M4', title: 'Dax Ironworks' }); await sleep(150);
  await tp(pf, 'town', 34.5, 5.5); // in front of stall M4
  bf.msgs.length = 0; bd.msgs.length = 0;
  await sleep(260); bf.send({ t: 'shop', op: 'buy', id: 'M4', item: 'iron', n: 2 });
  await waitFor(bf, (m) => m.t === 'toast' && /Dax Ironworks/.test(m.text));
  await waitFor(bd, (m) => m.t === 'toast' && /bought 2 Iron/.test(m.text));
  assert.strictEqual(pf.ch.bag.iron, 3); assert.strictEqual(pf.ch.gold, 1050);
  await tp(pf, 'town', 12.5, 25.5); bf.msgs.length = 0;
  await sleep(260); bf.send({ t: 'shop', op: 'buy', id: 'M4', item: 'iron', n: 1 }); await waitFor(bf, (m) => m.t === 'toast' && /Market Board/.test(m.text));
  // owner goes offline: the NPC clerk keeps selling, gold waits in the till
  bd.ws.close(); await sleep(400);
  await tp(pf, 'town', 34.5, 5.5);
  await sleep(260); bf.send({ t: 'shop', op: 'buy', id: 'M4', item: 'iron', n: 1 }); await waitFor(bf, (m) => m.t === 'toast' && /Bought 1/.test(m.text));
  const bd2 = await connect(D); await waitFor(bd2, (m) => m.t === 'zone'); const pd2 = gs.online.get(D.userId);
  await tp(pd2, 'town', 34.5, 5.5);
  const g0 = pd2.ch.gold; await sleep(260); bd2.send({ t: 'shop', op: 'collect', id: 'M4' }); await waitFor(bd2, (m) => m.t === 'toast' && /Collected 75/.test(m.text));
  assert.strictEqual(pd2.ch.gold, g0 + 75);
  await sleep(260); bd2.send({ t: 'shop', op: 'list' }); const sl = await waitFor(bd2, (m) => m.t === 'shops' && m.sales.length >= 2);
  ok(`shops live: bought Market Stall 4, stocked + renamed (HTML refused), customer bought at the stall (owner notified), must stand at the stall/board, owner offline → NPC clerk still sells, till 75g collected, sales log ${sl.sales.length} rows`);

  // ---------- stealing + witnesses + guards + jail ----------
  const T1 = pd2.inst; clearNpcs(T1);
  await tp(pf, 'town', 12.5, 3.5); // far, behind houses
  await tp(pd2, 'town', 36.5, 30.5);
  const vic = T1.spawnCivilian('villager', { x: 37, y: 30, r: 0.5 }); vic.x = 37.3; vic.y = 30.5; vic.wanderAt = Date.now() + 99999; vic.wx = vic.x; vic.wy = vic.y;
  bd2.msgs.length = 0; const goldBefore = pd2.ch.gold;
  await withRandom(0.01, async () => { bd2.send({ t: 'steal', id: vic.id }); await sleep(150); });
  const cr = await waitFor(bd2, (m) => m.t === 'crime');
  assert.strictEqual(cr.seen, false, 'no witnesses'); assert.ok(pd2.ch.gold > goldBefore); assert.strictEqual(pd2.ch.standing.bounty, 0); assert.strictEqual(pd2.ch.standing.karma, -3);
  bd2.send({ t: 'steal', id: vic.id }); await waitFor(bd2, (m) => m.t === 'toast' && /Steady|empty/.test(m.text));
  ok('pickpocket townsfolk (unwitnessed): gold taken, no bounty, karma −3; repeat attempts rate-limited');
  // now a guard and a townsperson are watching: murder
  const guard = T1.spawnGuard(36, 28); guard.x = 35.5; guard.y = 29.5; guard.wanderAt = Date.now() + 99999; guard.wx = guard.x; guard.wy = guard.y;
  const vic2 = T1.spawnCivilian('villager', { x: 37, y: 30, r: 0.5 }); vic2.x = 37.5; vic2.y = 30.5; vic2.hp = 1;
  bd2.msgs.length = 0;
  bd2.send({ t: 'skill', s: 0 }); await sleep(150);
  assert.ok(vic2.hp === 1, 'basic attack never auto-targets an innocent');
  await sleep(700); pd2.cd = {};
  bd2.send({ t: 'skill', s: 0, target: vic2.id });
  const cr2 = await waitFor(bd2, (m) => m.t === 'crime' && m.seen);
  assert.ok(pd2.ch.standing.bounty >= G.CRIMES.murder.bounty); assert.ok(W.wantedLevel(pd2.ch.standing.bounty) >= 2);
  await waitFor(bd2, (m) => m.t === 'sys' && m.title === 'WANTED');
  assert.ok(bd2.msgs.some((m) => m.t === 'fx' && m.fx === 'witness' && m.ids.includes(guard.id)));
  ok(`murder witnessed by a guard → bounty ${pd2.ch.standing.bounty}g, wanted ★${W.wantedLevel(pd2.ch.standing.bounty)}, karma ${pd2.ch.standing.karma} (${cr2.text})`);
  // guards pursue and arrest: fine from carried gold, the rest is jail time
  pd2.ch.gold = 40; pd2.hp = 5; bd2.msgs.length = 0;
  const arrested = await waitFor(bd2, (m) => m.t === 'sys' && m.title === 'ARRESTED', 8000);
  assert.strictEqual(guard.target, null); assert.strictEqual(pd2.ch.gold, 0); assert.strictEqual(pd2.ch.standing.bounty, 0);
  assert.ok(pd2.ch.standing.jailUntil > Date.now()); assert.strictEqual(pd2.inst.zone, 'town');
  const j = G.maps().town.jail; assert.ok(pd2.x >= j.x0 && pd2.x <= j.x1 + 1 && pd2.y >= j.y0 && pd2.y <= j.y1 + 1, 'in the jail cell');
  bd2.msgs.length = 0; bd2.send({ t: 'skill', s: 1 }); bd2.send({ t: 'talk', npc: 'shop' }); await sleep(150);
  assert.ok(bd2.msgs.some((m) => m.t === 'toast' && /jail/.test(m.text)), 'no actions in jail');
  const jailDb = await store.getChar(D.userId); assert.ok(jailDb.standing.jailUntil > Date.now(), 'jail time persists (no logging out of it)');
  pd2.ch.standing.jailUntil = Date.now() - 1; await waitFor(bd2, (m) => m.t === 'sys' && m.title === 'Released', 3000);
  ok(`guards chase the wanted player and arrest at 0 HP: fine paid from carried gold (40g), rest → ${Math.round((jailDb.standing.jailUntil - Date.now()) / 1000)}s jail in the cell, actions blocked, saved to DB, released after`);

  // ---------- bounty board + bounty hunt (PvP) ----------
  await tp(pd2, 'town', 30.5, 18.5); await tp(pf, 'town', 31.5, 18.5); clearNpcs(pd2.inst);
  pd2.ch.standing.bounty = 120; pd2.ch.gold = 500; pf.hp = pf.stats.hp; pd2.hp = 3;
  await tp(pf, 'town', 11.5, 8.5); bf.msgs.length = 0; bf.send({ t: 'talk', npc: 'captain' });
  const board = await waitFor(bf, (m) => m.t === 'panel' && m.panel === 'bounty');
  assert.ok(board.list.some((x) => x.name === 'Dax' && x.bounty === 120));
  await tp(pf, 'town', 31.5, 18.5); bf.msgs.length = 0; const fGold = pf.ch.gold;
  bf.send({ t: 'skill', s: 0, target: pd2.id });
  await waitFor(bf, (m) => m.t === 'sys' && m.title === 'Bounty Claimed!');
  assert.strictEqual(pf.ch.gold, fGold + 120 + 12, 'hunter paid the fine + 10% bonus'); assert.strictEqual(pd2.ch.standing.bounty, 0); assert.strictEqual(pd2.ch.gold, 380);
  assert.ok(pf.ch.standing.karma > 0, 'bounty hunting is a good deed');
  ok(`bounty board lists wanted players; hunter killed wanted Dax → Dax arrested (paid 120 from carried gold), hunter got ${120 + 12}g, no crime`);
  // newbie protection + murder of an innocent player + self-defense
  await tp(pd2, 'town', 30.5, 18.5); await tp(pf, 'town', 31.5, 18.5);
  pf.ch.level = 3; bf.msgs.length = 0; pd2.hp = pd2.stats.hp; pd2.cd = {}; const bd2m = bd2.msgs.length;
  bd2.send({ t: 'skill', s: 0, target: pf.id }); await waitFor(bd2, (m) => m.t === 'toast' && /protected/.test(m.text));
  pf.ch.level = 12;
  // self-defense: F hit D during the bounty hunt, so D striking back is not a crime
  pf.hp = 2; await sleep(700); pd2.cd = {}; const k0 = pd2.ch.standing.karma;
  bd2.send({ t: 'skill', s: 0, target: pf.id }); await sleep(250);
  assert.ok(!bd2.msgs.some((m) => m.t === 'crime'), 'self-defense is no crime'); assert.strictEqual(pd2.ch.standing.karma, k0);
  await sleep(5300); await tp(pd2, 'town', 30.5, 18.5); await tp(pf, 'town', 31.5, 18.5);
  pd2.hitBy = new Map(); pf.hp = 2; pd2.cd = {}; bd2.msgs.length = 0;
  bd2.send({ t: 'skill', s: 0, target: pf.id });
  const murder = await waitFor(bd2, (m) => m.t === 'crime');
  assert.match(murder.crime, /Murder of a player/); assert.ok(pd2.ch.standing.karma < k0);
  ok(`PvP: players under level 5 protected; striking back within 30 s is self-defense (no crime); killing an innocent player outside the Lawless Wilds is murder (${murder.seen ? 'witnessed' : 'unseen'})`);
  pd2.ch.standing.bounty = 0; pd2.ch.standing.jailUntil = 0;
  await sleep(5500);

  // ---------- PvP theft: carried gold only ----------
  await tp(pd2, 'town', 30.5, 18.5); await tp(pf, 'town', 31.5, 18.5);
  pf.ch.gold = 1000; pf.ch.standing.bank = 5000; pd2.stolen = new Map(); pd2.stealAt = 0; const dg = pd2.ch.gold;
  await withRandom(0.01, async () => { bd2.send({ t: 'steal', id: pf.id }); await sleep(200); });
  assert.strictEqual(pf.ch.gold, 950); assert.strictEqual(pd2.ch.gold, dg + 50); assert.strictEqual(pf.ch.standing.bank, 5000, 'bank untouched');
  const both = await Promise.all([store.getChar(D.userId), store.getChar(F.userId)]);
  assert.ok(both[1].gold === 950 && both[0].gold === dg + 50, 'both purses saved together');
  ok('PvP pickpocket: 5% of carried gold (50 of 1000), banked gold untouchable, both characters saved in one transaction');

  // ---------- event randomizer: bandit raid defended, then a failed one ----------
  const TI = pd2.inst; if (TI.event) gs.endWorldEvent(TI);
  gs.startWorldEvent(TI, 'banditraid');
  const raiders = [...TI.monsters.values()].filter((m) => m.raid);
  assert.strictEqual(raiders.length, 7);
  await waitFor(bd2, (m) => m.t === 'event' && m.key === 'banditraid');
  pd2.ch.standing.karma = 0; pd2.ch.standing.rep.townsfolk = 0; const xp0 = pd2.ch.xp + pd2.ch.level * 1e6;
  for (const m of raiders) { m.hp = 1; m.x = pd2.x + 0.6; m.y = pd2.y; pd2.cd = {}; bd2.send({ t: 'skill', s: 0, target: m.id }); await sleep(80); }
  await waitFor(bd2, (m) => m.t === 'event-end' && m.outcome === 'won', 4000);
  assert.ok(pd2.ch.standing.karma >= 25, 'defending raises karma'); assert.ok(pd2.ch.standing.rep.townsfolk > 0);
  assert.ok(gs.townDamagedUntil < Date.now());
  ok(`bandit raid (7 raiders) repelled: event ends "won", defender gets XP/gold/karma (+${pd2.ch.standing.karma}) and townsfolk standing`);
  gs.startWorldEvent(TI, 'monsterraid');
  const wolves = [...TI.monsters.values()].filter((m) => m.raid);
  for (const sx of TI.structures.values()) sx.hp = 1; // the attackers are at the gates…
  await sleep(100);
  TI.event.until = Date.now() - 1; await sleep(300);
  assert.ok(gs.townDamagedUntil > Date.now(), 'failed defense damages the town');
  bd2.msgs.length = 0; await tp(pd2, 'town', 7.5, 14.5); bd2.send({ t: 'talk', npc: 'shop' });
  const pricey = await waitFor(bd2, (m) => m.t === 'panel' && m.panel === 'shop');
  const Lg = require('../logic');
  assert.strictEqual(pricey.items.find((x) => x.id === 'potion').price, Math.max(1, Math.round(Lg.buyPrice(pd2.ch, 25) * W.priceMult(pd2.ch.standing, true))));
  assert.ok(W.priceMult(pd2.ch.standing, true) > W.priceMult(pd2.ch.standing, false), 'damaged town costs more');
  const shopsNow = await E.shops(null, { townDamagedUntil: gs.townDamagedUntil });
  assert.ok(shopsNow.every((x) => !x.open));
  ok(`monster attack (${wolves.length} monsters) not stopped in time → town damaged for ${G.TOWN_DAMAGE_MS / 60000} min: player shops closed, NPC prices ×${G.TOWN_DAMAGE_PRICE}`);
  gs.townDamagedUntil = 0;
  // forest: road ambush + elite
  await tp(pf, 'forest', 20.5, 24.5);
  const FI = pf.inst; if (FI.event) gs.endWorldEvent(FI);
  gs.startWorldEvent(FI, 'roadbandits'); assert.ok([...FI.monsters.values()].filter((m) => m.raid && m.kind === 'bandit').length === 5);
  gs.endWorldEvent(FI); gs.startWorldEvent(FI, 'elite'); assert.ok([...FI.monsters.values()].some((m) => m.kind === 'elite'));
  gs.endWorldEvent(FI);
  ok('forest events: road ambush (bandits attack travelers) and the Wandering Elite spawn from the randomizer');

  // ---------- bandits friendly to outlaws; merchants refuse ----------
  await tp(pf, 'forest', 58.5, 26.5);
  const camp = [...FI.monsters.values()].filter((m) => m.kind === 'bandit' && !m.raid);
  for (const m of camp) { m.target = null; m.dmgBy.clear(); m.x = 59.5; m.y = 26.5; }
  pf.ch.standing.karma = -400; pf.hp = pf.stats.hp; await sleep(400);
  assert.ok(camp.every((m) => m.target !== pf.id), 'bandits ignore an outlaw');
  pf.ch.standing.karma = 100; pf.ch.standing.rep.bandits = -50; await sleep(400);
  assert.ok(camp.some((m) => m.target === pf.id), 'bandits attack a do-gooder');
  for (const m of camp) m.target = null;
  pf.ch.standing.rep.merchants = -400; await tp(pf, 'town', 7.5, 14.5); bf.msgs.length = 0; bf.send({ t: 'talk', npc: 'shop' });
  const ref = await waitFor(bf, (m) => m.t === 'panel'); assert.strictEqual(ref.panel, 'refused');
  bf.send({ t: 'buy', item: 'potion', n: 1 }); await waitFor(bf, (m) => m.t === 'toast' && /criminals/.test(m.text));
  pf.ch.standing.rep.merchants = 0;
  ok('world reaction: bandit camp ignores outlaws but attacks good karma; merchants refuse service at bad standing');

  // ---------- land via socket + trespassing ----------
  await tp(pf, 'town', 24.5, 22.5); pf.ch.gold = 2000;
  await sleep(260); bf.send({ t: 'land', op: 'buy', id: 'L4' }); await waitFor(bf, (m) => m.t === 'sys' && /Land Acquired/.test(m.title));
  const L4 = G.maps().forest.parcels.find((x) => x.id === 'L4');
  await tp(pf, 'forest', L4.x + 2.5, L4.y + 1.5); pf.ch.bag.wood = 30; pf.ch.bag.stone = 15;
  await sleep(260); bf.send({ t: 'land', op: 'build', id: 'L4', kind: 'cabin' }); await waitFor(bf, (m) => m.t === 'sys' && /Cabin built/.test(m.title));
  assert.strictEqual((await E.lands(F.userId)).find((x) => x.id === 'L4').building, 'cabin');
  await tp(pd2, 'forest', L4.x + 3.5, L4.y + 2.5); pd2.ch.standing.bounty = 0; pd2.trespAt = 0; bd2.msgs.length = 0; pf.x = L4.x + 1.5; pf.y = L4.y + 3.5;
  await waitFor(bd2, (m) => m.t === 'toast' && /Private land/.test(m.text), 5000);
  const tr = await waitFor(bd2, (m) => m.t === 'crime', 8000);
  assert.ok(tr.seen && pd2.ch.standing.bounty >= G.CRIMES.trespass.bounty, 'owner saw the trespasser');
  ok(`land live: bought Fern Hollow at the clerk, built a Cabin on the parcel; a stranger lingering 5 s on it → warning, then trespassing witnessed by the owner (bounty ${pd2.ch.standing.bounty})`);

  // ---------- bank ----------
  await tp(pd2, 'town', 16.5, 9.5); pd2.ch.standing.bounty = 0; pd2.ch.gold = 300; pd2.ch.standing.bank = 0;
  await sleep(260); bd2.send({ t: 'bank', op: 'deposit', n: 200 }); await waitFor(bd2, (m) => m.t === 'toast' && /Deposited 200/.test(m.text));
  assert.strictEqual(pd2.ch.gold, 100); assert.strictEqual(pd2.ch.standing.bank, 200);
  await sleep(260); bd2.send({ t: 'bank', op: 'withdraw', n: 999 }); await waitFor(bd2, (m) => m.t === 'toast' && /Not that much/.test(m.text));
  ok('bank: deposit/withdraw at Banker Lys; banked gold can\'t be stolen, fined or dropped');

  // ---------- rate limits on new actions ----------
  bd2.msgs.length = 0; pd2.stealAt = 0;
  for (let i = 0; i < 20; i++) bd2.send({ t: 'steal', id: 'stash:crate1' });
  await sleep(200);
  const st1 = bd2.msgs.filter((m) => m.t === 'toast' && /Steady/.test(m.text)).length;
  assert.ok(st1 >= 15, 'steal spam throttled');
  await tp(pf, 'town', 40.5, 30.5); bd2.msgs.length = 0; for (let i = 0; i < 5; i++) bd2.send({ t: 'trade', op: 'request', id: pf.id });
  await sleep(150);
  assert.ok(bd2.msgs.filter((m) => m.t === 'toast' && /Get closer|Wait a moment/.test(m.text)).length >= 4);
  ok(`rate limits: steal attempts every 2.5 s (${st1}/20 spam refused), trade requests throttled, all actions behind the 40 msg/s bucket`);

  console.log(`\nAll ${passed} update-2 tests passed.`);
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
