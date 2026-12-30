// Download my data and delete my account (wave 3, Privacy & safety).
//
// Export: one JSON file with the account, settings, posts (metadata, not media bytes), comments, follows, friends,
// messages, token history, cash-outs, subscriptions, notifications and shop orders. Never includes the password hash,
// session tokens, 2FA secrets, recovery/backup codes or Stripe ids.
//
// Delete: needs the password (and a 2FA code when 2FA is on) and typing DELETE. Follows the ban / forfeit rules
// (bans.js): every token balance (regular, earned, reward) and pending cash-outs are forfeited, nothing is paid out,
// no reinstatement. A paying $1.99 membership must be canceled first (Billing), the same rule banned players follow,
// and money still in flight in the Shop (paid / shipped / disputed orders) must settle first.
// The account row stays (the token ledger and orders point at it) but is wiped: renamed to deleted_<id> (the username
// is free again), email / bio / photo / links / 2FA cleared, password scrambled, banned permanently with reason
// "deleted by owner". Posts are removed and their media erased; stories, comments, likes, follows, friends, close
// friends, saves, reposts, push devices and sessions are deleted; fan subscriptions end with no refunds; shop listings
// come down. Direct messages stay in the other person's inbox, shown from "deleted_<id>".
const crypto = require('crypto');
const db = require('./db');
const pool = () => db.pool;
const err = (m, status = 400) => Object.assign(new Error(m), { status });

async function q(sql, params) { try { return (await pool().query(sql, params)).rows; } catch (e) { return [{ error: e.message.split('\n')[0] }]; } }

async function exportData(userId) {
  const u = (await pool().query(`SELECT id, username, email, bio, headline, avatar, accent, banner, created_at, member_status, tokens, earned, reward_halves,
      private_account, privacy, muted_words, verified, verified_at, totp_enabled, sub_price, sub_perks, links, referred_by FROM users WHERE id = $1`, [userId])).rows[0];
  if (!u) throw err('Account not found.', 404);
  let privacy = {}, muted = [], links = [];
  try { privacy = JSON.parse(u.privacy || '{}'); } catch {}
  try { muted = JSON.parse(u.muted_words || '[]'); } catch {}
  try { links = JSON.parse(u.links || '[]'); } catch {}
  return {
    exportedAt: new Date().toISOString(),
    format: 'Pass or Cash data export v1',
    account: { username: u.username, email: u.email, joined: u.created_at, membership: u.member_status, bio: u.bio, headline: u.headline, avatar: u.avatar,
      accent: u.accent, banner: u.banner, links, verified: !!u.verified, verifiedAt: u.verified_at, twoFactor: !!u.totp_enabled,
      fanSubscriptions: u.sub_price ? { priceTokens: u.sub_price, perks: u.sub_perks } : null },
    balances: { tokens: u.tokens, earnedTokens: u.earned, rewardTokens: (u.reward_halves || 0) / 2 },
    settings: { privateAccount: !!u.private_account, privacy, mutedWords: muted },
    posts: (await q(`SELECT id, kind, caption, title, visibility, price, like_count, dislike_count, comment_count, view_count, created_at, removed, mod_status
      FROM posts WHERE user_id = $1 ORDER BY id`, [userId])).map((x) => (x.id && !x.removed && !['link', 'poll'].includes(x.kind) ? { ...x, media_url: `/api/posts/${x.id}/media` } : x)),
    comments: await q('SELECT id, post_id, parent_id, body, created_at, hidden FROM comments WHERE user_id = $1 ORDER BY id', [userId]),
    following: await q("SELECT u.username, f.status, f.created_at FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = $1", [userId]),
    followers: await q("SELECT u.username, f.status, f.created_at FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = $1", [userId]),
    friends: await q('SELECT u.username, f.created_at FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.owner_id = $1', [userId]),
    blocked: await q('SELECT u.username, b.created_at FROM dm_blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = $1', [userId]),
    messages: await q(`SELECT m.id, s.username AS sender, r.username AS recipient, m.body, (m.photo IS NOT NULL) AS had_photo, m.created_at
      FROM dm_messages m JOIN users s ON s.id = m.sender_id JOIN users r ON r.id = m.recipient_id WHERE m.sender_id = $1 OR m.recipient_id = $1 ORDER BY m.id`, [userId]),
    tokenHistory: await q(`SELECT l.kind, l.amount, l.fee, l.net, l.halves, l.created_at, fu.username AS from_user, tu.username AS to_user
      FROM ledger l LEFT JOIN users fu ON fu.id = l.from_user LEFT JOIN users tu ON tu.id = l.to_user WHERE l.from_user = $1 OR l.to_user = $1 ORDER BY l.id`, [userId]),
    cashouts: await q('SELECT tokens, gross_cents, fee_cents, payout_cents, status, created_at FROM cashouts WHERE user_id = $1 ORDER BY id', [userId]),
    subscriptions: await q(`SELECT c.username AS creator, f.price, f.status, f.period_end, f.started_at FROM fan_subs f JOIN users c ON c.id = f.creator_id WHERE f.fan_id = $1`, [userId]),
    subscribers: await q(`SELECT u.username AS fan, f.price, f.status, f.period_end, f.started_at FROM fan_subs f JOIN users u ON u.id = f.fan_id WHERE f.creator_id = $1`, [userId]),
    notifications: await q('SELECT type, text, link, created_at, read_at FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 300', [userId]),
    shopOrders: await q('SELECT id, status, created_at, (buyer_id = $1) AS as_buyer, (seller_id = $1) AS as_seller FROM shop_orders WHERE buyer_id = $1 OR seller_id = $1 ORDER BY id', [userId]),
    verificationRequests: await q('SELECT status, links, reason, created_at, decided_at FROM verification_requests WHERE user_id = $1', [userId])
  };
}

