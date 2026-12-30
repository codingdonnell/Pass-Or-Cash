// Checkout routes: POST /api/checkout/join and POST /api/checkout/tokens need a logged-in user.
// POST /api/checkout/reinstate is for a banned player (no session possible): it takes the signed reinstate token
// handed out at their failed login instead.
const store = require('./store');
const bans = require('../bans');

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
    const userId = String(req.user.id);
    const session = await client.checkout.sessions.create({
      mode: 'subscription',
      line_items: [
        { quantity: 1, price_data: { currency: 'usd', unit_amount: PRICES.joinCents,
          product_data: { name: 'Pass or Cash membership – join fee (first month + 50 tokens)' } } },
        { quantity: 1, price_data: { currency: 'usd', unit_amount: PRICES.monthlyCents, recurring: { interval: 'month' },
          product_data: { name: 'Pass or Cash membership' } } }
      ],
      subscription_data: { trial_period_days: PRICES.trialDays, metadata: { kind: 'join', userId } },
      client_reference_id: userId,
      metadata: { kind: 'join', userId },
      success_url: `${PUBLIC_URL}/?paid=join`,
      cancel_url: `${PUBLIC_URL}/?canceled=1`
    });
    res.json({ url: session.url });
  }));

  // $40 one-time (covers the first month) + the $1.99/mo membership after a 30-day trial; starts from 0 tokens.
  app.post('/api/checkout/reinstate', needStripe, wrap(async (req, res) => {
    const uid = bans.verifyReinstateToken(req.body?.token);
    if (!uid) return res.status(401).json({ error: 'This reinstatement link expired. Log in again to get a new one.' });
    const u = await bans.status(uid);
    if (!u || !u.is_banned) return res.status(409).json({ error: "This account isn't banned. Log in normally." });
    if (u.ban_permanent) return res.status(403).json({ error: bans.PERMANENT_MESSAGE });
    const cust = (await db.pool.query('SELECT stripe_customer_id FROM users WHERE id = $1', [uid])).rows[0]?.stripe_customer_id;
    const userId = String(uid);
    const session = await client.checkout.sessions.create({
      mode: 'subscription',
      ...(cust ? { customer: cust } : {}),
      line_items: [
        { quantity: 1, price_data: { currency: 'usd', unit_amount: PRICES.reinstateCents,
          product_data: { name: 'Pass or Cash account reinstatement (first month; starts at 0 tokens)' } } },
        { quantity: 1, price_data: { currency: 'usd', unit_amount: PRICES.monthlyCents, recurring: { interval: 'month' },
          product_data: { name: 'Pass or Cash membership' } } }
      ],
      subscription_data: { trial_period_days: PRICES.trialDays, metadata: { kind: 'reinstate', userId } },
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

  // Stripe customer portal so members can cancel or update their card (enable the portal in the Stripe dashboard).
  app.post('/api/checkout/portal', needStripe, requireUser, wrap(async (req, res) => {
    const r = await db.pool.query('SELECT stripe_customer_id FROM users WHERE id = $1', [req.user.id]);
    const customer = r.rows[0]?.stripe_customer_id;
    if (!customer) return res.status(404).json({ error: 'No paid membership on this account.' });
    const portal = await client.billingPortal.sessions.create({ customer, return_url: `${PUBLIC_URL}/` });
    res.json({ url: portal.url });
  }));
}

module.exports = { mount };
