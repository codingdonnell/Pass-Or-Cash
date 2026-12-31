// "Payments paused" mode: a switch that turns off every card payment (Stripe Checkout) without a deploy.
//
// - Stored in app_settings (key payments_paused, value '1' or '0'); the owner flips it on /admin.
// - No row yet → the PAYMENTS_PAUSED env var decides ('0' / 'false' / 'off' = not paused; unset or anything else = paused).
// - While paused, every endpoint that would create a Stripe Checkout session answers 503 with MESSAGE and
//   paymentsPaused: true, before any session is made. Free join, logins, existing members, earned / reward tokens,
//   tips and token-priced features (fan subs, pay-to-unlock) keep working. Webhooks, the billing portal and the
//   $1.99 renewals are untouched.
const db = require('./db');

const KEY = 'payments_paused';
const MESSAGE = 'Card payments are briefly paused while we finish a routine payment-provider review. You can still join free and use the app; paid memberships and token packs will be back soon.';
// Every route that starts a card payment (Stripe Checkout).
const PAID_PATHS = new Set([
  '/api/checkout/join', '/api/checkout/tokens', '/api/checkout/reinstate', '/api/checkout/gift',
  '/api/shop/checkout', '/api/ads/boost/checkout', '/api/advertise/checkout'
]);
const CACHE_MS = 5000;
let cache = { at: 0, value: null };

function envDefault() {
  const v = String(process.env.PAYMENTS_PAUSED ?? '1').trim().toLowerCase();
  return !['0', 'false', 'off', 'no'].includes(v);
}

async function readRow() {
  if (!db.enabled || !db.pool) return null;
  const r = await db.pool.query('SELECT value FROM app_settings WHERE key = $1', [KEY]);
  return r.rows[0] ? r.rows[0].value === '1' : null;
}

// { paused, source: 'admin' | 'env' }
async function state() {
  if (cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  let row = null;
  try { row = await readRow(); } catch (e) { console.error('payments pause read failed:', e.message); }
  const value = row === null ? { paused: envDefault(), source: 'env' } : { paused: row, source: 'admin' };
  cache = { at: Date.now(), value };
  return value;
}
const isPaused = async () => (await state()).paused;

async function setPaused(on, by) {
  const v = on ? '1' : '0';
  await db.pool.query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [KEY, v]);
  cache = { at: Date.now(), value: { paused: !!on, source: 'admin' } };
  console.log(JSON.stringify({ event: 'payments-paused', at: new Date().toISOString(), paused: !!on, by: by || null }));
  return cache.value;
}
function clearCache() { cache = { at: 0, value: null }; }

// Express middleware: blocks the paid paths while paused. Mount after the JSON parser, before the routes.
function guard() {
  return async (req, res, next) => {
    if (req.method !== 'POST' || !PAID_PATHS.has(req.path)) return next();
    if (!(await isPaused())) return next();
    res.setHeader('Cache-Control', 'no-store');
    res.status(503).json({ error: MESSAGE, paymentsPaused: true });
  };
}

function mount(app, { requireAdmin, needDb }) {
  app.get('/api/payments/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const s = await state();
    res.json({ paused: s.paused, message: s.paused ? MESSAGE : null });
  });
  app.get('/api/admin/payments-paused', needDb, requireAdmin, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    clearCache();
    const s = await state();
    res.json({ ...s, envDefault: envDefault(), message: MESSAGE });
  });
  app.post('/api/admin/payments-paused', needDb, requireAdmin, async (req, res) => {
    const on = req.body?.paused;
    if (typeof on !== 'boolean') return res.status(400).json({ error: 'Send { paused: true } or { paused: false }.' });
    try { res.json({ ...(await setPaused(on, req.user?.username)), envDefault: envDefault(), message: MESSAGE }); }
    catch (e) { console.error('payments pause save failed:', e.message); res.status(500).json({ error: 'Could not save the setting.' }); }
  });
}

module.exports = { KEY, MESSAGE, PAID_PATHS, envDefault, state, isPaused, setPaused, clearCache, guard, mount };
