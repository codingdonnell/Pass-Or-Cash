const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const db = require('./db');
const stripePay = require('./stripe');
const mailer = require('./mailer');
const posts = require('./posts');
const profileLinks = require('./profile-links');
const media = require('./media');
const challenges = require('./challenges');
const rooms = require('./rooms');
const geo = require('./geo');
const bans = require('./bans');
const referrals = require('./referrals');
const tiers = require('./tiers');
tiers.configure({ paymentsOn: () => stripePay.enabled && db.enabled });
const messages = require('./messages');
const findFriends = require('./findfriends');
const live = require('./live');
const sfu = require('./sfu');
const shop = require('./shop');
const shopRoutes = require('./shop-routes');
const notifications = require('./notifications'); // wave 1: bell + Web Push
const social = require('./social');
const push = require('./push');
const access = require('./access');
const explore = require('./explore'); // wave 2
const schedule = require('./schedule');
const anniversary = require('./anniversary');
const twofa = require('./twofa'); // wave 3
const moderation = require('./moderation'); // wave 3
const paymentsPause = require('./payments-pause'); // admin switch: card payments paused (no Stripe Checkout)
const consent = require('./consent'); // compliance 2026-12-31: required checkbox + consent log at every paid button
const membership = require('./membership'); // compliance: in-site cancel, renewal dates, membership emails
const strikes = require('./strikes'); // compliance: free strikes + appeals (no report fees)
const gifts = require('./gifts'); // compliance: gift a token pack by card (no balance transfers)
const ageCheck = require('./age-check'); // compliance: date-of-birth screen at signup

const app = express();
const port = process.env.PORT || 3000;
// Camera and microphone are allowed for this site itself (take photos, record reels, calls, Go Live), never for
// embedded third-party frames. Set on every response so a proxy or CDN default can't leave the camera blocked.
app.use((req, res, next) => { res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self)'); next(); });

// Stripe webhook needs the raw body, so it is mounted before the JSON parser.
// Stripe events that mean "you have a new order" also land in the bell (wave 1).
const notifyFromStripe = (userId, msg) => {
  notifyUser(userId, msg);
  if (msg && msg.type === 'shop-sale') notifications.notify(userId, 'order', { text: `New sale (#${msg.order})! Ship it and add tracking to get paid.`, link: '/shop/orders', dedupe: `order:${msg.order}:sale` });
  if (msg && msg.type === 'shop-order') notifications.notify(userId, 'order', { text: `Order #${msg.order} is paid. The seller will ship it soon.`, link: '/shop/orders', dedupe: `order:${msg.order}:paid` });
};
stripePay.mount(app, { db, notifyUser: (...a) => notifyFromStripe(...a) });
// /advertise checkout carries the banner image, so it gets its own larger JSON limit before the global parser.
require('./advertise').mountEarly(app);
app.use(express.json());
// Payments paused (admin toggle on /admin, PAYMENTS_PAUSED env fallback): paid checkout routes answer 503 before any Stripe call.
app.use(paymentsPause.guard());
// 7-day account lock (2nd strike): only the allow-list in strikes.js works; everything else under /api answers 423.
app.use(strikes.guard((req) => viewer(req)));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'pass.html')));
for (const page of ['terms', 'privacy', 'refunds', 'guidelines', 'child-safety', 'reset', 'feed', 'challenges', 'cart-rush', 'farm', 'pets', 'tow', 'ledger', 'fatespark', 'courthouse', 'nails', 'beauty-supply']) {
  app.get(`/${page}`, (req, res) => res.sendFile(path.join(__dirname, `${page}.html`)));
}
const PUBLIC_FILES = new Set(['/app.css', '/messages-ui.js', '/webrtc.js', '/wallet.js', '/filters.js', '/profile.js', '/stripe-checkout.js', '/account.js', '/posts-ui.js', '/feed.js', '/challenges-ui.js', '/rooms-ui.js', '/find-friends.js', '/live-ui.js', '/live-stream.js', '/room-call.js', '/notify.js', '/ai-logo.png', '/ai-logo.webp', '/explainer.mp4', '/explainer-poster.jpg', '/sponsor-ui.js', '/reels-ui.js', '/pop.css', '/pop.js', '/cam.js', '/photo-cam.js', '/live-replay.js', '/social-ui.js', '/stories-ui.js', '/wave2-ui.js', '/explore-ui.js', '/duet-ui.js', '/compliance-ui.js', '/cart-rush.js', '/cart-rush.css', '/cart-rush-guess.js', '/cart-rush-racer.js', '/games.js', '/farm.js', '/farm.css', '/pets.js', '/pets.css', '/pets-sim.js', '/pets-art.js', '/pets-play.js', '/tow.js', '/tow.css', '/tow-render.js', '/tow-hook.js', '/game-touch.js', '/mini-icons.js', '/ledger.js', '/ledger.css', '/ledger-gen.js', '/ledger-art.js', '/fatespark.js', '/fatespark.css', '/fatespark-rules.js', '/fatespark-world.js', '/tycoon-kit.js', '/tycoon-kit.css', '/tycoon-icons.js', '/courthouse.js', '/nails.js', '/beauty-supply.js']);
app.get('/ledger/credits', (req, res) => res.sendFile(path.join(__dirname, 'ledger-credits.html')));
app.get('/fatespark/credits', (req, res) => res.sendFile(path.join(__dirname, 'fatespark-credits.html')));
for (const g of ['courthouse', 'nails', 'beauty-supply']) app.get(`/${g}/credits`, (req, res) => res.sendFile(path.join(__dirname, `${g}-credits.html`)));
app.get('/viewing-room', (req, res) => res.sendFile(path.join(__dirname, 'feed.html'))); // "Viewing Room" = the public feed (/feed)
app.get('/rooms', (req, res) => res.sendFile(path.join(__dirname, 'rooms.html')));
app.get('/rooms/:id(\\d+)', (req, res) => res.sendFile(path.join(__dirname, 'room.html')));
app.get('/u/:username', (req, res) => res.sendFile(path.join(__dirname, 'profile.html')));
app.get('/reels', (req, res) => res.sendFile(path.join(__dirname, 'reels.html')));
app.get(['/explore', '/explore/tags/:tag'], (req, res) => res.sendFile(path.join(__dirname, 'explore.html'))); // wave 2 search & explore
app.get('/find-friends', (req, res) => res.sendFile(path.join(__dirname, 'find-friends.html')));
app.get('/pricing', (req, res) => res.redirect(301, '/#pricing'));
app.get('/advertise', (req, res) => res.sendFile(path.join(__dirname, 'advertise.html')));
app.get('/advertise/status/:token', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Robots-Tag', 'noindex');
  res.sendFile(path.join(__dirname, 'advertise-status.html'));
});
app.get('/live', (req, res) => res.sendFile(path.join(__dirname, 'live.html')));
app.get('/live/:id(\\d+)', (req, res) => res.sendFile(path.join(__dirname, 'live-stream.html')));
app.get(['/messages', '/messages/:username'], (req, res) => res.sendFile(path.join(__dirname, 'messages.html')));
// Installable app (PWA): manifest, icons and a minimal service worker (Share to Pass or Cash on Android / desktop Chrome).
app.get('/manifest.webmanifest', (req, res) => { res.type('application/manifest+json'); res.setHeader('Cache-Control', 'public, max-age=3600'); res.sendFile(path.join(__dirname, 'manifest.webmanifest')); });
app.get('/sw.js', (req, res) => { res.type('application/javascript'); res.setHeader('Cache-Control', 'no-cache'); res.setHeader('Service-Worker-Allowed', '/'); res.sendFile(path.join(__dirname, 'sw.js')); });
app.get(/^\/icons\/(icon-(192|512)|icon-maskable-(192|512)|apple-touch-icon)\.png$/, (req, res) => { res.setHeader('Cache-Control', 'public, max-age=604800'); res.sendFile(path.join(__dirname, req.path)); });
app.get('/apple-touch-icon.png', (req, res) => res.sendFile(path.join(__dirname, 'icons/apple-touch-icon.png')));
// A share that reached the server (the service worker wasn't running yet): open the composer and say so.
app.post('/share-target', (req, res) => { req.resume(); res.redirect(303, '/post?shared=1&share_error=1'); });
// "+ Post" (phone tab bar, shared links): your own page with the post composer open. Logged out: home, sign up, then back here.
app.get('/post', async (req, res) => {
  const me = await viewer(req);
  const qs = new URLSearchParams(req.query || {}); qs.set('compose', '1');
  if (!me) return res.redirect(302, '/?auth=signup&next=' + encodeURIComponent('/post' + (Object.keys(req.query || {}).length ? '?' + new URLSearchParams(req.query).toString() : '')));
  res.redirect(302, '/u/' + encodeURIComponent(me.username) + '?' + qs.toString());
});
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

