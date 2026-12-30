// Private messages between mutual friends. Text up to 1000 characters plus an optional photo
// (JPEG / PNG / WebP up to 5 MB, metadata stripped, stored in Postgres, served only to the two people).
// Unfriending stops new messages but keeps the history. Blocking stops messages both ways and hides the
// conversation from the blocker's list. No tokens move through messages.
const db = require('./db');
const media = require('./media');
const posts = require('./posts');

const TEXT_MAX = 1000;
const PHOTO_MAX = 5 * 1024 * 1024;
const PAGE = 30;
const DAILY_MAX = 500; // per sender, rolling 24 hours (checked in the database)
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const pool = () => db.pool;
const cleanName = (u) => String(u || '').replace(/^\$/, '').trim();
const USER_COLS = 'u.id, u.username, u.avatar, u.avatar_ver, u.is_banned, (u.avatar_photo IS NOT NULL) AS has_photo';
const card = (u) => ({ username: u.username, avatar: u.avatar, avatarUrl: db.avatarUrl(u.username, u.has_photo, u.avatar_ver) });

async function findOther(username) {
  const r = await pool().query(`SELECT ${USER_COLS} FROM users u WHERE lower(u.username) = lower($1)`, [cleanName(username)]);
  const u = r.rows[0];
  if (!u || u.is_banned) throw Object.assign(new Error('No player with that username.'), { status: 404 });
  return u;
}
async function blocked(a, b) { // either direction
  const r = await pool().query('SELECT blocker_id FROM dm_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [a, b]);
  return { iBlocked: r.rows.some((x) => x.blocker_id === a), theyBlocked: r.rows.some((x) => x.blocker_id === b) };
}
// Why I can't send to them right now (null = I can).
async function sendProblem(meId, other) {
  if (meId === other.id) return "You can't message yourself.";
  const b = await blocked(meId, other.id);
  if (b.iBlocked) return `You blocked $${other.username}. Unblock to message them.`;
  if (b.theyBlocked) return `You can't message $${other.username}.`;
  if (!(await posts.areFriends(meId, other.id))) return `You can only message friends. Send $${other.username} a friend request first.`;
  if (require('./privacy').parse((await pool().query('SELECT privacy FROM users WHERE id = $1', [other.id])).rows[0]?.privacy).messages === 'off') return `$${other.username} isn't taking messages right now.`; // wave 3
  return null;
}

const shape = (m, meId) => ({
  id: Number(m.id), mine: m.sender_id === meId, text: m.body || '',
  photoUrl: m.has_photo ? `/api/messages/photo/${m.id}` : null,
  read: !!m.read_at, at: m.created_at
});

async function send(meId, username, { text, photo } = {}) {
  const other = await findOther(username);
  const problem = await sendProblem(meId, other);
  if (problem) throw Object.assign(new Error(problem), { status: 403 });
  const body = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (body.length > TEXT_MAX) throw new Error(`Messages can be up to ${TEXT_MAX} characters.`);
  let bytes = null, mime = null;
  if (photo && photo.length) {
    const t = media.sniff(photo);
    if (!t || !PHOTO_TYPES.includes(t.mime)) throw new Error('Photos must be JPEG, PNG or WebP.');
    if (photo.length > PHOTO_MAX) throw new Error('Photos must be under 5 MB.');
    bytes = media.stripMetadata(photo, t.mime); mime = t.mime;
  }
  if (!body && !bytes) throw new Error('Write a message or add a photo.');
  const n = (await pool().query("SELECT count(*)::int AS n FROM dm_messages WHERE sender_id = $1 AND created_at > now() - interval '24 hours'", [meId])).rows[0].n;
  if (n >= DAILY_MAX) throw Object.assign(new Error(`You've hit the limit of ${DAILY_MAX} messages a day. Try again tomorrow.`), { status: 429 });
  const r = await pool().query(
    `INSERT INTO dm_messages (sender_id, recipient_id, body, photo, photo_mime) VALUES ($1, $2, $3, $4, $5)
     RETURNING id, sender_id, recipient_id, body, read_at, created_at, (photo IS NOT NULL) AS has_photo`,
    [meId, other.id, body, bytes, mime]);
  return { other, row: r.rows[0] };
}

// Conversation list (newest first), without the ones I blocked.
async function conversations(meId) {
  const r = await pool().query(
    `SELECT x.other, max(x.id) AS last_id, sum(x.u)::int AS unread FROM (
       SELECT CASE WHEN m.sender_id = $1 THEN m.recipient_id ELSE m.sender_id END AS other, m.id,
              CASE WHEN m.recipient_id = $1 AND m.read_at IS NULL THEN 1 ELSE 0 END AS u
       FROM dm_messages m WHERE m.sender_id = $1 OR m.recipient_id = $1) x
     GROUP BY x.other`, [meId]);
  if (!r.rows.length) return [];
  const mine = new Set((await pool().query('SELECT blocked_id FROM dm_blocks WHERE blocker_id = $1', [meId])).rows.map((x) => x.blocked_id));
  const rows = r.rows.filter((x) => !mine.has(x.other));
  if (!rows.length) return [];
  const ph = rows.map((_, i) => '$' + (i + 1)).join(', '); // IN list (one placeholder per conversation)
  const users = new Map((await pool().query(`SELECT ${USER_COLS} FROM users u WHERE u.id IN (${ph})`, rows.map((x) => x.other))).rows.map((u) => [u.id, u]));
  const lasts = new Map((await pool().query(
    `SELECT id, sender_id, recipient_id, body, read_at, created_at, (photo IS NOT NULL) AS has_photo FROM dm_messages WHERE id IN (${ph})`,
    rows.map((x) => x.last_id))).rows.map((m) => [Number(m.id), m]));
  const out = [];
  for (const x of rows) {
    const u = users.get(x.other), m = lasts.get(Number(x.last_id));
    if (!u || u.is_banned || !m) continue;
    out.push({ ...card(u), unread: x.unread, last: shape(m, meId) });
  }
  return out.sort((a, b) => b.last.id - a.last.id);
}

// One thread, newest PAGE messages before `before` (oldest first in the result). Marks theirs as read.
async function thread(meId, username, before) {
  const other = await findOther(username);
  if (other.id === meId) throw new Error("You can't message yourself.");
  const b = parseInt(before, 10);
  const r = await pool().query(
    `SELECT id, sender_id, recipient_id, body, read_at, created_at, (photo IS NOT NULL) AS has_photo FROM dm_messages
     WHERE ((sender_id = $1 AND recipient_id = $2) OR (sender_id = $2 AND recipient_id = $1)) AND ($3::bigint IS NULL OR id < $3::bigint)
     ORDER BY id DESC LIMIT ${PAGE + 1}`, [meId, other.id, Number.isInteger(b) && b > 0 ? b : null]);
  const hasMore = r.rows.length > PAGE;
  const rows = r.rows.slice(0, PAGE).reverse();
  const marked = await markRead(meId, other.id);
  const bl = await blocked(meId, other.id);
  return { user: card(other), messages: rows.map((m) => shape(m, meId)), hasMore, marked,
    canSend: !(await sendProblem(meId, other)), reason: await sendProblem(meId, other), iBlocked: bl.iBlocked };
}

async function markRead(meId, otherId) {
  const r = await pool().query('UPDATE dm_messages SET read_at = now() WHERE recipient_id = $1 AND sender_id = $2 AND read_at IS NULL', [meId, otherId]);
  return r.rowCount || 0;
}

async function unreadCount(meId) {
  return (await pool().query(
    `SELECT count(*)::int AS n FROM dm_messages m WHERE m.recipient_id = $1 AND m.read_at IS NULL
       AND m.sender_id NOT IN (SELECT blocked_id FROM dm_blocks WHERE blocker_id = $1)`, [meId])).rows[0].n;
}

// Photo bytes, only for the sender or the recipient.
async function photo(meId, id) {
  const n = parseInt(id, 10);
  if (!meId || !Number.isInteger(n) || n <= 0) return null;
  const r = await pool().query('SELECT photo, photo_mime FROM dm_messages WHERE id = $1 AND (sender_id = $2 OR recipient_id = $2) AND photo IS NOT NULL', [n, meId]);
  return r.rows[0] ? { data: r.rows[0].photo, mime: r.rows[0].photo_mime } : null;
}

async function block(meId, username) {
  const other = await findOther(username);
  if (other.id === meId) throw new Error("You can't block yourself.");
  await pool().query('INSERT INTO dm_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [meId, other.id]);
  // One block list everywhere (wave 1): blocking also ends follows both ways.
  await pool().query('DELETE FROM follows WHERE (follower_id = $1 AND followee_id = $2) OR (follower_id = $2 AND followee_id = $1)', [meId, other.id]);
  return { other, blocked: true };
}
async function unblock(meId, username) {
  const other = await findOther(username);
  await pool().query('DELETE FROM dm_blocks WHERE blocker_id = $1 AND blocked_id = $2', [meId, other.id]);
  return { other, blocked: false };
}
// Report a conversation: logged to reports for review, and the reporter blocks them.
async function report(meId, username, reason) {
  const other = await findOther(username);
  if (other.id === meId) throw new Error("You can't report yourself.");
  await db.logReport(meId, other.id, ('[dm] ' + String(reason || 'unspecified')).slice(0, 200));
  await pool().query('INSERT INTO dm_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [meId, other.id]);
  await pool().query('DELETE FROM follows WHERE (follower_id = $1 AND followee_id = $2) OR (follower_id = $2 AND followee_id = $1)', [meId, other.id]);
  return { other, reported: true, blocked: true };
}

module.exports = { TEXT_MAX, PHOTO_MAX, PAGE, DAILY_MAX, send, conversations, thread, markRead, unreadCount, photo, block, unblock, report, shape, card };
