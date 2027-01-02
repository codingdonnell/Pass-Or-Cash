// Pass or Cash wave 2, on every page (loaded by pop.js):
//   🔍 search button in the header (→ /explore)
//   📊 poll posts: composer on your own page (question, 2-4 options, 1-7 days, Public / Friends)
//   ⏰ scheduled lives: "Schedule a live" + "Upcoming" with countdowns, Remind me, Add to calendar (.ics) on /live,
//      and an Upcoming section on player pages
//   📊 live chat polls on /live/:id: the host starts / closes a poll, viewers vote, results after voting
window.POC = window.POC || {};
(() => {
  if (window.__w2Ui) return;
  window.__w2Ui = true;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (method, path, body, headers) => {
    const raw = body instanceof Blob;
    const r = await fetch(path, { method, headers: raw ? headers : body ? { 'Content-Type': 'application/json' } : {}, body: raw ? body : body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Try again.'), { status: r.status, data: d });
    return d;
  };
  const toast = (t) => (POC.socialToast ? POC.socialToast(esc(t)) : alert(t));
  const waitSheet = () => new Promise((res) => { const t0 = Date.now(); (function w() { if (POC.sheet || Date.now() - t0 > 4000) res(); else setTimeout(w, 40); })(); });
  const av = (u, cls = 'w-9 h-9') => (u?.avatarUrl ? `<img src="${esc(u.avatarUrl)}" alt="" class="${cls} rounded-full object-cover">` : `<span class="${cls} rounded-full bg-dark-700 grid place-items-center text-lg">${esc(u?.avatar || '🙂')}</span>`);

  // ---------- 🔍 Search button ----------
  function searchButton() {
    const area = document.getElementById('account-area');
    // Phones only (the header nav has 🔍 Explore from 768px up).
    if (!area || document.getElementById('w2-search-btn') || /^\/explore/.test(location.pathname)) return;
    const a = document.createElement('a'); a.id = 'w2-search-btn'; a.href = '/explore'; a.className = 'soc-bell w2-search-btn'; a.setAttribute('aria-label', 'Search and explore');
    a.innerHTML = '<span class="pi" aria-hidden="true">' + (POC.icon ? POC.icon('search', 21) : '🔍') + '</span>';
    const mq = matchMedia('(max-width: 767.98px)');
    const place = () => {
      if (mq.matches) { const anchor = document.getElementById('soc-bell') || document.getElementById('menu-btn'); if (anchor) { anchor.insertAdjacentElement('beforebegin', a); a.classList.add('soc-bell-phone'); return; } }
      a.classList.remove('soc-bell-phone'); area.prepend(a);
    };
    place(); setTimeout(place, 50); setTimeout(place, 600);
    mq.addEventListener?.('change', place);
    document.addEventListener('poc:me', () => setTimeout(place, 30));
  }

  // ---------- 📊 Poll post composer ----------
  POC.openPollComposer = async () => {
    await waitSheet();
    if (!POC.me) { POC.openAuth?.('signup'); return; }
    const sh = POC.sheet({ title: '📊 New poll', label: 'New poll' });
    sh.body.innerHTML = `<form class="space-y-3" data-f>
      <label class="block"><span class="text-sm font-bold">Question</span><textarea class="soc-input w-full mt-1" rows="2" maxlength="120" placeholder="Ask your followers something… #tags and @mentions work" data-q data-mention-input></textarea></label>
      <div class="space-y-2" data-opts>${[1, 2].map((i) => `<input class="soc-input w-full" maxlength="40" placeholder="Option ${i}" aria-label="Option ${i}" data-o>`).join('')}</div>
      <button type="button" class="w2-chipbtn" data-addopt>＋ Add option</button>
      <div class="flex gap-3 flex-wrap"><label class="text-sm font-bold">Runs for <select class="soc-input ml-1 !w-auto" data-days>${[1, 2, 3, 4, 5, 6, 7].map((d) => `<option value="${d}"${d === 1 ? ' selected' : ''}>${d} ${d === 1 ? 'day' : 'days'}</option>`).join('')}</select></label>
        <label class="text-sm font-bold">Who can vote <select class="soc-input ml-1 !w-auto" data-vis><option value="public">🌍 Public</option><option value="locked">🔒 Friends</option></select></label></div>
      <p class="text-xs text-slate-400">One vote each. Voters see results after they vote; you see them live and get a ping when it ends.</p><p class="text-sm text-rose-300" data-err></p></form>`;
    sh.foot.classList.remove('hidden');
    sh.foot.innerHTML = '<button type="button" class="soc-send w-full" data-post>Post poll</button>';
    POC.mentionInput?.(sh.body.querySelector('[data-q]'), sh.body.querySelector('[data-q]').parentElement);
    const opts = sh.body.querySelector('[data-opts]');
    sh.body.querySelector('[data-addopt]').addEventListener('click', (e) => {
      const n = opts.querySelectorAll('[data-o]').length; if (n >= 4) return;
      opts.insertAdjacentHTML('beforeend', `<input class="soc-input w-full" maxlength="40" placeholder="Option ${n + 1}" aria-label="Option ${n + 1}" data-o>`);
      if (n + 1 >= 4) e.currentTarget.classList.add('hidden');
    });
    sh.foot.querySelector('[data-post]').addEventListener('click', async (e) => {
      const b = e.currentTarget, err = sh.body.querySelector('[data-err]');
      const body = { question: sh.body.querySelector('[data-q]').value, options: [...opts.querySelectorAll('[data-o]')].map((x) => x.value.trim()).filter(Boolean),
        days: +sh.body.querySelector('[data-days]').value, visibility: sh.body.querySelector('[data-vis]').value };
      b.disabled = true; err.textContent = '';
      try { const r = await api('POST', '/api/posts/poll', body); sh.close(); POC.fx?.cheer?.('📊 Poll posted!'); setTimeout(() => { location.href = `/u/${encodeURIComponent(POC.me.username)}?p=${r.id}`; }, 700); }
      catch (x) { err.textContent = x.message; b.disabled = false; }
    });
  };
  function composerButtons() {
    const link = document.getElementById('c-mode-link');
    if (!link || document.getElementById('c-mode-poll')) return;
    const cls = 'px-4 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 font-semibold';
    link.insertAdjacentHTML('afterend', `<button id="c-mode-poll" type="button" class="${cls}">📊 Poll</button><button id="c-mode-story" type="button" class="${cls}">⭕ Story</button>`);
    document.getElementById('c-mode-poll').addEventListener('click', (e) => { e.preventDefault(); POC.openPollComposer(); });
    document.getElementById('c-mode-story').addEventListener('click', (e) => { e.preventDefault(); POC.openStoryComposer?.(); });
  }

  // ---------- ⏰ Scheduled lives ----------
  // inline SVG icon (pop.js POC.icon) in front of a chip label; falls back to nothing if pop.js is missing
  const ic = (n, size = 16) => (POC.icon ? `<span class="pi pi-gap" aria-hidden="true">${POC.icon(n, size)}</span>` : '');
  const when = (t) => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const countdown = (t) => {
    const ms = new Date(t) - Date.now();
    if (ms <= 0) return 'Starting now';
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return d ? `in ${d}d ${h}h` : h ? `in ${h}h ${String(m).padStart(2, '0')}m` : `in ${m}:${String(x).padStart(2, '0')}`;
  };
  setInterval(() => document.querySelectorAll('[data-count]').forEach((el) => { el.textContent = countdown(el.dataset.count); }), 1000);
  function schedCard(s) {
    const live = s.streamId;
    return `<div class="w2-sched" data-sched="${s.id}">
      <div class="cv">${s.cover ? `<img src="${esc(s.cover)}" alt="">` : '📅'}</div>
      <div class="min-w-0 flex-1 space-y-1">
        <p class="font-extrabold leading-tight">${esc(s.title)}</p>
        <a href="/u/${encodeURIComponent(s.host.username)}" class="flex items-center gap-2 text-sm text-slate-300 hover:underline">${av(s.host, 'w-6 h-6')}$${esc(s.host.username)}${s.category ? ` · ${esc(s.category)}` : ''}</a>
        <p class="text-sm">${live ? '<span class="pop-chip" style="background:#e11d48;color:#fff">● LIVE</span> on now' : `${ic('calendar', 14)}${esc(when(s.startsAt))} · <span class="w2-count" data-count="${esc(s.startsAt)}">${countdown(s.startsAt)}</span>`}</p>
        <div class="flex flex-wrap gap-2 pt-1">
          ${live ? `<a href="/live/${live}" class="match-btn px-4 py-1.5 rounded-lg text-sm font-bold">Watch now</a>`
            : s.mine ? `<label class="w2-chipbtn cursor-pointer">${ic('image')}Cover<input type="file" accept="image/jpeg,image/png,image/webp" class="hidden" data-cover="${s.id}"></label><button type="button" class="w2-chipbtn" data-cancel="${s.id}">Cancel</button>`
            : `<button type="button" class="w2-chipbtn w2-remind" data-remind="${s.id}" aria-pressed="${!!s.reminded}">${s.reminded ? '✓ Reminder set' : ic('clock') + 'Remind me'}</button>`}
          ${live ? '' : `<a class="w2-chipbtn" href="${esc(s.ics)}" download>${ic('calendar')}Add to calendar</a>`}
          ${s.reminders ? `<span class="text-xs text-slate-400 self-center">${s.reminders} waiting</span>` : ''}</div></div></div>`;
  }
  function bindSched(root, reload) {
    root.querySelectorAll('[data-remind]').forEach((b) => b.addEventListener('click', async () => {
      if (!POC.me) { POC.openAuth?.('login'); return; }
      const on = b.getAttribute('aria-pressed') !== 'true';
      try {
        const s = await api(on ? 'POST' : 'DELETE', `/api/schedules/${b.dataset.remind}/remind`);
        b.setAttribute('aria-pressed', String(s.reminded)); b.innerHTML = s.reminded ? '✓ Reminder set' : ic('clock') + 'Remind me';
        if (s.reminded) { toast('⏰ We\'ll ping you 15 minutes before and when it starts.'); if (window.Notification && Notification.permission === 'default') setTimeout(() => POC.openBell?.(), 900); }
      } catch (e) { toast(e.message); }
    }));
    root.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Cancel this live? Everyone waiting gets a notice.')) return;
      try { await api('DELETE', `/api/schedules/${b.dataset.cancel}`); reload(); } catch (e) { toast(e.message); }
    }));
    root.querySelectorAll('[data-cover]').forEach((inp) => inp.addEventListener('change', async () => {
      const f = inp.files[0]; if (!f) return;
      try { await api('PUT', `/api/schedules/${inp.dataset.cover}/cover`, f, { 'Content-Type': f.type }); reload(); } catch (e) { toast(e.message); }
    }));
  }
  async function livePage() {
    const body = document.getElementById('live-body'); if (!body || document.getElementById('w2-upcoming')) return;
    const box = document.createElement('section'); box.id = 'w2-upcoming';
    const listSec = body.querySelector('#live-list')?.closest('section') || body.lastElementChild;
    listSec.insertAdjacentElement('afterend', box);
    const form = document.createElement('div'); form.id = 'w2-schedule-box';
    (document.getElementById('golive-form') || body.firstElementChild).insertAdjacentElement('afterend', form);
    const highlight = parseInt(new URLSearchParams(location.search).get('s'), 10) || null;
    async function load() {
      let d; try { d = await api('GET', '/api/schedules'); } catch { return; }
      box.innerHTML = `<div class="flex items-end justify-between mb-3"><h2 class="text-xl font-bold">⏰ Upcoming</h2><span class="text-xs text-slate-400">${d.schedules.length ? d.schedules.length + ' scheduled' : ''}</span></div>
        <div class="grid gap-3 sm:grid-cols-2">${d.schedules.map(schedCard).join('') || `<div class="sm:col-span-2">${POC.pop ? POC.pop.empty('📅', 'Nothing scheduled yet', d.canSchedule ? 'Schedule your next live above so fans can set a reminder.' : 'When creators schedule a live, it shows up here.') : ''}</div>`}</div>`;
      bindSched(box, load);
      if (highlight) { const el = box.querySelector(`[data-sched="${highlight}"]`); if (el) { el.classList.add('hl'); el.scrollIntoView({ block: 'center' }); } }
      if (d.canSchedule && !form.dataset.ready) {
        form.dataset.ready = '1';
        const min = new Date(Date.now() + 15 * 60000), pad = (n) => String(n).padStart(2, '0');
        const local = (d2) => `${d2.getFullYear()}-${pad(d2.getMonth() + 1)}-${pad(d2.getDate())}T${pad(d2.getHours())}:${pad(d2.getMinutes())}`;
        const def = new Date(Date.now() + 24 * 3600000); def.setMinutes(0, 0, 0);
        form.innerHTML = `<details class="rounded-2xl bg-dark-800 border border-dark-700 p-5" ${highlight ? '' : ''}><summary class="font-semibold cursor-pointer">${ic('clock', 18)}Schedule a live <span class="text-xs text-slate-400 font-normal">· fans get a reminder</span></summary>
          <form class="space-y-3 mt-3" data-sf><input data-st maxlength="${d.titleMax}" placeholder="What's the live about?" aria-label="Title" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2" required>
          <div class="flex flex-wrap gap-2"><input data-sa type="datetime-local" aria-label="Start time" min="${local(min)}" value="${local(def)}" class="bg-dark-900 border border-dark-700 rounded-lg px-3 py-2" required>
          <select data-sc aria-label="Category (optional)" class="bg-dark-900 border border-dark-700 rounded-lg px-3 py-2"><option value="">No category</option>${d.categories.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
          <label class="block text-sm">Cover (optional) <input data-sv type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1 text-sm"></label>
          <button class="match-btn font-semibold px-5 py-2 rounded-lg">Schedule</button> <span class="text-xs text-slate-400">10 minutes to 30 days ahead · up to ${d.maxUpcoming} upcoming</span><p data-se class="text-sm text-rose-300"></p></form></details>`;
        form.querySelector('[data-sf]').addEventListener('submit', async (e) => {
          e.preventDefault(); const err = form.querySelector('[data-se]'); err.textContent = '';
          try {
            const s = await api('POST', '/api/schedules', { title: form.querySelector('[data-st]').value, startsAt: new Date(form.querySelector('[data-sa]').value).toISOString(), category: form.querySelector('[data-sc]').value || null });
            const f = form.querySelector('[data-sv]').files[0];
            if (f) await api('PUT', `/api/schedules/${s.id}/cover`, f, { 'Content-Type': f.type }).catch((x) => toast(x.message));
            form.querySelector('details').open = false; form.querySelector('[data-sf]').reset(); POC.fx?.cheer?.('⏰ Live scheduled!'); load();
          } catch (x) { err.textContent = x.message; }
        });
      }
    }
    load();
  }
  async function profileUpcoming() {
    const m = /^\/u\/([^/]+)/.exec(location.pathname); if (!m) return;
    const name = decodeURIComponent(m[1]);
    let d; try { d = await api('GET', '/api/schedules?host=' + encodeURIComponent(name)); } catch { return; }
    if (!d.schedules.length) return;
    for (let i = 0; i < 50 && !document.querySelector('#p-page:not(.hidden)'); i++) await new Promise((r) => setTimeout(r, 100));
    const anchor = document.getElementById('p-locked-note'); if (!anchor || document.getElementById('w2-p-upcoming')) return;
    const box = document.createElement('section'); box.id = 'w2-p-upcoming'; box.className = 'mt-6';
    anchor.insertAdjacentElement('beforebegin', box);
    const draw = (x) => { box.innerHTML = `<h2 class="text-xl font-bold mb-3">⏰ Upcoming lives</h2><div class="grid gap-3 sm:grid-cols-2">${x.schedules.map(schedCard).join('')}</div>`; bindSched(box, async () => draw(await api('GET', '/api/schedules?host=' + encodeURIComponent(name)))); };
    draw(d);
  }

  // ---------- 📊 Live chat polls (/live/:id) ----------
  function livePoll() {
    const m = /^\/live\/(\d+)/.exec(location.pathname); if (!m) return;
    const id = m[1];
    const chat = document.getElementById('ls-chat'); if (!chat) return;
    const card = document.createElement('div'); card.id = 'w2-live-poll'; card.className = 'hidden';
    chat.insertAdjacentElement('beforebegin', card);
    let isHost = false, last = '', hostBtn = null;
    function addHostButton() {
      const panel = document.getElementById('ls-host-panel'); if (!panel || hostBtn) return;
      hostBtn = document.createElement('button'); hostBtn.type = 'button'; hostBtn.id = 'ls-poll';
      hostBtn.className = document.getElementById('ls-ctl') ? 'ls-pill ls-host-only' : 'px-3 py-1.5 rounded-lg bg-dark-700 hover:bg-dark-600 text-sm font-semibold'; hostBtn.textContent = '📊 Poll';
      hostBtn.setAttribute('aria-label', 'Start a poll in chat');
      (document.getElementById('ls-end') || panel.firstElementChild).insertAdjacentElement('beforebegin', hostBtn);
      hostBtn.addEventListener('click', openCreate);
    }
    async function openCreate() {
      await waitSheet();
      const sh = POC.sheet({ title: '📊 Poll your viewers', label: 'Start a live poll' });
      sh.body.innerHTML = `<form class="space-y-2" data-f><input class="soc-input w-full" maxlength="120" placeholder="Ask a question" aria-label="Question" data-q>
        ${[1, 2, 3, 4].map((i) => `<input class="soc-input w-full" maxlength="40" placeholder="Option ${i}${i > 2 ? ' (optional)' : ''}" aria-label="Option ${i}" data-o>`).join('')}<p class="text-sm text-rose-300" data-err></p></form>`;
      sh.foot.classList.remove('hidden'); sh.foot.innerHTML = '<button type="button" class="soc-send w-full" data-go>Start poll</button>';
      sh.foot.querySelector('[data-go]').addEventListener('click', async () => {
        try { await api('POST', `/api/live/${id}/poll`, { question: sh.body.querySelector('[data-q]').value, options: [...sh.body.querySelectorAll('[data-o]')].map((x) => x.value.trim()).filter(Boolean) }); sh.close(); refresh(); }
        catch (e) { sh.body.querySelector('[data-err]').textContent = e.message; }
      });
    }
    function draw(p) {
      if (!p) { card.classList.add('hidden'); card.innerHTML = ''; return; }
      const key = JSON.stringify(p); if (key === last) return; last = key;
      const shown = p.total !== undefined;
      const top = shown ? Math.max(...p.options.map((o) => o.votes || 0)) : 0;
      card.classList.remove('hidden');
      card.innerHTML = `<div class="w2-poll compact" data-livepoll><p class="w2-poll-q">📊 ${esc(p.question)}</p><div class="w2-opts">${p.options.map((o, i) => (p.canVote
          ? `<button type="button" class="w2-opt" data-lv="${i}">${esc(o.text)}</button>`
          : shown ? `<div class="w2-bar${p.myVote === i ? ' me' : ''}${o.votes && o.votes === top ? ' top' : ''}"><i style="--w:${p.total ? Math.round((o.votes / p.total) * 100) : 0}%"></i><span>${esc(o.text)}${p.myVote === i ? ' ✓' : ''}</span><b>${p.total ? Math.round((o.votes / p.total) * 100) : 0}%</b></div>`
          : `<div class="w2-bar"><span>${esc(o.text)}</span></div>`)).join('')}</div>
        <p class="w2-poll-foot">${shown ? `${p.total} ${p.total === 1 ? 'vote' : 'votes'}` : 'Vote to see results'} · ${p.open ? 'Live poll' : 'Closed'}${isHost && p.open ? ' · <button type="button" class="underline" data-close>Close poll</button>' : ''}${isHost && !p.open ? ' · <button type="button" class="underline" data-hide>Hide</button>' : ''}</p></div>`;
      card.querySelectorAll('[data-lv]').forEach((b) => b.addEventListener('click', async () => {
        card.querySelectorAll('[data-lv]').forEach((x) => { x.disabled = true; });
        try { const r = await api('POST', `/api/live/${id}/poll/vote`, { choice: +b.dataset.lv }); draw(r.poll); }
        catch (e) { if (!(e.data && POC.handleGate?.(e.data))) toast(e.message); card.querySelectorAll('[data-lv]').forEach((x) => { x.disabled = false; }); }
      }));
      card.querySelector('[data-close]')?.addEventListener('click', async () => { try { draw((await api('POST', `/api/live/${id}/poll/close`)).poll); } catch (e) { toast(e.message); } });
      card.querySelector('[data-hide]')?.addEventListener('click', () => { card.classList.add('hidden'); card.dataset.hidden = p.id; });
    }
    async function refresh() {
      if (!POC.me) return;
      try {
        const d = await api('GET', `/api/live/${id}/poll`);
        isHost = d.isHost; if (isHost && d.live !== false) addHostButton();
        if (d.poll && card.dataset.hidden === String(d.poll.id)) return;
        draw(d.poll);
      } catch { /* stream gone */ }
    }
    refresh(); setInterval(() => { if (!document.hidden) refresh(); }, 3000);
    document.addEventListener('poc:me', refresh);
  }

  function ready() {
    searchButton(); composerButtons(); livePage(); profileUpcoming(); livePoll();
    // the composer row is drawn when the page loads its profile
    let n = 0; const t = setInterval(() => { composerButtons(); if (document.getElementById('c-mode-poll') || ++n > 40) clearInterval(t); }, 250);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
