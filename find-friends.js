// Pass or Cash: /find-friends — search players by username, "People you may know", and invite friends.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (method, path, body, signal) => {
    const res = await fetch(path, { method, cache: 'no-store', signal, headers: { 'Content-Type': 'application/json' }, body: body == null ? undefined : JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
    return data;
  };
  const MIN = 2, DEBOUNCE_MS = 250;
  const key = (u) => String(u || '').toLowerCase();
  const states = new Map(); // username (lower) -> none | request_sent | request_received | friends
  let results = [], suggestions = [], lastQ = '', seq = 0, ctrl = null, timer = null, toastTimer = null;

  function toast(text) {
    const el = $('ff-msg');
    el.textContent = text; el.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }
  const avatar = (u) => (u.avatarUrl
    ? `<img src="${esc(u.avatarUrl)}" alt="" loading="lazy" class="w-11 h-11 rounded-full object-cover border border-dark-700 shrink-0">`
    : `<span class="w-11 h-11 rounded-full bg-dark-700 grid place-items-center text-xl shrink-0" aria-hidden="true">${esc(u.avatar || '🙂')}</span>`);

  const btn = 'shrink-0 text-sm font-semibold px-3 min-h-[2.5rem] rounded-lg whitespace-nowrap';
  function action(u) {
    const n = esc(u.username), st = states.get(key(u.username)) || u.state || 'none';
    if (st === 'friends') return `<span class="${btn} grid place-items-center bg-emerald-800/50 text-emerald-200">Friends ✓</span>`;
    if (st === 'request_received') return `<button type="button" data-act="accept" data-u="${n}" class="${btn} bg-emerald-600 hover:bg-emerald-500 text-white">Accept</button>`;
    if (st === 'request_sent') {
      return `<span class="shrink-0 flex flex-col items-end"><span class="text-sm text-slate-300 whitespace-nowrap">Request sent</span>
        <button type="button" data-act="cancel" data-u="${n}" class="text-xs text-slate-400 underline hover:text-white" aria-label="Cancel friend request to $${n}">Cancel</button></span>`;
    }
    return `<button type="button" data-act="add" data-u="${n}" class="${btn} bg-indigo-600 hover:bg-indigo-500 text-white">Add friend</button>`;
  }
  function subline(u) {
    const bits = [];
    if (u.reason === 'referred_you') bits.push('Invited you');
    if (u.reason === 'you_referred') bits.push('Joined with your invite');
    if (u.mutual) bits.push(`${u.mutual} mutual friend${u.mutual === 1 ? '' : 's'}`);
    return bits.length ? `<p class="text-xs text-indigo-300 truncate">${esc(bits.join(' · '))}</p>` : '';
  }
  const row = (u) => `<li class="flex items-center gap-3 py-3">
      <a href="/u/${encodeURIComponent(u.username)}" class="flex items-center gap-3 min-w-0 flex-1 group">${avatar(u)}
        <span class="min-w-0"><span class="block font-semibold truncate group-hover:underline">$${esc(u.username)}</span>
        ${u.headline ? `<span class="block text-sm text-slate-400 truncate">${esc(u.headline)}</span>` : ''}${subline(u)}</span></a>
      ${action(u)}</li>`;

  function renderResults() {
    const q = $('ff-q').value.trim().replace(/^\$+/, '');
    $('ff-results').innerHTML = q.length >= MIN ? results.map(row).join('') : '';
  }
  function renderSuggestions() {
    $('ff-sugg').innerHTML = suggestions.length ? suggestions.map(row).join('')
      : '<li class="text-slate-500 text-sm py-3">No suggestions yet. Once you have a few friends, people they know show up here. Search above or invite friends below.</li>';
  }
  const remember = (list) => list.forEach((u) => states.set(key(u.username), u.state || 'none'));

  async function runSearch(q) {
    const my = ++seq;
    ctrl?.abort(); ctrl = new AbortController();
    $('ff-hint').textContent = 'Searching…';
    try {
      const d = await api('GET', '/api/users/search?q=' + encodeURIComponent(q), null, ctrl.signal);
      if (my !== seq) return;
      results = d.results || []; remember(results); lastQ = q;
      $('ff-hint').textContent = results.length ? `${results.length} player${results.length === 1 ? '' : 's'} found` : `No players match "${q}".`;
      renderResults();
    } catch (e) {
      if (e.name === 'AbortError' || my !== seq) return;
      $('ff-hint').textContent = e.status === 429 ? 'Too many searches. Wait a moment and try again.' : e.message;
    }
  }
  function onInput() {
    clearTimeout(timer);
    const q = $('ff-q').value.trim().replace(/^\$+/, '');
    if (q.length < MIN) { seq++; ctrl?.abort(); results = []; lastQ = ''; renderResults(); $('ff-hint').textContent = 'Type at least 2 letters of a username.'; return; }
    if (q.toLowerCase() === lastQ.toLowerCase()) return;
    timer = setTimeout(() => runSearch(q), DEBOUNCE_MS);
  }

  async function act(kind, u, el) {
    el.disabled = true;
    const path = (a) => '/api/friends/requests/' + encodeURIComponent(u) + (a ? '/' + a : '');
    try {
      if (kind === 'add') {
        const d = await api('POST', '/api/friends/requests', { username: u });
        const friends = d.status === 'friends' || d.status === 'already-friends';
        states.set(key(u), friends ? 'friends' : 'request_sent');
        toast(friends ? `You and $${u} are now friends.` : `Friend request sent to $${u}.`);
      } else if (kind === 'accept') {
        await api('POST', path('accept')); states.set(key(u), 'friends'); toast(`You and $${u} are now friends.`);
      } else if (kind === 'cancel') {
        await api('DELETE', path()); states.set(key(u), 'none'); toast(`Request to $${u} cancelled.`);
      }
      POC.refresh?.();
    } catch (e) { toast(e.message); el.disabled = false; return; }
    renderResults(); renderSuggestions();
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('#ff-app [data-act]');
    if (b) act(b.dataset.act, b.dataset.u, b);
  });

  async function share() {
    const url = $('ff-link').value;
    const data = { title: 'Pass or Cash', text: 'Join me on Pass or Cash', url };
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
      try { await navigator.share(data); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); } catch { $('ff-link').select(); document.execCommand?.('copy'); }
    $('ff-share-msg').textContent = 'Link copied. Paste it in a text or anywhere you like.';
  }

  async function loadSuggestions() {
    try { suggestions = (await api('GET', '/api/friends/suggestions')).suggestions || []; remember(suggestions); renderSuggestions(); }
    catch (e) { $('ff-sugg').innerHTML = `<li class="text-rose-300 text-sm py-3">${esc(e.message)}</li>`; }
  }

  let started = false;
  function start(me) {
    if (started) return; started = true;
    $('ff-login').classList.add('hidden');
    $('ff-app').classList.remove('hidden');
    const r = me.referral || {};
    $('ff-link').value = r.link || `https://passorcash.com/?ref=${encodeURIComponent(me.username)}`;
    if (r.bonus) $('ff-invite-text').textContent = `Not here yet? Send them your link. When they join, you each get ${r.bonus} tokens.`;
    $('ff-share').addEventListener('click', share);
    $('ff-q').addEventListener('input', onInput);
    const pre = new URLSearchParams(location.search).get('q');
    if (pre) { $('ff-q').value = pre; onInput(); }
    loadSuggestions();
  }
  // Logging in from the header modal (no page reload) opens the page right away.
  const origRefresh = POC.refresh;
  if (origRefresh) POC.refresh = async (...a) => { const r = await origRefresh(...a); if (POC.me?.username) start(POC.me); return r; };

  (async () => {
    let me = null;
    try { me = await api('GET', '/api/me'); } catch { me = null; }
    if (me && me.username) { start(me); return; }
    if (started) return;
    $('ff-login').classList.remove('hidden');
    $('ff-login-btn').addEventListener('click', () => POC.openAuth?.('login'));
    $('ff-signup-btn').addEventListener('click', () => POC.openAuth?.('signup'));
  })();
})();
