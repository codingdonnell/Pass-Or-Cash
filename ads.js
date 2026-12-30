const tiers = require('./tiers');
// Paid advertising on Pass or Cash.
//   1. Seller boosts: a normal platform Stripe Checkout charge (not Connect). Fulfilled by the existing platform webhook
//      (/api/stripe/webhook, checkout.session.completed with metadata.kind 'boost'), idempotent by Checkout Session id.
//      Listing boosts put an item in the "Sponsored" row at the top of /shop (max SHOP_TOP_SLOTS, rotated fairly) and a
//      sponsored spot at the top of /shop/board. A shop spotlight puts the seller in the "Featured shops" strip on /shop.
//      Hidden (time keeps running, no automatic refund) while the listing is removed / sold out / hidden, or the seller is
//      suspended or banned. Adult-category boosts only show to viewers who opted into Adult items.
//   2. Sponsor banners: direct-sold ads the owner uploads at /admin (payment handled offline). Shown labeled "Sponsored",
//      linked through /api/sponsors/:id/click (rel="sponsored noopener nofollow", new tab). Impressions and clicks are
//      counted once per viewer per New York day.
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const shop = require('./shop');
const media = require('./media');
const { nyToday, nyLocal } = require('./challenges');

const pool = () => db.pool;
const now = () => new Date(shop.clock.now());
const DAY_MS = 24 * 3600 * 1000;

// ---------- Prices and slots (change here) ----------
const BOOST_PRODUCTS = {
  listing3: { kind: 'listing', days: 3, cents: 500, name: 'Listing boost · 3 days' },
  listing7: { kind: 'listing', days: 7, cents: 1000, name: 'Listing boost · 7 days' },
  shop7: { kind: 'shop', days: 7, cents: 1500, name: 'Shop spotlight · 7 days' }
};
const SHOP_TOP_SLOTS = 4; // sponsored items at the top of /shop
const BOARD_SLOTS = 1; // sponsored items at the top of /shop/board
const FEATURED_SHOPS_MAX = 6; // shops in the "Featured shops" strip
const ROTATE_MS = 60 * 1000; // the sponsored set moves one place every minute, so every active boost gets the same share
const MAX_BOOST_DAYS = 31;

const SPONSOR_PLACEMENTS = { shop_top: 'Shop (top of /shop)', home: 'Home page', live: 'Live page' };
const BANNER_MAX_BYTES = 2 * 1024 * 1024;
const BANNER_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const ALT_MIN = 3, ALT_MAX = 120, URL_MAX = 500, BANNER_MAX_DAYS = 366;

const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
const inList = (arr, start = 1) => arr.map((_, i) => '$' + (start + i)).join(',');

// Fair rotation: a window of `slots` items that moves one place per ROTATE_MS. Over n periods each item is shown in exactly
// `slots` of them, whatever order the boosts were bought in.
function rotate(items, slots, at = shop.clock.now()) {
  if (items.length <= slots) return items.slice();
  const offset = Math.floor(at / ROTATE_MS) % items.length;
  return Array.from({ length: slots }, (_, i) => items[(offset + i) % items.length]);
}

// ---------- Boost eligibility ----------
async function visibleListingCount(sellerId, { adult = true } = {}) {
  const r = await pool().query(`SELECT count(*)::int AS n FROM shop_listings l JOIN users u ON u.id = l.seller_id
    WHERE l.seller_id = $1 AND ${shop.VISIBLE_SQL} AND l.quantity > 0${adult ? '' : ` AND l.category <> '${shop.ADULT}'`}`, [sellerId]);
  return r.rows[0].n;
}
async function checkEligible(user, productId, listingId) {
  const p = BOOST_PRODUCTS[productId];
  if (!p) throw fail('Pick a boost.');
  const s = await shop.sellerRow(user.id);
  if (s.is_banned) throw fail('This account is banned.', 403);
  if (s.shop_suspended) throw fail('Selling suspended — under review. Boosts are paused.', 403);
  if (p.kind === 'listing') {
    const l = await shop.getListingRow(parseInt(listingId, 10) || 0);
    if (!l || l.seller_id !== user.id || l.status === 'removed') throw fail('Listing not found.', 404);
    if (!shop.isVisibleRow(l)) throw fail('This listing is hidden right now, so it can’t be boosted.', 409);
    if (l.quantity <= 0) throw fail('This listing is sold out. Restock it before boosting.', 409);
    return { p, listing: l };
  }
  if (!(await visibleListingCount(user.id))) throw fail('List at least one item (in stock) before spotlighting your shop.', 409);
  return { p, listing: null };
}

