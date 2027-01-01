// Free strike system (owner decision 2026-12-31; replaces any idea of report fees: there are no fees at all).
//
// - A strike comes ONLY from a report an admin upholds (/admin → Reports → Uphold). Automatic report safety (rematch
//   block, room removal, stream end, public-room blocks) is unchanged and never creates a strike.
// - Strikes count for 90 days after they're issued (expires_at), unless removed by an upheld appeal.
//     1st active strike → warning (bell notification + email)
//     2nd within 90 days → 7-day account lock (users.locked_until). A locked account can log in, read the Terms, appeal,
//                          cancel its membership, and keep shipping / getting paid for existing Shop orders; nothing else.
//     3rd within 90 days → ban through the existing ban flow (bans.ban, not permanent, so the $40 reinstatement and a
//                          free appeal stay open). The admin upholding the report is the human review.
// - Appeals are free at every step (one open appeal per strike; banned accounts appeal from the login screen with the
//   signed token they get there). Upholding an appeal removes the strike, lifts a lock that no longer applies, reverses
//   a ban, and refunds a reinstatement fee paid for that ban (through the payment provider when payments are on, or as
//   an admin note "refund owed" while payments are paused).
const db = require('./db');
const bans = require('./bans');
const mailer = require('./mailer');
const notifications = require('./notifications');
const paymentsPause = require('./payments-pause');

const DAY = 24 * 60 * 60 * 1000;
const STRIKE_DAYS = 90;
const LOCK_DAYS = 7;
const APPEAL_MAX = 1000;
const REASON_MAX = 300;
const pool = () => db.pool;
const fail = (msg, status = 400, extra) => Object.assign(new Error(msg), { status, extra });

let hooks = { dropUser: () => {}, endLive: async () => {}, stripe: () => ({ enabled: false, client: null }) };
function configure(h) { hooks = { ...hooks, ...h }; }

// ---------- Locked accounts (kept in memory so the API guard costs nothing when nobody is locked) ----------
const lockedIds = new Map(); // userId -> until (ms)
async function loadLocks() {
  if (!db.enabled) return;
  lockedIds.clear();
  const r = await pool().query('SELECT id, locked_until FROM users WHERE locked_until IS NOT NULL AND locked_until > $1', [new Date()]);
  for (const u of r.rows) lockedIds.set(u.id, new Date(u.locked_until).getTime());
}
const isLocked = (u) => !!(u && u.locked_until && new Date(u.locked_until).getTime() > Date.now());
function anyLocked() {
  const now = Date.now();
  for (const [id, until] of lockedIds) if (until <= now) lockedIds.delete(id);
  return lockedIds.size > 0;
}
// What a locked account may still call. Everything else under /api answers 423.
const LOCK_ALLOW = [
  /^\/api\/(me|config|logout|login|payments\/status|ice|turn)$/,
  /^\/api\/strikes(\/.*)?$/, /^\/api\/appeals(\/.*)?$/,
  /^\/api\/membership(\/.*)?$/, /^\/api\/account\/(email|password|recovery-codes)$/,
  /^\/api\/notifications(\/.*)?$/,
  /^\/api\/shop\/orders(\/\d+(\/(ship|refund|retry-payout|handoff|messages))?)?$/, /^\/api\/shop\/config$/, /^\/api\/shop\/seller(\/.*)?$/
];
const LOCK_MESSAGE = (until) => `Your account is locked until ${new Date(until).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })} ET after a 2nd strike. You can still read the rules, appeal for free, and finish shipping your Shop orders.`;
function guard(userOf) {
  return async (req, res, next) => {
    if (!req.path.startsWith('/api/') || !anyLocked()) return next();
    if (LOCK_ALLOW.some((re) => re.test(req.path))) return next();
    const u = await userOf(req).catch(() => null);
    if (!u || !isLocked(u)) return next();
    res.setHeader('Cache-Control', 'no-store');
    res.status(423).json({ error: LOCK_MESSAGE(u.locked_until), locked: true, lockedUntil: u.locked_until });
  };
}

