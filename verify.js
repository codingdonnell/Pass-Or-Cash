// Verified badges (wave 3). An admin grants or revokes the ✓ at /admin; players can ask for it with links to their
// socials and a reason. The badge shows next to $username everywhere (the page decorates names from GET /api/verified).
const db = require('./db');
const pool = () => db.pool;

const REASON_MAX = 500, LINKS_MAX = 5, LINK_MAX = 200;
const RETRY_DAYS = 7; // after a denied request
const err = (m, status = 400) => Object.assign(new Error(m), { status });

function cleanLinks(list) {
  const arr = Array.isArray(list) ? list : String(list || '').split(/[\n,\s]+/);
  const out = [];
  for (let l of arr) {
    l = String(l || '').trim();
    if (!l) continue;
    if (!/^https?:\/\//i.test(l)) l = 'https://' + l;
    let u; try { u = new URL(l); } catch { throw err(`"${l.slice(0, 60)}" isn't a link.`); }
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw err(`"${l.slice(0, 60)}" isn't a link.`);
    if (u.href.length > LINK_MAX) throw err(`Links can be up to ${LINK_MAX} characters.`);
    if (!out.includes(u.href)) out.push(u.href);
  }
  if (!out.length) throw err('Add at least one link to your socials or website.');
  if (out.length > LINKS_MAX) throw err(`Up to ${LINKS_MAX} links.`);
  return out;
}

let cache = { at: 0, names: [] };
async function verifiedNames() {
  if (Date.now() - cache.at < 30000) return cache.names;
  const r = await pool().query('SELECT username FROM users WHERE verified AND NOT is_banned ORDER BY username LIMIT 5000');
  cache = { at: Date.now(), names: r.rows.map((x) => x.username) };
  return cache.names;
}
const bust = () => { cache.at = 0; };

async function status(userId) {
  const u = (await pool().query('SELECT verified, verified_at FROM users WHERE id = $1', [userId])).rows[0];
  const req = (await pool().query('SELECT id, status, links, reason, note, created_at, decided_at FROM verification_requests WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [userId])).rows[0];
  let links = []; try { links = JSON.parse(req?.links || '[]'); } catch {}
  return { verified: !!u?.verified, verifiedAt: u?.verified_at || null,
    request: req ? { id: req.id, status: req.status, links, reason: req.reason, note: req.note || null, createdAt: req.created_at, decidedAt: req.decided_at } : null };
}
async function request(userId, { links, reason } = {}) {
  const st = await status(userId);
  if (st.verified) throw err("You're already verified.", 409);
  if (st.request?.status === 'pending') throw err('Your request is already waiting for review.', 409);
  if (st.request?.status === 'denied' && Date.now() - new Date(st.request.decidedAt).getTime() < RETRY_DAYS * 864e5) {
    throw err(`You can ask again ${RETRY_DAYS} days after a denied request.`, 429);
  }
  const l = cleanLinks(links);
  const why = String(reason || '').trim();
  if (why.length < 10) throw err('Tell us in a sentence why you should be verified.');
  if (why.length > REASON_MAX) throw err(`Keep the reason under ${REASON_MAX} characters.`);
  await pool().query('INSERT INTO verification_requests (user_id, links, reason) VALUES ($1, $2, $3)', [userId, JSON.stringify(l), why]);
  return status(userId);
}

// ---------- Admin ----------
async function pending() {
  const r = await pool().query(`SELECT v.id, v.links, v.reason, v.created_at, u.id AS uid, u.username, u.created_at AS joined
    FROM verification_requests v JOIN users u ON u.id = v.user_id WHERE v.status = 'pending' AND NOT u.is_banned ORDER BY v.id LIMIT 200`);
  const out = [];
  for (const x of r.rows) {
    let links = []; try { links = JSON.parse(x.links); } catch {}
    const followers = (await pool().query("SELECT count(*)::int AS n FROM follows WHERE followee_id = $1 AND status = 'active'", [x.uid])).rows[0].n;
    out.push({ id: x.id, username: x.username, links, reason: x.reason, at: x.created_at, joined: x.joined, followers });
  }
  return out;
}
async function setVerified(userId, on) {
  await pool().query('UPDATE users SET verified = $2, verified_at = $3 WHERE id = $1', [userId, !!on, on ? new Date() : null]);
  if (on) await pool().query("UPDATE verification_requests SET status = 'approved', decided_at = now() WHERE user_id = $1 AND status = 'pending'", [userId]);
  bust();
  return status(userId);
}
async function decide(requestId, approve, note) {
  const r = (await pool().query("SELECT id, user_id FROM verification_requests WHERE id = $1 AND status = 'pending'", [requestId])).rows[0];
  if (!r) throw err('That request was already handled.', 404);
  if (approve) await setVerified(r.user_id, true);
  else await pool().query("UPDATE verification_requests SET status = 'denied', decided_at = now(), note = $2 WHERE id = $1", [requestId, String(note || '').trim().slice(0, 200) || null]);
  return { id: r.id, userId: r.user_id, approved: !!approve };
}

module.exports = { REASON_MAX, LINKS_MAX, RETRY_DAYS, cleanLinks, verifiedNames, bust, status, request, pending, setVerified, decide };