async function createCheckout(user, { product, listingId }, { client, PUBLIC_URL }) {
  const { p, listing } = await checkEligible(user, product, listingId);
  const md = { kind: 'boost', userId: String(user.id), product, ...(listing ? { listingId: String(listing.id) } : {}), days: String(p.days), cents: String(p.cents) };
  const back = listing ? `${PUBLIC_URL}/shop/item/${listing.id}` : `${PUBLIC_URL}/shop/sell`;
  const session = await client.checkout.sessions.create({
    mode: 'payment',
    line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: p.cents,
      product_data: { name: `Pass or Cash ${p.name}`, description: listing ? `Sponsored placement for “${listing.title.slice(0, 80)}”` : `Sponsored placement for $${user.username}'s shop` } } }],
    payment_intent_data: { description: `Pass or Cash ${p.name}`, metadata: md },
    client_reference_id: String(user.id),
    metadata: md,
    success_url: `${back}?boost=paid`,
    cancel_url: `${back}?boost=canceled`
  });
  return session;
}

// ---------- Fulfilment (checkout.session.completed, metadata.kind 'boost') ----------
async function recordBoostFromSession(session) {
  const md = session.metadata || {};
  if (session.payment_status !== 'paid') return { created: false, reason: 'not paid' };
  const p = BOOST_PRODUCTS[md.product];
  const userId = parseInt(md.userId || session.client_reference_id, 10);
  // Days come from the session (what the seller agreed to and paid for), falling back to today's product.
  const days = parseInt(md.days, 10) || (p && p.days);
  const kind = p ? p.kind : (md.listingId ? 'listing' : 'shop');
  const listingId = kind === 'listing' ? parseInt(md.listingId, 10) || 0 : null;
  if (!userId || !days || days < 1 || days > MAX_BOOST_DAYS || (kind === 'listing' && !listingId)) return { created: false, reason: 'bad metadata' };
  const idOf = (v) => (v && typeof v === 'object' ? v.id : v) || null;
  const dup = await pool().query('SELECT id FROM ad_boosts WHERE stripe_session_id = $1', [session.id]);
  if (dup.rows.length) return { created: false, reason: 'duplicate', boostId: dup.rows[0].id };
  const t = now();
  // A second boost on the same listing (or shop) queues after the current one instead of overlapping it.
  const prev = await pool().query(
    `SELECT ends_at FROM ad_boosts WHERE kind = $1 AND refunded_at IS NULL AND ends_at > $2 AND ${kind === 'listing' ? 'listing_id = $3' : 'user_id = $3'}`,
    [kind, t, kind === 'listing' ? listingId : userId]);
  let start = t;
  for (const r of prev.rows) if (new Date(r.ends_at) > start) start = new Date(r.ends_at);
  const end = new Date(start.getTime() + days * DAY_MS);
  try {
    const ins = await pool().query(
      `INSERT INTO ad_boosts (stripe_session_id, payment_intent, user_id, product, kind, listing_id, days, amount_cents, starts_at, ends_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [session.id, idOf(session.payment_intent), userId, String(md.product || kind), kind, listingId, days, session.amount_total || (p ? p.cents : 0), start, end, t]);
    return { created: true, boostId: ins.rows[0].id, userId, kind, listingId, startsAt: start, endsAt: end };
  } catch (e) {
    if (e.code === '23505' || /duplicate|unique/i.test(e.message)) return { created: false, reason: 'duplicate' };
    throw e;
  }
}
// charge.refunded (only if that event is enabled on the platform webhook): a fully refunded boost stops showing.
async function markBoostRefunded(paymentIntent) {
  if (!paymentIntent) return 0;
  const r = await pool().query('UPDATE ad_boosts SET refunded_at = $2 WHERE payment_intent = $1 AND refunded_at IS NULL', [paymentIntent, now()]);
  return r.rowCount;
}
// Webhook hook: returns a result string, or null when the event isn't about a boost.
async function handleEvent(event, { notifyUser } = {}) {
  const obj = event.data.object;
  if (event.type === 'checkout.session.completed') {
    if (obj.metadata?.kind !== 'boost') return null;
    const r = await recordBoostFromSession(obj);
    if (r.created) notifyUser?.(r.userId, { type: 'boost-started', kind: r.kind, listingId: r.listingId, endsAt: r.endsAt });
    return r.created ? `boost ${r.boostId} (${r.kind})` : `boost: ${r.reason}`;
  }
  if (event.type === 'charge.refunded') {
    if (!obj.refunded) return null;
    const pi = obj.payment_intent && typeof obj.payment_intent === 'object' ? obj.payment_intent.id : obj.payment_intent;
    const n = await markBoostRefunded(pi);
    return n ? `boost refunded (${n})` : null;
  }
  return null;
}

// ---------- What viewers see ----------
async function activeListingBoosts({ adult = false, category = null } = {}) {
  const args = [now()];
  let extra = '';
  if (category) { args.push(category); extra += ` AND l.category = $${args.length}`; }
  if (!adult) extra += ` AND l.category <> '${shop.ADULT}'`;
  const r = await pool().query(
    `SELECT b.id AS boost_id, b.ends_at AS boost_ends_at, ${shop.LISTING_COLS} FROM ad_boosts b
     JOIN shop_listings l ON l.id = b.listing_id JOIN users u ON u.id = l.seller_id
     WHERE b.kind = 'listing' AND b.refunded_at IS NULL AND b.starts_at <= $1 AND b.ends_at > $1 AND ${shop.VISIBLE_SQL} AND l.quantity > 0${extra}
     ORDER BY b.id`, args);
  const seen = new Set();
  return r.rows.filter((x) => (seen.has(x.id) ? false : seen.add(x.id)));
}
async function shapeSponsored(rows) {
  const m = await shop.mediaFor(rows.map((x) => x.id));
  return rows.map((l) => shop.shapeListing(l, m[l.id], { fields: { sponsored: true } }));
}
async function featuredShops({ adult = false } = {}) {
  const r = await pool().query(
    `SELECT b.id AS boost_id, u.id, u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo, u.headline, u.shop_trusted
     FROM ad_boosts b JOIN users u ON u.id = b.user_id
     WHERE b.kind = 'shop' AND b.refunded_at IS NULL AND b.starts_at <= $1 AND b.ends_at > $1 AND NOT u.is_banned AND NOT u.shop_suspended ORDER BY b.id`, [now()]);
  const seen = new Set();
  const rows = r.rows.filter((x) => (seen.has(x.id) ? false : seen.add(x.id)));
  if (!rows.length) return [];
  const ids = rows.map((x) => x.id);
  const c = await pool().query(`SELECT l.seller_id, count(*)::int AS n FROM shop_listings l JOIN users u ON u.id = l.seller_id
    WHERE l.seller_id IN (${inList(ids)}) AND ${shop.VISIBLE_SQL} AND l.quantity > 0${adult ? '' : ` AND l.category <> '${shop.ADULT}'`} GROUP BY l.seller_id`, ids);
  const counts = new Map(c.rows.map((x) => [x.seller_id, x.n]));
  const live = rows.filter((x) => counts.get(x.id) > 0);
  return rotate(live, FEATURED_SHOPS_MAX).map((x) => ({ ...shop.avatarOf(x), headline: x.headline || '', trusted: !!x.shop_trusted, items: counts.get(x.id), sponsored: true }));
}
async function sponsoredForShop({ adult = false, category = null } = {}) {
  const cats = await shop.allCategories();
  const cat = category ? cats.find((x) => x.toLowerCase() === String(category).toLowerCase()) || null : null;
  const showAdult = adult || cat === shop.ADULT;
  const listings = await shapeSponsored(rotate(await activeListingBoosts({ adult: showAdult, category: cat }), SHOP_TOP_SLOTS));
  return { listings, shops: cat ? [] : await featuredShops({ adult }) };
}
async function boardSponsored({ adult = false } = {}) {
  return shapeSponsored(rotate(await activeListingBoosts({ adult }), BOARD_SLOTS));
}

// ---------- Seller's own boosts ----------
function stopReason(b, seller) {
  if (seller.is_banned) return 'Account banned';
  if (seller.shop_suspended) return 'Selling suspended';
  if (b.kind === 'listing') {
    if (b.l_status == null || b.l_status === 'removed') return 'Listing removed';
    if (b.l_status !== 'active') return 'Listing not active';
    if (b.report_hidden || b.admin_hidden) return 'Hidden for review';
    if (b.quantity <= 0) return 'Sold out';
  }
  return null;
}
async function myBoosts(userId) {
  const seller = await shop.sellerRow(userId);
  const t = now();
  const r = await pool().query(`SELECT b.*, l.status AS l_status, l.quantity, l.report_hidden, l.admin_hidden FROM ad_boosts b
    LEFT JOIN shop_listings l ON l.id = b.listing_id WHERE b.user_id = $1 AND b.refunded_at IS NULL AND b.ends_at > $2 ORDER BY b.starts_at`, [userId, t]);
  const listings = {};
  let shopSpot = null;
  for (const b of r.rows) {
    const cur = b.kind === 'listing' ? listings[b.listing_id] : shopSpot;
    const startsAt = cur ? cur.startsAt : b.starts_at;
    const entry = { startsAt, endsAt: b.ends_at, scheduled: new Date(startsAt) > t };
    let reason = stopReason(b, seller);
    if (!reason && entry.scheduled) reason = 'Starts ' + new Date(startsAt).toISOString();
    if (!reason && b.kind === 'shop' && !(await visibleListingCount(userId))) reason = 'No items in stock';
    entry.showing = !reason; entry.reason = reason;
    if (b.kind === 'listing') listings[b.listing_id] = entry; else shopSpot = entry;
  }
  const canSpotlight = !seller.shop_suspended && !seller.is_banned && (await visibleListingCount(userId)) > 0;
  return { listingBoosts: listings, shopSpotlight: shopSpot, canSpotlight, suspended: !!seller.shop_suspended };
}
const productList = () => Object.entries(BOOST_PRODUCTS).map(([id, p]) => ({ id, ...p }));

// ---------- Admin: boosts + revenue ----------
async function adminBoosts() {
  const r = await pool().query(`SELECT b.*, u.username, u.shop_suspended, u.is_banned, l.title FROM ad_boosts b JOIN users u ON u.id = b.user_id
    LEFT JOIN shop_listings l ON l.id = b.listing_id ORDER BY b.id DESC`);
  const t = now();
  const since30 = new Date(t.getTime() - 30 * DAY_MS);
  const totals = { count: 0, grossCents: 0, refundedCents: 0, netCents: 0, last30NetCents: 0, active: 0, byProduct: {} };
  for (const b of r.rows) {
    totals.count += 1; totals.grossCents += b.amount_cents;
    if (b.refunded_at) { totals.refundedCents += b.amount_cents; continue; }
    totals.netCents += b.amount_cents;
    if (new Date(b.created_at) >= since30) totals.last30NetCents += b.amount_cents;
    if (new Date(b.starts_at) <= t && new Date(b.ends_at) > t) totals.active += 1;
    const g = totals.byProduct[b.product] || (totals.byProduct[b.product] = { count: 0, cents: 0, name: BOOST_PRODUCTS[b.product]?.name || b.product });
    g.count += 1; g.cents += b.amount_cents;
  }
  const status = (b) => (b.refunded_at ? 'refunded' : new Date(b.ends_at) <= t ? 'ended' : new Date(b.starts_at) > t ? 'scheduled'
    : b.is_banned ? 'hidden (banned)' : b.shop_suspended ? 'hidden (suspended)' : 'active');
  return {
    totals,
    boosts: r.rows.slice(0, 200).map((b) => ({ id: b.id, username: b.username, product: b.product, name: BOOST_PRODUCTS[b.product]?.name || b.product, kind: b.kind,
      listingId: b.listing_id, title: b.title || null, amountCents: b.amount_cents, startsAt: b.starts_at, endsAt: b.ends_at, createdAt: b.created_at,
      paymentIntent: b.payment_intent, status: status(b) }))
  };
}

// ---------- Sponsor banners ----------
function validUrl(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s || s.length > URL_MAX || /\s/.test(s)) throw fail('Enter a destination link that starts with https:// (up to 500 characters).');
  let u;
  try { u = new URL(s); } catch { throw fail('That destination link is not a valid URL.'); }
  if (u.protocol !== 'https:') throw fail('The destination link must start with https://');
  if (u.username || u.password) throw fail('The destination link can’t contain a username or password.');
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || h.endsWith('.') || h === 'localhost' || h.endsWith('.localhost') || /^[\d.]+$/.test(h) || h.startsWith('[')) throw fail('Use a public website address for the destination link.');
  return u.href;
}
function parseDay(s, label) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
  if (!m) throw fail(`Pick a ${label} date.`);
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || y < 2024 || y > 2100) throw fail(`The ${label} date is not a real date.`);
  return { ymd: m[0], y, mo, d, utc: t };
}
function validateBanner(input) {
  const alt = String(input.alt == null ? '' : input.alt).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  if (alt.length < ALT_MIN || alt.length > ALT_MAX) throw fail(`Alt text must be ${ALT_MIN}–${ALT_MAX} characters (describe the banner for screen readers).`);
  const url = validUrl(input.url);
  const placement = String(input.placement || '');
  if (!SPONSOR_PLACEMENTS[placement]) throw fail('Pick a placement: shop top, home or live page.');
  const a = parseDay(input.startDate, 'start'), b = parseDay(input.endDate, 'end');
  if (b.utc < a.utc) throw fail('The end date must be on or after the start date.');
  if ((b.utc - a.utc) / DAY_MS + 1 > BANNER_MAX_DAYS) throw fail(`A banner can run for at most ${BANNER_MAX_DAYS} days.`);
  const next = new Date(b.utc.getTime() + DAY_MS);
  return { alt, url, placement, startDay: a.ymd, endDay: b.ymd, startsAt: nyLocal(a.y, a.mo, a.d, 0, 0),
    endsAt: nyLocal(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0), enabled: input.enabled !== false };
}
async function bannerRow(id) {
  return (await pool().query('SELECT id, image_mime, image_ver, alt, url, placement, start_day, end_day, starts_at, ends_at, enabled, impressions, clicks, created_at FROM sponsor_banners WHERE id = $1', [id])).rows[0] || null;
}
async function createBanner(input) {
  const v = validateBanner(input || {});
  const r = await pool().query(`INSERT INTO sponsor_banners (alt, url, placement, start_day, end_day, starts_at, ends_at, enabled, created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [v.alt, v.url, v.placement, v.startDay, v.endDay, v.startsAt, v.endsAt, v.enabled, now()]);
  return { id: r.rows[0].id };
}
async function updateBanner(id, input) {
  const cur = await bannerRow(id);
  if (!cur) throw fail('Banner not found.', 404);
  const merged = { alt: cur.alt, url: cur.url, placement: cur.placement, startDate: cur.start_day, endDate: cur.end_day, enabled: cur.enabled, ...(input || {}) };
  merged.enabled = merged.enabled === true || merged.enabled === 'true';
  const v = validateBanner(merged);
  await pool().query(`UPDATE sponsor_banners SET alt = $2, url = $3, placement = $4, start_day = $5, end_day = $6, starts_at = $7, ends_at = $8, enabled = $9 WHERE id = $1`,
    [id, v.alt, v.url, v.placement, v.startDay, v.endDay, v.startsAt, v.endsAt, v.enabled]);
  return { ok: true };
}
async function setBannerImage(id, buf) {
  if (!(await bannerRow(id))) throw fail('Banner not found.', 404);
  if (!buf || !buf.length) throw fail('Choose a JPG, PNG or WebP image.');
  if (buf.length > BANNER_MAX_BYTES) throw fail('Banner images must be 2 MB or smaller.', 413);
  const t = media.sniff(buf);
  if (!t || !BANNER_MIMES.includes(t.mime)) throw fail('Use a JPG, PNG or WebP image.');
  const data = media.stripMetadata(buf, t.mime);
  await pool().query('UPDATE sponsor_banners SET image = $2, image_mime = $3, image_ver = image_ver + 1 WHERE id = $1', [id, data, t.mime]);
  return { ok: true };
}
async function deleteBanner(id) {
  const r = await pool().query('DELETE FROM sponsor_banners WHERE id = $1', [id]);
  if (!r.rowCount) throw fail('Banner not found.', 404);
  await pool().query('DELETE FROM sponsor_events WHERE banner_id = $1', [id]);
  return { ok: true };
}
async function getBannerImage(id) {
  const r = (await pool().query('SELECT image, image_mime FROM sponsor_banners WHERE id = $1 AND image_ver > 0', [id])).rows[0];
  return r && r.image ? { data: r.image, mime: r.image_mime } : null;
}
function bannerStatus(b, t = now()) {
  if (!b.image_ver) return 'needs image';
  if (!b.enabled) return 'off';
  if (new Date(b.starts_at) > t) return 'scheduled';
  if (new Date(b.ends_at) <= t) return 'ended';
  return 'live';
}
async function listBanners() {
  const r = await pool().query('SELECT id, image_mime, image_ver, alt, url, placement, start_day, end_day, starts_at, ends_at, enabled, impressions, clicks, created_at FROM sponsor_banners ORDER BY id DESC');
  return r.rows.map((b) => ({ id: b.id, alt: b.alt, url: b.url, placement: b.placement, placementName: SPONSOR_PLACEMENTS[b.placement] || b.placement,
    startDate: b.start_day, endDate: b.end_day, enabled: b.enabled, impressions: b.impressions, clicks: b.clicks,
    imageUrl: b.image_ver ? `/api/sponsors/${b.id}/image?v=${b.image_ver}` : null, status: bannerStatus(b) }));
}
async function activeBanner(placement) {
  if (!SPONSOR_PLACEMENTS[placement]) return null;
  const r = await pool().query(`SELECT id, alt, image_ver FROM sponsor_banners WHERE placement = $1 AND enabled AND image_ver > 0 AND starts_at <= $2 AND ends_at > $2 ORDER BY id`,
    [placement, now()]);
  const b = rotate(r.rows, 1)[0];
  return b ? { id: b.id, alt: b.alt, imageUrl: `/api/sponsors/${b.id}/image?v=${b.image_ver}`, clickUrl: `/api/sponsors/${b.id}/click` } : null;
}
// One impression / click per viewer per New York day. Logged-in viewers count by account, others by a keyed hash of IP + browser.
const SECRET = process.env.SPONSOR_SECRET
  || (process.env.STRIPE_WEBHOOK_SECRET ? crypto.createHash('sha256').update('sponsor|' + process.env.STRIPE_WEBHOOK_SECRET).digest('hex') : crypto.randomBytes(32).toString('hex'));
function viewerKey(user, ip, ua) {
  if (user) return 'u:' + user.id;
  return 'a:' + crypto.createHmac('sha256', SECRET).update(String(ip || '') + '|' + String(ua || '').slice(0, 300)).digest('hex').slice(0, 32);
}
async function recordEvent(bannerId, kind, key) {
  if (kind !== 'imp' && kind !== 'click') return false;
  const r = await pool().query('INSERT INTO sponsor_events (banner_id, kind, viewer_key, ny_day) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [bannerId, kind, key, nyToday(now())]);
  if (!r.rowCount) return false;
  await pool().query(`UPDATE sponsor_banners SET ${kind === 'imp' ? 'impressions = impressions + 1' : 'clicks = clicks + 1'} WHERE id = $1`, [bannerId]);
  return true;
}

// ---------- Routes ----------
function mount(app, { db: database, requireUser, requireAdmin, viewer, limited, stripePay, clientIp }) {
  const needDb = (req, res, next) => (database.enabled ? next() : res.status(503).json({ error: 'Not set up yet.' }));
  const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
      if (!e.status) console.error('ads error:', req.method, req.path, e.type || '', e.message);
      res.status(e.status || 502).json({ error: e.status ? e.message : 'Something went wrong. Please try again.', ...(e.status && e.extra ? e.extra : {}) });
    }
  };
  const noStore = (res) => res.setHeader('Cache-Control', 'private, no-store');
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const enabled = () => !!(stripePay.enabled && database.enabled);

  // Seller: boost products + their active boosts.
  app.get('/api/ads/my', needDb, requireUser, wrap(async (req, res) => {
    noStore(res);
    res.json({ enabled: enabled(), products: productList(), ...(await myBoosts(req.user.id)) });
  }));
  app.post('/api/ads/boost/checkout', needDb, requireUser, wrap(async (req, res) => {
    if (!enabled()) throw fail('Boosts coming soon.', 503);
    if (tiers.locked(req.user, 'boosts')) throw Object.assign(fail(tiers.upgradeError('boosts').error, 403), { extra: { upgradeRequired: true, feature: 'boosts' } });
    if (limited('ad-checkout:' + req.user.id, 20, 60 * 60 * 1000)) throw fail('Slow down a little. Try again soon.', 429);
    const session = await createCheckout(req.user, { product: String(req.body?.product || ''), listingId: req.body?.listingId }, stripePay.config());
    res.json({ url: session.url });
  }));
  // Viewers: sponsored items + featured shops for /shop.
  app.get('/api/shop/sponsored', needDb, wrap(async (req, res) => {
    noStore(res);
    res.json(await sponsoredForShop({ adult: req.query.adult === '1', category: req.query.category || null }));
  }));

  // Sponsor banners.
  app.get('/api/sponsors', needDb, wrap(async (req, res) => {
    noStore(res);
    const b = await activeBanner(String(req.query.placement || ''));
    if (b) await recordEvent(b.id, 'imp', viewerKey(await viewer(req), clientIp(req), req.headers['user-agent'])).catch((e) => console.error('sponsor impression failed:', e.message));
    res.json({ banner: b });
  }));
  app.get('/api/sponsors/:id(\\d+)/image', needDb, async (req, res) => {
    const img = await getBannerImage(id(req)).catch(() => null);
    if (!img) return res.status(404).end();
    media.sendBytes(req, res, img.data, img.mime, 'public, max-age=86400');
  });
  app.get('/api/sponsors/:id(\\d+)/click', needDb, async (req, res) => {
    const b = await bannerRow(id(req)).catch(() => null);
    if (!b) return res.redirect(302, '/');
    await recordEvent(b.id, 'click', viewerKey(await viewer(req), clientIp(req), req.headers['user-agent'])).catch((e) => console.error('sponsor click failed:', e.message));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'origin');
    res.redirect(302, b.url);
  });

  // Admin (/admin "Sponsors" + "Boosts").
  app.get('/api/admin/ads', needDb, requireAdmin, wrap(async (req, res) => {
    noStore(res);
    res.json({ ...(await adminBoosts()), banners: await listBanners(), placements: SPONSOR_PLACEMENTS, products: productList(), maxImageBytes: BANNER_MAX_BYTES, boostsEnabled: enabled() });
  }));
  app.post('/api/admin/sponsors', needDb, requireAdmin, wrap(async (req, res) => res.json(await createBanner(req.body || {}))));
  app.put('/api/admin/sponsors/:id(\\d+)', needDb, requireAdmin, wrap(async (req, res) => res.json(await updateBanner(id(req), req.body || {}))));
  app.delete('/api/admin/sponsors/:id(\\d+)', needDb, requireAdmin, wrap(async (req, res) => res.json(await deleteBanner(id(req)))));
  const rawImage = express.raw({ type: ['image/*', 'application/octet-stream'], limit: '3mb' });
  app.post('/api/admin/sponsors/:id(\\d+)/image', needDb, requireAdmin, (req, res, next) => rawImage(req, res, (err) => (err
    ? res.status(413).json({ error: 'Banner images must be 2 MB or smaller.' }) : next())), wrap(async (req, res) => {
    res.json(await setBannerImage(id(req), Buffer.isBuffer(req.body) ? req.body : null));
  }));
}

module.exports = {
  BOOST_PRODUCTS, SHOP_TOP_SLOTS, BOARD_SLOTS, FEATURED_SHOPS_MAX, ROTATE_MS, SPONSOR_PLACEMENTS, BANNER_MAX_BYTES,
  rotate, checkEligible, createCheckout, recordBoostFromSession, markBoostRefunded, handleEvent, activeListingBoosts, featuredShops,
  sponsoredForShop, boardSponsored, myBoosts, adminBoosts, productList,
  validUrl, validateBanner, createBanner, updateBanner, setBannerImage, deleteBanner, listBanners, activeBanner, viewerKey, recordEvent, getBannerImage, mount
};
