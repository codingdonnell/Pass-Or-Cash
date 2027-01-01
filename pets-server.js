// Pass or Cash Pets: server save for signed-in players + "your pet needs you" alerts.
// - GET /api/pets: the player's save with every pet decayed to now (pets-sim.js, the same code the browser runs). It
//   also counts as a visit (pet_saves.last_visit_at), which is what "misses you" alerts measure.
// - PUT /api/pets: store the save (cleaned by PetSim.sanitizeSave: known keys, clamped numbers, clean names).
// - runAlerts(): every 15 minutes, decays each pet on the server and sends one bell notice (+ Web Push when allowed) per
//   pet for what it needs: hungry, needs a bath, sick, sleepy, or lonely. Each need has its own cooldown per pet
//   (6 hours; lonely 24 hours), claimed atomically in pet_alerts so a second run or a second server never sends it twice.
//   Nothing is sent in quiet hours (10 PM–8 AM New York time) or when the player turned "Pet care alerts" off in the bell.
// Coins in Pets are pretend in-game coins: no real money, no Pass or Cash tokens, nothing to buy or cash out.
const db = require('./db');
const PetSim = require('./pets-sim');
const pool = () => db.pool;
const TZ = 'America/New_York';
const HOUR = 3600000;
const COOLDOWN_H = { hungry: 6, dirty: 6, sick: 6, tired: 6, lonely: 24 };
const QUIET = { from: 22, to: 8 }; // 10 PM – 8 AM New York time
const MAX_PER_USER_RUN = 3;
const NEED_ORDER = ['sick', 'hungry', 'dirty', 'tired', 'lonely'];

const hourFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' });
const nyHour = (t) => parseInt(hourFmt.format(new Date(t)), 10) % 24;
const isQuiet = (t) => { const h = nyHour(t); return h >= QUIET.from || h < QUIET.to; };

function parseSave(text, now) {
  let raw = null;
  try { raw = JSON.parse(text || 'null'); } catch { raw = null; }
  return raw ? PetSim.sanitizeSave(raw, now) : null;
}

