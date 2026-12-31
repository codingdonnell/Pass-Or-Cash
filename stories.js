// Wave 2 stories: photos and short videos that disappear after 24 hours.
//   - Photo (JPEG/PNG/WebP/GIF, 5 MB, metadata stripped) or video (WebM/MP4/MOV, up to 15 s and 8 MB).
//   - Overlay stickers (text, emoji, one poll) are stored as JSON and drawn by the viewer on top of the media.
//   - Audience: everyone who may see your account, or Close friends only (a list you keep; they aren't told).
//   - Who sees them: you; followers (approved) and mutual friends in the story ring; anyone who may see your account
//     (blocks and private accounts respected) from your profile. Logged-in players only.
//   - Up to 20 active stories per player; story bytes count toward the shared media cap (MEDIA_STORAGE_MB, posts.js).
//   - Expiry: a job deletes stories (and their media, views and poll) 24 hours after posting.
const db = require('./db');
const media = require('./media');
const access = require('./access');
const posts = require('./posts');
const polls = require('./polls');
const pool = () => db.pool;
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const clock = { now: () => Date.now() };

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ACTIVE = 20;
const VIDEO_MAX_MS = 15000, VIDEO_MS_SLACK = 500;
const VIDEO_MAX_BYTES = 8 * 1024 * 1024;
const PHOTO_SHOW_MS = 5000;
const REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👏'];
const OVERLAY_MAX = 10, TEXT_MAX = 80;
const CLOSE_FRIENDS_MAX = 500;
const COLORS = ['#ffffff', '#ff6fb5', '#57d8ff', '#ffcf64', '#72e6a5', '#a78bfa', '#241438'];

async function tx(fn) {
  const client = await pool().connect();
  try { await client.query('BEGIN'); const r = await fn(client); await client.query('COMMIT'); return r; }
  catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}
const num01 = (v, d = 0.5) => { const n = Number(v); return Number.isFinite(n) ? Math.min(0.95, Math.max(0.05, n)) : d; };
const USER_COLS = 'u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo';
const shapeUser = (x) => ({ username: x.username, avatar: x.avatar, avatarUrl: db.avatarUrl(x.username, x.has_photo, x.avatar_ver) });

