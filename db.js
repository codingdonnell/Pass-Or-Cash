// Postgres access + token wallet ledger for Pass or Cash.
const crypto = require('crypto');
const { Pool } = require('pg');

const FEE_BPS = 2000; // 20% platform fee on every token transfer
const SIGNUP_BONUS = 0; // creating an account is free and gives no tokens; tokens come with the $20 join
const JOIN_TOKENS = 50; // credited after the $20 join payment (not cash-out eligible)
const MIN_CASHOUT = 200; // tokens ($20)
const DAILY_BONUS = 15;

const enabled = !!process.env.DATABASE_URL;
const pool = enabled
  ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 5 })
  : null;

async function init() {
  if (!enabled) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      tokens INTEGER NOT NULL DEFAULT 0 CHECK (tokens >= 0),
      earned INTEGER NOT NULL DEFAULT 0 CHECK (earned >= 0),
      is_banned BOOLEAN NOT NULL DEFAULT FALSE,
      last_daily TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS last_daily TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT NOT NULL DEFAULT '🦊';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS accent TEXT NOT NULL DEFAULT 'pink';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS banner TEXT NOT NULL DEFAULT 'sunset';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS headline TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS filters TEXT[] NOT NULL DEFAULT '{}';
    CREATE TABLE IF NOT EXISTS videos (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      caption TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      data BYTEA NOT NULL,
      reports INTEGER NOT NULL DEFAULT 0,
      removed BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS ledger (
      id BIGSERIAL PRIMARY KEY,
      kind TEXT NOT NULL,
      from_user INTEGER REFERENCES users(id),
      to_user INTEGER REFERENCES users(id),
      amount INTEGER NOT NULL,
      fee INTEGER NOT NULL DEFAULT 0,
      net INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS cashouts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      tokens INTEGER NOT NULL,
      usd_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS reports (
      id SERIAL PRIMARY KEY,
      reporter INTEGER REFERENCES users(id),
      reported INTEGER REFERENCES users(id),
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS member_status TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
    CREATE TABLE IF NOT EXISTS payments (
      id SERIAL PRIMARY KEY,
      stripe_session_id TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id),
      kind TEXT NOT NULL,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      tokens INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS migrations (
      name TEXT PRIMARY KEY,
      ran_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await grandfatherMembers();
}

// One-time: everyone who signed up before paid membership existed is grandfathered in as an active member.
async function grandfatherMembers() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("INSERT INTO migrations (name) VALUES ('grandfather_members_2026_12')");
    await client.query("UPDATE users SET member_status = 'active'");
    await client.query('COMMIT');
    return true;
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.code === '23505') return false; // already ran
    throw e;
  } finally { client.release(); }
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

async function signup(username, password) {
  if (!USERNAME_RE.test(username || '')) throw new Error('Username must be 3-20 letters, numbers or _.');
  if (!password || password.length < 8) throw new Error('Password must be at least 8 characters.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      'INSERT INTO users (username, password_hash, tokens) VALUES ($1, $2, 0) RETURNING id',
      [username, hashPassword(password)]
    );
    const id = r.rows[0].id;
    await client.query('COMMIT');
    return createSession(id);
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.code === '23505') throw new Error('That username is taken.');
    throw e;
  } finally { client.release(); }
}

async function login(username, password) {
  const r = await pool.query('SELECT id, password_hash, is_banned FROM users WHERE lower(username) = lower($1)', [username || '']);
  const u = r.rows[0];
  if (!u || !checkPassword(password || '', u.password_hash)) throw new Error('Wrong username or password.');
  if (u.is_banned) throw new Error('This account is suspended.');
  return createSession(u.id);
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query('INSERT INTO sessions (token, user_id) VALUES ($1, $2)', [token, userId]);
  return token;
}
async function logout(token) { if (token) await pool.query('DELETE FROM sessions WHERE token = $1', [token]); }

async function userFromToken(token) {
  if (!enabled || !token) return null;
  const r = await pool.query(
    `SELECT u.id, u.username, u.tokens, u.earned, u.is_banned, u.avatar, u.member_status, u.stripe_customer_id,
            (u.last_daily IS NULL OR u.last_daily < now() - interval '24 hours') AS daily_ready,
            u.last_daily + interval '24 hours' AS daily_next FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.created_at > now() - interval '30 days'`, [token]);
  const u = r.rows[0];
  return u && !u.is_banned ? u : null;
}

async function history(userId) {
  const r = await pool.query(
    `SELECT l.kind, l.amount, l.fee, l.net, l.created_at,
            fu.username AS from_name, tu.username AS to_name, l.from_user, l.to_user
     FROM ledger l LEFT JOIN users fu ON fu.id = l.from_user LEFT JOIN users tu ON tu.id = l.to_user
     WHERE l.from_user = $1 OR l.to_user = $1 ORDER BY l.id DESC LIMIT 25`, [userId]);
  return r.rows.map((x) => ({
    kind: x.kind, created_at: x.created_at,
    direction: x.from_user === userId ? 'out' : 'in',
    other: x.from_user === userId ? x.to_name : x.from_name,
    amount: x.from_user === userId ? x.amount : x.net, fee: x.fee
  }));
}

