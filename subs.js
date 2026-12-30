// Fan subscriptions (wave 3), paid in tokens, never Stripe.
//
// - Paid members (tiers.PAID_ONLY.fanSubs) turn on a monthly price of 50-2000 tokens plus a perks text.
// - Any joined player (free or paid) can subscribe. The price is charged right away and then every 30 days by the
//   renewal job, with the same 20% platform fee and the same split as tips and unlocks (db.transfer / posts.splitPrice):
//   the fan's regular tokens are used first, then whole reward tokens; the fee comes out of the reward part first, and
//   whatever part of the creator's 80% was paid with reward tokens lands as reward tokens (never cash-out eligible).
// - A subscriber keeps the price they signed up at; a new price applies to new subscribers.
// - Renewal can't be paid: 3-day grace (access continues), retried every run; still unpaid → lapsed. Both are notified.
// - Cancel anytime: no refund, access until the end of the paid period, then it ends.
// - The creator turning subscriptions off (or losing paid membership, a ban, a block) stops renewals: access runs to the
//   end of the period already paid.
// - "Subscribers only" posts, reels and stories (visibility / audience 'subs') are visible to the creator, admins and
//   anyone whose fan_subs row has access_until in the future (active: the paid period; grace: the grace end).
const db = require('./db');
const tiers = require('./tiers');
const access = require('./access');
const pool = () => db.pool;

const PRICE_MIN = 50, PRICE_MAX = 2000;
const PERKS_MAX = 300;
const PERIOD_MS = 30 * 24 * 3600 * 1000;
const GRACE_MS = 3 * 24 * 3600 * 1000;
const clock = { now: () => Date.now() };
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const LIVE = "('active','grace')";

async function tx(fn) {
  const client = await pool().connect();
  try { await client.query('BEGIN'); const r = await fn(client); await client.query('COMMIT'); return r; }
  catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}
let notifications = null; // set by wire() (avoids a require cycle)
let sink = () => {};
function wire({ notify, notifyUser } = {}) { if (notify) notifications = notify; if (notifyUser) sink = notifyUser; }
const tell = (userId, type, opts) => (notifications ? notifications.notify(userId, type, opts).catch(() => null) : null);

function parsePrice(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < PRICE_MIN || n > PRICE_MAX) throw err(`Set a monthly price from ${PRICE_MIN} to ${PRICE_MAX} tokens.`);
  return n;
}

// ---------- Creator settings ----------
async function creatorRow(userId, client = pool()) {
  return (await client.query('SELECT id, username, member_status, is_banned, sub_price, sub_perks FROM users WHERE id = $1', [userId])).rows[0] || null;
}
// A creator is "offering" when they set a price and (with payments on) are a paid member. Admins count as paid.
function offering(u) {
  if (!u || u.is_banned || !(u.sub_price > 0)) return false;
  const admins = require('./admins');
  return admins.isAdmin(u) || !tiers.locked(u, 'fanSubs');
}
async function getSettings(userId) {
  const u = await creatorRow(userId);
  return { price: u?.sub_price || null, perks: u?.sub_perks || '', on: offering(u), min: PRICE_MIN, max: PRICE_MAX, perksMax: PERKS_MAX,
    feePercent: db.FEE_BPS / 100, ...(await creatorSummary(userId)) };
}
async function setSettings(user, { price, perks, on } = {}) {
  const admins = require('./admins');
  if (on === false || price === null || price === '') {
    await pool().query('UPDATE users SET sub_price = NULL WHERE id = $1', [user.id]);
    return getSettings(user.id);
  }
  if (tiers.locked(user, 'fanSubs') && !admins.isAdmin(user)) throw Object.assign(err(tiers.upgradeError('fanSubs').error, 403), { body: tiers.upgradeError('fanSubs') });
  const p = parsePrice(price);
  const k = String(perks ?? '').replace(/\r\n/g, '\n').trim();
  if (k.length > PERKS_MAX) throw err(`Perks can be up to ${PERKS_MAX} characters.`);
  await pool().query('UPDATE users SET sub_price = $2, sub_perks = $3 WHERE id = $1', [user.id, p, k]);
  return getSettings(user.id);
}

