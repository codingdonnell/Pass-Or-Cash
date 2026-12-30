// Find your friends: username search and "People you may know" suggestions.
// Banned players, yourself, and anyone you blocked or who blocked you (messages or rooms) never show up.
// Each result carries the friend state from the viewer's side: none | request_sent | request_received | friends.
const db = require('./db');

const pool = () => db.pool;
const SEARCH_MIN = 2, SEARCH_MAX_LEN = 20, SEARCH_LIMIT = 20, SUGGEST_LIMIT = 12;

// Usernames are letters, digits and _ only, so anything else can never match.
function cleanQuery(q) { return String(q ?? '').trim().replace(/^\$+/, '').trim().toLowerCase(); }

const COLS = 'u.id, u.username, u.avatar, u.avatar_ver, u.headline, (u.avatar_photo IS NOT NULL) AS has_photo';
// Everyone I blocked or who blocked me, in messages or rooms.
async function blockedIds(meId) {
  const ids = new Set();
  for (const t of ['dm_blocks', 'room_blocks']) {
    const r = await pool().query(`SELECT blocker_id, blocked_id FROM ${t} WHERE blocker_id = $1 OR blocked_id = $1`, [meId]);
    for (const x of r.rows) ids.add(x.blocker_id === meId ? x.blocked_id : x.blocker_id);
  }
  return [...ids];
}
// SQL filter: not me, not banned, not blocked either way. Params: $1 = me, then the blocked ids from $start.
function visible(blocked, start) {
  return `u.id <> $1 AND NOT u.is_banned${blocked.length ? ` AND u.id NOT IN (${inList(blocked, start)})` : ''}`;
}

const inList = (ids, from) => ids.map((_, i) => '$' + (from + i)).join(', ');

// Friend state for many people at once, from meId's side.
async function friendStates(meId, ids) {
  const out = new Map(ids.map((id) => [id, 'none']));
  if (!ids.length) return out;
  const ph = inList(ids, 2);
  const mine = new Set((await pool().query(`SELECT friend_id FROM friends WHERE owner_id = $1 AND friend_id IN (${ph})`, [meId, ...ids])).rows.map((r) => r.friend_id));
  const theirs = new Set((await pool().query(`SELECT owner_id FROM friends WHERE friend_id = $1 AND owner_id IN (${ph})`, [meId, ...ids])).rows.map((r) => r.owner_id));
  const reqs = (await pool().query(
    `SELECT from_id, to_id FROM friend_requests WHERE (from_id = $1 AND to_id IN (${ph})) OR (to_id = $1 AND from_id IN (${ph}))`, [meId, ...ids])).rows;
  for (const r of reqs) {
    if (r.from_id === meId) { if (out.get(r.to_id) === 'none') out.set(r.to_id, 'request_sent'); }
    else out.set(r.from_id, 'request_received'); // they asked me: accepting is the useful action
  }
  for (const id of ids) if (mine.has(id) && theirs.has(id)) out.set(id, 'friends');
  return out;
}

const shape = (u, state, extra = {}) => ({
  username: u.username, avatar: u.avatar, avatarUrl: db.avatarUrl(u.username, u.has_photo, u.avatar_ver), headline: u.headline || '', state, ...extra,
});

