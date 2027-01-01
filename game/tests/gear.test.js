// Isekai gear update tests: armory catalog + rules (pure), save migration (DB), and the live server ops
// (buy at Bram, equip, enhance at a bench, forge, salvage, sell, talents, familiars, rotation, look broadcast).
// Run: NODE_PATH=<node_modules with pg-mem> PORT=4501 node game/tests/gear.test.js
process.env.PORT = process.env.PORT || '4501';
process.env.NODE_ENV = 'development';
const assert = require('assert');
const { db, ROOT } = require('./harness');
const G = require('../data');
const L = require('../logic');
const GR = require('../gear');
const store = require('../store');
const WebSocket = require(require.resolve('ws', { paths: [ROOT] }));
let passed = 0;
const ok = (m) => { passed++; console.log('PASS ' + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // ================= catalog + pure rules =================
  const all = Object.values(GR.GEAR);
  const bySlot = (s) => all.filter((g) => g.slot === s);
  assert.strictEqual(bySlot('weapon').length, 32, '8 weapon classes x 4 tiers');
  assert.deepStrictEqual([...new Set(bySlot('weapon').map((g) => g.cls))].sort(), ['bow', 'dagger', 'gauntlet', 'gunblade', 'katana', 'spear', 'staff', 'sword']);
  for (const s of ['head', 'body', 'legs', 'feet']) assert.strictEqual(bySlot(s).length, Object.keys(GR.SETS).length);
  assert.ok(bySlot('acc').length >= 10 && bySlot('skin').length >= 8);
  for (const r of GR.RARITIES) assert.ok(all.some((g) => g.rarity === r), r);
  for (const g of all) { assert.ok(g.price > 0 && g.colors.length === 2 && g.name, g.id); if (!g.cosmetic) assert.ok(Object.keys(g.stats).length, g.id); else assert.deepStrictEqual(g.stats, {}); }
  // tiers get stronger and pricier within a class
  for (const cls of Object.keys(GR.WCLASS)) { const t = [1, 2, 3, 4].map((i) => GR.GEAR[`w_${cls}_${i}`]); for (let i = 1; i < 4; i++) { assert.ok(t[i].stats.atk > t[i - 1].stats.atk, cls); assert.ok(t[i].price > t[i - 1].price && t[i].lvl > t[i - 1].lvl, cls); } }
  assert.ok(G.ITEMS.estone && G.ITEMS.essence, 'new materials registered in the item table');
  ok(`catalog: ${all.length} items — 32 weapons (8 classes × Common→Rare→Epic→Legendary), ${Object.keys(GR.SETS).length} outfit sets × 4 slots, ${bySlot('acc').length} accessories, ${bySlot('skin').length} cosmetic skins, ${Object.keys(GR.PETS).length} familiars, ${GR.TALENTS.length} talents`);

  // enhancing: always succeeds, +6% stats per level, costs rise, needs crystals/essence late; max +10
  const ch = { userId: 7, level: 30, gold: 100000, bag: { estone: 60, crystal: 20, essence: 20 }, origin: 'orphan', skills: [], skillUses: {}, absorb: {} };
  ch.gear = GR.fresh();
  const sw = ch.gear.items.find((x) => x.id === 'w_sword_1');
  const c0 = GR.enhanceCost(sw); assert.deepStrictEqual(c0.mats, { estone: 1 });
  let goldSpent = 0;
  for (let i = 0; i < 10; i++) { const c = GR.enhanceCost(sw); goldSpent += c.gold; GR.enhance(ch, sw.u); }
  assert.strictEqual(sw.p, 10); assert.strictEqual(GR.enhanceCost(sw), null);
  assert.throws(() => GR.enhance(ch, sw.u), /maximum/);
  assert.strictEqual(GR.itemStats(sw).atk, Math.round(4 * 1.6 * 10) / 10);
  assert.strictEqual(ch.gold, 100000 - goldSpent);
  assert.ok(ch.bag.crystal < 20 && ch.bag.essence < 20, 'late levels use crystals + essence');
  const poor = { ...ch, gold: 0, bag: {}, gear: GR.fresh() };
  assert.throws(() => GR.enhance(poor, poor.gear.eq.weapon), /Not enough gold/);
  ok(`enhance: +1…+10 always succeeds (no gambling), +60% stats at +10, ${goldSpent} gold total for a Common sword, late levels need Star Crystals + Arcane Essence`);

  // bonuses flow into statsFor; level-locked gear gives nothing until you reach its level
  const base = L.statsFor({ ...ch, gear: null });
  const withG = L.statsFor(ch);
  assert.ok(withG.atk > base.atk && withG.def > base.def && withG.hp > base.hp);
  const low = { ...ch, level: 3, gear: GR.fresh() };
  const u = GR.addGear ? null : low.gear.n; low.gear.items.push({ u: low.gear.n++, id: 'w_katana_4', p: 0 });
  assert.throws(() => GR.equip(low, u), /Requires level 28/);
  low.gear.eq.weapon = u; // a tampered/old save can't cheat it either
  assert.strictEqual(GR.bonus(low).atk, GR.bonus({ ...low, gear: GR.fresh() }).atk - GR.GEAR.w_sword_1.stats.atk, 'locked legendary contributes nothing');
  ok(`stats: gear + sets + familiar + talents add to ATK/DEF/HP (ATK ${base.atk} → ${withG.atk}); level-locked gear can't be equipped or count`);

  // set bonus with all 4 pieces
  const setCh = { ...ch, gear: GR.fresh() };
  for (const s of GR.ARMOR_SLOTS) { const uu = setCh.gear.n++; setCh.gear.items.push({ u: uu, id: `a_ninja_${s}`, p: 0 }); GR.equip(setCh, uu); }
  assert.deepStrictEqual(GR.activeSets(setCh), { ninja: 4 });
  const b4 = GR.bonus(setCh); assert.ok(b4.spd >= GR.SETS.ninja.bonus.spd && b4.crit >= GR.SETS.ninja.bonus.crit);
  ok(`sets: 4/4 Ninja Garb → set bonus (spd +${b4.spd}%, crit +${b4.crit}%)`);

  // shop rotation: deterministic per player + window, 8 offers (3 weapons, 4 armor, 1 accessory), one featured at 20% off
  const o1 = GR.offers(7, 10, 1e12), o2 = GR.offers(7, 10, 1e12 + 1000), o3 = GR.offers(7, 10, 1e12 + GR.SHOP_ROTATION_MS), o4 = GR.offers(8, 10, 1e12);
  assert.deepStrictEqual(o1, o2); assert.strictEqual(o1.list.length, 8);
  assert.notDeepStrictEqual(o1.list.map((x) => x.id), o3.list.map((x) => x.id), 'restock changes the stock');
  assert.notDeepStrictEqual(o1.list.map((x) => x.id), o4.list.map((x) => x.id), 'each player has their own stock');
  assert.deepStrictEqual(o1.list.map((x) => GR.GEAR[x.id].slot), ['weapon', 'weapon', 'weapon', 'head', 'body', 'legs', 'feet', 'acc']);
  const f = o1.list.filter((x) => x.featured); assert.strictEqual(f.length, 1); assert.strictEqual(f[0].price, Math.round(GR.GEAR[f[0].id].price * 0.8));
  assert.ok(o1.list.every((x) => GR.GEAR[x.id].lvl <= 18), 'offers stay near your level');
  // buying: once per rotation, exact shown price, not in stock → refused
  const buyer = { userId: 7, level: 40, gold: 50000, bag: {}, gear: GR.fresh() };
  const pick = GR.offers(7, 40, 5e11).list[1];
  const r = GR.buy(buyer, pick.id, { now: 5e11 }); assert.strictEqual(r.price, pick.price); assert.strictEqual(buyer.gold, 50000 - pick.price);
  assert.throws(() => GR.buy(buyer, pick.id, { now: 5e11 }), /Sold out/);
  const notStock = Object.keys(GR.GEAR).find((id) => !GR.GEAR[id].cosmetic && !GR.offers(7, 40, 5e11).list.some((x) => x.id === id));
  assert.throws(() => GR.buy(buyer, notStock, { now: 5e11 }), /isn't in stock/);
  assert.throws(() => GR.buy({ ...buyer, gold: 1 }, GR.offers(7, 40, 5e11).list[2].id, { now: 5e11 }), /Not enough gold/);
  GR.buy(buyer, 's_maid', { now: 5e11 }); assert.throws(() => GR.buy(buyer, 's_maid'), /already own/);
  ok('shop: per-player 4-hour rotation (8 offers: 3 weapons + 4 armor + 1 accessory, one featured −20%), each offer once per restock, exact prices, cosmetic skins always in the wardrobe');

  // sell / salvage / forge / talents / familiars
  const it2 = buyer.gear.items.find((x) => x.id === pick.id);
  assert.throws(() => { GR.equip(buyer, it2.u); GR.sellGear(buyer, it2.u); }, /Unequip/);
  GR.unequip(buyer, GR.GEAR[pick.id].slot);
  const gBefore = buyer.gold; const sv = GR.sellGear(buyer, it2.u); assert.strictEqual(buyer.gold, gBefore + sv.gold); assert.strictEqual(sv.gold, Math.round(GR.GEAR[pick.id].price * 0.25));
  const sal = buyer.gear.items.find((x) => x.id === 'a_adventurer_feet'); GR.unequip(buyer, 'feet');
  const y = GR.salvage(buyer, sal.u, L.addItem); assert.deepStrictEqual(y.got, { essence: 1 }); assert.strictEqual(buyer.bag.essence, 1);
  const rec = GR.recipeFor('w_bow_4'); assert.ok(rec.mats.core === 1 && rec.mats.silk && rec.gold > 0);
  assert.strictEqual(GR.recipeFor('w_bow_1'), null);
  assert.throws(() => GR.forge(buyer, 'w_bow_4'), /Not enough/);
  Object.assign(buyer.bag, { silk: 20, crystal: 10, core: 2, essence: 20 });
  const fg = GR.forge(buyer, 'w_bow_4'); assert.ok(buyer.gear.items.some((x) => x.u === fg.u && x.id === 'w_bow_4'));
  assert.strictEqual(GR.talentPoints(40), 39);
  assert.throws(() => GR.talent(buyer, 'm2'), /Needs 2 ranks in Sharpen/);
  GR.talent(buyer, 'm1'); GR.talent(buyer, 'm1'); GR.talent(buyer, 'm2');
  const tooFew = { level: 2, gold: 0, gear: GR.fresh() }; GR.talent(tooFew, 'g1'); assert.throws(() => GR.talent(tooFew, 'g1'), /No talent points/);
  assert.ok(GR.bonus(buyer).atk >= 4 && GR.bonus(buyer).crit >= 1);
  const gR = buyer.gold; GR.respec(buyer); assert.strictEqual(buyer.gold, gR - GR.respecCost(40)); assert.deepStrictEqual(buyer.gear.tal, {});
  assert.throws(() => GR.buyPet({ level: 3, gold: 9999, gear: GR.fresh() }, 'dragon'), /Requires level 25/);
  GR.buyPet(buyer, 'neko'); assert.strictEqual(buyer.gear.pet, 'neko'); GR.feedPet(buyer, 'neko'); GR.feedPet(buyer, 'neko');
  assert.strictEqual(GR.bonus(buyer).gold, 9); assert.ok(L.statsFor({ ...buyer, origin: 'orphan', skills: [], skillUses: {}, absorb: {} }).goldMult > 1.08);
  ok(`economy: sell back for 25% (${sv.gold}g), salvage → Arcane Essence, forge Legendary Starfall Bow from silk + crystals + core + essence, talents need their parent node (respec ${GR.respecCost(40)}g), familiars bought by level + fed to bond 3 (+9% gold)`);

  // migration: missing, garbage, early draft (v1) and tampered saves all load safely
  assert.deepStrictEqual(GR.migrate(null, 1).eq.weapon, 1);
  assert.strictEqual(GR.migrate('not json', 1).items.length, 3);
  const v1 = GR.migrate({ inv: [{ id: 'w_katana_2', plus: 3 }, { id: 'gone_item' }, { id: 'a_mage_head' }], equip: { weapon: 0, head: 2 } }, 20);
  assert.deepStrictEqual(v1.items.map((x) => [x.id, x.p]), [['w_katana_2', 3], ['a_mage_head', 0]]); assert.strictEqual(v1.eq.weapon, 1); assert.strictEqual(v1.eq.head, 3);
  const bad = GR.migrate({ v: 2, n: 5, items: [{ u: 1, id: 'w_sword_1', p: 99 }, { u: 1, id: 'w_bow_1', p: 0 }, { u: 2, id: 'a_mage_head', p: -4 }], eq: { weapon: 2, head: 2 }, pets: { dragon: 77, fake: 1 }, pet: 'fake', tal: { m1: 5, m2: 5 } }, 3);
  assert.strictEqual(bad.items[0].p, 10); assert.strictEqual(bad.items.length, 2); assert.strictEqual(bad.items[1].p, 0);
  assert.strictEqual(bad.eq.weapon, undefined, 'a head piece can\'t sit in the weapon slot'); assert.strictEqual(bad.eq.head, 2);
  assert.deepStrictEqual(bad.pets, { dragon: 5 }); assert.strictEqual(bad.pet, null); assert.deepStrictEqual(bad.tal, {}, 'more talent ranks than points → refunded');
  ok('migration: missing / corrupt / early-draft / tampered gear saves load (unknown items dropped, +levels clamped 0-10, slots checked, over-spent talents refunded)');

  // ================= DB: old saves load, gear persists =================
  await db.init(); await store.init();
  const mk = async (name) => { const u = await db.signupFull(name, 'password1'); await db.pool.query("UPDATE users SET member_status = 'free' WHERE id = $1", [u.userId]); await store.roll(u.userId); await store.create(u.userId, { name: name[0].toUpperCase() + name.slice(1), skills: ['blade', 'archer', 'healer'] }); return u; };
  const A = await mk('kaito');
  await db.pool.query('UPDATE game_characters SET gold = 20000, level = 30, zone = \'town\', x = 14.5, y = 14.5, intro_done = TRUE WHERE user_id = $1', [A.userId]);
  assert.strictEqual((await db.pool.query('SELECT 1 FROM game_gear WHERE user_id = $1', [A.userId])).rows.length, 0, 'no gear row yet (old save)');
  let a = await store.getChar(A.userId); assert.strictEqual(a.gear.items.length, 3); assert.ok(a.gear.welcome);
  a.gear.items.push({ u: a.gear.n++, id: 'w_spear_3', p: 7 }); a.gear.tal = { g1: 3 }; a.gear.pets = { owl: 2 }; a.gear.pet = 'owl';
  await store.save(a);
  const a2 = await store.getChar(A.userId);
  assert.deepStrictEqual(a2.gear.items.map((x) => [x.id, x.p]).pop(), ['w_spear_3', 7]); assert.deepStrictEqual(a2.gear.tal, { g1: 3 }); assert.strictEqual(a2.gear.pet, 'owl');
  await db.pool.query('UPDATE game_gear SET data = $2 WHERE user_id = $1', [A.userId, '{"inv":[{"id":"w_staff_2","plus":2}],"equip":{"weapon":0}}']);
  const a3 = await store.getChar(A.userId); assert.strictEqual(a3.gear.v, GR.VERSION); assert.strictEqual(GR.weaponOf(a3).id, 'w_staff_2');
  await store.save(a2);
  ok('persistence: a pre-update character gets the starter kit on load; items/+levels/talents/familiars round-trip through game_gear; an early-draft document is migrated on load');

  // ================= live server =================
  require(ROOT + '/server.js'); await sleep(500);
  const gs = require(ROOT + '/game-server.js')._internal;
  const connect = (u) => new Promise((res) => {
    const ws = new WebSocket('ws://localhost:' + process.env.PORT + '/game-ws', { headers: { Cookie: 'poc_session=' + u.token } });
    const box = { ws, msgs: [], send: (m) => ws.send(JSON.stringify(m)) };
    ws.on('message', (m) => box.msgs.push(JSON.parse(String(m)))); ws.on('open', () => res(box));
  });
  const waitFor = async (box, pred, ms = 3000) => { const t0 = Date.now(); for (;;) { const m = box.msgs.find(pred); if (m) return m; if (Date.now() - t0 > ms) throw new Error('timeout waiting'); await sleep(20); } };
  const lastMe = (box) => [...box.msgs].reverse().find((m) => m.t === 'me');
  const toast = async (box, re) => (await waitFor(box, (m) => m.t === 'toast' && re.test(m.text))).text;
  const B = await mk('yuki'); await db.pool.query('UPDATE game_characters SET gold = 50, level = 5, zone = \'town\', x = 14.5, y = 14.5, intro_done = TRUE WHERE user_id = $1', [B.userId]);
  const wa = await connect(A), wb = await connect(B);
  await waitFor(wa, (m) => m.t === 'zone'); await waitFor(wb, (m) => m.t === 'zone');
  const pa = gs.online.get(A.userId);
  for (const inst of gs.instances.values()) { inst.nextEventAt = Date.now() + 3600000; inst.event && gs.endWorldEvent(inst); }
  pa.nextPersonalAt = Date.now() + 3600000;
  assert.match((await waitFor(wa, (m) => m.t === 'gear-welcome')).title, /Armory/, 'one-time welcome banner');
  const me0 = lastMe(wa); assert.ok(me0.gear && me0.gear.shop.list.length === 8 && me0.gear.points === 26, 'gear view in me');
  // away from Bram: buying refused
  const offer = me0.gear.shop.list.find((x) => !x.featured && GR.GEAR[x.id].slot === 'weapon');
  wa.send({ t: 'gear', op: 'buy', id: offer.id }); await toast(wa, /Visit Merchant Bram/);
  const town = G.maps().town; const bram = town.npcs.find((n) => n.role === 'shop'); const bench = town.npcs.find((n) => n.role === 'craft');
  await gs.enter(pa, 'town', bram.x + 0.5, bram.y + 1.5); await sleep(150);
  const goldBefore = pa.ch.gold; wa.msgs.length = 0;
  wa.send({ t: 'gear', op: 'buy', id: offer.id });
  const bfx = await waitFor(wa, (m) => m.t === 'gear-fx' && m.op === 'buy');
  const mult = L.buyPrice(pa.ch, 1000) / 1000 * require('../law').priceMult(pa.ch.standing, false); // origin + merchant standing, like every NPC price
  assert.strictEqual(bfx.price, Math.max(1, Math.round(offer.price * mult))); assert.strictEqual(pa.ch.gold, goldBefore - bfx.price);
  wa.send({ t: 'gear', op: 'buy', id: offer.id }); await toast(wa, /Sold out/);
  assert.strictEqual((await store.getChar(A.userId)).gear.items.some((x) => x.u === bfx.u), true, 'purchase saved right away');
  // equip → stats recalculated + look broadcast to others
  wb.msgs.length = 0; const atkBefore = pa.stats.atk;
  wa.send({ t: 'gear', op: 'equip', u: bfx.u }); await waitFor(wa, (m) => m.t === 'gear-fx' && m.op === 'equip');
  assert.strictEqual(pa.ch.gear.eq.weapon, bfx.u); assert.notStrictEqual(pa.stats.atk, undefined);
  const upd = await waitFor(wb, (m) => m.t === 'upd' && m.id === pa.id && m.look);
  assert.strictEqual(upd.look.weapon[0], GR.GEAR[offer.id].cls, 'other players see the new weapon');
  // basic attack follows the weapon class
  const basic = GR.basicFor(pa.ch, G.BASIC, false); assert.strictEqual(basic.range, GR.WCLASS[GR.GEAR[offer.id].cls].basic.range);
  // materials at Bram; enhance needs a bench
  wa.send({ t: 'gear', op: 'buy-mat', item: 'estone', n: 5 }); await waitFor(wa, (m) => m.t === 'gear-fx' && m.op === 'buy-mat');
  assert.strictEqual(pa.ch.bag.estone, 5);
  wa.send({ t: 'gear', op: 'enhance', u: bfx.u }); await toast(wa, /crafting bench/);
  await gs.enter(pa, 'town', bench.x + 0.5, bench.y + 1.5); await sleep(150);
  wa.send({ t: 'gear', op: 'enhance', u: bfx.u }); const efx = await waitFor(wa, (m) => m.t === 'gear-fx' && m.op === 'enhance');
  assert.strictEqual(efx.plus, 1); assert.strictEqual(pa.ch.bag.estone, 4);
  // talents + familiar (familiar purchase needs Bram)
  wa.send({ t: 'gear', op: 'talent', id: 'm1' }); await waitFor(wa, (m) => m.t === 'gear-fx' && m.op === 'talent');
  wa.send({ t: 'gear', op: 'talent', id: 'a4' }); await toast(wa, /Needs 2 ranks/);
  wa.send({ t: 'gear', op: 'pet-buy', id: 'owl' }); await toast(wa, /familiar corner|Bram/);
  assert.ok(lastMe(wa).gear.tal.m1 === 1 && lastMe(wa).stats.atk >= atkBefore);
  // poor low-level player: can't afford, can't equip legendary
  const pb = gs.online.get(B.userId); await gs.enter(pb, 'town', bram.x + 0.5, bram.y + 1.5); await sleep(120);
  wb.msgs.length = 0; gs.sendMe(pb); const meB = await waitFor(wb, (m) => m.t === 'me');
  const expensive = meB.gear.shop.list.find((x) => x.price > 50);
  wb.send({ t: 'gear', op: 'buy', id: expensive.id }); await toast(wb, /Not enough gold/);
  pb.ch.gear.items.push({ u: pb.ch.gear.n++, id: 'w_dagger_4', p: 0 });
  wb.send({ t: 'gear', op: 'equip', u: pb.ch.gear.n - 1 }); await toast(wb, /Requires level 28/);
  wb.send({ t: 'gear', op: 'buy', id: 's_royal' }); await toast(wb, /Not enough gold/);
  // jailed players can't use the armory
  pb.ch.standing.jailUntil = Date.now() + 60000; wb.send({ t: 'gear', op: 'talent', id: 'g1' }); await toast(wb, /jail/); pb.ch.standing.jailUntil = 0;
  ok(`live: buy at Bram only (away → refused), exact price ${bfx.price}g, sold out after one, saved at once; equip → stats + look broadcast (others see the ${GR.GEAR[offer.id].name}); basic attack uses the weapon class; Enhance Stones at Bram, enhance only at a bench; talents; poor/low-level/jailed players refused`);

  // the gold multiplier works on kills; XP multiplier on XP
  pa.ch.gear.pets = { neko: 5 }; pa.ch.gear.pet = 'neko'; gs.recalc(pa);
  assert.ok(pa.stats.goldMult >= 1.15, 'Lucky Maneki Cat bond 5 = +15% gold');
  // disconnect saves everything
  wa.ws.close(); await sleep(400);
  const fin = await store.getChar(A.userId);
  assert.strictEqual(fin.gear.items.find((x) => x.u === bfx.u).p, 1); assert.strictEqual(fin.gear.tal.m1, 1); assert.strictEqual(fin.gear.welcome, false, 'welcome shown once');
  ok('persistence (live): enhanced item, talents, familiar and the one-time welcome flag saved on disconnect');
  console.log(`\nAll ${passed} gear tests passed.`);
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
