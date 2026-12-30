// Posts (photos + videos), friends (who may see locked posts), reactions and reward tokens.
// All reward amounts are in HALF-token units (1 = 0.5 token) and only ever touch users.reward_halves,
// which is spendable but never cash-out eligible. Purchased / earned balances are never changed here.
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
const VISIBILITIES = ['public', 'locked', 'private']; // private = only the people the poster picked (post_audience)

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
async function canView(post, viewerId) {
  if (post.visibility === 'public') return true;
  if (!viewerId) return false;
  if (viewerId === post.user_id) return true;
  if (post.visibility === 'private') return inAudience(post.id, viewerId);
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

// ---------- Posts ----------
async function rewardedLast24h(client, userId) {
  return (await client.query(
    `SELECT count(*)::int AS n FROM ledger WHERE kind = 'post_reward' AND to_user = $1 AND created_at > now() - interval '24 hours'`,
    [userId])).rows[0].n;
}

async function createPost(userId, buf, { caption, visibility, audience } = {}) {
  const up = media.prepareUpload(buf);
  caption = String(caption || '').trim();
  if (caption.length > CAPTION_MAX) throw new Error(`Captions can be up to ${CAPTION_MAX} characters.`);
  visibility = VISIBILITIES.includes(visibility) ? visibility : 'public';
  return tx(async (client) => {
    const audienceIds = visibility === 'private' ? await resolveAudience(client, userId, audience) : null;
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]); // serialize this user's posts
    const n = (await client.query('SELECT count(*)::int AS n FROM posts WHERE user_id = $1 AND NOT removed', [userId])).rows[0].n;
    if (n >= MAX_POSTS) throw new Error(`You can have up to ${MAX_POSTS} posts during the beta. Delete one first.`);
    const r = await client.query(
      'INSERT INTO posts (user_id, kind, caption, mime, size, data, visibility) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [userId, up.kind, caption, up.mime, up.data.length, up.data, visibility]);
    const id = r.rows[0].id;
    if (audienceIds) await setAudienceRows(client, id, audienceIds);
    let reward = 0, rewardNote = visibility === 'locked' ? 'Friends-only posts earn no reward.' : visibility === 'private' ? 'Private posts earn no reward.' : '';
    if (visibility === 'public') {
      if (await rewardedLast24h(client, userId) < REWARDED_POSTS_PER_DAY) {
        reward = await creditReward(client, userId, POST_REWARD_HALVES, 'post_reward');
        await client.query('UPDATE posts SET reward_halves = $1 WHERE id = $2', [reward, id]);
      } else rewardNote = `Reward limit reached (${REWARDED_POSTS_PER_DAY} rewarded posts per 24 hours).`;
    }
    return { id, kind: up.kind, visibility, reward: reward / 2, rewardNote, ...(audienceIds ? { audienceCount: audienceIds.length } : {}) };
  });
}

async function getPostMeta(id) {
  const r = await pool().query(
    `SELECT p.id, p.user_id, p.kind, p.mime, p.visibility, p.removed, u.is_banned
     FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = $1`, [id]);
  return r.rows[0] || null;
}
// Returns { status, post }. status: 200, 403 (locked, viewer not allowed) or 404.
async function getPostMedia(id, viewerId) {
  const meta = await getPostMeta(id);
  if (!meta || meta.removed || meta.is_banned) return { status: 404 };
  if (!(await canView(meta, viewerId))) return { status: 403 };
  const d = (await pool().query('SELECT data FROM posts WHERE id = $1', [id])).rows[0];
  return { status: 200, post: { ...meta, data: d.data } };
}

