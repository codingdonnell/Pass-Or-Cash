// Join anniversaries (2026-12-31). Every player's sign-up time is users.created_at (TIMESTAMPTZ NOT NULL DEFAULT now(),
// there since the first version of the users table, never changed after sign-up). On the same month/day in New York
// time, one or more years later, the player gets one bell notification per year (users.last_anniversary_year makes it
// idempotent, even with several server instances) and a "🎉 N-year anniversary" badge on their profile that day.
// Feb 29 joiners celebrate on Feb 28 in years without a Feb 29. No tokens, rewards or money of any kind.
const db = require('./db');
const pool = () => db.pool;
const TZ = 'America/New_York';
const DAY = 86400000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const fmtParts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric' });
// Calendar date { y, m (1-12), d } of an instant in New York.
function nyDate(t) {
  const o = {};
  for (const p of fmtParts.formatToParts(new Date(t))) if (p.type !== 'literal') o[p.type] = parseInt(p.value, 10);
  return { y: o.year, m: o.month, d: o.day };
}
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
// The day a join date is celebrated in a given year (Feb 29 → Feb 28 in non-leap years).
function celebrationDay(join, year) {
  return join.m === 2 && join.d === 29 && !isLeap(year) ? { y: year, m: 2, d: 28 } : { y: year, m: join.m, d: join.d };
}
const sameDay = (a, b) => a.y === b.y && a.m === b.m && a.d === b.d;
const joinedLabel = (j) => `${MONTHS[j.m - 1]} ${j.d}, ${j.y}`; // "March 5, 2025"
const sinceLabel = (j) => `${MONTHS[j.m - 1]} ${j.y}`;          // "March 2025"

// { years, today } for a player on `now`: today is true only on the celebration day, one or more years after joining.
function info(joinedAt, now = new Date()) {
  const j = nyDate(joinedAt), t = nyDate(now);
  const years = t.y - j.y;
  const today = years >= 1 && sameDay(t, celebrationDay(j, t.y));
  return { years: today ? years : Math.max(0, years - (t.m < j.m || (t.m === j.m && t.d < j.d) ? 1 : 0)), today, memberSince: sinceLabel(j), joinedOn: joinedLabel(j) };
}
// The next celebration (today included) for a join date: { date: {y,m,d}, years, inDays }.
function next(joinedAt, now = new Date()) {
  const j = nyDate(joinedAt), t = nyDate(now);
  const utc = (x) => Date.UTC(x.y, x.m - 1, x.d);
  for (let y = Math.max(t.y, j.y + 1); ; y++) {
    const c = celebrationDay(j, y);
    if (utc(c) >= utc(t)) return { date: c, years: y - j.y, inDays: Math.round((utc(c) - utc(t)) / DAY) };
  }
}
const message = (years, joinedAt) =>
  `Happy ${years}-year Pass or Cash anniversary! 🎉 Thanks for being here since ${joinedLabel(nyDate(joinedAt))}.`;

// Daily check (run hourly from server.js so it lands soon after midnight New York; safe to run any number of times).
async function runJobs({ notifications, now = new Date() } = {}) {
  const out = { celebrated: 0 };
  if (!db.enabled) return out;
  const t = nyDate(now);
  const rows = (await pool().query(
    'SELECT id, username, created_at FROM users WHERE NOT is_banned AND (last_anniversary_year IS NULL OR last_anniversary_year < $1)', [t.y])).rows;
  for (const u of rows) {
    const a = info(u.created_at, now);
    if (!a.today) continue;
    // Claim this year first (atomic), so a second run or a second server never sends it twice.
    const claim = await pool().query(
      'UPDATE users SET last_anniversary_year = $2 WHERE id = $1 AND (last_anniversary_year IS NULL OR last_anniversary_year < $2) RETURNING id', [u.id, t.y]);
    if (!claim.rows.length) continue;
    out.celebrated++;
    if (notifications) await notifications.notify(u.id, 'anniversary', { text: message(a.years, u.created_at), link: '/u/' + encodeURIComponent(u.username), dedupe: `anniversary-${t.y}`, dedupeHours: 24 * 300 });
  }
  return out;
}

// Admin: anniversaries in the next `days` days (today included), soonest first.
async function upcoming(days = 30, now = new Date()) {
  const rows = (await pool().query('SELECT username, created_at FROM users WHERE NOT is_banned ORDER BY id')).rows;
  return rows.map((u) => ({ u, n: next(u.created_at, now) }))
    .filter((x) => x.n.inDays <= days)
    .sort((a, b) => a.n.inDays - b.n.inDays || a.u.username.localeCompare(b.u.username))
    .map(({ u, n }) => ({ username: u.username, joined: u.created_at, joinedOn: joinedLabel(nyDate(u.created_at)), years: n.years,
      date: `${n.date.y}-${String(n.date.m).padStart(2, '0')}-${String(n.date.d).padStart(2, '0')}`, inDays: n.inDays }));
}

function mount(app, { requireAdmin, needDb }) {
  app.get('/api/admin/anniversaries', needDb, requireAdmin, async (req, res) => {
    try { res.setHeader('Cache-Control', 'no-store'); res.json({ upcoming: await upcoming(30) }); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });
}

module.exports = { TZ, nyDate, isLeap, celebrationDay, info, next, message, runJobs, upcoming, mount };
