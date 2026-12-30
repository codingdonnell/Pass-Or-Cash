// Two-factor login (wave 3): TOTP authenticator apps (RFC 6238, our own implementation: HMAC-SHA1, 30 s, 6 digits,
// ±1 step), a QR code made on the server (data URL, no outside service), 8 one-time backup codes (SHA-256 hashed),
// and an optional emailed 6-digit code (Resend) when the account has an email and mail is set up.
//
// Login with 2FA on: the password step returns { twoFactor: true, challenge } instead of a session. The challenge is a
// random token (stored hashed) valid 10 minutes for 5 code attempts. POST /api/login/2fa { challenge, code } then
// creates the session. A TOTP step can't be used twice (users.totp_last_step).
const crypto = require('crypto');
const db = require('./db');
const pool = () => db.pool;

const ISSUER = 'Pass or Cash';
const STEP = 30, DIGITS = 6, WINDOW = 1;
const BACKUP_COUNT = 8;
const CHALLENGE_MS = 10 * 60 * 1000, MAX_ATTEMPTS = 5;
const EMAIL_CODE_MS = 10 * 60 * 1000, EMAIL_GAP_MS = 60 * 1000, MAX_EMAILS = 3;
const clock = { now: () => Date.now() };
const err = (m, status = 400, extra = {}) => Object.assign(new Error(m), { status, ...extra });
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// ---------- RFC 4648 base32 + RFC 6238 TOTP ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  const s = String(str || '').toUpperCase().replace(/=+$/, '').replace(/\s/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of s) { const i = B32.indexOf(ch); if (i < 0) throw new Error('bad base32'); value = (value << 5) | i; bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function hotp(secret, counter) {
  const key = base32Decode(secret);
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(msg).digest();
  const off = h[h.length - 1] & 0xf;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** DIGITS).padStart(DIGITS, '0');
}
const stepAt = (ms) => Math.floor(ms / 1000 / STEP);
function totp(secret, ms = clock.now()) { return hotp(secret, stepAt(ms)); }
// → the matching step, or null.
function verifyTotp(secret, code, ms = clock.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const now = stepAt(ms);
  for (let d = -WINDOW; d <= WINDOW; d++) {
    const want = hotp(secret, now + d);
    if (crypto.timingSafeEqual(Buffer.from(want), Buffer.from(c))) return now + d;
  }
  return null;
}
const newSecret = () => base32Encode(crypto.randomBytes(20));
function otpauthUrl(username, secret) {
  return `otpauth://totp/${encodeURIComponent(ISSUER)}:${encodeURIComponent(username)}?secret=${secret}&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP}`;
}

// ---------- Backup codes ----------
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function newBackupCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = ''; for (const b of crypto.randomBytes(10)) s += alphabet[b % 32];
  return s.slice(0, 5) + '-' + s.slice(5);
}
async function makeBackupCodes(client, userId) {
  const codes = Array.from({ length: BACKUP_COUNT }, newBackupCode);
  await client.query('DELETE FROM twofa_backup_codes WHERE user_id = $1', [userId]);
  for (const c of codes) await client.query('INSERT INTO twofa_backup_codes (user_id, code_hash) VALUES ($1, $2)', [userId, sha256('2fa|' + normCode(c))]);
  return codes;
}
async function backupLeft(userId) {
  return (await pool().query('SELECT count(*)::int AS n FROM twofa_backup_codes WHERE user_id = $1 AND used_at IS NULL', [userId])).rows[0].n;
}
async function useBackupCode(userId, code) {
  const n = normCode(code);
  if (n.length !== 10) return false;
  const r = await pool().query(`UPDATE twofa_backup_codes SET used_at = now() WHERE id = (
    SELECT id FROM twofa_backup_codes WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL LIMIT 1) RETURNING id`, [userId, sha256('2fa|' + n)]);
  return r.rows.length > 0;
}

async function tx(fn) {
  const client = await pool().connect();
  try { await client.query('BEGIN'); const r = await fn(client); await client.query('COMMIT'); return r; }
  catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}
