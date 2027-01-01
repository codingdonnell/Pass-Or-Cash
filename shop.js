// Shop: a marketplace for physical items that sellers ship themselves. Real money through Stripe Connect
// ("separate charges and transfers": the platform charges the buyer, holds the money, and transfers the seller's share
// once the seller adds a tracking number, the buyer confirms receipt, or a trusted hand-off is agreed by both sides).
// This file is the database side; Stripe calls live in stripe/shop.js and reach this file through `payments`.
const db = require('./db');
const media = require('./media');
const theme = require('./shop-theme');
const { nyToday, nyLocal } = require('./challenges');

const pool = () => db.pool;
const clock = { now: () => Date.now() };
const now = () => new Date(clock.now());

// ---------- Rules (owner decisions 2026-12-30) ----------
const CATEGORIES = ['Electronics', 'Fashion', 'Shoes', 'Accessories', 'Home', 'Beauty', 'Collectibles', 'Art', 'Gaming', 'Sports',
  'Toys', 'Books', 'Music', 'Auto', 'Tools', 'Handmade', 'Other'];
// The Adult category was removed 2026-12-31 (adult products moved to a separate company). ADULT is kept only so old
// rows can be recognised: they are hidden at boot (hideAdultListings) and excluded by VISIBLE_SQL.
const ADULT = 'Adult';
// Category names that can never be used or proposed (adult products are prohibited on Pass or Cash).
const BANNED_CATEGORY = /\b(adult|adults|xxx|sex|sexual|erotic|fetish|kink|18\+)\b/i;
const CONDITIONS = ['New', 'Like new', 'Good', 'Fair', 'For parts'];
const FEE_BPS = 500; // 5% of the item price (owner decision 2026-12-31; was 10%)
const PRICE_MIN = 100, PRICE_MAX = 500000; // $1 – $5,000
const SHIP_MAX = 50000; // $500 flat shipping per order, at most
const QTY_MAX = 999, BUY_QTY_MAX = 10;
const TITLE_MIN = 3, TITLE_MAX = 80, DESC_MIN = 10, DESC_MAX = 4000;
const MAX_TAGS = 5, TAG_MAX = 20;
const MAX_PHOTOS = 8, MAX_VIDEOS = 1;
const LISTINGS_PER_DAY = 20;
const DRAFT_MEDIA_MAX = 30; // unattached uploads a seller may have waiting
const REPORTS_TO_HIDE = 3;
const CANCEL_AFTER_DAYS = 7;
const BOARD_DAYS = 30, BOARD_SIZE = 20, TOP_BADGE_N = 10;
const AWARD_TOKENS = 50;
const FAST_SHIP_DAYS = 2, FAST_SHIP_MIN_ORDERS = 3;
const AUTO_SUSPEND_BUYERS = 3, AUTO_SUSPEND_DAYS = 30;
const SELLER_REPORT_DETAILS_MAX = 500;
const MESSAGE_MAX = 1000;
// Countries a listing can ship to when the seller allows international shipping.
const INTL_COUNTRIES = ['US', 'CA', 'GB', 'AU', 'NZ', 'IE', 'DE', 'FR', 'NL', 'BE', 'ES', 'IT', 'PT', 'AT', 'CH', 'SE', 'NO', 'DK', 'FI', 'JP', 'MX', 'PR'];
const SELLER_REPORT_REASONS = {
  scam: 'Scam / never shipped', counterfeit: 'Fake or counterfeit item', not_as_described: 'Item not as described',
  prohibited: 'Prohibited item', harassment: 'Harassment', other: 'Other'
};
const CARRIERS = ['USPS', 'UPS', 'FedEx', 'DHL', 'Other'];
// Shown on the sell form and in the terms (card-network / payment-processor restricted lists, plus our own rules).
const PROHIBITED = [
  'Pornography or any adult media or content: videos, photos, DVDs, magazines, digital downloads or links',
  'Adult services of any kind (escorting, cam shows, companionship, "meetups")',
  'Adult products of any kind (sex toys, adult novelties, sexual-wellness devices, fetish items, lingerie sold as adult items) and any sexually suggestive listing photos',
  'Drugs, drug paraphernalia, prescription medicine, steroids',
  'Weapons, firearms, ammunition, parts and accessories, explosives, fireworks',
  'Counterfeit, replica or unauthorized goods',
  'Tobacco, cigarettes, e-cigarettes and vapes',
  'CBD, cannabis, hemp-derived THC, kratom, psychedelics',
  'Gift cards, prepaid cards, stored value, vouchers, tickets',
  'Cryptocurrency, NFTs, investment or money-making schemes',
  'Live animals or animal parts from protected species',
  'Stolen goods, recalled items, hazardous materials, human remains or body parts',
  'Digital goods, accounts, services or anything that is not a physical item you ship'
];
// A light keyword screen (humans still review reports). Matches whole words only.
const BLOCKED_TERMS = /\b(porn|porno|sex\s*toys?|dildos?|vibrators?|fetish|bdsm|bondage|adult\s*(toys?|novelt(y|ies)|products?)|xxx\s*(video|dvd|movie)s?|sex\s*tape|onlyfans|escort(ing|s)?|vape|vapes|e-?cig(arette)?s?|cbd|thc|delta[- ]?8|kratom|cannabis|marijuana|weed\s*(pen|cart)|gift\s*cards?|prepaid\s*cards?|bitcoin|crypto(currency)?|nft|firearms?|handguns?|rifles?|ammo|ammunition|replica|counterfeit)\b/i;

// ---------- Small helpers ----------
const fail = (msg, status = 400) => { const e = new Error(msg); e.status = status; return e; };
async function tx(fn) {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const r = await fn(client);
    await client.query('COMMIT');
    return r;
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}
const feeBpsFor = () => FEE_BPS; // one fee for every category (the 15% Adult fee went with the Adult category)
// Every amount in cents. Fee is on the item price only (not shipping). Seller gets item total + shipping − fee.
function computeAmounts(unitCents, quantity, shippingCents, category) {
  const subtotal = unitCents * quantity;
  const bps = feeBpsFor(category);
  const fee = Math.round((subtotal * bps) / 10000);
  return { unitCents, quantity, subtotalCents: subtotal, shippingCents, totalCents: subtotal + shippingCents, feeBps: bps, feeCents: fee, payoutCents: subtotal + shippingCents - fee };
}
const cleanLine = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanBlock = (s, max) => String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
  .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
// IN-list placeholders ($n, $n+1, ...): works in Postgres and in the pg-mem test harness (which can't do = ANY($1::int[])).
const inList = (arr, start = 1) => arr.map((_, i) => '$' + (start + i)).join(',');
const slugify = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
function cents(v, label) {
  if (v === '' || v == null) throw fail(`Enter the ${label}.`);
  const n = typeof v === 'number' ? v : NaN;
  if (!Number.isInteger(n)) throw fail(`The ${label} must be a whole number of cents.`);
  return n;
}
const ymdAdd = (ymd, days) => { const [y, m, d] = ymd.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + days)); return t.toISOString().slice(0, 10); };
const nyMidnight = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return nyLocal(y, m, d, 0, 0); };
const avatarOf = (r) => ({ username: r.username, avatar: r.avatar, avatarUrl: db.avatarUrl ? db.avatarUrl(r.username, r.has_photo, r.avatar_ver) : null });

async function approvedCategories() {
  const r = await pool().query("SELECT name FROM shop_categories WHERE status = 'approved' ORDER BY name");
  return r.rows.map((x) => x.name);
}
async function allCategories() {
  const extra = (await approvedCategories()).filter((n) => !CATEGORIES.some((c) => c.toLowerCase() === n.toLowerCase()));
  // Keep "Other" at the end of the list. Adult-sounding categories are never offered, even if approved earlier.
  return [...CATEGORIES.filter((c) => c !== 'Other'), ...extra.filter((c) => !BANNED_CATEGORY.test(c)), 'Other'];
}

