// Daily challenges: the owner (admin) creates challenges; players earn promotional REWARD tokens for them.
// Rewards are credited only to users.reward_halves (half-token units): spendable in the service, no cash value.
// Every payout is logged in the ledger as kind 'challenge_reward'. A user can earn at most DAILY_CAP tokens
// from challenges per America/New_York calendar day.
const db = require('./db');

const TZ = 'America/New_York';
const DAILY_CAP = 100; // tokens per user per New York day from challenges (all challenges together)
const MAX_REWARD = 50; // tokens per challenge, in 0.5 steps
const TITLE_MAX = 60;
const DESC_MAX = 300;
const NOTE_MAX = 300;
const MAX_TARGET = 1000;
const MAX_WINDOW_DAYS = 31;
// A video match counts toward 'complete_matches' only if the two players stayed paired at least this long.
// Each partner counts once per challenge window (stops two accounts farming matches with each other).
const MATCH_MIN_SECONDS = Number.isFinite(Number(process.env.CHALLENGE_MATCH_MIN_SECONDS)) && process.env.CHALLENGE_MATCH_MIN_SECONDS !== ''
  ? Number(process.env.CHALLENGE_MATCH_MIN_SECONDS) : 30;

const TYPES = {
  post_public:      { label: 'Post public posts', auto: true, options: ['any', 'photo', 'video'], unit: 'public post', units: 'public posts' },
  get_likes:        { label: 'Get likes on your posts', auto: true, unit: 'like', units: 'likes' },
  complete_matches: { label: 'Complete video matches', auto: true, unit: 'match', units: 'matches' },
  // retired 2026-12-31 with token sends/tips: kept so old rows still read, hidden from players, can't be created.
  send_gift:        { label: 'Send gifts / tips (retired)', retired: true, auto: true, options: ['gifts', 'tokens'], unit: 'gift', units: 'gifts' },
  claim_daily:      { label: 'Claim the daily bonus', auto: true, unit: 'claim', units: 'claims' },
  submission:       { label: 'Submit proof (admin review)', auto: false, unit: 'approved submission', units: 'approved submissions' }
};

const TEMPLATES = {
  post_photo: { title: 'Post 1 public photo today', description: 'Share one public photo on your player page today.', type: 'post_public', option: 'photo', target: 1, reward: 2 },
  get_likes:  { title: 'Get 5 likes today', description: 'Get 5 likes on your public posts today.', type: 'get_likes', target: 5, reward: 3 },
  matches:    { title: 'Complete 3 matches today', description: 'Finish 3 video matches with different people today (each at least 30 seconds).', type: 'complete_matches', target: 3, reward: 5 }
};

const pool = () => db.pool;

// ---------- Admin gate ----------
// ADMIN_USERNAMES: comma-separated usernames, matched case-insensitively. Unset → the owner's account.
const { adminNames, isAdmin } = require('./admins'); // ADMIN_USERNAMES (also count as paid members, see admins.js)

