// Referral program: a new player can name the $username who referred them at signup.
// When the new player becomes a paid member (their $20 join payment is credited), both get
// REFERRAL_BONUS spendable tokens, once. Without Stripe the reward is credited at signup instead.
// Referral tokens go to users.tokens (spendable, tippable) and never to users.earned, so the
// holder can never cash them out. A referrer earns at most MONTHLY_CAP bonuses per New York month.
const db = require('./db');

const REFERRAL_BONUS = 50;
const MONTHLY_CAP = 20;
const TZ = 'America/New_York';
const PUBLIC_URL = (process.env.PUBLIC_URL || 'https://passorcash.com').replace(/\/+$/, '');

// Start of the current calendar month in New York, as a UTC Date.
const dtf = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
function nyParts(date) {
  const p = Object.fromEntries(dtf.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
}
function offsetMs(date) {
  const p = nyParts(date);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}
function nyMonthStart(now = new Date()) {
  const { y, m } = nyParts(now);
  const guess = Date.UTC(y, m - 1, 1);
  let t = guess - offsetMs(new Date(guess));
  t = guess - offsetMs(new Date(t));
  return new Date(t);
}

function cleanName(v) { return String(v ?? '').trim().replace(/^\$+/, '').trim(); }
function link(username) { return `${PUBLIC_URL}/?ref=${encodeURIComponent(username)}`; }

// Signup check. Blank → null (no referral). Otherwise the referrer must exist, not be banned and
// not be the new player. Case-insensitive. Throws a clear message the signup form shows.
async function resolveReferrer(name, newUsername, q = db.pool) {
  const ref = cleanName(name);
  if (!ref) return null;
  if (ref.toLowerCase() === String(newUsername || '').trim().toLowerCase()) throw new Error("You can't refer yourself. Leave \"Who referred you?\" blank.");
  const r = await q.query('SELECT id, is_banned FROM users WHERE lower(username) = lower($1)', [ref]);
  const u = r.rows[0];
  if (!u || u.is_banned) throw new Error(`No player named $${ref}. Check the spelling, or leave "Who referred you?" blank.`);
  return u.id;
}

// Pay the referral for newUserId, once. Runs on the caller's client inside its transaction
// (the join payment's, so a replayed webhook that fails on payments credits nothing; the
// referral_rewards primary key also guarantees once per new player).
// Returns null when there is nothing to pay, else { referrerId, referrerName, newName, referrerPaid, reason }.
async function creditReferral(client, newUserId) {
  // Row lock on the new player serializes concurrent credits for them, so the check below is reliable.
  const nu = (await client.query('SELECT id, username, referred_by FROM users WHERE id = $1 FOR UPDATE', [newUserId])).rows[0];
  if (!nu || !nu.referred_by) return null;
  if ((await client.query('SELECT 1 FROM referral_rewards WHERE new_user_id = $1', [newUserId])).rows.length) return null;
  const ref = (await client.query('SELECT id, username, is_banned FROM users WHERE id = $1', [nu.referred_by])).rows[0];
  let referrerPaid = !!ref && !ref.is_banned, reason = referrerPaid ? 'paid' : 'referrer-banned';
  if (referrerPaid) {
    const n = (await client.query(
      'SELECT count(*)::int AS n FROM referral_rewards WHERE referrer_id = $1 AND referrer_paid AND created_at >= $2',
      [ref.id, nyMonthStart()])).rows[0].n;
    if (n >= MONTHLY_CAP) { referrerPaid = false; reason = 'monthly-cap'; }
  }
  const ins = await client.query(
    'INSERT INTO referral_rewards (new_user_id, referrer_id, referrer_paid) VALUES ($1, $2, $3) ON CONFLICT (new_user_id) DO NOTHING RETURNING new_user_id',
    [newUserId, nu.referred_by, referrerPaid]);
  if (!ins.rows.length) return null; // already paid for this new player
  // Spendable, never cash-out eligible: tokens only, `earned` untouched.
  await client.query('UPDATE users SET tokens = tokens + $1::int WHERE id = $2', [REFERRAL_BONUS, newUserId]);
  await client.query("INSERT INTO ledger (kind, to_user, amount, net, ref_user) VALUES ('referral_welcome', $1, $2, $2, $3)",
    [newUserId, REFERRAL_BONUS, nu.referred_by]);
  if (referrerPaid) {
    await client.query('UPDATE users SET tokens = tokens + $1::int WHERE id = $2', [REFERRAL_BONUS, ref.id]);
    await client.query("INSERT INTO ledger (kind, to_user, amount, net, ref_user) VALUES ('referral_bonus', $1, $2, $2, $3)",
      [ref.id, REFERRAL_BONUS, newUserId]);
  } else {
    console.log(JSON.stringify({ event: 'referral-bonus-skipped', reason, referrerId: nu.referred_by, newUserId }));
  }
  return { referrerId: nu.referred_by, referrerName: ref?.username || null, newName: nu.username, referrerPaid, reason };
}

// Own transaction (used at signup when payments are off).
async function creditReferralNow(newUserId) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const r = await creditReferral(client, newUserId);
    await client.query('COMMIT');
    return r;
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.code === '23505') return null; // already paid by a concurrent call
    throw e;
  } finally { client.release(); }
}

// Private stats for the account owner.
async function stats(userId, username) {
  const joined = (await db.pool.query('SELECT count(*)::int AS n FROM referral_rewards WHERE referrer_id = $1', [userId])).rows[0].n;
  const signedUp = (await db.pool.query('SELECT count(*)::int AS n FROM users WHERE referred_by = $1', [userId])).rows[0].n;
  const tokens = (await db.pool.query("SELECT COALESCE(sum(net), 0)::int AS n FROM ledger WHERE kind = 'referral_bonus' AND to_user = $1", [userId])).rows[0].n;
  const thisMonth = (await db.pool.query(
    'SELECT count(*)::int AS n FROM referral_rewards WHERE referrer_id = $1 AND referrer_paid AND created_at >= $2', [userId, nyMonthStart()])).rows[0].n;
  return { username, link: link(username), joined, pending: Math.max(0, signedUp - joined), tokens, bonus: REFERRAL_BONUS,
    monthlyCap: MONTHLY_CAP, bonusesThisMonth: thisMonth };
}

module.exports = { REFERRAL_BONUS, MONTHLY_CAP, nyMonthStart, cleanName, link, resolveReferrer, creditReferral, creditReferralNow, stats };
