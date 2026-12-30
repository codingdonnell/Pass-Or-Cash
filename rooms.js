// Group video rooms: friends-only, invite-only, up to 6 people at once.
// Rooms and invites live in Postgres (tables created in db.init). Who is in a room right now is kept
// in memory by server.js; this module only answers "may this player join?" and stores the lists.
const db = require('./db');
const posts = require('./posts');

const MAX_IN_ROOM = 6; // people in the call at once (full-mesh WebRTC: 5 connections each)
const NAME_MAX = 40;
const MAX_OPEN_ROOMS = 5; // open rooms per host
const MAX_INVITES = 50; // invites per room
const EMPTY_CLOSE_MS = 10 * 60 * 1000; // an open room nobody is in closes after 10 minutes

const pool = () => db.pool;
const USER_COLS = 'u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo';
const shapeUser = (x) => ({ username: x.username, avatar: x.avatar, avatarUrl: db.avatarUrl(x.username, x.has_photo, x.avatar_ver) });

function cleanRoomName(name) {
  const n = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n) throw new Error('Give your room a name.');
  if ([...n].length > NAME_MAX) throw new Error(`Room names can be up to ${NAME_MAX} characters.`);
  return n;
}
const cleanUser = (u) => String(u || '').replace(/^\$/, '').trim();

async function getRoom(id) {
  id = parseInt(id, 10) || 0;
  if (!id) return null;
  const r = await pool().query(
    `SELECT r.id, r.host_id, r.name, r.status, r.created_at, ${USER_COLS}, u.is_banned AS host_banned
     FROM rooms r JOIN users u ON u.id = r.host_id WHERE r.id = $1`, [id]);
  return r.rows[0] || null;
}
const shapeRoom = (r) => ({ id: r.id, name: r.name, status: r.status, created: r.created_at, host: shapeUser(r) });

