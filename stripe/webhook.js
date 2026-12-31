// POST /api/stripe/webhook. Must be mounted BEFORE express.json() so the signature check sees the raw body.
const express = require('express');
const store = require('./store');
const mailer = require('../mailer');
const referrals = require('../referrals');
const shopPay = require('./shop');
const ads = require('../ads');
const advertise = require('../advertise');
const membership = require('../membership');
const gifts = require('../gifts');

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
  // Marketplace events (shop orders, Connect accounts, refunds, disputes) are handled in stripe/shop.js.
  // Paid boosts (metadata.kind 'boost', and charge.refunded for a boost) are handled in ads.js.
  // Self-serve ads from /advertise (metadata.kind 'ad_request', and charge.refunded for one) are handled in advertise.js.
  const advResult = await advertise.handleEvent(event, { PUBLIC_URL: stripe.PUBLIC_URL });
  if (advResult !== null) return advResult;
  const adResult = await ads.handleEvent(event, { notifyUser });
  if (adResult !== null) return adResult;
  const shopResult = await shopPay.handleEvent(event, { stripe, notifyUser });
  if (shopResult !== null) return shopResult;
  // Gift packs (metadata.kind 'gift'; refunds and chargebacks of a gift take the gifted tokens back).
  const giftResult = await gifts.handleEvent(event, { stripe, notifyUser });
  if (giftResult !== null) return giftResult;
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
        customerId: idOf(obj.customer), subscriptionId: idOf(obj.subscription), paymentRef: idOf(obj.payment_intent) || idOf(obj.invoice) });
      if (r.credited) notifyUser?.(userId, { type: 'tokens-received' });
      if (r.credited && kind === 'reinstate') {
        console.log(JSON.stringify({ event: 'reinstate', userId, ...r.reinstate }));
        if (!r.reinstate?.reinstated) console.error(JSON.stringify({ event: 'reinstate-not-applied-refund-by-hand', userId, session: obj.id, reason: r.reinstate?.reason }));
        if (r.reinstate?.reinstated) {
          // Confirmation with the membership terms (renewal date, $1.99/month, cancel link). Never fails the webhook.
          await membership.onMembershipPaid(userId, { kind: 'reinstate', ref: obj.id, amountCents: obj.amount_total || 0 })
            .catch((e) => console.error('reinstate confirmation failed:', e.message));
        }
      }
      if (r.credited && r.referral) notifyReferral(r.referral, notifyUser);
      if (r.credited && kind === 'join') {
        // Welcome + confirmation of the membership terms (price, renewal date, cancel link); never fails the webhook.
        const referralTokens = r.referral ? referrals.REFERRAL_BONUS : 0;
        await membership.onMembershipPaid(userId, { kind: 'join', ref: obj.id, amountCents: obj.amount_total || 0, referralTokens })
          .catch((e) => console.error('membership confirmation failed:', e.message));
      }
      if (r.credited && kind === 'tokens') {
        membership.sendPurchaseReceipt(userId, { ref: obj.id, amountCents: obj.amount_total || 0, description: `${tokens} Pass or Cash tokens` })
          .catch((e) => console.error('token receipt failed:', e.message));
      }
      return r.credited ? (kind === 'reinstate' && !r.reinstate?.reinstated ? `reinstate not applied: ${r.reinstate?.reason}` : `credited ${kind}`) : 'duplicate';
    }
    // Every recurring $1.99 charge: record it, move the next charge date, email the receipt (with the cancel link).
    case 'invoice.paid':
    case 'invoice.payment_succeeded': {
      if (obj.billing_reason === 'subscription_create') return 'ignored: first invoice (confirmation sent at checkout)';
      const idOf = (v) => (v && typeof v === 'object' ? v.id : v) || null;
      const line = obj.lines?.data?.[0];
      return membership.onRenewalPaid({ invoiceId: obj.id, subscriptionId: idOf(obj.subscription), customerId: idOf(obj.customer),
        amountCents: obj.amount_paid || 0, periodEnd: line?.period?.end ? line.period.end * 1000 : null });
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
  // Two endpoints, same handler: the platform endpoint (STRIPE_WEBHOOK_SECRET) and the Connect endpoint for events from
  // sellers' connected accounts such as account.updated (STRIPE_CONNECT_WEBHOOK_SECRET; falls back to the platform secret).
  const endpoint = (path, secretOf) => app.post(path, express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    const secret = secretOf();
    if (!stripe.enabled || !secret || !db.enabled) return res.status(503).json({ error: 'Payments are not set up.' });
    let event;
    try {
      event = stripe.client.webhooks.constructEvent(req.body, req.headers['stripe-signature'], secret);
    } catch (e) {
      return res.status(400).json({ error: 'Bad signature.' });
    }
    try {
      const result = await handleEvent(event, deps);
      console.log(JSON.stringify({ event: 'stripe', type: event.type, id: event.id, account: event.account || undefined, result }));
      res.json({ received: true });
    } catch (e) {
      console.error('stripe webhook error:', event.type, e.message);
      res.status(500).json({ error: 'Webhook handling failed.' }); // Stripe retries
    }
  });
  endpoint('/api/stripe/webhook', () => stripe.WEBHOOK_SECRET);
  endpoint('/api/stripe/connect-webhook', () => stripe.CONNECT_WEBHOOK_SECRET || stripe.WEBHOOK_SECRET);
}

module.exports = { mount, handleEvent, notifyReferral };
