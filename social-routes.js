// HTTP routes for wave 1 social: comments, follows, blocks, @mention autocomplete, saved posts, reposts,
// notifications (bell + settings) and Web Push subscriptions.
const db = require('./db');
const tiers = require('./tiers');
const comments = require('./comments');
const social = require('./social');
const notifications = require('./notifications');
const push = require('./push');

function mount(app, { requireUser, requireAdmin, viewer, limited, isAdmin }) {
  const needDb = (req, res, next) => (db.enabled ? next() : res.status(503).json({ error: 'Accounts are not set up yet.' }));
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(e.status || 400).json({ error: e.message }); } };
  const rate = (key, max, ms = 60 * 60 * 1000, msg = 'Slow down a little. Try again soon.') => (req, res, next) =>
    (limited(key + ':' + req.user.id, max, ms) ? res.status(429).json({ error: msg }) : next());
  const joined = (what) => (req, res, next) => (tiers.hasJoined(req.user) ? next() : res.status(403).json(tiers.joinError(what)));
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const noStore = (res) => res.setHeader('Cache-Control', 'private, no-store');

  // ---------- Comments ----------
  app.get('/api/posts/:id/comments', needDb, wrap(async (req, res) => {
    const me = await viewer(req); noStore(res);
    res.json(await comments.list(id(req), me ? me.id : null, { admin: isAdmin(me) }));
  }));
  app.post('/api/posts/:id/comments', needDb, requireUser, joined('comment'), rate('comment-burst', 10, 60 * 1000), wrap(async (req, res) => {
    const c = await comments.create(req.user.id, id(req), { text: req.body?.text, parentId: req.body?.parentId });
    if (c && c.comment) require('./explore').indexComment(c.comment.id).catch(() => {}); // wave 2: #hashtags in comments
    res.json(c);
  }));
  app.put('/api/posts/:id/comments-off', needDb, requireUser, wrap(async (req, res) => res.json(await comments.setCommentsOff(req.user.id, id(req), !!req.body?.off))));
  app.delete('/api/comments/:id', needDb, requireUser, wrap(async (req, res) => res.json(await comments.remove(req.user.id, id(req), { admin: isAdmin(req.user) }))));
  app.post('/api/comments/:id/hide', needDb, requireUser, wrap(async (req, res) => res.json(await comments.setHidden(req.user.id, id(req), req.body?.hidden !== false))));
  app.post('/api/comments/:id/like', needDb, requireUser, rate('comment-like', 300), wrap(async (req, res) => {
    if (tiers.locked(req.user, 'commentLikes')) return res.status(403).json(tiers.upgradeError('commentLikes'));
    const r = await comments.like(req.user.id, id(req), req.body?.liked !== false);
    if (r.added) {
      const meta = await require('./posts').getPostMeta(r.postId);
      await notifications.notify(r.authorId, 'comment_like', { actorId: req.user.id, postId: r.postId, commentId: r.id, text: 'liked your comment',
        link: meta ? comments.linkFor(meta, r.id) : '/', dedupe: `clike:${req.user.id}:${r.id}`, dedupeHours: 24 * 30 });
    }
    res.json({ id: r.id, liked: r.liked, likes: r.likes });
  }));
  app.post('/api/comments/:id/report', needDb, requireUser, rate('comment-report', 30), wrap(async (req, res) => res.json(await comments.report(req.user.id, id(req), req.body?.reason))));

  // ---------- Follows ----------
  app.post('/api/users/:username/follow', needDb, requireUser, joined('follow players'), rate('follow', 120), wrap(async (req, res) => res.json(await social.follow(req.user.id, req.params.username))));
  app.delete('/api/users/:username/follow', needDb, requireUser, rate('follow', 120), wrap(async (req, res) => res.json(await social.unfollow(req.user.id, req.params.username))));
  for (const which of ['followers', 'following']) {
    app.get(`/api/users/:username/${which}`, needDb, wrap(async (req, res) => {
      const me = await viewer(req); noStore(res);
      res.json(await social.listFollows(req.params.username, which, me ? me.id : null, { admin: isAdmin(me) }));
    }));
  }
  app.get('/api/follow-requests', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json({ requests: await social.followRequests(req.user.id) }); }));
  app.post('/api/follow-requests/:username/approve', needDb, requireUser, wrap(async (req, res) => res.json(await social.approve(req.user.id, req.params.username))));
  app.post('/api/follow-requests/:username/decline', needDb, requireUser, wrap(async (req, res) => res.json(await social.decline(req.user.id, req.params.username))));
  app.delete('/api/followers/:username', needDb, requireUser, wrap(async (req, res) => res.json(await social.removeFollower(req.user.id, req.params.username))));
  app.put('/api/account/private', needDb, requireUser, wrap(async (req, res) => res.json(await social.setPrivate(req.user.id, !!req.body?.private))));

  // ---------- Blocks ----------
  app.post('/api/users/:username/block', needDb, requireUser, rate('block', 60), wrap(async (req, res) => res.json(await social.block(req.user.id, req.params.username))));
  app.delete('/api/users/:username/block', needDb, requireUser, rate('block', 60), wrap(async (req, res) => res.json(await social.unblock(req.user.id, req.params.username))));

  // ---------- @mention autocomplete ----------
  app.get('/api/mentions/suggest', needDb, requireUser, rate('mention-suggest', 600), wrap(async (req, res) => { noStore(res); res.json({ users: await social.mentionSuggest(req.user.id, req.query.q) }); }));

  // ---------- Saved posts ----------
  app.post('/api/posts/:id/save', needDb, requireUser, rate('save', 300), wrap(async (req, res) => res.json(await social.save(req.user.id, id(req)))));
  app.delete('/api/posts/:id/save', needDb, requireUser, wrap(async (req, res) => res.json(await social.unsave(req.user.id, id(req)))));
  app.get('/api/saved', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json(await social.listSaved(req.user.id)); }));

  // ---------- Reposts ----------
  app.post('/api/posts/:id/repost', needDb, requireUser, joined('repost'), rate('repost', 60), wrap(async (req, res) => res.json(await social.repost(req.user.id, id(req), req.body?.quote))));
  app.delete('/api/posts/:id/repost', needDb, requireUser, wrap(async (req, res) => res.json(await social.unrepost(req.user.id, id(req)))));

  // ---------- Notifications ----------
  app.get('/api/notifications', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json(await notifications.list(req.user.id, { before: req.query.before, limit: req.query.limit })); }));
  app.post('/api/notifications/read', needDb, requireUser, wrap(async (req, res) => res.json(await notifications.markRead(req.user.id, req.body?.all ? 'all' : req.body?.ids))));
  app.get('/api/notifications/settings', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json(await notifications.getPrefs(req.user.id)); }));
  app.put('/api/notifications/settings', needDb, requireUser, rate('notif-settings', 120), wrap(async (req, res) => res.json(await notifications.setPrefs(req.user.id, req.body?.groups || req.body))));

  // ---------- Web Push ----------
  app.get('/api/push/key', (req, res) => res.json({ enabled: push.state.enabled, publicKey: push.state.publicKey }));
  app.post('/api/push/subscribe', needDb, requireUser, rate('push-sub', 30), wrap(async (req, res) => res.json(await push.subscribe(req.user.id, req.body?.subscription || req.body))));
  app.post('/api/push/unsubscribe', needDb, requireUser, wrap(async (req, res) => res.json(await push.unsubscribe(req.user.id, req.body?.endpoint))));

  // ---------- Admin: mark a cash-out paid (tells the player) ----------
  app.post('/api/admin/cashouts/:id/paid', needDb, requireAdmin, wrap(async (req, res) => {
    const r = await db.pool.query("UPDATE cashouts SET status = 'paid' WHERE id = $1 AND status = 'pending' RETURNING id, user_id, tokens, payout_cents", [id(req)]);
    if (!r.rows[0]) return res.status(404).json({ error: 'No pending cash-out with that id.' });
    const c = r.rows[0];
    await notifications.notify(c.user_id, 'cashout', { text: `Your cash-out of ${c.tokens} tokens was paid: $${((c.payout_cents || 0) / 100).toFixed(2)}.`, link: '/?wallet=1' });
    res.json({ id: c.id, status: 'paid' });
  }));
}

module.exports = { mount };
