// Paid membership lifecycle (compliance, 2026-12-31): billing dates, in-site cancel, and the required emails.
//
// - $10 join (or $40 reinstatement) on day 0 covers the first 30 days; $1.99/month starts on day 30 and renews monthly.
//   membership_started_at = the day 0 payment; membership_renews_at = the next charge date.
// - Cancel membership (Account settings) works without the payment provider's portal: it marks the membership to end
//   at the end of the paid period (cancel_at_period_end, membership_ends_at), tells the provider when it can, and sends
//   a confirmation email. The hourly job ends it (member_status 'canceled' = free tier) when that date comes.
// - Emails (mailer.js): confirmation with price, renewal date and cancel link; a reminder 7 days (never later than 3
//   days) before the first $1.99 charge; a receipt after every charge; a yearly reminder; notice before a price change
//   (notifyPriceChange, helper only). Every email is claimed first in membership_emails (unique user/kind/ref), so jobs
//   are idempotent. While payments are paused no renewal can happen, so reminders and yearly notices wait (they are not
//   marked sent) instead of announcing a charge that won't come.
const db = require('./db');
const mailer = require('./mailer');
const paymentsPause = require('./payments-pause');

const DAY = 24 * 60 * 60 * 1000;
const FIRST_PERIOD_DAYS = 30;
const MONTHLY_CENTS = 199;
const REMINDER_DAYS = 7; // Visa: at least 7 days before; Mastercard: 3 to 7 days before
const REMINDER_LATEST_DAYS = 3;
const pool = () => db.pool;
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

function addMonths(d, n) {
  const x = new Date(d);
  const day = x.getUTCDate();
  x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last));
  return x;
}
const firstChargeOf = (started) => new Date(new Date(started).getTime() + FIRST_PERIOD_DAYS * DAY);

let stripeCfg = () => ({ enabled: false, client: null });
function configure({ stripe } = {}) { if (typeof stripe === 'function') stripeCfg = stripe; }

async function row(userId) {
  const r = await pool().query(
    `SELECT id, username, email, member_status, stripe_customer_id, stripe_subscription_id, membership_started_at, membership_renews_at,
            cancel_at_period_end, membership_ends_at, canceled_at FROM users WHERE id = $1`, [userId]);
  const u = r.rows[0];
  if (!u) return null;
  if (!u.membership_started_at) {
    // Members from before this change: date the membership from their last join / reinstatement payment.
    const p = (await pool().query("SELECT created_at FROM payments WHERE user_id = $1 AND kind IN ('join','reinstate') ORDER BY id DESC LIMIT 1", [userId])).rows[0];
    if (p) u.legacy_started_at = p.created_at;
  }
  return u;
}
// Does this account have a recurring charge to cancel? (Grandfathered, promo and admin members don't.)
const hasBilling = (u) => !!(u && (u.stripe_subscription_id || u.membership_started_at || u.legacy_started_at));
// Next charge date: the stored one, else day 30, rolled forward monthly past `now`.
function nextChargeAt(u, now = new Date()) {
  let d = u.membership_renews_at ? new Date(u.membership_renews_at) : null;
  const started = u.membership_started_at || u.legacy_started_at;
  if (!d && started) d = firstChargeOf(started);
  if (!d) return null;
  let guard = 0;
  while (d <= now && guard++ < 600) d = addMonths(d, 1);
  return d;
}

// What /api/me and the settings screen show.
async function state(userId, now = new Date()) {
  const u = await row(userId);
  if (!u) return null;
  const billing = u.member_status === 'active' && hasBilling(u);
  const started = u.membership_started_at || u.legacy_started_at || null;
  return {
    billing, monthlyUsd: MONTHLY_CENTS / 100, startedAt: started,
    firstChargeAt: started ? firstChargeOf(started) : null,
    renewsAt: billing && !u.cancel_at_period_end ? nextChargeAt(u, now) : null,
    cancelAtPeriodEnd: !!u.cancel_at_period_end, endsAt: u.cancel_at_period_end ? u.membership_ends_at : null,
    canCancel: billing && !u.cancel_at_period_end
  };
}

// Claim an email slot; true only the first time for (user, kind, ref).
async function claim(userId, kind, ref) {
  const r = await pool().query('INSERT INTO membership_emails (user_id, kind, ref) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id', [userId, kind, String(ref)]);
  return r.rows[0]?.id || null;
}
async function sendOnce(userId, kind, ref, fn) {
  const id = await claim(userId, kind, ref);
  if (!id) return false;
  let ok = false;
  try { ok = !!(await fn())?.sent; } catch (e) { console.error(`membership email ${kind} failed:`, e.message); }
  await pool().query('UPDATE membership_emails SET sent = $1 WHERE id = $2', [ok, id]);
  console.log(JSON.stringify({ event: 'membership-email', kind, userId, ref: String(ref), sent: ok }));
  return true;
}

