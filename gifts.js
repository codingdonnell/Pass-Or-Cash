// Gift a token pack (compliance, 2026-12-31; audit §5b).
// The only way tokens reach another member: the sender buys a 15- or 100-token pack BY CARD for a mutual friend.
// There are no balance-to-balance transfers (db.transfer still refuses every member-to-member move).
// - Mutual friends only. At most 2 gifts per sender per rolling 24 hours and 10 per rolling 30 days.
// - Card checkout only (POST /api/checkout/gift), so it is off while payments are paused (payments-pause.js).
// - Gifted tokens land in the friend's normal token balance, which can't be sent, tipped or gifted again.
// - A refund or chargeback of the gift payment removes the gifted tokens from the friend (as many as are left).
const db = require('./db');
const posts = require('./posts');
const consent = require('./consent');
const membership = require('./membership');

const DAILY_CAP = 2;
const MONTHLY_CAP = 10;
const DAY = 24 * 60 * 60 * 1000;
const pool = () => db.pool;
const fail = (msg, status = 400, extra) => Object.assign(new Error(msg), { status, extra });

async function sentCounts(senderId, now = Date.now()) {
  const n = async (ms) => (await pool().query('SELECT count(*)::int AS n FROM token_gifts WHERE sender_id = $1 AND created_at > $2', [senderId, new Date(now - ms)])).rows[0].n;
  return { day: await n(DAY), month: await n(30 * DAY) };
}
async function checkCaps(senderId, now) {
  const c = await sentCounts(senderId, now);
  if (c.day >= DAILY_CAP) throw fail(`You can send up to ${DAILY_CAP} gift packs a day. Try again tomorrow.`, 429);
  if (c.month >= MONTHLY_CAP) throw fail(`You can send up to ${MONTHLY_CAP} gift packs in 30 days.`, 429);
  return c;
}
async function recipientFor(senderId, username) {
  const name = String(username || '').replace(/^\$/, '').trim();
  const u = (await pool().query('SELECT id, username, is_banned, deleted_at FROM users WHERE lower(username) = lower($1)', [name])).rows[0];
  if (!u || u.is_banned || u.deleted_at) throw fail('No player with that username.', 404);
  if (u.id === senderId) throw fail("You can't send a gift pack to yourself. Buy a regular token pack instead.");
  if (!(await posts.areFriends(senderId, u.id))) throw fail('You can only send gift packs to friends.', 403);
  return u;
}

function mount(app, { requireUser, stripe }) {
  const { client, enabled, PUBLIC_URL, PRICES } = stripe;
  app.post('/api/checkout/gift', requireUser, async (req, res) => {
    try {
      if (!enabled || !db.enabled) throw fail('Payments are coming soon.', 503);
      const pack = String(req.body?.pack || '');
      const p = PRICES.packs[pack];
      if (!p) throw fail('Pick the 15 or 100 token pack.');
      const to = await recipientFor(req.user.id, req.body?.to);
      await checkCaps(req.user.id);
      if (!(await consent.check(req, res, 'gift', { userId: req.user.id, email: req.user.email, detail: `${p.tokens} tokens for $${to.username}` }))) return;
      const session = await client.checkout.sessions.create({
        mode: 'payment',
        line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: p.cents, product_data: { name: `Gift: ${p.tokens} Pass or Cash tokens for $${to.username}` } } }],
        client_reference_id: String(req.user.id),
        metadata: { kind: 'gift', userId: String(req.user.id), recipientId: String(to.id), tokens: String(p.tokens) },
        payment_intent_data: { metadata: { kind: 'gift', userId: String(req.user.id), recipientId: String(to.id), tokens: String(p.tokens) } },
        success_url: `${PUBLIC_URL}/?paid=gift`,
        cancel_url: `${PUBLIC_URL}/?canceled=1`
      });
      res.json({ url: session.url });
    } catch (e) {
      if (!e.status) console.error('gift checkout error:', e.message);
      res.status(e.status || 502).json({ error: e.status ? e.message : 'Could not start checkout. Please try again.', ...(e.extra || {}) });
    }
  });
}

