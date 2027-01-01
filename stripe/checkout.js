// Checkout routes: POST /api/checkout/join and POST /api/checkout/tokens need a logged-in user.
// POST /api/checkout/reinstate is for a banned player (no session possible): it takes the signed reinstate token
// handed out at their failed login instead.
const store = require('./store');
const bans = require('../bans');
const consent = require('../consent');
const DAY_S = 24 * 60 * 60;
// $10 (or $40) is charged today as a one-time line item; the $1.99/month plan is anchored 30 days out with no proration,
// so nothing recurring is charged until day 30. No trial is used, so checkout never calls it a "free trial".
const anchor30 = () => Math.floor(Date.now() / 1000) + 30 * DAY_S;

function mount(app, { db, requireUser, stripe }) {
  const { client, enabled, PUBLIC_URL, PRICES } = stripe;
  const needStripe = (req, res, next) =>
    (enabled && db.enabled ? next() : res.status(503).json({ error: 'Payments are coming soon.' }));
  const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
      console.error('checkout error:', e.type || '', e.message);
      res.status(502).json({ error: 'Could not start checkout. Please try again.' });
    }
  };

  app.post('/api/checkout/join', needStripe, requireUser, wrap(async (req, res) => {
    if ((await db.memberStatus(req.user.id)) === 'active') return res.status(409).json({ error: "You're already a member." });
    // Paid membership needs an email: the confirmation, the renewal reminder and every receipt go there.
    if (!req.user.email) return res.status(400).json({ error: 'Add your email first: paid membership needs one for your confirmation, renewal reminders and receipts.', emailRequired: true });
    if (!(await consent.check(req, res, 'join', { userId: req.user.id, email: req.user.email }))) return;
    const userId = String(req.user.id);
    const session = await client.checkout.sessions.create({
      mode: 'subscription',
      line_items: [
        { quantity: 1, price_data: { currency: 'usd', unit_amount: PRICES.joinCents,
          product_data: { name: 'Pass or Cash membership – first 30 days (includes 50 tokens), charged today' } } },
        { quantity: 1, price_data: { currency: 'usd', unit_amount: PRICES.monthlyCents, recurring: { interval: 'month' },
          product_data: { name: 'Pass or Cash membership – $1.99/month from day 30, renews until you cancel' } } }
      ],
      subscription_data: { billing_cycle_anchor: anchor30(), proration_behavior: 'none', metadata: { kind: 'join', userId } },
      ...(req.user.stripe_customer_id ? { customer: req.user.stripe_customer_id } : { customer_email: req.user.email }),
      client_reference_id: userId,
      metadata: { kind: 'join', userId },
      success_url: `${PUBLIC_URL}/?paid=join`,
      cancel_url: `${PUBLIC_URL}/?canceled=1`
    });
    res.json({ url: session.url });
  }));

  // $40 one-time (covers the first 30 days) + the $1.99/mo membership from day 30; starts from 0 tokens.
  app.post('/api/checkout/reinstate', needStripe, wrap(async (req, res) => {
    const uid = bans.verifyReinstateToken(req.body?.token);
    if (!uid) return res.status(401).json({ error: 'This account restoration link expired. Log in again to get a new one.' });
    const u = await bans.status(uid);
    if (!u || !u.is_banned) return res.status(409).json({ error: "This account isn't banned. Log in normally." });
    if (u.ban_permanent) return res.status(403).json({ error: bans.PERMANENT_MESSAGE });
    const urow = (await db.pool.query('SELECT stripe_customer_id, email FROM users WHERE id = $1', [uid])).rows[0] || {};
    const cust = urow.stripe_customer_id;
    // Membership emails need an address: a banned account without one adds it here.
    let email = urow.email;
    if (!email) {
      if (!req.body?.email) return res.status(400).json({ error: 'Add your email: restored memberships need one for the confirmation, renewal reminders and receipts.', emailRequired: true });
      try { await db.setEmail(uid, req.body.email); } catch (e) { return res.status(400).json({ error: e.message, emailRequired: true }); }
      email = (await db.pool.query('SELECT email FROM users WHERE id = $1', [uid])).rows[0]?.email;
    }
    if (!(await consent.check(req, res, 'reinstate', { userId: uid, email }))) return;
    const userId = String(uid);
    const session = await client.checkout.sessions.create({
      mode: 'subscription',
      ...(cust ? { customer: cust } : {}),
      line_items: [
        { quantity: 1, price_data: { currency: 'usd', unit_amount: PRICES.reinstateCents,
          product_data: { name: 'Pass or Cash account restoration fee – one-time (includes first month of Membership; starts at 0 tokens)' } } },
        { quantity: 1, price_data: { currency: 'usd', unit_amount: PRICES.monthlyCents, recurring: { interval: 'month' },
          product_data: { name: 'Pass or Cash membership – $1.99/month from day 30, renews until you cancel' } } }
      ],
      subscription_data: { billing_cycle_anchor: anchor30(), proration_behavior: 'none', metadata: { kind: 'reinstate', userId } },
      ...(cust ? {} : { customer_email: email }),
      client_reference_id: userId,
      metadata: { kind: 'reinstate', userId },
      success_url: `${PUBLIC_URL}/?paid=reinstate`,
      cancel_url: `${PUBLIC_URL}/?canceled=1`
    });
    res.json({ url: session.url });
  }));

  app.post('/api/checkout/tokens', needStripe, requireUser, wrap(async (req, res) => {
    const pack = String(req.body?.pack || '');
    const p = PRICES.packs[pack];
    if (!p) return res.status(400).json({ error: 'Pick the 15 or 100 token pack.' });
    if (pack === '15' && (await store.pack15CountLast24h(req.user.id)) >= PRICES.pack15DailyLimit) {
      return res.status(429).json({ error: `The 15-token pack is limited to ${PRICES.pack15DailyLimit} per day. Try the 100-token pack, or come back tomorrow.` });
    }
    if (!(await consent.check(req, res, 'tokens', { userId: req.user.id, email: req.user.email, detail: `${p.tokens} tokens` }))) return;
    const userId = String(req.user.id);
    const session = await client.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: p.cents,
        product_data: { name: `${p.tokens} Pass or Cash tokens` } } }],
      client_reference_id: userId,
      metadata: { kind: 'tokens', userId, tokens: String(p.tokens) },
      success_url: `${PUBLIC_URL}/?paid=tokens`,
      cancel_url: `${PUBLIC_URL}/?canceled=1`
    });
    res.json({ url: session.url });
  }));

  // Provider portal for updating a card. Cancelling no longer depends on it: see membership.js (Account settings →
  // Cancel membership), which works even when the portal is unavailable.
  app.post('/api/checkout/portal', needStripe, requireUser, wrap(async (req, res) => {
    const r = await db.pool.query('SELECT stripe_customer_id FROM users WHERE id = $1', [req.user.id]);
    const customer = r.rows[0]?.stripe_customer_id;
    if (!customer) return res.status(404).json({ error: 'No paid membership on this account.' });
    const portal = await client.billingPortal.sessions.create({ customer, return_url: `${PUBLIC_URL}/` });
    res.json({ url: portal.url });
  }));
}

module.exports = { mount };
