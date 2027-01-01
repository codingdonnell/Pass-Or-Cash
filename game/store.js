// Isekai mini-MMO: Postgres persistence (tables are created here with IF NOT EXISTS; db.js is untouched).
// Characters, inventory (bag + home storage), blueprints, the game reward-token log, and property plots.
const db = require('../db');
const G = require('./data');
const L = require('./logic');
const W = require('./law');
const GEAR = require('./gear');
const pool = () => db.pool;

async function tx(fn) {
  const client = await pool().connect();
  try { await client.query('BEGIN'); const r = await fn(client); await client.query('COMMIT'); return r; }
  catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

let ready = null;
function init() {
  if (!db.enabled) return Promise.resolve();
  if (!ready) ready = pool().query(`
    CREATE TABLE IF NOT EXISTS game_characters (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      name TEXT,
      origin TEXT NOT NULL,
      rerolls INTEGER NOT NULL DEFAULT 0,
      created BOOLEAN NOT NULL DEFAULT FALSE,
      level INTEGER NOT NULL DEFAULT 1,
      xp INTEGER NOT NULL DEFAULT 0,
      gold INTEGER NOT NULL DEFAULT 0,
      skills TEXT NOT NULL DEFAULT '[]',
      skill_uses TEXT NOT NULL DEFAULT '{}',
      absorb TEXT NOT NULL DEFAULT '{}',
      zone TEXT NOT NULL DEFAULT 'forest',
      x REAL NOT NULL DEFAULT 4,
      y REAL NOT NULL DEFAULT 24,
      hp INTEGER,
      quest_day TEXT,
      quest_progress TEXT NOT NULL DEFAULT '{}',
      quests_done TEXT NOT NULL DEFAULT '[]',
      buffs TEXT NOT NULL DEFAULT '{}',
      intro_done BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS game_inventory (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      place TEXT NOT NULL,
      item TEXT NOT NULL,
      qty INTEGER NOT NULL,
      PRIMARY KEY (user_id, place, item)
    );
    CREATE TABLE IF NOT EXISTS game_blueprints (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blueprint TEXT NOT NULL,
      learned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, blueprint)
    );
    CREATE TABLE IF NOT EXISTS game_rewards (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      source TEXT NOT NULL,
      tokens INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (user_id, day, source)
    );
    CREATE TABLE IF NOT EXISTS game_plots (
      id TEXT PRIMARY KEY,
      zone TEXT NOT NULL,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      rent_price INTEGER,
      max_days INTEGER NOT NULL DEFAULT 7,
      renter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      rent_until TIMESTAMPTZ,
      evict_at_end BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    -- update 2: standing (karma, faction rep, bounty, jail, bank gold), player shops, land, trades, claims, bounty hunts
    CREATE TABLE IF NOT EXISTS game_standing (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      karma INTEGER NOT NULL DEFAULT 0,
      rep TEXT NOT NULL DEFAULT '{}',
      bounty INTEGER NOT NULL DEFAULT 0,
      jail_until BIGINT NOT NULL DEFAULT 0,
      bank INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS game_shops (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      title TEXT,
      upkeep_until BIGINT NOT NULL DEFAULT 0,
      till INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS game_shop_stock (
      shop_id TEXT NOT NULL,
      item TEXT NOT NULL,
      qty INTEGER NOT NULL,
      price INTEGER NOT NULL,
      PRIMARY KEY (shop_id, item)
    );
    CREATE TABLE IF NOT EXISTS game_shop_sales (
      id SERIAL PRIMARY KEY,
      shop_id TEXT NOT NULL,
      buyer_id INTEGER,
      buyer_name TEXT,
      item TEXT NOT NULL,
      qty INTEGER NOT NULL,
      total INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS game_land (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      building TEXT,
      tax_until BIGINT NOT NULL DEFAULT 0,
      harvest_at BIGINT NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS game_claims (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item TEXT,
      qty INTEGER NOT NULL DEFAULT 0,
      gold INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS game_trades (
      id SERIAL PRIMARY KEY,
      a_id INTEGER NOT NULL,
      b_id INTEGER NOT NULL,
      a_offer TEXT NOT NULL,
      b_offer TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    -- gear update: armory items, equipment, familiars, talents and the armory restock log, one JSON document per character
    -- (versioned; gear.migrate upgrades older or missing documents on load)
    CREATE TABLE IF NOT EXISTS game_gear (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data TEXT NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS game_bounty_log (
      hunter_id INTEGER NOT NULL,
      target_id INTEGER NOT NULL,
      day TEXT NOT NULL,
      amount INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (hunter_id, target_id, day)
    );
  `).then(async () => {
    const M = G.maps();
    for (const p of M.town.plots) {
      await pool().query('INSERT INTO game_plots (id, zone, name, price) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING', [p.id, 'town', p.name, p.price]);
    }
    for (const s of M.town.stalls) await pool().query('INSERT INTO game_shops (id, name, price) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING', [s.id, s.name, s.price]);
    for (const l of M.forest.parcels) await pool().query('INSERT INTO game_land (id, name, price) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING', [l.id, l.name, l.price]);
  });
  return ready;
}

const J = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } };
function rowToChar(r, inv, bps) {
  const bag = {}, home = {};
  for (const x of inv || []) (x.place === 'home' ? home : bag)[x.item] = x.qty;
  return { userId: r.user_id, name: r.name, origin: r.origin, rerolls: r.rerolls, created: r.created, level: r.level, xp: r.xp, gold: r.gold,
    skills: J(r.skills, []), skillUses: J(r.skill_uses, {}), absorb: J(r.absorb, {}), zone: r.zone, x: Number(r.x), y: Number(r.y), hp: r.hp,
    questDay: r.quest_day, questProgress: J(r.quest_progress, {}), questsDone: J(r.quests_done, []), buffs: J(r.buffs, {}), introDone: r.intro_done,
    bag, home, blueprints: (bps || []).map((b) => b.blueprint) };
}

