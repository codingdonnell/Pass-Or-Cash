// Pass or Cash: 1:1 random video matching over WebRTC with WebSocket signaling.
window.POC = window.POC || {};
// ICE servers: /api/turn (logged in: STUN + TURN when configured), else the public STUN list.
window.POC.iceServers = window.POC.iceServers || (async () => {
  for (const url of ['/api/turn', '/api/ice']) {
    try { const r = await fetch(url, { cache: 'no-store' }); if (r.ok) { const d = await r.json(); if (Array.isArray(d.iceServers) && d.iceServers.length) return d.iceServers; } } catch {}
  }
  return [{ urls: 'stun:stun.l.google.com:19302' }];
});
(() => {
  const $ = (id) => document.getElementById(id);
  const startBtn = $('start-room-button');
  const hero = $('hero'), stage = $('stage');
  const localVideo = $('local-video'), remoteVideo = $('remote-video');
  const statusEl = $('stage-status'), timerEl = $('timer'), partnerCashEl = $('partner-cash');
  const passBtn = $('pass-btn'), cashBtn = $('cash-btn'), endBtn = $('end-btn'), reportBtn = $('report-btn'), tipBtn = $('tip-btn');
  const partnerNameEl = $('partner-name'), tipToast = $('tip-toast'), tipMenu = $('tip-menu');
  function toast(text) { tipToast.textContent = text; tipToast.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => tipToast.classList.add('hidden'), 3500); }

  const micBtn = $('mic-btn'), camOffBtn = $('camoff-btn'), flipBtn = $('flip-btn');
  const VIDEO = { width: { ideal: 1280 }, height: { ideal: 720 } };
  let micOn = true, camOn = true;
  let ws, pc, localStream, rawStream, matchTarget = new URLSearchParams(location.search).get('match'), iceServers, timer, secondsLeft, makingOffer = false, polite = false;

  function setStatus(text) {
    statusEl.textContent = text || '';
    statusEl.classList.toggle('hidden', !text);
  }

  function stopTimer() { clearInterval(timer); timer = null; timerEl.classList.add('hidden'); }
  function startTimer(seconds) {
    stopTimer();
    secondsLeft = seconds;
    const draw = () => {
      const m = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
      const s = String(secondsLeft % 60).padStart(2, '0');
      timerEl.textContent = `${m}:${s}`;
    };
    draw();
    timerEl.classList.remove('hidden');
    timer = setInterval(() => {
      secondsLeft -= 1;
      draw();
      if (secondsLeft <= 0) { stopTimer(); next('pass'); }
    }, 1000);
  }

  function send(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }

  function closePeer() {
    if (pc) { pc.ontrack = pc.onicecandidate = pc.onnegotiationneeded = pc.onconnectionstatechange = null; pc.close(); }
    pc = null;
    remoteVideo.srcObject = null;
    partnerCashEl.classList.add('hidden');
    passBtn.disabled = cashBtn.disabled = reportBtn.disabled = tipBtn.disabled = true;
    partnerNameEl.classList.add('hidden'); tipMenu.classList.add('hidden');
    cashBtn.textContent = 'Cash';
    stopTimer();
  }

  function createPeer(initiator) {
    closePeer();
    polite = !initiator;
    pc = new RTCPeerConnection({ iceServers });
    localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
    pc.ontrack = (e) => { remoteVideo.srcObject = e.streams[0]; setStatus(''); };
    pc.onicecandidate = (e) => { if (e.candidate) send({ type: 'signal', data: { candidate: e.candidate } }); };
    pc.onconnectionstatechange = () => {
      if (pc && pc.connectionState === 'failed') setStatus('Connection failed. Tap Pass to try someone else.');
    };
    pc.onnegotiationneeded = async () => {
      if (!initiator) return;
      try {
        makingOffer = true;
        await pc.setLocalDescription();
        send({ type: 'signal', data: { description: pc.localDescription } });
      } finally { makingOffer = false; }
    };
  }

  async function onSignal({ description, candidate }) {
    if (!pc) return;
    try {
      if (description) {
        const collision = description.type === 'offer' && (makingOffer || pc.signalingState !== 'stable');
        if (collision && !polite) return;
        await pc.setRemoteDescription(description);
        if (description.type === 'offer') {
          await pc.setLocalDescription();
          send({ type: 'signal', data: { description: pc.localDescription } });
        }
      } else if (candidate) {
        await pc.addIceCandidate(candidate).catch(() => {});
      }
    } catch (err) { console.error(err); }
  }

  function next(kind) {
    closePeer();
    setStatus('Looking for someone...');
    send({ type: kind || 'next' });
  }

  function connectSocket() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => {
      if (matchTarget) { setStatus(`Calling $${matchTarget}...`); send({ type: 'find', target: matchTarget }); }
      else send({ type: 'find' });
    };
    ws.onclose = () => { if (localStream) { setStatus('Reconnecting...'); setTimeout(connectSocket, 2000); } };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      switch (msg.type) {
        case 'target-unavailable':
          setStatus(msg.busy ? `$${msg.target} is in another chat right now.` : `$${msg.target} isn't online right now.`);
          matchTarget = null;
          setTimeout(() => { if (ws && ws.readyState === 1 && !pc) { setStatus('Finding someone new...'); send({ type: 'find' }); } }, 2500);
          break;
        case 'waiting': closePeer(); setStatus('Waiting for someone to join...'); break;
        case 'matched':
          setStatus('Connecting...');
          matchTarget = null;
          createPeer(msg.initiator);
          passBtn.disabled = cashBtn.disabled = reportBtn.disabled = false;
          tipBtn.disabled = !window.POC?.me;
          partnerNameEl.textContent = msg.partner && msg.partner !== 'Guest' ? '$' + msg.partner : 'Guest';
          partnerNameEl.classList.remove('hidden');
          partnerNameEl.onclick = msg.partner && msg.partner !== 'Guest' ? () => window.open('/u/' + encodeURIComponent(msg.partner), '_blank') : null;
          partnerNameEl.style.cursor = partnerNameEl.onclick ? 'pointer' : '';
          startTimer(msg.seconds || 60);
          break;
        case 'signal': onSignal(msg.data); break;
        case 'partner-cash': partnerCashEl.classList.remove('hidden'); break;
        case 'connected':
          stopTimer();
          partnerCashEl.textContent = 'Connected! No timer.';
          partnerCashEl.classList.remove('hidden');
          cashBtn.disabled = true;
          break;
        case 'partner-left': next('find'); break;
        case 'report-received': setStatus('Thanks. They were removed and flagged. Finding someone new...'); break;
        case 'tip-sent': toast(`You tipped ${msg.amount} tokens`); POC.fx?.coinsAt(tipBtn, 16); window.POC?.refresh(); break;
        case 'tip-received': toast(`$${msg.from} tipped you ${msg.net} tokens!`); POC.fx?.coinsAt(remoteVideo, 20); window.POC?.refresh(); break;
        case 'tokens-received': window.POC?.refresh(); break;
        case 'friend-request': toast(`$${msg.from} sent you a friend request`); window.POC?.refresh(); break;
        case 'friend-accepted': toast(`$${msg.by} accepted your friend request`); break;
        case 'tip-error': toast(msg.error); break;
        case 'login-required': end(); window.POC?.openAuth('login'); break;
        case 'join-required': end(); window.POC?.showJoin?.(); break;
        case 'removed': alert('You were removed after multiple reports.'); end(); break;
      }
    };
  }

  async function start() {
    startBtn.disabled = true;
    startBtn.textContent = 'Starting camera...';
    try {
      $('cam-help')?.classList.add('hidden');
      rawStream = await navigator.mediaDevices.getUserMedia({ video: { ...VIDEO, facingMode: 'user' }, audio: true });
      const saved = localStorage.getItem('poc_filter');
      if (saved) await window.POC?.Filters?.set(saved);
      localStream = window.POC?.Filters ? await POC.Filters.wrap(rawStream) : rawStream;
    } catch (err) {
      if (POC.Cam && $('cam-help')) POC.Cam.help($('cam-help'), err, () => startBtn.click());
      else alert('Camera and microphone access is needed to start.');
      startBtn.disabled = false;
      startBtn.textContent = 'Start Instant Room';
      return;
    }
    micOn = true; camOn = true; setCtl();
    POC.Cam?.canSwitch().then((ok) => flipBtn.classList.toggle('hidden', !ok));
    POC.Cam?.mirror(localVideo, rawStream.getVideoTracks()[0]);
    POC.pop?.immersive(true);
    localVideo.srcObject = localStream;
    localVideo.classList.remove('hidden');
    $('pip-overlay').classList.remove('hidden');
    $('local-placeholder').classList.add('hidden');
    iceServers = await window.POC.iceServers();
    hero.classList.add('hidden');
    document.getElementById('pricing').classList.add('hidden');
    stage.classList.remove('hidden');
    setStatus('Looking for someone...');
    connectSocket();
  }

  function end() {
    send({ type: 'leave' });
    closePeer();
    const s = localStream, r = rawStream; localStream = null; rawStream = null;
    if (ws) ws.close();
    window.POC?.Filters?.stop();
    if (s) s.getTracks().forEach((t) => t.stop());
    if (r) r.getTracks().forEach((t) => t.stop());
    localVideo.srcObject = null;
    localVideo.classList.add('hidden');
    $('pip-overlay').classList.add('hidden');
    $('local-placeholder').classList.remove('hidden');
    stage.classList.add('hidden');
    POC.pop?.immersive(false);
    hero.classList.remove('hidden');
    document.getElementById('pricing').classList.remove('hidden');
    startBtn.disabled = false;
    startBtn.textContent = 'Start Instant Room';
  }

  // ---------- Mic mute, camera on/off, switch camera (front/back on phones, next camera on computers) ----------
  function setCtl() {
    micBtn.textContent = micOn ? '🎙️' : '🔇'; micBtn.classList.toggle('off', !micOn);
    micBtn.title = micBtn.ariaLabel = micOn ? 'Mute microphone' : 'Unmute microphone'; micBtn.setAttribute('aria-pressed', String(!micOn));
    camOffBtn.textContent = camOn ? '📷' : '🚫'; camOffBtn.classList.toggle('off', !camOn);
    camOffBtn.title = camOffBtn.ariaLabel = camOn ? 'Turn camera off' : 'Turn camera on'; camOffBtn.setAttribute('aria-pressed', String(!camOn));
  }
  micBtn.addEventListener('click', () => {
    micOn = !micOn;
    rawStream?.getAudioTracks().forEach((t) => { t.enabled = micOn; });
    localStream?.getAudioTracks().forEach((t) => { t.enabled = micOn; });
    setCtl();
  });
  camOffBtn.addEventListener('click', () => {
    camOn = !camOn;
    rawStream?.getVideoTracks().forEach((t) => { t.enabled = camOn; });
    localStream?.getVideoTracks().forEach((t) => { t.enabled = camOn; });
    setCtl();
  });
  flipBtn.addEventListener('click', async () => {
    if (!rawStream || flipBtn.disabled) return;
    flipBtn.disabled = true; flipBtn.classList.remove('spin'); void flipBtn.offsetWidth; flipBtn.classList.add('spin');
    try {
      const filtered = localStream !== rawStream;
      // Unfiltered: the camera track itself is being sent, so swap it in the peer connection (replaceTrack, no renegotiation).
      // Filtered: the canvas track is sent; only the canvas's source changes.
      const { track } = await POC.Cam.switchCamera({ stream: rawStream, senders: !filtered && pc ? pc.getSenders() : [], base: VIDEO });
      if (filtered) { await POC.Filters.setSource(rawStream); localStream.getVideoTracks().forEach((t) => { t.enabled = camOn; }); }
      else { localVideo.srcObject = null; localVideo.srcObject = localStream; }
      POC.Cam.mirror(localVideo, track);
    } catch (e) { toast(POC.Cam.explain(e)); }
    finally { flipBtn.disabled = false; }
  });
  POC.match = { state: () => ({ pc, rawStream, localStream, senders: pc ? pc.getSenders().map((s) => s.track && s.track.id) : [] }) };

  // 18+ gate
  const gate = $('age-gate'), ageCheck = $('age-check'), ageYes = $('age-yes');
  const verified = () => localStorage.getItem('poc_age_ok') === '1';
  if (!verified()) gate.classList.remove('hidden');
  ageCheck.addEventListener('change', () => { ageYes.disabled = !ageCheck.checked; });
  ageYes.addEventListener('click', () => { localStorage.setItem('poc_age_ok', '1'); gate.classList.add('hidden'); });

  startBtn.addEventListener('click', () => {
    if (!verified()) { gate.classList.remove('hidden'); return; }
    if (window.POC?.accounts && !window.POC.me) { window.POC.openAuth('signup'); return; }
    if (window.POC?.needsMembership?.()) { window.POC.showJoin(); return; }
    start();
  });
  tipBtn.addEventListener('click', () => tipMenu.classList.toggle('hidden'));
  document.querySelectorAll('.tip-amt').forEach((b) => b.addEventListener('click', () => {
    tipMenu.classList.add('hidden');
    send({ type: 'tip', amount: parseInt(b.dataset.tip, 10) });
  }));
  reportBtn.addEventListener('click', () => {
    const reason = prompt('Why are you reporting this person? (nudity, harassment, underage, spam, other)');
    if (reason === null) return;
    closePeer();
    setStatus('Reporting...');
    send({ type: 'report', reason });
  });
  if (matchTarget) {
    const tryAuto = () => {
      if (!verified()) return;
      if (window.POC?.accounts && !window.POC.me) { setTimeout(tryAuto, 800); return; }
      startBtn.textContent = `Video chat with $${matchTarget}`;
    };
    setTimeout(tryAuto, 600);
  }
  passBtn.addEventListener('click', () => next('pass'));
  cashBtn.addEventListener('click', () => { send({ type: 'cash' }); cashBtn.disabled = true; cashBtn.textContent = 'Cashed'; });
  endBtn.addEventListener('click', end);
})();
