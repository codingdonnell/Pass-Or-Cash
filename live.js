// Go Live: one-to-many live video through Metered's Global Cloud SFU (see sfu.js), with tips, a reward, chat and safety rules.
// - Members go live (title 1-60 chars, optional category). Logged-in players watch; members tip (gate applied in server.js).
// - Reward: a stream live for 30 continuous minutes that had 2+ distinct viewers (not the host) who each watched at least
//   1 minute (server-measured from subscribe heartbeats) pays the host 25 reward tokens (reward_halves: spendable, never
//   cash-out eligible, ledger 'live_reward'), at most once per host per New York calendar day.
// - Safety: 3 reports from different viewers end the stream and block the host from going live for 24 hours; the host can
//   kick (ban) a viewer from the stream; streams end after 4 hours, or when the host is gone for 2 minutes.
const db = require('./db');
const sfu = require('./sfu');
const { nyToday } = require('./challenges');

const TITLE_MAX = 60;
const CATEGORIES = ['Just chatting', 'Music', 'Gaming', 'Talent', 'Sports', 'Cooking', 'Outdoors', 'Other'];
const MAX_MS = 4 * 60 * 60 * 1000; // auto-end after 4 hours
const HOST_GONE_MS = 2 * 60 * 1000; // auto-end when the host has been disconnected this long
const START_GRACE_MS = 2 * 60 * 1000; // a stream that never starts publishing is dropped after this
const VIEWER_TTL_MS = 45 * 1000; // a viewer counts as watching while heartbeats keep coming (every 15 s)
const VIEWER_MIN_MS = 60 * 1000; // a viewer counts toward the reward after watching this long
const REWARD_MS = 30 * 60 * 1000;
const REWARD_VIEWERS = 2;
const REWARD_TOKENS = 25;
const REPORTS_TO_END = 3;
const BLOCK_MS = 24 * 60 * 60 * 1000;
const CHAT_MAX = 200;
const CHAT_HIDE_REPORTS = 2;
const TIP_PRESETS = [5, 10, 25, 50];
const limits = { beatsPerMinute: 12 }; // heartbeats come every 10-15 s; tests raise this to fast-forward time

const clock = { now: () => Date.now() }; // tests move time forward through this
const now = () => new Date(clock.now());
const pool = () => db.pool;
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const USER_COLS = 'u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo';
const shapeUser = (x) => ({ username: x.username, avatar: x.avatar, avatarUrl: db.avatarUrl(x.username, x.has_photo, x.avatar_ver) });

function cleanTitle(t) {
  const s = String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) throw httpErr(400, 'Give your stream a title.');
  if ([...s].length > TITLE_MAX) throw httpErr(400, `Titles can be up to ${TITLE_MAX} characters.`);
  return s;
}
function cleanCategory(c) {
  if (c == null || c === '') return null;
  const hit = CATEGORIES.find((x) => x.toLowerCase() === String(c).trim().toLowerCase());
  if (!hit) throw httpErr(400, 'Pick a category from the list, or none.');
  return hit;
}

// ---------- In-memory stream events (chat, tips, notices) for polling clients ----------
const feeds = new Map(); // streamId -> { seq, list: [event], hidden: Set(id) }
function feed(streamId) {
  let f = feeds.get(streamId);
  if (!f) { f = { seq: 0, list: [], hidden: new Set() }; feeds.set(streamId, f); }
  return f;
}
function pushEvent(streamId, ev) {
  const f = feed(streamId);
  const e = { id: ++f.seq, at: now().toISOString(), ...ev };
  Object.defineProperty(e, 'reporters', { value: new Set(), enumerable: false });
  f.list.push(e);
  if (f.list.length > 200) f.list.splice(0, f.list.length - 200);
  return e;
}
function eventsAfter(streamId, after) {
  const f = feed(streamId);
  const n = parseInt(after, 10) || 0;
  return { events: f.list.filter((e) => e.id > n && !f.hidden.has(e.id)), hidden: [...f.hidden].slice(-100), seq: f.seq };
}

