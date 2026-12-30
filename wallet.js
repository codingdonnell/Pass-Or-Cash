// Pass or Cash: accounts + token wallet UI.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const api = async (path, body) => {
    const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
    return data;
  };
  let mode = 'signup';
  POC.accounts = false;
  POC.me = null;

  const fmt = (n) => { n = Number(n) || 0; return Number.isInteger(n) ? String(n) : n.toFixed(1); };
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
    $('auth-forgot-row')?.classList.toggle('hidden', m !== 'login');
    $('auth-pass').autocomplete = m === 'signup' ? 'new-password' : 'current-password';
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
    if (logged) POC.loadFilters?.();
    if (logged) { $('hdr-user').textContent = '$' + POC.me.username; $('hdr-tokens').textContent = fmt(POC.me.tokens); }
  }
  function renderWallet() {
    if (!POC.me) return;
    $('w-tokens').textContent = fmt(POC.me.tokens);
    $('w-earned').textContent = POC.me.earned;
    let rw = $('w-reward');
    if (!rw && $('w-earned')) {
      rw = document.createElement('p');
      rw.id = 'w-reward'; rw.className = 'text-sm text-emerald-100';
      $('w-earned').parentElement.insertAdjacentElement('afterend', rw);
    }
    if (rw) rw.textContent = `Reward tokens (posts, likes, challenges): ${fmt(POC.me.rewardTokens || 0)} (spendable, not cash-out eligible)`;
    $('w-earned-usd').textContent = (POC.me.earned / 10).toFixed(2);
    const db = $('daily-btn');
    db.disabled = !POC.me.dailyReady;
    db.textContent = POC.me.dailyReady ? 'Claim daily 10 tokens' : 'Daily bonus claimed · back ' + new Date(POC.me.dailyNext).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    const labels = { signup_bonus: 'Welcome bonus', join_bonus: 'Membership tokens', token_purchase: 'Token pack', daily_bonus: 'Daily bonus', transfer: 'Transfer', tip: 'Tip', cashout_request: 'Cash-out request', filter_purchase: 'Filter unlock', post_reward: 'Post reward', like_reward: 'Like on your post', dislike_penalty: 'Dislike on your post', dislike_reversal: 'Dislike removed', reward_reversal: 'Reward reversed', challenge_reward: 'Challenge reward' };
    $('w-history').innerHTML = (POC.me.history || []).map((h) => {
      const sign = h.direction === 'in' ? '+' : '−';
      const who = h.other ? (h.direction === 'in' ? 'from $' : 'to $') + h.other : '';
      const color = h.direction === 'in' ? 'text-emerald-400' : 'text-slate-300';
      return `<li class="flex justify-between border-b border-dark-700 py-1"><span>${labels[h.kind] || h.kind} ${who}</span><span class="${color}">${sign}${fmt(h.amount)}</span></li>`;
    }).join('') || '<li class="text-slate-500">No activity yet.</li>';
  }
  POC.refresh = async () => {
    try { POC.me = await api('/api/me'); } catch { POC.me = null; }
    renderHeader(); renderWallet();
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
      await api(mode === 'signup' ? '/api/signup' : '/api/login', {
        username: $('auth-user').value, password, adult: $('auth-adult').checked, ...(mode === 'signup' ? { email } : {})
      });
      const wasSignup = mode === 'signup';
      if (wasSignup) localStorage.setItem('poc_age_ok', '1');
      hide('auth-modal'); $('auth-pass').value = ''; if ($('auth-email')) $('auth-email').value = '';
      await POC.refresh();
      if (wasSignup && !email) POC.offerRecovery?.(password); // no email: offer one-time recovery codes
    } catch (err) { $('auth-error').textContent = err.message; show('auth-error'); }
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
      $('send-amt').value = ''; await POC.refresh();
    } catch (err) { msg(err.message, false); }
  });
  $('cashout-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/cashout', { tokens: $('cashout-amt').value });
      msg(`Cash-out requested: ${r.tokens} tokens ($${r.usd.toFixed(2)}). We'll review it.`, true);
      $('cashout-amt').value = ''; await POC.refresh();
    } catch (err) { msg(err.message, false); }
  });
  $('daily-btn').addEventListener('click', async () => {
    try { const r = await api('/api/daily', {}); msg(`+${r.added} tokens added.`, true); await POC.refresh(); }
    catch (err) { msg(err.message, false); }
  });
  $('logout-btn').addEventListener('click', async () => { await api('/api/logout', {}).catch(() => {}); POC.me = null; hide('wallet-modal'); renderHeader(); });

  (async () => {
    try { POC.accounts = (await api('/api/config')).accounts; } catch { POC.accounts = false; }
    if (POC.accounts) await POC.refresh(); else renderHeader();
  })();
})();