// ---------- Strikes ----------
async function activeStrikes(userId, now = new Date()) {
  return (await pool().query('SELECT * FROM strikes WHERE user_id = $1 AND removed_at IS NULL AND expires_at > $2 ORDER BY id', [userId, now])).rows;
}
async function emailOf(userId) { return (await pool().query('SELECT username, email FROM users WHERE id = $1', [userId])).rows[0] || {}; }

async function issueStrike(userId, { reportId = null, reason = '', by = null, now = new Date() } = {}) {
  reason = String(reason || '').trim().slice(0, REASON_MAX) || null;
  const level = (await activeStrikes(userId, now)).length + 1;
  const action = level === 1 ? 'warning' : level === 2 ? 'lock' : 'ban';
  const expires = new Date(now.getTime() + STRIKE_DAYS * DAY);
  const s = (await pool().query(
    'INSERT INTO strikes (user_id, report_id, reason, level, action, issued_by, created_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
    [userId, reportId, reason, level, action, by, now, expires])).rows[0];
  let lockedUntil = null;
  if (action === 'lock') {
    lockedUntil = new Date(now.getTime() + LOCK_DAYS * DAY);
    await pool().query('UPDATE users SET locked_until = $2, lock_reason = $3 WHERE id = $1', [userId, lockedUntil, `Strike ${s.id}`]);
    lockedIds.set(userId, lockedUntil.getTime());
    hooks.dropUser(userId);
    await hooks.endLive(userId, 'locked').catch(() => {});
  } else if (action === 'ban') {
    await bans.ban(userId, { permanent: false, reason: `3 strikes within 90 days (reviewed by our team)${reason ? ': ' + reason : ''}` });
    hooks.dropUser(userId);
    await hooks.endLive(userId, 'banned').catch(() => {});
  }
  console.log(JSON.stringify({ event: 'strike', userId, strike: s.id, level, action, reportId, by }));
  const text = action === 'warning' ? 'Warning: a report about you was upheld (strike 1). Tap to see it or appeal for free.'
    : action === 'lock' ? 'Your account is locked for 7 days (strike 2). Tap to appeal for free.' : '';
  if (text) await notifications.notify(userId, 'strike', { text, link: '/?account=strikes' }).catch(() => {});
  const u = await emailOf(userId);
  if (u.email) await mailer.sendStrikeNotice(u.email, u.username, { action, level, reason, lockedUntil }).catch((e) => console.error('strike email failed:', e.message));
  return { strike: shapeStrike(s), action, level, lockedUntil };
}

const shapeStrike = (s, appeal) => ({ id: s.id, level: s.level, action: s.action, reason: s.reason, issuedAt: s.created_at, expiresAt: s.expires_at,
  removed: !!s.removed_at, removedReason: s.removed_reason || null, ...(appeal !== undefined ? { appeal } : {}) });
const shapeAppeal = (a) => (a ? { id: a.id, status: a.status, createdAt: a.created_at, decidedAt: a.decided_at, note: a.status === 'open' ? null : a.note } : null);

// The member's own view (settings + lock banner).
async function mine(userId, now = new Date()) {
  const rows = (await pool().query('SELECT * FROM strikes WHERE user_id = $1 ORDER BY id DESC LIMIT 50', [userId])).rows;
  const appeals = (await pool().query('SELECT * FROM appeals WHERE user_id = $1 ORDER BY id DESC', [userId])).rows;
  const byStrike = new Map(); for (const a of appeals) if (a.strike_id && !byStrike.has(a.strike_id)) byStrike.set(a.strike_id, a);
  const u = (await pool().query('SELECT locked_until FROM users WHERE id = $1', [userId])).rows[0];
  const active = rows.filter((s) => !s.removed_at && new Date(s.expires_at) > now);
  return {
    activeCount: active.length, lockedUntil: u?.locked_until && new Date(u.locked_until) > now ? u.locked_until : null,
    strikes: rows.map((s) => shapeStrike(s, shapeAppeal(byStrike.get(s.id)))).map((s) => ({ ...s, active: !s.removed && new Date(s.expiresAt) > now })),
    rules: { strikeDays: STRIKE_DAYS, lockDays: LOCK_DAYS }
  };
}

