// Pass or Cash wave 2: duets and stitches on /reels (loaded by pop.js on /reels).
//   🎭 Remix on a public reel whose creator allows it →
//   Duet:   your camera side by side with the original while it plays (one 720×640 canvas: original left, you right),
//           both sounds mixed; up to 60 s (or the end of the original), under 15 MB.
//   Stitch: up to 5 s of the original (you pick where), then your clip, recorded in one go (540×960); 60 s in all.
//   Posted as your reel with a credit + link to the original creator (they get a notification).
window.POC = window.POC || {};
(() => {
  if (window.__w2Duet) return;
  window.__w2Duet = true;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (t) => (POC.socialToast ? POC.socialToast(esc(t)) : alert(t));
  const MAX_MS = 60000, MAX_BYTES = 15 * 1024 * 1024, STITCH_MAX = 5;

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-remix]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const sec = b.closest('[data-id]');
    const name = sec?.querySelector('.reel-name')?.textContent.replace(/^\$/, '') || '';
    sec?.querySelector('video')?.pause();
    POC.openRemix({ id: +sec.dataset.id, username: name, media: `/api/posts/${sec.dataset.id}/media` });
  }, true);

  POC.openRemix = async (reel, startKind = 'duet') => {
    if (!POC.me) { POC.openAuth?.('signup'); return; }
    if (!POC.sheet) { toast('One moment…'); return; }
    const sh = POC.sheet({ title: `🎭 Remix $${esc(reel.username)}'s reel`, label: 'Duet or stitch' });
    sh.wrap.style.zIndex = 135;
    let kind = startKind, cam = null, orig = null, actx = null, gO = null, gM = null, dest = null, rec = null, chunks = [], raf = 0, t0 = 0, phase = 'idle', blob = null, durMs = 0, stitchStart = 0, stitchLen = STITCH_MAX, timer = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    const camV = document.createElement('video'); camV.muted = true; camV.playsInline = true;
    const cleanup = () => { cancelAnimationFrame(raf); clearInterval(timer); try { rec && rec.state === 'recording' && rec.stop(); } catch {} cam?.getTracks().forEach((t) => t.stop()); orig?.pause(); actx?.close().catch(() => {}); };
    sh.onClose = cleanup;
    sh.body.innerHTML = `<div class="flex justify-center mb-3"><div class="w2-seg" role="tablist" aria-label="Remix type"><button type="button" role="tab" data-k="duet">👯 Duet</button><button type="button" role="tab" data-k="stitch">✂️ Stitch</button></div></div>
      <p class="text-xs text-center text-slate-400 mb-2" data-hint></p>
      <div class="w2-duet-stage" data-stage></div>
      <div class="space-y-2 mt-3" data-stitchctl>
        <label class="block text-sm">Start of their clip: <b data-ss>0.0 s</b><input type="range" min="0" max="0" step="0.1" value="0" class="w-full" data-sr aria-label="Where their clip starts"></label>
        <label class="block text-sm">Use <b data-sl>5</b> s of their reel<input type="range" min="1" max="5" step="1" value="5" class="w-full" data-slr aria-label="Seconds of their reel"></label></div>
      <div class="flex items-center justify-center gap-4 mt-3" data-ctl><button type="button" class="w2-chipbtn hidden" data-flip>🔄 Flip</button><button type="button" class="w2-shutter" data-rec aria-label="Start recording"></button><span class="text-sm font-bold tabular-nums w-20" data-time>0:00</span></div>
      <div class="hidden space-y-2 mt-3" data-done><video data-prev playsinline controls loop class="w-full max-h-[50vh] rounded-xl bg-black"></video>
        <textarea class="soc-input w-full" rows="2" maxlength="150" data-cap aria-label="Caption" data-mention-input></textarea>
        <div class="flex items-center gap-2 flex-wrap"><select class="soc-input !w-auto" data-vis aria-label="Who can see it"><option value="public">🌍 Public</option><option value="locked">🔒 Friends</option></select>
          <button type="button" class="w2-chipbtn" data-again>↺ Record again</button></div><p class="text-xs text-slate-400" data-size></p><p class="text-sm text-rose-300" data-err></p></div>
      <p class="text-sm text-rose-300" data-camerr></p>`;
    sh.foot.classList.remove('hidden');
    sh.foot.innerHTML = '<button type="button" class="soc-send w-full" data-post disabled>Post remix</button>';
    const $ = (s) => sh.body.querySelector(s);
    const stage = $('[data-stage]'); stage.appendChild(canvas);
    const postBtn = sh.foot.querySelector('[data-post]');
    POC.mentionInput?.($('[data-cap]'), $('[data-cap]').parentElement);

    function setKind(k) {
      if (phase === 'rec') return;
      kind = k;
      sh.body.querySelectorAll('[data-k]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.k === k)));
      canvas.width = k === 'duet' ? 720 : 540; canvas.height = k === 'duet' ? 640 : 960;
      stage.classList.toggle('stitch', k === 'stitch');
      $('[data-stitchctl]').classList.toggle('hidden', k !== 'stitch');
      $('[data-hint]').textContent = k === 'duet' ? 'Side by side with the original while it plays. Headphones keep the sound clean. Up to 60 s.' : `Up to ${STITCH_MAX} s of their reel, then you. 60 s in all.`;
      $('[data-cap]').value = `${k === 'duet' ? '👯 Duet' : '✂️ Stitch'} with @${reel.username} `;
      if (orig && orig.readyState >= 1) { orig.currentTime = k === 'stitch' ? stitchStart : 0; }
    }
    sh.body.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => setKind(b.dataset.k)));

    function cover(v, x, y, w, h, mirror) {
      const vw = v.videoWidth, vh = v.videoHeight;
      if (!vw || !vh) { ctx.fillStyle = '#12091f'; ctx.fillRect(x, y, w, h); return; }
      const s = Math.max(w / vw, h / vh), dw = vw * s, dh = vh * s;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      if (mirror) { ctx.translate(x + w, 0); ctx.scale(-1, 1); ctx.drawImage(v, w - ((w - dw) / 2) - dw, y + (h - dh) / 2, dw, dh); }
      else ctx.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      ctx.restore();
    }
    const mirrored = () => camV.classList.contains('pop-mirror');
    function draw() {
      const W = canvas.width, H = canvas.height;
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      if (kind === 'duet') {
        cover(orig, 0, 0, W / 2, H); cover(camV, W / 2, 0, W / 2, H, mirrored());
        ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(8, H - 34, 150, 26);
        ctx.fillStyle = '#ffcf64'; ctx.font = 'bold 15px Inter, system-ui, sans-serif'; ctx.fillText('👯 $' + reel.username, 16, H - 16);
      } else {
        const showOrig = phase === 'rec' ? performance.now() - t0 < stitchLen * 1000 : phase !== 'done';
        if (showOrig && (phase !== 'rec' || orig.currentTime < stitchStart + stitchLen)) cover(orig, 0, 0, W, H); else cover(camV, 0, 0, W, H, mirrored());
        if (showOrig) { ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(10, H - 40, 180, 30); ctx.fillStyle = '#ffcf64'; ctx.font = 'bold 17px Inter, system-ui, sans-serif'; ctx.fillText('✂️ $' + reel.username, 20, H - 19); }
      }
      raf = requestAnimationFrame(draw);
    }
    async function start() {
      orig = document.createElement('video'); orig.src = reel.media; orig.playsInline = true; orig.preload = 'auto'; orig.crossOrigin = 'anonymous';
      await new Promise((res) => { orig.onloadedmetadata = res; orig.onerror = res; setTimeout(res, 4000); });
      // Decode a first frame (a never-played video can draw blank), before its sound is routed into the mix.
      try { orig.muted = true; await orig.play(); orig.pause(); orig.currentTime = 0; } catch { /* autoplay blocked: draws once recording starts */ }
      orig.muted = false;
      const d = Number.isFinite(orig.duration) ? orig.duration : 0;
      $('[data-sr]').max = String(Math.max(0, d - 1).toFixed(1));
      try {
        cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 1280 } }, audio: { echoCancellation: true } });
        camV.srcObject = cam; await camV.play().catch(() => {});
        POC.Cam?.mirror(camV, cam.getVideoTracks()[0]);
        POC.Cam?.canSwitch().then((ok) => $('[data-flip]').classList.toggle('hidden', !ok));
      } catch (e) { $('[data-camerr]').textContent = POC.Cam ? POC.Cam.explain(e) : 'Camera and microphone access is needed to remix.'; }
      try {
        actx = new (window.AudioContext || window.webkitAudioContext)();
        dest = actx.createMediaStreamDestination();
        gO = actx.createGain(); gM = actx.createGain();
        actx.createMediaElementSource(orig).connect(gO); gO.connect(dest); gO.connect(actx.destination);
        if (cam && cam.getAudioTracks().length) { actx.createMediaStreamSource(cam).connect(gM); gM.connect(dest); }
      } catch (e) { console.warn('audio mix', e); }
      setKind(kind); draw();
    }
    $('[data-sr]').addEventListener('input', (e) => { stitchStart = +e.target.value; $('[data-ss]').textContent = stitchStart.toFixed(1) + ' s'; if (orig) { orig.currentTime = stitchStart; } });
    $('[data-slr]').addEventListener('input', (e) => { stitchLen = +e.target.value; $('[data-sl]').textContent = stitchLen; });
    $('[data-flip]').addEventListener('click', async (e) => {
      if (!cam || !POC.Cam) return; e.currentTarget.disabled = true;
      try { const { track } = await POC.Cam.switchCamera({ stream: cam, base: { width: { ideal: 720 }, height: { ideal: 1280 } } }); camV.srcObject = null; camV.srcObject = cam; camV.play().catch(() => {}); POC.Cam.mirror(camV, track); }
      catch (x) { toast(POC.Cam.explain(x)); } finally { e.currentTarget.disabled = false; }
    });
    const fmtT = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
    function stopRec() { if (rec && rec.state === 'recording') rec.stop(); }
    function record() {
      if (phase === 'rec') { stopRec(); return; }
      if (!cam) { toast('Allow the camera to record your part.'); return; }
      const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
      const type = types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
      const out = canvas.captureStream(30);
      if (dest) dest.stream.getAudioTracks().forEach((t) => out.addTrack(t)); else cam.getAudioTracks().forEach((t) => out.addTrack(t));
      chunks = []; rec = new MediaRecorder(out, { mimeType: type || undefined, videoBitsPerSecond: 1_400_000, audioBitsPerSecond: 96_000 });
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        phase = 'done'; clearInterval(timer); orig.pause(); $('[data-rec]').classList.remove('rec');
        durMs = Math.min(MAX_MS, performance.now() - t0);
        blob = new Blob(chunks, { type: (rec.mimeType || 'video/webm').split(';')[0] });
        $('[data-done]').classList.remove('hidden'); $('[data-ctl]').classList.add('hidden'); stage.classList.add('hidden'); $('[data-stitchctl]').classList.add('hidden');
        $('[data-prev]').src = URL.createObjectURL(blob);
        $('[data-size]').textContent = `${(durMs / 1000).toFixed(1)} s · ${(blob.size / 1024 / 1024).toFixed(1)} MB`;
        if (blob.size > MAX_BYTES) { $('[data-err]').textContent = 'That came out over 15 MB. Record a shorter one.'; postBtn.disabled = true; } else postBtn.disabled = false;
      };
      actx?.resume?.();
      if (kind === 'duet') { orig.currentTime = 0; if (gM) gM.gain.value = 1; if (gO) gO.gain.value = 1; orig.onended = stopRec; }
      else { orig.currentTime = stitchStart; if (gO) gO.gain.value = 1; if (gM) gM.gain.value = 0; orig.onended = null; }
      orig.play().catch(() => {});
      rec.start(500); t0 = performance.now(); phase = 'rec';
      $('[data-rec]').classList.add('rec'); $('[data-rec]').setAttribute('aria-label', 'Stop recording');
      timer = setInterval(() => {
        const el = performance.now() - t0;
        $('[data-time]').textContent = `● ${fmtT(el)}`;
        if (kind === 'stitch' && el >= stitchLen * 1000 && !orig.paused) { orig.pause(); if (gO) gO.gain.value = 0; if (gM) gM.gain.value = 1; }
        if (el >= MAX_MS) stopRec();
      }, 100);
    }
    $('[data-rec]').addEventListener('click', record);
    $('[data-again]').addEventListener('click', () => {
      phase = 'idle'; blob = null; postBtn.disabled = true; $('[data-err]').textContent = '';
      $('[data-done]').classList.add('hidden'); $('[data-ctl]').classList.remove('hidden'); stage.classList.remove('hidden'); setKind(kind);
      $('[data-time]').textContent = '0:00'; $('[data-rec]').setAttribute('aria-label', 'Start recording');
    });
    postBtn.addEventListener('click', async () => {
      if (!blob) return;
      postBtn.disabled = true; postBtn.textContent = 'Posting…'; $('[data-err]').textContent = '';
      try {
        const r = await fetch('/api/posts', { method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'video/webm', 'X-Post-Type': 'reel', 'X-Remix-Of': String(reel.id), 'X-Remix-Kind': kind,
          'X-Duration': String(Math.round(durMs) / 1000), 'X-Visibility': $('[data-vis]').value, 'X-Caption': encodeURIComponent($('[data-cap]').value.trim()) } });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || 'Could not post.');
        sh.close(); POC.fx?.cheer?.(kind === 'duet' ? '👯 Duet posted!' : '✂️ Stitch posted!');
        setTimeout(() => { location.href = `/reels?r=${d.id}`; }, 900);
      } catch (e) { $('[data-err]').textContent = e.message; postBtn.disabled = false; postBtn.textContent = 'Post remix'; }
    });
    start();
  };
})();
