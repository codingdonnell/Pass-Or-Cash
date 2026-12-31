// Membership tiers (owner decision 2026-12-30).
//
//   paid  — the $10 join (first month + 50 tokens, then $1.99/mo), a promo-code membership, or an admin account.
//           users.member_status = 'active'.
//   free  — "Join free": 0 tokens, no join tokens, no referral bonus. users.member_status = 'free'.
//           A paid member whose subscription lapsed (canceled / past_due / unpaid) drops to the free tier too.
//   none  — has an account but hasn't joined (free or paid) yet. Can browse; must tap "Join free" or pay to use the app.
//
// While payments are off (no Stripe keys) everyone counts as paid, as before.
//
// PAID_ONLY is the one list of features locked to paid members. To open a feature to free members, delete its line.
// Every server gate and every "Upgrade to unlock" prompt reads this list (it's also sent in /api/config as paidOnly).
const PAID_ONLY = {
  createRooms:    'Create group rooms (friends-only and public)',
  goLive:         'Go Live (host your own live streams)',
  sell:           'Sell in the Shop (Start selling and listings)',
  boosts:         'Boost your listings and spotlight your shop',
  // sellPosts and fanSubs were removed 2026-12-31: paid posts and token fan subscriptions are turned off for everyone.
  premiumFilters: 'Unlock premium camera filters',
  reactions:      'Like and dislike posts',
  commentLikes:   'Like comments'
};

// Cash-out minimums, in earned tokens (only tokens earned from other players ever cash out; reward tokens never do).
const PAID_CASHOUT_MIN = 100; // $10
const FREE_CASHOUT_MIN = 200; // $10

const FREE_STATUSES = new Set(['free', 'canceled', 'past_due', 'unpaid']);

let paymentsOn = () => false;
function configure(opts) { if (opts && typeof opts.paymentsOn === 'function') paymentsOn = opts.paymentsOn; }

function statusOf(u) { return typeof u === 'string' ? u : (u && u.member_status) || 'none'; }
function tier(u) {
  if (!paymentsOn()) return 'paid';
  const s = statusOf(u);
  if (s === 'active') return 'paid';
  if (FREE_STATUSES.has(s)) return 'free';
  return 'none';
}
const isPaid = (u) => tier(u) === 'paid';
// Free or paid: has joined, so can match, message, join rooms, tip, do challenges...
const hasJoined = (u) => tier(u) !== 'none';
// True when this feature is locked for this user (payments on, feature listed, user not paid).
const locked = (u, feature) => Object.prototype.hasOwnProperty.call(PAID_ONLY, feature) && !isPaid(u);
const cashoutMin = (u) => (isPaid(u) ? PAID_CASHOUT_MIN : FREE_CASHOUT_MIN);
const lockedList = (u) => Object.keys(PAID_ONLY).filter((f) => locked(u, f));

// The 403 body for a locked feature. The client shows "Upgrade to unlock" with the $10 join.
function upgradeError(feature) {
  return { error: `Upgrade to unlock: ${PAID_ONLY[feature] || 'this feature'}. Join for $10: full site access (plus 50 tokens) until your monthly bill is due, then $1.99/month for site and shop maintenance.`, upgradeRequired: true, feature };
}
function joinError(what) {
  return { error: `Join to ${what} — it's free.`, joinRequired: true };
}

module.exports = { PAID_ONLY, PAID_CASHOUT_MIN, FREE_CASHOUT_MIN, configure, tier, isPaid, hasJoined, locked, cashoutMin, lockedList, upgradeError, joinError };
