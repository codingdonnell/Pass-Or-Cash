// Pass or Cash: live notices on every page (group room invites). Opens a notice-only socket once logged in.
window.POC = window.POC || {};
(() => {
  if (window.__pocNotify) return;
  window.__pocNotify = true;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let ws, stopped = false, delay = 2000;

  function inviteToast(msg) {
    let el = document.getElementById('room-invite-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'room-invite-toast';
      el.className = 'fixed left-1/2 -translate-x-1/2 bottom-6 z-[120] max-w-[92vw] w-96 rounded-2xl border border-amber-200/40 bg-dark-800 shadow-2xl p-4 text-sm';
      document.body.appendChild(el);
    }
    el.innerHTML = `<p class="font-semibold">$${esc(msg.from)} invited you to a group room</p>
      <p class="text-slate-300 truncate mb-3">${esc(msg.name)}</p>
      <div class="flex gap-2"><a href="/rooms/${encodeURIComponent(msg.room)}" class="flex-1 text-center bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2 rounded-lg">Join</a>
      <button type="button" class="flex-1 bg-dark-700 hover:bg-dark-600 py-2 rounded-lg">Later</button></div>`;
    el.querySelector('button').addEventListener('click', () => el.remove());
    clearTimeout(inviteToast.t);
    inviteToast.t = setTimeout(() => el.remove(), 20000);
  }
  POC.showRoomInvite = inviteToast;

  // "$newuser joined with your referral — +50 tokens"
  function referralToast(msg) {
    const el = document.createElement('div');
    el.className = 'fixed left-1/2 -translate-x-1/2 top-20 z-[120] max-w-[92vw] w-96 rounded-2xl border border-emerald-300/40 bg-dark-800 shadow-2xl p-4 text-sm';
    el.setAttribute('role', 'status');
    el.innerHTML = `<p class="font-semibold">🎉 $${esc(msg.username)} joined with your referral — <span class="text-emerald-400">+${esc(msg.bonus || 50)} tokens</span></p>`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 8000);
  }
  POC.showReferral = referralToast;

  // New private message while on another page.
  function dmToast(msg) {
    let el = document.getElementById('dm-toast');
    if (!el) {
      el = document.createElement('a');
      el.id = 'dm-toast';
      el.className = 'fixed right-4 bottom-6 z-[120] max-w-[92vw] w-80 rounded-2xl border border-indigo-300/40 bg-dark-800 shadow-2xl p-4 text-sm block hover:border-indigo-300';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    const m = msg.message || {};
    el.href = '/messages/' + encodeURIComponent(msg.from);
    el.innerHTML = `<p class="font-semibold">💬 New message from $${esc(msg.from)}</p><p class="text-slate-300 truncate">${m.text ? esc(m.text) : (m.photoUrl ? '📷 Photo' : '')}</p>`;
    clearTimeout(dmToast.t);
    dmToast.t = setTimeout(() => el.remove(), 10000);
  }

  function connect() {
    if (stopped) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    try { ws = new WebSocket(`${proto}://${location.host}/ws?notify=1`); } catch { return; }
    ws.onopen = () => { delay = 2000; };
    ws.onmessage = (e) => {
      let msg; try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.type === 'login-required') { stopped = true; return; }
      window.dispatchEvent(new CustomEvent('poc:notice', { detail: msg })); // wave 1: the bell (social-ui.js) listens
      if (msg.type === 'room-invite') { inviteToast(msg); window.dispatchEvent(new CustomEvent('poc:room-invite', { detail: msg })); }
      if (msg.type === 'friend-request' || msg.type === 'tokens-received') POC.refresh?.();
      if (msg.type === 'referral-joined') { referralToast(msg); POC.refresh?.(); }
      if (msg.type === 'dm') {
        window.dispatchEvent(new CustomEvent('poc:dm', { detail: msg }));
        if (msg.from) { POC.refresh?.(); if (!location.pathname.startsWith('/messages')) dmToast(msg); }
      }
      // Shop: new sale / order updates / order messages / owner warning.
      if (/^shop-/.test(msg.type)) {
        window.dispatchEvent(new CustomEvent('poc:shop', { detail: msg }));
        const text = msg.type === 'shop-sale' ? '🛍 New sale! Ship it and add tracking to get paid.' : msg.type === 'shop-message' ? `💬 $${msg.from} sent a message about an order`
          : msg.type === 'shop-warning' ? msg.text : null;
        if (text && POC.toast) POC.toast(text, msg.type !== 'shop-warning');
      }
      if (msg.type === 'dm-read') { POC.refresh?.(); window.dispatchEvent(new CustomEvent('poc:dm-read')); }
    };
    ws.onclose = () => { if (!stopped) { setTimeout(connect, delay); delay = Math.min(delay * 2, 60000); } };
  }
  // Wait until wallet.js knows who is logged in; logged-out visitors never open a socket.
  const tick = () => { if (POC.me) connect(); else if (!stopped) setTimeout(tick, 3000); };
  setTimeout(tick, 1000);
})();
