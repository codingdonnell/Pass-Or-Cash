// Self-serve advertising: anyone (no account needed) buys a sponsor banner at /advertise.
//   1. The advertiser picks a placement, package and start date, uploads a banner and pays with a normal platform Stripe
//      Checkout charge (not Connect).
//   2. The existing platform webhook (/api/stripe/webhook, checkout.session.completed with metadata.kind 'ad_request')
//      marks the request "Pending review" exactly once (status-guarded update, so replays do nothing).
//   3. Nothing runs until an admin approves it at /admin → Sponsors → Ad requests. Approve turns it into a sponsor banner
//      for the paid dates (if the start date already passed, it starts today and keeps its full length). Reject refunds the
//      full charge automatically.
//   4. The advertiser follows everything on a private status link (/advertise/status/:token): status, dates, impressions, clicks.
// Capacity: at most SLOTS_PER_DAY paid banners per placement per day (approved + pending + checkouts in progress).
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const ads = require('./ads');
const shop = require('./shop');
const media = require('./media');
const mailer = require('./mailer');
const { nyToday } = require('./challenges');

// ---------- Packages and limits (change here) ----------
const AD_PACKAGES = {
  week: { days: 7, cents: 10000, name: '7 days' },
  month: { days: 30, cents: 20000, name: '30 days' }
};
const SLOTS_PER_DAY = 3; // paid banners per placement per day
const BOOK_AHEAD_DAYS = 90; // latest start date, counted from today (New York)
const HOLD_MS = 35 * 60 * 1000; // a started checkout holds its spot this long (Stripe sessions expire after 30 min)
const CHECKOUT_EXPIRES_S = 31 * 60;
const HEADLINE_MIN = 3, HEADLINE_MAX = 80, BUSINESS_MIN = 2, BUSINESS_MAX = 80, EMAIL_MAX = 254, REASON_MAX = 500;
const RECOMMENDED_SIZE = '1200×300 px (4:1, wide)';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || process.env.MAIL_REPLY_TO || 'codingdonnell@gmail.com';
const PER_IP_PER_HOUR = 20, PER_EMAIL_PER_HOUR = 6;

const pool = () => db.pool;
const now = () => new Date(shop.clock.now());
const DAY_MS = 24 * 3600 * 1000;
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
const money = (c) => '$' + (c / 100).toFixed(2).replace(/\.00$/, '');
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