async function getChar(userId) {
  await init();
  const r = (await pool().query('SELECT * FROM game_characters WHERE user_id = $1', [userId])).rows[0];
  if (!r) return null;
  const inv = (await pool().query('SELECT place, item, qty FROM game_inventory WHERE user_id = $1', [userId])).rows;
  const bps = (await pool().query('SELECT blueprint FROM game_blueprints WHERE user_id = $1', [userId])).rows;
  const ch = rowToChar(r, inv, bps);
  const st = (await pool().query('SELECT * FROM game_standing WHERE user_id = $1', [userId])).rows[0];
  ch.standing = W.normStanding(st ? { karma: st.karma, rep: J(st.rep, {}), bounty: st.bounty, jailUntil: Number(st.jail_until), bank: st.bank } : null);
  const gr = (await pool().query('SELECT data FROM game_gear WHERE user_id = $1', [userId])).rows[0];
  ch.gear = GEAR.migrate(gr ? gr.data : null, ch.level); // a save from before gear existed gets the starter kit
  return ch;
}

// Character creation step 1: the System rolls a random origin (server side). One reroll, then it's fixed.
async function roll(userId, rand = Math.random) {
  await init();
  return tx(async (c) => {
    const cur = (await c.query('SELECT origin, rerolls, created FROM game_characters WHERE user_id = $1 FOR UPDATE', [userId])).rows[0];
    if (!cur) {
      const origin = L.rollOrigin(rand);
      await c.query('INSERT INTO game_characters (user_id, origin) VALUES ($1, $2)', [userId, origin]);
      return { origin, rerollsLeft: 1 };
    }
    if (cur.created) throw Object.assign(new Error('Your character already exists.'), { status: 409 });
    return { origin: cur.origin, rerollsLeft: Math.max(0, 1 - cur.rerolls) };
  });
}
async function reroll(userId, rand = Math.random) {
  await init();
  return tx(async (c) => {
    const cur = (await c.query('SELECT origin, rerolls, created FROM game_characters WHERE user_id = $1 FOR UPDATE', [userId])).rows[0];
    if (!cur) throw Object.assign(new Error('Roll first.'), { status: 400 });
    if (cur.created) throw Object.assign(new Error('Your character already exists.'), { status: 409 });
    if (cur.rerolls >= 1) throw Object.assign(new Error('You already used your one reroll.'), { status: 409 });
    const origin = L.rollOrigin(rand, cur.origin);
    await c.query('UPDATE game_characters SET origin = $2, rerolls = rerolls + 1 WHERE user_id = $1', [userId, origin]);
    return { origin, rerollsLeft: 0 };
  });
}
// Step 2: name + exactly 3 Major Skills. Locked forever after this.
async function create(userId, { name, skills }) {
  await init();
  const nm = String(name || '').trim().replace(/\s+/g, ' ');
  if (!/^[\p{L}\p{N} _'-]{2,16}$/u.test(nm)) throw Object.assign(new Error('Name: 2-16 letters, numbers, spaces, _ \' -'), { status: 400 });
  const sk = L.validateSkills(skills);
  return tx(async (c) => {
    const cur = (await c.query('SELECT origin, created FROM game_characters WHERE user_id = $1 FOR UPDATE', [userId])).rows[0];
    if (!cur) throw Object.assign(new Error('Roll your origin first.'), { status: 400 });
    if (cur.created) throw Object.assign(new Error('Your Major Skills are locked and cannot be changed.'), { status: 409 });
    const taken = (await c.query('SELECT 1 FROM game_characters WHERE lower(name) = lower($1) AND user_id <> $2', [nm, userId])).rows.length;
    if (taken) throw Object.assign(new Error('That name is taken in this world.'), { status: 409 });
    const o = G.ORIGINS[cur.origin];
    const m = G.maps()[o.start];
    await c.query(`UPDATE game_characters SET name = $2, skills = $3, skill_uses = $4, created = TRUE, gold = $5, zone = $6, x = $7, y = $8, updated_at = now() WHERE user_id = $1`,
      [userId, nm, JSON.stringify(sk), JSON.stringify(Object.fromEntries(sk.map((k) => [k, 0]))), o.gold, o.start, m.spawn[0] + 0.5, m.spawn[1] + 0.5]);
    // starter kit
    for (const [item, qty] of [['potion', 2], ['bandage', 3]]) await c.query('INSERT INTO game_inventory (user_id, place, item, qty) VALUES ($1, $2, $3, $4)', [userId, 'bag', item, qty]);
    return { ok: true };
  });
}

