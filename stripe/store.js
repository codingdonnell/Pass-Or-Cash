// Database work for Stripe payments: idempotent crediting, membership status, pack limits.
const db = require('../db');
const referrals = require('../referrals');
const bans = require('../bans');

const ALLOWED_STATUS = new Set(['active', 'past_due', 'unpaid', 'canceled', 'none']);

// Record a completed Checkout Session exactly once and credit its tokens.
// Returns { credited: false } when this session was already processed.
async function recordPayment({ sessionId, userId, kind, amountCents, tokens, customerId, subscriptionId, paymentRef }) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    // Unique stripe_session_id makes this idempotent: a replayed event hits 23505 and credits nothing.
    // (A concurrent duplicate blocks on the unique index until the first commits, then fails the same way.)
    await client.query(
      'INSERT INTO payments (stripe_session_id, user_id, kind, amount_cents, tokens, payment_ref) VALUES ($1, $2, $3, $4, $5, $6)',
      [sessionId, userId, kind, amountCents || 0, tokens || 0, paymentRef || null]);
    // Purchased and join tokens are spendable; `earned` (tokens received from other players) is untouched.
    if (tokens > 0) {
      await client.query('UPDATE users SET tokens = tokens + $1::int WHERE id = $2', [tokens, userId]);
      await client.query('INSERT INTO ledger (kind, to_user, amount, net) VALUES ($1, $2, $3, $3)',
        [kind === 'join' ? 'join_bonus' : 'token_purchase', userId, tokens]);
    }
    // Reinstatement of a banned account: unban, forfeit balances, membership active.
    // No join tokens (tokens = 0 for this kind) and no referral bonuses for anyone.
    let reinstate = null;
    if (kind === 'reinstate') reinstate = await bans.applyReinstatement(client, userId, { customerId, subscriptionId });
    if (kind === 'join') {
      await client.query(
        `UPDATE users SET member_status = 'active', stripe_customer_id = COALESCE($1, stripe_customer_id),
         stripe_subscription_id = COALESCE($2, stripe_subscription_id) WHERE id = $3`,
        [customerId || null, subscriptionId || null, userId]);
    }
    // Referral reward (50 + 50) rides in this same transaction: a replayed event never reaches here,
    // and referral_rewards is keyed by the new player, so it can only ever be paid once.
    const referral = kind === 'join' ? await referrals.creditReferral(client, userId) : null;
    await client.query('COMMIT');
    return { credited: true, referral, reinstate };
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.code === '23505') return { credited: false };
    throw e;
  } finally { client.release(); }
}

// Map a Stripe subscription status onto users.member_status.
function statusFromStripe(s) {
  if (s === 'active' || s === 'trialing') return 'active';
  if (s === 'past_due' || s === 'unpaid') return s;
  if (s === 'canceled' || s === 'incomplete_expired') return 'canceled';
  return null; // incomplete, paused, etc.: leave as is
}

async function setSubscriptionStatus({ subscriptionId, customerId, userId, status }) {
  if (!ALLOWED_STATUS.has(status)) return 0;
  const r = await db.pool.query(
    `UPDATE users SET member_status = $1 WHERE (stripe_subscription_id = $2 AND $2 IS NOT NULL)
       OR (stripe_subscription_id IS NULL AND stripe_customer_id = $3 AND $3 IS NOT NULL)
       OR (stripe_subscription_id IS NULL AND stripe_customer_id IS NULL AND id = $4)`,
    [status, subscriptionId || null, customerId || null, userId || 0]);
  return r.rowCount;
}

async function pack15CountLast24h(userId) {
  const r = await db.pool.query(
    `SELECT count(*)::int AS n FROM payments
     WHERE user_id = $1 AND kind = 'tokens' AND tokens = 15 AND created_at > now() - interval '24 hours'`, [userId]);
  return r.rows[0].n;
}

module.exports = { recordPayment, statusFromStripe, setSubscriptionStatus, pack15CountLast24h };
