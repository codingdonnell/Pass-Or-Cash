// Postgres access + token wallet ledger for Pass or Cash.
const crypto = require('crypto');
const admins = require('./admins');
const { Pool } = require('pg');

const FEE_BPS = 2000; // 20% platform fee on every token transfer
const SIGNUP_BONUS = 0; // creating an account is free and gives no tokens; tokens come with the $10 join
const JOIN_TOKENS = 50; // credited after the $10 join payment (not cash-out eligible)
const MIN_CASHOUT = 100; // tokens ($10)
const TOKEN_CENTS = 10; // 1 earned token = $0.10 at cash-out
const CASHOUT_FEE_BPS = 300; // 3% cash-out fee (owner decision 2026-12-30), taken from the payout
// Cash-out breakdown in cents: gross = tokens x $0.10, fee = 3% of gross rounded to the nearest cent, payout = gross - fee.
function cashoutBreakdown(tokens) {
  const gross = tokens * TOKEN_CENTS;
  const fee = Math.round((gross * CASHOUT_FEE_BPS) / 10000);
  return { grossCents: gross, feeCents: fee, payoutCents: gross - fee };
}
const DAILY_BONUS = 10;
// Post / reaction rewards are kept in HALF-token units in users.reward_halves (1 = 0.5 token).
// Reward tokens are spendable (tips, transfers, filters) but NEVER cash-out eligible, so they
// live apart from users.tokens / users.earned and never touch purchased or earned balances.

const enabled = !!process.env.DATABASE_URL;
const pool = enabled
  ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 5 })
  : null;

