// Pass or Cash: /reels, a full-screen vertical feed of reels (one per screen, scroll-snap).
// Autoplays muted (tap 🔇 to unmute; the choice holds for this visit), loops, tap the video to pause, and the next reel
// is loaded ahead. "For you" = recent public reels ranked by likes and recency; "Following" = your friends' reels.
// A view is counted after 2 seconds of watching (the server counts one per viewer per reel per day).
// Look: glass buttons with a neon glow, spinning gradient ring on the creator's avatar, progress bar, double-tap ❤️ burst,
// token-coin burst on tips, counters that count up; all effects skip under prefers-reduced-motion (POC.fx in pop.js).
(() => {
  const $ = (id) => document.getElementById(id);
  const gate = $('age-gate'), ageCheck = $('age-check'), ageYes = $('age-yes');
  if (gate && localStorage.getItem('poc_age_ok') !== '1') gate.classList.remove('hidden');
  ageCheck?.addEventListener('change', () => { ageYes.disabled = !ageCheck.checked; });
  ageYes?.addEventListener('click', () => { localStorage.setItem('poc_age_ok', '1'); gate.classList.add('hidden'); });

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => { n = Number(n) || 0; return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(n); };
  const feed = $('r-feed');
  const startId = parseInt(new URLSearchParams(location.search).get('r'), 10) || null;
  let tab = 'foryou', reels = [], next = null, loading = false, done = false, active = -1, gen = 0;
  let muted = sessionStorage.getItem('poc_reels_sound') !== '1';
  const viewed = new Set();
  let viewTimer = null;

  function toast(text) {
    const t = $('r-toast'); t.textContent = text; t.classList.remove('hidden');
    clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 2200);
  }
  const avatar = (a) => (a.avatarUrl ? `<img src="${esc(a.avatarUrl)}" alt="" class="w-full h-full object-cover">` : `<span class="text-2xl">${esc(a.avatar)}</span>`);
  function badge(p) {
    if (p.paid) return `<span class="reel-chip">💰 ${p.mine ? `${p.price} tokens · ${p.sales || 0} sold` : p.purchased ? 'Unlocked' : p.price + ' tokens'}</span>`;
    if (p.visibility === 'locked') return '<span class="reel-chip">🔒 Friends</span>';
    if (p.visibility === 'subs') return '<span class="reel-chip">⭐ Subscribers</span>';
    if (p.visibility === 'private') return '<span class="reel-chip">👥 Private</span>';
    return '';
  }
  function slideHtml(p, i) {
    const a = p.author;
    const reactable = !p.locked && p.visibility === 'public' && !p.paid;
    const media = p.locked && p.subsLocked
      ? `<div class="reel-lockbg absolute inset-0 m-auto bg-gradient-to-br from-fuchsia-700/70 via-indigo-800/60 to-amber-600/40"></div>
        <div class="relative z-[6] text-center p-6 m-4 rounded-3xl reel-glass space-y-2 max-w-xs" style="box-shadow:0 0 40px rgba(255,111,181,.35)">
          <div class="text-4xl">⭐</div><p class="font-bold">Subscribers only</p><p class="text-sm">Subscribe to $${esc(a.username)} to watch this reel.</p>
          <button type="button" data-subscribe="${esc(a.username)}" class="match-btn font-semibold px-5 py-2 rounded-lg">${p.subPrice ? `Subscribe for ${p.subPrice} tokens/mo` : 'Subscribe'}</button>
          <p class="text-[11px] text-slate-400">Cancel anytime.</p></div>`
      : p.locked && p.payLocked
      ? `${p.preview ? `<img src="${esc(p.preview)}" alt="" aria-hidden="true" class="reel-lockbg absolute inset-0 m-auto object-cover blur-2xl">` : '<div class="reel-lockbg absolute inset-0 m-auto bg-gradient-to-br from-fuchsia-700/70 via-indigo-800/60 to-cyan-700/40"></div>'}
        <div class="relative z-[6] text-center p-6 m-4 rounded-3xl reel-glass space-y-2 max-w-xs" style="box-shadow:0 0 40px rgba(255,111,181,.35)">
          <div class="text-4xl">🔒</div><p class="text-sm">Unlock this reel for <b>${p.price} tokens</b></p>
          ${p.salesPaused ? '<p class="text-xs text-amber-300">Sales are paused right now.</p>' : `<button type="button" data-buy class="match-btn font-semibold px-5 py-2 rounded-lg">Unlock · ${p.price} tokens</button>`}
          <p class="buy-err text-xs text-rose-300"></p><p class="text-[11px] text-slate-400">Yours for good once unlocked.</p></div>`
      : `<video data-src="${esc(p.media)}" playsinline loop muted preload="none" aria-label="Reel by $${esc(a.username)}"></video><div class="reel-center" aria-hidden="true">▶</div><div class="reel-prog" aria-hidden="true"><i></i></div>`;
    return `<section class="reel" data-i="${i}" data-id="${p.id}" aria-label="Reel ${i + 1} by $${esc(a.username)}">
      ${media}<div class="reel-shade"></div>
      <div class="reel-side">
        <a href="/u/${encodeURIComponent(a.username)}" class="reel-av" title="$${esc(a.username)}" aria-label="Open $${esc(a.username)}'s page"><span>${avatar(a)}</span></a>
        ${!p.mine && a.follow !== undefined && a.follow !== 'following' ? `<button type="button" class="soc-follow -mt-3 relative z-[2]" data-follow="${esc(a.username)}" data-state="${a.follow || 'none'}">${a.follow === 'requested' ? 'Requested' : 'Follow'}</button>` : ''}
        ${reactable || (p.mine && p.visibility === 'public' && !p.paid) ? `
        <button type="button" class="reel-btn" data-react="like" aria-pressed="${p.myReaction === 'like'}" ${p.canReact ? '' : 'disabled'} aria-label="Like"><span class="ic">👍</span><span data-n="likes" data-v="${p.likes || 0}">${p.likesHidden ? 'Like' : fmt(p.likes)}</span></button>
        <button type="button" class="reel-btn dis" data-react="dislike" aria-pressed="${p.myReaction === 'dislike'}" ${p.canReact ? '' : 'disabled'} aria-label="Dislike"><span class="ic">👎</span><span data-n="dislikes" data-v="${p.dislikes || 0}">${p.likesHidden ? 'Nope' : fmt(p.dislikes)}</span></button>` : ''}
        ${p.locked ? '' : `<button type="button" class="reel-btn" data-cmt aria-label="Comments"><span class="ic">💬</span><span data-n="comments" data-v="${p.commentCount || 0}">${p.commentsOff ? 'Off' : fmt(p.commentCount)}</span></button>`}
        ${p.canRepost || p.reposted ? `<button type="button" class="reel-btn" data-repost aria-pressed="${!!p.reposted}" aria-label="Repost"><span class="ic">↻</span><span data-n="reposts">${fmt(p.repostCount)}</span></button>` : ''}
        ${p.locked && !p.payLocked ? '' : `<button type="button" class="reel-btn" data-save aria-pressed="${!!p.saved}" aria-label="${p.saved ? 'Saved' : 'Save'}"><span class="ic">🔖</span><span class="lbl">${p.saved ? 'Saved' : 'Save'}</span></button>`}
        <button type="button" class="reel-btn" data-share aria-label="Share"><span class="ic">↗</span><span>Share</span></button>
        ${p.canRemix ? '<button type="button" class="reel-btn" data-remix aria-label="Duet or stitch this reel"><span class="ic">🎭</span><span>Remix</span></button>' : ''}
        ${p.mine ? '' : `<button type="button" class="reel-btn" data-tip aria-label="Send tokens to $${esc(a.username)}"><span class="ic">🪙</span><span>Tip</span></button>`}
        ${p.mine || p.locked ? '' : '<button type="button" class="reel-btn" data-rep aria-label="Report"><span class="ic">⚑</span><span>Report</span></button>'}
        ${p.locked ? '' : `<button type="button" class="reel-btn" data-mute aria-label="${muted ? 'Unmute' : 'Mute'}"><span class="ic">${muted ? '🔇' : '🔊'}</span><span>${muted ? 'Sound' : 'Mute'}</span></button>`}
      </div>
      <div class="reel-info space-y-1">
        <div class="flex items-center gap-2 flex-wrap"><a href="/u/${encodeURIComponent(a.username)}" class="reel-name hover:underline">$${esc(a.username)}</a>${badge(p)}${p.origin === 'live' ? '<span class="reel-chip">🔴 From live</span>' : ''}${p.remix ? `<a class="reel-chip w2-remix-chip" ${p.remix.available ? `href="/reels?r=${p.remix.of}"` : ''}>🎭 ${p.remix.kind === 'stitch' ? 'Stitched' : 'Duet'} with $${esc(p.remix.username || 'a creator')}</a>` : ''}</div>
        ${p.caption ? `<p class="text-sm break-words">${POC.captionHtml ? POC.captionHtml(p.caption) : esc(p.caption)}</p>` : ''}
        ${p.views != null ? `<p class="text-xs text-slate-200">👁 <span data-n="views" data-v="${p.views || 0}">${fmt(p.views)}</span> <span data-l="views">${p.views === 1 ? 'view' : 'views'}</span></p>` : ''}
      </div>
    </section>`;
  }

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting && e.intersectionRatio >= 0.6) activate(+e.target.dataset.i);
  }, { root: feed, threshold: [0.6] });

  function slides() { return [...feed.querySelectorAll('.reel')]; }
  function append(from) {
    const html = reels.slice(from).map((p, k) => slideHtml(p, from + k)).join('');
    feed.insertAdjacentHTML('beforeend', html);
    slides().slice(from).forEach((s) => { io.observe(s); bind(s); });
    $('r-empty').classList.toggle('hidden', reels.length > 0);
    if (active < 0 && reels.length) activate(0);
  }
  function videoOf(i) { return feed.querySelector(`.reel[data-i="${i}"] video`); }
  function activate(i) {
    if (i === active && videoOf(i) && !videoOf(i).paused) return;
    active = i;
    slides().forEach((s) => {
      const j = +s.dataset.i, v = s.querySelector('video');
      if (!v) return;
      if (Math.abs(j - i) <= 1) { // this one and its neighbours are loaded; the next one preloads
        if (!v.getAttribute('src')) { v.src = v.dataset.src; v.preload = 'auto'; }
      } else if (Math.abs(j - i) > 3 && v.getAttribute('src')) { v.pause(); v.removeAttribute('src'); v.load(); } // free memory far away
      if (j !== i) { v.pause(); s.classList.remove('paused'); }
    });
    slides().forEach((s) => s.classList.toggle('on', +s.dataset.i === i));
    progress();
    play(i);
    clearTimeout(viewTimer);
    const p = reels[i];
    if (p && !p.locked && !p.mine && !viewed.has(p.id)) viewTimer = setTimeout(() => countView(i), 2000);
    if (i >= reels.length - 3) loadMore();
  }
  // Progress bar of the playing reel (one rAF loop, only while a reel is on screen).
  let raf = 0;
  function progress() {
    cancelAnimationFrame(raf);
    const tick = () => {
      const v = videoOf(active), bar = v && v.parentElement.querySelector('.reel-prog i');
      if (bar && v.duration && Number.isFinite(v.duration)) bar.style.transform = `scaleX(${Math.min(1, v.currentTime / v.duration)})`;
      if (!document.hidden) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function play(i) {
    const v = videoOf(i);
    if (!v) return;
    v.muted = muted;
    v.closest('.reel').classList.remove('paused');
    progress();
    v.play().catch(() => { // sound needs a tap first: fall back to muted
      if (!v.muted) { muted = true; v.muted = true; syncMute(); v.play().catch(() => {}); }
    });
  }
  async function countView(i) {
    const p = reels[i], v = videoOf(i);
    if (!p || active !== i) return;
    if (v && v.paused) { viewTimer = setTimeout(() => countView(i), 1000); return; } // paused: count once they keep watching
    viewed.add(p.id);
    const r = await fetch(`/api/reels/${p.id}/view`, { method: 'POST' }).catch(() => null);
    if (!r || !r.ok) return;
    const d = await r.json().catch(() => ({}));
    if (d.views != null) {
      p.views = d.views;
      POC.fx?.count(feed.querySelector(`.reel[data-i="${i}"] [data-n="views"]`), d.views, fmt);
      const l = feed.querySelector(`.reel[data-i="${i}"] [data-l="views"]`); if (l) l.textContent = d.views === 1 ? 'view' : 'views';
    }
  }
  function syncMute() {
    feed.querySelectorAll('[data-mute]').forEach((b) => {
      b.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
      b.querySelector('.ic').textContent = muted ? '🔇' : '🔊';
      b.lastElementChild.textContent = muted ? 'Sound' : 'Mute';
    });
    $('r-unmute').classList.toggle('hidden', !muted || !reels.some((p) => !p.locked));
  }
  function toggleMute() {
    muted = !muted;
    sessionStorage.setItem('poc_reels_sound', muted ? '0' : '1');
    const v = videoOf(active);
    if (v) { v.muted = muted; if (v.paused && !v.closest('.reel').classList.contains('paused')) v.play().catch(() => {}); }
    syncMute();
  }
  function togglePause() {
    const v = videoOf(active);
    if (!v) return;
    const s = v.closest('.reel');
    if (v.paused) { s.classList.remove('paused'); v.play().catch(() => {}); } else { v.pause(); s.classList.add('paused'); }
  }

  const needLogin = () => { if (!window.POC?.me) { POC.openAuth?.('login'); return true; } return false; };
  function bind(s) {
    const i = +s.dataset.i;
    const p = () => reels[i];
    // Tap = pause / play. Double-tap = like (with a heart burst), like TikTok and Instagram.
    let tapT = null, lastTap = 0;
    s.querySelector('video')?.addEventListener('click', (e) => {
      const now = Date.now();
      if (now - lastTap < 300) {
        clearTimeout(tapT); lastTap = 0;
        POC.fx?.heart(e.clientX, e.clientY);
        const lb = s.querySelector('[data-react="like"]');
        if (lb && !lb.disabled && p().myReaction !== 'like') lb.click();
        return;
      }
      lastTap = now;
      tapT = setTimeout(togglePause, 280);
    });
    s.querySelector('[data-mute]')?.addEventListener('click', toggleMute);
    // Wave 1: comment sheet, save, repost, follow.
    s.querySelector('[data-cmt]')?.addEventListener('click', () => openComments(i));
    s.querySelector('[data-save]')?.addEventListener('click', (e) => POC.toggleSave?.(p(), e.currentTarget));
    s.querySelector('[data-repost]')?.addEventListener('click', (e) => {
      const b = e.currentTarget;
      POC.openRepost?.(p(), () => { b.setAttribute('aria-pressed', String(!!p().reposted)); b.querySelector('[data-n="reposts"]').textContent = fmt(p().repostCount); });
    });
    POC.bindFollow?.(s);
    s.querySelectorAll('[data-react]').forEach((b) => b.addEventListener('click', async () => {
      if (needLogin()) return;
      if (POC.isLocked?.('reactions')) { POC.showUpgrade?.('reactions'); return; }
      const x = p(), want = x.myReaction === b.dataset.react ? null : b.dataset.react;
      b.disabled = true;
      const r = await fetch(`/api/posts/${x.id}/react`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reaction: want }) });
      const d = await r.json().catch(() => ({}));
      b.disabled = false;
      if (!r.ok) { if (POC.handleGate?.(d)) return; toast(d.error || 'Could not save that.'); return; }
      Object.assign(x, { myReaction: d.reaction, likes: d.likes, dislikes: d.dislikes });
      s.querySelector('[data-react="like"]').setAttribute('aria-pressed', String(d.reaction === 'like'));
      s.querySelector('[data-react="dislike"]').setAttribute('aria-pressed', String(d.reaction === 'dislike'));
      if (!d.likesHidden && !x.likesHidden) { // wave 3: the creator hides like counts
        POC.fx?.count(s.querySelector('[data-n="likes"]'), d.likes, fmt);
        POC.fx?.count(s.querySelector('[data-n="dislikes"]'), d.dislikes, fmt);
      }
      if (d.reaction === 'like' && b.dataset.react === 'like') { const rc = b.getBoundingClientRect(); POC.fx?.heart(rc.left + rc.width / 2, rc.top); }
    }));
    s.querySelector('[data-share]')?.addEventListener('click', async () => {
      const url = `${location.origin}/reels?r=${p().id}`;
      try {
        if (navigator.share) { await navigator.share({ title: `$${p().author.username} on Pass or Cash`, url }); return; }
      } catch (e) { if (e && e.name === 'AbortError') return; }
      try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { prompt('Copy this link:', url); }
    });
    s.querySelector('[data-tip]')?.addEventListener('click', async (ev) => {
      const tb = ev.currentTarget;
      if (needLogin()) return;
      const who = p().author.username;
      const amt = prompt(`How many tokens to send $${who}? They get 80% after the 20% platform fee.`);
      if (!amt) return;
      const r = await fetch('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: who, amount: amt }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok && POC.handleGate?.(d)) return;
      if (r.ok) { const rc = tb.getBoundingClientRect(); POC.fx?.coins(rc.left + rc.width / 2, rc.top + rc.height / 2, Math.min(18, 6 + Math.round(Math.log2(Number(d.amount) || 1) * 2))); }
      toast(r.ok ? `🪙 Sent ${d.amount} tokens. $${who} received ${d.net}.` : (d.error || 'Could not send.'));
      POC.refresh?.();
    });
    s.querySelector('[data-rep]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (needLogin()) return;
      const reason = prompt('Why are you reporting this reel? (nudity, minor, violence, harassment, spam, other)');
      if (reason === null) return;
      const r = await fetch(`/api/posts/${p().id}/report`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { b.disabled = true; b.lastElementChild.textContent = 'Reported'; toast(d.hidden ? 'Reported. This reel is now hidden.' : 'Reported. Thanks for keeping Pass or Cash safe.'); }
      else toast(d.error || 'Could not report.');
    });
    s.querySelector('[data-buy]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (needLogin()) return;
      const x = p(), err = s.querySelector('.buy-err');
      if (!confirm(`Unlock this reel for ${x.price} tokens? It's yours for good.`)) return;
      b.disabled = true; err.textContent = '';
      const r = await fetch(`/api/posts/${x.id}/buy`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json().catch(() => ({}));
      b.disabled = false;
      if (!r.ok) { if (POC.handleGate?.(d)) return; err.textContent = d.error || 'Could not unlock.'; return; }
      POC.refresh?.();
      const one = await fetch(`/api/reels/${x.id}`, { cache: 'no-store' }).then((res) => res.json()).catch(() => ({}));
      if (one.reel) {
        reels[i] = one.reel;
        s.insertAdjacentHTML('afterend', slideHtml(one.reel, i));
        const n = s.nextElementSibling;
        io.unobserve(s); s.remove(); io.observe(n); bind(n);
        active = -1; activate(i);
      }
    });
  }

  function openComments(i, focus) {
    const x = reels[i]; if (!x || !POC.openComments) return;
    const el = feed.querySelector(`.reel[data-i="${i}"] [data-n="comments"]`);
    POC.openComments(x, { focus, onCount: (n) => { if (el && !x.commentsOff) POC.fx?.count(el, n, fmt); } });
  }
  async function loadMore() {
    if (loading || done) return;
    loading = true;
    const my = gen;
    try {
      const q = tab === 'following' ? (next ? '&before=' + next : '') : (next ? '&offset=' + next : '');
      const r = await fetch(`/api/reels?tab=${tab}${q}`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (my !== gen) return; // switched tabs meanwhile
      if (!r.ok) { toast(d.error || 'Could not load reels.'); return; }
      const from = reels.length;
      reels.push(...(d.reels || []).filter((p) => !reels.some((x) => x.id === p.id)));
      next = d.next; done = next == null;
      append(from);
      if (!reels.length) empty(d);
      syncMute();
    } finally { if (my === gen) loading = false; }
  }
  function empty(d) {
    const t = $('r-empty-text'), sub = $('r-empty-sub'), b = $('r-empty-btn');
    if (d.needLogin) { t.textContent = 'Your friends\' reels live here'; sub.textContent = 'Log in to watch what your friends are posting.'; b.textContent = 'Log in'; b.onclick = (e) => { e.preventDefault(); POC.openAuth?.('login'); }; }
    else if (d.noFriends) { t.textContent = 'Bring your crew 👯'; sub.textContent = 'Add friends to see their reels here, or post one of your own.'; b.textContent = '＋ Find friends'; b.onclick = null; b.href = '/find-friends'; }
    else if (tab === 'following') { t.textContent = 'Quiet in here… 👀'; sub.textContent = 'Your friends haven\'t posted reels yet. Start the wave and post yours.'; b.textContent = '＋ Post a Reel'; b.onclick = newReel; b.href = '#'; }
    else { t.textContent = 'Be the first star here ✨'; sub.textContent = 'Post a 60-second reel, show off your vibe and earn +0.5 token for a public reel (up to 10 rewarded posts a day).'; b.textContent = '＋ Post the first reel'; b.onclick = newReel; b.href = '#'; }
    $('r-empty').classList.remove('hidden');
  }
  function reset() {
    gen += 1; loading = false; done = false; next = null; active = -1; reels = [];
    clearTimeout(viewTimer);
    slides().forEach((s) => { io.unobserve(s); s.querySelector('video')?.pause(); });
    feed.innerHTML = ''; feed.scrollTop = 0;
    $('r-empty').classList.add('hidden');
  }
  function setTab(t) {
    tab = t;
    $('r-tab-foryou').setAttribute('aria-selected', String(t === 'foryou'));
    $('r-tab-following').setAttribute('aria-selected', String(t === 'following'));
    reset(); loadMore();
  }
  function newReel(e) {
    e?.preventDefault?.();
    if (!window.POC?.me) { POC.openAuth?.('signup'); return; }
    location.href = `/u/${encodeURIComponent(POC.me.username)}?new=reel`;
  }
  $('r-tab-foryou').addEventListener('click', () => tab !== 'foryou' && setTab('foryou'));
  $('r-tab-following').addEventListener('click', () => tab !== 'following' && setTab('following'));
  $('r-new').addEventListener('click', newReel);
  $('r-empty-btn').addEventListener('click', (e) => { if ($('r-empty-btn').getAttribute('href') === '#') newReel(e); });
  $('r-unmute').addEventListener('click', toggleMute);
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea,select') || document.querySelector('.fixed.inset-0:not(.hidden), .soc-sheet-wrap')) return;
    const h = feed.clientHeight;
    if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); feed.scrollBy({ top: h, behavior: 'smooth' }); }
    else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); feed.scrollBy({ top: -h, behavior: 'smooth' }); }
    else if (e.key === 'm') toggleMute();
    else if (e.key === ' ') { e.preventDefault(); togglePause(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) videoOf(active)?.pause(); else if (active >= 0 && !feed.querySelector(`.reel[data-i="${active}"]`)?.classList.contains('paused')) play(active); });
  window.POC = window.POC || {};
  POC.reels = { state: () => ({ tab, count: reels.length, active, muted, ids: reels.map((p) => p.id) }) }; // for tests

  (async () => {
    if (startId) { // a shared link: that reel first, then For you
      const r = await fetch(`/api/reels/${startId}`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.reel) {
        reels.push(d.reel); append(0);
        const c = new URLSearchParams(location.search).get('c'); // a comment notification: open the comments on it
        if (c) { const wait = () => (POC.openComments ? openComments(0, c) : setTimeout(wait, 150)); wait(); }
      } else toast(d.error || 'That reel is no longer available.');
    }
    loadMore();
  })();
})();
