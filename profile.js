// Show a player's profile photo when they have one, otherwise their emoji avatar.
function POC_setAvatar(el, p) {
  el.textContent = '';
  if (p.avatarUrl) {
    const img = document.createElement('img');
    img.src = p.avatarUrl; img.alt = ''; img.className = 'w-full h-full object-cover rounded-full';
    el.classList.add('overflow-hidden'); el.appendChild(img);
  } else el.textContent = p.avatar;
}
// Pass or Cash: player pages (customizable profile, photo/video posts, friends, Match button).
(() => {
  const $ = (id) => document.getElementById(id);
  const username = decodeURIComponent(location.pathname.split('/')[2] || '');
  let profile = null, options = null, draft = {};

  // 18+ gate (same rule as the home page)
  const gate = $('age-gate'), ageCheck = $('age-check'), ageYes = $('age-yes');
  if (gate && localStorage.getItem('poc_age_ok') !== '1') gate.classList.remove('hidden');
  ageCheck?.addEventListener('change', () => { ageYes.disabled = !ageCheck.checked; });
  ageYes?.addEventListener('click', () => { localStorage.setItem('poc_age_ok', '1'); gate.classList.add('hidden'); });

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  window.POC = window.POC || {};
  window.POC.reloadPosts = () => load(true); // after a key unlocks a post
  async function load(reload) {
    const res = await fetch('/api/profile/' + encodeURIComponent(username), { cache: 'no-store' });
    if (reload) { if (res.ok) { profile = await res.json(); renderClips(); } return; }
    $('p-loading').classList.add('hidden');
    if (!res.ok) { $('p-missing').classList.remove('hidden'); return; }
    profile = await res.json();
    document.title = `$${profile.username} · Pass or Cash`;
    render();
    $('p-page').classList.remove('hidden');
    if (tabNow === 'reels') showTab('reels');
    if (tabNow === 'saved') { if (profile.isMe) showTab('saved'); else tabNow = 'posts'; }
    // /u/me?new=reel (the "+ Reel" button on /reels): open the composer on Reel.
    if (profile.isMe && new URLSearchParams(location.search).get('new') === 'reel') {
      $('c-composer').classList.remove('hidden'); setMode('reel'); showTab('reels');
      $('c-composer').scrollIntoView({ block: 'start' });
    }
    // ?p=ID (a shared post link): scroll to that post and make it glow for a moment.
    const pid = new URLSearchParams(location.search).get('p');
    if (pid) {
      const target = (profile.posts || []).find((x) => String(x.id) === pid);
      if (target && target.kind === 'reel') showTab('reels');
      const el = document.querySelector(`[data-post="${CSS.escape(pid)}"]`);
      if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('pop-focus'); setTimeout(() => el.classList.remove('pop-focus'), 2600); }
      // ?p=ID&c=COMMENT (a comment notification): open that post's comments on the comment.
      const cid = new URLSearchParams(location.search).get('c');
      if (target && cid) { const go = () => (POC.openComments ? POC.openComments(target, { focus: cid, autofocus: false, onCount: (n) => { const c = el?.querySelector('[data-cc]'); if (c) c.textContent = n; } }) : setTimeout(go, 150)); go(); }
    }
    // /post (the glowing + Post tab, or "Share to Pass or Cash") lands here with ?compose=1: open the composer.
    if (profile.isMe && new URLSearchParams(location.search).get('compose') === '1') {
      $('c-composer').classList.remove('hidden');
      await POC.applyShared?.();
      $('c-composer').scrollIntoView({ block: 'start' });
    }
  }

  function applyLook(p) {
    $('p-banner').className = 'h-40 sm:h-52 bn-' + p.banner;
    const page = $('p-page');
    page.className = page.className.replace(/\bac-\w+/g, '').trim() + ' ac-' + p.accent;
    POC_setAvatar($('p-avatar'), p);
    const prev = $('e-photo-prev'); if (prev) POC_setAvatar(prev, p);
    $('e-photo-remove')?.classList.toggle('hidden', !p.avatarUrl);
  }

  function render() {
    const p = profile;
    applyLook(p);
    $('p-name').textContent = '$' + p.username;
    $('p-headline').textContent = p.headline || '';
    $('p-bio').textContent = p.bio || (p.isMe ? 'Add a few lines about yourself with Edit page.' : '');
    $('p-joined').textContent = 'Joined ' + new Date(p.joined).toLocaleDateString([], { month: 'long', year: 'numeric' });
    const on = $('p-online');
    on.textContent = p.online ? '● Online' : 'Offline';
    on.className = 'text-xs px-2 py-0.5 rounded-full ' + (p.online ? 'bg-emerald-600/30 text-emerald-300' : 'bg-dark-700 text-slate-400');

    const match = $('p-match');
    if (p.isMe) {
      match.classList.add('hidden');
      $('p-send').classList.add('hidden');
      $('p-edit-toggle').classList.remove('hidden');
      $('p-settings')?.classList.remove('hidden');
      $('c-new').classList.remove('hidden');
    } else {
      match.disabled = !p.online;
      match.textContent = p.online ? `Match with $${p.username}` : 'Offline';
      match.title = p.online ? 'Start a video chat if they are looking for a match' : 'Match works when they are online';
      renderFriendButton();
      // Message: friends only.
      let mb = $('p-message');
      if (!mb) {
        mb = document.createElement('a');
        mb.id = 'p-message';
        mb.className = 'px-4 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold';
        mb.textContent = 'Message';
        $('p-friend').insertAdjacentElement('beforebegin', mb);
      }
      mb.href = '/messages/' + encodeURIComponent(p.username);
      mb.classList.toggle('hidden', p.friendState !== 'friends');
      const note = $('p-friend-note');
      const oneWay = p.theyAddedMe && p.friendState !== 'friends';
      note.classList.toggle('hidden', !oneWay);
      note.textContent = oneWay ? `🔓 $${p.username} lets you see their locked posts.` : '';
    }
    renderLinks();
    $('p-report').classList.toggle('hidden', !!p.isMe);
    renderFriends();
    if (p.isMe) loadRequests();
    renderInvite();
    renderClips();
    renderSocial();
  }

  // ----- Wave 1: followers / following, Follow, Block, private accounts, follow requests, Saved -----
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function renderSocial() {
    const p = profile;
    $('p-stats').innerHTML = ['followers', 'following'].map((w) => `<button type="button" class="soc-stat" data-list="${w}"><b>${p[w] || 0}</b><span>${w === 'followers' ? (p.followers === 1 ? 'Follower' : 'Followers') : 'Following'}</span></button>`).join('')
      + (p.followsMe ? '<span class="self-center text-[11px] font-bold px-2 py-0.5 rounded-full bg-cyan-400/15 text-cyan-200 ml-1">Follows you</span>' : '');
    $('p-stats').querySelectorAll('[data-list]').forEach((b) => b.addEventListener('click', () => POC.openFollowList?.(p.username, b.dataset.list)));
    const fb = $('p-follow');
    fb.classList.toggle('hidden', !!p.isMe || !!p.blocked);
    fb.textContent = p.follow === 'following' ? 'Following' : p.follow === 'requested' ? 'Requested' : (p.followsMe ? 'Follow back' : 'Follow');
    fb.classList.toggle('on', p.follow !== 'none');
    fb.title = p.follow === 'following' ? 'Tap to unfollow' : p.follow === 'requested' ? 'Waiting for approval. Tap to cancel.' : p.privateAccount ? 'Private account: they approve followers' : 'See their posts in your Following feed';
    const blk = $('p-block');
    blk.classList.toggle('hidden', !!p.isMe);
    blk.textContent = p.blocked ? 'Unblock' : 'Block';
    const ln = $('p-locked-note'), tabs = $('p-tab-posts').closest('section');
    if (p.blocked) ln.innerHTML = `<div class="text-5xl mb-2">🚫</div><p class="text-xl font-extrabold">You blocked $${esc(p.username)}</p><p class="text-slate-400 text-sm mt-1">You won't see each other's posts, comments or notifications, and neither of you can follow or mention the other.</p><button type="button" class="soc-act mt-4" data-unblock>Unblock</button>`;
    else if (p.privateLocked) ln.innerHTML = `<div class="text-5xl mb-2">🔐</div><p class="text-xl font-extrabold">This account is private</p><p class="text-slate-400 text-sm mt-1">${p.follow === 'requested' ? 'Your follow request is waiting for approval.' : `Follow $${esc(p.username)} to see their posts and reels.`}</p>`;
    ln.classList.toggle('hidden', !p.blocked && !p.privateLocked);
    ln.querySelector('[data-unblock]')?.addEventListener('click', () => blk.click());
    tabs.classList.toggle('hidden', !!p.blocked || !!p.privateLocked);
    if (!p.isMe) for (const id of ['p-match', 'p-send', 'p-friend', 'p-message', 'p-friend-decline']) { if (p.blocked) $(id)?.classList.add('hidden'); else if (id === 'p-match' || id === 'p-send') $(id)?.classList.remove('hidden'); }
    $('p-tab-saved').classList.toggle('hidden', !p.isMe);
    $('e-private')?.setAttribute('aria-checked', String(!!p.privateAccount));
    // Own page: follow requests (private accounts)
    const fr = p.followRequests || [];
    $('p-follow-requests').classList.toggle('hidden', !p.isMe || !fr.length);
    if (p.isMe && fr.length) {
      $('p-freq-count').textContent = fr.length;
      $('p-freq-list').innerHTML = fr.map((u) => `<li class="flex items-center justify-between gap-2 bg-dark-900 rounded-xl px-3 py-2">${userLink(u)}<span class="flex gap-2 shrink-0">
        <button type="button" class="soc-send !h-9 !px-4 text-sm" data-fapprove="${esc(u.username)}">Approve</button><button type="button" class="soc-act" data-fdecline="${esc(u.username)}">Decline</button></span></li>`).join('');
      $('p-freq-list').querySelectorAll('[data-fapprove],[data-fdecline]').forEach((b) => b.addEventListener('click', async () => {
        const name = b.dataset.fapprove || b.dataset.fdecline;
        await fetch(`/api/follow-requests/${encodeURIComponent(name)}/${b.dataset.fapprove ? 'approve' : 'decline'}`, { method: 'POST' });
        await load(true); render();
      }));
    }
  }
  $('p-follow').addEventListener('click', async () => {
    if (!window.POC?.me) { POC.openAuth?.('login'); return; }
    if (!POC.follow) return;
    const was = profile.follow || 'none';
    const st = await POC.follow(profile.username, was);
    if (st !== was) { profile.follow = st; await load(true); render(); if (st === 'following') POC.fx?.coinsAt?.($('p-follow'), 6); }
  });
  $('p-block').addEventListener('click', async () => {
    if (!window.POC?.me) { POC.openAuth?.('login'); return; }
    const un = profile.blocked;
    if (!un && !confirm(`Block $${profile.username}? You won't see each other's posts, comments or notifications, follows between you end, and they can't follow, mention or message you.`)) return;
    const r = await fetch(`/api/users/${encodeURIComponent(profile.username)}/block`, { method: un ? 'DELETE' : 'POST' });
    if (!r.ok) { const d = await r.json().catch(() => ({})); alert(d.error || 'Could not change the block.'); return; }
    await load(true); render();
  });
  $('e-private')?.addEventListener('click', async (e) => {
    const t = e.currentTarget, on = t.getAttribute('aria-checked') !== 'true';
    t.setAttribute('aria-checked', String(on));
    const r = await fetch('/api/account/private', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ private: on }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { t.setAttribute('aria-checked', String(!on)); alert(d.error || 'Could not change that.'); return; }
    profile.privateAccount = on;
    POC.socialToast?.(on ? '🔐 Your account is private. New followers need your OK.' : `🌍 Your account is public${d.approved ? ` · approved ${plural(d.approved, 'waiting request', 'waiting requests')}` : ''}.`);
    if (!on) { await load(true); render(); }
  });
  let saved = null;
  async function renderSaved() {
    const grid = $('c-saved');
    if (!saved) {
      grid.innerHTML = '<p class="text-slate-400 col-span-full text-center py-8">Loading…</p>';
      const r = await fetch('/api/saved', { cache: 'no-store' });
      saved = r.ok ? (await r.json()).posts : [];
    }
    const draw = () => {
      const list = saved.filter((x) => x.saved !== false);
      grid.innerHTML = list.map((x) => POC.postCard(x, { showAuthor: true })).join('');
      POC.bindPosts(grid, list, draw);
      $('c-saved-empty').classList.toggle('hidden', tabNow !== 'saved' || list.length > 0);
    };
    draw();
  }

  // ----- Links (social, website, custom) -----
  const LINK_TYPES = [['instagram', 'Instagram', '📸', '#e1306c'], ['tiktok', 'TikTok', '🎵', '#111'], ['youtube', 'YouTube', '▶', '#ff0000'], ['x', 'X', '𝕏', '#000'],
    ['facebook', 'Facebook', 'f', '#1877f2'], ['snapchat', 'Snapchat', '👻', '#fffc00'], ['twitch', 'Twitch', '🎮', '#9146ff'], ['soundcloud', 'SoundCloud', '☁', '#ff5500'],
    ['spotify', 'Spotify', '🎧', '#1db954'], ['website', 'Website', '🌐', '#4f46e5'], ['custom', 'Link', '🔗', '#47305e']];
  const LT = Object.fromEntries(LINK_TYPES.map(([k, name, icon, color]) => [k, { name, icon, color }]));
  function renderLinks() {
    const box = $('p-links');
    // Only https links are ever drawn (the server already refuses anything else).
    const links = (profile.links || []).filter((l) => /^https:\/\//i.test(l.url) && LT[l.type]);
    box.classList.toggle('hidden', !links.length);
    box.innerHTML = links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="nofollow noopener noreferrer" title="${esc(l.label)}" aria-label="${esc(l.label)}"
      class="inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-dark-900 border border-dark-700 hover:border-slate-400 text-sm">
      <span class="w-7 h-7 rounded-full grid place-items-center font-bold text-white" style="background:${LT[l.type].color}${l.type === 'snapchat' ? ';color:#000' : ''}">${LT[l.type].icon}</span><span class="max-w-[10rem] truncate">${esc(l.label)}</span></a>`).join('');
  }
  function drawLinkEditor() {
    const have = profile.links || [];
    const by = (t) => have.find((l) => l.type === t);
    const customs = have.filter((l) => l.type === 'custom');
    const row = (t, l, i) => `<div class="flex gap-2 items-center" data-link="${t}"><span class="w-8 h-8 shrink-0 rounded-full grid place-items-center text-white font-bold" style="background:${LT[t].color}${t === 'snapchat' ? ';color:#000' : ''}" aria-hidden="true">${LT[t].icon}</span>
      ${t === 'custom' ? `<input data-l-label maxlength="30" value="${esc(l?.label || '')}" placeholder="Name (e.g. Merch)" aria-label="Custom link ${i} name" class="w-24 sm:w-32 shrink-0 bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm">` : ''}
      <input data-l-url maxlength="300" inputmode="url" autocomplete="off" spellcheck="false" value="${esc(l?.url || '')}" aria-label="${t === 'custom' ? `Custom link ${i}` : LT[t].name}"
        placeholder="${t === 'website' ? 'yoursite.com' : t === 'custom' ? 'https://…' : t === 'spotify' ? 'open.spotify.com/artist/…' : `${LT[t].name} @handle or link`}" class="flex-1 min-w-0 bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm"></div>`;
    $('e-links').innerHTML = LINK_TYPES.filter(([t]) => t !== 'custom').map(([t]) => row(t, by(t))).join('') + row('custom', customs[0], 1) + row('custom', customs[1], 2);
    $('e-links-msg').textContent = '';
  }
  async function saveLinks() {
    const links = [...$('e-links').querySelectorAll('[data-link]')].map((r) => ({ type: r.dataset.link, url: r.querySelector('[data-l-url]').value.trim(), label: r.querySelector('[data-l-label]')?.value.trim() || '' }))
      .filter((l) => l.url);
    if (links.length > 10) { $('e-links-msg').textContent = 'You can show up to 10 links.'; return false; }
    const r = await fetch('/api/profile/links', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ links }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { $('e-links-msg').textContent = d.error || 'Could not save your links.'; return false; }
    profile.links = d.links; $('e-links-msg').textContent = ''; drawLinkEditor(); return true;
  }
  $('p-report').addEventListener('click', async () => {
    if (!window.POC?.me) { POC.openAuth?.('login'); return; }
    const reason = prompt(`Why are you reporting $${profile.username}'s page? (bad links, scam, nudity, harassment, impersonation, other)`);
    if (reason === null) return;
    const r = await fetch(`/api/profile/${encodeURIComponent(profile.username)}/report`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
    $('p-report').textContent = r.ok ? 'Reported' : 'Try again'; $('p-report').disabled = r.ok;
  });

  // Own page only: invite link + referral stats (the API sends them only to the owner).
  function renderInvite() {
    let sec = $('p-invite');
    if (!profile.isMe || !profile.referral || !POC.inviteHtml) { sec?.classList.add('hidden'); return; }
    if (!sec) {
      sec = document.createElement('section');
      sec.id = 'p-invite'; sec.className = 'mt-6 rounded-3xl border border-indigo-400/40 bg-dark-800 p-6';
      $('p-friends').insertAdjacentElement('beforebegin', sec);
    }
    sec.classList.remove('hidden');
    sec.innerHTML = POC.inviteHtml(profile.referral);
    POC.bindInvite(sec);
  }

  // Posts and Reels tabs. Reels are posts with kind 'reel'; they open in the full-screen /reels player.
  let tabNow = location.hash === '#reels' ? 'reels' : location.hash === '#saved' ? 'saved' : 'posts';
  function showTab(t) {
    tabNow = t;
    for (const [k, grid] of [['posts', 'c-grid'], ['reels', 'c-reels'], ['saved', 'c-saved']]) {
      const b = $('p-tab-' + k), on = k === t;
      b.setAttribute('aria-selected', String(on));
      b.className = 'px-3 sm:px-4 py-2 rounded-xl text-base sm:text-lg font-bold whitespace-nowrap ' + (on ? 'bg-dark-700 text-white' : 'text-slate-400 hover:text-white') + (k === 'saved' && !profile?.isMe ? ' hidden' : '');
      $(grid).classList.toggle('hidden', !on);
    }
    if (t !== 'saved') $('c-saved-empty').classList.add('hidden');
    renderClips();
    if (t === 'saved') { $('c-empty').classList.add('hidden'); $('c-reels-empty').classList.add('hidden'); renderSaved(); }
  }
  $('p-tab-posts').addEventListener('click', () => { history.replaceState(null, '', location.pathname + location.search); showTab('posts'); });
  $('p-tab-reels').addEventListener('click', () => { history.replaceState(null, '', location.pathname + location.search + '#reels'); showTab('reels'); });
  $('p-tab-saved').addEventListener('click', () => { history.replaceState(null, '', location.pathname + location.search + '#saved'); saved = null; showTab('saved'); });
  function renderClips() {
    const all = profile.posts || [];
    const posts = all.filter((x) => x.kind !== 'reel'), reels = all.filter((x) => x.kind === 'reel');
    $('p-reels-n').textContent = reels.length ? `(${reels.length})` : '';
    const grid = $('c-grid'), rg = $('c-reels');
    $('c-empty').classList.toggle('hidden', tabNow !== 'posts' || posts.length > 0 || !!profile.privateLocked || !!profile.blocked);
    $('c-reels-empty').classList.toggle('hidden', tabNow !== 'reels' || reels.length > 0);
    const reRender = () => { profile.posts = [...posts, ...reels].sort((a, b) => b.id - a.id); renderClips(); };
    grid.innerHTML = posts.map((x) => POC.postCard(x)).join('');
    POC.bindPosts(grid, posts, reRender);
    rg.innerHTML = reels.map((x) => POC.postCard(x)).join('');
    POC.bindPosts(rg, reels, reRender);
  }

  // ----- Friends (requests; accepted friends see each other's locked posts) -----
  const avatarHtml = (u, size = 'w-8 h-8') => (u.avatarUrl
    ? `<img src="${esc(u.avatarUrl)}" alt="" class="${size} rounded-full object-cover shrink-0">`
    : `<span class="${size} rounded-full bg-dark-900 grid place-items-center shrink-0">${esc(u.avatar)}</span>`);
  const userLink = (u) => `<a href="/u/${encodeURIComponent(u.username)}" class="flex items-center gap-2 min-w-0 hover:underline">${avatarHtml(u)}<span class="truncate">$${esc(u.username)}</span></a>`;

  function renderFriends() {
    const list = profile.friends || [];
    $('p-friends-count').textContent = `(${list.length})`;
    $('p-friends-empty').classList.toggle('hidden', list.length > 0);
    $('p-find-friends')?.classList.toggle('hidden', !profile.isMe);
    $('p-friends-list').innerHTML = list.map((f) => `<li class="bg-dark-900 rounded-xl px-3 py-2">${userLink(f)}</li>`).join('');
  }

  const FB = {
    none: ['Add friend', 'Send a friend request. Friends can see each other\'s locked posts.'],
    outgoing: ['Request sent', 'Click to cancel your request'],
    incoming: ['Accept request', `Accept the friend request`],
    friends: ['Friends ✓', 'Click to unfriend']
  };
  function renderFriendButton() {
    const st = profile.friendState || 'none';
    const fb = $('p-friend');
    fb.classList.remove('hidden');
    fb.textContent = FB[st][0];
    fb.title = FB[st][1];
    fb.className = fb.className.replace(/\b(bg-indigo-600|hover:bg-indigo-500|bg-dark-700|hover:bg-dark-600)\b/g, '').trim()
      + (st === 'none' || st === 'incoming' ? ' bg-indigo-600 hover:bg-indigo-500' : ' bg-dark-700 hover:bg-dark-600');
    $('p-friend-decline').classList.toggle('hidden', st !== 'incoming');
  }
  async function friendCall(method, path, body) {
    const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Could not update friends.');
    return d;
  }
  const reqPath = (u, act) => '/api/friends/requests/' + encodeURIComponent(u) + (act ? '/' + act : '');
  $('p-friend').addEventListener('click', async () => {
    if (!window.POC?.me) { POC.openAuth?.('login'); return; }
    const u = profile.username, st = profile.friendState || 'none';
    try {
      if (st === 'none') {
        const d = await friendCall('POST', '/api/friends/requests', { username: u });
        profile.friendState = d.status === 'friends' || d.status === 'already-friends' ? 'friends' : 'outgoing';
      } else if (st === 'outgoing') {
        await friendCall('DELETE', reqPath(u)); profile.friendState = 'none';
      } else if (st === 'incoming') {
        await friendCall('POST', reqPath(u, 'accept')); profile.friendState = 'friends';
      } else {
        if (!confirm(`Unfriend $${u}? You will no longer see each other's locked posts.`)) return;
        await friendCall('DELETE', '/api/friends/' + encodeURIComponent(u)); profile.friendState = 'none';
      }
    } catch (e) { alert(e.message); }
    await load(true);
    render();
  });
  $('p-friend-decline').addEventListener('click', async () => {
    try { await friendCall('POST', reqPath(profile.username, 'decline')); profile.friendState = 'none'; } catch (e) { alert(e.message); }
    render();
  });

  // Own page: incoming requests (Accept / Decline) and sent requests (Cancel).
  async function loadRequests() {
    const r = await fetch('/api/friends/requests');
    if (!r.ok) return;
    const d = await r.json().catch(() => ({ incoming: [], outgoing: [] }));
    const inc = d.incoming || [], out = d.outgoing || [];
    $('p-requests').classList.toggle('hidden', !inc.length && !out.length);
    const cnt = $('p-requests-count'); cnt.textContent = inc.length; cnt.classList.toggle('hidden', !inc.length);
    const badge = $('p-req-badge'); if (badge) { badge.textContent = inc.length; badge.classList.toggle('hidden', !inc.length); }
    const row = (u, btns) => `<li class="flex items-center justify-between gap-2 bg-dark-900 rounded-xl px-3 py-2">${userLink(u)}<span class="flex gap-2 shrink-0">${btns}</span></li>`;
    const b = (cls, act, u, label) => `<button data-${act}="${esc(u)}" class="text-sm px-3 py-1 rounded-lg ${cls}">${label}</button>`;
    $('p-requests-in').innerHTML = inc.map((u) => row(u, b('bg-indigo-600 hover:bg-indigo-500', 'accept', u.username, 'Accept') + b('bg-dark-700 hover:bg-dark-600', 'decline', u.username, 'Decline'))).join('')
      || '<li class="text-slate-500 text-sm">No new requests.</li>';
    $('p-requests-out-box').classList.toggle('hidden', !out.length);
    $('p-requests-out').innerHTML = out.map((u) => row(u, b('bg-dark-700 hover:bg-dark-600', 'cancel', u.username, 'Cancel'))).join('');
    const act = async (method, path) => {
      try { await friendCall(method, path); } catch (e) { $('p-requests-msg').textContent = e.message; }
      await load(true); renderFriends(); loadRequests(); POC.refresh?.();
    };
    $('p-requests').querySelectorAll('[data-accept]').forEach((x) => x.onclick = () => act('POST', reqPath(x.dataset.accept, 'accept')));
    $('p-requests').querySelectorAll('[data-decline]').forEach((x) => x.onclick = () => act('POST', reqPath(x.dataset.decline, 'decline')));
    $('p-requests').querySelectorAll('[data-cancel]').forEach((x) => x.onclick = () => act('DELETE', reqPath(x.dataset.cancel)));
  }

  // ----- Match + send tokens -----
  $('p-match').addEventListener('click', () => {
    if (!window.POC?.me) { POC.openAuth?.('signup'); return; }
    location.href = '/?match=' + encodeURIComponent(profile.username);
  });
  $('p-send').addEventListener('click', async () => {
    if (!window.POC?.me) { POC.openAuth?.('login'); return; }
    const amt = prompt(`How many tokens to send $${profile.username}? They get 80% after the 20% platform fee.`);
    if (!amt) return;
    const r = await fetch('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: profile.username, amount: amt }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) POC.fx?.coinsAt($('p-send'), 16);
    alert(r.ok ? `Sent ${d.amount} tokens. $${profile.username} received ${d.net}.` : (d.error || 'Could not send.'));
    POC.refresh?.();
  });

  // ----- Edit page -----
  $('p-settings')?.addEventListener('click', () => POC.openSettings?.());
  $('p-edit-toggle').addEventListener('click', async () => {
    const box = $('p-edit');
    box.classList.toggle('hidden');
    if (box.classList.contains('hidden')) { applyLook(profile); return; }
    options = options || await (await fetch('/api/profile-options')).json();
    draft = { avatar: profile.avatar, accent: profile.accent, banner: profile.banner };
    $('e-headline').value = profile.headline || '';
    $('e-bio').value = profile.bio || '';
    drawPickers();
    drawLinkEditor();
  });
  const SW = { pink: '#ff6fb5', cyan: '#57d8ff', gold: '#ffcf64', green: '#72e6a5', violet: '#a78bfa', red: '#f87171' };
  function drawPickers() {
    const sel = 'ring-2 ring-amber-300';
    $('e-avatars').innerHTML = options.avatars.map((a) => `<button data-a="${a}" class="w-11 h-11 text-2xl rounded-xl bg-dark-900 ${draft.avatar === a ? sel : ''}">${a}</button>`).join('');
    $('e-accents').innerHTML = options.accents.map((c) => `<button data-c="${c}" title="${c}" class="w-9 h-9 rounded-full ${draft.accent === c ? sel : ''}" style="background:${SW[c]}"></button>`).join('');
    $('e-banners').innerHTML = options.banners.map((b) => `<button data-b="${b}" class="h-12 rounded-xl bn-${b} text-xs font-bold capitalize text-white/90 ${draft.banner === b ? sel : ''}">${b}</button>`).join('');
    document.querySelectorAll('[data-a]').forEach((x) => x.onclick = () => { draft.avatar = x.dataset.a; preview(); });
    document.querySelectorAll('[data-c]').forEach((x) => x.onclick = () => { draft.accent = x.dataset.c; preview(); });
    document.querySelectorAll('[data-b]').forEach((x) => x.onclick = () => { draft.banner = x.dataset.b; preview(); });
  }
  function preview() { applyLook({ ...profile, ...draft }); drawPickers(); }
  // Shrink to a 512px square JPEG in the browser (smaller upload, no camera metadata), then upload.
  function squareJpeg(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const s = Math.min(img.naturalWidth, img.naturalHeight), size = Math.min(512, s);
        const c = document.createElement('canvas'); c.width = c.height = size;
        c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read that photo.'))), 'image/jpeg', 0.88);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that photo. Try a JPEG or PNG.')); };
      img.src = url;
    });
  }
  $('e-photo')?.addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    const msg = $('e-photo-msg'); msg.textContent = 'Uploading...';
    try {
      const blob = await squareJpeg(f);
      const r = await fetch('/api/profile/photo', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Upload failed.');
      profile.avatarUrl = d.avatarUrl; applyLook({ ...profile, ...(draft || {}) });
      msg.textContent = 'Photo saved!';
    } catch (err) { msg.textContent = err.message; }
    setTimeout(() => { msg.textContent = ''; }, 3000);
  });
  $('e-photo-remove')?.addEventListener('click', async () => {
    const r = await fetch('/api/profile/photo', { method: 'DELETE' });
    if (r.ok) { profile.avatarUrl = null; applyLook({ ...profile, ...(draft || {}) }); }
  });
  $('e-save').addEventListener('click', async () => {
    const body = { ...draft, headline: $('e-headline').value, bio: $('e-bio').value };
    const r = await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { $('e-msg').textContent = d.error || 'Could not save.'; return; }
    Object.assign(profile, body);
    const linksOk = await saveLinks();
    render();
    $('e-msg').textContent = linksOk ? 'Saved!' : 'Saved, except your links (see above).';
    setTimeout(() => { $('e-msg').textContent = ''; }, 2500);
  });

  // ----- New post (photo or video) -----
  let camStream = null, recorder = null, chunks = [], clip = null, photo = null, song = null, cover = null, recTimer = null, mode = 'photo';
  let reelMix = null, clipMix = null; // recordings go through POC.Cam.Mixer so switching camera mid-recording keeps recording
  let reelStream = null, reelRec = null, reelChunks = [], reel = null, reelMs = 0, reelTimer = null, reelFacing = 'user';
  const PHOTO_MAX = 5 * 1024 * 1024, VIDEO_MAX = 15 * 1024 * 1024, AUDIO_MAX = 10 * 1024 * 1024, COVER_MAX = 2 * 1024 * 1024;
  const REEL_MAX_S = 60, REEL_CAPTION_MAX = 150;
  let linkPrev = null; // the previewed link (mode 'link')
  const current = () => (mode === 'photo' ? photo : mode === 'video' ? clip : mode === 'reel' ? reel : mode === 'link' ? linkPrev : song);
  // Pay to unlock (paid members only: tiers.PAID_ONLY.sellPosts).
  const sellLocked = () => !!POC.isLocked?.('sellPosts');
  $('c-sell-on').addEventListener('change', () => {
    if ($('c-sell-on').checked && sellLocked()) { $('c-sell-on').checked = false; $('c-sell-upgrade').classList.remove('hidden'); POC.showUpgrade?.('sellPosts'); return; }
    $('c-sell-box').classList.toggle('hidden', !$('c-sell-on').checked);
    if ($('c-sell-on').checked) { const pub = document.querySelector('input[name="c-vis"][value="public"]'); pub.checked = true; pub.dispatchEvent(new Event('change')); }
  });
  $('c-sell-upgrade-btn').addEventListener('click', () => POC.showUpgrade?.('sellPosts'));
  // Tiny (32px) JPEG from the photo or a video frame: shown blurred as the locked preview of a paid post.
  async function makePreview(file, kind) {
    try {
      const src = URL.createObjectURL(file);
      let el;
      if (kind === 'photo') { el = new Image(); el.src = src; await el.decode(); }
      else {
        el = document.createElement('video'); el.muted = true; el.playsInline = true; el.preload = 'auto'; el.src = src;
        await new Promise((ok, no) => { el.onloadeddata = ok; el.onerror = no; setTimeout(no, 5000); });
        el.currentTime = Math.min(1, (el.duration || 2) / 2);
        await new Promise((ok) => { el.onseeked = ok; setTimeout(ok, 2000); });
      }
      const w = 32, h = Math.max(1, Math.round(w * ((el.videoHeight || el.naturalHeight) / (el.videoWidth || el.naturalWidth) || 1)));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = Math.min(h, 64);
      cv.getContext('2d').drawImage(el, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(src);
      return await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.6));
    } catch { return null; }
  }
  $('c-new').addEventListener('click', () => $('c-composer').classList.toggle('hidden'));
  // Private – choose people: show the friend picker when picked.
  let audPicker = null;
  document.querySelectorAll('input[name="c-vis"]').forEach((r) => r.addEventListener('change', async () => {
    const priv = document.querySelector('input[name="c-vis"]:checked')?.value === 'private';
    $('c-audience').classList.toggle('hidden', !priv);
    $('c-keybox').classList.toggle('hidden', document.querySelector('input[name="c-vis"]:checked')?.value !== 'key');
    if (priv && !audPicker) {
      $('c-audience').innerHTML = '<p class="text-sm text-slate-400">Loading friends…</p>';
      const d = await (await fetch('/api/friends', { cache: 'no-store' })).json().catch(() => ({}));
      audPicker = POC.audiencePicker($('c-audience'), d.friends || []);
    }
  }));
  function stopCam() { if (clipMix) { clipMix.stop(); clipMix = null; } if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; } $('c-rec').disabled = true; $('c-flip')?.classList.add('hidden'); }
  const keyRadio = () => document.querySelector('input[name="c-vis"][value="key"]');
  function setMode(m) {
    mode = m;
    $('c-sell').classList.toggle('hidden', m === 'link'); // links can't be sold
    for (const k of ['photo', 'video', 'music', 'reel', 'link']) {
      $(`c-${k}-box`).classList.toggle('hidden', m !== k);
      $(`c-mode-${k}`).className = 'px-4 py-2 rounded-lg font-semibold ' + (m === k ? 'bg-indigo-600 text-white' : 'bg-dark-700 hover:bg-dark-600');
    }
    if (m !== 'video') stopCam();
    if (m !== 'reel') stopReelCam();
    // Reels: caption up to 150 characters; Public, Friends or Private (no key-locked reels).
    const cap = $('c-caption');
    cap.maxLength = m === 'reel' ? REEL_CAPTION_MAX : 200;
    cap.placeholder = m === 'reel' ? `Caption (optional, ${REEL_CAPTION_MAX} characters)` : 'Caption (optional, 200 characters)';
    if (m === 'reel' && cap.value.length > REEL_CAPTION_MAX) cap.value = cap.value.slice(0, REEL_CAPTION_MAX);
    keyRadio().closest('label').classList.toggle('hidden', m === 'reel');
    if (m === 'reel' && keyRadio().checked) { const pub = document.querySelector('input[name="c-vis"][value="public"]'); pub.checked = true; pub.dispatchEvent(new Event('change')); }
    $('c-post').textContent = m === 'reel' ? 'Post reel' : 'Post';
    $('c-post').disabled = !current();
  }
  $('c-mode-photo').addEventListener('click', () => setMode('photo'));
  $('c-mode-video').addEventListener('click', () => setMode('video'));
  $('c-mode-music').addEventListener('click', () => setMode('music'));
  $('c-mode-reel').addEventListener('click', () => setMode('reel'));
  $('c-mode-link').addEventListener('click', () => { setMode('link'); $('c-link-url').focus(); });
  // ----- Link: paste a URL, preview it (official player or Open Graph card), post it -----
  let linkSeq = 0, linkFor = ''; // linkFor: the URL already previewed (or being previewed)
  async function previewLink(raw) {
    const url = String(raw || '').trim();
    const box = $('c-link-preview');
    // Same URL again (e.g. the field's change event when the user taps Post after pasting): keep the preview,
    // or re-previewing would disable Post mid-tap and swallow the click.
    if (url && url === linkFor) return;
    linkFor = url;
    linkPrev = null; $('c-post').disabled = true;
    if (!url) { box.classList.add('hidden'); return; }
    const my = ++linkSeq;
    box.classList.remove('hidden');
    box.innerHTML = '<div class="p-4 text-sm text-slate-400 flex items-center gap-2"><span class="pop-rec-dot" style="background:#57d8ff;box-shadow:0 0 10px #57d8ff"></span> Getting the preview…</div>';
    const r = await fetch('/api/link-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : { error: "Couldn't reach Pass or Cash. Check your connection and try again." };
    if (my !== linkSeq) return;
    if (!r || !r.ok) { linkFor = ''; box.innerHTML = `<p class="p-4 text-sm text-rose-300">${esc(d.error || "Couldn't preview that link.")}</p>`; return; }
    linkPrev = d;
    box.innerHTML = POC.linkHtml(d, { preview: true }) + (d.unfetched ? '<p class="px-3 py-2 text-xs text-amber-200">That site didn\'t send a preview, so the post will show a simple link card.</p>' : '');
    if (mode === 'link') $('c-post').disabled = false;
  }
  POC.previewLink = previewLink;
  $('c-link-form').addEventListener('submit', (e) => { e.preventDefault(); previewLink($('c-link-url').value); });
  $('c-link-url').addEventListener('paste', () => setTimeout(() => previewLink($('c-link-url').value), 0));
  $('c-link-url').addEventListener('change', () => previewLink($('c-link-url').value));
  // ----- Shared from another app (Share → Pass or Cash, via the service worker) or a /post?url= link -----
  const URL_RE = /https?:\/\/[^\s<>"']+/i;
  async function fileFromShare(i) {
    try {
      const c = await caches.open('poc-share');
      const res = await c.match(`/__share/${i}`);
      if (!res) return null;
      const blob = await res.blob();
      await c.delete(`/__share/${i}`);
      return new File([blob], decodeURIComponent(res.headers.get('X-Name') || 'shared'), { type: blob.type || res.headers.get('Content-Type') || '' });
    } catch { return null; }
  }
  function putFile(input, f) { const dt = new DataTransfer(); dt.items.add(f); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); }
  POC.applyShared = async () => {
    const q = new URLSearchParams(location.search);
    const text = (q.get('text') || '').trim(), title = (q.get('title') || '').trim();
    let url = (q.get('url') || '').trim();
    if (!url) { const m = URL_RE.exec(text) || URL_RE.exec(title); if (m) url = m[0].replace(/[),.!?]+$/, ''); }
    const capFrom = [title, text.replace(URL_RE, '').trim()].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ');
    if (q.get('share_error')) msg("We couldn't receive what you shared. Try sharing it again, or paste the link here.", false);
    const nFiles = parseInt(q.get('files') || '0', 10);
    let used = false;
    if (nFiles > 0 && 'caches' in window) {
      const f = await fileFromShare(0);
      if (f && f.type.startsWith('image/')) { setMode('photo'); putFile($('c-photo-file'), f); used = true; }
      else if (f && f.type.startsWith('video/')) {
        const meta = await new Promise((ok) => { const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; v.onloadedmetadata = () => ok({ d: v.duration, w: v.videoWidth, h: v.videoHeight }); v.onerror = () => ok({}); v.src = URL.createObjectURL(f); setTimeout(() => ok({}), 4000); });
        if (meta.h > meta.w && meta.d <= 60.5) { setMode('reel'); putFile($('c-reel-file'), f); } else { setMode('video'); putFile($('c-file'), f); }
        used = true;
      }
      for (let i = 1; i < nFiles; i++) await fileFromShare(i); // only the first file is used; clear the rest
      if (nFiles > 1) msg('You shared several files: we picked the first one.', true);
    }
    if (!used && url) { setMode('link'); $('c-link-url').value = url; previewLink(url); }
    if (capFrom && (used || url)) $('c-caption').value = capFrom.slice(0, mode === 'reel' ? REEL_CAPTION_MAX : 200);
    if (q.get('shared') || url) history.replaceState(null, '', location.pathname + '?compose=1');
  };
  // Fun caption starters: tap one to drop it in the caption (shuffled each time the composer opens on Reel).
  const REEL_PROMPTS = ['POV: you just hit Cash 💸', 'Wait for it… 👀', 'Rate my fit 1-10 🔥', 'Day in my life 🎬', 'Unpopular opinion:', 'Tell me you\'re a gamer without telling me 🎮',
    'This took me 47 tries 😅', 'Duet this if you dare', 'My Pass or Cash era ✨', 'Glow-up check ✅', 'Things I\'d never pass on:', 'Caught in 4K 📸'];
  function drawPrompts() {
    const pick = [...REEL_PROMPTS].sort(() => Math.random() - 0.5).slice(0, 5);
    $('c-reel-prompts').innerHTML = pick.map((t) => `<button type="button" class="reel-prompt">${esc(t)}</button>`).join('')
      + '<button type="button" class="reel-prompt" data-more aria-label="More ideas">🎲 More</button>';
    $('c-reel-prompts').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.more !== undefined) { drawPrompts(); return; }
      const c = $('c-caption'); c.value = b.textContent.slice(0, REEL_CAPTION_MAX); c.focus();
    }));
  }
  drawPrompts();
  // ----- Reel: record a vertical clip in the browser (60 s max) or upload one -----
  function stopReelCam() {
    if (reelMix) { reelMix.stop(); reelMix = null; }
    if (reelStream) { reelStream.getTracks().forEach((t) => t.stop()); reelStream = null; }
    $('c-reel-rec').disabled = true; $('c-reel-flip').classList.add('hidden');
  }
  async function startReelCam() {
    stopReelCam();
    try {
      reelStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: reelFacing, width: { ideal: 720 }, height: { ideal: 1280 }, aspectRatio: { ideal: 9 / 16 } }, audio: true });
      const pv = $('c-reel-preview'); pv.removeAttribute('src'); pv.srcObject = reelStream; pv.muted = true; pv.controls = false;
      $('c-reel-hint').classList.add('hidden');
      $('c-reel-rec').disabled = false;
      POC.Cam?.mirror(pv, reelStream.getVideoTracks()[0]);
      if (POC.Cam) POC.Cam.canSwitch().then((ok) => $('c-reel-flip').classList.toggle('hidden', !ok)); else $('c-reel-flip').classList.remove('hidden');
    } catch (e) { msg(POC.Cam ? POC.Cam.explain(e) + (e.name === 'NotAllowedError' ? ' Allow the camera for this site and try again.' : '') : 'Camera and microphone access is needed to record a reel.', false); }
  }
  $('c-reel-cam').addEventListener('click', startReelCam);
  // Switch camera: swapped live (even while recording: the recorder draws from whichever camera is current).
  $('c-reel-flip').addEventListener('click', async () => {
    const b = $('c-reel-flip');
    if (!reelStream || b.disabled) return;
    if (!POC.Cam) { reelFacing = reelFacing === 'user' ? 'environment' : 'user'; startReelCam(); return; }
    b.disabled = true;
    try {
      const { track, facing } = await POC.Cam.switchCamera({ stream: reelStream, base: { width: { ideal: 720 }, height: { ideal: 1280 }, aspectRatio: { ideal: 9 / 16 } } });
      if (facing) reelFacing = facing;
      const pv = $('c-reel-preview'); pv.srcObject = null; pv.srcObject = reelStream; POC.Cam.mirror(pv, track);
      reelMix?.setSource(track);
    } catch (e) { msg(POC.Cam.explain(e), false); } finally { b.disabled = false; }
  });
  function useReel(blob, ms) {
    reel = blob; reelMs = ms;
    const pv = $('c-reel-preview'); pv.srcObject = null; pv.src = URL.createObjectURL(blob); pv.muted = false; pv.controls = true;
    $('c-reel-hint').classList.add('hidden');
    $('c-post').disabled = mode !== 'reel' ? !current() : false;
  }
  $('c-reel-rec').addEventListener('click', () => {
    if (!reelStream) return;
    reelChunks = [];
    const type = pickType();
    let recStream = reelStream;
    if (POC.Cam && HTMLCanvasElement.prototype.captureStream) {
      const s = reelStream.getVideoTracks()[0].getSettings();
      const portrait = !(s.width > s.height);
      reelMix = new POC.Cam.Mixer({ width: portrait ? 720 : 1280, height: portrait ? 1280 : 720, fps: 30, audio: reelStream.getAudioTracks()[0] || null });
      reelMix.setSource(reelStream.getVideoTracks()[0]);
      recStream = reelMix.stream;
    }
    reelRec = new MediaRecorder(recStream, { mimeType: type || undefined, videoBitsPerSecond: 1_000_000 });
    const t0 = Date.now();
    reelRec.ondataavailable = (e) => e.data.size && reelChunks.push(e.data);
    reelRec.onstop = () => {
      clearInterval(reelTimer);
      $('c-reel-badge').classList.add('hidden');
      const blob = new Blob(reelChunks, { type: (reelRec.mimeType || 'video/webm').split(';')[0] });
      stopReelCam();
      if (blob.size > VIDEO_MAX) { msg('That reel is over 15 MB. Record a shorter one.', false); return; }
      useReel(blob, Math.min(Date.now() - t0, REEL_MAX_S * 1000));
      $('c-reel-stop').classList.add('hidden'); $('c-reel-rec').classList.remove('hidden');
      msg('', true);
    };
    reelRec.start(1000);
    let t = 0;
    $('c-reel-time').textContent = '0:00';
    $('c-reel-badge').classList.remove('hidden');
    $('c-reel-prog').style.transform = 'scaleX(0)';
    reelTimer = setInterval(() => {
      $('c-reel-prog').style.transform = `scaleX(${Math.min(1, (t + 1) / REEL_MAX_S)})`;
      t += 1; $('c-reel-time').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
      if (t >= REEL_MAX_S && reelRec.state === 'recording') reelRec.stop();
    }, 1000);
    $('c-reel-rec').classList.add('hidden'); $('c-reel-stop').classList.remove('hidden');
  });
  $('c-reel-stop').addEventListener('click', () => reelRec && reelRec.state === 'recording' && reelRec.stop());
  $('c-reel-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > VIDEO_MAX) { msg('That video is over 15 MB. Trim it to 60 seconds or less.', false); return; }
    const probe = document.createElement('video');
    probe.preload = 'metadata'; probe.muted = true;
    probe.onloadedmetadata = () => {
      if (probe.duration > REEL_MAX_S + 0.5) { msg('Reels can be up to 60 seconds. Trim it first.', false); return; }
      if (probe.videoWidth && probe.videoHeight && probe.videoWidth > probe.videoHeight * 1.05) { msg('Reels are vertical. Use a portrait (tall) video.', false); return; }
      stopReelCam(); useReel(f, Number.isFinite(probe.duration) ? Math.round(probe.duration * 1000) : 0); msg('', true);
    };
    probe.onerror = () => msg('Could not read that video. Try an MP4, WebM or MOV file.', false);
    probe.src = URL.createObjectURL(f);
  });
  $('c-audio-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > AUDIO_MAX) { msg('Songs must be under 10 MB during the beta.', false); return; }
    song = f; msg('', true);
    const a = $('c-audio-preview'); a.src = URL.createObjectURL(f); a.classList.remove('hidden');
    if (!$('c-title').value.trim()) $('c-title').value = f.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 100);
    $('c-post').disabled = false;
  });
  $('c-cover-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { msg('Use a JPEG, PNG or WebP cover image.', false); return; }
    if (f.size > COVER_MAX) { msg('Cover images must be under 2 MB.', false); return; }
    cover = f;
    const img = $('c-cover-preview'); img.src = URL.createObjectURL(f); img.classList.remove('hidden'); $('c-cover-hint').classList.add('hidden');
  });
  $('c-photo-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!/^image\/(jpeg|png|webp|gif)$/.test(f.type)) { msg('Pick a JPEG, PNG, WebP or GIF photo.', false); return; }
    if (f.size > PHOTO_MAX) { msg('That photo is over 5 MB.', false); return; }
    photo = f; msg('', true);
    const img = $('c-photo-preview'); img.src = URL.createObjectURL(f); img.classList.remove('hidden');
    $('c-photo-hint').classList.add('hidden');
    $('c-post').disabled = false;
  });
  $('c-cam').addEventListener('click', async () => {
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 720 }, height: { ideal: 960 }, facingMode: 'user' }, audio: true });
      const pv = $('c-preview'); pv.src = ''; pv.srcObject = camStream; pv.muted = true; pv.controls = false;
      $('c-rec').disabled = false;
      POC.Cam?.mirror(pv, camStream.getVideoTracks()[0]);
      POC.Cam?.canSwitch().then((ok) => $('c-flip')?.classList.toggle('hidden', !ok));
    } catch (e) { msg(POC.Cam ? POC.Cam.explain(e) + (e.name === 'NotAllowedError' ? ' Allow the camera for this site and try again.' : '') : 'Camera and microphone access is needed to record.', false); }
  });
  $('c-flip')?.addEventListener('click', async () => {
    const b = $('c-flip');
    if (!camStream || b.disabled || !POC.Cam) return;
    b.disabled = true;
    try {
      const { track } = await POC.Cam.switchCamera({ stream: camStream, base: { width: { ideal: 720 }, height: { ideal: 960 } } });
      const pv = $('c-preview'); pv.srcObject = null; pv.srcObject = camStream; POC.Cam.mirror(pv, track);
      clipMix?.setSource(track);
    } catch (e) { msg(POC.Cam.explain(e), false); } finally { b.disabled = false; }
  });
  function pickType() {
    const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    return types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
  }
  $('c-rec').addEventListener('click', () => {
    if (!camStream) return;
    chunks = [];
    const type = pickType();
    let recStream = camStream;
    if (POC.Cam && HTMLCanvasElement.prototype.captureStream) {
      const s = camStream.getVideoTracks()[0].getSettings();
      const portrait = s.height > s.width;
      clipMix = new POC.Cam.Mixer({ width: portrait ? 720 : 960, height: portrait ? 960 : 720, fps: 30, audio: camStream.getAudioTracks()[0] || null });
      clipMix.setSource(camStream.getVideoTracks()[0]);
      recStream = clipMix.stream;
    }
    recorder = new MediaRecorder(recStream, { mimeType: type || undefined, videoBitsPerSecond: 1_200_000 });
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      clearInterval(recTimer);
      $('c-rec-badge').classList.add('hidden');
      clip = new Blob(chunks, { type: (recorder.mimeType || 'video/webm').split(';')[0] });
      if (clipMix) { clipMix.stop(); clipMix = null; }
      const pv = $('c-preview'); pv.srcObject = null; pv.src = URL.createObjectURL(clip); pv.muted = false; pv.controls = true;
      $('c-post').disabled = false;
      $('c-stop').classList.add('hidden'); $('c-rec').classList.remove('hidden');
    };
    recorder.start(1000);
    let t = 0;
    $('c-rec-time').textContent = '0:00';
    $('c-rec-badge').classList.remove('hidden');
    recTimer = setInterval(() => {
      t += 1; $('c-rec-time').textContent = `0:${String(t).padStart(2, '0')}`;
      if (t >= 60) recorder.state === 'recording' && recorder.stop();
    }, 1000);
    $('c-rec').classList.add('hidden'); $('c-stop').classList.remove('hidden');
  });
  $('c-stop').addEventListener('click', () => recorder && recorder.state === 'recording' && recorder.stop());
  $('c-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > VIDEO_MAX) { msg('That file is over 15 MB. Trim it to about 60 seconds.', false); return; }
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => { if (probe.duration > 61) msg('Videos can be up to 60 seconds. Trim it first.', false); };
    probe.src = URL.createObjectURL(f);
    clip = f;
    const pv = $('c-preview'); pv.srcObject = null; pv.src = URL.createObjectURL(f); pv.muted = false; pv.controls = true;
    $('c-post').disabled = false;
  });
  function msg(text, ok) { const el = $('c-msg'); el.textContent = text; el.className = 'text-sm ' + (ok ? 'text-emerald-400' : 'text-rose-400'); }
  $('c-post').addEventListener('click', async () => {
    const file = current();
    if (!file) return;
    if (mode === 'link') { await postLink(); return; }
    if (mode === 'music' && !$('c-title').value.trim()) { msg('Give your song a title.', false); return; }
    if (mode === 'music' && !$('c-rights').checked) { msg('Confirm that you own or have the rights to this music.', false); return; }
    const selling = $('c-sell-on').checked;
    const price = selling ? $('c-price').value.trim() : '';
    if (selling && !(/^\d+$/.test(price) && +price >= 5 && +price <= 1000)) { msg('Set a price from 5 to 1000 tokens.', false); return; }
    if (selling && !$('c-content-ok').checked) { msg('Confirm there is no nudity or sexual content and that you own this content.', false); return; }
    const visibility = document.querySelector('input[name="c-vis"]:checked')?.value || 'public';
    const audience = visibility === 'private' ? (audPicker ? audPicker.selected() : []) : [];
    if (visibility === 'private' && !audience.length) { msg('Pick at least one friend who can see this post.', false); return; }
    const customKey = visibility === 'key' ? $('c-key').value.trim() : '';
    if (customKey && (customKey.length < 6 || customKey.length > 20 || !/^[A-Za-z0-9_-]+$/.test(customKey))) { msg('A custom key must be 6-20 letters, numbers, - or _.', false); return; }
    $('c-key-result').classList.add('hidden');
    $('c-post').disabled = true; msg('Uploading...', true);
    const r = await fetch('/api/posts', {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Caption': encodeURIComponent($('c-caption').value), 'X-Visibility': visibility,
        ...(audience.length ? { 'X-Audience': encodeURIComponent(audience.join(',')) } : {}),
        ...(customKey ? { 'X-Post-Key': encodeURIComponent(customKey) } : {}),
        ...(mode === 'reel' ? { 'X-Post-Type': 'reel', ...(reelMs ? { 'X-Duration': (reelMs / 1000).toFixed(2) } : {}) } : {}),
        ...(mode === 'music' ? { 'X-Post-Type': 'music', 'X-Title': encodeURIComponent($('c-title').value.trim()), 'X-Music-Rights': 'yes' } : {}),
        ...(selling ? { 'X-Price': price, 'X-Content-Confirm': 'yes' } : {}) },
      body: file
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { if (POC.handleGate?.(d)) { $('c-post').disabled = false; return; } msg(d.error || 'Upload failed.', false); $('c-post').disabled = false; return; }
    // Cover art (music) and the tiny blurred preview (paid photo/video) go up right after the post.
    if (mode === 'music' && cover) await fetch(`/api/posts/${d.id}/cover`, { method: 'PUT', headers: { 'Content-Type': cover.type }, body: cover }).catch(() => {});
    if (selling && mode !== 'music') {
      const pv = await makePreview(file, mode);
      if (pv) await fetch(`/api/posts/${d.id}/preview`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: pv }).catch(() => {});
    }
    msg(d.reward ? `Posted! +${POC.fmtTokens(d.reward)} token` : ('Posted!' + (d.rewardNote ? ' ' + d.rewardNote : '')), true);
    if (d.key) { POC.showPostKey?.($('c-key-result'), d.key); $('c-key').value = ''; }
    const wasReel = mode === 'reel';
    if (d.firstPost) POC.pop?.celebrate(wasReel ? '🎉 Your first reel is live!' : '🎉 Your first post is live!');
    else if (wasReel) { // celebrate: confetti + a big "+0.5 token" cheer
      POC.fx?.confetti();
      POC.fx?.cheer(d.reward ? `🎉 Reel posted! +${POC.fmtTokens(d.reward)} token` : '🎉 Your reel is live!');
    }
    await load(true);
    if (wasReel) {
      drawPrompts(); $('c-reel-prog').style.transform = 'scaleX(0)';
      showTab('reels');
      reel = null; reelMs = 0; const rp = $('c-reel-preview'); rp.pause(); rp.removeAttribute('src'); rp.load(); $('c-reel-hint').classList.remove('hidden');
    }
    $('c-caption').value = ''; clip = null; photo = null; song = null; cover = null;
    $('c-title').value = ''; $('c-rights').checked = false; $('c-audio-file').value = ''; $('c-cover-file').value = '';
    $('c-audio-preview').classList.add('hidden'); $('c-audio-preview').removeAttribute('src'); $('c-cover-preview').classList.add('hidden'); $('c-cover-hint').classList.remove('hidden');
    $('c-sell-on').checked = false; $('c-sell-box').classList.add('hidden'); $('c-price').value = ''; $('c-content-ok').checked = false;
    stopCam();
    $('c-preview').src = ''; $('c-photo-preview').classList.add('hidden'); $('c-photo-hint').classList.remove('hidden');
    $('c-photo-file').value = ''; $('c-file').value = '';
    POC.refresh?.();
  });

  async function postLink() {
    const visibility = document.querySelector('input[name="c-vis"]:checked')?.value || 'public';
    const audience = visibility === 'private' ? (audPicker ? audPicker.selected() : []) : [];
    if (visibility === 'private' && !audience.length) { msg('Pick at least one friend who can see this post.', false); return; }
    const key = visibility === 'key' ? $('c-key').value.trim() : '';
    $('c-post').disabled = true; msg('Sharing…', true); $('c-key-result').classList.add('hidden');
    const r = await fetch('/api/posts/link', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: linkPrev.url, caption: $('c-caption').value, visibility, audience, key }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { if (POC.handleGate?.(d)) { $('c-post').disabled = false; return; } msg(d.error || 'Could not share that link.', false); $('c-post').disabled = false; return; }
    msg('Shared! ' + (d.rewardNote || ''), true);
    if (d.key) POC.showPostKey?.($('c-key-result'), d.key);
    if (d.firstPost) POC.pop?.celebrate('🎉 Your first post is live!'); else POC.fx?.cheer('🔗 Link shared!');
    linkPrev = null; linkFor = ''; $('c-link-url').value = ''; $('c-link-preview').classList.add('hidden'); $('c-link-preview').innerHTML = ''; $('c-caption').value = '';
    await load(true); showTab('posts');
  }

  load();
})();