// Credit a paid gift session once. Over the caps (two checkouts finished at once) or no longer friends: not credited,
// refunded when possible, logged for a manual refund otherwise.
async function creditGift(obj, { stripe, notifyUser } = {}) {
  const senderId = parseInt(obj.metadata?.userId, 10), recipientId = parseInt(obj.metadata?.recipientId, 10), tokens = parseInt(obj.metadata?.tokens, 10);
  if (!senderId || !recipientId) return 'gift: ignored (no users)';
  if (!Object.values(stripe.PRICES.packs).some((x) => x.tokens === tokens)) return 'gift: ignored (unknown pack)';
  const pi = (obj.payment_intent && typeof obj.payment_intent === 'object' ? obj.payment_intent.id : obj.payment_intent) || null;
  if ((await pool().query('SELECT 1 FROM token_gifts WHERE session_id = $1', [obj.id])).rows.length) return 'duplicate';
  let problem = null;
  try { await checkCaps(senderId); } catch (e) { problem = 'over-cap'; }
  if (!problem && !(await posts.areFriends(senderId, recipientId))) problem = 'not-friends';
  const c = await pool().connect();
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO token_gifts (session_id, sender_id, recipient_id, tokens, amount_cents, payment_intent, reversed_at, reversed_reason)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [obj.id, senderId, recipientId, problem ? 0 : tokens, obj.amount_total || 0, pi, problem ? new Date() : null, problem]);
    await c.query('INSERT INTO payments (stripe_session_id, user_id, kind, amount_cents, tokens, payment_ref) VALUES ($1, $2, $3, $4, 0, $5)', [obj.id, senderId, 'gift', obj.amount_total || 0, pi]);
    if (!problem) {
      await c.query('UPDATE users SET tokens = tokens + $1::int WHERE id = $2', [tokens, recipientId]);
      await c.query("INSERT INTO ledger (kind, to_user, amount, net, ref_user) VALUES ('gift_received', $1, $2, $2, $3)", [recipientId, tokens, senderId]);
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') return 'duplicate';
    throw e;
  } finally { c.release(); }
  if (problem) {
    console.error(JSON.stringify({ event: 'gift-not-credited', reason: problem, session: obj.id, senderId, recipientId }));
    if (stripe.client && pi) await stripe.client.refunds.create({ payment_intent: pi }).catch((e) => console.error(JSON.stringify({ event: 'gift-refund-by-hand', session: obj.id, error: e.message })));
    return `gift not credited: ${problem}`;
  }
  notifyUser?.(recipientId, { type: 'tokens-received' });
  const rec = (await pool().query('SELECT username FROM users WHERE id = $1', [recipientId])).rows[0];
  require('./notifications').notify(recipientId, 'gift', { actorId: senderId, text: `sent you a gift pack of ${tokens} tokens`, link: '/' }).catch(() => {});
  membership.sendPurchaseReceipt(senderId, { ref: obj.id, amountCents: obj.amount_total || 0, description: `Gift pack: ${tokens} tokens for $${rec?.username || 'a friend'}` })
    .catch(() => {});
  return `gift ${tokens} to ${recipientId}`;
}

// Refund or chargeback of a gift payment: take the gifted tokens back from the friend (never below zero).
async function reverseGift(paymentIntent, reason) {
  if (!paymentIntent) return null;
  const g = (await pool().query('SELECT * FROM token_gifts WHERE payment_intent = $1 AND reversed_at IS NULL', [paymentIntent])).rows[0];
  if (!g) return null;
  const c = await pool().connect();
  try {
    await c.query('BEGIN');
    const bal = (await c.query('SELECT tokens FROM users WHERE id = $1 FOR UPDATE', [g.recipient_id])).rows[0]?.tokens || 0;
    const take = Math.min(bal, g.tokens);
    if (take > 0) {
      await c.query('UPDATE users SET tokens = tokens - $1::int WHERE id = $2', [take, g.recipient_id]);
      await c.query("INSERT INTO ledger (kind, from_user, amount, net, ref_user) VALUES ('gift_reversed', $1, $2, $2, $3)", [g.recipient_id, take, g.sender_id]);
    }
    await c.query('UPDATE token_gifts SET reversed_at = now(), reversed_tokens = $2, reversed_reason = $3 WHERE id = $1', [g.id, take, reason]);
    await c.query('COMMIT');
    console.log(JSON.stringify({ event: 'gift-reversed', gift: g.id, reason, removed: take, shortfall: g.tokens - take }));
    return `gift reversed (${take}/${g.tokens})`;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

async function handleEvent(event, { stripe, notifyUser } = {}) {
  const obj = event.data.object;
  if (event.type === 'checkout.session.completed') {
    if (obj.metadata?.kind !== 'gift') return null;
    if (obj.payment_status !== 'paid') return 'gift: not paid';
    return creditGift(obj, { stripe, notifyUser });
  }
  const piOf = (o) => (o && typeof o === 'object' ? o.id : o) || null;
  if (event.type === 'charge.refunded') return reverseGift(piOf(obj.payment_intent), 'refund');
  if (event.type === 'charge.dispute.created') return reverseGift(piOf(obj.payment_intent), 'chargeback');
  return null;
}

async function limits(senderId) {
  const c = await sentCounts(senderId);
  return { dailyCap: DAILY_CAP, monthlyCap: MONTHLY_CAP, sentToday: c.day, sentThisMonth: c.month };
}

module.exports = { DAILY_CAP, MONTHLY_CAP, mount, handleEvent, creditGift, reverseGift, limits, sentCounts };