// ---------- Reads ----------
async function getStream(id) {
  const r = await pool().query(`SELECT s.*, ${USER_COLS} FROM live_streams s JOIN users u ON u.id = s.host_id WHERE s.id = $1`, [parseInt(id, 10) || 0]);
  return r.rows[0] || null;
}
async function activeStreamOf(hostId) {
  const r = await pool().query("SELECT * FROM live_streams WHERE host_id = $1 AND status IN ('starting', 'live') ORDER BY id DESC LIMIT 1", [hostId]);
  return r.rows[0] || null;
}
async function blockedUntil(userId) {
  const r = await pool().query('SELECT until FROM live_blocks WHERE user_id = $1 AND until > $2 ORDER BY until DESC LIMIT 1', [userId, now()]);
  return r.rows[0]?.until || null;
}
async function isKicked(streamId, userId) {
  return (await pool().query('SELECT 1 FROM live_bans WHERE stream_id = $1 AND user_id = $2', [streamId, userId])).rows.length > 0;
}
// Viewers watching right now (subscribed, heartbeat within 45 s, not kicked, not the host).
async function watchers(stream) {
  const r = await pool().query(
    `SELECT v.user_id, ${USER_COLS} FROM live_viewers v JOIN users u ON u.id = v.user_id
     WHERE v.stream_id = $1 AND v.subscribed_at IS NOT NULL AND v.last_seen >= $2 AND v.user_id <> $3
       AND v.user_id NOT IN (SELECT user_id FROM live_bans WHERE stream_id = $1)`,
    [stream.id, new Date(clock.now() - VIEWER_TTL_MS), stream.host_id]);
  return r.rows;
}
// Distinct viewers who have watched at least a minute of this stream (count toward the reward).
async function qualifiedViewers(stream) {
  const r = await pool().query('SELECT count(*)::int AS n FROM live_viewers WHERE stream_id = $1 AND user_id <> $2 AND watched_ms >= $3',
    [stream.id, stream.host_id, VIEWER_MIN_MS]);
  return r.rows[0].n;
}
async function rewardedToday(hostId) {
  return (await pool().query('SELECT stream_id FROM live_rewards WHERE host_id = $1 AND ny_day = $2', [hostId, nyToday(now())])).rows[0] || null;
}
async function progress(stream) {
  const elapsed = stream.started_at && stream.status === 'live' ? Math.max(0, clock.now() - new Date(stream.started_at).getTime()) : 0;
  const q = await qualifiedViewers(stream);
  const today = await rewardedToday(stream.host_id);
  const paidHere = (await pool().query('SELECT 1 FROM live_rewards WHERE stream_id = $1', [stream.id])).rows.length > 0;
  return { elapsedMs: elapsed, rewardMs: REWARD_MS, viewers: Math.min(q, 999), needViewers: REWARD_VIEWERS, viewersOk: q >= REWARD_VIEWERS,
    rewardTokens: REWARD_TOKENS, earned: paidHere, earnedToday: !!today, maxMs: MAX_MS };
}

async function list() {
  const r = await pool().query(`SELECT s.id, s.title, s.category, s.started_at, s.host_id, ${USER_COLS} FROM live_streams s JOIN users u ON u.id = s.host_id
    WHERE s.status = 'live' AND NOT u.is_banned ORDER BY s.started_at DESC LIMIT 100`);
  const out = [];
  for (const s of r.rows) out.push({ id: s.id, title: s.title, category: s.category, startedAt: s.started_at, host: shapeUser(s), viewers: (await watchers(s)).length });
  out.sort((a, b) => b.viewers - a.viewers);
  return out;
}

