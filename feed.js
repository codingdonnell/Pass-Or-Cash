// Pass or Cash: public Viewing Room (/feed, alias /viewing-room) of the newest public posts, 12 at a time.
(() => {
  const $ = (id) => document.getElementById(id);
  const gate = $('age-gate'), ageCheck = $('age-check'), ageYes = $('age-yes');
  if (gate && localStorage.getItem('poc_age_ok') !== '1') gate.classList.remove('hidden');
  ageCheck?.addEventListener('change', () => { ageYes.disabled = !ageCheck.checked; });
  ageYes?.addEventListener('click', () => { localStorage.setItem('poc_age_ok', '1'); gate.classList.add('hidden'); });

  const posts = [];
  let next = null, loading = false;
  function render() {
    $('f-grid').innerHTML = posts.map((p) => POC.postCard(p, { showAuthor: true })).join('');
    POC.bindPosts($('f-grid'), posts, render);
    $('f-empty').classList.toggle('hidden', posts.length > 0);
    $('f-more').classList.toggle('hidden', !next);
  }
  async function loadMore() {
    if (loading) return;
    loading = true; $('f-more').disabled = true;
    try {
      const r = await fetch('/api/feed' + (next ? '?before=' + next : ''));
      const d = await r.json();
      if (r.ok) { posts.push(...d.posts.filter((p) => !posts.some((x) => x.id === p.id))); next = d.next; }
    } finally { loading = false; $('f-more').disabled = false; render(); }
  }
  POC.reloadFeed = () => { posts.length = 0; next = null; loadMore(); }; // after unlocking a paid post
  $('f-more').addEventListener('click', loadMore);
  $('f-post').addEventListener('click', (e) => {
    e.preventDefault();
    if (!window.POC?.me) { POC.openAuth?.('signup'); return; }
    location.href = '/u/' + encodeURIComponent(POC.me.username);
  });
  loadMore();
})();
