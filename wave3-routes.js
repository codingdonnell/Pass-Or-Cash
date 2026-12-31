// HTTP routes for wave 3: fan subscriptions (tokens), creator stats (/stats), verified badges, two-factor login,
// privacy & safety (/settings/privacy: who can comment / message / mention / duet, hide likes, blocks, muted words,
// download my data, delete account) and upload moderation (browser NSFW check + /admin review queue).
const path = require('path');
const express = require('express');
const db = require('./db');
const tiers = require('./tiers');
const media = require('./media');
const subs = require('./subs');
const stats = require('./stats');
const verify = require('./verify');
const twofa = require('./twofa');
const privacy = require('./privacy');
const accountData = require('./account-data');
const moderation = require('./moderation');
const notifications = require('./notifications');
const social = require('./social');

// Extra /api/me fields (owner only).
async function meExtras(user) {
  const s = await db.pool.query('SELECT verified, sub_price, sub_perks, totp_enabled FROM users WHERE id = $1', [user.id]);
  const r = s.rows[0] || {};
  return { verified: !!r.verified, twoFactor: !!r.totp_enabled, fanSubs: { price: r.sub_price || null, on: subs.offering({ ...user, sub_price: r.sub_price }), locked: tiers.locked(user, 'fanSubs') && !require('./admins').isAdmin(user) } };
}
// Extra /api/profile fields.
async function profileExtras(userId, me, isMe) {
  const v = (await db.pool.query('SELECT verified FROM users WHERE id = $1', [userId])).rows[0];
  const offer = await subs.offerFor(userId, me ? me.id : null);
  return { verified: !!v?.verified, ...(offer ? { fanSubs: offer } : {}), ...(isMe ? { subscribers: (await subs.creatorSummary(userId)).subscribers } : {}) };
}

