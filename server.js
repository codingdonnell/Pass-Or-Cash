const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const db = require('./db');
const stripePay = require('./stripe');
const mailer = require('./mailer');
const posts = require('./posts');
const media = require('./media');
const challenges = require('./challenges');

const app = express();
const port = process.env.PORT || 3000;

// Stripe webhook needs the raw body, so it is mounted before the JSON parser.
stripePay.mount(app, { db, notifyUser: (...a) => notifyUser(...a) });
app.use(express.json());
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'pass.html')));
for (const page of ['terms', 'privacy', 'refunds', 'guidelines', 'reset', 'feed', 'challenges']) {
  app.get(`/${page}`, (req, res) => res.sendFile(path.join(__dirname, `${page}.html`)));
}
const PUBLIC_FILES = new Set(['/app.css', '/webrtc.js', '/wallet.js', '/filters.js', '/profile.js', '/stripe-checkout.js', '/account.js', '/posts-ui.js', '/feed.js', '/challenges-ui.js', '/ai-logo.png', '/ai-logo.webp', '/explainer.mp4', '/explainer-poster.jpg']);
app.get('/viewing-room', (req, res) => res.sendFile(path.join(__dirname, 'feed.html'))); // "Viewing Room" = the public feed (/feed)
app.get('/u/:username', (req, res) => res.sendFile(path.join(__dirname, 'profile.html')));
app.use((req, res, next) => (PUBLIC_FILES.has(req.path) ? res.sendFile(path.join(__dirname, req.path)) : next()));


// ICE servers for WebRTC. Public STUN always; TURN only if configured in env.
app.get('/api/ice', (req, res) => {
  const iceServers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL.split(',').map((u) => u.trim()),
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL
    });
  }
  res.json({ iceServers });
});

function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
const SESSION_COOKIE = 'poc_session';
function setSession(res, token) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${process.env.NODE_ENV === 'development' ? '' : '; Secure'}`);
}
const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) { res.status(400).json({ error: e.message }); }
};
const needDb = (req, res, next) => (db.enabled ? next() : res.status(503).json({ error: 'Accounts are not set up yet.' }));
const viewer = (req) => (db.enabled ? db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null) : null);
async function requireUser(req, res, next) {
  req.user = await db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null);
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  next();
}

app.get('/api/config', (req, res) => res.json({ accounts: db.enabled, stripeEnabled: stripePay.enabled && db.enabled, joinTokens: db.JOIN_TOKENS, pack15DailyLimit: stripePay.PRICES.pack15DailyLimit, feePercent: db.FEE_BPS / 100, signupBonus: db.SIGNUP_BONUS, minCashout: db.MIN_CASHOUT, dailyBonus: db.DAILY_BONUS }));
app.post('/api/signup', needDb, wrap(async (req, res) => {
  if (!req.body.adult) throw new Error('You must confirm you are 18 or older.');
  setSession(res, await db.signup(String(req.body.username || '').trim(), String(req.body.password || ''), req.body.email));
  res.json({ ok: true });
}));
app.post('/api/login', needDb, wrap(async (req, res) => {
  setSession(res, await db.login(String(req.body.username || '').trim(), String(req.body.password || '')));
  res.json({ ok: true });
}));
app.post('/api/logout', needDb, wrap(async (req, res) => {
  await db.logout(cookies(req)[SESSION_COOKIE]);
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; Max-Age=0`);
  res.json({ ok: true });
}));
app.get('/api/me', needDb, requireUser, wrap(async (req, res) => {
  const { id, username, tokens, earned, reward_halves, daily_ready, daily_next, member_status, stripe_customer_id, email } = req.user;
  const pack15Left = stripePay.enabled
    ? Math.max(0, stripePay.PRICES.pack15DailyLimit - await stripePay.store.pack15CountLast24h(id)) : null;
  // tokens = total spendable balance (may end in .5); rewardTokens are spendable but never cash-out eligible.
  res.json({ username, tokens: db.balanceOf(req.user), regularTokens: tokens, rewardTokens: (reward_halves || 0) / 2, earned, dailyReady: !!daily_ready, dailyNext: daily_next, history: await db.history(id),
    memberStatus: member_status, member: member_status === 'active', billing: !!stripe_customer_id, pack15Left,
    email: email || null, recoveryCodesLeft: await db.recoveryCodesLeft(id), friendRequests: await posts.incomingRequestCount(id) }); // private: only ever sent to the account owner
}));
app.post('/api/send', needDb, requireUser, wrap(async (req, res) => {
  const toId = await db.userIdByName(String(req.body.to || '').trim());
  if (!toId) throw new Error('No player with that username.');
  const r = await db.transfer(req.user.id, toId, req.body.amount);
  notifyUser(toId, { type: 'tokens-received', from: req.user.username, net: r.net });
  res.json(r);
}));
app.post('/api/daily', needDb, requireUser, wrap(async (req, res) => {
  res.json(await db.claimDaily(req.user.id));
}));
app.post('/api/cashout', needDb, requireUser, wrap(async (req, res) => {
  res.json(await db.requestCashout(req.user.id, req.body.tokens));
}));

