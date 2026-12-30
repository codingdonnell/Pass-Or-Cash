// Group video rooms, up to 6 people at once. Two kinds:
//   friends: friends-only and invite-only (the original rooms).
//   public:  anyone eligible for the room's region can join without an invite (Local / Out of state / Overseas),
//            matched on coarse IP-based location (geo.js). Extra safety rules apply because these are strangers.
// Rooms and invites live in Postgres (tables created in db.init). Who is in a room right now is kept
// in memory by server.js; this module only answers "may this player join?" and stores the lists.
const db = require('./db');
const posts = require('./posts');
const geo = require('./geo');

const MAX_IN_ROOM = 6; // people in the call at once (full-mesh WebRTC: 5 connections each)
const NAME_MAX = 40;
const MAX_OPEN_ROOMS = 5; // open rooms per host
const MAX_INVITES = 50; // invites per room
const EMPTY_CLOSE_MS = 10 * 60 * 1000; // an open room nobody is in closes after 10 minutes
const PUBLIC_EMPTY_CLOSE_MS = 5 * 60 * 1000; // public rooms close after 5 minutes empty
const REGIONS = ['local', 'out_of_state', 'overseas'];
const REGION_NAMES = { local: 'Local', out_of_state: 'Out of state', overseas: 'Overseas' };
const PUBLIC_CREATE_PER_HOUR = 3;
const PUBLIC_JOINS_PER_HOUR = 30;
const REMOVALS_FOR_BAN = 3; // removed from this many public rooms in 24 hours ...
const PUBLIC_BAN_MS = 24 * 60 * 60 * 1000; // ... means no public rooms for 24 hours
const REPORTS_TO_REMOVE = 2; // different participants reporting the same person in one public room

// Basic profanity / slur filter for public room names. Words are matched after folding case, accents and
// common look-alike characters (0→o, 1→i, 3→e, 4→a, 5→s, @→a, $→s); the worst slurs also match inside words.
const BAD_WORDS = ['fuck', 'fucker', 'fucking', 'motherfucker', 'shit', 'bitch', 'bitches', 'cunt', 'cock', 'dick', 'pussy', 'whore', 'slut',
  'porn', 'nude', 'nudes', 'naked', 'sex', 'cum', 'rape', 'rapist', 'pedo', 'pedophile', 'incest', 'asshole', 'bastard', 'twat', 'wank',
  'nazi', 'hitler', 'kkk', 'loli', 'jailbait', 'onlyfans'];
const BAD_ANYWHERE = ['nigger', 'nigga', 'faggot', 'fagot', 'kike', 'spic', 'chink', 'wetback', 'tranny', 'retard', 'coon', 'gook', 'beaner', 'raghead', 'sandnigger'];
const BAD_WORD_SET = new Set([...BAD_WORDS, ...BAD_ANYWHERE, 'fag', 'fags']);
const fold = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[0134578@$!|+]/g, (c) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i', '+': 't' }[c]));
function hasBadWords(name) {
  const f = fold(name);
  const words = f.split(/[^a-z]+/).filter(Boolean);
  if (words.some((w) => BAD_WORD_SET.has(w) || BAD_WORD_SET.has(w.replace(/(.)\1+/g, '$1')))) return true;
  const squashed = f.replace(/[^a-z]/g, '');
  const squashed1 = squashed.replace(/(.)\1+/g, '$1');
  return BAD_ANYWHERE.some((w) => (w.length >= 5 ? squashed.includes(w) || squashed1.includes(w.replace(/(.)\1+/g, '$1')) : false));
}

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
    `SELECT r.id, r.host_id, r.name, r.status, r.created_at, r.kind, r.region, r.locked, r.host_country, r.host_region, r.host_lat, r.host_lon,
            ${USER_COLS}, u.is_banned AS host_banned
     FROM rooms r JOIN users u ON u.id = r.host_id WHERE r.id = $1`, [id]);
  return r.rows[0] || null;
}
const ROOM_COLS = 'r.id, r.name, r.status, r.created_at, r.host_id, r.kind, r.region, r.locked, r.host_country, r.host_region, r.host_lat, r.host_lon';
const hostGeoOf = (r) => (r.host_country ? { country: r.host_country, region: r.host_region || null,
  lat: r.host_lat == null ? null : +r.host_lat, lon: r.host_lon == null ? null : +r.host_lon } : null);
