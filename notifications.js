// In-app notifications (the 🔔 bell) + Web Push (wave 1).
// notify() stores one row, tells the player's open tabs over the notice socket ({ type: 'notification' }) and, when they
// allowed it, sends a Web Push. Each kind can be turned off in the bell's settings, separately for the bell and for push.
// Nobody is notified about their own actions, and players in a block never notify each other.
const db = require('./db');
const access = require('./access');
const push = require('./push');
const pool = () => db.pool;

// Setting groups (what the player switches on/off) → the row types they cover.
const GROUPS = {
  likes:           { label: 'Likes on your posts and comments', types: ['like', 'comment_like'] },
  comments:        { label: 'Comments on your posts', types: ['comment'] },
  replies:         { label: 'Replies to your comments', types: ['reply'] },
  mentions:        { label: '@mentions', types: ['mention'] },
  follows:         { label: 'New followers and follow requests', types: ['follow', 'follow_request', 'follow_accept'] },
  reposts:         { label: 'Reposts of your posts', types: ['repost'] },
  tips:            { label: 'Tokens you receive', types: ['tip'] },
  unlocks:         { label: 'Unlocks of your paid posts', types: ['unlock'] },
  subscriptions:   { label: 'Fan subscriptions (new, renewed, canceled, payment problems)', types: ['sub_new', 'sub_renewed', 'sub_canceled', 'sub_failed', 'sub_lapsed', 'sub_ended'] },
  account:         { label: 'Verification, post reviews, strikes, appeals and membership', types: ['verified', 'mod_review', 'strike', 'appeal', 'membership'] },
  gifts:           { label: 'Gift packs from friends', types: ['gift'] },
  friend_requests: { label: 'Friend requests', types: ['friend_request', 'friend_accept'] },
  live:            { label: 'Someone you follow went live, and live reminders', types: ['live', 'live_reminder'] },
  stories:         { label: 'Reactions to your stories', types: ['story_reaction'] },
  polls:           { label: 'Your polls ended', types: ['poll_end'] },
  remixes:         { label: 'Duets and stitches of your reels', types: ['remix'] },
  challenges:      { label: 'Challenges completed', types: ['challenge'] },
  orders:          { label: 'Shop order updates', types: ['order'] },
  anniversaries:   { label: 'Your Pass or Cash join anniversary', types: ['anniversary'] },
  pets:            { label: 'Pet care alerts (your pet is hungry, needs a bath, misses you)', types: ['pet_care'] }
};
const GROUP_OF = Object.fromEntries(Object.entries(GROUPS).flatMap(([g, x]) => x.types.map((t) => [t, g])));
const ICON = { like: '❤️', comment_like: '❤️', comment: '💬', reply: '↩️', mention: '@', follow: '➕', follow_request: '🔐', follow_accept: '✅', repost: '↻',
  tip: '🪙', unlock: '💰', sub_new: '⭐', sub_renewed: '⭐', sub_canceled: '⭐', sub_failed: '⚠️', sub_lapsed: '⭐', sub_ended: '⭐', verified: '✔️', mod_review: '🛡', friend_request: '👋', friend_accept: '🤝', live: '🔴', live_reminder: '⏰', story_reaction: '✨', poll_end: '📊', remix: '🎭', challenge: '🏆', order: '🛍', strike: '⚠️', appeal: '🧑‍⚖️', membership: '🧾', gift: '🎁', anniversary: '🎉', pet_care: '🐾' };
const KEEP = 300; // newest notifications kept per player
const PAGE = 30;

let sink = () => {};
function setSink(fn) { sink = typeof fn === 'function' ? fn : () => {}; }