// ---------- Access ----------
async function isSubscriber(fanId, creatorId) {
  if (!fanId || !creatorId) return false;
  if (fanId === creatorId) return true;
  const r = await pool().query(`SELECT 1 FROM fan_subs WHERE fan_id = $1 AND creator_id = $2 AND status IN ${LIVE} AND access_until > $3`, [fanId, creatorId, new Date(clock.now())]);
  return r.rows.length > 0;
}
// Creator ids this viewer currently has subscriber access to.
async function subscribedCreatorIds(fanId) {
  if (!fanId) return [];
  const r = await pool().query(`SELECT creator_id FROM fan_subs WHERE fan_id = $1 AND status IN ${LIVE} AND access_until > $2`, [fanId, new Date(clock.now())]);
  return r.rows.map((x) => x.creator_id);
}
// Of these fan ids, which subscribe to this creator (for the comment badge).
async function subscribersAmong(creatorId, fanIds) {
  const ids = [...new Set(fanIds)].filter((x) => x && x !== creatorId);
  if (!ids.length) return new Set();
  const r = await pool().query(`SELECT fan_id FROM fan_subs WHERE creator_id = $1 AND status IN ${LIVE} AND access_until > $2 AND fan_id IN (${ids.map((_, i) => '$' + (i + 3)).join(',')})`,
    [creatorId, new Date(clock.now()), ...ids]);
  return new Set(r.rows.map((x) => x.fan_id));
}

