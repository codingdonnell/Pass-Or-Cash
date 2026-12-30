# Stripe payments

All server-side Stripe code lives in this folder. `server.js` only calls `stripePay.mount(app, ...)` (webhook,
before `express.json()`) and `stripePay.mountCheckout(app, ...)` (checkout routes, after it).
The browser side is `/stripe-checkout.js` at the repo root.

| File | What it does |
| --- | --- |
| `index.js` | Stripe client, config, prices, mount helpers |
| `checkout.js` | `POST /api/checkout/join`, `POST /api/checkout/tokens`, `POST /api/checkout/portal` (Stripe customer portal for cancel/card update) |
| `webhook.js` | `POST /api/stripe/webhook` (signature-verified) |
| `store.js` | Database writes: idempotent crediting, membership status, 15-pack daily limit |

## Environment variables

| Name | Required | Notes |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | yes | `sk_live_...` or `sk_test_...`. If missing, buttons show "coming soon" and the endpoints return 503. |
| `STRIPE_WEBHOOK_SECRET` | yes | `whsec_...` from the webhook endpoint in the Stripe dashboard. If missing, the webhook returns 503. |
| `PUBLIC_URL` | no | Defaults to `https://passorcash.com`. Used for Checkout success/cancel URLs. |

## Webhook endpoint

URL: `https://passorcash.com/api/stripe/webhook`. Events to send:

- `checkout.session.completed`: join → +50 tokens (`join_bonus`, not cash-out eligible), `member_status='active'`,
  stores `stripe_customer_id` / `stripe_subscription_id`; token packs → +15 or +100 tokens (`token_purchase`,
  not cash-out eligible). Idempotent by Checkout Session id (`payments.stripe_session_id` is unique).
- `customer.subscription.updated`: `active`/`trialing` → `active`; `past_due`, `unpaid` → same; `canceled` → `canceled`.
- `customer.subscription.deleted`: → `canceled`.

## Pricing

- Join: $20 one-time (first month + 50 tokens) plus $1.99/month recurring with a 30-day trial, so the $1.99 starts after the first month.
- Tokens: 15 for $3 (max 2 purchases per user per rolling 24 hours, 429 otherwise), 100 for $10 (no limit).

Matching requires `member_status='active'` while Stripe is configured. Users who existed before paid membership
were grandfathered as active by a one-time migration in `db.js`.

## Dashboard setup

- Create the webhook endpoint above with the three events and copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
- Turn on the Customer portal (Settings → Billing → Customer portal) and allow cancellation, so "Manage membership" works.
