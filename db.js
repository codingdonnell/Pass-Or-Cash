// Postgres access + token wallet ledger for Pass or Cash.
const crypto = require('crypto');
const { Pool } = require('pg');

const FEE_BPS = 2000; // 20% platform fee on every token transfer
const SIGNUP_BONUS = 20;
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
  `);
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
      'INSERT INTO users (username, password_hash, tokens) VALUES ($1, $2, $3) RETURNING id',
      [username, hashPassword(password), SIGNUP_BONUS]
    );
    const id = r.rows[0].id;
    await client.query("INSERT INTO ledger (kind, to_user, amount, net) VALUES ('signup_bonus', $1, $2, $2)", [id, SIGNUP_BONUS]);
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
    `SELECT u.id, u.username, u.tokens, u.earned, u.is_banned,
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

async function logReport(reporter, reported, reason) {
  if (!enabled) return;
  await pool.query('INSERT INTO reports (reporter, reported, reason) VALUES ($1, $2, $3)', [reporter, reported, reason]);
}

module.exports = { enabled, init, signup, login, logout, userFromToken, history, transfer, userIdByName,
  requestCashout, claimDaily, logReport, DAILY_BONUS, FEE_BPS, SIGNUP_BONUS, MIN_CASHOUT };