// ---------- Host ----------
async function goLive(user, body) {
  const title = cleanTitle(body?.title), category = cleanCategory(body?.category);
  const until = await blockedUntil(user.id);
  if (until) throw httpErr(403, `You can't go live until ${new Date(until).toISOString()} because your last stream was reported.`);
  const cur = await activeStreamOf(user.id);
  if (cur) { // one stream at a time: the open one is returned (e.g. a reload before it started)
    await pool().query('UPDATE live_streams SET title = $1, category = $2 WHERE id = $3', [title, category, cur.id]);
    return { id: cur.id, resumed: true };
  }
  const t = now();
  const r = await pool().query("INSERT INTO live_streams (host_id, title, category, status, created_at, host_seen_at) VALUES ($1, $2, $3, 'starting', $4, $4) RETURNING id",
    [user.id, title, category, t]);
  return { id: r.rows[0].id };
}
async function hostStream(userId, streamId) {
  const s = await getStream(streamId);
  if (!s || s.host_id !== userId) throw httpErr(403, 'Only the host can do that.');
  if (s.status === 'ended') throw httpErr(410, 'This stream has ended.');
  return s;
}
// Step 1 (host): connect to the SFU. A reconnect (reload, new camera) replaces the old session; viewers re-subscribe.
async function hostSession(userId, streamId, offer) {
  const s = await hostStream(userId, streamId);
  const r = await sfu.newSession(offer, `live-${s.id}-host`);
  await pool().query('UPDATE live_streams SET sfu_session = $1, sfu_tracks = NULL, host_seen_at = $2 WHERE id = $3', [r.sessionId, now(), s.id]);
  return { answer: r.answer };
}
// Step 2 (host): publish camera + mic. tracks: [{ trackId, mid, kind }] from the browser's transceivers.
async function hostPublish(userId, streamId, offer, tracks) {
  const s = await hostStream(userId, streamId);
  if (!s.sfu_session) throw httpErr(409, 'Connect first.');
  if (!Array.isArray(tracks) || !tracks.length || tracks.length > 2) throw httpErr(400, 'Send your camera and microphone tracks.');
  const clean = tracks.map((t, i) => {
    const trackId = String(t?.trackId || ''), mid = String(t?.mid ?? '');
    if (!trackId || trackId.length > 100 || !mid || mid.length > 10) throw httpErr(400, 'Bad track data.');
    const kind = t.kind === 'audio' ? 'audio' : 'video';
    return { trackId, mid, customTrackName: `live-${s.id}-${kind}-${i}` };
  });
  const answer = await sfu.publish(s.sfu_session, clean, offer);
  let ids = [];
  try { ids = (await sfu.tracks(s.sfu_session)).map((t) => t.trackId); } catch { /* fall back to what was published */ }
  if (!ids.length) ids = clean.map((t) => t.trackId);
  const t = now();
  const r = await pool().query(
    `UPDATE live_streams SET sfu_tracks = $1, pub_version = pub_version + 1, host_seen_at = $2,
       started_at = COALESCE(started_at, $2), status = 'live' WHERE id = $3 AND status <> 'ended' RETURNING pub_version, started_at`,
    [JSON.stringify(ids), t, s.id]);
  if (!r.rows.length) throw httpErr(410, 'This stream has ended.');
  if (s.status === 'starting') pushEvent(s.id, { kind: 'system', text: 'The stream started.' });
  return { answer, pubVersion: r.rows[0].pub_version };
}
async function hostHeartbeat(userId, streamId) {
  const s = await hostStream(userId, streamId);
  await pool().query('UPDATE live_streams SET host_seen_at = $1 WHERE id = $2', [now(), s.id]);
  const reward = await maybeReward(await getStream(s.id));
  return { progress: await progress(await getStream(s.id)), reward };
}
// Pays the 25-token reward if the stream qualifies and the host has not had one this New York day. Returns true when paid now.
async function maybeReward(s) {
  if (!s || s.status !== 'live' || s.reward_paid || !s.started_at) return false;
  if (clock.now() - new Date(s.started_at).getTime() < REWARD_MS) return false;
  if ((await qualifiedViewers(s)) < REWARD_VIEWERS) return false;
  const day = nyToday(now());
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const mark = await client.query('UPDATE live_streams SET reward_paid = TRUE WHERE id = $1 AND reward_paid = FALSE RETURNING id', [s.id]);
    if (!mark.rows.length) { await client.query('ROLLBACK'); return false; }
    const had = await client.query('SELECT 1 FROM live_rewards WHERE host_id = $1 AND ny_day = $2', [s.host_id, day]);
    if (had.rows.length) { await client.query('COMMIT'); return false; } // once per day: this stream is marked, nothing paid
    await client.query('INSERT INTO live_rewards (host_id, ny_day, stream_id, created_at) VALUES ($1, $2, $3, $4)', [s.host_id, day, s.id, now()]);
    await client.query('UPDATE users SET reward_halves = reward_halves + $1::int WHERE id = $2', [REWARD_TOKENS * 2, s.host_id]);
    await client.query("INSERT INTO ledger (kind, to_user, amount, net, halves) VALUES ('live_reward', $1, $2, $2, $3)", [s.host_id, REWARD_TOKENS, REWARD_TOKENS * 2]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); if (e.code === '23505') return false; throw e; } finally { client.release(); }
  pushEvent(s.id, { kind: 'system', text: `$${s.username} earned the ${REWARD_TOKENS}-token live reward!` });
  return true;
}
async function endStream(streamId, reason) {
  const r = await pool().query("UPDATE live_streams SET status = 'ended', ended_at = $1, end_reason = $2 WHERE id = $3 AND status <> 'ended' RETURNING id",
    [now(), reason, streamId]);
  if (r.rows.length) pushEvent(streamId, { kind: 'system', text: END_TEXT[reason] || 'The stream ended.' });
  return r.rows.length > 0;
}
const END_TEXT = { host: 'The host ended the stream.', time_limit: 'The stream reached the 4-hour limit.', host_left: 'The host lost connection.',
  reports: 'The stream was ended after reports from viewers.', banned: 'The stream ended.', never_started: 'The stream never started.' };