// Throws when something must be settled first.
async function blockers(userId) {
  const u = (await pool().query('SELECT member_status, stripe_subscription_id FROM users WHERE id = $1', [userId])).rows[0];
  if (u && u.stripe_subscription_id && ['active', 'past_due', 'unpaid'].includes(u.member_status)) {
    throw err('Cancel your $1.99/month membership first (Wallet → Manage billing), then delete your account.', 409);
  }
  const o = (await pool().query("SELECT count(*)::int AS n FROM shop_orders WHERE (buyer_id = $1 OR seller_id = $1) AND status IN ('paid', 'shipped', 'disputed')", [userId])).rows[0].n;
  if (o) throw err(`You have ${o} Shop order${o === 1 ? '' : 's'} still in progress. Finish ${o === 1 ? 'it' : 'them'} (delivered, refunded or canceled) before deleting your account.`, 409);
}

async function deleteAccount(userId, { password, code, confirm } = {}) {
  if (String(confirm || '').trim() !== 'DELETE') throw err('Type DELETE to confirm.');
  await db.verifyPassword(userId, password);
  const twofa = require('./twofa');
  if (!(await twofa.verifySecond(userId, code))) throw err('Enter a code from your authenticator app (or a backup code).', 403);
  await blockers(userId);
  const subs = require('./subs');
  const client = await pool().connect();
  let forfeited;
  try {
    await client.query('BEGIN');
    const u = (await client.query('SELECT id, tokens, earned, reward_halves FROM users WHERE id = $1 FOR UPDATE', [userId])).rows[0];
    forfeited = { tokens: u.tokens, rewardTokens: (u.reward_halves || 0) / 2, cashouts: 0 };
    if (u.tokens) await client.query("INSERT INTO ledger (kind, from_user, amount, net) VALUES ('account_deleted', $1, $2, $2)", [userId, u.tokens]);
    if (u.reward_halves) await client.query("INSERT INTO ledger (kind, from_user, amount, net, halves) VALUES ('account_deleted', $1, 0, 0, $2)", [userId, u.reward_halves]);
    const co = await client.query("UPDATE cashouts SET status = 'forfeited' WHERE user_id = $1 AND status = 'pending' RETURNING tokens", [userId]);
    forfeited.cashouts = co.rows.reduce((a, x) => a + x.tokens, 0);
    if (forfeited.cashouts) await client.query("INSERT INTO ledger (kind, from_user, amount, net) VALUES ('account_deleted', $1, $2, $2)", [userId, forfeited.cashouts]);
    await subs.endAllFor(userId, client);
    // Comments: drop them and fix the counts on the posts they were on.
    const cm = await client.query('SELECT DISTINCT post_id FROM comments WHERE user_id = $1', [userId]);
    await client.query('DELETE FROM comments WHERE parent_id IN (SELECT id FROM comments WHERE user_id = $1)', [userId]);
    await client.query('DELETE FROM comments WHERE user_id = $1', [userId]);
    for (const { post_id: pid } of cm.rows) {
      const n = (await client.query('SELECT count(*)::int AS n FROM comments WHERE post_id = $1 AND NOT hidden', [pid])).rows[0].n;
      await client.query('UPDATE posts SET comment_count = $2 WHERE id = $1', [pid, n]);
    }
    await client.query('UPDATE posts SET removed = TRUE, data = $2, size = 0, cover = NULL, preview = NULL, caption = \'\', sales_paused = TRUE WHERE user_id = $1', [userId, Buffer.alloc(0)]);
    const scrambled = crypto.randomBytes(16).toString('hex') + ':' + crypto.randomBytes(64).toString('hex');
    await client.query(`UPDATE users SET username = $2, email = NULL, bio = '', headline = '', avatar_photo = NULL, links = '[]', password_hash = $3,
      tokens = 0, earned = 0, reward_halves = 0, totp_enabled = FALSE, totp_secret = NULL, totp_pending = NULL, verified = FALSE, sub_price = NULL, sub_perks = '',
      is_banned = TRUE, ban_permanent = TRUE, ban_reason = 'Account deleted by its owner', banned_at = now(), deleted_at = now(), private_account = TRUE WHERE id = $1`,
      [userId, 'deleted_' + userId, scrambled]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  // Everything else that pointed at the account (best effort: the account is already locked and wiped).
  for (const sql of ['DELETE FROM stories WHERE user_id = $1', 'DELETE FROM follows WHERE follower_id = $1 OR followee_id = $1',
      'DELETE FROM friends WHERE owner_id = $1 OR friend_id = $1', 'DELETE FROM friend_requests WHERE from_id = $1 OR to_id = $1',
      'DELETE FROM close_friends WHERE owner_id = $1 OR friend_id = $1', 'DELETE FROM saves WHERE user_id = $1', 'DELETE FROM reposts WHERE user_id = $1',
      'DELETE FROM push_subs WHERE user_id = $1', 'DELETE FROM sessions WHERE user_id = $1', 'DELETE FROM notifications WHERE user_id = $1',
      'DELETE FROM twofa_backup_codes WHERE user_id = $1', 'DELETE FROM recovery_codes WHERE user_id = $1', 'DELETE FROM login_challenges WHERE user_id = $1',
      'DELETE FROM comment_likes WHERE user_id = $1', "UPDATE shop_listings SET status = 'removed' WHERE seller_id = $1 AND status = 'active'"]) {
    try { await pool().query(sql, [userId]); } catch (e) { console.error('account delete step skipped:', sql.split(' ').slice(0, 4).join(' '), e.message.split('\n')[0]); }
  }
  try { require('./verify').bust(); } catch {}
  console.log(JSON.stringify({ event: 'account-deleted', at: new Date().toISOString(), userId, forfeited }));
  return { deleted: true, forfeited };
}

module.exports = { exportData, deleteAccount, blockers };