// Saves a live character (whole state). Inventory rows are replaced. saveWith runs inside a caller's transaction, so a
// shop sale, a trade or a land purchase writes the gold/items and the other side's rows atomically.
async function save(ch) { await init(); return tx((c) => saveWith(c, ch)); }
async function saveWith(c, ch) {
  {
    await c.query(`UPDATE game_characters SET level = $2, xp = $3, gold = $4, skill_uses = $5, absorb = $6, zone = $7, x = $8, y = $9, hp = $10,
      quest_day = $11, quest_progress = $12, quests_done = $13, buffs = $14, intro_done = $15, updated_at = now() WHERE user_id = $1`,
    [ch.userId, ch.level, ch.xp, Math.max(0, Math.floor(ch.gold)), JSON.stringify(ch.skillUses), JSON.stringify(ch.absorb || {}), ch.zone, ch.x, ch.y, Math.max(0, Math.round(ch.hp || 0)),
      ch.questDay, JSON.stringify(ch.questProgress || {}), JSON.stringify(ch.questsDone || []), JSON.stringify(ch.buffs || {}), !!ch.introDone]);
    await c.query('DELETE FROM game_inventory WHERE user_id = $1', [ch.userId]);
    for (const [place, inv] of [['bag', ch.bag], ['home', ch.home]]) for (const [item, qty] of Object.entries(inv || {})) {
      if (qty > 0 && G.ITEMS[item]) await c.query('INSERT INTO game_inventory (user_id, place, item, qty) VALUES ($1, $2, $3, $4)', [ch.userId, place, item, Math.floor(qty)]);
    }
    for (const bp of ch.blueprints || []) await c.query('INSERT INTO game_blueprints (user_id, blueprint) VALUES ($1, $2) ON CONFLICT DO NOTHING', [ch.userId, bp]);
    if (ch.standing) {
      const st = W.normStanding(ch.standing);
      const args = [ch.userId, st.karma, JSON.stringify(st.rep), st.bounty, Math.floor(st.jailUntil || 0), st.bank];
      const u = await c.query('UPDATE game_standing SET karma = $2, rep = $3, bounty = $4, jail_until = $5, bank = $6, updated_at = now() WHERE user_id = $1', args);
      if (!u.rowCount) await c.query('INSERT INTO game_standing (user_id, karma, rep, bounty, jail_until, bank) VALUES ($1, $2, $3, $4, $5, $6)', args);
    }
    if (ch.gear) {
      const data = JSON.stringify(ch.gear);
      const g = await c.query('UPDATE game_gear SET data = $2, updated_at = now() WHERE user_id = $1', [ch.userId, data]);
      if (!g.rowCount) await c.query('INSERT INTO game_gear (user_id, data) VALUES ($1, $2)', [ch.userId, data]);
    }
  }
}