// Move tokens between players. Sender pays `amount`; receiver gets amount minus 20% fee.
async function transfer(fromId, toId, amount, kind = 'transfer') {
  amount = Number.parseInt(amount, 10);
  if (!Number.isInteger(amount) || amount < 5 || amount > 100000) throw new Error('Send between 5 and 100,000 tokens.');
  if (fromId === toId) throw new Error("You can't send tokens to yourself.");
  const fee = Math.ceil((amount * FEE_BPS) / 10000);
  const net = amount - fee;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rows = (await client.query('SELECT id, tokens, is_banned FROM users WHERE id IN ($1, $2) ORDER BY id FOR UPDATE', [fromId, toId])).rows;
    const from = rows.find((r) => r.id === fromId), to = rows.find((r) => r.id === toId);
    if (!to || to.is_banned) throw new Error('That player is not available.');
    if (!from || from.tokens < amount) throw new Error('Not enough tokens.');
    await client.query('UPDATE users SET tokens = tokens - $1::int WHERE id = $2', [amount, fromId]);
    await client.query('UPDATE users SET tokens = tokens + $1::int, earned = earned + $1::int WHERE id = $2', [net, toId]);
    await client.query('INSERT INTO ledger (kind, from_user, to_user, amount, fee, net) VALUES ($1, $2, $3, $4, $5, $6)',
      [kind, fromId, toId, amount, fee, net]);
    await client.query('COMMIT');
    return { amount, fee, net };
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

async function userIdByName(username) {
  const r = await pool.query('SELECT id FROM users WHERE lower(username) = lower($1)', [username || '']);
  return r.rows[0]?.id || null;
}

// Request a cash-out of earned tokens. 1 token = $0.10. Paid out manually / via processor later.
async function requestCashout(userId, tokens) {
  tokens = Number.parseInt(tokens, 10);
  if (!Number.isInteger(tokens) || tokens < MIN_CASHOUT) throw new Error(`Minimum cash-out is ${MIN_CASHOUT} tokens.`);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const u = (await client.query('SELECT tokens, earned FROM users WHERE id = $1 FOR UPDATE', [userId])).rows[0];
    if (u.earned < tokens || u.tokens < tokens) throw new Error('You can only cash out tokens you earned from other players.');
    await client.query('UPDATE users SET tokens = tokens - $1::int, earned = earned - $1::int WHERE id = $2', [tokens, userId]);
    await client.query("INSERT INTO ledger (kind, from_user, amount, net) VALUES ('cashout_request', $1, $2, $2)", [userId, tokens]);
    await client.query('INSERT INTO cashouts (user_id, tokens, usd_cents) VALUES ($1, $2, $3)', [userId, tokens, tokens * 10]);
    await client.query('COMMIT');
    return { tokens, usd: (tokens * 10) / 100 };
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

// Daily bonus: 15 tokens once every 24 hours. Bonus tokens are spendable but not cash-out eligible.
async function claimDaily(userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `UPDATE users SET tokens = tokens + $1::int, last_daily = now()
       WHERE id = $2 AND (last_daily IS NULL OR last_daily < now() - interval '24 hours') RETURNING tokens`, [DAILY_BONUS, userId]);
    if (!r.rows.length) throw new Error('Daily bonus already claimed. Come back tomorrow.');
    await client.query("INSERT INTO ledger (kind, to_user, amount, net) VALUES ('daily_bonus', $1, $2, $2)", [userId, DAILY_BONUS]);
    await client.query('COMMIT');
    return { added: DAILY_BONUS, tokens: r.rows[0].tokens };
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

// ---------- Profiles ----------
const AVATARS = ['🦊','🐸','🐼','🐙','🦄','🐯','🐺','🦁','🐵','🐲','👽','🤖','😎','🔥','💎','🌙'];
const ACCENTS = ['pink','cyan','gold','green','violet','red'];
const BANNERS = ['sunset','ocean','neon','forest','galaxy','fire'];
const MAX_VIDEOS = 6;
const MAX_VIDEO_BYTES = 15 * 1024 * 1024;

async function getProfile(username) {
  const r = await pool.query(
    `SELECT id, username, bio, avatar, accent, banner, headline, created_at FROM users
     WHERE lower(username) = lower($1) AND NOT is_banned`, [username || '']);
  const u = r.rows[0];
  if (!u) return null;
  const v = await pool.query(
    'SELECT id, caption, mime, created_at FROM videos WHERE user_id = $1 AND NOT removed ORDER BY id DESC', [u.id]);
  return { ...u, videos: v.rows };
}

async function updateProfile(userId, p) {
  const bio = String(p.bio ?? '').slice(0, 300);
  const headline = String(p.headline ?? '').slice(0, 60);
  const avatar = AVATARS.includes(p.avatar) ? p.avatar : AVATARS[0];
  const accent = ACCENTS.includes(p.accent) ? p.accent : ACCENTS[0];
  const banner = BANNERS.includes(p.banner) ? p.banner : BANNERS[0];
  await pool.query('UPDATE users SET bio=$1, headline=$2, avatar=$3, accent=$4, banner=$5 WHERE id=$6',
    [bio, headline, avatar, accent, banner, userId]);
}

async function addVideo(userId, mime, buf, caption) {
  if (!/^video\/(webm|mp4|quicktime)/.test(mime || '')) throw new Error('Upload a WebM, MP4 or MOV video.');
  if (!buf || !buf.length) throw new Error('Empty video.');
  if (buf.length > MAX_VIDEO_BYTES) throw new Error('Clips must be under 15 MB (about 60 seconds).');
  const n = (await pool.query('SELECT count(*)::int AS n FROM videos WHERE user_id=$1 AND NOT removed', [userId])).rows[0].n;
  if (n >= MAX_VIDEOS) throw new Error(`You can post up to ${MAX_VIDEOS} clips during the beta. Delete one first.`);
  const r = await pool.query('INSERT INTO videos (user_id, caption, mime, size, data) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [userId, String(caption || '').slice(0, 140), mime.split(';')[0], buf.length, buf]);
  return r.rows[0].id;
}

async function getVideo(id) {
  const r = await pool.query('SELECT mime, data FROM videos WHERE id=$1 AND NOT removed', [id]);
  return r.rows[0] || null;
}

async function deleteVideo(userId, id) {
  const r = await pool.query('DELETE FROM videos WHERE id=$1 AND user_id=$2', [id, userId]);
  if (!r.rowCount) throw new Error('Clip not found.');
}

async function reportVideo(reporterId, id, reason) {
  const r = await pool.query('UPDATE videos SET reports = reports + 1, removed = (reports + 1 >= 3) WHERE id=$1 RETURNING user_id', [id]);
  if (!r.rows.length) throw new Error('Clip not found.');
  await pool.query('INSERT INTO reports (reporter, reported, reason) VALUES ($1,$2,$3)',
    [reporterId, r.rows[0].user_id, `video ${id}: ${String(reason || '').slice(0, 180)}`]);
}

// ---------- Filters (bought with tokens; tokens go to the platform) ----------
const FILTERS = {
  noir:     { name: 'Noir',       price: 0 },
  warm:     { name: 'Golden Hour', price: 0 },
  neon:     { name: 'Neon Glow',  price: 20 },
  vapor:    { name: 'Vaporwave',  price: 25 },
  glitch:   { name: 'Glitch',     price: 30 },
  comic:    { name: 'Comic',      price: 30 },
  shades:   { name: 'Cool Shades', price: 40 },
  crown:    { name: 'Crown',      price: 50 },
  hearts:   { name: 'Heart Eyes', price: 40 },
  devil:    { name: 'Devil Horns', price: 50 }
};

async function buyFilter(userId, key) {
  const f = FILTERS[key];
  if (!f) throw new Error('Unknown filter.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const u = (await client.query('SELECT tokens, filters FROM users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
    if ((u.filters || []).includes(key) || f.price === 0) throw new Error('You already have this filter.');
    if (u.tokens < f.price) throw new Error('Not enough tokens.');
    await client.query('UPDATE users SET tokens = tokens - $1::int, filters = array_append(filters, $2) WHERE id=$3', [f.price, key, userId]);
    await client.query("INSERT INTO ledger (kind, from_user, amount, net) VALUES ('filter_purchase', $1, $2, $2)", [userId, f.price]);
    await client.query('COMMIT');
    return { key, price: f.price };
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

async function ownedFilters(userId) {
  const r = await pool.query('SELECT filters FROM users WHERE id=$1', [userId]);
  return r.rows[0]?.filters || [];
}

async function memberStatus(userId) {
  const r = await pool.query('SELECT member_status FROM users WHERE id = $1', [userId]);
  return r.rows[0]?.member_status || 'none';
}

async function logReport(reporter, reported, reason) {
  if (!enabled) return;
  await pool.query('INSERT INTO reports (reporter, reported, reason) VALUES ($1, $2, $3)', [reporter, reported, reason]);
}

module.exports = { enabled, pool, init, grandfatherMembers, memberStatus, JOIN_TOKENS, signup, login, logout, userFromToken, history, transfer, userIdByName,
  requestCashout, claimDaily, getProfile, updateProfile, addVideo, getVideo, deleteVideo, reportVideo, buyFilter, ownedFilters, FILTERS, AVATARS, ACCENTS, BANNERS, MAX_VIDEOS, logReport, DAILY_BONUS, FEE_BPS, SIGNUP_BONUS, MIN_CASHOUT };
