// Upload moderation (wave 3): nudity checks in the browser + an admin review queue.
//
// Before a photo, video, reel, story or music cover is uploaded, the page runs an open NSFW image model (NSFWJS
// MobileNetV2, self-hosted under /vendor/nsfw, lazy-loaded only when posting) on the image or on frames sampled from
// the video, and sends the class scores here (POST /api/moderation/check) with the file's SHA-256:
//   - Porn or Hentai >= BLOCK (default 0.70) on the image or any frame  → refused, nothing is uploaded.
//   - Sexy >= REVIEW (default 0.60), or Porn + Hentai >= 0.40          → allowed, but the post goes to admin review.
//   - otherwise                                                        → ok.
// The answer is a short-lived signed token bound to the player, the file's hash and the verdict. The upload carries it
// in X-Mod-Token; the server re-hashes the bytes it received and checks the signature.
// A browser check can be skipped or faked, so ANY photo / video upload without a valid token (or with a 'review'
// token) is stored hidden (posts: removed + mod_status 'pending'; stories: mod_status 'pending') until an admin approves
// it at /admin. Rejecting wipes the media. Audio-only posts (music) have no pictures to check.
// MODERATION_OFF=1 (env) turns the review-without-token rule off (used by the older test suites); leave it unset.
const crypto = require('crypto');
const db = require('./db');
const pool = () => db.pool;

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 1 ? n : d; };
const BLOCK = () => num(process.env.MOD_BLOCK_SCORE, 0.7);
const REVIEW = () => num(process.env.MOD_REVIEW_SCORE, 0.6);
const COMBINED_REVIEW = 0.4;
const TOKEN_MS = 30 * 60 * 1000;
const CLASSES = ['Drawing', 'Hentai', 'Neutral', 'Porn', 'Sexy'];
const MODEL = 'nsfwjs-mobilenet_v2';
const SECRET = process.env.MODERATION_SECRET
  || (process.env.STRIPE_WEBHOOK_SECRET ? crypto.createHash('sha256').update('moderation|' + process.env.STRIPE_WEBHOOK_SECRET).digest('hex') : crypto.randomBytes(32).toString('hex'));
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const err = (m, status = 400, extra = {}) => Object.assign(new Error(m), { status, ...extra });

function cleanScores(s) {
  const out = {};
  for (const c of CLASSES) { const v = Number(s && s[c]); out[c] = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0; }
  return out;
}
// scores: the worst frame's scores per class (the page sends the max of each class over all frames).
function verdict(scores) {
  const s = cleanScores(scores);
  if (s.Porn >= BLOCK() || s.Hentai >= BLOCK()) return 'block';
  if (s.Sexy >= REVIEW() || s.Porn + s.Hentai >= COMBINED_REVIEW) return 'review';
  return 'ok';
}
function issue(userId, hash, v, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ u: userId, h: hash, v, e: now + TOKEN_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
// → 'ok' | 'review' when the token is valid for this player and these exact bytes; null otherwise.
function read(token, userId, buf, now = Date.now()) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig || !buf) return null;
  const want = sign(payload);
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  let d; try { d = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!d || d.u !== userId || !(d.e > now) || !['ok', 'review'].includes(d.v)) return null;
  if (d.h !== sha256(buf)) return null;
  return d.v;
}

// The browser's check. Returns { verdict, token } or throws 422 (blocked).
async function check(userId, { sha256: hash, scores, kind, frames, model } = {}) {
  if (!/^[a-f0-9]{64}$/.test(String(hash || ''))) throw err('Missing file hash.');
  const s = cleanScores(scores);
  const v = verdict(s);
  if (v === 'block') {
    console.log(JSON.stringify({ event: 'upload-blocked', at: new Date().toISOString(), user: userId, kind: String(kind || ''), frames: Number(frames) || 1, porn: s.Porn, hentai: s.Hentai, model: String(model || MODEL) }));
    throw err("This looks like nudity or sexual content, which isn't allowed on Pass or Cash. It wasn't uploaded.", 422, { blocked: true });
  }
  return { verdict: v, token: issue(userId, hash, v), scores: s };
}