// ---------- Charging ----------
// Moves `price` from fan to creator inside `client`'s transaction. Returns the split, or null when the fan can't pay.
async function charge(client, sub, kind) {
  const rows = (await client.query('SELECT id, tokens, reward_halves, is_banned FROM users WHERE id IN ($1, $2) ORDER BY id FOR UPDATE', [sub.fan_id, sub.creator_id])).rows;
  const fan = rows.find((r) => r.id === sub.fan_id), creator = rows.find((r) => r.id === sub.creator_id);
  if (!fan || !creator || creator.is_banned || fan.is_banned) return null;
  if (db.spendable(fan) < sub.price) return null;
  const s = require('./posts').splitPrice(sub.price, fan);
  await client.query('UPDATE users SET tokens = tokens - $1::int, reward_halves = reward_halves - $2::int WHERE id = $3', [s.fromTokens, s.fromReward * 2, sub.fan_id]);
  await client.query('UPDATE users SET tokens = tokens + $1::int, earned = earned + $1::int, reward_halves = reward_halves + $2::int WHERE id = $3', [s.cashNet, s.rewardNet * 2, sub.creator_id]);
  await client.query("INSERT INTO ledger (kind, from_user, to_user, amount, fee, net) VALUES ('fan_sub', $1, $2, $3, $4, $5)", [sub.fan_id, sub.creator_id, s.price, s.fee, s.net]);
  await client.query('INSERT INTO fan_sub_payments (sub_id, fan_id, creator_id, kind, price, fee, cash_net, reward_net) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [sub.id, sub.fan_id, sub.creator_id, kind, s.price, s.fee, s.cashNet, s.rewardNet]);
  return s;
}

const shapeSub = (r) => (!r ? null : { price: r.price, status: r.status, cancelAtPeriodEnd: !!r.cancel_at_period_end, periodEnd: r.period_end, graceUntil: r.grace_until,
  accessUntil: r.access_until, startedAt: r.started_at, active: ['active', 'grace'].includes(r.status) && new Date(r.access_until).getTime() > clock.now() });

async function findCreator(username) {
  const r = await pool().query('SELECT id, username, member_status, is_banned, sub_price, sub_perks FROM users WHERE lower(username) = lower($1)', [String(username || '').replace(/^\$/, '').trim()]);
  const u = r.rows[0];
  if (!u || u.is_banned) throw err('No player with that username.', 404);
  return u;
}

async function subscribe(fan, username) {
  if (!tiers.hasJoined(fan)) throw Object.assign(err(tiers.joinError('subscribe').error, 403), { body: tiers.joinError('subscribe') });
  const c = await findCreator(username);
  if (c.id === fan.id) throw err("You can't subscribe to yourself.");
  if (await access.isBlocked(fan.id, c.id)) throw err('No player with that username.', 404);
  if (!offering(c)) throw err(`$${c.username} doesn't offer subscriptions right now.`, 409);
  const now = new Date(clock.now());
  const r = await tx(async (client) => {
    const cur = (await client.query('SELECT * FROM fan_subs WHERE fan_id = $1 AND creator_id = $2 FOR UPDATE', [fan.id, c.id])).rows[0];
    if (cur && ['active', 'grace'].includes(cur.status) && new Date(cur.access_until) > now) {
      if (cur.status === 'active' && cur.cancel_at_period_end) { // changed their mind: keep renewing, no charge now
        const u = await client.query('UPDATE fan_subs SET cancel_at_period_end = FALSE WHERE id = $1 RETURNING *', [cur.id]);
        return { resumed: true, row: u.rows[0], charged: 0 };
      }
      if (cur.status === 'active') return { already: true, row: cur, charged: 0 };
      // In grace: subscribing again pays the overdue renewal now.
    }
    const price = cur && cur.status === 'grace' && new Date(cur.access_until) > now ? cur.price : c.sub_price;
    const fanRow = (await client.query('SELECT tokens, reward_halves FROM users WHERE id = $1 FOR UPDATE', [fan.id])).rows[0];
    if (!fanRow || db.spendable(fanRow) < price) throw err(`Not enough tokens. A subscription to $${c.username} costs ${price} tokens a month.`, 402);
    let row = cur;
    const end = new Date(now.getTime() + PERIOD_MS);
    if (!row) row = (await client.query('INSERT INTO fan_subs (fan_id, creator_id, price, status, period_end, access_until, started_at) VALUES ($1,$2,$3,\'active\',$4,$4,$5) RETURNING *', [fan.id, c.id, price, end, now])).rows[0];
    const s = await charge(client, { ...row, price }, cur ? (cur.status === 'grace' ? 'renewal' : 'restart') : 'start');
    if (!s) throw err(`Not enough tokens. A subscription to $${c.username} costs ${price} tokens a month.`, 402);
    const u = await client.query(`UPDATE fan_subs SET price = $2, status = 'active', cancel_at_period_end = FALSE, period_end = $3, grace_until = NULL, access_until = $3,
      ended_at = NULL${cur && cur.status !== 'grace' ? ', started_at = $4' : ''} WHERE id = $1 RETURNING *`, cur && cur.status !== 'grace' ? [row.id, price, end, now] : [row.id, price, end]);
    return { row: u.rows[0], charged: price, fee: s.fee, net: s.net, creatorId: c.id, wasGrace: cur?.status === 'grace' };
  });
  if (r.charged) {
    sink(c.id, { type: 'tokens-received' });
    if (r.wasGrace) {
      await tell(c.id, 'sub_renewed', { actorId: fan.id, text: `renewed their subscription (${r.charged} tokens)`, link: '/stats' });
    } else {
      await tell(c.id, 'sub_new', { actorId: fan.id, text: `subscribed to you for ${r.charged} tokens/mo`, link: '/stats' });
    }
  }
  return { creator: c.username, charged: r.charged || 0, already: !!r.already, resumed: !!r.resumed, subscription: shapeSub(r.row) };
}

async function cancel(fanId, username) {
  const c = await findCreator(username);
  const r = await pool().query(`UPDATE fan_subs SET cancel_at_period_end = TRUE WHERE fan_id = $1 AND creator_id = $2 AND status = 'active' RETURNING *`, [fanId, c.id]);
  if (!r.rows[0]) {
    // In grace (renewal unpaid): canceling ends it now; nothing more is owed.
    const g = await pool().query(`UPDATE fan_subs SET status = 'canceled', access_until = $3, ended_at = $3 WHERE fan_id = $1 AND creator_id = $2 AND status = 'grace' RETURNING *`, [fanId, c.id, new Date(clock.now())]);
    if (!g.rows[0]) throw err("You're not subscribed.", 404);
    return { creator: c.username, subscription: shapeSub(g.rows[0]) };
  }
  await tell(c.id, 'sub_canceled', { actorId: fanId, text: `canceled their subscription (access until ${new Date(r.rows[0].period_end).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })})`, link: '/stats', dedupe: `subcancel:${r.rows[0].id}:${new Date(r.rows[0].period_end).getTime()}` });
  return { creator: c.username, subscription: shapeSub(r.rows[0]) };
}

// For a profile: the creator's offer and this viewer's subscription.
async function offerFor(creatorId, viewerId) {
  const c = await creatorRow(creatorId);
  const on = offering(c);
  let mine = null;
  if (viewerId && viewerId !== creatorId) {
    const r = await pool().query('SELECT * FROM fan_subs WHERE fan_id = $1 AND creator_id = $2', [viewerId, creatorId]);
    mine = shapeSub(r.rows[0]);
    if (mine && !mine.active) mine = null;
  }
  if (!on && !mine) return null;
  return { on, price: on ? c.sub_price : null, perks: on ? c.sub_perks : '', subscription: mine };
}
async function mySubscriptions(fanId) {
  const r = await pool().query(`SELECT f.*, u.username FROM fan_subs f JOIN users u ON u.id = f.creator_id WHERE f.fan_id = $1 AND f.status IN ${LIVE} AND f.access_until > $2 ORDER BY f.started_at DESC`, [fanId, new Date(clock.now())]);
  return r.rows.map((x) => ({ creator: x.username, ...shapeSub(x) }));
}

// ---------- Creator dashboard ----------
async function creatorSummary(creatorId) {
  const now = new Date(clock.now());
  const n = (await pool().query(`SELECT count(*)::int AS n FROM fan_subs WHERE creator_id = $1 AND status IN ${LIVE} AND access_until > $2`, [creatorId, now])).rows[0].n;
  const since = new Date(clock.now() - PERIOD_MS);
  const e = (await pool().query('SELECT COALESCE(sum(cash_net), 0)::int AS c, COALESCE(sum(reward_net), 0)::int AS r, count(*)::int AS k FROM fan_sub_payments WHERE creator_id = $1 AND created_at > $2', [creatorId, since])).rows[0];
  return { subscribers: n, monthlyEarnings: e.c + e.r, monthlyEarnedCash: e.c, monthlyEarnedReward: e.r, monthlyPayments: e.k };
}
async function subscriberList(creatorId) {
  const r = await pool().query(`SELECT f.price, f.status, f.cancel_at_period_end, f.period_end, f.grace_until, f.access_until, f.started_at, u.username
    FROM fan_subs f JOIN users u ON u.id = f.fan_id WHERE f.creator_id = $1 AND f.status IN ${LIVE} AND f.access_until > $2 ORDER BY f.started_at DESC LIMIT 500`, [creatorId, new Date(clock.now())]);
  return r.rows.map((x) => ({ username: x.username, ...shapeSub(x) }));
}

// ---------- Renewal job ----------
// Runs every few minutes. Returns counts (for logs and tests).
async function sweep() {
  const now = new Date(clock.now());
  const out = { renewed: 0, grace: 0, lapsed: 0, ended: 0 };
  const due = (await pool().query(`SELECT f.*, c.username AS creator_name, fu.username AS fan_name FROM fan_subs f JOIN users c ON c.id = f.creator_id JOIN users fu ON fu.id = f.fan_id
    WHERE (f.status = 'active' AND f.period_end <= $1) OR (f.status = 'grace') ORDER BY f.id LIMIT 500`, [now])).rows;
  for (const s of due) {
    try {
      const creator = await creatorRow(s.creator_id);
      const blocked = await access.isBlocked(s.fan_id, s.creator_id);
      const stop = s.cancel_at_period_end || !offering(creator) || blocked;
      if (s.status === 'active' && stop) {
        await pool().query("UPDATE fan_subs SET status = 'canceled', ended_at = $2 WHERE id = $1 AND status = 'active'", [s.id, now]);
        out.ended++;
        if (!s.cancel_at_period_end && !blocked) await tell(s.fan_id, 'sub_ended', { actorId: s.creator_id, text: 'stopped offering subscriptions, so yours ended. You were not charged.', link: `/u/${encodeURIComponent(s.creator_name)}` });
        continue;
      }
      if (s.status === 'grace' && stop) {
        await pool().query("UPDATE fan_subs SET status = 'lapsed', access_until = $2, ended_at = $2 WHERE id = $1 AND status = 'grace'", [s.id, now]);
        out.ended++;
        continue;
      }
      const paid = await tx(async (client) => {
        const cur = (await client.query('SELECT * FROM fan_subs WHERE id = $1 FOR UPDATE', [s.id])).rows[0];
        if (!cur || cur.status !== s.status) return null;
        const ch = await charge(client, cur, 'renewal');
        if (!ch) return false;
        // On time: the next period starts where the last one ended. Paid during grace: a fresh 30 days from now.
        let end = new Date((cur.status === 'active' ? new Date(cur.period_end).getTime() : now.getTime()) + PERIOD_MS);
        if (end <= now) end = new Date(now.getTime() + PERIOD_MS); // the job was down for a long time
        await client.query("UPDATE fan_subs SET status = 'active', period_end = $2, access_until = $2, grace_until = NULL WHERE id = $1", [cur.id, end]);
        return ch;
      });
      if (paid === null) continue;
      if (paid) {
        out.renewed++;
        sink(s.creator_id, { type: 'tokens-received' }); sink(s.fan_id, { type: 'tokens-received' });
        await tell(s.fan_id, 'sub_renewed', { actorId: s.creator_id, text: `subscription renewed: ${s.price} tokens`, link: `/u/${encodeURIComponent(s.creator_name)}` });
        await tell(s.creator_id, 'sub_renewed', { actorId: s.fan_id, text: `renewed their subscription (${s.price} tokens)`, link: '/stats' });
        continue;
      }
      if (s.status === 'active') { // first failure: 3-day grace, access continues
        const until = new Date(new Date(s.period_end).getTime() + GRACE_MS);
        await pool().query("UPDATE fan_subs SET status = 'grace', grace_until = $2, access_until = $2 WHERE id = $1 AND status = 'active'", [s.id, until]);
        out.grace++;
        const day = until.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/New_York' });
        await tell(s.fan_id, 'sub_failed', { actorId: s.creator_id, text: `subscription couldn't renew: you need ${s.price} tokens. Top up by ${day} to keep access.`, link: '/?wallet=1', dedupe: `subfail:${s.id}:${new Date(s.period_end).getTime()}` });
        await tell(s.creator_id, 'sub_failed', { actorId: s.fan_id, text: `couldn't pay their renewal. They have until ${day} (3-day grace).`, link: '/stats', dedupe: `subfail:${s.id}:${new Date(s.period_end).getTime()}` });
      } else if (new Date(s.grace_until).getTime() <= now.getTime()) {
        await pool().query("UPDATE fan_subs SET status = 'lapsed', access_until = $2, ended_at = $2 WHERE id = $1 AND status = 'grace'", [s.id, now]);
        out.lapsed++;
        await tell(s.fan_id, 'sub_lapsed', { actorId: s.creator_id, text: 'subscription lapsed after 3 days without enough tokens. Subscribe again anytime.', link: `/u/${encodeURIComponent(s.creator_name)}` });
        await tell(s.creator_id, 'sub_lapsed', { actorId: s.fan_id, text: 'subscription lapsed (renewal unpaid after the 3-day grace).', link: '/stats' });
      }
    } catch (e) { console.error('fan sub renewal failed:', s.id, e.message); }
  }
  return out;
}

// Account deletion / creator leaving: end everything now (no refunds).
async function endAllFor(userId, client = pool()) {
  const now = new Date(clock.now());
  await client.query(`UPDATE fan_subs SET status = 'canceled', access_until = $2, ended_at = $2 WHERE (fan_id = $1 OR creator_id = $1) AND status IN ${LIVE}`, [userId, now]);
}

module.exports = { clock, PRICE_MIN, PRICE_MAX, PERKS_MAX, PERIOD_MS, GRACE_MS, wire, parsePrice, offering, getSettings, setSettings, isSubscriber,
  subscribedCreatorIds, subscribersAmong, subscribe, cancel, offerFor, mySubscriptions, creatorSummary, subscriberList, sweep, endAllFor };