const isPublic = (r) => r && r.kind === 'public';
// Only a label of the host's coarse area ever leaves the server, never coordinates.
const roomLabel = (r) => (isPublic(r) ? geo.roomLabel(r.region, hostGeoOf(r)) : '');
const shapeRoom = (r) => ({ id: r.id, name: r.name, status: r.status, created: r.created_at, host: shapeUser(r),
  kind: r.kind || 'friends', ...(isPublic(r) ? { region: r.region, regionName: REGION_NAMES[r.region], label: roomLabel(r), locked: !!r.locked } : {}) });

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

// opts: { kind: 'friends' | 'public', region: 'local' | 'out_of_state' | 'overseas' }
async function createRoom(hostId, name, opts = {}) {
  const n = cleanRoomName(name);
  const kind = opts.kind === 'public' ? 'public' : 'friends';
  let region = null, hg = null;
  if (kind === 'public') {
    region = String(opts.region || '');
    if (!REGIONS.includes(region)) throw new Error('Pick who can join: Local, Out of state or Overseas.');
    if (hasBadWords(n)) throw new Error('Pick a different room name. Public room names can\'t have swearing, sexual words or slurs.');
    await assertNotPublicBanned(hostId);
    hg = await geo.getUserGeo(hostId);
    const why = geo.canHost(region, hg);
    if (why) throw new Error(why);
    const made = (await pool().query("SELECT count(*)::int AS n FROM rooms WHERE host_id = $1 AND kind = 'public' AND created_at > $2",
      [hostId, new Date(Date.now() - 60 * 60 * 1000)])).rows[0].n;
    if (made >= PUBLIC_CREATE_PER_HOUR) throw Object.assign(new Error(`You can start up to ${PUBLIC_CREATE_PER_HOUR} public rooms an hour. Try again later.`), { status: 429 });
  }
  const open = (await pool().query("SELECT count(*)::int AS n FROM rooms WHERE host_id = $1 AND status = 'open'", [hostId])).rows[0].n;
  if (open >= MAX_OPEN_ROOMS) throw new Error(`You can have up to ${MAX_OPEN_ROOMS} open rooms. End one first.`);
  const r = await pool().query(
    `INSERT INTO rooms (host_id, name, kind, region, host_country, host_region, host_lat, host_lon) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, name, kind, region, host_country, host_region, host_lat, host_lon`,
    [hostId, n, kind, region, hg?.country ?? null, hg?.region ?? null, hg?.lat ?? null, hg?.lon ?? null]);
  const row = r.rows[0];
  return { id: row.id, name: row.name, kind: row.kind, ...(kind === 'public' ? { region, label: roomLabel(row) } : {}) };
}