async function userRow(userId) {
  return (await pool().query('SELECT id, username, email, totp_secret, totp_pending, totp_enabled, totp_last_step FROM users WHERE id = $1', [userId])).rows[0];
}
// A TOTP code for this user (checks and records the step so it can't be replayed).
async function checkTotp(u, code, secret = u.totp_secret) {
  if (!secret) return false;
  const step = verifyTotp(secret, code);
  if (step == null) return false;
  if (u.totp_last_step != null && step <= Number(u.totp_last_step)) return false; // already used
  const r = await pool().query('UPDATE users SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2) RETURNING id', [u.id, step]);
  return r.rows.length > 0;
}

async function status(userId) {
  const u = await userRow(userId);
  const mailer = require('./mailer');
  return { enabled: !!u?.totp_enabled, backupCodesLeft: u?.totp_enabled ? await backupLeft(userId) : 0, emailFallback: !!(u?.email && mailer.enabled) };
}
// Step 1: a new secret (kept as pending until a code from the app confirms it) + its QR code.
async function setup(userId) {
  const u = await userRow(userId);
  if (u.totp_enabled) throw err('Two-factor login is already on. Turn it off first to set up a new app.', 409);
  const secret = newSecret();
  await pool().query('UPDATE users SET totp_pending = $2 WHERE id = $1', [userId, secret]);
  const url = otpauthUrl(u.username, secret);
  const QRCode = require('qrcode');
  const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: 240, color: { dark: '#241438', light: '#ffffff' } });
  return { secret, otpauthUrl: url, qr, issuer: ISSUER, digits: DIGITS, period: STEP };
}
// Step 2: confirm with a code from the app → on, with 8 backup codes (shown once).
async function enable(userId, code) {
  const u = await userRow(userId);
  if (u.totp_enabled) throw err('Two-factor login is already on.', 409);
  if (!u.totp_pending) throw err('Start setup first.');
  if (!(await checkTotp(u, code, u.totp_pending))) throw err("That code didn't match. Check your phone's time and try the newest code.");
  const codes = await tx(async (client) => {
    await client.query('UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_enabled = TRUE WHERE id = $1', [userId]);
    return makeBackupCodes(client, userId);
  });
  return { enabled: true, backupCodes: codes };
}
// A second factor for account actions (disable, new codes, delete account): TOTP or a backup code.
async function verifySecond(userId, code) {
  const u = await userRow(userId);
  if (!u.totp_enabled) return true;
  if (await checkTotp(u, code)) return true;
  if (await useBackupCode(userId, code)) return true;
  return false;
}
async function disable(userId, password, code) {
  await db.verifyPassword(userId, password);
  const u = await userRow(userId);
  if (!u.totp_enabled) return { enabled: false };
  if (!(await verifySecond(userId, code))) throw err('That code is wrong. Use your authenticator app or a backup code.', 403);
  await tx(async (client) => {
    await client.query('UPDATE users SET totp_enabled = FALSE, totp_secret = NULL, totp_pending = NULL, totp_last_step = NULL WHERE id = $1', [userId]);
    await client.query('DELETE FROM twofa_backup_codes WHERE user_id = $1', [userId]);
  });
  return { enabled: false };
}
async function regenerateBackup(userId, password, code) {
  await db.verifyPassword(userId, password);
  if (!(await verifySecond(userId, code))) throw err('That code is wrong. Use your authenticator app or a backup code.', 403);
  const u = await userRow(userId);
  if (!u.totp_enabled) throw err('Turn on two-factor login first.');
  return { backupCodes: await tx((client) => makeBackupCodes(client, userId)) };
}

