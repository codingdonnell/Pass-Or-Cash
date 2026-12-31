// Account bans and paid reinstatement.
// A banned account can't log in. Unless the ban is permanent (illegal content, threats, minors), the failed login
// returns a short-lived signed reinstate token that lets the player start a $40 Stripe Checkout (kind 'reinstate').
// When that payment lands (stripe/store.js recordPayment), the account is unbanned and starts from zero: token
// balances and pending cash-outs are forfeited, no join tokens, no referral bonuses.
const crypto = require('crypto');
const db = require('./db');

const REINSTATE_CENTS = 4000; // $40 (set when the join was $20; join is $10 since 2026-12-31)
const REINSTATE_TOKEN_MS = 30 * 60 * 1000;
const AUTO_BAN_BLOCKS = 3; // 24-hour public-room blocks ...
const AUTO_BAN_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // ... within 30 days = account ban (reinstatable)
const REASON_MAX = 300;

// Signing key: REINSTATE_SECRET if set, else derived from the Stripe webhook secret, else random per process
// (tokens then just stop working after a restart, which is fine for a 30-minute token).
const SECRET = process.env.REINSTATE_SECRET
  || (process.env.STRIPE_WEBHOOK_SECRET ? crypto.createHash('sha256').update('reinstate|' + process.env.STRIPE_WEBHOOK_SECRET).digest('hex') : crypto.randomBytes(32).toString('hex'));
const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (payload) => crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');

function issueReinstateToken(userId, now = Date.now()) {
  const payload = b64(JSON.stringify({ u: userId, e: now + REINSTATE_TOKEN_MS, p: 'reinstate' }));
  return `${payload}.${sign(payload)}`;
}
// Returns the user id, or null when the token is missing, forged or expired.
function verifyReinstateToken(token, now = Date.now()) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const want = sign(payload);
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  let d; try { d = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!d || d.p !== 'reinstate' || !Number.isInteger(d.u) || !(d.e > now)) return null;
  return d.u;
}

const BAN_MESSAGE = 'Your account was banned for breaking the rules. You can reinstate it for $40.';
const PERMANENT_MESSAGE = "Your account was permanently banned for breaking the rules and can't be reinstated.";

async function status(userId) {
  const r = await db.pool.query('SELECT id, username, is_banned, ban_permanent, ban_reason, banned_at, tokens, earned, reward_halves, member_status FROM users WHERE id = $1', [userId]);
  return r.rows[0] || null;
}

// Ban an account (logs it out everywhere). permanent=true means it can't be reinstated.
// onBanned(userId) lets server.js drop live connections. Returns the new status.
async function ban(userId, { permanent = false, reason = '' } = {}) {
  reason = String(reason || '').trim().slice(0, REASON_MAX) || null;
  await db.pool.query('UPDATE users SET is_banned = TRUE, ban_permanent = $2, ban_reason = $3, banned_at = now() WHERE id = $1', [userId, !!permanent, reason]);
  await db.pool.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  console.log(JSON.stringify({ event: 'account-ban', userId, permanent: !!permanent, reason }));
  return status(userId);
}
async function unban(userId) {
  await db.pool.query('UPDATE users SET is_banned = FALSE, ban_permanent = FALSE, ban_reason = NULL, banned_at = NULL WHERE id = $1', [userId]);
  console.log(JSON.stringify({ event: 'account-unban', userId }));
  return status(userId);
}

// Public rooms: 3 of the 24-hour public-room blocks within 30 days = account ban (not permanent, so reinstatable).
async function checkPublicRoomAutoBan(userId) {
  const n = (await db.pool.query('SELECT count(*)::int AS n FROM public_room_bans WHERE user_id = $1 AND created_at > $2',
    [userId, new Date(Date.now() - AUTO_BAN_WINDOW_MS)])).rows[0].n;
  if (n < AUTO_BAN_BLOCKS) return false;
  const u = await status(userId);
  if (!u || u.is_banned) return false;
  await ban(userId, { permanent: false, reason: `Automatic: blocked from public rooms ${n} times in 30 days` });
  return true;
}

// Inside recordPayment's transaction for a 'reinstate' payment. Unbans and zeroes the account.
// Returns { reinstated, forfeited: { tokens, rewardTokens, cashouts } } or { reinstated: false, reason }.
async function applyReinstatement(client, userId, { customerId, subscriptionId } = {}) {
  const u = (await client.query('SELECT id, is_banned, ban_permanent, tokens, earned, reward_halves FROM users WHERE id = $1 FOR UPDATE', [userId])).rows[0];
  if (!u) return { reinstated: false, reason: 'no-user' };
  if (u.ban_permanent) return { reinstated: false, reason: 'permanent' }; // paid after being marked permanent: refund by hand
  const forfeited = { tokens: 0, rewardTokens: 0, cashouts: 0 };
  if (u.is_banned) {
    if (u.tokens) {
      forfeited.tokens = u.tokens;
      await client.query("INSERT INTO ledger (kind, from_user, amount, net) VALUES ('ban_forfeit', $1, $2, $2)", [userId, u.tokens]);
    }
    if (u.reward_halves) {
      forfeited.rewardTokens = u.reward_halves / 2;
      await client.query("INSERT INTO ledger (kind, from_user, amount, net, halves) VALUES ('ban_forfeit', $1, 0, 0, $2)", [userId, u.reward_halves]);
    }
    const co = await client.query("UPDATE cashouts SET status = 'forfeited' WHERE user_id = $1 AND status = 'pending' RETURNING tokens", [userId]);
    forfeited.cashouts = co.rows.reduce((a, x) => a + x.tokens, 0);
    if (forfeited.cashouts) {
      await client.query("INSERT INTO ledger (kind, from_user, amount, net) VALUES ('ban_forfeit', $1, $2, $2)", [userId, forfeited.cashouts]);
    }
    await client.query('UPDATE users SET tokens = 0, earned = 0, reward_halves = 0, is_banned = FALSE, ban_permanent = FALSE, ban_reason = NULL, banned_at = NULL WHERE id = $1', [userId]);
  }
  await client.query(
    `UPDATE users SET member_status = 'active', stripe_customer_id = COALESCE($1, stripe_customer_id),
     stripe_subscription_id = COALESCE($2, stripe_subscription_id) WHERE id = $3`, [customerId || null, subscriptionId || null, userId]);
  return { reinstated: true, wasBanned: !!u.is_banned, forfeited };
}

module.exports = { REINSTATE_CENTS, REINSTATE_TOKEN_MS, AUTO_BAN_BLOCKS, BAN_MESSAGE, PERMANENT_MESSAGE, issueReinstateToken, verifyReinstateToken,
  status, ban, unban, checkPublicRoomAutoBan, applyReinstatement };
