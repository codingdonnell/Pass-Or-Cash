// Pass or Cash: take a photo with the live camera, right on the site, anywhere a photo can be posted.
//   POC.PhotoCam.open({ facing, square, maxDim, quality, title })  → Promise<File|null>
//        Full-screen camera sheet on phones (large modal on computers): live preview, shutter, flip (POC.Cam.flip),
//        flash/torch when the camera has one, 3-second timer, grid. Then a review screen with filters, Retake and
//        Use photo. Resolves with a JPEG File (null when closed). Every camera track is stopped when it closes.
//        Front-camera preview is mirrored like a mirror, but the saved photo is un-mirrored (like Instagram).
//        No getUserMedia (http page, old browser, some in-app browsers) → the phone's own camera through
//        <input type=file accept="image/*" capture>, so it still works.
//   POC.PhotoCam.enhance(input, opts)   adds a "📷 Camera" button next to a file input's upload button. The photo is
//        handed to that input (DataTransfer + a change event), so it goes through exactly the same upload / post
//        pipeline, checks and size limits as a chosen file.
//   Any <input type="file" data-camera="user|environment"> on the page is enhanced automatically (also ones added
//   later, e.g. the shop listing form). Options: data-camera-square, data-camera-label, data-camera-icon.
window.POC = window.POC || {};
POC.PhotoCam = POC.PhotoCam || (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // Same looks as the live-camera filters (filters.js), applied to the still photo.
  const FILTERS = [
    ['none', 'Normal', 'none'],
    ['warm', 'Warm', 'sepia(0.35) saturate(1.35) brightness(1.05) hue-rotate(-10deg)'],
    ['neon', 'Neon', 'saturate(2.2) contrast(1.2) brightness(1.1)'],
    ['vapor', 'Vapor', 'hue-rotate(260deg) saturate(1.6) contrast(1.1)'],
    ['noir', 'Noir', 'grayscale(1) contrast(1.25) brightness(0.95)'],
    ['comic', 'Comic', 'saturate(2.4) contrast(1.8) brightness(1.05)']
  ];
  const canFilter = (() => { try { return 'filter' in document.createElement('canvas').getContext('2d'); } catch { return false; } })();
  const hasGum = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && window.isSecureContext !== false;
  const isPhone = () => (POC.Cam?.isPhone ? POC.Cam.isPhone() : /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''));
  const facingOf = (t) => (POC.Cam?.facingOf ? POC.Cam.facingOf(t) : ((t && t.getSettings && t.getSettings().facingMode) || null));

  function css() {
    if (document.getElementById('poc-pcam-css')) return;
    const st = document.createElement('style'); st.id = 'poc-pcam-css';
    st.textContent = `
.pcam-wrap{position:fixed;inset:0;z-index:2147482000;display:flex;align-items:center;justify-content:center;background:rgba(8,4,20,.72);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);animation:pcamIn .22s ease-out}
@keyframes pcamIn{from{opacity:0}to{opacity:1}}
.pcam{position:relative;display:flex;flex-direction:column;width:100vw;height:100dvh;height:100vh;max-width:100vw;overflow:hidden;color:#fff;font-family:Inter,system-ui,sans-serif;
  background:radial-gradient(120% 80% at 10% 0%,rgba(167,139,250,.28),transparent 60%),radial-gradient(120% 80% at 100% 100%,rgba(255,111,181,.22),transparent 60%),#0c0618}
@supports(height:100dvh){.pcam{height:100dvh}}
@media (min-width:768px){.pcam{width:min(960px,94vw);height:min(760px,92vh);border-radius:28px;border:1px solid rgba(167,139,250,.45);box-shadow:0 0 0 1px rgba(87,216,255,.15),0 0 60px rgba(167,139,250,.35),0 30px 80px rgba(0,0,0,.55)}}
.pcam-top,.pcam-bot{position:relative;z-index:3;display:flex;align-items:center;gap:8px;padding:10px 12px;padding-top:max(10px,env(safe-area-inset-top,0px))}
.pcam-bot{justify-content:space-around;padding:14px 12px;padding-bottom:max(16px,env(safe-area-inset-bottom,0px))}
.pcam-title{flex:1;min-width:0;font-weight:800;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 0 14px rgba(255,111,181,.6)}
.pcam-ic{flex:none;min-width:44px;height:44px;padding:0 10px;white-space:nowrap;display:inline-flex!important;align-items:center;justify-content:center;gap:4px;border-radius:9999px;display:inline-grid;place-items:center;font:700 14px/1 Inter,system-ui,sans-serif;color:#fff;cursor:pointer;
  background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);transition:background .15s,box-shadow .15s,transform .1s}
.pcam-ic:hover{background:rgba(255,255,255,.16)}.pcam-ic:active{transform:scale(.94)}
.pcam-ic[aria-pressed="true"]{background:linear-gradient(135deg,rgba(255,111,181,.55),rgba(87,216,255,.45));border-color:rgba(255,255,255,.55);box-shadow:0 0 16px rgba(255,111,181,.55)}
.pcam-ic:disabled{opacity:.45;cursor:default}
.pcam-ic.hidden,.pcam .hidden{display:none!important}
.pcam-stage{position:relative;flex:1;min-height:0;margin:0 8px;border-radius:22px;overflow:hidden;background:#000;border:1px solid rgba(87,216,255,.22);box-shadow:inset 0 0 40px rgba(167,139,250,.15)}
@media (max-width:767px){.pcam-stage{margin:0;border-radius:0;border:0}}
.pcam-stage video,.pcam-stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
.pcam-stage video.pop-mirror{transform:scaleX(-1)}
.pcam-grid{position:absolute;inset:0;pointer-events:none;z-index:2;background-image:linear-gradient(to right,transparent calc(33.33% - .5px),rgba(255,255,255,.45) calc(33.33% - .5px),rgba(255,255,255,.45) calc(33.33% + .5px),transparent calc(33.33% + .5px),transparent calc(66.66% - .5px),rgba(255,255,255,.45) calc(66.66% - .5px),rgba(255,255,255,.45) calc(66.66% + .5px),transparent calc(66.66% + .5px)),linear-gradient(to bottom,transparent calc(33.33% - .5px),rgba(255,255,255,.45) calc(33.33% - .5px),rgba(255,255,255,.45) calc(33.33% + .5px),transparent calc(33.33% + .5px),transparent calc(66.66% - .5px),rgba(255,255,255,.45) calc(66.66% - .5px),rgba(255,255,255,.45) calc(66.66% + .5px),transparent calc(66.66% + .5px))}
.pcam-sq{position:absolute;z-index:2;pointer-events:none;left:50%;top:50%;transform:translate(-50%,-50%);width:min(86%,86vh);aspect-ratio:1;border-radius:50%;box-shadow:0 0 0 9999px rgba(8,4,20,.45),0 0 0 2px rgba(87,216,255,.8),0 0 24px rgba(87,216,255,.6)}
.pcam-count{position:absolute;inset:0;z-index:4;display:grid;place-items:center;font-size:120px;font-weight:900;pointer-events:none;color:#fff;text-shadow:0 0 30px #ff6fb5,0 0 60px #57d8ff}
.pcam-count span{animation:pcamPop .9s ease-out both}@keyframes pcamPop{0%{transform:scale(1.6);opacity:0}30%{opacity:1}100%{transform:scale(.8);opacity:.2}}
.pcam-flash{position:absolute;inset:0;z-index:5;background:#fff;pointer-events:none;animation:pcamFlash .35s ease-out forwards}@keyframes pcamFlash{from{opacity:.85}to{opacity:0}}
.pcam-shutter{flex:none;width:76px;height:76px;border-radius:50%;cursor:pointer;position:relative;border:0;background:conic-gradient(from 180deg,#ff6fb5,#a78bfa,#57d8ff,#ff6fb5);box-shadow:0 0 24px rgba(255,111,181,.6),0 0 44px rgba(87,216,255,.35);transition:transform .12s}
.pcam-shutter::after{content:"";position:absolute;inset:6px;border-radius:50%;background:#fff;border:3px solid #0c0618;transition:transform .12s}
.pcam-shutter:active::after{transform:scale(.88)}.pcam-shutter:disabled{opacity:.5}
.pcam-side{width:64px;display:flex;justify-content:center}
.pcam-help{position:absolute;inset:0;z-index:6;display:grid;place-items:center;padding:18px;overflow:auto}
.pcam-help .box{max-width:420px;width:100%;padding:18px;border-radius:20px;text-align:center;font-size:14px;line-height:1.45;background:rgba(36,20,56,.82);border:1px solid rgba(255,111,181,.5);box-shadow:0 0 30px rgba(255,111,181,.3);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}
.pcam-help .box b{color:#57d8ff}
.pcam-help .row{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:12px}
.pcam-btn{min-height:44px;padding:0 18px;border-radius:9999px;font:800 15px/1 Inter,system-ui,sans-serif;cursor:pointer;color:#fff;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.1)}
.pcam-btn.primary{border:0;color:#1a0b2e;background:linear-gradient(100deg,#ff6fb5,#ffcf64 55%,#57d8ff);box-shadow:0 0 22px rgba(255,111,181,.55)}
.pcam-filters{position:relative;z-index:3;display:flex;gap:8px;overflow-x:auto;padding:10px 12px 0;scrollbar-width:none;max-width:100%}
.pcam-filters::-webkit-scrollbar{display:none}
.pcam-chip{flex:none;min-height:36px;padding:0 14px;border-radius:9999px;font:700 13px/1 Inter,system-ui,sans-serif;color:#fff;cursor:pointer;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18)}
.pcam-chip[aria-pressed="true"]{background:linear-gradient(135deg,rgba(255,111,181,.6),rgba(167,139,250,.6));border-color:#fff;box-shadow:0 0 14px rgba(255,111,181,.5)}
.pcam-review .pcam-bot{gap:10px}.pcam-review .pcam-btn{flex:1;max-width:220px}
.pcam-launch{display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;font-weight:700;color:#fff;border:1px solid rgba(167,139,250,.55);background:linear-gradient(135deg,rgba(255,111,181,.28),rgba(87,216,255,.22));box-shadow:0 0 14px rgba(167,139,250,.3)}
.pcam-launch:hover{box-shadow:0 0 20px rgba(255,111,181,.5)}
@media (prefers-reduced-motion: reduce){.pcam-wrap,.pcam-count span,.pcam-flash{animation:none}}`;
    document.head.appendChild(st);
  }

  // The phone's own camera app, for browsers that can't run the live camera here. Must run inside the tap.
  function nativeCapture(facing, resolve) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', facing === 'user' ? 'user' : 'environment');
    inp.className = 'pcam-native'; inp.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; inp.remove(); resolve(f || null); }, { once: true });
    window.addEventListener('focus', () => setTimeout(() => { if (document.body.contains(inp) && !(inp.files && inp.files.length)) { inp.remove(); resolve(null); } }, 1500), { once: true });
    POC.PhotoCam.lastFallback = inp;
    inp.click();
    return inp;
  }

  // A picture from the camera app, redrawn as a JPEG within maxDim (smaller upload, no location metadata).
  function normalize(file, { maxDim, quality, square }) {
    return new Promise((resolve) => {
      if (!file || !/^image\//.test(file.type)) return resolve(file);
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
        if (square) { const s = Math.min(sw, sh); sx = (sw - s) / 2; sy = (sh - s) / 2; sw = sh = s; }
        const k = Math.min(1, maxDim / Math.max(sw, sh));
        const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
        c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => resolve(b ? new File([b], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' }) : file), 'image/jpeg', quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  let active = null; // the open sheet (one at a time)
  function open(opts = {}) {
    const o = { facing: 'environment', square: false, maxDim: 2048, quality: 0.88, title: 'Take a photo', filters: true, ...opts };
    if (active) active.close(null);
    // No live camera in this browser: hand over to the phone's camera app (still inside the tap).
    if (!hasGum()) {
      return new Promise((resolve) => nativeCapture(o.facing, resolve)).then((f) => (f ? normalize(f, o) : null));
    }
    css();
    return new Promise((resolve) => {
      let stream = null, done = false, facing = o.facing, torchOn = false, timer = 0, grid = false, shot = null, filter = 'none', counting = null;
      const prevFocus = document.activeElement;
      const wrap = document.createElement('div');
      wrap.className = 'pcam-wrap'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', o.title);
      wrap.innerHTML = `<div class="pcam" data-pcam>
        <div class="pcam-top"><button type="button" class="pcam-ic" data-close aria-label="Close camera">✕</button><div class="pcam-title">${esc(o.title)}</div>
          <button type="button" class="pcam-ic hidden" data-torch aria-pressed="false" aria-label="Flash">⚡</button>
          <button type="button" class="pcam-ic" data-timer aria-pressed="false" aria-label="3 second timer">⏱ <span data-tl>Off</span></button>
          <button type="button" class="pcam-ic" data-grid aria-pressed="false" aria-label="Grid">#</button></div>
        <div class="pcam-stage" data-stage><video data-video playsinline muted autoplay></video><div class="pcam-grid hidden" data-gridov></div>${o.square ? '<div class="pcam-sq"></div>' : ''}
          <div class="pcam-help" data-help><div class="box">📷 Starting your camera…</div></div></div>
        <div class="pcam-filters hidden" data-filters>${FILTERS.map(([k, n]) => `<button type="button" class="pcam-chip" data-f="${k}" aria-pressed="${k === 'none'}">${n}</button>`).join('')}</div>
        <div class="pcam-bot" data-capbar><div class="pcam-side"><button type="button" class="pcam-ic" data-gallery aria-label="Choose from your photos">🖼</button></div>
          <button type="button" class="pcam-shutter" data-shutter aria-label="Take photo" disabled></button>
          <div class="pcam-side"><button type="button" class="pcam-ic hidden" data-flip aria-label="Switch camera">🔄</button></div></div>
        <div class="pcam-bot hidden" data-revbar><button type="button" class="pcam-btn" data-retake>↺ Retake</button><button type="button" class="pcam-btn primary" data-use>Use photo</button></div>
      </div>`;
      document.body.appendChild(wrap);
      const $ = (s) => wrap.querySelector(s);
      const video = $('[data-video]'), stage = $('[data-stage]'), help = $('[data-help]');
      const prevOverflow = document.documentElement.style.overflow; document.documentElement.style.overflow = 'hidden';

      const stopAll = () => { stream?.getTracks().forEach((t) => { try { t.stop(); } catch {} }); video.srcObject = null; };
      function close(file) {
        if (done) return; done = true;
        clearInterval(counting); stopAll(); stream = null;
        window.removeEventListener('keydown', onKey, true);
        document.documentElement.style.overflow = prevOverflow;
        wrap.remove(); active = null; POC.PhotoCam.lastStream = null;
        try { prevFocus?.focus?.({ preventScroll: true }); } catch {}
        resolve(file || null);
      }
      // Esc closes only the camera (not the composer or sheet under it).
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(null); } };
      window.addEventListener('keydown', onKey, true);
      active = { close, get stream() { return stream; } };

      const showHelp = (html) => { help.innerHTML = `<div class="box" role="alert">${html}</div>`; help.classList.remove('hidden'); };
      const track = () => stream?.getVideoTracks()[0] || null;
      function syncTorch() {
        const t = track(); let caps = {};
        try { caps = (t && t.getCapabilities && t.getCapabilities()) || {}; } catch {}
        const ok = !!caps.torch;
        $('[data-torch]').classList.toggle('hidden', !ok);
        if (!ok) torchOn = false;
        $('[data-torch]').setAttribute('aria-pressed', String(torchOn));
        if (ok && torchOn) t.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
      }
      const base = { width: { ideal: 1920 }, height: { ideal: 1920 } };
      async function start() {
        help.innerHTML = '<div class="box">📷 Starting your camera…</div>'; help.classList.remove('hidden');
        try {
          stopAll();
          stream = await navigator.mediaDevices.getUserMedia({ video: { ...base, facingMode: facing }, audio: false });
          if (done) { stopAll(); return; }
          POC.PhotoCam.lastStream = stream;
          const t = track(); if (t && !facingOf(t)) t.__facing = facing;
          video.srcObject = stream; video.play?.().catch(() => {});
          mirror();
          help.classList.add('hidden'); help.innerHTML = '';
          $('[data-shutter]').disabled = false;
          if (POC.Cam?.showFlip) POC.Cam.showFlip($('[data-flip]'), stream); else $('[data-flip]').classList.toggle('hidden', !isPhone());
          syncTorch();
        } catch (e) {
          stream = null; $('[data-shutter]').disabled = true;
          const blocked = ['NotAllowedError', 'SecurityError', 'PermissionDeniedError'].includes(e && e.name);
          const msg = POC.Cam ? POC.Cam.explain(e) : (blocked ? 'Camera access is blocked for Pass or Cash.' : 'Could not start your camera.');
          const how = blocked ? (POC.Cam?.howTo ? POC.Cam.howTo() : 'On Android Chrome: tap the <b>🔒</b> or <b>⚙</b> next to the address › <b>Permissions</b> › <b>Camera</b> › <b>Allow</b>. Then reload.') : '';
          showHelp(`<p style="font-weight:800;margin-bottom:6px">📷 ${esc(msg)}</p>${how ? `<p data-howto>${how}</p>` : ''}
            <div class="row"><button type="button" class="pcam-btn primary" data-retry>Try again</button><button type="button" class="pcam-btn" data-native>Use phone camera</button><button type="button" class="pcam-btn" data-gallery2>Choose a photo</button></div>`);
          help.querySelector('[data-retry]').onclick = () => start();
          help.querySelector('[data-native]').onclick = () => nativeCapture(facing, async (f) => { if (f) close(await normalize(f, o)); });
          help.querySelector('[data-gallery2]').onclick = () => gallery();
        }
      }
      function mirror() {
        const t = track(); const f = facingOf(t) || (t && t.__facing) || facing;
        video.classList.toggle('pop-mirror', f === 'user');
      }
      function gallery() {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp';
        inp.style.cssText = 'position:fixed;left:-9999px;opacity:0'; document.body.appendChild(inp);
        inp.onchange = async () => { const f = inp.files[0]; inp.remove(); if (f) close(await normalize(f, o)); };
        inp.click();
      }

      // Shutter: grab the frame un-mirrored (the way the camera saw it), cropped to a square for profile pictures.
      function capture() {
        const v = video; const vw = v.videoWidth, vh = v.videoHeight;
        if (!vw || !vh) return;
        let sx = 0, sy = 0, sw = vw, sh = vh;
        if (o.square) { const s = Math.min(vw, vh); sx = (vw - s) / 2; sy = (vh - s) / 2; sw = sh = s; }
        const k = Math.min(1, o.maxDim / Math.max(sw, sh));
        const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
        c.getContext('2d').drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
        shot = c;
        if (!reduced()) { const fl = document.createElement('div'); fl.className = 'pcam-flash'; stage.appendChild(fl); setTimeout(() => fl.remove(), 400); }
        stopAll(); stream = null; POC.PhotoCam.lastStream = null; // the camera is off while reviewing
        review();
      }
      function render(key) {
        const out = document.createElement('canvas'); out.width = shot.width; out.height = shot.height;
        const ctx = out.getContext('2d'); const f = FILTERS.find((x) => x[0] === key);
        if (canFilter && f && f[2] !== 'none') ctx.filter = f[2];
        ctx.drawImage(shot, 0, 0); return out;
      }
      function review() {
        wrap.querySelector('.pcam').classList.add('pcam-review');
        video.classList.add('hidden'); stage.querySelector('img[data-shot]')?.remove();
        const img = document.createElement('img'); img.dataset.shot = '1'; img.alt = 'Your photo'; stage.prepend(img);
        const paint = () => { const f = FILTERS.find((x) => x[0] === filter); img.style.filter = f && f[2] !== 'none' ? f[2] : ''; };
        img.src = shot.toDataURL('image/jpeg', 0.9); paint();
        $('[data-capbar]').classList.add('hidden'); $('[data-revbar]').classList.remove('hidden');
        ['[data-torch]', '[data-timer]', '[data-grid]'].forEach((s) => $(s).classList.add('hidden'));
        $('[data-gridov]').classList.add('hidden');
        $('[data-filters]').classList.toggle('hidden', !(o.filters && canFilter));
        wrap.querySelectorAll('[data-f]').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.f === filter)); b.onclick = () => { filter = b.dataset.f; wrap.querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); paint(); }; });
        $('[data-use]').focus?.({ preventScroll: true });
      }
      function retake() {
        wrap.querySelector('.pcam').classList.remove('pcam-review');
        shot = null; stage.querySelector('img[data-shot]')?.remove(); video.classList.remove('hidden');
        $('[data-capbar]').classList.remove('hidden'); $('[data-revbar]').classList.add('hidden'); $('[data-filters]').classList.add('hidden');
        ['[data-timer]', '[data-grid]'].forEach((s) => $(s).classList.remove('hidden'));
        $('[data-gridov]').classList.toggle('hidden', !grid);
        $('[data-shutter]').disabled = true; $('[data-flip]').classList.add('hidden');
        start();
      }
      async function shutter() {
        if (!stream || counting) return;
        if (!timer) return capture();
        const btn = $('[data-shutter]'); btn.disabled = true;
        const ov = document.createElement('div'); ov.className = 'pcam-count'; ov.setAttribute('aria-live', 'assertive'); stage.appendChild(ov);
        let n = timer;
        await new Promise((r) => {
          const tick = () => { if (done) return r(); if (n <= 0) { clearInterval(counting); r(); return; } ov.innerHTML = `<span>${n}</span>`; n--; };
          tick(); counting = setInterval(tick, 1000);
        });
        counting = null; ov.remove(); btn.disabled = false;
        if (!done && stream) capture();
      }

      $('[data-close]').onclick = () => close(null);
      wrap.addEventListener('click', (e) => { if (e.target === wrap) close(null); });
      $('[data-shutter]').onclick = shutter;
      $('[data-gallery]').onclick = gallery;
      $('[data-retake]').onclick = retake;
      $('[data-use]').onclick = () => {
        const btn = $('[data-use]'); btn.disabled = true; btn.textContent = 'Saving…';
        render(filter).toBlob((b) => close(b ? new File([b], `camera-${Date.now()}.jpg`, { type: 'image/jpeg', lastModified: Date.now() }) : null), 'image/jpeg', o.quality);
      };
      $('[data-grid]').onclick = () => { grid = !grid; $('[data-grid]').setAttribute('aria-pressed', String(grid)); $('[data-gridov]').classList.toggle('hidden', !grid); };
      $('[data-timer]').onclick = () => { timer = timer ? 0 : 3; $('[data-timer]').setAttribute('aria-pressed', String(!!timer)); $('[data-tl]').textContent = timer ? '3s' : 'Off'; };
      $('[data-torch]').onclick = async () => {
        const t = track(); if (!t) return;
        torchOn = !torchOn;
        try { await t.applyConstraints({ advanced: [{ torch: torchOn }] }); } catch { torchOn = false; POC.Cam?.toast?.('This camera has no flash.'); }
        $('[data-torch]').setAttribute('aria-pressed', String(torchOn));
      };
      $('[data-flip]').onclick = async () => {
        const b = $('[data-flip]');
        if (!stream || b.disabled) return;
        if (POC.Cam?.flip) {
          await POC.Cam.flip({ button: b, stream, video, base, onTrack: (t) => { const f = facingOf(t); if (f) facing = f; } });
          if (done) { stopAll(); return; }
          POC.PhotoCam.lastStream = stream; torchOn = false; mirror(); syncTorch();
        } else { facing = facing === 'user' ? 'environment' : 'user'; torchOn = false; start(); }
      };
      start();
    });
  }

  // "📷 Camera" next to a file input: the photo goes into that input, so the page's own change handler uploads it.
  function enhance(input, opts = {}) {
    if (!input || input.__pcam) return null;
    input.__pcam = true;
    const d = input.dataset;
    const facing = opts.facing || (d.camera === 'user' ? 'user' : 'environment');
    const square = opts.square ?? ('cameraSquare' in d);
    const label = opts.label || d.cameraLabel || 'Camera';
    const host = input.closest('label') || input;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pcam-launch ' + (opts.className || d.cameraClass || 'px-4 py-2 rounded-lg text-sm');
    btn.dataset.pcamFor = input.id || '';
    btn.setAttribute('aria-label', d.cameraAria || 'Take a photo with your camera');
    btn.title = 'Take a photo';
    btn.innerHTML = 'cameraIcon' in d ? '<span aria-hidden="true">📷</span>' : `<span aria-hidden="true">📷</span> ${esc(label)}`;
    host.insertAdjacentElement('afterend', btn);
    css();
    btn.addEventListener('click', async () => {
      const file = await open({ facing, square, title: d.cameraTitle || (square ? 'Profile photo' : 'Take a photo') });
      if (!file) return;
      try {
        const dt = new DataTransfer(); dt.items.add(file);
        input.files = dt.files;
      } catch { (opts.onFile || input.__pcamFile)?.(file); return; }
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return btn;
  }
  function scan(root = document) {
    root.querySelectorAll?.('input[type="file"][data-camera]').forEach((i) => enhance(i));
  }
  function watch() {
    scan();
    if (!window.MutationObserver || watch.on) return; watch.on = true;
    new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches?.('input[type="file"][data-camera]')) enhance(n); else scan(n); } })
      .observe(document.documentElement, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();

  return { open, enhance, scan, hasGum, normalize, isOpen: () => !!active, close: () => active?.close(null), lastStream: null, lastFallback: null };
})();
