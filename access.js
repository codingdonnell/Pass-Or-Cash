// Who may see whose content (wave 1 social): blocks and private accounts.
//
// Blocks: a dm_blocks row (blocker_id → blocked_id) works BOTH ways everywhere: the two players can't see each other's
// posts, reels, comments or profiles' posts, can't comment on each other's posts, mention or follow each other, and get no
// notifications from each other. (dm_blocks started as the private-messages block list; it is now the one block list.)
//
// Private accounts (users.private_account): new followers need the owner's approval. Their posts, reels, comments and
// reposts are only shown to the owner, approved followers and mutual friends (and admins); everyone else sees the
// profile header with a "This account is private" note.
const db = require('./db');
const pool = () => db.pool;

// Ids of everyone in a block with this user (either direction).
async function blockedIds(userId) {
  if (!userId) return [];
  const r = await pool().query('SELECT blocker_id, blocked_id FROM dm_blocks WHERE blocker_id = $1 OR blocked_id = $1', [userId]);
  return [...new Set(r.rows.map((x) => (x.blocker_id === userId ? x.blocked_id : x.blocker_id)))];
}
async function isBlocked(a, b) {
  if (!a || !b || a === b) return false;
  const r = await pool().query('SELECT 1 FROM dm_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [a, b]);
  return r.rows.length > 0;
}
async function blockState(meId, otherId) {
  if (!meId || !otherId || meId === otherId) return { iBlocked: false, theyBlocked: false };
  const r = await pool().query('SELECT blocker_id FROM dm_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [meId, otherId]);
  return { iBlocked: r.rows.some((x) => x.blocker_id === meId), theyBlocked: r.rows.some((x) => x.blocker_id === otherId) };
}
// Private accounts this viewer may see: the ones they follow (approved) and their mutual friends.
async function privateAllowedIds(viewerId) {
  if (!viewerId) return [];
  const [f, m] = await Promise.all([
    pool().query("SELECT followee_id AS id FROM follows WHERE follower_id = $1 AND status = 'active'", [viewerId]),
    pool().query('SELECT a.friend_id AS id FROM friends a JOIN friends b ON b.owner_id = a.friend_id AND b.friend_id = a.owner_id WHERE a.owner_id = $1', [viewerId])
  ]);
  return [...new Set([viewerId, ...f.rows.map((x) => x.id), ...m.rows.map((x) => x.id)])];
}
async function isPrivate(userId) {
  const r = await pool().query('SELECT private_account FROM users WHERE id = $1', [userId]);
  return !!r.rows[0]?.private_account;
}
// May this viewer see this owner's content at all (before per-post visibility)?
async function canSeeAccount(ownerId, viewerId, { admin = false, ownerPrivate } = {}) {
  if (viewerId && viewerId === ownerId) return true;
  if (viewerId && await isBlocked(ownerId, viewerId)) return false;
  if (admin) return true;
  const priv = ownerPrivate ?? await isPrivate(ownerId);
  if (!priv) return true;
  if (!viewerId) return false;
  const f = await pool().query("SELECT 1 FROM follows WHERE follower_id = $2 AND followee_id = $1 AND status = 'active'", [ownerId, viewerId]);
  if (f.rows.length) return true;
  const m = await pool().query('SELECT count(*)::int AS n FROM friends WHERE (owner_id = $1 AND friend_id = $2) OR (owner_id = $2 AND friend_id = $1)', [ownerId, viewerId]);
  return m.rows[0].n === 2;
}
// SQL filter for listings: authors the viewer may see. Pushes its values onto params and returns
// " AND ..." using the given column for the author's id and the users alias for private_account.
async function authorFilter(viewerId, params, { col = 'p.user_id', userAlias = 'u', admin = false } = {}) {
  let sql = '';
  const blocked = await blockedIds(viewerId);
  if (blocked.length) {
    sql += ` AND ${col} NOT IN (${blocked.map((id) => { params.push(id); return '$' + params.length; }).join(',')})`;
  }
  if (admin) return sql;
  const ok = await privateAllowedIds(viewerId);
  if (ok.length) sql += ` AND (NOT ${userAlias}.private_account OR ${col} IN (${ok.map((id) => { params.push(id); return '$' + params.length; }).join(',')}))`;
  else sql += ` AND NOT ${userAlias}.private_account`;
  return sql;
}

module.exports = { blockedIds, isBlocked, blockState, privateAllowedIds, isPrivate, canSeeAccount, authorFilter };
