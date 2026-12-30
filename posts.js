// Posts (photos, videos, music and reels), pay-to-unlock posts, friends (who may see locked posts), reactions and reward tokens.
// All reward amounts are in HALF-token units (1 = 0.5 token) and only ever touch users.reward_halves,
// which is spendable but never cash-out eligible. Purchased / earned balances are never changed here.
const crypto = require('crypto');
const db = require('./db');
const media = require('./media');

const MAX_POSTS = 30; // per user, beta storage cap (Neon free tier is 0.5 GB)
const CAPTION_MAX = 200;
const POST_REWARD_HALVES = 1; // +0.5 token for a public photo or video
const REWARDED_POSTS_PER_DAY = 10; // rolling 24 hours
const REACTION_HALVES = 1; // like +0.5 / dislike -0.5 to the poster
const REPORTS_TO_HIDE = 3;
const FEED_PAGE = 12;
const MAX_FRIENDS = 500;
const MAX_AUDIENCE = 200; // people picked for one private post
const VISIBILITIES = ['public', 'locked', 'private', 'key', 'subs']; // subs = fan subscribers only (wave 3, subs.js) // private = only the people the poster picked (post_audience); key = anyone with the post's key
// Key-locked posts: an 8-character key (ABCD-2345; no 0/O/1/I) or a custom one the poster types (6-20 letters, digits, - or _).
// Stored as typed, only ever returned to the poster. A viewer who enters it is remembered for that key version;
// changing the key bumps the version, so everyone has to enter the new key.
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const KEY_MIN = 6, KEY_MAX = 20;
const KEY_FAILS_PER_POST = 10, KEY_FAILS_PER_VIEWER = 50; // wrong tries per hour
// Music posts: kind 'music', a title (required) and optional cover art; the poster must confirm they own the rights.
const TITLE_MAX = 100;
// Pay-to-unlock posts (photos, videos, music): price in tokens. Paid posts are always Public: everyone sees a locked
// preview with the price, and a buyer unlocks it for good. Selling is paid-members only (tiers.PAID_ONLY.sellPosts).
// The platform keeps 20% (db.FEE_BPS, same as tips); the creator gets 80%. Like tips (db.transfer), the buyer's
// regular tokens are used first, then whole reward tokens; the fee comes out of the reward part first, and whatever
// part of the creator's 80% was paid with reward tokens lands as reward tokens (never cash-out eligible).
const PRICE_MIN = 5, PRICE_MAX = 1000;
const PAID_REPORTS_TO_HIDE = 3; // reports by buyers: hide the post and pause sales until an admin reviews it
// Reels: posts with kind 'reel', a vertical video up to 60 seconds / 15 MB (stored like other post videos, in the
// database for the beta). Free and paid members can post them. Public, Friends ('locked') or Private (no key-locked
// reels); paid members can also sell them with the pay-to-unlock rules above. Public free reels get the same +0.5 post
// reward (sharing the 10-a-day cap) and every post rule (likes, 3-report hide) applies unchanged.
const REEL_CAPTION_MAX = 150;
const REEL_MAX_MS = 60000, REEL_MS_SLACK = 500; // a recording stopped at 60 s can run a few frames over
const MAX_REELS = 10; // per user during the beta; reels also count toward MAX_POSTS
// Total bytes all reels may use (protects the Neon free tier's 0.5 GB). REELS_STORAGE_MB overrides; 0 = no limit.
const reelsStorageCap = () => { const v = Number(process.env.REELS_STORAGE_MB ?? 250); return Number.isFinite(v) && v > 0 ? v * 1024 * 1024 : 0; };
const REELS_PAGE = 8;
// Go Live replays ("Post your live"): the host's own stream, recorded in their browser, posted as a video post up to
// 10 minutes / 40 MB (or as a highlight reel with the reel rules). origin = 'live' marks both with a "Live" badge.
const REPLAY_MAX_MS = 600000, REPLAY_MS_SLACK = 1500;
const MAX_REPLAYS = 3; // video replays per user during the beta (they also count toward MAX_POSTS)
// Total bytes all post media may use (photos, videos, music, reels, replays). MEDIA_STORAGE_MB overrides; 0 = no limit.
// Default 400 MB keeps the Neon free tier (0.5 GB) from filling up; REELS_STORAGE_MB still caps reels inside it.
const mediaStorageCap = () => { const v = Number(process.env.MEDIA_STORAGE_MB ?? 400); return Number.isFinite(v) && v > 0 ? v * 1024 * 1024 : 0; };
const REEL_VISIBILITIES = ['public', 'locked', 'private', 'subs'];
// Wave 3: lazy requires (subs.js and privacy.js require this file).
const subsMod = () => require('./subs');
const privacyMod = () => require('./privacy');
// Subscriber-only posts need the poster to offer fan subscriptions (a price set, paid member).
async function assertSubsOffer(userId) {
  const u = (await pool().query('SELECT id, username, member_status, is_banned, sub_price FROM users WHERE id = $1', [userId])).rows[0];
  if (!subsMod().offering(u)) throw Object.assign(new Error('Turn on fan subscriptions (set a monthly price on your Stats page) before posting for subscribers.'), { status: 403 });
}
const likesHidden = (p) => { try { return JSON.parse(p.privacy || '{}').hideLikes === true; } catch { return false; } };

// Link posts: kind 'link', a URL from another site shown as a rich preview card or that site's official player
// (linkmeta.js). Same visibilities, reports and Community Guidelines as other posts. No +0.5 post reward (keeps link
// spam out of the reward), no pay-to-unlock, and up to 20 link posts per rolling 24 hours. They store no media, so
// they don't count toward the 30-post beta storage cap.
const LINK_POSTS_PER_DAY = 20;
const linkmeta = require('./linkmeta');
const access = require('./access'); // blocks + private accounts (wave 1)

const pool = () => db.pool;

