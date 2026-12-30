const tiers = require('../tiers');
const crypto = require('crypto');
// Shop payments with Stripe Connect, "separate charges and transfers" (owner rule 2026-12-30):
//   1. Checkout charges the buyer on the PLATFORM account (transfer_group = the order reference). The money is held.
//   2. The seller's share (item total + shipping − 10% fee, 15% for Adult) is transferred to their Express account only when
//      they add a valid tracking number, the buyer taps "Received — release payment", or a trusted hand-off is agreed
//      (owner-trusted seller AND the buyer tapped "I trust this seller"). source_transaction = the charge, so the transfer
//      draws on that payment's funds even before they are available.
//   3. Refunds come from the platform; if the seller was already paid, the transfer is reversed first.
// If Connect isn't enabled on the platform yet, onboarding answers "Selling opens soon" and browsing keeps working.
const shop = require('../shop');

const CONNECT_RETRY_MS = 10 * 60 * 1000;
const connect = { available: null, checkedAt: 0, reason: null }; // null = not known yet (first onboarding attempt finds out)

function isConnectSetupError(e) {
  const m = String((e && (e.raw?.message || e.message)) || '');
  return /signed up for Connect|connect\/?\s*platform|platform[- ]profile|settings\/connect|responsibilities of managing losses|Connect is not enabled|enable Connect/i.test(m);
}
function sellingOpen(stripe) {
  if (!stripe.enabled) return false;
  if (String(process.env.SHOP_SELLING || '').toLowerCase() === 'off') return false;
  if (connect.available === false && Date.now() - connect.checkedAt < CONNECT_RETRY_MS) return false;
  return true;
}
function markConnect(ok, reason) { connect.available = ok; connect.checkedAt = Date.now(); connect.reason = reason || null; }

const onboarding = new Set(); // user ids with a "Start selling" request in flight

// Full Stripe error detail for the owner's logs (Render). Users only ever see the friendly text.
function logStripeError(what, e, user) {
  const r = (e && e.raw) || {};
  console.error(`[shop/stripe] ${what}:`, JSON.stringify({
    user: user ? `${user.username}#${user.id}` : undefined,
    type: e && e.type, code: (e && e.code) || r.code, param: (e && e.param) || r.param, status: e && e.statusCode,
    message: r.message || (e && e.message), requestId: (e && e.requestId) || r.request_id || (e && e.headers && e.headers['request-id']),
    idempotentReplayed: !!(e && e.headers && e.headers['idempotent-replayed'] === 'true')
  }));
}

// Express account this platform already created for the user (metadata.userId), or null. Checks at most 500 accounts.
async function findAccountForUser(client, userId) {
  try {
    let seen = 0, found = null;
    await client.accounts.list({ limit: 100 }).autoPagingEach((a) => {
      if (a && a.metadata && String(a.metadata.userId) === String(userId)) { found = a.id; return false; }
      if (++seen >= 500) return false;
    });
    return found;
  } catch (e) { logStripeError('account lookup failed (will create a new account)', e); return null; }
}

function install(stripe) {
  const client = stripe.client;
  // Payment operations used by shop.js. Each call has an idempotency key tied to the order, so a retry never pays twice.
  shop.payments.transfer = async ({ orderId, orderRef, amountCents, destination, chargeId, reason }) => client.transfers.create({
    amount: amountCents, currency: 'usd', destination, source_transaction: chargeId, transfer_group: orderRef,
    description: `Pass or Cash order ${orderRef}`, metadata: { kind: 'shop', orderId: String(orderId), orderRef, reason }
  }, { idempotencyKey: `shop-transfer-${orderId}` });
  shop.payments.reverseTransfer = async ({ orderId, transferId, amountCents }) => client.transfers.createReversal(transferId, {
    amount: amountCents, metadata: { kind: 'shop', orderId: String(orderId) }
  }, { idempotencyKey: `shop-reversal-${orderId}` });
  shop.payments.refund = async ({ orderId, paymentIntent, chargeId, reason }) => client.refunds.create({
    ...(paymentIntent ? { payment_intent: paymentIntent } : { charge: chargeId }),
    reason: 'requested_by_customer', metadata: { kind: 'shop', orderId: String(orderId), why: reason }
  }, { idempotencyKey: `shop-refund-${orderId}` });
  shop.payments.chargeIdFor = async (paymentIntentId) => {
    const pi = await client.paymentIntents.retrieve(paymentIntentId);
    const c = pi && pi.latest_charge;
    return (c && typeof c === 'object' ? c.id : c) || null;
  };
}