// ---------- Listing validation ----------
// Returns clean fields or throws a friendly 400. Categories: one of the list, or a proposed new one (stored as pending;
// the listing sits in "Other" until the owner approves it).
async function validateListing(input) {
  const i = input || {};
  const title = cleanLine(i.title, TITLE_MAX + 1);
  if (title.length < TITLE_MIN) throw fail(`Give your item a title (at least ${TITLE_MIN} characters).`);
  if (title.length > TITLE_MAX) throw fail(`Titles can be up to ${TITLE_MAX} characters.`);
  const description = cleanBlock(i.description, DESC_MAX + 1);
  if (description.length < DESC_MIN) throw fail(`Describe your item (at least ${DESC_MIN} characters).`);
  if (description.length > DESC_MAX) throw fail(`Descriptions can be up to ${DESC_MAX} characters.`);
  const priceCents = cents(i.priceCents, 'price');
  if (priceCents < PRICE_MIN || priceCents > PRICE_MAX) throw fail('Price must be between $1 and $5,000.');
  const shippingCents = cents(i.shippingCents, 'shipping price');
  if (shippingCents < 0 || shippingCents > SHIP_MAX) throw fail('Shipping must be between $0 (free) and $500.');
  const quantity = Number(i.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > QTY_MAX) throw fail(`Quantity must be between 1 and ${QTY_MAX}.`);
  const condition = CONDITIONS.find((c) => c.toLowerCase() === String(i.condition || '').toLowerCase());
  if (!condition) throw fail('Pick the item condition.');
  const cats = await allCategories();
  let category = null, proposed = null;
  const newCat = cleanLine(i.newCategory, 31);
  if (newCat) {
    if (newCat.length < 2 || newCat.length > 30 || !/^[\p{L}\p{N} &'-]+$/u.test(newCat)) throw fail('New category names are 2-30 letters, numbers, spaces, & or -.');
    if (BANNED_CATEGORY.test(newCat)) throw fail('Adult products are not allowed on Pass or Cash (see the prohibited list).');
    const existing = cats.find((c) => c.toLowerCase() === newCat.toLowerCase());
    if (existing) category = existing; else { proposed = newCat; category = 'Other'; }
  } else {
    if (BANNED_CATEGORY.test(String(i.category || ''))) throw fail('Adult products are not allowed on Pass or Cash (see the prohibited list).');
    category = cats.find((c) => c.toLowerCase() === String(i.category || '').toLowerCase());
    if (!category) throw fail('Pick a category, or suggest a new one.');
  }
  let tags = Array.isArray(i.tags) ? i.tags : String(i.tags || '').split(',');
  tags = [...new Set(tags.map((t) => cleanLine(t, TAG_MAX + 1).toLowerCase().replace(/^#/, '')).filter(Boolean))];
  if (tags.length > MAX_TAGS) throw fail(`Up to ${MAX_TAGS} labels.`);
  for (const t of tags) if (t.length > TAG_MAX || !/^[\p{L}\p{N} -]+$/u.test(t)) throw fail(`Labels are up to ${TAG_MAX} letters, numbers, spaces or dashes.`);
  if (i.attest !== true) throw fail("Confirm your item isn't on the prohibited list and that you'll ship it yourself.");
  if (BLOCKED_TERMS.test(title) || BLOCKED_TERMS.test(description) || tags.some((t) => BLOCKED_TERMS.test(t))) {
    throw fail("This looks like a prohibited item (see the list on this page). If it isn't, reword the listing or contact us.");
  }
  const shipsIntl = i.shipsIntl === true;
  return { title, description, priceCents, shippingCents, quantity, condition, category, proposed, tags, shipsIntl };
}

// ---------- Seller state ----------
async function sellerRow(userId) {
  const r = await pool().query(
    `SELECT u.id, u.username, u.member_status, u.is_banned, u.shop_trusted, u.shop_suspended, u.shop_suspended_reason, u.shop_warned_at,
            s.stripe_connect_id, s.charges_enabled, s.payouts_enabled, s.transfers_active, s.details_submitted, s.theme
     FROM users u LEFT JOIN shop_sellers s ON s.user_id = u.id WHERE u.id = $1`, [userId]);
  return r.rows[0] || null;
}
const payoutsReady = (s) => !!(s && s.stripe_connect_id && s.transfers_active);
async function ensureSellerRow(client, userId) {
  await client.query('INSERT INTO shop_sellers (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId]);
}
async function setConnectId(userId, acct) {
  await pool().query('INSERT INTO shop_sellers (user_id, stripe_connect_id) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET stripe_connect_id = $2, updated_at = now()', [userId, acct]);
}
// From account.updated (Connect webhook) or a refresh after onboarding.
async function updateConnectAccount(acct) {
  if (!acct || !acct.id) return 0;
  const transfers = acct.capabilities && (acct.capabilities.transfers === 'active');
  const r = await pool().query(
    `UPDATE shop_sellers SET charges_enabled = $2, payouts_enabled = $3, transfers_active = $4, details_submitted = $5, updated_at = now()
     WHERE stripe_connect_id = $1`, [acct.id, !!acct.charges_enabled, !!acct.payouts_enabled, !!transfers, !!acct.details_submitted]);
  return r.rowCount;
}

// ---------- Visibility ----------
const VISIBLE_SQL = `l.status = 'active' AND NOT l.report_hidden AND NOT l.admin_hidden AND NOT u.is_banned AND NOT u.shop_suspended AND l.category <> '${ADULT}'`;
const LISTING_COLS = `l.*, u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo, u.shop_trusted, u.shop_suspended, u.is_banned`;

async function mediaFor(listingIds) {
  if (!listingIds.length) return {};
  const r = await pool().query(`SELECT id, listing_id, kind, mime FROM shop_media WHERE listing_id IN (${inList(listingIds)}) ORDER BY position, id`, listingIds);
  const out = {};
  for (const m of r.rows) (out[m.listing_id] = out[m.listing_id] || []).push({ id: m.id, kind: m.kind, url: `/api/shop/media/${m.id}` });
  return out;
}
function shapeListing(l, mediaList, extra = {}) {
  const m = mediaList || [];
  return {
    id: l.id, title: l.title, description: l.description, priceCents: l.price_cents, shippingCents: l.shipping_cents,
    quantity: l.quantity, soldOut: l.quantity <= 0, condition: l.condition, category: l.category,
    proposedCategory: extra.owner ? l.proposed_category : undefined, tags: safeJson(l.tags, []), shipsIntl: l.ships_intl,
    photos: m.filter((x) => x.kind === 'photo'), video: m.find((x) => x.kind === 'video') || null,
    seller: { ...avatarOf(l), trusted: !!l.shop_trusted },
    status: l.status, hidden: !!(l.report_hidden || l.admin_hidden), createdAt: l.created_at, ...extra.fields
  };
}
function safeJson(s, def) { try { const v = JSON.parse(s); return v == null ? def : v; } catch { return def; } }

// ---------- Media (photos + one promo video per listing) ----------
async function addMedia(ownerId, buf) {
  const up = media.prepareUpload(buf); // sniffs real type, size limits (5 MB photo / 15 MB video), strips photo metadata
  if (up.mime === 'image/gif' && up.kind === 'photo') throw fail('Use a JPEG, PNG or WebP photo.');
  const n = (await pool().query('SELECT count(*)::int AS n FROM shop_media WHERE owner_id = $1 AND listing_id IS NULL', [ownerId])).rows[0].n;
  if (n >= DRAFT_MEDIA_MAX) throw fail('Too many unused uploads. Save or cancel your listing first.', 429);
  const r = await pool().query('INSERT INTO shop_media (owner_id, kind, mime, size, data, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [ownerId, up.kind, up.mime, up.data.length, up.data, now()]);
  return { id: r.rows[0].id, kind: up.kind, url: `/api/shop/media/${r.rows[0].id}` };
}
async function addImportedImage(ownerId, img) {
  const r = await pool().query("INSERT INTO shop_media (owner_id, kind, mime, size, data, created_at) VALUES ($1,'photo',$2,$3,$4,$5) RETURNING id",
    [ownerId, img.mime, img.data.length, img.data, now()]);
  return { id: r.rows[0].id, kind: 'photo', url: `/api/shop/media/${r.rows[0].id}` };
}
// Bytes of one media item, if the viewer may see it: attached to a visible listing, or the viewer owns it, or admin.
async function getMedia(id, viewerId, isAdmin) {
  const r = await pool().query(
    `SELECT m.*, l.status AS l_status, l.report_hidden, l.admin_hidden, u.is_banned, u.shop_suspended
     FROM shop_media m LEFT JOIN shop_listings l ON l.id = m.listing_id LEFT JOIN users u ON u.id = l.seller_id WHERE m.id = $1`, [id]);
  const m = r.rows[0];
  if (!m) return null;
  const visible = m.listing_id && m.l_status === 'active' && !m.report_hidden && !m.admin_hidden && !m.is_banned && !m.shop_suspended;
  if (visible || (viewerId && m.owner_id === viewerId) || isAdmin) return { data: m.data, mime: m.mime, public: !!visible };
  // Buyers keep seeing photos of items they ordered even if the listing is gone later.
  if (viewerId && m.listing_id) {
    const o = await pool().query('SELECT 1 FROM shop_orders WHERE listing_id = $1 AND buyer_id = $2 LIMIT 1', [m.listing_id, viewerId]);
    if (o.rows.length) return { data: m.data, mime: m.mime, public: false };
  }
  return null;
}
async function deleteDraftMedia(ownerId, id) {
  const r = await pool().query('DELETE FROM shop_media WHERE id = $1 AND owner_id = $2 AND listing_id IS NULL', [id, ownerId]);
  return r.rowCount > 0;
}
// Check the chosen media BEFORE anything is written (owner, not on another listing, 1-8 photos, at most 1 video).
async function checkMedia(client, ownerId, listingId, mediaIds) {
  const ids = [...new Set((Array.isArray(mediaIds) ? mediaIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) throw fail('Add at least one photo.');
  if (ids.length > MAX_PHOTOS + MAX_VIDEOS) throw fail(`Up to ${MAX_PHOTOS} photos and ${MAX_VIDEOS} video.`);
  const r = await client.query(`SELECT id, kind, listing_id, owner_id FROM shop_media WHERE id IN (${inList(ids)})`, ids);
  const byId = new Map(r.rows.map((x) => [x.id, x]));
  for (const id of ids) {
    const m = byId.get(id);
    if (!m || m.owner_id !== ownerId || (m.listing_id && m.listing_id !== listingId)) throw fail('One of the photos or videos is not available. Upload it again.');
  }
  const photos = ids.filter((id) => byId.get(id).kind === 'photo'), videos = ids.filter((id) => byId.get(id).kind === 'video');
  if (photos.length < 1) throw fail('Add at least one photo.');
  if (photos.length > MAX_PHOTOS) throw fail(`Up to ${MAX_PHOTOS} photos.`);
  if (videos.length > MAX_VIDEOS) throw fail('One promo video per listing.');
  return { ids, photos, videos };
}
async function applyMedia(client, listingId, plan) {
  // Drop media that was on this listing but isn't any more, then attach in order (photos first, then the video).
  await client.query(`DELETE FROM shop_media WHERE listing_id = $1 AND id NOT IN (${inList(plan.ids, 2)})`, [listingId, ...plan.ids]);
  let pos = 0;
  for (const id of [...plan.photos, ...plan.videos]) await client.query('UPDATE shop_media SET listing_id = $1, position = $2 WHERE id = $3', [listingId, pos++, id]);
  return { photos: plan.photos.length, videoId: plan.videos[0] || null };
}

// ---------- Listings ----------
// `gate` (from routes): throws when this user may not sell right now (payments off, Connect not set up, not a member...).
async function createListing(userId, input, mediaIds) {
  const s = await sellerRow(userId);
  if (s.shop_suspended) throw fail('Selling suspended — under review. Contact us if you think this is a mistake.', 403);
  const v = await validateListing(input);
  return tx(async (client) => {
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]); // serialize this seller's creates
    const since = new Date(clock.now() - 24 * 3600 * 1000);
    const n = (await client.query('SELECT count(*)::int AS n FROM shop_listings WHERE seller_id = $1 AND created_at > $2', [userId, since])).rows[0].n;
    if (n >= LISTINGS_PER_DAY) throw fail(`You can create up to ${LISTINGS_PER_DAY} listings a day. Try again tomorrow.`, 429);
    const plan = await checkMedia(client, userId, null, mediaIds);
    await ensureSellerRow(client, userId);
    const r = await client.query(
      `INSERT INTO shop_listings (seller_id, title, description, price_cents, shipping_cents, quantity, condition, category, proposed_category, tags, ships_intl, attested, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,$12,$12) RETURNING id`,
      [userId, v.title, v.description, v.priceCents, v.shippingCents, v.quantity, v.condition, v.category, v.proposed, JSON.stringify(v.tags), v.shipsIntl, now()]);
    const id = r.rows[0].id;
    const att = await applyMedia(client, id, plan);
    if (v.proposed) await proposeCategory(client, v.proposed, userId);
    return { id, category: v.category, proposedCategory: v.proposed, videoId: att.videoId };
  });
}
async function proposeCategory(client, name, userId) {
  await client.query("INSERT INTO shop_categories (name, slug, status, proposed_by) VALUES ($1, $2, 'pending', $3) ON CONFLICT (slug) DO NOTHING", [name, slugify(name), userId]);
}
async function updateListing(userId, id, input, mediaIds) {
  const s = await sellerRow(userId);
  if (s.shop_suspended) throw fail('Selling suspended — under review.', 403);
  const v = await validateListing(input);
  return tx(async (client) => {
    const cur = (await client.query('SELECT * FROM shop_listings WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!cur || cur.seller_id !== userId || cur.status === 'removed') throw fail('Listing not found.', 404);
    const plan = await checkMedia(client, userId, id, mediaIds);
    await client.query(
      `UPDATE shop_listings SET title=$2, description=$3, price_cents=$4, shipping_cents=$5, quantity=$6, condition=$7, category=$8,
        proposed_category=$9, tags=$10, ships_intl=$11, attested=TRUE, updated_at=$12 WHERE id = $1`,
      [id, v.title, v.description, v.priceCents, v.shippingCents, v.quantity, v.condition, v.category, v.proposed, JSON.stringify(v.tags), v.shipsIntl, now()]);
    const att = await applyMedia(client, id, plan);
    if (v.proposed) await proposeCategory(client, v.proposed, userId);
    return { id, category: v.category, proposedCategory: v.proposed, videoId: att.videoId };
  });
}
async function removeListing(userId, id) {
  const r = await pool().query("UPDATE shop_listings SET status = 'removed', updated_at = now() WHERE id = $1 AND seller_id = $2 AND status <> 'removed'", [id, userId]);
  if (!r.rowCount) throw fail('Listing not found.', 404);
  return { removed: true };
}
async function myListings(userId) {
  const r = await pool().query(`SELECT ${LISTING_COLS} FROM shop_listings l JOIN users u ON u.id = l.seller_id WHERE l.seller_id = $1 AND l.status <> 'removed' ORDER BY l.id DESC`, [userId]);
  const m = await mediaFor(r.rows.map((x) => x.id));
  return r.rows.map((l) => shapeListing(l, m[l.id], { owner: true, fields: { views: l.views, reports: l.reports, reportHidden: l.report_hidden, adminHidden: l.admin_hidden } }));
}
async function getListingRow(id) {
  return (await pool().query(`SELECT ${LISTING_COLS} FROM shop_listings l JOIN users u ON u.id = l.seller_id WHERE l.id = $1`, [id])).rows[0] || null;
}
const isVisibleRow = (l) => l && l.status === 'active' && !l.report_hidden && !l.admin_hidden && !l.is_banned && !l.shop_suspended && l.category !== ADULT;
async function getListing(id, viewer, { isAdmin = false } = {}) {
  const l = await getListingRow(id);
  const owner = !!viewer && l && l.seller_id === viewer.id;
  if (!l || (!isVisibleRow(l) && !owner && !isAdmin) || (l.status === 'removed' && !isAdmin)) return null;
  const m = await mediaFor([l.id]);
  const badges = await sellerBadges(l.seller_id);
  return shapeListing(l, m[l.id], { owner, fields: { badges, topItem: (await topItemIds()).has(l.id), isMine: owner, views: owner ? l.views : undefined } });
}
const SORTS = {
  newest: 'l.id DESC', price_low: 'l.price_cents ASC, l.id DESC', price_high: 'l.price_cents DESC, l.id DESC', popular: 'l.views DESC, l.id DESC'
};
const PAGE = 24;
async function browse({ q, category, sort, page } = {}) {
  const where = [VISIBLE_SQL, 'l.quantity > 0'];
  const args = [];
  const cat = category ? (await allCategories()).find((c) => c.toLowerCase() === String(category).toLowerCase()) : null;
  if (cat) { args.push(cat); where.push(`l.category = $${args.length}`); }
  const query = cleanLine(q, 60).toLowerCase();
  if (query) {
    args.push(`%${query.replace(/[%_\\]/g, (c) => '\\' + c)}%`);
    where.push(`(lower(l.title) LIKE $${args.length} OR lower(l.tags) LIKE $${args.length} OR lower(l.category) LIKE $${args.length})`);
  }
  const p = Math.max(0, Math.min(50, parseInt(page, 10) || 0));
  const r = await pool().query(
    `SELECT ${LISTING_COLS} FROM shop_listings l JOIN users u ON u.id = l.seller_id WHERE ${where.join(' AND ')}
     ORDER BY ${SORTS[sort] || SORTS.newest} LIMIT ${PAGE + 1} OFFSET ${p * PAGE}`, args);
  const rows = r.rows.slice(0, PAGE);
  const m = await mediaFor(rows.map((x) => x.id));
  const top = await topItemIds();
  return { listings: rows.map((l) => shapeListing(l, m[l.id], { fields: { topItem: top.has(l.id) } })), more: r.rows.length > PAGE, page: p };
}

// ---------- Storefront ----------
async function sellerByName(username) {
  const r = await pool().query(
    `SELECT u.id, u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo, u.headline, u.is_banned, u.shop_trusted, u.shop_suspended,
            s.theme, s.banner_ver, s.logo_ver, (s.banner IS NOT NULL) AS has_banner, (s.logo IS NOT NULL) AS has_logo, s.stripe_connect_id, s.transfers_active
     FROM users u LEFT JOIN shop_sellers s ON s.user_id = u.id WHERE lower(u.username) = lower($1)`, [String(username || '').replace(/^\$/, '').trim()]);
  return r.rows[0] || null;
}
async function storefront(username, viewer) {
  const s = await sellerByName(username);
  if (!s || s.is_banned) return null;
  const isMe = !!viewer && viewer.id === s.id;
  const th = theme.fromStored(s.theme);
  let listings = [];
  if (!s.shop_suspended || isMe) {
    const r = await pool().query(`SELECT ${LISTING_COLS} FROM shop_listings l JOIN users u ON u.id = l.seller_id
      WHERE l.seller_id = $1 AND l.status = 'active' AND NOT l.report_hidden AND NOT l.admin_hidden ORDER BY l.id DESC LIMIT 200`, [s.id]);
    const m = await mediaFor(r.rows.map((x) => x.id));
    const top = await topItemIds();
    listings = r.rows.map((l) => shapeListing(l, m[l.id], { fields: { topItem: top.has(l.id) } }));
  }
  const featured = th.featuredListingId ? listings.find((l) => l.id === th.featuredListingId) || null : null;
  return {
    seller: { ...avatarOf(s), headline: s.headline || '', trusted: !!s.shop_trusted, suspended: !!s.shop_suspended && isMe },
    theme: th, bannerUrl: s.has_banner ? `/api/shop/banner/${encodeURIComponent(s.username)}?v=${s.banner_ver}` : null,
    logoUrl: s.has_logo ? `/api/shop/logo/${encodeURIComponent(s.username)}?v=${s.logo_ver}` : null,
    badges: await sellerBadges(s.id), listings, featured, isMe, sellerId: s.id
  };
}

// ---------- Theme ----------
async function getTheme(userId) {
  const s = await sellerRow(userId);
  return theme.fromStored(s && s.theme);
}
async function saveTheme(userId, input) {
  const t = theme.validateTheme(input); // throws 400 with a friendly message on anything off the whitelist
  if (t.featuredListingId) {
    const l = (await pool().query("SELECT seller_id, status FROM shop_listings WHERE id = $1", [t.featuredListingId])).rows[0];
    if (!l || l.seller_id !== userId || l.status !== 'active') throw fail('Pick one of your own active listings to feature.');
  }
  const row = (await pool().query('SELECT (banner IS NOT NULL) AS has_banner, (logo IS NOT NULL) AS has_logo FROM shop_sellers WHERE user_id = $1', [userId])).rows[0] || {};
  if (t.banner.type === 'image' && !row.has_banner) throw fail('Upload a banner image first, or pick a gradient.');
  if (t.logo === 'upload' && !row.has_logo) throw fail('Upload a logo first, or use your profile picture.');
  await pool().query('INSERT INTO shop_sellers (user_id, theme) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET theme = $2, updated_at = now()', [userId, JSON.stringify(t)]);
  return t;
}
async function resetTheme(userId) {
  await pool().query('UPDATE shop_sellers SET theme = NULL, updated_at = now() WHERE user_id = $1', [userId]);
  return theme.defaultTheme();
}
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
async function setThemeImage(userId, which, buf) {
  const t = media.sniff(buf);
  if (!t || !IMAGE_MIMES.includes(t.mime)) throw fail('Use a JPEG, PNG or WebP image.');
  const max = which === 'banner' ? 5 * 1024 * 1024 : 2 * 1024 * 1024;
  if (buf.length > max) throw fail(which === 'banner' ? 'Banner images must be under 5 MB.' : 'Logos must be under 2 MB.');
  const data = media.stripMetadata(buf, t.mime);
  const col = which === 'banner' ? 'banner' : 'logo';
  await pool().query(`INSERT INTO shop_sellers (user_id, ${col}, ${col}_mime, ${col}_ver) VALUES ($1, $2, $3, 1)
    ON CONFLICT (user_id) DO UPDATE SET ${col} = $2, ${col}_mime = $3, ${col}_ver = shop_sellers.${col}_ver + 1, updated_at = now()`, [userId, data, t.mime]);
  const v = (await pool().query(`SELECT ${col}_ver AS v, u.username FROM shop_sellers s JOIN users u ON u.id = s.user_id WHERE s.user_id = $1`, [userId])).rows[0];
  return { url: `/api/shop/${col}/${encodeURIComponent(v.username)}?v=${v.v}` };
}
async function clearThemeImage(userId, which) {
  const col = which === 'banner' ? 'banner' : 'logo';
  await pool().query(`UPDATE shop_sellers SET ${col} = NULL, ${col}_mime = NULL WHERE user_id = $1`, [userId]);
  // Fall back so the saved theme never points at a missing image.
  const t = await getTheme(userId);
  if (which === 'banner' && t.banner.type === 'image') t.banner = { type: 'gradient', preset: 'sunset' };
  if (which === 'logo' && t.logo === 'upload') t.logo = 'avatar';
  await pool().query('UPDATE shop_sellers SET theme = $2 WHERE user_id = $1', [userId, JSON.stringify(t)]);
  return { ok: true };
}
async function getThemeImage(username, which) {
  const col = which === 'banner' ? 'banner' : 'logo';
  const r = await pool().query(`SELECT s.${col} AS data, s.${col}_mime AS mime FROM shop_sellers s JOIN users u ON u.id = s.user_id
    WHERE lower(u.username) = lower($1) AND NOT u.is_banned`, [String(username || '')]);
  return r.rows[0] && r.rows[0].data ? r.rows[0] : null;
}

// ---------- Badges ----------
async function topItemIds() {
  const b = await boardItems({ limit: TOP_BADGE_N });
  return new Set(b.map((x) => x.listingId));
}
async function fastShipper(sellerId) {
  const since = new Date(clock.now() - 90 * 24 * 3600 * 1000);
  const r = await pool().query('SELECT created_at, shipped_at FROM shop_orders WHERE seller_id = $1 AND shipped_at IS NOT NULL AND created_at > $2 ORDER BY id DESC LIMIT 200', [sellerId, since]);
  if (r.rows.length < FAST_SHIP_MIN_ORDERS) return false;
  const avg = r.rows.reduce((a, x) => a + (new Date(x.shipped_at) - new Date(x.created_at)), 0) / r.rows.length;
  return avg < FAST_SHIP_DAYS * 24 * 3600 * 1000;
}
async function sellerBadges(sellerId) {
  const out = [];
  const u = (await pool().query('SELECT shop_trusted FROM users WHERE id = $1', [sellerId])).rows[0];
  if (u && u.shop_trusted) out.push({ key: 'trusted', label: 'Trusted seller ✓' });
  const items = await boardItems({ limit: TOP_BADGE_N });
  if (items.some((x) => x.sellerId === sellerId)) out.push({ key: 'top', label: '🏆 Top Seller' });
  if (await fastShipper(sellerId)) out.push({ key: 'fast', label: '⚡ Fast Shipper' });
  return out;
}

// ---------- Views (deduped per viewer per target per New York day; logged-in viewers only, never your own) ----------
async function recordView(kind, targetId, sellerId, viewerId) {
  if (!viewerId || viewerId === sellerId) return false;
  const r = await pool().query('INSERT INTO shop_views (kind, target_id, seller_id, viewer_id, ny_day, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
    [kind, targetId, sellerId, viewerId, nyToday(now()), now()]);
  if (r.rowCount && kind === 'listing') await pool().query('UPDATE shop_listings SET views = views + 1 WHERE id = $1', [targetId]);
  return r.rowCount > 0;
}

// ---------- Adult category removal (2026-12-31) ----------
// Boot-time, idempotent: every listing still in the Adult category is hidden by admin (admin_hidden = TRUE). Rows are
// never deleted, so orders and history stay intact. Returns the number of listings hidden this run (0 on later boots).
async function hideAdultListings() {
  if (!db.enabled) return 0;
  const r = await pool().query(`UPDATE shop_listings SET admin_hidden = TRUE WHERE category = $1 AND NOT admin_hidden`, [ADULT]);
  const total = (await pool().query('SELECT count(*)::int AS n FROM shop_listings WHERE category = $1', [ADULT])).rows[0].n;
  console.log(JSON.stringify({ event: 'adult-listings-hidden', hiddenNow: r.rowCount || 0, adultListingsTotal: total }));
  return r.rowCount || 0;
}

// ---------- Board + weekly awards ----------
const PURCHASED = "('paid','shipped','delivered')";
async function boardItems({ limit = BOARD_SIZE, from, to } = {}) {
  const since = from || new Date(clock.now() - BOARD_DAYS * 24 * 3600 * 1000);
  const until = to || new Date(clock.now() + 60 * 1000);
  const r = await pool().query(
    `SELECT o.listing_id, sum(o.quantity)::int AS n, min(o.id) AS first_id FROM shop_orders o
     WHERE o.created_at >= $1 AND o.created_at < $2 AND o.status IN ${PURCHASED} GROUP BY o.listing_id`, [since, until]);
  if (!r.rows.length) return [];
  const ids = r.rows.map((x) => x.listing_id);
  const ls = await pool().query(`SELECT ${LISTING_COLS} FROM shop_listings l JOIN users u ON u.id = l.seller_id WHERE l.id IN (${inList(ids)}) AND ${VISIBLE_SQL}`, ids);
  const byId = new Map(ls.rows.map((l) => [l.id, l]));
  return r.rows.filter((x) => byId.has(x.listing_id))
    .sort((a, b) => b.n - a.n || a.first_id - b.first_id)
    .slice(0, limit)
    .map((x, i) => ({ rank: i + 1, listingId: x.listing_id, purchases: x.n, sellerId: byId.get(x.listing_id).seller_id, row: byId.get(x.listing_id) }));
}
async function boardSellers({ limit = BOARD_SIZE, from, to } = {}) {
  const since = from || new Date(clock.now() - BOARD_DAYS * 24 * 3600 * 1000);
  const until = to || new Date(clock.now() + 60 * 1000);
  const r = await pool().query(`SELECT v.seller_id, count(*)::int AS n, min(v.created_at) AS first_at FROM shop_views v WHERE v.created_at >= $1 AND v.created_at < $2 GROUP BY v.seller_id`, [since, until]);
  if (!r.rows.length) return [];
  const us = await pool().query(`SELECT id, username, avatar, avatar_ver, (avatar_photo IS NOT NULL) AS has_photo, shop_trusted FROM users WHERE id IN (${inList(r.rows)}) AND NOT is_banned AND NOT shop_suspended`, r.rows.map((x) => x.seller_id));
  const byId = new Map(us.rows.map((u) => [u.id, u]));
  return r.rows.filter((x) => byId.has(x.seller_id)).sort((a, b) => b.n - a.n || new Date(a.first_at) - new Date(b.first_at) || a.seller_id - b.seller_id)
    .slice(0, limit).map((x, i) => ({ rank: i + 1, sellerId: x.seller_id, views: x.n, user: byId.get(x.seller_id) }));
}
async function board() {
  const items = await boardItems();
  const m = await mediaFor(items.map((x) => x.listingId));
  const sellers = await boardSellers();
  const awards = (await pool().query('SELECT a.week, a.kind, a.score, u.username FROM shop_awards a LEFT JOIN users u ON u.id = a.user_id WHERE a.user_id IS NOT NULL ORDER BY a.week DESC, a.kind LIMIT 6')).rows;
  return {
    days: BOARD_DAYS, awardTokens: AWARD_TOKENS,
    items: items.map((x) => ({ rank: x.rank, purchases: x.purchases, topSeller: x.rank <= TOP_BADGE_N, listing: shapeListing(x.row, m[x.listingId]) })),
    sellers: sellers.map((x) => ({ rank: x.rank, views: x.views, seller: { ...avatarOf(x.user), trusted: !!x.user.shop_trusted } })),
    recentAwards: awards.map((a) => ({ week: a.week, kind: a.kind, username: a.username, score: a.score }))
  };
}
// The Monday (New York) this award run is for, and the 7 days before it that are ranked.
function awardWeek(at = now()) {
  const today = nyToday(at);
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sunday … 1 Monday
  const monday = ymdAdd(today, -((dow + 6) % 7));
  return { week: monday, from: nyMidnight(ymdAdd(monday, -7)), to: nyMidnight(monday) };
}
// Idempotent per week and kind: the (week, kind) primary key means a second run (or a second server) pays nothing.
// A week with no sales/views still records a marker row (user_id NULL) so it is never re-ranked later.
async function runWeeklyAwards(at = now()) {
  const w = awardWeek(at);
  const paid = [];
  const topItem = (await boardItems({ limit: 1, from: w.from, to: w.to }))[0];
  const topViewed = (await boardSellers({ limit: 1, from: w.from, to: w.to }))[0];
  for (const [kind, winner] of [['top_item', topItem ? { userId: topItem.sellerId, listingId: topItem.listingId, score: topItem.purchases } : null],
    ['top_viewed', topViewed ? { userId: topViewed.sellerId, listingId: null, score: topViewed.views } : null]]) {
    const r = await tx(async (client) => {
      const ins = await client.query('INSERT INTO shop_awards (week, kind, user_id, listing_id, score) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING week',
        [w.week, kind, winner ? winner.userId : null, winner ? winner.listingId : null, winner ? winner.score : 0]);
      if (!ins.rows.length || !winner) return null;
      await client.query('UPDATE users SET reward_halves = reward_halves + $1::int WHERE id = $2', [AWARD_TOKENS * 2, winner.userId]);
      await client.query("INSERT INTO ledger (kind, to_user, amount, net, halves) VALUES ('shop_award', $1, $2, $2, $3)", [winner.userId, AWARD_TOKENS, AWARD_TOKENS * 2]);
      return { kind, userId: winner.userId, week: w.week };
    });
    if (r) paid.push(r);
  }
  return { week: w.week, paid };
}

// ---------- Listing reports ----------
async function reportListing(reporterId, listingId, reason) {
  return tx(async (client) => {
    const l = (await client.query('SELECT id, seller_id FROM shop_listings WHERE id = $1 FOR UPDATE', [listingId])).rows[0];
    if (!l) throw fail('Listing not found.', 404);
    if (l.seller_id === reporterId) throw fail("You can't report your own listing.");
    const ins = await client.query('INSERT INTO shop_reports (listing_id, reporter_id, reason) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [listingId, reporterId, cleanLine(reason, 200)]);
    if (!ins.rowCount) return { already: true, hidden: false };
    const n = (await client.query('SELECT count(*)::int AS n FROM shop_reports WHERE listing_id = $1', [listingId])).rows[0].n;
    const hide = n >= REPORTS_TO_HIDE;
    await client.query('UPDATE shop_listings SET reports = $2, report_hidden = report_hidden OR $3 WHERE id = $1', [listingId, n, hide]);
    return { already: false, hidden: hide, reports: n };
  });
}

// ---------- Seller reports + suspension ----------
async function reportSeller(reporterId, sellerUsername, { reason, details, orderId, listingId } = {}) {
  const s = await sellerByName(sellerUsername);
  if (!s) throw fail('No seller with that username.', 404);
  if (s.id === reporterId) throw fail("You can't report yourself.");
  if (!SELLER_REPORT_REASONS[reason]) throw fail('Pick a reason.');
  const det = cleanBlock(details, SELLER_REPORT_DETAILS_MAX + 1);
  if (det.length > SELLER_REPORT_DETAILS_MAX) throw fail(`Details can be up to ${SELLER_REPORT_DETAILS_MAX} characters.`);
  let oid = null;
  if (orderId != null && orderId !== '') {
    const o = (await pool().query('SELECT id FROM shop_orders WHERE id = $1 AND buyer_id = $2 AND seller_id = $3', [Number(orderId) || 0, reporterId, s.id])).rows[0];
    if (!o) throw fail('That order is not one of yours with this seller.');
    oid = o.id;
  }
  const lid = Number(listingId) > 0 ? Number(listingId) : null;
  return tx(async (client) => {
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [s.id]); // one report decision at a time per seller
    const since = new Date(clock.now() - 24 * 3600 * 1000);
    const dup = await client.query('SELECT 1 FROM shop_seller_reports WHERE seller_id = $1 AND reporter_id = $2 AND created_at > $3', [s.id, reporterId, since]);
    if (dup.rows.length) throw fail('You already reported this seller in the last 24 hours. We are looking into it.', 429);
    const r = await client.query('INSERT INTO shop_seller_reports (seller_id, reporter_id, reason, details, order_id, listing_id, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [s.id, reporterId, reason, det, oid, lid, now()]);
    // Auto-rule: 3 distinct buyers who paid this seller (any order not refunded) report them within 30 days → selling suspended.
    const since30 = new Date(clock.now() - AUTO_SUSPEND_DAYS * 24 * 3600 * 1000);
    const reporters = (await client.query("SELECT DISTINCT reporter_id FROM shop_seller_reports WHERE seller_id = $1 AND created_at > $2 AND status <> 'dismissed'", [s.id, since30])).rows.map((x) => x.reporter_id);
    let buyers = 0;
    if (reporters.length) {
      buyers = (await client.query(`SELECT DISTINCT buyer_id FROM shop_orders WHERE seller_id = $1 AND status IN ('paid','shipped','delivered','disputed') AND buyer_id IN (${inList(reporters, 2)})`,
        [s.id, ...reporters])).rows.length;
    }
    let suspended = false;
    if (buyers >= AUTO_SUSPEND_BUYERS) {
      const u = await client.query("UPDATE users SET shop_suspended = TRUE, shop_suspended_at = $2, shop_suspended_reason = $3 WHERE id = $1 AND NOT shop_suspended RETURNING id",
        [s.id, now(), `Auto: ${AUTO_SUSPEND_BUYERS} buyers reported this seller within ${AUTO_SUSPEND_DAYS} days`]);
      suspended = u.rows.length > 0;
    }
    return { id: r.rows[0].id, sellerId: s.id, autoSuspended: suspended };
  });
}
async function setSuspended(sellerId, on, reason) {
  await pool().query('UPDATE users SET shop_suspended = $2, shop_suspended_at = CASE WHEN $2 THEN $3::timestamptz ELSE NULL END, shop_suspended_reason = $4 WHERE id = $1',
    [sellerId, !!on, now(), on ? cleanLine(reason || 'Suspended by the owner', 200) : null]);
}
async function setTrusted(sellerId, on) { await pool().query('UPDATE users SET shop_trusted = $2 WHERE id = $1', [sellerId, !!on]); }
async function warnSeller(sellerId) { await pool().query('UPDATE users SET shop_warned_at = $2 WHERE id = $1', [sellerId, now()]); }
async function resolveReports(sellerId, action, reportId) {
  const status = action === 'dismiss' ? 'dismissed' : 'actioned';
  if (reportId) await pool().query("UPDATE shop_seller_reports SET status = $3, action = $4, resolved_at = now() WHERE id = $1 AND seller_id = $2", [reportId, sellerId, status, action]);
  else await pool().query("UPDATE shop_seller_reports SET status = $2, action = $3, resolved_at = now() WHERE seller_id = $1 AND status = 'open'", [sellerId, status, action]);
}

// ---------- Orders ----------
// `payments` is filled in by stripe/shop.js: transfer(), refund(), reverseTransfer(), chargeIdFor().
const payments = {};
const ORDER_REF = () => 'POC-' + require('crypto').randomBytes(6).toString('hex').toUpperCase();

// checkout.session.completed with metadata.kind 'shop'. Idempotent by Checkout Session id (UNIQUE) and decrements stock once.
async function recordOrderFromSession(session, { chargeId = null } = {}) {
  const md = session.metadata || {};
  const listingId = parseInt(md.listingId, 10), buyerId = parseInt(md.buyerId, 10), qty = parseInt(md.quantity, 10);
  if (!listingId || !buyerId || !qty) return { created: false, reason: 'bad metadata' };
  const idOf = (v) => (v && typeof v === 'object' ? v.id : v) || null;
  const ship = (session.collected_information && session.collected_information.shipping_details) || session.shipping_details || null;
  const cust = session.customer_details || {};
  const address = ship ? { name: ship.name || cust.name || '', address: ship.address || null } : { name: cust.name || '', address: cust.address || null };
  try {
    return await tx(async (client) => {
      const l = (await client.query('SELECT * FROM shop_listings WHERE id = $1 FOR UPDATE', [listingId])).rows[0];
      if (!l) throw fail('listing gone');
      // Amounts come from the session metadata written at checkout (what the buyer actually agreed to and paid).
      const unit = parseInt(md.unitCents, 10), shipping = parseInt(md.shippingCents, 10);
      const a = computeAmounts(unit, qty, shipping, md.category || l.category);
      const oversold = l.quantity < qty;
      const ins = await client.query(
        `INSERT INTO shop_orders (order_ref, stripe_session_id, listing_id, seller_id, buyer_id, title, category, quantity, unit_cents, subtotal_cents, shipping_cents,
          total_cents, fee_bps, fee_cents, payout_cents, status, payout_status, payment_intent, charge_id, ship_name, ship_address, oversold, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'paid','held',$16,$17,$18,$19,$20,$21) RETURNING id`,
        [md.orderRef || ORDER_REF(), session.id, listingId, l.seller_id, buyerId, l.title, md.category || l.category, qty, a.unitCents, a.subtotalCents, a.shippingCents,
          session.amount_total || a.totalCents, a.feeBps, a.feeCents, a.payoutCents, idOf(session.payment_intent), chargeId, cleanLine(address.name, 120),
          JSON.stringify(address.address || {}), oversold, now()]);
      await client.query('UPDATE shop_listings SET quantity = CASE WHEN quantity > $2::int THEN quantity - $2::int ELSE 0 END, updated_at = now() WHERE id = $1', [listingId, qty]);
      return { created: true, orderId: ins.rows[0].id, sellerId: l.seller_id, buyerId, oversold };
    });
  } catch (e) {
    if (e.code === '23505') return { created: false, reason: 'duplicate' };
    throw e;
  }
}
async function setOrderCharge(orderId, chargeId) { await pool().query('UPDATE shop_orders SET charge_id = $2 WHERE id = $1 AND charge_id IS NULL', [orderId, chargeId]); }
async function orderById(id) { return (await pool().query('SELECT * FROM shop_orders WHERE id = $1', [id])).rows[0] || null; }

const TRACKING_RULES = {
  USPS: /^(\d{20,22}|\d{26}|\d{30}|\d{34}|[A-Z]{2}\d{9}US)$/,
  UPS: /^(1Z[0-9A-Z]{16}|T\d{10}|\d{9}|\d{26})$/,
  FedEx: /^(\d{12}|\d{15}|\d{20}|\d{22})$/,
  DHL: /^(\d{10,11}|JJD\d{16,20}|JD\d{16,20}|GM\d{16,22}|[A-Z]{2}\d{9}[A-Z]{2}|\d{20,22})$/,
  Other: /^[A-Z0-9]{6,40}$/
};
function normalizeTracking(carrier, tracking, carrierOther) {
  const c = CARRIERS.find((x) => x.toLowerCase() === String(carrier || '').toLowerCase());
  if (!c) throw fail('Pick the carrier (USPS, UPS, FedEx, DHL or Other).');
  const t = String(tracking || '').toUpperCase().replace(/[\s-]/g, '');
  if (!t) throw fail('Enter the tracking number.');
  if (!TRACKING_RULES[c].test(t)) throw fail(`That doesn't look like a ${c === 'Other' ? 'tracking' : c + ' tracking'} number. Check it and try again.`);
  const other = c === 'Other' ? cleanLine(carrierOther, 40) : null;
  if (c === 'Other' && !other) throw fail('Enter the carrier name.');
  return { carrier: c, tracking: t, carrierOther: other };
}

// Move the seller's share to their Connect account. Claims the order first (payout_status → 'releasing') so two taps can't
// double-pay; the Stripe idempotency key is a second guard. Suspended sellers: the release is recorded but stays held ('blocked').
async function releasePayout(orderId, { by, reason }) {
  const o = await orderById(orderId);
  if (!o) throw fail('Order not found.', 404);
  if (o.payout_status === 'released') return { released: false, already: true };
  if (['refunded', 'disputed'].includes(o.status)) return { released: false, reason: o.status };
  const seller = await sellerRow(o.seller_id);
  if (seller.shop_suspended || seller.is_banned) {
    await pool().query("UPDATE shop_orders SET payout_status = 'blocked', release_reason = $2, released_by = $3, release_requested_at = $4 WHERE id = $1 AND payout_status IN ('held','failed','blocked')",
      [orderId, reason, by, now()]);
    return { released: false, blocked: true };
  }
  const claim = await pool().query("UPDATE shop_orders SET payout_status = 'releasing', release_requested_at = COALESCE(release_requested_at, $2) WHERE id = $1 AND payout_status IN ('held','failed','blocked') RETURNING id", [orderId, now()]);
  if (!claim.rows.length) return { released: false, already: true };
  try {
    if (!payoutsReady(seller)) throw fail("The seller hasn't finished payout setup yet. The money stays held until they do.");
    let charge = o.charge_id;
    if (!charge && o.payment_intent && payments.chargeIdFor) { charge = await payments.chargeIdFor(o.payment_intent); if (charge) await setOrderCharge(o.id, charge); }
    if (!charge) throw fail('Payment details are still arriving. Try again in a minute.');
    const t = await payments.transfer({ orderId: o.id, orderRef: o.order_ref, amountCents: o.payout_cents, destination: seller.stripe_connect_id, chargeId: charge, reason });
    await pool().query("UPDATE shop_orders SET payout_status = 'released', transfer_id = $2, transferred_at = $3, release_reason = $4, released_by = $5, payout_error = NULL WHERE id = $1",
      [o.id, t.id, now(), reason, by]);
    console.log(JSON.stringify({ event: 'shop-payout-released', order: o.id, by, reason, amountCents: o.payout_cents }));
    return { released: true, transferId: t.id, amountCents: o.payout_cents };
  } catch (e) {
    await pool().query("UPDATE shop_orders SET payout_status = 'failed', payout_error = $2, release_reason = $3, released_by = $4 WHERE id = $1", [o.id, cleanLine(e.message, 300), reason, by]);
    console.error(JSON.stringify({ event: 'shop-payout-failed', order: o.id, error: e.message }));
    return { released: false, failed: true, error: e.status ? e.message : 'The payment to you could not be sent yet. It will be retried.' };
  }
}

async function loadOrderFor(userId, orderId, role) {
  const o = await orderById(orderId);
  if (!o || (role === 'seller' && o.seller_id !== userId) || (role === 'buyer' && o.buyer_id !== userId) || (role === 'either' && o.seller_id !== userId && o.buyer_id !== userId)) throw fail('Order not found.', 404);
  return o;
}
async function markShipped(sellerId, orderId, input) {
  const o = await loadOrderFor(sellerId, orderId, 'seller');
  if (o.status !== 'paid') throw fail(o.status === 'shipped' ? 'This order is already marked shipped.' : `This order is ${o.status}.`);
  const t = normalizeTracking(input.carrier, input.tracking, input.carrierOther);
  try {
    const r = await pool().query("UPDATE shop_orders SET status = 'shipped', carrier = $2, carrier_other = $3, tracking = $4, shipped_at = $5 WHERE id = $1 AND status = 'paid' RETURNING id",
      [o.id, t.carrier, t.carrierOther, t.tracking, now()]);
    if (!r.rows.length) throw fail('This order changed. Refresh and try again.', 409);
  } catch (e) {
    if (e.code === '23505') throw fail('That tracking number is already used on another order.');
    throw e;
  }
  const payout = await releasePayout(o.id, { by: sellerId, reason: 'tracking' });
  return { shipped: true, ...t, payout };
}
async function buyerTrust(buyerId, orderId) {
  const o = await loadOrderFor(buyerId, orderId, 'buyer');
  if (!['paid', 'shipped'].includes(o.status) || o.payout_status === 'released') throw fail('This order can no longer be changed.');
  await pool().query('UPDATE shop_orders SET buyer_trusted_at = COALESCE(buyer_trusted_at, $2) WHERE id = $1', [o.id, now()]);
  return { trusted: true };
}
async function buyerReceived(buyerId, orderId) {
  const o = await loadOrderFor(buyerId, orderId, 'buyer');
  if (!['paid', 'shipped', 'delivered'].includes(o.status)) throw fail(`This order is ${o.status}.`);
  await pool().query("UPDATE shop_orders SET status = 'delivered', delivered_at = COALESCE(delivered_at, $2) WHERE id = $1", [o.id, now()]);
  const payout = o.payout_status === 'released' ? { released: false, already: true } : await releasePayout(o.id, { by: buyerId, reason: 'buyer_received' });
  return { delivered: true, payout };
}
// Trusted hand-off: no tracking number. Needs BOTH the owner's Trusted mark on the seller (checked now, so untrusting
// stops new releases) AND the buyer's "I trust this seller" on this order.
async function trustedHandoff(sellerId, orderId) {
  const o = await loadOrderFor(sellerId, orderId, 'seller');
  if (o.status !== 'paid' && o.status !== 'shipped') throw fail(`This order is ${o.status}.`);
  const s = await sellerRow(sellerId);
  if (!s.shop_trusted) throw fail('Only Trusted sellers can hand off without tracking. Add a tracking number instead.', 403);
  if (!o.buyer_trusted_at) throw fail("The buyer hasn't chosen to trust you on this order. Add a tracking number instead.", 403);
  await pool().query("UPDATE shop_orders SET status = 'delivered', delivered_at = COALESCE(delivered_at, $2) WHERE id = $1", [o.id, now()]);
  const payout = await releasePayout(o.id, { by: sellerId, reason: 'trusted_handoff' });
  return { delivered: true, payout };
}
async function restock(client, o) {
  await client.query("UPDATE shop_listings SET quantity = quantity + $2 WHERE id = $1 AND status <> 'removed'", [o.listing_id, o.quantity]);
}
// Not shipped after 7 days (and the buyer didn't give up that protection by trusting the seller) → full refund, no transfer.
async function buyerCancel(buyerId, orderId) {
  const o = await loadOrderFor(buyerId, orderId, 'buyer');
  if (o.status !== 'paid') throw fail(o.status === 'shipped' ? 'This order already shipped.' : `This order is ${o.status}.`);
  if (o.payout_status === 'released' || o.payout_status === 'releasing') throw fail('The payment was already released to the seller.');
  if (o.buyer_trusted_at) throw fail('You chose to trust this seller on this order, so the 7-day cancel no longer applies. Report the seller if something is wrong.');
  const age = clock.now() - new Date(o.created_at).getTime();
  if (age < CANCEL_AFTER_DAYS * 24 * 3600 * 1000) {
    const when = new Date(new Date(o.created_at).getTime() + CANCEL_AFTER_DAYS * 24 * 3600 * 1000);
    throw fail(`You can cancel if it hasn't shipped by ${when.toISOString().slice(0, 10)} (7 days after the order).`);
  }
  return refundOrder(o, { by: buyerId, reason: 'buyer_cancel_not_shipped' });
}
async function sellerRefund(sellerId, orderId) {
  const o = await loadOrderFor(sellerId, orderId, 'seller');
  if (o.status === 'refunded') throw fail('This order was already refunded.');
  if (o.status === 'disputed') throw fail('This order is in a dispute. Respond to the email from us or our payment processor instead.');
  return refundOrder(o, { by: sellerId, reason: 'seller_refund' });
}
// Full refund from the platform. If the seller was already paid, reverse that transfer first.
async function refundOrder(o, { by, reason }) {
  const claim = await pool().query("UPDATE shop_orders SET payout_status = CASE WHEN payout_status = 'released' THEN 'reversing' ELSE 'none' END WHERE id = $1 AND status NOT IN ('refunded','disputed') AND payout_status <> 'releasing' RETURNING payout_status", [o.id]);
  if (!claim.rows.length) throw fail('This order is busy. Try again in a moment.', 409);
  const wasReleased = claim.rows[0].payout_status === 'reversing';
  try {
    if (wasReleased) await payments.reverseTransfer({ orderId: o.id, transferId: o.transfer_id, amountCents: o.payout_cents });
    const r = await payments.refund({ orderId: o.id, paymentIntent: o.payment_intent, chargeId: o.charge_id, reason });
    await tx(async (client) => {
      await client.query("UPDATE shop_orders SET status = 'refunded', payout_status = $2, refund_id = $3, refund_reason = $4, refunded_at = $5 WHERE id = $1",
        [o.id, wasReleased ? 'reversed' : 'none', r.id, reason, now()]);
      if (!o.shipped_at) await restock(client, o);
    });
    console.log(JSON.stringify({ event: 'shop-refund', order: o.id, by, reason, reversed: wasReleased }));
    return { refunded: true, reversedTransfer: wasReleased };
  } catch (e) {
    await pool().query('UPDATE shop_orders SET payout_status = $2 WHERE id = $1', [o.id, wasReleased ? 'released' : o.payout_status]);
    console.error('shop refund failed:', o.id, e.message);
    throw fail('The refund could not be completed. Try again, or contact us.', 502);
  }
}
async function retryPayout(sellerId, orderId) {
  const o = await loadOrderFor(sellerId, orderId, 'seller');
  if (!['failed', 'blocked'].includes(o.payout_status) || !o.release_reason) throw fail('Nothing to retry on this order.');
  return releasePayout(o.id, { by: o.released_by || sellerId, reason: o.release_reason });
}
// Hourly: retry failed releases, and blocked ones whose seller is no longer suspended.
async function retryPendingPayouts() {
  const r = await pool().query(`SELECT o.id, o.released_by, o.release_reason FROM shop_orders o JOIN users u ON u.id = o.seller_id
    WHERE o.payout_status IN ('failed','blocked') AND o.release_reason IS NOT NULL AND NOT u.shop_suspended AND NOT u.is_banned AND o.status IN ('shipped','delivered') LIMIT 50`);
  let n = 0;
  for (const x of r.rows) { const p = await releasePayout(x.id, { by: x.released_by, reason: x.release_reason }); if (p.released) n += 1; }
  return n;
}
// Stripe events on the charge.
async function markDisputed(paymentIntent, chargeId) {
  const o = (await pool().query('SELECT * FROM shop_orders WHERE (charge_id = $1 AND $1 IS NOT NULL) OR (payment_intent = $2 AND $2 IS NOT NULL) LIMIT 1', [chargeId || null, paymentIntent || null])).rows[0];
  if (!o) return null;
  await pool().query("UPDATE shop_orders SET status = 'disputed' WHERE id = $1", [o.id]);
  // If the seller was already paid, try to take it back so the platform isn't out of pocket.
  if (o.payout_status === 'released' && o.transfer_id && payments.reverseTransfer) {
    try { await payments.reverseTransfer({ orderId: o.id, transferId: o.transfer_id, amountCents: o.payout_cents }); await pool().query("UPDATE shop_orders SET payout_status = 'reversed' WHERE id = $1", [o.id]); }
    catch (e) { console.error('dispute reversal failed:', o.id, e.message); }
  }
  return o.id;
}
async function disputeClosed(paymentIntent, chargeId, won) {
  const o = (await pool().query("SELECT * FROM shop_orders WHERE status = 'disputed' AND ((charge_id = $1 AND $1 IS NOT NULL) OR (payment_intent = $2 AND $2 IS NOT NULL)) LIMIT 1", [chargeId || null, paymentIntent || null])).rows[0];
  if (!o) return null;
  const st = won ? (o.delivered_at ? 'delivered' : o.shipped_at ? 'shipped' : 'paid') : 'refunded';
  await pool().query('UPDATE shop_orders SET status = $2 WHERE id = $1', [o.id, st]);
  return o.id;
}
async function markRefundedExternally(paymentIntent, chargeId) {
  const r = await pool().query("UPDATE shop_orders SET status = 'refunded', refunded_at = COALESCE(refunded_at, now()), refund_reason = COALESCE(refund_reason, 'stripe_dashboard') WHERE status NOT IN ('refunded') AND ((charge_id = $1 AND $1 IS NOT NULL) OR (payment_intent = $2 AND $2 IS NOT NULL)) RETURNING id",
    [chargeId || null, paymentIntent || null]);
  return r.rows[0] ? r.rows[0].id : null;
}

const STATUS_TEXT = {
  paid: 'Awaiting shipment — payment held', shipped: 'Shipped', delivered: 'Delivered', refunded: 'Refunded', disputed: 'Disputed'
};
function shapeOrder(o, role, extra = {}) {
  const addr = safeJson(o.ship_address, {});
  const createdMs = new Date(o.created_at).getTime();
  const cancelAt = new Date(createdMs + CANCEL_AFTER_DAYS * 24 * 3600 * 1000);
  return {
    id: o.id, ref: o.order_ref, role, listingId: o.listing_id, title: o.title, category: o.category,
    quantity: o.quantity, unitCents: o.unit_cents, subtotalCents: o.subtotal_cents, shippingCents: o.shipping_cents, totalCents: o.total_cents,
    feeCents: role === 'seller' ? o.fee_cents : undefined, feePercent: role === 'seller' ? o.fee_bps / 100 : undefined,
    payoutCents: role === 'seller' ? o.payout_cents : undefined,
    status: o.status, statusText: o.status === 'paid' ? STATUS_TEXT.paid : STATUS_TEXT[o.status] || o.status,
    payoutStatus: o.payout_status, payoutReleased: o.payout_status === 'released', transferredAt: o.transferred_at,
    payoutText: o.payout_status === 'released' ? `Payment released${role === 'seller' ? ` — $${(o.payout_cents / 100).toFixed(2)}` : ''}`
      : o.payout_status === 'blocked' ? 'Payment held (seller account under review)'
        : o.payout_status === 'failed' ? (role === 'seller' ? 'Payment to seller not sent yet — ' + (o.payout_error || 'will retry') : 'Payment held')
          : o.payout_status === 'reversed' ? 'Payment reversed' : o.payout_status === 'none' ? 'No payment to seller' : 'Payment held',
    releaseReason: o.release_reason, buyerTrusted: !!o.buyer_trusted_at,
    carrier: o.carrier, carrierOther: o.carrier_other, tracking: o.tracking, shippedAt: o.shipped_at, deliveredAt: o.delivered_at,
    refundedAt: o.refunded_at, refundReason: o.refund_reason, createdAt: o.created_at, oversold: role === 'seller' ? o.oversold : undefined,
    canCancelAt: cancelAt, canCancel: role === 'buyer' && o.status === 'paid' && !o.buyer_trusted_at && clock.now() >= cancelAt.getTime() && o.payout_status !== 'released',
    shipTo: { name: o.ship_name, address: addr }, // only ever sent to this order's buyer and seller
    ...extra
  };
}
async function listOrders(userId) {
  const q = (col) => pool().query(`SELECT o.*, u.username AS other_name, u.avatar AS other_avatar, u.avatar_ver AS other_ver, (u.avatar_photo IS NOT NULL) AS other_photo, u.shop_trusted AS other_trusted
    FROM shop_orders o JOIN users u ON u.id = ${col === 'buyer_id' ? 'o.seller_id' : 'o.buyer_id'} WHERE o.${col} = $1 ORDER BY o.id DESC LIMIT 200`, [userId]);
  const me = await sellerRow(userId);
  const other = (o) => avatarOf({ username: o.other_name, avatar: o.other_avatar, avatar_ver: o.other_ver, has_photo: o.other_photo });
  const bought = (await q('buyer_id')).rows.map((o) => shapeOrder(o, 'buyer', { seller: { ...other(o), trusted: !!o.other_trusted } }));
  const sold = (await q('seller_id')).rows.map((o) => shapeOrder(o, 'seller', { buyer: other(o), canHandoff: !!me.shop_trusted && !!o.buyer_trusted_at && ['paid', 'shipped'].includes(o.status) && o.payout_status !== 'released' }));
  return { bought, sold, trustedSeller: !!me.shop_trusted, suspended: !!me.shop_suspended };
}
// ---------- Order messages (buyer ↔ seller, per order) ----------
async function orderMessages(userId, orderId) {
  const o = await loadOrderFor(userId, orderId, 'either');
  const r = await pool().query('SELECT m.id, m.body, m.created_at, u.username FROM shop_order_messages m JOIN users u ON u.id = m.sender_id WHERE m.order_id = $1 ORDER BY m.id LIMIT 500', [o.id]);
  return { orderId: o.id, messages: r.rows.map((m) => ({ id: m.id, text: m.body, at: m.created_at, from: m.username })), otherId: o.buyer_id === userId ? o.seller_id : o.buyer_id };
}
async function sendOrderMessage(userId, orderId, text) {
  const o = await loadOrderFor(userId, orderId, 'either');
  const body = cleanBlock(text, MESSAGE_MAX + 1);
  if (!body) throw fail('Type a message.');
  if (body.length > MESSAGE_MAX) throw fail(`Messages can be up to ${MESSAGE_MAX} characters.`);
  const r = await pool().query('INSERT INTO shop_order_messages (order_id, sender_id, body, created_at) VALUES ($1,$2,$3,$4) RETURNING id, created_at', [o.id, userId, body, now()]);
  return { id: r.rows[0].id, otherId: o.buyer_id === userId ? o.seller_id : o.buyer_id };
}

// ---------- Admin ----------
async function adminOverview() {
  const cats = (await pool().query("SELECT c.id, c.name, c.status, c.created_at, u.username FROM shop_categories c LEFT JOIN users u ON u.id = c.proposed_by WHERE c.status = 'pending' ORDER BY c.id")).rows;
  const counts = {};
  for (const c of cats) counts[c.id] = (await pool().query("SELECT count(*)::int AS n FROM shop_listings WHERE lower(proposed_category) = lower($1) AND status <> 'removed'", [c.name])).rows[0].n;
  const hidden = (await pool().query(`SELECT l.id, l.title, l.category, l.reports, l.report_hidden, l.admin_hidden, u.username FROM shop_listings l JOIN users u ON u.id = l.seller_id
    WHERE (l.report_hidden OR l.admin_hidden OR l.reports > 0) AND l.status <> 'removed' ORDER BY l.id DESC LIMIT 100`)).rows;
  const reps = (await pool().query(`SELECT r.*, s.username AS seller, rp.username AS reporter, s.shop_trusted, s.shop_suspended, s.shop_suspended_reason, s.is_banned, s.shop_warned_at
    FROM shop_seller_reports r JOIN users s ON s.id = r.seller_id JOIN users rp ON rp.id = r.reporter_id ORDER BY r.id DESC LIMIT 300`)).rows;
  const bySeller = new Map();
  for (const r of reps) {
    if (!bySeller.has(r.seller)) bySeller.set(r.seller, { username: r.seller, trusted: r.shop_trusted, suspended: r.shop_suspended, suspendedReason: r.shop_suspended_reason,
      banned: r.is_banned, warnedAt: r.shop_warned_at, open: 0, total: 0, reports: [] });
    const g = bySeller.get(r.seller);
    g.total += 1; if (r.status === 'open') g.open += 1;
    g.reports.push({ id: r.id, reporter: r.reporter, reason: r.reason, reasonText: SELLER_REPORT_REASONS[r.reason] || r.reason, details: r.details, orderId: r.order_id, listingId: r.listing_id, status: r.status, action: r.action, at: r.created_at });
  }
  const trusted = (await pool().query('SELECT username FROM users WHERE shop_trusted ORDER BY username')).rows.map((x) => x.username);
  const suspended = (await pool().query('SELECT username, shop_suspended_reason FROM users WHERE shop_suspended ORDER BY username')).rows;
  return { pendingCategories: cats.map((c) => ({ id: c.id, name: c.name, proposedBy: c.username, listings: counts[c.id], at: c.created_at })),
    listings: hidden.map((l) => ({ id: l.id, title: l.title, category: l.category, reports: l.reports, reportHidden: l.report_hidden, adminHidden: l.admin_hidden, seller: l.username })),
    sellerReports: [...bySeller.values()].sort((a, b) => b.open - a.open || b.total - a.total), trusted, suspended: suspended.map((x) => ({ username: x.username, reason: x.shop_suspended_reason })) };
}
async function decideCategory(id, approve) {
  return tx(async (client) => {
    const c = (await client.query("SELECT * FROM shop_categories WHERE id = $1 AND status = 'pending' FOR UPDATE", [id])).rows[0];
    if (!c) throw fail('No pending category with that id.', 404);
    await client.query('UPDATE shop_categories SET status = $2, decided_at = now() WHERE id = $1', [id, approve ? 'approved' : 'rejected']);
    // Approved: listings that proposed it move into it. Either way the proposal is cleared from those listings.
    const moved = await client.query(`UPDATE shop_listings SET category = CASE WHEN $2 THEN $3 ELSE category END, proposed_category = NULL
      WHERE lower(proposed_category) = lower($1)`, [c.name, !!approve, c.name]);
    return { id, name: c.name, status: approve ? 'approved' : 'rejected', listingsUpdated: moved.rowCount };
  });
}
async function adminSetListingHidden(id, hide) {
  const r = hide
    ? await pool().query('UPDATE shop_listings SET admin_hidden = TRUE WHERE id = $1', [id])
    : await pool().query('UPDATE shop_listings SET admin_hidden = FALSE, report_hidden = FALSE, reports = 0 WHERE id = $1', [id]);
  if (!r.rowCount) throw fail('Listing not found.', 404);
  if (!hide) await pool().query('DELETE FROM shop_reports WHERE listing_id = $1', [id]);
  return { id, hidden: !!hide };
}
// Hourly cleanup: uploads never attached to a listing after 24 hours.
async function sweepDraftMedia() {
  const r = await pool().query('DELETE FROM shop_media WHERE listing_id IS NULL AND created_at < $1', [new Date(clock.now() - 24 * 3600 * 1000)]);
  return r.rowCount;
}

module.exports = {
  clock, payments, CATEGORIES, ADULT, BANNED_CATEGORY, hideAdultListings, CONDITIONS, FEE_BPS, PRICE_MIN, PRICE_MAX, SHIP_MAX, QTY_MAX, BUY_QTY_MAX, MAX_PHOTOS, MAX_VIDEOS,
  TITLE_MAX, DESC_MAX, MAX_TAGS, TAG_MAX, LISTINGS_PER_DAY, REPORTS_TO_HIDE, CANCEL_AFTER_DAYS, BOARD_DAYS, TOP_BADGE_N, AWARD_TOKENS, INTL_COUNTRIES,
  SELLER_REPORT_REASONS, SELLER_REPORT_DETAILS_MAX, CARRIERS, PROHIBITED, AUTO_SUSPEND_BUYERS, AUTO_SUSPEND_DAYS, FAST_SHIP_DAYS, MESSAGE_MAX,
  feeBpsFor, computeAmounts, validateListing, allCategories, sellerRow, payoutsReady, setConnectId, updateConnectAccount,
  addMedia, addImportedImage, getMedia, deleteDraftMedia, createListing, updateListing, removeListing, myListings, getListing, getListingRow, isVisibleRow, browse,
  sellerByName, storefront, getTheme, saveTheme, resetTheme, setThemeImage, clearThemeImage, getThemeImage, sellerBadges, fastShipper, recordView,
  boardItems, boardSellers, board, awardWeek, runWeeklyAwards, reportListing, reportSeller, setSuspended, setTrusted, warnSeller, resolveReports,
  recordOrderFromSession, setOrderCharge, orderById, normalizeTracking, releasePayout, markShipped, buyerTrust, buyerReceived, trustedHandoff, buyerCancel,
  sellerRefund, retryPayout, retryPendingPayouts, markDisputed, disputeClosed, markRefundedExternally, listOrders, shapeOrder, orderMessages, sendOrderMessage,
  adminOverview, decideCategory, adminSetListingHidden, sweepDraftMedia, ORDER_REF, VISIBLE_SQL, LISTING_COLS, mediaFor, shapeListing, avatarOf, tx
};