// ---------- New York time helpers ----------
const dtf = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
function nyParts(date) {
  const p = Object.fromEntries(dtf.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
}
function offsetMs(date) { // NY local minus UTC, in ms (e.g. -5h in winter)
  const p = nyParts(date);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}
// NY wall-clock time → UTC Date
function nyLocal(y, m, d, h = 0, mi = 0) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetMs(new Date(guess));
  t = guess - offsetMs(new Date(t));
  return new Date(t);
}
function nyToday(now = new Date()) {
  const p = nyParts(now);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
function dayWindow(ymd) {
  const m = YMD.exec(String(ymd || ''));
  if (!m) throw new Error('Date must look like YYYY-MM-DD.');
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) throw new Error('That date does not exist.');
  const next = new Date(Date.UTC(y, mo - 1, d + 1));
  return { start: nyLocal(y, mo, d), end: nyLocal(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()) };
}
// "2026-12-30T18:00" (New York time) or a full ISO string with Z / offset.
function parseTime(v) {
  const s = String(v || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (m) return nyLocal(+m[1], +m[2], +m[3], +m[4], +m[5]);
  const d = new Date(s);
  if (!s || Number.isNaN(d.getTime())) throw new Error('Times must look like 2026-12-30T18:00 (New York time).');
  return d;
}
function nyNow() { return dayWindow(nyToday()); }

// ---------- Validation ----------
function cleanChallenge(b, { partial = false } = {}) {
  const out = {};
  const has = (k) => b[k] !== undefined;
  if (!partial || has('title')) {
    const t = String(b.title ?? '').trim();
    if (!t) throw new Error('Title is required.');
    if (t.length > TITLE_MAX) throw new Error(`Title can be up to ${TITLE_MAX} characters.`);
    out.title = t;
  }
  if (!partial || has('description')) {
    const d = String(b.description ?? '').trim();
    if (d.length > DESC_MAX) throw new Error(`Description can be up to ${DESC_MAX} characters.`);
    out.description = d;
  }
  if (!partial || has('reward')) {
    const r = Number(b.reward);
    if (!Number.isFinite(r) || r <= 0 || r > MAX_REWARD || Math.round(r * 2) !== r * 2) throw new Error(`Reward must be 0.5 to ${MAX_REWARD} tokens, in 0.5 steps.`);
    out.reward_halves = Math.round(r * 2);
  }
  if (!partial || has('type')) {
    if (!TYPES[b.type]) throw new Error('Pick a challenge type.');
    if (TYPES[b.type].retired) throw new Error('Gift and tip challenges are retired: tokens can no longer be sent to other players.');
    out.type = b.type;
  }
  if (!partial || has('option') || has('type')) {
    const type = out.type;
    if (type) {
      const opts = TYPES[type].options;
      out.variant = opts ? (opts.includes(b.option) ? b.option : opts[0]) : null;
    }
  }
  if (!partial || has('target')) {
    const n = Number(b.target ?? 1);
    if (!Number.isInteger(n) || n < 1 || n > MAX_TARGET) throw new Error(`Target must be a whole number from 1 to ${MAX_TARGET}.`);
    out.target = n;
  }
  if (!partial || has('maxCompletions')) {
    const v = b.maxCompletions;
    if (v === null || v === '' || v === undefined) out.max_completions = null;
    else {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 1000000) throw new Error('Max completions must be a whole number (or blank for unlimited).');
      out.max_completions = n;
    }
  }
  if (!partial || has('date') || has('startsAt') || has('endsAt')) {
    let start, end;
    if (b.startsAt || b.endsAt) {
      if (!b.startsAt || !b.endsAt) throw new Error('Give both a start and an end time.');
      start = parseTime(b.startsAt); end = parseTime(b.endsAt);
    } else ({ start, end } = dayWindow(b.date || nyToday()));
    if (end <= start) throw new Error('End must be after start.');
    if (end - start > MAX_WINDOW_DAYS * 86400000) throw new Error(`A challenge can run at most ${MAX_WINDOW_DAYS} days.`);
    out.starts_at = start; out.ends_at = end;
  }
  if (has('active')) out.active = !!b.active;
  return out;
}

