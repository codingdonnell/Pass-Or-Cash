// Pass or Cash: /explore (search + trending) and /explore/tags/:tag (hashtag page).
//   Search as you type: players (prefix first), #hashtags, posts and reels by caption.
//   Explore home: trending #hashtags (last 24 h), trending reels and posts (likes, comments, reposts and views, newer
//   first), suggested creators with Follow.
(() => {
  const $ = (id) => document.getElementById(id);
  const gate = $('age-gate'), ageCheck = $('age-check'), ageYes = $('age-yes');
  if (gate && localStorage.getItem('poc_age_ok') !== '1') gate.classList.remove('hidden');
  ageCheck?.addEventListener('change', () => { ageYes.disabled = !ageCheck.checked; });
  ageYes?.addEventListener('click', () => { localStorage.setItem('poc_age_ok', '1'); gate.classList.add('hidden'); });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = async (p) => { const r = await fetch(p, { cache: 'no-store' }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Something went wrong.'); return d; };
  const fmt = (n) => { n = Number(n) || 0; return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(n); };
  const av = (u) => `<span class="av">${u.avatarUrl ? `<img src="${esc(u.avatarUrl)}" alt="">` : esc(u.avatar || '🙂')}</span>`;
  const empty = (i, t, s) => (POC.pop ? POC.pop.empty(i, t, s) : `<p class="text-slate-400">${esc(t)}</p>`);

  const href = (p) => (p.kind === 'reel' ? `/reels?r=${p.id}` : `/u/${encodeURIComponent(p.author.username)}?p=${p.id}`);
  function tile(p) {
    const reel = p.kind === 'reel';
    let inner;
    if (p.locked && p.payLocked) inner = p.preview || p.cover ? `<img src="${esc(p.preview || p.cover)}" alt="" style="filter:blur(14px)">` : '<span class="t">🔒</span>';
    else if (p.kind === 'photo') inner = `<img src="${esc(p.media)}" alt="${esc(p.caption || 'Photo')}" loading="lazy">`;
    else if (p.kind === 'video' || reel) inner = `<video src="${esc(p.media)}#t=0.1" muted playsinline preload="metadata"></video>`;
    else if (p.kind === 'music') inner = p.cover ? `<img src="${esc(p.cover)}" alt="" loading="lazy">` : `<span class="t">🎵 ${esc(p.title || 'Song')}</span>`;
    else if (p.kind === 'link') inner = p.link?.image ? `<img src="${esc(p.link.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="t">🔗 ${esc(p.link?.title || p.link?.host || 'Link')}</span>`;
    else if (p.kind === 'poll') inner = `<span class="t">📊 ${esc(p.caption)}</span>`;
    else inner = `<span class="t">${esc(p.caption || '')}</span>`;
    const k = reel ? '🎬' : p.kind === 'video' ? '▶' : p.kind === 'music' ? '🎵' : p.kind === 'poll' ? '📊' : p.kind === 'link' ? '🔗' : '';
    const stat = reel ? `▶ ${fmt(p.views)}` : `❤️ ${fmt(p.likes)} · 💬 ${fmt(p.commentCount)}`;
    return `<a class="w2-tile${reel ? ' reel' : ''}" href="${href(p)}" aria-label="${esc((reel ? 'Reel' : 'Post') + ' by $' + p.author.username)}">${inner}${k ? `<span class="k">${k}</span>` : ''}<span class="s">${stat}</span></a>`;
  }
  function person(u) {
    const f = u.follow !== undefined && (!POC.me || POC.me.username.toLowerCase() !== u.username.toLowerCase())
      ? `<button type="button" class="soc-follow ml-auto" data-follow="${esc(u.username)}" data-state="${u.follow || 'none'}">${u.follow === 'following' ? 'Following' : u.follow === 'requested' ? 'Requested' : 'Follow'}</button>` : '';
    return `<div class="w2-person">${av(u)}<a href="/u/${encodeURIComponent(u.username)}" class="min-w-0 flex-1 hover:underline"><b class="block truncate">$${esc(u.username)}${u.private ? ' 🔐' : ''}</b>
      <span class="block text-xs text-slate-400 truncate">${u.followers != null ? `${fmt(u.followers)} ${u.followers === 1 ? 'follower' : 'followers'}${u.followedByYourFollows ? ' · followed by people you follow' : ''}` : esc(u.headline || '')}</span></a>${f}</div>`;
  }
  function bindFollow(root) {
    if (POC.bindFollow) { POC.bindFollow(root); return; }
    root.querySelectorAll('[data-follow]').forEach((b) => b.addEventListener('click', async (e) => {
      e.preventDefault();
      if (!POC.me) { POC.openAuth?.('login'); return; }
      if (POC.follow) { const st = await POC.follow(b.dataset.follow, b.dataset.state, b).catch(() => null); if (st) { b.dataset.state = st; b.textContent = st === 'following' ? 'Following' : st === 'requested' ? 'Requested' : 'Follow'; } }
    }));
  }
  const tagChip = (t) => `<a class="w2-tagchip" href="/explore/tags/${encodeURIComponent(t.tag)}">#${esc(t.tag)} <small>${t.people != null ? `${t.people} ${t.people === 1 ? 'person' : 'people'}` : `${t.posts} ${t.posts === 1 ? 'post' : 'posts'}`}</small></a>`;

  // ---------- Explore home ----------
  async function home() {
    const box = $('x-home');
    let d; try { d = await get('/api/explore'); } catch (e) { box.innerHTML = `<p class="text-rose-300">${esc(e.message)}</p>`; return; }
    box.innerHTML = `
      <h2 class="w2-h">🔥 Trending hashtags <span class="text-xs text-slate-400 font-semibold">last 24 hours</span></h2>
      <div class="flex flex-wrap gap-2">${d.trendingTags.map(tagChip).join('') || '<p class="text-sm text-slate-400">No hashtags yet today. Add a #tag to your next caption!</p>'}</div>
      ${d.trendingReels.length ? `<h2 class="w2-h">🎬 Trending reels <a href="/reels" class="text-sm text-cyan-200 font-bold">All reels ›</a></h2><div class="w2-grid3">${d.trendingReels.map(tile).join('')}</div>` : ''}
      <h2 class="w2-h">✨ Suggested creators</h2>
      <div class="grid gap-2 sm:grid-cols-2" data-sugg>${d.suggested.map(person).join('') || '<p class="text-sm text-slate-400">You follow everyone active right now. 🎉</p>'}</div>
      <h2 class="w2-h">📈 Trending posts</h2>
      <div class="w2-grid3">${d.trendingPosts.map(tile).join('')}</div>
      ${!d.trendingPosts.length && !d.trendingReels.length ? empty('🌱', 'Nothing trending yet', 'Post something and be the first.') : ''}`;
    bindFollow(box);
  }

  // ---------- Search ----------
  let seq = 0, t = 0;
  const results = [];
  async function search(q) {
    const my = ++seq;
    const box = $('x-results');
    if (!q) { box.classList.add('hidden'); $('x-home').classList.remove('hidden'); if (!tagMode) $('x-tag').classList.add('hidden'); history.replaceState(null, '', tagMode ? location.pathname : '/explore'); return; }
    let d; try { d = await get('/api/explore/search?q=' + encodeURIComponent(q)); } catch (e) { box.innerHTML = `<p class="text-rose-300">${esc(e.message)}</p>`; return; }
    if (my !== seq) return;
    history.replaceState(null, '', '/explore?q=' + encodeURIComponent(q));
    $('x-home').classList.add('hidden'); $('x-tag').classList.add('hidden'); box.classList.remove('hidden');
    results.length = 0; results.push(...d.posts);
    const none = !d.users.length && !d.tags.length && !d.posts.length;
    box.innerHTML = none ? empty('🔍', `No results for "${q}"`, 'Try a username, a word from a caption, or a #hashtag.') : `
      ${d.users.length ? `<h2 class="w2-h">Players</h2><div class="grid gap-2 sm:grid-cols-2">${d.users.map(person).join('')}</div>` : ''}
      ${d.tags.length ? `<h2 class="w2-h">Hashtags</h2><div class="flex flex-wrap gap-2">${d.tags.map(tagChip).join('')}</div>` : ''}
      ${d.posts.length ? `<h2 class="w2-h">Posts &amp; reels</h2><div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" data-posts></div>` : ''}`;
    const grid = box.querySelector('[data-posts]');
    const render = () => { if (!grid) return; grid.innerHTML = results.map((p) => POC.postCard(p, { showAuthor: true })).join(''); POC.bindPosts(grid, results, render); };
    render(); bindFollow(box);
  }
  $('x-q').addEventListener('input', (e) => { clearTimeout(t); const q = e.target.value.trim(); t = setTimeout(() => search(q), 220); });
  $('x-form').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(t); search($('x-q').value.trim()); });

  // ---------- Hashtag page ----------
  const m = /^\/explore\/tags\/([^/?#]+)/.exec(location.pathname);
  const tagMode = !!m;
  async function tagPage(tag) {
    const box = $('x-tag'); box.classList.remove('hidden'); $('x-home').classList.add('hidden');
    $('x-head').innerHTML = `<a href="/explore" class="text-sm text-cyan-200 font-bold">‹ Explore</a><h1 class="text-4xl font-black tracking-tight mt-1 hero-title" style="font-size:clamp(34px,7vw,56px)"><span>#${esc(tag)}</span></h1><p class="text-slate-400 text-sm" data-tagsub></p>`;
    document.title = `#${tag} · Pass or Cash`;
    const list = []; let next = null;
    box.innerHTML = '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" data-posts></div><div class="text-center mt-6"><button type="button" class="hidden px-6 py-2 rounded-xl bg-dark-700 hover:bg-dark-600 font-semibold" data-more>Load more</button></div>';
    const grid = box.querySelector('[data-posts]'), more = box.querySelector('[data-more]');
    const render = () => { grid.innerHTML = list.map((p) => POC.postCard(p, { showAuthor: true })).join(''); POC.bindPosts(grid, list, render); more.classList.toggle('hidden', !next); };
    async function load() {
      try {
        const d = await get(`/api/hashtags/${encodeURIComponent(tag)}${next ? '?before=' + next : ''}`);
        list.push(...d.posts); next = d.next;
        $('x-head').querySelector('[data-tagsub]').textContent = `${d.total} ${d.total === 1 ? 'post' : 'posts'}${d.last24h ? ` · ${d.last24h} ${d.last24h === 1 ? 'person' : 'people'} in the last 24 hours 🔥` : ''}`;
        if (!list.length) box.innerHTML = empty('#️⃣', `No posts with #${tag} yet`, 'Use it in your next caption to start it.');
        else render();
      } catch (e) { box.innerHTML = `<p class="text-rose-300">${esc(e.message)}</p>`; }
    }
    more.addEventListener('click', load);
    load();
  }
  if (tagMode) tagPage(decodeURIComponent(m[1]).toLowerCase());
  else {
    home();
    const q = new URLSearchParams(location.search).get('q');
    if (q) { $('x-q').value = q; search(q); }
  }
  document.addEventListener('poc:me', () => { if (!tagMode && !$('x-q').value.trim()) home(); });
})();