function mount(app, { requireUser, requireAdmin, viewer, limited, setSession, clientIp, notifyUser, isAdmin, dropUser }) {
  subs.wire({ notify: notifications, notifyUser });
  const needDb = (req, res, next) => (db.enabled ? next() : res.status(503).json({ error: 'Accounts are not set up yet.' }));
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(e.status || 400).json(e.body || { error: e.message, ...(e.blocked ? { blocked: true } : {}), ...(e.expired ? { expired: true } : {}) }); } };
  const rate = (key, max, ms = 60 * 60 * 1000, msg = 'Slow down a little. Try again soon.') => (req, res, next) =>
    (limited(key + ':' + (req.user ? req.user.id : clientIp(req)), max, ms) ? res.status(429).json({ error: msg }) : next());
  const noStore = (res) => res.setHeader('Cache-Control', 'private, no-store');
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const page = (file) => (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, file)); };

  // ---------- Pages + static ----------
  app.get('/stats', page('stats.html'));
  app.get(['/settings/privacy', '/settings'], page('privacy-settings.html'));
  for (const f of ['wave3-ui.js', 'stats-ui.js', 'privacy-ui.js', 'admin-w3.js', 'nsfw-check.js']) app.get('/' + f, (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.type('application/javascript'); res.sendFile(path.join(__dirname, f)); });
  // Self-hosted NSFW model (lazy-loaded only when posting): TensorFlow.js + NSFWJS MobileNetV2 weights. Never a CDN.
  app.use('/vendor', express.static(path.join(__dirname, 'vendor'), { maxAge: '30d', immutable: true, fallthrough: false }));

  // ---------- Fan subscriptions ----------
  app.get('/api/subs/settings', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json(await subs.getSettings(req.user.id)); }));
  app.put('/api/subs/settings', needDb, requireUser, rate('sub-settings', 60), wrap(async (req, res) => res.json(await subs.setSettings(req.user, req.body || {}))));
  app.get('/api/subs/mine', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json({ subscriptions: await subs.mySubscriptions(req.user.id) }); }));
  app.get('/api/subs/subscribers', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json({ ...(await subs.creatorSummary(req.user.id)), subscribers: await subs.subscriberList(req.user.id) }); }));
  app.get('/api/subs/offer/:username', needDb, wrap(async (req, res) => {
    const me = await viewer(req); noStore(res);
    const u = await db.userIdByName(String(req.params.username || '').replace(/^\$/, ''));
    if (!u) return res.status(404).json({ error: 'No player with that username.' });
    res.json({ offer: await subs.offerFor(u, me ? me.id : null) });
  }));
  // Turned off 2026-12-31: subscribing (paying tokens to a creator) always returns 410. Canceling still works.
  app.post('/api/subs/:username', (req, res) => res.status(410).json({ error: subs.OFF_MESSAGE, gone: true }));
  app.delete('/api/subs/:username', needDb, requireUser, rate('sub', 30), wrap(async (req, res) => res.json(await subs.cancel(req.user.id, req.params.username))));

  // ---------- Creator stats ----------
  app.get('/api/stats', needDb, requireUser, rate('stats', 300), wrap(async (req, res) => { noStore(res); res.json(await stats.forUser(req.user.id, req.query.days)); }));

  // ---------- Verified badges ----------
  app.get('/api/verified', needDb, wrap(async (req, res) => { res.setHeader('Cache-Control', 'public, max-age=60'); res.json({ usernames: await verify.verifiedNames() }); }));
  app.get('/api/verification', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json(await verify.status(req.user.id)); }));
  app.post('/api/verification', needDb, requireUser, rate('verify-req', 5, 24 * 3600 * 1000), wrap(async (req, res) => res.json(await verify.request(req.user.id, req.body || {}))));
  app.get('/api/admin/verification', needDb, requireAdmin, wrap(async (req, res) => { noStore(res); res.json({ requests: await verify.pending(), verified: await verify.verifiedNames() }); }));
  app.post('/api/admin/verification/:id/:action(approve|deny)', needDb, requireAdmin, wrap(async (req, res) => {
    const r = await verify.decide(id(req), req.params.action === 'approve', req.body?.note);
    notifications.notify(r.userId, 'verified', { text: r.approved ? 'You are verified ✓. The badge now shows next to your name.' : 'Your verification request was not approved this time.', link: '/settings/privacy#verify' });
    res.json(r);
  }));
  app.post('/api/admin/users/:username/verified', needDb, requireAdmin, wrap(async (req, res) => {
    const uid = await db.userIdByName(String(req.params.username || '').replace(/^\$/, '').trim());
    if (!uid) return res.status(404).json({ error: 'No player with that username.' });
    const on = req.body?.on !== false;
    const st = await verify.setVerified(uid, on);
    if (on) notifications.notify(uid, 'verified', { text: 'You are verified ✓. The badge now shows next to your name.', link: '/settings/privacy#verify' });
    console.log(JSON.stringify({ event: on ? 'verify-grant' : 'verify-revoke', at: new Date().toISOString(), admin: req.user.id, user: uid }));
    res.json({ username: String(req.params.username).replace(/^\$/, ''), ...st });
  }));

  // ---------- Two-factor login ----------
  app.get('/api/2fa', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json(await twofa.status(req.user.id)); }));
  app.post('/api/2fa/setup', needDb, requireUser, rate('2fa-setup', 20), wrap(async (req, res) => {
    await db.verifyPassword(req.user.id, req.body?.password); noStore(res);
    res.json(await twofa.setup(req.user.id));
  }));
  app.post('/api/2fa/enable', needDb, requireUser, rate('2fa-enable', 20), wrap(async (req, res) => { noStore(res); res.json(await twofa.enable(req.user.id, req.body?.code)); }));
  app.post('/api/2fa/disable', needDb, requireUser, rate('2fa-disable', 20), wrap(async (req, res) => res.json(await twofa.disable(req.user.id, req.body?.password, req.body?.code))));
  app.post('/api/2fa/backup-codes', needDb, requireUser, rate('2fa-codes', 10), wrap(async (req, res) => { noStore(res); res.json(await twofa.regenerateBackup(req.user.id, req.body?.password, req.body?.code)); }));
  app.post('/api/login/2fa', needDb, wrap(async (req, res) => {
    if (limited('2fa-login-ip:' + clientIp(req), 30, 15 * 60 * 1000)) return res.status(429).json({ error: 'Too many tries. Wait a few minutes.' });
    const r = await twofa.finishChallenge(String(req.body?.challenge || ''), String(req.body?.code || ''));
    const token = await db.createSession(r.userId);
    setSession(res, token);
    require('./geo').refreshUserGeo(r.userId, clientIp(req), true).catch(() => {});
    res.json({ ok: true, how: r.how, ...(r.backupCodesLeft != null ? { backupCodesLeft: r.backupCodesLeft } : {}) });
  }));
  app.post('/api/login/2fa/email', needDb, wrap(async (req, res) => {
    if (limited('2fa-mail-ip:' + clientIp(req), 10, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many emails. Wait a while.' });
    res.json(await twofa.emailCode(String(req.body?.challenge || '')));
  }));

  // ---------- Privacy & safety ----------
  app.get('/api/privacy', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json({ ...(await privacy.get(req.user.id)), levels: privacy.LEVELS, mutedMax: privacy.MUTED_MAX }); }));
  app.put('/api/privacy', needDb, requireUser, rate('privacy', 120), wrap(async (req, res) => res.json(await privacy.set(req.user.id, req.body || {}))));
  app.get('/api/blocks', needDb, requireUser, wrap(async (req, res) => {
    noStore(res);
    const r = await db.pool.query(`SELECT u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo, b.created_at FROM dm_blocks b JOIN users u ON u.id = b.blocked_id
      WHERE b.blocker_id = $1 AND NOT u.is_banned ORDER BY b.created_at DESC LIMIT 1000`, [req.user.id]);
    res.json({ blocked: r.rows.map((x) => ({ username: x.username, avatar: x.avatar, avatarUrl: db.avatarUrl(x.username, x.has_photo, x.avatar_ver), since: x.created_at })) });
  }));
  app.delete('/api/blocks/:username', needDb, requireUser, rate('block', 60), wrap(async (req, res) => res.json(await social.unblock(req.user.id, req.params.username))));
  app.get('/api/account/export', needDb, requireUser, rate('export', 5), wrap(async (req, res) => {
    const data = await accountData.exportData(req.user.id);
    noStore(res);
    res.setHeader('Content-Disposition', `attachment; filename="pass-or-cash-${req.user.username}-${new Date().toISOString().slice(0, 10)}.json"`);
    res.type('application/json').send(JSON.stringify(data, null, 2));
  }));
  app.post('/api/account/delete', needDb, requireUser, rate('delete-account', 10), wrap(async (req, res) => {
    const r = await accountData.deleteAccount(req.user.id, req.body || {});
    dropUser(req.user.id);
    res.setHeader('Set-Cookie', 'poc_session=; Path=/; Max-Age=0');
    res.json(r);
  }));

  // ---------- Upload moderation ----------
  app.post('/api/moderation/check', needDb, requireUser, rate('mod-check', 200), wrap(async (req, res) => { noStore(res); res.json(await moderation.check(req.user.id, req.body || {})); }));
  app.get('/api/admin/moderation', needDb, requireAdmin, wrap(async (req, res) => { noStore(res); res.json({ ...(await moderation.queue()), blockAt: moderation.BLOCK(), reviewAt: moderation.REVIEW() }); }));
  app.get('/api/admin/moderation/stories/:id/media', needDb, requireAdmin, wrap(async (req, res) => {
    const d = await moderation.storyMedia(id(req));
    if (!d) return res.status(404).end();
    media.sendBytes(req, res, d.data, d.mime, 'private, no-store');
  }));
  app.post('/api/admin/moderation/:type(posts|stories)/:id/:action(approve|reject)', needDb, requireAdmin, wrap(async (req, res) => {
    const post = req.params.type === 'posts', ok = req.params.action === 'approve';
    const r = post ? (ok ? await moderation.approvePost(id(req)) : await moderation.rejectPost(id(req))) : (ok ? await moderation.approveStory(id(req)) : await moderation.rejectStory(id(req)));
    const what = post ? 'post' : 'story';
    notifications.notify(r.userId, 'mod_review', { text: ok ? `Your ${what} passed review and is now showing.${r.reward ? ` +${r.reward} token` : ''}` : `Your ${what} was removed in review: nudity and sexual content aren't allowed.`, link: '/post' });
    if (ok && post) {
      social.notifyPostMentions(r.userId, r.id).catch(() => {});
      require('./explore').indexPost(r.id).catch(() => {});
      if (r.reward) notifyUser(r.userId, { type: 'tokens-received' });
    }
    console.log(JSON.stringify({ event: 'moderation-' + req.params.action, at: new Date().toISOString(), admin: req.user.id, type: what, id: r.id }));
    res.json(r);
  }));
}