// ---------- Login challenge ----------
async function isEnabled(userId) { return !!(await userRow(userId))?.totp_enabled; }
async function startChallenge(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool().query('DELETE FROM login_challenges WHERE user_id = $1 OR expires_at < $2', [userId, new Date(clock.now())]);
  await pool().query('INSERT INTO login_challenges (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [sha256(token), userId, new Date(clock.now() + CHALLENGE_MS)]);
  const st = await status(userId);
  return { twoFactor: true, challenge: token, emailFallback: st.emailFallback, expiresInSec: CHALLENGE_MS / 1000 };
}
async function challengeRow(token) {
  const r = (await pool().query('SELECT * FROM login_challenges WHERE token_hash = $1', [sha256(token || '')])).rows[0];
  if (!r || new Date(r.expires_at).getTime() <= clock.now()) throw err('That sign-in expired. Log in again.', 401, { expired: true });
  if (r.attempts >= MAX_ATTEMPTS) throw err('Too many wrong codes. Log in again.', 429, { expired: true });
  return r;
}
// → user id when the code is right (the challenge is used up).
async function finishChallenge(token, code) {
  const r = await challengeRow(token);
  const u = await userRow(r.user_id);
  if (!u || !u.totp_enabled) throw err('That sign-in expired. Log in again.', 401, { expired: true });
  let ok = await checkTotp(u, code) || await useBackupCode(u.id, code);
  let how = ok ? (/^\d{6}$/.test(String(code || '').trim()) ? 'app' : 'backup') : null;
  if (!ok && r.email_code_hash && r.email_sent_at && clock.now() - new Date(r.email_sent_at).getTime() < EMAIL_CODE_MS
    && /^\d{6}$/.test(String(code || '').trim()) && sha256('mail|' + r.token_hash + '|' + String(code).trim()) === r.email_code_hash) { ok = true; how = 'email'; }
  if (!ok) {
    await pool().query('UPDATE login_challenges SET attempts = attempts + 1 WHERE token_hash = $1', [r.token_hash]);
    const left = MAX_ATTEMPTS - r.attempts - 1;
    throw err(left > 0 ? `That code didn't work. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Log in again.', left > 0 ? 401 : 429, { expired: left <= 0 });
  }
  await pool().query('DELETE FROM login_challenges WHERE token_hash = $1', [r.token_hash]);
  return { userId: u.id, how, backupCodesLeft: how === 'backup' ? await backupLeft(u.id) : undefined };
}
// Email fallback: a 6-digit code to the account's email (Resend). Up to 3 per challenge, one a minute.
async function emailCode(token) {
  const mailer = require('./mailer');
  const r = await challengeRow(token);
  const u = await userRow(r.user_id);
  if (!u.email || !mailer.enabled) throw err('Email codes are not available for this account. Use your authenticator app or a backup code.', 409);
  if (r.emails >= MAX_EMAILS) throw err('We already sent 3 codes. Use the newest one or log in again.', 429);
  if (r.email_sent_at && clock.now() - new Date(r.email_sent_at).getTime() < EMAIL_GAP_MS) throw err('Wait a minute before asking for another code.', 429);
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  await pool().query('UPDATE login_challenges SET email_code_hash = $2, email_sent_at = $3, emails = emails + 1 WHERE token_hash = $1', [r.token_hash, sha256('mail|' + r.token_hash + '|' + code), new Date(clock.now())]);
  const sent = await mailer.send({ to: u.email, subject: `${code} is your Pass or Cash sign-in code`,
    text: `Your Pass or Cash sign-in code is ${code}. It works for 10 minutes. If you didn't try to log in, change your password.`,
    html: `<p>Your Pass or Cash sign-in code is</p><p style="font-size:28px;font-weight:800;letter-spacing:4px">${code}</p><p>It works for 10 minutes. If you didn't try to log in, change your password.</p>` });
  if (!sent.sent) throw err("We couldn't send the email. Use your authenticator app or a backup code.", 502);
  const at = u.email.indexOf('@');
  return { sent: true, to: (at > 1 ? u.email[0] + '•••' + u.email.slice(at - 1) : '•••' + u.email.slice(at)) };
}

module.exports = { clock, STEP, DIGITS, BACKUP_COUNT, MAX_ATTEMPTS, base32Encode, base32Decode, hotp, totp, verifyTotp, otpauthUrl, newSecret,
  status, setup, enable, disable, regenerateBackup, verifySecond, isEnabled, startChallenge, finishChallenge, emailCode, backupLeft };
