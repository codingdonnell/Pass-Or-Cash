// Pass or Cash: public Viewing Room (/feed, alias /viewing-room) of the newest public posts, 12 at a time.
(() => {
  const $ = (id) => document.getElementById(id);
  const gate = $('age-gate'), ageCheck = $('age-check'), ageYes = $('age-yes');
  if (gate && localStorage.getItem('poc_age_ok') !== '1') gate.classList.remove('hidden');
  ageCheck?.addEventListener('change', () => { ageYes.disabled = !ageCheck.checked; });
  ageYes?.addEventListener('click', () => { localStorage.setItem('poc_age_ok', '1'); gate.classList.add('hidden'); });

  // Everyone = newest public posts; Following = creators you follow + what they reposted (↻), newest first.
  const posts = [];
  let next = null, loading = false, filter = new URLSearchParams(location.search).get('filter') === 'following' ? 'following' : 'all', last = {}, gen = 0;
  const key = (p) => (p.repost ? 'r' + p.repost.by.username + ':' + p.id : 'p' + p.id);
  function render() {
    $('f-grid').innerHTML = posts.map((p) => POC.postCard(p, { showAuthor: true })).join('');
    POC.bindPosts($('f-grid'), posts, render);
    const none = posts.length === 0 && !loading;
    $('f-empty').classList.toggle('hidden', !none || filter === 'following');
    let fe = $('f-follow-empty');
    if (!fe) { fe = document.createElement('div'); fe.id = 'f-follow-empty'; $('f-empty').insertAdjacentElement('afterend', fe); }
    fe.classList.toggle('hidden', !none || filter !== 'following');
    if (none && filter === 'following') {
      fe.innerHTML = last.needLogin ? POC.pop.empty('👥', 'Your people, all in one place', 'Log in to see posts from creators you follow.', '<button type="button" class="match-btn font-bold px-5 py-2 rounded-xl" data-login>Log in</button>')
        : last.noFollows ? POC.pop.empty('🧭', 'Follow creators you love', 'Tap Follow on any post or profile. Their posts and reposts land here.', '<button type="button" class="match-btn font-bold px-5 py-2 rounded-xl" data-everyone>Browse everyone</button>')
          : POC.pop.empty('🌙', 'All quiet here', 'The people you follow haven\'t posted yet.');
      fe.querySelector('[data-login]')?.addEventListener('click', () => POC.openAuth?.('login'));
      fe.querySelector('[data-everyone]')?.addEventListener('click', () => setFilter('all'));
    }
    $('f-more').classList.toggle('hidden', !next);
  }
  async function loadMore() {
    if (loading) return;
    loading = true; $('f-more').disabled = true;
    const my = gen;
    try {
      const q = new URLSearchParams(); if (filter === 'following') q.set('filter', 'following'); if (next) q.set('before', next);
      const r = await fetch('/api/feed' + (q.toString() ? '?' + q : ''), { cache: 'no-store' });
      const d = await r.json();
      if (my !== gen) return;
      if (r.ok) { last = d; posts.push(...d.posts.filter((p) => !posts.some((x) => key(x) === key(p)))); next = d.next; }
    } finally { if (my === gen) { loading = false; $('f-more').disabled = false; render(); } }
  }
  function setFilter(f) {
    filter = f; gen++; loading = false; posts.length = 0; next = null; last = {};
    $('f-tab-all').setAttribute('aria-selected', String(f === 'all')); $('f-tab-following').setAttribute('aria-selected', String(f === 'following'));
    history.replaceState(null, '', location.pathname + (f === 'following' ? '?filter=following' : ''));
    render(); loadMore();
  }
  $('f-tab-all').addEventListener('click', () => filter !== 'all' && setFilter('all'));
  $('f-tab-following').addEventListener('click', () => filter !== 'following' && setFilter('following'));
  if (filter === 'following') { $('f-tab-all').setAttribute('aria-selected', 'false'); $('f-tab-following').setAttribute('aria-selected', 'true'); }
  POC.reloadFeed = () => { posts.length = 0; next = null; loadMore(); }; // after unlocking a paid post
  $('f-more').addEventListener('click', loadMore);
  $('f-post').addEventListener('click', (e) => {
    e.preventDefault();
    if (!window.POC?.me) { POC.openAuth?.('signup'); return; }
    location.href = '/u/' + encodeURIComponent(POC.me.username);
  });
  loadMore();
})();