// Decide how an upload is stored. Media without pictures (audio) never needs review.
function decide(userId, buf, token, { mime = '' } = {}) {
  if (process.env.MODERATION_OFF === '1') return { status: 'ok' }; // emergency / test switch (Render env); default on
  if (/^audio\//.test(mime)) return { status: 'ok' };
  const v = read(token, userId, buf);
  if (v === 'ok') return { status: 'ok' };
  if (v === 'review') return { status: 'pending', reason: 'Borderline (Sexy) score in the browser check' };
  return { status: 'pending', reason: token ? 'Moderation token invalid or for different bytes' : 'Uploaded without the browser moderation check' };
}

// ---------- Admin queue ----------
async function queue() {
  const p = await pool().query(`SELECT p.id, p.kind, p.caption, p.visibility, p.mime, p.size, p.mod_reason, p.created_at, u.username
    FROM posts p JOIN users u ON u.id = p.user_id WHERE p.mod_status = 'pending' AND NOT u.is_banned ORDER BY p.id LIMIT 200`);
  const s = await pool().query(`SELECT s.id, s.kind, s.mime, s.size, s.mod_reason, s.created_at, s.expires_at, u.username
    FROM stories s JOIN users u ON u.id = s.user_id WHERE s.mod_status = 'pending' AND s.expires_at > now() AND NOT u.is_banned ORDER BY s.id LIMIT 200`);
  return {
    posts: p.rows.map((x) => ({ type: 'post', id: x.id, kind: x.kind, caption: x.caption, visibility: x.visibility, mime: x.mime, size: x.size, reason: x.mod_reason, at: x.created_at, username: x.username, media: `/api/posts/${x.id}/media` })),
    stories: s.rows.map((x) => ({ type: 'story', id: x.id, kind: x.kind, mime: x.mime, size: x.size, reason: x.mod_reason, at: x.created_at, expiresAt: x.expires_at, username: x.username, media: `/api/admin/moderation/stories/${x.id}/media` }))
  };
}
async function approvePost(postId) {
  const posts = require('./posts');
  const client = await pool().connect();
  let reward = 0, row;
  try {
    await client.query('BEGIN');
    row = (await client.query("SELECT id, user_id, visibility, price FROM posts WHERE id = $1 AND mod_status = 'pending' FOR UPDATE", [postId])).rows[0];
    if (!row) throw err('Nothing to review for that post.', 404);
    await client.query("UPDATE posts SET removed = FALSE, mod_status = 'ok' WHERE id = $1", [postId]);
    if (row.visibility === 'public' && !(row.price > 0) && await posts.rewardedLast24h(client, row.user_id) < posts.REWARDED_POSTS_PER_DAY) {
      reward = await posts.creditReward(client, row.user_id, posts.POST_REWARD_HALVES, 'post_reward');
      await client.query('UPDATE posts SET reward_halves = $1 WHERE id = $2', [reward, postId]);
    }
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  return { id: postId, approved: true, userId: row.user_id, reward: reward / 2 };
}
async function rejectPost(postId) {
  const r = await pool().query("UPDATE posts SET mod_status = 'rejected', removed = TRUE, data = $2, size = 0, cover = NULL, preview = NULL WHERE id = $1 AND mod_status = 'pending' RETURNING id, user_id", [postId, Buffer.alloc(0)]);
  if (!r.rows[0]) throw err('Nothing to review for that post.', 404);
  return { id: postId, rejected: true, userId: r.rows[0].user_id };
}
async function approveStory(storyId) {
  const r = await pool().query("UPDATE stories SET mod_status = 'ok' WHERE id = $1 AND mod_status = 'pending' RETURNING id, user_id", [storyId]);
  if (!r.rows[0]) throw err('Nothing to review for that story.', 404);
  return { id: storyId, approved: true, userId: r.rows[0].user_id };
}
async function rejectStory(storyId) {
  const r = await pool().query("DELETE FROM stories WHERE id = $1 AND mod_status = 'pending' RETURNING id, user_id", [storyId]);
  if (!r.rows[0]) throw err('Nothing to review for that story.', 404);
  return { id: storyId, rejected: true, userId: r.rows[0].user_id };
}
async function storyMedia(storyId) {
  return (await pool().query('SELECT data, mime FROM stories WHERE id = $1', [storyId])).rows[0] || null;
}
// A music cover uploaded without a valid token puts its (already public) post into review.
async function flagPost(postId, reason) {
  await pool().query("UPDATE posts SET removed = TRUE, mod_status = 'pending', mod_reason = $2 WHERE id = $1 AND mod_status = 'ok'", [postId, reason]);
}

module.exports = { BLOCK, REVIEW, CLASSES, MODEL, TOKEN_MS, sha256, cleanScores, verdict, issue, read, check, decide, queue, approvePost, rejectPost, approveStory, rejectStory, storyMedia, flagPost };
