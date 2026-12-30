// Pass or Cash: group room call (/rooms/:id). Full-mesh WebRTC: every person connects to every other
// person (at most 5 connections), signaling relayed by the server only inside the room.
window.POC = window.POC || {};
window.POC.iceServers = window.POC.iceServers || (async () => {
  for (const url of ['/api/turn', '/api/ice']) {
    try { const r = await fetch(url, { cache: 'no-store' }); if (r.ok) { const d = await r.json(); if (Array.isArray(d.iceServers) && d.iceServers.length) return d.iceServers; } } catch {}
  }
  return [{ urls: 'stun:stun.l.google.com:19302' }];
});
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const roomId = parseInt(location.pathname.split('/')[2], 10) || 0;
  const api = async (method, path, body) => {
    const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status, data });
    return data;
  };
  const toast = (t, ok = true) => (POC.toast ? POC.toast(t, ok) : alert(t));
  const avatarHtml = (u, cls) => u.avatarUrl
    ? `<img src="${esc(u.avatarUrl)}" alt="" class="${cls} rounded-full object-cover">`
    : `<span class="${cls} rounded-full bg-dark-700 grid place-items-center">${esc(u.avatar || '🙂')}</span>`;

  let info = null, ws = null, localStream = null, iceServers = null, myId = null, isHost = false, inCall = false, leaving = false;
  let micOn = true, camOn = true, maxPeople = 6, isPublic = false, locked = false;
  const peers = new Map(); // clientId -> { info, pc, tile, polite, initiator, makingOffer, ignoreOffer }

  function send(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }
  function status(text) { $('call-status').textContent = text || ''; }
  function pjMsg(text) { const el = $('pj-msg'); el.textContent = text || ''; el.classList.toggle('hidden', !text); }

  // ---------- pre-join ----------
  async function loadInfo() {
    try {
      info = await api('GET', `/api/rooms/${roomId}`);
      maxPeople = info.max || 6;
      document.title = `${info.name} · Pass or Cash`;
      $('pj-name').textContent = info.name;
      $('pj-host').textContent = `Hosted by $${info.host.username}`;
      isPublic = info.kind === 'public'; locked = !!info.locked;
      $('pj-kind').textContent = isPublic ? `Public room · ${info.regionName} · ${info.label}${locked ? ' · locked' : ''}` : 'Group room · invite-only';
      $('pj-safety').classList.toggle('hidden', !isPublic);
      $('pj-live').innerHTML = info.live.length
        ? info.live.map((u) => `<span class="flex items-center gap-1 bg-dark-900 rounded-full pl-1 pr-3 py-1">${avatarHtml(u, 'w-6 h-6 text-sm')}$${esc(u.username)}</span>`).join('') + `<span class="text-emerald-300 self-center">${info.live.length}/${maxPeople} in now</span>`
        : '<span class="text-slate-500">Nobody is in yet.</span>';
      const full = info.live.length >= maxPeople && !info.live.some((u) => u.username === POC.me?.username);
      const btn = $('join-call');
      btn.classList.remove('hidden');
      btn.disabled = full;
      btn.textContent = full ? `Room is full (${maxPeople}/${maxPeople})` : 'Join call';
      pjMsg(info.member ? '' : 'Group rooms are for members. Join to get in.');
      if (info.member && isPublic && locked && !info.isHost && !info.live.some((u) => u.username === POC.me?.username)) { btn.disabled = true; btn.textContent = 'Room is locked'; }
    } catch (e) {
      $('pj-name').textContent = 'Group room';
      if (e.status === 401 || e.status === 503) { pjMsg('Log in to join this room.'); POC.openAuth?.('login'); }
      else pjMsg(e.message);
    }
  }

  const VIDEO = { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24, max: 30 } };
  async function getMedia() {
    const video = { ...VIDEO, facingMode: 'user' };
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    let firstErr = null;
    try { return await navigator.mediaDevices.getUserMedia({ video, audio }); } catch (e) { firstErr = e; }
    try { const s = await navigator.mediaDevices.getUserMedia({ audio }); toast(firstErr?.name === 'NotAllowedError' ? 'Camera is blocked, so you joined with audio only. Allow the camera for this site and rejoin to be seen.' : 'No camera found. You joined with audio only.', false); return s; } catch {}
    if (firstErr && POC.Cam) POC.Cam.help($('pj-cam-help'), firstErr);
    toast(firstErr?.name === 'NotAllowedError' ? 'Camera and microphone are blocked. You can still watch and listen.' : 'No camera or microphone. You can still watch and listen.', false);
    return new MediaStream();
  }

  async function join() {
    if (localStorage.getItem('poc_age_ok') !== '1') { $('age-gate')?.classList.remove('hidden'); return; }
    if (POC.accounts && !POC.me) { POC.openAuth?.('login'); return; }
    if (POC.needsMembership?.()) { POC.showJoin?.(); return; }
    const btn = $('join-call');
    btn.disabled = true; btn.textContent = 'Starting camera...';
    localStream = await getMedia();
    micOn = localStream.getAudioTracks().length > 0;
    camOn = localStream.getVideoTracks().length > 0;
    iceServers = await POC.iceServers();
    btn.textContent = 'Joining...';
    leaving = false;
    connect();
  }

  // ---------- socket ----------
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => send({ type: 'room-join', room: roomId });
    ws.onclose = () => {
      if (leaving || !localStream) return;
      // Dropped connection: tear down peers and rejoin; the others reconnect to us when we come back.
      for (const id of [...peers.keys()]) removePeer(id);
      status('Reconnecting...');
      setTimeout(() => { if (!leaving && localStream) connect(); }, 2000);
    };
    ws.onmessage = (e) => {
      let msg; try { msg = JSON.parse(e.data); } catch { return; }
      switch (msg.type) {
        case 'room-joined': onJoined(msg); break;
        case 'room-peer-joined': addPeer(msg.peer, false); layout(); applyQuality(); break;
        case 'room-peer-left': removePeer(msg.id); layout(); applyQuality(); break;
        case 'room-signal': onSignal(msg.from, msg.data); break;
        case 'room-peer-media': { const p = peers.get(msg.id); if (p) { p.info.mic = msg.mic; p.info.cam = msg.cam; drawBadges(p.tile, p.info); } break; }
        case 'room-report-received': toast(`Reported $${msg.username}. You won't see or hear each other in rooms${isPublic ? ', and they can\'t join rooms you host' : ''}.`); break;
        case 'room-full': finish(`This room is full (${msg.max} people). Try again when someone leaves.`, true); break;
        case 'room-error': finish(msg.error || 'Could not join this room.', true); break;
        case 'room-removed': finish('The host removed you from this room.'); break;
        case 'room-auto-removed': finish('You were removed from this room after reports from other people in it.'); break;
        case 'room-locked': locked = !!msg.locked; setLockBtn(); toast(locked ? 'Room locked. No new people can join.' : 'Room unlocked. New people can join.'); break;
        case 'room-ended': finish('The host ended this room.'); break;
        case 'room-replaced': finish('You joined this room from another tab or device.'); break;
        case 'join-required': finish('Group rooms are for members.', true); POC.showJoin?.(); break;
        case 'login-required': finish('Please log in to join.', true); POC.openAuth?.('login'); break;
        case 'removed': finish('You were removed after multiple reports.'); break;
        case 'tokens-received': POC.refresh?.(); break;
      }
    };
  }

  function onJoined(msg) {
    myId = msg.you; isHost = msg.isHost; maxPeople = msg.max || maxPeople; inCall = true;
    $('prejoin').classList.add('hidden'); $('ended').classList.add('hidden');
    $('call').classList.remove('hidden'); $('call').classList.add('flex');
    document.querySelector('footer')?.classList.add('hidden');
    $('call-name').textContent = msg.room.name;
    isPublic = msg.room.kind === 'public'; locked = !!msg.room.locked;
    $('btn-invite').classList.toggle('hidden', !isHost || isPublic);
    $('btn-lock').classList.toggle('hidden', !isHost || !isPublic);
    $('call-safety').classList.toggle('hidden', !isPublic);
    setLockBtn();
    $('btn-end').classList.toggle('hidden', !isHost);
    status('');
    POC.pop?.immersive(true);
    if (!$('tile-me')) {
      const me = { ...(msg.self || { username: POC.me?.username || 'You' }), mic: micOn, cam: camOn, host: isHost };
      const t = makeTile('me', me, true);
      t.querySelector('video').srcObject = localStream;
      t.querySelector('video').muted = true;
      POC.Cam?.mirror(t.querySelector('video'), localStream.getVideoTracks()[0]);
      $('call-grid').appendChild(t);
    }
    setButtons();
    send({ type: 'room-media', mic: micOn, cam: camOn });
    // We just arrived: we call everyone already here.
    for (const p of msg.peers) addPeer(p, true);
    layout(); applyQuality();
  }

  // ---------- tiles ----------
  function makeTile(id, u, isMe) {
    const t = document.createElement('div');
    t.className = 'tile' + (isMe ? ' me' : '');
    t.id = 'tile-' + id;
    t.innerHTML = `<video autoplay playsinline></video>
      <div class="tile-off absolute inset-0 hidden grid place-items-center bg-dark-900">${avatarHtml(u, 'w-20 h-20 sm:w-24 sm:h-24 text-5xl')}</div>
      <div class="absolute left-2 bottom-2 right-12 flex items-center gap-2 min-w-0">
        <span class="flex items-center gap-1.5 bg-black/55 rounded-full pl-1 pr-2.5 py-0.5 text-sm min-w-0">${avatarHtml(u, 'w-5 h-5 text-xs shrink-0')}
        <span class="truncate">${isMe ? 'You' : '$' + esc(u.username)}</span><span class="host-badge hidden text-[10px] font-bold text-amber-200">HOST</span><span class="mic-off hidden" title="Muted">🔇</span></span>
      </div>
      <div class="tile-state absolute top-2 left-2 text-xs bg-black/55 rounded-full px-2 py-0.5 hidden"></div>
      ${isMe ? '' : `<button class="tile-menu-btn absolute top-2 right-2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75" aria-label="Options">⋯</button>
      <div class="tile-menu hidden absolute top-11 right-2 z-10 bg-dark-800 border border-dark-700 rounded-xl text-sm overflow-hidden shadow-2xl">
        <a href="/u/${encodeURIComponent(u.username)}" target="_blank" rel="noopener" class="block px-4 py-2 hover:bg-dark-700">View profile</a>
        <button data-act="report" class="block w-full text-left px-4 py-2 hover:bg-dark-700 text-rose-300">Report</button>
        <button data-act="remove" class="host-only hidden block w-full text-left px-4 py-2 hover:bg-dark-700">Remove from room</button>
      </div>`}`;
    if (!isMe) {
      const menu = t.querySelector('.tile-menu');
      t.querySelector('.tile-menu-btn').addEventListener('click', (e) => { e.stopPropagation(); menu.querySelector('.host-only').classList.toggle('hidden', !isHost); menu.classList.toggle('hidden'); });
      menu.querySelector('[data-act="report"]').addEventListener('click', () => { menu.classList.add('hidden'); report(id); });
      menu.querySelector('[data-act="remove"]').addEventListener('click', () => { menu.classList.add('hidden'); removeFromRoom(id); });
    }
    drawBadges(t, u);
    return t;
  }
  function drawBadges(t, u) {
    if (!t) return;
    t.querySelector('.mic-off').classList.toggle('hidden', u.mic !== false);
    t.querySelector('.host-badge').classList.toggle('hidden', !u.host);
    t.querySelector('.tile-off').classList.toggle('hidden', u.cam !== false);
  }
  document.addEventListener('click', () => document.querySelectorAll('.tile-menu').forEach((m) => m.classList.add('hidden')));

  // 1 → 1 column, 2 → side by side (stacked on a phone held upright), 3-4 → 2x2, 5-6 → 3x2 (2x3 on a phone).
  function layout() {
    const grid = $('call-grid');
    const n = grid.children.length;
    const narrow = window.innerWidth < 640 || window.innerHeight > window.innerWidth;
    const cols = n <= 1 ? 1 : n === 2 ? (narrow ? 1 : 2) : n <= 4 ? 2 : (narrow ? 2 : 3);
    grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    grid.style.gridTemplateRows = `repeat(${Math.ceil(n / cols)}, minmax(0, 1fr))`;
    $('call-count').textContent = inCall ? `· ${n}/${maxPeople}` : '';
  }
  window.addEventListener('resize', () => { if (inCall) layout(); });

  // ---------- peers (perfect negotiation per pair; the newcomer makes the offers) ----------
  function addPeer(p, initiator) {
    if (!p || p.id === myId) return;
    if (peers.has(p.id)) removePeer(p.id);
    const tile = makeTile(p.id, p, false);
    $('call-grid').appendChild(tile);
    const pc = new RTCPeerConnection({ iceServers });
    const peer = { info: p, pc, tile, initiator, polite: String(myId) > String(p.id), makingOffer: false, ignoreOffer: false };
    peers.set(p.id, peer);
    const tracks = localStream.getTracks();
    tracks.forEach((t) => pc.addTrack(t, localStream));
    if (initiator) {
      if (!localStream.getAudioTracks().length) pc.addTransceiver('audio', { direction: 'recvonly' });
      if (!localStream.getVideoTracks().length) pc.addTransceiver('video', { direction: 'recvonly' });
    }
    const video = tile.querySelector('video');
    pc.ontrack = (e) => {
      const stream = e.streams[0] || (video.srcObject instanceof MediaStream ? video.srcObject : new MediaStream());
      if (!e.streams[0]) stream.addTrack(e.track);
      if (video.srcObject !== stream) video.srcObject = stream;
      video.play?.().catch(() => {});
    };
    pc.onicecandidate = (e) => { if (e.candidate) send({ type: 'room-signal', to: p.id, data: { candidate: e.candidate } }); };
    pc.onnegotiationneeded = async () => {
      if (!peer.initiator) return;
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        send({ type: 'room-signal', to: p.id, data: { description: pc.localDescription } });
      } catch (err) { console.error(err); } finally { peer.makingOffer = false; }
    };
    pc.onconnectionstatechange = () => {
      const st = tile.querySelector('.tile-state');
      const s = pc.connectionState;
      st.classList.toggle('hidden', s === 'connected');
      st.textContent = s === 'failed' ? 'Connection lost' : s === 'disconnected' ? 'Reconnecting…' : 'Connecting…';
      if (s === 'connected') applyQuality();
      if (s === 'failed' && peer.initiator) pc.restartIce?.();
    };
    tile.querySelector('.tile-state').classList.remove('hidden');
    tile.querySelector('.tile-state').textContent = 'Connecting…';
  }
  function removePeer(id) {
    const p = peers.get(id);
    if (!p) return;
    peers.delete(id);
    p.pc.ontrack = p.pc.onicecandidate = p.pc.onnegotiationneeded = p.pc.onconnectionstatechange = null;
    try { p.pc.close(); } catch {}
    p.tile.remove();
  }
  async function onSignal(from, { description, candidate } = {}) {
    const p = peers.get(from);
    if (!p) return;
    const pc = p.pc;
    try {
      if (description) {
        const collision = description.type === 'offer' && (p.makingOffer || pc.signalingState !== 'stable');
        p.ignoreOffer = !p.polite && collision;
        if (p.ignoreOffer) return;
        await pc.setRemoteDescription(description);
        if (description.type === 'offer') {
          await pc.setLocalDescription();
          send({ type: 'room-signal', to: from, data: { description: pc.localDescription } });
        }
      } else if (candidate) {
        await pc.addIceCandidate(candidate).catch((err) => { if (!p.ignoreOffer) console.warn(err); });
      }
    } catch (err) { console.error(err); }
  }

  // Mesh bandwidth: with more than 2 people each upload is capped to ~640x360 at ~400 kbps per person.
  let lastBig = null;
  function applyQuality() {
    const n = peers.size + 1;
    const big = n <= 2;
    const vt = localStream?.getVideoTracks()[0];
    if (vt && lastBig !== big) {
      lastBig = big;
      vt.applyConstraints(big ? { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 } }
        : { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20 } }).catch(() => {});
    }
    for (const p of peers.values()) {
      for (const sender of p.pc.getSenders()) {
        if (!sender.track) continue;
        const params = sender.getParameters();
        if (!params.encodings || !params.encodings.length) continue; // not negotiated yet; re-applied once connected
        const enc = params.encodings[0];
        if (sender.track.kind === 'video') {
          const h = sender.track.getSettings?.().height || 540;
          enc.maxBitrate = big ? 1200000 : 400000;
          enc.scaleResolutionDownBy = big ? 1 : Math.max(1, h / 360);
          enc.maxFramerate = big ? 30 : 20;
        } else {
          enc.maxBitrate = big ? 64000 : 40000;
        }
        sender.setParameters(params).catch(() => {});
      }
    }
  }

  // ---------- controls ----------
  function setButtons() {
    const mic = $('btn-mic'), cam = $('btn-cam');
    const hasMic = !!localStream?.getAudioTracks().length, hasCam = !!localStream?.getVideoTracks().length;
    mic.classList.toggle('off', !micOn); mic.textContent = micOn ? '🎙️' : '🔇'; mic.disabled = !hasMic;
    mic.title = mic.ariaLabel = micOn ? 'Mute microphone' : 'Unmute microphone';
    cam.classList.toggle('off', !camOn); cam.textContent = camOn ? '📷' : '🚫'; cam.disabled = !hasCam;
    cam.title = cam.ariaLabel = camOn ? 'Turn camera off' : 'Turn camera on';
    if (hasCam && POC.Cam) POC.Cam.canSwitch().then((ok) => $('btn-flip').classList.toggle('hidden', !ok)); else $('btn-flip').classList.add('hidden');
    const me = $('tile-me');
    if (me) drawBadges(me, { mic: micOn, cam: camOn, host: isHost });
  }
  $('btn-mic').addEventListener('click', () => {
    micOn = !micOn;
    localStream?.getAudioTracks().forEach((t) => { t.enabled = micOn; });
    setButtons(); send({ type: 'room-media', mic: micOn, cam: camOn });
  });
  $('btn-cam').addEventListener('click', () => {
    camOn = !camOn;
    localStream?.getVideoTracks().forEach((t) => { t.enabled = camOn; });
    setButtons(); send({ type: 'room-media', mic: micOn, cam: camOn });
  });
  // Switch camera (front/back on phones, next camera on computers): swapped into every peer with replaceTrack.
  $('btn-flip').addEventListener('click', async () => {
    const b = $('btn-flip');
    if (!localStream?.getVideoTracks().length || b.disabled) return;
    b.disabled = true;
    try {
      const senders = [...peers.values()].flatMap((p) => p.pc.getSenders());
      const { track } = await POC.Cam.switchCamera({ stream: localStream, senders, base: lastBig === false ? { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20 } } : VIDEO });
      const v = $('tile-me')?.querySelector('video');
      if (v) { v.srcObject = null; v.srcObject = localStream; POC.Cam.mirror(v, track); }
      applyQuality();
    } catch (e) { toast(POC.Cam.explain(e), false); }
    finally { b.disabled = false; }
  });
  POC.roomCall = { state: () => ({ peers: [...peers.values()].map((p) => ({ state: p.pc.connectionState, senders: p.pc.getSenders().map((s) => s.track && s.track.id) })), local: localStream && localStream.getVideoTracks().map((t) => t.id) }) };
  $('btn-leave').addEventListener('click', () => { send({ type: 'room-leave' }); finish('You left the room.'); });
  $('btn-end').addEventListener('click', async () => {
    if (!confirm('End this room for everyone?')) return;
    try { await api('POST', `/api/rooms/${roomId}/end`); } catch (e) { toast(e.message, false); }
  });
  function setLockBtn() {
    const b = $('btn-lock');
    b.textContent = locked ? '🔒' : '🔓';
    b.classList.toggle('off', locked);
    b.title = b.ariaLabel = locked ? 'Unlock room (let new people join)' : 'Lock room (no new joins)';
  }
  $('btn-lock').addEventListener('click', async () => {
    try { const r = await api('POST', `/api/rooms/${roomId}/lock`, { locked: !locked }); locked = r.locked; setLockBtn(); } catch (e) { toast(e.message, false); }
  });
  function report(id) {
    const p = peers.get(id);
    if (!p) return;
    const reason = prompt(`Why are you reporting $${p.info.username}? (nudity, harassment, underage, spam, other)`);
    if (reason === null) return;
    send({ type: 'room-report', target: id, reason });
  }
  async function removeFromRoom(id) {
    const p = peers.get(id);
    if (!p || !isHost || !confirm(isPublic ? `Remove $${p.info.username} from this room? They won't be able to rejoin it.` : `Remove $${p.info.username} from this room? Their invite is cancelled too.`)) return;
    try { await api('POST', `/api/rooms/${roomId}/remove`, { username: p.info.username }); } catch (e) { toast(e.message, false); }
  }

  // Invite more friends (host).
  $('btn-invite').addEventListener('click', async () => {
    let d;
    try { d = await api('GET', `/api/rooms/${roomId}`); } catch (e) { toast(e.message, false); return; }
    const invited = new Set((d.invited || []).map((u) => u.username.toLowerCase()));
    let m = $('invite-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'invite-modal';
      m.className = 'fixed inset-0 z-[96] bg-dark-900/90 backdrop-blur flex items-center justify-center p-6';
      document.body.appendChild(m);
    }
    const friends = d.friends || [];
    m.innerHTML = `<div class="max-w-sm w-full bg-dark-800 border border-dark-700 rounded-2xl p-5 shadow-2xl space-y-3 max-h-[80vh] overflow-y-auto">
      <div class="flex justify-between items-center"><h2 class="text-xl font-bold">Invite friends</h2><button data-x class="text-slate-400 hover:text-white text-xl">×</button></div>
      ${friends.length ? `<ul class="divide-y divide-dark-700">${friends.map((f) => `<li class="flex items-center justify-between gap-2 py-2"><span class="flex items-center gap-2 min-w-0">${avatarHtml(f, 'w-8 h-8 text-lg')}<span class="truncate">$${esc(f.username)}</span></span>
        ${invited.has(f.username.toLowerCase()) ? '<span class="text-xs text-emerald-300">Invited ✓</span>' : `<button data-inv="${esc(f.username)}" class="text-xs px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-semibold">Invite</button>`}</li>`).join('')}</ul>`
        : '<p class="text-sm text-slate-400">You have no friends to invite yet.</p>'}</div>`;
    m.classList.remove('hidden');
    m.querySelector('[data-x]').addEventListener('click', () => m.classList.add('hidden'));
    m.querySelectorAll('[data-inv]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await api('POST', `/api/rooms/${roomId}/invite`, { usernames: [b.dataset.inv] }); b.outerHTML = '<span class="text-xs text-emerald-300">Invited ✓</span>'; }
      catch (e) { toast(e.message, false); b.disabled = false; }
    }));
  });

  function finish(text, backToPrejoin) {
    leaving = true; inCall = false;
    for (const id of [...peers.keys()]) removePeer(id);
    $('tile-me')?.remove();
    localStream?.getTracks().forEach((t) => t.stop());
    localStream = null;
    try { ws?.close(); } catch {}
    ws = null; lastBig = null;
    $('call').classList.add('hidden'); $('call').classList.remove('flex');
    POC.pop?.immersive(false);
    document.querySelector('footer')?.classList.remove('hidden');
    $('invite-modal')?.classList.add('hidden');
    if (backToPrejoin) {
      $('prejoin').classList.remove('hidden');
      loadInfo().then(() => pjMsg(text));
    } else {
      $('prejoin').classList.add('hidden');
      $('ended-msg').textContent = text;
      $('ended').classList.remove('hidden');
    }
  }

  $('join-call').addEventListener('click', join);
  window.addEventListener('pagehide', () => { if (inCall) send({ type: 'room-leave' }); });
  if (!roomId) { pjMsg('Room not found.'); return; }
  const start = () => (POC.accounts && POC.me === null && !start.tried ? (start.tried = true, setTimeout(start, 700)) : loadInfo());
  setTimeout(start, 300);
})();