// ICE servers for logged-in players: Google STUN, plus Metered TURN when METERED_DOMAIN + METERED_API_KEY are set.
// TURN credentials are fetched server-side (the API key never reaches the browser) and cached for an hour.
const GOOGLE_STUN = { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] };
const TURN_CACHE_MS = 60 * 60 * 1000, TURN_FAIL_RETRY_MS = 60 * 1000;
let turnCache = { key: null, at: 0, servers: [], ok: false };
async function meteredIceServers() {
  const domain = String(process.env.METERED_DOMAIN || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const apiKey = String(process.env.METERED_API_KEY || '').trim();
  if (!domain || !apiKey || !/^[a-z0-9.-]+(:\d+)?$/i.test(domain)) return [];
  const key = crypto.createHash('sha256').update(domain + '|' + apiKey).digest('hex');
  const age = Date.now() - turnCache.at;
  if (turnCache.key === key && age < (turnCache.ok ? TURN_CACHE_MS : TURN_FAIL_RETRY_MS)) return turnCache.servers;
  try {
    const r = await fetch(`https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const list = await r.json();
    const servers = (Array.isArray(list) ? list : []).filter((x) => x && x.urls)
      .map((x) => ({ urls: x.urls, ...(x.username ? { username: String(x.username) } : {}), ...(x.credential ? { credential: String(x.credential) } : {}) }));
    turnCache = { key, at: Date.now(), servers, ok: true };
  } catch (e) {
    console.error('TURN credentials fetch failed:', e.message); // never logs the key
    turnCache = { key, at: Date.now(), servers: turnCache.key === key ? turnCache.servers : [], ok: false };
  }
  return turnCache.servers;
}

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
  try { await fn(req, res); } catch (e) { res.status(e.status === 410 ? 410 : 400).json({ error: e.message }); } // 410: a turned-off feature
};
// Like wrap, but keeps the error's own status (404, 409, 429...).
const postWrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(e.status || 400).json({ error: e.message }); } };
const needDb = (req, res, next) => (db.enabled ? next() : res.status(503).json({ error: 'Accounts are not set up yet.' }));
const viewer = (req) => (db.enabled ? db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null) : null);
async function requireUser(req, res, next) {
  req.user = await db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null);
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  next();
}
paymentsPause.mount(app, { requireAdmin, needDb });
app.get('/api/turn', needDb, requireUser, wrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ iceServers: [GOOGLE_STUN, ...(await meteredIceServers())] });
}));

app.get('/api/config', async (req, res) => res.json({ accounts: db.enabled, paymentsPaused: await paymentsPause.isPaused(), paymentsPausedMessage: paymentsPause.MESSAGE, stripeEnabled: stripePay.enabled && db.enabled, joinTokens: db.JOIN_TOKENS, pack15DailyLimit: stripePay.PRICES.pack15DailyLimit, feePercent: db.FEE_BPS / 100, signupBonus: db.SIGNUP_BONUS, dailyBonus: db.DAILY_BONUS, referralBonus: referrals.REFERRAL_BONUS, referralMonthlyCap: referrals.MONTHLY_CAP, liveEnabled: db.enabled && sfu.enabled(),
  freeTier: true, paidOnly: tiers.PAID_ONLY, consent: consent.texts(), monthlyUsd: membership.MONTHLY_CENTS / 100,
  giftCaps: { daily: gifts.DAILY_CAP, monthly: gifts.MONTHLY_CAP } }));
app.post('/api/signup', needDb, wrap(async (req, res) => {
  if (!req.body.adult) throw new Error('Please agree to the Terms to create an account.');
  // Date-of-birth screen: under 18 is refused, and this browser/IP can't retry with another date for 24 hours.
  let age;
  try { age = ageCheck.check(req.body.dob, clientIp(req)); } catch (e) {
    if (e.underage) return res.status(403).json({ error: e.message, underage: true });
    throw e;
  }
  const username = String(req.body.username || '').trim();
  // Optional "Who referred you?": checked before the account is made, so a typo never creates a half-referred account.
  const referredBy = await referrals.resolveReferrer(req.body.referrer, username);
  const r = await db.signupFull(username, String(req.body.password || ''), req.body.email, referredBy, { birthYear: age.birthYear });
  setSession(res, r.token);
  await geo.refreshUserGeo(r.userId, clientIp(req), true).catch((e) => console.error('geo refresh failed:', e.message));
  let referral = null;
  // Payments off: there is no join payment to wait for, so the referral pays out at signup.
  if (referredBy && !stripePay.enabled) {
    try {
      referral = await referrals.creditReferralNow(r.userId);
      if (referral) stripePay.notifyReferral(referral, notifyUser);
    } catch (e) { console.error('referral credit failed:', e.message); }
  }
  res.json({ ok: true, referred: !!referredBy, referralTokens: referral ? referrals.REFERRAL_BONUS : 0 });
}));
app.post('/api/login', needDb, wrap(async (req, res) => {
  let token;
  try { token = await db.login(String(req.body.username || '').trim(), String(req.body.password || '')); } catch (e) {
    if (!e.banned) throw e;
    // Banned (right password): no session. Unless permanent, hand out a 30-minute signed token for the $40 reinstatement checkout.
    const canPay = !e.permanent && stripePay.enabled;
    // appealToken: every banned account can send a free appeal (strikes.js), whatever the ban and whether payments are on.
    return res.status(403).json({ error: e.message, banned: true, permanent: e.permanent, reinstateUsd: bans.REINSTATE_CENTS / 100,
      reinstateToken: canPay ? bans.issueReinstateToken(e.userId) : null, appealToken: bans.issueReinstateToken(e.userId), paymentsOpen: stripePay.enabled });
  }
  // Wave 3: two-factor login. Right password + 2FA on → no session yet, a 10-minute challenge for the code step.
  const u0 = await db.userFromToken(token).catch(() => null);
  if (u0 && await twofa.isEnabled(u0.id)) { await db.logout(token); return res.json(await twofa.startChallenge(u0.id)); }
  setSession(res, token);
  // Coarse IP-based location, used only to match public rooms (see geo.js).
  const u = u0;
  if (u) await geo.refreshUserGeo(u.id, clientIp(req), true).catch((e) => console.error('geo refresh failed:', e.message));
  res.json({ ok: true });
}));
app.post('/api/logout', needDb, wrap(async (req, res) => {
  await db.logout(cookies(req)[SESSION_COOKIE]);
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; Max-Age=0`);
  res.json({ ok: true });
}));
app.get('/api/me', needDb, requireUser, wrap(async (req, res) => {
  geo.refreshUserGeo(req.user.id, clientIp(req)).catch(() => {}); // a visit: at most once a day
  const { id, username, tokens, earned, reward_halves, daily_ready, daily_next, member_status, stripe_customer_id, email } = req.user;
  const pack15Left = stripePay.enabled
    ? Math.max(0, stripePay.PRICES.pack15DailyLimit - await stripePay.store.pack15CountLast24h(id)) : null;
  // tokens = total spendable balance (may end in .5); tokens are in-app only and have no cash value.
  res.json({ username, tokens: db.balanceOf(req.user), regularTokens: tokens, rewardTokens: (reward_halves || 0) / 2, earned, dailyReady: !!daily_ready, dailyNext: daily_next, history: await db.history(id),
    memberStatus: member_status, member: member_status === 'active', billing: !!stripe_customer_id, pack15Left,
    tier: tiers.tier(req.user), joined: tiers.hasJoined(req.user), locked: tiers.lockedList(req.user),
    dailyAsReward: !tiers.isPaid(req.user),
    email: email || null, recoveryCodesLeft: await db.recoveryCodesLeft(id), friendRequests: await posts.incomingRequestCount(id),
    referral: await referrals.stats(id, username), unreadMessages: await messages.unreadCount(id),
    notifUnread: await notifications.unreadCount(id), privateAccount: !!req.user.private_account, followRequests: (await social.followRequests(id)).length,
    membership: await membership.state(id), lockedUntil: strikes.isLocked(req.user) ? req.user.locked_until : null,
    activeStrikes: (await strikes.activeStrikes(id)).length,
    ...(await require('./wave3-routes').meExtras(req.user)) }); // private: only ever sent to the account owner
}));
// Sends and tips between players are off (2026-12-31): tokens are only for site purchases. Old ledger rows are kept.
app.post('/api/send', (req, res) => res.status(410).json({ error: db.TRANSFERS_OFF_MESSAGE, tipsDisabled: true }));
app.post('/api/daily', needDb, requireUser, wrap(async (req, res) => {
  // Free (and not-yet-joined) accounts get the same 10 tokens as reward tokens, spendable in the service.
  res.json(await db.claimDaily(req.user.id, { reward: !tiers.isPaid(req.user) }));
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
  for (const c of clients.values()) if (c.user && c.user.id === userId && !c.passive) return true;
  return false;
}
app.get('/api/profile/:username', needDb, wrap(async (req, res) => {
  const p = await db.getProfile(req.params.username);
  if (!p) return res.status(404).json({ error: 'No player with that username.' });
  const me = await viewer(req);
  const isMe = !!me && me.id === p.id;
  res.setHeader('Cache-Control', 'private, no-store'); // per-viewer: locked posts, unlocks, and (for the owner) post keys
  // Wave 1: blocks, private accounts, follows.
  const blk = me && !isMe ? await access.blockState(me.id, p.id) : { iBlocked: false, theyBlocked: false };
  if (blk.theyBlocked) return res.status(404).json({ error: 'No player with that username.' });
  const seeAll = !blk.iBlocked && await access.canSeeAccount(p.id, me ? me.id : null, { admin: challenges.isAdmin(me), ownerPrivate: p.private_account });
  const fs = me && !isMe ? await social.followState(me.id, p.id) : { follow: 'none', followsMe: false };
  res.json({
    username: p.username, bio: p.bio, avatar: p.avatar, avatarUrl: db.avatarUrl(p.username, p.has_photo, p.avatar_ver), accent: p.accent, banner: p.banner, headline: p.headline,
    joined: p.created_at, anniversary: anniversary.info(p.created_at), online: isOnline(p.id), isMe,
    privateAccount: !!p.private_account, privateLocked: !seeAll && !blk.iBlocked, blocked: blk.iBlocked,
    follow: fs.follow, followsMe: fs.followsMe, ...(await social.counts(p.id)),
    followRequests: isMe ? await social.followRequests(p.id) : undefined,
    // iAddedThem: they can see my locked posts. theyAddedMe: I can see their locked posts.
    iAddedThem: !!me && !isMe && await posts.isFriend(me.id, p.id),
    theyAddedMe: !!me && !isMe && await posts.isFriend(p.id, me.id),
    // friendState (me → them): none | outgoing | incoming | friends. friends: their public (mutual) friends list.
    friendState: me && !isMe ? await posts.friendState(me.id, p.id) : 'none',
    friends: await posts.listFriends(p.id),
    friendRequests: isMe ? await posts.incomingRequestCount(p.id) : undefined,
    referral: isMe ? await referrals.stats(p.id, p.username) : undefined, // private: only on your own page
    links: await profileLinks.get(p.id), // social / website / custom links, always https (profile-links.js)
    ...(await require('./wave3-routes').profileExtras(p.id, me, isMe)), // wave 3: verified ✓, fan subscription offer
    posts: seeAll ? await posts.listForProfile(p.id, me ? me.id : null, { admin: challenges.isAdmin(me) }) : []
  });
}));
app.get('/api/profile-options', (req, res) => res.json({ avatars: db.AVATARS, accents: db.ACCENTS, banners: db.BANNERS, maxPosts: posts.MAX_POSTS, captionMax: posts.CAPTION_MAX,
  reelCaptionMax: posts.REEL_CAPTION_MAX, reelMaxSeconds: posts.REEL_MAX_MS / 1000, maxReels: posts.MAX_REELS, reelMaxMb: media.VIDEO_MAX_BYTES / 1024 / 1024 }));
app.post('/api/profile', needDb, requireUser, wrap(async (req, res) => {
  await db.updateProfile(req.user.id, req.body || {});
  res.json({ ok: true });
}));
// Profile links: free and paid members. Body { links: [{ type, url, label }] }; an empty url removes that link.
app.put('/api/profile/links', needDb, requireUser, postWrap(async (req, res) => {
  if (limited('links:' + req.user.id, 30, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many changes. Try again later.' });
  res.json({ ok: true, links: await profileLinks.set(req.user.id, req.body?.links) });
}));
app.get('/api/profile-links/options', (req, res) => res.json({ platforms: Object.fromEntries(Object.entries(profileLinks.PLATFORMS).map(([k, v]) => [k, v.name])),
  max: profileLinks.MAX_LINKS, maxCustom: profileLinks.MAX_CUSTOM, labelMax: profileLinks.LABEL_MAX }));
// Report a player's page (its links, bio, photo, headline). One report per reporter per page per 24 hours.
app.post('/api/profile/:username/report', needDb, requireUser, postWrap(async (req, res) => {
  if (limited('profile-report:' + req.user.id, 20, 60 * 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
  const id = await db.userIdByName(String(req.params.username || '').replace(/^\$/, '').trim());
  if (!id) return res.status(404).json({ error: 'No player with that username.' });
  const r = await profileLinks.report(req.user.id, id, req.body?.reason);
  console.log(JSON.stringify({ event: 'profile-report', at: new Date().toISOString(), reporter: req.user.id, reported: id }));
  res.json({ ok: true, ...r });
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
// Upload: raw body (image/*, video/* or audio/*), caption in X-Caption (URI-encoded), X-Visibility: public | locked | private | key.
// Music: X-Post-Type: music, X-Title (URI-encoded, required), X-Music-Rights: yes (poster owns or has the rights).
// Pay-to-unlock: X-Price (5-1000 tokens; paid members only) and X-Content-Confirm: yes (no nudity/sexual content, owns it).
// Reels: X-Post-Type: reel, a video up to 60 s / 15 MB; X-Duration = seconds the browser measured (used when the file
// doesn't say). Public / locked (Friends) / private only; caption up to 150 characters.
const hdr = (req, name) => { const v = req.headers[name] || ''; try { return decodeURIComponent(v); } catch { return String(v); } };
async function handleUpload(req, res, visibility) {
  if (limited('post:' + req.user.id, 60, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many uploads. Try again in an hour.' });
  const caption = hdr(req, 'x-caption'), audience = hdr(req, 'x-audience');
  // Key-locked posts: optional custom key in X-Post-Key (URI-encoded); otherwise the server makes one.
  const key = hdr(req, 'x-post-key');
  const price = posts.parsePrice(req.headers['x-price']);
  if (price > 0 && tiers.locked(req.user, 'sellPosts')) return res.status(403).json(tiers.upgradeError('sellPosts'));
  // Wave 3: the browser's nudity check token (X-Mod-Token). Missing / invalid / borderline → stored hidden for admin review.
  const upBuf = Buffer.isBuffer(req.body) ? req.body : null;
  const sniffed = upBuf ? media.sniff(upBuf) : null;
  const modDecision = upBuf ? moderation.decide(req.user.id, upBuf, String(req.headers['x-mod-token'] || ''), { mime: sniffed ? sniffed.mime : '' }) : { status: 'ok' };
  const r = await posts.createPost(req.user.id, upBuf, { caption, visibility, audience, key, price, moderation: modDecision,
    postType: String(req.headers['x-post-type'] || '').toLowerCase(), title: hdr(req, 'x-title'),
    rightsConfirmed: req.headers['x-music-rights'], contentConfirmed: req.headers['x-content-confirm'],
    durationMs: req.headers['x-duration'] ? Number(req.headers['x-duration']) * 1000 : null, origin: String(req.headers['x-origin'] || '').toLowerCase(),
    // Wave 2: duets / stitches (X-Remix-Of = the original reel's id, X-Remix-Kind = duet | stitch) and the owner's toggle.
    remixOf: req.headers['x-remix-of'] || null, remixKind: req.headers['x-remix-kind'] || null, duetsAllowed: req.headers['x-duets-allowed'] });
  if (r.reward) notifyUser(req.user.id, { type: 'tokens-received' });
  if (r.underReview) { console.log(JSON.stringify({ event: 'upload-review', at: new Date().toISOString(), user: req.user.id, post: r.id, reason: modDecision.reason })); res.json(r); return; }
  social.notifyPostMentions(req.user.id, r.id).catch(() => {});
  explore.indexPost(r.id).catch(() => {});
  if (r.remix) {
    notifications.notify(r.remix.creatorId, 'remix', { actorId: req.user.id, postId: r.id, text: `made a ${r.remix.kind} with your reel`, link: `/reels?r=${r.id}`, dedupe: `remix:${r.id}` });
    delete r.remix.creatorId;
  }
  res.json(r);
}
const rawMediaSmall = express.raw({ type: ['image/*', 'video/*', 'audio/*', 'application/octet-stream'], limit: '16mb' });
// A Go Live replay (X-Post-Type: replay) may be up to 40 MB; everything else keeps the 16 MB body limit.
const rawReplay = express.raw({ type: ['video/*', 'application/octet-stream'], limit: '41mb' });
const rawMedia = (req, res, next) => {
  const replay = String(req.headers['x-post-type'] || '').toLowerCase() === 'replay';
  (replay ? rawReplay : rawMediaSmall)(req, res, (err) => {
    if (!err) return next();
    if (err.type === 'entity.too.large') return res.status(413).json({ error: replay ? 'Live replays must be under 40 MB. Trim it shorter.' : 'That file is too big. Photos up to 5 MB, videos and reels up to 15 MB, songs up to 10 MB.' });
    res.status(err.status || 400).json({ error: 'Upload failed.' });
  });
};
app.post('/api/posts', needDb, requireUser, rawMedia, postWrap(async (req, res) => handleUpload(req, res, String(req.headers['x-visibility'] || 'public'))));
// Link posts: preview a URL (Open Graph card or the site's official player), then share it.
const linkmeta = require('./linkmeta');
app.post('/api/link-preview', needDb, requireUser, postWrap(async (req, res) => {
  if (limited('linkprev:' + req.user.id, 30, 60 * 1000)) return res.status(429).json({ error: 'Too many previews. Wait a minute.' });
  res.json(await linkmeta.preview(req.body?.url));
}));
app.post('/api/posts/link', needDb, requireUser, postWrap(async (req, res) => {
  if (limited('post:' + req.user.id, 60, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many posts. Try again in an hour.' });
  const b = req.body || {};
  const lp = await posts.createLinkPost(req.user.id, { url: b.url, caption: b.caption, visibility: b.visibility, audience: b.audience, key: b.key });
  social.notifyPostMentions(req.user.id, lp.id).catch(() => {});
  explore.indexPost(lp.id).catch(() => {});
  res.json(lp);
}));
app.get('/api/posts/:id/media', needDb, wrap(async (req, res) => {
  const me = await viewer(req);
  const r = await posts.getPostMedia(parseInt(req.params.id, 10) || 0, me ? me.id : null, { admin: challenges.isAdmin(me) });
  if (r.status === 403) return res.status(403).json({ error: 'Locked. Only people the poster shared it with can see this post.' });
  if (r.status !== 200) return res.status(404).end();
  const p = r.post;
  // Wave 3 creator stats: a view per viewer per day (reels keep their own view call).
  if (p.kind !== 'reel' && !p.removed && !(req.headers.range && !/^bytes=0-/.test(req.headers.range))) {
    const vk = me ? 'u' + me.id : 'a' + crypto.createHash('sha256').update(`${VIEW_SALT}|${clientIp(req)}|${req.headers['user-agent'] || ''}`).digest('hex').slice(0, 32);
    posts.recordMediaView(p.id, vk, p.user_id, me ? me.id : null).catch(() => {});
  }
  media.sendBytes(req, res, p.data, p.mime, p.visibility === 'public' && !(p.price > 0) ? 'public, max-age=3600' : 'private, no-store');
}));
// Music cover art and paid-post previews (small images). Owner uploads them right after creating the post.
const rawImage = express.raw({ type: ['image/*', 'application/octet-stream'], limit: '3mb' });
for (const which of ['cover', 'preview']) {
  app.put(`/api/posts/:id/${which}`, needDb, requireUser, rawImage, postWrap(async (req, res) => {
    if (limited('post-img:' + req.user.id, 60, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many uploads. Try again in an hour.' });
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    const id = parseInt(req.params.id, 10) || 0;
    const out = which === 'cover' ? await posts.setCover(req.user.id, id, buf) : await posts.setPreview(req.user.id, id, buf);
    // Wave 3: music cover art is checked in the browser too; one without a valid token sends its post to review.
    if (which === 'cover' && buf && moderation.decide(req.user.id, buf, String(req.headers['x-mod-token'] || '')).status !== 'ok') await moderation.flagPost(id, 'Cover art without a passing browser check');
    res.json(out);
  }));
  app.get(`/api/posts/:id/${which}`, needDb, wrap(async (req, res) => {
    const me = await viewer(req);
    const r = await posts.getPostImage(parseInt(req.params.id, 10) || 0, me ? me.id : null, which, { admin: challenges.isAdmin(me) });
    if (r.status === 403) return res.status(403).json({ error: 'Locked.' });
    if (r.status !== 200) return res.status(404).end();
    media.sendBytes(req, res, r.data, r.mime, r.public ? 'public, max-age=86400' : 'private, no-store');
  }));
}
// Pay-to-unlock (spend tokens to unlock a paid post).
// Turned off 2026-12-31 (tokens are only for site purchases, never moved between members): always 410.
app.post('/api/posts/:id/buy', (req, res) => res.status(410).json({ error: posts.PAID_POSTS_OFF_MESSAGE, gone: true }));
// Creator: pause / resume new sales (buyers keep access).
app.put('/api/posts/:id/sales', needDb, requireUser, postWrap(async (req, res) => {
  res.json(await posts.setSalesPaused(req.user.id, parseInt(req.params.id, 10) || 0, !!req.body?.paused));
}));
app.delete('/api/posts/:id', needDb, requireUser, wrap(async (req, res) => {
  res.json({ ok: true, ...(await posts.deletePost(req.user.id, parseInt(req.params.id, 10) || 0)) });
}));
// Private posts: the poster reads and changes who can see it (mutual friends only).
app.get('/api/posts/:id/audience', needDb, requireUser, wrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ...(await posts.getAudience(req.user.id, parseInt(req.params.id, 10) || 0)), friends: await posts.listFriends(req.user.id), max: posts.MAX_AUDIENCE });
}));
app.put('/api/posts/:id/audience', needDb, requireUser, wrap(async (req, res) => {
  res.json(await posts.setAudience(req.user.id, parseInt(req.params.id, 10) || 0, req.body?.usernames));
}));
// Key-locked posts. The key itself is only ever returned to the poster.
app.post('/api/posts/:id/unlock', needDb, requireUser, postWrap(async (req, res) => {
  res.json(await posts.unlockWithKey(req.user.id, parseInt(req.params.id, 10) || 0, req.body?.key));
}));
app.get('/api/posts/:id/key', needDb, requireUser, postWrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await posts.getKey(req.user.id, parseInt(req.params.id, 10) || 0));
}));
app.put('/api/posts/:id/key', needDb, requireUser, postWrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await posts.changeKey(req.user.id, parseInt(req.params.id, 10) || 0, req.body?.key));
}));
app.post('/api/posts/:id/report', needDb, requireUser, wrap(async (req, res) => {
  res.json({ ok: true, ...(await posts.reportPost(req.user.id, parseInt(req.params.id, 10) || 0, req.body?.reason)) });
}));
app.post('/api/posts/:id/react', needDb, requireUser, wrap(async (req, res) => {
  // Members only while paid membership is on (stops free throwaway accounts from farming likes).
  if (tiers.locked(req.user, 'reactions')) return res.status(403).json(tiers.upgradeError('reactions'));
  if (limited('react:' + req.user.id, 120, 60 * 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
  const r = await posts.react(req.user.id, parseInt(req.params.id, 10) || 0, req.body?.reaction ?? null);
  notifyUser(r.posterId, { type: 'tokens-received' });
  if (r.reaction === 'like' && r.prev !== 'like') {
    const pid = parseInt(req.params.id, 10) || 0, meta = await posts.getPostMeta(pid);
    notifications.notify(r.posterId, 'like', { actorId: req.user.id, postId: pid, text: `liked your ${r.kind === 'reel' ? 'reel' : r.kind === 'music' ? 'song' : 'post'}`,
      link: r.kind === 'reel' ? `/reels?r=${pid}` : `/u/${encodeURIComponent(meta?.username || '')}?p=${pid}`, dedupe: `like:${req.user.id}:${pid}`, dedupeHours: 24 * 30 });
  }
  // Wave 3: the poster hides like counts → the reactor gets no numbers back either.
  const hidden = require('./privacy').parse((await db.pool.query('SELECT privacy FROM users WHERE id = $1', [r.posterId])).rows[0]?.privacy).hideLikes;
  res.json(hidden ? { reaction: r.reaction, likes: null, dislikes: null, likesHidden: true } : { reaction: r.reaction, likes: r.likes, dislikes: r.dislikes });
}));
app.get('/api/feed', needDb, wrap(async (req, res) => {
  const me = await viewer(req);
  res.setHeader('Cache-Control', 'private, no-store');
  res.json(await posts.feed(me ? me.id : null, req.query.before, { admin: challenges.isAdmin(me), filter: req.query.filter === 'following' ? 'following' : 'all' }));
}));
// ---------- Reels ----------
// GET /api/reels?tab=foryou&offset=N (ranked) or ?tab=following&before=ID (friends, newest first).
app.get('/api/reels', needDb, wrap(async (req, res) => {
  const me = await viewer(req);
  res.setHeader('Cache-Control', 'private, no-store');
  res.json(await posts.reelsFeed(me ? me.id : null, { tab: req.query.tab === 'following' ? 'following' : 'foryou', offset: req.query.offset, before: req.query.before, admin: challenges.isAdmin(me) }));
}));
app.get('/api/reels/:id', needDb, wrap(async (req, res) => {
  const me = await viewer(req);
  res.setHeader('Cache-Control', 'private, no-store');
  const r = await posts.getReel(parseInt(req.params.id, 10) || 0, me ? me.id : null, { admin: challenges.isAdmin(me) });
  if (r.status === 403) return res.status(403).json({ error: r.privateAccount ? 'This account is private. Follow them to see their reels.' : 'Only friends of this player can see this reel.', locked: true });
  if (r.status !== 200) return res.status(404).json({ error: 'Reel not found.' });
  res.json({ reel: r.reel });
}));
// A view: once per viewer per reel per day. Logged-out viewers are told apart by a hash of IP + browser (never stored raw).
const VIEW_SALT = process.env.VIEW_SALT || 'poc-reel-views';
app.post('/api/reels/:id/view', needDb, postWrap(async (req, res) => {
  const me = await viewer(req);
  const ip = clientIp(req);
  if (limited('reel-view:' + (me ? 'u' + me.id : ip), 600, 60 * 60 * 1000)) return res.status(429).json({ error: 'Slow down a little.' });
  const anonKey = me ? null : crypto.createHash('sha256').update(`${VIEW_SALT}|${ip}|${req.headers['user-agent'] || ''}`).digest('hex').slice(0, 32);
  res.json(await posts.recordView(parseInt(req.params.id, 10) || 0, { viewerId: me ? me.id : null, anonKey, admin: challenges.isAdmin(me) }));
}));
// Friends: requests must be accepted; accepted friends see each other's locked posts.
const friendLimit = (key, max) => (req, res, next) => (limited(key + ':' + req.user.id, max, 60 * 60 * 1000)
  ? res.status(429).json({ error: 'Slow down a little. Try again soon.' }) : next());
const frSend = friendLimit('friend-send', 60), frAct = friendLimit('friend-act', 300);
async function sendRequest(req, res) {
  const r = await posts.sendFriendRequest(req.user.id, req.body?.username);
  if (r.status === 'requested') notifyUser(r.toId, { type: 'friend-request', from: req.user.username });
  if (r.status === 'friends') notifyUser(r.toId, { type: 'friend-accepted', by: req.user.username });
  if (r.status === 'requested') notifications.notify(r.toId, 'friend_request', { actorId: req.user.id, text: 'sent you a friend request', link: `/u/${encodeURIComponent(r.username)}`, dedupe: `fr:${req.user.id}`, dedupeHours: 24 * 7 });
  if (r.status === 'friends') notifications.notify(r.toId, 'friend_accept', { actorId: req.user.id, text: 'is now your friend', link: `/u/${encodeURIComponent(req.user.username)}` });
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
  notifications.notify(r.fromId, 'friend_accept', { actorId: req.user.id, text: 'accepted your friend request', link: `/u/${encodeURIComponent(req.user.username)}` });
  res.json({ username: r.username, status: r.status });
}));
app.post('/api/friends/requests/:username/decline', needDb, requireUser, frAct, wrap(async (req, res) => res.json(await posts.declineFriendRequest(req.user.id, req.params.username))));
app.delete('/api/friends/requests/:username', needDb, requireUser, frAct, wrap(async (req, res) => res.json(await posts.cancelFriendRequest(req.user.id, req.params.username))));
// Find friends: username search (prefix matches first, then contains) and "People you may know".
app.get('/api/users/search', needDb, requireUser, wrap(async (req, res) => {
  const q = findFriends.cleanQuery(req.query.q);
  if (q.length < findFriends.SEARCH_MIN) return res.status(400).json({ error: `Type at least ${findFriends.SEARCH_MIN} characters.`, results: [] });
  if (limited('user-search:' + req.user.id, 60, 60 * 1000)) return res.status(429).json({ error: 'Too many searches. Wait a moment and try again.' });
  res.json({ q, results: await findFriends.search(req.user.id, q) });
}));
app.get('/api/friends/suggestions', needDb, requireUser, wrap(async (req, res) => res.json({ suggestions: await findFriends.suggestions(req.user.id) })));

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
  const premiumLocked = me ? tiers.locked(me, 'premiumFilters') : !!tiers.PAID_ONLY.premiumFilters && stripePay.enabled;
  res.json(Object.entries(db.FILTERS).map(([key, f]) => ({ key, name: f.name, price: f.price, owned: f.price === 0 || owned.includes(key),
    paidOnly: f.price > 0 && premiumLocked && !owned.includes(key) })));
}));
app.post('/api/filters/:key/buy', needDb, requireUser, wrap(async (req, res) => {
  if (db.FILTERS[req.params.key]?.price > 0 && tiers.locked(req.user, 'premiumFilters')) return res.status(403).json(tiers.upgradeError('premiumFilters'));
  res.json(await db.buyFilter(req.user.id, req.params.key));
}));

// ---------- Private messages (mutual friends only) ----------
// Members only while paid membership is on (same gate as matching). Reading your history stays open.
const dmGate = (req, res, next) => (!tiers.hasJoined(req.user)
  ? res.status(403).json(tiers.joinError('send messages')) : next());
const dmWrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
};
const rawDm = express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' });
app.get('/api/messages', needDb, requireUser, dmWrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ conversations: await messages.conversations(req.user.id), unread: await messages.unreadCount(req.user.id),
    friends: await posts.listFriends(req.user.id), textMax: messages.TEXT_MAX,
    membersOnly: stripePay.enabled, member: tiers.hasJoined(req.user), tier: tiers.tier(req.user) });
}));
app.get('/api/messages/photo/:id', needDb, async (req, res) => {
  const me = await viewer(req);
  const p = me ? await messages.photo(me.id, req.params.id).catch(() => null) : null;
  if (!p) return res.status(404).end();
  media.sendBytes(req, res, p.data, p.mime, 'private, no-store');
});
app.get('/api/messages/:username', needDb, requireUser, dmWrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const t = await messages.thread(req.user.id, req.params.username, req.query.before);
  if (t.marked) notifyUser(req.user.id, { type: 'dm-read' }); // other tabs update their badge
  res.json({ ...t, textMax: messages.TEXT_MAX, membersOnly: stripePay.enabled, member: tiers.hasJoined(req.user), tier: tiers.tier(req.user) });
}));
// Send: JSON { text } or a raw photo body (JPEG/PNG/WebP) with the text URI-encoded in X-Text.
app.post('/api/messages/:username', needDb, requireUser, dmGate, rawDm, dmWrap(async (req, res) => {
  if (limited('dm-min:' + req.user.id, 30, 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. You can send 30 messages a minute.' });
  let text, photo = null;
  if (Buffer.isBuffer(req.body)) {
    photo = req.body;
    try { text = decodeURIComponent(String(req.headers['x-text'] || '')); } catch { text = String(req.headers['x-text'] || ''); }
  } else text = req.body?.text;
  const r = await messages.send(req.user.id, req.params.username, { text, photo });
  const msgFor = (meId) => messages.shape(r.row, meId);
  notifyUser(r.other.id, { type: 'dm', from: req.user.username, message: msgFor(r.other.id) });
  notifyUser(req.user.id, { type: 'dm', to: r.other.username, message: msgFor(req.user.id) }); // my other tabs
  res.json({ message: msgFor(req.user.id) });
}));
app.post('/api/messages/:username/read', needDb, requireUser, dmWrap(async (req, res) => {
  const other = await db.userIdByName(String(req.params.username || '').replace(/^\$/, ''));
  const n = other ? await messages.markRead(req.user.id, other) : 0;
  if (n) notifyUser(req.user.id, { type: 'dm-read' });
  res.json({ ok: true, unread: await messages.unreadCount(req.user.id) });
}));
app.post('/api/messages/:username/block', needDb, requireUser, dmWrap(async (req, res) => {
  const r = await messages.block(req.user.id, req.params.username);
  res.json({ ok: true, username: r.other.username, blocked: true });
}));
app.post('/api/messages/:username/unblock', needDb, requireUser, dmWrap(async (req, res) => {
  const r = await messages.unblock(req.user.id, req.params.username);
  res.json({ ok: true, username: r.other.username, blocked: false });
}));
app.post('/api/messages/:username/report', needDb, requireUser, dmWrap(async (req, res) => {
  if (limited('dm-report:' + req.user.id, 30, 60 * 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
  const r = await messages.report(req.user.id, req.params.username, req.body?.reason);
  console.log(JSON.stringify({ event: 'dm-report', at: new Date().toISOString(), reporter: req.user.id, reported: r.other.id }));
  res.json({ ok: true, username: r.other.username, reported: true, blocked: true });
}));

// ---------- Daily challenges ----------
// Admin = a username listed in ADMIN_USERNAMES (comma-separated, case-insensitive; unset → 'ancientintelligenz').
// ---------- Join free (free tier: 0 tokens, no join tokens, no referral bonus) ----------
app.post('/api/join/free', needDb, requireUser, wrap(async (req, res) => {
  if (!stripePay.enabled) return res.json({ ok: true, tier: 'paid' }); // payments off: everyone is already in
  if (req.user.member_status === 'active') return res.status(409).json({ error: "You're already a paid member." });
  if (req.user.member_status !== 'free') await db.pool.query("UPDATE users SET member_status = 'free' WHERE id = $1 AND member_status <> 'active'", [req.user.id]);
  res.json({ ok: true, tier: 'free', tokens: db.balanceOf(req.user) });
}));

// ---------- Free-join promo code (owner sets JOIN_PROMO_CODE on Render; never in the repo) ----------
// One use per account; JOIN_PROMO_MAX caps total uses (default 25). Gives membership without the $20, and 0 tokens.
const PROMO_CODE = String(process.env.JOIN_PROMO_CODE || '').trim().toUpperCase();
const PROMO_MAX = parseInt(process.env.JOIN_PROMO_MAX || '25', 10) || 25;
function promoMatches(code) {
  const a = Buffer.from(String(code || '').trim().toUpperCase()), b = Buffer.from(PROMO_CODE);
  return PROMO_CODE.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}
app.post('/api/promo/redeem', needDb, requireUser, wrap(async (req, res) => {
  if (limited('promo:' + req.user.id, 10, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many tries. Try again in an hour.' });
  if (req.user.member_status === 'active') return res.status(409).json({ error: "You're already a member." });
  if (!promoMatches(req.body?.code)) return res.status(400).json({ error: 'That code is not valid.' });
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const used = (await client.query('SELECT count(*)::int AS n FROM promo_redemptions WHERE code = $1', [PROMO_CODE])).rows[0].n;
    if (used >= PROMO_MAX) { await client.query('ROLLBACK'); return res.status(410).json({ error: 'This code has been used up.' }); }
    const had = await client.query('SELECT 1 FROM promo_redemptions WHERE user_id = $1', [req.user.id]);
    if (had.rows.length) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'You already used a promo code on this account.' }); }
    await client.query('INSERT INTO promo_redemptions (user_id, code) VALUES ($1, $2)', [req.user.id, PROMO_CODE]); // PK makes a race fail
    await client.query("UPDATE users SET member_status = 'active' WHERE id = $1", [req.user.id]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  res.json({ ok: true, member: true });
}));
app.get('/api/admin/promo', needDb, requireAdmin, wrap(async (req, res) => {
  const n = PROMO_CODE ? (await db.pool.query('SELECT count(*)::int AS n FROM promo_redemptions WHERE code = $1', [PROMO_CODE])).rows[0].n : 0;
  res.json({ active: !!PROMO_CODE, used: n, max: PROMO_MAX });
}));

async function requireAdmin(req, res, next) {
  req.user = await db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null);
  if (!challenges.isAdmin(req.user)) return res.status(403).json({ error: 'Admins only.' });
  next();
}
const idParam = (req) => parseInt(req.params.id, 10) || 0;
const forbiddenPage = '<!doctype html><meta charset="utf-8"><title>Forbidden</title><body style="font-family:sans-serif;background:#241438;color:#fff;padding:2rem"><h1>403</h1><p>Admins only. <a style="color:#ff8fc4" href="/">Log in</a> with an admin account.</p></body>';
// ---------- Admin: account bans (owner-only, same ADMIN_USERNAMES rule) ----------
app.get('/admin', async (req, res) => {
  const u = db.enabled ? await db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null) : null;
  if (!challenges.isAdmin(u)) return res.status(403).type('html').send(forbiddenPage);
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'admin.html'));
});
const adminTarget = async (req) => {
  const id = await db.pool.query('SELECT id FROM users WHERE lower(username) = lower($1)', [String(req.params.username || '').replace(/^\$/, '').trim()]).then((r) => r.rows[0]?.id);
  if (!id) throw Object.assign(new Error('No player with that username.'), { status: 404 });
  return id;
};
const shapeBan = (u) => ({ username: u.username, banned: u.is_banned, permanent: u.ban_permanent, reason: u.ban_reason, bannedAt: u.banned_at,
  tokens: u.tokens, earned: u.earned, rewardTokens: (u.reward_halves || 0) / 2, memberStatus: u.member_status });
const adminWrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(e.status || 400).json({ error: e.message }); } };
// Admin: a player's links and profile reports; clear all their links.
app.get('/api/admin/users/:username/links', needDb, requireAdmin, adminWrap(async (req, res) => {
  const id = await adminTarget(req);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ links: await profileLinks.get(id), reports: await profileLinks.reportsFor(id) });
}));
app.post('/api/admin/users/:username/clear-links', needDb, requireAdmin, adminWrap(async (req, res) => {
  const id = await adminTarget(req);
  const r = await profileLinks.clear(id);
  console.log(JSON.stringify({ event: 'admin-clear-links', at: new Date().toISOString(), admin: req.user.id, user: id, cleared: r.cleared }));
  res.json({ ok: true, ...r, links: [] });
}));
app.get('/api/admin/users/:username', needDb, requireAdmin, adminWrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(shapeBan(await bans.status(await adminTarget(req))));
}));
app.post('/api/admin/users/:username/ban', needDb, requireAdmin, adminWrap(async (req, res) => {
  const id = await adminTarget(req);
  if (id === req.user.id) throw new Error("You can't ban your own account.");
  const u = await bans.ban(id, { permanent: !!req.body?.permanent, reason: req.body?.reason });
  dropUser(id);
  await live.endForHost(id, 'banned').catch(() => {});
  res.json(shapeBan(u));
}));
app.post('/api/admin/users/:username/unban', needDb, requireAdmin, adminWrap(async (req, res) => {
  res.json(shapeBan(await bans.unban(await adminTarget(req))));
}));
// ---------- Admin: paid (pay-to-unlock) posts ----------
// Paid posts reported by 3 buyers are hidden with sales paused (status 'pending'). Admin restores them, or refunds the
// unlocks (tokens back to buyers, creator share reversed).
app.get('/api/admin/paid-posts', needDb, requireAdmin, adminWrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ posts: await posts.adminListPaid({ flaggedOnly: req.query.flagged === '1' }) });
}));
app.get('/api/admin/paid-posts/:id/purchases', needDb, requireAdmin, adminWrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ purchases: await posts.adminPurchases(idParam(req)) });
}));
app.post('/api/admin/paid-posts/:id/refund', needDb, requireAdmin, adminWrap(async (req, res) => {
  const r = await posts.adminRefundPost(req.user.id, idParam(req));
  console.log(JSON.stringify({ event: 'paid-post-refund', at: new Date().toISOString(), admin: req.user.id, post: r.id, refunds: r.refunds, tokens: r.tokens, short: r.short }));
  for (const b of new Set(r.buyerIds)) notifyUser(b, { type: 'tokens-received' });
  res.json({ id: r.id, refunds: r.refunds, tokens: r.tokens, short: r.short });
}));
app.post('/api/admin/purchases/:id/refund', needDb, requireAdmin, adminWrap(async (req, res) => {
  const r = await posts.adminRefundPurchase(req.user.id, idParam(req));
  console.log(JSON.stringify({ event: 'purchase-refund', at: new Date().toISOString(), admin: req.user.id, purchase: r.id, tokens: r.refunded, short: r.short }));
  if (r.buyerId) notifyUser(r.buyerId, { type: 'tokens-received' });
  res.json({ id: r.id, already: !!r.already, refunded: r.refunded || 0, short: r.short || 0 });
}));
app.post('/api/admin/paid-posts/:id/restore', needDb, requireAdmin, adminWrap(async (req, res) => res.json(await posts.adminRestorePost(idParam(req)))));
app.post('/api/admin/paid-posts/:id/pause', needDb, requireAdmin, adminWrap(async (req, res) => res.json(await posts.adminSetSalesPaused(idParam(req), req.body?.paused !== false))));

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
    notifications.notify(r.userId, 'challenge', { text: approve ? `Challenge approved! +${r.paid} reward tokens.` : 'Your challenge submission was not approved.', link: '/challenges' });
    res.json(r);
  }));
}
app.get('/api/challenges', needDb, wrap(async (req, res) => {
  const me = await viewer(req);
  res.json({ ...(await challenges.listForUser(me)), loggedIn: !!me,
    membersOnly: stripePay.enabled, member: !!me && tiers.hasJoined(me), tier: me ? tiers.tier(me) : null, isAdmin: challenges.isAdmin(me) });
}));
// Members only while paid membership is on (same gate as reactions: stops throwaway accounts farming rewards).
const challengeGate = (req, res, next) => (!tiers.hasJoined(req.user)
  ? res.status(403).json(tiers.joinError('earn challenge rewards')) : next());
