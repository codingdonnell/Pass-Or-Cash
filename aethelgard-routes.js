// Aethelgard: Reborn (3D open-world RPG slice) — page, static files and the signed-in save.
//  GET  /aethelgard            the game page (aethelgard.html); /aethelgard/credits the asset credits
//  GET  /aethelgard/<file>     the game's scripts, vendored three.js and assets (aethelgard/ folder)
//  GET  /api/aethelgard/save   this player's save (or null); 401 for guests, who save in localStorage only
//  POST /api/aethelgard/save   { save } → stored in aeth_saves (cleaned by AethRules.sanitizeSave, max 64 KB)
// Gold and Royal Merit are pretend in-game values: no real money, no tokens, nothing to buy or cash out.
const path = require('path');
const express = require('express');
const db = require('./db');
const Rules = require('./aethelgard/rules');

const MAX_BYTES = 64 * 1024;

async function load(userId) {
  const r = await db.pool.query('SELECT data, updated_at FROM aeth_saves WHERE user_id = $1', [userId]);
  if (!r.rows.length) return null;
  let d = r.rows[0].data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
  const save = Rules.sanitizeSave(d);
  return save ? { save, updatedAt: new Date(r.rows[0].updated_at).getTime() } : null;
}
async function store(userId, raw, now = Date.now()) {
  const clean = Rules.sanitizeSave(raw);
  if (!clean) { const e = new Error('Nothing to save.'); e.status = 400; throw e; }
  clean.updatedAt = now;
  const data = JSON.stringify(clean);
  if (data.length > MAX_BYTES) { const e = new Error('Save is too large.'); e.status = 413; throw e; }
  const up = await db.pool.query('UPDATE aeth_saves SET data = $2, updated_at = $3 WHERE user_id = $1 RETURNING user_id', [userId, data, new Date(now)]);
  if (!up.rows.length) {
    try { await db.pool.query('INSERT INTO aeth_saves (user_id, data, updated_at) VALUES ($1, $2, $3)', [userId, data, new Date(now)]); }
    catch { await db.pool.query('UPDATE aeth_saves SET data = $2, updated_at = $3 WHERE user_id = $1', [userId, data, new Date(now)]); }
  }
  return clean;
}

function mount(app, { requireUser, needDb, limited }) {
  const dir = path.join(__dirname, 'aethelgard');
  const page = (f) => (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, f)); };
  app.get(['/aethelgard', '/aethelgard/'], page('aethelgard.html'));
  app.get('/aethelgard/credits', page('aethelgard/credits.html'));
  app.use('/aethelgard/vendor', express.static(path.join(dir, 'vendor'), { maxAge: '7d', index: false }));
  app.use('/aethelgard', express.static(dir, { index: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

  const noStore = (res) => res.setHeader('Cache-Control', 'no-store');
  app.get('/api/aethelgard/save', needDb, requireUser, async (req, res) => {
    noStore(res);
    try { const r = await load(req.user.id); res.json({ save: r ? r.save : null, updatedAt: r ? r.updatedAt : 0, username: req.user.username }); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });
  app.post('/api/aethelgard/save', needDb, requireUser, async (req, res) => {
    noStore(res);
    try {
      if (limited && limited('aeth-save:' + req.user.id, 120, 10 * 60000)) return res.status(429).json({ error: 'Saving too fast, try again in a minute.' });
      const save = req.body && req.body.save;
      if (!save || typeof save !== 'object') return res.status(400).json({ error: 'Nothing to save.' });
      const clean = await store(req.user.id, save);
      res.json({ ok: true, savedAt: clean.updatedAt });
    } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
  });
}

module.exports = { mount, load, store, MAX_BYTES };