// ---------- Dates (YYYY-MM-DD, New York calendar days) ----------
function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS).toISOString().slice(0, 10);
}
function dayList(a, b) { const out = []; for (let d = a; d <= b; d = addDays(d, 1)) out.push(d); return out; }
const today = () => nyToday(now());
function prettyDay(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

// ---------- Capacity ----------
// day → number of paid banners booked on that day for the placement. Counts approved paid banners (their live dates),
// paid requests awaiting review, and checkouts started in the last HOLD_MS. excludeId skips one request (re-checks).
async function bookedDays(placement, from, to, { approvedOnly = false, excludeId = 0 } = {}) {
  const counts = {};
  const add = (a, b) => { for (const d of dayList(a < from ? from : a, b > to ? to : b)) counts[d] = (counts[d] || 0) + 1; };
  const appr = await pool().query(`SELECT b.start_day, b.end_day FROM ad_requests r JOIN sponsor_banners b ON b.id = r.banner_id
    WHERE r.status = 'approved' AND r.id <> $4 AND b.placement = $1 AND b.enabled AND b.start_day <= $3 AND b.end_day >= $2`, [placement, from, to, excludeId]);
  for (const r of appr.rows) add(r.start_day, r.end_day);
  if (!approvedOnly) {
    const holdSince = new Date(now().getTime() - HOLD_MS);
    const open = await pool().query(`SELECT start_day, end_day FROM ad_requests WHERE placement = $1 AND id <> $5 AND start_day <= $3 AND end_day >= $2
      AND (status = 'pending' OR (status = 'awaiting_payment' AND created_at > $4))`, [placement, from, to, holdSince, excludeId]);
    for (const r of open.rows) add(r.start_day, r.end_day);
  }
  return counts;
}
async function fullDays(placement, from, to, opts) {
  const c = await bookedDays(placement, from, to, opts);
  return Object.keys(c).filter((d) => c[d] >= SLOTS_PER_DAY).sort();
}
async function availability() {
  const from = addDays(today(), 1), to = addDays(today(), BOOK_AHEAD_DAYS + 30);
  const out = {};
  for (const p of Object.keys(ads.SPONSOR_PLACEMENTS)) out[p] = await bookedDays(p, from, to);
  return out;
}

// ---------- Live stats: approximate weekly views per placement ----------
// sponsor_events counts one impression per viewer per New York day, so this is "daily unique viewers, summed over 7 days".
async function weeklyViews() {
  const since = addDays(today(), -6);
  const r = await pool().query(`SELECT b.placement, count(*)::int AS n FROM sponsor_events e JOIN sponsor_banners b ON b.id = e.banner_id
    WHERE e.kind = 'imp' AND e.ny_day >= $1 AND e.ny_day <= $2 GROUP BY b.placement`, [since, today()]);
  const out = {};
  for (const x of r.rows) if (x.n > 0) out[x.placement] = x.n;
  return out;
}

// ---------- Validation ----------
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max + 1);
function validEmail(raw) {
  const s = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!s || s.length > EMAIL_MAX || !/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/.test(s)) throw fail('Enter a valid contact email.');
  return s;
}
function decodeImage(raw) {
  const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=\s]+)$/.exec(String(raw || ''));
  if (!m) throw fail('Upload your banner image (JPG, PNG or WebP).');
  const buf = Buffer.from(m[1], 'base64');
  if (!buf.length) throw fail('Upload your banner image (JPG, PNG or WebP).');
  if (buf.length > ads.BANNER_MAX_BYTES) throw fail('Banner images must be 2 MB or smaller.', 413);
  const t = media.sniff(buf);
  if (!t || !['image/jpeg', 'image/png', 'image/webp'].includes(t.mime)) throw fail('Use a JPG, PNG or WebP image.');
  let data;
  try { data = media.stripMetadata(buf, t.mime); } catch (e) { throw fail(e.message); }
  return { data, mime: t.mime };
}
function validateRequest(input) {
  const placement = String(input.placement || '');
  if (!ads.SPONSOR_PLACEMENTS[placement]) throw fail('Pick a placement: Shop, Home page or Live page.');
  const pkgId = String(input.package || '');
  const pkg = AD_PACKAGES[pkgId];
  if (!pkg) throw fail('Pick a package.');
  const s = String(input.startDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || addDays(s, 0) !== s) throw fail('Pick a real start date.');
  const min = addDays(today(), 1), max = addDays(today(), BOOK_AHEAD_DAYS);
  if (s < min) throw fail('The start date must be tomorrow or later (New York time).');
  if (s > max) throw fail(`Start dates can be booked up to ${BOOK_AHEAD_DAYS} days ahead.`);
  const headline = clean(input.headline, HEADLINE_MAX);
  if (headline.length < HEADLINE_MIN || headline.length > HEADLINE_MAX) throw fail(`The headline / alt text must be ${HEADLINE_MIN}–${HEADLINE_MAX} characters.`);
  const url = ads.validUrl(input.url);
  const business = clean(input.business, BUSINESS_MAX);
  if (business.length < BUSINESS_MIN || business.length > BUSINESS_MAX) throw fail(`Enter your business name (${BUSINESS_MIN}–${BUSINESS_MAX} characters).`);
  const email = validEmail(input.email);
  if (input.agree !== true) throw fail('Please confirm your ad follows the advertising rules.');
  return { placement, pkgId, pkg, startDay: s, endDay: addDays(s, pkg.days - 1), headline, url, business, email };
}