async function endForHost(hostId, reason) {
  const s = await activeStreamOf(hostId);
  return s ? endStream(s.id, reason) : false;
}
async function kick(hostId, streamId, username) {
  const s = await hostStream(hostId, streamId);
  const uid = await db.userIdByName(String(username || '').replace(/^\$/, '').trim());
  if (!uid) throw httpErr(404, 'No player with that username.');
  if (uid === hostId) throw httpErr(400, "You can't remove yourself.");
  await pool().query('INSERT INTO live_bans (stream_id, user_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [s.id, uid, now()]);
  await pool().query('UPDATE live_viewers SET sfu_session = NULL, subscribed_at = NULL WHERE stream_id = $1 AND user_id = $2', [s.id, uid]);
  return { userId: uid };
}

// ---------- Viewers ----------
async function viewerStream(userId, streamId) {
  const s = await getStream(streamId);
  if (!s) throw httpErr(404, 'No such stream.');
  if (s.status === 'ended') throw httpErr(410, 'This stream has ended.');
  if (s.host_id === userId) throw httpErr(400, "That's your own stream.");
  if (await isKicked(s.id, userId)) throw httpErr(403, 'The host removed you from this stream.');
  return s;
}
async function watchSession(userId, streamId, offer) {
  const s = await viewerStream(userId, streamId);
  if (s.status !== 'live') throw httpErr(409, "The stream hasn't started yet.");
  const r = await sfu.newSession(offer, `live-${s.id}-viewer`);
  await pool().query(
    `INSERT INTO live_viewers (stream_id, user_id, sfu_session, first_seen, last_seen) VALUES ($1, $2, $3, $4, $4)
     ON CONFLICT (stream_id, user_id) DO UPDATE SET sfu_session = $3, subscribed_at = NULL`, [s.id, userId, r.sessionId, now()]);
  return { answer: r.answer };
}
async function watchSubscribe(userId, streamId) {
  const s = await viewerStream(userId, streamId);
  const tracks = s.sfu_tracks ? JSON.parse(s.sfu_tracks) : [];
  if (s.status !== 'live' || !s.sfu_session || !tracks.length) throw httpErr(409, 'The host is reconnecting. Hang on…');
  const v = (await pool().query('SELECT sfu_session FROM live_viewers WHERE stream_id = $1 AND user_id = $2', [s.id, userId])).rows[0];
  if (!v?.sfu_session) throw httpErr(409, 'Connect first.');
  const r = await sfu.subscribe(v.sfu_session, s.sfu_session, tracks);
  await pool().query('UPDATE live_viewers SET subscribed_at = $1, last_seen = $1 WHERE stream_id = $2 AND user_id = $3', [now(), s.id, userId]);
  return { offer: r.offer, pubVersion: s.pub_version };
}
async function watchAnswer(userId, streamId, answer) {
  const s = await viewerStream(userId, streamId);
  const v = (await pool().query('SELECT sfu_session FROM live_viewers WHERE stream_id = $1 AND user_id = $2', [s.id, userId])).rows[0];
  if (!v?.sfu_session) throw httpErr(409, 'Connect first.');
  await sfu.renegotiate(v.sfu_session, answer);
  return { ok: true };
}
// Every 15 s while watching. Adds the time since the last beat to watched_ms when the gap is short enough to be continuous.
async function viewerHeartbeat(userId, streamId) {
  const s = await getStream(streamId);
  if (!s) throw httpErr(404, 'No such stream.');
  if (s.status === 'ended') return { status: 'ended' };
  if (await isKicked(s.id, userId)) return { status: s.status, kicked: true };
  const v = (await pool().query('SELECT last_seen, subscribed_at, watched_ms FROM live_viewers WHERE stream_id = $1 AND user_id = $2', [s.id, userId])).rows[0];
  if (!v || !v.subscribed_at) return { status: s.status, watching: false };
  const t = clock.now(), gap = t - new Date(v.last_seen).getTime();
  const add = gap > 0 && gap <= VIEWER_TTL_MS ? gap : 0;
  await pool().query('UPDATE live_viewers SET last_seen = $1, watched_ms = watched_ms + $2::int WHERE stream_id = $3 AND user_id = $4', [new Date(t), add, s.id, userId]);
  return { status: s.status, watching: true, pubVersion: s.pub_version };
}
// A viewer reports the stream. 3 different viewers → the stream ends and the host can't go live for 24 hours.
async function report(userId, streamId, reason) {
  const s = await getStream(streamId);
  if (!s) throw httpErr(404, 'No such stream.');
  if (s.host_id === userId) throw httpErr(400, "You can't report your own stream.");
  const watched = (await pool().query('SELECT 1 FROM live_viewers WHERE stream_id = $1 AND user_id = $2', [s.id, userId])).rows.length;
  if (!watched) throw httpErr(403, 'Watch the stream before reporting it.');
  const why = String(reason || 'unspecified').slice(0, 200);
  await pool().query('INSERT INTO live_reports (stream_id, reporter_id, reason, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [s.id, userId, why, now()]);
  await db.logReport(userId, s.host_id, ('[live] ' + why).slice(0, 200)).catch(() => {});
  const n = (await pool().query('SELECT count(*)::int AS n FROM live_reports WHERE stream_id = $1', [s.id])).rows[0].n;
  let ended = false;
  if (n >= REPORTS_TO_END && s.status !== 'ended') {
    ended = await endStream(s.id, 'reports');
    if (ended) await pool().query("INSERT INTO live_blocks (user_id, until, reason, created_at) VALUES ($1, $2, 'reports', $3)", [s.host_id, new Date(clock.now() + BLOCK_MS), now()]);
  }
  return { reports: n, ended, hostId: s.host_id };
}

// ---------- Chat ----------
function chat(streamId, user, text) {
  const t = String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) throw httpErr(400, 'Type a message.');
  if ([...t].length > CHAT_MAX) throw httpErr(400, `Messages can be up to ${CHAT_MAX} characters.`);
  return pushEvent(streamId, { kind: 'chat', user: user.username, text: t });
}
function reportChat(streamId, eventId, userId) {
  const f = feed(streamId);
  const e = f.list.find((x) => x.id === (parseInt(eventId, 10) || 0) && x.kind === 'chat');
  if (!e) throw httpErr(404, 'That message is gone.');
  e.reporters.add(userId);
  if (e.reporters.size >= CHAT_HIDE_REPORTS) f.hidden.add(e.id);
  return { hidden: f.hidden.has(e.id), user: e.user };
}

// ---------- Sweep: 4-hour cap, host gone 2 minutes, never started; rewards ----------
async function sweep() {
  const t = clock.now();
  const ended = [];
  const r = await pool().query("SELECT * FROM live_streams WHERE status IN ('starting', 'live')");
  for (const s of r.rows) {
    let reason = null;
    if (s.status === 'starting' && t - new Date(s.created_at).getTime() >= START_GRACE_MS && t - new Date(s.host_seen_at).getTime() >= START_GRACE_MS) reason = 'never_started';
    else if (s.status === 'live' && s.started_at && t - new Date(s.started_at).getTime() >= MAX_MS) reason = 'time_limit';
    else if (s.status === 'live' && t - new Date(s.host_seen_at).getTime() >= HOST_GONE_MS) reason = 'host_left';
    if (!reason) { await maybeReward(await getStream(s.id)).catch((e) => console.error('live reward failed:', e.message)); continue; }
    // A stream that reaches 4 hours may have qualified for the reward on its last beat; check before closing.
    if (reason === 'time_limit') await maybeReward(await getStream(s.id)).catch(() => {});
    if (await endStream(s.id, reason)) ended.push(s.id);
  }
  for (const [id] of feeds) { // drop feeds of streams that ended over an hour ago
    const f = feeds.get(id);
    const last = f.list[f.list.length - 1];
    if (last && t - new Date(last.at).getTime() > 60 * 60 * 1000) feeds.delete(id);
  }
  return ended;
}

module.exports = { limits, TITLE_MAX, CATEGORIES, MAX_MS, HOST_GONE_MS, VIEWER_TTL_MS, VIEWER_MIN_MS, REWARD_MS, REWARD_VIEWERS, REWARD_TOKENS,
  REPORTS_TO_END, BLOCK_MS, CHAT_MAX, TIP_PRESETS, clock, shapeUser, getStream, activeStreamOf, blockedUntil, isKicked, watchers, qualifiedViewers,
  progress, list, goLive, hostSession, hostPublish, hostHeartbeat, maybeReward, endStream, endForHost, kick, watchSession, watchSubscribe,
  watchAnswer, viewerHeartbeat, report, chat, reportChat, pushEvent, eventsAfter, sweep, cleanTitle };
