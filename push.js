// Web Push (wave 1): notifications on phones/desktops that installed the app or allowed alerts, through the existing
// service worker (sw.js). Keys (VAPID): VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY from the environment when both are set;
// otherwise generated once at first boot with the web-push library and kept in the database (app_settings), so every
// restart and every instance uses the same pair. The private key is never logged or sent anywhere.
const db = require('./db');
let webpush = null;
try { webpush = require('web-push'); } catch { webpush = null; }

const SUBJECT = process.env.VAPID_SUBJECT || 'https://passorcash.com';
const MAX_SUBS_PER_USER = 10;
const state = { enabled: false, publicKey: null, source: null };
// Tests swap deps.send for a stub (no network).
const deps = { send: (sub, payload, opts) => webpush.sendNotification(sub, payload, opts) };

async function setting(key) {
  const r = await db.pool.query('SELECT value FROM app_settings WHERE key = $1', [key]);
  return r.rows[0]?.value || null;
}
async function init() {
  if (!db.enabled || !webpush) { state.enabled = false; return state; }
  let pub = String(process.env.VAPID_PUBLIC_KEY || '').trim(), priv = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  let source = 'env';
  if (!pub || !priv) {
    pub = await setting('vapid_public'); priv = await setting('vapid_private');
    source = 'database';
    if (!pub || !priv) {
      const k = webpush.generateVAPIDKeys();
      // ON CONFLICT DO NOTHING + re-read: two instances booting at once still end up with one pair.
      await db.pool.query("INSERT INTO app_settings (key, value) VALUES ('vapid_private', $1) ON CONFLICT (key) DO NOTHING", [k.privateKey]);
      await db.pool.query("INSERT INTO app_settings (key, value) VALUES ('vapid_public', $1) ON CONFLICT (key) DO NOTHING", [k.publicKey]);
      pub = await setting('vapid_public'); priv = await setting('vapid_private');
      source = 'generated';
    }
  }
  try {
    webpush.setVapidDetails(SUBJECT, pub, priv);
    Object.assign(state, { enabled: true, publicKey: pub, source });
    console.log(`Web Push on: VAPID keys ${source === 'env' ? 'from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY' : source === 'generated' ? 'generated now and saved in database settings (app_settings)' : 'from database settings (app_settings)'}.`);
  } catch (e) {
    Object.assign(state, { enabled: false, publicKey: null, source: null });
    console.error('Web Push off: the VAPID keys are not valid.'); // never prints the keys
  }
  return state;
}

function cleanSub(sub) {
  const endpoint = String(sub?.endpoint || '');
  let u; try { u = new URL(endpoint); } catch { throw new Error('That push subscription is not valid.'); }
  if (u.protocol !== 'https:' || endpoint.length > 1000) throw new Error('That push subscription is not valid.');
  const p256dh = String(sub?.keys?.p256dh || ''), auth = String(sub?.keys?.auth || '');
  if (!/^[A-Za-z0-9_=-]{20,200}$/.test(p256dh) || !/^[A-Za-z0-9_=-]{8,100}$/.test(auth)) throw new Error('That push subscription is not valid.');
  return { endpoint, p256dh, auth };
}
async function subscribe(userId, sub) {
  if (!state.enabled) throw Object.assign(new Error('Push notifications are not available right now.'), { status: 503 });
  const s = cleanSub(sub);
  // One row per browser (endpoint): a browser that switches accounts moves to the new account.
  await db.pool.query('DELETE FROM push_subs WHERE endpoint = $1', [s.endpoint]);
  await db.pool.query('INSERT INTO push_subs (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)', [userId, s.endpoint, s.p256dh, s.auth]);
  const old = await db.pool.query('SELECT id FROM push_subs WHERE user_id = $1 ORDER BY id DESC', [userId]);
  for (const x of old.rows.slice(MAX_SUBS_PER_USER)) await db.pool.query('DELETE FROM push_subs WHERE id = $1', [x.id]);
  return { subscribed: true };
}
async function unsubscribe(userId, endpoint) {
  const r = await db.pool.query('DELETE FROM push_subs WHERE user_id = $1 AND endpoint = $2', [userId, String(endpoint || '')]);
  return { removed: r.rowCount > 0 };
}
async function count(userId) {
  return (await db.pool.query('SELECT count(*)::int AS n FROM push_subs WHERE user_id = $1', [userId])).rows[0].n;
}
// payload: { title, body, url, tag }. Expired subscriptions (404 / 410) are removed.
async function send(userId, payload) {
  if (!state.enabled) return 0;
  const subs = (await db.pool.query('SELECT id, endpoint, p256dh, auth FROM push_subs WHERE user_id = $1', [userId])).rows;
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await deps.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: 'normal' });
      sent++;
    } catch (e) {
      if (e && (e.statusCode === 404 || e.statusCode === 410)) await db.pool.query('DELETE FROM push_subs WHERE id = $1', [s.id]).catch(() => {});
    }
  }));
  return sent;
}

module.exports = { init, subscribe, unsubscribe, send, count, state, deps, cleanSub };