// ---------- Reward tokens (in-app only): max 5 per quest/event, 15 per player per New York day ----------
// source is unique per day (a quest id, or an event instance id), so a reward can't be claimed twice.
async function grantTokens(userId, source, requested, now = Date.now()) {
  await init();
  const day = L.nyDay(now);
  return tx(async (c) => {
    const u = (await c.query('SELECT id, member_status, is_banned FROM users WHERE id = $1 FOR UPDATE', [userId])).rows[0];
    if (!u || u.is_banned) return { granted: 0, reason: 'no-account' };
    const tiers = require('../tiers');
    if (!tiers.hasJoined(u)) return { granted: 0, reason: 'not-joined' };
    const dup = (await c.query('SELECT 1 FROM game_rewards WHERE user_id = $1 AND day = $2 AND source = $3', [userId, day, source])).rows.length;
    if (dup) return { granted: 0, reason: 'already' };
    const today = (await c.query('SELECT COALESCE(SUM(tokens), 0)::int AS n FROM game_rewards WHERE user_id = $1 AND day = $2', [userId, day])).rows[0].n;
    const grant = L.tokenGrant(requested, today);
    await c.query('INSERT INTO game_rewards (user_id, day, source, tokens) VALUES ($1, $2, $3, $4)', [userId, day, source, grant]);
    if (grant > 0) {
      await c.query('UPDATE users SET reward_halves = reward_halves + $1::int WHERE id = $2', [grant * 2, userId]);
      await c.query("INSERT INTO ledger (kind, to_user, amount, net, halves) VALUES ('game_reward', $1, 0, 0, $2)", [userId, grant * 2]);
    }
    return { granted: grant, today: today + grant, reason: grant ? 'ok' : 'cap' };
  });
}
async function tokensToday(userId, now = Date.now()) {
  await init();
  return (await pool().query('SELECT COALESCE(SUM(tokens), 0)::int AS n FROM game_rewards WHERE user_id = $1 AND day = $2', [userId, L.nyDay(now)])).rows[0].n;
}

// ---------- Profile rank badge ----------
async function rankFor(username) {
  await init();
  const r = (await pool().query(`SELECT g.name, g.level, g.origin FROM game_characters g JOIN users u ON u.id = g.user_id WHERE lower(u.username) = lower($1) AND g.created`, [username])).rows[0];
  if (!r) return null;
  const rank = G.rankOf(r.level);
  return { name: r.name, level: r.level, rank: rank.id, title: rank.title, color: rank.css, origin: G.ORIGINS[r.origin]?.name };
}