let timer = null;
function startJobs() {
  if (timer || !db.enabled) return;
  // Fan subscriptions + paid posts turned off 2026-12-31: stop renewals once and log what was affected.
  subs.turnOff().then(async (r) => {
    const p = (await db.pool.query(`SELECT count(*)::int AS paid_posts, count(*) FILTER (WHERE NOT removed)::int AS paid_posts_live,
      COALESCE(sum(sale_count), 0)::int AS sales FROM posts WHERE price > 0`)).rows[0];
    const sp = (await db.pool.query("SELECT count(*)::int AS subs_posts FROM posts WHERE visibility = 'subs'")).rows[0];
    const b = (await db.pool.query('SELECT count(*)::int AS purchases, count(DISTINCT buyer_id)::int AS buyers FROM post_purchases WHERE NOT refunded')).rows[0];
    console.log(JSON.stringify({ event: 'paid-content-off', at: new Date().toISOString(), ...r, ...p, ...sp, ...b }));
  }).catch((e) => console.error('paid-content-off failed:', e.message));
  const run = () => subs.sweep().then((r) => { if (r.renewed || r.grace || r.lapsed || r.ended) console.log(JSON.stringify({ event: 'fan-sub-sweep', ...r })); })
    .catch((e) => console.error('fan sub sweep failed:', e.message));
  setTimeout(run, 30 * 1000).unref();
  timer = setInterval(run, 10 * 60 * 1000); timer.unref();
}

module.exports = { mount, startJobs, meExtras, profileExtras };
