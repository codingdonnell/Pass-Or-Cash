// Pass or Cash: compliance screens (2026-12-31).
// - Membership: see price / next charge, Cancel membership (one confirm, no provider portal), undo a cancel.
// - Strikes & appeals: your strikes, free Appeal on each, the 7-day lock banner, and the banned-login appeal.
// - Gift a token pack: buy a 15- or 100-token pack by card for a friend (friends only, 2 a day, 10 a month).
// Loaded after stripe-checkout.js (uses POC.askConsent / POC.consentBody / POC.toast).
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = (d) => (d ? new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '');
  const call = async (method, path, body) => {
    const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong.'), { data: d, status: r.status });
    return d;
  };
  const toast = (t, ok = true) => (POC.toast ? POC.toast(t, ok) : alert(t));
  const btn = 'w-full font-semibold py-3 rounded-xl disabled:opacity-40 disabled:cursor-not-allowed';
  function sheet(id, inner, label) {
    let m = $(id);
    if (!m) { m = document.createElement('div'); m.id = id; m.className = 'fixed inset-0 z-[97] bg-dark-900/90 backdrop-blur flex items-center justify-center p-6 overflow-y-auto'; document.body.appendChild(m); }
    m.innerHTML = `<div class="max-w-md w-full bg-dark-800 border border-dark-700 rounded-2xl p-6 shadow-2xl space-y-4 my-auto" role="dialog" aria-modal="true" aria-label="${esc(label)}">
      <div class="flex justify-between items-center"><h2 class="text-xl font-bold">${esc(label)}</h2><button type="button" data-x class="text-slate-400 hover:text-white text-xl" aria-label="Close">×</button></div>${inner}</div>`;
    m.classList.remove('hidden');
    m.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', () => m.classList.add('hidden')));
    return m;
  }
  const needLogin = () => { if (POC.me) return false; POC.openAuth?.('login'); return true; };

  // ---------- Membership ----------
  POC.openMembership = async () => {
    if (needLogin()) return;
    let s;
    try { s = await call('GET', '/api/membership'); } catch (e) { toast(e.message, false); return; }
    const price = `$${(s.monthlyUsd || 1.99).toFixed(2)}`;
    let body;
    if (s.cancelAtPeriodEnd) {
      body = `<p class="text-sm text-slate-200">Your membership is canceled. You won't be charged again, and you keep paid access until <b>${esc(day(s.endsAt))}</b>.</p>
        <p id="ms-msg" class="text-sm"></p><button id="ms-resume" class="${btn} bg-dark-700 hover:bg-dark-600 text-white">Keep my membership</button>`;
    } else if (s.canCancel) {
      body = `<div class="text-sm text-slate-200 space-y-1"><p>Membership: <b>${price}/month</b>. Renews automatically until you cancel.</p>
        ${s.renewsAt ? `<p>Next charge: <b>${esc(day(s.renewsAt))}</b>.</p>` : ''}${s.startedAt ? `<p class="text-slate-400">Member since ${esc(day(s.startedAt))}.</p>` : ''}</div>
        <button id="ms-cancel" class="${btn} bg-rose-600 hover:bg-rose-500 text-white">Cancel membership</button>
        <p class="text-xs text-slate-400">Cancelling takes effect at the end of the period you already paid for; we email you a confirmation.</p>`;
    } else {
      body = `<p class="text-sm text-slate-200">${POC.me?.member ? "Your membership has no monthly charge, so there's nothing to cancel." : "You don't have a paid membership."}</p>`;
    }
    const m = sheet('membership-modal', body, 'Membership');
    m.querySelector('#ms-cancel')?.addEventListener('click', () => {
      // One confirm screen; the cancel button stays the prominent choice.
      const c = sheet('membership-modal', `<p class="text-sm text-slate-200">Cancel your ${price}/month membership? You keep paid access until ${esc(day(s.renewsAt))} and won't be charged again.</p>
        <p id="ms-msg" class="text-sm"></p>
        <button id="ms-confirm" class="${btn} bg-rose-600 hover:bg-rose-500 text-white">Cancel membership</button>
        <button data-x class="${btn} bg-dark-700 hover:bg-dark-600 text-white">Keep membership</button>`, 'Cancel membership');
      c.querySelector('#ms-confirm').addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        try {
          const r = await call('POST', '/api/membership/cancel');
          sheet('membership-modal', `<p class="text-sm text-emerald-300" id="ms-done">Your membership is canceled. You won't be charged again. You keep paid access until <b>${esc(day(r.endsAt))}</b>.</p>
            <p class="text-sm text-slate-300">${r.emailed ? "We've emailed you a confirmation." : 'Add an email in Account settings to get a confirmation by email.'}</p>
            <button data-x class="${btn} bg-dark-700 hover:bg-dark-600 text-white">Done</button>`, 'Membership canceled');
          POC.refresh?.();
        } catch (err) { c.querySelector('#ms-msg').className = 'text-sm text-rose-300'; c.querySelector('#ms-msg').textContent = err.message; e.currentTarget.disabled = false; }
      });
    });
    m.querySelector('#ms-resume')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try { await call('POST', '/api/membership/resume'); m.classList.add('hidden'); toast('Your membership will keep renewing.'); POC.refresh?.(); }
      catch (err) { m.querySelector('#ms-msg').textContent = err.message; e.currentTarget.disabled = false; }
    });
  };

  // ---------- Strikes & appeals ----------
  function appealForm(onSend) {
    const wrap = document.createElement('div'); wrap.className = 'space-y-2 mt-2';
    wrap.innerHTML = `<textarea maxlength="1000" rows="3" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm text-white" placeholder="Why should we change this decision?"></textarea>
      <button type="button" class="w-full bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold py-2 rounded-lg">Send free appeal</button><p class="text-xs"></p>`;
    const [ta, b, msg] = [wrap.querySelector('textarea'), wrap.querySelector('button'), wrap.querySelector('p')];
    b.addEventListener('click', async () => {
      b.disabled = true;
      try { await onSend(ta.value); msg.className = 'text-xs text-emerald-300'; msg.textContent = 'Appeal sent. A person reviews every appeal; we\'ll email and notify you.'; ta.disabled = true; }
      catch (e) { msg.className = 'text-xs text-rose-300'; msg.textContent = e.message; b.disabled = false; }
    });
    return wrap;
  }
  POC.openStrikes = async () => {
    if (needLogin()) return;
    let d;
    try { d = await call('GET', '/api/strikes'); } catch (e) { toast(e.message, false); return; }
    const label = (s) => (s.action === 'warning' ? 'Warning' : s.action === 'lock' ? '7-day lock' : 'Ban');
    const rows = d.strikes.map((s) => `<li class="bg-dark-900 rounded-xl p-3 text-sm" data-strike="${s.id}">
      <p class="font-semibold">${esc(label(s))} · strike ${s.level} <span class="text-xs font-normal text-slate-400">${esc(day(s.issuedAt))}</span></p>
      ${s.reason ? `<p class="text-slate-300">${esc(s.reason)}</p>` : ''}
      <p class="text-xs text-slate-400">${s.removed ? `Removed (${esc(s.removedReason || 'appeal')})` : s.active ? `Expires ${esc(day(s.expiresAt))}` : 'Expired'}</p>
      ${s.appeal ? `<p class="text-xs ${s.appeal.status === 'upheld' ? 'text-emerald-300' : 'text-amber-300'}">Appeal: ${esc(s.appeal.status === 'open' ? 'waiting for review' : s.appeal.status === 'upheld' ? 'accepted' : 'decision stands')}</p>` : ''}
      ${!s.removed && s.active && (!s.appeal || s.appeal.status !== 'open') ? '<button type="button" class="text-sm underline text-indigo-300" data-appeal>Appeal for free</button>' : ''}</li>`).join('');
    const m = sheet('strikes-modal', `${d.lockedUntil ? `<p class="text-sm text-amber-300">Your account is locked until ${esc(new Date(d.lockedUntil).toLocaleString())}.</p>` : ''}
      <p class="text-sm text-slate-300">Strikes come only from reports our team reviewed and upheld. 1st: warning · 2nd within ${d.rules.strikeDays} days: ${d.rules.lockDays}-day lock · 3rd: ban. Each strike expires after ${d.rules.strikeDays} days. Appeals are free. <a href="/guidelines#strikes" class="underline">How strikes work</a></p>
      <ul class="space-y-2">${rows || '<li class="text-sm text-slate-400">No strikes. Thanks for keeping it friendly!</li>'}</ul>`, 'Strikes & appeals');
    m.querySelectorAll('[data-appeal]').forEach((b) => b.addEventListener('click', () => {
      const li = b.closest('[data-strike]'); b.remove();
      li.appendChild(appealForm((message) => call('POST', '/api/appeals', { strikeId: +li.dataset.strike, message })));
    }));
  };
  // Banned login: a free appeal next to (or instead of) reinstatement.
  POC.appealBan = (el, token) => {
    if (!el || el.querySelector('[data-ban-appeal]')) return;
    const b = document.createElement('button'); b.type = 'button'; b.dataset.banAppeal = '1';
    b.className = 'mt-2 w-full bg-dark-700 hover:bg-dark-600 text-white font-semibold py-2 rounded-lg'; b.textContent = 'Appeal this ban for free';
    b.addEventListener('click', () => { b.replaceWith(appealForm((message) => call('POST', '/api/appeals/ban', { token, message }))); });
    el.appendChild(b);
  };
  // Locked account: banner on every page with the way out.
  function lockBanner(until) {
    if (!until || $('poc-lock-banner')) return;
    const d = document.createElement('div'); d.id = 'poc-lock-banner'; d.setAttribute('role', 'status');
    d.className = 'fixed top-0 inset-x-0 z-[89] bg-amber-500 text-dark-900 text-sm font-semibold px-4 py-2 text-center';
    d.innerHTML = `Your account is locked until ${esc(new Date(until).toLocaleString())} (2nd strike). You can read the <a class="underline" href="/guidelines#strikes">rules</a>, finish Shop orders, and <button type="button" class="underline font-bold">appeal for free</button>.`;
    d.querySelector('button').addEventListener('click', () => POC.openStrikes());
    document.body.appendChild(d);
  }
  document.addEventListener('poc:me', (e) => { if (e.detail?.lockedUntil) lockBanner(e.detail.lockedUntil); else $('poc-lock-banner')?.remove(); });
  const origFetch = window.fetch.bind(window);
  window.fetch = async (...a) => {
    const r = await origFetch(...a);
    if (r.status === 423) r.clone().json().then((d) => d?.locked && lockBanner(d.lockedUntil)).catch(() => {});
    return r;
  };

  // ---------- Gift a token pack ----------
  POC.openGift = async (to = '') => {
    if (needLogin()) return;
    await (POC.paymentsPausedReady || Promise.resolve());
    if (POC.isPaymentsPaused?.()) { toast(POC.pausedMessage?.() || 'Card payments are paused.', false); return; }
    const m = sheet('gift-modal', `<p class="text-sm text-slate-300">Buy a token pack by card as a gift for a friend. Friends only; up to 2 gifts a day and 10 a month. Gifted tokens are used for items and features in Pass or Cash, have no cash value and can't be transferred again.</p>
      <label class="block text-sm">Friend's username<input id="gift-to" value="${esc(to)}" placeholder="$username" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2"></label>
      <fieldset class="grid grid-cols-2 gap-2 text-sm"><legend class="sr-only">Pack</legend>
        <label class="bg-dark-900 rounded-lg p-3 flex gap-2 items-center"><input type="radio" name="gift-pack" value="15" checked> 15 tokens – $3</label>
        <label class="bg-dark-900 rounded-lg p-3 flex gap-2 items-center"><input type="radio" name="gift-pack" value="100"> 100 tokens – $10</label></fieldset>
      ${POC.consentBoxHtml ? POC.consentBoxHtml('gift', 'gift-agree') : ''}
      <p id="gift-msg" class="text-sm text-rose-300"></p>
      <button id="gift-go" class="${btn} bg-indigo-600 hover:bg-indigo-500 text-white" disabled>Continue to checkout</button>`, 'Gift a token pack');
    const agree = m.querySelector('#gift-agree'), go = m.querySelector('#gift-go');
    agree?.addEventListener('change', () => { go.disabled = !agree.checked; });
    go.addEventListener('click', async () => {
      go.disabled = true; m.querySelector('#gift-msg').textContent = '';
      try {
        const pack = m.querySelector('input[name="gift-pack"]:checked').value;
        const r = await call('POST', '/api/checkout/gift', { to: m.querySelector('#gift-to').value.trim(), pack, ...POC.consentBody() });
        location.href = r.url;
      } catch (e) { m.querySelector('#gift-msg').textContent = e.message; go.disabled = !agree?.checked; }
    });
  };
  // Pricing card: "Gift a pack to a friend".
  (() => {
    const p100 = $('pack100-btn');
    if (!p100 || $('gift-pack-btn')) return;
    const g = document.createElement('button'); g.id = 'gift-pack-btn'; g.type = 'button';
    g.className = 'mt-3 w-full text-sm font-semibold py-2 rounded-xl bg-dark-700 hover:bg-dark-600 text-white'; g.textContent = '🎁 Gift a pack to a friend';
    g.addEventListener('click', () => POC.openGift());
    p100.closest('.grid')?.insertAdjacentElement('afterend', g);
  })();

  // ---------- Account settings: Membership, Strikes & appeals, Gift ----------
  function decorateSettings() {
    const sm = $('settings-modal');
    if (!sm || sm.classList.contains('hidden') || $('st-compliance')) return;
    const box = sm.querySelector('.space-y-4');
    if (!box) return;
    const me = POC.me || {};
    const ms = me.membership || {};
    const div = document.createElement('div'); div.id = 'st-compliance'; div.className = 'space-y-2 border-t border-dark-700 pt-4';
    div.innerHTML = `<p class="font-semibold">Membership</p>
      <p class="text-sm text-slate-400">${ms.cancelAtPeriodEnd ? `Canceled: paid access until ${esc(day(ms.endsAt))}.` : ms.canCancel ? `$${(ms.monthlyUsd || 1.99).toFixed(2)}/month${ms.renewsAt ? `, next charge ${esc(day(ms.renewsAt))}` : ''}. Cancel anytime.` : me.member ? 'No monthly charge on this account.' : 'Free account.'}</p>
      <div class="grid grid-cols-2 gap-2 text-sm font-semibold">
        <button type="button" id="st-membership" class="px-3 py-2 rounded-lg bg-dark-700 hover:bg-dark-600">${ms.canCancel ? 'Cancel membership' : 'Membership'}</button>
        <button type="button" id="st-strikes" class="px-3 py-2 rounded-lg bg-dark-700 hover:bg-dark-600">Strikes &amp; appeals${me.activeStrikes ? ` (${me.activeStrikes})` : ''}</button>
        <button type="button" id="st-gift" class="col-span-2 px-3 py-2 rounded-lg bg-dark-700 hover:bg-dark-600">🎁 Gift a token pack to a friend</button></div>`;
    const title = box.firstElementChild;
    title.insertAdjacentElement('afterend', div);
    $('st-membership').addEventListener('click', () => { sm.classList.add('hidden'); POC.openMembership(); });
    $('st-strikes').addEventListener('click', () => { sm.classList.add('hidden'); POC.openStrikes(); });
    $('st-gift').addEventListener('click', () => { sm.classList.add('hidden'); POC.openGift(); });
  }
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; decorateSettings(); }); })
    .observe(document.body, { childList: true, subtree: true });

  // ---------- Deep links from emails: /?account=cancel, /?account=strikes ----------
  (() => {
    const q = new URLSearchParams(location.search);
    const a = q.get('account');
    if (!a) return;
    q.delete('account');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    const go = () => (a === 'cancel' ? POC.openMembership() : a === 'strikes' ? POC.openStrikes() : null);
    let done = false;
    document.addEventListener('poc:me', () => { if (done) return; done = true; if (POC.me) go(); else POC.openAuth?.('login'); }, { once: false });
  })();
})();