// ---------- Checkout ----------
async function createCheckout(input, { client, PUBLIC_URL }, { userId = null, beforeSession = null } = {}) {
  const v = validateRequest(input || {});
  const img = decodeImage(input.image);
  const full = await fullDays(v.placement, v.startDay, v.endDay);
  if (full.length) throw fail(`${ads.SPONSOR_PLACEMENTS[v.placement]} is full on ${full.slice(0, 5).map(prettyDay).join(', ')}${full.length > 5 ? '…' : ''}. Pick another start date or placement.`, 409);
  // Required checkbox (consent.js), checked after validation and recorded before any payment session exists.
  if (beforeSession) await beforeSession(v);
  // Unpaid requests older than 2 days can't be paid any more (the Checkout Session expired): drop them and their images.
  await pool().query("DELETE FROM ad_requests WHERE status = 'awaiting_payment' AND created_at < $1", [new Date(now().getTime() - 2 * DAY_MS)]);
  const token = crypto.randomBytes(24).toString('base64url');
  const ins = await pool().query(`INSERT INTO ad_requests (token, status, user_id, business, email, headline, url, placement, package, days, amount_cents,
      start_day, end_day, image, image_mime, created_at) VALUES ($1,'awaiting_payment',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
  [token, userId, v.business, v.email, v.headline, v.url, v.placement, v.pkgId, v.pkg.days, v.pkg.cents, v.startDay, v.endDay, img.data, img.mime, now()]);
  const id = ins.rows[0].id;
  const placeName = ads.SPONSOR_PLACEMENTS[v.placement];
  const md = { kind: 'ad_request', adRequestId: String(id), placement: v.placement, package: v.pkgId, days: String(v.pkg.days), cents: String(v.pkg.cents), startDay: v.startDay };
  let session;
  try {
    session = await client.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: v.pkg.cents,
        product_data: { name: `Pass or Cash sponsored banner · ${placeName} · ${v.pkg.name}`,
          description: `Starts ${prettyDay(v.startDay)}. Reviewed before it runs; full refund if not approved.` } } }],
      customer_email: v.email,
      payment_intent_data: { description: `Pass or Cash sponsored banner #${id} (${v.business.slice(0, 60)})`, metadata: md },
      metadata: md,
      client_reference_id: userId ? String(userId) : undefined,
      expires_at: Math.floor(now().getTime() / 1000) + CHECKOUT_EXPIRES_S,
      success_url: `${PUBLIC_URL}/advertise/status/${token}?ad=paid`,
      cancel_url: `${PUBLIC_URL}/advertise?ad=canceled`
    });
  } catch (e) {
    await pool().query('DELETE FROM ad_requests WHERE id = $1', [id]);
    throw e;
  }
  await pool().query('UPDATE ad_requests SET stripe_session_id = $2 WHERE id = $1', [id, session.id]);
  return { id, token, url: session.url };
}