// ---------- Admin CRUD ----------
async function create(adminId, body) {
  const c = cleanChallenge(body || {});
  const active = body?.active === undefined ? true : !!body.active;
  const r = await pool().query(
    `INSERT INTO challenges (title, description, type, variant, target, reward_halves, max_completions, starts_at, ends_at, active, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [c.title, c.description, c.type, c.variant, c.target, c.reward_halves, c.max_completions, c.starts_at, c.ends_at, active, adminId]);
  return get(r.rows[0].id);
}
async function createFromTemplate(adminId, key, date) {
  const t = TEMPLATES[key];
  if (!t) throw new Error('Unknown template.');
  return create(adminId, { ...t, date: date || nyToday() });
}
async function update(id, body) {
  const cur = await get(id);
  if (!cur) throw new Error('Challenge not found.');
  const b = { ...(body || {}) };
  if (b.option !== undefined && b.type === undefined) b.type = cur.type; // option is checked against the type
  const c = cleanChallenge(b, { partial: true });
  const cols = Object.keys(c);
  if (!cols.length) return cur;
  const sets = cols.map((k, i) => `${k} = $${i + 2}`).join(', ');
  await pool().query(`UPDATE challenges SET ${sets} WHERE id = $1`, [id, ...cols.map((k) => c[k])]);
  return get(id);
}
async function setActive(id, active) {
  const r = await pool().query('UPDATE challenges SET active = $2 WHERE id = $1 RETURNING id', [id, !!active]);
  if (!r.rows.length) throw new Error('Challenge not found.');
  return get(id);
}
async function remove(id) {
  // Completions go with it; ledger entries for rewards already paid stay.
  await pool().query('DELETE FROM challenge_completions WHERE challenge_id = $1', [id]);
  const r = await pool().query('DELETE FROM challenges WHERE id = $1', [id]);
  if (!r.rowCount) throw new Error('Challenge not found.');
  return { deleted: true };
}
function shapeAdmin(c, counts = {}) {
  return { id: c.id, title: c.title, description: c.description, type: c.type, option: c.variant, target: c.target,
    reward: c.reward_halves / 2, maxCompletions: c.max_completions, startsAt: c.starts_at, endsAt: c.ends_at, active: c.active,
    createdAt: c.created_at, completed: counts.done || 0, pending: counts.pending || 0 };
}
async function get(id) {
  const c = (await pool().query('SELECT * FROM challenges WHERE id = $1', [id])).rows[0];
  if (!c) return null;
  return shapeAdmin(c, await countsFor(c.id));
}
async function countsFor(id) {
  const r = await pool().query('SELECT status, count(*)::int AS n FROM challenge_completions WHERE challenge_id = $1 GROUP BY status', [id]);
  const by = Object.fromEntries(r.rows.map((x) => [x.status, x.n]));
  return { done: (by.claimed || 0) + (by.approved || 0), pending: by.pending || 0 };
}
async function listAll() {
  const r = await pool().query('SELECT * FROM challenges ORDER BY starts_at DESC, id DESC LIMIT 200');
  const out = [];
  for (const c of r.rows) out.push(shapeAdmin(c, await countsFor(c.id)));
  return out;
}
async function listSubmissions(status = 'pending') {
  const r = await pool().query(
    `SELECT cc.id, cc.challenge_id, cc.status, cc.proof_post_id, cc.note, cc.admin_note, cc.reward_halves, cc.created_at, cc.decided_at,
            c.title, c.reward_halves AS challenge_reward, u.username, p.kind AS post_kind, p.visibility AS post_visibility, p.removed AS post_removed
     FROM challenge_completions cc JOIN challenges c ON c.id = cc.challenge_id JOIN users u ON u.id = cc.user_id
     LEFT JOIN posts p ON p.id = cc.proof_post_id
     WHERE c.type = 'submission' AND cc.status = $1 ORDER BY cc.id ASC LIMIT 200`, [status]);
  return r.rows.map((x) => ({ id: x.id, challengeId: x.challenge_id, challenge: x.title, reward: x.challenge_reward / 2, username: x.username,
    status: x.status, postId: x.proof_post_id, postUrl: x.proof_post_id ? `/api/posts/${x.proof_post_id}/media` : null,
    postKind: x.post_kind, postVisibility: x.post_visibility, postRemoved: x.post_removed == null ? null : !!x.post_removed,
    note: x.note, adminNote: x.admin_note, paid: x.reward_halves / 2, submittedAt: x.created_at, decidedAt: x.decided_at }));
}

// ---------- Progress ----------
async function progressFor(userId, c) {
  const w = [userId, c.starts_at, c.ends_at];
  const q = async (sql) => Number((await pool().query(sql, w)).rows[0].n) || 0;
  switch (c.type) {
    case 'post_public': {
      const kind = c.variant === 'photo' || c.variant === 'video' ? ` AND kind = '${c.variant}'` : '';
      return q(`SELECT count(*)::int AS n FROM posts WHERE user_id = $1 AND visibility = 'public' AND NOT removed
        AND created_at >= $2 AND created_at < $3${kind}`);
    }
    case 'get_likes':
      return q(`SELECT count(*)::int AS n FROM post_reactions pr JOIN posts p ON p.id = pr.post_id
        WHERE p.user_id = $1 AND pr.user_id <> $1 AND pr.reaction = 'like' AND NOT p.removed AND pr.updated_at >= $2 AND pr.updated_at < $3`);
    case 'complete_matches':
      return q(`SELECT count(DISTINCT other_id)::int AS n FROM challenge_events
        WHERE user_id = $1 AND kind = 'match' AND created_at >= $2 AND created_at < $3`);
    case 'send_gift':
      return c.variant === 'tokens'
        ? q(`SELECT COALESCE(SUM(amount), 0)::int AS n FROM ledger WHERE from_user = $1 AND kind IN ('transfer', 'tip', 'live_tip') AND created_at >= $2 AND created_at < $3`)
        : q(`SELECT count(*)::int AS n FROM ledger WHERE from_user = $1 AND kind IN ('transfer', 'tip', 'live_tip') AND created_at >= $2 AND created_at < $3`);
    case 'claim_daily':
      return q(`SELECT count(*)::int AS n FROM ledger WHERE to_user = $1 AND kind = 'daily_bonus' AND created_at >= $2 AND created_at < $3`);
    default: return 0;
  }
}

// Called by the video server when a pairing ends. Both players get one 'match' event (if logged in).
async function recordMatch(userA, userB, seconds) {
  if (!db.enabled || !userA || !userB || userA === userB) return false;
  if (!(seconds >= MATCH_MIN_SECONDS)) return false;
  await pool().query("INSERT INTO challenge_events (user_id, kind, other_id) VALUES ($1, 'match', $2), ($2, 'match', $1)", [userA, userB]);
  return true;
}

// ---------- Player ----------
async function liveChallenges() {
  return (await pool().query('SELECT * FROM challenges WHERE active AND starts_at <= now() AND ends_at > now() ORDER BY reward_halves DESC, id ASC')).rows;
}
async function earnedToday(client, userId) {
  const { start, end } = nyNow();
  return Number((await client.query(
    `SELECT COALESCE(SUM(halves), 0)::int AS n FROM ledger WHERE to_user = $1 AND kind = 'challenge_reward' AND created_at >= $2 AND created_at < $3`,
    [userId, start, end])).rows[0].n) || 0;
}
async function listForUser(user) {
  const rows = await liveChallenges();
  const mine = user ? Object.fromEntries((await pool().query(
    'SELECT challenge_id, status, reward_halves, admin_note FROM challenge_completions WHERE user_id = $1', [user.id])).rows.map((x) => [x.challenge_id, x])) : {};
  const out = [];
  for (const c of rows) {
    if (TYPES[c.type]?.retired) continue; // e.g. send_gift after tips were turned off
    const counts = await countsFor(c.id);
    const done = mine[c.id];
    const full = c.max_completions != null && counts.done >= c.max_completions;
    const auto = TYPES[c.type].auto;
    const progress = user && auto ? await progressFor(user.id, c) : (done && (done.status === 'claimed' || done.status === 'approved') ? c.target : 0);
    let status = 'in_progress';
    if (done && (done.status === 'claimed' || done.status === 'approved')) status = 'done';
    else if (done && done.status === 'pending') status = 'pending';
    else if (full) status = 'full';
    else if (!auto) status = done && done.status === 'rejected' ? 'rejected' : 'submit';
    else if (progress >= c.target) status = 'claim';
    out.push({ id: c.id, title: c.title, description: c.description, type: c.type, option: c.variant, auto, unit: c.type === 'send_gift' && c.variant === 'tokens' ? (c.target === 1 ? 'token sent' : 'tokens sent') : (c.target === 1 ? TYPES[c.type].unit : TYPES[c.type].units),
      target: c.target, progress: Math.min(progress, c.target), reward: c.reward_halves / 2, endsAt: c.ends_at,
      spotsLeft: c.max_completions == null ? null : Math.max(0, c.max_completions - counts.done),
      status, paid: done ? done.reward_halves / 2 : 0, adminNote: done && done.status === 'rejected' ? done.admin_note : null });
  }
  const today = user ? await earnedToday(pool(), user.id) : 0;
  return { challenges: out, dailyCap: DAILY_CAP, earnedToday: today / 2, timezone: TZ };
}

async function tx(fn) {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const r = await fn(client);
    await client.query('COMMIT');
    return r;
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}
async function lockLive(client, id) {
  const c = (await client.query('SELECT * FROM challenges WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!c) throw new Error('Challenge not found.');
  const now = Date.now();
  if (!c.active || new Date(c.starts_at).getTime() > now || new Date(c.ends_at).getTime() <= now) throw new Error('This challenge is not open right now.');
  return c;
}
// Pays up to the daily cap. Returns halves actually paid (may be less than the reward, or 0).
async function pay(client, userId, halves) {
  await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]); // serialize this user's payouts
  const room = Math.max(0, DAILY_CAP * 2 - await earnedToday(client, userId));
  const amt = Math.min(halves, room);
  if (amt > 0) {
    await client.query('UPDATE users SET reward_halves = reward_halves + $1::int WHERE id = $2', [amt, userId]);
    await client.query("INSERT INTO ledger (kind, to_user, amount, net, halves) VALUES ('challenge_reward', $1, 0, 0, $2)", [userId, amt]);
  }
  return amt;
}

async function claim(userId, id) {
  return dupSafe(tx(async (client) => {
    const c = await lockLive(client, id);
    if (!TYPES[c.type].auto) throw new Error('This challenge needs a submission.');
    const prev = (await client.query('SELECT status FROM challenge_completions WHERE challenge_id = $1 AND user_id = $2', [id, userId])).rows[0];
    if (prev) throw new Error('You already completed this challenge.');
    const done = (await client.query("SELECT count(*)::int AS n FROM challenge_completions WHERE challenge_id = $1 AND status IN ('claimed','approved')", [id])).rows[0].n;
    if (c.max_completions != null && done >= c.max_completions) throw new Error('This challenge is full.');
    const progress = await progressFor(userId, c); // re-checked on the server
    if (progress < c.target) throw new Error(`Not done yet: ${progress} of ${c.target}.`);
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const room = DAILY_CAP * 2 - await earnedToday(client, userId);
    if (room <= 0) throw new Error(`You reached today's limit of ${DAILY_CAP} challenge tokens. Try again tomorrow.`);
    // Insert the completion first: UNIQUE (challenge_id, user_id) makes a racing second claim fail before any payout.
    const ins = await client.query("INSERT INTO challenge_completions (challenge_id, user_id, status, decided_at) VALUES ($1, $2, 'claimed', now()) RETURNING id", [id, userId]);
    const paid = await pay(client, userId, c.reward_halves);
    await client.query('UPDATE challenge_completions SET reward_halves = $2 WHERE id = $1', [ins.rows[0].id, paid]);
    return { claimed: true, reward: paid / 2, capped: paid < c.reward_halves };
  }));
}
const dupSafe = (p) => p.catch((e) => { if (e.code === '23505') throw new Error('You already completed this challenge.'); throw e; });