// ---------- public-room safety ----------
async function publicBanUntil(userId) {
  const r = await pool().query('SELECT max(until) AS until FROM public_room_bans WHERE user_id = $1 AND until > $2', [userId, new Date()]);
  return r.rows[0]?.until || null;
}
async function assertNotPublicBanned(userId) {
  const until = await publicBanUntil(userId);
  if (until) throw new Error(`You were removed from too many public rooms, so you can't use public rooms until ${new Date(until).toUTCString().replace(/:\d\d GMT$/, ' UTC')}.`);
}
async function isRoomBanned(roomId, userId) {
  return (await pool().query('SELECT 1 FROM room_bans WHERE room_id = $1 AND user_id = $2', [roomId, userId])).rows.length > 0;
}
// Remove someone from a public room for good (host removal or 2 reports). Counts toward the 24-hour public ban:
// removed from 3+ different public rooms in 24 hours = no public rooms for 24 hours. Returns { banned, until }.
async function banFromPublicRoom(roomId, userId, reason = 'host') {
  const ins = await pool().query('INSERT INTO room_bans (room_id, user_id, reason) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING room_id', [roomId, userId, reason]);
  if (!ins.rows.length) return { banned: false, until: null, newBan: false, accountBanned: false };
  const n = (await pool().query('SELECT count(*)::int AS n FROM room_bans b JOIN rooms r ON r.id = b.room_id WHERE b.user_id = $1 AND r.kind = \'public\' AND b.created_at > $2',
    [userId, new Date(Date.now() - 24 * 60 * 60 * 1000)])).rows[0].n;
  if (n >= REMOVALS_FOR_BAN && !(await publicBanUntil(userId))) {
    const until = new Date(Date.now() + PUBLIC_BAN_MS);
    await pool().query('INSERT INTO public_room_bans (user_id, until) VALUES ($1, $2)', [userId, until]);
    // 3 of these 24-hour blocks within 30 days = account ban (reinstatable; see bans.js).
    const accountBanned = await require('./bans').checkPublicRoomAutoBan(userId);
    return { banned: true, until, newBan: true, accountBanned };
  }
  return { banned: false, until: null, newBan: false, accountBanned: false };
}
// A report inside a public room. Returns { count, autoRemove } where autoRemove means 2+ different participants
// have now reported this person in this room.
async function recordRoomReport(roomId, reporterId, reportedId, reason) {
  await pool().query('INSERT INTO room_reports (room_id, reporter_id, reported_id, reason) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
    [roomId, reporterId, reportedId, String(reason || '').slice(0, 200)]);
  const n = (await pool().query('SELECT count(DISTINCT reporter_id)::int AS n FROM room_reports WHERE room_id = $1 AND reported_id = $2', [roomId, reportedId])).rows[0].n;
  return { count: n, autoRemove: n >= REPORTS_TO_REMOVE };
}
async function setLocked(hostId, roomId, locked) {
  const room = await hostRoom(hostId, roomId);
  if (!isPublic(room)) throw new Error('Only public rooms can be locked. Friends-only rooms are invite-only already.');
  await pool().query('UPDATE rooms SET locked = $2 WHERE id = $1', [room.id, !!locked]);
  return { id: room.id, locked: !!locked };
}

