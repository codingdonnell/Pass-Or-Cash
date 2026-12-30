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
| `shop.js` | Marketplace: Connect Express onboarding, Buy now (Checkout on the platform), transfers on release, refunds/reversals, shop webhook events |

## Environment variables

| Name | Required | Notes |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | yes | `sk_live_...` or `sk_test_...`. If missing, buttons show "coming soon" and the endpoints return 503. |
| `STRIPE_WEBHOOK_SECRET` | yes | `whsec_...` from the webhook endpoint in the Stripe dashboard. If missing, the webhook returns 503. |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | for the Shop | `whsec_...` of the **Connect** webhook endpoint (`/api/stripe/connect-webhook`). Falls back to `STRIPE_WEBHOOK_SECRET` if unset. |
| `SHOP_SELLING` | no | Set to `off` to pause new selling (browsing/buying keep working). |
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

## Shop (marketplace) — Stripe Connect, separate charges and transfers

- **Buy now** creates a Checkout Session on the **platform** account (`mode: payment`, shipping address collection,
  `payment_intent_data.transfer_group` = the order reference `POC-…`). No `application_fee_amount` / `transfer_data`:
  the money is held on the platform.
- **Release** (seller adds a valid tracking number, buyer taps *Received — release payment*, or a trusted hand-off agreed by
  both the owner and the buyer) creates a `Transfer` to the seller's Express account for item total + shipping − fee
  (10%, Adult 15%) with `source_transaction` = the order's charge. Idempotency key `shop-transfer-<orderId>`.
- **Refunds**: buyer cancel after 7 days unshipped → `refunds.create` (no transfer). Seller refund after payout →
  `transfers.createReversal` first, then `refunds.create`.
- Platform pays Stripe's processing fee out of its 10%/15%.
- If `accounts.create` fails because Connect isn't enabled, the Shop shows **Selling opens soon** (re-checked every 10 min).

### Owner: Stripe dashboard steps for the Shop

1. **Enable Connect**: Dashboard → *Connect* → *Get started*. Choose **Platform or marketplace**, accounts created by you
   (**Express**), and **you** handle payment/charges ("separate charges and transfers"). Complete the **platform profile**
   (Settings → Connect → Platform profile), including the loss-liability questions (the platform is liable for negative balances).
2. **Branding** (Settings → Connect → Branding, and Settings → Branding): name *Pass or Cash*, icon/logo, brand color `#ff6fb5`,
   accent `#241438`. This is what sellers see in Express onboarding and their Express dashboard.
3. **Express settings** (Settings → Connect → Express): allow US accounts; capabilities requested: **Transfers**.
4. **Connect webhook endpoint**: Developers → Webhooks → *Add endpoint* → select **"Events on Connected accounts"**,
   URL `https://passorcash.com/api/stripe/connect-webhook`, events: `account.updated`.
   Copy its signing secret into Render env **`STRIPE_CONNECT_WEBHOOK_SECRET`**.
5. **Platform webhook endpoint** (the existing one, `https://passorcash.com/api/stripe/webhook`, "Events on your account"):
   add these events to the three already there: `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`
   (`checkout.session.completed` is already on it; shop orders use it too).
6. Deploy, then on the site: Sell → *Start selling* walks a seller through Express onboarding.