// Clean the overlay stickers. Returns { items, poll } (poll = the one poll sticker's question/options, stored separately).
function cleanOverlay(raw) {
  let list = raw;
  if (typeof raw === 'string') { try { list = JSON.parse(raw || '[]'); } catch { throw httpErr(400, 'Stickers could not be read.'); } }
  if (!Array.isArray(list)) list = [];
  if (list.length > OVERLAY_MAX) throw httpErr(400, `Up to ${OVERLAY_MAX} stickers per story.`);
  const items = []; let poll = null;
  for (const it of list) {
    if (!it || typeof it !== 'object') continue;
    const x = num01(it.x), y = num01(it.y);
    const size = Math.min(3, Math.max(0.5, Number(it.size) || 1));
    if (it.t === 'text') {
      const text = String(it.text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
      if (!text) continue;
      if ([...text].length > TEXT_MAX) throw httpErr(400, `Text stickers can be up to ${TEXT_MAX} characters.`);
      items.push({ t: 'text', text, x, y, size, color: COLORS.includes(it.color) ? it.color : '#ffffff', bg: !!it.bg });
    } else if (it.t === 'emoji') {
      const e = [...String(it.e ?? '')].slice(0, 4).join('');
      if (!e || /[A-Za-z0-9<>&"']/.test(e)) continue;
      items.push({ t: 'emoji', e, x, y, size });
    } else if (it.t === 'poll') {
      if (poll) throw httpErr(400, 'One poll per story.');
      poll = { question: polls.cleanQuestion(it.question), options: polls.cleanOptions(it.options) };
      items.push({ t: 'poll', x, y });
    }
  }
  return { items, poll };
}

function storyDuration(buf, clientMs) {
  const fromFile = media.videoDurationMs(buf);
  const c = Number(clientMs);
  const fromClient = Number.isFinite(c) && c > 0 ? Math.round(c) : null;
  const ms = fromFile != null ? fromFile : fromClient;
  if ((ms != null && ms > VIDEO_MAX_MS + VIDEO_MS_SLACK) || (fromClient != null && fromClient > VIDEO_MAX_MS + VIDEO_MS_SLACK)) throw httpErr(400, 'Story videos can be up to 15 seconds. Trim it first.');
  return ms;
}

async function create(userId, buf, { overlay, audience, durationMs, moderation } = {}) {
  if (!buf || !Buffer.isBuffer(buf) || !buf.length) throw httpErr(400, 'Take a photo or record a video for your story.');
  const t = media.sniff(buf);
  if (!t || (t.kind !== 'photo' && t.kind !== 'video')) throw httpErr(400, 'Stories can be a JPEG, PNG, WebP or GIF photo, or a WebM, MP4 or MOV video.');
  if (t.kind === 'photo' && buf.length > media.PHOTO_MAX_BYTES) throw httpErr(400, 'Story photos must be under 5 MB.');
  if (t.kind === 'video' && buf.length > VIDEO_MAX_BYTES) throw httpErr(400, 'Story videos must be under 8 MB (about 15 seconds).');
  const duration = t.kind === 'video' ? storyDuration(buf, durationMs) : PHOTO_SHOW_MS;
  const data = t.kind === 'photo' ? media.stripMetadata(buf, t.mime) : buf;
  const aud = audience === 'close' ? 'close' : audience === 'subs' ? 'subs' : 'all';
  if (aud === 'subs') await posts.assertSubsOffer(userId); // wave 3: subscribers-only stories
  const mod = moderation && moderation.status === 'pending' ? moderation : null; // wave 3: hidden until an admin approves it
  const ov = cleanOverlay(overlay);
  return tx(async (client) => {
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const now = new Date(clock.now());
    const n = (await client.query('SELECT count(*)::int AS n FROM stories WHERE user_id = $1 AND expires_at > $2', [userId, now])).rows[0].n;
    if (n >= MAX_ACTIVE) throw httpErr(429, `You can have up to ${MAX_ACTIVE} stories at a time. Wait for one to expire or delete one.`);
    const cap = posts.mediaStorageCap();
    if (cap && (await posts.mediaUsed(client)) + data.length > cap) throw httpErr(507, 'Media storage is full during the beta. Try again later.');
    const expires = new Date(now.getTime() + TTL_MS);
    const r = await client.query(
      `INSERT INTO stories (user_id, kind, mime, size, data, duration_ms, overlay, audience, created_at, expires_at, mod_status, mod_reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [userId, t.kind, t.mime, data.length, data, duration, JSON.stringify(ov.items), aud, now, expires, mod ? 'pending' : 'ok', mod ? mod.reason : null]);
    const id = r.rows[0].id;
    let pollId = null;
    if (ov.poll) pollId = await polls.createForStory(client, userId, id, ov.poll, expires);
    return { id, kind: t.kind, audience: aud, durationMs: duration, expiresAt: expires, ...(pollId ? { pollId } : {}), ...(mod ? { underReview: true } : {}) };
  });
}

// ---------- Close friends ----------
async function closeFriendIds(ownerId) {
  return (await pool().query('SELECT friend_id FROM close_friends WHERE owner_id = $1', [ownerId])).rows.map((x) => x.friend_id);
}
async function isCloseFriend(ownerId, viewerId) {
  if (!viewerId) return false;
  return (await pool().query('SELECT 1 FROM close_friends WHERE owner_id = $1 AND friend_id = $2', [ownerId, viewerId])).rows.length > 0;
}
// Your list, plus the people you can add (mutual friends and followers), each marked.
async function closeFriends(ownerId) {
  const r = await pool().query(`SELECT DISTINCT u.id, ${USER_COLS} FROM users u WHERE NOT u.is_banned AND u.id <> $1 AND (
      u.id IN (SELECT friend_id FROM close_friends WHERE owner_id = $1)
      OR u.id IN (SELECT a.friend_id FROM friends a JOIN friends b ON b.owner_id = a.friend_id AND b.friend_id = a.owner_id WHERE a.owner_id = $1)
      OR u.id IN (SELECT follower_id FROM follows WHERE followee_id = $1 AND status = 'active'))
    ORDER BY u.username`, [ownerId]);
  const on = new Set(await closeFriendIds(ownerId));
  const blocked = new Set(await access.blockedIds(ownerId));
  return { max: CLOSE_FRIENDS_MAX, people: r.rows.filter((x) => !blocked.has(x.id)).map((x) => ({ ...shapeUser(x), close: on.has(x.id) })) };
}
async function setCloseFriends(ownerId, usernames) {
  const names = [...new Set((Array.isArray(usernames) ? usernames : []).map((u) => String(u || '').replace(/^\$/, '').trim().toLowerCase()).filter(Boolean))];
  if (names.length > CLOSE_FRIENDS_MAX) throw httpErr(400, `Close friends can have up to ${CLOSE_FRIENDS_MAX} people.`);
  const ids = [];
  if (names.length) {
    const r = await pool().query(`SELECT id FROM users WHERE NOT is_banned AND id <> $1 AND lower(username) IN (${names.map((_, i) => '$' + (i + 2)).join(',')})`, [ownerId, ...names]);
    ids.push(...r.rows.map((x) => x.id));
  }
  await tx(async (client) => {
    await client.query('DELETE FROM close_friends WHERE owner_id = $1', [ownerId]);
    for (const id of ids) await client.query('INSERT INTO close_friends (owner_id, friend_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [ownerId, id]);
  });
  return closeFriends(ownerId);
}

// ---------- Who may see ----------
async function canSeeOwner(ownerId, viewerId, { admin = false } = {}) {
  if (!viewerId) return false;
  if (viewerId === ownerId) return true;
  const u = (await pool().query('SELECT is_banned, private_account FROM users WHERE id = $1', [ownerId])).rows[0];
  if (!u || u.is_banned) return false;
  return access.canSeeAccount(ownerId, viewerId, { admin, ownerPrivate: u.private_account });
}
// Wave 3: stories under moderation review show only to their owner; 'subs' stories only to current fan subscribers.
const visibleSql = (alias = 's') => `${alias}.expires_at > $2 AND (${alias}.user_id = $1 OR (${alias}.mod_status = 'ok' AND (${alias}.audience = 'all'
  OR (${alias}.audience = 'close' AND ${alias}.user_id IN (SELECT owner_id FROM close_friends WHERE friend_id = $1))
  OR (${alias}.audience = 'subs' AND ${alias}.user_id IN (SELECT creator_id FROM fan_subs WHERE fan_id = $1)))))`; // fan subs off 2026-12-31: anyone who ever subscribed (already paid)
async function canSeeStory(storyId, viewerId) {
  if (!viewerId) return false;
  const s = (await pool().query('SELECT id, user_id, audience, expires_at, mod_status FROM stories WHERE id = $1', [parseInt(storyId, 10) || 0])).rows[0];
  if (!s || new Date(s.expires_at).getTime() <= clock.now()) return false;
  if (s.user_id === viewerId) return true;
  if (s.mod_status !== 'ok') return false;
  if (!(await canSeeOwner(s.user_id, viewerId))) return false;
  if (s.audience === 'subs') return require('./subs').everSubscribed(viewerId, s.user_id);
  return s.audience === 'all' || isCloseFriend(s.user_id, viewerId);
}

// ---------- Ring (tray) ----------
// You first (if you have stories), then followed creators and mutual friends with stories you may see: unseen first,
// newest first. Close-friends rings get a green marker.
async function tray(viewerId) {
  const now = new Date(clock.now());
  const r = await pool().query(`SELECT s.user_id, s.id, s.created_at, s.audience, ${USER_COLS}, u.private_account, v.user_id AS seen
      FROM stories s JOIN users u ON u.id = s.user_id LEFT JOIN story_views v ON v.story_id = s.id AND v.user_id = $1
      WHERE ${visibleSql()} AND NOT u.is_banned AND (s.user_id = $1
        OR s.user_id IN (SELECT followee_id FROM follows WHERE follower_id = $1 AND status = 'active')
        OR s.user_id IN (SELECT a.friend_id FROM friends a JOIN friends b ON b.owner_id = a.friend_id AND b.friend_id = a.owner_id WHERE a.owner_id = $1))
      ORDER BY s.id`, [viewerId, now]);
  const blocked = new Set(await access.blockedIds(viewerId));
  const by = new Map();
  for (const x of r.rows) {
    if (blocked.has(x.user_id)) continue;
    let g = by.get(x.user_id);
    if (!g) { g = { userId: x.user_id, user: shapeUser(x), count: 0, unseen: 0, latestAt: x.created_at, close: false, mine: x.user_id === viewerId }; by.set(x.user_id, g); }
    g.count++; if (!x.seen && x.user_id !== viewerId) g.unseen++;
    if (x.audience === 'close') g.close = true;
    if (new Date(x.created_at) > new Date(g.latestAt)) g.latestAt = x.created_at;
  }
  const list = [...by.values()];
  const mine = list.find((g) => g.mine);
  const others = list.filter((g) => !g.mine).sort((a, b) => (b.unseen > 0) - (a.unseen > 0) || new Date(b.latestAt) - new Date(a.latestAt));
  const self = (await pool().query(`SELECT ${USER_COLS} FROM users u WHERE u.id = $1`, [viewerId])).rows[0];
  return { me: mine ? strip(mine) : null, self: self ? shapeUser(self) : null, rings: others.map(strip), max: MAX_ACTIVE };
}
const strip = (g) => ({ user: g.user, count: g.count, unseen: g.unseen, hasUnseen: g.unseen > 0, latestAt: g.latestAt, close: g.close, mine: g.mine });

// One player's active stories (oldest first), for the viewer.
async function forUser(username, viewerId, { admin = false } = {}) {
  if (!viewerId) throw httpErr(401, 'Log in to watch stories.');
  const u = (await pool().query(`SELECT u.id, ${USER_COLS}, u.is_banned FROM users u WHERE lower(u.username) = lower($1)`, [String(username || '').replace(/^\$/, '')])).rows[0];
  if (!u || u.is_banned) throw httpErr(404, 'No player with that username.');
  if (!(await canSeeOwner(u.id, viewerId, { admin }))) return { user: shapeUser(u), stories: [], hidden: true };
  const now = new Date(clock.now());
  const r = await pool().query(`SELECT s.id, s.user_id, s.kind, s.mime, s.duration_ms, s.overlay, s.audience, s.view_count, s.created_at, s.expires_at, s.mod_status,
      v.user_id AS seen, v.reaction FROM stories s LEFT JOIN story_views v ON v.story_id = s.id AND v.user_id = $1
      WHERE s.user_id = $3 AND ${visibleSql()} ORDER BY s.id`, [viewerId, now, u.id]);
  const mine = viewerId === u.id;
  const pollsBy = await polls.forStories(r.rows.map((s) => s.id), viewerId);
  const posts = require('./posts');
  const canReply = !mine && await posts.areFriends(viewerId, u.id) && !(await access.isBlocked(viewerId, u.id));
  return { user: shapeUser(u), mine, canReply, reactions: REACTIONS, stories: r.rows.map((s) => {
    let overlay = []; try { overlay = JSON.parse(s.overlay || '[]'); } catch {}
    return { id: s.id, kind: s.kind, media: `/api/stories/${s.id}/media`, durationMs: s.duration_ms || PHOTO_SHOW_MS, overlay, createdAt: s.created_at, expiresAt: s.expires_at,
      seen: mine || !!s.seen, myReaction: s.reaction || null, ...(mine ? { audience: s.audience, views: s.view_count, ...(s.mod_status === 'pending' ? { underReview: true } : {}) } : s.audience === 'close' || s.audience === 'subs' ? { audience: s.audience } : {}),
      ...(pollsBy[s.id] ? { poll: pollsBy[s.id] } : {}) };
  }) };
}

async function getMedia(storyId, viewerId) {
  if (!(await canSeeStory(storyId, viewerId))) return { status: viewerId ? 404 : 401 };
  const d = (await pool().query('SELECT data, mime FROM stories WHERE id = $1', [parseInt(storyId, 10) || 0])).rows[0];
  if (!d) return { status: 404 };
  return { status: 200, data: d.data, mime: d.mime };
}

// A view, once per viewer per story (the owner's own views don't count).
async function view(storyId, viewerId) {
  const id = parseInt(storyId, 10) || 0;
  if (!(await canSeeStory(id, viewerId))) throw httpErr(404, 'This story is gone.');
  const s = (await pool().query('SELECT user_id FROM stories WHERE id = $1', [id])).rows[0];
  if (s.user_id === viewerId) return { counted: false };
  const ins = await pool().query('INSERT INTO story_views (story_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING story_id', [id, viewerId]);
  if (ins.rows.length) await pool().query('UPDATE stories SET view_count = view_count + 1 WHERE id = $1', [id]);
  return { counted: ins.rows.length > 0 };
}
async function react(storyId, viewerId, emoji) {
  const id = parseInt(storyId, 10) || 0;
  if (!REACTIONS.includes(emoji)) throw httpErr(400, 'Pick one of the reactions.');
  if (!(await canSeeStory(id, viewerId))) throw httpErr(404, 'This story is gone.');
  const s = (await pool().query('SELECT user_id FROM stories WHERE id = $1', [id])).rows[0];
  if (s.user_id === viewerId) throw httpErr(400, "You can't react to your own story.");
  await view(id, viewerId);
  await pool().query('UPDATE story_views SET reaction = $3 WHERE story_id = $1 AND user_id = $2', [id, viewerId, emoji]);
  return { ownerId: s.user_id, reaction: emoji };
}
// Owner only: who watched, newest first, with their reaction.
async function viewers(storyId, ownerId) {
  const id = parseInt(storyId, 10) || 0;
  const s = (await pool().query('SELECT user_id, view_count FROM stories WHERE id = $1', [id])).rows[0];
  if (!s || s.user_id !== ownerId) throw httpErr(404, 'Story not found.');
  const r = await pool().query(`SELECT v.created_at, v.reaction, ${USER_COLS}, u.id AS uid, u.is_banned FROM story_views v JOIN users u ON u.id = v.user_id
    WHERE v.story_id = $1 ORDER BY v.created_at DESC LIMIT 500`, [id]);
  const blocked = new Set(await access.blockedIds(ownerId));
  const list = r.rows.filter((x) => !x.is_banned && !blocked.has(x.uid));
  return { count: list.length, viewers: list.map((x) => ({ ...shapeUser(x), at: x.created_at, reaction: x.reaction || null })) };
}
async function remove(storyId, ownerId, { admin = false } = {}) {
  const r = await pool().query(`DELETE FROM stories WHERE id = $1 ${admin ? '' : 'AND user_id = $2'} RETURNING id`, admin ? [parseInt(storyId, 10) || 0] : [parseInt(storyId, 10) || 0, ownerId]);
  if (!r.rows.length) throw httpErr(404, 'Story not found.');
  return { deleted: true };
}
async function ownerOf(storyId) {
  return (await pool().query('SELECT s.user_id, u.username FROM stories s JOIN users u ON u.id = s.user_id WHERE s.id = $1', [parseInt(storyId, 10) || 0])).rows[0] || null;
}
// Expiry job: end story polls first (so the owner hears the result), then delete expired stories and their media.
async function sweep(notifications) {
  await polls.sweep(notifications).catch((e) => console.error('poll sweep failed:', e.message));
  const r = await pool().query('DELETE FROM stories WHERE expires_at <= $1 RETURNING id', [new Date(clock.now())]);
  return r.rows.map((x) => x.id);
}
// Has this player got active stories the viewer may see? (profile avatar ring)
async function ringFor(ownerId, viewerId) {
  if (!viewerId || !(await canSeeOwner(ownerId, viewerId))) return null;
  const r = await pool().query(`SELECT s.id, v.user_id AS seen FROM stories s LEFT JOIN story_views v ON v.story_id = s.id AND v.user_id = $1
    WHERE s.user_id = $3 AND ${visibleSql()}`, [viewerId, new Date(clock.now()), ownerId]);
  if (!r.rows.length) return null;
  return { count: r.rows.length, hasUnseen: ownerId !== viewerId && r.rows.some((x) => !x.seen) };
}

module.exports = { clock, TTL_MS, MAX_ACTIVE, VIDEO_MAX_MS, VIDEO_MAX_BYTES, PHOTO_SHOW_MS, REACTIONS, OVERLAY_MAX, TEXT_MAX, COLORS, CLOSE_FRIENDS_MAX,
  cleanOverlay, create, closeFriends, setCloseFriends, canSeeStory, canSeeOwner, tray, forUser, getMedia, view, react, viewers, remove, ownerOf, sweep, ringFor };