async function deletePost(userId, id) {
  return tx(async (client) => {
    const p = (await client.query(
      `SELECT id, reward_halves, (created_at > now() - interval '24 hours') AS fresh FROM posts WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [id, userId])).rows[0];
    if (!p) throw new Error('Post not found.');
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
    const p = (await client.query('SELECT id, user_id, visibility, removed FROM posts WHERE id = $1 FOR UPDATE', [postId])).rows[0];
    if (!p || p.removed) throw new Error('Post not found.');
    if (p.visibility === 'private' && p.user_id !== userId && !(await inAudience(p.id, userId))) throw new Error('Post not found.');
    if (p.visibility !== 'public') throw new Error('Only public posts can be liked or disliked.');
    if (p.user_id === userId) throw new Error("You can't react to your own post.");
    const poster = (await client.query('SELECT is_banned FROM users WHERE id = $1 FOR UPDATE', [p.user_id])).rows[0];
    if (!poster || poster.is_banned) throw new Error('Post not found.');
    const row = (await client.query('SELECT reaction, applied_halves FROM post_reactions WHERE post_id = $1 AND user_id = $2', [postId, userId])).rows[0];
    const prev = row ? row.reaction : null;
    let applied = row ? row.applied_halves : 0;
    const diff = target - applied;
    if (diff > 0) applied += await creditReward(client, p.user_id, diff, next === 'like' ? 'like_reward' : 'dislike_reversal');
    else if (diff < 0) applied -= await debitReward(client, p.user_id, -diff, next === 'dislike' ? 'dislike_penalty' : 'reward_reversal');
    if (row) await client.query('UPDATE post_reactions SET reaction = $1, applied_halves = $2, updated_at = now() WHERE post_id = $3 AND user_id = $4', [next, applied, postId, userId]);
    else await client.query('INSERT INTO post_reactions (post_id, user_id, reaction, applied_halves) VALUES ($1, $2, $3, $4)', [postId, userId, next, applied]);
    const dl = (prev === 'like' ? -1 : 0) + (next === 'like' ? 1 : 0);
    const dd = (prev === 'dislike' ? -1 : 0) + (next === 'dislike' ? 1 : 0);
    const c = (await client.query('UPDATE posts SET like_count = like_count + $1::int, dislike_count = dislike_count + $2::int WHERE id = $3 RETURNING like_count, dislike_count', [dl, dd, postId])).rows[0];
    return { reaction: next, likes: c.like_count, dislikes: c.dislike_count, posterId: p.user_id };
  });
}

// Each member counts once per post. At 3 distinct reports the post is hidden and its poster loses the post
// reward and all positive reaction earnings from it (never below zero; dislike penalties stand).
async function reportPost(reporterId, postId, reason) {
  return tx(async (client) => {
    const p = (await client.query('SELECT id, user_id, visibility, removed, reward_halves FROM posts WHERE id = $1 FOR UPDATE', [postId])).rows[0];
    if (!p || p.removed) throw new Error('Post not found.');
    if (p.user_id === reporterId) throw new Error("You can't report your own post.");
    if (p.visibility === 'private' && !(await canView(p, reporterId))) throw new Error('Post not found.'); // outsiders can't learn it exists
    const already = (await client.query('SELECT 1 FROM post_reports WHERE post_id = $1 AND reporter = $2', [postId, reporterId])).rows.length;
    if (already) return { hidden: false, already: true };
    await client.query('INSERT INTO post_reports (post_id, reporter) VALUES ($1, $2)', [postId, reporterId]);
    await client.query('INSERT INTO reports (reporter, reported, reason) VALUES ($1, $2, $3)',
      [reporterId, p.user_id, `post ${postId}: ${String(reason || '').slice(0, 180)}`]);
    const n = (await client.query('SELECT count(*)::int AS n FROM post_reports WHERE post_id = $1', [postId])).rows[0].n;
    await client.query('UPDATE posts SET reports = $1 WHERE id = $2', [n, postId]);
    if (n < REPORTS_TO_HIDE) return { hidden: false };
    const earned = (await client.query('SELECT applied_halves FROM post_reactions WHERE post_id = $1 AND applied_halves > 0', [postId])).rows
      .reduce((s, x) => s + x.applied_halves, 0);
    await debitReward(client, p.user_id, p.reward_halves + earned, 'reward_reversal');
    await client.query('UPDATE post_reactions SET applied_halves = 0 WHERE post_id = $1 AND applied_halves > 0', [postId]);
    await client.query('UPDATE posts SET removed = TRUE, reward_halves = 0 WHERE id = $1', [postId]);
    return { hidden: true };
  });
}

// ---------- Listing ----------
const LIST_COLS = `p.id, p.user_id, p.kind, p.caption, p.visibility, p.like_count, p.dislike_count, p.created_at,
  u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo`;

async function myReactions(viewerId, ids) {
  if (!viewerId || !ids.length) return {};
  const ph = ids.map((_, i) => '$' + (i + 2)).join(',');
  const r = await pool().query(`SELECT post_id, reaction FROM post_reactions WHERE user_id = $1 AND post_id IN (${ph})`, [viewerId, ...ids]);
  return Object.fromEntries(r.rows.map((x) => [x.post_id, x.reaction]));
}

function shape(p, { visible, mine, myReaction, audienceCount }) {
  const base = { id: p.id, kind: p.kind, visibility: p.visibility, created_at: p.created_at, mine,
    ...(mine && p.visibility === 'private' ? { audienceCount: audienceCount || 0 } : {}),
    author: { username: p.username, avatar: p.avatar, avatarUrl: db.avatarUrl(p.username, p.has_photo, p.avatar_ver) } };
  if (!visible) return { ...base, locked: true, caption: '', media: null }; // placeholder only: no caption, no media URL
  return { ...base, locked: false, caption: p.caption, media: `/api/posts/${p.id}/media`,
    likes: p.like_count, dislikes: p.dislike_count, myReaction: myReaction || null,
    canReact: p.visibility === 'public' && !mine };
}

async function listForProfile(ownerId, viewerId) {
  const r = await pool().query(`SELECT ${LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
    WHERE p.user_id = $1 AND NOT p.removed ORDER BY p.id DESC`, [ownerId]);
  const mine = !!viewerId && viewerId === ownerId;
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
  return rows.map((p) => shape(p, { visible: p.visibility === 'public' || (p.visibility === 'private' ? true : friend), mine, myReaction: reacts[p.id], audienceCount: counts[p.id] }));
}

async function feed(viewerId, before) {
  before = parseInt(before, 10);
  const params = [FEED_PAGE + 1];
  let where = "p.visibility = 'public' AND NOT p.removed AND NOT u.is_banned";
  if (Number.isInteger(before) && before > 0) { params.push(before); where += ' AND p.id < $2'; }
  const r = await pool().query(`SELECT ${LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
    WHERE ${where} ORDER BY p.id DESC LIMIT $1`, params);
  const rows = r.rows.slice(0, FEED_PAGE);
  const reacts = await myReactions(viewerId, rows.map((p) => p.id));
  return {
    posts: rows.map((p) => shape(p, { visible: true, mine: viewerId === p.user_id, myReaction: reacts[p.id] })),
    next: r.rows.length > FEED_PAGE ? rows[rows.length - 1].id : null
  };
}

async function postIdForLegacyVideo(videoId) {
  const r = await pool().query('SELECT id FROM posts WHERE legacy_video_id = $1', [videoId]);
  return r.rows[0]?.id || null;
}

module.exports = { MAX_POSTS, CAPTION_MAX, POST_REWARD_HALVES, REWARDED_POSTS_PER_DAY, REACTION_HALVES, REPORTS_TO_HIDE, FEED_PAGE,
  sendFriendRequest, acceptFriendRequest, declineFriendRequest, cancelFriendRequest, listFriendRequests, incomingRequestCount,
  removeFriend, listFriends, getAudience, setAudience, inAudience, MAX_AUDIENCE, listOneWayAccess, friendState, areFriends, isFriend, canView, createPost, getPostMedia, deletePost, react, reportPost,
  listForProfile, feed, postIdForLegacyVideo };
