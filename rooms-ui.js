// Pass or Cash: /rooms — my group rooms, invites from friends, create a room (friends-only or public), invite friends,
// and browse public rooms by region (Local / Out of state / Overseas).
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (method, path, body) => {
    const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status, data });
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
  let tab = localStorage.getItem('poc_rooms_tab') || 'local';
  if (!['local', 'out_of_state', 'overseas'].includes(tab)) tab = 'local';
  const TAB_EMPTY = {
    local: 'No Local rooms near you right now. Start one above and players near you will see it.',
    out_of_state: 'No Out of state rooms open to you right now. Start one above.',
    overseas: 'No Overseas rooms open to you right now. Start one above.',
  };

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
      </div>`).join('') || (POC.pop ? POC.pop.empty('🎟️', 'No invites right now.', 'When a friend invites you, it shows up here.') : '<p class="text-slate-500 text-sm">No invites right now. When a friend invites you, it shows up here.</p>');
    $('mine-list').innerHTML = data.mine.map((r) => `
      <div class="rounded-2xl bg-dark-800 border border-dark-700 p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0"><p class="font-bold truncate">${esc(r.name)}</p>
            ${r.kind === 'public' ? `<p class="text-xs text-amber-200">Public · ${esc(r.regionName)} · ${esc(r.label)}${r.locked ? ' · 🔒 Locked' : ''}</p>` : '<p class="text-xs text-slate-400">Friends only</p>'}
            <div class="text-sm">${liveLine(r, max)}</div></div>
          <div class="flex flex-wrap gap-2">
            <a href="/rooms/${r.id}" class="match-btn font-semibold px-4 py-2 rounded-lg text-sm">Open</a>
            ${r.kind === 'public'
              ? `<button data-lock="${r.id}" data-locked="${r.locked ? 1 : 0}" class="px-4 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 text-sm">${r.locked ? 'Unlock room' : 'Lock room'}</button>`
              : `<button data-toggle="${r.id}" class="px-4 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 text-sm">Invite friends (${r.invited.length})</button>`}
            <button data-end="${r.id}" class="px-4 py-2 rounded-lg bg-dark-700 hover:bg-rose-700 text-sm">End room</button>
          </div>
        </div>
        ${r.kind === 'public' ? '' : `<div class="${open.has(r.id) ? '' : 'hidden'} border-t border-dark-700 pt-3">${picker(r)}</div>`}
      </div>`).join('') || '<p class="text-slate-500 text-sm">You have no open rooms. Start one above.</p>';
  }

  function drawTabs() {
    document.querySelectorAll('.ptab').forEach((b) => { const on = b.dataset.tab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
  }
  function areaLine() {
    const el = $('my-area');
    if (!el || !data) return;
    if (data.publicBanUntil) { el.innerHTML = `<span class="text-rose-300">You were removed from too many public rooms. Public rooms are off for you until ${esc(new Date(data.publicBanUntil).toLocaleString())}.</span>`; return; }
    el.textContent = data.myArea ? `Showing rooms you can join from ${data.myArea}. Others only see a label like this, never your exact location.`
      : "We couldn't work out your area, so Local rooms are off for you. Out of state and Overseas rooms are open.";
  }
  async function loadPublic() {
    drawTabs();
    const box = $('public-list');
    if (!box || !data) return;
    try {
      const d = await api('GET', `/api/rooms/public?region=${tab}`);
      box.innerHTML = d.rooms.map((r) => `
        <div class="rounded-2xl bg-dark-800 border border-dark-700 p-4 space-y-3">
          <div class="flex items-center gap-3">${avatar(r.host, 'w-10 h-10 text-xl')}<div class="min-w-0 flex-1"><p class="font-bold truncate">${esc(r.name)}</p>
            <p class="text-xs text-slate-400 truncate">$${esc(r.host.username)} · ${esc(r.label)}</p></div>
            <span class="text-sm ${r.full ? 'text-rose-300' : 'text-emerald-300'} whitespace-nowrap">${r.count}/${d.max}</span></div>
          ${r.isHost ? `<a href="/rooms/${r.id}" class="match-btn block text-center font-semibold py-2 rounded-lg">Open your room</a>`
            : r.full ? '<button disabled class="w-full py-2 rounded-lg bg-dark-700 text-slate-400 text-sm font-semibold">Full</button>'
            : `<a href="/rooms/${r.id}" data-join-public="${r.id}" class="match-btn block text-center font-semibold py-2 rounded-lg">Join</a>`}
        </div>`).join('') || `<p class="text-slate-500 text-sm">${TAB_EMPTY[tab]}</p>`;
    } catch (e) {
      box.innerHTML = `<p class="text-slate-500 text-sm">${esc(e.message)}</p>`;
    }
  }
  document.querySelectorAll('.ptab').forEach((b) => b.addEventListener('click', () => {
    tab = b.dataset.tab; localStorage.setItem('poc_rooms_tab', tab); loadPublic();
  }));
  document.querySelectorAll('input[name="room-kind"]').forEach((r) => r.addEventListener('change', () => {
    $('region-row').classList.toggle('hidden', document.querySelector('input[name="room-kind"]:checked')?.value !== 'public');
  }));

  async function load() {
    try {
      data = await api('GET', '/api/rooms');
      msg(!data.member ? 'Join free to join group rooms. <button id="rooms-join" class="underline font-semibold">Join</button>'
        : data.canCreate === false ? 'You can join rooms you are invited to and public rooms. <button id="rooms-upgrade" class="underline font-semibold">Upgrade to unlock</button> creating your own rooms.' : '');
      $('rooms-join')?.addEventListener('click', () => POC.showJoin?.());
      $('rooms-upgrade')?.addEventListener('click', () => POC.showUpgrade?.('createRooms'));
      const cb = $('create-form')?.querySelector('button[type=submit],button:not([type])');
      if (cb) { cb.dataset.label = cb.dataset.label || cb.textContent; cb.textContent = data.canCreate === false ? '🔒 Upgrade to create rooms' : cb.dataset.label; }
      $('rooms-body').classList.remove('hidden');
      render(); areaLine(); loadPublic();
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
    if (data && data.canCreate === false) { POC.showUpgrade?.('createRooms'); return; }
    try {
      const kind = document.querySelector('input[name="room-kind"]:checked')?.value || 'friends';
      const region = document.querySelector('input[name="room-region"]:checked')?.value || 'local';
      const r = await api('POST', '/api/rooms', kind === 'public' ? { name: $('room-name').value, kind, region } : { name: $('room-name').value });
      $('room-name').value = ''; out.classList.add('hidden');
      if (kind === 'public') { location.href = `/rooms/${r.id}`; return; }
      open.add(r.id);
      await load();
    } catch (err) {
      if (POC.handleGate?.(err.data)) return;
      if (err.status === 403 && !/public rooms/.test(err.message)) { POC.showJoin?.(); return; }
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
      else if (b.dataset.lock) { await api('POST', `/api/rooms/${b.dataset.lock}/lock`, { locked: b.dataset.locked !== '1' }); }
      else if (b.dataset.decline) { await api('POST', `/api/rooms/${b.dataset.decline}/decline`); }
      else return;
      await load();
    } catch (err) {
      if (POC.handleGate?.(err.data)) { /* prompt shown */ } else if (err.status === 403) POC.showJoin?.(); else msg(esc(err.message));
      b.disabled = false;
    }
  });

  window.addEventListener('poc:room-invite', load);
  // wallet.js loads the session first; then refresh every 20 seconds so "in now" stays current.
  const start = () => (POC.me !== undefined ? load() : setTimeout(start, 300));
  setTimeout(start, 400);
  setInterval(() => { if (document.visibilityState === 'visible' && data) load(); }, 20000);
  // Public rooms come and go quickly: refresh the open tab every 15 seconds.
  setInterval(() => { if (document.visibilityState === 'visible' && data) loadPublic(); }, 15000);
})();
