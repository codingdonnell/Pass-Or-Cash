// Pass or Cash wave 2 stories, loaded on every page by pop.js:
//   Story ring row at the top of /feed and /reels (followed creators + friends, unseen first, gradient ring; green for
//   close friends), "Your story" bubble with ＋ to post one.
//   POC.openStories(usernames, i)  full-screen viewer: progress bars, tap right / left for next / back, hold to pause,
//                                  emoji reactions, reply by DM (friends), owner's viewers list + delete.
//   POC.openStoryComposer()        camera (photo or ≤15 s video, switch camera), or upload; text / emoji / poll stickers
//                                  you drag into place; Everyone or ⭐ Close friends.
//   POC.openCloseFriends()         pick your close friends.
//   Profile pages: a ring on the avatar when that player has a story you can watch.
window.POC = window.POC || {};
(() => {
  if (window.__w2Stories) return;
  window.__w2Stories = true;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (method, path, body, headers) => {
    const raw = body instanceof Blob;
    const r = await fetch(path, { method, headers: raw ? headers : body ? { 'Content-Type': 'application/json' } : {}, body: raw ? body : body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Try again.'), { status: r.status, data: d });
    return d;
  };
  const av = (u) => (u?.avatarUrl ? `<img src="${esc(u.avatarUrl)}" alt="">` : `<span>${esc(u?.avatar || '🙂')}</span>`);
  const ago = (t) => { const s = Math.max(1, (Date.now() - new Date(t)) / 1000); return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : Math.floor(s / 3600) + 'h'; };
  const toast = (t) => (POC.socialToast ? POC.socialToast(esc(t)) : alert(t));
  const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const waitSheet = () => new Promise((res) => { const t0 = Date.now(); (function w() { if (POC.sheet || Date.now() - t0 > 4000) res(); else setTimeout(w, 40); })(); });

  // ---------- Ring row ----------
  let ringBox = null, ringData = null;
  function ringHtml(g, { mine = false } = {}) {
    const u = g ? g.user : ringData?.self || (POC.me ? { username: POC.me.username } : null);
    if (!u) return '';
    const cls = mine ? (g ? 'w2-ring mine' : 'w2-ring mine empty') : `w2-ring${g.hasUnseen ? ' unseen' : ''}${g.close ? ' close' : ''}`;
    return `<button type="button" class="${cls}" data-ring="${esc(u.username)}" aria-label="${mine ? (g ? 'Your story' : 'Add to your story') : `$${esc(u.username)}'s story${g.hasUnseen ? ', new' : ''}`}">
      <span class="rg"><span class="in">${av(u)}</span>${mine ? '<span class="plus" data-add aria-label="Add to your story">＋</span>' : ''}</span>
      <span class="nm">${mine ? 'Your story' : esc(u.username)}</span></button>`;
  }
  function drawRing() {
    if (!ringBox) return;
    const on = !!(POC.me && ringData);
    document.body.classList.toggle('w2-ring-on', on && ringBox.classList.contains('on-reels'));
    if (!on) { ringBox.innerHTML = ''; ringBox.classList.add('hidden'); return; }
    ringBox.classList.remove('hidden');
    ringBox.innerHTML = `<div class="w2-ring-row" role="list">${ringHtml(ringData.me, { mine: true })}${ringData.rings.map((g) => ringHtml(g)).join('')}</div>`;
    ringBox.querySelectorAll('[data-ring]').forEach((b, i) => b.addEventListener('click', (e) => {
      const mine = b.classList.contains('mine');
      if (mine && (e.target.closest('[data-add]') || !ringData.me)) { POC.openStoryComposer(); return; }
      if (mine) { POC.openStories([POC.me.username], 0); return; }
      const names = ringData.rings.map((g) => g.user.username);
      POC.openStories(names, i - 1);
    }));
  }
  async function loadRing() {
    if (!ringBox) return;
    try { ringData = await api('GET', '/api/stories'); } catch { ringData = null; }
    if (ringData && ringData.needLogin) ringData = null;
    drawRing();
  }
  POC.refreshStories = loadRing;
  function mountRing() {
    const p = location.pathname;
    let anchor = null, onReels = false;
    if (p === '/feed' || p === '/viewing-room') anchor = document.querySelector('main .soc-tabs');
    else if (p.startsWith('/reels')) { anchor = document.querySelector('main .reel-tabs'); onReels = true; }
    if (!anchor || document.getElementById('w2-stories')) return;
    ringBox = document.createElement('div'); ringBox.id = 'w2-stories'; ringBox.className = 'hidden' + (onReels ? ' on-reels' : ' mb-3');
    ringBox.setAttribute('aria-label', 'Stories');
    anchor.insertAdjacentElement(onReels ? 'afterend' : 'beforebegin', ringBox);
    loadRing();
  }

  // ---------- Viewer ----------
  let viewer = null;
  POC.openStories = async (names, start = 0) => {
    await waitSheet();
    if (!POC.me) { POC.openAuth?.('login'); return; }
    viewer?.close();
    const wrap = document.createElement('div'); wrap.className = 'w2-sv'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', 'Stories');
    wrap.innerHTML = '<div class="w2-sv-stage"><p class="absolute inset-0 grid place-items-center text-slate-300">Loading…</p></div>';
    document.body.appendChild(wrap);
    const prevOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    POC.pop?.immersive?.(true);
    const stage = wrap.querySelector('.w2-sv-stage');
    let ui = 0, si = 0, data = null, paused = false, elapsed = 0, last = 0, raf = 0, held = false, holdT = 0, closed = false, vid = null, dur = 5000;
    const v = { close };
    viewer = v;
    function close() {
      if (closed) return; closed = true; cancelAnimationFrame(raf); vid?.pause();
      wrap.remove(); document.body.style.overflow = prevOverflow; POC.pop?.immersive?.(false); document.removeEventListener('keydown', onKey);
      viewer = null; loadRing();
    }
    const onKey = (e) => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') next(); else if (e.key === 'ArrowLeft') prev(); else if (e.key === ' ') { paused = !paused; e.preventDefault(); } };
    document.addEventListener('keydown', onKey);
    async function loadUser(i, fromEnd = false) {
      if (i < 0 || i >= names.length) { close(); return; }
      ui = i;
      try { data = await api('GET', '/api/stories/user/' + encodeURIComponent(names[i])); } catch (e) { data = { stories: [] }; }
      if (closed) return;
      if (!data.stories.length) { if (i + 1 < names.length) return loadUser(i + 1); close(); return; }
      si = fromEnd ? data.stories.length - 1 : Math.max(0, data.mine ? 0 : data.stories.findIndex((s) => !s.seen));
      if (si < 0) si = 0;
      show();
    }
    function next() { if (!data) return; if (si + 1 < data.stories.length) { si++; show(); } else loadUser(ui + 1); }
    function prev() { if (!data) return; if (si > 0) { si--; show(); } else if (ui > 0) loadUser(ui - 1, true); else { elapsed = 0; if (vid) vid.currentTime = 0; } }
    function overlayHtml(s) {
      return (s.overlay || []).map((o) => {
        const pos = `left:${o.x * 100}%;top:${o.y * 100}%`;
        if (o.t === 'text') return `<div class="st${o.bg ? ' bg' : ''}" style="${pos};color:${esc(o.color)};font-size:${Math.round(22 * (o.size || 1))}px">${esc(o.text)}</div>`;
        if (o.t === 'emoji') return `<div class="st" style="${pos};font-size:${Math.round(44 * (o.size || 1))}px">${esc(o.e)}</div>`;
        if (o.t === 'poll' && s.poll) return `<div class="st poll" style="${pos}">${POC.pollHtml ? POC.pollHtml(s.poll, { compact: true }) : ''}</div>`;
        return '';
      }).join('');
    }
    function show() {
      cancelAnimationFrame(raf); vid?.pause(); vid = null;
      const s = data.stories[si];
      dur = s.kind === 'video' ? (s.durationMs || 15000) : (s.durationMs || 5000);
      elapsed = 0; paused = false;
      const bars = data.stories.map((x, i) => `<span class="${i < si ? 'done' : ''}"><i></i></span>`).join('');
      const mineBar = data.mine ? `<div class="w2-sv-owner"><button type="button" data-viewers>👁 ${s.views || 0} ${s.views === 1 ? 'viewer' : 'viewers'}</button>
          <span class="text-xs opacity-80">${s.audience === 'close' ? '⭐ Close friends' : s.audience === 'subs' ? '💎 Subscribers' : 'Everyone'}${s.underReview ? ' · 🛡 Under review' : ''}</span><button type="button" data-del aria-label="Delete this story">🗑 Delete</button></div>`
        : `<div class="w2-sv-react" role="group" aria-label="React">${(data.reactions || []).map((e) => `<button type="button" data-react="${e}" aria-pressed="${s.myReaction === e}" aria-label="React ${e}">${e}</button>`).join('')}</div>
          ${data.canReply ? `<form class="w2-sv-reply"><input maxlength="500" placeholder="Reply to $${esc(data.user.username)}…" aria-label="Reply by message"><button class="soc-send">Send</button></form>`
            : '<p class="text-center text-xs text-white/80">Only friends can reply by message. React instead ✨</p>'}`;
      stage.innerHTML = `${s.kind === 'video' ? `<video class="w2-sv-media" src="${esc(s.media)}" playsinline autoplay preload="auto"></video>` : `<img class="w2-sv-media" src="${esc(s.media)}" alt="Story by $${esc(data.user.username)}">`}
        <div class="w2-sv-ov">${overlayHtml(s)}</div>
        <div class="w2-sv-top"><div class="w2-sv-bars" aria-hidden="true">${bars}</div>
          <div class="w2-sv-who"><a class="av" href="/u/${encodeURIComponent(data.user.username)}">${av(data.user)}</a><a href="/u/${encodeURIComponent(data.user.username)}" class="font-extrabold">${data.mine ? 'Your story' : '$' + esc(data.user.username)}</a>
            <span class="opacity-80">${ago(s.createdAt)}</span>${s.kind === 'video' ? '<button type="button" class="w2-sv-icon" data-mute aria-label="Sound">🔊</button>' : ''}<button type="button" class="w2-sv-x" aria-label="Close stories">×</button></div></div>
        ${s.audience === 'close' && !data.mine ? '<span class="w2-cf">⭐ Close friends</span>' : ''}${s.audience === 'subs' && !data.mine ? '<span class="w2-cf">💎 Subscribers</span>' : ''}
        <div class="w2-sv-tap l" data-prev aria-hidden="true"></div><div class="w2-sv-tap r" data-next aria-hidden="true"></div>
        <div class="w2-sv-bottom">${mineBar}</div>`;
      const barI = stage.querySelectorAll('.w2-sv-bars > span > i')[si];
      vid = stage.querySelector('video');
      if (vid) {
        vid.muted = sessionStorage.getItem('poc_story_mute') === '1';
        const mb = stage.querySelector('[data-mute]'); if (mb) mb.textContent = vid.muted ? '🔇' : '🔊';
        vid.play().catch(() => { vid.muted = true; if (mb) mb.textContent = '🔇'; vid.play().catch(() => {}); });
        vid.addEventListener('ended', next);
      }
      if (!data.mine) api('POST', `/api/stories/${s.id}/view`).then(() => { s.seen = true; }).catch(() => {});
      last = performance.now();
      const tick = (t) => {
        if (closed) return;
        const dt = t - last; last = t;
        if (!paused && !held) {
          if (vid && vid.duration && Number.isFinite(vid.duration)) { elapsed = vid.currentTime * 1000; dur = vid.duration * 1000; } else elapsed += dt;
        }
        if (barI) barI.style.transform = `scaleX(${Math.min(1, elapsed / dur)})`;
        if (!vid && elapsed >= dur) { next(); return; }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      bind(s);
    }
    function setHeld(on) { held = on; wrap.classList.toggle('w2-sv-paused', on); if (vid) { if (on) vid.pause(); else vid.play().catch(() => {}); } }
    function bind(s) {
      stage.querySelector('.w2-sv-x').addEventListener('click', close);
      stage.querySelector('[data-mute]')?.addEventListener('click', (e) => { vid.muted = !vid.muted; e.currentTarget.textContent = vid.muted ? '🔇' : '🔊'; sessionStorage.setItem('poc_story_mute', vid.muted ? '1' : '0'); });
      // Tap left / right; press and hold anywhere on the picture to pause.
      for (const el of stage.querySelectorAll('.w2-sv-tap')) {
        let down = 0;
        el.addEventListener('pointerdown', () => { down = Date.now(); clearTimeout(holdT); holdT = setTimeout(() => setHeld(true), 180); });
        el.addEventListener('pointerup', () => { clearTimeout(holdT); const wasHeld = held; setHeld(false); if (!wasHeld && Date.now() - down < 400) (el.dataset.next !== undefined ? next() : prev()); });
        el.addEventListener('pointerleave', () => { clearTimeout(holdT); if (held) setHeld(false); });
        el.addEventListener('contextmenu', (e) => e.preventDefault());
      }
      stage.querySelectorAll('[data-react]').forEach((b) => b.addEventListener('click', async () => {
        const e = b.dataset.react;
        try {
          await api('POST', `/api/stories/${s.id}/react`, { emoji: e }); s.myReaction = e;
          stage.querySelectorAll('[data-react]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          if (!reduced()) { const f = document.createElement('div'); f.className = 'w2-sv-flash'; f.textContent = e; stage.appendChild(f); setTimeout(() => f.remove(), 900); }
        } catch (err) { toast(err.message); }
      }));
      const form = stage.querySelector('.w2-sv-reply');
      if (form) {
        const inp = form.querySelector('input');
        inp.addEventListener('focus', () => { paused = true; vid?.pause(); });
        inp.addEventListener('blur', () => { paused = false; vid?.play().catch(() => {}); });
        form.addEventListener('submit', async (e) => {
          e.preventDefault(); const text = inp.value.trim(); if (!text) return;
          try { await api('POST', `/api/stories/${s.id}/reply`, { text }); inp.value = ''; inp.blur(); toast(`↩️ Sent to $${data.user.username}'s messages`); }
          catch (err) { if (!(err.data && POC.handleGate?.(err.data))) toast(err.message); }
        });
      }
      stage.querySelector('[data-viewers]')?.addEventListener('click', () => openViewers(s));
      stage.querySelector('[data-del]')?.addEventListener('click', async () => {
        paused = true;
        if (!confirm('Delete this story?')) { paused = false; return; }
        try { await api('DELETE', `/api/stories/${s.id}`); data.stories.splice(si, 1); if (!data.stories.length) { close(); return; } si = Math.min(si, data.stories.length - 1); show(); }
        catch (err) { toast(err.message); paused = false; }
      });
      document.addEventListener('poc:poll-voted', () => { paused = false; }, { once: true });
      stage.querySelector('.w2-sv-ov .poll')?.addEventListener('pointerdown', () => { paused = true; });
    }
    async function openViewers(s) {
      paused = true; vid?.pause();
      const sh = POC.sheet({ title: '👁 Viewers', label: 'Story viewers' });
      sh.wrap.style.zIndex = 140;
      sh.onClose = () => { paused = false; vid?.play().catch(() => {}); };
      sh.body.innerHTML = '<p class="text-center text-slate-400 py-8">Loading…</p>';
      try {
        const d = await api('GET', `/api/stories/${s.id}/viewers`);
        sh.head.querySelector('h2').textContent = `👁 ${d.count} ${d.count === 1 ? 'viewer' : 'viewers'}`;
        sh.body.innerHTML = d.viewers.length ? d.viewers.map((x) => `<a class="soc-n" href="/u/${encodeURIComponent(x.username)}"><span class="ic">${av(x)}</span>
            <span class="flex-1 min-w-0 text-sm"><b>$${esc(x.username)}</b><span class="block text-xs text-slate-400">${ago(x.at)} ago</span></span><span class="text-2xl">${esc(x.reaction || '')}</span></a>`).join('')
          : (POC.pop?.empty ? POC.pop.empty('👀', 'No viewers yet', 'Check back in a bit.') : '<p class="text-center py-8">No viewers yet.</p>');
      } catch (e) { sh.body.innerHTML = `<p class="text-center text-rose-300 py-8">${esc(e.message)}</p>`; }
    }
    loadUser(Math.max(0, start));
    return v;
  };

  // ---------- Close friends ----------
  POC.openCloseFriends = async (onDone) => {
    await waitSheet();
    const sh = POC.sheet({ title: '⭐ Close friends', label: 'Close friends' });
    sh.wrap.style.zIndex = 140;
    sh.body.innerHTML = '<p class="text-center text-slate-400 py-8">Loading…</p>';
    let d;
    try { d = await api('GET', '/api/close-friends'); } catch (e) { sh.body.innerHTML = `<p class="text-rose-300 p-4">${esc(e.message)}</p>`; return; }
    sh.body.innerHTML = `<p class="text-sm text-slate-300 px-1 pb-2">Only the people you pick see stories you share with ⭐ Close friends. Nobody is told when you add or remove them.</p>
      <input type="search" class="soc-input w-full mb-2" placeholder="Search" aria-label="Search people">
      ${d.people.length ? d.people.map((p) => `<label class="soc-n cursor-pointer" data-n="${esc(p.username.toLowerCase())}"><span class="ic">${av(p)}</span><span class="flex-1 text-sm font-bold">$${esc(p.username)}</span>
        <input type="checkbox" value="${esc(p.username)}" ${p.close ? 'checked' : ''} class="w-5 h-5 accent-emerald-400"></label>`).join('')
        : (POC.pop?.empty ? POC.pop.empty('⭐', 'Nobody to add yet', 'Friends and followers show up here.') : '')}`;
    sh.body.querySelector('input[type=search]').addEventListener('input', (e) => { const q = e.target.value.toLowerCase().replace(/^\$/, ''); sh.body.querySelectorAll('[data-n]').forEach((x) => x.classList.toggle('hidden', !!q && !x.dataset.n.includes(q))); });
    sh.foot.classList.remove('hidden');
    sh.foot.innerHTML = '<button type="button" class="soc-send w-full" data-save>Save</button>';
    sh.foot.querySelector('[data-save]').addEventListener('click', async () => {
      const usernames = [...sh.body.querySelectorAll('input[type=checkbox]:checked')].map((x) => x.value);
      try { const r = await api('PUT', '/api/close-friends', { usernames }); sh.close(); toast(`⭐ ${r.people.filter((x) => x.close).length} close friends`); onDone?.(); } catch (e) { toast(e.message); }
    });
  };

  // ---------- Composer ----------
  const EMOJIS = ['🔥', '😂', '😍', '✨', '💖', '🎉', '😎', '🙌', '💯', '🌅', '🎶', '👀'];
  const COLORS = ['#ffffff', '#ff6fb5', '#57d8ff', '#ffcf64', '#72e6a5', '#a78bfa', '#241438'];
  POC.openStoryComposer = async () => {
    await waitSheet();
    if (!POC.me) { POC.openAuth?.('signup'); return; }
    const sh = POC.sheet({ title: '⭕ New story', label: 'New story' });
    sh.wrap.style.zIndex = 135;
    let stream = null, mix = null, rec = null, chunks = [], recT = 0, recStart = 0, blob = null, kind = null, durationMs = null, mode = 'photo', audience = 'all';
    const stickers = [];
    const stop = () => { try { rec && rec.state === 'recording' && rec.stop(); } catch {} mix?.stop(); stream?.getTracks().forEach((t) => t.stop()); stream = null; clearInterval(recT); };
    sh.onClose = stop;
    sh.body.innerHTML = `<div class="w2-sc-stage" data-stage><video data-cam playsinline muted autoplay class="pop-mirror"></video><div class="w2-sv-ov" data-ov></div>
        <p data-camhelp class="hidden absolute inset-0 grid place-items-center p-4 text-center text-sm"></p></div>
      <div class="flex items-center justify-center gap-4 mt-3" data-capture>
        <button type="button" class="w2-chipbtn" data-upload>🖼 Upload</button>
        <button type="button" class="w2-shutter" data-shutter aria-label="Take a photo"></button>
        <button type="button" class="w2-chipbtn hidden" data-flip aria-label="Switch camera">🔄 Flip</button></div>
      <div class="flex justify-center mt-2" data-capture><div class="w2-seg" role="tablist"><button type="button" role="tab" data-mode="photo" aria-selected="true">📸 Photo</button><button type="button" role="tab" data-mode="video" aria-selected="false">🎥 Video · 15s</button></div></div>
      <div class="hidden space-y-3 mt-3" data-edit>
        <div class="w2-sc-tools"><button type="button" class="w2-chipbtn" data-tool="text">Aa Text</button><button type="button" class="w2-chipbtn" data-tool="emoji">😀 Emoji</button><button type="button" class="w2-chipbtn" data-tool="poll">📊 Poll</button><button type="button" class="w2-chipbtn" data-retake>↺ Retake</button></div>
        <div data-panel></div>
        <div class="flex items-center justify-between gap-2 flex-wrap"><div class="flex gap-2"><button type="button" class="w2-chipbtn" data-aud="all" aria-pressed="true">🌍 Everyone</button><button type="button" class="w2-chipbtn" data-aud="close" aria-pressed="false">⭐ Close friends</button>${POC.me?.fanSubs?.on ? '<button type="button" class="w2-chipbtn" data-aud="subs" aria-pressed="false">💎 Subscribers</button>' : ''}</div>
          <button type="button" class="text-xs underline text-slate-300" data-cf>Edit close friends</button></div>
        <p class="text-xs text-slate-400">Disappears after 24 hours. Drag stickers to move them.</p><p data-err class="text-sm text-rose-300"></p></div>
      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" class="hidden" data-file>`;
    sh.foot.classList.remove('hidden');
    sh.foot.innerHTML = '<button type="button" class="soc-send w-full" data-post disabled>Share to your story</button>';
    const $ = (sel) => sh.body.querySelector(sel);
    const stage = $('[data-stage]'), ov = $('[data-ov]'), cam = $('[data-cam]'), err = $('[data-err]'), postBtn = sh.foot.querySelector('[data-post]');
    const drawStickers = () => {
      ov.innerHTML = stickers.map((o, i) => {
        const pos = `left:${o.x * 100}%;top:${o.y * 100}%`;
        if (o.t === 'text') return `<div class="st${o.bg ? ' bg' : ''}" data-i="${i}" style="${pos};color:${o.color};font-size:${Math.round(22 * o.size)}px">${esc(o.text)}</div>`;
        if (o.t === 'emoji') return `<div class="st" data-i="${i}" style="${pos};font-size:${Math.round(44 * o.size)}px">${esc(o.e)}</div>`;
        return `<div class="st poll" data-i="${i}" style="${pos}">${POC.pollHtml({ id: 0, question: o.question, options: o.options.map((text) => ({ text })), canVote: false, endsAt: Date.now() + 864e5, mine: true }, { compact: true })}</div>`;
      }).join('');
      ov.querySelectorAll('[data-i]').forEach((el) => {
        el.addEventListener('pointerdown', (e) => {
          e.preventDefault(); el.setPointerCapture(e.pointerId);
          const r = stage.getBoundingClientRect(), o = stickers[+el.dataset.i];
          const move = (ev) => { o.x = Math.min(0.95, Math.max(0.05, (ev.clientX - r.left) / r.width)); o.y = Math.min(0.95, Math.max(0.05, (ev.clientY - r.top) / r.height)); el.style.left = o.x * 100 + '%'; el.style.top = o.y * 100 + '%'; };
          const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
          el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
        });
        el.addEventListener('dblclick', () => { stickers.splice(+el.dataset.i, 1); drawStickers(); });
      });
      sh.body.scrollTo?.({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }); // show the picture with the new sticker
    };
    async function startCam(facing = 'user') {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 720 }, height: { ideal: 1280 }, aspectRatio: { ideal: 9 / 16 } }, audio: true });
        cam.srcObject = stream; cam.play().catch(() => {});
        POC.Cam?.mirror(cam, stream.getVideoTracks()[0]);
        POC.Cam?.showFlip($('[data-flip]'), stream);
      } catch (e) {
        const h = $('[data-camhelp]');
        if (POC.Cam && navigator.mediaDevices?.getUserMedia) POC.Cam.help(h, e, () => startCam()); else { h.textContent = 'The live camera isn\'t available in this browser.'; h.classList.remove('hidden'); }
        // The phone's own camera app still works where the live camera can't (http, old or in-app browsers, access blocked).
        if (!h.querySelector('[data-native]')) {
          h.insertAdjacentHTML('beforeend', '<div class="mt-2"><button type="button" class="w2-chipbtn" data-native>📷 Use phone camera</button></div>');
          h.querySelector('[data-native]').addEventListener('click', () => {
            const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'user'); inp.className = 'hidden'; inp.dataset.nativeCapture = '1';
            sh.body.appendChild(inp);
            inp.addEventListener('change', () => { const f = inp.files[0]; inp.remove(); if (!f) return; if (f.size > 5 * 1024 * 1024) { toast('Story photos must be under 5 MB.'); return; } blob = f; kind = 'photo'; durationMs = null; h.classList.add('hidden'); showPreview(URL.createObjectURL(f)); });
            inp.click();
          });
        }
      }
    }
    sh.body.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      mode = b.dataset.mode; sh.body.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      $('[data-shutter]').setAttribute('aria-label', mode === 'photo' ? 'Take a photo' : 'Record a video');
    }));
    // (e.currentTarget is null after an await, so the button is held in a const: re-enabling it used to throw and leave it dead)
    $('[data-flip]').addEventListener('click', async () => {
      const btn = $('[data-flip]');
      if (!stream || !POC.Cam || btn.disabled) return;
      await POC.Cam.flip({ button: btn, stream, video: cam, base: { width: { ideal: 720 }, height: { ideal: 1280 } }, notify: toast,
        onTrack: (track) => mix?.setSource(track) });
    });
    const showPreview = (url) => {
      stage.querySelectorAll('[data-prev]').forEach((x) => x.remove());
      cam.classList.add('hidden');
      stage.insertAdjacentHTML('afterbegin', kind === 'video' ? `<video data-prev src="${url}" playsinline autoplay loop muted></video>` : `<img data-prev src="${url}" alt="Your story">`);
      sh.body.querySelectorAll('[data-capture]').forEach((x) => x.classList.add('hidden'));
      $('[data-edit]').classList.remove('hidden'); postBtn.disabled = false;
      stream?.getTracks().forEach((t) => t.stop()); stream = null; mix?.stop(); mix = null;
    };
    function snap() {
      const w = 720, h = 1280, c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); const vw = cam.videoWidth || w, vh = cam.videoHeight || h; const sc = Math.max(w / vw, h / vh);
      // The selfie preview is mirrored, but the saved photo is not (the way Instagram saves it), so text reads right.
      ctx.drawImage(cam, (w - vw * sc) / 2, (h - vh * sc) / 2, vw * sc, vh * sc);
      c.toBlob((b) => { blob = b; kind = 'photo'; durationMs = null; showPreview(URL.createObjectURL(b)); }, 'image/jpeg', 0.88);
    }
    function record() {
      const sh2 = $('[data-shutter]');
      if (rec && rec.state === 'recording') { rec.stop(); return; }
      if (!stream) return;
      const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
      const type = types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
      let recStream = stream;
      if (POC.Cam && HTMLCanvasElement.prototype.captureStream) { mix = new POC.Cam.Mixer({ width: 720, height: 1280, fps: 30, audio: stream.getAudioTracks()[0] || null }); mix.setSource(stream.getVideoTracks()[0]); recStream = mix.stream; }
      chunks = []; rec = new MediaRecorder(recStream, { mimeType: type || undefined, videoBitsPerSecond: 1_500_000 });
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        clearInterval(recT); sh2.classList.remove('rec'); stage.querySelector('.w2-rec-time')?.remove();
        durationMs = Math.min(15000, Date.now() - recStart);
        blob = new Blob(chunks, { type: (rec.mimeType || 'video/webm').split(';')[0] }); kind = 'video';
        showPreview(URL.createObjectURL(blob));
      };
      rec.start(500); recStart = Date.now(); sh2.classList.add('rec'); sh2.setAttribute('aria-label', 'Stop recording');
      stage.insertAdjacentHTML('beforeend', '<span class="w2-rec-time">● 0:00 / 0:15</span>');
      recT = setInterval(() => { const t = (Date.now() - recStart) / 1000; const el = stage.querySelector('.w2-rec-time'); if (el) el.textContent = `● 0:${String(Math.floor(t)).padStart(2, '0')} / 0:15`; if (t >= 15) rec.state === 'recording' && rec.stop(); }, 250);
    }
    $('[data-shutter]').addEventListener('click', () => (mode === 'photo' ? snap() : record()));
    $('[data-upload]').addEventListener('click', () => $('[data-file]').click());
    $('[data-file]').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const isVideo = f.type.startsWith('video/');
      if (!isVideo && f.size > 5 * 1024 * 1024) { toast('Story photos must be under 5 MB.'); return; }
      if (isVideo && f.size > 8 * 1024 * 1024) { toast('Story videos must be under 8 MB (about 15 seconds).'); return; }
      if (isVideo) {
        const ms = await new Promise((res) => { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => res(Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : null); v.onerror = () => res(null); v.src = URL.createObjectURL(f); });
        if (ms && ms > 15500) { toast('Story videos can be up to 15 seconds. Trim it first.'); return; }
        durationMs = ms;
      } else durationMs = null;
      blob = f; kind = isVideo ? 'video' : 'photo'; showPreview(URL.createObjectURL(f));
    });
    $('[data-retake]').addEventListener('click', () => {
      stage.querySelectorAll('[data-prev]').forEach((x) => x.remove()); cam.classList.remove('hidden'); blob = null; postBtn.disabled = true;
      sh.body.querySelectorAll('[data-capture]').forEach((x) => x.classList.remove('hidden')); $('[data-edit]').classList.add('hidden'); $('[data-shutter]').setAttribute('aria-label', mode === 'photo' ? 'Take a photo' : 'Record a video');
      startCam();
    });
    const panel = $('[data-panel]');
    sh.body.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => {
      const t = b.dataset.tool;
      if (t === 'emoji') { panel.innerHTML = `<div class="flex flex-wrap gap-2 justify-center">${EMOJIS.map((e) => `<button type="button" class="text-3xl" data-e="${e}" aria-label="Add ${e}">${e}</button>`).join('')}</div>`;
        panel.querySelectorAll('[data-e]').forEach((x) => x.addEventListener('click', () => { stickers.push({ t: 'emoji', e: x.dataset.e, x: 0.3 + Math.random() * 0.4, y: 0.3 + Math.random() * 0.3, size: 1.4 }); drawStickers(); panel.innerHTML = ''; })); }
      if (t === 'text') {
        let color = '#ffffff', bg = true;
        panel.innerHTML = `<form class="space-y-2"><input class="soc-input w-full" maxlength="80" placeholder="Type something" aria-label="Sticker text">
          <div class="flex items-center gap-2 flex-wrap">${COLORS.map((c) => `<button type="button" data-c="${c}" aria-label="Color ${c}" class="w-7 h-7 rounded-full border-2 border-white/40" style="background:${c}"></button>`).join('')}
          <button type="button" class="w2-chipbtn" data-bg aria-pressed="true">Background</button><button class="soc-send ml-auto">Add</button></div></form>`;
        panel.querySelectorAll('[data-c]').forEach((x) => x.addEventListener('click', () => { color = x.dataset.c; panel.querySelectorAll('[data-c]').forEach((y) => y.style.outline = y === x ? '3px solid #ffcf64' : ''); }));
        panel.querySelector('[data-bg]').addEventListener('click', (e) => { bg = !bg; e.currentTarget.setAttribute('aria-pressed', String(bg)); });
        panel.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); const text = panel.querySelector('input').value.trim(); if (!text) return; stickers.push({ t: 'text', text, color, bg, x: 0.5, y: 0.25 + 0.1 * (stickers.length % 4), size: 1.1 }); drawStickers(); panel.innerHTML = ''; });
        panel.querySelector('input').focus();
      }
      if (t === 'poll') {
        if (stickers.some((x) => x.t === 'poll')) { toast('One poll per story.'); return; }
        panel.innerHTML = `<form class="space-y-2"><input class="soc-input w-full" maxlength="120" placeholder="Ask a question" aria-label="Poll question" data-q>
          ${[0, 1, 2, 3].map((i) => `<input class="soc-input w-full" maxlength="40" placeholder="Option ${i + 1}${i > 1 ? ' (optional)' : ''}" aria-label="Option ${i + 1}" data-o>`).join('')}
          <button class="soc-send w-full">Add poll</button></form>`;
        panel.querySelector('form').addEventListener('submit', (e) => {
          e.preventDefault();
          const question = panel.querySelector('[data-q]').value.trim(), options = [...panel.querySelectorAll('[data-o]')].map((x) => x.value.trim()).filter(Boolean);
          if (!question || options.length < 2) { toast('Ask a question and give at least 2 options.'); return; }
          stickers.push({ t: 'poll', question, options, x: 0.5, y: 0.62 }); drawStickers(); panel.innerHTML = '';
        });
      }
    }));
    sh.body.querySelectorAll('[data-aud]').forEach((b) => b.addEventListener('click', () => { audience = b.dataset.aud; sh.body.querySelectorAll('[data-aud]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }));
    $('[data-cf]').addEventListener('click', () => POC.openCloseFriends());
    postBtn.addEventListener('click', async () => {
      if (!blob) return;
      postBtn.disabled = true; postBtn.textContent = 'Sharing…'; err.textContent = '';
      try {
        const overlay = stickers.map((o) => (o.t === 'poll' ? { t: 'poll', question: o.question, options: o.options, x: o.x, y: o.y } : o));
        postBtn.textContent = 'Checking…'; // wave 3: the nudity check runs in the page first (wave3-ui.js)
        const st = await api('POST', '/api/stories', blob, { 'Content-Type': blob.type || (kind === 'video' ? 'video/webm' : 'image/jpeg'), 'X-Overlay': encodeURIComponent(JSON.stringify(overlay)), 'X-Audience': audience,
          ...(durationMs ? { 'X-Duration': String(durationMs / 1000) } : {}) });
        sh.close(); POC.fx?.cheer?.(st && st.underReview ? '🛡 Sent for a quick review' : '⭕ Added to your story'); loadRing();
      } catch (e) { err.textContent = e.message; postBtn.disabled = false; postBtn.textContent = 'Share to your story'; }
    });
    startCam();
  };

  // ---------- Profile avatar ring ----------
  async function profileRing() {
    const m = /^\/u\/([^/]+)/.exec(location.pathname); if (!m) return;
    const name = decodeURIComponent(m[1]);
    for (let i = 0; i < 50 && !document.querySelector('#p-page:not(.hidden) #p-avatar'); i++) await new Promise((r) => setTimeout(r, 100));
    const el = document.getElementById('p-avatar'); if (!el || el.dataset.w2) return;
    const d = await api('GET', `/api/users/${encodeURIComponent(name)}/story-ring`).catch(() => ({}));
    if (!d.ring) return;
    el.dataset.w2 = '1'; el.classList.add('w2-has-story'); if (d.ring.hasUnseen) el.classList.add('w2-unseen');
    el.setAttribute('role', 'button'); el.setAttribute('tabindex', '0'); el.setAttribute('aria-label', `Watch $${name}'s story`);
    const open = () => POC.openStories([name], 0);
    el.addEventListener('click', open); el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  }

  function ready() {
    mountRing(); profileRing();
    const q = new URLSearchParams(location.search).get('story');
    if (q) setTimeout(() => POC.openStories([q], 0), 400);
  }
  document.addEventListener('poc:me', () => { if (ringBox && !ringData) loadRing(); else drawRing(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