app.post('/api/challenges/:id/claim', needDb, requireUser, challengeGate, wrap(async (req, res) => {
  if (limited('chal:' + req.user.id, 60, 60 * 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
  const cr = await challenges.claim(req.user.id, idParam(req));
  notifications.notify(req.user.id, 'challenge', { text: `Challenge completed! +${cr.reward} reward tokens.`, link: '/challenges' });
  res.json(cr);
}));
app.post('/api/challenges/:id/submit', needDb, requireUser, challengeGate, wrap(async (req, res) => {
  if (limited('chal:' + req.user.id, 60, 60 * 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
  res.json(await challenges.submit(req.user.id, idParam(req), { post: req.body?.post, note: req.body?.note }));
}));

// ---------- Group rooms (friends-only, invite-only, up to 6 people) ----------
// Members only while paid membership is on (same gate as matching). No tips or token sends inside rooms.
// Joining a room needs a (free or paid) membership; creating one, and inviting to it, is paid-only (tiers.PAID_ONLY.createRooms).
const roomGate = (req, res, next) => (tiers.locked(req.user, 'createRooms')
  ? res.status(403).json(tiers.upgradeError('createRooms')) : next());
const roomLimit = (key, max) => (req, res, next) => (limited(key + ':' + req.user.id, max, 60 * 60 * 1000)
  ? res.status(429).json({ error: 'Slow down a little. Try again soon.' }) : next());
const liveCount = (roomId) => new Set([...(roomLive.get(roomId)?.members.values() || [])].map((m) => m.userId)).size;
const roomStatus = (e) => e.status || (/too many public rooms/.test(e.message) ? 403 : 400);
const liveList = (roomId) => {
  const seen = new Set(), out = [];
  for (const m of roomLive.get(roomId)?.members.values() || []) if (!seen.has(m.userId)) { seen.add(m.userId); out.push({ username: m.username, avatar: m.avatar, avatarUrl: m.avatarUrl }); }
  return out;
};
app.get('/api/rooms', needDb, requireUser, wrap(async (req, res) => {
  await geo.refreshUserGeo(req.user.id, clientIp(req)).catch(() => {});
  const r = await rooms.listForUser(req.user.id);
  for (const x of [...r.mine, ...r.invites]) x.live = liveList(x.id);
  const mine = await geo.getUserGeo(req.user.id);
  const banUntil = await rooms.publicBanUntil(req.user.id);
  res.setHeader('Cache-Control', 'no-store');
  // myArea is the viewer's own coarse area, shown only to them so they know which public rooms they'll see.
  res.json({ ...r, friends: await posts.listFriends(req.user.id), max: rooms.MAX_IN_ROOM, nameMax: rooms.NAME_MAX,
    myArea: geo.placeLabel(mine), publicBanUntil: banUntil, canCreate: !tiers.locked(req.user, 'createRooms'), regions: rooms.REGIONS.map((id) => ({ id, name: rooms.REGION_NAMES[id] })),
    membersOnly: stripePay.enabled, member: tiers.hasJoined(req.user), tier: tiers.tier(req.user) });
}));
app.post('/api/rooms', needDb, requireUser, roomGate, roomLimit('room-create', 30), async (req, res) => {
  try {
    if (req.body?.kind === 'public') await geo.refreshUserGeo(req.user.id, clientIp(req)).catch(() => {});
    res.json(await rooms.createRoom(req.user.id, req.body?.name, { kind: req.body?.kind, region: req.body?.region }));
  } catch (e) { res.status(roomStatus(e)).json({ error: e.message }); }
});
// Open public rooms of one region (?region=local|out_of_state|overseas) that the viewer can join.
app.get('/api/rooms/public', needDb, requireUser, wrap(async (req, res) => {
  await geo.refreshUserGeo(req.user.id, clientIp(req)).catch(() => {});
  const region = String(req.query.region || 'local');
  res.setHeader('Cache-Control', 'no-store');
  res.json({ region, rooms: await rooms.listPublic(req.user.id, region, liveCount), max: rooms.MAX_IN_ROOM,
    membersOnly: stripePay.enabled, member: tiers.hasJoined(req.user), tier: tiers.tier(req.user) });
}));
const userInRoom = (roomId, userId) => [...(roomLive.get(roomId)?.members.values() || [])].some((m) => m.userId === userId);
app.get('/api/rooms/:id', needDb, requireUser, async (req, res) => {
  let room;
  try { room = await rooms.canJoin(req.user.id, idParam(req), { inRoom: userInRoom(idParam(req), req.user.id) }); } catch (e) { return res.status(403).json({ error: e.message }); }
  const isHost = room.host_id === req.user.id;
  const pub = rooms.isPublic(room);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ id: room.id, name: room.name, host: rooms.shapeUser(room), isHost, live: liveList(room.id), max: rooms.MAX_IN_ROOM,
    kind: pub ? 'public' : 'friends', ...(pub ? { region: room.region, regionName: rooms.REGION_NAMES[room.region], label: geo.roomLabel(room.region, room.host_country ? { country: room.host_country, region: room.host_region } : null), locked: !!room.locked } : {}),
    invited: isHost ? await rooms.listInvited(room.id) : undefined, friends: isHost ? await posts.listFriends(req.user.id) : undefined,
    membersOnly: stripePay.enabled, member: tiers.hasJoined(req.user), tier: tiers.tier(req.user) });
});
app.post('/api/rooms/:id/invite', needDb, requireUser, roomGate, roomLimit('room-invite', 200), wrap(async (req, res) => {
  const r = await rooms.invite(req.user.id, idParam(req), req.body?.usernames ?? req.body?.username);
  for (const u of r.added) notifyUser(u.id, { type: 'room-invite', room: r.room.id, name: r.room.name, from: req.user.username });
  res.json({ ok: true, invited: r.added.map((u) => u.username) });
}));
async function hostRemove(req, res) {
  const room = await rooms.hostRoom(req.user.id, idParam(req));
  const uid = await db.userIdByName(String(req.params.username || req.body?.username || '').replace(/^\$/, '').trim());
  if (!uid) throw new Error('No player with that username.');
  if (uid === req.user.id) throw new Error("You can't remove yourself. End the room instead.");
  await rooms.uninvite(room.id, uid);
  // Public rooms: a removed player can't come back to this room, and it counts toward the 24-hour public-room ban.
  const ban = rooms.isPublic(room) ? await rooms.banFromPublicRoom(room.id, uid, 'host') : null;
  kickFromRoom(room.id, uid);
  if (ban?.accountBanned) dropUser(uid);
  res.json({ ok: true, removed: true });
}
// Host: lock / unlock a public room (no new joins while locked; people already in stay).
app.post('/api/rooms/:id/lock', needDb, requireUser, roomLimit('room-act', 300), wrap(async (req, res) => {
  const r = await rooms.setLocked(req.user.id, idParam(req), req.body?.locked !== false);
  for (const m of roomLive.get(r.id)?.members.values() || []) send(m.id, { type: 'room-locked', locked: r.locked });
  res.json({ ok: true, locked: r.locked });
}));
app.post('/api/rooms/:id/remove', needDb, requireUser, roomLimit('room-act', 300), wrap(hostRemove));
app.delete('/api/rooms/:id/invite/:username', needDb, requireUser, roomLimit('room-act', 300), wrap(hostRemove));
app.post('/api/rooms/:id/end', needDb, requireUser, roomLimit('room-act', 300), wrap(async (req, res) => {
  const room = await rooms.hostRoom(req.user.id, idParam(req));
  await rooms.endRoom(room.id);
  endRoomLive(room.id);
  res.json({ ok: true, ended: true });
}));
app.post('/api/rooms/:id/decline', needDb, requireUser, roomLimit('room-act', 300), wrap(async (req, res) => {
  await rooms.uninvite(idParam(req), req.user.id);
  res.json({ ok: true, declined: true });
}));


// ---------- Go Live: one-to-many live video (Metered Global Cloud SFU) ----------
// Watching needs a login; going live, tipping and chat need membership while paid membership is on (same gate as matching).
// isMember = paid (selling, Go Live); hasJoined = free or paid (tips, chat).
const isMember = (u) => tiers.isPaid(u);
const liveOn = (req, res, next) => (db.enabled && sfu.enabled() ? next() : res.status(503).json({ error: "Live streaming isn't set up yet." }));
const liveWrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(e.status || 400).json({ error: e.message }); } };
const liveLimit = (key, max, ms) => (req, res, next) => (limited(key + ':' + req.user.id, max, ms)
  ? res.status(429).json({ error: 'Slow down a little. Try again soon.' }) : next());