// The alert text for one pet and the needs it is being alerted for (already in NEED_ORDER).
function message(name, list, { now = Date.now(), lastVisit = null } = {}) {
  const days = lastVisit ? Math.max(1, Math.floor((now - lastVisit) / (24 * HOUR))) : 1;
  const since = `it's been ${days} day${days === 1 ? '' : 's'}`;
  if (list.length === 1) {
    switch (list[0]) {
      case 'hungry': return `${name} is hungry!`;
      case 'dirty': return `${name} needs a bath 🛁`;
      case 'sick': return `${name} isn't feeling well 🤒 A vet visit will help.`;
      case 'tired': return `${name} is sleepy 😴 Time for lights out.`;
      case 'lonely': return `${name} misses you — ${since}`;
    }
  }
  const WANT = { hungry: 'food', dirty: 'a bath', sick: 'a vet visit', tired: 'a nap', lonely: 'a visit' };
  const w = list.map((n) => WANT[n]);
  const joined = w.length === 2 ? `${w[0]} and ${w[1]}` : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`;
  return `${name} needs you: ${joined}${list.includes('lonely') ? ` — ${since}` : ''}`;
}

// Claim one (user, pet, need) alert if its cooldown has passed. True for exactly one caller per window.
async function claim(userId, petId, need, now) {
  const cutoff = new Date(now - (COOLDOWN_H[need] || 6) * HOUR);
  const up = await pool().query('UPDATE pet_alerts SET last_at = $4 WHERE user_id = $1 AND pet_id = $2 AND need = $3 AND last_at <= $5 RETURNING user_id',
    [userId, petId, need, new Date(now), cutoff]);
  if (up.rows.length) return true;
  const has = await pool().query('SELECT 1 FROM pet_alerts WHERE user_id = $1 AND pet_id = $2 AND need = $3', [userId, petId, need]);
  if (has.rows.length) return false;
  try { await pool().query('INSERT INTO pet_alerts (user_id, pet_id, need, last_at) VALUES ($1,$2,$3,$4)', [userId, petId, need, new Date(now)]); return true; }
  catch { return false; } // another run inserted it first
}

// The periodic check. Safe to run any number of times and on several servers at once.
async function runAlerts({ notifications, now = Date.now() } = {}) {
  const out = { checked: 0, sent: 0, quiet: false };
  if (!db.enabled) return out;
  now = +now;
  if (isQuiet(now)) { out.quiet = true; return out; }
  const rows = (await pool().query(
    'SELECT s.user_id, s.data, s.last_visit_at FROM pet_saves s JOIN users u ON u.id = s.user_id WHERE NOT u.is_banned ORDER BY s.user_id')).rows;
  for (const r of rows) {
    const save = parseSave(r.data, now);
    if (!save || !save.pets.length) continue;
    out.checked++;
    if (notifications?.prefsOf) {
      const pr = (await notifications.prefsOf(r.user_id)).pets;
      if (pr && !pr.app && !pr.push) continue; // opted out: nothing claimed, nothing sent
    }
    const lastVisit = r.last_visit_at ? new Date(r.last_visit_at).getTime() : null;
    let sent = 0;
    for (const p of save.pets) {
      if (sent >= MAX_PER_USER_RUN) break;
      PetSim.catchUp(p, now);
      const want = PetSim.needs(p, { now, lastVisit }).sort((a, b) => NEED_ORDER.indexOf(a) - NEED_ORDER.indexOf(b));
      const got = [];
      for (const n of want) if (await claim(r.user_id, p.id, n, now)) got.push(n);
      if (!got.length) continue;
      sent++; out.sent++;
      if (notifications) await notifications.notify(r.user_id, 'pet_care', { text: message(p.name, got, { now, lastVisit }), link: '/pets?pet=' + encodeURIComponent(p.id) });
    }
  }
  return out;
}

async function load(userId, now = Date.now()) {
  const r = await pool().query('SELECT data, last_visit_at FROM pet_saves WHERE user_id = $1', [userId]);
  if (!r.rows.length) return null;
  const save = parseSave(r.rows[0].data, now);
  if (save) for (const p of save.pets) PetSim.catchUp(p, now);
  return save;
}
async function store(userId, save, now = Date.now()) {
  const clean = PetSim.sanitizeSave(save, now);
  clean.updatedAt = now;
  const data = JSON.stringify(clean);
  const up = await pool().query('UPDATE pet_saves SET data = $2, updated_at = $3, last_visit_at = $3 WHERE user_id = $1 RETURNING user_id', [userId, data, new Date(now)]);
  if (!up.rows.length) {
    try { await pool().query('INSERT INTO pet_saves (user_id, data, updated_at, last_visit_at) VALUES ($1,$2,$3,$3)', [userId, data, new Date(now)]); }
    catch { await pool().query('UPDATE pet_saves SET data = $2, updated_at = $3, last_visit_at = $3 WHERE user_id = $1', [userId, data, new Date(now)]); }
  }
  return clean;
}

function mount(app, { requireUser, needDb, limited }) {
  const noStore = (res) => res.setHeader('Cache-Control', 'no-store');
  app.get('/api/pets', needDb, requireUser, async (req, res) => {
    try {
      noStore(res);
      const now = Date.now();
      const save = await load(req.user.id, now);
      if (save) await pool().query('UPDATE pet_saves SET last_visit_at = $2 WHERE user_id = $1', [req.user.id, new Date(now)]);
      res.json({ save, serverNow: now, username: req.user.username });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  app.put('/api/pets', needDb, requireUser, async (req, res) => {
    try {
      noStore(res);
      if (limited && limited('pets-save:' + req.user.id, 240, 10 * 60000)) return res.status(429).json({ error: 'Saving too fast, try again in a minute.' });
      const save = req.body && req.body.save;
      if (!save || typeof save !== 'object') return res.status(400).json({ error: 'Nothing to save.' });
      const clean = await store(req.user.id, save);
      res.json({ ok: true, savedAt: clean.updatedAt });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
}

module.exports = { TZ, COOLDOWN_H, QUIET, nyHour, isQuiet, message, claim, runAlerts, load, store, mount };
