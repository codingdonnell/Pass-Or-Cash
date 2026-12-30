// Pass or Cash: Stripe Checkout buttons, membership prompt, and post-payment toast.
// Loaded after wallet.js. Buttons stay "coming soon" unless /api/config says stripeEnabled.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  let cfg = { stripeEnabled: false, pack15DailyLimit: 2 };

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

  async function startCheckout(path, body, btn) {
    if (!cfg.stripeEnabled) return;
    if (!POC.me) { POC.openAuth?.('signup'); return; }
    const label = btn?.textContent;
    if (btn) { btn.disabled = true; btn.textContent = 'Opening checkout...'; }
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) { location.href = data.url; return; }
      toast(data.error || 'Could not start checkout.', false);
      if (res.status === 409) await POC.refresh?.();
    } catch { toast('Could not start checkout.', false); }
    if (btn) { btn.disabled = false; btn.textContent = label; }
    render();
  }
  POC.join = (btn) => startCheckout('/api/checkout/join', {}, btn);
  POC.buyTokens = (pack, btn) => startCheckout('/api/checkout/tokens', { pack }, btn);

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
  //   POC.showJoin()            — not joined yet: "Join free" or "Join for $20" (+ promo code).
  //   POC.showUpgrade(feature)  — free member hit a paid-only feature: "Upgrade to unlock" → the $20 join.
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
        <button id="join-modal-btn" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl">Join for $20</button>
        <button id="join-modal-free" class="w-full bg-dark-700 hover:bg-dark-600 text-white font-semibold py-3 rounded-xl">Join free</button>
        <button id="join-modal-promo" class="block w-full text-sm text-amber-300 underline">Have a promo code?</button>
        <div id="join-modal-promo-box" class="hidden space-y-2"><input id="join-modal-code" maxlength="40" autocomplete="off" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-center uppercase" placeholder="Enter code">
        <button id="join-modal-redeem" class="w-full bg-amber-500 hover:bg-amber-400 text-dark-900 font-semibold py-2 rounded-xl">Redeem code</button><p id="join-modal-msg" class="text-sm text-rose-300"></p></div>
        <button id="join-modal-close" class="text-sm text-slate-400 underline">Not now</button></div>`;
      document.body.appendChild(m);
      $('join-modal-close').addEventListener('click', () => m.classList.add('hidden'));
      $('join-modal-btn').addEventListener('click', (e) => POC.join(e.currentTarget));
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
      ? `<b>${esc(paidOnly[feature] || 'This feature')}</b> is for paid members. $20 to upgrade (your first month and 50 tokens), then $1.99/month. Cancel anytime.`
      : 'Join free to match, chat, post, message friends, join rooms, watch live and tip. Or join for $20 (first month + 50 tokens, then $1.99/month) to unlock everything.';
    $('join-modal-perks').innerHTML = Object.values(paidOnly).length
      ? `<li class="text-xs uppercase tracking-wider text-indigo-300 font-semibold">${upgrade ? 'Paid members also get' : 'Paid unlocks'}</li>` + Object.values(paidOnly).map((t) => `<li>✓ ${esc(t)}</li>`).join('')
      : '';
    $('join-modal-btn').textContent = upgrade ? 'Upgrade for $20' : 'Join for $20';
    $('join-modal-free').classList.toggle('hidden', upgrade || POC.me?.tier === 'free' || POC.me?.tier === 'paid');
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
    const style = (b, enabled) => { if (!b) return; b.disabled = !enabled; b.classList.toggle('cursor-not-allowed', !enabled); b.classList.toggle('opacity-60', !enabled); };
    if (join) {
      const member = !!POC.me?.member;
      const free = POC.me?.tier === 'free';
      join.textContent = !on ? 'Sign up (coming soon)' : member ? "You're a member" : free ? 'Upgrade for $20' : POC.me ? 'Join for $20' : 'Sign up & join for $20';
      style(join, on && !member);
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
      p15.textContent = !on ? 'Coming soon' : usedUp ? '15 for $3 · limit reached' : 'Buy 15 for $3';
      style(p15, on && !usedUp);
    }
    if (lim) {
      lim.textContent = on && POC.me && typeof left === 'number' ? `Limit ${cfg.pack15DailyLimit} per day · ${left} left today` : `Limit ${cfg.pack15DailyLimit} per day`;
    }
    const bill = $('billing-btn');
    if (bill) bill.classList.toggle('hidden', !(on && POC.me?.billing));
    if (p100) { p100.textContent = on ? 'Buy 100 for $10' : 'Coming soon'; style(p100, on); }
  }
  POC.renderPayments = render;

  // Keep the buttons in sync with every wallet refresh.
  const origRefresh = POC.refresh;
  if (origRefresh) POC.refresh = async (...a) => { await origRefresh(...a); render(); };

  $('billing-btn')?.addEventListener('click', (e) => startCheckout('/api/checkout/portal', {}, e.currentTarget));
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
    render();
    const q = new URLSearchParams(location.search);
    const paid = q.get('paid');
    if (paid || q.get('canceled')) {
      history.replaceState(null, '', location.pathname + location.hash);
      if (paid === 'join') toast("Welcome! You're a member. Your 50 tokens are on the way.");
      else if (paid === 'tokens') toast('Payment received. Your tokens are on the way.');
      else if (paid === 'reinstate') { toast('Payment received. Your account is being reinstated. Log in in a moment; you start from 0 tokens.'); setTimeout(() => POC.openAuth?.('login'), 2500); }
      else toast('Checkout canceled. You were not charged.', false);
      if (paid) {
        // The webhook can land a moment after the redirect: refresh now and again shortly.
        for (const ms of [500, 3000, 8000]) setTimeout(() => POC.refresh?.(), ms);
      }
    }
  })();
})();
