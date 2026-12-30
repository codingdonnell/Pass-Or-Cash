// Wave 1 social: follows (one-way, separate from mutual friends; private accounts approve requests), @mentions,
// saved posts (private bookmarks), reposts (to your followers' Following feed, optional quote), and blocks.
const db = require('./db');
const access = require('./access');
const posts = require('./posts');
const notifications = require('./notifications');
const pool = () => db.pool;

const MAX_FOLLOWING = 5000;
const MAX_SAVES = 500;
const QUOTE_MAX = 200;
const MAX_MENTIONS = 10;
const LIST_MAX = 200;

const cleanName = (u) => String(u || '').replace(/^[$@]/, '').trim();
const USER_COLS = 'u.id, u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo';
const card = (u) => ({ username: u.username, avatar: u.avatar, avatarUrl: db.avatarUrl(u.username, u.has_photo, u.avatar_ver) });
const err = (m, status = 400) => Object.assign(new Error(m), { status });
async function findUser(username) {
  const r = await pool().query(`SELECT ${USER_COLS}, u.private_account FROM users u WHERE lower(u.username) = lower($1) AND NOT u.is_banned`, [cleanName(username)]);
  if (!r.rows[0]) throw err('No player with that username.', 404);
  return r.rows[0];
}

// ---------- @mentions ----------
// @name inside text (usernames are 3-20 letters, numbers or _). Not part of an email (a@b) or another word.
const MENTION_RE = /(^|[^A-Za-z0-9_@$.])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])/g;
function parseMentions(text) {
  const out = [];
  for (const m of String(text || '').matchAll(MENTION_RE)) {
    const n = m[2].toLowerCase();
    if (!out.includes(n)) out.push(n);
    if (out.length >= MAX_MENTIONS) break;
  }
  return out;
}
// Real players mentioned by actorId (never themselves, never anyone in a block with them).
async function resolveMentions(actorId, text) {
  const names = parseMentions(text);
  if (!names.length) return [];
  const r = await pool().query(`SELECT u.id, u.username FROM users u WHERE NOT u.is_banned AND lower(u.username) IN (${names.map((_, i) => '$' + (i + 1)).join(',')})`, names);
  const blocked = new Set(await access.blockedIds(actorId));
  const privacy = require('./privacy'); // wave 3: "who can mention me"
  const out = [];
  for (const u of r.rows) if (u.id !== actorId && !blocked.has(u.id) && await privacy.allows('mentions', u.id, actorId)) out.push(u);
  return out;
}
// Notify people mentioned in a post's caption, but only those who may see the post.
async function notifyPostMentions(actorId, postId) {
  const meta = await posts.getPostMeta(postId);
  if (!meta || meta.removed) return 0;
  const people = await resolveMentions(actorId, meta.caption);
  let n = 0;
  for (const u of people) {
    if (!(await posts.canView(meta, u.id))) continue;
    const link = meta.kind === 'reel' ? `/reels?r=${postId}` : `/u/${encodeURIComponent(meta.username)}?p=${postId}`;
    if (await notifications.notify(u.id, 'mention', { actorId, postId, text: `mentioned you in a ${meta.kind === 'reel' ? 'reel' : 'post'}`, link, dedupe: `mention:p${postId}` })) n++;
  }
  return n;
}
// Autocomplete: usernames starting with q. People you follow and your friends first; nobody in a block with you.
async function mentionSuggest(meId, q) {
  q = cleanName(q).toLowerCase();
  if (!/^[a-z0-9_]{1,20}$/.test(q)) return [];
  const blocked = await access.blockedIds(meId);
  const params = [q + '%', meId];
  const notIn = blocked.length ? ` AND u.id NOT IN (${blocked.map((id) => { params.push(id); return '$' + params.length; }).join(',')})` : '';
  const r = await pool().query(`SELECT ${USER_COLS} FROM users u WHERE lower(u.username) LIKE $1 AND NOT u.is_banned AND u.id <> $2${notIn} ORDER BY lower(u.username) LIMIT 40`, params);
  const close = new Set([...(await pool().query("SELECT followee_id AS id FROM follows WHERE follower_id = $1 AND status = 'active'", [meId])).rows,
    ...(await pool().query('SELECT friend_id AS id FROM friends WHERE owner_id = $1', [meId])).rows].map((x) => x.id));
  for (const u of r.rows) u.fol = close.has(u.id) ? 1 : 0, u.fr = 0;
  return r.rows.sort((a, b) => (b.fol + b.fr) - (a.fol + a.fr) || a.username.length - b.username.length).slice(0, 6).map(card);
}

