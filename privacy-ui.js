// Pass or Cash: Privacy & safety (/settings/privacy): who can reach you, muted words, blocked accounts, two-factor
// login, verification request, download my data, delete account.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (method, path, body) => {
    const r = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong.'), { status: r.status, data: d });
    return d;
  };
  const css = document.createElement('style');
  css.textContent = `
    .pv-card { border-radius: 22px; border: 1px solid rgba(255,219,154,.22); background: linear-gradient(145deg, rgba(62,37,78,.92), rgba(34,24,58,.92)); padding: 18px; margin-top: 14px; box-shadow: 0 24px 64px rgba(10,5,25,.28); scroll-margin-top: 80px; }
    .pv-card h2 { font-size: 19px; font-weight: 900; letter-spacing: -.01em; }
    .pv-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 0; border-top: 1px solid rgba(255,219,154,.12); }
    .pv-row:first-of-type { border-top: 0; }
    .pv-row.pv-col { display: block; }
    .pv-row p { font-size: 13px; color: #c7b9b2; }
    .pv-seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 4px; padding: 4px; border-radius: 12px; background: rgba(26,15,42,.75); border: 1px solid rgba(255,219,154,.18); margin-top: 8px; }
    .pv-seg button { padding: 7px 4px; border-radius: 9px; font-size: 13px; font-weight: 800; color: #c7b9b2; }
    .pv-seg button[aria-pressed="true"] { background: linear-gradient(100deg, #ff6fb5, #ffb84d); color: #241438; }
    .pv-sw { position: relative; width: 52px; height: 30px; flex: 0 0 52px; border-radius: 999px; background: #47305e; transition: background .2s; }
    .pv-sw::after { content: ""; position: absolute; top: 3px; left: 3px; width: 24px; height: 24px; border-radius: 50%; background: #fff; transition: transform .2s; box-shadow: 0 2px 6px rgba(0,0,0,.3); }
    .pv-sw[aria-checked="true"] { background: linear-gradient(100deg, #22c55e, #72e6a5); }
    .pv-sw[aria-checked="true"]::after { transform: translateX(22px); }
    .pv-in { width: 100%; background: #1a0f2a; border: 1px solid rgba(255,219,154,.22); border-radius: 10px; padding: 9px 12px; }
    .pv-btn { font-weight: 800; padding: 9px 16px; border-radius: 10px; background: #47305e; }
    .pv-btn:hover { background: #5a3f74; }
    .pv-danger { border-color: rgba(244,63,94,.45) !important; }
    .pv-qr { background: #fff; border-radius: 16px; padding: 8px; width: 200px; height: 200px; }
    .pv-codes { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; font-family: ui-monospace, monospace; font-size: 16px; background: #1a0f2a; border-radius: 12px; padding: 12px; }
  `;
  document.head.appendChild(css);
  const say = (el, t, ok) => { if (!el) return; el.textContent = t; el.className = 'text-sm mt-2 ' + (ok ? 'text-emerald-400' : 'text-rose-400'); };

  const LV = { everyone: 'Everyone', followers: 'Followers', friends: 'Friends', off: 'No one' };
  const seg = (key, val, opts) => `<div class="pv-seg" role="group" aria-label="${esc(key)}">${opts.map((o) => `<button type="button" data-set="${key}" data-v="${o}" aria-pressed="${o === val}">${LV[o]}</button>`).join('')}</div>`;
  const sw = (key, on, label) => `<button type="button" class="pv-sw" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-sw="${key}"></button>`;

  async function render() {
    const root = $('pv-root');
    if (!POC.me) { root.innerHTML = '<div class="pv-card text-center py-10"><p class="text-lg font-bold mb-2">Log in to change your privacy settings</p><button type="button" class="match-btn px-5 py-2 rounded-lg font-bold" onclick="POC.openAuth(\'login\')">Log in</button></div>'; return; }
    const [pv, blocks, tfa, ver] = await Promise.all([api('GET', '/api/privacy'), api('GET', '/api/blocks'), api('GET', '/api/2fa'), api('GET', '/api/verification')]);
    root.innerHTML = `
      <section class="pv-card" id="account"><h2>🔒 Your account</h2>
        <div class="pv-row"><div><b>Private account</b><p>New followers need your OK. Only approved followers and friends see your posts.</p></div>${sw('privateAccount', pv.privateAccount, 'Private account')}</div>
        <div class="pv-row"><div><b>Hide like counts</b><p>Others won't see how many likes and dislikes your posts get. You still do.</p></div>${sw('hideLikes', pv.hideLikes, 'Hide like counts')}</div>
      </section>
      <section class="pv-card" id="interactions"><h2>💬 Who can…</h2>
        <div class="pv-row pv-col"><b>Comment on your posts</b>${seg('comments', pv.comments, ['everyone', 'followers', 'friends', 'off'])}</div>
        <div class="pv-row pv-col"><b>@mention you</b><p>Mentions from others won't link to you or notify you.</p>${seg('mentions', pv.mentions, ['everyone', 'followers', 'friends', 'off'])}</div>
        <div class="pv-row pv-col"><b>Duet or stitch your reels</b>${seg('duets', pv.duets, ['everyone', 'followers', 'friends', 'off'])}</div>
        <div class="pv-row pv-col"><b>Message you</b><p>Messages are always friends-only. Turn them off to stop new messages.</p>${seg('messages', pv.messages, ['friends', 'off'])}</div>
        <p id="pv-msg" class="text-sm" role="status"></p>
      </section>
      <section class="pv-card" id="muted"><h2>🙊 Muted words</h2>
        <p class="text-sm text-slate-400 mt-1">Comments on your posts with these words are hidden from you and everyone else. The person who wrote it isn't told. One per line or separated by commas.</p>
        <textarea id="pv-words" rows="3" class="pv-in mt-2" placeholder="spam, scam" aria-label="Muted words">${esc(pv.mutedWords.join(', '))}</textarea>
        <div class="flex items-center gap-3 mt-2"><button type="button" id="pv-words-save" class="pv-btn">Save muted words</button><span id="pv-words-n" class="text-xs text-slate-500">${pv.mutedWords.length}/${pv.mutedMax}</span></div><p id="pv-words-msg" class="text-sm"></p>
      </section>
      <section class="pv-card" id="blocked"><h2>🚫 Blocked accounts</h2>
        <p class="text-sm text-slate-400 mt-1">Blocked players can't see your posts, message, follow, comment or mention you, and you won't see theirs.</p>
        <ul id="pv-blocks" class="mt-2 space-y-1">${blocks.blocked.length ? blocks.blocked.map((b) => `<li class="flex items-center justify-between gap-2 bg-dark-900/60 rounded-lg px-3 py-2"><a href="/u/${encodeURIComponent(b.username)}" class="flex items-center gap-2 hover:underline">${b.avatarUrl ? `<img src="${esc(b.avatarUrl)}" alt="" class="w-7 h-7 rounded-full object-cover">` : `<span class="text-xl">${esc(b.avatar)}</span>`}$${esc(b.username)}</a><button type="button" class="pv-btn !py-1.5 text-sm" data-unblock="${esc(b.username)}">Unblock</button></li>`).join('') : '<li class="text-sm text-slate-500">You haven\'t blocked anyone.</li>'}</ul>
      </section>
      <section class="pv-card" id="twofa"><h2>🔐 Two-factor login</h2><div id="pv-2fa"></div></section>
      <section class="pv-card" id="verify"><h2>${ver.verified ? '<span class="w3-vbadge">✓</span> Verified' : '✔️ Verification'}</h2><div id="pv-verify"></div></section>
      <section class="pv-card" id="data"><h2>📦 Your data</h2>
        <p class="text-sm text-slate-400 mt-1">Download everything we keep about your account as a JSON file: profile, settings, posts, comments, follows, friends, messages, token history, cash-outs, subscriptions and notifications.</p>
        <a href="/api/account/export" id="pv-export" class="pv-btn inline-block mt-2" download>⬇ Download my data</a>
      </section>
      <section class="pv-card pv-danger" id="delete"><h2 class="text-rose-300">⚠️ Delete account</h2>
        <p class="text-sm text-slate-300 mt-1">This can't be undone. Your posts, stories, comments, follows and friends are removed, your username is freed, and <b>all tokens (${POC.fmtTokens ? POC.fmtTokens(POC.me.tokens) : POC.me.tokens}), earned tokens and pending cash-outs are forfeited</b>, the same as a ban. Subscriptions end without refunds. If you pay the $1.99 membership, cancel it first.</p>
        <form id="pv-del" class="grid gap-2 mt-3">
          <input id="pv-del-pw" type="password" autocomplete="current-password" class="pv-in" placeholder="Password" required>
          ${tfa.enabled ? '<input id="pv-del-code" inputmode="numeric" autocomplete="one-time-code" class="pv-in" placeholder="Code from your authenticator app" required>' : ''}
          <input id="pv-del-confirm" class="pv-in" placeholder="Type DELETE to confirm" autocomplete="off" required>
          <button class="font-extrabold py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white">Delete my account</button><p id="pv-del-msg" class="text-sm"></p>
        </form>
      </section>`;
    // Settings
    const msg = $('pv-msg');
    root.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', async () => {
      const k = b.dataset.set, v = b.dataset.v;
      try {
        await api('PUT', '/api/privacy', { [k]: v });
        root.querySelectorAll(`[data-set="${k}"]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        say(msg, 'Saved.', true);
      } catch (e) { say(msg, e.message, false); }
    }));
    root.querySelectorAll('[data-sw]').forEach((b) => b.addEventListener('click', async () => {
      const on = b.getAttribute('aria-checked') !== 'true';
      try { await api('PUT', '/api/privacy', { [b.dataset.sw]: on }); b.setAttribute('aria-checked', String(on)); } catch (e) { alert(e.message); }
    }));
    $('pv-words-save').addEventListener('click', async () => {
      try { const r = await api('PUT', '/api/privacy', { mutedWords: $('pv-words').value }); $('pv-words').value = r.mutedWords.join(', '); $('pv-words-n').textContent = `${r.mutedWords.length}/${pv.mutedMax}`; say($('pv-words-msg'), `Saved ${r.mutedWords.length} muted word${r.mutedWords.length === 1 ? '' : 's'}.`, true); }
      catch (e) { say($('pv-words-msg'), e.message, false); }
    });
    root.querySelectorAll('[data-unblock]').forEach((b) => b.addEventListener('click', async () => {
      try { await api('DELETE', '/api/blocks/' + encodeURIComponent(b.dataset.unblock)); b.closest('li').remove(); if (!$('pv-blocks').children.length) $('pv-blocks').innerHTML = '<li class="text-sm text-slate-500">You haven\'t blocked anyone.</li>'; }
      catch (e) { alert(e.message); }
    }));
    $('pv-del').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!confirm('Delete your Pass or Cash account for good? Your tokens and pending cash-outs are forfeited.')) return;
      try {
        await api('POST', '/api/account/delete', { password: $('pv-del-pw').value, code: $('pv-del-code')?.value, confirm: $('pv-del-confirm').value.trim() });
        document.body.innerHTML = '<main class="min-h-screen grid place-items-center p-6 text-center"><div><p class="text-3xl font-extrabold mb-2">Your account is deleted</p><p class="text-slate-400 mb-4">Thanks for being part of Pass or Cash.</p><a href="/" class="underline">Back home</a></div></main>';
      } catch (err) { say($('pv-del-msg'), err.message, false); }
    });
    renderTwoFa(tfa);
    renderVerify(ver);
    if (location.hash) setTimeout(() => document.querySelector(location.hash)?.scrollIntoView({ block: 'start' }), 50);
  }

  function codesHtml(codes) {
    return `<p class="text-sm text-amber-300 mt-2">Save these backup codes now. Each works once if you lose your phone. They're shown only this time.</p>
      <ol class="pv-codes mt-2">${codes.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>
      <div class="flex gap-2 mt-2"><button type="button" class="pv-btn" data-copy>Copy</button><button type="button" class="pv-btn" data-dl>Download .txt</button></div>`;
  }
  function bindCodes(box, codes) {
    const text = `Pass or Cash two-factor backup codes for $${POC.me.username}\n${codes.join('\n')}\n`;
    box.querySelector('[data-copy]')?.addEventListener('click', (e) => { navigator.clipboard?.writeText(text); e.currentTarget.textContent = 'Copied'; });
    box.querySelector('[data-dl]')?.addEventListener('click', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = 'pass-or-cash-2fa-backup-codes.txt'; a.click(); });
  }
  function renderTwoFa(st) {
    const box = $('pv-2fa');
    if (st.enabled) {
      box.innerHTML = `<p class="text-sm mt-1"><span class="text-emerald-300 font-bold">On.</span> We ask for a code from your authenticator app when you log in. ${st.backupCodesLeft} backup code${st.backupCodesLeft === 1 ? '' : 's'} left.${st.emailFallback ? ' You can also get a code by email.' : ''}</p>
        <form id="tf-manage" class="grid gap-2 mt-3"><input id="tf-pw" type="password" autocomplete="current-password" class="pv-in" placeholder="Password" required>
          <input id="tf-code" inputmode="numeric" autocomplete="one-time-code" class="pv-in" placeholder="Code from your app (or a backup code)" required>
          <div class="flex gap-2"><button type="button" id="tf-new" class="pv-btn flex-1">New backup codes</button><button type="button" id="tf-off" class="pv-btn flex-1 !bg-rose-700 hover:!bg-rose-600">Turn off</button></div></form><p id="tf-msg" class="text-sm"></p><div id="tf-codes"></div>`;
      const vals = () => ({ password: $('tf-pw').value, code: $('tf-code').value.trim() });
      $('tf-new').addEventListener('click', async () => {
        try { const r = await api('POST', '/api/2fa/backup-codes', vals()); $('tf-codes').innerHTML = codesHtml(r.backupCodes); bindCodes($('tf-codes'), r.backupCodes); say($('tf-msg'), 'New codes made. The old ones stopped working.', true); }
        catch (e) { say($('tf-msg'), e.message, false); }
      });
      $('tf-off').addEventListener('click', async () => {
        if (!confirm('Turn off two-factor login? Your account will only be protected by your password.')) return;
        try { await api('POST', '/api/2fa/disable', vals()); renderTwoFa(await api('GET', '/api/2fa')); } catch (e) { say($('tf-msg'), e.message, false); }
      });
      return;
    }
    box.innerHTML = `<p class="text-sm text-slate-400 mt-1">Protect your tokens: after your password, log in with a 6-digit code from an authenticator app (Google Authenticator, Authy, 1Password, Microsoft Authenticator…).</p>
      <form id="tf-start" class="flex gap-2 mt-3"><input id="tf-pw" type="password" autocomplete="current-password" class="pv-in" placeholder="Your password" required><button class="match-btn font-bold px-4 rounded-lg whitespace-nowrap">Set up</button></form><p id="tf-msg" class="text-sm"></p>`;
    $('tf-start').addEventListener('submit', async (e) => {
      e.preventDefault();
      let s; try { s = await api('POST', '/api/2fa/setup', { password: $('tf-pw').value }); } catch (err) { say($('tf-msg'), err.message, false); return; }
      box.innerHTML = `<ol class="text-sm space-y-3 mt-2 list-decimal pl-5">
        <li>Scan this QR code with your authenticator app.<div class="flex flex-wrap items-center gap-4 mt-2"><img src="${s.qr}" alt="QR code for your authenticator app" class="pv-qr">
          <div class="text-xs text-slate-400 max-w-[14rem]">Can't scan? Enter this key:<br><code class="block mt-1 text-sm text-white break-all font-mono bg-dark-900 rounded-lg p-2" data-no-vbadge>${esc(s.secret.replace(/(.{4})/g, '$1 ').trim())}</code></div></div></li>
        <li>Type the 6-digit code it shows.<form id="tf-confirm" class="flex gap-2 mt-2"><input id="tf-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="pv-in text-center font-mono text-xl tracking-[.3em]" placeholder="123456" required><button class="match-btn font-bold px-4 rounded-lg">Turn on</button></form></li></ol>
        <p id="tf-msg" class="text-sm"></p>`;
      $('tf-confirm').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const r = await api('POST', '/api/2fa/enable', { code: $('tf-code').value.trim() });
          box.innerHTML = `<p class="text-emerald-300 font-bold mt-1">✅ Two-factor login is on.</p>${codesHtml(r.backupCodes)}<button type="button" id="tf-done" class="match-btn font-bold px-5 py-2 rounded-lg mt-3">I saved them</button>`;
          bindCodes(box, r.backupCodes);
          $('tf-done').addEventListener('click', async () => renderTwoFa(await api('GET', '/api/2fa')));
          POC.refresh?.();
        } catch (err) { say($('tf-msg'), err.message, false); }
      });
    });
  }

  function renderVerify(v) {
    const box = $('pv-verify');
    if (v.verified) { box.innerHTML = '<p class="text-sm mt-1">You have the blue ✓ next to your name everywhere on Pass or Cash.</p>'; return; }
    const r = v.request;
    if (r && r.status === 'pending') { box.innerHTML = `<p class="text-sm mt-1">⏳ Your request from ${new Date(r.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })} is waiting for review.</p>`; return; }
    box.innerHTML = `${r && r.status === 'denied' ? `<p class="text-sm text-amber-200 mt-1">Your last request wasn't approved${r.note ? `: ${esc(r.note)}` : '.'} You can ask again 7 days later.</p>` : ''}
      <p class="text-sm text-slate-400 mt-1">The ✓ shows people it's really you. We look for a real, active creator with a following elsewhere.</p>
      <form id="vf-form" class="grid gap-2 mt-3">
        <label class="text-sm font-semibold">Links to your socials or website <span class="font-normal text-slate-400">(up to 5, one per line)</span><textarea id="vf-links" rows="3" class="pv-in mt-1" placeholder="https://www.tiktok.com/@you&#10;https://instagram.com/you" required></textarea></label>
        <label class="text-sm font-semibold">Why should you be verified?<textarea id="vf-reason" rows="3" maxlength="500" class="pv-in mt-1" placeholder="I'm a dance creator with 40k followers on TikTok…" required></textarea></label>
        <button class="match-btn font-bold py-2.5 rounded-lg">Request verification</button><p id="vf-msg" class="text-sm"></p></form>`;
    $('vf-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { renderVerify(await api('POST', '/api/verification', { links: $('vf-links').value, reason: $('vf-reason').value })); } catch (err) { say($('vf-msg'), err.message, false); }
    });
  }

  let started = false, loggedOut = false;
  const go = () => { if (started) return; started = true; loggedOut = !POC.me; render().catch((e) => { $('pv-root').innerHTML = `<p class="text-rose-300">${esc(e.message)}</p>`; }); };
  document.addEventListener('poc:me', () => { if (!started) go(); else if (loggedOut && POC.me) { loggedOut = false; render(); } });
  setTimeout(go, 2500);
})();
