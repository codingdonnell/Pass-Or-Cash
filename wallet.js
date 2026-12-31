// Pass or Cash: accounts + token wallet UI.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const api = async (path, body) => {
    const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status, data });
    return data;
  };
  let mode = 'signup';
  POC.accounts = false;
  POC.me = null;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Referrals ----------
  // ?ref=username on any page is remembered so it survives browsing to the signup form.
  const REF_KEY = 'poc_ref';
  try {
    const ref = new URLSearchParams(location.search).get('ref');
    if (ref && /^\$?[a-zA-Z0-9_]{3,20}$/.test(ref.trim())) localStorage.setItem(REF_KEY, ref.trim().replace(/^\$/, ''));
  } catch { /* storage off */ }
  const savedRef = () => { try { return localStorage.getItem(REF_KEY) || ''; } catch { return ''; } };
  // "Who referred you?" field, added to every page's signup form.
  function refInput() {
    let el = $('auth-ref');
    if (!el && $('auth-form')) {
      const wrap = document.createElement('div');
      wrap.id = 'auth-ref-row';
      wrap.innerHTML = '<label for="auth-ref" class="block text-xs text-slate-400 mb-1">Who referred you? <span class="text-slate-500">(optional, their $username)</span></label>';
      el = document.createElement('input');
      el.id = 'auth-ref'; el.autocomplete = 'off'; el.maxLength = 21;
      el.placeholder = '$username';
      el.className = 'w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2';
      wrap.appendChild(el);
      ($('auth-email') || $('auth-pass')).insertAdjacentElement('afterend', wrap);
    }
    return el;
  }
  // Invite friends block (wallet, settings, own page). r = /api/me referral stats.
  POC.inviteHtml = (r) => {
    if (!r) return '';
    const bonus = r.bonus || 50;
    return `<div class="poc-invite space-y-2">
      <p class="font-semibold">Invite friends <span class="text-xs font-normal text-slate-400">(you both get ${bonus} tokens when they join)</span></p>
      <p class="text-sm text-slate-400">Share your link. When a friend signs up with it (or types $${esc(r.username || POC.me?.username || '')} as who referred them) and joins for $20 (joining free doesn't count), you each get ${bonus} spendable tokens for tipping. Referral tokens can't be cashed out. Up to ${r.monthlyCap || 20} referral bonuses a month.</p>
      <div class="flex gap-2"><input readonly value="${esc(r.link)}" aria-label="Your invite link" class="poc-invite-link flex-1 min-w-0 bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm"><button type="button" class="poc-invite-copy px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg whitespace-nowrap">Copy</button></div>
      <p class="text-sm"><span class="font-semibold">${r.joined}</span> friend${r.joined === 1 ? '' : 's'} joined · <span class="font-semibold text-emerald-400">${r.tokens}</span> tokens earned from referrals${r.pending ? ` · ${r.pending} signed up, not joined yet` : ''}</p>
    </div>`;
  };
  POC.bindInvite = (root) => root?.querySelectorAll('.poc-invite-copy').forEach((b) => b.addEventListener('click', async () => {
    const inp = b.parentElement.querySelector('.poc-invite-link');
    try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand?.('copy'); }
    b.textContent = 'Copied!'; setTimeout(() => { b.textContent = 'Copy'; }, 1500);
  }));

  const fmt = (n) => { n = Number(n) || 0; return Number.isInteger(n) ? String(n) : n.toFixed(1); };
  // Balances count up/down to their new value (pop.js); plain text when pop.js isn't there.
  const setNum = (el, v) => { if (!el) return; if (POC.pop?.setNum) POC.pop.setNum(el, v, fmt); else el.textContent = fmt(v); };
  const announce = () => document.dispatchEvent(new CustomEvent('poc:me', { detail: POC.me }));
  POC.fmtTokens = POC.fmtTokens || fmt;
  const show = (id) => $(id).classList.remove('hidden');
  const hide = (id) => $(id).classList.add('hidden');
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => hide(b.dataset.close)));

  function setMode(m) {
    mode = m;
    $('auth-title').textContent = m === 'signup' ? 'Sign up' : 'Log in';
    $('auth-submit').textContent = m === 'signup' ? 'Create account' : 'Log in';
    $('auth-switch').textContent = m === 'signup' ? 'Have an account? Log in' : 'New here? Sign up';
    $('auth-adult-row').classList.toggle('hidden', m !== 'signup');
    $('auth-bonus').classList.toggle('hidden', m !== 'signup');
    $('auth-email')?.classList.toggle('hidden', m !== 'signup');
    const ri = refInput();
    if (ri) { $('auth-ref-row').classList.toggle('hidden', m !== 'signup'); if (m === 'signup' && !ri.value) ri.value = savedRef(); }
    $('auth-forgot-row')?.classList.toggle('hidden', m !== 'login');
    $('auth-pass').autocomplete = m === 'signup' ? 'new-password' : 'current-password';
    // Payments paused (stripe-checkout.js): a short note on the sign-up form; joining free still works.
    const pb = $('auth-paused');
    if (m === 'signup' && POC.isPaymentsPaused?.() && POC.pausedBanner) { if (!pb) ($('auth-title').closest('.flex') || $('auth-title')).insertAdjacentHTML('afterend', `<div id="auth-paused">${POC.pausedBanner(true)}</div>`); else pb.classList.remove('hidden'); }
    else if (pb) pb.classList.add('hidden');
    hide('auth-error');
  }
  POC.openAuth = (m = 'signup') => { setMode(m); show('auth-modal'); $('auth-user').focus(); };

  function renderHeader() {
    const logged = !!POC.me;
    $('login-btn').classList.toggle('hidden', !POC.accounts || logged);
    $('signup-btn').classList.toggle('hidden', !POC.accounts || logged);
    $('wallet-btn').classList.toggle('hidden', !logged);
    const mp = $('mypage-btn'); if (mp) {
      mp.classList.toggle('hidden', !logged);
      if (logged) {
        mp.href = '/u/' + POC.me.username;
        const n = POC.me.friendRequests || 0; // incoming friend requests badge
        mp.textContent = 'My page';
        if (n) { const b = document.createElement('span'); b.className = 'ml-1 text-xs px-1.5 py-0.5 rounded-full bg-rose-500 text-white'; b.textContent = n; b.title = `${n} friend request${n === 1 ? '' : 's'}`; mp.appendChild(b); }
      }
    }
    // Messages (with unread count), next to My page.
    let msgBtn = $('messages-btn');
    if (!msgBtn && mp) {
      msgBtn = document.createElement('a');
      msgBtn.id = 'messages-btn'; msgBtn.href = '/messages';
      msgBtn.className = 'hidden px-3 py-1.5 rounded-lg bg-dark-700 hover:bg-dark-600';
      mp.insertAdjacentElement('beforebegin', msgBtn);
    }
    if (msgBtn) {
      msgBtn.classList.toggle('hidden', !logged);
      const u = logged ? POC.me.unreadMessages || 0 : 0;
      msgBtn.textContent = 'Messages';
      msgBtn.setAttribute('aria-label', u ? `Messages, ${u} unread` : 'Messages');
      if (u) { const b = document.createElement('span'); b.className = 'ml-1 text-xs px-1.5 py-0.5 rounded-full bg-rose-500 text-white'; b.textContent = u > 99 ? '99+' : u; msgBtn.appendChild(b); }
    }
    if (logged) POC.loadFilters?.();
    if (logged) { $('hdr-user').textContent = '$' + POC.me.username; setNum($('hdr-tokens'), POC.me.tokens); }
  }
  function renderWallet() {
    if (!POC.me) return;
    setNum($('w-tokens'), POC.me.tokens);
    $('w-earned').textContent = POC.me.earned;
    let rw = $('w-reward');
    if (!rw && $('w-earned')) {
      rw = document.createElement('p');
      rw.id = 'w-reward'; rw.className = 'text-sm text-emerald-100';
      $('w-earned').parentElement.insertAdjacentElement('afterend', rw);
    }
    if (rw) rw.textContent = `Reward tokens (posts, likes, challenges${POC.me.dailyAsReward ? ', daily bonus' : ''}): ${fmt(POC.me.rewardTokens || 0)} (spendable, not cash-out eligible)`;
    // Membership tier + cash-out requirement (free members need 200 earned tokens, paid members 100).
    let tl = $('w-tier');
    if (!tl && $('cashout-form')) {
      tl = document.createElement('p'); tl.id = 'w-tier'; tl.className = 'text-xs text-slate-300';
      $('cashout-form').querySelector('p.font-semibold')?.insertAdjacentElement('afterend', tl);
    }
    const min = POC.me.cashoutMin || 100;
    if (tl) {
      const t = POC.me.tier;
      const need = Math.max(0, min - (POC.me.earned || 0));
      tl.innerHTML = (t === 'free' ? `<b>Free member:</b> you can cash out once you have ${min} earned tokens. <button type="button" id="w-upgrade" class="underline text-indigo-300">Upgrade for $20</button> to cash out from 100.`
        : t === 'none' ? `Join to cash out: free members from 200 earned tokens, paid members from 100.`
        : `Cash out from ${min} earned tokens.`) + (need > 0 && t !== 'none' ? ` <span class="text-amber-300">${need} more to go.</span>` : '');
      $('w-upgrade')?.addEventListener('click', () => POC.join?.($('w-upgrade')));
    }
    const ca = $('cashout-amt'); if (ca) { ca.min = String(min); ca.placeholder = `Earned tokens (min ${min} = $${(min / 10).toFixed(0)})`; }
    $('w-earned-usd').textContent = (POC.me.earned / 10).toFixed(2);
    renderCashouts();
    const db = $('daily-btn');
    db.disabled = !POC.me.dailyReady;
    db.textContent = POC.me.dailyReady ? 'Claim daily 10 tokens' : 'Daily bonus claimed · back ' + new Date(POC.me.dailyNext).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    const labels = { signup_bonus: 'Welcome bonus', join_bonus: 'Membership tokens', token_purchase: 'Token pack', daily_bonus: 'Daily bonus', transfer: 'Transfer', tip: 'Tip', cashout_request: 'Cash-out request', live_tip: 'Live tip', live_reward: 'Live stream reward', shop_award: 'Shop weekly award', filter_purchase: 'Filter unlock', post_reward: 'Post reward', like_reward: 'Like on your post', dislike_penalty: 'Dislike on your post', dislike_reversal: 'Dislike removed', reward_reversal: 'Reward reversed', challenge_reward: 'Challenge reward', referral_bonus: 'Referral bonus', referral_welcome: 'Referral welcome bonus', ban_forfeit: 'Forfeited (account ban)', post_unlock: 'Post unlock', post_refund: 'Post unlock refund', fan_sub: 'Fan subscription', account_deleted: 'Forfeited (account deleted)' };
    $('w-history').innerHTML = (POC.me.history || []).map((h) => {
      const sign = h.direction === 'in' ? '+' : '−';
      const who = h.kind === 'referral_bonus' ? (h.ref ? `· $${h.ref} joined` : '')
        : h.kind === 'referral_welcome' ? (h.ref ? `· referred by $${h.ref}` : '')
        : h.other ? (h.direction === 'in' ? 'from $' : 'to $') + h.other : '';
      const color = h.direction === 'in' ? 'text-emerald-400' : 'text-slate-300';
      return `<li class="flex justify-between border-b border-dark-700 py-1"><span>${esc(labels[h.kind] || h.kind)} ${esc(who)}</span><span class="${color}">${sign}${fmt(h.amount)}</span></li>`;
    }).join('') || '<li class="text-slate-500">No activity yet.</li>';
    // Invite friends, just above Activity.
    let inv = $('w-invite');
    const hist = $('w-history');
    if (!inv && hist) {
      inv = document.createElement('div'); inv.id = 'w-invite';
      hist.parentElement.insertAdjacentElement('beforebegin', inv);
    }
    if (inv) { inv.innerHTML = POC.inviteHtml(POC.me.referral); POC.bindInvite(inv); }
  }

  // ---------- Phone menu (below 768px the header nav and account buttons fold into a hamburger) ----------
  function setupMobileMenu() {
    const header = document.querySelector('header');
    const nav = header?.querySelector('nav');
    const area = $('account-area');
    if (!header || !nav || !area || $('menu-btn')) return;
    const st = document.createElement('style');
    st.textContent = `@media (max-width: 767.98px) { #account-area { display: none !important; } }
      @media (min-width: 768px) { #menu-btn, #mobile-menu { display: none !important; } }
      #mobile-menu[hidden] { display: none !important; }
      #mobile-menu { animation: pocMenuIn .16s ease-out; background: linear-gradient(145deg, #3e254e, #22183a) !important; }
      @keyframes pocMenuIn { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }`;
    document.head.appendChild(st);
    const btn = document.createElement('button');
    btn.id = 'menu-btn'; btn.type = 'button';
    btn.className = 'relative ml-auto w-11 h-11 grid place-items-center rounded-lg bg-dark-700 hover:bg-dark-600';
    btn.setAttribute('aria-label', 'Menu'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'mobile-menu');
    btn.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span id="menu-dot" class="hidden absolute -top-1 -right-1 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-rose-500 text-white text-[10px] leading-[1.1rem] text-center"></span>`;
    area.insertAdjacentElement('afterend', btn);
    const panel = document.createElement('div');
    panel.id = 'mobile-menu'; panel.hidden = true;
    panel.setAttribute('role', 'navigation'); panel.setAttribute('aria-label', 'Menu');
    panel.className = 'fixed left-0 right-0 top-16 z-50 max-h-[calc(100vh-4rem)] overflow-y-auto border-b border-dark-700 bg-dark-800 shadow-2xl px-4 py-3';
    header.insertAdjacentElement('afterend', panel);
    const open = () => {
      POC.renderMobileMenu(); panel.hidden = false; btn.setAttribute('aria-expanded', 'true');
      panel.querySelector('a,button')?.focus();
    };
    const close = (focusBtn) => {
      if (panel.hidden) return;
      panel.hidden = true; btn.setAttribute('aria-expanded', 'false');
      if (focusBtn) btn.focus();
    };
    POC.closeMobileMenu = close;
    btn.addEventListener('click', (e) => { e.stopPropagation(); panel.hidden ? open() : close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) close(true); });
    document.addEventListener('click', (e) => { if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) close(); });
    panel.addEventListener('click', (e) => { if (e.target.closest('a,button')) close(); });
    window.addEventListener('resize', () => { if (window.innerWidth >= 768) close(); });
    POC.renderMobileMenu();
  }
  const badge = (n) => (n ? `<span class="ml-2 text-xs px-1.5 py-0.5 rounded-full bg-rose-500 text-white">${n}</span>` : '');
  const item = 'flex items-center w-full text-left px-3 py-3 rounded-lg hover:bg-dark-700 text-base';
  POC.renderMobileMenu = () => {
    const panel = $('mobile-menu'), nav = document.querySelector('header nav');
    if (!panel || !nav) return;
    const me = POC.me;
    const links = [...nav.querySelectorAll('a')].map((a) => {
      const cur = a.classList.contains('text-white'); // the page you're on
      return `<a href="${esc(a.getAttribute('href'))}" class="${item}${cur ? ' text-white font-semibold' : ' text-slate-300'}"${cur ? ' aria-current="page"' : ''}>${esc(a.textContent)}</a>`;
    }).join('');
    const extra = POC.mobileMenuExtra ? POC.mobileMenuExtra(me) : '';
    const acct = me
      ? `<button type="button" data-mm="wallet" class="${item} bg-emerald-700/40 font-semibold">Wallet · ${esc(fmt(me.tokens))} tokens</button>
         <a href="/u/${encodeURIComponent(me.username)}" class="${item}">My page <span class="ml-1 text-slate-400 text-sm">$${esc(me.username)}</span>${badge(me.friendRequests || 0)}</a>
         <a href="/messages" class="${item}">Messages${badge(me.unreadMessages || 0)}</a>
         ${extra}
         <button type="button" data-mm="settings" class="${item}">Settings</button>
         <button type="button" data-mm="logout" class="${item} text-slate-400">Log out</button>`
      : (POC.accounts ? `<button type="button" data-mm="login" class="${item}">Log in</button>
         <button type="button" data-mm="signup" class="${item} bg-indigo-600 hover:bg-indigo-500 text-white font-semibold justify-center mt-1">Sign up / Join</button>` : '');
    panel.innerHTML = `<div class="max-w-7xl mx-auto"><div class="grid">${links}</div>${acct ? `<div class="grid border-t border-dark-700 mt-2 pt-2">${acct}</div>` : ''}</div>`;
    const act = { wallet: () => $('wallet-btn')?.click(), settings: () => POC.openSettings?.(), logout: () => $('logout-btn')?.click(),
      login: () => POC.openAuth('login'), signup: () => POC.openAuth('signup') };
    panel.querySelectorAll('[data-mm]').forEach((b) => b.addEventListener('click', () => act[b.dataset.mm]?.()));
    const dot = $('menu-dot');
    if (dot) {
      const n = (me?.friendRequests || 0) + (me?.unreadMessages || 0);
      dot.textContent = n > 99 ? '99+' : n; dot.classList.toggle('hidden', !n);
      $('menu-btn')?.setAttribute('aria-label', n ? `Menu, ${n} new` : 'Menu');
    }
  };
  setupMobileMenu();

  // ---------- Wave 3: two-factor code step ----------
  POC.twoFactorStep = (ch) => new Promise((resolve) => {
    let m = $('tfa-modal');
    if (m) m.remove();
    m = document.createElement('div'); m.id = 'tfa-modal';
    m.className = 'fixed inset-0 z-[95] bg-dark-900/90 backdrop-blur flex items-center justify-center p-6';
    m.innerHTML = `<form class="max-w-sm w-full bg-dark-800 border border-dark-700 rounded-2xl p-6 shadow-2xl space-y-3" autocomplete="off">
      <div class="flex justify-between items-center"><h2 class="text-xl font-bold">🔐 Two-factor login</h2><button type="button" data-x class="text-slate-400 hover:text-white text-xl" aria-label="Close">×</button></div>
      <p class="text-sm text-slate-300">Enter the 6-digit code from your authenticator app, or one of your backup codes.</p>
      <input id="tfa-code" inputmode="numeric" autocomplete="one-time-code" maxlength="11" placeholder="123456" aria-label="Code" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-3 text-center text-2xl font-mono tracking-[.3em]" required>
      <p id="tfa-err" class="text-sm text-rose-400"></p>
      <button class="w-full match-btn font-bold py-2.5 rounded-lg">Verify</button>
      ${ch.emailFallback ? '<button type="button" id="tfa-email" class="w-full text-sm text-slate-300 underline">Email me a code instead</button>' : ''}
      <p class="text-xs text-slate-500 text-center">Lost your phone and codes? Contact support from the email on your account.</p></form>`;
    document.body.appendChild(m);
    const inp = m.querySelector('#tfa-code'), errEl = m.querySelector('#tfa-err');
    setTimeout(() => inp.focus(), 50);
    m.querySelector('[data-x]').addEventListener('click', () => { m.remove(); resolve(false); });
    m.querySelector('#tfa-email')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try { const r = await api('/api/login/2fa/email', { challenge: ch.challenge }); errEl.className = 'text-sm text-emerald-400'; errEl.textContent = `Code sent to ${r.to}. It works for 10 minutes.`; }
      catch (er) { errEl.className = 'text-sm text-rose-400'; errEl.textContent = er.message; }
      setTimeout(() => { const b = m.querySelector('#tfa-email'); if (b) b.disabled = false; }, 60000);
    });
    m.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api('/api/login/2fa', { challenge: ch.challenge, code: inp.value.trim() });
        m.remove(); await POC.refresh();
        if (r.how === 'backup') alert(`Signed in with a backup code. ${r.backupCodesLeft} left. Make new ones in Privacy & safety if you're running low.`);
        resolve(true);
      } catch (er) {
        errEl.className = 'text-sm text-rose-400'; errEl.textContent = er.message;
        if (er.data?.expired) { setTimeout(() => { m.remove(); POC.openAuth('login'); }, 1500); resolve(false); }
      }
    });
  });

  POC.refresh = async () => {
    try { POC.me = await api('/api/me'); } catch { POC.me = null; }
    renderHeader(); renderWallet(); POC.renderMobileMenu?.(); announce();
  };
  function msg(text, ok) {
    const el = $('wallet-msg');
    el.textContent = text; el.className = 'text-sm ' + (ok ? 'text-emerald-400' : 'text-rose-400');
  }

  $('login-btn').addEventListener('click', () => POC.openAuth('login'));
  $('signup-btn').addEventListener('click', () => POC.openAuth('signup'));
  $('wallet-btn').addEventListener('click', async () => { await POC.refresh(); hide('wallet-msg'); show('wallet-modal'); POC.Challenges?.render($('w-challenges'), { compact: true }); });
  $('auth-switch').addEventListener('click', (e) => { e.preventDefault(); setMode(mode === 'signup' ? 'login' : 'signup'); });
  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const password = $('auth-pass').value, email = ($('auth-email')?.value || '').trim();
      const lr = await api(mode === 'signup' ? '/api/signup' : '/api/login', {
        username: $('auth-user').value, password, adult: $('auth-adult').checked,
        ...(mode === 'signup' ? { email, referrer: ($('auth-ref')?.value || '').trim() } : {})
      });
      // Wave 3: two-factor login. The password was right; ask for the code before there's a session.
      if (lr && lr.twoFactor) { hide('auth-modal'); $('auth-pass').value = ''; await POC.twoFactorStep(lr); return; }
      const wasSignup = mode === 'signup';
      if (wasSignup) { localStorage.setItem('poc_age_ok', '1'); try { localStorage.removeItem(REF_KEY); } catch {} if ($('auth-ref')) $('auth-ref').value = ''; }
      hide('auth-modal'); $('auth-pass').value = ''; if ($('auth-email')) $('auth-email').value = '';
      await POC.refresh();
      if (wasSignup) POC.pop?.celebrate(`🎉 Welcome, $${POC.me?.username || ''}!`);
      if (wasSignup && !email) POC.offerRecovery?.(password); // no email: offer one-time recovery codes
      else if (wasSignup && POC.needsMembership?.()) POC.showJoin?.(); // pick Join free or Join for $20
    } catch (err) {
      const el = $('auth-error');
      el.textContent = err.message; show('auth-error');
      // Banned account (right password): offer the $40 reinstatement checkout unless the ban is permanent.
      if (err.data?.banned && !err.data.permanent) {
        if (err.data.reinstateToken) {
          const b = document.createElement('button');
          b.type = 'button'; b.id = 'reinstate-btn';
          b.className = 'mt-2 w-full bg-amber-500 hover:bg-amber-400 text-dark-900 font-semibold py-2 rounded-lg';
          b.textContent = `Reinstate my account for $${err.data.reinstateUsd}`;
          const note = document.createElement('span');
          note.className = 'block mt-1 text-xs text-slate-400';
          note.textContent = 'Includes your first month, then $1.99/month. You start from 0 tokens; old balances and pending cash-outs are forfeited.';
          if (POC.isPaymentsPaused?.()) { b.disabled = true; b.classList.add('opacity-60', 'cursor-not-allowed'); note.textContent = POC.pausedMessage?.() || 'Card payments are briefly paused. Reinstatement will be back soon.'; }
          b.addEventListener('click', async () => {
            b.disabled = true; b.textContent = 'Opening checkout...';
            try { const r = await api('/api/checkout/reinstate', { token: err.data.reinstateToken }); location.href = r.url; }
            catch (e2) { b.disabled = false; b.textContent = `Reinstate my account for $${err.data.reinstateUsd}`; note.textContent = e2.message; }
          });
          el.appendChild(b); el.appendChild(note);
        } else if (!err.data.paymentsOpen) {
          el.textContent = err.message + ' Reinstatement opens when payments do; contact us in the meantime.';
        }
      }
    }
  });
  $('send-amt').addEventListener('input', () => {
    const a = parseInt($('send-amt').value, 10) || 0;
    const fee = Math.ceil(a * 0.2);
    $('send-preview').textContent = a ? `They receive ${a - fee} tokens (${fee} platform fee).` : 'They receive 80% after the 20% platform fee.';
  });
  $('send-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/send', { to: $('send-to').value.replace(/^\$/, ''), amount: $('send-amt').value });
      msg(`Sent ${r.amount} tokens. They received ${r.net}.`, true);
      POC.fx?.coinsAt($('send-form').querySelector('button'), 16);
      $('send-amt').value = ''; await POC.refresh();
    } catch (err) { msg(err.message, false); }
  });
  // ---------- Cash-outs: 3% fee, shown before confirming and in the history ----------
  const usd = (cents) => '$' + (cents / 100).toFixed(2);
  const feePct = () => POC.me?.cashoutFeePercent ?? 3;
  // Same math as the server (db.cashoutBreakdown): gross = tokens x $0.10, fee = 3% rounded to the nearest cent.
  POC.cashoutBreakdown = (tokens) => {
    const gross = tokens * 10, fee = Math.round(gross * feePct() / 100);
    return { gross, fee, payout: gross - fee };
  };
  function cashoutEls() {
    const form = $('cashout-form');
    if (!form) return {};
    let prev = $('cashout-preview');
    if (!prev) {
      prev = document.createElement('div');
      prev.id = 'cashout-preview'; prev.className = 'text-sm text-slate-300'; prev.setAttribute('aria-live', 'polite');
      form.querySelector('#cashout-amt').parentElement.insertAdjacentElement('afterend', prev);
    }
    let list = $('w-cashouts');
    if (!list) {
      list = document.createElement('div');
      list.id = 'w-cashouts'; list.className = 'text-sm';
      form.insertAdjacentElement('beforeend', list);
    }
    return { form, prev, list };
  }
  const statusLabel = { pending: 'Pending review', paid: 'Paid', rejected: 'Rejected', forfeited: 'Forfeited' };
  function renderCashouts() {
    const { list } = cashoutEls();
    if (!list) return;
    const rows = POC.me?.cashouts || [];
    list.innerHTML = rows.length ? `<p class="font-semibold mt-2 mb-1">Your cash-outs</p><ul class="space-y-1">${rows.map((c) =>
      `<li class="flex justify-between gap-2 border-b border-dark-700 py-1"><span>${c.tokens} tokens · ${esc(statusLabel[c.status] || c.status)}</span>
       <span class="text-right">${usd(c.grossCents)} − ${usd(c.feeCents)} fee = <b class="text-emerald-400">${usd(c.payoutCents)}</b></span></li>`).join('')}</ul>` : '';
  }
  let pendingCashout = null; // tokens waiting for the Confirm tap
  function cashoutPreview() {
    const { prev } = cashoutEls();
    if (!prev) return;
    const t = parseInt($('cashout-amt').value, 10) || 0;
    pendingCashout = null;
    $('cashout-form').querySelector('button[type=submit],button:not([type])').textContent = 'Request';
    if (!t) { prev.textContent = `A ${feePct()}% cash-out fee comes off the payout.`; return; }
    const min = POC.me?.cashoutMin || 100;
    if (t < min) { prev.textContent = `Minimum cash-out is ${min} earned tokens${POC.me?.tier === 'free' ? ' for free members (100 for paid members)' : ''}.`; return; }
    const b = POC.cashoutBreakdown(t);
    prev.innerHTML = `${t} tokens = ${usd(b.gross)} · ${feePct()}% fee −${usd(b.fee)} · <b class="text-emerald-400">You get ${usd(b.payout)}</b>`;
  }
  $('cashout-amt').addEventListener('input', cashoutPreview);
  $('cashout-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = parseInt($('cashout-amt').value, 10) || 0;
    const btn = $('cashout-form').querySelector('button[type=submit],button:not([type])');
    const minC = POC.me?.cashoutMin || 100;
    if (t < minC) { msg(`Minimum cash-out is ${minC} earned tokens${POC.me?.tier === 'free' ? ' for free members (100 for paid members)' : ''}.`, false); return; }
    if (pendingCashout !== t) {
      // First tap shows the breakdown; the second tap confirms it.
      cashoutPreview(); pendingCashout = t;
      const b = POC.cashoutBreakdown(t);
      btn.textContent = `Confirm ${usd(b.payout)}`;
      $('cashout-preview').insertAdjacentHTML('beforeend', '<span class="block text-xs text-amber-300 mt-1">Check the amounts, then tap Confirm to request this cash-out.</span>');
      return;
    }
    btn.disabled = true;
    try {
      const r = await api('/api/cashout', { tokens: t });
      msg(`Cash-out requested: ${r.tokens} tokens = ${usd(r.grossCents)} − ${usd(r.feeCents)} fee (${r.feePercent}%) = ${usd(r.payoutCents)} to you. We'll review it.`, true);
      $('cashout-amt').value = ''; await POC.refresh();
      POC.pop?.celebrate(`💸 Cash-out requested: ${usd(r.payoutCents)}`);
    } catch (err) { msg(err.message, false); }
    finally { btn.disabled = false; cashoutPreview(); }
  });
  $('daily-btn').addEventListener('click', async () => {
    try { const r = await api('/api/daily', {}); msg(`+${r.added} ${r.reward ? "reward " : ""}tokens added.`, true); await POC.refresh(); }
    catch (err) { msg(err.message, false); }
  });
  $('logout-btn').addEventListener('click', async () => { await api('/api/logout', {}).catch(() => {}); POC.me = null; hide('wallet-modal'); renderHeader(); POC.renderMobileMenu?.(); });

  (async () => {
    try { POC.accounts = (await api('/api/config')).accounts; } catch { POC.accounts = false; }
    if (POC.accounts) await POC.refresh(); else { renderHeader(); POC.renderMobileMenu?.(); announce(); }
  })();
})();
