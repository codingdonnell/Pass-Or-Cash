// Date-of-birth screen at signup (compliance, 2026-12-31; replaces the bare "I am 18+" checkbox as the age check).
// The form asks for a date of birth without hinting at the cut-off. Under 18 → refused, and that browser's IP can't
// sign up again for 24 hours (so a child can't just try an older date). Only an over-18 flag and the birth year are
// stored (users.over18, users.birth_year); the full date never is.
const MIN_AGE = 18;
const BLOCK_MS = 24 * 60 * 60 * 1000;
const blocked = new Map(); // ip -> until (ms)
setInterval(() => { const n = Date.now(); for (const [k, v] of blocked) if (v <= n) blocked.delete(k); }, 60 * 60 * 1000).unref();

const fail = (msg, extra) => Object.assign(new Error(msg), { status: 400, ...extra });
const UNDERAGE = "Sorry, you can't create a Pass or Cash account. Pass or Cash is only for people 18 and older.";

// Age in whole years on `today` (UTC calendar date).
function ageOn(y, m, d, today = new Date()) {
  const ty = today.getUTCFullYear(), tm = today.getUTCMonth() + 1, td = today.getUTCDate();
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}
function parse(dob) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dob || '').trim());
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return { y, mo, d, t };
}
// Throws for a missing, impossible or under-18 date (and blocks the IP on under-18). Returns { birthYear }.
function check(dob, ip, today = new Date()) {
  const key = String(ip || 'unknown');
  const until = blocked.get(key);
  if (until && until > Date.now()) { const e = new Error(UNDERAGE); e.status = 403; e.underage = true; throw e; }
  const p = parse(dob);
  if (!p) throw fail('Enter your date of birth.');
  if (p.t > today) throw fail('Enter your date of birth.');
  const age = ageOn(p.y, p.mo, p.d, today);
  if (age > 120) throw fail('Enter your real date of birth.');
  if (age < MIN_AGE) {
    blocked.set(key, Date.now() + BLOCK_MS);
    console.log(JSON.stringify({ event: 'signup-underage-blocked', at: new Date().toISOString() })); // no DOB or IP logged
    const e = new Error(UNDERAGE); e.status = 403; e.underage = true; throw e;
  }
  return { birthYear: p.y };
}
const _reset = () => blocked.clear(); // tests

module.exports = { MIN_AGE, check, ageOn, parse, UNDERAGE, _reset };