function mount(app, { db, requireUser, stripe, limited, isMember, notifyUser }) {
  if (stripe.enabled) install(stripe);
  const client = stripe.client;
  const PUBLIC_URL = stripe.PUBLIC_URL;
  const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
      console.error('shop payment error:', e.type || '', e.message);
      res.status(502).json({ error: 'Payments are having trouble. Please try again.' });
    }
  };
  const soon = () => Object.assign(new Error('Selling opens soon. You can still browse and buy.'), { status: 503, extra: { sellingOpensSoon: true } });

  // "Start selling": create (once) an Express account and send the seller to Stripe's hosted onboarding.
  app.post('/api/shop/seller/onboard', requireUser, wrap(async (req, res) => {
    if (!db.enabled) throw Object.assign(new Error('Accounts are not set up yet.'), { status: 503 });
    if (!sellingOpen(stripe)) throw soon();
    if (!isMember(req.user)) throw Object.assign(new Error(tiers.upgradeError('sell').error), { status: 403, extra: { upgradeRequired: true, feature: 'sell' } });
    if (limited('shop-onboard:' + req.user.id, 20, 60 * 60 * 1000)) throw Object.assign(new Error('Slow down a little. Try again soon.'), { status: 429 });
    const s = await shop.sellerRow(req.user.id);
    if (s.shop_suspended) throw Object.assign(new Error('Selling suspended — under review.'), { status: 403 });
    // One onboarding at a time per user, so a double tap can't create two Express accounts.
    if (onboarding.has(req.user.id)) throw Object.assign(new Error('Setting up your seller account — give it a moment.'), { status: 409 });
    onboarding.add(req.user.id);
    let acct = s.stripe_connect_id;
    try {
      // A saved account id is always reused. If Stripe no longer knows it (deleted / wrong mode), fall through and find or create one.
      if (acct) {
        try { await client.accounts.retrieve(acct); }
        catch (e) {
          if (e && (e.code === 'resource_missing' || e.statusCode === 404 || /No such account/i.test(e.message || ''))) {
            logStripeError('saved Connect account not found; will look up or create a new one', e, req.user);
            acct = null;
          } else throw e;
        }
      }
      // No usable saved id: look for an Express account this platform already made for this user (metadata.userId)
      // before creating one, so an earlier attempt whose id never got saved is picked up instead of duplicated.
      if (!acct) acct = await findAccountForUser(client, req.user.id);
      if (!acct) {
        // Idempotency key is unique per attempt: Stripe caches a key's first response for 24 h (errors included),
        // so a fixed "shop-acct-<userId>" key replayed an old 400 on every retry. Duplicates are prevented by the
        // saved id, the metadata lookup above and the per-user lock instead.
        const a = await client.accounts.create({
          type: 'express', country: 'US', email: req.user.email || undefined,
          capabilities: { transfers: { requested: true } },
          business_profile: { product_description: 'Sells physical items on the Pass or Cash marketplace', url: `${PUBLIC_URL}/shop/${encodeURIComponent(req.user.username)}`, mcc: '5999' },
          metadata: { userId: String(req.user.id), username: req.user.username }
        }, { idempotencyKey: `shop-acct-${req.user.id}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}` });
        acct = a.id;
      }
      if (acct !== s.stripe_connect_id) await shop.setConnectId(req.user.id, acct);
      const link = await client.accountLinks.create({
        account: acct, type: 'account_onboarding',
        refresh_url: `${PUBLIC_URL}/shop/sell?onboard=refresh`, return_url: `${PUBLIC_URL}/shop/sell?onboard=done`
      });
      markConnect(true);
      res.json({ url: link.url });
    } catch (e) {
      if (isConnectSetupError(e)) { markConnect(false, 'connect_not_enabled'); logStripeError('Stripe Connect is not enabled on the platform yet', e, req.user); throw soon(); }
      if (e && e.status) throw e; // our own friendly errors
      logStripeError('Start selling failed', e, req.user);
      throw Object.assign(new Error("We couldn't start seller setup right now. Please try again in a few minutes."), { status: 502 });
    } finally { onboarding.delete(req.user.id); }
  }));
  // After returning from onboarding (or any time): pull the account's flags from Stripe.
  app.post('/api/shop/seller/refresh', requireUser, wrap(async (req, res) => {
    const s = await shop.sellerRow(req.user.id);
    if (!s.stripe_connect_id || !stripe.enabled) return res.json({ connected: false, ready: false });
    const a = await client.accounts.retrieve(s.stripe_connect_id);
    await shop.updateConnectAccount(a);
    const after = await shop.sellerRow(req.user.id);
    res.json({ connected: true, ready: shop.payoutsReady(after), detailsSubmitted: !!after.details_submitted, payoutsEnabled: !!after.payouts_enabled });
  }));
  // Express dashboard login link (payouts, bank account).
  app.post('/api/shop/seller/dashboard', requireUser, wrap(async (req, res) => {
    const s = await shop.sellerRow(req.user.id);
    if (!s.stripe_connect_id) throw Object.assign(new Error('Finish seller setup first.'), { status: 400 });
    const l = await client.accounts.createLoginLink(s.stripe_connect_id);
    res.json({ url: l.url });
  }));

  // Buy now → Stripe Checkout on the platform account. No application fee / destination: funds are held until release.
  app.post('/api/shop/checkout', requireUser, wrap(async (req, res) => {
    if (!stripe.enabled || !db.enabled) throw Object.assign(new Error('Payments are coming soon.'), { status: 503 });
    if (limited('shop-checkout:' + req.user.id, 30, 60 * 60 * 1000)) throw Object.assign(new Error('Slow down a little. Try again soon.'), { status: 429 });
    const id = parseInt(req.body?.listingId, 10) || 0;
    const qty = parseInt(req.body?.quantity, 10) || 1;
    const l = await shop.getListingRow(id);
    if (!l || !shop.isVisibleRow(l)) throw Object.assign(new Error('This item is no longer available.'), { status: 404 });
    if (l.seller_id === req.user.id) throw Object.assign(new Error("You can't buy your own item."), { status: 400 });
    if (qty < 1 || qty > shop.BUY_QTY_MAX) throw Object.assign(new Error(`You can buy 1 to ${shop.BUY_QTY_MAX} at a time.`), { status: 400 });
    if (l.quantity < qty) throw Object.assign(new Error(l.quantity ? `Only ${l.quantity} left.` : 'Sold out.'), { status: 409 });
    const seller = await shop.sellerRow(l.seller_id);
    if (!shop.payoutsReady(seller)) throw Object.assign(new Error("This seller can't take orders right now."), { status: 409 });
    const a = shop.computeAmounts(l.price_cents, qty, l.shipping_cents, l.category);
    const orderRef = shop.ORDER_REF();
    const adult = l.category === shop.ADULT;
    const md = { kind: 'shop', orderRef, listingId: String(l.id), buyerId: String(req.user.id), sellerId: String(l.seller_id), quantity: String(qty),
      unitCents: String(a.unitCents), shippingCents: String(a.shippingCents), feeCents: String(a.feeCents), feeBps: String(a.feeBps), category: l.category };
    const session = await client.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: qty, price_data: { currency: 'usd', unit_amount: l.price_cents, product_data: { name: l.title.slice(0, 120), metadata: { listingId: String(l.id) } } } }],
      shipping_address_collection: { allowed_countries: adult || !l.ships_intl ? ['US'] : shop.INTL_COUNTRIES },
      shipping_options: [{ shipping_rate_data: { type: 'fixed_amount', display_name: l.shipping_cents ? 'Shipping (sent by the seller)' : 'Free shipping', fixed_amount: { amount: l.shipping_cents, currency: 'usd' } } }],
      payment_intent_data: { transfer_group: orderRef, description: `Pass or Cash order ${orderRef}`, metadata: md },
      client_reference_id: String(req.user.id),
      metadata: md,
      success_url: `${PUBLIC_URL}/shop/orders?paid=1`,
      cancel_url: `${PUBLIC_URL}/shop/item/${l.id}?canceled=1`
    }, { idempotencyKey: `shop-checkout-${orderRef}` });
    res.json({ url: session.url });
  }));
}

