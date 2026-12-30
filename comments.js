// Comments + replies on posts, reels, music and link posts (wave 1).
// - Threaded one level: a reply to a reply attaches to the top comment of that thread.
// - Up to 500 characters, @mentions (people who can see the post get notified; nobody in a block).
// - Anyone who can see the post and has joined (free or paid) can comment; paid posts: owner and buyers.
// - 60 comments per hour per player (counted in the database).
// - Likes on comments: paid members only, no token reward.
// - The comment's author can delete it. The post's owner can delete or hide any comment on their post and turn
//   comments off per post. Hidden comments are seen only by their author and the post owner.
// - Report: one per player per comment; 3 reports hide it automatically.
// - Players in a block can't comment on each other's posts, reply to each other, or see each other's comments.
const db = require('./db');
const access = require('./access');
const posts = require('./posts');
const notifications = require('./notifications');
const social = require('./social');
const pool = () => db.pool;
const privacy = require('./privacy'); // wave 3: who can comment, muted words
const subsMod = () => require('./subs'); // wave 3: subscriber badge

const BODY_MAX = 500;
const PER_HOUR = 60;
const REPORTS_TO_HIDE = 3;
const LIST_MAX = 300;

const err = (m, status = 400) => Object.assign(new Error(m), { status });
const what = (k) => (k === 'reel' ? 'reel' : k === 'music' ? 'song' : k === 'link' ? 'link' : 'post');
const linkFor = (meta, commentId) => (meta.kind === 'reel' ? `/reels?r=${meta.id}&c=${commentId}` : `/u/${encodeURIComponent(meta.username)}?p=${meta.id}&c=${commentId}`);

