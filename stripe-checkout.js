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

  // "Join for $20" prompt shown when a non-member tries to match.
  POC.showJoin = () => {
    let m = $('join-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'join-modal';
      m.className = 'fixed inset-0 z-[95] bg-dark-900/90 backdrop-blur flex items-center justify-center p-6';
      m.innerHTML = `<div class="max-w-sm w-full bg-dark-800 border border-indigo-500/60 rounded-2xl p-6 shadow-2xl text-center space-y-3">
        <h2 class="text-xl font-bold">Become a member to match</h2>
        <p class="text-sm text-slate-300">$20 to join (includes your first month and 50 tokens), then $1.99/month. Cancel anytime.</p>
        <button id="join-modal-btn" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl">Join for $20</button>
        <button id="join-modal-close" class="text-sm text-slate-400 underline">Not now</button></div>`;
      document.body.appendChild(m);
      $('join-modal-close').addEventListener('click', () => m.classList.add('hidden'));
      $('join-modal-btn').addEventListener('click', (e) => POC.join(e.currentTarget));
    }
    m.classList.remove('hidden');
  };
  // Used by webrtc.js before starting: true when this user must join first.
  POC.needsMembership = () => !!(cfg.stripeEnabled && POC.me && !POC.me.member);

  function render() {
    const join = $('join-btn'), p15 = $('pack15-btn'), p100 = $('pack100-btn'), lim = $('pack15-limit');
    const on = cfg.stripeEnabled;
    const style = (b, enabled) => { if (!b) return; b.disabled = !enabled; b.classList.toggle('cursor-not-allowed', !enabled); b.classList.toggle('opacity-60', !enabled); };
    if (join) {
      const member = !!POC.me?.member;
      join.textContent = !on ? 'Sign up (coming soon)' : member ? "You're a member" : POC.me ? 'Join for $20' : 'Sign up & join for $20';
      style(join, on && !member);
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
