// Isekai update 2: persistence for player shops (Market Row stalls), land parcels, trades, claims and bounty hunts.
// Every function that moves gold or items between players runs in ONE database transaction that also writes the
// acting character(s) with saveWith, with the rows it touches locked FOR UPDATE, so nothing can be duplicated.
// The game server applies the same change to the live character only after the transaction commits.
// In-game gold only: nothing here touches real tokens.
const db = require('../db');
const G = require('./data');
const L = require('./logic');
const W = require('./law');
const store = require('./store');
const pool = () => db.pool;
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const MAPS = G.maps();
const STALL = Object.fromEntries(MAPS.town.stalls.map((s) => [s.id, s]));
const PARCEL = Object.fromEntries(MAPS.forest.parcels.map((p) => [p.id, p]));
const n0 = (v) => Number(v) || 0;
// Compare-and-set on top of FOR UPDATE: every write checks the value it read, so a concurrent buyer/claimer loses cleanly.
async function cas(c, sql, args, msg = 'Someone else just got there first. Try again.') { const r = await c.query(sql, args); if (!r.rowCount) throw err(msg, 409); return r; }
// a copy of a live character with a change applied, for saveWith inside the transaction
function after(ch, { gold = 0, add = {}, take = {} } = {}) {
  const bag = { ...ch.bag };
  for (const [k, n] of Object.entries(take)) { if (!L.takeItem(bag, k, n)) throw err(`You don't have ${n} ${G.ITEMS[k]?.name || k}.`); }
  for (const [k, n] of Object.entries(add)) { if (L.addItem(bag, k, n) !== n) throw err('Your bag is full.'); }
  const g = ch.gold + gold; if (g < 0) throw err('Not enough gold.', 402);
  return { ...ch, bag, gold: g };
}