// ---------- Follows ----------
async function followState(meId, otherId) {
  if (!meId || !otherId || meId === otherId) return { follow: 'none', followsMe: false };
  const r = await pool().query('SELECT follower_id, status FROM follows WHERE (follower_id = $1 AND followee_id = $2) OR (follower_id = $2 AND followee_id = $1)', [meId, otherId]);
  const mine = r.rows.find((x) => x.follower_id === meId), theirs = r.rows.find((x) => x.follower_id === otherId);
  return { follow: mine ? (mine.status === 'active' ? 'following' : 'requested') : 'none', followsMe: !!theirs && theirs.status === 'active', theyRequested: !!theirs && theirs.status === 'pending' };
}
async function counts(userId) {
  const q = (mine, other) => pool().query(`SELECT count(*)::int AS n FROM follows f JOIN users u ON u.id = f.${other} WHERE f.${mine} = $1 AND f.status = 'active' AND NOT u.is_banned`, [userId]);
  const [a, b] = await Promise.all([q('followee_id', 'follower_id'), q('follower_id', 'followee_id')]);
  return { followers: a.rows[0].n, following: b.rows[0].n };
}
async function follow(meId, username) {
  const t = await findUser(username);
  if (t.id === meId) throw err("You can't follow yourself.");
  if (await access.isBlocked(meId, t.id)) throw err(`You can't follow $${t.username}.`, 403);
  const cur = (await pool().query('SELECT status FROM follows WHERE follower_id = $1 AND followee_id = $2', [meId, t.id])).rows[0];
  if (cur) return { username: t.username, follow: cur.status === 'active' ? 'following' : 'requested', already: true };
  const n = (await pool().query('SELECT count(*)::int AS n FROM follows WHERE follower_id = $1', [meId])).rows[0].n;
  if (n >= MAX_FOLLOWING) throw err(`You can follow up to ${MAX_FOLLOWING} players.`);
  const status = t.private_account ? 'pending' : 'active';
  await pool().query('INSERT INTO follows (follower_id, followee_id, status) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [meId, t.id, status]);
  const me = (await pool().query('SELECT username FROM users WHERE id = $1', [meId])).rows[0];
  if (status === 'pending') await notifications.notify(t.id, 'follow_request', { actorId: meId, text: 'asked to follow you', link: `/u/${encodeURIComponent(t.username)}#follow-requests`, dedupe: `freq:${meId}`, dedupeHours: 24 * 7 });
  else await notifications.notify(t.id, 'follow', { actorId: meId, text: 'started following you', link: `/u/${encodeURIComponent(me.username)}`, dedupe: `follow:${meId}`, dedupeHours: 24 * 7 });
  return { username: t.username, follow: status === 'active' ? 'following' : 'requested' };
}
async function unfollow(meId, username) {
  const t = await findUser(username);
  const r = await pool().query('DELETE FROM follows WHERE follower_id = $1 AND followee_id = $2', [meId, t.id]);
  return { username: t.username, follow: 'none', removed: r.rowCount > 0 };
}
async function approve(meId, username) {
  const t = await findUser(username);
  const r = await pool().query("UPDATE follows SET status = 'active', created_at = now() WHERE follower_id = $1 AND followee_id = $2 AND status = 'pending' RETURNING follower_id", [t.id, meId]);
  if (!r.rows.length) throw err('No follow request from that player.', 404);
  const me = (await pool().query('SELECT username FROM users WHERE id = $1', [meId])).rows[0];
  await notifications.notify(t.id, 'follow_accept', { actorId: meId, text: 'accepted your follow request', link: `/u/${encodeURIComponent(me.username)}` });
  return { username: t.username, approved: true };
}
async function decline(meId, username) {
  const t = await findUser(username);
  const r = await pool().query("DELETE FROM follows WHERE follower_id = $1 AND followee_id = $2 AND status = 'pending'", [t.id, meId]);
  return { username: t.username, declined: r.rowCount > 0 };
}
async function removeFollower(meId, username) {
  const t = await findUser(username);
  const r = await pool().query('DELETE FROM follows WHERE follower_id = $1 AND followee_id = $2', [t.id, meId]);
  return { username: t.username, removed: r.rowCount > 0 };
}
async function followRequests(meId) {
  const r = await pool().query(`SELECT ${USER_COLS} FROM follows f JOIN users u ON u.id = f.follower_id
    WHERE f.followee_id = $1 AND f.status = 'pending' AND NOT u.is_banned ORDER BY f.created_at DESC LIMIT ${LIST_MAX}`, [meId]);
  return r.rows.map(card);
}
// Followers / following of a player. Private accounts: only for people allowed to see the account.
async function listFollows(username, which, viewerId, { admin = false } = {}) {
  const t = await findUser(username);
  if (!(await access.canSeeAccount(t.id, viewerId, { admin, ownerPrivate: t.private_account }))) throw err('This account is private.', 403);
  const [mineCol, otherCol] = which === 'following' ? ['follower_id', 'followee_id'] : ['followee_id', 'follower_id'];
  const params = [t.id];
  const blocked = await access.blockedIds(viewerId);
  const notIn = blocked.length ? ` AND u.id NOT IN (${blocked.map((id) => { params.push(id); return '$' + params.length; }).join(',')})` : '';
  const r = await pool().query(`SELECT ${USER_COLS} FROM follows f JOIN users u ON u.id = f.${otherCol}
    WHERE f.${mineCol} = $1 AND f.status = 'active' AND NOT u.is_banned${notIn} ORDER BY f.created_at DESC LIMIT ${LIST_MAX}`, params);
  let mine = new Map();
  if (viewerId && r.rows.length) {
    const ids = r.rows.map((x) => x.id);
    const q = await pool().query(`SELECT followee_id, status FROM follows WHERE follower_id = $1 AND followee_id IN (${ids.map((_, i) => '$' + (i + 2)).join(',')})`, [viewerId, ...ids]);
    mine = new Map(q.rows.map((x) => [x.followee_id, x.status]));
  }
  return { username: t.username, which, users: r.rows.map((u) => ({ ...card(u), isMe: u.id === viewerId, follow: mine.get(u.id) === 'active' ? 'following' : mine.get(u.id) === 'pending' ? 'requested' : 'none' })) };
}
// Private account on/off. Turning it off approves every waiting request.
async function setPrivate(meId, on) {
  await pool().query('UPDATE users SET private_account = $2 WHERE id = $1', [meId, !!on]);
  let approved = 0;
  if (!on) approved = (await pool().query("UPDATE follows SET status = 'active' WHERE followee_id = $1 AND status = 'pending'", [meId])).rowCount || 0;
  return { privateAccount: !!on, approved };
}

// ---------- Blocks (one list for messages and everything else) ----------
async function block(meId, username) {
  const t = await findUser(username);
  if (t.id === meId) throw err("You can't block yourself.");
  await pool().query('INSERT INTO dm_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [meId, t.id]);
  await dropFollows(meId, t.id);
  return { username: t.username, blocked: true };
}
async function dropFollows(a, b) {
  await pool().query('DELETE FROM follows WHERE (follower_id = $1 AND followee_id = $2) OR (follower_id = $2 AND followee_id = $1)', [a, b]);
}
async function unblock(meId, username) {
  const t = await findUser(username);
  await pool().query('DELETE FROM dm_blocks WHERE blocker_id = $1 AND blocked_id = $2', [meId, t.id]);
  return { username: t.username, blocked: false };
}

// ---------- Saved posts (private bookmarks) ----------
async function viewable(postId, viewerId) {
  const meta = await posts.getPostMeta(postId);
  if (!meta || meta.removed || meta.is_banned) throw err('Post not found.', 404);
  const storefront = meta.price > 0 && meta.visibility === 'public' && await access.canSeeAccount(meta.user_id, viewerId, { ownerPrivate: meta.private_account });
  if (!storefront && !(await posts.canView(meta, viewerId))) throw err('Post not found.', 404);
  return meta;
}
async function save(meId, postId) {
  await viewable(postId, meId);
  const n = (await pool().query('SELECT count(*)::int AS n FROM saves WHERE user_id = $1', [meId])).rows[0].n;
  if (n >= MAX_SAVES) throw err(`You can save up to ${MAX_SAVES} posts. Remove some first.`);
  await pool().query('INSERT INTO saves (user_id, post_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [meId, postId]);
  return { id: postId, saved: true };
}
async function unsave(meId, postId) {
  await pool().query('DELETE FROM saves WHERE user_id = $1 AND post_id = $2', [meId, postId]);
  return { id: postId, saved: false };
}
async function listSaved(meId) {
  const r = await pool().query(`SELECT ${posts.LIST_COLS} FROM saves s JOIN posts p ON p.id = s.post_id JOIN users u ON u.id = p.user_id
    WHERE s.user_id = $1 AND NOT p.removed AND NOT u.is_banned ORDER BY s.created_at DESC LIMIT ${MAX_SAVES}`, [meId]);
  return { posts: await posts.shapeRows(r.rows, meId) };
}

// ---------- Reposts ----------
// Public posts only (not your own, not a private account's); optional quote up to 200 characters. No token reward.
async function repost(meId, postId, quote) {
  quote = String(quote ?? '').replace(/\s+/g, ' ').trim();
  if (quote.length > QUOTE_MAX) throw err(`Quotes can be up to ${QUOTE_MAX} characters.`);
  const meta = await posts.getPostMeta(postId);
  if (!meta || meta.removed || meta.is_banned) throw err('Post not found.', 404);
  if (meta.user_id === meId) throw err("You can't repost your own post.");
  if (await access.isBlocked(meId, meta.user_id)) throw err('Post not found.', 404);
  if (meta.visibility !== 'public') throw err('Only public posts can be reposted.');
  if (meta.private_account) throw err("Posts from private accounts can't be reposted.");
  const ins = await pool().query('INSERT INTO reposts (user_id, post_id, quote) VALUES ($1, $2, $3) ON CONFLICT (user_id, post_id) DO NOTHING RETURNING id', [meId, postId, quote]);
  let updated = false;
  if (ins.rows.length) await pool().query('UPDATE posts SET repost_count = repost_count + 1 WHERE id = $1', [postId]);
  else { await pool().query('UPDATE reposts SET quote = $3 WHERE user_id = $1 AND post_id = $2', [meId, postId, quote]); updated = true; }
  const c = (await pool().query('SELECT repost_count FROM posts WHERE id = $1', [postId])).rows[0].repost_count;
  if (!updated) {
    const me = (await pool().query('SELECT username FROM users WHERE id = $1', [meId])).rows[0];
    await notifications.notify(meta.user_id, 'repost', { actorId: meId, postId, text: quote ? `reposted your ${meta.kind === 'reel' ? 'reel' : 'post'}: “${quote.slice(0, 80)}”` : `reposted your ${meta.kind === 'reel' ? 'reel' : 'post'}`,
      link: meta.kind === 'reel' ? `/reels?r=${postId}` : `/u/${encodeURIComponent(meta.username)}?p=${postId}`, dedupe: `repost:${meId}:${postId}`, dedupeHours: 24 * 30 });
    for (const u of await resolveMentions(meId, quote)) {
      if (u.id === meta.user_id) continue;
      await notifications.notify(u.id, 'mention', { actorId: meId, postId, text: 'mentioned you in a repost', link: `/u/${encodeURIComponent(me.username)}`, dedupe: `mention:r${meId}:${postId}` });
    }
  }
  return { id: postId, reposted: true, quote, repostCount: c, updated };
}
async function unrepost(meId, postId) {
  const r = await pool().query('DELETE FROM reposts WHERE user_id = $1 AND post_id = $2', [meId, postId]);
  if (r.rowCount) await pool().query('UPDATE posts SET repost_count = GREATEST(repost_count - 1, 0) WHERE id = $1', [postId]);
  const c = (await pool().query('SELECT repost_count FROM posts WHERE id = $1', [postId])).rows[0]?.repost_count ?? 0;
  return { id: postId, reposted: false, repostCount: c };
}

module.exports = { MENTION_RE, parseMentions, resolveMentions, notifyPostMentions, mentionSuggest, followState, counts, follow, unfollow, approve, decline,
  removeFollower, followRequests, listFollows, setPrivate, block, unblock, dropFollows, save, unsave, listSaved, repost, unrepost,
  QUOTE_MAX, MAX_SAVES, MAX_FOLLOWING, MAX_MENTIONS };
