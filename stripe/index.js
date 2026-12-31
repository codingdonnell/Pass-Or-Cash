// Stripe payments for Pass or Cash: client + config, and the one place server.js mounts from.
// If STRIPE_SECRET_KEY is missing (or the stripe package is not installed) payments stay off:
// buttons show "coming soon" and the payment endpoints answer 503, so the site never breaks.
let Stripe = null;
try { Stripe = require('stripe'); } catch (e) { console.warn('stripe package not installed; payments disabled'); }

const SECRET_KEY = process.env.STRIPE_SECRET_KEY || '';
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
const CONNECT_WEBHOOK_SECRET = process.env.STRIPE_CONNECT_WEBHOOK_SECRET || ''; // Connect endpoint (account.updated)
const PUBLIC_URL = (process.env.PUBLIC_URL || 'https://passorcash.com').replace(/\/+$/, '');

const client = Stripe && SECRET_KEY ? new Stripe(SECRET_KEY) : null;
const enabled = !!client;

const PRICES = {
  joinCents: 1000, // charged today: first 30 days + 50 tokens
  reinstateCents: 4000, // banned account comeback, charged today: first 30 days, starts at 0 tokens
  monthlyCents: 199, // recurring membership, first charged on day 30 (billing cycle anchored 30 days out; not a trial)
  firstPeriodDays: 30,
  packs: { 15: { cents: 300, tokens: 15 }, 100: { cents: 1000, tokens: 100 } },
  pack15DailyLimit: 2 // the $3 / 15-token pack: at most 2 per user per rolling 24 hours
};

function config() { return { enabled, client, WEBHOOK_SECRET, CONNECT_WEBHOOK_SECRET, PUBLIC_URL, PRICES }; }

// Mount on the Express app. Call BEFORE app.use(express.json()) so the webhook gets the raw body.
function mount(app, deps) {
  require('./webhook').mount(app, { ...deps, stripe: config() });
}
// Checkout routes need express.json() and the session helpers; mount after the JSON parser.
function mountCheckout(app, deps) {
  require('./checkout').mount(app, { ...deps, stripe: config() });
  require('../gifts').mount(app, { ...deps, stripe: config() });
}
// Marketplace payments (Connect onboarding, Buy now). Needs express.json(); deps add limited + isMember.
function mountShop(app, deps) {
  require('./shop').mount(app, { ...deps, stripe: config() });
}

module.exports = { enabled, client, PUBLIC_URL, PRICES, config, mount, mountCheckout, mountShop,
  sellingOpen: () => require('./shop').sellingOpen(config()),
  store: require('./store'), notifyReferral: (...a) => require('./webhook').notifyReferral(...a) };
