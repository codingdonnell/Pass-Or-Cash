// Pass or Cash: "Post your live". While a host is live, their OWN outgoing camera + mic (never viewers) is recorded in
// their browser (MediaRecorder at ~800 kbps, matching the 480p live cap). When the stream ends they can:
//   (a) post a highlight as a Reel: pick up to 60 s; it is re-recorded in the browser as a vertical 9:16 clip (≤15 MB)
//   (b) post the replay as a video post, from the start, up to 10 minutes and 40 MB (trimmed to fit), with the usual
//       visibility choices and pay-to-unlock for paid members
//   or discard it. Uploads use the normal /api/posts path (X-Post-Type: reel or replay, X-Origin: live).
// The host sees "● Recording for replay" and can turn it off on /live before going live, or pause it here.
window.POC = window.POC || {};
POC.LiveReplay = (() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VIDEO_BPS = 800000, AUDIO_BPS = 48000;
  const REEL_MAX_S = 60, REEL_MAX_BYTES = 15 * 1024 * 1024, REEL_BPS = 1200000;
  const REPLAY_MAX_S = 598, REPLAY_MAX_BYTES = 40 * 1024 * 1024 - 64 * 1024; // a little under the server's 10 min / 40 MB
  // Memory guard: the recording lives in this tab's memory. ~100 MB ≈ 15 minutes at 0.85 Mbps (250 MB on big devices).
  const MEM_CAP = ((navigator.deviceMemory || 4) >= 8 ? 250 : 100) * 1024 * 1024;
  const PREF = 'poc_live_replay';
  const fmt = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const mb = (b) => (b / 1024 / 1024).toFixed(1) + ' MB';

  let rec = null, mixer = null, chunks = [], bytes = 0, recMs = 0, segStart = 0, mime = '', on = true, full = false, finished = false, wanted = true;
  let blobAll = null, durAll = 0, posted = false; const postedKinds = new Set();
  const enabledPref = () => { try { return localStorage.getItem(PREF) !== '0'; } catch { return true; } };
  const setPref = (v) => { try { localStorage.setItem(PREF, v ? '1' : '0'); } catch {} };

  function pickType() {
    const types = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4;codecs=avc1,mp4a', 'video/mp4'];
    return types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
  }
  const supported = () => !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
  const elapsed = () => recMs + (rec && rec.state === 'recording' && segStart ? Date.now() - segStart : 0);

  // ---------- indicator ----------
  function indicator() {
    const chip = $('ls-rec'), tog = $('ls-rec-toggle');
    const live = !!rec && !finished;
    if (chip) {
      chip.classList.toggle('hidden', !live);
      chip.innerHTML = full ? '⏺ Replay full · first ' + fmt(recMs / 1000) + ' kept'
        : on ? '<i class="pop-rec-dot"></i> Recording for replay' : '⏸ Replay recording paused';
    }
    if (tog) {
      tog.classList.toggle('hidden', finished || !supported() || full);
      tog.textContent = rec ? (on ? '⏸ Pause replay recording' : '⏺ Resume replay recording') : (wanted ? '⏺ Recording for replay: on' : '⏺ Recording for replay: off');
      tog.setAttribute('aria-pressed', String(rec ? on : wanted));
    }
  }

  // ---------- recording (called by live-stream.js once the host is publishing) ----------
  function start(local) {
    wanted = enabledPref();
    if (rec || finished || !wanted || !supported() || !local) { indicator(); return; }
    const vt = local.getVideoTracks()[0], at = local.getAudioTracks()[0];
    if (!vt) return;
    const st = vt.getSettings ? vt.getSettings() : {};
    const portrait = (st.height || 480) > (st.width || 854);
    mixer = new POC.Cam.Mixer({ width: portrait ? 480 : 854, height: portrait ? 854 : 480, fps: 24, audio: at || null, fit: 'cover' });
    mixer.setSource(vt);
    mime = pickType();
    try {
      rec = new MediaRecorder(mixer.stream, { mimeType: mime || undefined, videoBitsPerSecond: VIDEO_BPS, audioBitsPerSecond: AUDIO_BPS });
    } catch (e) { console.warn('replay recorder', e); mixer.stop(); mixer = null; rec = null; return; }
    mime = (rec.mimeType || mime || 'video/webm').split(';')[0];
    chunks = []; bytes = 0; recMs = 0; on = true; full = false;
    rec.ondataavailable = (e) => {
      if (!e.data || !e.data.size) return;
      chunks.push({ blob: e.data, size: e.data.size, t: elapsed() });
      bytes += e.data.size;
      if (bytes >= MEM_CAP && rec.state === 'recording') { full = true; pause(); }
    };
    rec.start(1000); segStart = Date.now();
    window.addEventListener('beforeunload', warn);
    indicator();
  }
  function warn(e) { if ((rec && !finished && chunks.length) || (blobAll && !posted)) { e.preventDefault(); e.returnValue = ''; } }
  function pause() { if (rec?.state === 'recording') { recMs = elapsed(); segStart = 0; rec.pause(); on = false; indicator(); } }
  function resume() { if (rec?.state === 'paused' && !full) { rec.resume(); segStart = Date.now(); on = true; indicator(); } }
  function toggle() {
    if (!rec) { wanted = !wanted; setPref(wanted); indicator(); if (wanted) start(POC.liveLocal?.()); return; }
    if (on) pause(); else resume();
  }
  function setSource(track) { mixer?.setSource(track); }

  // ---------- WebM duration (MediaRecorder leaves it out, so players can't seek; the server reads it to check length) ----------
  function vint(b, p) {
    const first = b[p]; let len = 1, mask = 0x80;
    while (len <= 8 && !(first & mask)) { len++; mask >>= 1; }
    if (len > 8) return null;
    let v = first & (mask - 1), allOnes = v === mask - 1;
    for (let i = 1; i < len; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 0xff) allOnes = false; }
    return { len, value: v, unknown: allOnes };
  }
  const idAt = (b, p) => { const f = b[p]; const len = f & 0x80 ? 1 : f & 0x40 ? 2 : f & 0x20 ? 3 : 4; let id = 0; for (let i = 0; i < len; i++) id = id * 256 + b[p + i]; return { id, len }; };
  function encSize(v, len) { const out = new Uint8Array(len); for (let i = len - 1; i >= 0; i--) { out[i] = v & 0xff; v = Math.floor(v / 256); } out[0] |= 0x80 >> (len - 1); return out; }
  async function fixDuration(blob, ms) {
    if (!/webm/.test(blob.type)) return blob;
    try {
      const headLen = Math.min(blob.size, 64 * 1024);
      const b = new Uint8Array(await blob.slice(0, headLen).arrayBuffer());
      let p = 0; const e = idAt(b, p); if (e.id !== 0x1A45DFA3) return blob;
      const es = vint(b, p + e.len); p += e.len + es.len + es.value; // skip EBML header
      const sg = idAt(b, p); if (sg.id !== 0x18538067) return blob;
      const ss = vint(b, p + sg.len); const segSizePos = p + sg.len; p += sg.len + ss.len;
      while (p < b.length - 8) {
        const c = idAt(b, p), cs = vint(b, p + c.len); if (!cs) return blob;
        if (c.id === 0x1549A966) { // Info
          const dataStart = p + c.len + cs.len, dataEnd = dataStart + cs.value;
          let scale = 1000000, q = dataStart, durPos = -1;
          while (q < dataEnd) {
            const ce = idAt(b, q), cz = vint(b, q + ce.len);
            if (ce.id === 0x2AD7B1) { let v = 0; for (let i = 0; i < cz.value; i++) v = v * 256 + b[q + ce.len + cz.len + i]; scale = v || scale; }
            if (ce.id === 0x4489) durPos = q;
            q += ce.len + cz.len + cz.value;
          }
          const units = (ms * 1e6) / scale;
          const dur = new Uint8Array(11); dur.set([0x44, 0x89, 0x88]); new DataView(dur.buffer).setFloat64(3, units);
          if (durPos >= 0) { // already there: overwrite with an 8-byte float
            const de = idAt(b, durPos), dz = vint(b, durPos + de.len);
            if (dz.value === 8) { new DataView(b.buffer).setFloat64(durPos + de.len + dz.len, units); return new Blob([b, blob.slice(headLen)], { type: blob.type }); }
            return blob;
          }
          const newSize = cs.value + 11;
          if (newSize >= Math.pow(2, 7 * cs.len) - 1) return blob; // doesn't fit the size field: leave as is
          const head = b.slice(0, dataEnd);
          head.set(encSize(newSize, cs.len), p + c.len);
          if (!ss.unknown) { const ns = ss.value + 11; if (ns < Math.pow(2, 7 * ss.len) - 1) head.set(encSize(ns, ss.len), segSizePos); }
          return new Blob([head, dur, b.slice(dataEnd), blob.slice(headLen)], { type: blob.type });
        }
        if (cs.unknown) return blob;
        p += c.len + cs.len + cs.value;
      }
    } catch (e) { console.warn('webm duration', e); }
    return blob;
  }

  // First k chunks (a valid, shorter file: the recording is cut at the end).
  function cutAt(seconds, maxBytes) {
    let k = 0, size = 0;
    while (k < chunks.length && chunks[k].t <= seconds * 1000 + 600 && size + chunks[k].size <= maxBytes) { size += chunks[k].size; k++; }
    if (!k) return null;
    return { blob: new Blob(chunks.slice(0, k).map((c) => c.blob), { type: mime }), seconds: Math.min(seconds, chunks[k - 1].t / 1000), size };
  }

  // ---------- end of stream ----------
  async function finish({ allowPost = true } = {}) {
    if (finished) return;
    finished = true;
    window.removeEventListener('beforeunload', warn);
    if (!rec) { indicator(); return; }
    if (rec.state !== 'inactive') {
      recMs = elapsed(); segStart = 0;
      await new Promise((res) => { rec.addEventListener('stop', res, { once: true }); try { rec.stop(); } catch { res(); } setTimeout(res, 3000); });
    }
    mixer?.stop(); mixer = null;
    indicator();
    durAll = Math.min(recMs, chunks.length ? chunks[chunks.length - 1].t : 0) / 1000;
    if (!allowPost || durAll < 2 || !chunks.length) { chunks = []; return; }
    blobAll = await fixDuration(new Blob(chunks.map((c) => c.blob), { type: mime }), durAll * 1000);
    window.addEventListener('beforeunload', warn);
    showSheet();
  }

  // ---------- "Post your live" sheet ----------
  let kind = 'reel', audPicker = null;
  function showSheet() {
    let m = $('ls-post-live');
    if (!m) { m = document.createElement('div'); m.id = 'ls-post-live'; document.body.appendChild(m); }
    m.className = 'fixed inset-0 z-[97] bg-dark-900/90 backdrop-blur flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto';
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'pl-title');
    const fitReplay = cutAt(REPLAY_MAX_S, REPLAY_MAX_BYTES);
    const replayMax = fitReplay ? Math.floor(fitReplay.seconds) : 0;
    const hlEnd = Math.min(durAll, REEL_MAX_S);
    const sellLocked = !!POC.isLocked?.('sellPosts');
    m.innerHTML = `<div class="pl-card w-full max-w-lg bg-dark-800 rounded-3xl border border-dark-700 p-5 space-y-4 my-4">
      <div class="flex items-start justify-between gap-3"><div><p class="text-xs uppercase tracking-[.18em] text-pink-300 font-bold">Stream ended · ${fmt(durAll)} recorded</p>
        <h2 id="pl-title" class="text-2xl font-black pop-grad">Post your live ✨</h2></div>
        <button type="button" id="pl-x" class="text-slate-400 hover:text-white text-2xl leading-none" aria-label="Close">×</button></div>
      <video id="pl-video" src="${URL.createObjectURL(blobAll)}" controls playsinline preload="metadata" class="w-full rounded-2xl bg-black max-h-[38vh]"></video>
      <div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label="What to post">
        <button type="button" data-kind="reel" role="radio" class="pl-opt rounded-2xl p-3 text-left border"><span class="text-2xl">🎬</span><b class="block">Highlight reel</b><span class="text-xs text-slate-300">Up to 60 s, vertical, in the Reels feed</span></button>
        <button type="button" data-kind="replay" role="radio" class="pl-opt rounded-2xl p-3 text-left border" ${replayMax < 1 ? 'disabled' : ''}><span class="text-2xl">📼</span><b class="block">Full replay</b><span class="text-xs text-slate-300">Video post, up to 10 min / 40 MB</span></button>
      </div>
      <div id="pl-reel" class="space-y-2">
        <p class="text-sm font-semibold">Pick your highlight <span id="pl-hl-len" class="text-pink-300"></span></p>
        <label class="block text-xs text-slate-300">Start <span id="pl-hl-s-t"></span><input id="pl-hl-s" type="range" min="0" max="${Math.max(0, Math.floor(durAll - 1))}" step="1" value="0" class="w-full accent-pink-400"></label>
        <label class="block text-xs text-slate-300">End <span id="pl-hl-e-t"></span><input id="pl-hl-e" type="range" min="1" max="${Math.floor(durAll)}" step="1" value="${Math.floor(hlEnd)}" class="w-full accent-cyan-300"></label>
        <p class="text-xs text-slate-400">We'll make a vertical clip of this part right here in your browser (it plays through once). Reels are up to 60 seconds and 15 MB.</p>
      </div>
      <div id="pl-replay" class="hidden space-y-2">
        <p class="text-sm font-semibold">Replay length <span id="pl-rp-len" class="text-cyan-300"></span></p>
        <label class="block text-xs text-slate-300">Ends at <span id="pl-rp-e-t"></span><input id="pl-rp-e" type="range" min="1" max="${replayMax}" step="1" value="${replayMax}" class="w-full accent-cyan-300"></label>
        <p id="pl-rp-note" class="text-xs ${replayMax + 1 < durAll ? 'text-amber-300' : 'text-slate-400'}">${replayMax + 1 < durAll ? `Your stream was ${fmt(durAll)}; replays keep the first ${fmt(replayMax)} (10 minute / 40 MB limit).` : 'The replay starts at the beginning of your stream. Drag to end it earlier.'}</p>
      </div>
      <input id="pl-caption" maxlength="150" placeholder="Caption (optional)" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2">
      <fieldset class="space-y-1 text-sm"><legend class="font-semibold mb-1">Who can see it</legend>
        <label class="flex items-start gap-2"><input type="radio" name="pl-vis" value="public" checked class="mt-1"> <span><b>Public</b>: everyone</span></label>
        <label class="flex items-start gap-2"><input type="radio" name="pl-vis" value="locked" class="mt-1"> <span><b>🔒 Friends</b>: you and your friends</span></label>
        <label class="flex items-start gap-2"><input type="radio" name="pl-vis" value="private" class="mt-1"> <span><b>👥 Private</b>: friends you pick</span></label>
        <div id="pl-aud" class="hidden ml-6"></div>
        <label id="pl-key-row" class="hidden flex items-start gap-2"><input type="radio" name="pl-vis" value="key" class="mt-1"> <span><b>🔑 Key-locked</b>: anyone with the key you share</span></label>
      </fieldset>
      <div class="rounded-xl border border-dark-700 bg-dark-900/60 p-3 space-y-2 text-sm">
        <label class="flex items-start gap-2"><input id="pl-sell" type="checkbox" class="mt-1"> <span><b>💰 Pay to unlock</b> (paid members): a blurred preview with your price; you keep 80%.</span></label>
        <p id="pl-sell-up" class="${sellLocked ? '' : 'hidden'} text-amber-300 text-xs">Selling is for paid members. <button type="button" id="pl-upgrade" class="underline font-semibold">Upgrade</button></p>
        <div id="pl-sell-box" class="hidden ml-6 space-y-2"><label class="flex items-center gap-2">Price <input id="pl-price" type="number" min="5" max="1000" inputmode="numeric" placeholder="5-1000" class="w-28 bg-dark-800 border border-dark-700 rounded-lg px-3 py-1.5"> tokens</label>
        <label class="flex items-start gap-2"><input id="pl-ok" type="checkbox" class="mt-1"> <span>No nudity or sexual content; I own this content.</span></label></div>
      </div>
      <div id="pl-progress" class="hidden"><div class="h-2 rounded-full bg-dark-900 overflow-hidden"><i id="pl-bar" class="block h-full" style="width:0%;background:linear-gradient(90deg,#ff6fb5,#ffcf64,#57d8ff);transition:width .3s"></i></div><p id="pl-step" class="text-xs text-slate-300 mt-1"></p></div>
      <p id="pl-msg" class="text-sm" aria-live="polite"></p>
      <div id="pl-key" class="hidden rounded-xl border border-amber-300/40 bg-amber-300/10 p-3 text-sm"></div>
      <div class="flex flex-wrap gap-2"><button type="button" id="pl-post" class="match-btn flex-1 font-black px-5 py-3 rounded-xl">Post highlight reel</button>
        <button type="button" id="pl-discard" class="px-5 py-3 rounded-xl bg-dark-700 hover:bg-dark-600 font-semibold">Discard</button></div>
      <p class="text-[11px] text-slate-400">Only your own camera and mic were recorded, on this device. Posts follow the <a href="/guidelines" class="underline">Community Guidelines</a>. Live replays and highlights earn no post reward.</p>
    </div>`;
    const opt = (k) => {
      kind = k;
      m.querySelectorAll('.pl-opt').forEach((b) => {
        const sel = b.dataset.kind === k; b.setAttribute('aria-checked', String(sel));
        b.style.borderColor = sel ? '#ff6fb5' : 'rgba(255,255,255,.12)'; b.style.boxShadow = sel ? '0 0 22px rgba(255,111,181,.45)' : 'none';
        b.style.background = sel ? 'linear-gradient(145deg, rgba(255,111,181,.25), rgba(87,216,255,.12))' : 'rgba(0,0,0,.15)';
      });
      $('pl-reel').classList.toggle('hidden', k !== 'reel'); $('pl-replay').classList.toggle('hidden', k !== 'replay');
      $('pl-key-row').classList.toggle('hidden', k !== 'replay');
      if (k !== 'replay' && m.querySelector('input[name="pl-vis"][value="key"]').checked) m.querySelector('input[name="pl-vis"][value="public"]').checked = true;
      $('pl-caption').maxLength = k === 'reel' ? 150 : 200;
      $('pl-post').textContent = k === 'reel' ? 'Post highlight reel' : 'Post replay';
      sync();
    };
    const sync = () => {
      let s = +$('pl-hl-s').value, e = +$('pl-hl-e').value;
      if (e <= s) e = Math.min(Math.floor(durAll), s + 1);
      if (e - s > REEL_MAX_S) { if (document.activeElement === $('pl-hl-s')) e = s + REEL_MAX_S; else s = e - REEL_MAX_S; }
      $('pl-hl-s').value = s; $('pl-hl-e').value = e;
      $('pl-hl-s-t').textContent = fmt(s); $('pl-hl-e-t').textContent = fmt(e); $('pl-hl-len').textContent = `${fmt(e - s)} of max 1:00`;
      const r = +$('pl-rp-e').value; const cut = cutAt(r, REPLAY_MAX_BYTES);
      $('pl-rp-e-t').textContent = fmt(r); $('pl-rp-len').textContent = cut ? `${fmt(cut.seconds)} · ${mb(cut.size)}` : '';
    };
    m.querySelectorAll('.pl-opt').forEach((b) => b.addEventListener('click', () => opt(b.dataset.kind)));
    ['pl-hl-s', 'pl-hl-e', 'pl-rp-e'].forEach((id) => $(id).addEventListener('input', () => { sync(); const v = $('pl-video'); v.currentTime = id === 'pl-hl-e' || id === 'pl-rp-e' ? Math.max(0, +$(id).value - 1) : +$(id).value; }));
    m.querySelectorAll('input[name="pl-vis"]').forEach((r) => r.addEventListener('change', async () => {
      const priv = m.querySelector('input[name="pl-vis"]:checked').value === 'private';
      $('pl-aud').classList.toggle('hidden', !priv);
      if (priv && !audPicker && POC.audiencePicker) {
        $('pl-aud').innerHTML = '<p class="text-xs text-slate-400">Loading friends…</p>';
        const d = await (await fetch('/api/friends', { cache: 'no-store' })).json().catch(() => ({}));
        audPicker = POC.audiencePicker($('pl-aud'), d.friends || []);
      }
    }));
    $('pl-sell').addEventListener('change', () => {
      if ($('pl-sell').checked && POC.isLocked?.('sellPosts')) { $('pl-sell').checked = false; $('pl-sell-up').classList.remove('hidden'); POC.showUpgrade?.('sellPosts'); return; }
      $('pl-sell-box').classList.toggle('hidden', !$('pl-sell').checked);
      if ($('pl-sell').checked) m.querySelector('input[name="pl-vis"][value="public"]').checked = true;
    });
    $('pl-upgrade')?.addEventListener('click', () => POC.showUpgrade?.('sellPosts'));
    const close = () => { m.classList.add('hidden'); };
    $('pl-x').addEventListener('click', () => { if (posted || confirm('Close without posting? Your recording will be gone.')) { discard(); close(); } });
    $('pl-discard').addEventListener('click', () => { if (posted) { close(); return; } if (confirm('Discard this recording? It can\'t be recovered.')) { discard(); close(); } });
    $('pl-post').addEventListener('click', post);
    opt('reel');
    if (POC.fx) POC.fx.cheer('🎬 Nice stream! Post it?');
  }

  function discard() { posted = true; chunks = []; blobAll = null; window.removeEventListener('beforeunload', warn); }
  const say = (t, ok) => { const el = $('pl-msg'); el.textContent = t; el.className = 'text-sm ' + (ok ? 'text-emerald-400' : 'text-rose-400'); };
  const progress = (pct, text) => { $('pl-progress').classList.remove('hidden'); $('pl-bar').style.width = Math.round(pct) + '%'; $('pl-step').textContent = text; };

  // Re-record [s, e] of the replay as a vertical 9:16 clip (a landscape stream gets a blurred fill above and below).
  async function makeHighlight(s, e) {
    const v = document.createElement('video');
    v.src = URL.createObjectURL(blobAll); v.playsInline = true; v.preload = 'auto';
    await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('Could not read the recording.')); setTimeout(ok, 4000); });
    v.currentTime = s;
    await new Promise((ok) => { v.onseeked = ok; setTimeout(ok, 3000); });
    const W = 480, H = 854, c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d', { alpha: false });
    const out = c.captureStream(30);
    let ac = null;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const src = ac.createMediaElementSource(v), dest = ac.createMediaStreamDestination();
      src.connect(dest); // not to the speakers: making the clip is silent
      dest.stream.getAudioTracks().forEach((t) => out.addTrack(t));
    } catch (err) { console.warn('highlight audio', err); }
    const draw = () => {
      const vw = v.videoWidth || 854, vh = v.videoHeight || 480;
      if (vh >= vw) { const k = Math.max(W / vw, H / vh); ctx.drawImage(v, (W - vw * k) / 2, (H - vh * k) / 2, vw * k, vh * k); return; }
      const kb = H / vh; ctx.filter = 'blur(18px) brightness(.55)'; ctx.drawImage(v, (W - vw * kb) / 2, 0, vw * kb, H); ctx.filter = 'none';
      const k = W / vw; ctx.drawImage(v, 0, (H - vh * k) / 2, W, vh * k);
    };
    const type = pickType();
    const r = new MediaRecorder(out, { mimeType: type || undefined, videoBitsPerSecond: REEL_BPS, audioBitsPerSecond: 64000 });
    const parts = [];
    r.ondataavailable = (ev) => ev.data && ev.data.size && parts.push(ev.data);
    const done = new Promise((ok) => { r.onstop = ok; });
    draw(); r.start(1000);
    await v.play().catch(() => { v.muted = true; return v.play(); });
    await new Promise((ok) => {
      const tick = setInterval(() => {
        draw();
        progress(Math.min(100, ((v.currentTime - s) / (e - s)) * 100), `Making your highlight… ${fmt(v.currentTime - s)} / ${fmt(e - s)}`);
        if (v.currentTime >= e || v.ended) { clearInterval(tick); ok(); }
      }, 1000 / 30);
    });
    v.pause(); r.stop(); await done;
    out.getTracks().forEach((t) => t.stop()); ac?.close?.(); URL.revokeObjectURL(v.src);
    const ms = Math.round((e - s) * 1000);
    return { blob: await fixDuration(new Blob(parts, { type: (r.mimeType || type || 'video/webm').split(';')[0] }), ms), ms };
  }

  async function preview(blob) { // tiny blurred preview for a paid post (32px JPEG from a frame)
    try {
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(blob);
      await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; setTimeout(no, 5000); });
      v.currentTime = Math.min(1, (v.duration || 2) / 2); await new Promise((ok) => { v.onseeked = ok; setTimeout(ok, 2000); });
      const cv = document.createElement('canvas'); cv.width = 32; cv.height = Math.max(1, Math.round(32 * (v.videoHeight / v.videoWidth || 1)));
      cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
      return await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.6));
    } catch { return null; }
  }

  async function post() {
    const m = $('ls-post-live'), btn = $('pl-post');
    const visibility = m.querySelector('input[name="pl-vis"]:checked')?.value || 'public';
    const audience = visibility === 'private' ? (audPicker ? audPicker.selected() : []) : [];
    if (visibility === 'private' && !audience.length) { say('Pick at least one friend who can see it.'); return; }
    const selling = $('pl-sell').checked, price = selling ? $('pl-price').value.trim() : '';
    if (selling && !(/^\d+$/.test(price) && +price >= 5 && +price <= 1000)) { say('Set a price from 5 to 1000 tokens.'); return; }
    if (selling && !$('pl-ok').checked) { say('Confirm there is no nudity or sexual content and that you own this content.'); return; }
    btn.disabled = true; $('pl-discard').disabled = true; say('', true);
    try {
      let file, ms;
      if (kind === 'reel') {
        const s = +$('pl-hl-s').value, e = +$('pl-hl-e').value;
        ({ blob: file, ms } = await makeHighlight(s, Math.min(e, s + REEL_MAX_S)));
        if (file.size > REEL_MAX_BYTES) throw new Error('That highlight came out over 15 MB. Pick a shorter part.');
      } else {
        const cut = cutAt(+$('pl-rp-e').value, REPLAY_MAX_BYTES);
        if (!cut) throw new Error('Nothing to post.');
        ms = Math.round(cut.seconds * 1000);
        file = await fixDuration(cut.blob, ms);
      }
      progress(100, 'Uploading…');
      const r = await fetch('/api/posts', { method: 'POST', body: file, headers: {
        'Content-Type': file.type || 'video/webm', 'X-Post-Type': kind, 'X-Origin': 'live', 'X-Visibility': visibility,
        'X-Caption': encodeURIComponent($('pl-caption').value), 'X-Duration': (ms / 1000).toFixed(2),
        ...(audience.length ? { 'X-Audience': encodeURIComponent(audience.join(',')) } : {}),
        ...(selling ? { 'X-Price': price, 'X-Content-Confirm': 'yes' } : {}) } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { if (POC.handleGate?.(d)) throw new Error(''); throw new Error(d.error || (r.status === 413 ? 'That file is too big. Trim it shorter.' : 'Upload failed.')); }
      if (selling) { const pv = await preview(file); if (pv) await fetch(`/api/posts/${d.id}/preview`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: pv }).catch(() => {}); }
      posted = true; postedKinds.add(kind); window.removeEventListener('beforeunload', warn);
      if (d.key) POC.showPostKey?.($('pl-key'), d.key);
      const where = kind === 'reel' ? `/reels?r=${d.id}` : `/u/${encodeURIComponent(POC.me?.username || '')}`;
      const other = kind === 'reel' ? 'replay' : 'reel';
      const more = !postedKinds.has(other) && !m.querySelector(`.pl-opt[data-kind="${other}"]`).disabled;
      $('pl-msg').innerHTML = `<span class="text-emerald-400 font-semibold">Posted! </span><a class="underline" href="${esc(where)}">${kind === 'reel' ? 'Watch your reel' : 'See it on your page'}</a>${more ? ` · Want the ${other === 'reel' ? 'highlight reel' : 'full replay'} too?` : ''}`;
      $('pl-progress').classList.add('hidden');
      m.querySelector(`.pl-opt[data-kind="${kind}"]`).disabled = true;
      if (more) { m.querySelector(`.pl-opt[data-kind="${other}"]`).click(); btn.disabled = false; $('pl-caption').value = ''; }
      else btn.textContent = 'Posted ✓';
      $('pl-discard').textContent = 'Done'; $('pl-discard').disabled = false;
      if (d.firstPost) POC.pop?.celebrate('🎉 Your first post is live!'); else { POC.fx?.confetti(); POC.fx?.cheer(kind === 'reel' ? '🎬 Highlight posted!' : '📼 Replay posted!'); }
      POC.refresh?.();
    } catch (e) {
      if (e.message) say(e.message);
      btn.disabled = false; $('pl-discard').disabled = false; $('pl-progress').classList.add('hidden');
    }
  }

  function bindToggle() { $('ls-rec-toggle')?.addEventListener('click', toggle); indicator(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindToggle); else bindToggle();

  return { start, finish, setSource, toggle, pause, resume, fixDuration, enabledPref, setPref, supported,
    postedKinds: () => [...postedKinds], state: () => ({ recording: !!rec && rec.state === 'recording', state: rec?.state || 'none', on, full, chunks: chunks.length, bytes, seconds: elapsed() / 1000, finished, mime, durAll, posted }) };
})();