function postIdFrom(v) {
  if (Number.isInteger(v) && v > 0) return v;
  const s = String(v ?? '').trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const m = /\/posts\/(\d+)/.exec(s) || /[#?&]post[-=](\d+)/.exec(s);
  return m ? parseInt(m[1], 10) : null;
}
async function submit(userId, id, { post, note } = {}) {
  return dupSafe(submitTx(userId, id, { post, note }));
}
async function submitTx(userId, id, { post, note }) {
  const postId = postIdFrom(post);
  if (!postId) throw new Error('Link one of your posts as proof.');
  note = String(note ?? '').trim();
  if (note.length > NOTE_MAX) throw new Error(`Notes can be up to ${NOTE_MAX} characters.`);
  return tx(async (client) => {
    const c = await lockLive(client, id);
    if (c.type !== 'submission') throw new Error('This challenge is tracked automatically. Tap Claim when it is done.');
    const p = (await client.query('SELECT id, user_id, removed FROM posts WHERE id = $1', [postId])).rows[0];
    if (!p || p.removed || p.user_id !== userId) throw new Error('Proof must be one of your own posts.');
    const prev = (await client.query('SELECT id, status FROM challenge_completions WHERE challenge_id = $1 AND user_id = $2', [id, userId])).rows[0];
    if (prev && prev.status !== 'rejected') throw new Error(prev.status === 'pending' ? 'Your proof is already waiting for review.' : 'You already completed this challenge.');
    const taken = (await client.query("SELECT count(*)::int AS n FROM challenge_completions WHERE challenge_id = $1 AND status IN ('claimed','approved','pending')", [id])).rows[0].n;
    if (c.max_completions != null && taken >= c.max_completions) throw new Error('This challenge is full.');
    if (prev) await client.query("UPDATE challenge_completions SET status = 'pending', proof_post_id = $2, note = $3, admin_note = NULL, decided_at = NULL, created_at = now() WHERE id = $1", [prev.id, postId, note]);
    else await client.query("INSERT INTO challenge_completions (challenge_id, user_id, status, proof_post_id, note) VALUES ($1, $2, 'pending', $3, $4)", [id, userId, postId, note]);
    return { submitted: true, status: 'pending' };
  });
}
async function decide(adminId, completionId, approve, adminNote) {
  adminNote = String(adminNote ?? '').trim().slice(0, NOTE_MAX) || null;
  return tx(async (client) => {
    const cc = (await client.query('SELECT * FROM challenge_completions WHERE id = $1 FOR UPDATE', [completionId])).rows[0];
    if (!cc) throw new Error('Submission not found.');
    if (cc.status !== 'pending') throw new Error('This submission was already reviewed.');
    const c = (await client.query('SELECT * FROM challenges WHERE id = $1 FOR UPDATE', [cc.challenge_id])).rows[0];
    if (!approve) {
      await client.query("UPDATE challenge_completions SET status = 'rejected', admin_note = $2, decided_at = now(), decided_by = $3 WHERE id = $1", [completionId, adminNote, adminId]);
      return { status: 'rejected', userId: cc.user_id };
    }
    const done = (await client.query("SELECT count(*)::int AS n FROM challenge_completions WHERE challenge_id = $1 AND status IN ('claimed','approved')", [c.id])).rows[0].n;
    if (c.max_completions != null && done >= c.max_completions) throw new Error('This challenge is already full. Reject this one instead.');
    const paid = await pay(client, cc.user_id, c.reward_halves);
    await client.query("UPDATE challenge_completions SET status = 'approved', reward_halves = $2, admin_note = $3, decided_at = now(), decided_by = $4 WHERE id = $1", [completionId, paid, adminNote, adminId]);
    return { status: 'approved', paid: paid / 2, capped: paid < c.reward_halves, userId: cc.user_id };
  });
}

module.exports = { TYPES, TEMPLATES, DAILY_CAP, MAX_REWARD, TITLE_MAX, DESC_MAX, MATCH_MIN_SECONDS, TZ,
  adminNames, isAdmin, nyToday, dayWindow, parseTime, nyLocal,
  create, createFromTemplate, update, setActive, remove, get, listAll, listSubmissions,
  progressFor, recordMatch, listForUser, claim, submit, decide, postIdFrom };
