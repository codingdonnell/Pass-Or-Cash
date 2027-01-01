// Pass or Cash: shared camera helpers for the 1:1 match, group rooms, Go Live and the post/reel recorders.
//   POC.Cam.switchCamera(...)  front/back on phones (facingMode), next camera on computers (deviceId), swapped into the
//                              live stream and every RTCRtpSender with replaceTrack, so the call or stream never drops.
//   POC.Cam.flip({ button, stream, senders, base, video, onTrack })   one tap on any flip button (busy state, preview
//                              re-attach, recorder/filter update, toast on failure); POC.Cam.showFlip(btn, stream) shows it.
//   POC.Cam.explain(err) / help(el, err, retry)   plain-language camera/mic errors with how to allow access.
//   POC.Cam.Mixer               draws a camera onto a fixed-size canvas so a MediaRecorder keeps recording across a
//                              camera switch (MediaRecorder stops if its stream's tracks change).
window.POC = window.POC || {};
POC.Cam = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Phones and tablets have a front and a back camera. Android Chrome's "Desktop site" mode sends a Linux desktop
  // user agent, so a touch-only screen (or userAgentData.mobile) counts too.
  const isPhone = () => {
    const ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
    if (navigator.userAgentData && navigator.userAgentData.mobile) return true;
    if (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua)) return true;
    try { if (navigator.maxTouchPoints > 0 && /Linux|X11|CrOS/.test(ua) && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches) return true; } catch {}
    return false;
  };
  function explain(err) {
    const n = err && err.name;
    if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return 'Camera or microphone access is blocked for Pass or Cash.';
    if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') return 'No camera or microphone was found on this device.';
    if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'Your camera is busy. Close other apps or tabs using it, then try again.';
    if (n === 'OnlyOneCamera') return 'Couldn\'t switch cameras: only one camera is available on this device.';
    if (n === 'SwitchFailed') return 'Couldn\'t open the other camera, so you\'re still on this one.';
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
    if (isPhone()) return true; // don't wait on enumerateDevices (empty before permission on some phones)
    const list = await videoInputs();
    return list.filter((d) => d.deviceId).length > 1 || list.length > 1;
  }
  const FRONT = /front|user|facetime|selfie/i, BACK = /back|rear|environment|world/i;
  const settingsOf = (t) => { try { return (t && t.getSettings && t.getSettings()) || {}; } catch { return {}; } };
  const devId = (t) => settingsOf(t).deviceId || '';
  // Which way a camera faces: what the browser reports, else its label ("camera2 1, facing back"), else the side we asked for.
  // Android Chrome can leave facingMode out of getSettings(); without the fallbacks every tap asked for the back camera again.
  function facingOf(track) {
    if (!track) return null;
    const f = settingsOf(track).facingMode;
    if (f === 'user' || f === 'environment') return f;
    const l = track.label || '';
    if (BACK.test(l)) return 'environment';
    if (FRONT.test(l)) return 'user';
    return track.__facing || null;
  }
  const busy = (e) => /NotReadableError|TrackStartError|AbortError/.test((e && e.name) || '');
  async function gum(video) { return (await navigator.mediaDevices.getUserMedia({ video, audio: false })).getVideoTracks()[0]; }
  // Chrome on Android can take a moment to let go of a camera after stop(): retry "camera busy" a couple of times.
  async function gumRetry(video, tries = 3) {
    for (let i = 0; ; i++) {
      try { return await gum(video); } catch (e) { if (i >= tries - 1 || !busy(e)) throw e; await sleep(250 * (i + 1)); }
    }
  }

  // A new video track from the other camera. base = the page's size / frame-rate constraints.
  // Phones: the current camera is released first (most can't open two at once), then the other side is opened by
  // facingMode {exact}, by device label, by facingMode ideal, then by any other deviceId. A result that is still the
  // same camera doesn't count. If nothing opens, the old camera is re-opened (track.__restored) so video never drops.
  async function nextVideoTrack(old, base = {}) {
    const { facingMode, deviceId, ...rest } = base; // eslint-disable-line no-unused-vars
    const oldId = devId(old), oldLabel = old ? old.label : '';
    const wasOn = old ? old.enabled : true;
    if (isPhone() || settingsOf(old).facingMode) {
      const face = facingOf(old) || 'user'; // every screen opens the selfie camera first
      const want = face === 'environment' ? 'user' : 'environment';
      const before = await videoInputs(); // while the camera is open, so labels and ids are filled in
      if (old && old.readyState !== 'ended') old.stop();
      await sleep(80);
      const differs = (t) => {
        const f = facingOf(t);
        if (f && settingsOf(t).facingMode) return f === want;
        const id = devId(t);
        if (id && oldId) return id !== oldId;
        if (f) return f === want;
        return !(t.label && oldLabel && t.label === oldLabel);
      };
      const others = before.filter((d) => d.deviceId && d.deviceId !== oldId);
      const byLabel = others.find((d) => (want === 'environment' ? BACK : FRONT).test(d.label || ''));
      const anyOther = others.find((d) => d !== byLabel && !(want === 'environment' ? FRONT : BACK).test(d.label || ''));
      const attempts = [
        { ...rest, facingMode: { exact: want } },
        byLabel && { ...rest, deviceId: { exact: byLabel.deviceId } },
        { ...rest, facingMode: want },
        anyOther && { ...rest, deviceId: { exact: anyOther.deviceId } },
        { facingMode: { exact: want } } // the page's size / frame-rate limits can be too strict for the other camera
      ].filter(Boolean);
      let firstErr = null;
      for (const c of attempts) {
        let t = null;
        try { t = await gumRetry(c); } catch (e) { firstErr = firstErr || e; continue; }
        if (t && differs(t)) { if (!settingsOf(t).facingMode && !facingOf(t)) t.__facing = want; else if (!settingsOf(t).facingMode) t.__facing = facingOf(t); return t; }
        t?.stop(); await sleep(80);
      }
      // Couldn't open the other camera: bring the one we had back so the call / stream / recording keeps its video.
      const back = await gumRetry(oldId ? { ...rest, deviceId: { exact: oldId } } : { ...rest, facingMode: face })
        .catch(() => gumRetry({ ...rest, facingMode: face }).catch(() => null));
      const err = firstErr && busy(firstErr) ? firstErr : Object.assign(new Error('Could not open the other camera.'), { name: 'SwitchFailed', cause: firstErr });
      if (back) { back.enabled = wasOn; back.__restored = true; back.__err = err; if (!settingsOf(back).facingMode) back.__facing = face; return back; }
      throw err;
    }
    // Computers: the next camera in the list, opened while the current one still runs; if the device can't run two,
    // release the current one and try again.
    const list = (await videoInputs()).filter((d) => d.deviceId);
    if (list.length < 2) throw Object.assign(new Error('Only one camera was found.'), { name: 'OnlyOneCamera' });
    const i = list.findIndex((d) => d.deviceId === oldId);
    const next = list[(i + 1) % list.length].deviceId === oldId ? list.find((d) => d.deviceId !== oldId) : list[(i + 1) % list.length];
    try { return await gum({ ...rest, deviceId: { exact: next.deviceId } }); }
    catch (e) {
      if (!busy(e) || !old) throw e;
      old.stop(); await sleep(150);
      try { return await gumRetry({ ...rest, deviceId: { exact: next.deviceId } }); }
      catch (e2) {
        const back = await gumRetry({ ...rest, deviceId: { exact: oldId } }).catch(() => null);
        if (back) { back.enabled = wasOn; back.__restored = true; back.__err = e2; return back; }
        throw e2;
      }
    }
  }

  // Show a <video> the (same or new) stream again after a switch: reset srcObject so the element picks up the new
  // track, play() it (Android Chrome can leave a re-assigned element paused on a black frame) and set the mirror.
  function attach(video, stream, track) {
    if (!video || !stream) return;
    video.srcObject = null; video.srcObject = stream;
    const p = video.play && video.play(); if (p && p.catch) p.catch(() => {});
    mirror(video, track || stream.getVideoTracks()[0]);
  }

  // Swap the camera inside `stream` (and every sender carrying it) without renegotiating.
  //   stream: the MediaStream whose video track is replaced (kept as the same object)
  //   senders: RTCRtpSenders to update (only those currently sending the old track, or an empty video sender)
  //   base: getUserMedia video constraints to keep (size / frame rate)
  // Returns { track, facing, restored, error }.
  async function switchCamera({ stream, senders = [], base = {}, video } = {}) {
    if (!stream) throw Object.assign(new Error('The camera is not on.'), { name: 'NotFoundError' });
    const old = stream.getVideoTracks()[0] || null;
    const enabled = old ? old.enabled : true;
    const hint = old ? old.contentHint : '';
    const track = await nextVideoTrack(old, base);
    track.enabled = enabled;
    if (hint) { try { track.contentHint = hint; } catch {} }
    stream.getVideoTracks().forEach((t) => { if (t === track) return; stream.removeTrack(t); if (t.readyState !== 'ended') t.stop(); });
    if (!stream.getVideoTracks().includes(track)) stream.addTrack(track);
    await Promise.all(senders.filter((s) => s && s.track !== track && (s.track === old || (!s.track && s.__kind === 'video') || (s.track && s.track.kind === 'video' && s.track.readyState === 'ended')))
      .map((s) => s.replaceTrack(track).catch((e) => console.warn('replaceTrack', e))));
    if (video) attach(video, stream, track);
    return { track, facing: facingOf(track), restored: !!track.__restored, error: track.__err || null };
  }

  // A small glass toast at the bottom of the screen (every camera screen has one, even where the page has none).
  function toast(text) {
    if (!text || !document.body) return;
    let el = document.getElementById('pop-cam-toast');
    if (!el) {
      el = document.createElement('div'); el.id = 'pop-cam-toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      el.style.cssText = 'position:fixed;left:50%;bottom:calc(88px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483000;max-width:min(92vw,420px);'
        + 'padding:10px 16px;border-radius:16px;font:600 14px/1.35 Inter,system-ui,sans-serif;color:#fff;text-align:center;pointer-events:none;'
        + 'background:rgba(36,20,56,.78);border:1px solid rgba(255,111,181,.55);box-shadow:0 0 24px rgba(255,111,181,.35),0 12px 32px rgba(0,0,0,.35);'
        + '-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);transition:opacity .25s;opacity:0';
      document.body.appendChild(el);
    }
    el.textContent = text; el.style.opacity = '1';
    clearTimeout(toast.t); toast.t = setTimeout(() => { el.style.opacity = '0'; }, 3200);
  }

  // Show a flip button once the camera is on: right away on phones (front + back), on computers when 2+ cameras are
  // plugged in (re-checked when a camera is plugged in or out).
  function showFlip(btn, stream) {
    if (!btn) return;
    btn.__camStream = stream;
    const set = (ok) => { const s = btn.__camStream; btn.classList.toggle('hidden', !(ok && s && s.getVideoTracks().length)); };
    if (isPhone()) set(true); else canSwitch().then(set);
    if (!btn.__devWatch && navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
      btn.__devWatch = true;
      navigator.mediaDevices.addEventListener('devicechange', () => { if (btn.__camStream) canSwitch().then(set); });
    }
  }

  // One tap on a flip button, the same on every screen: the button is disabled while switching (a double tap can't
  // race), the preview is re-attached, the page updates its recorder / filters in onTrack, and a failure or a silent
  // fall-back to the same camera shows a short toast. The call, stream or recording keeps going either way.
  //   opts: { button, stream, senders (array or () => array), base, video, previewStream, onTrack(track, result), notify(text) }
  async function flip(opts = {}) {
    const { button, stream, base = {}, video, previewStream, onTrack } = opts;
    const say = (t) => (opts.notify ? opts.notify(t) : toast(t));
    if (!stream) return null;
    if (button) { if (button.dataset.switching === '1') return null; button.dataset.switching = '1'; button.disabled = true; button.setAttribute('aria-busy', 'true'); }
    try {
      const senders = (typeof opts.senders === 'function' ? opts.senders() : opts.senders) || [];
      const r = await switchCamera({ stream, senders, base });
      if (video) attach(video, previewStream || stream, r.track);
      if (onTrack) { try { await onTrack(r.track, r); } catch (e) { console.warn('flip onTrack', e); } }
      if (r.restored) say(explain(r.error || { name: 'SwitchFailed' }));
      return r;
    } catch (e) {
      console.warn('switch camera', e);
      say(explain(e));
      return null;
    } finally {
      if (button) { delete button.dataset.switching; button.disabled = false; button.removeAttribute('aria-busy'); }
    }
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

  return { explain, help, howTo, videoInputs, canSwitch, facingOf, nextVideoTrack, switchCamera, attach, flip, showFlip, toast, mirror, isPhone, Mixer };
})();