const sfuLimit = liveLimit('live-sfu', 120, 10 * 60 * 1000);
const liveId = (req) => parseInt(req.params.id, 10) || 0;
app.get('/api/live', needDb, liveWrap(async (req, res) => {
  const me = await viewer(req);
  const enabled = sfu.enabled();
  const mine = me && enabled ? await live.activeStreamOf(me.id) : null;
  res.setHeader('Cache-Control', 'no-store');
  res.json({ enabled, streams: enabled ? await live.list() : [], categories: live.CATEGORIES, titleMax: live.TITLE_MAX,
    loggedIn: !!me, member: !!me && tiers.hasJoined(me), tier: me ? tiers.tier(me) : null, membersOnly: stripePay.enabled,
    canGoLive: enabled && !!me && !tiers.locked(me, 'goLive'), goLiveLocked: !!me && tiers.locked(me, 'goLive'),
    blockedUntil: me ? await live.blockedUntil(me.id) : null, myStream: mine ? { id: mine.id, status: mine.status, title: mine.title } : null,
    rewardTokens: live.REWARD_TOKENS, rewardMinutes: live.REWARD_MS / 60000, rewardViewers: live.REWARD_VIEWERS, maxHours: live.MAX_MS / 3600000 });
}));
app.post('/api/live', needDb, liveOn, requireUser, liveLimit('live-go', 10, 60 * 60 * 1000), liveWrap(async (req, res) => {
  if (tiers.locked(req.user, 'goLive')) return res.status(403).json(tiers.upgradeError('goLive'));
  const lr = await live.goLive(req.user, req.body || {});
  if (lr.id && !lr.resumed) notifyFollowersLive(req.user, lr.id).catch(() => {});
  if (lr.id && !lr.resumed) schedule.onGoLive(req.user.id, lr.id, notifications).catch((e) => console.error('schedule link failed:', e.message));
  res.json(lr);
}));
app.get('/api/live/:id', needDb, liveWrap(async (req, res) => {
  const s = await live.getStream(liveId(req));
  if (!s) return res.status(404).json({ error: 'No such stream.' });
  const me = await viewer(req);
  res.setHeader('Cache-Control', 'no-store');
  const base = { id: s.id, title: s.title, category: s.category, status: s.status, endReason: s.end_reason, host: live.shapeUser(s),
    startedAt: s.started_at, enabled: sfu.enabled(), stun: sfu.STUN, loggedIn: !!me };
  if (!me) return res.json({ ...base, loginRequired: true });
  const isHost = me.id === s.host_id;
  const w = s.status === 'live' ? await live.watchers(s) : [];
  res.json({ ...base, isHost, viewers: w.length, pubVersion: s.pub_version, kicked: !isHost && await live.isKicked(s.id, me.id),
    ...live.eventsAfter(s.id, req.query.after), member: tiers.hasJoined(me), tier: tiers.tier(me), membersOnly: stripePay.enabled, canTip: false,
    tipPresets: live.TIP_PRESETS, feePercent: db.FEE_BPS / 100, chatMax: live.CHAT_MAX, titleMax: live.TITLE_MAX,
    ...(isHost ? { progress: await live.progress(s), viewerList: w.map((x) => live.shapeUser(x)) } : {}) });
}));
app.post('/api/live/:id/host/session', needDb, liveOn, requireUser, sfuLimit, liveWrap(async (req, res) => res.json(await live.hostSession(req.user.id, liveId(req), req.body?.offer))));
app.post('/api/live/:id/host/publish', needDb, liveOn, requireUser, sfuLimit, liveWrap(async (req, res) => res.json(await live.hostPublish(req.user.id, liveId(req), req.body?.offer, req.body?.tracks))));
app.post('/api/live/:id/host/heartbeat', needDb, requireUser, liveWrap(async (req, res) => {
  if (limited('live-hbeat:' + req.user.id, live.limits.beatsPerMinute, 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
  const r = await live.hostHeartbeat(req.user.id, liveId(req));
  if (r.reward) notifyUser(req.user.id, { type: 'tokens-received' });
  res.json(r);
}));
app.post('/api/live/:id/end', needDb, requireUser, liveWrap(async (req, res) => {
  const s = await live.getStream(liveId(req));
  if (!s || s.host_id !== req.user.id) return res.status(403).json({ error: 'Only the host can end the stream.' });
  await live.endStream(s.id, 'host');
  res.json({ ok: true, ended: true });
}));
app.post('/api/live/:id/kick', needDb, requireUser, liveLimit('live-act', 300, 60 * 60 * 1000), liveWrap(async (req, res) => {
  const r = await live.kick(req.user.id, liveId(req), req.body?.username);
  notifyUser(r.userId, { type: 'live-kicked', stream: liveId(req) });
  res.json({ ok: true, removed: true });
}));
app.post('/api/live/:id/watch/session', needDb, liveOn, requireUser, sfuLimit, liveWrap(async (req, res) => res.json(await live.watchSession(req.user.id, liveId(req), req.body?.offer))));
app.post('/api/live/:id/watch/subscribe', needDb, liveOn, requireUser, sfuLimit, liveWrap(async (req, res) => res.json(await live.watchSubscribe(req.user.id, liveId(req)))));
app.post('/api/live/:id/watch/answer', needDb, liveOn, requireUser, sfuLimit, liveWrap(async (req, res) => res.json(await live.watchAnswer(req.user.id, liveId(req), req.body?.answer))));
app.post('/api/live/:id/heartbeat', needDb, requireUser, liveWrap(async (req, res) => {
  if (limited('live-beat:' + req.user.id, live.limits.beatsPerMinute, 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
  res.json(await live.viewerHeartbeat(req.user.id, liveId(req)));
}));
app.post('/api/live/:id/tip', (req, res) => res.status(410).json({ error: db.TRANSFERS_OFF_MESSAGE, tipsDisabled: true })); // live tips off 2026-12-31
app.post('/api/live/:id/chat', needDb, requireUser, liveWrap(async (req, res) => {
  if (!tiers.hasJoined(req.user)) return res.status(403).json(tiers.joinError('chat'));
  if (limited('live-chat:' + req.user.id, 5, 10 * 1000) || limited('live-chat10:' + req.user.id, 60, 10 * 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again in a few seconds.' });
  const s = await live.getStream(liveId(req));
  if (!s || s.status !== 'live') return res.status(409).json({ error: 'This stream is not live.' });
  if (await live.isKicked(s.id, req.user.id)) return res.status(403).json({ error: 'The host removed you from this stream.' });
  res.json({ ok: true, event: live.chat(s.id, req.user, req.body?.text) });
}));
app.post('/api/live/:id/chat/:eid/report', needDb, requireUser, liveLimit('live-report', 30, 60 * 60 * 1000), liveWrap(async (req, res) => {
  const r = live.reportChat(liveId(req), req.params.eid, req.user.id);
  const uid = await db.userIdByName(r.user);
  await db.logReport(req.user.id, uid, '[live chat] ' + String(req.body?.reason || 'message').slice(0, 150)).catch(() => {});
  res.json({ ok: true, hidden: r.hidden });
}));
app.post('/api/live/:id/report', needDb, requireUser, liveLimit('live-report', 30, 60 * 60 * 1000), liveWrap(async (req, res) => {
  const r = await live.report(req.user.id, liveId(req), req.body?.reason);
  console.log(JSON.stringify({ event: 'live-report', at: new Date().toISOString(), stream: liveId(req), reporter: req.user.id, reports: r.reports, ended: r.ended }));
  res.json({ ok: true, ended: r.ended });
}));
if (db.enabled) {
  setInterval(() => { live.sweep().catch((e) => console.error('live sweep failed:', e.message)); }, 15 * 1000).unref();
}

// ---------- Shop: marketplace for physical items (shop.js, shop-routes.js, stripe/shop.js) ----------
shopRoutes.mount(app, { db, requireUser, requireAdmin, viewer, limited, isMember, isAdmin: (u) => challenges.isAdmin(u), notifyUser: (...a) => notifyUser(...a), stripePay, posts, notifications });
stripePay.mountShop(app, { db, requireUser, limited, isMember, notifyUser: (...a) => notifyFromStripe(...a) });
// Wave 1 social: comments, follows, blocks, mentions, saved, reposts, notifications, Web Push.
require('./social-routes').mount(app, { requireUser, requireAdmin, viewer, limited, isAdmin: (u) => challenges.isAdmin(u) });
// Wave 2: stories, search & explore, polls, scheduled lives, duets / stitches.
require('./wave2-routes').mount(app, { requireUser, viewer, limited, isAdmin: (u) => challenges.isAdmin(u), notifyUser: (...a) => notifyUser(...a), publicUrl: PUBLIC_URL });
require('./wave2-routes').startJobs();
// Wave 3: fan subscriptions, creator stats, verified badges, two-factor login, privacy & safety, upload moderation.
require('./wave3-routes').mount(app, { requireUser, requireAdmin, viewer, limited, setSession, clientIp, notifyUser: (...a) => notifyUser(...a), isAdmin: (u) => challenges.isAdmin(u), dropUser: (id) => dropUser(id) });
require('./wave3-routes').startJobs();
// Isekai mini-MMO (/game): routes here, real-time world on /game-ws (game-server.js, attached below).
require('./game-routes').mount(app, { requireUser, viewer, limited, tiers });
// ---------- Paid advertising: seller boosts + sponsor banners (ads.js) ----------
require('./ads').mount(app, { db, requireUser, requireAdmin, viewer, limited, stripePay, clientIp });
require('./advertise').mount(app, { db, requireAdmin, viewer, limited, stripePay, clientIp });
if (db.enabled) {
  // Weekly awards (each Monday, New York; idempotent per week), payout retries, and cleanup of unused uploads.
  const shopJobs = () => {
    shop.runWeeklyAwards().then((r) => { for (const p of r.paid) { console.log(JSON.stringify({ event: 'shop-award', ...p })); notifyUser(p.userId, { type: 'tokens-received' }); } })
      .catch((e) => console.error('shop awards failed:', e.message));
    shop.retryPendingPayouts().catch((e) => console.error('shop payout retry failed:', e.message));
    shop.sweepDraftMedia().catch((e) => console.error('shop media sweep failed:', e.message));
  };
  setTimeout(shopJobs, 20 * 1000).unref();
  setInterval(shopJobs, 60 * 60 * 1000).unref();
}

stripePay.mountCheckout(app, { db, requireUser });
// ---------- Compliance (2026-12-31): membership cancel + emails, strikes/appeals, Adult removal ----------
membership.configure({ stripe: () => stripePay.config() });
membership.mount(app, { requireUser, needDb });
strikes.configure({ dropUser: (id) => dropUser(id), endLive: (id, why) => live.endForHost(id, why), stripe: () => stripePay.config() });
strikes.mount(app, { requireUser, requireAdmin, needDb, limited, clientIp });
if (db.enabled) {
  const membershipJobs = () => membership.runJobs().then((r) => { if (r.ended || r.reminders || r.annual) console.log(JSON.stringify({ event: 'membership-jobs', ...r })); })
    .catch((e) => console.error('membership jobs failed:', e.message));
  setTimeout(membershipJobs, 30 * 1000).unref();
  setInterval(membershipJobs, 60 * 60 * 1000).unref();
}

// ---------- Join anniversaries (anniversary.js): bell notice once a year, profile badge, admin list. No rewards. ----------
anniversary.mount(app, { requireAdmin, needDb });
if (db.enabled) {
  const anniversaryJobs = () => anniversary.runJobs({ notifications }).then((r) => { if (r.celebrated) console.log(JSON.stringify({ event: 'anniversaries', ...r })); })
    .catch((e) => console.error('anniversary job failed:', e.message));
  setTimeout(anniversaryJobs, 40 * 1000).unref();
  setInterval(anniversaryJobs, 60 * 60 * 1000).unref();
}

// ---------- Pass or Cash Pets (pets-server.js): server save for signed-in players + pet care alerts (bell + push). ----------
const petsServer = require('./pets-server');
petsServer.mount(app, { requireUser, needDb, limited });
if (db.enabled) {
  const petJobs = () => petsServer.runAlerts({ notifications }).then((r) => { if (r.sent) console.log(JSON.stringify({ event: 'pet-alerts', ...r })); })
    .catch((e) => console.error('pet alerts failed:', e.message));
  setTimeout(petJobs, 50 * 1000).unref();
  setInterval(petJobs, 15 * 60 * 1000).unref();
}

// ---------- Aethelgard: Reborn (aethelgard-routes.js): 3D open-world RPG at /aethelgard, signed-in saves in aeth_saves. ----------
require('./aethelgard-routes').mount(app, { requireUser, needDb, limited });

app.get('/healthz', (req, res) => res.json({ ok: true, online: activeCount(), waiting: queue.length, rooms: roomLive.size }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
require('./game-server').attach(server, { userFromReq: (req) => (db.enabled ? db.userFromToken(cookies(req)[SESSION_COOKIE]).then((u) => (strikes.isLocked(u) ? null : u)).catch(() => null) : null), // locked accounts can't play
  notify: (userId, text) => notifications.notify(userId, 'challenge', { text, link: '/game' }) });

const clients = new Map(); // id -> { ws, partner, cash, room, passive }
let queue = []; // ids waiting for a match
const activeCount = () => { let n = 0; for (const c of clients.values()) if (!c.passive) n += 1; return n; };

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
      const anyOnline = [...clients.values()].some((o) => !o.passive && o.user && o.user.username.toLowerCase() === String(target).toLowerCase() && o.id !== id);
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

// Membership gate: while Stripe is configured, only members (free or paid) can join the video queue.
const membershipRequired = () => db.enabled && stripePay.enabled;
async function canMatch(c) {
  if (!membershipRequired()) return true;
  if (!c.user) return false;
  const status = await db.memberStatus(c.user.id).catch(() => 'none');
  if (tiers.hasJoined(status)) return true; // free and paid members both match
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
notifications.setSink((userId, msg) => notifyUser(userId, msg));
// "Someone you follow went live": every approved follower (newest 2000), at most once per host per hour.
async function notifyFollowersLive(host, streamId) {
  const r = await db.pool.query(`SELECT f.follower_id AS id FROM follows f JOIN users u ON u.id = f.follower_id
    WHERE f.followee_id = $1 AND f.status = 'active' AND NOT u.is_banned ORDER BY f.created_at DESC LIMIT 2000`, [host.id]);
  for (const x of r.rows) await notifications.notify(x.id, 'live', { actorId: host.id, text: 'is live now', link: `/live/${streamId}`, dedupe: `live:${host.id}`, dedupeHours: 1 });
}

// ---------- Group rooms: who is in each room right now, and room-scoped signaling ----------
// roomLive: roomId -> { hostId, members: Map(clientId -> member) }. The server relays offers/answers/ICE
// only between two clients in the same room who have not blocked each other.
const roomLive = new Map();
const endedRooms = new Set();
const pubMember = (m) => ({ id: m.id, username: m.username, avatar: m.avatar, avatarUrl: m.avatarUrl, mic: m.mic, cam: m.cam, host: m.isHost });
const blockedPair = (a, b) => a.blocked.has(b.userId) || b.blocked.has(a.userId);
function roomOthers(roomId, me) {
  const live = roomLive.get(roomId);
  return live ? [...live.members.values()].filter((m) => m.id !== me.id && !blockedPair(me, m)) : [];
}
function leaveRoom(id, reason = 'left', quiet = false) {
  const c = clients.get(id);
  const rid = c?.room;
  if (!rid) return;
  c.room = null;
  const live = roomLive.get(rid);
  if (!live) return;
  const me = live.members.get(id);
  live.members.delete(id);
  if (me) for (const m of live.members.values()) if (!blockedPair(me, m)) send(m.id, { type: 'room-peer-left', id, reason });
  if (!live.members.size) {
    roomLive.delete(rid);
    if (!quiet && db.enabled) rooms.markEmpty(rid).catch((e) => console.error('room markEmpty failed:', e.message));
  }
}
function kickFromRoom(roomId, userId, type = 'room-removed') {
  const live = roomLive.get(roomId);
  if (!live) return;
  for (const m of [...live.members.values()]) if (m.userId === userId) { send(m.id, { type }); leaveRoom(m.id, 'removed'); }
}
function endRoomLive(roomId) {
  endedRooms.add(roomId);
  const live = roomLive.get(roomId);
  if (!live) return;
  roomLive.delete(roomId);
  for (const m of live.members.values()) { const c = clients.get(m.id); if (c) c.room = null; send(m.id, { type: 'room-ended' }); }
}
async function roomJoin(id, roomId) {
  const c = clients.get(id);
  if (!c) return;
  if (!db.enabled || !c.user) { send(id, { type: 'room-error', error: 'Please log in.' }); return; }
  if (limited('room-join:' + c.user.id, 60, 10 * 60 * 1000)) { send(id, { type: 'room-error', error: 'Slow down a little. Try again soon.' }); return; }
  if (membershipRequired() && !tiers.hasJoined(await db.memberStatus(c.user.id).catch(() => 'none'))) { send(id, { type: 'join-required' }); return; }
  let room;
  try { room = await rooms.canJoin(c.user.id, roomId, { inRoom: userInRoom(parseInt(roomId, 10) || 0, c.user.id) }); } catch (e) { send(id, { type: 'room-error', error: e.message }); return; }
  if (rooms.isPublic(room) && room.host_id !== c.user.id && limited('proom-join:' + c.user.id, rooms.PUBLIC_JOINS_PER_HOUR, 60 * 60 * 1000)) {
    send(id, { type: 'room-error', error: 'You joined a lot of public rooms this hour. Try again later.' }); return;
  }
  const card = (await rooms.userCard(c.user.id)) || { username: c.user.username, avatar: c.user.avatar, avatarUrl: null };
  const blocked = new Set();
  for (const m of roomLive.get(room.id)?.members.values() || []) {
    if (m.userId !== c.user.id && await rooms.blockedBetween(c.user.id, m.userId)) blocked.add(m.userId);
  }
  // Everything below is synchronous, so the 6-person cap cannot be raced past.
  if (!clients.has(id)) return;
  if (endedRooms.has(room.id)) { send(id, { type: 'room-ended' }); return; }
  if (c.room) leaveRoom(id, 'left', c.room === room.id);
  let live = roomLive.get(room.id);
  // Same account joining again (another tab, a reload): that connection is replaced, not counted twice.
  for (const m of [...(live?.members.values() || [])]) if (m.userId === c.user.id) { send(m.id, { type: 'room-replaced' }); leaveRoom(m.id, 'left', true); }
  live = roomLive.get(room.id);
  if (live && live.members.size >= rooms.MAX_IN_ROOM) { send(id, { type: 'room-full', max: rooms.MAX_IN_ROOM }); return; }
  const wasEmpty = !live;
  if (!live) { live = { hostId: room.host_id, members: new Map() }; roomLive.set(room.id, live); }
  const me = { id, userId: c.user.id, username: card.username, avatar: card.avatar, avatarUrl: card.avatarUrl, mic: true, cam: true, isHost: room.host_id === c.user.id, blocked };
  for (const m of live.members.values()) if (blocked.has(m.userId)) m.blocked.add(c.user.id);
  live.members.set(id, me);
  c.room = room.id;
  if (wasEmpty) rooms.markOccupied(room.id).catch((e) => console.error('room markOccupied failed:', e.message));
  const pub = rooms.isPublic(room);
  live.isPublic = pub;
  send(id, { type: 'room-joined', you: id, self: pubMember(me), isHost: me.isHost, max: rooms.MAX_IN_ROOM,
    room: { id: room.id, name: room.name, host: room.username, kind: pub ? 'public' : 'friends', locked: !!room.locked,
      ...(pub ? { region: room.region, regionName: rooms.REGION_NAMES[room.region], label: geo.roomLabel(room.region, room.host_country ? { country: room.host_country, region: room.host_region } : null) } : {}) },
    peers: roomOthers(room.id, me).map(pubMember) });
  for (const m of roomOthers(room.id, me)) send(m.id, { type: 'room-peer-joined', peer: pubMember(me) });
}
// Public rooms: a host's report removes the person; otherwise once 2 different participants have reported the
// same person in this room they are removed automatically and blocked from this room (and, through the report
// blocks above, from any room those reporters host). Every report is logged.
async function publicRoomReport(roomId, me, t, reason) {
  const r = await rooms.recordRoomReport(roomId, me.userId, t.userId, reason);
  if (!me.isHost && !r.autoRemove) return;
  const why = me.isHost ? 'host-report' : 'auto-reports';
  const ban = await rooms.banFromPublicRoom(roomId, t.userId, why);
  console.log(JSON.stringify({ event: 'room-auto-remove', at: new Date().toISOString(), room: roomId, user: t.userId, why, reporters: r.count }));
  const live = roomLive.get(roomId);
  if (!live) return;
  for (const m of [...live.members.values()]) if (m.userId === t.userId) { send(m.id, { type: me.isHost ? 'room-removed' : 'room-auto-removed' }); leaveRoom(m.id, 'removed'); }
  if (ban.accountBanned) dropUser(t.userId);
}
// An account was just banned: close every live connection it has (calls, rooms, notice sockets).
function dropUser(userId) {
  for (const c of [...clients.values()]) {
    if (c.user?.id !== userId) continue;
    send(c.id, { type: 'removed' });
    try { c.ws.close(); } catch {}
  }
}
function roomMessage(id, c, msg) {
  if (msg.type === 'room-join') { roomJoin(id, msg.room).catch((e) => send(id, { type: 'room-error', error: e.message })); return; }
  if (msg.type === 'room-leave') { leaveRoom(id, 'left'); return; }
  const live = c.room && roomLive.get(c.room);
  const me = live?.members.get(id);
  if (!me) return;
  switch (msg.type) {
    case 'room-signal': {
      const t = live.members.get(String(msg.to || ''));
      if (!t || t.id === id || blockedPair(me, t)) return;
      const data = msg.data && typeof msg.data === 'object' ? msg.data : null;
      if (!data || JSON.stringify(data).length > 20000) return;
      send(t.id, { type: 'room-signal', from: id, data });
      return;
    }
    case 'room-media':
      me.mic = !!msg.mic; me.cam = !!msg.cam;
      for (const m of roomOthers(c.room, me)) send(m.id, { type: 'room-peer-media', id, mic: me.mic, cam: me.cam });
      return;
    case 'room-report': {
      const t = live.members.get(String(msg.target || ''));
      if (!t || t.userId === me.userId) return;
      if (limited('room-report:' + me.userId, 30, 60 * 60 * 1000)) { send(id, { type: 'room-error', error: 'Slow down a little. Try again soon.' }); return; }
      const reason = String(msg.reason || 'unspecified').slice(0, 200);
      const roomId = c.room;
      console.log(JSON.stringify({ event: 'room-report', at: new Date().toISOString(), room: roomId, reporter: me.userId, reported: t.userId, reason }));
      db.logReport(me.userId, t.userId, ('[room] ' + reason).slice(0, 200)).catch(() => {});
      rooms.block(me.userId, t.userId).catch(() => {});
      // They can no longer see or hear each other in rooms.
      for (const m of live.members.values()) {
        if (m.userId === me.userId) m.blocked.add(t.userId);
        if (m.userId === t.userId) m.blocked.add(me.userId);
      }
      for (const m of live.members.values()) {
        if (m.userId === me.userId) for (const x of live.members.values()) if (x.userId === t.userId) send(m.id, { type: 'room-peer-left', id: x.id, reason: 'blocked' });
        if (m.userId === t.userId) for (const x of live.members.values()) if (x.userId === me.userId) send(m.id, { type: 'room-peer-left', id: x.id, reason: 'blocked' });
      }
      send(id, { type: 'room-report-received', username: t.username });
      if (live.isPublic) { publicRoomReport(roomId, me, t, reason).catch((e) => console.error('public room report failed:', e.message)); return; }
      // The host's report also removes them from this room and cancels their invite.
      if (me.isHost) { rooms.uninvite(roomId, t.userId).catch(() => {}); kickFromRoom(roomId, t.userId); }
      return;
    }
  }
}
if (db.enabled) {
  setInterval(() => {
    rooms.sweep().then((ids) => ids.forEach(endRoomLive)).catch((e) => console.error('room sweep failed:', e.message));
  }, 60 * 1000).unref();
}

wss.on('connection', async (ws, req) => {
  const id = crypto.randomUUID();
  const user = db.enabled ? await db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null) : null;
  if (db.enabled && !user) {
    ws.send(JSON.stringify({ type: 'login-required' }));
    ws.close();
    return;
  }
  // ?notify=1: a notice-only socket opened by every page (room invites); it can't match or join rooms.
  const passive = /[?&]notify=1(&|$)/.test(req.url || '');
  // Locked account (2nd strike): notices only, no matching or rooms.
  if (!passive && strikes.isLocked(user)) {
    ws.send(JSON.stringify({ type: 'account-locked', lockedUntil: user.locked_until }));
    ws.close();
    return;
  }
  clients.set(id, { id, ws, user, partner: null, cash: false, last: null, blocked: new Set(), reports: 0, room: null, passive });
  send(id, { type: 'hello', online: activeCount() });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const c = clients.get(id);
    if (!c || c.passive || !msg || typeof msg.type !== 'string') return;
    if (msg.type.startsWith('room-')) { roomMessage(id, c, msg); return; }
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
      case 'tip': // match tips off 2026-12-31
        send(id, { type: 'tip-error', error: db.TRANSFERS_OFF_MESSAGE });
        break;
      case 'leave':
        unpair(id, 'left');
        queue = queue.filter((q) => q !== id);
        break;
    }
  });

  ws.on('close', () => {
    leaveRoom(id, 'left');
    unpair(id, 'left');
    queue = queue.filter((q) => q !== id);
    clients.delete(id);
  });
});

// keep-alive pings so proxies don't drop idle sockets
setInterval(() => wss.clients.forEach((ws) => ws.readyState === 1 && ws.ping()), 25000);

db.init().catch((e) => console.error('DB init failed:', e.message))
  .then(() => push.init()).catch((e) => console.error('Web Push setup failed:', e.message))
  // Boot-time, idempotent: hide every listing left in the removed Adult category (logs the count); load account locks.
  .then(() => (db.enabled ? shop.hideAdultListings() : 0)).catch((e) => console.error('adult listing migration failed:', e.message))
  .then(() => strikes.loadLocks()).catch((e) => console.error('strike locks load failed:', e.message));
server.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
  // Load the offline geo database in the background so the first login doesn't pause for it.
  if (db.enabled) setTimeout(() => geo.preload(), 3000).unref();
});
