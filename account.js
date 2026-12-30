// Pass or Cash: account settings (change password, email, recovery codes) and the post-signup recovery offer.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const post = async (path, body) => {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  };
  const input = 'w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2';
  const btn = 'w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium py-2 rounded-lg disabled:opacity-50';

  function modal(id, inner) {
    let m = $(id);
    if (!m) {
      m = document.createElement('div');
      m.id = id;
      m.className = 'fixed inset-0 z-[96] bg-dark-900/90 backdrop-blur flex items-center justify-center p-6 overflow-y-auto';
      document.body.appendChild(m);
    }
    m.innerHTML = `<div class="max-w-md w-full bg-dark-800 border border-dark-700 rounded-2xl p-6 shadow-2xl space-y-4 my-auto">${inner}</div>`;
    m.classList.remove('hidden');
    m.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', () => m.classList.add('hidden')));
    return m;
  }
  const say = (el, text, ok) => { el.textContent = text; el.className = 'text-sm ' + (ok ? 'text-emerald-400' : 'text-rose-400'); };

  function showCodes(codes) {
    const m = modal('codes-modal', `
      <div class="flex justify-between items-center"><h2 class="text-xl font-bold">Your recovery codes</h2><button data-x class="text-slate-400 hover:text-white text-xl">×</button></div>
      <p class="text-sm text-amber-300">Save these now. They are shown only once. Each code works one time to reset your password if you forget it.</p>
      <ol class="grid grid-cols-2 gap-2 font-mono text-lg bg-dark-900 rounded-xl p-4">${codes.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>
      <div class="grid grid-cols-2 gap-2"><button id="codes-copy" class="bg-dark-700 hover:bg-dark-600 py-2 rounded-lg">Copy</button><button id="codes-dl" class="bg-dark-700 hover:bg-dark-600 py-2 rounded-lg">Download .txt</button></div>
      <button data-x class="${btn}">I saved them</button>`);
    const text = `Pass or Cash recovery codes for $${POC.me?.username || ''}\n` + codes.join('\n') + '\n';
    m.querySelector('#codes-copy').addEventListener('click', (e) => { navigator.clipboard?.writeText(text); e.currentTarget.textContent = 'Copied'; });
    m.querySelector('#codes-dl').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      a.download = 'pass-or-cash-recovery-codes.txt'; a.click();
    });
  }

  // Right after signing up without an email: offer recovery codes (password is the one just typed).
  POC.offerRecovery = (password) => {
    const m = modal('recovery-offer', `
      <h2 class="text-xl font-bold">No email on your account</h2>
      <p class="text-sm text-slate-300">Without an email we can't send a reset link if you forget your password. Get 8 one-time recovery codes instead, or add an email later in Account settings.</p>
      <p id="ro-msg" class="text-sm"></p>
      <button id="ro-go" class="${btn}">Get recovery codes</button>
      <button data-x class="w-full text-sm text-slate-400 underline">Not now</button>`);
    m.querySelector('#ro-go').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try { const r = await post('/api/account/recovery-codes', { password }); m.classList.add('hidden'); showCodes(r.codes); POC.refresh?.(); }
      catch (err) { say(m.querySelector('#ro-msg'), err.message, false); e.currentTarget.disabled = false; }
    });
  };

  POC.openSettings = async () => {
    await POC.refresh?.();
    const me = POC.me;
    if (!me) { POC.openAuth?.('login'); return; }
    $('wallet-modal')?.classList.add('hidden');
    const m = modal('settings-modal', `
      <div class="flex justify-between items-center"><h2 class="text-xl font-bold">Account settings</h2><button data-x class="text-slate-400 hover:text-white text-xl">×</button></div>
      <form id="st-email-form" class="space-y-2">
        <p class="font-semibold">Email <span class="text-xs font-normal text-slate-400">(private, used only for password resets)</span></p>
        <input id="st-email" type="email" autocomplete="email" placeholder="you@example.com" value="${esc(me.email || '')}" class="${input}">
        <button class="${btn}">Save email</button><p id="st-email-msg" class="text-sm"></p>
      </form>
      <form id="st-pw-form" class="space-y-2 border-t border-dark-700 pt-4">
        <p class="font-semibold">Change password</p>
        <input id="st-cur" type="password" autocomplete="current-password" placeholder="Current password" class="${input}" required>
        <input id="st-new" type="password" autocomplete="new-password" placeholder="New password (8+ characters)" minlength="8" class="${input}" required>
        <input id="st-new2" type="password" autocomplete="new-password" placeholder="Repeat new password" minlength="8" class="${input}" required>
        <button class="${btn}">Change password</button>
        <p class="text-xs text-slate-400">This signs you out everywhere else.</p><p id="st-pw-msg" class="text-sm"></p>
      </form>
      <form id="st-codes-form" class="space-y-2 border-t border-dark-700 pt-4">
        <p class="font-semibold">Recovery codes</p>
        <p class="text-sm text-slate-400">${me.recoveryCodesLeft ? `${me.recoveryCodesLeft} unused code${me.recoveryCodesLeft === 1 ? '' : 's'} left. Making new codes replaces the old ones.` : 'No recovery codes yet. They let you reset your password without email.'}</p>
        <input id="st-codes-pw" type="password" autocomplete="current-password" placeholder="Current password" class="${input}" required>
        <button class="${btn}">${me.recoveryCodesLeft ? 'Make new codes' : 'Get recovery codes'}</button><p id="st-codes-msg" class="text-sm"></p>
      </form>
      <div class="space-y-2 border-t border-dark-700 pt-4">
        <p class="font-semibold">Friends <span class="text-xs font-normal text-slate-400">(only these players can see your 🔒 locked posts)</span></p>
        <form id="st-fr-form" class="flex gap-2"><input id="st-fr-name" placeholder="$username" class="${input}" required><button class="px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg">Add</button></form>
        <p id="st-fr-msg" class="text-sm"></p>
        <ul id="st-fr-list" class="space-y-1 text-sm max-h-48 overflow-y-auto"><li class="text-slate-500">Loading...</li></ul>
      </div>`);
    const frList = m.querySelector('#st-fr-list'), frMsg = m.querySelector('#st-fr-msg');
    async function loadFriends() {
      const r = await fetch('/api/friends'); const d = await r.json().catch(() => ({ friends: [] }));
      frList.innerHTML = (d.friends || []).map((f) => `<li class="flex items-center justify-between bg-dark-900 rounded-lg px-3 py-1.5">
        <a href="/u/${encodeURIComponent(f.username)}" class="hover:underline">${f.avatarUrl ? `<img src="${esc(f.avatarUrl)}" alt="" class="inline-block w-5 h-5 rounded-full object-cover align-middle">` : esc(f.avatar)} $${esc(f.username)}</a>
        <button data-unfriend="${esc(f.username)}" class="text-xs text-rose-300 hover:text-rose-200">Remove</button></li>`).join('')
        || '<li class="text-slate-500">No friends yet. Add someone here or with "Add to my friends" on their page.</li>';
      frList.querySelectorAll('[data-unfriend]').forEach((b) => b.addEventListener('click', async () => {
        const r2 = await fetch('/api/friends/' + encodeURIComponent(b.dataset.unfriend), { method: 'DELETE' });
        if (r2.ok) { say(frMsg, `Removed $${b.dataset.unfriend}. They can no longer see your locked posts.`, true); loadFriends(); }
      }));
    }
    loadFriends();
    m.querySelector('#st-fr-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await post('/api/friends', { username: m.querySelector('#st-fr-name').value });
        say(frMsg, r.added ? `Added $${r.username}. They can see your locked posts.` : `$${r.username} is already a friend.`, true);
        m.querySelector('#st-fr-name').value = ''; loadFriends();
      } catch (err) { say(frMsg, err.message, false); }
    });
    m.querySelector('#st-email-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { const r = await post('/api/account/email', { email: m.querySelector('#st-email').value }); say(m.querySelector('#st-email-msg'), r.email ? 'Email saved.' : 'Email removed.', true); POC.refresh?.(); }
      catch (err) { say(m.querySelector('#st-email-msg'), err.message, false); }
    });
    m.querySelector('#st-pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const out = m.querySelector('#st-pw-msg');
      if (m.querySelector('#st-new').value !== m.querySelector('#st-new2').value) return say(out, 'New passwords do not match.', false);
      try {
        await post('/api/account/password', { current: m.querySelector('#st-cur').value, next: m.querySelector('#st-new').value });
        e.target.reset(); say(out, 'Password changed. Other sessions were signed out.', true);
      } catch (err) { say(out, err.message, false); }
    });
    m.querySelector('#st-codes-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { const r = await post('/api/account/recovery-codes', { password: m.querySelector('#st-codes-pw').value }); m.classList.add('hidden'); showCodes(r.codes); POC.refresh?.(); }
      catch (err) { say(m.querySelector('#st-codes-msg'), err.message, false); }
    });
  };

  $('settings-btn')?.addEventListener('click', () => POC.openSettings());
})();
