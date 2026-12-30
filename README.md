# Pass-Or-Cash
## Shop (marketplace)

Members buy and sell physical items at `/shop` (browse), `/shop/item/:id`, `/shop/sell` (listings + store designer),
`/shop/orders`, `/shop/board` (View Board + weekly awards) and `/shop/:username` (themed storefront; also the Shop tab on `/u/:username`).
Code: `shop.js` (database + rules), `shop-routes.js` (HTTP), `shop-import.js` (SSRF-safe link import), `shop-theme.js`
(store theme whitelist, shared with the browser), `shop-ui.js` / `shop-profile.js` (pages), `stripe/shop.js` (Stripe Connect).
Payouts use separate charges and transfers: money is held until the seller adds tracking (see `stripe/README.md` for the
dashboard setup). Optional how-it-works video: add `shop-explainer.mp4` and `shop-explainer-poster.jpg` to the repo root.