// Webhook events for the shop. Returns a result string, or null when the event isn't a shop event.
async function handleEvent(event, { stripe, notifyUser }) {
  const obj = event.data.object;
  switch (event.type) {
    case 'checkout.session.completed': {
      if (obj.metadata?.kind !== 'shop') return null;
      if (obj.payment_status !== 'paid') return 'shop: not paid';
      const pi = obj.payment_intent && typeof obj.payment_intent === 'object' ? obj.payment_intent.id : obj.payment_intent;
      let chargeId = null;
      if (pi && stripe.enabled && shop.payments.chargeIdFor) {
        try { chargeId = await shop.payments.chargeIdFor(pi); } catch (e) { console.error('shop: charge lookup failed (retried at release):', e.message); }
      }
      const r = await shop.recordOrderFromSession(obj, { chargeId });
      if (r.created) {
        notifyUser?.(r.sellerId, { type: 'shop-sale', order: r.orderId });
        notifyUser?.(r.buyerId, { type: 'shop-order', order: r.orderId });
        if (r.oversold) console.error(JSON.stringify({ event: 'shop-oversold', order: r.orderId }));
      }
      return r.created ? `shop order ${r.orderId}` : `shop: ${r.reason}`;
    }
    case 'account.updated':
      return `shop: connect account updated (${await shop.updateConnectAccount(obj)})`;
    case 'charge.dispute.created': {
      const id = await shop.markDisputed(obj.payment_intent, obj.charge);
      return id ? `shop order ${id} disputed` : null;
    }
    case 'charge.dispute.closed': {
      const id = await shop.disputeClosed(obj.payment_intent, obj.charge, obj.status === 'won');
      return id ? `shop order ${id} dispute ${obj.status}` : null;
    }
    case 'charge.refunded': {
      if (!obj.refunded) return null; // partial refunds are left to the owner
      const id = await shop.markRefundedExternally(obj.payment_intent, obj.id);
      return id ? `shop order ${id} refunded` : null;
    }
    default:
      return null;
  }
}

module.exports = { mount, handleEvent, install, sellingOpen, isConnectSetupError, markConnect, connect };