// ---------- Property (in-game gold only) ----------
function plotView(p, me, now = Date.now()) {
  const until = p.rent_until ? new Date(p.rent_until).getTime() : 0;
  const rented = !!p.renter_id && until > now;
  return { id: p.id, name: p.name, price: p.price, owned: !!p.owner_id, mine: !!me && p.owner_id === me, ownerName: p.owner_name || null,
    rentPrice: p.rent_price, maxDays: p.max_days, rented, renterName: rented ? p.renter_name : null, renting: !!me && rented && p.renter_id === me,
    rentUntil: rented ? new Date(until).toISOString() : null, evictAtEnd: !!p.evict_at_end, forRent: !!p.owner_id && p.rent_price != null && !rented };
}
async function plots(me) {
  await init();
  const rows = (await pool().query(`SELECT p.*, o.name AS owner_name, r.name AS renter_name FROM game_plots p
    LEFT JOIN game_characters o ON o.user_id = p.owner_id LEFT JOIN game_characters r ON r.user_id = p.renter_id ORDER BY p.id`)).rows;
  return rows.map((p) => plotView(p, me));
}
// The plot a player lives in: one they rent (active term) or one they own and aren't renting out.
async function homeOf(userId, now = Date.now()) {
  await init();
  const rows = (await pool().query('SELECT * FROM game_plots WHERE owner_id = $1 OR renter_id = $1', [userId])).rows;
  const rent = rows.find((p) => p.renter_id === userId && new Date(p.rent_until).getTime() > now);
  if (rent) return rent.id;
  const own = rows.find((p) => p.owner_id === userId && !(p.renter_id && new Date(p.rent_until).getTime() > now));
  return own ? own.id : null;
}
const err = (m, status = 400) => Object.assign(new Error(m), { status });
// gold moves are done here in one transaction; the game server mirrors them onto live characters.
async function buyPlot(userId, plotId, { gold }) {
  await init();
  return tx(async (c) => {
    const p = (await c.query('SELECT * FROM game_plots WHERE id = $1 FOR UPDATE', [plotId])).rows[0];
    if (!p) throw err('No such plot.', 404);
    if (p.owner_id) throw err('This plot already has an owner.', 409);
    const mine = (await c.query('SELECT count(*)::int AS n FROM game_plots WHERE owner_id = $1', [userId])).rows[0].n;
    if (mine >= 1) throw err('You can own one property at a time.', 409);
    if (gold < p.price) throw err(`You need ${p.price} gold.`, 402);
    await c.query('UPDATE game_plots SET owner_id = $2, rent_price = NULL, renter_id = NULL, rent_until = NULL, evict_at_end = FALSE, updated_at = now() WHERE id = $1', [plotId, userId]);
    return { cost: p.price };
  });
}
async function setRent(userId, plotId, { price, maxDays }) {
  await init();
  return tx(async (c) => {
    const p = (await c.query('SELECT * FROM game_plots WHERE id = $1 FOR UPDATE', [plotId])).rows[0];
    if (!p || p.owner_id !== userId) throw err('Only the owner can do that.', 403);
    const off = price === null || price === undefined || price === '' || price === false;
    const pr = off ? null : Math.floor(Number(price));
    if (!off && !(pr >= G.RENT_MIN && pr <= G.RENT_MAX)) throw err(`Rent must be ${G.RENT_MIN}-${G.RENT_MAX} gold per in-game day.`);
    const md = Math.floor(Number(maxDays) || G.TERM_MAX_DAYS);
    if (!(md >= 1 && md <= G.TERM_MAX_DAYS)) throw err(`Terms are 1-${G.TERM_MAX_DAYS} in-game days.`);
    await c.query('UPDATE game_plots SET rent_price = $2, max_days = $3, updated_at = now() WHERE id = $1', [plotId, pr, md]);
    return { ok: true };
  });
}
// Rent: the renter pays price x days up front; the owner gets the gold. One rental at a time per player.
async function rentPlot(userId, plotId, days, { gold }, now = Date.now()) {
  await init();
  return tx(async (c) => {
    const p = (await c.query('SELECT * FROM game_plots WHERE id = $1 FOR UPDATE', [plotId])).rows[0];
    if (!p || !p.owner_id) throw err('This plot is not for rent.', 404);
    if (p.owner_id === userId) throw err('You own this property.', 409);
    if (p.rent_price == null) throw err('The owner is not renting it out.', 409);
    if (p.renter_id && new Date(p.rent_until).getTime() > now) throw err('Someone is renting it right now.', 409);
    const d = Math.floor(Number(days));
    if (!(d >= 1 && d <= p.max_days)) throw err(`Rent for 1-${p.max_days} in-game days.`);
    const other = (await c.query('SELECT 1 FROM game_plots WHERE renter_id = $1 AND rent_until > $2', [userId, new Date(now)])).rows.length;
    if (other) throw err('You already rent a home.', 409);
    const cost = p.rent_price * d;
    if (gold < cost) throw err(`You need ${cost} gold.`, 402);
    const until = new Date(now + d * G.GAME_DAY_MS);
    await c.query('UPDATE game_plots SET renter_id = $2, rent_until = $3, evict_at_end = FALSE, updated_at = now() WHERE id = $1', [plotId, userId, until]);
    // offline owner: credit the DB row directly (a live owner is credited by the game server and saved)
    return { cost, ownerId: p.owner_id, until: until.toISOString() };
  });
}
async function creditGold(userId, amount) { await pool().query('UPDATE game_characters SET gold = gold + $2 WHERE user_id = $1', [userId, Math.floor(amount)]); }
// Owner: "evict at end of term" (no early eviction), or cancel that.
async function setEvict(userId, plotId, on) {
  await init();
  const p = (await pool().query('SELECT owner_id, renter_id FROM game_plots WHERE id = $1', [plotId])).rows[0];
  if (!p || p.owner_id !== userId) throw err('Only the owner can do that.', 403);
  if (!p.renter_id) throw err('Nobody is renting it.', 409);
  await pool().query('UPDATE game_plots SET evict_at_end = $2, rent_price = CASE WHEN $2 THEN NULL ELSE rent_price END, updated_at = now() WHERE id = $1', [plotId, !!on]);
  return { ok: true };
}
// Expired terms end; the plot returns to the owner.
async function sweepRentals(now = Date.now()) {
  await init();
  const r = await pool().query('UPDATE game_plots SET renter_id = NULL, rent_until = NULL, evict_at_end = FALSE WHERE renter_id IS NOT NULL AND rent_until <= $1 RETURNING id', [new Date(now)]);
  return r.rows.map((x) => x.id);
}

module.exports = { init, tx, saveWith, getChar, roll, reroll, create, save, grantTokens, tokensToday, rankFor, plots, homeOf, buyPlot, setRent, rentPlot, creditGold, setEvict, sweepRentals, plotView };
