// POST /api/stripe/webhook. Must be mounted BEFORE express.json() so the signature check sees the raw body.
const express = require('express');
const store = require('./store');
const mailer = require('../mailer');
const referrals = require('../referrals');

// Tell the referrer their friend joined (only when they actually got the bonus).
function notifyReferral(ref, notifyUser) {
  console.log(JSON.stringify({ event: 'referral-credited', referrerId: ref.referrerId, referrerPaid: ref.referrerPaid, reason: ref.reason }));
  if (!ref.referrerPaid || !notifyUser) return;
  notifyUser(ref.referrerId, { type: 'tokens-received' });
  notifyUser(ref.referrerId, { type: 'referral-joined', username: ref.newName, bonus: referrals.REFERRAL_BONUS,
    text: `$${ref.newName} joined with your referral — +${referrals.REFERRAL_BONUS} tokens` });
}

async function handleEvent(event, { db, notifyUser, stripe }) {
  const obj = event.data.object;
  switch (event.type) {
    case 'checkout.session.completed': {
      const paid = obj.payment_status === 'paid' || (obj.mode === 'subscription' && obj.status === 'complete');
      if (!paid) return 'ignored: not paid';
      const kind = obj.metadata?.kind;
      const userId = parseInt(obj.metadata?.userId || obj.client_reference_id, 10);
      if (!userId) return 'ignored: no user';
      let tokens = 0;
      if (kind === 'join') tokens = db.JOIN_TOKENS;
      else if (kind === 'reinstate') tokens = 0; // starts from zero: no join tokens
      else if (kind === 'tokens') {
        tokens = parseInt(obj.metadata?.tokens, 10);
        if (!Object.values(stripe.PRICES.packs).some((p) => p.tokens === tokens)) return 'ignored: unknown pack';
      } else return 'ignored: unknown kind';
      const idOf = (v) => (v && typeof v === 'object' ? v.id : v) || null;
      const r = await store.recordPayment({ sessionId: obj.id, userId, kind, amountCents: obj.amount_total || 0, tokens,
        customerId: idOf(obj.customer), subscriptionId: idOf(obj.subscription) });
      if (r.credited) notifyUser?.(userId, { type: 'tokens-received' });
      if (r.credited && kind === 'reinstate') {
        console.log(JSON.stringify({ event: 'reinstate', userId, ...r.reinstate }));
        if (!r.reinstate?.reinstated) console.error(JSON.stringify({ event: 'reinstate-not-applied-refund-by-hand', userId, session: obj.id, reason: r.reinstate?.reason }));
        if (r.reinstate?.reinstated) {
          db.pool.query('SELECT username, email FROM users WHERE id = $1', [userId])
            .then(({ rows }) => (rows[0]?.email && mailer.enabled && mailer.sendWelcomeBack ? mailer.sendWelcomeBack(rows[0].email, rows[0].username) : null))
            .catch((e) => console.error('welcome-back email failed:', e.message));
        }
      }
      if (r.credited && r.referral) notifyReferral(r.referral, notifyUser);
      if (r.credited && kind === 'join') {
        // Welcome email for every new member; never blocks or fails the webhook.
        const referralTokens = r.referral ? referrals.REFERRAL_BONUS : 0;
        db.pool.query('SELECT username, email FROM users WHERE id = $1', [userId])
          .then(({ rows }) => rows[0]?.email ? mailer.sendWelcome(rows[0].email, rows[0].username, { referralTokens }) : null)
          .then((m) => console.log(JSON.stringify({ event: 'welcome-email', userId, sent: !!m?.sent })))
          .catch((e) => console.error('welcome email failed:', e.message));
      }
      return r.credited ? (kind === 'reinstate' && !r.reinstate?.reinstated ? `reinstate not applied: ${r.reinstate?.reason}` : `credited ${kind}`) : 'duplicate';
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const status = event.type === 'customer.subscription.deleted' ? 'canceled' : store.statusFromStripe(obj.status);
      if (!status) return 'ignored: status ' + obj.status;
      const n = await store.setSubscriptionStatus({ subscriptionId: obj.id, customerId: obj.customer,
        userId: parseInt(obj.metadata?.userId, 10) || 0, status });
      return `member_status=${status} (${n})`;
    }
    default:
      return 'ignored';
  }
}

function mount(app, deps) {
  const { stripe, db } = deps;
  app.post('/api/stripe/webhook', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    if (!stripe.enabled || !stripe.WEBHOOK_SECRET || !db.enabled) return res.status(503).json({ error: 'Payments are not set up.' });
    let event;
    try {
      event = stripe.client.webhooks.constructEvent(req.body, req.headers['stripe-signature'], stripe.WEBHOOK_SECRET);
    } catch (e) {
      return res.status(400).json({ error: 'Bad signature.' });
    }
    try {
      const result = await handleEvent(event, deps);
      console.log(JSON.stringify({ event: 'stripe', type: event.type, id: event.id, result }));
      res.json({ received: true });
    } catch (e) {
      console.error('stripe webhook error:', event.type, e.message);
      res.status(500).json({ error: 'Webhook handling failed.' }); // Stripe retries
    }
  });
}

module.exports = { mount, handleEvent, notifyReferral };