// ---------- Account security ----------
// Simple in-memory fixed-window limiter (per process). Good enough for one Render instance.
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return false; }
  h.n += 1;
  return h.n > max;
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (h.reset < now) hits.delete(k); }, 10 * 60 * 1000).unref();
const PUBLIC_URL = (process.env.PUBLIC_URL || 'https://passorcash.com').replace(/\/+$/, '');
const FORGOT_MESSAGE = 'If that account has an email on file, we sent a link to reset your password. It works once, for 1 hour. No email on file? Use a recovery code instead.';
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

app.post('/api/account/password', needDb, requireUser, wrap(async (req, res) => {
  await db.changePassword(req.user.id, req.body.current, String(req.body.next || ''), cookies(req)[SESSION_COOKIE]);
  res.json({ ok: true });
}));
app.post('/api/account/email', needDb, requireUser, wrap(async (req, res) => {
  res.json({ ok: true, email: await db.setEmail(req.user.id, req.body.email) });
}));
app.post('/api/account/recovery-codes', needDb, requireUser, wrap(async (req, res) => {
  await db.verifyPassword(req.user.id, req.body.password);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ codes: await db.generateRecoveryCodes(req.user.id) });
}));
app.post('/api/forgot', needDb, async (req, res) => {
  const ip = clientIp(req);
  if (!limited('forgot-ip:' + ip, 20, 60 * 60 * 1000)) {
    try {
      const r = await db.createPasswordReset(req.body?.identifier);
      if (r) {
        const link = `${PUBLIC_URL}/reset?token=${encodeURIComponent(r.token)}`;
        if (mailer.enabled) await mailer.sendPasswordReset(r.user.email, r.user.username, link);
        else console.log(JSON.stringify({ event: 'password-reset-link', user: r.user.username, link })); // server log only
      }
    } catch (e) { console.error('forgot error:', e.message); }
  }
  res.json({ ok: true, message: FORGOT_MESSAGE }); // same answer whatever happened: no account enumeration
});
app.post('/api/reset', needDb, wrap(async (req, res) => {
  if (limited('reset-ip:' + clientIp(req), 30, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  await db.resetPasswordWithToken(req.body.token, String(req.body.password || ''));
  res.json({ ok: true });
}));
app.post('/api/recover', needDb, wrap(async (req, res) => {
  const name = String(req.body.username || '').trim().toLowerCase();
  if (limited('recover-ip:' + clientIp(req), 20, 60 * 60 * 1000) || limited('recover-user:' + name, 10, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'Too many attempts. Try again in an hour.' });
  }
  res.json({ ok: true, ...(await db.resetPasswordWithRecoveryCode(name, req.body.code, String(req.body.password || ''))) });
}));

// ---------- Profiles, clips, filters ----------
function isOnline(userId) {
  for (const c of clients.values()) if (c.user && c.user.id === userId) return true;
  return false;
}
app.get('/api/profile/:username', needDb, wrap(async (req, res) => {
  const p = await db.getProfile(req.params.username);
  if (!p) return res.status(404).json({ error: 'No player with that username.' });
  const me = await viewer(req);
  const isMe = !!me && me.id === p.id;
  res.json({
    username: p.username, bio: p.bio, avatar: p.avatar, avatarUrl: db.avatarUrl(p.username, p.has_photo, p.avatar_ver), accent: p.accent, banner: p.banner, headline: p.headline,
    joined: p.created_at, online: isOnline(p.id), isMe,
    // iAddedThem: they can see my locked posts. theyAddedMe: I can see their locked posts.
    iAddedThem: !!me && !isMe && await posts.isFriend(me.id, p.id),
    theyAddedMe: !!me && !isMe && await posts.isFriend(p.id, me.id),
    // friendState (me → them): none | outgoing | incoming | friends. friends: their public (mutual) friends list.
    friendState: me && !isMe ? await posts.friendState(me.id, p.id) : 'none',
    friends: await posts.listFriends(p.id),
    friendRequests: isMe ? await posts.incomingRequestCount(p.id) : undefined,
    posts: await posts.listForProfile(p.id, me ? me.id : null)
  });
}));
app.get('/api/profile-options', (req, res) => res.json({ avatars: db.AVATARS, accents: db.ACCENTS, banners: db.BANNERS, maxPosts: posts.MAX_POSTS, captionMax: posts.CAPTION_MAX }));
app.post('/api/profile', needDb, requireUser, wrap(async (req, res) => {
  await db.updateProfile(req.user.id, req.body || {});
  res.json({ ok: true });
}));
// Profile photo: JPEG, PNG or WebP up to 2 MB (the page shrinks it first). Metadata is stripped before storing.
const rawAvatar = express.raw({ type: ['image/*', 'application/octet-stream'], limit: '3mb' });
app.post('/api/profile/photo', needDb, requireUser, rawAvatar, wrap(async (req, res) => {
  if (limited('avatar:' + req.user.id, 20, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many photo changes. Try again later.' });
  const buf = Buffer.isBuffer(req.body) ? req.body : null;
  const t = media.sniff(buf);
  if (!t || !['image/jpeg', 'image/png', 'image/webp'].includes(t.mime)) return res.status(400).json({ error: 'Use a JPEG, PNG or WebP photo.' });
  if (buf.length > db.AVATAR_PHOTO_MAX) return res.status(400).json({ error: 'Profile photos must be under 2 MB.' });
  const avatarUrl = await db.setAvatarPhoto(req.user.id, t.mime, media.stripMetadata(buf, t.mime));
  res.json({ ok: true, avatarUrl });
}));
app.delete('/api/profile/photo', needDb, requireUser, wrap(async (req, res) => {
  await db.clearAvatarPhoto(req.user.id);
  res.json({ ok: true, avatarUrl: null });
}));
app.get('/api/avatar/:username', needDb, wrap(async (req, res) => {
  const p = await db.getAvatarPhoto(req.params.username);
  if (!p) return res.status(404).end();
  media.sendBytes(req, res, p.data, p.mime, 'public, max-age=86400');
}));
// ---------- Posts (photos + videos), friends, reactions ----------
// Upload: raw body (image/* or video/*), caption in X-Caption (URI-encoded), X-Visibility: public | locked.
async function handleUpload(req, res, visibility) {
  if (limited('post:' + req.user.id, 60, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many uploads. Try again in an hour.' });
  let caption = '';
  try { caption = decodeURIComponent(req.headers['x-caption'] || ''); } catch { caption = String(req.headers['x-caption'] || ''); }
  const r = await posts.createPost(req.user.id, Buffer.isBuffer(req.body) ? req.body : null, { caption, visibility });
  if (r.reward) notifyUser(req.user.id, { type: 'tokens-received' });
  res.json(r);
}
const rawMedia = express.raw({ type: ['image/*', 'video/*', 'application/octet-stream'], limit: '16mb' });
app.post('/api/posts', needDb, requireUser, rawMedia, wrap(async (req, res) => handleUpload(req, res, String(req.headers['x-visibility'] || 'public'))));
app.get('/api/posts/:id/media', needDb, wrap(async (req, res) => {
  const me = await viewer(req);
  const r = await posts.getPostMedia(parseInt(req.params.id, 10) || 0, me ? me.id : null);
  if (r.status === 403) return res.status(403).json({ error: 'Locked. Only the owner\'s friends can see this post.' });
  if (r.status !== 200) return res.status(404).end();
  const p = r.post;
  media.sendBytes(req, res, p.data, p.mime, p.visibility === 'public' ? 'public, max-age=3600' : 'private, no-store');
}));
app.delete('/api/posts/:id', needDb, requireUser, wrap(async (req, res) => {
  res.json({ ok: true, ...(await posts.deletePost(req.user.id, parseInt(req.params.id, 10) || 0)) });
}));
app.post('/api/posts/:id/report', needDb, requireUser, wrap(async (req, res) => {
  res.json({ ok: true, ...(await posts.reportPost(req.user.id, parseInt(req.params.id, 10) || 0, req.body?.reason)) });
}));
app.post('/api/posts/:id/react', needDb, requireUser, wrap(async (req, res) => {
  // Members only while paid membership is on (stops free throwaway accounts from farming likes).
  if (stripePay.enabled && req.user.member_status !== 'active') return res.status(403).json({ error: 'Join to like or dislike posts.' });
  if (limited('react:' + req.user.id, 120, 60 * 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
  const r = await posts.react(req.user.id, parseInt(req.params.id, 10) || 0, req.body?.reaction ?? null);
  notifyUser(r.posterId, { type: 'tokens-received' });
  res.json({ reaction: r.reaction, likes: r.likes, dislikes: r.dislikes });
}));
app.get('/api/feed', needDb, wrap(async (req, res) => {
  const me = await viewer(req);
  res.json(await posts.feed(me ? me.id : null, req.query.before));
}));
// Friends: requests must be accepted; accepted friends see each other's locked posts.
const friendLimit = (key, max) => (req, res, next) => (limited(key + ':' + req.user.id, max, 60 * 60 * 1000)
  ? res.status(429).json({ error: 'Slow down a little. Try again soon.' }) : next());
const frSend = friendLimit('friend-send', 60), frAct = friendLimit('friend-act', 300);
async function sendRequest(req, res) {
  const r = await posts.sendFriendRequest(req.user.id, req.body?.username);
  if (r.status === 'requested') notifyUser(r.toId, { type: 'friend-request', from: req.user.username });
  if (r.status === 'friends') notifyUser(r.toId, { type: 'friend-accepted', by: req.user.username });
  res.json({ username: r.username, status: r.status });
}
app.get('/api/friends', needDb, requireUser, wrap(async (req, res) => res.json({
  friends: await posts.listFriends(req.user.id), ...(await posts.listFriendRequests(req.user.id)),
  oneWay: await posts.listOneWayAccess(req.user.id) })));
app.post('/api/friends', needDb, requireUser, frSend, wrap(sendRequest)); // same as /api/friends/requests (kept for old pages)
app.delete('/api/friends/:username', needDb, requireUser, frAct, wrap(async (req, res) => res.json(await posts.removeFriend(req.user.id, req.params.username))));
app.get('/api/friends/requests', needDb, requireUser, wrap(async (req, res) => res.json(await posts.listFriendRequests(req.user.id))));
app.post('/api/friends/requests', needDb, requireUser, frSend, wrap(sendRequest));
app.post('/api/friends/requests/:username/accept', needDb, requireUser, frAct, wrap(async (req, res) => {
  const r = await posts.acceptFriendRequest(req.user.id, req.params.username);
  notifyUser(r.fromId, { type: 'friend-accepted', by: req.user.username });
  res.json({ username: r.username, status: r.status });
}));
app.post('/api/friends/requests/:username/decline', needDb, requireUser, frAct, wrap(async (req, res) => res.json(await posts.declineFriendRequest(req.user.id, req.params.username))));
app.delete('/api/friends/requests/:username', needDb, requireUser, frAct, wrap(async (req, res) => res.json(await posts.cancelFriendRequest(req.user.id, req.params.username))));

// Old clip URLs keep working: clips were moved into posts (public videos).
app.post('/api/videos', needDb, requireUser, rawMedia, wrap(async (req, res) => handleUpload(req, res, 'public')));
app.get('/api/videos/:id', needDb, wrap(async (req, res) => {
  const id = await posts.postIdForLegacyVideo(parseInt(req.params.id, 10) || 0);
  if (!id) return res.status(404).end();
  res.redirect(301, `/api/posts/${id}/media`);
}));
app.get('/api/filters', wrap(async (req, res) => {
  const me = db.enabled ? await db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null) : null;
  const owned = me ? await db.ownedFilters(me.id) : [];
  res.json(Object.entries(db.FILTERS).map(([key, f]) => ({ key, name: f.name, price: f.price, owned: f.price === 0 || owned.includes(key) })));
}));
app.post('/api/filters/:key/buy', needDb, requireUser, wrap(async (req, res) => {
  res.json(await db.buyFilter(req.user.id, req.params.key));
}));

// ---------- Daily challenges ----------
// Admin = a username listed in ADMIN_USERNAMES (comma-separated, case-insensitive; unset → 'ancientintelligenz').
async function requireAdmin(req, res, next) {
  req.user = await db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null);
  if (!challenges.isAdmin(req.user)) return res.status(403).json({ error: 'Admins only.' });
  next();
}
const idParam = (req) => parseInt(req.params.id, 10) || 0;
app.get('/admin/challenges', async (req, res) => {
  const u = db.enabled ? await db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null) : null;
  if (!challenges.isAdmin(u)) return res.status(403).type('html').send('<!doctype html><meta charset="utf-8"><title>Forbidden</title><body style="font-family:sans-serif;background:#241438;color:#fff;padding:2rem"><h1>403</h1><p>Admins only. <a style="color:#ff8fc4" href="/">Log in</a> with an admin account.</p></body>');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'admin-challenges.html'));
});
app.get('/api/admin/challenges', needDb, requireAdmin, wrap(async (req, res) => {
  res.json({ challenges: await challenges.listAll(), types: challenges.TYPES, templates: challenges.TEMPLATES, today: challenges.nyToday(),
    timezone: challenges.TZ, dailyCap: challenges.DAILY_CAP, maxReward: challenges.MAX_REWARD, pendingSubmissions: (await challenges.listSubmissions('pending')).length });
}));
app.post('/api/admin/challenges', needDb, requireAdmin, wrap(async (req, res) => res.json(await challenges.create(req.user.id, req.body || {}))));
app.post('/api/admin/challenges/templates/:key', needDb, requireAdmin, wrap(async (req, res) => res.json(await challenges.createFromTemplate(req.user.id, req.params.key, req.body?.date))));
app.put('/api/admin/challenges/:id', needDb, requireAdmin, wrap(async (req, res) => res.json(await challenges.update(idParam(req), req.body || {}))));
app.post('/api/admin/challenges/:id/active', needDb, requireAdmin, wrap(async (req, res) => res.json(await challenges.setActive(idParam(req), req.body?.active))));
app.delete('/api/admin/challenges/:id', needDb, requireAdmin, wrap(async (req, res) => res.json(await challenges.remove(idParam(req)))));
app.get('/api/admin/submissions', needDb, requireAdmin, wrap(async (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  res.json({ submissions: await challenges.listSubmissions(status) });
}));
for (const [act, approve] of [['approve', true], ['reject', false]]) {
  app.post(`/api/admin/submissions/:id/${act}`, needDb, requireAdmin, wrap(async (req, res) => {
    const r = await challenges.decide(req.user.id, idParam(req), approve, req.body?.note);
    notifyUser(r.userId, { type: 'tokens-received' });
    res.json(r);
  }));
}
app.get('/api/challenges', needDb, wrap(async (req, res) => {
  const me = await viewer(req);
  res.json({ ...(await challenges.listForUser(me)), loggedIn: !!me,
    membersOnly: stripePay.enabled, member: !!me && (!stripePay.enabled || me.member_status === 'active'), isAdmin: challenges.isAdmin(me) });
}));
// Members only while paid membership is on (same gate as reactions: stops throwaway accounts farming rewards).
const challengeGate = (req, res, next) => (stripePay.enabled && req.user.member_status !== 'active'
  ? res.status(403).json({ error: 'Join to earn challenge rewards.' }) : next());
app.post('/api/challenges/:id/claim', needDb, requireUser, challengeGate, wrap(async (req, res) => {
  if (limited('chal:' + req.user.id, 60, 60 * 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
  res.json(await challenges.claim(req.user.id, idParam(req)));
}));
app.post('/api/challenges/:id/submit', needDb, requireUser, challengeGate, wrap(async (req, res) => {
  if (limited('chal:' + req.user.id, 60, 60 * 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
  res.json(await challenges.submit(req.user.id, idParam(req), { post: req.body?.post, note: req.body?.note }));
}));

stripePay.mountCheckout(app, { db, requireUser });

app.get('/healthz', (req, res) => res.json({ ok: true, online: clients.size, waiting: queue.length }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const clients = new Map(); // id -> { ws, partner, cash }
let queue = []; // ids waiting for a match

function send(id, msg) {
  const c = clients.get(id);
  if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
}

function unpair(id, reason) {
  const c = clients.get(id);
  if (!c || !c.partner) return;
  const p = clients.get(c.partner);
  // Daily challenges: a pairing that lasted MATCH_MIN_SECONDS+ counts as a completed match for both players.
  const seconds = c.pairedAt ? (Date.now() - c.pairedAt) / 1000 : 0;
  if (reason !== 'reported' && p && c.user && p.user) challenges.recordMatch(c.user.id, p.user.id, seconds).catch((e) => console.error('match record failed:', e.message));
  c.partner = null;
  c.cash = false;
  c.pairedAt = null;
  if (p) {
    p.partner = null;
    p.cash = false;
    p.pairedAt = null;
    send(p.id, { type: 'partner-left', reason });
  }
}

function match(id, target) {
  queue = queue.filter((q) => q !== id && clients.has(q));
  const c = clients.get(id);
  if (!c) return;
  let otherId;
  if (target) {
    // Direct match from a profile's Match button: pair with that player if they're waiting for a match.
    otherId = queue.find((q) => {
      const o = clients.get(q);
      return o && o.user && o.user.username.toLowerCase() === String(target).toLowerCase() && !c.blocked.has(q) && !o.blocked.has(id);
    });
    if (!otherId) {
      const anyOnline = [...clients.values()].some((o) => o.user && o.user.username.toLowerCase() === String(target).toLowerCase() && o.id !== id);
      send(id, { type: 'target-unavailable', target, busy: anyOnline });
      return;
    }
  } else {
    otherId = queue.find((q) => q !== id && q !== c.last && !c.blocked.has(q) && !clients.get(q)?.blocked.has(id));
  }
  if (!otherId) {
    queue.push(id);
    send(id, { type: 'waiting' });
    return;
  }
  queue = queue.filter((q) => q !== otherId);
  const o = clients.get(otherId);
  c.partner = otherId; o.partner = id;
  c.cash = false; o.cash = false;
  c.last = otherId; o.last = id;
  c.pairedAt = o.pairedAt = Date.now();
  send(id, { type: 'matched', initiator: true, seconds: 60, partner: o.user?.username || 'Guest' });
  send(otherId, { type: 'matched', initiator: false, seconds: 60, partner: c.user?.username || 'Guest' });
}

// Membership gate: while Stripe is configured, only active members can join the video queue.
const membershipRequired = () => db.enabled && stripePay.enabled;
async function canMatch(c) {
  if (!membershipRequired()) return true;
  if (!c.user) return false;
  const status = await db.memberStatus(c.user.id).catch(() => 'none');
  if (status === 'active') return true;
  send(c.id, { type: 'join-required', status });
  return false;
}
function gatedMatch(id, target) {
  const c = clients.get(id);
  if (!c) return;
  canMatch(c).then((ok) => { if (ok && clients.has(id)) match(id, target); });
}

function notifyUser(userId, msg) {
  for (const c of clients.values()) if (c.user && c.user.id === userId) send(c.id, msg);
}

wss.on('connection', async (ws, req) => {
  const id = crypto.randomUUID();
  const user = db.enabled ? await db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null) : null;
  if (db.enabled && !user) {
    ws.send(JSON.stringify({ type: 'login-required' }));
    ws.close();
    return;
  }
  clients.set(id, { id, ws, user, partner: null, cash: false, last: null, blocked: new Set(), reports: 0 });
  send(id, { type: 'hello', online: clients.size });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const c = clients.get(id);
    if (!c) return;
    switch (msg.type) {
      case 'find':
        unpair(id, 'next');
        gatedMatch(id, msg.target);
        break;
      case 'signal':
        if (c.partner) send(c.partner, { type: 'signal', data: msg.data });
        break;
      case 'cash':
        if (!c.partner) break;
        c.cash = true;
        send(c.partner, { type: 'partner-cash' });
        if (clients.get(c.partner)?.cash) {
          send(id, { type: 'connected' });
          send(c.partner, { type: 'connected' });
        }
        break;
      case 'pass':
      case 'next':
        unpair(id, msg.type);
        gatedMatch(id);
        break;
      case 'report': {
        const reported = c.partner;
        if (!reported) break;
        const reason = String(msg.reason || 'unspecified').slice(0, 200);
        console.log(JSON.stringify({ event: 'report', at: new Date().toISOString(), reporter: id, reported, reason }));
        c.blocked.add(reported);
        db.logReport(c.user?.id || null, clients.get(reported)?.user?.id || null, reason).catch(() => {});
        const r = clients.get(reported);
        if (r) r.reports = (r.reports || 0) + 1;
        unpair(id, 'reported');
        send(id, { type: 'report-received' });
        if (r && r.reports >= 3) { send(reported, { type: 'removed' }); r.ws.close(); }
        gatedMatch(id);
        break;
      }
      case 'tip': {
        const p = c.partner && clients.get(c.partner);
        if (!db.enabled || !c.user || !p || !p.user) { send(id, { type: 'tip-error', error: 'Tipping needs both players logged in.' }); break; }
        db.transfer(c.user.id, p.user.id, msg.amount, 'tip')
          .then((r) => {
            send(id, { type: 'tip-sent', amount: r.amount, net: r.net });
            send(p.id, { type: 'tip-received', from: c.user.username, net: r.net });
          })
          .catch((e) => send(id, { type: 'tip-error', error: e.message }));
        break;
      }
      case 'leave':
        unpair(id, 'left');
        queue = queue.filter((q) => q !== id);
        break;
    }
  });

  ws.on('close', () => {
    unpair(id, 'left');
    queue = queue.filter((q) => q !== id);
    clients.delete(id);
  });
});

// keep-alive pings so proxies don't drop idle sockets
setInterval(() => wss.clients.forEach((ws) => ws.readyState === 1 && ws.ping()), 25000);

db.init().catch((e) => console.error('DB init failed:', e.message));
server.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
