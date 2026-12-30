// Pass or Cash: /messages and /messages/<username> — private messages between friends.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (method, path, body, headers) => {
    const raw = body instanceof Blob;
    const res = await fetch(path, { method, cache: 'no-store', headers: raw ? headers : { 'Content-Type': 'application/json', ...(headers || {}) },
      body: body == null ? undefined : (raw ? body : JSON.stringify(body)) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status, data });
    return data;
  };
  const avatar = (u, size = 'w-10 h-10 text-xl') => u.avatarUrl
    ? `<img src="${esc(u.avatarUrl)}" alt="" class="${size} rounded-full object-cover border border-dark-700 shrink-0">`
    : `<span class="${size} rounded-full bg-dark-700 grid place-items-center shrink-0">${esc(u.avatar || '🙂')}</span>`;
  const when = (t) => {
    const d = new Date(t), now = new Date();
    return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };
  const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
  const TEXT_MAX = 1000;

  let list = null, current = null, oldest = null, seen = new Set(), photoFile = null, info = null;

  function note(text, ok) {
    const el = $('dm-msg');
    if (!text) { el.classList.add('hidden'); return; }
    el.innerHTML = text; el.classList.remove('hidden'); el.classList.toggle('text-emerald-300', !!ok);
  }
  function showPane(thread) { // phones: one pane at a time
    $('dm-list-pane').classList.toggle('hidden', thread); $('dm-list-pane').classList.add('md:flex');
    $('dm-thread-pane').classList.toggle('hidden', !thread); $('dm-thread-pane').classList.add('md:flex');
  }

  async function loadList() {
    try { list = await api('GET', '/api/messages'); } catch (e) {
      if (e.status === 401) { note('Log in to see your messages.'); POC.openAuth?.('login'); }
      else note(esc(e.message));
      $('dm-list').innerHTML = ''; return;
    }
    renderList();
  }
  function renderList() {
    $('dm-list').innerHTML = list.conversations.map((c) => {
      const prev = c.last.photoUrl && !c.last.text ? '📷 Photo' : (c.last.photoUrl ? '📷 ' : '') + c.last.text;
      const active = current && same(current, c.username);
      return `<li><a href="/messages/${encodeURIComponent(c.username)}" data-open="${esc(c.username)}" class="flex items-center gap-3 p-2 rounded-xl ${active ? 'bg-dark-700' : 'hover:bg-dark-700/60'}">
        ${avatar(c)}<span class="min-w-0 flex-1"><span class="flex justify-between gap-2"><span class="truncate ${c.unread ? 'font-bold' : 'font-medium'}">$${esc(c.username)}</span><span class="text-xs text-slate-500 shrink-0">${esc(when(c.last.at))}</span></span>
        <span class="flex items-center gap-2"><span class="truncate text-sm ${c.unread ? 'text-slate-100' : 'text-slate-400'}">${c.last.mine ? 'You: ' : ''}${esc(prev)}</span>${c.unread ? `<span class="ml-auto shrink-0 w-2.5 h-2.5 rounded-full bg-rose-500" title="${c.unread} unread"></span><span class="sr-only">${c.unread} unread</span>` : ''}</span></span></a></li>`;
    }).join('') || (POC.pop ? `<li>${POC.pop.empty('💬', 'No conversations yet.', 'Tap New to message a friend.')}</li>` : '<li class="text-slate-500 text-sm p-2">No conversations yet. Tap New to message a friend.</li>');
    $('dm-list').querySelectorAll('[data-open]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); openThread(a.dataset.open); }));
    const friends = list.friends || [];
    $('dm-picker').innerHTML = friends.length ? `<p class="text-xs text-slate-400 px-1 pb-1">Message a friend</p>` + friends.map((f) =>
      `<button type="button" data-pick="${esc(f.username)}" class="flex items-center gap-2 w-full text-left p-1.5 rounded-lg hover:bg-dark-700">${avatar(f, 'w-7 h-7 text-sm')}<span class="truncate">$${esc(f.username)}</span></button>`).join('')
      : '<p class="text-sm text-slate-400 p-1">No friends yet. Send a friend request from a player\'s page; once they accept, you can message them.</p>';
    $('dm-picker').querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { $('dm-picker').classList.add('hidden'); openThread(b.dataset.pick); }));
  }

  function bubble(m) {
    const img = m.photoUrl ? `<a href="${esc(m.photoUrl)}" target="_blank" rel="noopener"><img src="${esc(m.photoUrl)}" alt="Photo" loading="lazy" class="rounded-lg max-h-64 max-w-full mb-1"></a>` : '';
    return `<div class="flex ${m.mine ? 'justify-end' : 'justify-start'}" data-mid="${m.id}"><div class="max-w-[80%] rounded-2xl px-3 py-2 ${m.mine ? 'bg-indigo-600 text-white rounded-br-sm' : 'bg-dark-700 rounded-bl-sm'}">
      ${img}${m.text ? `<p class="whitespace-pre-wrap break-words">${esc(m.text)}</p>` : ''}<p class="text-[10px] opacity-70 text-right mt-0.5">${esc(when(m.at))}${m.mine && m.read ? ' · Seen' : ''}</p></div></div>`;
  }
  const atBottom = () => { const s = $('dm-scroll'); return s.scrollHeight - s.scrollTop - s.clientHeight < 80; };
  const toBottom = () => { const s = $('dm-scroll'); s.scrollTop = s.scrollHeight; };

  function renderComposer() {
    const blockedByMe = info.iBlocked;
    $('dm-block').textContent = blockedByMe ? 'Unblock' : 'Block';
    const memberStop = info.membersOnly && !info.member;
    const reason = memberStop ? 'Join free to send messages.' : (info.canSend ? '' : info.reason || "You can't message this player.");
    $('dm-cant').textContent = reason; $('dm-cant').classList.toggle('hidden', !reason);
    $('dm-form').classList.toggle('hidden', !!reason);
  }

  async function openThread(username, { push = true } = {}) {
    let t;
    try { t = await api('GET', '/api/messages/' + encodeURIComponent(username)); } catch (e) { note(esc(e.message)); return; }
    note('');
    info = t; current = t.user.username; seen = new Set(t.messages.map((m) => m.id));
    oldest = t.messages.length ? t.messages[0].id : null;
    if (push && !same(decodeURIComponent(location.pathname.split('/')[2] || ''), current)) history.pushState({ u: current }, '', '/messages/' + encodeURIComponent(current));
    document.title = `$${current} · Messages · Pass or Cash`;
    $('dm-empty').classList.add('hidden'); $('dm-thread').classList.remove('hidden');
    $('dm-who').href = '/u/' + encodeURIComponent(current);
    $('dm-who').innerHTML = `${avatar(t.user)}<span class="font-bold truncate">$${esc(current)}</span>`;
    $('dm-messages').innerHTML = t.messages.map(bubble).join('') || '<p class="dm-none text-center text-sm text-slate-500 py-6">No messages yet. Say hi 👋</p>';
    $('dm-older').classList.toggle('hidden', !t.hasMore);
    renderComposer(); showPane(true); toBottom();
    if (t.marked) POC.refresh?.();
    if (list) { const c = list.conversations.find((x) => same(x.username, current)); if (c) c.unread = 0; renderList(); }
    if (window.innerWidth >= 768 && !$('dm-form').classList.contains('hidden')) $('dm-text').focus();
  }

  async function loadOlder() {
    if (!current || !oldest) return;
    const s = $('dm-scroll'), h = s.scrollHeight;
    const t = await api('GET', `/api/messages/${encodeURIComponent(current)}?before=${oldest}`).catch((e) => { note(esc(e.message)); return null; });
    if (!t) return;
    const fresh = t.messages.filter((m) => !seen.has(m.id));
    fresh.forEach((m) => seen.add(m.id));
    if (fresh.length) { oldest = fresh[0].id; $('dm-messages').insertAdjacentHTML('afterbegin', fresh.map(bubble).join('')); }
    $('dm-older').classList.toggle('hidden', !t.hasMore);
    s.scrollTop = s.scrollHeight - h; // keep your place
  }

  function append(m) {
    if (seen.has(m.id)) return;
    seen.add(m.id);
    if (oldest == null) oldest = m.id;
    const stick = m.mine || atBottom();
    $('dm-messages').querySelector('.dm-none')?.remove();
    $('dm-messages').insertAdjacentHTML('beforeend', bubble(m));
    if (stick) toBottom();
  }

  // ----- composer -----
  const text = $('dm-text');
  const count = () => { $('dm-count').textContent = `${text.value.length}/${TEXT_MAX}`; text.style.height = 'auto'; text.style.height = Math.min(text.scrollHeight, 160) + 'px'; };
  text.addEventListener('input', count);
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 768) { e.preventDefault(); $('dm-form').requestSubmit(); } });
  function clearPhoto() { photoFile = null; $('dm-photo').value = ''; $('dm-photo-prev').classList.add('hidden'); }
  $('dm-photo').addEventListener('change', () => {
    const f = $('dm-photo').files[0];
    $('dm-err').textContent = '';
    if (!f) return clearPhoto();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) { $('dm-err').textContent = 'Photos must be JPEG, PNG or WebP.'; return clearPhoto(); }
    if (f.size > 5 * 1024 * 1024) { $('dm-err').textContent = 'Photos must be under 5 MB.'; return clearPhoto(); }
    photoFile = f;
    const p = $('dm-photo-prev'); p.querySelector('img').src = URL.createObjectURL(f); p.querySelector('span').textContent = f.name; p.classList.remove('hidden');
  });
  $('dm-photo-x').addEventListener('click', clearPhoto);
  $('dm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!current) return;
    const body = text.value.trim();
    if (!body && !photoFile) return;
    const btn = $('dm-send'); btn.disabled = true; $('dm-err').textContent = '';
    try {
      const path = '/api/messages/' + encodeURIComponent(current);
      const r = photoFile ? await api('POST', path, photoFile, { 'Content-Type': photoFile.type, 'X-Text': encodeURIComponent(body) })
        : await api('POST', path, { text: body });
      append(r.message); text.value = ''; count(); clearPhoto();
      loadList();
    } catch (err) { $('dm-err').textContent = err.message; }
    finally { btn.disabled = false; }
  });

  $('dm-older').addEventListener('click', loadOlder);
  $('dm-new').addEventListener('click', () => $('dm-picker').classList.toggle('hidden'));
  $('dm-back').addEventListener('click', () => { current = null; history.pushState({}, '', '/messages'); showPane(false); renderList(); });
  $('dm-block').addEventListener('click', async () => {
    if (!current) return;
    const unblock = info.iBlocked;
    if (!unblock && !confirm(`Block $${current}? Neither of you can message the other, and this conversation is hidden from your list. You can unblock later.`)) return;
    try {
      await api('POST', `/api/messages/${encodeURIComponent(current)}/${unblock ? 'unblock' : 'block'}`, {});
      note(unblock ? `Unblocked $${esc(current)}.` : `Blocked $${esc(current)}.`, true);
      await openThread(current, { push: false }); loadList(); POC.refresh?.();
    } catch (err) { note(esc(err.message)); }
  });
  $('dm-report').addEventListener('click', async () => {
    if (!current) return;
    const reason = prompt(`Report $${current}? Tell us what happened. Our team may review this conversation, and $${current} will be blocked.`);
    if (reason == null) return;
    try {
      await api('POST', `/api/messages/${encodeURIComponent(current)}/report`, { reason: reason.slice(0, 180) });
      note(`Thanks. We got your report and blocked $${esc(current)}.`, true);
      await openThread(current, { push: false }); loadList(); POC.refresh?.();
    } catch (err) { note(esc(err.message)); }
  });

  // ----- live -----
  window.addEventListener('poc:dm', (e) => {
    const d = e.detail || {};
    const who = d.from || d.to;
    if (current && same(who, current)) {
      append(d.message);
      if (d.from && document.visibilityState === 'visible') api('POST', `/api/messages/${encodeURIComponent(current)}/read`, {}).then(() => POC.refresh?.()).catch(() => {});
    }
    loadList();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && current) api('POST', `/api/messages/${encodeURIComponent(current)}/read`, {}).then(() => { POC.refresh?.(); loadList(); }).catch(() => {});
  });
  window.addEventListener('popstate', () => {
    const u = decodeURIComponent(location.pathname.split('/')[2] || '');
    if (u) openThread(u, { push: false }); else { current = null; showPane(false); renderList(); }
  });

  (async () => {
    await loadList();
    const u = decodeURIComponent(location.pathname.split('/')[2] || '');
    if (u && list) openThread(u, { push: false }); else showPane(false);
  })();
})();