// ---------------- shops ----------------
function shopOpen(s, now, townDamagedUntil = 0) {
  if (!s.owner_id) return { open: false, why: 'For sale' };
  if (townDamagedUntil > now) return { open: false, why: 'Closed after the raid' };
  if (n0(s.upkeep_until) < now) return { open: false, why: 'Upkeep unpaid' };
  return { open: true };
}
async function shops(me, { now = Date.now(), townDamagedUntil = 0 } = {}) {
  await store.init();
  const rows = (await pool().query('SELECT s.*, c.name AS owner_name FROM game_shops s LEFT JOIN game_characters c ON c.user_id = s.owner_id ORDER BY s.id')).rows;
  const stock = (await pool().query('SELECT * FROM game_shop_stock ORDER BY shop_id, item')).rows;
  return rows.map((s) => {
    const o = shopOpen(s, now, townDamagedUntil); const mine = !!me && s.owner_id === me;
    const due = W.dueStatus(n0(s.upkeep_until), now, G.SHOPS.seizeDays);
    return { id: s.id, name: s.name, price: s.price, owned: !!s.owner_id, mine, ownerName: s.owner_name || null, title: s.title || null, open: o.open, why: o.why || null,
      upkeepUntil: n0(s.upkeep_until), overdueDays: due.daysOverdue, till: mine ? s.till : undefined,
      listings: stock.filter((x) => x.shop_id === s.id).map((x) => ({ item: x.item, qty: x.qty, price: x.price })) };
  });
}
async function shopSales(uid, shopId) {
  const s = (await pool().query('SELECT owner_id FROM game_shops WHERE id = $1', [shopId])).rows[0];
  if (!s || s.owner_id !== uid) throw err('Only the owner can see the sales log.', 403);
  return (await pool().query('SELECT buyer_name, item, qty, total, created_at FROM game_shop_sales WHERE shop_id = $1 ORDER BY id DESC LIMIT $2', [shopId, G.SHOPS.maxLog])).rows
    .map((r) => ({ buyer: r.buyer_name, item: r.item, qty: r.qty, total: r.total, at: new Date(r.created_at).toISOString() }));
}
// Buy a stall: price + the first in-game day of upkeep. One shop per player.
async function buyStall(ch, id, now = Date.now()) {
  await store.init();
  if (!STALL[id]) throw err('No such stall.', 404);
  return store.tx(async (c) => {
    const s = (await c.query('SELECT * FROM game_shops WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (s.owner_id) throw err('That stall already has an owner.', 409);
    if ((await c.query('SELECT 1 FROM game_shops WHERE owner_id = $1', [ch.userId])).rows.length) throw err('You can run one shop at a time.', 409);
    const cost = s.price + G.SHOPS.upkeep;
    await store.saveWith(c, after(ch, { gold: -cost }));
    await cas(c, 'UPDATE game_shops SET owner_id = $2, title = $3, upkeep_until = $4, till = 0, updated_at = now() WHERE id = $1 AND owner_id IS NULL', [id, ch.userId, `${ch.name}'s Shop`.slice(0, 24), now + G.GAME_DAY_MS]);
    return { cost };
  });
}
async function ownShop(c, uid, id) {
  const s = (await c.query('SELECT * FROM game_shops WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!s || s.owner_id !== uid) throw err('Only the shop owner can do that.', 403);
  return s;
}
// Stock items from your bag at a unit price (adds to an existing listing and reprices it).
async function stock(ch, id, item, qty, price) {
  const n = Math.floor(Number(qty)), pr = Math.floor(Number(price));
  if (!G.ITEMS[item] || G.ITEMS[item].key) throw err('That item can\'t be sold in a shop.');
  if (!(n >= 1 && n <= G.STACK_MAX)) throw err('Bad amount.');
  if (!(pr >= 1 && pr <= G.SHOPS.maxUnitPrice)) throw err(`Price must be 1-${G.SHOPS.maxUnitPrice} gold each.`);
  return store.tx(async (c) => {
    await ownShop(c, ch.userId, id);
    const rows = (await c.query('SELECT item, qty FROM game_shop_stock WHERE shop_id = $1 FOR UPDATE', [id])).rows;
    const cur = rows.find((r) => r.item === item);
    if (!cur && rows.length >= G.SHOPS.maxListings) throw err(`A stall holds up to ${G.SHOPS.maxListings} listings.`);
    if ((cur?.qty || 0) + n > G.STACK_MAX) throw err('Too many of that item in the stall.');
    await store.saveWith(c, after(ch, { take: { [item]: n } }));
    if (cur) await cas(c, 'UPDATE game_shop_stock SET qty = $3, price = $4 WHERE shop_id = $1 AND item = $2 AND qty = $5', [id, item, cur.qty + n, pr, cur.qty]);
    else await c.query('INSERT INTO game_shop_stock (shop_id, item, qty, price) VALUES ($1, $2, $3, $4)', [id, item, n, pr]);
    return { take: { [item]: n } };
  });
}
async function reprice(uid, id, item, price) {
  const pr = Math.floor(Number(price));
  if (!(pr >= 1 && pr <= G.SHOPS.maxUnitPrice)) throw err(`Price must be 1-${G.SHOPS.maxUnitPrice} gold each.`);
  return store.tx(async (c) => { await ownShop(c, uid, id); const r = await c.query('UPDATE game_shop_stock SET price = $3 WHERE shop_id = $1 AND item = $2', [id, item, pr]); if (!r.rowCount) throw err('Not listed.'); return { ok: true }; });
}
// Take items back out of the stall into your bag.
async function unstock(ch, id, item, qty) {
  return store.tx(async (c) => {
    await ownShop(c, ch.userId, id);
    const cur = (await c.query('SELECT qty FROM game_shop_stock WHERE shop_id = $1 AND item = $2 FOR UPDATE', [id, item])).rows[0];
    if (!cur) throw err('Not listed.');
    const n = Math.min(cur.qty, Math.floor(Number(qty)) || cur.qty);
    await store.saveWith(c, after(ch, { add: { [item]: n } }));
    if (n >= cur.qty) await cas(c, 'DELETE FROM game_shop_stock WHERE shop_id = $1 AND item = $2 AND qty = $3', [id, item, cur.qty]);
    else await cas(c, 'UPDATE game_shop_stock SET qty = $3 WHERE shop_id = $1 AND item = $2 AND qty = $4', [id, item, cur.qty - n, cur.qty]);
    return { add: { [item]: n } };
  });
}
// A customer buys from an open stall (the NPC clerk serves even while the owner is offline). The gold goes to the till.
async function buyFromShop(ch, id, item, qty, { now = Date.now(), townDamagedUntil = 0 } = {}) {
  const n = Math.floor(Number(qty));
  if (!(n >= 1 && n <= 999)) throw err('Bad amount.');
  return store.tx(async (c) => {
    const s = (await c.query('SELECT * FROM game_shops WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!s) throw err('No such shop.', 404);
    if (s.owner_id === ch.userId) throw err('That\'s your own shop.', 409);
    const o = shopOpen(s, now, townDamagedUntil); if (!o.open) throw err(`This shop is closed (${o.why}).`, 409);
    const row = (await c.query('SELECT qty, price FROM game_shop_stock WHERE shop_id = $1 AND item = $2 FOR UPDATE', [id, item])).rows[0];
    if (!row || row.qty < n) throw err('Not enough in stock.', 409);
    const total = row.price * n;
    await store.saveWith(c, after(ch, { gold: -total, add: { [item]: n } }));
    if (row.qty === n) await cas(c, 'DELETE FROM game_shop_stock WHERE shop_id = $1 AND item = $2 AND qty = $3', [id, item, n], 'Not enough in stock.');
    else await cas(c, 'UPDATE game_shop_stock SET qty = $3 WHERE shop_id = $1 AND item = $2 AND qty = $4', [id, item, row.qty - n, row.qty], 'Not enough in stock.');
    await cas(c, 'UPDATE game_shops SET till = $2, updated_at = now() WHERE id = $1 AND till = $3', [id, s.till + total, s.till]);
    await c.query('INSERT INTO game_shop_sales (shop_id, buyer_id, buyer_name, item, qty, total) VALUES ($1, $2, $3, $4, $5, $6)', [id, ch.userId, ch.name, item, n, total]);
    await c.query(`DELETE FROM game_shop_sales WHERE shop_id = $1 AND id NOT IN (SELECT id FROM game_shop_sales WHERE shop_id = $1 ORDER BY id DESC LIMIT ${G.SHOPS.maxLog})`, [id]);
    return { total, add: { [item]: n }, ownerId: s.owner_id, shopTitle: s.title };
  });
}
async function collectTill(ch, id) {
  return store.tx(async (c) => {
    const s = await ownShop(c, ch.userId, id);
    if (!(s.till > 0)) throw err('The till is empty.');
    await store.saveWith(c, after(ch, { gold: s.till }));
    await cas(c, 'UPDATE game_shops SET till = 0 WHERE id = $1 AND till = $2', [id, s.till]);
    return { gold: s.till };
  });
}
async function payUpkeep(ch, id, days, now = Date.now()) {
  return store.tx(async (c) => {
    const s = await ownShop(c, ch.userId, id);
    const pp = W.prepay(n0(s.upkeep_until), now, days, G.SHOPS.upkeep, G.SHOPS.maxPrepayDays);
    await store.saveWith(c, after(ch, { gold: -pp.cost }));
    await c.query('UPDATE game_shops SET upkeep_until = $2 WHERE id = $1', [id, pp.until]);
    return { cost: pp.cost, until: pp.until };
  });
}
async function renameShop(uid, id, title) {
  const t = W.cleanShopName(title); if (!t) throw err('Shop name: 2-24 letters, numbers and simple punctuation.');
  return store.tx(async (c) => { await ownShop(c, uid, id); await c.query('UPDATE game_shops SET title = $2 WHERE id = $1', [id, t]); return { title: t }; });
}
// Upkeep unpaid for SHOPS.seizeDays in-game days: the town takes the stall back. Stock + till go to the owner's claims.
async function sweepShops(now = Date.now()) {
  await store.init();
  const out = [];
  const rows = (await pool().query('SELECT id, owner_id, upkeep_until FROM game_shops WHERE owner_id IS NOT NULL')).rows;
  for (const r of rows) {
    if (W.dueStatus(n0(r.upkeep_until), now, G.SHOPS.seizeDays).status !== 'seize') continue;
    await store.tx(async (c) => {
      const s = (await c.query('SELECT * FROM game_shops WHERE id = $1 FOR UPDATE', [r.id])).rows[0];
      if (!s.owner_id || W.dueStatus(n0(s.upkeep_until), now, G.SHOPS.seizeDays).status !== 'seize') return;
      for (const x of (await c.query('SELECT item, qty FROM game_shop_stock WHERE shop_id = $1', [r.id])).rows) await c.query('INSERT INTO game_claims (user_id, item, qty, reason) VALUES ($1, $2, $3, $4)', [s.owner_id, x.item, x.qty, `${s.name} repossessed`]);
      if (s.till > 0) await c.query('INSERT INTO game_claims (user_id, gold, reason) VALUES ($1, $2, $3)', [s.owner_id, s.till, `${s.name} till`]);
      await c.query('DELETE FROM game_shop_stock WHERE shop_id = $1', [r.id]);
      await c.query('UPDATE game_shops SET owner_id = NULL, title = NULL, till = 0, upkeep_until = 0 WHERE id = $1', [r.id]);
      out.push({ id: r.id, ownerId: s.owner_id });
    });
  }
  return out;
}
async function claims(uid) { return (await pool().query('SELECT id, item, qty, gold, reason FROM game_claims WHERE user_id = $1 ORDER BY id', [uid])).rows; }
async function takeClaim(ch, claimId) {
  return store.tx(async (c) => {
    const cl = (await c.query('SELECT * FROM game_claims WHERE id = $1 AND user_id = $2 FOR UPDATE', [claimId, ch.userId])).rows[0];
    if (!cl) throw err('Nothing to collect.', 404);
    const add = cl.item ? { [cl.item]: cl.qty } : {};
    await store.saveWith(c, after(ch, { gold: cl.gold, add }));
    await cas(c, 'DELETE FROM game_claims WHERE id = $1', [claimId]);
    return { gold: cl.gold, add };
  });
}

// ---------------- land ----------------
async function lands(me, now = Date.now()) {
  await store.init();
  const rows = (await pool().query('SELECT l.*, c.name AS owner_name FROM game_land l LEFT JOIN game_characters c ON c.user_id = l.owner_id ORDER BY l.id')).rows;
  return rows.map((l) => { const due = W.dueStatus(n0(l.tax_until), now, G.LAND.seizeDays);
    return { id: l.id, name: l.name, price: l.price, owned: !!l.owner_id, mine: !!me && l.owner_id === me, ownerId: l.owner_id, ownerName: l.owner_name || null, building: l.building || null,
      taxUntil: n0(l.tax_until), overdueDays: l.owner_id ? due.daysOverdue : 0, taxStatus: l.owner_id ? due.status : null, harvestAt: n0(l.harvest_at) }; });
}
async function buyLand(ch, id, now = Date.now()) {
  await store.init();
  if (!PARCEL[id]) throw err('No such parcel.', 404);
  return store.tx(async (c) => {
    const l = (await c.query('SELECT * FROM game_land WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (l.owner_id) throw err('That parcel is already owned.', 409);
    if ((await c.query('SELECT 1 FROM game_land WHERE owner_id = $1', [ch.userId])).rows.length) throw err('You can own one land parcel at a time.', 409);
    const cost = l.price + G.LAND.tax;
    await store.saveWith(c, after(ch, { gold: -cost }));
    await cas(c, 'UPDATE game_land SET owner_id = $2, building = NULL, tax_until = $3, harvest_at = 0, updated_at = now() WHERE id = $1 AND owner_id IS NULL', [id, ch.userId, now + G.GAME_DAY_MS]);
    return { cost };
  });
}
async function ownLand(c, uid, id) {
  const l = (await c.query('SELECT * FROM game_land WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!l || l.owner_id !== uid) throw err('Only the owner can do that.', 403);
  return l;
}
async function build(ch, id, kind) {
  const B = G.LAND.buildings[kind]; if (!B) throw err('Unknown building.');
  return store.tx(async (c) => {
    const l = await ownLand(c, ch.userId, id);
    if (l.building) throw err('This parcel already has a building.', 409);
    await store.saveWith(c, after(ch, { gold: -B.gold, take: B.mats }));
    await cas(c, 'UPDATE game_land SET building = $2, harvest_at = 0 WHERE id = $1 AND building IS NULL', [id, kind]);
    return { cost: B.gold, take: B.mats };
  });
}
async function payTax(ch, id, days, now = Date.now()) {
  return store.tx(async (c) => {
    const l = await ownLand(c, ch.userId, id);
    const pp = W.prepay(n0(l.tax_until), now, days, G.LAND.tax, G.LAND.maxPrepayDays);
    await store.saveWith(c, after(ch, { gold: -pp.cost }));
    await c.query('UPDATE game_land SET tax_until = $2 WHERE id = $1', [id, pp.until]);
    return { cost: pp.cost, until: pp.until };
  });
}
const FARM_YIELD = { herb: 5, fiber: 5, wood: 3 };
async function harvest(ch, id, now = Date.now()) {
  return store.tx(async (c) => {
    const l = await ownLand(c, ch.userId, id);
    if (l.building !== 'farm') throw err('Only farms can be harvested.');
    if (W.dueStatus(n0(l.tax_until), now, G.LAND.seizeDays).status !== 'ok') throw err('Pay your land tax first: the farmhands won\'t work.');
    if (n0(l.harvest_at) > now) throw err('The crops are still growing.');
    await store.saveWith(c, after(ch, { add: FARM_YIELD }));
    await cas(c, 'UPDATE game_land SET harvest_at = $2 WHERE id = $1 AND harvest_at = $3', [id, now + G.GAME_DAY_MS, l.harvest_at]);
    return { add: FARM_YIELD };
  });
}
// Taxes unpaid for LAND.seizeDays in-game days: the land and its building go back to the town.
async function sweepLand(now = Date.now()) {
  await store.init();
  const out = [];
  for (const l of (await pool().query('SELECT id, owner_id, tax_until, name FROM game_land WHERE owner_id IS NOT NULL')).rows) {
    if (W.dueStatus(n0(l.tax_until), now, G.LAND.seizeDays).status !== 'seize') continue;
    const r = await pool().query('UPDATE game_land SET owner_id = NULL, building = NULL, tax_until = 0, harvest_at = 0 WHERE id = $1 AND owner_id = $2 AND tax_until = $3', [l.id, l.owner_id, l.tax_until]);
    if (r.rowCount) { out.push({ id: l.id, ownerId: l.owner_id, name: l.name }); await pool().query('INSERT INTO game_claims (user_id, gold, reason) VALUES ($1, 0, $2)', [l.owner_id, `${l.name} seized for unpaid taxes`]); }
  }
  return out;
}
async function landOf(uid) { return (await pool().query('SELECT * FROM game_land WHERE owner_id = $1', [uid])).rows[0] || null; }

// ---------------- trades + bounty hunts ----------------
// Both characters (with the settled result) are written in one transaction, plus a trade log row.
async function commitTrade(chA, chB, settled) {
  return store.tx(async (c) => {
    await store.saveWith(c, { ...chA, bag: settled.a.bag, gold: settled.a.gold });
    await store.saveWith(c, { ...chB, bag: settled.b.bag, gold: settled.b.gold });
    await c.query('INSERT INTO game_trades (a_id, b_id, a_offer, b_offer) VALUES ($1, $2, $3, $4)', [chA.userId, chB.userId, JSON.stringify(settled.oa), JSON.stringify(settled.ob)]);
    return { ok: true };
  });
}
// One reward per hunter + target per New York day (stops two friends farming each other's bounty).
async function logHunt(hunterId, targetId, amount, now = Date.now()) {
  const day = L.nyDay(now);
  const r = await pool().query('INSERT INTO game_bounty_log (hunter_id, target_id, day, amount) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [hunterId, targetId, day, amount]);
  return r.rowCount > 0;
}
// Offline standing (bounty board shows offline wanted players too)
async function wantedList(limit = 20) {
  return (await pool().query('SELECT s.user_id, s.bounty, s.karma, c.name, c.level FROM game_standing s JOIN game_characters c ON c.user_id = s.user_id WHERE s.bounty > 0 ORDER BY s.bounty DESC LIMIT $1', [limit])).rows;
}

module.exports = { shops, shopSales, buyStall, stock, reprice, unstock, buyFromShop, collectTill, payUpkeep, renameShop, sweepShops, claims, takeClaim,
  lands, buyLand, build, payTax, harvest, sweepLand, landOf, commitTrade, logHunt, wantedList, FARM_YIELD, shopOpen };
