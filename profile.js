// Pass or Cash: player pages (customizable profile, clips, Match button).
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

  async function load() {
    const res = await fetch('/api/profile/' + encodeURIComponent(username));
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
    $('p-avatar').textContent = p.avatar;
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
    }
    renderClips();
  }

  function renderClips() {
    const grid = $('c-grid');
    const vids = profile.videos || [];
    $('c-empty').classList.toggle('hidden', vids.length > 0);
    grid.innerHTML = vids.map((v) => `
      <div class="rounded-2xl overflow-hidden border border-dark-700 bg-dark-800">
        <video src="/api/videos/${v.id}" controls playsinline preload="metadata" class="w-full aspect-[9/12] object-cover bg-black"></video>
        <div class="p-3 flex items-start justify-between gap-2">
          <p class="text-sm text-slate-300">${esc(v.caption) || '&nbsp;'}</p>
          ${profile.isMe
            ? `<button data-del="${v.id}" class="text-xs text-rose-300 hover:text-rose-200 shrink-0">Delete</button>`
            : `<button data-rep="${v.id}" class="text-xs text-slate-500 hover:text-amber-300 shrink-0">Report</button>`}
        </div>
      </div>`).join('');
    grid.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this clip?')) return;
      const r = await fetch('/api/videos/' + b.dataset.del, { method: 'DELETE' });
      if (r.ok) { profile.videos = profile.videos.filter((v) => String(v.id) !== b.dataset.del); renderClips(); }
    }));
    grid.querySelectorAll('[data-rep]').forEach((b) => b.addEventListener('click', async () => {
      if (!window.POC?.me) { POC.openAuth?.('login'); return; }
      const reason = prompt('Why are you reporting this clip? (nudity, harassment, underage, spam, other)');
      if (reason === null) return;
      const r = await fetch(`/api/videos/${b.dataset.rep}/report`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
      b.textContent = r.ok ? 'Reported' : 'Try again'; b.disabled = r.ok;
    }));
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
  $('e-save').addEventListener('click', async () => {
    const body = { ...draft, headline: $('e-headline').value, bio: $('e-bio').value };
    const r = await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { $('e-msg').textContent = d.error || 'Could not save.'; return; }
    Object.assign(profile, body);
    render();
    $('e-msg').textContent = 'Saved!';
    setTimeout(() => { $('e-msg').textContent = ''; }, 2500);
  });

  // ----- Post a clip -----
  let camStream = null, recorder = null, chunks = [], clip = null, recTimer = null;
  $('c-new').addEventListener('click', () => $('c-composer').classList.toggle('hidden'));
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
    if (f.size > 15 * 1024 * 1024) { msg('That file is over 15 MB. Trim it to about 60 seconds.', false); return; }
    clip = f;
    const pv = $('c-preview'); pv.srcObject = null; pv.src = URL.createObjectURL(f); pv.muted = false; pv.controls = true;
    $('c-post').disabled = false;
  });
  function msg(text, ok) { const el = $('c-msg'); el.textContent = text; el.className = 'text-sm ' + (ok ? 'text-emerald-400' : 'text-rose-400'); }
  $('c-post').addEventListener('click', async () => {
    if (!clip) return;
    $('c-post').disabled = true; msg('Uploading...', true);
    const r = await fetch('/api/videos', {
      method: 'POST',
      headers: { 'Content-Type': clip.type || 'video/webm', 'X-Caption': encodeURIComponent($('c-caption').value) },
      body: clip
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { msg(d.error || 'Upload failed.', false); $('c-post').disabled = false; return; }
    msg('Posted!', true);
    profile.videos.unshift({ id: d.id, caption: $('c-caption').value, created_at: new Date().toISOString() });
    $('c-caption').value = ''; clip = null;
    if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
    $('c-preview').src = ''; $('c-rec').disabled = true;
    renderClips();
  });

  load();
})();