async function init() {
  if (!enabled) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      tokens INTEGER NOT NULL DEFAULT 0 CHECK (tokens >= 0),
      earned INTEGER NOT NULL DEFAULT 0 CHECK (earned >= 0),
      is_banned BOOLEAN NOT NULL DEFAULT FALSE,
      last_daily TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS last_daily TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT NOT NULL DEFAULT '🦊';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS accent TEXT NOT NULL DEFAULT 'pink';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS banner TEXT NOT NULL DEFAULT 'sunset';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS headline TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS filters TEXT[] NOT NULL DEFAULT '{}';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_photo BYTEA;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_mime TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_ver INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS videos (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      caption TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      data BYTEA NOT NULL,
      reports INTEGER NOT NULL DEFAULT 0,
      removed BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS ledger (
      id BIGSERIAL PRIMARY KEY,
      kind TEXT NOT NULL,
      from_user INTEGER REFERENCES users(id),
      to_user INTEGER REFERENCES users(id),
      amount INTEGER NOT NULL,
      fee INTEGER NOT NULL DEFAULT 0,
      net INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS cashouts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      tokens INTEGER NOT NULL,
      usd_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE cashouts ADD COLUMN IF NOT EXISTS gross_cents INTEGER;
    ALTER TABLE cashouts ADD COLUMN IF NOT EXISTS fee_cents INTEGER;
    ALTER TABLE cashouts ADD COLUMN IF NOT EXISTS payout_cents INTEGER;
    CREATE TABLE IF NOT EXISTS reports (
      id SERIAL PRIMARY KEY,
      reporter INTEGER REFERENCES users(id),
      reported INTEGER REFERENCES users(id),
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS member_status TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
    CREATE TABLE IF NOT EXISTS payments (
      id SERIAL PRIMARY KEY,
      stripe_session_id TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id),
      kind TEXT NOT NULL,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      tokens INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email);
    CREATE TABLE IF NOT EXISTS password_resets (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS recovery_codes (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS promo_redemptions (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS migrations (
      name TEXT PRIMARY KEY,
      ran_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS reward_halves INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE ledger ADD COLUMN IF NOT EXISTS halves INTEGER;
    CREATE TABLE IF NOT EXISTS posts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      data BYTEA NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'public',
      reports INTEGER NOT NULL DEFAULT 0,
      removed BOOLEAN NOT NULL DEFAULT FALSE,
      reward_halves INTEGER NOT NULL DEFAULT 0,
      like_count INTEGER NOT NULL DEFAULT 0,
      dislike_count INTEGER NOT NULL DEFAULT 0,
      legacy_video_id INTEGER UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS posts_user_idx ON posts (user_id);
    CREATE TABLE IF NOT EXISTS friends (
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (owner_id, friend_id)
    );
    CREATE TABLE IF NOT EXISTS friend_requests (
      id SERIAL PRIMARY KEY,
      from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (from_id, to_id)
    );
    CREATE INDEX IF NOT EXISTS friend_requests_to_idx ON friend_requests (to_id);
    CREATE TABLE IF NOT EXISTS post_reactions (
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reaction TEXT,
      applied_halves INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (post_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS post_reports (
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      reporter INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (post_id, reporter)
    );
    CREATE TABLE IF NOT EXISTS challenges (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL,
      variant TEXT,
      target INTEGER NOT NULL DEFAULT 1,
      reward_halves INTEGER NOT NULL,
      max_completions INTEGER,
      starts_at TIMESTAMPTZ NOT NULL,
      ends_at TIMESTAMPTZ NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS challenges_window_idx ON challenges (starts_at, ends_at);
    CREATE TABLE IF NOT EXISTS challenge_completions (
      id SERIAL PRIMARY KEY,
      challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      reward_halves INTEGER NOT NULL DEFAULT 0,
      proof_post_id INTEGER,
      note TEXT,
      admin_note TEXT,
      decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      decided_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (challenge_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS challenge_events (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      other_id INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS challenge_events_user_idx ON challenge_events (user_id, created_at);
    CREATE TABLE IF NOT EXISTS rooms (
      id SERIAL PRIMARY KEY,
      host_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      empty_since TIMESTAMPTZ DEFAULT now(),
      ended_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS rooms_host_idx ON rooms (host_id, status);
    CREATE TABLE IF NOT EXISTS room_invites (
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (room_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS room_invites_user_idx ON room_invites (user_id);
    CREATE TABLE IF NOT EXISTS room_blocks (
      blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (blocker_id, blocked_id)
    );
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'friends';
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS region TEXT;
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS locked BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS host_country TEXT;
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS host_region TEXT;
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS host_lat DOUBLE PRECISION;
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS host_lon DOUBLE PRECISION;
    CREATE INDEX IF NOT EXISTS rooms_public_idx ON rooms (kind, status, region);
    CREATE TABLE IF NOT EXISTS user_geo (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      country TEXT,
      region TEXT,
      lat DOUBLE PRECISION,
      lon DOUBLE PRECISION,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS room_bans (
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL DEFAULT 'host',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (room_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS room_bans_user_idx ON room_bans (user_id, created_at);
    CREATE TABLE IF NOT EXISTS room_reports (
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reported_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (room_id, reporter_id, reported_id)
    );
    CREATE TABLE IF NOT EXISTS public_room_bans (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      until TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS public_room_bans_user_idx ON public_room_bans (user_id, until);
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS post_key TEXT;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS key_version INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS post_unlocks (
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key_version INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (post_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS post_key_fails (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS post_key_fails_user_idx ON post_key_fails (user_id, created_at);
    -- Music posts (kind = 'music'): a title and optional cover art. Pay-to-unlock posts: price > 0 (tokens).
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS cover BYTEA;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS cover_mime TEXT;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS cover_ver INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS preview BYTEA;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS preview_mime TEXT;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS preview_ver INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS rights_confirmed BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS price INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS content_confirmed BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS sales_paused BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT '';
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS sale_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS sale_cash INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS sale_reward INTEGER NOT NULL DEFAULT 0;
    -- Reels (posts.kind = 'reel'): vertical short videos up to 60 seconds. duration_ms from the file (or the browser);
    -- view_count = distinct viewers per reel per New York day (reel_views keeps only the last few days).
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS duration_ms INTEGER;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS view_count INTEGER NOT NULL DEFAULT 0;
    -- origin = 'live': a Go Live replay (video) or highlight (reel) the host recorded in their browser and posted.
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT '';
    -- Link posts (kind = 'link'): the shared URL and its preview (JSON: title, description, image, siteName, embed).
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS link_url TEXT;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS link_meta TEXT;
    CREATE INDEX IF NOT EXISTS posts_kind_idx ON posts (kind, id);
    CREATE TABLE IF NOT EXISTS reel_views (
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      viewer TEXT NOT NULL,
      day DATE NOT NULL,
      PRIMARY KEY (post_id, viewer, day)
    );
    CREATE INDEX IF NOT EXISTS reel_views_day_idx ON reel_views (day);
    -- One row per unlock of a paid post. post_id has no foreign key so the money trail outlives the post.
    -- from_tokens / from_reward: what the buyer paid from regular vs reward tokens; cash_net / reward_net: the
    -- creator's 80% as earned (cashable) vs reward (non-cashable) tokens. A refund reverses exactly these.
    CREATE TABLE IF NOT EXISTS post_purchases (
      id SERIAL PRIMARY KEY,
      post_id INTEGER NOT NULL,
      buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      creator_id INTEGER NOT NULL,
      price INTEGER NOT NULL,
      from_tokens INTEGER NOT NULL,
      from_reward INTEGER NOT NULL,
      fee INTEGER NOT NULL,
      cash_net INTEGER NOT NULL,
      reward_net INTEGER NOT NULL,
      refunded BOOLEAN NOT NULL DEFAULT FALSE,
      refunded_at TIMESTAMPTZ,
      refunded_by INTEGER,
      clawback_short INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS post_purchases_post_idx ON post_purchases (post_id, buyer_id);
    CREATE INDEX IF NOT EXISTS post_purchases_buyer_idx ON post_purchases (buyer_id);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS ban_permanent BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS ban_reason TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by INTEGER;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS links TEXT NOT NULL DEFAULT '[]'; -- profile links (profile-links.js), JSON array
    ALTER TABLE ledger ADD COLUMN IF NOT EXISTS ref_user INTEGER;
    CREATE TABLE IF NOT EXISTS referral_rewards (
      new_user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      referrer_id INTEGER NOT NULL,
      referrer_paid BOOLEAN NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS referral_rewards_referrer_idx ON referral_rewards (referrer_id, created_at);
    CREATE INDEX IF NOT EXISTS users_referred_by_idx ON users (referred_by);
    CREATE TABLE IF NOT EXISTS dm_messages (
      id BIGSERIAL PRIMARY KEY,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL DEFAULT '',
      photo BYTEA,
      photo_mime TEXT,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS dm_pair_idx ON dm_messages (sender_id, recipient_id, id);
    CREATE INDEX IF NOT EXISTS dm_unread_idx ON dm_messages (recipient_id, read_at);
    CREATE TABLE IF NOT EXISTS dm_blocks (
      blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (blocker_id, blocked_id)
    );
    CREATE TABLE IF NOT EXISTS post_audience (
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (post_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS post_audience_user_idx ON post_audience (user_id);
    CREATE TABLE IF NOT EXISTS live_streams (
      id SERIAL PRIMARY KEY,
      host_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT,
      status TEXT NOT NULL DEFAULT 'starting',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      started_at TIMESTAMPTZ,
      ended_at TIMESTAMPTZ,
      end_reason TEXT,
      host_seen_at TIMESTAMPTZ,
      sfu_session TEXT,
      sfu_tracks TEXT,
      pub_version INTEGER NOT NULL DEFAULT 0,
      reward_paid BOOLEAN NOT NULL DEFAULT FALSE -- reward settled (paid, or skipped because one was paid that NY day)
    );
    CREATE INDEX IF NOT EXISTS live_streams_status_idx ON live_streams (status, host_id);
    CREATE TABLE IF NOT EXISTS live_viewers (
      stream_id INTEGER NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sfu_session TEXT,
      subscribed_at TIMESTAMPTZ,
      first_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
      watched_ms INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (stream_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS live_rewards (
      host_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ny_day TEXT NOT NULL,
      stream_id INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (host_id, ny_day)
    );
    CREATE TABLE IF NOT EXISTS live_reports (
      stream_id INTEGER NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (stream_id, reporter_id)
    );
    CREATE TABLE IF NOT EXISTS live_bans (
      stream_id INTEGER NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (stream_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS live_blocks (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      until TIMESTAMPTZ NOT NULL,
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS live_blocks_user_idx ON live_blocks (user_id, until);
    -- ---------- Shop (marketplace for physical items; see shop.js and stripe/shop.js) ----------
    CREATE TABLE IF NOT EXISTS shop_sellers (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      stripe_connect_id TEXT UNIQUE,
      charges_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      transfers_active BOOLEAN NOT NULL DEFAULT FALSE,
      details_submitted BOOLEAN NOT NULL DEFAULT FALSE,
      theme TEXT,
      banner BYTEA,
      banner_mime TEXT,
      banner_ver INTEGER NOT NULL DEFAULT 0,
      logo BYTEA,
      logo_mime TEXT,
      logo_ver INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS shop_listings (
      id SERIAL PRIMARY KEY,
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      shipping_cents INTEGER NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 1,
      condition TEXT NOT NULL,
      category TEXT NOT NULL,
      proposed_category TEXT,
      tags TEXT NOT NULL DEFAULT '[]',
      ships_intl BOOLEAN NOT NULL DEFAULT FALSE,
      attested BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL DEFAULT 'active',
      reports INTEGER NOT NULL DEFAULT 0,
      report_hidden BOOLEAN NOT NULL DEFAULT FALSE,
      admin_hidden BOOLEAN NOT NULL DEFAULT FALSE,
      views INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS shop_listings_seller_idx ON shop_listings (seller_id, status);
    CREATE TABLE IF NOT EXISTS shop_media (
      id SERIAL PRIMARY KEY,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      listing_id INTEGER,
      kind TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      data BYTEA NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS shop_media_listing_idx ON shop_media (listing_id);
    CREATE TABLE IF NOT EXISTS shop_categories (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      proposed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      decided_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS shop_orders (
      id SERIAL PRIMARY KEY,
      order_ref TEXT UNIQUE NOT NULL,
      stripe_session_id TEXT UNIQUE NOT NULL,
      listing_id INTEGER NOT NULL,
      seller_id INTEGER NOT NULL REFERENCES users(id),
      buyer_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_cents INTEGER NOT NULL,
      subtotal_cents INTEGER NOT NULL,
      shipping_cents INTEGER NOT NULL,
      total_cents INTEGER NOT NULL,
      fee_bps INTEGER NOT NULL,
      fee_cents INTEGER NOT NULL,
      payout_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'paid',
      payout_status TEXT NOT NULL DEFAULT 'held',
      payment_intent TEXT,
      charge_id TEXT,
      transfer_id TEXT,
      transferred_at TIMESTAMPTZ,
      payout_error TEXT,
      refund_id TEXT,
      refund_reason TEXT,
      refunded_at TIMESTAMPTZ,
      ship_name TEXT,
      ship_address TEXT,
      carrier TEXT,
      carrier_other TEXT,
      tracking TEXT UNIQUE,
      shipped_at TIMESTAMPTZ,
      delivered_at TIMESTAMPTZ,
      oversold BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS shop_orders_buyer_idx ON shop_orders (buyer_id);
    CREATE INDEX IF NOT EXISTS shop_orders_seller_idx ON shop_orders (seller_id);
    CREATE TABLE IF NOT EXISTS shop_order_messages (
      id SERIAL PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES shop_orders(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS shop_reports (
      listing_id INTEGER NOT NULL REFERENCES shop_listings(id) ON DELETE CASCADE,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (listing_id, reporter_id)
    );
    CREATE TABLE IF NOT EXISTS shop_views (
      kind TEXT NOT NULL,
      target_id INTEGER NOT NULL,
      seller_id INTEGER NOT NULL,
      viewer_id INTEGER NOT NULL,
      ny_day TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (kind, target_id, viewer_id, ny_day)
    );
    CREATE INDEX IF NOT EXISTS shop_views_seller_idx ON shop_views (seller_id, created_at);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS shop_trusted BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS shop_suspended BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS shop_suspended_reason TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS shop_suspended_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS shop_warned_at TIMESTAMPTZ;
    ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS buyer_trusted_at TIMESTAMPTZ;
    ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS release_reason TEXT;
    ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS released_by INTEGER;
    ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS release_requested_at TIMESTAMPTZ;
    CREATE TABLE IF NOT EXISTS shop_seller_reports (
      id SERIAL PRIMARY KEY,
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      order_id INTEGER,
      listing_id INTEGER,
      status TEXT NOT NULL DEFAULT 'open',
      action TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      resolved_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS shop_seller_reports_seller_idx ON shop_seller_reports (seller_id, created_at);
    CREATE TABLE IF NOT EXISTS shop_awards (
      week TEXT NOT NULL,
      kind TEXT NOT NULL,
      user_id INTEGER,
      listing_id INTEGER,
      score INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (week, kind)
    );
    -- ---------- Paid advertising (see ads.js): seller boosts + direct-sold sponsor banners ----------
    CREATE TABLE IF NOT EXISTS ad_boosts (
      id SERIAL PRIMARY KEY,
      stripe_session_id TEXT UNIQUE NOT NULL,
      payment_intent TEXT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product TEXT NOT NULL,
      kind TEXT NOT NULL,
      listing_id INTEGER,
      days INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      starts_at TIMESTAMPTZ NOT NULL,
      ends_at TIMESTAMPTZ NOT NULL,
      refunded_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS ad_boosts_window_idx ON ad_boosts (kind, ends_at);
    CREATE TABLE IF NOT EXISTS sponsor_banners (
      id SERIAL PRIMARY KEY,
      image BYTEA,
      image_mime TEXT,
      image_ver INTEGER NOT NULL DEFAULT 0,
      alt TEXT NOT NULL,
      url TEXT NOT NULL,
      placement TEXT NOT NULL,
      start_day TEXT NOT NULL,
      end_day TEXT NOT NULL,
      starts_at TIMESTAMPTZ NOT NULL,
      ends_at TIMESTAMPTZ NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      impressions INTEGER NOT NULL DEFAULT 0,
      clicks INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sponsor_events (
      banner_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      viewer_key TEXT NOT NULL,
      ny_day TEXT NOT NULL,
      PRIMARY KEY (banner_id, kind, viewer_key, ny_day)
    );
    -- Self-serve ads bought at /advertise (see advertise.js). Runs only after an admin approves it (→ sponsor_banners row).
    CREATE TABLE IF NOT EXISTS ad_requests (
      id SERIAL PRIMARY KEY,
      token TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'awaiting_payment',
      user_id INTEGER,
      business TEXT NOT NULL,
      email TEXT NOT NULL,
      headline TEXT NOT NULL,
      url TEXT NOT NULL,
      placement TEXT NOT NULL,
      package TEXT NOT NULL,
      days INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      start_day TEXT NOT NULL,
      end_day TEXT NOT NULL,
      image BYTEA,
      image_mime TEXT,
      stripe_session_id TEXT,
      payment_intent TEXT,
      paid_at TIMESTAMPTZ,
      reviewed_at TIMESTAMPTZ,
      reject_reason TEXT,
      refund_id TEXT,
      refund_error TEXT,
      refunded_at TIMESTAMPTZ,
      banner_id INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS ad_requests_placement_idx ON ad_requests (placement, status);
    CREATE INDEX IF NOT EXISTS ad_requests_pi_idx ON ad_requests (payment_intent);
  `);
  // Wave 1 social: comments, follows, notifications (+ Web Push), saved posts, reposts, private accounts.
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS private_account BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS notif_prefs TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS comments_off BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS comment_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS repost_count INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS comments (
      id SERIAL PRIMARY KEY,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      parent_id INTEGER,
      body TEXT NOT NULL,
      mentions TEXT NOT NULL DEFAULT '[]',
      like_count INTEGER NOT NULL DEFAULT 0,
      hidden BOOLEAN NOT NULL DEFAULT FALSE,
      hidden_reason TEXT,
      reports INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS comments_post_idx ON comments (post_id, id);
    CREATE INDEX IF NOT EXISTS comments_user_idx ON comments (user_id, created_at);
    CREATE TABLE IF NOT EXISTS comment_likes (
      comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (comment_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS comment_reports (
      comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
      reporter INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (comment_id, reporter)
    );
    CREATE TABLE IF NOT EXISTS follows (
      follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      followee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (follower_id, followee_id)
    );
    CREATE INDEX IF NOT EXISTS follows_followee_idx ON follows (followee_id, status);
    CREATE TABLE IF NOT EXISTS notifications (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      actor_id INTEGER,
      post_id INTEGER,
      comment_id INTEGER,
      text TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      dedupe TEXT,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, id);
    CREATE TABLE IF NOT EXISTS push_subs (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS push_subs_user_idx ON push_subs (user_id);
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS saves (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, post_id)
    );
    CREATE TABLE IF NOT EXISTS reposts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      quote TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (user_id, post_id)
    );
    CREATE INDEX IF NOT EXISTS reposts_user_idx ON reposts (user_id, created_at);
  `);
  // Wave 2: stories (24 h, close friends), hashtags, polls, scheduled lives, duets / stitches.
  await pool.query(`
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS duets_allowed BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS remix_of INTEGER;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS remix_kind TEXT;
    CREATE TABLE IF NOT EXISTS stories (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      data BYTEA NOT NULL,
      duration_ms INTEGER,
      overlay TEXT NOT NULL DEFAULT '[]',
      audience TEXT NOT NULL DEFAULT 'all',
      view_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS stories_user_idx ON stories (user_id, expires_at);
    CREATE TABLE IF NOT EXISTS story_views (
      story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reaction TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (story_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS close_friends (
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (owner_id, friend_id)
    );
    CREATE TABLE IF NOT EXISTS hashtags (
      tag TEXT NOT NULL,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      comment_id INTEGER NOT NULL DEFAULT 0,
      user_id INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (tag, post_id, comment_id)
    );
    CREATE INDEX IF NOT EXISTS hashtags_time_idx ON hashtags (created_at);
    CREATE TABLE IF NOT EXISTS polls (
      id SERIAL PRIMARY KEY,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
      story_id INTEGER REFERENCES stories(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      options TEXT NOT NULL,
      ends_at TIMESTAMPTZ NOT NULL,
      ended_notified BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS poll_votes (
      poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      choice INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (poll_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS live_schedules (
      id SERIAL PRIMARY KEY,
      host_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT,
      starts_at TIMESTAMPTZ NOT NULL,
      cover BYTEA,
      cover_mime TEXT,
      cover_ver INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'scheduled',
      stream_id INTEGER,
      reminded_15 BOOLEAN NOT NULL DEFAULT FALSE,
      reminded_start BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS live_schedules_time_idx ON live_schedules (status, starts_at);
    CREATE TABLE IF NOT EXISTS live_reminders (
      schedule_id INTEGER NOT NULL REFERENCES live_schedules(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (schedule_id, user_id)
    );
  `);
  // Wave 3: fan subscriptions (tokens), verified badges, two-factor login, privacy & safety, upload moderation, post views.
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS sub_price INTEGER;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS sub_perks TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step BIGINT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS muted_words TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS mod_status TEXT NOT NULL DEFAULT 'ok';
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS mod_reason TEXT;
    ALTER TABLE posts ADD COLUMN IF NOT EXISTS mod_scores TEXT;
    ALTER TABLE stories ADD COLUMN IF NOT EXISTS mod_status TEXT NOT NULL DEFAULT 'ok';
    ALTER TABLE stories ADD COLUMN IF NOT EXISTS mod_reason TEXT;
    ALTER TABLE stories ADD COLUMN IF NOT EXISTS mod_scores TEXT;
    CREATE TABLE IF NOT EXISTS fan_subs (
      id SERIAL PRIMARY KEY,
      fan_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      price INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
      period_end TIMESTAMPTZ NOT NULL,
      grace_until TIMESTAMPTZ,
      access_until TIMESTAMPTZ NOT NULL,
      started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      ended_at TIMESTAMPTZ,
      UNIQUE (fan_id, creator_id)
    );
    CREATE INDEX IF NOT EXISTS fan_subs_creator_idx ON fan_subs (creator_id, status);
    CREATE TABLE IF NOT EXISTS fan_sub_payments (
      id SERIAL PRIMARY KEY,
      sub_id INTEGER NOT NULL,
      fan_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      price INTEGER NOT NULL,
      fee INTEGER NOT NULL,
      cash_net INTEGER NOT NULL,
      reward_net INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS fan_sub_payments_creator_idx ON fan_sub_payments (creator_id, created_at);
    CREATE TABLE IF NOT EXISTS verification_requests (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      links TEXT NOT NULL DEFAULT '[]',
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      decided_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS twofa_backup_codes (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      used_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS login_challenges (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      email_code_hash TEXT,
      email_sent_at TIMESTAMPTZ,
      emails INTEGER NOT NULL DEFAULT 0
    );
  `);
  await backfillCashoutFees();
  // Group rooms: nobody is in a room right after a restart, so start every open room's 10-minute empty clock.
  await pool.query("UPDATE rooms SET empty_since = now() WHERE status = 'open' AND empty_since IS NULL");
  // Find friends: username prefix search (lower(username) LIKE 'ab%') uses this index whatever the database collation.
  try { await pool.query('CREATE INDEX IF NOT EXISTS users_username_pattern_idx ON users (lower(username) text_pattern_ops)'); }
  catch (e) { console.warn('users_username_pattern_idx not created:', e.message.split('\n')[0]); }
  await grandfatherMembers();
  await migrateVideosToPosts();
}

// Every boot: move any rows left in the old clips table into posts (public video posts, no reward),
// then empty it so the bytes are not stored twice. Runs in one transaction, so nothing is lost.
async function migrateVideosToPosts() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `INSERT INTO posts (user_id, kind, caption, mime, size, data, visibility, reports, removed, legacy_video_id, created_at)
       SELECT user_id, 'video', caption, mime, size, data, 'public', reports, removed, id, created_at FROM videos
       WHERE id NOT IN (SELECT legacy_video_id FROM posts WHERE legacy_video_id IS NOT NULL)`);
    await client.query('TRUNCATE videos'); // frees the old clips' disk space right away (transactional in Postgres)
    await client.query('COMMIT');
    return r.rowCount || 0;
  } catch (e) { await client.query('ROLLBACK'); console.error('clip migration failed:', e.message); return -1; }
  finally { client.release(); }
}

// One-time: everyone who signed up before paid membership existed is grandfathered in as an active member.
async function grandfatherMembers() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("INSERT INTO migrations (name) VALUES ('grandfather_members_2026_12')");
    await client.query("UPDATE users SET member_status = 'active'");
    await client.query('COMMIT');
    return true;
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.code === '23505') return false; // already ran
    throw e;
  } finally { client.release(); }
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

// referredBy: a user id already checked by referrals.resolveReferrer (or null). Set once, here, never changed.
// Returns the session token; signupFull also returns the new user's id.
async function signup(username, password, email, referredBy) {
  return (await signupFull(username, password, email, referredBy)).token;
}
async function signupFull(username, password, email, referredBy) {
  if (!USERNAME_RE.test(username || '')) throw new Error('Username must be 3-20 letters, numbers or _.');
  checkNewPassword(password);
  email = normalizeEmail(email);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      'INSERT INTO users (username, password_hash, tokens, email, referred_by) VALUES ($1, $2, 0, $3, $4) RETURNING id',
      [username, hashPassword(password), email, referredBy || null]
    );
    const id = r.rows[0].id;
    await client.query('COMMIT');
    return { token: await createSession(id), userId: id };
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.code === '23505') throw new Error(/email/.test(e.constraint || e.detail || e.message || '') ? 'That email is already in use.' : 'That username is taken.');
    throw e;
  } finally { client.release(); }
}

async function login(username, password) {
  const r = await pool.query('SELECT id, password_hash, is_banned, ban_permanent FROM users WHERE lower(username) = lower($1)', [username || '']);
  const u = r.rows[0];
  if (!u || !checkPassword(password || '', u.password_hash)) throw new Error('Wrong username or password.');
  // Banned (right password): server.js offers paid reinstatement unless the ban is permanent (see bans.js).
  if (u.is_banned) {
    throw Object.assign(new Error(u.ban_permanent ? "Your account was permanently banned for breaking the rules and can't be reinstated."
      : 'Your account was banned for breaking the rules. You can reinstate it for $40.'), { banned: true, userId: u.id, permanent: !!u.ban_permanent });
  }
  return createSession(u.id);
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query('INSERT INTO sessions (token, user_id) VALUES ($1, $2)', [token, userId]);
  return token;
}
async function logout(token) { if (token) await pool.query('DELETE FROM sessions WHERE token = $1', [token]); }

async function userFromToken(token) {
  if (!enabled || !token) return null;
  const r = await pool.query(
    `SELECT u.id, u.username, u.tokens, u.earned, u.reward_halves, u.is_banned, u.avatar, u.member_status, u.stripe_customer_id, u.email, u.private_account,
            (u.last_daily IS NULL OR u.last_daily < now() - interval '24 hours') AS daily_ready,
            u.last_daily + interval '24 hours' AS daily_next FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.created_at > now() - interval '30 days'`, [token]);
  const u = r.rows[0];
  if (!u || u.is_banned) return null;
  if (admins.isAdmin(u)) u.member_status = 'active'; // admins count as paid members everywhere req.user is checked
  return u;
}

async function history(userId) {
  const r = await pool.query(
    `SELECT l.kind, l.amount, l.fee, l.net, l.halves, l.created_at,
            fu.username AS from_name, tu.username AS to_name, ru.username AS ref_name, l.from_user, l.to_user
     FROM ledger l LEFT JOIN users fu ON fu.id = l.from_user LEFT JOIN users tu ON tu.id = l.to_user LEFT JOIN users ru ON ru.id = l.ref_user
     WHERE l.from_user = $1 OR l.to_user = $1 ORDER BY l.id DESC LIMIT 25`, [userId]);
  return r.rows.map((x) => ({
    kind: x.kind, created_at: x.created_at,
    direction: x.from_user === userId ? 'out' : 'in',
    other: x.from_user === userId ? x.to_name : x.from_name,
    ref: x.ref_name || undefined, // referral rows: the friend who joined (bonus) or who referred you (welcome)
    amount: x.halves != null ? x.halves / 2 : (x.from_user === userId ? x.amount : x.net), fee: x.fee
  }));
}

// Move tokens between players. Sender pays `amount`; receiver gets amount minus 20% fee.
// The sender's regular tokens are used first, then whole reward tokens. Whatever part of the net was
// paid from reward tokens (after the fee, which comes out of the reward part first) lands in the
// receiver's reward balance, so promotional rewards can never be turned into cash-out eligible tokens.
// Token sends and tips between players were turned off 2026-12-31 (owner decision: tokens are only for site purchases).
const TRANSFERS_OFF_MESSAGE = 'Sending and tipping tokens between players is turned off. Tokens are only for site purchases: unlocking features and games.';
async function transfer(fromId, toId, amount, kind = 'transfer') {
  throw Object.assign(new Error(TRANSFERS_OFF_MESSAGE), { status: 410 });
  amount = Number.parseInt(amount, 10);
  if (!Number.isInteger(amount) || amount < 5 || amount > 100000) throw new Error('Send between 5 and 100,000 tokens.');
  if (fromId === toId) throw new Error("You can't send tokens to yourself.");
  const fee = Math.ceil((amount * FEE_BPS) / 10000);
  const net = amount - fee;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rows = (await client.query('SELECT id, tokens, reward_halves, is_banned FROM users WHERE id IN ($1, $2) ORDER BY id FOR UPDATE', [fromId, toId])).rows;
    const from = rows.find((r) => r.id === fromId), to = rows.find((r) => r.id === toId);
    if (!to || to.is_banned) throw new Error('That player is not available.');
    if (!from || spendable(from) < amount) throw new Error('Not enough tokens.');
    const fromTokens = Math.min(from.tokens, amount), fromReward = amount - fromTokens;
    const rewardNet = Math.max(0, fromReward - fee), cashNet = net - rewardNet;
    await client.query('UPDATE users SET tokens = tokens - $1::int, reward_halves = reward_halves - $2::int WHERE id = $3', [fromTokens, fromReward * 2, fromId]);
    await client.query('UPDATE users SET tokens = tokens + $1::int, earned = earned + $1::int, reward_halves = reward_halves + $2::int WHERE id = $3', [cashNet, rewardNet * 2, toId]);
    await client.query('INSERT INTO ledger (kind, from_user, to_user, amount, fee, net) VALUES ($1, $2, $3, $4, $5, $6)',
      [kind, fromId, toId, amount, fee, net]);
    await client.query('COMMIT');
    return { amount, fee, net, rewardNet };
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

// Whole tokens a user can spend: regular tokens plus whole reward tokens (a lone half stays put).
function spendable(u) { return u.tokens + Math.floor((u.reward_halves || 0) / 2); }
// Total balance for display, e.g. 12.5
function balanceOf(u) { return u.tokens + (u.reward_halves || 0) / 2; }

async function userIdByName(username) {
  const r = await pool.query('SELECT id FROM users WHERE lower(username) = lower($1)', [username || '']);
  return r.rows[0]?.id || null;
}

// Request a cash-out of earned tokens. 1 token = $0.10 gross; a 3% fee comes off, so 100 tokens = $10.00 gross,
// $0.30 fee, $9.70 payout. Paid out manually / via processor later. usd_cents keeps the gross (as before).
// `min` is the caller's tier minimum (tiers.cashoutMin: 100 paid, 200 free); never below MIN_CASHOUT.
async function requestCashout(userId, tokens, { min = MIN_CASHOUT } = {}) {
  // Disabled 2026-12-31: tokens have no cash value. Kept only so old code paths fail closed.
  if (!process.env.CASHOUT_TEST_LEGACY) throw new Error('Cash-outs are no longer available. Tokens are in-app rewards used to unlock features and games, and have no cash value.');
  tokens = Number.parseInt(tokens, 10);
  min = Math.max(MIN_CASHOUT, Number.parseInt(min, 10) || MIN_CASHOUT);
  if (!Number.isInteger(tokens) || tokens < min) {
    throw new Error(min > MIN_CASHOUT
      ? `Free members can cash out from ${min} earned tokens ($${(min * TOKEN_CENTS / 100).toFixed(2)} gross). Paid members can cash out from ${MIN_CASHOUT}.`
      : `Minimum cash-out is ${min} tokens.`);
  }
  if (tokens > 1000000) throw new Error('That cash-out is too large.');
  const b = cashoutBreakdown(tokens);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const u = (await client.query('SELECT tokens, earned FROM users WHERE id = $1 FOR UPDATE', [userId])).rows[0];
    if (u.earned < tokens || u.tokens < tokens) throw new Error('You can only cash out tokens you earned from other players.');
    await client.query('UPDATE users SET tokens = tokens - $1::int, earned = earned - $1::int WHERE id = $2', [tokens, userId]);
    await client.query("INSERT INTO ledger (kind, from_user, amount, net) VALUES ('cashout_request', $1, $2, $2)", [userId, tokens]);
    await client.query('INSERT INTO cashouts (user_id, tokens, usd_cents, gross_cents, fee_cents, payout_cents) VALUES ($1, $2, $3, $3, $4, $5)',
      [userId, tokens, b.grossCents, b.feeCents, b.payoutCents]);
    await client.query('COMMIT');
    return { tokens, usd: b.grossCents / 100, grossUsd: b.grossCents / 100, feeUsd: b.feeCents / 100, payoutUsd: b.payoutCents / 100, ...b, feePercent: CASHOUT_FEE_BPS / 100 };
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

// Cash-outs requested before the 3% fee (2026-12-30) are paid in full: gross = payout, fee 0. Runs every boot (no-op after).
async function backfillCashoutFees() {
  const r = await pool.query('UPDATE cashouts SET gross_cents = usd_cents, fee_cents = 0, payout_cents = usd_cents WHERE gross_cents IS NULL');
  return r.rowCount || 0;
}

// The account owner's recent cash-out requests, with the fee breakdown (for the wallet's history).
async function listCashouts(userId, limit = 10) {
  const r = await pool.query(
    `SELECT id, tokens, usd_cents, gross_cents, fee_cents, payout_cents, status, created_at FROM cashouts
     WHERE user_id = $1 ORDER BY id DESC LIMIT $2`, [userId, limit]);
  return r.rows.map((x) => ({ id: x.id, tokens: x.tokens, status: x.status, createdAt: x.created_at,
    grossCents: x.gross_cents ?? x.usd_cents, feeCents: x.fee_cents ?? 0, payoutCents: x.payout_cents ?? x.usd_cents }));
}

// Daily bonus: 10 tokens once every 24 hours. Bonus tokens are spendable but not cash-out eligible.
// reward: true (free tier) credits them as reward tokens instead, which stay non-cashable even after they're sent on.
async function claimDaily(userId, { reward = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `UPDATE users SET ${reward ? 'reward_halves = reward_halves + $1::int * 2' : 'tokens = tokens + $1::int'}, last_daily = now()
       WHERE id = $2 AND (last_daily IS NULL OR last_daily < now() - interval '24 hours') RETURNING tokens, reward_halves`, [DAILY_BONUS, userId]);
    if (!r.rows.length) throw new Error('Daily bonus already claimed. Come back tomorrow.');
    if (reward) await client.query("INSERT INTO ledger (kind, to_user, amount, net, halves) VALUES ('daily_bonus', $1, 0, 0, $2)", [userId, DAILY_BONUS * 2]);
    else await client.query("INSERT INTO ledger (kind, to_user, amount, net) VALUES ('daily_bonus', $1, $2, $2)", [userId, DAILY_BONUS]);
    await client.query('COMMIT');
    return { added: DAILY_BONUS, tokens: balanceOf(r.rows[0]), reward };
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

// ---------- Profiles ----------
const AVATARS = ['🦊','🐸','🐼','🐙','🦄','🐯','🐺','🦁','🐵','🐲','👽','🤖','😎','🔥','💎','🌙'];
const ACCENTS = ['pink','cyan','gold','green','violet','red'];
const BANNERS = ['sunset','ocean','neon','forest','galaxy','fire'];

async function getProfile(username) {
  const r = await pool.query(
    `SELECT id, username, bio, avatar, accent, banner, headline, created_at, avatar_ver, private_account, (avatar_photo IS NOT NULL) AS has_photo FROM users
     WHERE lower(username) = lower($1) AND NOT is_banned`, [username || '']);
  const u = r.rows[0];
  if (!u) return null;
  return u;
}

async function updateProfile(userId, p) {
  const bio = String(p.bio ?? '').slice(0, 300);
  const headline = String(p.headline ?? '').slice(0, 60);
  const avatar = AVATARS.includes(p.avatar) ? p.avatar : AVATARS[0];
  const accent = ACCENTS.includes(p.accent) ? p.accent : ACCENTS[0];
  const banner = BANNERS.includes(p.banner) ? p.banner : BANNERS[0];
  await pool.query('UPDATE users SET bio=$1, headline=$2, avatar=$3, accent=$4, banner=$5 WHERE id=$6',
    [bio, headline, avatar, accent, banner, userId]);
}

// ---------- Profile photo (optional; replaces the emoji avatar when set) ----------
const AVATAR_PHOTO_MAX = 2 * 1024 * 1024;
function avatarUrl(username, hasPhoto, ver) {
  return hasPhoto ? `/api/avatar/${encodeURIComponent(username)}?v=${ver || 0}` : null;
}
async function setAvatarPhoto(userId, mime, data) {
  const r = await pool.query('UPDATE users SET avatar_photo = $1, avatar_mime = $2, avatar_ver = avatar_ver + 1 WHERE id = $3 RETURNING username, avatar_ver',
    [data, mime, userId]);
  return avatarUrl(r.rows[0].username, true, r.rows[0].avatar_ver);
}
async function clearAvatarPhoto(userId) {
  await pool.query('UPDATE users SET avatar_photo = NULL, avatar_mime = NULL, avatar_ver = avatar_ver + 1 WHERE id = $1', [userId]);
}
async function getAvatarPhoto(username) {
  const r = await pool.query('SELECT avatar_photo, avatar_mime FROM users WHERE lower(username) = lower($1) AND NOT is_banned AND avatar_photo IS NOT NULL', [username || '']);
  return r.rows[0] ? { data: r.rows[0].avatar_photo, mime: r.rows[0].avatar_mime } : null;
}

// ---------- Filters (bought with tokens; tokens go to the platform) ----------
const FILTERS = {
  noir:     { name: 'Noir',       price: 0 },
  warm:     { name: 'Golden Hour', price: 0 },
  neon:     { name: 'Neon Glow',  price: 20 },
  vapor:    { name: 'Vaporwave',  price: 25 },
  glitch:   { name: 'Glitch',     price: 30 },
  comic:    { name: 'Comic',      price: 30 },
  shades:   { name: 'Cool Shades', price: 40 },
  crown:    { name: 'Crown',      price: 50 },
  hearts:   { name: 'Heart Eyes', price: 40 },
  devil:    { name: 'Devil Horns', price: 50 }
};

async function buyFilter(userId, key) {
  const f = FILTERS[key];
  if (!f) throw new Error('Unknown filter.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const u = (await client.query('SELECT tokens, reward_halves, filters FROM users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
    if ((u.filters || []).includes(key) || f.price === 0) throw new Error('You already have this filter.');
    if (spendable(u) < f.price) throw new Error('Not enough tokens.');
    // Platform purchases use promotional reward tokens first, then regular tokens.
    const fromReward = Math.min(Math.floor((u.reward_halves || 0) / 2), f.price);
    await client.query('UPDATE users SET tokens = tokens - $1::int, reward_halves = reward_halves - $2::int, filters = array_append(filters, $3) WHERE id=$4',
      [f.price - fromReward, fromReward * 2, key, userId]);
    await client.query("INSERT INTO ledger (kind, from_user, amount, net) VALUES ('filter_purchase', $1, $2, $2)", [userId, f.price]);
    await client.query('COMMIT');
    return { key, price: f.price };
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

async function ownedFilters(userId) {
  const r = await pool.query('SELECT filters FROM users WHERE id=$1', [userId]);
  return r.rows[0]?.filters || [];
}

// ---------- Account security ----------
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const RESET_TTL_MINUTES = 60;
const RESETS_PER_HOUR = 3;
const RECOVERY_CODE_COUNT = 8;
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function checkNewPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new Error('Password must be at least 8 characters.');
  if (pw.length > 200) throw new Error('Password is too long.');
}
function normalizeEmail(email) {
  email = String(email ?? '').trim().toLowerCase();
  if (!email) return null;
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new Error('Enter a valid email address.');
  return email;
}

async function setPasswordAndKillSessions(client, userId, newPassword, keepToken) {
  await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(newPassword), userId]);
  if (keepToken) await client.query('DELETE FROM sessions WHERE user_id = $1 AND token <> $2', [userId, keepToken]);
  else await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  // Any outstanding reset links stop working once the password changes.
  await client.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [userId]);
}

// Logged-in change: needs the current password; signs out every other session.
async function changePassword(userId, current, next, keepToken) {
  checkNewPassword(next);
  const u = (await pool.query('SELECT password_hash FROM users WHERE id = $1', [userId])).rows[0];
  if (!u || !checkPassword(String(current || ''), u.password_hash)) throw new Error('Current password is wrong.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await setPasswordAndKillSessions(client, userId, next, keepToken);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

async function verifyPassword(userId, password) {
  const u = (await pool.query('SELECT password_hash FROM users WHERE id = $1', [userId])).rows[0];
  if (!u || !checkPassword(String(password || ''), u.password_hash)) throw new Error('Password is wrong.');
}

async function setEmail(userId, email) {
  email = normalizeEmail(email);
  try {
    await pool.query('UPDATE users SET email = $1 WHERE id = $2', [email, userId]);
  } catch (e) {
    if (e.code === '23505') throw new Error('That email is already in use.');
    throw e;
  }
  return email;
}

// Forgot password. Returns { user, token } when a reset email should go out; null otherwise
// (unknown account, no email, banned, or 3 requests already this hour). Callers must answer the same either way.
async function createPasswordReset(identifier) {
  identifier = String(identifier || '').trim();
  if (!identifier) return null;
  const byEmail = identifier.includes('@');
  const r = await pool.query(
    byEmail ? 'SELECT id, username, email, is_banned FROM users WHERE email = $1'
            : 'SELECT id, username, email, is_banned FROM users WHERE lower(username) = lower($1)',
    [byEmail ? identifier.toLowerCase() : identifier]);
  const u = r.rows[0];
  if (!u || !u.email || u.is_banned) return null;
  const n = (await pool.query(
    "SELECT count(*)::int AS n FROM password_resets WHERE user_id = $1 AND created_at > now() - interval '1 hour'", [u.id])).rows[0].n;
  if (n >= RESETS_PER_HOUR) return null;
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(
    `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '${RESET_TTL_MINUTES} minutes')`,
    [u.id, sha256(token)]);
  return { user: { id: u.id, username: u.username, email: u.email }, token };
}

async function resetPasswordWithToken(token, newPassword) {
  checkNewPassword(newPassword);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `UPDATE password_resets SET used_at = now()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id`, [sha256(String(token || ''))]);
    if (!r.rows.length) throw new Error('This reset link is invalid or has expired. Request a new one.');
    await setPasswordAndKillSessions(client, r.rows[0].user_id, newPassword);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

// Recovery codes: 8 one-time codes, shown once, stored as SHA-256. Generating a new set replaces the old one.
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
  const bytes = crypto.randomBytes(10);
  let s = '';
  for (const b of bytes) s += alphabet[b % 32];
  return s.slice(0, 5) + '-' + s.slice(5);
}
async function generateRecoveryCodes(userId) {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newCode);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
    for (const c of codes) await client.query('INSERT INTO recovery_codes (user_id, code_hash) VALUES ($1, $2)', [userId, sha256(normCode(c))]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  return codes;
}
async function recoveryCodesLeft(userId) {
  return (await pool.query('SELECT count(*)::int AS n FROM recovery_codes WHERE user_id = $1 AND used_at IS NULL', [userId])).rows[0].n;
}
async function resetPasswordWithRecoveryCode(username, code, newPassword) {
  checkNewPassword(newPassword);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const u = (await client.query('SELECT id, is_banned FROM users WHERE lower(username) = lower($1)', [String(username || '').trim()])).rows[0];
    const r = u && !u.is_banned ? await client.query(
      `UPDATE recovery_codes SET used_at = now() WHERE id = (
         SELECT id FROM recovery_codes WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL LIMIT 1) RETURNING id`,
      [u.id, sha256(normCode(code))]) : { rows: [] };
    if (!r.rows.length) throw new Error('That username and recovery code do not match.');
    await setPasswordAndKillSessions(client, u.id, newPassword);
    await client.query('COMMIT');
    return { codesLeft: await recoveryCodesLeft(u.id) };
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

// Admin accounts (ADMIN_USERNAMES) always count as active members, with or without a subscription.
async function memberStatus(userId) {
  const r = await pool.query('SELECT username, member_status FROM users WHERE id = $1', [userId]);
  const u = r.rows[0];
  if (u && admins.isAdmin(u)) return 'active';
  return u?.member_status || 'none';
}

async function logReport(reporter, reported, reason) {
  if (!enabled) return;
  await pool.query('INSERT INTO reports (reporter, reported, reason) VALUES ($1, $2, $3)', [reporter, reported, reason]);
}

module.exports = { enabled, pool, init, grandfatherMembers, signupFull, createSession,
  changePassword, verifyPassword, setEmail, createPasswordReset, resetPasswordWithToken, generateRecoveryCodes,
  recoveryCodesLeft, resetPasswordWithRecoveryCode, RESET_TTL_MINUTES, RESETS_PER_HOUR, memberStatus, JOIN_TOKENS, signup, login, logout, userFromToken, history, transfer, userIdByName,
  TRANSFERS_OFF_MESSAGE, requestCashout, listCashouts, backfillCashoutFees, cashoutBreakdown, CASHOUT_FEE_BPS, TOKEN_CENTS, claimDaily, getProfile, updateProfile, buyFilter, ownedFilters, FILTERS, AVATARS, ACCENTS, BANNERS, logReport, spendable, balanceOf, migrateVideosToPosts, avatarUrl, setAvatarPhoto, clearAvatarPhoto, getAvatarPhoto, AVATAR_PHOTO_MAX, DAILY_BONUS, FEE_BPS, SIGNUP_BONUS, MIN_CASHOUT };
