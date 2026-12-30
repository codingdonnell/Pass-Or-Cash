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

  function renderClips() {
    const grid = $('c-grid');
    const posts = profile.posts || [];
    $('c-empty').classList.toggle('hidden', posts.length > 0);
    grid.innerHTML = posts.map((x) => POC.postCard(x)).join('');
    POC.bindPosts(grid, posts, renderClips);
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
  const PHOTO_MAX = 5 * 1024 * 1024, VIDEO_MAX = 15 * 1024 * 1024, AUDIO_MAX = 10 * 1024 * 1024, COVER_MAX = 2 * 1024 * 1024;
  const current = () => (mode === 'photo' ? photo : mode === 'video' ? clip : song);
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
  function stopCam() { if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; } $('c-rec').disabled = true; }
  function setMode(m) {
    mode = m;
    for (const k of ['photo', 'video', 'music']) {
      $(`c-${k}-box`).classList.toggle('hidden', m !== k);
      $(`c-mode-${k}`).className = 'px-4 py-2 rounded-lg font-semibold ' + (m === k ? 'bg-indigo-600 text-white' : 'bg-dark-700 hover:bg-dark-600');
    }
    if (m !== 'video') stopCam();
    $('c-post').disabled = !current();
  }
  $('c-mode-photo').addEventListener('click', () => setMode('photo'));
  $('c-mode-video').addEventListener('click', () => setMode('video'));
  $('c-mode-music').addEventListener('click', () => setMode('music'));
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
      camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 720 }, height: { ideal: 960 } }, audio: true });
      const pv = $('c-preview'); pv.src = ''; pv.srcObject = camStream; pv.muted = true; pv.controls = false;
      $('c-rec').disabled = false;
    } catch { alert('Camera and microphone access is needed to record.'); }
  });
  function pickType() {
    const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    return types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
  }
  $('c-rec').addEventListener('click', () => {
    if (!camStream) return;
    chunks = [];
    const type = pickType();
    recorder = new MediaRecorder(camStream, { mimeType: type || undefined, videoBitsPerSecond: 1_200_000 });
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      clearInterval(recTimer);
      $('c-rec-badge').classList.add('hidden');
      clip = new Blob(chunks, { type: (recorder.mimeType || 'video/webm').split(';')[0] });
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
    await load(true);
    $('c-caption').value = ''; clip = null; photo = null; song = null; cover = null;
    $('c-title').value = ''; $('c-rights').checked = false; $('c-audio-file').value = ''; $('c-cover-file').value = '';
    $('c-audio-preview').classList.add('hidden'); $('c-audio-preview').removeAttribute('src'); $('c-cover-preview').classList.add('hidden'); $('c-cover-hint').classList.remove('hidden');
    $('c-sell-on').checked = false; $('c-sell-box').classList.add('hidden'); $('c-price').value = ''; $('c-content-ok').checked = false;
    stopCam();
    $('c-preview').src = ''; $('c-photo-preview').classList.add('hidden'); $('c-photo-hint').classList.remove('hidden');
    $('c-photo-file').value = ''; $('c-file').value = '';
    POC.refresh?.();
  });

  load();
})();