// ---------- Emails (Resend, only when configured; never block or fail the caller) ----------
const statusLink = (r, PUBLIC_URL) => `${PUBLIC_URL}/advertise/status/${r.token}`;
function mail(msg) {
  if (!mailer.enabled) { console.log(JSON.stringify({ event: 'ad-mail-skipped', reason: 'RESEND_API_KEY missing', subject: msg.subject })); return Promise.resolve({ sent: false }); }
  return Promise.resolve().then(() => mailer.send(msg)).catch((e) => { console.error('ad mail failed:', e.message); return { sent: false }; });
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function adSummary(r) {
  const start = r.run_start || r.start_day, end = r.run_end || r.end_day;
  return `${ads.SPONSOR_PLACEMENTS[r.placement] || r.placement} · ${AD_PACKAGES[r.package]?.name || r.days + ' days'} · ${prettyDay(start)} – ${prettyDay(end)}`;
}
function sendPaidEmails(r, PUBLIC_URL) {
  const link = statusLink(r, PUBLIC_URL);
  const sum = adSummary(r);
  return Promise.all([
    mail({ to: r.email, replyTo: ADMIN_EMAIL, subject: 'Your Pass or Cash ad is pending review',
      text: `Hi ${r.business},\n\nThanks for advertising on Pass or Cash. We received your payment of ${money(r.amount_cents)}.\n\nAd: “${r.headline}”\n${sum}\n\nYour ad is now pending review and won't run until we approve it. If we can't approve it, you get a full refund automatically.\n\nTrack it here (keep this link private): ${link}\n\nAncient Intelligenz LLC\n`,
      html: `<p>Hi ${esc(r.business)},</p><p>Thanks for advertising on Pass or Cash. We received your payment of <b>${money(r.amount_cents)}</b>.</p><p>Ad: “${esc(r.headline)}”<br>${esc(sum)}</p><p>Your ad is now <b>pending review</b> and won't run until we approve it. If we can't approve it, you get a full refund automatically.</p><p><a href="${esc(link)}">Track your ad</a> (keep this link private).</p><p>Ancient Intelligenz LLC</p>` }),
    mail({ to: ADMIN_EMAIL, subject: `New ad request #${r.id}: ${r.business} (${money(r.amount_cents)})`,
      text: `New paid ad request #${r.id} is waiting for review.\n\nBusiness: ${r.business}\nEmail: ${r.email}\nHeadline: ${r.headline}\nLink: ${r.url}\n${sum}\nPaid: ${money(r.amount_cents)}\n\nReview: ${PUBLIC_URL}/admin#ad-requests\n` })
  ]);
}
function sendApprovedEmail(r, PUBLIC_URL) {
  const link = statusLink(r, PUBLIC_URL);
  const sum = adSummary(r);
  return mail({ to: r.email, replyTo: ADMIN_EMAIL, subject: 'Your Pass or Cash ad is approved',
    text: `Hi ${r.business},\n\nGood news: your ad “${r.headline}” is approved.\n${sum}\n\nIt runs labeled “Sponsored”. See impressions and clicks here: ${link}\n\nAncient Intelligenz LLC\n`,
    html: `<p>Hi ${esc(r.business)},</p><p>Good news: your ad “${esc(r.headline)}” is <b>approved</b>.<br>${esc(sum)}</p><p>It runs labeled “Sponsored”. <a href="${esc(link)}">See impressions and clicks</a>.</p><p>Ancient Intelligenz LLC</p>` });
}
function sendRejectedEmail(r, PUBLIC_URL, refunded) {
  const link = statusLink(r, PUBLIC_URL);
  const ref = refunded ? `A full refund of ${money(r.amount_cents)} has been issued to your card (it can take 5–10 business days to show).` : `A full refund of ${money(r.amount_cents)} is being issued to your card.`;
  return mail({ to: r.email, replyTo: ADMIN_EMAIL, subject: 'Your Pass or Cash ad was not approved',
    text: `Hi ${r.business},\n\nSorry, we couldn't approve your ad “${r.headline}”.\nReason: ${r.reject_reason || 'It does not meet our advertising rules.'}\n\n${ref}\n\nStatus: ${link}\nYou're welcome to submit a new ad that follows the rules: ${PUBLIC_URL}/advertise\n\nAncient Intelligenz LLC\n`,
    html: `<p>Hi ${esc(r.business)},</p><p>Sorry, we couldn't approve your ad “${esc(r.headline)}”.<br>Reason: ${esc(r.reject_reason || 'It does not meet our advertising rules.')}</p><p>${esc(ref)}</p><p><a href="${esc(link)}">Status</a> · You're welcome to <a href="${esc(PUBLIC_URL)}/advertise">submit a new ad</a> that follows the rules.</p><p>Ancient Intelligenz LLC</p>` });
}

// ---------- Webhook (checkout.session.completed kind 'ad_request'; charge.refunded) ----------
const idOf = (v) => (v && typeof v === 'object' ? v.id : v) || null;
async function handleEvent(event, { PUBLIC_URL = 'https://passorcash.com' } = {}) {
  const obj = event.data.object;
  if (event.type === 'checkout.session.completed') {
    if (obj.metadata?.kind !== 'ad_request') return null;
    if (obj.payment_status !== 'paid') return 'ad request: not paid';
    const id = parseInt(obj.metadata.adRequestId, 10) || 0;
    // Status-guarded: only the first delivery moves awaiting_payment → pending (replays and retries do nothing).
    const r = await pool().query(`UPDATE ad_requests SET status = 'pending', paid_at = $3, payment_intent = $4, amount_cents = $5, stripe_session_id = $2
      WHERE id = $1 AND status = 'awaiting_payment' AND (stripe_session_id IS NULL OR stripe_session_id = $2)
      RETURNING id, token, business, email, headline, url, placement, package, days, amount_cents, start_day, end_day`,
    [id, obj.id, now(), idOf(obj.payment_intent), Number.isInteger(obj.amount_total) ? obj.amount_total : parseInt(obj.metadata.cents, 10) || 0]);
    if (!r.rows.length) {
      const ex = await pool().query('SELECT status FROM ad_requests WHERE id = $1', [id]);
      if (!ex.rows.length) console.error(JSON.stringify({ event: 'ad-request-paid-but-missing-refund-by-hand', id, session: obj.id }));
      return ex.rows.length ? 'ad request: duplicate' : 'ad request: unknown';
    }
    const row = r.rows[0];
    sendPaidEmails(row, PUBLIC_URL);
    return `ad request ${row.id} pending review`;
  }
  if (event.type === 'charge.refunded') {
    if (!obj.refunded) return null;
    const pi = idOf(obj.payment_intent);
    if (!pi) return null;
    const r = await pool().query('SELECT id, status, banner_id FROM ad_requests WHERE payment_intent = $1', [pi]);
    if (!r.rows.length) return null;
    const a = r.rows[0];
    await pool().query('UPDATE ad_requests SET refunded_at = COALESCE(refunded_at, $2) WHERE id = $1', [a.id, now()]);
    // Refunded from the Stripe dashboard: a pending request is closed, an approved banner stops running.
    if (a.status === 'pending') await pool().query("UPDATE ad_requests SET status = 'rejected', reject_reason = 'Refunded', reviewed_at = $2 WHERE id = $1 AND status = 'pending'", [a.id, now()]);
    if (a.status === 'approved' && a.banner_id) await pool().query('UPDATE sponsor_banners SET enabled = FALSE WHERE id = $1', [a.banner_id]);
    return `ad request ${a.id} refunded`;
  }
  return null;
}

// ---------- Admin review ----------
async function requestRow(id) {
  return (await pool().query(`SELECT id, token, status, user_id, business, email, headline, url, placement, package, days, amount_cents, start_day, end_day,
    image_mime, stripe_session_id, payment_intent, paid_at, reviewed_at, reject_reason, refund_id, refund_error, refunded_at, banner_id, created_at
    FROM ad_requests WHERE id = $1`, [id])).rows[0] || null;
}
async function approve(id, { PUBLIC_URL }) {
  const r = await requestRow(id);
  if (!r) throw fail('Ad request not found.', 404);
  if (r.status !== 'pending') throw fail(`This request is ${r.status.replace('_', ' ')}, not pending.`, 409);
  // Paid dates; if the start already passed, start today and keep the full length.
  const t = today();
  const runStart = r.start_day < t ? t : r.start_day;
  const runEnd = addDays(runStart, r.days - 1);
  const full = await fullDays(r.placement, runStart, runEnd, { approvedOnly: true, excludeId: r.id });
  if (full.length) throw fail(`${ads.SPONSOR_PLACEMENTS[r.placement]} already has ${SLOTS_PER_DAY} approved paid banners on ${full.slice(0, 5).map(prettyDay).join(', ')}. Reject this one to refund it.`, 409);
  const claim = await pool().query("UPDATE ad_requests SET status = 'approving' WHERE id = $1 AND status = 'pending'", [id]);
  if (!claim.rowCount) throw fail('This request was just handled by someone else.', 409);
  try {
    const v = ads.validateBanner({ alt: r.headline, url: r.url, placement: r.placement, startDate: runStart, endDate: runEnd, enabled: true });
    const img = (await pool().query('SELECT image FROM ad_requests WHERE id = $1', [id])).rows[0].image;
    const b = await pool().query(`INSERT INTO sponsor_banners (alt, url, placement, start_day, end_day, starts_at, ends_at, enabled, created_at, image, image_mime, image_ver)
      VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8,$9,$10,1) RETURNING id`, [v.alt, v.url, v.placement, v.startDay, v.endDay, v.startsAt, v.endsAt, now(), img, r.image_mime]);
    await pool().query("UPDATE ad_requests SET status = 'approved', banner_id = $2, reviewed_at = $3 WHERE id = $1", [id, b.rows[0].id, now()]);
    const row = { ...r, run_start: runStart, run_end: runEnd };
    sendApprovedEmail(row, PUBLIC_URL);
    return { ok: true, bannerId: b.rows[0].id, startDate: runStart, endDate: runEnd };
  } catch (e) {
    await pool().query("UPDATE ad_requests SET status = 'pending' WHERE id = $1 AND status = 'approving'", [id]);
    throw e;
  }
}
// Reject + automatic full refund. Calling it again on a rejected request whose refund failed retries the refund.
async function reject(id, reasonRaw, { client, PUBLIC_URL }) {
  const r = await requestRow(id);
  if (!r) throw fail('Ad request not found.', 404);
  const retry = r.status === 'rejected' && !r.refunded_at;
  if (r.status !== 'pending' && !retry) throw fail(`This request is ${r.status.replace('_', ' ')}${r.status === 'rejected' ? ' and already refunded' : ''}.`, 409);
  let reason = r.reject_reason;
  if (!retry) {
    reason = clean(reasonRaw, REASON_MAX);
    if (reason.length < 3) throw fail('Give the advertiser a short reason (3+ characters).');
    const claim = await pool().query("UPDATE ad_requests SET status = 'rejected', reject_reason = $2, reviewed_at = $3 WHERE id = $1 AND status = 'pending'", [id, reason, now()]);
    if (!claim.rowCount) throw fail('This request was just handled by someone else.', 409);
  }
  let refunded = false, refundError = null;
  if (!r.payment_intent) refundError = 'No payment on file to refund.';
  else {
    try {
      const ref = await client.refunds.create({ payment_intent: r.payment_intent, reason: 'requested_by_customer', metadata: { adRequestId: String(id) } },
        { idempotencyKey: `ad-request-refund-${id}` });
      await pool().query('UPDATE ad_requests SET refund_id = $2, refund_error = NULL, refunded_at = COALESCE(refunded_at, $3) WHERE id = $1', [id, ref.id, now()]);
      refunded = true;
    } catch (e) {
      refundError = String(e.message || 'Refund failed').slice(0, 300);
      console.error(JSON.stringify({ event: 'ad-request-refund-failed', id, error: refundError }));
    }
  }
  if (refundError) await pool().query('UPDATE ad_requests SET refund_error = $2 WHERE id = $1', [id, refundError]);
  if (!retry || refunded) sendRejectedEmail({ ...r, reject_reason: reason }, PUBLIC_URL, refunded);
  if (refundError) throw fail(`Rejected, but the refund did not go through: ${refundError} Press “Retry refund”, or refund it in the Stripe dashboard.`, 502);
  return { ok: true, refunded: true };
}
async function listRequests() {
  const r = await pool().query(`SELECT r.id, r.status, r.business, r.email, r.headline, r.url, r.placement, r.package, r.days, r.amount_cents, r.start_day, r.end_day,
      r.paid_at, r.reviewed_at, r.reject_reason, r.refund_error, r.refunded_at, r.banner_id, r.payment_intent, r.created_at,
      b.start_day AS run_start, b.end_day AS run_end, b.impressions, b.clicks
    FROM ad_requests r LEFT JOIN sponsor_banners b ON b.id = r.banner_id WHERE r.status <> 'awaiting_payment' ORDER BY r.id DESC LIMIT 200`);
  const order = { pending: 0, approving: 0, rejected: 1, approved: 1 };
  return r.rows.sort((a, b) => (order[a.status] - order[b.status]) || b.id - a.id).map((x) => ({
    id: x.id, status: x.status, business: x.business, email: x.email, headline: x.headline, url: x.url, placement: x.placement,
    placementName: ads.SPONSOR_PLACEMENTS[x.placement] || x.placement, packageName: AD_PACKAGES[x.package]?.name || `${x.days} days`, days: x.days,
    amountCents: x.amount_cents, startDate: x.start_day, endDate: x.end_day, runStart: x.run_start || null, runEnd: x.run_end || null,
    paidAt: x.paid_at, reviewedAt: x.reviewed_at, rejectReason: x.reject_reason, refundError: x.refund_error, refunded: !!x.refunded_at,
    bannerId: x.banner_id, paymentIntent: x.payment_intent, impressions: x.impressions || 0, clicks: x.clicks || 0,
    imageUrl: `/api/admin/ad-requests/${x.id}/image`
  }));
}

// ---------- Advertiser status page ----------
async function statusFor(token) {
  if (!TOKEN_RE.test(String(token || ''))) return null;
  const r = (await pool().query(`SELECT r.*, b.start_day AS run_start, b.end_day AS run_end, b.starts_at, b.ends_at, b.enabled, b.impressions, b.clicks, b.id AS b_id
    FROM ad_requests r LEFT JOIN sponsor_banners b ON b.id = r.banner_id WHERE r.token = $1`, [token])).rows[0];
  if (!r) return null;
  const t = now();
  let state = r.status, label;
  if (r.status === 'awaiting_payment') label = 'Waiting for payment';
  else if (r.status === 'pending' || r.status === 'approving') { state = 'pending'; label = 'Pending review'; }
  else if (r.status === 'rejected') label = 'Not approved';
  else if (!r.b_id) { state = 'removed'; label = 'Removed'; }
  else if (!r.enabled) { state = 'paused'; label = r.refunded_at ? 'Stopped (refunded)' : 'Paused'; }
  else if (new Date(r.starts_at) > t) { state = 'scheduled'; label = 'Approved · scheduled'; }
  else if (new Date(r.ends_at) <= t) { state = 'ended'; label = 'Finished'; }
  else { state = 'running'; label = 'Running now'; }
  return {
    state, label, business: r.business, headline: r.headline, url: r.url, placement: r.placement, placementName: ads.SPONSOR_PLACEMENTS[r.placement] || r.placement,
    packageName: AD_PACKAGES[r.package]?.name || `${r.days} days`, days: r.days, amountCents: r.amount_cents,
    startDate: r.run_start || r.start_day, endDate: r.run_end || r.end_day, requestedStart: r.start_day,
    impressions: r.impressions || 0, clicks: r.clicks || 0, rejectReason: r.status === 'rejected' ? r.reject_reason : null,
    refunded: !!r.refunded_at, paidAt: r.paid_at, imageUrl: `/api/advertise/status/${token}/image`
  };
}

// ---------- Public info for the /advertise page ----------
async function info({ enabled, user }) {
  const views = enabled ? await weeklyViews() : {};
  return {
    enabled,
    packages: Object.entries(AD_PACKAGES).map(([id, p]) => ({ id, ...p })),
    placements: Object.entries(ads.SPONSOR_PLACEMENTS).map(([id, name]) => ({ id, name, weeklyViews: views[id] || null })),
    slotsPerDay: SLOTS_PER_DAY,
    minStart: addDays(today(), 1),
    maxStart: addDays(today(), BOOK_AHEAD_DAYS),
    booked: enabled ? await availability() : {},
    image: { maxBytes: ads.BANNER_MAX_BYTES, types: ['image/jpeg', 'image/png', 'image/webp'], recommended: RECOMMENDED_SIZE },
    headlineMax: HEADLINE_MAX,
    prefill: user ? { email: user.email || '', username: user.username } : null
  };
}

// ---------- Routes ----------
// Call BEFORE app.use(express.json()): the checkout body carries the banner image (base64), bigger than the 100 KB default.
function mountEarly(app) {
  const big = express.json({ limit: '3mb' });
  app.post('/api/advertise/checkout', (req, res, next) => big(req, res, (err) => (err
    ? res.status(err.type === 'entity.too.large' ? 413 : 400).json({ error: err.type === 'entity.too.large' ? 'Banner images must be 2 MB or smaller.' : 'Bad request.' })
    : next())));
}
function mount(app, { db: database, requireAdmin, viewer, limited, stripePay, clientIp }) {
  const needDb = (req, res, next) => (database.enabled ? next() : res.status(503).json({ error: 'Advertising opens soon.' }));
  const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
      if (!e.status) console.error('advertise error:', req.method, req.path, e.type || '', e.message);
      res.status(e.status || 502).json({ error: e.status ? e.message : 'Something went wrong. Please try again.', ...(e.status && e.extra ? e.extra : {}) });
    }
  };
  const noStore = (res) => res.setHeader('Cache-Control', 'private, no-store');
  const enabled = () => !!(stripePay.enabled && database.enabled);
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const cfg = () => stripePay.config();

  app.get('/api/advertise/info', async (req, res) => {
    noStore(res);
    try {
      res.json(await info({ enabled: enabled(), user: database.enabled ? await viewer(req) : null }));
    } catch (e) { console.error('advertise info failed:', e.message); res.json({ enabled: false }); }
  });
  app.post('/api/advertise/checkout', needDb, wrap(async (req, res) => {
    if (!enabled()) throw fail('Advertising opens soon.', 503);
    if (limited('adv-ip:' + clientIp(req), PER_IP_PER_HOUR, 60 * 60 * 1000)) throw fail('Too many ad submissions from here. Try again in an hour.', 429);
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (email && limited('adv-email:' + email, PER_EMAIL_PER_HOUR, 60 * 60 * 1000)) throw fail('Too many ad submissions for this email. Try again in an hour.', 429);
    const user = await viewer(req);
    const r = await createCheckout(req.body || {}, cfg(), { userId: user ? user.id : null,
      beforeSession: (v) => require('./consent').requireConsent(req, 'ad', { userId: user ? user.id : null, email: v.email, detail: `${v.placement} ${v.pkgId}` }) });
    res.json({ url: r.url });
  }));
  app.get('/api/advertise/status/:token', needDb, wrap(async (req, res) => {
    noStore(res); res.setHeader('Referrer-Policy', 'no-referrer');
    if (limited('adv-status:' + clientIp(req), 300, 60 * 60 * 1000)) throw fail('Slow down a little.', 429);
    const s = await statusFor(req.params.token);
    if (!s) throw fail('We couldn’t find that ad. Check the link in your email.', 404);
    res.json(s);
  }));
  app.get('/api/advertise/status/:token/image', needDb, async (req, res) => {
    if (!TOKEN_RE.test(req.params.token)) return res.status(404).end();
    const r = (await pool().query('SELECT image, image_mime FROM ad_requests WHERE token = $1', [req.params.token]).catch(() => ({ rows: [] }))).rows[0];
    if (!r || !r.image) return res.status(404).end();
    media.sendBytes(req, res, r.image, r.image_mime, 'private, max-age=300');
  });

  // Admin: /admin → Sponsors → Ad requests
  app.get('/api/admin/ad-requests', needDb, requireAdmin, wrap(async (req, res) => {
    noStore(res);
    res.json({ enabled: enabled(), requests: await listRequests(), slotsPerDay: SLOTS_PER_DAY, packages: AD_PACKAGES });
  }));
  app.get('/api/admin/ad-requests/:id(\\d+)/image', needDb, requireAdmin, async (req, res) => {
    const r = (await pool().query('SELECT image, image_mime FROM ad_requests WHERE id = $1', [id(req)]).catch(() => ({ rows: [] }))).rows[0];
    if (!r || !r.image) return res.status(404).end();
    media.sendBytes(req, res, r.image, r.image_mime, 'private, no-store');
  });
  app.post('/api/admin/ad-requests/:id(\\d+)/approve', needDb, requireAdmin, wrap(async (req, res) => res.json(await approve(id(req), cfg()))));
  app.post('/api/admin/ad-requests/:id(\\d+)/reject', needDb, requireAdmin, wrap(async (req, res) => {
    if (!stripePay.enabled) throw fail('Stripe is not configured, so the refund can’t be issued.', 503);
    res.json(await reject(id(req), req.body?.reason, cfg()));
  }));
}

module.exports = {
  AD_PACKAGES, SLOTS_PER_DAY, BOOK_AHEAD_DAYS, HOLD_MS, RECOMMENDED_SIZE, addDays,
  bookedDays, fullDays, availability, weeklyViews, validateRequest, createCheckout, handleEvent, approve, reject, listRequests, statusFor, info,
  mountEarly, mount
};
