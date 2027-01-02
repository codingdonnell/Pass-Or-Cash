// Pass or Cash: /live — who is live now, and the Go live form for members.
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
  const avatar = (u, size = 'w-10 h-10 text-xl') => u.avatarUrl
    ? `<img src="${esc(u.avatarUrl)}" alt="" class="${size} rounded-full object-cover border border-dark-700">`
    : `<span class="${size} rounded-full bg-dark-700 grid place-items-center">${esc(u.avatar || '🙂')}</span>`;
  POC.fmtDuration = (ms) => {
    const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(s).padStart(2, '0');
  };
  let data = null, catsFilled = false;
  function msg(html, tone) {
    const el = $('live-msg');
    if (!html) { el.classList.add('hidden'); return; }
    el.innerHTML = html; el.classList.remove('hidden');
    el.classList.toggle('text-amber-200', tone === 'warn');
  }
  function renderList() {
    const s = data.streams;
    $('live-count').textContent = s.length ? `${s.length} live` : '';
    $('live-list').innerHTML = s.map((x) => `
      <a href="/live/${x.id}" class="block rounded-2xl bg-dark-800 border border-dark-700 p-4 hover:border-amber-200/60 transition">
        <div class="flex items-center gap-3">${avatar(x.host)}
          <div class="min-w-0 flex-1"><p class="font-bold truncate">${esc(x.title)}</p>
          <p class="text-xs text-slate-400 truncate">$${esc(x.host.username)}${x.category ? ' · ' + esc(x.category) : ''}</p></div>
          <span class="live-badge">LIVE</span></div>
        <div class="flex justify-between text-sm mt-3 text-slate-300"><span class="inline-flex items-center gap-1">${POC.icon ? POC.icon('eye', 15) : '👁'} ${x.viewers} watching</span><span class="tabular-nums" data-since="${esc(x.startedAt)}">${POC.fmtDuration(Date.now() - new Date(x.startedAt))}</span></div>
      </a>`).join('') || `<div class="sm:col-span-2">${POC.pop ? POC.pop.empty('📡', 'Nobody is live right now.', 'Check back soon' + (data.canGoLive ? ', or go live yourself above.' : '.')) : '<p class="text-slate-500 text-sm">Nobody is live right now. Check back soon' + (data.canGoLive ? ', or go live yourself above.' : '.') + '</p>'}</div>`;
  }
  function renderForm() {
    const f = $('golive-form');
    if (!catsFilled) {
      $('golive-cat').insertAdjacentHTML('beforeend', data.categories.map((c) => `<option>${esc(c)}</option>`).join(''));
      catsFilled = true;
    }
    $('golive-reward').textContent = `Stay live ${data.rewardMinutes} minutes with ${data.rewardViewers}+ viewers to earn ${data.rewardTokens} reward tokens (once a day).`;
    f.classList.toggle('hidden', !data.canGoLive);
    if (data.myStream) {
      msg(`You have a stream open: <b>${esc(data.myStream.title)}</b>. <a class="underline" href="/live/${data.myStream.id}">Go back to it</a>.`);
    } else if (data.blockedUntil) {
      f.classList.add('hidden');
      msg(`Your last stream was ended after reports, so you can't go live until ${esc(new Date(data.blockedUntil).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}. You can still watch.`, 'warn');
    } else if (!data.loggedIn) {
      msg('<button type="button" id="live-login" class="underline font-semibold">Log in</button> to watch streams. Paid members can go live.');
      $('live-login')?.addEventListener('click', () => POC.openAuth?.('login'));
    } else if (!data.member) {
      msg('You can watch now. <button type="button" id="live-join" class="underline font-semibold">Join free</button> to chat; paid members can go live.');
      $('live-join')?.addEventListener('click', () => POC.showJoin?.());
    } else if (data.goLiveLocked) {
      msg('Watch and chat any time. Going live is for paid members. <button type="button" id="live-upgrade" class="underline font-semibold">Upgrade to unlock</button> Go Live.');
      $('live-upgrade')?.addEventListener('click', () => POC.showUpgrade?.('goLive'));
    } else msg('');
  }
  async function load() {
    try { data = await api('GET', '/api/live'); } catch (e) { msg(esc(e.message), 'warn'); return; }
    if (!data.enabled) {
      $('golive-form').classList.add('hidden');
      $('live-list').innerHTML = POC.pop ? `<div class="sm:col-span-2">${POC.pop.empty('📡', 'No live streams yet', 'Streams show up here as soon as live streaming opens.')}</div>` : '';
      msg("<b>Live streaming isn't set up yet.</b> Check back soon.", 'warn');
      return;
    }
    renderForm(); renderList();
  }
  // "Record for replay" (on by default): remembered on this device and read by the stream page.
  try { $('golive-replay').checked = localStorage.getItem('poc_live_replay') !== '0'; } catch {}
  $('golive-replay').addEventListener('change', () => { try { localStorage.setItem('poc_live_replay', $('golive-replay').checked ? '1' : '0'); } catch {} });
  if (!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream)) $('golive-replay-row').classList.add('hidden');
  $('golive-title').addEventListener('input', () => { $('golive-count').textContent = `${[...$('golive-title').value].length}/60`; });
  $('golive-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('golive-btn'), m = $('golive-msg');
    b.disabled = true; b.textContent = 'Starting…';
    try {
      const r = await api('POST', '/api/live', { title: $('golive-title').value, category: $('golive-cat').value });
      location.href = `/live/${r.id}`;
    } catch (err) {
      if (POC.handleGate?.(err.data)) { b.disabled = false; b.textContent = 'Go live'; return; }
      m.textContent = err.message; m.className = 'text-sm text-rose-400';
      b.disabled = false; b.textContent = 'Go live';
    }
  });
  setInterval(() => document.querySelectorAll('[data-since]').forEach((el) => { el.textContent = POC.fmtDuration(Date.now() - new Date(el.dataset.since)); }), 1000);
  setInterval(() => { if (!document.hidden) load(); }, 15000);
  load();
})();