async function search(meId, rawQ) {
  const q = cleanQuery(rawQ);
  if (q.length < SEARCH_MIN) { const e = new Error(`Type at least ${SEARCH_MIN} characters.`); e.status = 400; throw e; }
  if (q.length > SEARCH_MAX_LEN || !/^[a-z0-9_]+$/.test(q)) return [];
  // '_' is a LIKE wildcard, so SQL may return a few extra rows; the exact check below drops them.
  const blocked = await blockedIds(meId);
  const prefix = (await pool().query(
    `SELECT ${COLS} FROM users u WHERE lower(u.username) LIKE $2 || '%' AND ${visible(blocked, 3)} ORDER BY length(u.username), lower(u.username) LIMIT 60`, [meId, q, ...blocked]))
    .rows.filter((u) => u.username.toLowerCase().startsWith(q));
  let rows = prefix.slice(0, SEARCH_LIMIT);
  if (rows.length < SEARCH_LIMIT) {
    const contains = (await pool().query(
      `SELECT ${COLS} FROM users u WHERE lower(u.username) LIKE '%' || $2 || '%' AND NOT (lower(u.username) LIKE $2 || '%') AND ${visible(blocked, 3)}
       ORDER BY length(u.username), lower(u.username) LIMIT 60`, [meId, q, ...blocked]))
      .rows.filter((u) => { const n = u.username.toLowerCase(); return n.includes(q) && !n.startsWith(q); });
    rows = rows.concat(contains).slice(0, SEARCH_LIMIT);
  }
  const states = await friendStates(meId, rows.map((u) => u.id));
  return rows.map((u) => shape(u, states.get(u.id)));
}

// People you may know: friends of your (mutual) friends ranked by how many friends you share, plus the
// player who referred you and the players you referred. Never existing friends, pending requests, blocked, banned or you.
async function suggestions(meId) {
  const myFriends = (await pool().query(
    `SELECT a.friend_id AS id FROM friends a JOIN friends b ON b.owner_id = a.friend_id AND b.friend_id = a.owner_id
     JOIN users u ON u.id = a.friend_id WHERE a.owner_id = $1 AND NOT u.is_banned`, [meId])).rows.map((r) => r.id);
  const friendSet = new Set(myFriends);
  const pending = new Set((await pool().query('SELECT from_id, to_id FROM friend_requests WHERE from_id = $1 OR to_id = $1', [meId]))
    .rows.map((r) => (r.from_id === meId ? r.to_id : r.from_id)));
  const skip = (id) => id === meId || friendSet.has(id) || pending.has(id);

  const mutual = new Map(); // candidate id -> number of my friends who are their (mutual) friend
  if (myFriends.length) {
    const ph = inList(myFriends, 1);
    const edges = (await pool().query(
      `SELECT a.owner_id AS via, a.friend_id AS cand FROM friends a JOIN friends b ON b.owner_id = a.friend_id AND b.friend_id = a.owner_id
       WHERE a.owner_id IN (${ph})`, myFriends)).rows;
    for (const e of edges) if (!skip(e.cand)) mutual.set(e.cand, (mutual.get(e.cand) || 0) + 1);
  }
  const referral = new Map(); // candidate id -> 'referred_you' | 'you_referred'
  const me = (await pool().query('SELECT referred_by FROM users WHERE id = $1', [meId])).rows[0];
  if (me?.referred_by && !skip(me.referred_by)) referral.set(me.referred_by, 'referred_you');
  for (const r of (await pool().query('SELECT id FROM users WHERE referred_by = $1 ORDER BY id DESC LIMIT 50', [meId])).rows) {
    if (!skip(r.id) && !referral.has(r.id)) referral.set(r.id, 'you_referred');
  }

  const ids = [...new Set([...referral.keys(), ...mutual.keys()])];
  if (!ids.length) return [];
  const blocked = await blockedIds(meId);
  const users = (await pool().query(`SELECT ${COLS} FROM users u WHERE u.id IN (${inList(ids, 2)}) AND ${visible(blocked, 2 + ids.length)}`, [meId, ...ids, ...blocked])).rows;
  // Referral connections first (you know them for sure), then most mutual friends, then name.
  users.sort((a, b) => (referral.has(b.id) - referral.has(a.id)) || ((mutual.get(b.id) || 0) - (mutual.get(a.id) || 0))
    || a.username.toLowerCase().localeCompare(b.username.toLowerCase()));
  const top = users.slice(0, SUGGEST_LIMIT);
  const states = await friendStates(meId, top.map((u) => u.id));
  return top.map((u) => shape(u, states.get(u.id), { mutual: mutual.get(u.id) || 0, reason: referral.get(u.id) || 'mutual' }));
}

module.exports = { search, suggestions, cleanQuery, SEARCH_MIN, SEARCH_LIMIT, SUGGEST_LIMIT };
