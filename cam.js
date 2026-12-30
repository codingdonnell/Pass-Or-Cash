// Pass or Cash: shared camera helpers for the 1:1 match, group rooms, Go Live and the post/reel recorders.
//   POC.Cam.switchCamera(...)  front/back on phones (facingMode), next camera on computers (deviceId), swapped into the
//                              live stream and every RTCRtpSender with replaceTrack, so the call or stream never drops.
//   POC.Cam.explain(err) / help(el, err, retry)   plain-language camera/mic errors with how to allow access.
//   POC.Cam.Mixer               draws a camera onto a fixed-size canvas so a MediaRecorder keeps recording across a
//                              camera switch (MediaRecorder stops if its stream's tracks change).
window.POC = window.POC || {};
POC.Cam = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent || ''));

  function explain(err) {
    const n = err && err.name;
    if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return 'Camera or microphone access is blocked for Pass or Cash.';
    if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') return 'No camera or microphone was found on this device.';
    if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'Your camera is busy. Close other apps or tabs using it, then try again.';
    if (!navigator.mediaDevices?.getUserMedia) return 'This browser can\'t use the camera here. Open passorcash.com in Chrome, Safari or Firefox over https.';
    return (err && err.message) || 'Could not start your camera.';
  }
  // How to turn access back on, for the browser in use.
  function howTo() {
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/.test(ua)) return 'On iPhone: tap <b>aA</b> in the address bar › <b>Website Settings</b> › set Camera and Microphone to <b>Allow</b>, or Settings › Safari › Camera. Then reload.';
    if (/Android/.test(ua)) return 'On Android Chrome: tap the <b>🔒</b> or <b>⚙</b> next to the address › <b>Permissions</b> › allow Camera and Microphone. Then reload.';
    if (/Firefox/.test(ua)) return 'In Firefox: click the <b>camera icon</b> in the address bar and remove the block, then reload.';
    if (/Safari/.test(ua) && !/Chrome/.test(ua)) return 'In Safari: Safari › <b>Settings for passorcash.com</b> › Camera and Microphone › <b>Allow</b>. Then reload.';
    return 'Click the <b>🔒 / camera icon</b> at the left of the address bar › allow <b>Camera</b> and <b>Microphone</b>, then reload.';
  }
  // A glass help box in `el` with what went wrong, how to fix it and an optional "Try again" button.
  function help(el, err, retry) {
    if (!el) return;
    const blocked = ['NotAllowedError', 'SecurityError', 'PermissionDeniedError'].includes(err && err.name);
    el.innerHTML = `<div class="pop-help" role="alert"><p class="font-bold mb-1">📷 ${esc(explain(err))}</p>${blocked ? `<p>${howTo()}</p>` : ''}
      ${retry ? '<button type="button" class="pop-help-retry mt-2 match-btn px-4 py-1.5 rounded-lg text-sm font-bold">Try again</button>' : ''}</div>`;
    el.classList.remove('hidden');
    el.querySelector('.pop-help-retry')?.addEventListener('click', () => { el.classList.add('hidden'); el.innerHTML = ''; retry(); });
  }

  async function videoInputs() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { return []; }
  }
  // Is there another camera to switch to? Phones always have front/back; computers need 2+ cameras.
  async function canSwitch() {
    const list = await videoInputs();
    return list.length > 1 || (isPhone() && list.length > 0);
  }
  const facingOf = (track) => (track && track.getSettings ? track.getSettings().facingMode || null : null);

  // A new video track from the other camera. base = the page's size / frame-rate constraints.
  async function nextVideoTrack(old, base = {}) {
    const { facingMode, deviceId, ...rest } = base; // eslint-disable-line no-unused-vars
    const face = facingOf(old);
    const want = face === 'environment' ? 'user' : 'environment';
    const tryGet = async (video) => (await navigator.mediaDevices.getUserMedia({ video, audio: false })).getVideoTracks()[0];
    if (face || isPhone()) {
      // Phones usually can't open both cameras at once: release the current one first, re-open it if the switch fails.
      const wasOn = old ? old.enabled : true;
      old?.stop();
      try { return await tryGet({ ...rest, facingMode: { exact: want } }); }
      catch (e1) {
        try { return await tryGet({ ...rest, facingMode: want }); }
        catch {
          const back = await tryGet({ ...rest, facingMode: face || 'user' }).catch(() => null);
          if (back) { back.enabled = wasOn; back.__restored = true; return back; }
          throw e1;
        }
      }
    }
    const list = await videoInputs();
    if (list.length < 2) throw Object.assign(new Error('Only one camera was found.'), { name: 'OnlyOneCamera' });
    const cur = old && old.getSettings ? old.getSettings().deviceId : null;
    const i = list.findIndex((d) => d.deviceId === cur);
    const next = list[(i + 1) % list.length];
    return tryGet({ ...rest, deviceId: { exact: next.deviceId } });
  }

  // Swap the camera inside `stream` (and every sender carrying it) without renegotiating.
  //   stream: the MediaStream whose video track is replaced (kept as the same object)
  //   senders: RTCRtpSenders to update (only those currently sending the old track, or an empty video sender)
  //   base: getUserMedia video constraints to keep (size / frame rate)
  // Returns { track, facing }.
  async function switchCamera({ stream, senders = [], base = {}, video } = {}) {
    const old = stream?.getVideoTracks()[0] || null;
    const enabled = old ? old.enabled : true;
    const track = await nextVideoTrack(old, base);
    track.enabled = enabled;
    if (old) { stream.removeTrack(old); if (old.readyState !== 'ended') old.stop(); }
    stream.addTrack(track);
    await Promise.all(senders.filter((s) => s && (s.track === old || (!s.track && s.__kind === 'video') || (s.track && s.track.kind === 'video' && s.track.readyState === 'ended')))
      .map((s) => s.replaceTrack(track).catch((e) => console.warn('replaceTrack', e))));
    if (video) mirror(video, track);
    return { track, facing: facingOf(track), restored: !!track.__restored };
  }
  // Selfie view: mirror the preview of a front camera (what the other side sees is never mirrored).
  function mirror(video, track) {
    if (!video) return;
    const f = facingOf(track || video.srcObject?.getVideoTracks?.()[0]);
    video.classList.toggle('pop-mirror', f === 'user' || (!f && isPhone()));
  }

  // Draws whatever camera is current onto a fixed-size canvas; record mixer.stream instead of the camera stream.
  class Mixer {
    constructor({ width, height, fps = 24, audio = null, fit = 'cover' } = {}) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = width; this.canvas.height = height; this.fit = fit;
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.video = document.createElement('video'); this.video.muted = true; this.video.playsInline = true;
      this.stream = this.canvas.captureStream ? this.canvas.captureStream(fps) : null;
      if (this.stream && audio) this.stream.addTrack(audio);
      this.timer = setInterval(() => this.draw(), 1000 / fps);
    }
    setSource(track) {
      if (!track) return;
      this.video.srcObject = new MediaStream([track]);
      this.video.play().catch(() => {});
    }
    draw() {
      const { ctx, canvas: c, video: v } = this;
      if (!v.videoWidth || v.readyState < 2) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); return; }
      const t = v.srcObject?.getVideoTracks()[0];
      if (t && !t.enabled) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); return; }
      const s = this.fit === 'contain' ? Math.min(c.width / v.videoWidth, c.height / v.videoHeight) : Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
      const w = v.videoWidth * s, h = v.videoHeight * s;
      if (this.fit === 'contain') { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(v, (c.width - w) / 2, (c.height - h) / 2, w, h);
    }
    stop() { clearInterval(this.timer); this.video.srcObject = null; this.stream?.getVideoTracks().forEach((t) => t.stop()); }
  }

  return { explain, help, howTo, videoInputs, canSwitch, facingOf, nextVideoTrack, switchCamera, mirror, isPhone, Mixer };
})();