// Public rooms of one region that this player could join right now, newest first.
// liveCount(roomId) gives how many people are in each room (kept in memory by server.js).
async function listPublic(userId, region, liveCount = () => 0) {
  if (!REGIONS.includes(region)) throw new Error('Pick Local, Out of state or Overseas.');
  const me = await geo.getUserGeo(userId);
  const banned = !!(await publicBanUntil(userId));
  const r = await pool().query(
    `SELECT ${ROOM_COLS}, ${USER_COLS} FROM rooms r JOIN users u ON u.id = r.host_id
     WHERE r.kind = 'public' AND r.status = 'open' AND r.region = $1 AND NOT u.is_banned ORDER BY r.created_at DESC LIMIT 200`, [region]);
  const out = [];
  for (const x of r.rows) {
    const mine = x.host_id === userId;
    if (!mine) {
      if (banned || x.locked) continue;
      if (!geo.eligible(region, hostGeoOf(x), me)) continue;
      if (await isRoomBanned(x.id, userId) || await blockedBetween(x.host_id, userId)) continue;
    }
    const live = liveCount(x.id);
    out.push({ ...shapeRoom(x), isHost: mine, count: live, full: live >= MAX_IN_ROOM });
    if (out.length >= 50) break;
  }
  return out;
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
  if (isPublic(room)) throw new Error('Public rooms don\'t use invites. Anyone who can see the room can join.');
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
// Public rooms: no invite needed, but the player must fit the room's region, not be removed from this room,
// not be blocked with the host, not be on a 24-hour public-room ban, and the room must not be locked
// (opts.inRoom: they are already in the call, e.g. reconnecting, so a lock doesn't shut them out).
async function canJoin(userId, roomId, opts = {}) {
  const room = await getRoom(roomId);
  if (!room || room.status !== 'open' || room.host_banned) throw new Error('This room is closed.');
  const me = (await pool().query('SELECT is_banned FROM users WHERE id = $1', [userId])).rows[0];
  if (!me || me.is_banned) throw new Error('This account is suspended.');
  if (room.host_id === userId) return room;
  if (isPublic(room)) {
    if (await isRoomBanned(room.id, userId)) throw new Error("You were removed from this room and can't rejoin it.");
    if (await blockedBetween(room.host_id, userId)) throw new Error("You can't join this room.");
    await assertNotPublicBanned(userId);
    if (room.locked && !opts.inRoom) throw new Error('The host locked this room. No new people can join right now.');
    const mine = await geo.getUserGeo(userId);
    if (!geo.eligible(room.region, hostGeoOf(room), mine)) {
      if (room.region === 'local') throw new Error(mine ? 'This Local room is for players near the host.' : "We couldn't work out your area, so you can't join Local rooms. Out of state and Overseas rooms are open to you.");
      if (room.region === 'out_of_state') throw new Error('This room is for US players in other states than the host.');
      throw new Error('This room is for players in other countries than the host.');
    }
    return room;
  }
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
    `SELECT ${ROOM_COLS}, ${USER_COLS} FROM rooms r JOIN users u ON u.id = r.host_id
     WHERE r.host_id = $1 AND r.status = 'open' ORDER BY r.created_at DESC`, [userId])).rows;
  const out = [];
  for (const r of mine) out.push({ ...shapeRoom(r), isHost: true, invited: isPublic(r) ? [] : await listInvited(r.id) });
  const inv = (await pool().query(
    `SELECT r.id, r.name, r.status, r.created_at, r.host_id, ${USER_COLS}, i.created_at AS invited_at FROM room_invites i
     JOIN rooms r ON r.id = i.room_id JOIN users u ON u.id = r.host_id
     WHERE i.user_id = $1 AND r.status = 'open' AND r.kind <> 'public' AND NOT u.is_banned ORDER BY i.created_at DESC`, [userId])).rows;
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
// Close open rooms that have been empty for 10 minutes (public rooms: 5 minutes). Returns the ids closed.
async function sweep(now = Date.now()) {
  const r = await pool().query(
    `UPDATE rooms SET status = 'ended', ended_at = now() WHERE status = 'open' AND empty_since IS NOT NULL
       AND ((kind = 'public' AND empty_since < $2) OR (kind <> 'public' AND empty_since < $1)) RETURNING id`,
    [new Date(now - EMPTY_CLOSE_MS), new Date(now - PUBLIC_EMPTY_CLOSE_MS)]);
  return r.rows.map((x) => x.id);
}

module.exports = { MAX_IN_ROOM, NAME_MAX, MAX_OPEN_ROOMS, MAX_INVITES, EMPTY_CLOSE_MS, PUBLIC_EMPTY_CLOSE_MS, REGIONS, REGION_NAMES,
  PUBLIC_CREATE_PER_HOUR, PUBLIC_JOINS_PER_HOUR, REMOVALS_FOR_BAN, REPORTS_TO_REMOVE, hasBadWords, isPublic, listPublic, setLocked,
  banFromPublicRoom, recordRoomReport, publicBanUntil, isRoomBanned, cleanRoomName, getRoom, createRoom, hostRoom, invite, uninvite,
  canJoin, listInvited, listForUser, endRoom, markOccupied, markEmpty, sweep, block, blockedBetween, shapeUser, userCard };
