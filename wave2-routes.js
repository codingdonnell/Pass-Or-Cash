// HTTP routes for wave 2: stories (+ close friends), search & explore (+ hashtags), polls (posts, stories, live chat),
// scheduled lives (Remind me, .ics) and duets / stitches (owner toggle, remix list).
const express = require('express');
const db = require('./db');
const tiers = require('./tiers');
const media = require('./media');
const posts = require('./posts');
const stories = require('./stories');
const explore = require('./explore');
const polls = require('./polls');
const schedule = require('./schedule');
const live = require('./live');
const messages = require('./messages');
const access = require('./access');
const notifications = require('./notifications');

function mount(app, { requireUser, viewer, limited, isAdmin, notifyUser, publicUrl }) {
  const needDb = (req, res, next) => (db.enabled ? next() : res.status(503).json({ error: 'Accounts are not set up yet.' }));
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(e.status || 400).json({ error: e.message }); } };
  const rate = (key, max, ms = 60 * 60 * 1000, msg = 'Slow down a little. Try again soon.') => (req, res, next) =>
    (limited(key + ':' + req.user.id, max, ms) ? res.status(429).json({ error: msg }) : next());
  const joined = (what) => (req, res, next) => (tiers.hasJoined(req.user) ? next() : res.status(403).json(tiers.joinError(what)));
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const noStore = (res) => res.setHeader('Cache-Control', 'private, no-store');
  const hdr = (req, name) => { const v = req.headers[name] || ''; try { return decodeURIComponent(v); } catch { return String(v); } };
  const rawStory = (req, res, next) => express.raw({ type: ['image/*', 'video/*', 'application/octet-stream'], limit: '9mb' })(req, res, (err) => {
    if (!err) return next();
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Story photos must be under 5 MB and videos under 8 MB.' });
    res.status(err.status || 400).json({ error: 'Upload failed.' });
  });
  const rawCover = express.raw({ type: ['image/*', 'application/octet-stream'], limit: '3mb' });

  // ---------- Stories ----------
  app.get('/api/stories', needDb, wrap(async (req, res) => {
    const me = await viewer(req); noStore(res);
    if (!me) return res.json({ me: null, rings: [], needLogin: true });
    res.json(await stories.tray(me.id));
  }));
  app.post('/api/stories', needDb, requireUser, rate('story', 40), rawStory, wrap(async (req, res) => {
    const sbuf = Buffer.isBuffer(req.body) ? req.body : null;
    // Wave 3: the browser's nudity check (X-Mod-Token); without a valid one the story waits for admin review.
    const modDecision = sbuf ? require('./moderation').decide(req.user.id, sbuf, String(req.headers['x-mod-token'] || '')) : { status: 'ok' };
    const r = await stories.create(req.user.id, sbuf, { moderation: modDecision,
      overlay: hdr(req, 'x-overlay') || '[]', audience: String(req.headers['x-audience'] || 'all'),
      durationMs: req.headers['x-duration'] ? Number(req.headers['x-duration']) * 1000 : null });
    res.json(r);
  }));
  app.get('/api/stories/user/:username', needDb, wrap(async (req, res) => {
    const me = await viewer(req); noStore(res);
    res.json(await stories.forUser(req.params.username, me ? me.id : null, { admin: isAdmin(me) }));
  }));
  app.get('/api/stories/:id/media', needDb, wrap(async (req, res) => {
    const me = await viewer(req);
    const r = await stories.getMedia(id(req), me ? me.id : null);
    if (r.status !== 200) return res.status(r.status).json({ error: r.status === 401 ? 'Log in to watch stories.' : 'This story is gone.' });
    media.sendBytes(req, res, r.data, r.mime, 'private, max-age=3600');
  }));
  app.post('/api/stories/:id/view', needDb, requireUser, rate('story-view', 2000), wrap(async (req, res) => res.json(await stories.view(id(req), req.user.id))));
  app.post('/api/stories/:id/react', needDb, requireUser, rate('story-react', 300), wrap(async (req, res) => {
    const r = await stories.react(id(req), req.user.id, String(req.body?.emoji || ''));
    const owner = await stories.ownerOf(id(req));
    await notifications.notify(r.ownerId, 'story_reaction', { actorId: req.user.id, text: `reacted ${r.reaction} to your story`, link: owner ? `/feed?story=${encodeURIComponent(owner.username)}` : '/feed', dedupe: `story:${id(req)}:${req.user.id}:${r.reaction}` });
    res.json({ reaction: r.reaction });
  }));
  // Reply by DM: the existing private messages (mutual friends only, same limits and blocks).
  app.post('/api/stories/:id/reply', needDb, requireUser, joined('send messages'), rate('story-reply', 30, 60 * 1000), wrap(async (req, res) => {
    if (!(await stories.canSeeStory(id(req), req.user.id))) return res.status(404).json({ error: 'This story is gone.' });
    const owner = await stories.ownerOf(id(req));
    if (!owner || owner.user_id === req.user.id) return res.status(400).json({ error: "You can't reply to your own story." });
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Write a reply.' });
    const r = await messages.send(req.user.id, owner.username, { text: `↩️ Replied to your story: ${text}`.slice(0, messages.TEXT_MAX) });
    notifyUser(r.other.id, { type: 'dm', from: req.user.username, message: messages.shape(r.row, r.other.id) });
    notifyUser(req.user.id, { type: 'dm', to: r.other.username, message: messages.shape(r.row, req.user.id) });
    res.json({ sent: true, to: r.other.username, message: messages.shape(r.row, req.user.id) });
  }));
  app.get('/api/stories/:id/viewers', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json(await stories.viewers(id(req), req.user.id)); }));
  app.delete('/api/stories/:id', needDb, requireUser, wrap(async (req, res) => res.json(await stories.remove(id(req), req.user.id, { admin: isAdmin(req.user) }))));
  app.get('/api/close-friends', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json(await stories.closeFriends(req.user.id)); }));
  app.put('/api/close-friends', needDb, requireUser, rate('close-friends', 60), wrap(async (req, res) => res.json(await stories.setCloseFriends(req.user.id, req.body?.usernames))));
  app.get('/api/users/:username/story-ring', needDb, wrap(async (req, res) => {
    const me = await viewer(req); noStore(res);
    const u = (await db.pool.query('SELECT id FROM users WHERE lower(username) = lower($1) AND NOT is_banned', [String(req.params.username).replace(/^\$/, '')])).rows[0];
    res.json({ ring: u && me ? await stories.ringFor(u.id, me.id) : null });
  }));

  // ---------- Search & Explore ----------
  app.get('/api/explore', needDb, wrap(async (req, res) => { const me = await viewer(req); noStore(res); res.json(await explore.explore(me ? me.id : null, { admin: isAdmin(me) })); }));
  app.get('/api/explore/search', needDb, wrap(async (req, res) => {
    const me = await viewer(req); noStore(res);
    if (limited('search:' + (me ? me.id : req.socket.remoteAddress), 120, 60 * 1000)) return res.status(429).json({ error: 'Slow down a little. Try again soon.' });
    res.json(await explore.search(me ? me.id : null, req.query.q, { admin: isAdmin(me) }));
  }));
  app.get('/api/hashtags/:tag', needDb, wrap(async (req, res) => {
    const me = await viewer(req); noStore(res);
    res.json(await explore.tagPage(req.params.tag, me ? me.id : null, { before: req.query.before, admin: isAdmin(me) }));
  }));

  // ---------- Polls ----------
  app.post('/api/posts/poll', needDb, requireUser, rate('post', 60), wrap(async (req, res) => {
    const b = req.body || {};
    const r = await posts.createPollPost(req.user.id, { question: b.question, options: b.options, days: b.days, visibility: b.visibility, audience: b.audience }, polls);
    explore.indexPost(r.id).catch(() => {});
    require('./social').notifyPostMentions(req.user.id, r.id).catch(() => {});
    res.json(r);
  }));
  app.post('/api/polls/:id/vote', needDb, requireUser, joined('vote in polls'), rate('poll-vote', 300), wrap(async (req, res) => res.json(await polls.vote(req.user.id, id(req), req.body?.choice))));
  app.get('/api/polls/:id', needDb, wrap(async (req, res) => { const me = await viewer(req); noStore(res); res.json({ poll: await polls.get(id(req), me ? me.id : null) }); }));
  // Live chat polls (host asks, viewers vote once).
  const liveStream = async (req) => {
    const s = await live.getStream(id(req));
    if (!s) throw Object.assign(new Error('No such stream.'), { status: 404 });
    return s;
  };
  app.get('/api/live/:id/poll', needDb, requireUser, wrap(async (req, res) => {
    const s = await liveStream(req); noStore(res);
    res.json({ poll: polls.liveShape(s.id, req.user.id, s.host_id === req.user.id), isHost: s.host_id === req.user.id, live: s.status === 'live' });
  }));
  app.post('/api/live/:id/poll', needDb, requireUser, rate('live-poll', 30), wrap(async (req, res) => {
    const s = await liveStream(req);
    if (s.host_id !== req.user.id) return res.status(403).json({ error: 'Only the host can start a poll.' });
    if (!['live', 'starting'].includes(s.status)) return res.status(409).json({ error: 'This stream is not live.' });
    const p = polls.liveCreate(s.id, req.body || {});
    live.pushEvent(s.id, { kind: 'system', text: `📊 Poll: ${p.question}` });
    res.json({ poll: polls.liveShape(s.id, req.user.id, true) });
  }));
  app.post('/api/live/:id/poll/close', needDb, requireUser, wrap(async (req, res) => {
    const s = await liveStream(req);
    if (s.host_id !== req.user.id) return res.status(403).json({ error: 'Only the host can close the poll.' });
    polls.liveClose(s.id);
    const p = polls.liveShape(s.id, req.user.id, true);
    const top = p.options.reduce((a, o, i) => (o.votes > (a.v ?? -1) ? { i, v: o.votes } : a), {});
    live.pushEvent(s.id, { kind: 'system', text: `📊 Poll closed: ${p.total ? `"${p.options[top.i].text}" won (${top.v} of ${p.total})` : 'no votes'}` });
    res.json({ poll: p });
  }));
  app.post('/api/live/:id/poll/vote', needDb, requireUser, joined('vote in polls'), rate('live-poll-vote', 120), wrap(async (req, res) => {
    const s = await liveStream(req);
    if (s.status !== 'live') return res.status(409).json({ error: 'This stream is not live.' });
    if (s.host_id === req.user.id) return res.status(400).json({ error: "You can't vote on your own poll." });
    if (await live.isKicked(s.id, req.user.id)) return res.status(403).json({ error: 'The host removed you from this stream.' });
    if (await access.isBlocked(s.host_id, req.user.id)) return res.status(404).json({ error: 'No such stream.' });
    const r = polls.liveVote(s.id, req.user.id, req.body?.choice);
    res.json({ already: r.already, poll: polls.liveShape(s.id, req.user.id, false) });
  }));

  // ---------- Scheduled lives ----------
  app.get('/api/schedules', needDb, wrap(async (req, res) => {
    const me = await viewer(req); noStore(res);
    let hostId = null;
    if (req.query.host) {
      const u = (await db.pool.query('SELECT id FROM users WHERE lower(username) = lower($1) AND NOT is_banned', [String(req.query.host).replace(/^\$/, '')])).rows[0];
      if (!u) return res.json({ schedules: [] });
      hostId = u.id;
    }
    res.json({ schedules: await schedule.upcoming(me ? me.id : null, { hostId }), canSchedule: !!me && !tiers.locked(me, 'goLive'), loggedIn: !!me,
      categories: live.CATEGORIES, titleMax: live.TITLE_MAX, maxUpcoming: schedule.MAX_UPCOMING });
  }));
  app.post('/api/schedules', needDb, requireUser, rate('schedule', 30), wrap(async (req, res) => {
    if (tiers.locked(req.user, 'goLive')) return res.status(403).json(tiers.upgradeError('goLive'));
    res.json(await schedule.create(req.user, req.body || {}));
  }));
  app.get('/api/schedules/:id', needDb, wrap(async (req, res) => { const me = await viewer(req); noStore(res); res.json(await schedule.get(id(req), me ? me.id : null)); }));
  app.put('/api/schedules/:id/cover', needDb, requireUser, rate('schedule', 30), rawCover, wrap(async (req, res) => res.json(await schedule.setCover(req.user.id, id(req), Buffer.isBuffer(req.body) ? req.body : null))));
  app.get('/api/schedules/:id/cover', needDb, wrap(async (req, res) => {
    const c = await schedule.getCover(id(req));
    if (!c) return res.status(404).json({ error: 'No cover.' });
    media.sendBytes(req, res, c.data, c.mime, 'public, max-age=86400');
  }));
  app.post('/api/schedules/:id/remind', needDb, requireUser, rate('remind', 120), wrap(async (req, res) => res.json(await schedule.remind(req.user.id, id(req), true))));
  app.delete('/api/schedules/:id/remind', needDb, requireUser, rate('remind', 120), wrap(async (req, res) => res.json(await schedule.remind(req.user.id, id(req), false))));
  app.delete('/api/schedules/:id', needDb, requireUser, wrap(async (req, res) => res.json(await schedule.cancel(req.user.id, id(req), notifications))));
  app.get('/api/schedules/:id/ics', needDb, wrap(async (req, res) => {
    const me = await viewer(req);
    const s = await schedule.get(id(req), me ? me.id : null);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="passorcash-live-${s.id}.ics"`);
    res.send(schedule.ics(s, publicUrl));
  }));

  // ---------- Duets / stitches ----------
  app.put('/api/posts/:id/duets', needDb, requireUser, wrap(async (req, res) => res.json(await posts.setDuetsAllowed(req.user.id, id(req), req.body?.allowed !== false))));
  app.get('/api/reels/:id/remixes', needDb, wrap(async (req, res) => {
    const me = await viewer(req); noStore(res);
    const params = [id(req)];
    const af = await access.authorFilter(me ? me.id : null, params, { admin: isAdmin(me) });
    const r = await db.pool.query(`SELECT ${posts.LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
      WHERE p.remix_of = $1 AND p.visibility = 'public' AND NOT p.removed AND NOT u.is_banned${af} ORDER BY p.id DESC LIMIT 30`, params);
    res.json({ remixes: await posts.shapeRows(r.rows, me ? me.id : null, { admin: isAdmin(me) }) });
  }));
}

// Jobs: story expiry (+ story/post poll endings) and live reminders, every minute.
function startJobs() {
  if (!db.enabled) return;
  const run = () => {
    stories.sweep(notifications).catch((e) => console.error('story sweep failed:', e.message));
    schedule.sweep(notifications).catch((e) => console.error('live schedule sweep failed:', e.message));
  };
  setTimeout(run, 15 * 1000).unref();
  setInterval(run, 60 * 1000).unref();
  setTimeout(() => explore.backfill().catch((e) => console.error('hashtag backfill failed:', e.message)), 5000).unref();
}

module.exports = { mount, startJobs };
