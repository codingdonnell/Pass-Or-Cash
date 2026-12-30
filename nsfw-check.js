// Pass or Cash: in-browser nudity check before an upload (wave 3).
// Loads TensorFlow.js and the NSFWJS MobileNetV2 model from this site (/vendor, ~4.2 MB, cached 30 days) the first time
// someone posts, never on other page views and never from a CDN. Classes: Drawing, Hentai, Neutral, Porn, Sexy.
// Photos: one pass on the image. Videos: up to 6 frames sampled across the clip; each class keeps its highest score.
// The scores go to POST /api/moderation/check, which decides (block / review / ok) and signs a token for the upload.
window.POC = window.POC || {};
(() => {
  const CLASSES = ['Drawing', 'Hentai', 'Neutral', 'Porn', 'Sexy'];
  const SIZE = 224, MAX_FRAMES = 6;
  let ready = null;
  const loadScript = (src) => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s);
  });
  function load() {
    if (!ready) {
      ready = (async () => {
        if (!window.tf) await loadScript('/vendor/tf.min.js');
        const tf = window.tf;
        try { await tf.setBackend('webgl'); } catch { /* falls back to cpu */ }
        await tf.ready();
        const model = await tf.loadLayersModel('/vendor/nsfw/model.json');
        tf.tidy(() => model.predict(tf.zeros([1, SIZE, SIZE, 3]))); // warm up
        return model;
      })();
      ready.catch(() => { ready = null; }); // a failed load can be retried next time
    }
    return ready;
  }
  const canvas = () => { const c = document.createElement('canvas'); c.width = SIZE; c.height = SIZE; return c; };
  async function scoreSource(model, src, w, h) {
    const c = canvas(); const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, w, h, 0, 0, SIZE, SIZE);
    const tf = window.tf;
    const out = tf.tidy(() => model.predict(tf.browser.fromPixels(c).toFloat().div(tf.scalar(255)).reshape([1, SIZE, SIZE, 3])));
    const p = await out.data(); out.dispose();
    return Object.fromEntries(CLASSES.map((k, i) => [k, Math.round(p[i] * 10000) / 10000]));
  }
  const maxOf = (list) => Object.fromEntries(CLASSES.map((k) => [k, Math.max(...list.map((s) => s[k] || 0))]));
  function loadImage(blob) {
    return new Promise((res, rej) => {
      const img = new Image(); const url = URL.createObjectURL(blob);
      img.onload = () => { URL.revokeObjectURL(url); res(img); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read that image.')); };
      img.src = url;
    });
  }
  function seek(v, t) {
    return new Promise((res) => {
      const done = () => { v.removeEventListener('seeked', done); res(); };
      v.addEventListener('seeked', done); v.currentTime = t; setTimeout(done, 3000);
    });
  }
  async function videoFrames(model, blob) {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
    const url = URL.createObjectURL(blob); v.src = url;
    try {
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('Could not read that video.')); setTimeout(res, 8000); });
      let d = v.duration;
      if (!Number.isFinite(d) || d <= 0) { // MediaRecorder WebM: duration unknown until we seek far
        await seek(v, 1e6); d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1;
      }
      const n = Math.max(1, Math.min(MAX_FRAMES, Math.ceil(d / 2.5)));
      const list = [];
      for (let i = 0; i < n; i++) {
        await seek(v, Math.min(d - 0.05, ((i + 0.5) / n) * d));
        if (v.videoWidth && v.videoHeight) list.push(await scoreSource(model, v, v.videoWidth, v.videoHeight));
      }
      if (!list.length) throw new Error('Could not read that video.');
      return { scores: maxOf(list), frames: list.length };
    } finally { URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); }
  }
  // → { scores, frames, kind, ms }
  async function check(blob, type) {
    const t0 = performance.now();
    if (window.__pocModStub) return { scores: window.__pocModStub, frames: 1, kind: /^video/.test(type) ? 'video' : 'image', ms: 0, stub: true }; // UI tests only
    const model = await load();
    const kind = /^video\//.test(type || blob.type) ? 'video' : 'image';
    let r;
    if (kind === 'video') r = await videoFrames(model, blob);
    else { const img = await loadImage(blob); r = { scores: await scoreSource(model, img, img.naturalWidth, img.naturalHeight), frames: 1 }; }
    return { ...r, kind, ms: Math.round(performance.now() - t0) };
  }
  POC.nsfw = { load, check, CLASSES };
})();