// ---------- Appeals ----------
const cleanMsg = (m) => {
  const t = String(m || '').replace(/\r\n?/g, '\n').trim().slice(0, APPEAL_MAX);
  if (t.length < 5) throw fail('Tell us briefly why the decision should change (at least a few words).');
  return t;
};
async function appealStrike(userId, strikeId, message) {
  const s = (await pool().query('SELECT * FROM strikes WHERE id = $1 AND user_id = $2', [strikeId, userId])).rows[0];
  if (!s) throw fail('No such strike on your account.', 404);
  if (s.removed_at) throw fail('That strike was already removed.', 409);
  const open = (await pool().query("SELECT id FROM appeals WHERE strike_id = $1 AND status = 'open'", [strikeId])).rows[0];
  if (open) throw fail('You already appealed this strike. We review every appeal; you\'ll get an email and a notification.', 409);
  const a = (await pool().query("INSERT INTO appeals (user_id, strike_id, kind, message) VALUES ($1, $2, 'strike', $3) RETURNING *", [userId, strikeId, cleanMsg(message)])).rows[0];
  console.log(JSON.stringify({ event: 'appeal', appeal: a.id, userId, strikeId }));
  return shapeAppeal(a);
}
// A banned account (no session) appeals with the signed token from its failed login.
async function appealBan(token, message) {
  const userId = bans.verifyReinstateToken(token);
  if (!userId) throw fail('This appeal link expired. Log in again to get a new one.', 401);
  const u = await bans.status(userId);
  if (!u || !u.is_banned) throw fail("This account isn't banned. Log in normally.", 409);
  const open = (await pool().query("SELECT id FROM appeals WHERE user_id = $1 AND kind = 'ban' AND status = 'open'", [userId])).rows[0];
  if (open) throw fail('You already appealed this ban. We review every appeal and will email you.', 409);
  const strike = (await pool().query("SELECT id FROM strikes WHERE user_id = $1 AND action = 'ban' AND removed_at IS NULL ORDER BY id DESC LIMIT 1", [userId])).rows[0];
  const a = (await pool().query("INSERT INTO appeals (user_id, strike_id, kind, message) VALUES ($1, $2, 'ban', $3) RETURNING *", [userId, strike?.id || null, cleanMsg(message)])).rows[0];
  console.log(JSON.stringify({ event: 'appeal', appeal: a.id, userId, kind: 'ban' }));
  return shapeAppeal(a);
}

// Refund a reinstatement fee paid after `since` (an overturned ban). Returns a short status for the admin note.
async function refundReinstatement(userId, since) {
  const p = (await pool().query("SELECT * FROM payments WHERE user_id = $1 AND kind = 'reinstate' AND created_at >= $2 ORDER BY id DESC LIMIT 1", [userId, since || new Date(0)])).rows[0];
  if (!p) return null;
  const s = hooks.stripe();
  const paused = await paymentsPause.isPaused();
  const note = `Refund owed: $${(p.amount_cents / 100).toFixed(2)} reinstatement (payment ${p.stripe_session_id}).`;
  if (paused || !s.enabled || !s.client) {
    console.error(JSON.stringify({ event: 'reinstate-refund-owed', userId, payment: p.id, amountCents: p.amount_cents, why: paused ? 'payments paused' : 'payments off' }));
    return `${note} Payments are ${paused ? 'paused' : 'off'}: refund it by hand when the payment provider is available.`;
  }
  try {
    let pi = p.payment_ref && p.payment_ref.startsWith('pi_') ? p.payment_ref : null;
    if (!pi) {
      const sess = await s.client.checkout.sessions.retrieve(p.stripe_session_id, { expand: ['invoice'] });
      pi = sess.payment_intent || sess.invoice?.payment_intent || null;
      if (pi && typeof pi === 'object') pi = pi.id;
    }
    if (!pi) throw new Error('no payment intent found');
    await s.client.refunds.create({ payment_intent: pi });
    console.log(JSON.stringify({ event: 'reinstate-refunded', userId, payment: p.id }));
    return `Account restoration fee of $${(p.amount_cents / 100).toFixed(2)} refunded.`;
  } catch (e) {
    console.error(JSON.stringify({ event: 'reinstate-refund-owed', userId, payment: p.id, error: e.message }));
    return `${note} Automatic refund failed (${e.message}); refund it by hand.`;
  }
}