function parsePrefs(s) { try { const o = JSON.parse(s || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } }
async function prefsOf(userId) {
  const r = await pool().query('SELECT notif_prefs FROM users WHERE id = $1', [userId]);
  const raw = parsePrefs(r.rows[0]?.notif_prefs);
  return Object.fromEntries(Object.keys(GROUPS).map((g) => [g, { app: raw[g]?.app !== false, push: raw[g]?.push !== false }]));
}
async function getPrefs(userId) {
  const prefs = await prefsOf(userId);
  return { groups: Object.entries(GROUPS).filter(([, g]) => !g.hidden).map(([key, g]) => ({ key, label: g.label, ...prefs[key] })), push: { available: push.state.enabled, publicKey: push.state.publicKey, devices: await push.count(userId) } };
}
async function setPrefs(userId, input) {
  const cur = await prefsOf(userId);
  for (const [k, v] of Object.entries(input || {})) {
    if (!GROUPS[k] || !v || typeof v !== 'object') continue;
    if (typeof v.app === 'boolean') cur[k].app = v.app;
    if (typeof v.push === 'boolean') cur[k].push = v.push;
  }
  await pool().query('UPDATE users SET notif_prefs = $2 WHERE id = $1', [userId, JSON.stringify(cur)]);
  return getPrefs(userId);
}

async function unreadCount(userId) {
  return (await pool().query('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [userId])).rows[0].n;
}

// opts: { actorId, postId, commentId, text, link, dedupe (one per key per window), dedupeHours (default 24) }
async function notify(userId, type, opts = {}) {
  try {
    if (!db.enabled || !userId || !GROUP_OF[type]) return null;
    const { actorId = null, postId = null, commentId = null, text = '', link = '', dedupe = null, dedupeHours = 24 } = opts;
    if (actorId && actorId === userId) return null;
    if (actorId && await access.isBlocked(actorId, userId)) return null;
    const u = (await pool().query('SELECT is_banned FROM users WHERE id = $1', [userId])).rows[0];
    if (!u || u.is_banned) return null;
    const prefs = (await prefsOf(userId))[GROUP_OF[type]];
    if (!prefs.app && !prefs.push) return null;
    if (dedupe) {
      const since = new Date(Date.now() - dedupeHours * 3600 * 1000);
      const d = await pool().query('SELECT id FROM notifications WHERE user_id = $1 AND dedupe = $2 AND created_at > $3 LIMIT 1', [userId, dedupe, since]);
      if (d.rows.length) return null;
    }
    let item = null;
    // Turned off in the bell but on for push: still store it (marked read) so push has something to open.
    const r = await pool().query(
      `INSERT INTO notifications (user_id, type, actor_id, post_id, comment_id, text, link, dedupe, read_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, created_at`,
      [userId, type, actorId, postId, commentId, String(text).slice(0, 300), String(link).slice(0, 300), dedupe, prefs.app ? null : new Date()]);
    const actor = actorId ? (await pool().query('SELECT username, avatar, avatar_ver, (avatar_photo IS NOT NULL) AS has_photo FROM users WHERE id = $1', [actorId])).rows[0] : null;
    item = shape({ id: r.rows[0].id, type, text, link, created_at: r.rows[0].created_at, read_at: prefs.app ? null : new Date(), ...(actor ? { a_username: actor.username, a_avatar: actor.avatar, a_avatar_ver: actor.avatar_ver, a_has_photo: actor.has_photo } : {}) });
    if (prefs.app) sink(userId, { type: 'notification', item, unread: await unreadCount(userId) });
    if (prefs.push && push.state.enabled) {
      const title = item.actor ? `$${item.actor.username}` : 'Pass or Cash';
      push.send(userId, { title, body: item.actor ? `${item.icon} $${item.actor.username} ${item.text}` : `${item.icon} ${item.text}`, url: item.link || '/', tag: dedupe || `n${item.id}` }).catch(() => {});
    }
    if (Math.random() < 0.05) prune(userId).catch(() => {});
    return item;
  } catch (e) {
    console.error('notify failed:', type, e.message);
    return null;
  }
}
async function notifyMany(userIds, type, opts) {
  for (const id of [...new Set(userIds)]) await notify(id, type, opts);
}
async function prune(userId) {
  const r = await pool().query('SELECT id FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 1 OFFSET $2', [userId, KEEP]);
  if (r.rows[0]) await pool().query('DELETE FROM notifications WHERE user_id = $1 AND id <= $2', [userId, r.rows[0].id]);
}

function shape(n) {
  return { id: Number(n.id), type: n.type, group: GROUP_OF[n.type], icon: ICON[n.type] || '🔔', text: n.text, link: n.link || null, read: !!n.read_at, at: n.created_at,
    actor: n.a_username ? { username: n.a_username, avatar: n.a_avatar, avatarUrl: db.avatarUrl(n.a_username, n.a_has_photo, n.a_avatar_ver) } : null };
}
async function list(userId, { before, limit = PAGE } = {}) {
  const params = [userId, Math.min(Math.max(parseInt(limit, 10) || PAGE, 1), 50) + 1];
  let where = 'n.user_id = $1';
  const b = parseInt(before, 10);
  if (Number.isInteger(b) && b > 0) { params.push(b); where += ` AND n.id < $${params.length}`; }
  const blocked = await access.blockedIds(userId);
  if (blocked.length) where += ` AND (n.actor_id IS NULL OR n.actor_id NOT IN (${blocked.map((id) => { params.push(id); return '$' + params.length; }).join(',')}))`;
  const r = await pool().query(
    `SELECT n.*, a.username AS a_username, a.avatar AS a_avatar, a.avatar_ver AS a_avatar_ver, (a.avatar_photo IS NOT NULL) AS a_has_photo
     FROM notifications n LEFT JOIN users a ON a.id = n.actor_id WHERE ${where} AND (a.id IS NULL OR NOT a.is_banned) ORDER BY n.id DESC LIMIT $2`, params);
  const rows = r.rows.slice(0, params[1] - 1);
  return { notifications: rows.map(shape), next: r.rows.length > rows.length ? Number(rows[rows.length - 1].id) : null, unread: await unreadCount(userId) };
}
async function markRead(userId, ids) {
  if (ids === 'all') await pool().query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [userId]);
  else {
    const list = (Array.isArray(ids) ? ids : [ids]).map((x) => parseInt(x, 10)).filter((x) => Number.isInteger(x) && x > 0).slice(0, 100);
    if (list.length) await pool().query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND id IN (${list.map((_, i) => '$' + (i + 2)).join(',')})`, [userId, ...list]);
  }
  const unread = await unreadCount(userId);
  sink(userId, { type: 'notification-read', unread });
  return { unread };
}

module.exports = { GROUPS, GROUP_OF, notify, notifyMany, list, markRead, unreadCount, getPrefs, setPrefs, setSink, prefsOf, PAGE, KEEP };
