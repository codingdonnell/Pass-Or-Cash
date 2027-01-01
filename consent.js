// Checkout consent (compliance, 2026-12-31).
// Every paid button (join, token packs, gift packs, boosts, ads, reinstatement) shows an unticked, required checkbox
// with the text below. The browser sends { consent: true, consentVersion } with the checkout request; the server
// refuses to start a checkout without it and stores one row per agreement in checkout_consents (user, product, the
// exact text shown, its version, time, IP, user agent). Rows are kept at least 3 years (California ARL §17602);
// nothing in the app deletes them, account deletion included.
const db = require('./db');

const VERSION = '2026-12-31b'; // b: mainstream price wording (Job 3)
// Merchant line shown next to every checkout button (Visa Core Rules §5.8.4.1: merchant country on the checkout screen).
const SUPPORT_EMAIL = 'support@passorcash.com';
const SUPPORT_PHONE = '(434) 347-9316';
const MERCHANT_LINE = `Merchant: Ancient Intelligenz LLC · Danville, Virginia, United States · ${SUPPORT_EMAIL} · Phone: ${SUPPORT_PHONE}`;

const TERMS = 'I agree to the Terms and Refund Policy.';
const TEXTS = {
  join: `${TERMS} I understand Membership is $10 today for my first month, then $1.99/month starting 30 days from today. It renews automatically until I cancel, and I can cancel anytime in Settings.`,
  reinstate: `${TERMS} I understand the $40 account restoration fee is one-time and non-refundable once my account is restored. It includes my first month of Membership, then $1.99/month starting 30 days from today; it renews automatically until I cancel, and I can cancel anytime in Settings.`,
  tokens: `${TERMS} Tokens are used for items and features in Pass or Cash and have no cash value. Unused tokens can be refunded within 14 days. This is a one-time purchase, not a subscription.`,
  gift: `${TERMS} I'm buying a one-time token pack as a gift for a friend. Gifted tokens are used for items and features in Pass or Cash, have no cash value, can't be transferred again, and are removed if the payment is refunded or charged back.`,
  boost: `${TERMS} This is a one-time payment to promote my listing or shop for the length shown; it does not renew.`,
  ad: `${TERMS} This is a one-time payment to promote my ad in the banner placement shown. My ad is reviewed before it runs and fully refunded if it isn't approved; once it runs, refunds are at Pass or Cash's discretion.`
};

const version = (product) => `${product}-${VERSION}`;
function texts() { return { version: VERSION, merchant: MERCHANT_LINE, texts: TEXTS }; }

const fail = (msg, status, extra) => Object.assign(new Error(msg), { status, extra });

// Throws (400, consentRequired) unless the request carries the ticked box for this product. On success, stores the
// consent and returns its row id. Call it after the route's own checks, right before the checkout session is made.
async function requireConsent(req, product, { userId = null, email = null, detail = null } = {}) {
  const text = TEXTS[product];
  if (!text) throw new Error('unknown consent product ' + product);
  const b = req.body || {};
  if (b.consent !== true) {
    throw fail('Please tick the box to agree to the Terms and Refund Policy (and the renewal terms shown) before checkout.', 400,
      { consentRequired: true, product, consentText: text, consentVersion: VERSION, merchant: MERCHANT_LINE });
  }
  if (b.consentVersion != null && String(b.consentVersion) !== VERSION) {
    throw fail('Our checkout terms were updated. Reload the page, read the new text and tick the box again.', 409,
      { consentRequired: true, product, consentText: text, consentVersion: VERSION, merchant: MERCHANT_LINE });
  }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || null;
  const r = await db.pool.query(
    `INSERT INTO checkout_consents (user_id, email, product, detail, text_version, consent_text, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [userId, email ? String(email).slice(0, 254) : null, product, detail ? String(detail).slice(0, 200) : null, version(product), text,
      ip ? String(ip).slice(0, 64) : null, String(req.headers['user-agent'] || '').slice(0, 300) || null]);
  return r.rows[0].id;
}

// Express helper: sends the 4xx body when consent is missing. Returns true when the route may go on.
async function check(req, res, product, opts) {
  try { await requireConsent(req, product, opts); return true; } catch (e) {
    if (!e.status) throw e;
    res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    return false;
  }
}

async function forUser(userId) {
  const r = await db.pool.query('SELECT id, product, detail, text_version, consent_text, ip, created_at FROM checkout_consents WHERE user_id = $1 ORDER BY id DESC LIMIT 200', [userId]);
  return r.rows;
}

module.exports = { VERSION, TEXTS, MERCHANT_LINE, SUPPORT_EMAIL, SUPPORT_PHONE, texts, requireConsent, check, forUser };