async function decideAppeal(appealId, { upheld, note = '', by = null, now = new Date() }) {
  const a = (await pool().query('SELECT * FROM appeals WHERE id = $1', [appealId])).rows[0];
  if (!a) throw fail('No such appeal.', 404);
  if (a.status !== 'open') throw fail('This appeal was already decided.', 409);
  note = String(note || '').trim().slice(0, 500);
  const notes = [];
  if (upheld) {
    const strike = a.strike_id ? (await pool().query('SELECT * FROM strikes WHERE id = $1', [a.strike_id])).rows[0] : null;
    if (strike && !strike.removed_at) await pool().query("UPDATE strikes SET removed_at = $2, removed_reason = 'appeal upheld' WHERE id = $1", [strike.id, now]);
    const active = await activeStrikes(a.user_id, now);
    // A lock stands only while 2+ strikes are still active.
    if (active.length < 2) { await pool().query('UPDATE users SET locked_until = NULL, lock_reason = NULL WHERE id = $1', [a.user_id]); lockedIds.delete(a.user_id); }
    const banRelated = a.kind === 'ban' || strike?.action === 'ban';
    if (banRelated) {
      const st = await bans.status(a.user_id);
      if (st?.is_banned) { await bans.unban(a.user_id); notes.push('Ban reversed.'); }
      const r = await refundReinstatement(a.user_id, strike?.created_at || null);
      if (r) notes.push(r);
    }
  }
  const finalNote = [note, ...notes].filter(Boolean).join(' ');
  await pool().query('UPDATE appeals SET status = $2, decided_at = $3, decided_by = $4, note = $5 WHERE id = $1', [appealId, upheld ? 'upheld' : 'denied', now, by, finalNote || null]);
  console.log(JSON.stringify({ event: 'appeal-decided', appeal: appealId, upheld: !!upheld, by }));
  await notifications.notify(a.user_id, 'appeal', { text: upheld ? 'Your appeal was accepted: the strike was removed.' : 'Your appeal was reviewed: the decision stands.', link: '/?account=strikes' }).catch(() => {});
  const u = await emailOf(a.user_id);
  if (u.email) await mailer.sendAppealDecision(u.email, u.username, { upheld: !!upheld, note }).catch(() => {});
  return { id: appealId, status: upheld ? 'upheld' : 'denied', note: finalNote || null };
}