// Called by the webhook once a join / reinstatement payment is credited (first time only).
async function onMembershipPaid(userId, { kind = 'join', ref, amountCents, referralTokens = 0, at = new Date() } = {}) {
  const renews = firstChargeOf(at);
  await pool().query(
    `UPDATE users SET membership_started_at = $2, membership_renews_at = $3, cancel_at_period_end = FALSE, membership_ends_at = NULL, canceled_at = NULL
     WHERE id = $1`, [userId, at, renews]);
  const u = await row(userId);
  if (!u?.email) { console.log(JSON.stringify({ event: 'membership-confirmation-skipped', userId, reason: 'no email' })); return; }
  await sendOnce(userId, 'confirmation', ref || `${kind}-${at.toISOString()}`, () => mailer.sendMembershipConfirmation(u.email, u.username,
    { kind, chargedCents: amountCents || (kind === 'reinstate' ? 4000 : 1000), firstChargeAt: renews, monthlyCents: MONTHLY_CENTS, referralTokens }));
}

// ---------- Cancel ----------
async function cancel(userId, now = new Date()) {
  const u = await row(userId);
  if (!u) throw fail('No account.', 404);
  if (u.member_status !== 'active' || !hasBilling(u)) throw fail("You don't have a paid membership with a monthly charge, so there's nothing to cancel.", 409);
  if (u.cancel_at_period_end) return { ...(await state(userId, now)), already: true };
  const endsAt = nextChargeAt(u, now) || now;
  await pool().query('UPDATE users SET cancel_at_period_end = TRUE, membership_ends_at = $2, canceled_at = $3 WHERE id = $1', [userId, endsAt, now]);
  console.log(JSON.stringify({ event: 'membership-cancel', userId, endsAt: endsAt.toISOString() }));
  // Tell the payment provider too when it is reachable. Our own record is what counts: the hourly job ends the
  // membership on endsAt either way, and a renewal charged after a cancel is flagged for refund.
  const s = stripeCfg();
  if (s.enabled && s.client && u.stripe_subscription_id) {
    s.client.subscriptions.update(u.stripe_subscription_id, { cancel_at_period_end: true })
      .catch((e) => console.error(JSON.stringify({ event: 'membership-cancel-provider-failed', userId, error: e.message })));
  }
  if (u.email) await sendOnce(userId, 'cancel_confirmation', endsAt.toISOString().slice(0, 10), () => mailer.sendCancelConfirmation(u.email, u.username, { endsAt }));
  return { ...(await state(userId, now)), emailed: !!u.email };
}
// Undo a cancel before the period ends.
async function resume(userId, now = new Date()) {
  const u = await row(userId);
  if (!u || u.member_status !== 'active' || !u.cancel_at_period_end) throw fail('Your membership is not set to end.', 409);
  if (u.membership_ends_at && new Date(u.membership_ends_at) <= now) throw fail('This membership already ended. Join again from Pricing.', 409);
  await pool().query('UPDATE users SET cancel_at_period_end = FALSE, membership_ends_at = NULL, canceled_at = NULL WHERE id = $1', [userId]);
  const s = stripeCfg();
  if (s.enabled && s.client && u.stripe_subscription_id) s.client.subscriptions.update(u.stripe_subscription_id, { cancel_at_period_end: false }).catch(() => {});
  return state(userId, now);
}

// ---------- Charges after day 0 (provider webhook) ----------
// A recurring charge: record it once, move the next charge date, send the receipt.
async function onRenewalPaid({ invoiceId, subscriptionId, customerId, amountCents, periodEnd, at = new Date() }) {
  if (!invoiceId || !(amountCents > 0)) return 'ignored: no charge';
  const u = (await pool().query(
    'SELECT id, username, email, cancel_at_period_end, membership_ends_at, membership_renews_at FROM users WHERE (stripe_subscription_id = $1 AND $1 IS NOT NULL) OR (stripe_subscription_id IS NULL AND stripe_customer_id = $2 AND $2 IS NOT NULL) LIMIT 1',
    [subscriptionId || null, customerId || null])).rows[0];
  if (!u) return 'ignored: no member';
  try {
    await pool().query('INSERT INTO payments (stripe_session_id, user_id, kind, amount_cents, tokens, payment_ref) VALUES ($1, $2, $3, $4, 0, $1)', [invoiceId, u.id, 'renewal', amountCents]);
  } catch (e) { if (e.code === '23505') return 'duplicate'; throw e; }
  const next = periodEnd ? new Date(periodEnd) : addMonths(u.membership_renews_at || at, 1);
  await pool().query("UPDATE users SET membership_renews_at = $2, member_status = CASE WHEN cancel_at_period_end THEN member_status ELSE 'active' END WHERE id = $1", [u.id, next]);
  if (u.cancel_at_period_end) console.error(JSON.stringify({ event: 'renewal-after-cancel-refund-by-hand', userId: u.id, invoiceId, amountCents }));
  if (u.email) {
    await sendOnce(u.id, 'receipt', invoiceId, () => mailer.sendReceipt(u.email, u.username,
      { amountCents, description: 'Pass or Cash membership (monthly)', paidAt: at, nextChargeAt: u.cancel_at_period_end ? null : next, monthlyCents: MONTHLY_CENTS }));
  }
  return `renewal ${amountCents}`;
}
// One-time purchases (token packs, gift packs): receipt only.
async function sendPurchaseReceipt(userId, { ref, amountCents, description }) {
  const u = (await pool().query('SELECT username, email FROM users WHERE id = $1', [userId])).rows[0];
  if (!u?.email || !(amountCents > 0)) return false;
  return sendOnce(userId, 'receipt', ref, () => mailer.sendReceipt(u.email, u.username, { amountCents, description, recurring: false }));
}

