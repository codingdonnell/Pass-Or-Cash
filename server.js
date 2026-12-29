const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { createCheckoutSession } = require('./stripe/checkout');

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'pass.html')));
app.use(express.static(path.join(__dirname), { index: false }));

app.post('/api/create-checkout-session', createCheckoutSession);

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
  const otherId = queue.find((q) => q !== id && q !== c.last);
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
  send(id, { type: 'matched', initiator: true, seconds: 60 });
  send(otherId, { type: 'matched', initiator: false, seconds: 60 });
}

wss.on('connection', (ws) => {
  const id = crypto.randomUUID();
  clients.set(id, { id, ws, partner: null, cash: false, last: null });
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

server.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