// ---------- Admin: report queue ----------
async function reportQueue({ status = 'open', limit = 100 } = {}) {
  const r = await pool().query(
    `SELECT r.id, r.reason, r.created_at, r.status, r.reported, rp.username AS reporter_name, rd.username AS reported_name, rd.is_banned
     FROM reports r LEFT JOIN users rp ON rp.id = r.reporter LEFT JOIN users rd ON rd.id = r.reported
     WHERE r.status = $1 AND r.reported IS NOT NULL ORDER BY r.id DESC LIMIT $2`, [status, Math.min(200, limit)]);
  const ids = [...new Set(r.rows.map((x) => x.reported))];
  const counts = new Map();
  for (const id of ids) counts.set(id, (await activeStrikes(id)).length);
  return r.rows.map((x) => ({ id: x.id, reason: x.reason, at: x.created_at, status: x.status, reporter: x.reporter_name, reported: x.reported_name,
    reportedBanned: !!x.is_banned, activeStrikes: counts.get(x.reported) || 0 }));
}
async function upholdReport(reportId, { by, reason, now = new Date() } = {}) {
  const r = (await pool().query('SELECT * FROM reports WHERE id = $1', [reportId])).rows[0];
  if (!r) throw fail('No such report.', 404);
  if (r.status !== 'open') throw fail('This report was already reviewed.', 409);
  if (!r.reported) throw fail('This report has no reported account.', 400);
  const st = await bans.status(r.reported);
  if (st?.is_banned) throw fail('That account is already banned.', 409);
  const upd = await pool().query("UPDATE reports SET status = 'upheld', reviewed_by = $2, reviewed_at = $3 WHERE id = $1 AND status = 'open'", [reportId, by, now]);
  if (!upd.rowCount) throw fail('This report was already reviewed.', 409);
  // Other open reports about the same person from the same moment are covered by this review; leave them for the admin.
  return issueStrike(r.reported, { reportId, reason: String(reason || r.reason || '').replace(/^\[[a-z ]+\]\s*/i, ''), by, now });
}
async function dismissReport(reportId, { by, now = new Date() } = {}) {
  const upd = await pool().query("UPDATE reports SET status = 'dismissed', reviewed_by = $2, reviewed_at = $3 WHERE id = $1 AND status = 'open'", [reportId, by, now]);
  if (!upd.rowCount) throw fail('No open report with that id.', 404);
  return { id: reportId, status: 'dismissed' };
}
async function appealQueue({ status = 'open' } = {}) {
  const r = await pool().query(
    `SELECT a.*, u.username, u.is_banned, s.level, s.action, s.reason AS strike_reason FROM appeals a JOIN users u ON u.id = a.user_id
     LEFT JOIN strikes s ON s.id = a.strike_id WHERE a.status = $1 ORDER BY a.id LIMIT 100`, [status]);
  return r.rows.map((a) => ({ id: a.id, username: a.username, kind: a.kind, message: a.message, createdAt: a.created_at, status: a.status, note: a.note,
    banned: !!a.is_banned, strike: a.strike_id ? { id: a.strike_id, level: a.level, action: a.action, reason: a.strike_reason } : null }));
}

function mount(app, { requireUser, requireAdmin, needDb, limited, clientIp }) {
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (!e.status) console.error('strikes error:', e.message); res.status(e.status || 400).json({ error: e.message, ...(e.extra || {}) }); } };
  const noStore = (res) => res.setHeader('Cache-Control', 'no-store');
  const id = (req) => parseInt(req.params.id, 10) || 0;
  app.get('/api/strikes', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json(await mine(req.user.id)); }));
  app.post('/api/appeals', needDb, requireUser, wrap(async (req, res) => {
    if (limited('appeal:' + req.user.id, 10, DAY)) throw fail('Too many appeals today. Try again tomorrow.', 429);
    res.json(await appealStrike(req.user.id, parseInt(req.body?.strikeId, 10) || 0, req.body?.message));
  }));
  app.post('/api/appeals/ban', needDb, wrap(async (req, res) => {
    if (limited('appeal-ip:' + clientIp(req), 10, DAY)) throw fail('Too many appeals from here today.', 429);
    res.json(await appealBan(req.body?.token, req.body?.message));
  }));
  app.get('/api/admin/reports', needDb, requireAdmin, wrap(async (req, res) => { noStore(res); res.json({ reports: await reportQueue({ status: String(req.query.status || 'open') }) }); }));
  app.post('/api/admin/reports/:id/uphold', needDb, requireAdmin, wrap(async (req, res) => res.json(await upholdReport(id(req), { by: req.user.id, reason: req.body?.reason }))));
  app.post('/api/admin/reports/:id/dismiss', needDb, requireAdmin, wrap(async (req, res) => res.json(await dismissReport(id(req), { by: req.user.id }))));
  app.get('/api/admin/appeals', needDb, requireAdmin, wrap(async (req, res) => { noStore(res); res.json({ appeals: await appealQueue({ status: String(req.query.status || 'open') }) }); }));
  app.post('/api/admin/appeals/:id/:action(uphold|deny)', needDb, requireAdmin, wrap(async (req, res) =>
    res.json(await decideAppeal(id(req), { upheld: req.params.action === 'uphold', note: req.body?.note, by: req.user.id }))));
}

module.exports = { STRIKE_DAYS, LOCK_DAYS, configure, loadLocks, guard, isLocked, anyLocked, LOCK_ALLOW, issueStrike, activeStrikes, mine,
  appealStrike, appealBan, decideAppeal, reportQueue, upholdReport, dismissReport, appealQueue, mount };