async function userCard(userId) {
  const r = await pool().query(`SELECT ${USER_COLS} FROM users u WHERE u.id = $1`, [userId]);
  return r.rows[0] ? shapeUser(r.rows[0]) : null;
}
async function blockedBetween(a, b) {
  if (!a || !b) return false;
  const r = await pool().query('SELECT 1 FROM room_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [a, b]);
  return r.rows.length > 0;
}
async function block(blockerId, blockedId) {
  if (!blockerId || !blockedId || blockerId === blockedId) return;
  await pool().query('INSERT INTO room_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [blockerId, blockedId]);
}

async function createRoom(hostId, name) {
  const n = cleanRoomName(name);
  const open = (await pool().query("SELECT count(*)::int AS n FROM rooms WHERE host_id = $1 AND status = 'open'", [hostId])).rows[0].n;
  if (open >= MAX_OPEN_ROOMS) throw new Error(`You can have up to ${MAX_OPEN_ROOMS} open rooms. End one first.`);
  const r = await pool().query('INSERT INTO rooms (host_id, name) VALUES ($1, $2) RETURNING id, name', [hostId, n]);
  return { id: r.rows[0].id, name: r.rows[0].name };
}

async function hostRoom(hostId, roomId) {
  const room = await getRoom(roomId);
  if (!room || room.status !== 'open') throw new Error('That room is closed.');
  if (room.host_id !== hostId) throw new Error('Only the host can do that.');
  return room;
}

// Invite mutual friends. Returns [{ id, username }] of players newly invited.
async function invite(hostId, roomId, usernames) {
  const room = await hostRoom(hostId, roomId);
  const list = [...new Set((Array.isArray(usernames) ? usernames : [usernames]).map(cleanUser).filter(Boolean).map((u) => u.toLowerCase()))];
  if (!list.length) throw new Error('Pick a friend to invite.');
  if (list.length > 20) throw new Error('Invite up to 20 friends at a time.');
  const have = (await pool().query('SELECT count(*)::int AS n FROM room_invites WHERE room_id = $1', [room.id])).rows[0].n;
  const added = [];
  for (const name of list) {
    const u = (await pool().query('SELECT id, username FROM users WHERE lower(username) = $1 AND NOT is_banned', [name])).rows[0];
    if (!u) throw new Error(`No player named $${name}.`);
    if (u.id === hostId) throw new Error("You're already in your own room.");
    if (!(await posts.areFriends(hostId, u.id))) throw new Error(`You can only invite friends. $${u.username} isn't on your friends list.`);
    if (await blockedBetween(hostId, u.id)) throw new Error(`You can't invite $${u.username}.`);
    if (have + added.length >= MAX_INVITES) throw new Error(`A room can have up to ${MAX_INVITES} invites.`);
    const r = await pool().query('INSERT INTO room_invites (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING user_id', [room.id, u.id]);
    if (r.rows.length) added.push({ id: u.id, username: u.username });
  }
  return { room: { id: room.id, name: room.name }, added };
}

async function uninvite(roomId, userId) {
  await pool().query('DELETE FROM room_invites WHERE room_id = $1 AND user_id = $2', [parseInt(roomId, 10) || 0, userId]);
}

// May this player be in the room? Host always; others need an invite, to still be mutual friends with
// the host, and no block either way with the host. Throws a readable reason otherwise.
async function canJoin(userId, roomId) {
  const room = await getRoom(roomId);
  if (!room || room.status !== 'open' || room.host_banned) throw new Error('This room is closed.');
  const me = (await pool().query('SELECT is_banned FROM users WHERE id = $1', [userId])).rows[0];
  if (!me || me.is_banned) throw new Error('This account is suspended.');
  if (room.host_id === userId) return room;
  const inv = (await pool().query('SELECT 1 FROM room_invites WHERE room_id = $1 AND user_id = $2', [room.id, userId])).rows.length > 0;
  if (!inv) throw new Error("You're not invited to this room.");
  if (!(await posts.areFriends(room.host_id, userId))) throw new Error('Only the host\'s friends can join this room.');
  if (await blockedBetween(room.host_id, userId)) throw new Error("You're not invited to this room.");
  return room;
}

async function listInvited(roomId) {
  const r = await pool().query(
    `SELECT ${USER_COLS} FROM room_invites i JOIN users u ON u.id = i.user_id WHERE i.room_id = $1 AND NOT u.is_banned ORDER BY i.created_at`, [roomId]);
  return r.rows.map(shapeUser);
}

// Rooms page: my open rooms (with who I invited) and open rooms I'm invited to by friends.
async function listForUser(userId) {
  const mine = (await pool().query(
    `SELECT r.id, r.name, r.status, r.created_at, ${USER_COLS} FROM rooms r JOIN users u ON u.id = r.host_id
     WHERE r.host_id = $1 AND r.status = 'open' ORDER BY r.created_at DESC`, [userId])).rows;
  const out = [];
  for (const r of mine) out.push({ ...shapeRoom(r), isHost: true, invited: await listInvited(r.id) });
  const inv = (await pool().query(
    `SELECT r.id, r.name, r.status, r.created_at, r.host_id, ${USER_COLS}, i.created_at AS invited_at FROM room_invites i
     JOIN rooms r ON r.id = i.room_id JOIN users u ON u.id = r.host_id
     WHERE i.user_id = $1 AND r.status = 'open' AND NOT u.is_banned ORDER BY i.created_at DESC`, [userId])).rows;
  const invites = [];
  for (const r of inv) {
    if (!(await posts.areFriends(r.host_id, userId)) || await blockedBetween(r.host_id, userId)) continue;
    invites.push({ ...shapeRoom(r), isHost: false, invitedAt: r.invited_at });
  }
  return { mine: out, invites };
}

async function endRoom(roomId) {
  await pool().query("UPDATE rooms SET status = 'ended', ended_at = now(), empty_since = NULL WHERE id = $1 AND status = 'open'", [parseInt(roomId, 10) || 0]);
}
async function markOccupied(roomId) { await pool().query('UPDATE rooms SET empty_since = NULL WHERE id = $1', [roomId]); }
async function markEmpty(roomId) { await pool().query("UPDATE rooms SET empty_since = now() WHERE id = $1 AND status = 'open'", [roomId]); }
// Close open rooms that have been empty for 10 minutes. Returns the ids closed.
async function sweep(now = Date.now()) {
  const r = await pool().query(
    "UPDATE rooms SET status = 'ended', ended_at = now() WHERE status = 'open' AND empty_since IS NOT NULL AND empty_since < $1 RETURNING id",
    [new Date(now - EMPTY_CLOSE_MS)]);
  return r.rows.map((x) => x.id);
}

module.exports = { MAX_IN_ROOM, NAME_MAX, MAX_OPEN_ROOMS, MAX_INVITES, EMPTY_CLOSE_MS, cleanRoomName, getRoom, createRoom, hostRoom, invite, uninvite,
  canJoin, listInvited, listForUser, endRoom, markOccupied, markEmpty, sweep, block, blockedBetween, shapeUser, userCard };
