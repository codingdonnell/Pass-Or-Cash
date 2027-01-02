// Isekai mini-MMO: HTTP routes. The page (/game), credits, game static files, and character creation
// (roll origin, one reroll, name + 3 locked Major Skills). Everything in-world runs over /game-ws (game-server.js).
const path = require('path');
const express = require('express');
const G = require('./game/data');
const store = require('./game/store');

function mount(app, { requireUser, viewer, limited, tiers }) {
  const dir = path.join(__dirname, 'game');
  const page = (f) => (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, f)); };
  app.get('/game', page('game.html'));
  app.get('/game/credits', page('game/credits.html'));
  const STATIC = new Set(['data.js', 'client.js', 'game.css', 'nav.js', 'gear.js', 'gear-art.js', 'gear-ui.js', 'gear.css', 'ui-kit.js', 'ui-kit.css', 'isekai-polish.css', 'icons.js', 'world-art.js']);
  app.get('/game/:file', (req, res, next) => (STATIC.has(req.params.file) ? (res.setHeader('Cache-Control', 'no-cache'), res.sendFile(path.join(dir, req.params.file))) : next()));
  app.use('/game/assets', express.static(path.join(dir, 'assets'), { maxAge: '7d', index: false }));
  app.use('/game/vendor', express.static(path.join(dir, 'vendor'), { maxAge: '7d', index: false }));

  const err = (res, e) => res.status(e.status || 400).json({ error: e.message });
  const gate = (req, res, next) => {
    if (limited('game:' + req.user.id, 30, 60000)) return res.status(429).json({ error: 'Too many requests. Wait a moment.' });
    if (!tiers.hasJoined(req.user)) return res.status(403).json(tiers.joinError('play Isekai'));
    next();
  };

  app.get('/api/game/state', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const u = await viewer(req);
    if (!u) return res.json({ loggedIn: false });
    const ch = await store.getChar(u.id).catch(() => null);
    res.json({ loggedIn: true, username: u.username, joined: tiers.hasJoined(u),
      character: ch ? { created: ch.created, origin: ch.origin, rerollsLeft: Math.max(0, 1 - ch.rerolls), name: ch.name, level: ch.level, rank: G.rankOf(ch.level).id, introDone: ch.introDone } : null });
  });
  app.post('/api/game/roll', requireUser, gate, async (req, res) => { try { res.json(await store.roll(req.user.id)); } catch (e) { err(res, e); } });
  app.post('/api/game/reroll', requireUser, gate, async (req, res) => { try { res.json(await store.reroll(req.user.id)); } catch (e) { err(res, e); } });
  app.post('/api/game/create', requireUser, gate, async (req, res) => {
    try { res.json(await store.create(req.user.id, { name: req.body?.name, skills: req.body?.skills })); } catch (e) { err(res, e); }
  });
  // Rank badge for player pages (public: the character's name, level and rank only).
  app.get('/api/game/rank/:username', async (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60');
    try { res.json({ character: await store.rankFor(String(req.params.username)) }); } catch { res.json({ character: null }); }
  });
}

module.exports = { mount };
