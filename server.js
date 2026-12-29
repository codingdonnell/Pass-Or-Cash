const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const db = require('./db');

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'pass.html')));
for (const page of ['terms', 'privacy', 'refunds', 'guidelines']) {
  app.get(`/${page}`, (req, res) => res.sendFile(path.join(__dirname, `${page}.html`)));
}
const PUBLIC_FILES = new Set(['/app.css', '/webrtc.js', '/wallet.js']);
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
async function requireUser(req, res, next) {
  req.user = await db.userFromToken(cookies(req)[SESSION_COOKIE]).catch(() => null);
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  next();
}

app.get('/api/config', (req, res) => res.json({ accounts: db.enabled, feePercent: db.FEE_BPS / 100, signupBonus: db.SIGNUP_BONUS, minCashout: db.MIN_CASHOUT, dailyBonus: db.DAILY_BONUS }));
app.post('/api/signup', needDb, wrap(async (req, res) => {
  if (!req.body.adult) throw new Error('You must confirm you are 18 or older.');
  setSession(res, await db.signup(String(req.body.username || '').trim(), String(req.body.password || '')));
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
  const { id, username, tokens, earned, daily_ready, daily_next } = req.user;
  res.json({ username, tokens, earned, dailyReady: !!daily_ready, dailyNext: daily_next, history: await db.history(id) });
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
  c.partner = null;
  c.cash = false;
  if (p) {
    p.partner = null;
    p.cash = false;
    send(p.id, { type: 'partner-left', reason });
  }
}

function match(id) {
  queue = queue.filter((q) => q !== id && clients.has(q));
  const c = clients.get(id);
  if (!c) return;
  const otherId = queue.find((q) => q !== id && q !== c.last && !c.blocked.has(q) && !clients.get(q)?.blocked.has(id));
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
  send(id, { type: 'matched', initiator: true, seconds: 60, partner: o.user?.username || 'Guest' });
  send(otherId, { type: 'matched', initiator: false, seconds: 60, partner: c.user?.username || 'Guest' });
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
        match(id);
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
        match(id);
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
        match(id);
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
