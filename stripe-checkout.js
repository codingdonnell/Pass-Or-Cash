// Pass or Cash: Stripe Checkout buttons, membership prompt, and post-payment toast.
// Loaded after wallet.js. Buttons stay "coming soon" unless /api/config says stripeEnabled.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  let cfg = { stripeEnabled: false, pack15DailyLimit: 2 };

  // ---------- Payments paused (admin switch on /admin) ----------
  // While on, every card checkout is off (the server answers 503 too). Free join, tips and token features keep working.
  const PAUSED_MSG = 'Card payments are briefly paused while we finish a routine payment-provider review. You can still join free and use the app; paid memberships and token packs will be back soon.';
  let pausedResolve;
  POC.paymentsPausedReady = new Promise((r) => { pausedResolve = r; });
  POC.isPaymentsPaused = () => !!cfg.paymentsPaused;
  const pausedMsg = () => cfg.paymentsPausedMessage || PAUSED_MSG;
  POC.pausedMessage = pausedMsg;
  (() => {
    if (document.getElementById('poc-paused-css')) return;
    const st = document.createElement('style'); st.id = 'poc-paused-css';
    st.textContent = `.poc-paused { display: flex; gap: 10px; align-items: flex-start; text-align: left; margin: 0 0 16px; padding: 12px 14px; border-radius: 16px;
        background: linear-gradient(120deg, rgba(255,207,100,.16), rgba(255,111,181,.14) 55%, rgba(87,216,255,.12)); border: 1px solid rgba(255,207,100,.45);
        color: #fffaf2; font-size: 14px; line-height: 1.45; box-shadow: 0 0 0 1px rgba(255,255,255,.04), 0 10px 30px rgba(10,5,25,.28), 0 0 24px rgba(255,207,100,.12); }
      .poc-paused .poc-paused-ico { flex: none; width: 30px; height: 30px; border-radius: 999px; display: grid; place-items: center; font-size: 15px;
        background: linear-gradient(135deg, #ffcf64, #ff6fb5); color: #241438; box-shadow: 0 0 14px rgba(255,111,181,.35); }
      .poc-paused b { display: block; font-weight: 800; color: #ffcf64; margin-bottom: 1px; }
      .poc-paused.compact { margin: 6px 0; padding: 8px 10px; gap: 8px; font-size: 11.5px; border-radius: 12px; line-height: 1.35; }
      .poc-paused.compact .poc-paused-ico { width: 22px; height: 22px; font-size: 11px; }
      .poc-paused.compact b { font-size: 12px; }
      @media (max-width: 480px) { .poc-paused { font-size: 13px; padding: 10px 12px; } }`;
    document.head.appendChild(st);
  })();
  POC.pausedBanner = (compact = false) => `<div class="poc-paused${compact ? ' compact' : ''}" role="status" data-poc-paused><span class="poc-paused-ico" aria-hidden="true">⏸</span><span><b>Card payments paused</b>${esc(pausedMsg())}</span></div>`;
  const putBanner = (where, pos = 'afterbegin', compact = false) => {
    if (!where || where.querySelector(':scope > [data-poc-paused]') || (pos !== 'afterbegin' && pos !== 'beforeend' && where.parentElement?.querySelector(':scope > [data-poc-paused]'))) return;
    where.insertAdjacentHTML(pos, POC.pausedBanner(compact));
  };
  // Dynamic screens (pay-to-unlock cards, fan subscribe sheet, boost buttons): add the banner wherever they show up.
  function decoratePaused(rootEl = document) {
    if (!cfg.paymentsPaused) return;
    rootEl.querySelectorAll?.('[data-buy]').forEach((b) => putBanner(b.parentElement, 'afterbegin', true));
    rootEl.querySelectorAll?.('.w3-sheet').forEach((sh) => { if (/subscri/i.test(sh.getAttribute('aria-label') || '')) putBanner(sh.firstElementChild, 'afterend', true); });
    rootEl.querySelectorAll?.('[data-boost]').forEach((b) => { b.disabled = true; b.classList.add('opacity-50', 'cursor-not-allowed'); putBanner(b.parentElement, 'beforebegin', true); });
  }
  POC.decoratePaused = decoratePaused;

  function toast(text, ok = true) {
    let el = $('poc-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'poc-toast';
      el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:120;padding:10px 18px;border-radius:999px;font-weight:600;font-size:14px;color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.4);max-width:90vw;text-align:center';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.background = ok ? '#059669' : '#e11d48';
    el.style.display = 'block';
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { el.style.display = 'none'; }, 5000);
  }
  POC.toast = toast;

  // ---------- Required consent checkbox (compliance 2026-12-31) ----------
  // The text comes from /api/config (consent.js) so what is shown is exactly what the server stores.
  const consentText = (product) => cfg.consent?.texts?.[product] || '';
  const merchantLine = () => cfg.consent?.merchant || 'Merchant: Ancient Intelligenz LLC · Danville, Virginia, United States · support@passorcash.com · Phone: (434) 347-9316';
  const linkify = (t) => esc(t).replace('Terms and Refund Policy', '<a href="/terms" target="_blank" class="underline">Terms</a> and <a href="/refunds" target="_blank" class="underline">Refund Policy</a>');
  POC.consentBoxHtml = (product, id) => `<label class="flex gap-2 text-left text-xs text-slate-300 items-start"><input type="checkbox" id="${id}" data-consent="${esc(product)}" class="mt-0.5 shrink-0"> <span>${linkify(consentText(product))}</span></label><p class="text-xs text-slate-400 text-left" data-merchant>${esc(merchantLine())}</p>`;
  POC.consentBody = () => ({ consent: true, consentVersion: cfg.consent?.version });
  // A small sheet: what you're buying, the price, the unticked box, and "Continue to checkout" (disabled until ticked).
  // Resolves true when the box was ticked and Continue pressed.
  POC.askConsent = (product, { title, lines = [] } = {}) => new Promise((resolve) => {
    let m = $('consent-modal');
    if (!m) { m = document.createElement('div'); m.id = 'consent-modal'; m.className = 'fixed inset-0 z-[97] bg-dark-900/90 backdrop-blur flex items-center justify-center p-6'; document.body.appendChild(m); }
    m.innerHTML = `<div class="max-w-sm w-full bg-dark-800 border border-indigo-500/60 rounded-2xl p-6 shadow-2xl space-y-3" role="dialog" aria-modal="true" aria-label="${esc(title || 'Checkout')}">
      <h2 class="text-lg font-bold">${esc(title || 'Checkout')}</h2>
      ${lines.map((l) => `<p class="text-sm text-slate-200">${esc(l)}</p>`).join('')}
      ${POC.consentBoxHtml(product, 'consent-modal-agree')}
      <button id="consent-modal-go" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl disabled:opacity-40 disabled:cursor-not-allowed" disabled>Continue to checkout</button>
      <button id="consent-modal-x" class="block w-full text-sm text-slate-400 underline">Cancel</button></div>`;
    m.classList.remove('hidden');
    const box = $('consent-modal-agree'), go = $('consent-modal-go');
    box.addEventListener('change', () => { go.disabled = !box.checked; });
    const done = (v) => { m.classList.add('hidden'); resolve(v); };
    go.addEventListener('click', () => done(box.checked));
    $('consent-modal-x').addEventListener('click', () => done(false));
  });

  async function startCheckout(path, body, btn) {
    if (!cfg.stripeEnabled) return;
    if (cfg.paymentsPaused && path !== '/api/checkout/portal') { toast(pausedMsg(), false); return; }
    if (!POC.me) { POC.openAuth?.('signup'); return; }
    const label = btn?.textContent;
    if (btn) { btn.disabled = true; btn.textContent = 'Opening checkout...'; }
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) { location.href = data.url; return; }
      if (data.paymentsPaused) { cfg.paymentsPaused = true; decoratePaused(); }
      if (data.emailRequired) { POC.showJoin?.(); $('join-modal-email-row')?.classList.remove('hidden'); }
      toast(data.error || 'Could not start checkout.', false);
      if (res.status === 409) await POC.refresh?.();
    } catch { toast('Could not start checkout.', false); }
    if (btn) { btn.disabled = false; btn.textContent = label; }
    render();
  }
  POC.startCheckout = startCheckout;
  // Join: always through the join sheet, which carries the renewal terms and the required checkbox.
  POC.join = (btn) => {
    const agreed = $('join-modal-agree');
    if (!$('join-modal') || $('join-modal').classList.contains('hidden') || !agreed?.checked) { POC.showJoin(); return; }
    return startCheckout('/api/checkout/join', POC.consentBody(), btn);
  };
  POC.buyTokens = async (pack, btn) => {
    if (!cfg.stripeEnabled) return;
    if (cfg.paymentsPaused) { toast(pausedMsg(), false); return; }
    if (!POC.me) { POC.openAuth?.('signup'); return; }
    const price = pack === '15' ? '$3' : '$10';
    if (!(await POC.askConsent('tokens', { title: `Buy ${pack} tokens – ${price}`, lines: [`${pack} tokens for ${price}, one-time purchase (not a subscription).`] }))) return;
    return startCheckout('/api/checkout/tokens', { pack, ...POC.consentBody() }, btn);
  };

  // Join free: free tier (0 tokens, no join tokens). Signs the visitor up first if needed.
  POC.joinFree = async (btn) => {
    if (!POC.me) { POC.openAuth?.('signup'); return; }
    const label = btn?.textContent;
    if (btn) { btn.disabled = true; btn.textContent = 'Joining...'; }
    try {
      const r = await fetch('/api/join/free', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        toast("You're in! Free membership is on. Upgrade anytime for 50 tokens and every feature.");
        $('join-modal')?.classList.add('hidden');
        await POC.refresh?.();
        POC.pop?.celebrate("🎉 You're in! Welcome to Pass or Cash");
      } else toast(d.error || 'Could not join right now.', false);
    } catch { toast('Could not join right now.', false); }
    if (btn) { btn.disabled = false; btn.textContent = label; }
    render();
  };

  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // One modal, two modes:
  //   POC.showJoin()            — not joined yet: "Join free" or "Join for $10" (+ promo code).
  //   POC.showUpgrade(feature)  — free member hit a paid-only feature: "Upgrade to unlock" → the $10 join.
  function openModal(feature) {
    let m = $('join-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'join-modal';
      m.className = 'fixed inset-0 z-[95] bg-dark-900/90 backdrop-blur flex items-center justify-center p-6';
      m.innerHTML = `<div class="max-w-sm w-full bg-dark-800 border border-indigo-500/60 rounded-2xl p-6 shadow-2xl text-center space-y-3">
        <h2 id="join-modal-title" class="text-xl font-bold">Join Pass or Cash</h2>
        <p id="join-modal-text" class="text-sm text-slate-300"></p>
        <ul id="join-modal-perks" class="text-left text-sm text-slate-300 space-y-1"></ul>
        <div id="join-modal-email-row" class="hidden text-left space-y-1"><label for="join-modal-email" class="text-xs text-slate-300">Email for your membership confirmation, renewal reminders and receipts (required)</label>
        <div class="flex gap-2"><input id="join-modal-email" type="email" autocomplete="email" class="flex-1 min-w-0 bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm" placeholder="you@example.com"><button id="join-modal-email-save" type="button" class="px-3 rounded-lg bg-dark-700 hover:bg-dark-600 text-sm">Save</button></div><p id="join-modal-email-msg" class="text-xs"></p></div>
        <div id="join-modal-consent" class="space-y-1">${POC.consentBoxHtml('join', 'join-modal-agree')}</div>
        <button id="join-modal-btn" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl disabled:opacity-40 disabled:cursor-not-allowed" disabled>Join – $10 today, then $1.99/mo</button>
        <button id="join-modal-free" class="w-full bg-dark-700 hover:bg-dark-600 text-white font-semibold py-3 rounded-xl">Join free</button>
        <button id="join-modal-promo" class="block w-full text-sm text-amber-300 underline">Have a promo code?</button>
        <div id="join-modal-promo-box" class="hidden space-y-2"><input id="join-modal-code" maxlength="40" autocomplete="off" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-center uppercase" placeholder="Enter code">
        <button id="join-modal-redeem" class="w-full bg-amber-500 hover:bg-amber-400 text-dark-900 font-semibold py-2 rounded-xl">Redeem code</button><p id="join-modal-msg" class="text-sm text-rose-300"></p></div>
        <button id="join-modal-close" class="text-sm text-slate-400 underline">Not now</button></div>`;
      document.body.appendChild(m);
      $('join-modal-close').addEventListener('click', () => m.classList.add('hidden'));
      $('join-modal-btn').addEventListener('click', (e) => { if ($('join-modal-agree')?.checked) startCheckout('/api/checkout/join', POC.consentBody(), e.currentTarget); });
      $('join-modal-email-save').addEventListener('click', async () => {
        const msg = $('join-modal-email-msg');
        const r = await fetch('/api/account/email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('join-modal-email').value.trim() }) });
        const d = await r.json().catch(() => ({}));
        msg.className = 'text-xs ' + (r.ok ? 'text-emerald-300' : 'text-rose-300'); msg.textContent = r.ok ? 'Saved.' : (d.error || 'Could not save.');
        if (r.ok) { await POC.refresh?.(); setTimeout(() => $('join-modal-email-row').classList.add('hidden'), 800); }
      });
      $('join-modal-free').addEventListener('click', (e) => POC.joinFree(e.currentTarget));
      $('join-modal-promo').addEventListener('click', () => { $('join-modal-promo-box').classList.remove('hidden'); $('join-modal-code').focus(); });
      $('join-modal-redeem').addEventListener('click', async () => {
        const msg = $('join-modal-msg');
        if (!POC.me) { msg.textContent = 'Sign up or log in first, then redeem your code.'; return; }
        const r = await fetch('/api/promo/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: $('join-modal-code').value }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { msg.textContent = d.error || 'Could not redeem.'; return; }
        msg.className = 'text-sm text-emerald-300'; msg.textContent = "You're a member! Reloading...";
        setTimeout(() => location.reload(), 900);
      });
    }
    const paidOnly = cfg.paidOnly || {};
    const upgrade = !!feature;
    $('join-modal-title').textContent = upgrade ? 'Upgrade to unlock' : 'Join Pass or Cash';
    $('join-modal-text').innerHTML = upgrade
      ? `<b>${esc(paidOnly[feature] || 'This feature')}</b> is for paid members. Membership is $10 today for your first 30 days (plus 50 tokens), then $1.99/month, charged automatically until you cancel. Cancel anytime in Account settings.`
      : 'Join free to match, chat, post, message friends, join rooms, watch live and play games. Or become a member: $10 today for your first 30 days (plus 50 tokens), then $1.99/month, charged automatically until you cancel. Cancel anytime in Account settings.';
    $('join-modal-perks').innerHTML = Object.values(paidOnly).length
      ? `<li class="text-xs uppercase tracking-wider text-indigo-300 font-semibold">${upgrade ? 'Paid members also get' : 'Paid unlocks'}</li>` + Object.values(paidOnly).map((t) => `<li>✓ ${esc(t)}</li>`).join('')
      : '';
    $('join-modal-btn').textContent = upgrade ? 'Upgrade – $10 today, then $1.99/mo' : 'Join – $10 today, then $1.99/mo';
    // Fresh, unticked box every time (text from /api/config, the same text the server stores).
    $('join-modal-consent').innerHTML = POC.consentBoxHtml('join', 'join-modal-agree');
    $('join-modal-agree').addEventListener('change', () => { $('join-modal-btn').disabled = !$('join-modal-agree').checked; });
    $('join-modal-btn').disabled = true;
    // Paid membership needs an email (confirmation, renewal reminder, receipts).
    $('join-modal-email-row').classList.toggle('hidden', !(POC.me && !POC.me.email));
    $('join-modal-free').classList.toggle('hidden', upgrade || POC.me?.tier === 'free' || POC.me?.tier === 'paid');
    // Payments paused: no $10 button; the banner explains, and Join free stays.
    const paused = !!cfg.paymentsPaused;
    $('join-modal-btn').classList.toggle('hidden', paused);
    $('join-modal-consent').classList.toggle('hidden', paused);
    let pb = $('join-modal-paused');
    if (paused && !pb) { $('join-modal-text').insertAdjacentHTML('beforebegin', `<div id="join-modal-paused">${POC.pausedBanner(true)}</div>`); pb = $('join-modal-paused'); }
    if (pb) pb.classList.toggle('hidden', !paused);
    m.classList.remove('hidden');
  }
  POC.showJoin = () => openModal(null);
  POC.showUpgrade = (feature) => openModal(feature || 'this');
  // Server 403 bodies carry upgradeRequired / joinRequired: show the right prompt. Returns true when handled.
  POC.handleGate = (data) => {
    if (data?.upgradeRequired) { POC.showUpgrade(data.feature); return true; }
    if (data?.joinRequired) { POC.showJoin(); return true; }
    return false;
  };
  // Used by webrtc.js before starting: true when this user must join (free or paid) first.
  POC.needsMembership = () => !!(cfg.stripeEnabled && POC.me && (POC.me.tier ? POC.me.tier === 'none' : !POC.me.member));
  // True when a paid-only feature (a key of PAID_ONLY in tiers.js) is locked for this user.
  POC.isLocked = (feature) => !!(cfg.stripeEnabled && POC.me && (POC.me.locked || []).includes(feature));

  function render() {
    const join = $('join-btn'), p15 = $('pack15-btn'), p100 = $('pack100-btn'), lim = $('pack15-limit');
    const on = cfg.stripeEnabled;
    const paused = !!(on && cfg.paymentsPaused);
    const style = (b, enabled) => { if (!b) return; b.disabled = !enabled; b.classList.toggle('cursor-not-allowed', !enabled); b.classList.toggle('opacity-60', !enabled); };
    if (join) {
      const member = !!POC.me?.member;
      const free = POC.me?.tier === 'free';
      join.textContent = !on ? 'Sign up (coming soon)' : member ? "You're a member" : paused ? 'Paid membership paused' : free ? 'Upgrade – $10 today, then $1.99/mo' : POC.me ? 'Join – $10 today, then $1.99/mo' : 'Sign up & join – $10 today, then $1.99/mo';
      style(join, on && !member && !paused);
    }
    const jf = $('join-free-btn');
    if (jf) {
      const t = POC.me?.tier;
      jf.textContent = !on ? 'Coming soon' : !POC.me ? 'Sign up free' : t === 'paid' ? "You're a paid member" : t === 'free' ? "You're a free member" : 'Join free';
      style(jf, on && (!POC.me || t === 'none' || !t));
    }
    const left = POC.me?.pack15Left;
    if (p15) {
      const usedUp = on && POC.me && left === 0;
      p15.textContent = !on ? 'Coming soon' : paused ? 'Paused for now' : usedUp ? '15 for $3 · limit reached' : 'Buy 15 tokens – $3';
      style(p15, on && !usedUp && !paused);
    }
    if (lim) {
      lim.textContent = on && POC.me && typeof left === 'number' ? `Limit ${cfg.pack15DailyLimit} per day · ${left} left today` : `Limit ${cfg.pack15DailyLimit} per day`;
    }
    const bill = $('billing-btn');
    if (bill) bill.classList.toggle('hidden', !(on && (POC.me?.billing || POC.me?.membership?.billing)));
    if (p100) { p100.textContent = !on ? 'Coming soon' : paused ? 'Paused for now' : 'Buy 100 tokens – $10'; style(p100, on && !paused); }
    // Merchant country next to the checkout buttons (Visa §5.8.4.1).
    const pricingEl = $('pricing');
    if (pricingEl && !$('pricing-merchant')) { const g = pricingEl.querySelector(':scope > .grid'); g?.insertAdjacentHTML('afterend', `<p id="pricing-merchant" class="mt-4 text-center text-sm text-slate-300">${esc(merchantLine())}</p>`); }
    // Banner on the pricing / join section (join + token packs) and next to the wallet's "Buy tokens".
    const pricing = $('pricing');
    if (pricing) {
      const grid = pricing.querySelector(':scope > .grid');
      const have = $('pricing-paused');
      if (paused && !have && grid) grid.insertAdjacentHTML('beforebegin', `<div id="pricing-paused">${POC.pausedBanner()}</div>`);
      else if (!paused && have) have.remove();
    }
    if (paused) decoratePaused();
  }
  POC.renderPayments = render;

  // Keep the buttons in sync with every wallet refresh.
  const origRefresh = POC.refresh;
  if (origRefresh) POC.refresh = async (...a) => { await origRefresh(...a); render(); };

  // "Manage membership": the in-site membership screen (cancel works there without the provider's portal).
  $('billing-btn')?.addEventListener('click', () => { $('wallet-modal')?.classList.add('hidden'); POC.openMembership?.(); });
  $('join-btn')?.addEventListener('click', (e) => POC.join(e.currentTarget));
  $('join-free-btn')?.addEventListener('click', (e) => POC.joinFree(e.currentTarget));
  // Promo code entry next to the main Join button.
  (() => {
    const jb = $('join-btn'); if (!jb || $('promo-link')) return;
    const l = document.createElement('button'); l.id = 'promo-link'; l.type = 'button';
    l.className = 'block mx-auto mt-2 text-sm text-amber-300 underline'; l.textContent = 'Have a promo code?';
    l.addEventListener('click', () => { POC.showJoin(); $('join-modal-promo')?.click(); });
    jb.insertAdjacentElement('afterend', l);
  })();
  $('pack15-btn')?.addEventListener('click', (e) => POC.buyTokens('15', e.currentTarget));
  $('pack100-btn')?.addEventListener('click', (e) => POC.buyTokens('100', e.currentTarget));

  (async () => {
    try { cfg = { ...cfg, ...(await (await fetch('/api/config')).json()) }; } catch {}
    pausedResolve(!!(cfg.stripeEnabled && cfg.paymentsPaused));
    render();
    if (cfg.paymentsPaused) {
      let queued = false; // one pass per frame, however many nodes were added
      new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; decoratePaused(); }); })
        .observe(document.body, { childList: true, subtree: true });
    }
    const q = new URLSearchParams(location.search);
    const paid = q.get('paid');
    if (paid || q.get('canceled')) {
      history.replaceState(null, '', location.pathname + location.hash);
      if (paid === 'join') toast("Welcome! You're a member. Your 50 tokens are on the way.");
      else if (paid === 'tokens') toast('Payment received. Your tokens are on the way.');
      else if (paid === 'gift') toast('Payment received. Your gift pack is on its way to your friend.');
      else if (paid === 'reinstate') { toast('Payment received. Your account is being reinstated. Log in in a moment; you start from 0 tokens.'); setTimeout(() => POC.openAuth?.('login'), 2500); }
      else toast('Checkout canceled. You were not charged.', false);
      if (paid) {
        // The webhook can land a moment after the redirect: refresh now and again shortly.
        for (const ms of [500, 3000, 8000]) setTimeout(() => POC.refresh?.(), ms);
      }
    }
  })();
})();
