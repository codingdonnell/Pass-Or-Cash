// Pass or Cash: live camera filters. Wraps the camera in a canvas so the filtered picture
// is what the other person sees. Face stickers use MediaPipe face detection (loaded on demand).
window.POC = window.POC || {};
POC.Filters = (() => {
  let current = 'none', video, canvas, ctx, timer, stream;
  let detector = null, detectorLoading = null, faces = [], lastDetect = 0;
  const STICKERS = new Set(['shades', 'crown', 'hearts', 'devil']);

  const COLOR = {
    none: 'none',
    noir: 'grayscale(1) contrast(1.25) brightness(0.95)',
    warm: 'sepia(0.35) saturate(1.35) brightness(1.05) hue-rotate(-10deg)',
    neon: 'saturate(2.2) contrast(1.2) brightness(1.1)',
    vapor: 'hue-rotate(260deg) saturate(1.6) contrast(1.1)',
    comic: 'saturate(2.4) contrast(1.8) brightness(1.05)',
    glitch: 'saturate(1.4) contrast(1.15)'
  };

  async function loadDetector() {
    if (detector) return detector;
    if (detectorLoading) return detectorLoading;
    detectorLoading = (async () => {
      const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
      const fileset = await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
      detector = await vision.FaceDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
          delegate: 'GPU'
        },
        runningMode: 'VIDEO'
      });
      return detector;
    })().catch((e) => { console.warn('Face filters unavailable:', e); detectorLoading = null; return null; });
    return detectorLoading;
  }

  function detect(now) {
    if (!detector || !STICKERS.has(current) || now - lastDetect < 80) return;
    lastDetect = now;
    try {
      const r = detector.detectForVideo(video, now);
      faces = (r.detections || []).map((d) => ({ box: d.boundingBox, kp: d.keypoints || [] }));
    } catch { /* skip a frame */ }
  }

  function emoji(ch, x, y, size) {
    ctx.save();
    ctx.font = `${size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(ch, x, y);
    ctx.restore();
  }

  function drawStickers() {
    const W = canvas.width, H = canvas.height;
    for (const f of faces) {
      const b = f.box; if (!b) continue;
      // keypoints are normalized: 0 right eye, 1 left eye, 2 nose, 3 mouth, 4/5 ears
      const kp = f.kp.map((p) => ({ x: p.x * W, y: p.y * H }));
      const eyeR = kp[0] || { x: b.originX + b.width * 0.3, y: b.originY + b.height * 0.35 };
      const eyeL = kp[1] || { x: b.originX + b.width * 0.7, y: b.originY + b.height * 0.35 };
      const midX = (eyeR.x + eyeL.x) / 2, midY = (eyeR.y + eyeL.y) / 2;
      const w = b.width;
      if (current === 'shades') emoji('🕶️', midX, midY, w * 0.95);
      if (current === 'hearts') { emoji('❤️', eyeR.x, eyeR.y, w * 0.33); emoji('❤️', eyeL.x, eyeL.y, w * 0.33); }
      if (current === 'crown') emoji('👑', b.originX + w / 2, b.originY - w * 0.25, w * 0.8);
      if (current === 'devil') {
        ctx.save();
        ctx.fillStyle = '#e11d48'; ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = Math.max(2, w * 0.02);
        const top = b.originY - w * 0.05;
        for (const side of [-1, 1]) {
          const cx = b.originX + w / 2 + side * w * 0.28;
          ctx.beginPath();
          ctx.moveTo(cx - w * 0.09, top);
          ctx.quadraticCurveTo(cx + side * w * 0.02, top - w * 0.2, cx + side * w * 0.1, top - w * 0.32);
          ctx.quadraticCurveTo(cx + side * w * 0.05, top - w * 0.12, cx + w * 0.09, top);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  function drawGlitch() {
    const W = canvas.width, H = canvas.height;
    const slices = 6;
    for (let i = 0; i < slices; i++) {
      if (Math.random() > 0.35) continue;
      const y = Math.floor(Math.random() * H), h = Math.floor(H * (0.02 + Math.random() * 0.06));
      const dx = Math.floor((Math.random() - 0.5) * W * 0.08);
      ctx.drawImage(canvas, 0, y, W, h, dx, y, W, h);
    }
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = Math.random() > 0.5 ? '#ff00c8' : '#00e5ff';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function frame() {
    if (!video || video.readyState < 2) return;
    if (video.videoWidth && (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
    const now = performance.now();
    ctx.filter = COLOR[current] || 'none';
    // mirror nothing: the other person sees you as a camera does
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.filter = 'none';
    if (current === 'vapor') {
      ctx.save(); ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = 0.35;
      const g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      g.addColorStop(0, '#ff6fb5'); g.addColorStop(1, '#57d8ff');
      ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
    }
    if (current === 'neon') {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.12;
      ctx.fillStyle = '#ff6fb5'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
    }
    if (current === 'glitch') drawGlitch();
    if (STICKERS.has(current)) { detect(now); drawStickers(); }
  }

  async function wrap(raw) {
    stream = raw;
    video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.srcObject = raw;
    await video.play().catch(() => {});
    canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640; canvas.height = video.videoHeight || 480;
    ctx = canvas.getContext('2d');
    clearInterval(timer);
    timer = setInterval(frame, 1000 / 30);
    if (!canvas.captureStream) return raw; // very old browsers: send unfiltered
    const out = canvas.captureStream(30);
    raw.getAudioTracks().forEach((t) => out.addTrack(t));
    return out;
  }

  // Camera switched: draw from the new camera (the outgoing canvas track stays the same, so calls don't drop).
  async function setSource(raw) {
    if (!video) return;
    stream = raw; video.srcObject = null; video.srcObject = raw;
    await video.play().catch(() => {});
  }
  function stop() { clearInterval(timer); timer = null; faces = []; if (video) video.srcObject = null; }

  async function set(key) {
    current = COLOR[key] !== undefined || STICKERS.has(key) ? key : 'none';
    faces = [];
    if (STICKERS.has(current)) await loadDetector();
  }

  return { wrap, stop, set, setSource, get current() { return current; }, STICKERS };
})();

// ---------- Filter picker UI (stage) ----------
(() => {
  const $ = (id) => document.getElementById(id);
  const bar = $('filter-bar');
  if (!bar) return;
  let list = [];
  const ICON = { none: '🚫', noir: '🖤', warm: '🌅', neon: '💡', vapor: '🌴', glitch: '📺', comic: '💥', shades: '🕶️', crown: '👑', hearts: '❤️', devil: '😈' };

  async function load() {
    // A locked account (strike lock) gets 423 { error, locked } here, not an array: show only "None".
    try { const r = await fetch('/api/filters'); const d = await r.json().catch(() => null); list = Array.isArray(d) ? d : []; } catch { list = []; }
    render();
  }
  function render() {
    const items = [{ key: 'none', name: 'None', price: 0, owned: true }, ...list];
    bar.innerHTML = items.map((f) => {
      const active = POC.Filters.current === f.key;
      const lock = f.owned ? '' : f.paidOnly ? '<span class="block text-[10px] text-indigo-300 font-bold">🔒 Paid</span>'
        : `<span class="block text-[10px] text-amber-300 font-bold">${f.price} 🪙</span>`;
      return `<button data-key="${f.key}" class="shrink-0 w-16 rounded-xl px-1 py-2 text-center text-xs border ${active ? 'border-amber-300 bg-dark-700' : 'border-dark-700 bg-dark-900/70 hover:bg-dark-700'}">
        <span class="block text-xl leading-none mb-1">${ICON[f.key] || '✨'}</span><span class="block truncate">${f.name}</span>${lock}</button>`;
    }).join('');
    bar.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => choose(b.dataset.key)));
  }
  async function choose(key) {
    const f = list.find((x) => x.key === key);
    if (f && !f.owned) {
      if (!POC.me) { POC.openAuth?.('login'); return; }
      if (f.paidOnly) { POC.showUpgrade?.('premiumFilters'); return; }
      if (!confirm(`Unlock ${f.name} for ${f.price} tokens? It's yours to keep.`)) return;
      const res = await fetch(`/api/filters/${key}/buy`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { if (data.upgradeRequired && POC.showUpgrade) POC.showUpgrade(data.feature); else alert(data.error || 'Could not unlock filter.'); return; }
      f.owned = true;
      POC.refresh?.();
    }
    await POC.Filters.set(key);
    localStorage.setItem('poc_filter', key);
    render();
  }
  POC.loadFilters = load;
  load();
})();
