// Pass or Cash: /live/:id — the host publishes camera + mic to Metered's Global Cloud SFU through our server
// (the SFU secret stays on the server); viewers subscribe. Chat, tips and viewer counts come from polling /api/live/:id.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (method, path, body) => {
    const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status, data });
    return data;
  };
  const avatar = (u, size = 'w-10 h-10 text-xl') => u.avatarUrl
    ? `<img src="${esc(u.avatarUrl)}" alt="" class="${size} rounded-full object-cover border border-dark-700">`
    : `<span class="${size} rounded-full bg-dark-700 grid place-items-center">${esc(u.avatar || '🙂')}</span>`;
  const dur = (ms) => {
    const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(s).padStart(2, '0');
  };
  const id = parseInt(location.pathname.split('/')[2], 10) || 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let videoSender = null, micOn = true, camOn = true;
  POC.liveLocal = () => local;
  let st = null, seq = 0, pc = null, local = null, pubVersion = 0, connecting = false, ended = false, kicked = false;
  let hostNeedsTap = false, nextTry = 0; // stop auto-retrying a denied camera; back off a failed viewer connect
  // Owner decision 2026-12-30: 480p / 24 fps / 800 kbps to stretch the free 5 GB/month SFU allowance. Audio unchanged.
  const VIDEO_MAX_BPS = 800000, VIDEO_W = 854, VIDEO_H = 480, VIDEO_FPS = 24;

  function msg(html, tone) {
    const el = $('ls-msg');
    if (!html) { el.classList.add('hidden'); return; }
    el.innerHTML = html; el.classList.remove('hidden');
    el.classList.toggle('text-amber-200', tone === 'warn');
  }
  const overlay = (text) => { const o = $('ls-overlay'); o.textContent = text || ''; o.classList.toggle('hidden', !text); };
  const waitIce = (p, ms = 10000) => new Promise((res) => {
    if (['connected', 'completed'].includes(p.iceConnectionState)) return res(true);
    const t = setTimeout(() => res(false), ms);
    p.addEventListener('iceconnectionstatechange', () => { if (['connected', 'completed'].includes(p.iceConnectionState)) { clearTimeout(t); res(true); } });
  });
  const newPc = () => new RTCPeerConnection({ iceServers: [{ urls: st.stun || 'stun:stun.metered.ca:80' }] });
  function teardown() {
    try { pc?.close(); } catch {}
    pc = null;
  }

  // ---------- Host: connect, then publish camera + mic ----------
  async function startHost() {
    if (connecting || ended) return;
    connecting = true; $('ls-start').classList.add('hidden');
    overlay('Starting your camera…');
    try {
      if (!local) {
        local = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: VIDEO_W, max: VIDEO_W }, height: { ideal: VIDEO_H, max: VIDEO_H }, frameRate: { ideal: VIDEO_FPS, max: VIDEO_FPS } },
          audio: { echoCancellation: true, noiseSuppression: true }
        });
      }
      const v = $('ls-video'); v.srcObject = local; v.muted = true; v.play().catch(() => {});
      $('ls-cam-help')?.classList.add('hidden');
      POC.Cam?.mirror(v, local.getVideoTracks()[0]);
      POC.Cam?.canSwitch().then((ok) => $('ls-flip').classList.toggle('hidden', !ok));
      teardown();
      pc = newPc();
      pc.addTransceiver('video'); // a first media line so the session can be created (as in Metered's quick start)
      await pc.setLocalDescription(await pc.createOffer());
      const s1 = await api('POST', `/api/live/${id}/host/session`, { offer: pc.localDescription });
      await pc.setRemoteDescription(s1.answer);
      await waitIce(pc);
      const vt = local.getVideoTracks()[0], at = local.getAudioTracks()[0];
      // Some cameras ignore getUserMedia max: re-apply the 480p / 24 fps cap on the track itself.
      try { await vt.applyConstraints({ width: { max: VIDEO_W }, height: { max: VIDEO_H }, frameRate: { max: VIDEO_FPS } }); } catch {}
      const st = vt.getSettings ? vt.getSettings() : {};
      const scale = st.height > VIDEO_H ? st.height / VIDEO_H : 1; // encoder downscale if the camera still delivers more than 480p
      const enc = { maxBitrate: VIDEO_MAX_BPS, maxFramerate: VIDEO_FPS, ...(scale > 1 ? { scaleResolutionDownBy: scale } : {}) };
      const tv = pc.addTransceiver(vt, { direction: 'sendonly', sendEncodings: [enc] });
      videoSender = tv.sender;
      const ta = at ? pc.addTransceiver(at, { direction: 'sendonly' }) : null;
      await pc.setLocalDescription(await pc.createOffer());
      const tracks = [{ trackId: vt.id, mid: tv.mid, kind: 'video' }, ...(ta ? [{ trackId: at.id, mid: ta.mid, kind: 'audio' }] : [])];
      const s2 = await api('POST', `/api/live/${id}/host/publish`, { offer: pc.localDescription, tracks });
      await pc.setRemoteDescription(s2.answer);
      try { // enforce the bitrate cap where sendEncodings is ignored
        const p = tv.sender.getParameters(); p.encodings = p.encodings?.length ? p.encodings : [{}];
        p.encodings[0].maxBitrate = VIDEO_MAX_BPS; p.encodings[0].maxFramerate = VIDEO_FPS;
        if (scale > 1) p.encodings[0].scaleResolutionDownBy = scale;
        await tv.sender.setParameters(p);
      } catch {}
      pc.addEventListener('connectionstatechange', () => {
        if (pc && ['failed', 'disconnected'].includes(pc.connectionState) && !ended) setTimeout(() => { if (pc && pc.connectionState !== 'connected') startHost(); }, 4000);
      });
      overlay('');
      POC.LiveReplay?.start(local); // the host's own outgoing camera + mic, for "Post your live"
      refresh();
    } catch (e) {
      overlay(e.name === 'NotAllowedError' ? 'Allow camera and microphone access to go live, then tap Start camera.' : (e.message || 'Could not start your camera.'));
      if (['NotAllowedError', 'NotFoundError', 'NotReadableError', 'SecurityError', 'OverconstrainedError'].includes(e.name)) POC.Cam?.help($('ls-cam-help'), e);
      teardown(); hostNeedsTap = true;
      $('ls-start').classList.remove('hidden');
    } finally { connecting = false; }
  }
  // ---------- Viewer: connect, subscribe, answer ----------
  async function watch() {
    if (connecting || ended || kicked) return;
    connecting = true;
    overlay('Connecting…');
    try {
      teardown();
      pc = newPc();
      const v = $('ls-video');
      const cur = { video: null, audio: null };
      v.srcObject = new MediaStream();
      // Show the newest track of each kind that is actually carrying media (a placeholder line can surface a silent track).
      pc.ontrack = (e) => {
        const t = e.track;
        const use = () => {
          if (cur[t.kind] === t) return;
          cur[t.kind] = t;
          v.srcObject = new MediaStream([cur.video, cur.audio].filter(Boolean));
          v.play().catch(() => {});
          if (t.kind === 'video') overlay('');
        };
        if (t.kind === 'audio' || !t.muted) use(); // audio has no placeholder line; video waits until frames arrive
        t.addEventListener('unmute', use);
      };
      pc.addTransceiver('video', { direction: 'recvonly' });
      await pc.setLocalDescription(await pc.createOffer());
      const s1 = await api('POST', `/api/live/${id}/watch/session`, { offer: pc.localDescription });
      await pc.setRemoteDescription(s1.answer);
      let sub;
      for (let i = 0; i < 20; i += 1) {
        try { sub = await api('POST', `/api/live/${id}/watch/subscribe`, {}); break; } catch (e) { if (e.status !== 409) throw e; overlay(e.message); await sleep(3000); }
      }
      if (!sub) throw new Error('The host is not sending video right now.');
      pubVersion = sub.pubVersion;
      await pc.setRemoteDescription(sub.offer);
      await pc.setLocalDescription(await pc.createAnswer());
      await api('POST', `/api/live/${id}/watch/answer`, { answer: pc.localDescription });
      $('ls-sound').classList.toggle('hidden', !v.muted);
      setTimeout(() => { if (!cur.video && !ended && pc) overlay('Waiting for video…'); }, 6000);
    } catch (e) {
      overlay(e.message || 'Could not connect.');
      teardown(); nextTry = Date.now() + 5000;
      if (e.status === 403) kicked = true;
    } finally { connecting = false; }
  }
  $('ls-sound').addEventListener('click', () => { const v = $('ls-video'); v.muted = false; v.play().catch(() => {}); $('ls-sound').classList.add('hidden'); });

  // ---------- Rendering ----------
  function tipPop(e) {
    const el = document.createElement('div');
    el.className = 'tip-pop';
    el.textContent = `💸 $${e.user} tipped ${e.amount}`;
    $('ls-tips-layer').appendChild(el);
    setTimeout(() => el.remove(), 3300);
  }
  function chatLine(e) {
    if (e.kind === 'system') return `<li class="text-amber-200 text-xs">${esc(e.text)}</li>`;
    if (e.kind === 'tip') return `<li class="text-emerald-300 font-semibold">💸 $${esc(e.user)} tipped ${e.amount} tokens</li>`;
    const mine = POC.me && POC.me.username === e.user;
    return `<li data-eid="${e.id}" class="group flex gap-2"><span class="min-w-0"><b class="text-indigo-300">$${esc(e.user)}</b> ${esc(e.text)}</span>
      ${mine ? '' : `<button type="button" data-report-chat="${e.id}" class="ml-auto shrink-0 text-xs text-slate-500 hover:text-rose-300" title="Report message" aria-label="Report message from $${esc(e.user)}">⚑</button>`}</li>`;
  }
  function addEvents(events, hidden, first) {
    const list = $('ls-chat');
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    if (events.length) list.insertAdjacentHTML('beforeend', events.map(chatLine).join(''));
    for (const h of hidden || []) list.querySelector(`[data-eid="${h}"]`)?.remove();
    while (list.children.length > 200) list.firstElementChild.remove();
    if (!first) events.filter((e) => e.kind === 'tip').forEach((e) => { tipPop(e); if (st?.isHost) POC.fx?.coinsAt($('ls-video'), 14); });
    if (atBottom || first) list.scrollTop = list.scrollHeight;
  }
  function renderProgress(p) {
    const vtxt = p.viewersOk ? `${p.viewers} viewer${p.viewers === 1 ? '' : 's'} ✓` : `${p.viewers}/${p.needViewers} viewers`;
    $('ls-progress').textContent = `${dur(Math.min(p.elapsedMs, p.rewardMs))} / ${dur(p.rewardMs)} · ${vtxt}`;
    $('ls-progress-bar').style.width = Math.min(100, (p.elapsedMs / p.rewardMs) * 100).toFixed(1) + '%';
    $('ls-progress-note').textContent = p.earned ? `🎉 You earned ${p.rewardTokens} reward tokens for this stream.`
      : p.earnedToday ? "You've already earned today's live reward. Come back tomorrow for another."
      : `Stay live ${dur(p.rewardMs)} with ${p.needViewers}+ viewers who each watch at least a minute to earn ${p.rewardTokens} reward tokens (spendable, not cash-out eligible). Once a day.`;
  }
  function render(first) {
    $('ls-title').textContent = st.title;
    document.title = `${st.title} · Live · Pass or Cash`;
    $('ls-host-avatar').innerHTML = avatar(st.host);
    $('ls-host-link').href = $('ls-host-name').href = '/u/' + encodeURIComponent(st.host.username);
    $('ls-host-name').textContent = '$' + st.host.username;
    $('ls-cat').textContent = st.category ? '· ' + st.category : '';
    const isLive = st.status === 'live';
    $('ls-badge').classList.toggle('hidden', !isLive);
    $('ls-viewers').textContent = isLive && st.viewers != null ? `👁 ${st.viewers}` : '';
    $('ls-time').classList.toggle('hidden', !isLive);
    if (st.status === 'ended') {
      if (st.isHost && !ended) POC.LiveReplay?.finish({ allowPost: st.endReason !== 'reports' });
      ended = true; teardown();
      if (local) { local.getTracks().forEach((t) => t.stop()); local = null; }
      const why = { reports: 'This stream was ended after reports from viewers.', time_limit: 'This stream reached the 4-hour limit.', host_left: 'The host lost connection.', never_started: "This stream didn't start." }[st.endReason] || 'This stream has ended.';
      overlay(why); $('ls-host-panel').classList.add('hidden'); $('ls-viewer-panel').classList.add('hidden'); $('ls-chat-form').classList.add('hidden');
      $('ls-chat-note').textContent = 'Chat is closed.'; $('ls-chat-note').classList.remove('hidden');
      return;
    }
    if (st.isHost) {
      $('ls-host-panel').classList.remove('hidden');
      if (st.progress) renderProgress(st.progress);
      $('ls-viewer-list').innerHTML = (st.viewerList || []).map((u) => `<li class="flex items-center justify-between gap-2 py-1.5">
        <a href="/u/${encodeURIComponent(u.username)}" class="flex items-center gap-2 min-w-0">${avatar(u, 'w-6 h-6 text-sm')}<span class="truncate">$${esc(u.username)}</span></a>
        <button type="button" data-kick="${esc(u.username)}" class="text-xs px-2.5 py-1 rounded-lg bg-dark-700 hover:bg-rose-600">Remove</button></li>`).join('') || '<li class="text-slate-500 py-1">Nobody yet. Share your page link.</li>';
    } else {
      $('ls-viewer-panel').classList.remove('hidden');
      $('ls-tip-host').textContent = st.host.username;
      $('ls-tip-note').textContent = st.canTip ? `Tips are voluntary. You pay the full amount; $${st.host.username} receives ${100 - st.feePercent}% (${st.feePercent}% platform fee).`
        : (st.membersOnly && !st.member ? 'Join free to tip and chat.' : '');
      document.querySelectorAll('#ls-tip-row button, #ls-tip-form button, #ls-tip-amt').forEach((b) => { b.disabled = !st.canTip; });
    }
    const canChat = st.member && !kicked;
    $('ls-chat-form').classList.toggle('hidden', !canChat);
    $('ls-chat-note').classList.toggle('hidden', canChat);
    if (!canChat) $('ls-chat-note').innerHTML = kicked ? 'The host removed you from this stream.' : 'Members can chat. <a href="/#pricing" class="underline">Join free</a>';
    if (st.status === 'starting' && !st.isHost) overlay("The stream hasn't started yet…");
    if (first && !$('ls-tip-row').children.length) {
      $('ls-tip-row').innerHTML = (st.tipPresets || [5, 10, 25, 50]).map((n) => `<button type="button" data-tip="${n}" class="tip-btn py-2 rounded-lg">${n}</button>`).join('');
    }
  }
  async function refresh(first) {
    try { st = await api('GET', `/api/live/${id}?after=${seq}`); } catch (e) { if (first) msg(esc(e.message), 'warn'); return; }
    $('ls-app').classList.remove('hidden');
    if (!st.enabled) { msg("<b>Live streaming isn't set up yet.</b>", 'warn'); }
    if (st.loginRequired) {
      render(first);
      overlay('');
      $('ls-viewer-panel').classList.add('hidden'); $('ls-chat-form').classList.add('hidden');
      msg('<button type="button" id="ls-login" class="underline font-semibold">Log in</button> to watch this stream.');
      $('ls-login')?.addEventListener('click', () => POC.openAuth?.('login'));
      overlay('Log in to watch');
      return;
    }
    msg(st.enabled ? '' : "<b>Live streaming isn't set up yet.</b>", 'warn');
    if (st.kicked && !kicked) { kicked = true; teardown(); overlay('The host removed you from this stream.'); }
    render(first);
    if (st.events) { addEvents(st.events, st.hidden, first); seq = Math.max(seq, st.seq || 0); }
    if (ended || !st.enabled) return;
    if (st.isHost && !pc && !connecting && !hostNeedsTap) startHost();
    if (!st.isHost && st.status === 'live' && !kicked && Date.now() >= nextTry && (!pc || (st.pubVersion && st.pubVersion !== pubVersion && !connecting))) watch();
  }

  // ---------- Actions ----------
  async function tip(amount) {
    const m = $('ls-tip-msg');
    try {
      const r = await api('POST', `/api/live/${id}/tip`, { amount });
      m.textContent = `You tipped ${r.amount} tokens. $${st.host.username} received ${r.net}.`; m.className = 'text-sm text-emerald-400';
      tipPop({ user: POC.me?.username || 'you', amount: r.amount });
      POC.fx?.coinsAt(document.activeElement && document.activeElement.closest?.('#ls-viewer-panel') ? document.activeElement : $('ls-video'), 16);
      POC.refresh?.(); refresh();
    } catch (e) { m.textContent = e.message; m.className = 'text-sm text-rose-400'; }
  }
  $('ls-tip-row').addEventListener('click', (e) => { const b = e.target.closest('[data-tip]'); if (b) tip(parseInt(b.dataset.tip, 10)); });
  $('ls-tip-form').addEventListener('submit', (e) => { e.preventDefault(); const a = parseInt($('ls-tip-amt').value, 10); if (a) { tip(a); $('ls-tip-amt').value = ''; } });
  $('ls-chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = $('ls-chat-input'), text = inp.value.trim();
    if (!text) return;
    try { await api('POST', `/api/live/${id}/chat`, { text }); inp.value = ''; refresh(); }
    catch (err) { $('ls-chat').insertAdjacentHTML('beforeend', `<li class="text-rose-300 text-xs">${esc(err.message)}</li>`); }
  });
  $('ls-chat').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-report-chat]');
    if (!b) return;
    try { await api('POST', `/api/live/${id}/chat/${b.dataset.reportChat}/report`, {}); } catch {}
    b.closest('li')?.remove(); // hidden for you right away; for everyone after 2 reports
  });
  $('ls-report').addEventListener('click', () => $('ls-report-box').classList.toggle('hidden'));
  $('ls-report-cancel').addEventListener('click', () => $('ls-report-box').classList.add('hidden'));
  $('ls-report-send').addEventListener('click', async () => {
    const m = $('ls-tip-msg');
    try {
      const r = await api('POST', `/api/live/${id}/report`, { reason: $('ls-report-reason').value });
      m.textContent = r.ended ? 'Thanks. This stream has been ended.' : "Thanks. We've logged your report."; m.className = 'text-sm text-emerald-400';
      $('ls-report-box').classList.add('hidden'); refresh();
    } catch (e) { m.textContent = e.message; m.className = 'text-sm text-rose-400'; }
  });
  $('ls-viewer-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-kick]');
    if (!b || !confirm(`Remove $${b.dataset.kick} from your stream? They won't be able to come back to it.`)) return;
    try { await api('POST', `/api/live/${id}/kick`, { username: b.dataset.kick }); refresh(); } catch (err) { alert(err.message); }
  });
  $('ls-end').addEventListener('click', async () => {
    if (!confirm('End your stream for everyone?')) return;
    try { await api('POST', `/api/live/${id}/end`, {}); } catch {}
    refresh();
  });
  $('ls-start').addEventListener('click', () => { hostNeedsTap = false; startHost(); });
  $('ls-mic').addEventListener('click', () => {
    const t = local?.getAudioTracks()[0]; if (!t) return;
    t.enabled = !t.enabled; micOn = t.enabled;
    $('ls-mic').textContent = t.enabled ? '🎙️ Mute mic' : '🔇 Unmute mic'; $('ls-mic').setAttribute('aria-pressed', String(!t.enabled));
  });
  $('ls-cam').addEventListener('click', () => {
    const t = local?.getVideoTracks()[0]; if (!t) return;
    t.enabled = !t.enabled; camOn = t.enabled;
    $('ls-cam').textContent = t.enabled ? '📷 Camera off' : '🚫 Camera on'; $('ls-cam').setAttribute('aria-pressed', String(!t.enabled));
  });
  // Switch camera while live: the new camera replaces the old one on the same sender (replaceTrack), so viewers stay
  // connected and nothing is renegotiated with the SFU. The 480p / 24 fps cap is re-applied to the new camera.
  $('ls-flip').addEventListener('click', async () => {
    const b = $('ls-flip');
    if (!local || b.disabled) return;
    b.disabled = true;
    try {
      const { track } = await POC.Cam.switchCamera({ stream: local, senders: videoSender ? [videoSender] : [],
        base: { width: { ideal: VIDEO_W, max: VIDEO_W }, height: { ideal: VIDEO_H, max: VIDEO_H }, frameRate: { ideal: VIDEO_FPS, max: VIDEO_FPS } } });
      try { await track.applyConstraints({ width: { max: VIDEO_W }, height: { max: VIDEO_H }, frameRate: { max: VIDEO_FPS } }); } catch {}
      const v = $('ls-video'); v.srcObject = null; v.srcObject = local; v.play().catch(() => {});
      POC.Cam.mirror(v, track);
      POC.LiveReplay?.setSource(track);
    } catch (e) { msg(esc(POC.Cam.explain(e)), 'warn'); setTimeout(() => msg(''), 5000); }
    finally { b.disabled = false; }
  });
  POC.liveHost = { state: () => ({ sender: videoSender && videoSender.track && videoSender.track.id, local: local && local.getVideoTracks().map((t) => t.id), pc: pc && pc.connectionState }) };
  // Heartbeats: the host every 10 s (2 minutes without one ends the stream), viewers every 15 s (counts them as watching).
  setInterval(async () => {
    if (!st || ended || st.loginRequired) return;
    try {
      if (st.isHost && pc) { const r = await api('POST', `/api/live/${id}/host/heartbeat`, {}); renderProgress(r.progress); if (r.reward) POC.refresh?.(); }
    } catch (e) { if (e.status === 410) refresh(); }
  }, 10000);
  setInterval(async () => {
    if (!st || ended || st.isHost || st.loginRequired || !pc) return;
    try {
      const r = await api('POST', `/api/live/${id}/heartbeat`, {});
      if (r.kicked && !kicked) { kicked = true; teardown(); overlay('The host removed you from this stream.'); }
      if (r.status === 'ended') refresh();
      else if (r.pubVersion && pubVersion && r.pubVersion !== pubVersion && !connecting) watch(); // host reconnected
    } catch {}
  }, 15000);
  setInterval(() => { if (st?.startedAt && st.status === 'live') $('ls-time').textContent = dur(Date.now() - new Date(st.startedAt)); }, 1000);
  setInterval(() => { if (!document.hidden && !ended) refresh(); }, 3000);
  refresh(true);
})();