async function tx(fn) {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const r = await fn(client);
    await client.query('COMMIT');
    return r;
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

// Credit / debit reward halves. Debits never go below zero; returns the amount actually moved.
async function creditReward(client, userId, halves, kind) {
  if (halves <= 0) return 0;
  await client.query('UPDATE users SET reward_halves = reward_halves + $1::int WHERE id = $2', [halves, userId]);
  await client.query('INSERT INTO ledger (kind, to_user, amount, net, halves) VALUES ($1, $2, 0, 0, $3)', [kind, userId, halves]);
  return halves;
}
async function debitReward(client, userId, halves, kind) {
  if (halves <= 0) return 0;
  const u = (await client.query('SELECT reward_halves FROM users WHERE id = $1 FOR UPDATE', [userId])).rows[0];
  const take = Math.min(halves, Math.max(0, u ? u.reward_halves : 0));
  if (take <= 0) return 0;
  await client.query('UPDATE users SET reward_halves = reward_halves - $1::int WHERE id = $2', [take, userId]);
  await client.query('INSERT INTO ledger (kind, from_user, amount, net, halves) VALUES ($1, $2, 0, 0, $3)', [kind, userId, take]);
  return take;
}

// ---------- Friends ----------
// A friends(owner_id, friend_id) row means friend_id may see owner_id's locked posts.
// Friend requests: accepting one writes rows in BOTH directions, so friends see each other's locked posts.
// "Friends" shown on profiles = mutual pairs (both rows). Older one-way rows (from the previous "Add to my
// friends" button) keep granting locked-post access but are not shown as friends; the owner can still revoke them.
const MAX_PENDING_OUT = 100;
const cleanName = (u) => String(u || '').replace(/^\$/, '').trim();
async function findUser(username) {
  const r = await pool().query('SELECT id, username FROM users WHERE lower(username) = lower($1) AND NOT is_banned', [cleanName(username)]);
  if (!r.rows[0]) throw new Error('No player with that username.');
  return r.rows[0];
}
const shapeUser = (x) => ({ username: x.username, avatar: x.avatar, avatarUrl: db.avatarUrl(x.username, x.has_photo, x.avatar_ver), since: x.created_at });
const USER_COLS = 'u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo';

async function areFriends(a, b) {
  if (!a || !b) return false;
  const r = await pool().query('SELECT count(*)::int AS n FROM friends WHERE (owner_id = $1 AND friend_id = $2) OR (owner_id = $2 AND friend_id = $1)', [a, b]);
  return r.rows[0].n === 2;
}
async function friendCount(client, userId) {
  return (await client.query(
    'SELECT count(*)::int AS n FROM friends a JOIN friends b ON b.owner_id = a.friend_id AND b.friend_id = a.owner_id WHERE a.owner_id = $1', [userId])).rows[0].n;
}
async function makeFriends(client, a, b) {
  for (const [o, f] of [[a, b], [b, a]]) {
    await client.query('INSERT INTO friends (owner_id, friend_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [o, f]);
  }
  await client.query('DELETE FROM friend_requests WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)', [a, b]);
}

// Send a friend request. If they already asked me, this accepts it. Returns { username, status, toId }
// status: 'requested' | 'friends' (became friends now) | 'already-friends' | 'already-requested'
async function sendFriendRequest(meId, username) {
  const t = await findUser(username);
  if (t.id === meId) throw new Error("You can't add yourself.");
  return tx(async (client) => {
    if ((await client.query('SELECT count(*)::int AS n FROM friends WHERE (owner_id = $1 AND friend_id = $2) OR (owner_id = $2 AND friend_id = $1)', [meId, t.id])).rows[0].n === 2) {
      return { username: t.username, status: 'already-friends', toId: t.id };
    }
    const theirs = (await client.query('SELECT id FROM friend_requests WHERE from_id = $1 AND to_id = $2', [t.id, meId])).rows[0];
    if (theirs) {
      if (await friendCount(client, meId) >= MAX_FRIENDS) throw new Error(`You can have up to ${MAX_FRIENDS} friends.`);
      await makeFriends(client, meId, t.id);
      return { username: t.username, status: 'friends', toId: t.id };
    }
    if ((await client.query('SELECT id FROM friend_requests WHERE from_id = $1 AND to_id = $2', [meId, t.id])).rows[0]) {
      return { username: t.username, status: 'already-requested', toId: t.id };
    }
    if (await friendCount(client, meId) >= MAX_FRIENDS) throw new Error(`You can have up to ${MAX_FRIENDS} friends.`);
    const out = (await client.query('SELECT count(*)::int AS n FROM friend_requests WHERE from_id = $1', [meId])).rows[0].n;
    if (out >= MAX_PENDING_OUT) throw new Error(`You have ${MAX_PENDING_OUT} requests waiting. Cancel some first.`);
    await client.query('INSERT INTO friend_requests (from_id, to_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [meId, t.id]);
    return { username: t.username, status: 'requested', toId: t.id };
  });
}
async function acceptFriendRequest(meId, username) {
  const t = await findUser(username);
  return tx(async (client) => {
    const req = (await client.query('SELECT id FROM friend_requests WHERE from_id = $1 AND to_id = $2', [t.id, meId])).rows[0];
    if (!req) throw new Error('No friend request from that player.');
    if (await friendCount(client, meId) >= MAX_FRIENDS) throw new Error(`You can have up to ${MAX_FRIENDS} friends.`);
    await makeFriends(client, meId, t.id);
    return { username: t.username, status: 'friends', fromId: t.id };
  });
}
async function declineFriendRequest(meId, username) {
  const t = await findUser(username);
  const r = await pool().query('DELETE FROM friend_requests WHERE from_id = $1 AND to_id = $2', [t.id, meId]);
  return { username: t.username, declined: r.rowCount > 0 };
}
async function cancelFriendRequest(meId, username) {
  const t = await findUser(username);
  const r = await pool().query('DELETE FROM friend_requests WHERE from_id = $1 AND to_id = $2', [meId, t.id]);
  return { username: t.username, cancelled: r.rowCount > 0 };
}
async function listFriendRequests(meId) {
  const q = (col, other) => pool().query(
    `SELECT ${USER_COLS}, r.created_at FROM friend_requests r JOIN users u ON u.id = r.${other}
     WHERE r.${col} = $1 AND NOT u.is_banned ORDER BY r.created_at DESC`, [meId]);
  const [inc, out] = await Promise.all([q('to_id', 'from_id'), q('from_id', 'to_id')]);
  return { incoming: inc.rows.map(shapeUser), outgoing: out.rows.map(shapeUser) };
}
async function incomingRequestCount(meId) {
  return (await pool().query(
    'SELECT count(*)::int AS n FROM friend_requests r JOIN users u ON u.id = r.from_id WHERE r.to_id = $1 AND NOT u.is_banned', [meId])).rows[0].n;
}
// Unfriend: removes access both ways and any pending requests between the two players.
async function removeFriend(meId, username) {
  const id = await db.userIdByName(cleanName(username));
  if (!id) throw new Error('No player with that username.');
  return tx(async (client) => {
    const r = await client.query('DELETE FROM friends WHERE (owner_id = $1 AND friend_id = $2) OR (owner_id = $2 AND friend_id = $1)', [meId, id]);
    await client.query('DELETE FROM friend_requests WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)', [meId, id]);
    // They leave each other's private-post audiences.
    await client.query(
      `DELETE FROM post_audience WHERE (user_id = $2 AND post_id IN (SELECT id FROM posts WHERE user_id = $1))
         OR (user_id = $1 AND post_id IN (SELECT id FROM posts WHERE user_id = $2))`, [meId, id]);
    return { removed: r.rowCount > 0 };
  });
}
// Mutual friends (public list on a profile).
async function listFriends(userId) {
  const r = await pool().query(
    `SELECT ${USER_COLS}, a.created_at FROM friends a JOIN friends b ON b.owner_id = a.friend_id AND b.friend_id = a.owner_id
     JOIN users u ON u.id = a.friend_id WHERE a.owner_id = $1 AND NOT u.is_banned ORDER BY a.created_at DESC, u.username`, [userId]);
  return r.rows.map(shapeUser);
}
// Older one-way rows: players who can see my locked posts but are not mutual friends (so I can revoke them).
async function listOneWayAccess(userId) {
  const r = await pool().query(
    `SELECT ${USER_COLS}, a.created_at FROM friends a JOIN users u ON u.id = a.friend_id
     LEFT JOIN friends b ON b.owner_id = a.friend_id AND b.friend_id = a.owner_id
     WHERE a.owner_id = $1 AND b.owner_id IS NULL ORDER BY a.created_at DESC`, [userId]);
  return r.rows.map(shapeUser);
}
// Relationship from me to them: none | outgoing (I asked) | incoming (they asked) | friends
async function friendState(meId, otherId) {
  if (!meId || !otherId || meId === otherId) return 'none';
  if (await areFriends(meId, otherId)) return 'friends';
  const r = await pool().query('SELECT from_id FROM friend_requests WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)', [meId, otherId]);
  if (r.rows.some((x) => x.from_id === otherId)) return 'incoming';
  if (r.rows.length) return 'outgoing';
  return 'none';
}
async function isFriend(ownerId, viewerId) {
  if (!viewerId) return false;
  return (await pool().query('SELECT 1 FROM friends WHERE owner_id = $1 AND friend_id = $2', [ownerId, viewerId])).rows.length > 0;
}
async function inAudience(postId, viewerId) {
  if (!viewerId) return false;
  return (await pool().query('SELECT 1 FROM post_audience WHERE post_id = $1 AND user_id = $2', [postId, viewerId])).rows.length > 0;
}
async function hasPurchase(postId, viewerId) {
  if (!viewerId) return false;
  return (await pool().query('SELECT 1 FROM post_purchases WHERE post_id = $1 AND buyer_id = $2 AND NOT refunded', [postId, viewerId])).rows.length > 0;
}
// opts.admin: admins always see paid posts (for review).
async function canView(post, viewerId, opts = {}) {
  // Blocks (either way) and private accounts come first: nothing of theirs is visible.
  if (viewerId !== post.user_id && !(await access.canSeeAccount(post.user_id, viewerId, { admin: !!opts.admin, ownerPrivate: post.private_account }))) return false;
  if (post.price > 0) {
    if (!viewerId) return false;
    if (viewerId === post.user_id || opts.admin) return true;
    return hasPurchase(post.id, viewerId);
  }
  if (post.visibility === 'public') return true;
  if (!viewerId) return false;
  if (viewerId === post.user_id) return true;
  if (post.visibility === 'subs') return !!opts.admin || subsMod().isSubscriber(viewerId, post.user_id);
  if (post.visibility === 'private') return inAudience(post.id, viewerId);
  if (post.visibility === 'key') return hasCurrentUnlock(post, viewerId);
  return isFriend(post.user_id, viewerId);
}

// Private-post audience: usernames → ids of the poster's mutual friends. Throws on anyone else.
async function resolveAudience(client, ownerId, names) {
  const list = [...new Set((Array.isArray(names) ? names : String(names || '').split(','))
    .map((n) => cleanName(n).toLowerCase()).filter(Boolean))];
  if (!list.length) throw new Error('Pick at least one friend who can see this post.');
  if (list.length > MAX_AUDIENCE) throw new Error(`Pick up to ${MAX_AUDIENCE} people.`);
  const ph = list.map((_, i) => '$' + (i + 2)).join(',');
  const r = await client.query(
    `SELECT u.id, lower(u.username) AS lname FROM friends a JOIN friends b ON b.owner_id = a.friend_id AND b.friend_id = a.owner_id
     JOIN users u ON u.id = a.friend_id WHERE a.owner_id = $1 AND NOT u.is_banned AND lower(u.username) IN (${ph})`, [ownerId, ...list]);
  const found = new Set(r.rows.map((x) => x.lname));
  const missing = list.filter((n) => !found.has(n));
  if (missing.length) throw new Error(`Only your friends can be picked. Not a friend: $${missing.slice(0, 3).join(', $')}.`);
  return r.rows.map((x) => x.id);
}
async function setAudienceRows(client, postId, ids) {
  await client.query('DELETE FROM post_audience WHERE post_id = $1', [postId]);
  for (const uid of ids) await client.query('INSERT INTO post_audience (post_id, user_id) VALUES ($1, $2)', [postId, uid]);
}
// Owner only: who can see a private post.
async function getAudience(ownerId, postId) {
  const p = (await pool().query('SELECT id, user_id, visibility FROM posts WHERE id = $1 AND NOT removed', [postId])).rows[0];
  if (!p || p.user_id !== ownerId) throw Object.assign(new Error('Post not found.'), { status: 404 });
  if (p.visibility !== 'private') throw new Error('Only private posts have a picked audience.');
  const r = await pool().query(`SELECT ${USER_COLS} FROM post_audience a JOIN users u ON u.id = a.user_id WHERE a.post_id = $1 ORDER BY lower(u.username)`, [postId]);
  return { audience: r.rows.map(shapeUser) };
}
async function setAudience(ownerId, postId, names) {
  return tx(async (client) => {
    const p = (await client.query('SELECT id, user_id, visibility FROM posts WHERE id = $1 AND NOT removed FOR UPDATE', [postId])).rows[0];
    if (!p || p.user_id !== ownerId) throw Object.assign(new Error('Post not found.'), { status: 404 });
    if (p.visibility !== 'private') throw new Error('Only private posts have a picked audience.');
    const ids = await resolveAudience(client, ownerId, names);
    await setAudienceRows(client, postId, ids);
    return { id: postId, audienceCount: ids.length };
  });
}

// ---------- Post keys ----------
function generateKey() {
  const b = crypto.randomBytes(8);
  const s = [...b].map((x) => KEY_ALPHABET[x % KEY_ALPHABET.length]).join(''); // 32 symbols: no modulo bias
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
// Comparison form: case-insensitive, ignoring spaces, dashes and underscores.
const normKey = (k) => String(k ?? '').toUpperCase().replace(/[\s_-]+/g, '');
function cleanCustomKey(k) {
  const raw = String(k ?? '').trim();
  if (!raw) return null;
  if (raw.length < KEY_MIN || raw.length > KEY_MAX) throw new Error(`A key must be ${KEY_MIN} to ${KEY_MAX} characters.`);
  if (!/^[A-Za-z0-9_-]+$/.test(raw)) throw new Error('Keys can use letters, numbers, - and _ only.');
  if (normKey(raw).length < KEY_MIN) throw new Error(`A key needs at least ${KEY_MIN} letters or numbers.`);
  return raw;
}
const keysMatch = (a, b) => {
  const x = Buffer.from(normKey(a)), y = Buffer.from(normKey(b));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};
async function hasCurrentUnlock(post, viewerId) {
  if (!viewerId) return false;
  const r = await pool().query('SELECT key_version FROM post_unlocks WHERE post_id = $1 AND user_id = $2', [post.id, viewerId]);
  return !!r.rows[0] && r.rows[0].key_version === post.key_version;
}
async function unlockCount(postId, version) {
  return (await pool().query('SELECT count(*)::int AS n FROM post_unlocks WHERE post_id = $1 AND key_version = $2', [postId, version])).rows[0].n;
}
async function ownKeyPost(ownerId, postId, client = pool()) {
  const p = (await client.query('SELECT id, user_id, visibility, post_key, key_version FROM posts WHERE id = $1 AND NOT removed', [postId])).rows[0];
  if (!p || p.user_id !== ownerId) throw Object.assign(new Error('Post not found.'), { status: 404 });
  if (p.visibility !== 'key') throw new Error('Only key-locked posts have a key.');
  return p;
}
// Owner only: the current key and how many people unlocked it with this key.
async function getKey(ownerId, postId) {
  const p = await ownKeyPost(ownerId, postId);
  return { id: p.id, key: p.post_key, version: p.key_version, unlocks: await unlockCount(p.id, p.key_version) };
}
// Owner only: a new key (custom, or a fresh random one). Everyone who unlocked with the old key loses access.
async function changeKey(ownerId, postId, custom) {
  const key = cleanCustomKey(custom) || generateKey();
  return tx(async (client) => {
    await client.query('SELECT id FROM posts WHERE id = $1 FOR UPDATE', [postId]);
    const p = await ownKeyPost(ownerId, postId, client);
    const r = await client.query('UPDATE posts SET post_key = $2, key_version = key_version + 1 WHERE id = $1 RETURNING key_version', [p.id, key]);
    return { id: p.id, key, version: r.rows[0].key_version, unlocks: 0 };
  });
}
// A viewer enters a key. Brute-force guard: 10 wrong tries per post and 50 overall per viewer per hour.
async function unlockWithKey(viewerId, postId, key) {
  const p = (await pool().query(
    'SELECT p.id, p.user_id, p.visibility, p.post_key, p.key_version, p.removed, u.is_banned FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = $1', [postId])).rows[0];
  if (!p || p.removed || p.is_banned || p.visibility !== 'key') throw Object.assign(new Error('Post not found.'), { status: 404 });
  if (p.user_id === viewerId) return { unlocked: true, mine: true };
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const f = (await pool().query(
    'SELECT count(*)::int AS total, COALESCE(sum(CASE WHEN post_id = $2 THEN 1 ELSE 0 END), 0)::int AS here FROM post_key_fails WHERE user_id = $1 AND created_at > $3', [viewerId, p.id, since])).rows[0];
  if (f.here >= KEY_FAILS_PER_POST || f.total >= KEY_FAILS_PER_VIEWER) throw Object.assign(new Error('Too many wrong keys. Try again in an hour.'), { status: 429 });
  if (!String(key ?? '').trim() || !keysMatch(key, p.post_key)) {
    await pool().query('INSERT INTO post_key_fails (user_id, post_id) VALUES ($1, $2)', [viewerId, p.id]);
    const left = Math.min(KEY_FAILS_PER_POST - f.here, KEY_FAILS_PER_VIEWER - f.total) - 1;
    throw Object.assign(new Error(left > 0 ? `That key doesn't open this post. ${left} ${left === 1 ? 'try' : 'tries'} left this hour.` : 'That key doesn\'t open this post. Too many wrong keys; try again in an hour.'), { status: 403 });
  }
  await pool().query(
    `INSERT INTO post_unlocks (post_id, user_id, key_version) VALUES ($1, $2, $3)
     ON CONFLICT (post_id, user_id) DO UPDATE SET key_version = $3, created_at = now()`, [p.id, viewerId, p.key_version]);
  return { unlocked: true };
}

// ---------- Posts ----------
async function rewardedLast24h(client, userId) {
  return (await client.query(
    `SELECT count(*)::int AS n FROM ledger WHERE kind = 'post_reward' AND to_user = $1 AND created_at > now() - interval '24 hours'`,
    [userId])).rows[0].n;
}

// Price in tokens: empty / 0 = free post; otherwise a whole number from 5 to 1000.
function parsePrice(price) {
  if (price == null || String(price).trim() === '' || String(price).trim() === '0') return 0;
  const n = Number(String(price).trim());
  if (!Number.isInteger(n) || n < PRICE_MIN || n > PRICE_MAX) throw new Error(`Set a price from ${PRICE_MIN} to ${PRICE_MAX} tokens, or leave it empty for a free post.`);
  return n;
}
const yes = (v) => v === true || ['1', 'true', 'yes', 'on'].includes(String(v ?? '').toLowerCase());

// Reel length: read from the file when it says (MP4/MOV, most WebM); otherwise the length the browser measured.
function reelDuration(buf, clientMs) {
  const fromFile = media.videoDurationMs(buf);
  const c = Number(clientMs);
  const fromClient = Number.isFinite(c) && c > 0 ? Math.round(c) : null;
  const ms = fromFile != null ? fromFile : fromClient;
  if ((ms != null && ms > REEL_MAX_MS + REEL_MS_SLACK) || (fromClient != null && fromClient > REEL_MAX_MS + REEL_MS_SLACK)) {
    throw new Error('Reels can be up to 60 seconds. Trim it first.');
  }
  return ms;
}

async function createLinkPost(userId, { url, caption, visibility, audience, key } = {}) {
  caption = String(caption || '').trim();
  if (caption.length > CAPTION_MAX) throw new Error(`Captions can be up to ${CAPTION_MAX} characters.`);
  visibility = VISIBILITIES.includes(visibility) ? visibility : 'public';
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recent = (await pool().query("SELECT count(*)::int AS n FROM posts WHERE user_id = $1 AND kind = 'link' AND created_at > $2", [userId, since])).rows[0].n;
  if (recent >= LINK_POSTS_PER_DAY) throw Object.assign(new Error(`You can share up to ${LINK_POSTS_PER_DAY} links a day. Try again tomorrow.`), { status: 429 });
  if (visibility === 'subs') await assertSubsOffer(userId);
  const meta = await linkmeta.preview(url); // throws for http, private/local addresses, bad redirects
  const postKey = visibility === 'key' ? (cleanCustomKey(key) || generateKey()) : null;
  return tx(async (client) => {
    const audienceIds = visibility === 'private' ? await resolveAudience(client, userId, audience) : null;
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const firstPost = (await client.query('SELECT count(*)::int AS n FROM posts WHERE user_id = $1', [userId])).rows[0].n === 0;
    const r = await client.query(
      `INSERT INTO posts (user_id, kind, caption, mime, size, data, visibility, post_key, key_version, link_url, link_meta)
       VALUES ($1, 'link', $2, 'text/uri-list', 0, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [userId, caption, Buffer.alloc(0), visibility, postKey, postKey ? 1 : 0, meta.url, JSON.stringify(meta)]);
    const id = r.rows[0].id;
    if (audienceIds) await setAudienceRows(client, id, audienceIds);
    return { id, kind: 'link', visibility, reward: 0, rewardNote: 'Shared links earn no post reward.', link: linkView(meta),
      ...(firstPost ? { firstPost: true } : {}), ...(audienceIds ? { audienceCount: audienceIds.length } : {}), ...(postKey ? { key: postKey, keyVersion: 1 } : {}) };
  });
}
// What a viewer gets for a link post (only when they may see the post).
function linkView(m) {
  if (!m) return null;
  return { url: m.url, host: m.host, title: m.title, description: m.description, image: m.image, siteName: m.siteName, embed: m.embed || null };
}

// ---------- Wave 2: media storage used (posts + stories), duets / stitches, poll posts ----------
async function mediaUsed(client = pool()) {
  const a = Number((await client.query('SELECT COALESCE(sum(size), 0)::bigint AS b FROM posts')).rows[0].b);
  let b = 0;
  try { b = Number((await client.query('SELECT COALESCE(sum(size), 0)::bigint AS b FROM stories')).rows[0].b); } catch { /* table not there yet */ }
  return a + b;
}
const REMIX_KINDS = ['duet', 'stitch'];
// The reel a duet / stitch is made from: public, free, duets allowed by its owner, a visible (not private) account,
// and nobody in a block. Returns { id, user_id, username, kind }.
async function remixSource(userId, postId, kind) {
  kind = String(kind || '').toLowerCase();
  if (!REMIX_KINDS.includes(kind)) throw new Error('Pick Duet or Stitch.');
  const id = parseInt(postId, 10) || 0;
  const r = await pool().query(`SELECT p.id, p.user_id, p.kind, p.visibility, p.price, p.removed, p.duets_allowed, u.username, u.is_banned, u.private_account
    FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = $1`, [id]);
  const p = r.rows[0];
  if (!p || p.removed || p.is_banned || p.kind !== 'reel') throw notFound();
  if (await access.isBlocked(p.user_id, userId)) throw notFound();
  if (p.price > 0) throw Object.assign(new Error("Paid reels can't be dueted or stitched."), { status: 403 });
  if (p.visibility !== 'public' || p.private_account) throw Object.assign(new Error('Only public reels can be dueted or stitched.'), { status: 403 });
  if (!p.duets_allowed) throw Object.assign(new Error(`$${p.username} turned off duets and stitches for this reel.`), { status: 403 });
  await privacyMod().check('duets', p.user_id, userId, p.username); // wave 3: the owner's "who can duet" setting
  return { id: p.id, user_id: p.user_id, username: p.username, kind };
}
async function setDuetsAllowed(ownerId, postId, allowed) {
  const r = await pool().query("UPDATE posts SET duets_allowed = $3 WHERE id = $1 AND user_id = $2 AND kind = 'reel' AND NOT removed RETURNING id, duets_allowed", [postId, ownerId, !!allowed]);
  if (!r.rows[0]) throw notFound();
  return { id: r.rows[0].id, duetsAllowed: r.rows[0].duets_allowed };
}
// Poll posts: kind 'poll', the question is the caption; options + end time live in polls (polls.js). No media, so they
// don't count toward the beta post cap; no post reward (like links); up to 20 a day.
const POLL_POSTS_PER_DAY = 20;
async function createPollPost(userId, { question, options, days, visibility, audience } = {}, polls) {
  const q = polls.cleanPoll({ question, options, days });
  visibility = ['public', 'locked', 'private'].includes(visibility) ? visibility : 'public';
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recent = (await pool().query("SELECT count(*)::int AS n FROM posts WHERE user_id = $1 AND kind = 'poll' AND created_at > $2", [userId, since])).rows[0].n;
  if (recent >= POLL_POSTS_PER_DAY) throw Object.assign(new Error(`You can post up to ${POLL_POSTS_PER_DAY} polls a day. Try again tomorrow.`), { status: 429 });
  return tx(async (client) => {
    const audienceIds = visibility === 'private' ? await resolveAudience(client, userId, audience) : null;
    const r = await client.query(
      `INSERT INTO posts (user_id, kind, caption, mime, size, data, visibility) VALUES ($1, 'poll', $2, 'application/x-poll', 0, $3, $4) RETURNING id`,
      [userId, q.question, Buffer.alloc(0), visibility]);
    const id = r.rows[0].id;
    if (audienceIds) await setAudienceRows(client, id, audienceIds);
    const pollId = (await client.query('INSERT INTO polls (owner_id, post_id, question, options, ends_at) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [userId, id, q.question, JSON.stringify(q.options), q.endsAt])).rows[0].id;
    return { id, kind: 'poll', visibility, pollId, endsAt: q.endsAt, reward: 0, rewardNote: 'Polls earn no post reward.', ...(audienceIds ? { audienceCount: audienceIds.length } : {}) };
  });
}

function replayDuration(buf, clientMs) {
  const fromFile = media.videoDurationMs(buf);
  const c = Number(clientMs);
  const fromClient = Number.isFinite(c) && c > 0 ? Math.round(c) : null;
  const ms = fromFile != null ? fromFile : fromClient;
  if ((ms != null && ms > REPLAY_MAX_MS + REPLAY_MS_SLACK) || (fromClient != null && fromClient > REPLAY_MAX_MS + REPLAY_MS_SLACK)) {
    throw new Error('Live replays can be up to 10 minutes. Trim it first.');
  }
  return ms;
}

async function createPost(userId, buf, { caption, visibility, audience, key, postType, title, rightsConfirmed, price, contentConfirmed, durationMs, origin, remixOf, remixKind, duetsAllowed, moderation } = {}) {
  if (postType === 'link') throw new Error('Share links with POST /api/posts/link.');
  // Wave 2 duets / stitches: a reel made from another public reel (checked before the upload is stored).
  let remix = null;
  if (remixOf != null && String(remixOf) !== '') {
    if (postType !== 'reel') throw new Error('Duets and stitches are reels.');
    remix = await remixSource(userId, remixOf, remixKind);
  }
  const asMusic = postType === 'music', asReel = postType === 'reel', asReplay = postType === 'replay';
  const up = media.prepareUpload(buf, { asMusic, asReel, asReplay });
  const duration = up.kind === 'reel' ? reelDuration(up.data, durationMs) : asReplay ? replayDuration(up.data, durationMs) : null;
  origin = asReplay || (asReel && origin === 'live') ? 'live' : '';
  caption = String(caption || '').trim();
  const capMax = up.kind === 'reel' ? REEL_CAPTION_MAX : CAPTION_MAX;
  if (caption.length > capMax) throw new Error(`${up.kind === 'reel' ? 'Reel captions' : 'Captions'} can be up to ${capMax} characters.`);
  if (up.kind === 'reel' && visibility && !REEL_VISIBILITIES.includes(visibility)) throw new Error('Reels can be Public, Friends, Private or Subscribers only.');
  title = String(title || '').trim().replace(/\s+/g, ' ');
  if (up.kind === 'music') {
    if (!title) throw new Error('Give your song a title.');
    if (title.length > TITLE_MAX) throw new Error(`Titles can be up to ${TITLE_MAX} characters.`);
    if (!yes(rightsConfirmed)) throw new Error('Confirm that you own or have the rights to this music.');
  } else title = '';
  visibility = VISIBILITIES.includes(visibility) ? visibility : 'public';
  price = parsePrice(price);
  if (price > 0) {
    if (visibility !== 'public') throw new Error('Paid posts show everyone a locked preview, so they must be Public.');
    if (!yes(contentConfirmed)) throw new Error('Confirm there is no nudity or sexual content and that you own this content.');
  }
  if (visibility === 'subs') await assertSubsOffer(userId);
  // Wave 3 upload moderation (moderation.js): 'pending' posts stay hidden until an admin approves them.
  const mod = moderation && moderation.status === 'pending' ? moderation : null;
  const postKey = visibility === 'key' ? (cleanCustomKey(key) || generateKey()) : null;
  return tx(async (client) => {
    const audienceIds = visibility === 'private' ? await resolveAudience(client, userId, audience) : null;
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]); // serialize this user's posts
    const n = (await client.query("SELECT count(*)::int AS n FROM posts WHERE user_id = $1 AND (NOT removed OR mod_status = 'pending') AND kind <> 'link' AND kind <> 'poll'", [userId])).rows[0].n;
    if (n >= MAX_POSTS) throw new Error(`You can have up to ${MAX_POSTS} posts during the beta. Delete one first.`);
    const firstPost = (await client.query('SELECT count(*)::int AS n FROM posts WHERE user_id = $1', [userId])).rows[0].n === 0;
    if (asReplay) {
      const mine = (await client.query("SELECT count(*)::int AS n FROM posts WHERE user_id = $1 AND kind = 'video' AND origin = 'live' AND NOT removed", [userId])).rows[0].n;
      if (mine >= MAX_REPLAYS) throw new Error(`You can have up to ${MAX_REPLAYS} live replays during the beta. Delete one first, or post a highlight reel.`);
    }
    const mcap = mediaStorageCap();
    if (mcap) {
      const used = await mediaUsed(client);
      if (used + up.data.length > mcap) throw Object.assign(new Error('Media storage is full during the beta. Try again later.'), { status: 507 });
    }
    if (up.kind === 'reel') {
      const mineReels = (await client.query("SELECT count(*)::int AS n FROM posts WHERE user_id = $1 AND kind = 'reel' AND NOT removed", [userId])).rows[0].n;
      if (mineReels >= MAX_REELS) throw new Error(`You can have up to ${MAX_REELS} reels during the beta. Delete one first.`);
      const cap = reelsStorageCap();
      if (cap) {
        const used = Number((await client.query("SELECT COALESCE(sum(size), 0)::bigint AS b FROM posts WHERE kind = 'reel'")).rows[0].b);
        if (used + up.data.length > cap) throw Object.assign(new Error('Reel storage is full during the beta. Try again later.'), { status: 507 });
      }
    }
    const r = await client.query(
      `INSERT INTO posts (user_id, kind, caption, mime, size, data, visibility, post_key, key_version, title, rights_confirmed, price, content_confirmed, duration_ms, origin, remix_of, remix_kind, duets_allowed)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
      [userId, up.kind, caption, up.mime, up.data.length, up.data, visibility, postKey, postKey ? 1 : 0, title, up.kind === 'music', price, price > 0, duration, origin,
        remix ? remix.id : null, remix ? remix.kind : null, duetsAllowed === undefined || duetsAllowed === null || duetsAllowed === '' ? true : yes(duetsAllowed)]);
    const id = r.rows[0].id;
    if (audienceIds) await setAudienceRows(client, id, audienceIds);
    if (mod) await client.query("UPDATE posts SET removed = TRUE, mod_status = 'pending', mod_reason = $2, mod_scores = $3 WHERE id = $1", [id, mod.reason || 'review', mod.scores ? JSON.stringify(mod.scores) : null]);
    let reward = 0, rewardNote = visibility === 'locked' ? 'Friends-only posts earn no reward.' : visibility === 'private' ? 'Private posts earn no reward.'
      : visibility === 'key' ? 'Key-locked posts earn no reward.' : visibility === 'subs' ? 'Subscriber posts earn from subscriptions, not post rewards.' : price > 0 ? 'Paid posts earn from unlocks, not post rewards.' : '';
    if (mod) rewardNote = 'Your post is being reviewed and will show once it is approved' + (visibility === 'public' && price === 0 ? ' (the post reward is paid then).' : '.');
    else if (visibility === 'public' && price === 0) {
      if (await rewardedLast24h(client, userId) < REWARDED_POSTS_PER_DAY) {
        reward = await creditReward(client, userId, POST_REWARD_HALVES, 'post_reward');
        await client.query('UPDATE posts SET reward_halves = $1 WHERE id = $2', [reward, id]);
      } else rewardNote = `Reward limit reached (${REWARDED_POSTS_PER_DAY} rewarded posts per 24 hours).`;
    }
    return { id, kind: up.kind, visibility, reward: reward / 2, rewardNote, ...(mod ? { underReview: true } : {}), ...(remix ? { remix: { kind: remix.kind, of: remix.id, creatorId: remix.user_id, username: remix.username } } : {}), ...(firstPost && !mod ? { firstPost: true } : {}), ...(origin ? { origin } : {}), ...(duration != null ? { durationMs: duration } : {}), ...(title ? { title } : {}), ...(price ? { price } : {}), ...(audienceIds ? { audienceCount: audienceIds.length } : {}), ...(postKey ? { key: postKey, keyVersion: 1 } : {}) };
  });
}

const notFound = () => Object.assign(new Error('Post not found.'), { status: 404 });
// Owner: cover art for a music post (JPEG/PNG/WebP, 2 MB). Same Community Guidelines as the post.
async function setCover(ownerId, postId, buf) {
  const p = (await pool().query('SELECT id, user_id, kind FROM posts WHERE id = $1 AND NOT removed', [postId])).rows[0];
  if (!p || p.user_id !== ownerId) throw notFound();
  if (p.kind !== 'music') throw new Error('Only music posts have cover art.');
  const img = media.prepareImage(buf, media.COVER_MAX_BYTES, 'cover image');
  const r = await pool().query('UPDATE posts SET cover = $2, cover_mime = $3, cover_ver = cover_ver + 1 WHERE id = $1 RETURNING cover_ver', [postId, img.data, img.mime]);
  return { id: postId, cover: `/api/posts/${postId}/cover?v=${r.rows[0].cover_ver}` };
}
// Owner: the tiny blurred preview of a paid photo/video (the browser makes it from the file: ~32px wide JPEG).
async function setPreview(ownerId, postId, buf) {
  const p = (await pool().query('SELECT id, user_id, price FROM posts WHERE id = $1 AND NOT removed', [postId])).rows[0];
  if (!p || p.user_id !== ownerId) throw notFound();
  if (!(p.price > 0)) throw new Error('Only paid posts have a preview.');
  const img = media.prepareImage(buf, media.PREVIEW_MAX_BYTES, 'preview');
  const r = await pool().query('UPDATE posts SET preview = $2, preview_mime = $3, preview_ver = preview_ver + 1 WHERE id = $1 RETURNING preview_ver', [postId, img.data, img.mime]);
  return { id: postId, preview: `/api/posts/${postId}/preview?v=${r.rows[0].preview_ver}` };
}
// Cover art / preview image. A paid post's cover and preview are its storefront, so anyone who can see the card
// gets them; otherwise the cover follows the post's own visibility.
async function getPostImage(id, viewerId, which, opts = {}) {
  const meta = await getPostMeta(id);
  if (!meta || meta.removed || meta.is_banned) return { status: 404 };
  if (viewerId !== meta.user_id && !(await access.canSeeAccount(meta.user_id, viewerId, { admin: !!opts.admin, ownerPrivate: meta.private_account }))) return { status: 403 };
  if (!(meta.price > 0 && meta.visibility === 'public') && !(await canView(meta, viewerId, opts))) return { status: 403 };
  const col = which === 'cover' ? 'cover' : 'preview';
  const d = (await pool().query(`SELECT ${col} AS data, ${col}_mime AS mime FROM posts WHERE id = $1`, [id])).rows[0];
  if (!d || !d.data) return { status: 404 };
  return { status: 200, data: d.data, mime: d.mime, public: meta.visibility === 'public' };
}

// ---------- Pay-to-unlock ----------
// Split a price the way tips do (db.transfer): regular tokens first, then whole reward tokens; the 20% fee comes out
// of the reward part first; the reward part of the creator's 80% stays reward tokens.
function splitPrice(price, buyer) {
  const fee = Math.ceil((price * db.FEE_BPS) / 10000);
  const net = price - fee;
  const fromTokens = Math.min(buyer.tokens, price), fromReward = price - fromTokens;
  const rewardNet = Math.max(0, fromReward - fee), cashNet = net - rewardNet;
  return { price, fee, net, fromTokens, fromReward, rewardNet, cashNet };
}
async function buyPost(buyerId, postId) {
  return tx(async (client) => {
    const p = (await client.query('SELECT id, user_id, visibility, price, removed, sales_paused FROM posts WHERE id = $1 FOR UPDATE', [postId])).rows[0];
    if (!p || p.removed) throw notFound();
    if (!(p.price > 0)) throw new Error('This post is free.');
    if (p.user_id === buyerId) throw new Error("You can't unlock your own post.");
    const had = (await client.query('SELECT id FROM post_purchases WHERE post_id = $1 AND buyer_id = $2 AND NOT refunded', [postId, buyerId])).rows[0];
    if (had) return { unlocked: true, already: true, charged: 0 }; // never charged twice
    if (p.sales_paused) throw Object.assign(new Error('Sales of this post are paused right now.'), { status: 409 });
    const rows = (await client.query('SELECT id, tokens, reward_halves, is_banned FROM users WHERE id IN ($1, $2) ORDER BY id FOR UPDATE', [buyerId, p.user_id])).rows;
    const buyer = rows.find((r) => r.id === buyerId), creator = rows.find((r) => r.id === p.user_id);
    if (!creator || creator.is_banned) throw notFound();
    if (!buyer || db.spendable(buyer) < p.price) throw Object.assign(new Error(`Not enough tokens. Unlocking costs ${p.price} tokens.`), { status: 402 });
    const s = splitPrice(p.price, buyer);
    await client.query('UPDATE users SET tokens = tokens - $1::int, reward_halves = reward_halves - $2::int WHERE id = $3', [s.fromTokens, s.fromReward * 2, buyerId]);
    await client.query('UPDATE users SET tokens = tokens + $1::int, earned = earned + $1::int, reward_halves = reward_halves + $2::int WHERE id = $3', [s.cashNet, s.rewardNet * 2, p.user_id]);
    await client.query("INSERT INTO ledger (kind, from_user, to_user, amount, fee, net) VALUES ('post_unlock', $1, $2, $3, $4, $5)", [buyerId, p.user_id, s.price, s.fee, s.net]);
    await client.query(
      `INSERT INTO post_purchases (post_id, buyer_id, creator_id, price, from_tokens, from_reward, fee, cash_net, reward_net)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [postId, buyerId, p.user_id, s.price, s.fromTokens, s.fromReward, s.fee, s.cashNet, s.rewardNet]);
    await client.query('UPDATE posts SET sale_count = sale_count + 1, sale_cash = sale_cash + $2::int, sale_reward = sale_reward + $3::int WHERE id = $1', [postId, s.cashNet, s.rewardNet]);
    return { unlocked: true, charged: s.price, fee: s.fee, creatorId: p.user_id };
  });
}
// Owner: stop or restart new sales (buyers keep access). An admin review pause can only be lifted by an admin.
async function setSalesPaused(ownerId, postId, paused) {
  return tx(async (client) => {
    const p = (await client.query('SELECT id, user_id, price, review_status FROM posts WHERE id = $1 AND NOT removed FOR UPDATE', [postId])).rows[0];
    if (!p || p.user_id !== ownerId) throw notFound();
    if (!(p.price > 0)) throw new Error('Only paid posts have sales.');
    if (!paused && p.review_status === 'pending') throw Object.assign(new Error('Sales are paused while an admin reviews reports on this post.'), { status: 409 });
    await client.query('UPDATE posts SET sales_paused = $2 WHERE id = $1', [postId, !!paused]);
    return { id: postId, salesPaused: !!paused };
  });
}
// Admin: refund one unlock. The buyer gets back exactly what they paid (regular and reward tokens, the 20% fee
// included); the creator's share is reversed from earned and reward tokens. Balances never go below zero: if the
// creator already spent or cashed out their share, the gap is recorded in clawback_short (the platform covers it).
async function refundPurchase(client, purchaseId, adminId) {
  const x = (await client.query('SELECT * FROM post_purchases WHERE id = $1 FOR UPDATE', [purchaseId])).rows[0];
  if (!x) throw notFound();
  if (x.refunded) return { id: x.id, already: true };
  const users = (await client.query('SELECT id, tokens, earned, reward_halves FROM users WHERE id IN ($1, $2) ORDER BY id FOR UPDATE', [x.buyer_id, x.creator_id])).rows;
  const creator = users.find((u) => u.id === x.creator_id);
  let cashTake = 0, rewardTakeH = 0;
  if (creator) {
    cashTake = Math.max(0, Math.min(x.cash_net, creator.tokens, creator.earned));
    rewardTakeH = Math.max(0, Math.min(x.reward_net * 2, creator.reward_halves));
    await client.query('UPDATE users SET tokens = tokens - $1::int, earned = earned - $1::int, reward_halves = reward_halves - $2::int WHERE id = $3', [cashTake, rewardTakeH, x.creator_id]);
  }
  const short = Math.ceil((x.cash_net - cashTake) + (x.reward_net * 2 - rewardTakeH) / 2);
  await client.query('UPDATE users SET tokens = tokens + $1::int, reward_halves = reward_halves + $2::int WHERE id = $3', [x.from_tokens, x.from_reward * 2, x.buyer_id]);
  await client.query("INSERT INTO ledger (kind, from_user, to_user, amount, fee, net) VALUES ('post_refund', $1, $2, $3, $4, $5)",
    [x.creator_id, x.buyer_id, x.cash_net + x.reward_net, x.fee, x.price]); // creator's history: -their 80%; buyer's: +full price
  await client.query('UPDATE post_purchases SET refunded = TRUE, refunded_at = now(), refunded_by = $2, clawback_short = $3 WHERE id = $1', [x.id, adminId || null, short]);
  await client.query('UPDATE posts SET sale_count = GREATEST(sale_count - 1, 0), sale_cash = sale_cash - $2::int, sale_reward = sale_reward - $3::int WHERE id = $1',
    [x.post_id, x.cash_net, x.reward_net]);
  return { id: x.id, buyerId: x.buyer_id, refunded: x.price, short };
}
async function adminRefundPurchase(adminId, purchaseId) { return tx((client) => refundPurchase(client, purchaseId, adminId)); }
// Admin: refund every unlock of a post. The post stays hidden with sales paused.
async function adminRefundPost(adminId, postId) {
  return tx(async (client) => {
    const p = (await client.query('SELECT id FROM posts WHERE id = $1 FOR UPDATE', [postId])).rows[0];
    const ids = (await client.query('SELECT id FROM post_purchases WHERE post_id = $1 AND NOT refunded ORDER BY id', [postId])).rows.map((r) => r.id);
    if (!p && !ids.length) throw notFound();
    const out = [];
    for (const id of ids) out.push(await refundPurchase(client, id, adminId));
    if (p) await client.query("UPDATE posts SET removed = TRUE, sales_paused = TRUE, review_status = 'refunded' WHERE id = $1", [postId]);
    return { id: postId, refunds: out.length, tokens: out.reduce((a, r) => a + r.refunded, 0), short: out.reduce((a, r) => a + r.short, 0), buyerIds: out.map((r) => r.buyerId) };
  });
}
// Admin: reports reviewed and the post is fine — show it again and resume sales.
async function adminRestorePost(postId) {
  return tx(async (client) => {
    const p = (await client.query('SELECT id FROM posts WHERE id = $1 FOR UPDATE', [postId])).rows[0];
    if (!p) throw notFound();
    await client.query('DELETE FROM post_reports WHERE post_id = $1', [postId]);
    await client.query("UPDATE posts SET removed = FALSE, sales_paused = FALSE, reports = 0, review_status = 'cleared' WHERE id = $1", [postId]);
    return { id: postId, restored: true };
  });
}
async function adminSetSalesPaused(postId, paused) {
  const r = await pool().query(`UPDATE posts SET sales_paused = $2, review_status = CASE WHEN $2 THEN 'pending' ELSE 'cleared' END WHERE id = $1 AND price > 0 RETURNING id`, [postId, !!paused]);
  if (!r.rows[0]) throw notFound();
  return { id: postId, salesPaused: !!paused };
}
// Admin list of paid posts: flagged (reported, hidden or under review) first, then the rest.
async function adminListPaid({ flaggedOnly = false } = {}) {
  const r = await pool().query(
    `SELECT p.id, p.kind, p.title, p.caption, p.price, p.reports, p.removed, p.sales_paused, p.review_status, p.sale_count, p.sale_cash, p.sale_reward, p.created_at, u.username,
            COALESCE(s.n, 0) AS active_sales
     FROM posts p JOIN users u ON u.id = p.user_id
     LEFT JOIN (SELECT post_id, count(*)::int AS n FROM post_purchases WHERE NOT refunded GROUP BY post_id) s ON s.post_id = p.id
     WHERE p.price > 0 ${flaggedOnly ? "AND (p.reports > 0 OR p.removed OR p.review_status = 'pending')" : ''}
     ORDER BY p.id DESC LIMIT 200`);
  const flagged = (x) => x.reports > 0 || x.removed || x.review_status === 'pending';
  return r.rows.sort((x, y) => flagged(y) - flagged(x)).slice(0, 100).map((x) => ({ id: x.id, kind: x.kind, title: x.title, caption: x.caption, price: x.price, username: x.username, reports: x.reports, hidden: x.removed,
    salesPaused: x.sales_paused, review: x.review_status || null, sales: x.active_sales, earnedCash: x.sale_cash, earnedReward: x.sale_reward,
    media: `/api/posts/${x.id}/media`, createdAt: x.created_at }));
}
async function adminPurchases(postId) {
  const r = await pool().query(
    `SELECT x.id, x.price, x.from_tokens, x.from_reward, x.fee, x.cash_net, x.reward_net, x.refunded, x.refunded_at, x.clawback_short, x.created_at, u.username
     FROM post_purchases x JOIN users u ON u.id = x.buyer_id WHERE x.post_id = $1 ORDER BY x.id`, [postId]);
  return r.rows.map((x) => ({ id: x.id, buyer: x.username, price: x.price, fromTokens: x.from_tokens, fromReward: x.from_reward, fee: x.fee,
    creatorCash: x.cash_net, creatorReward: x.reward_net, refunded: x.refunded, refundedAt: x.refunded_at, short: x.clawback_short, createdAt: x.created_at }));
}

async function getPostMeta(id) {
  const r = await pool().query(
    `SELECT p.id, p.user_id, p.kind, p.mime, p.visibility, p.removed, p.key_version, p.price, p.comments_off, p.caption, p.mod_status, u.is_banned, u.private_account, u.username
     FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = $1`, [id]);
  return r.rows[0] || null;
}
// Returns { status, post }. status: 200, 403 (locked, viewer not allowed) or 404.
async function getPostMedia(id, viewerId, opts = {}) {
  const meta = await getPostMeta(id);
  if (!meta || meta.removed || meta.is_banned) {
    const ownPending = meta && !meta.is_banned && meta.mod_status === 'pending' && viewerId && viewerId === meta.user_id; // wave 3: the poster sees their post under review
    if (!(meta && opts.admin && !meta.is_banned) && !ownPending) return { status: 404 }; // admins can still open hidden posts to review them
  }
  if (!(await canView(meta, viewerId, opts))) return { status: 403 };
  const d = (await pool().query('SELECT data, kind FROM posts WHERE id = $1', [id])).rows[0];
  if (!d || d.kind === 'link' || d.kind === 'poll') return { status: 404 }; // link and poll posts have no media of their own
  return { status: 200, post: { ...meta, data: d.data } };
}

async function deletePost(userId, id) {
  return tx(async (client) => {
    const p = (await client.query(
      `SELECT id, reward_halves, price, (created_at > now() - interval '24 hours') AS fresh FROM posts WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [id, userId])).rows[0];
    if (!p) throw new Error('Post not found.');
    if (p.price > 0 && (await client.query('SELECT 1 FROM post_purchases WHERE post_id = $1 AND NOT refunded LIMIT 1', [id])).rows.length) {
      throw Object.assign(new Error('People bought this post and keep it for good, so it can\'t be deleted. Pause its sales instead, or contact support.'), { status: 409 });
    }
    let reversed = 0;
    if (p.reward_halves > 0 && p.fresh) reversed = await debitReward(client, userId, p.reward_halves, 'reward_reversal');
    await client.query('DELETE FROM posts WHERE id = $1', [id]);
    return { reversed: reversed / 2 };
  });
}

// Like / dislike / clear. Each (post, reactor) row remembers how many halves it has actually moved for the
// poster (applied_halves), so switching or removing reverses exactly what was applied, a dislike can never take
// the poster below zero, and like→remove→like loops can't mint extra tokens.
async function react(userId, postId, reaction) {
  const target = reaction === 'like' ? REACTION_HALVES : reaction === 'dislike' ? -REACTION_HALVES : 0;
  const next = target > 0 ? 'like' : target < 0 ? 'dislike' : null;
  if (reaction != null && reaction !== '' && reaction !== 'none' && !next) throw new Error('Pick like or dislike.');
  return tx(async (client) => {
    const p = (await client.query('SELECT id, user_id, visibility, removed, price, kind FROM posts WHERE id = $1 FOR UPDATE', [postId])).rows[0];
    if (!p || p.removed) throw new Error('Post not found.');
    if (p.price > 0) throw new Error('Paid posts earn from unlocks, so they can\'t be liked or disliked.');
    if (p.visibility === 'private' && p.user_id !== userId && !(await inAudience(p.id, userId))) throw new Error('Post not found.');
    if (p.visibility !== 'public') throw new Error('Only public posts can be liked or disliked.');
    if (p.user_id === userId) throw new Error("You can't react to your own post.");
    if (!(await access.canSeeAccount(p.user_id, userId))) throw new Error('Post not found.');
    const poster = (await client.query('SELECT is_banned FROM users WHERE id = $1 FOR UPDATE', [p.user_id])).rows[0];
    if (!poster || poster.is_banned) throw new Error('Post not found.');
    const row = (await client.query('SELECT reaction, applied_halves FROM post_reactions WHERE post_id = $1 AND user_id = $2', [postId, userId])).rows[0];
    const prev = row ? row.reaction : null;
    let applied = row ? row.applied_halves : 0;
    const diff = (p.kind === 'link' || p.kind === 'poll' ? 0 : target) - applied; // shared links and polls: likes count, but move no reward tokens
    if (diff > 0) applied += await creditReward(client, p.user_id, diff, next === 'like' ? 'like_reward' : 'dislike_reversal');
    else if (diff < 0) applied -= await debitReward(client, p.user_id, -diff, next === 'dislike' ? 'dislike_penalty' : 'reward_reversal');
    if (row) await client.query('UPDATE post_reactions SET reaction = $1, applied_halves = $2, updated_at = now() WHERE post_id = $3 AND user_id = $4', [next, applied, postId, userId]);
    else await client.query('INSERT INTO post_reactions (post_id, user_id, reaction, applied_halves) VALUES ($1, $2, $3, $4)', [postId, userId, next, applied]);
    const dl = (prev === 'like' ? -1 : 0) + (next === 'like' ? 1 : 0);
    const dd = (prev === 'dislike' ? -1 : 0) + (next === 'dislike' ? 1 : 0);
    const c = (await client.query('UPDATE posts SET like_count = like_count + $1::int, dislike_count = dislike_count + $2::int WHERE id = $3 RETURNING like_count, dislike_count', [dl, dd, postId])).rows[0];
    return { reaction: next, prev, likes: c.like_count, dislikes: c.dislike_count, posterId: p.user_id, kind: p.kind };
  });
}

// Each member counts once per post. At 3 distinct reports the post is hidden and its poster loses the post
// reward and all positive reaction earnings from it (never below zero; dislike penalties stand).
async function reportPost(reporterId, postId, reason) {
  return tx(async (client) => {
    const p = (await client.query('SELECT id, user_id, visibility, removed, reward_halves, key_version, price FROM posts WHERE id = $1 FOR UPDATE', [postId])).rows[0];
    if (!p || p.removed) throw new Error('Post not found.');
    if (p.user_id === reporterId) throw new Error("You can't report your own post.");
    if ((p.visibility === 'private' || p.visibility === 'subs') && !(await canView(p, reporterId))) throw new Error('Post not found.'); // outsiders can't learn it exists
    if (p.visibility === 'key' && !(await canView(p, reporterId))) throw new Error('Unlock this post with its key before reporting it.');
    if (p.price > 0 && !(await hasPurchase(p.id, reporterId))) throw new Error('Only people who unlocked this post can report it.');
    const already = (await client.query('SELECT 1 FROM post_reports WHERE post_id = $1 AND reporter = $2', [postId, reporterId])).rows.length;
    if (already) return { hidden: false, already: true };
    await client.query('INSERT INTO post_reports (post_id, reporter) VALUES ($1, $2)', [postId, reporterId]);
    await client.query('INSERT INTO reports (reporter, reported, reason) VALUES ($1, $2, $3)',
      [reporterId, p.user_id, `post ${postId}: ${String(reason || '').slice(0, 180)}`]);
    const n = (await client.query('SELECT count(*)::int AS n FROM post_reports WHERE post_id = $1', [postId])).rows[0].n;
    await client.query('UPDATE posts SET reports = $1 WHERE id = $2', [n, postId]);
    if (n < (p.price > 0 ? PAID_REPORTS_TO_HIDE : REPORTS_TO_HIDE)) return { hidden: false };
    const earned = (await client.query('SELECT applied_halves FROM post_reactions WHERE post_id = $1 AND applied_halves > 0', [postId])).rows
      .reduce((s, x) => s + x.applied_halves, 0);
    await debitReward(client, p.user_id, p.reward_halves + earned, 'reward_reversal');
    await client.query('UPDATE post_reactions SET applied_halves = 0 WHERE post_id = $1 AND applied_halves > 0', [postId]);
    await client.query('UPDATE posts SET removed = TRUE, reward_halves = 0 WHERE id = $1', [postId]);
    if (p.price > 0) await client.query("UPDATE posts SET sales_paused = TRUE, review_status = 'pending' WHERE id = $1", [postId]);
    return { hidden: true, ...(p.price > 0 ? { salesPaused: true } : {}) };
  });
}

// ---------- Listing ----------
const LIST_COLS = `p.id, p.user_id, p.kind, p.caption, p.visibility, p.like_count, p.dislike_count, p.created_at, p.post_key, p.key_version,
  p.title, p.price, p.sales_paused, p.review_status, p.sale_count, p.sale_cash, p.sale_reward, p.cover_ver, p.preview_ver,
  (p.cover IS NOT NULL) AS has_cover, (p.preview IS NOT NULL) AS has_preview, p.view_count, p.duration_ms, p.origin, p.link_meta,
  p.comment_count, p.comments_off, p.repost_count, u.private_account, p.duets_allowed, p.remix_of, p.remix_kind,
  u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo, p.mod_status, u.sub_price, u.privacy`;

async function myReactions(viewerId, ids) {
  if (!viewerId || !ids.length) return {};
  const ph = ids.map((_, i) => '$' + (i + 2)).join(',');
  const r = await pool().query(`SELECT post_id, reaction FROM post_reactions WHERE user_id = $1 AND post_id IN (${ph})`, [viewerId, ...ids]);
  return Object.fromEntries(r.rows.map((x) => [x.post_id, x.reaction]));
}

// Paid posts this viewer bought (not refunded), among ids.
async function myPurchases(viewerId, ids) {
  if (!viewerId || !ids.length) return new Set();
  const ph = ids.map((_, i) => '$' + (i + 2)).join(',');
  const r = await pool().query(`SELECT post_id FROM post_purchases WHERE buyer_id = $1 AND NOT refunded AND post_id IN (${ph})`, [viewerId, ...ids]);
  return new Set(r.rows.map((x) => x.post_id));
}

// Wave 3: like counts hidden by the owner come back as null (likesHidden: true) for everyone else.
function shape(p, o) {
  const r = shapeCore(p, o);
  if (r.likesHidden) { r.likes = null; r.dislikes = null; }
  return r;
}
function shapeCore(p, { visible, mine, myReaction, audienceCount, unlocks, bought, admin }) {
  const paid = p.price > 0;
  const cover = p.has_cover ? `/api/posts/${p.id}/cover?v=${p.cover_ver}` : null;
  const preview = p.has_preview ? `/api/posts/${p.id}/preview?v=${p.preview_ver}` : null;
  const base = { id: p.id, kind: p.kind, visibility: p.visibility, created_at: p.created_at, mine,
    ...(p.kind === 'music' && (visible || paid) ? { title: p.title } : {}),
    ...(p.kind === 'reel' && (visible || paid) ? { reel: true, views: p.view_count || 0, durationMs: p.duration_ms ?? null } : {}),
    // Wave 2 duets / stitches: who may remix this reel, and the reel a remix credits.
    ...(p.kind === 'reel' && visible ? { duetsAllowed: p.duets_allowed !== false, canRemix: p.duets_allowed !== false && p.visibility === 'public' && !paid && !p.private_account } : {}),
    ...(p.remix_of && visible ? { remix: { kind: p.remix_kind, of: p.remix_of } } : {}),
    ...(p.origin === 'live' ? { origin: 'live', ...(p.kind === 'video' && p.duration_ms != null ? { durationMs: p.duration_ms } : {}) } : {}),
    // Paid posts: price and status for everyone; sales and tokens earned only for the creator (and admins).
    ...(paid ? { paid: true, price: p.price, salesPaused: !!p.sales_paused, purchased: !!bought } : {}),
    ...(paid && (mine || admin) ? { sales: p.sale_count, earnedTokens: p.sale_cash + p.sale_reward, earnedCash: p.sale_cash, earnedReward: p.sale_reward, underReview: p.review_status === 'pending' } : {}),
    ...(mine && p.visibility === 'private' ? { audienceCount: audienceCount || 0 } : {}),
    ...(mine && p.visibility === 'key' ? { key: p.post_key, keyVersion: p.key_version, unlocks: unlocks || 0 } : {}), // the key only ever goes to its poster
    author: { username: p.username, avatar: p.avatar, avatarUrl: db.avatarUrl(p.username, p.has_photo, p.avatar_ver) } };
  // Paid and locked: the storefront (title, caption, price, cover art / blurred preview), never the media.
  if (!visible && paid) return { ...base, locked: true, payLocked: true, caption: p.caption, media: null, cover, preview, commentsOff: !!p.comments_off };
  // Wave 3: subscribers-only and not subscribed: a "Subscribe for X tokens/mo" card (no caption, no media).
  if (!visible && p.visibility === 'subs') return { ...base, locked: true, subsLocked: true, subPrice: p.sub_price || null, caption: '', media: null };
  if (!visible) return { ...base, locked: true, caption: '', media: null }; // placeholder only: no caption, no media URL
  if (mine && p.mod_status === 'pending') base.underReview = true; // wave 3: hidden until an admin approves it
  if (!mine && !admin && likesHidden(p)) base.likesHidden = true; // wave 3: the owner hides like counts
  // Wave 1 social: comment count / comments off, reposts (public posts only can be reposted).
  Object.assign(base, { commentCount: p.comment_count || 0, commentsOff: !!p.comments_off, repostCount: p.repost_count || 0,
    canRepost: p.visibility === 'public' && !mine && !p.private_account });
  if (p.kind === 'poll') { // the poll itself (options, votes) is attached by decorate()
    return { ...base, locked: false, caption: p.caption, media: null, likes: p.like_count, dislikes: p.dislike_count, myReaction: myReaction || null, canReact: p.visibility === 'public' && !mine };
  }
  if (p.kind === 'link') {
    let m = null; try { m = JSON.parse(p.link_meta || 'null'); } catch {}
    return { ...base, locked: false, caption: p.caption, media: null, link: linkView(m),
      likes: p.like_count, dislikes: p.dislike_count, myReaction: myReaction || null, canReact: p.visibility === 'public' && !mine };
  }
  return { ...base, locked: false, caption: p.caption, media: `/api/posts/${p.id}/media`, ...(cover ? { cover } : {}),
    likes: p.like_count, dislikes: p.dislike_count, myReaction: myReaction || null,
    canReact: p.visibility === 'public' && !mine && !paid };
}

async function listForProfile(ownerId, viewerId, { admin = false } = {}) {
  if (!(await access.canSeeAccount(ownerId, viewerId, { admin }))) return []; // blocked, or a private account they don't follow
  const mine = !!viewerId && viewerId === ownerId;
  // Wave 3: the owner also sees their own posts waiting for moderation review ("Under review").
  const r = await pool().query(`SELECT ${LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
    WHERE p.user_id = $1 AND (NOT p.removed${mine ? " OR p.mod_status = 'pending'" : ''}) ORDER BY p.id DESC`, [ownerId]);
  const isSub = !mine && !!viewerId && r.rows.some((p) => p.visibility === 'subs') && await subsMod().isSubscriber(viewerId, ownerId);
  const friend = mine || (await isFriend(ownerId, viewerId));
  // Private posts: the owner sees all (with audience size); others only those they were picked for. No placeholder.
  const priv = r.rows.filter((p) => p.visibility === 'private').map((p) => p.id);
  let picked = new Set(), counts = {};
  if (priv.length && viewerId) {
    const ph = priv.map((_, i) => '$' + (i + 2)).join(',');
    if (mine) {
      const ph1 = priv.map((_, i) => '$' + (i + 1)).join(',');
      const c = await pool().query(`SELECT post_id, count(*)::int AS n FROM post_audience WHERE post_id IN (${ph1}) GROUP BY post_id`, priv);
      counts = Object.fromEntries(c.rows.map((x) => [x.post_id, x.n]));
    } else {
      const a = await pool().query(`SELECT post_id FROM post_audience WHERE user_id = $1 AND post_id IN (${ph})`, [viewerId, ...priv]);
      picked = new Set(a.rows.map((x) => x.post_id));
    }
  }
  const rows = r.rows.filter((p) => p.visibility !== 'private' || mine || picked.has(p.id));
  const reacts = await myReactions(viewerId, rows.filter((p) => p.visibility === 'public').map((p) => p.id));
  // Key-locked posts: everyone sees a 🔑 placeholder; viewers with an unlock for the current key see the post.
  const keyRows = rows.filter((p) => p.visibility === 'key');
  let opened = new Set(), unlocks = {};
  if (keyRows.length && viewerId) {
    const ids = keyRows.map((p) => p.id);
    const ph = ids.map((_, i) => '$' + (i + 2)).join(',');
    if (mine) {
      const c = await pool().query(`SELECT u.post_id, count(*)::int AS n FROM post_unlocks u JOIN posts p ON p.id = u.post_id AND u.key_version = p.key_version
        WHERE p.user_id = $1 AND u.post_id IN (${ph}) GROUP BY u.post_id`, [ownerId, ...ids]);
      unlocks = Object.fromEntries(c.rows.map((x) => [x.post_id, x.n]));
    } else {
      const a = await pool().query(`SELECT u.post_id FROM post_unlocks u JOIN posts p ON p.id = u.post_id AND u.key_version = p.key_version
        WHERE u.user_id = $1 AND u.post_id IN (${ph})`, [viewerId, ...ids]);
      opened = new Set(a.rows.map((x) => x.post_id));
    }
  }
  const bought = await myPurchases(mine ? null : viewerId, rows.filter((p) => p.price > 0).map((p) => p.id));
  const visibleFor = (p) => (p.price > 0 ? mine || admin || bought.has(p.id)
    : p.visibility === 'subs' ? mine || admin || isSub
    : p.visibility === 'public' || p.visibility === 'private' || (p.visibility === 'key' ? mine || opened.has(p.id) : friend));
  return decorate(viewerId, rows.map((p) => ({ ...shape(p, { visible: visibleFor(p), mine, myReaction: reacts[p.id], audienceCount: counts[p.id], unlocks: unlocks[p.id], bought: bought.has(p.id), admin }),
    ...(p.visibility === 'key' && !mine ? { keyLocked: !opened.has(p.id) } : {}) })));
}

// Wave 1: per-viewer flags on shaped posts (saved 🔖, reposted ↻).
async function decorate(viewerId, list) {
  const ids = list.filter((p) => !p.locked || p.payLocked).map((p) => p.id);
  // Follow state for the Follow button next to each author (none | following | requested).
  const authors = [...new Set(list.filter((p) => !p.mine).map((p) => p.author.username.toLowerCase()))];
  let fol = new Map();
  if (viewerId && authors.length) {
    const r = await pool().query(`SELECT lower(u.username) AS n, f.status FROM follows f JOIN users u ON u.id = f.followee_id
      WHERE f.follower_id = $1 AND lower(u.username) IN (${authors.map((_, i) => '$' + (i + 2)).join(',')})`, [viewerId, ...authors]);
    fol = new Map(r.rows.map((x) => [x.n, x.status === 'active' ? 'following' : 'requested']));
  }
  for (const p of list) if (!p.mine) p.author.follow = fol.get(p.author.username.toLowerCase()) || 'none';
  await decorateWave2(viewerId, list);
  if (!viewerId || !ids.length) return list;
  const ph = ids.map((_, i) => '$' + (i + 2)).join(',');
  const [sv, rp] = await Promise.all([
    pool().query(`SELECT post_id FROM saves WHERE user_id = $1 AND post_id IN (${ph})`, [viewerId, ...ids]),
    pool().query(`SELECT post_id FROM reposts WHERE user_id = $1 AND post_id IN (${ph})`, [viewerId, ...ids])]);
  const saved = new Set(sv.rows.map((x) => x.post_id)), rep = new Set(rp.rows.map((x) => x.post_id));
  for (const p of list) if (ids.includes(p.id)) { p.saved = saved.has(p.id); p.reposted = rep.has(p.id); }
  return list;
}
// Wave 2: attach poll results (polls.js) and the creator a duet / stitch credits.
async function decorateWave2(viewerId, list) {
  const pollIds = list.filter((p) => p.kind === 'poll' && !p.locked).map((p) => p.id);
  if (pollIds.length) {
    const polls = require('./polls');
    const byPost = await polls.forPosts(pollIds, viewerId);
    for (const p of list) if (byPost[p.id]) p.poll = byPost[p.id];
  }
  const rem = [...new Set(list.filter((p) => p.remix).map((p) => p.remix.of))];
  if (rem.length) {
    const r = await pool().query(`SELECT p.id, p.removed, u.username, u.is_banned FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id IN (${rem.map((_, i) => '$' + (i + 1)).join(',')})`, rem);
    const m = new Map(r.rows.map((x) => [x.id, x]));
    for (const p of list) if (p.remix) {
      const o = m.get(p.remix.of);
      if (o && !o.is_banned) { p.remix.username = o.username; p.remix.available = !o.removed; } else p.remix.available = false;
    }
  }
}
// Shape arbitrary rows (LIST_COLS) for one viewer, checking each post's own visibility. Rows the viewer may not see
// are dropped, except paid storefronts. Used by Saved and the Following feed's reposts.
async function shapeRows(rows, viewerId, { admin = false } = {}) {
  const out = [];
  const bought = await myPurchases(viewerId, rows.filter((p) => p.price > 0 && p.user_id !== viewerId).map((p) => p.id));
  const reacts = await myReactions(viewerId, rows.filter((p) => p.visibility === 'public').map((p) => p.id));
  for (const p of rows) {
    const mine = !!viewerId && viewerId === p.user_id;
    if (!mine && !(await access.canSeeAccount(p.user_id, viewerId, { admin, ownerPrivate: p.private_account }))) continue;
    const visible = await canView(p, viewerId, { admin });
    if (!visible && !(p.price > 0 && p.visibility === 'public')) continue;
    out.push(shape(p, { visible, mine, myReaction: reacts[p.id], bought: bought.has(p.id), admin }));
  }
  return decorate(viewerId, out);
}

async function feed(viewerId, before, { admin = false, filter = 'all' } = {}) {
  if (filter === 'following') return followingFeed(viewerId, before, { admin });
  before = parseInt(before, 10);
  const params = [FEED_PAGE + 1];
  let where = "p.visibility = 'public' AND p.kind <> 'reel' AND NOT p.removed AND NOT u.is_banned"; // reels have their own feed (/reels)
  if (Number.isInteger(before) && before > 0) { params.push(before); where += ` AND p.id < $${params.length}`; }
  where += await access.authorFilter(viewerId, params, { admin });
  const r = await pool().query(`SELECT ${LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
    WHERE ${where} ORDER BY p.id DESC LIMIT $1`, params);
  const rows = r.rows.slice(0, FEED_PAGE);
  const reacts = await myReactions(viewerId, rows.map((p) => p.id));
  const bought = await myPurchases(viewerId, rows.filter((p) => p.price > 0 && p.user_id !== viewerId).map((p) => p.id));
  return {
    posts: await decorate(viewerId, rows.map((p) => {
      const mine = viewerId === p.user_id;
      return shape(p, { visible: p.price > 0 ? mine || admin || bought.has(p.id) : true, mine, myReaction: reacts[p.id], bought: bought.has(p.id), admin });
    })),
    next: r.rows.length > FEED_PAGE ? rows[rows.length - 1].id : null
  };
}

// Following feed: public posts by creators you follow + public posts they reposted (with "↻ reposted by"), newest
// first. Cursor = a time in ms ("before"), because posts and reposts interleave.
async function followeeIds(viewerId) {
  if (!viewerId) return [];
  return (await pool().query("SELECT followee_id AS id FROM follows WHERE follower_id = $1 AND status = 'active'", [viewerId])).rows.map((x) => x.id);
}
async function followingFeed(viewerId, before, { admin = false } = {}) {
  if (!viewerId) return { filter: 'following', posts: [], next: null, needLogin: true };
  const ids = await followeeIds(viewerId);
  const subIds = await subsMod().subscribedCreatorIds(viewerId); // wave 3: subscriber posts of creators you subscribe to
  if (!ids.length && !subIds.length) return { filter: 'following', posts: [], next: null, noFollows: true };
  const b = Number(before);
  const cut = Number.isFinite(b) && b > 0 ? new Date(b) : new Date(Date.now() + 60000);
  const pa = [FEED_PAGE + 1, cut];
  const inList = (arr) => arr.map((id) => { pa.push(id); return '$' + pa.length; }).join(',');
  const who = [ids.length ? `(p.visibility = 'public' AND p.user_id IN (${inList(ids)}))` : '', subIds.length ? `(p.visibility = 'subs' AND p.user_id IN (${inList(subIds)}))` : ''].filter(Boolean).join(' OR ');
  let w = `p.kind <> 'reel' AND NOT p.removed AND NOT u.is_banned AND p.created_at < $2 AND (${who})`;
  w += await access.authorFilter(viewerId, pa, { admin });
  const own = (await pool().query(`SELECT ${LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id WHERE ${w} ORDER BY p.created_at DESC LIMIT $1`, pa)).rows;
  const pr = [FEED_PAGE + 1, cut];
  const inR = (arr) => arr.map((id) => { pr.push(id); return '$' + pr.length; }).join(',');
  if (!ids.length) ids.push(0); // only subscriptions: no reposts to read (user id 0 never exists)
  let wr = `p.visibility = 'public' AND NOT p.removed AND NOT u.is_banned AND r.created_at < $2 AND r.user_id IN (${inR(ids)}) AND NOT ru.is_banned`;
  wr += await access.authorFilter(viewerId, pr, { admin });
  const reps = (await pool().query(`SELECT ${LIST_COLS}, r.created_at AS r_at, r.quote AS r_quote, ru.username AS r_username, ru.avatar AS r_avatar, ru.avatar_ver AS r_avatar_ver,
      (ru.avatar_photo IS NOT NULL) AS r_has_photo FROM reposts r JOIN posts p ON p.id = r.post_id JOIN users u ON u.id = p.user_id JOIN users ru ON ru.id = r.user_id
      WHERE ${wr} ORDER BY r.created_at DESC LIMIT $1`, pr)).rows;
  const items = [...own.map((p) => ({ p, at: new Date(p.created_at).getTime() })), ...reps.map((p) => ({ p, at: new Date(p.r_at).getTime(), rep: true }))]
    .sort((x, y) => y.at - x.at);
  const seen = new Set(), page = [];
  for (const it of items) { if (page.length >= FEED_PAGE) break; if (seen.has(it.p.id)) continue; seen.add(it.p.id); page.push(it); }
  const shaped = await shapeRows(page.map((it) => it.p), viewerId, { admin });
  const byId = new Map(shaped.map((x) => [x.id, x]));
  const posts = [];
  for (const it of page) {
    const s = byId.get(it.p.id); if (!s) continue;
    posts.push(it.rep ? { ...s, repost: { by: { username: it.p.r_username, avatar: it.p.r_avatar, avatarUrl: db.avatarUrl(it.p.r_username, it.p.r_has_photo, it.p.r_avatar_ver) }, quote: it.p.r_quote || '', at: it.p.r_at } } : s);
  }
  const more = items.length > page.length;
  return { filter: 'following', posts, next: more && page.length ? page[page.length - 1].at : null };
}

// ---------- Reels ----------
// "For you": recent public reels (paid ones show their locked storefront), ranked by likes and recency.
// "Following": reels from your friends that you're allowed to see (public, friends-only, private ones you were picked for).
const nyDay = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); // YYYY-MM-DD
function reelScore(p, now) {
  const ageH = Math.max(0, (now - new Date(p.created_at).getTime()) / 3.6e6);
  return (Math.max(0, (p.like_count || 0) - 0.5 * (p.dislike_count || 0)) + 1) / Math.pow(ageH + 2, 1.3);
}
async function shapeReels(rows, viewerId, admin) {
  const reacts = await myReactions(viewerId, rows.filter((p) => p.visibility === 'public' && !(p.price > 0)).map((p) => p.id));
  const bought = await myPurchases(viewerId, rows.filter((p) => p.price > 0 && p.user_id !== viewerId).map((p) => p.id));
  const subbed = new Set(rows.some((p) => p.visibility === 'subs') ? await subsMod().subscribedCreatorIds(viewerId) : []);
  return decorate(viewerId, rows.map((p) => {
    const mine = !!viewerId && viewerId === p.user_id;
    return shape(p, { visible: p.price > 0 ? mine || admin || bought.has(p.id) : p.visibility === 'subs' ? mine || admin || subbed.has(p.user_id) : true, mine, myReaction: reacts[p.id], bought: bought.has(p.id), admin });
  }));
}
async function reelsFeed(viewerId, { tab = 'foryou', offset, before, admin = false, now = Date.now() } = {}) {
  if (tab === 'following') {
    if (!viewerId) return { tab, reels: [], next: null, needLogin: true };
    // Your friends' reels you may see (public, friends-only, private ones you were picked for) + public reels of creators you follow.
    const f = await pool().query(
      'SELECT a.friend_id AS id FROM friends a JOIN friends b ON b.owner_id = a.friend_id AND b.friend_id = a.owner_id WHERE a.owner_id = $1', [viewerId]);
    const friendIds = f.rows.map((x) => x.id);
    const follow = (await followeeIds(viewerId)).filter((id) => !friendIds.includes(id));
    const subIds = await subsMod().subscribedCreatorIds(viewerId);
    if (!friendIds.length && !follow.length && !subIds.length) return { tab, reels: [], next: null, noFriends: true };
    const params = [viewerId, REELS_PAGE + 1];
    const inList = (arr) => arr.map((id) => { params.push(id); return '$' + params.length; }).join(',');
    const parts = [];
    if (friendIds.length) parts.push(`(p.user_id IN (${inList(friendIds)}) AND (p.visibility = 'public' OR p.visibility = 'locked' OR (p.visibility = 'private' AND pa.user_id IS NOT NULL)))`);
    if (follow.length) parts.push(`(p.user_id IN (${inList(follow)}) AND p.visibility = 'public')`);
    if (subIds.length) parts.push(`(p.user_id IN (${inList(subIds)}) AND p.visibility = 'subs')`);
    let where = `p.kind = 'reel' AND NOT p.removed AND NOT u.is_banned AND (${parts.join(' OR ')})`;
    where += await access.authorFilter(viewerId, params, { admin });
    const b = parseInt(before, 10);
    if (Number.isInteger(b) && b > 0) { params.push(b); where += ` AND p.id < $${params.length}`; }
    const r = await pool().query(`SELECT ${LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
      LEFT JOIN post_audience pa ON pa.post_id = p.id AND pa.user_id = $1
      WHERE ${where} ORDER BY p.id DESC LIMIT $2`, params);
    const rows = r.rows.slice(0, REELS_PAGE);
    return { tab, reels: await shapeReels(rows, viewerId, admin), next: r.rows.length > REELS_PAGE ? rows[rows.length - 1].id : null };
  }
  const fp = [];
  const af = await access.authorFilter(viewerId, fp, { admin });
  const r = await pool().query(`SELECT ${LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
    WHERE p.kind = 'reel' AND p.visibility = 'public' AND NOT p.removed AND NOT u.is_banned${af} ORDER BY p.id DESC LIMIT 500`, fp);
  const sorted = r.rows.map((p) => ({ p, s: reelScore(p, now) })).sort((x, y) => y.s - x.s || y.p.id - x.p.id).map((x) => x.p);
  const off = Math.max(0, parseInt(offset, 10) || 0);
  const rows = sorted.slice(off, off + REELS_PAGE);
  return { tab: 'foryou', reels: await shapeReels(rows, viewerId, admin), next: off + REELS_PAGE < sorted.length ? off + REELS_PAGE : null };
}
// One reel (a shared link). 404 when it doesn't exist or the viewer may not know it exists (private); 403 when it
// is friends-only and the viewer isn't a friend. Paid reels always return their storefront.
async function getReel(id, viewerId, { admin = false } = {}) {
  const r = await pool().query(`SELECT ${LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
    WHERE p.id = $1 AND p.kind = 'reel' AND NOT p.removed AND NOT u.is_banned`, [id]);
  const p = r.rows[0];
  if (!p) return { status: 404 };
  const mine = !!viewerId && viewerId === p.user_id;
  if (!mine && viewerId && await access.isBlocked(p.user_id, viewerId)) return { status: 404 };
  if (!mine && !(await access.canSeeAccount(p.user_id, viewerId, { admin, ownerPrivate: p.private_account }))) return { status: 403, privateAccount: true };
  if (p.visibility === 'private' && !mine && !admin && !(await inAudience(p.id, viewerId))) return { status: 404 };
  if (p.visibility === 'locked' && !mine && !admin && !(await isFriend(p.user_id, viewerId))) return { status: 403 };
  return { status: 200, reel: (await shapeReels([p], viewerId, admin))[0] };
}
// Count a view: once per viewer (member id, or a hashed IP + browser for logged-out viewers) per reel per New York day.
// The poster's own views don't count. Only viewers who may watch it count (paid reels: buyers).
async function recordView(postId, { viewerId = null, anonKey = null, admin = false, now = new Date() } = {}) {
  const meta = await getPostMeta(postId);
  if (!meta || meta.kind !== 'reel' || meta.removed || meta.is_banned) throw notFound();
  if (!(await canView(meta, viewerId, { admin }))) throw Object.assign(new Error('Locked.'), { status: 403 });
  const cur = async () => (await pool().query('SELECT view_count FROM posts WHERE id = $1', [postId])).rows[0].view_count;
  if (viewerId && viewerId === meta.user_id) return { counted: false, views: await cur() };
  const who = viewerId ? 'u' + viewerId : anonKey ? 'a' + String(anonKey).slice(0, 40) : null;
  if (!who) return { counted: false, views: await cur() };
  const day = nyDay(now);
  const ins = await pool().query('INSERT INTO reel_views (post_id, viewer, day) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING post_id', [postId, who, day]);
  if (!ins.rows.length) return { counted: false, views: await cur() };
  const u = await pool().query('UPDATE posts SET view_count = view_count + 1 WHERE id = $1 RETURNING view_count', [postId]);
  if (Math.random() < 0.02) { // keep reel_views small: only today's de-duplication matters
    const cutoff = nyDay(new Date(now.getTime() - 3 * 864e5));
    pool().query('DELETE FROM reel_views WHERE day < $1', [cutoff]).catch(() => {});
  }
  return { counted: true, views: u.rows[0].view_count };
}

// Wave 3 (creator stats): count a view of a photo / video / music post when its media is opened, once per viewer per
// New York day (same table and rule as reels). The poster's own opens don't count.
async function recordMediaView(postId, viewerKey, ownerId, viewerId, now = new Date()) {
  if (!viewerKey || (viewerId && viewerId === ownerId)) return false;
  const ins = await pool().query('INSERT INTO reel_views (post_id, viewer, day) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING post_id', [postId, viewerKey, nyDay(now)]);
  if (!ins.rows.length) return false;
  await pool().query('UPDATE posts SET view_count = view_count + 1 WHERE id = $1', [postId]);
  return true;
}

async function postIdForLegacyVideo(videoId) {
  const r = await pool().query('SELECT id FROM posts WHERE legacy_video_id = $1', [videoId]);
  return r.rows[0]?.id || null;
}

module.exports = { recordMediaView, assertSubsOffer, VISIBILITIES, REEL_VISIBILITIES, creditReward, rewardedLast24h, mediaUsed, remixSource, setDuetsAllowed, createPollPost, POLL_POSTS_PER_DAY, REMIX_KINDS, shape, myReactions, myPurchases, decorate, shapeRows, followeeIds, followingFeed, LIST_COLS, getPostMeta, createLinkPost, LINK_POSTS_PER_DAY, REPLAY_MAX_MS, MAX_REPLAYS, mediaStorageCap, REEL_CAPTION_MAX, REEL_MAX_MS, MAX_REELS, REELS_PAGE, reelsStorageCap, reelsFeed, getReel, recordView, reelScore, nyDay,
  TITLE_MAX, PRICE_MIN, PRICE_MAX, PAID_REPORTS_TO_HIDE, parsePrice, splitPrice, setCover, setPreview, getPostImage, buyPost, hasPurchase,
  setSalesPaused, adminRefundPurchase, adminRefundPost, adminRestorePost, adminSetSalesPaused, adminListPaid, adminPurchases, MAX_POSTS, CAPTION_MAX, POST_REWARD_HALVES, REWARDED_POSTS_PER_DAY, REACTION_HALVES, REPORTS_TO_HIDE, FEED_PAGE,
  sendFriendRequest, acceptFriendRequest, declineFriendRequest, cancelFriendRequest, listFriendRequests, incomingRequestCount,
  removeFriend, listFriends, getAudience, setAudience, inAudience, MAX_AUDIENCE, listOneWayAccess, friendState, areFriends, isFriend, canView, createPost, getPostMedia, deletePost, react, reportPost,
  listForProfile, feed, postIdForLegacyVideo, generateKey, getKey, changeKey, unlockWithKey, KEY_ALPHABET, KEY_FAILS_PER_POST, KEY_FAILS_PER_VIEWER };
