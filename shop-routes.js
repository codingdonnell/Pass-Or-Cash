const tiers = require('./tiers');
// HTTP routes for the Shop (pages + JSON API). Payment routes (onboarding, Buy now) are in stripe/shop.js.
const fs = require('fs');
const path = require('path');
const express = require('express');
const shop = require('./shop');
const shopImport = require('./shop-import');
const theme = require('./shop-theme');
const media = require('./media');

function mount(app, { db, requireUser, requireAdmin, viewer, limited, isMember, isAdmin, notifyUser, stripePay, posts, notifications }) {
  const page = (req, res) => res.sendFile(path.join(__dirname, 'shop.html'));
  app.get(['/shop', '/shop/sell', '/shop/orders', '/shop/board'], page);
  app.get('/shop/item/:id(\\d+)', page);
  app.get('/shop/:username([A-Za-z0-9_.-]{1,40})', page);
  // How-it-works video slot: served only when the owner has added the files to the repo.
  for (const f of ['shop-explainer.mp4', 'shop-explainer-poster.jpg']) {
    app.get('/' + f, (req, res) => {
      const p = path.join(__dirname, f);
      if (!fs.existsSync(p)) return res.status(404).end();
      res.sendFile(p, { maxAge: '1h' });
    });
  }
  app.get('/shop-theme.js', (req, res) => res.sendFile(path.join(__dirname, 'shop-theme.js')));
  app.get('/shop-ui.js', (req, res) => res.sendFile(path.join(__dirname, 'shop-ui.js')));
  app.get('/shop-profile.js', (req, res) => res.sendFile(path.join(__dirname, 'shop-profile.js')));

  const needDb = (req, res, next) => (db.enabled ? next() : res.status(503).json({ error: 'The shop is not set up yet.' }));
  const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
      if (!e.status) console.error('shop error:', req.method, req.path, e.message);
      res.status(e.status || 400).json({ error: e.status || !/relation|syntax|column/i.test(e.message) ? e.message : 'Something went wrong.', ...(e.extra || {}) });
    }
  };
  const rate = (key, max, ms, msg) => (req, res, next) => (limited(`${key}:${req.user.id}`, max, ms)
    ? res.status(429).json({ error: msg || 'Slow down a little. Try again soon.' }) : next());
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const noStore = (res) => res.setHeader('Cache-Control', 'private, no-store');
  // May this user list items right now? Members only while Stripe is on, Connect payouts set up, not suspended.
  async function sellGate(user) {
    if (!stripePay.enabled) throw Object.assign(new Error('Selling opens soon.'), { status: 503 });
    if (!stripePay.sellingOpen()) throw Object.assign(new Error('Selling opens soon. You can still browse and buy.'), { status: 503 });
    if (!isMember(user)) throw Object.assign(new Error(tiers.upgradeError('sell').error), { status: 403, extra: { upgradeRequired: true, feature: 'sell' } });
    const s = await shop.sellerRow(user.id);
    if (s.shop_suspended) throw Object.assign(new Error('Selling suspended — under review.'), { status: 403 });
    if (!shop.payoutsReady(s)) throw Object.assign(new Error('Finish seller setup (Start selling) so you can get paid, then list your item.'), { status: 409 });
    return s;
  }

  app.get('/api/shop/config', needDb, wrap(async (req, res) => {
    const me = await viewer(req);
    let seller = null;
    if (me) {
      const s = await shop.sellerRow(me.id);
      seller = { connected: !!s.stripe_connect_id, ready: shop.payoutsReady(s), detailsSubmitted: !!s.details_submitted, trusted: !!s.shop_trusted,
        suspended: !!s.shop_suspended, warned: s.shop_warned_at || null };
    }
    noStore(res);
    res.json({
      categories: await shop.allCategories(), conditions: shop.CONDITIONS, prohibited: shop.PROHIBITED, carriers: shop.CARRIERS,
      feePercent: shop.FEE_BPS / 100, adultFeePercent: shop.ADULT_FEE_BPS / 100, priceMinCents: shop.PRICE_MIN, priceMaxCents: shop.PRICE_MAX, shipMaxCents: shop.SHIP_MAX,
      maxPhotos: shop.MAX_PHOTOS, maxTags: shop.MAX_TAGS, titleMax: shop.TITLE_MAX, descMax: shop.DESC_MAX, listingsPerDay: shop.LISTINGS_PER_DAY,
      cancelAfterDays: shop.CANCEL_AFTER_DAYS, buyQtyMax: shop.BUY_QTY_MAX, sellerReportReasons: shop.SELLER_REPORT_REASONS, reportDetailsMax: shop.SELLER_REPORT_DETAILS_MAX,
      stripeEnabled: stripePay.enabled, sellingOpen: stripePay.sellingOpen(), membersOnly: stripePay.enabled,
      explainer: fs.existsSync(path.join(__dirname, 'shop-explainer.mp4')),
      explainerPoster: fs.existsSync(path.join(__dirname, 'shop-explainer-poster.jpg')),
      loggedIn: !!me, username: me ? me.username : null, member: !!me && isMember(me), seller, awardTokens: shop.AWARD_TOKENS,
      themeOptions: theme.options()
    });
  }));

  // ---------- Browse + item ----------
  app.get('/api/shop/listings', needDb, wrap(async (req, res) => {
    res.json(await shop.browse({ q: req.query.q, category: req.query.category, sort: req.query.sort, adult: req.query.adult === '1', page: req.query.page }));
  }));
  app.get('/api/shop/listings/:id(\\d+)', needDb, wrap(async (req, res) => {
    const me = await viewer(req);
    const l = await shop.getListing(id(req), me, { isAdmin: isAdmin(me) });
    if (!l) return res.status(404).json({ error: 'This item is not available.' });
    await shop.recordView('listing', l.id, (await shop.getListingRow(l.id)).seller_id, me ? me.id : null).catch(() => {});
    noStore(res);
    res.json({ listing: l, loggedIn: !!me, canBuy: !!me && !l.isMine && !l.soldOut && l.status === 'active' && !l.hidden && stripePay.enabled });
  }));
  app.get('/api/shop/my/listings', needDb, requireUser, wrap(async (req, res) => { noStore(res); res.json({ listings: await shop.myListings(req.user.id) }); }));
  app.post('/api/shop/listings', needDb, requireUser, wrap(async (req, res) => {
    await sellGate(req.user);
    const r = await shop.createListing(req.user.id, req.body || {}, req.body?.mediaIds);
    res.json({ ok: true, ...r, video: await maybePostVideo(req, r) });
  }));
  app.put('/api/shop/listings/:id(\\d+)', needDb, requireUser, rate('shop-edit', 120, 60 * 60 * 1000), wrap(async (req, res) => {
    await sellGate(req.user);
    const r = await shop.updateListing(req.user.id, id(req), req.body || {}, req.body?.mediaIds);
    res.json({ ok: true, ...r, video: await maybePostVideo(req, r) });
  }));
  app.delete('/api/shop/listings/:id(\\d+)', needDb, requireUser, wrap(async (req, res) => res.json(await shop.removeListing(req.user.id, id(req)))));
  // Optional: also post the listing's promo video on the seller's page (a normal public post that links to the item).
  async function maybePostVideo(req, r) {
    if (req.body?.postVideo !== true || !r.videoId) return null;
    const m = await shop.getMedia(r.videoId, req.user.id, false);
    if (!m) return null;
    try {
      const p = await posts.createPost(req.user.id, m.data, { caption: `🛍 ${String(req.body.title || '').slice(0, 120)} — in my shop: passorcash.com/shop/item/${r.id}`.slice(0, posts.CAPTION_MAX), visibility: 'public' });
      if (p.reward) notifyUser(req.user.id, { type: 'tokens-received' });
      return { posted: true, postId: p.id };
    } catch (e) { return { posted: false, error: e.message }; }
  }
  app.post('/api/shop/listings/:id(\\d+)/report', needDb, requireUser, rate('shop-report', 30, 60 * 60 * 1000), wrap(async (req, res) => {
    const r = await shop.reportListing(req.user.id, id(req), req.body?.reason);
    console.log(JSON.stringify({ event: 'shop-listing-report', listing: id(req), reporter: req.user.id, hidden: r.hidden }));
    res.json({ ok: true, hidden: r.hidden, already: r.already });
  }));

  // ---------- Media ----------
  const rawMedia = express.raw({ type: ['image/*', 'video/*', 'application/octet-stream'], limit: '16mb' });
  app.post('/api/shop/media', needDb, requireUser, rate('shop-media', 120, 60 * 60 * 1000, 'Too many uploads. Try again in an hour.'), rawMedia, wrap(async (req, res) => {
    res.json(await shop.addMedia(req.user.id, Buffer.isBuffer(req.body) ? req.body : null));
  }));
  app.get('/api/shop/media/:id(\\d+)', needDb, async (req, res) => {
    const me = await viewer(req);
    const m = await shop.getMedia(id(req), me ? me.id : null, isAdmin(me)).catch(() => null);
    if (!m) return res.status(404).end();
    media.sendBytes(req, res, m.data, m.mime, m.public ? 'public, max-age=3600' : 'private, no-store');
  });
  app.delete('/api/shop/media/:id(\\d+)', needDb, requireUser, wrap(async (req, res) => res.json({ ok: await shop.deleteDraftMedia(req.user.id, id(req)) })));

  // ---------- Import from a link (30 per hour) ----------
  app.post('/api/shop/import', needDb, requireUser, rate('shop-import', 30, 60 * 60 * 1000, 'You can import up to 30 links an hour.'), wrap(async (req, res) => {
    if (!stripePay.sellingOpen()) return res.status(503).json({ error: 'Selling opens soon.' });
    const r = await shopImport.importFromUrl(req.body?.url);
    const images = [];
    for (const img of r.images) images.push(await shop.addImportedImage(req.user.id, img));
    res.json({ title: r.title, description: r.description, priceCents: r.priceCents, currency: r.currency, images,
      note: r.priceCents == null && r.currency && r.currency !== 'USD' ? `That price was in ${r.currency}; enter your USD price.` : null });
  }));

  // ---------- Storefront + theme ----------
  app.get('/api/shop/store/:username', needDb, wrap(async (req, res) => {
    const me = await viewer(req);
    const s = await shop.storefront(req.params.username, me);
    if (!s) return res.status(404).json({ error: 'No shop with that username.' });
    if (me && !s.isMe) await shop.recordView('store', s.sellerId, s.sellerId, me.id).catch(() => {});
    noStore(res);
    const { sellerId, ...out } = s;
    res.json({ ...out, loggedIn: !!me });
  }));
  app.get('/api/shop/theme', needDb, requireUser, wrap(async (req, res) => {
    noStore(res);
    const s = await shop.storefront(req.user.username, req.user);
    res.json({ theme: await shop.getTheme(req.user.id), defaults: theme.defaultTheme(), options: theme.options(), bannerUrl: s?.bannerUrl || null, logoUrl: s?.logoUrl || null,
      listings: (await shop.myListings(req.user.id)).filter((l) => l.status === 'active').map((l) => ({ id: l.id, title: l.title })) });
  }));
  app.put('/api/shop/theme', needDb, requireUser, rate('shop-theme', 120, 60 * 60 * 1000), wrap(async (req, res) => res.json({ ok: true, theme: await shop.saveTheme(req.user.id, req.body?.theme ?? req.body) })));
  app.delete('/api/shop/theme', needDb, requireUser, wrap(async (req, res) => res.json({ ok: true, theme: await shop.resetTheme(req.user.id) })));
  const rawImage = express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' });
  for (const which of ['banner', 'logo']) {
    app.post(`/api/shop/theme/${which}`, needDb, requireUser, rate('shop-theme-img', 30, 60 * 60 * 1000), rawImage, wrap(async (req, res) => {
      res.json({ ok: true, ...(await shop.setThemeImage(req.user.id, which, Buffer.isBuffer(req.body) ? req.body : null)) });
    }));
    app.delete(`/api/shop/theme/${which}`, needDb, requireUser, wrap(async (req, res) => res.json(await shop.clearThemeImage(req.user.id, which))));
    app.get(`/api/shop/${which}/:username`, needDb, async (req, res) => {
      const img = await shop.getThemeImage(req.params.username, which).catch(() => null);
      if (!img) return res.status(404).end();
      media.sendBytes(req, res, img.data, img.mime, 'public, max-age=86400');
    });
  }

  // ---------- Board ----------
  app.get('/api/shop/board', needDb, wrap(async (req, res) => {
    const adult = req.query.adult === '1';
    res.json({ ...(await shop.board({ adult })), sponsored: await require('./ads').boardSponsored({ adult }) });
  }));

  // ---------- Orders ----------
  app.get('/api/shop/orders', needDb, requireUser, wrap(async (req, res) => {
    noStore(res);
    const r = await shop.listOrders(req.user.id);
    // "Message" link: friends use the regular messages; everyone else uses the order's own thread.
    const friendIds = new Set((await posts.listFriends(req.user.id)).map((f) => String(f.username).toLowerCase()));
    for (const o of [...r.bought, ...r.sold]) { const other = o.seller || o.buyer; o.friends = !!other && friendIds.has(String(other.username).toLowerCase()); }
    res.json(r);
  }));
  const orderAct = (fn, note) => wrap(async (req, res) => {
    const r = await fn(req);
    const o = await shop.orderById(id(req));
    if (o) { notifyUser(o.buyer_id, { type: 'shop-order-update', order: o.id }); notifyUser(o.seller_id, { type: 'shop-order-update', order: o.id }); }
    // Wave 1 bell: tell the other side of the order (not the one who acted).
    if (o && notifications) {
      const other = req.user.id === o.buyer_id ? o.seller_id : o.buyer_id;
      const verb = { ship: 'marked your order as shipped', trust: 'trusted the hand-off for an order', received: 'marked an order as received', handoff: 'confirmed a hand-off',
        cancel: 'canceled an order', refund: 'refunded your order', 'retry-payout': 'retried a payout' }[note] || 'updated an order';
      notifications.notify(other, 'order', { actorId: req.user.id, text: `${verb} (#${o.id})`, link: '/shop/orders', dedupe: `order:${o.id}:${note || 'x'}`, dedupeHours: 1 });
    }
    res.json({ ok: true, ...r });
  });
  const act = rate('shop-order-act', 120, 60 * 60 * 1000);
  app.post('/api/shop/orders/:id(\\d+)/ship', needDb, requireUser, act, orderAct((req) => shop.markShipped(req.user.id, id(req), req.body || {}), 'ship'));
  app.post('/api/shop/orders/:id(\\d+)/trust', needDb, requireUser, act, orderAct((req) => shop.buyerTrust(req.user.id, id(req)), 'trust'));
  app.post('/api/shop/orders/:id(\\d+)/received', needDb, requireUser, act, orderAct((req) => shop.buyerReceived(req.user.id, id(req)), 'received'));
  app.post('/api/shop/orders/:id(\\d+)/handoff', needDb, requireUser, act, orderAct((req) => shop.trustedHandoff(req.user.id, id(req)), 'handoff'));
  app.post('/api/shop/orders/:id(\\d+)/cancel', needDb, requireUser, act, orderAct((req) => shop.buyerCancel(req.user.id, id(req)), 'cancel'));
  app.post('/api/shop/orders/:id(\\d+)/refund', needDb, requireUser, act, orderAct((req) => shop.sellerRefund(req.user.id, id(req)), 'refund'));
  app.post('/api/shop/orders/:id(\\d+)/retry-payout', needDb, requireUser, act, orderAct((req) => shop.retryPayout(req.user.id, id(req)), 'retry-payout'));
  app.get('/api/shop/orders/:id(\\d+)/messages', needDb, requireUser, wrap(async (req, res) => { noStore(res); const r = await shop.orderMessages(req.user.id, id(req)); delete r.otherId; res.json(r); }));
  app.post('/api/shop/orders/:id(\\d+)/messages', needDb, requireUser, rate('shop-msg', 60, 60 * 60 * 1000), wrap(async (req, res) => {
    const r = await shop.sendOrderMessage(req.user.id, id(req), req.body?.text);
    notifyUser(r.otherId, { type: 'shop-message', order: id(req), from: req.user.username });
    res.json({ ok: true, id: r.id });
  }));

  // ---------- Report seller (one per reporter per seller per 24 h) ----------
  app.post('/api/shop/sellers/:username/report', needDb, requireUser, rate('shop-seller-report', 20, 60 * 60 * 1000), wrap(async (req, res) => {
    const r = await shop.reportSeller(req.user.id, req.params.username, req.body || {});
    console.log(JSON.stringify({ event: 'shop-seller-report', seller: r.sellerId, reporter: req.user.id, reason: req.body?.reason, autoSuspended: r.autoSuspended }));
    res.json({ ok: true, reported: true });
  }));

  // ---------- Admin (/admin page, Shop section) ----------
  app.get('/api/admin/shop', needDb, requireAdmin, wrap(async (req, res) => { noStore(res); res.json(await shop.adminOverview()); }));
  for (const [act2, yes] of [['approve', true], ['reject', false]]) {
    app.post(`/api/admin/shop/categories/:id(\\d+)/${act2}`, needDb, requireAdmin, wrap(async (req, res) => res.json(await shop.decideCategory(id(req), yes))));
  }
  for (const [act2, yes] of [['hide', true], ['restore', false]]) {
    app.post(`/api/admin/shop/listings/:id(\\d+)/${act2}`, needDb, requireAdmin, wrap(async (req, res) => res.json(await shop.adminSetListingHidden(id(req), yes))));
  }
  const sellerTarget = async (req) => {
    const s = await shop.sellerByName(req.params.username);
    if (!s) throw Object.assign(new Error('No player with that username.'), { status: 404 });
    return s;
  };
  app.post('/api/admin/shop/sellers/:username/:action(trust|untrust|suspend|unsuspend|warn|dismiss)', needDb, requireAdmin, wrap(async (req, res) => {
    const s = await sellerTarget(req);
    const a = req.params.action;
    if (a === 'trust' || a === 'untrust') await shop.setTrusted(s.id, a === 'trust');
    if (a === 'suspend') await shop.setSuspended(s.id, true, req.body?.reason);
    if (a === 'unsuspend') await shop.setSuspended(s.id, false);
    if (a === 'warn') { await shop.warnSeller(s.id); notifyUser(s.id, { type: 'shop-warning', text: 'The Pass or Cash team sent you a warning about your shop. Please review the marketplace rules.' }); }
    if (['dismiss', 'warn', 'untrust', 'suspend'].includes(a)) await shop.resolveReports(s.id, a, req.body?.reportId ? parseInt(req.body.reportId, 10) : null);
    let retried = 0;
    if (a === 'unsuspend') retried = await shop.retryPendingPayouts().catch(() => 0); // held payouts can go out now
    res.json({ ok: true, action: a, username: s.username, retriedPayouts: retried });
  }));
}

module.exports = { mount };