async function tx(fn) {
  const client = await pool().connect();
  try { await client.query('BEGIN'); const r = await fn(client); await client.query('COMMIT'); return r; }
  catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

// The post, if this viewer may see it (404 otherwise, so a private post's existence never leaks).
async function postFor(postId, viewerId, { admin = false } = {}) {
  const meta = await posts.getPostMeta(postId);
  if (!meta || meta.removed || meta.is_banned) throw err('Post not found.', 404);
  if (!(await posts.canView(meta, viewerId, { admin }))) throw err(meta.price > 0 ? 'Unlock this post to see its comments.' : 'Post not found.', meta.price > 0 ? 403 : 404);
  return meta;
}

function shape(c, { viewerId, ownerId, likedSet }) {
  let mentions = []; try { mentions = JSON.parse(c.mentions || '[]'); } catch {}
  return { id: c.id, parentId: c.parent_id || null, text: c.body, mentions, likes: c.like_count, liked: likedSet.has(c.id), at: c.created_at,
    author: { username: c.username, avatar: c.avatar, avatarUrl: db.avatarUrl(c.username, c.has_photo, c.avatar_ver) },
    mine: c.user_id === viewerId, canDelete: c.user_id === viewerId || ownerId === viewerId, canHide: ownerId === viewerId && c.user_id !== viewerId,
    canReport: !!viewerId && c.user_id !== viewerId, ...(c.subscriber ? { subscriber: true } : {}), ...(c.hidden ? { hidden: true, hiddenBy: c.hidden_reason === 'reports' ? 'reports' : 'owner' } : {}), replies: [] };
}

async function list(postId, viewerId, { admin = false } = {}) {
  const meta = await postFor(postId, viewerId, { admin });
  const params = [postId];
  const blocked = await access.blockedIds(viewerId);
  const notIn = blocked.length ? ` AND c.user_id NOT IN (${blocked.map((id) => { params.push(id); return '$' + params.length; }).join(',')})` : '';
  const r = await pool().query(
    `SELECT c.*, u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo FROM comments c JOIN users u ON u.id = c.user_id
     WHERE c.post_id = $1 AND NOT u.is_banned${notIn} ORDER BY c.id LIMIT ${LIST_MAX * 3}`, params);
  const isOwner = !!viewerId && viewerId === meta.user_id;
  // Wave 3: comments with the post owner's muted words are shown only to the person who wrote them.
  const muted = await privacy.mutedWordsOf(meta.user_id);
  const rows = r.rows.filter((c) => (!c.hidden || isOwner || c.user_id === viewerId || admin)
    && (c.user_id === viewerId || c.user_id === meta.user_id || !privacy.mutedHit(c.body, muted)));
  const subbed = await subsMod().subscribersAmong(meta.user_id, rows.map((c) => c.user_id));
  for (const c of rows) if (subbed.has(c.user_id)) c.subscriber = true;
  let likedSet = new Set();
  if (viewerId && rows.length) {
    const ids = rows.map((c) => c.id);
    const l = await pool().query(`SELECT comment_id FROM comment_likes WHERE user_id = $1 AND comment_id IN (${ids.map((_, i) => '$' + (i + 2)).join(',')})`, [viewerId, ...ids]);
    likedSet = new Set(l.rows.map((x) => x.comment_id));
  }
  const ctx = { viewerId, ownerId: meta.user_id, likedSet };
  const top = new Map();
  for (const c of rows) if (!c.parent_id) top.set(c.id, shape(c, ctx));
  for (const c of rows) if (c.parent_id && top.has(c.parent_id)) top.get(c.parent_id).replies.push(shape(c, ctx)); // replies under a hidden/blocked parent stay out
  const comments = [...top.values()].reverse().slice(0, LIST_MAX); // newest threads first; replies oldest first
  const count = (await pool().query('SELECT comment_count FROM posts WHERE id = $1', [postId])).rows[0].comment_count;
  let canComment = !!viewerId && !meta.comments_off && !(await access.isBlocked(viewerId, meta.user_id));
  let commentLimit = null;
  if (canComment && !(await privacy.allows('comments', meta.user_id, viewerId))) {
    canComment = false;
    const lvl = privacy.parse((await pool().query('SELECT privacy FROM users WHERE id = $1', [meta.user_id])).rows[0]?.privacy).comments;
    commentLimit = lvl === 'off' ? 'Comments are turned off by the poster.' : `Only $${meta.username}'s ${lvl} can comment.`;
  }
  return { postId, comments, count, commentsOff: !!meta.comments_off, isOwner, max: BODY_MAX, canComment, ...(commentLimit ? { commentLimit } : {}) };
}

async function create(userId, postId, { text, parentId } = {}) {
  const body = String(text ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!body) throw err('Write a comment first.');
  if (body.length > BODY_MAX) throw err(`Comments can be up to ${BODY_MAX} characters.`);
  const meta = await postFor(postId, userId);
  if (meta.comments_off) throw err('Comments are turned off for this post.', 403);
  if (await access.isBlocked(userId, meta.user_id)) throw err('Post not found.', 404);
  await privacy.check('comments', meta.user_id, userId, meta.username); // wave 3: who can comment
  const since = new Date(Date.now() - 3600 * 1000);
  const n = (await pool().query('SELECT count(*)::int AS n FROM comments WHERE user_id = $1 AND created_at > $2', [userId, since])).rows[0].n;
  if (n >= PER_HOUR) throw err(`You can post up to ${PER_HOUR} comments an hour. Take a breather and try again soon.`, 429);
  let parent = null;
  if (parentId) {
    parent = (await pool().query('SELECT id, post_id, user_id, parent_id, hidden FROM comments WHERE id = $1', [parseInt(parentId, 10) || 0])).rows[0];
    if (!parent || parent.post_id !== postId) throw err('That comment is gone.', 404);
    if (parent.parent_id) parent = (await pool().query('SELECT id, post_id, user_id, parent_id, hidden FROM comments WHERE id = $1', [parent.parent_id])).rows[0]; // one level
    if (!parent) throw err('That comment is gone.', 404);
    if (await access.isBlocked(userId, parent.user_id)) throw err('You can\'t reply to that comment.', 403);
  }
  const people = await social.resolveMentions(userId, body);
  const c = await tx(async (client) => {
    const r = await client.query('INSERT INTO comments (post_id, user_id, parent_id, body, mentions) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [postId, userId, parent ? parent.id : null, body, JSON.stringify(people.map((u) => u.username))]);
    await client.query('UPDATE posts SET comment_count = comment_count + 1 WHERE id = $1', [postId]);
    return r.rows[0];
  });
  // Notifications: reply → the comment's author; the post owner; then @mentions who can see the post.
  const told = new Set([userId]);
  const link = linkFor(meta, c.id);
  const snippet = body.length > 80 ? body.slice(0, 79) + '…' : body;
  if (parent && !told.has(parent.user_id)) { told.add(parent.user_id); await notifications.notify(parent.user_id, 'reply', { actorId: userId, postId, commentId: c.id, text: `replied to your comment: “${snippet}”`, link }); }
  const mutedForOwner = privacy.mutedHit(body, await privacy.mutedWordsOf(meta.user_id)); // muted words: no notification either
  if (mutedForOwner) told.add(meta.user_id);
  if (!told.has(meta.user_id)) { told.add(meta.user_id); await notifications.notify(meta.user_id, 'comment', { actorId: userId, postId, commentId: c.id, text: `commented on your ${what(meta.kind)}: “${snippet}”`, link }); }
  for (const u of people) {
    if (told.has(u.id) || !(await posts.canView(meta, u.id))) continue;
    told.add(u.id);
    await notifications.notify(u.id, 'mention', { actorId: userId, postId, commentId: c.id, text: `mentioned you in a comment: “${snippet}”`, link });
  }
  const u = (await pool().query('SELECT username, avatar, avatar_ver, (avatar_photo IS NOT NULL) AS has_photo FROM users WHERE id = $1', [userId])).rows[0];
  const count = (await pool().query('SELECT comment_count FROM posts WHERE id = $1', [postId])).rows[0].comment_count;
  const sub = (await subsMod().subscribersAmong(meta.user_id, [userId])).has(userId);
  return { comment: shape({ ...c, ...u, subscriber: sub }, { viewerId: userId, ownerId: meta.user_id, likedSet: new Set() }), count };
}

async function commentWithPost(commentId) {
  const r = await pool().query('SELECT c.*, p.user_id AS owner_id FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = $1', [commentId]);
  if (!r.rows[0]) throw err('Comment not found.', 404);
  return r.rows[0];
}
// Visible comments in a thread (for the post's comment count).
const visibleIn = (rows) => rows.filter((x) => !x.hidden).length;

// Author, or the post's owner (or an admin), deletes a comment and its replies.
async function remove(userId, commentId, { admin = false } = {}) {
  const c = await commentWithPost(commentId);
  if (c.user_id !== userId && c.owner_id !== userId && !admin) throw err('Only the comment\'s author or the post\'s owner can delete it.', 403);
  return tx(async (client) => {
    const rows = (await client.query('SELECT id, hidden FROM comments WHERE id = $1 OR parent_id = $1', [commentId])).rows;
    const ids = rows.map((x) => x.id);
    await client.query(`DELETE FROM comments WHERE id IN (${ids.map((_, i) => '$' + (i + 1)).join(',')})`, ids);
    const r = await client.query('UPDATE posts SET comment_count = GREATEST(comment_count - $2::int, 0) WHERE id = $1 RETURNING comment_count', [c.post_id, visibleIn(rows)]);
    return { deleted: ids.length, count: r.rows[0]?.comment_count ?? 0 };
  });
}
// Post owner hides / shows a comment (and with it, its replies).
async function setHidden(userId, commentId, hidden) {
  const c = await commentWithPost(commentId);
  if (c.owner_id !== userId) throw err('Only the post\'s owner can hide comments.', 403);
  if (!!c.hidden === !!hidden) return { id: c.id, hidden: !!hidden };
  if (!hidden && c.hidden_reason === 'reports') throw err('This comment was hidden after reports. Delete it, or leave it hidden.', 409);
  return tx(async (client) => {
    await client.query('UPDATE comments SET hidden = $2, hidden_reason = $3 WHERE id = $1', [c.id, !!hidden, hidden ? 'owner' : null]);
    const r = await client.query('UPDATE posts SET comment_count = GREATEST(comment_count + $2::int, 0) WHERE id = $1 RETURNING comment_count', [c.post_id, hidden ? -1 : 1]);
    return { id: c.id, hidden: !!hidden, count: r.rows[0].comment_count };
  });
}
async function setCommentsOff(userId, postId, off) {
  const r = await pool().query('UPDATE posts SET comments_off = $3 WHERE id = $1 AND user_id = $2 AND NOT removed RETURNING id', [postId, userId, !!off]);
  if (!r.rows[0]) throw err('Post not found.', 404);
  return { id: postId, commentsOff: !!off };
}

async function like(userId, commentId, on) {
  const c = await commentWithPost(commentId);
  if (c.hidden) throw err('Comment not found.', 404);
  await postFor(c.post_id, userId);
  if (c.user_id === userId) throw err("You can't like your own comment.");
  if (await access.isBlocked(userId, c.user_id)) throw err('Comment not found.', 404);
  return tx(async (client) => {
    let changed = 0;
    if (on) changed = (await client.query('INSERT INTO comment_likes (comment_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING comment_id', [c.id, userId])).rows.length;
    else changed = -((await client.query('DELETE FROM comment_likes WHERE comment_id = $1 AND user_id = $2 RETURNING comment_id', [c.id, userId])).rows.length);
    const r = await client.query('UPDATE comments SET like_count = GREATEST(like_count + $2::int, 0) WHERE id = $1 RETURNING like_count', [c.id, changed]);
    return { id: c.id, liked: !!on, likes: r.rows[0].like_count, authorId: c.user_id, postId: c.post_id, added: changed > 0 };
  });
}

async function report(userId, commentId, reason) {
  const c = await commentWithPost(commentId);
  await postFor(c.post_id, userId);
  if (c.user_id === userId) throw err("You can't report your own comment.");
  return tx(async (client) => {
    const ins = await client.query('INSERT INTO comment_reports (comment_id, reporter, reason) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING comment_id', [c.id, userId, String(reason || '').slice(0, 180)]);
    if (!ins.rows.length) return { id: c.id, already: true, hidden: !!c.hidden };
    await client.query('INSERT INTO reports (reporter, reported, reason) VALUES ($1, $2, $3)', [userId, c.user_id, `comment ${c.id} on post ${c.post_id}: ${String(reason || '').slice(0, 160)}`]);
    const n = (await client.query('SELECT count(*)::int AS n FROM comment_reports WHERE comment_id = $1', [c.id])).rows[0].n;
    await client.query('UPDATE comments SET reports = $2 WHERE id = $1', [c.id, n]);
    if (n >= REPORTS_TO_HIDE && !c.hidden) {
      await client.query("UPDATE comments SET hidden = TRUE, hidden_reason = 'reports' WHERE id = $1", [c.id]);
      await client.query('UPDATE posts SET comment_count = GREATEST(comment_count - 1, 0) WHERE id = $1', [c.post_id]);
      return { id: c.id, reported: true, hidden: true };
    }
    if (n >= REPORTS_TO_HIDE && c.hidden_reason !== 'reports') await client.query("UPDATE comments SET hidden_reason = 'reports' WHERE id = $1", [c.id]);
    return { id: c.id, reported: true, hidden: !!c.hidden };
  });
}

module.exports = { BODY_MAX, PER_HOUR, REPORTS_TO_HIDE, list, create, remove, setHidden, setCommentsOff, like, report, linkFor };