// ---------- Hourly job ----------
async function runJobs(now = new Date()) {
  const out = { ended: 0, reminders: 0, annual: 0, paused: false };
  // 1. Cancelled memberships whose paid period is over drop to the free tier.
  const ended = await pool().query(
    "SELECT id, stripe_subscription_id FROM users WHERE cancel_at_period_end AND member_status = 'active' AND membership_ends_at IS NOT NULL AND membership_ends_at <= $1", [now]);
  for (const u of ended.rows) {
    await pool().query("UPDATE users SET member_status = 'canceled' WHERE id = $1 AND member_status = 'active'", [u.id]);
    out.ended++;
    const s = stripeCfg();
    if (s.enabled && s.client && u.stripe_subscription_id) s.client.subscriptions.cancel(u.stripe_subscription_id).catch(() => {});
  }
  // 2. While payments are paused nothing renews: hold reminders until they're true again.
  if (await paymentsPause.isPaused()) { out.paused = true; return out; }
  const members = (await pool().query(
    `SELECT id, username, email, member_status, stripe_subscription_id, membership_started_at, membership_renews_at, cancel_at_period_end
     FROM users WHERE member_status = 'active' AND NOT cancel_at_period_end AND email IS NOT NULL AND membership_started_at IS NOT NULL`)).rows;
  for (const u of members) {
    const fc = firstChargeOf(u.membership_started_at);
    const t = now.getTime();
    if (t >= fc.getTime() - REMINDER_DAYS * DAY && t <= fc.getTime() - REMINDER_LATEST_DAYS * DAY) {
      if (await sendOnce(u.id, 'first_charge_reminder', fc.toISOString().slice(0, 10), () => mailer.sendFirstChargeReminder(u.email, u.username, { chargeAt: fc, monthlyCents: MONTHLY_CENTS }))) out.reminders++;
    }
    const years = Math.floor((t - new Date(u.membership_started_at).getTime()) / (365 * DAY));
    if (years >= 1) {
      if (await sendOnce(u.id, 'annual_reminder', `year-${years}`, () => mailer.sendAnnualReminder(u.email, u.username, { monthlyCents: MONTHLY_CENTS, nextChargeAt: nextChargeAt(u, now) }))) out.annual++;
    }
  }
  return out;
}

// Helper for a future price change: emails every paying member 7 to 30 days before it takes effect (California ARL,
// Va. Code §59.1-207.46(C)). Not wired to any button; run it from a one-off script or an admin route when needed.
async function notifyPriceChange({ newCents, effectiveAt, oldCents = MONTHLY_CENTS, now = new Date() }) {
  const eff = new Date(effectiveAt);
  const days = (eff.getTime() - now.getTime()) / DAY;
  if (!(Number.isInteger(newCents) && newCents > 0)) throw fail('newCents must be a positive whole number of cents.');
  if (!(days >= 7 && days <= 30)) throw fail('A price change notice must go out 7 to 30 days before the change takes effect.');
  const ref = `${eff.toISOString().slice(0, 10)}-${newCents}`;
  const rows = (await pool().query("SELECT id, username, email FROM users WHERE member_status = 'active' AND NOT cancel_at_period_end AND email IS NOT NULL")).rows;
  let sent = 0;
  for (const u of rows) if (await sendOnce(u.id, 'price_change', ref, () => mailer.sendPriceChangeNotice(u.email, u.username, { oldCents, newCents, effectiveAt: eff }))) sent++;
  return { notified: sent, ref };
}

function mount(app, { requireUser, needDb }) {
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(e.status || 400).json({ error: e.message }); } };
  app.get('/api/membership', needDb, requireUser, wrap(async (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(await state(req.user.id)); }));
  app.post('/api/membership/cancel', needDb, requireUser, wrap(async (req, res) => res.json(await cancel(req.user.id))));
  app.post('/api/membership/resume', needDb, requireUser, wrap(async (req, res) => res.json(await resume(req.user.id))));
}

module.exports = { FIRST_PERIOD_DAYS, MONTHLY_CENTS, REMINDER_DAYS, configure, state, cancel, resume, onMembershipPaid, onRenewalPaid, sendPurchaseReceipt,
  runJobs, notifyPriceChange, nextChargeAt, addMonths, firstChargeOf, mount };
