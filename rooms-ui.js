// Pass or Cash: /rooms — my group rooms, invites from friends, create a room, invite friends.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (method, path, body) => {
    const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
    return data;
  };
  const avatar = (u, size = 'w-8 h-8 text-lg') => u.avatarUrl
    ? `<img src="${esc(u.avatarUrl)}" alt="" class="${size} rounded-full object-cover border border-dark-700">`
    : `<span class="${size} rounded-full bg-dark-700 grid place-items-center">${esc(u.avatar || '🙂')}</span>`;
  const liveLine = (r, max) => r.live.length
    ? `<div class="flex items-center gap-1">${r.live.map((u) => `<span title="$${esc(u.username)}">${avatar(u, 'w-6 h-6 text-sm')}</span>`).join('')}<span class="text-emerald-300 ml-1">${r.live.length}/${max} in now</span></div>`
    : '<span class="text-slate-500">Nobody in yet</span>';
  let data = null;
  const open = new Set(); // rooms with the invite picker open

  function msg(text, ok) {
    const el = $('rooms-msg');
    if (!text) { el.classList.add('hidden'); return; }
    el.innerHTML = text; el.classList.remove('hidden');
    el.classList.toggle('text-emerald-300', !!ok);
  }

  function picker(r) {
    const invited = new Set(r.invited.map((u) => u.username.toLowerCase()));
    if (!data.friends.length) return '<p class="text-sm text-slate-400">You have no friends to invite yet. Send friend requests from players\' pages; once they accept, you can invite them.</p>';
    return `<ul class="divide-y divide-dark-700">${data.friends.map((f) => {
      const done = invited.has(f.username.toLowerCase());
      return `<li class="flex items-center justify-between py-2 gap-2"><a href="/u/${encodeURIComponent(f.username)}" class="flex items-center gap-2 min-w-0">${avatar(f)}<span class="truncate">$${esc(f.username)}</span></a>
        ${done ? `<button data-uninvite="${esc(f.username)}" data-room="${r.id}" class="text-xs px-3 py-1.5 rounded-lg bg-dark-700 hover:bg-dark-600" title="Cancel invite">Invited ✓</button>`
               : `<button data-invite="${esc(f.username)}" data-room="${r.id}" class="text-xs px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-semibold">Invite</button>`}</li>`;
    }).join('')}</ul>`;
  }

  function render() {
    const max = data.max;
    $('invites-list').innerHTML = data.invites.map((r) => `
      <div class="rounded-2xl bg-dark-800 border border-dark-700 p-4 space-y-3">
        <div class="flex items-center gap-3">${avatar(r.host, 'w-10 h-10 text-xl')}<div class="min-w-0"><p class="font-bold truncate">${esc(r.name)}</p><p class="text-xs text-slate-400">from $${esc(r.host.username)}</p></div></div>
        <div class="text-sm">${liveLine(r, max)}</div>
        <div class="flex gap-2"><a href="/rooms/${r.id}" class="match-btn flex-1 text-center font-semibold py-2 rounded-lg">Join</a>
        <button data-decline="${r.id}" class="px-4 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 text-sm">Decline</button></div>
      </div>`).join('') || '<p class="text-slate-500 text-sm">No invites right now. When a friend invites you, it shows up here.</p>';
    $('mine-list').innerHTML = data.mine.map((r) => `
      <div class="rounded-2xl bg-dark-800 border border-dark-700 p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0"><p class="font-bold truncate">${esc(r.name)}</p><div class="text-sm">${liveLine(r, max)}</div></div>
          <div class="flex flex-wrap gap-2">
            <a href="/rooms/${r.id}" class="match-btn font-semibold px-4 py-2 rounded-lg text-sm">Open</a>
            <button data-toggle="${r.id}" class="px-4 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 text-sm">Invite friends (${r.invited.length})</button>
            <button data-end="${r.id}" class="px-4 py-2 rounded-lg bg-dark-700 hover:bg-rose-700 text-sm">End room</button>
          </div>
        </div>
        <div class="${open.has(r.id) ? '' : 'hidden'} border-t border-dark-700 pt-3">${picker(r)}</div>
      </div>`).join('') || '<p class="text-slate-500 text-sm">You have no open rooms. Start one above.</p>';
  }

  async function load() {
    try {
      data = await api('GET', '/api/rooms');
      msg(data.member ? '' : 'Group rooms are for members. <button id="rooms-join" class="underline font-semibold">Join</button> to start or join rooms.');
      $('rooms-join')?.addEventListener('click', () => POC.showJoin?.());
      $('rooms-body').classList.remove('hidden');
      render();
    } catch (e) {
      if (e.status === 401 || e.status === 503) {
        $('rooms-body').classList.add('hidden');
        msg('Log in to see your rooms and invites. <button id="rooms-login" class="underline font-semibold">Log in</button>');
        $('rooms-login')?.addEventListener('click', () => POC.openAuth?.('login'));
      } else msg(esc(e.message));
    }
  }

  $('create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = $('create-msg');
    if (!POC.me) { POC.openAuth?.('login'); return; }
    if (POC.needsMembership?.()) { POC.showJoin?.(); return; }
    try {
      const r = await api('POST', '/api/rooms', { name: $('room-name').value });
      $('room-name').value = ''; out.classList.add('hidden');
      open.add(r.id);
      await load();
    } catch (err) {
      if (err.status === 403) { POC.showJoin?.(); return; }
      out.textContent = err.message; out.className = 'text-sm text-rose-400';
    }
  });

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b || !b.closest('#rooms-body')) return;
    try {
      if (b.dataset.toggle) { const id = +b.dataset.toggle; open.has(id) ? open.delete(id) : open.add(id); render(); return; }
      if (b.dataset.invite) { b.disabled = true; await api('POST', `/api/rooms/${b.dataset.room}/invite`, { usernames: [b.dataset.invite] }); }
      else if (b.dataset.uninvite) { b.disabled = true; await api('DELETE', `/api/rooms/${b.dataset.room}/invite/${encodeURIComponent(b.dataset.uninvite)}`); }
      else if (b.dataset.end) { if (!confirm('End this room for everyone?')) return; await api('POST', `/api/rooms/${b.dataset.end}/end`); }
      else if (b.dataset.decline) { await api('POST', `/api/rooms/${b.dataset.decline}/decline`); }
      else return;
      await load();
    } catch (err) {
      if (err.status === 403) POC.showJoin?.(); else msg(esc(err.message));
      b.disabled = false;
    }
  });

  window.addEventListener('poc:room-invite', load);
  // wallet.js loads the session first; then refresh every 20 seconds so "in now" stays current.
  const start = () => (POC.me !== undefined ? load() : setTimeout(start, 300));
  setTimeout(start, 400);
  setInterval(() => { if (document.visibilityState === 'visible' && data) load(); }, 20000);
})();
