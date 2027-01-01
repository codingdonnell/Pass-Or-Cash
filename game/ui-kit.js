// Pass or Cash game UI kit (window.UIKit) — shared by the games for a "top of the App Store" feel. Pair with /game/ui-kit.css.
//  · UIKit.init({ key })            per-game settings key (mute / music / haptics saved in localStorage as <key>_mute etc.)
//  · UIKit.sfx(name)                synthesized WebAudio sounds (no audio files): click tap confirm back open close hit crit hurt
//                                   heal skill ready levelup loot coin reward error whoosh. Respects mute. Throttled per sound.
//  · UIKit.music(on)                light generated background loop (soft pad + arpeggio); pauses when the tab is hidden
//  · UIKit.muted / setMuted(b) / musicOn / setMusic(b) / hapticsOn / setHaptics(b)
//  · UIKit.haptic(kind)             navigator.vibrate patterns (tap hit crit hurt levelup loot reward)
//  · UIKit.reduce                   true when the player prefers reduced motion (games scale shake / flashes by UIKit.motion)
//  · UIKit.icon(name, cls)          consistent duotone SVG icon set (quests bag armory craft party home market land law more
//                                   chat coin gem sound mute music close star compass check sword shield heart bolt settings)
//  · UIKit.mountSplash(el, opts)    branded animated loading screen → { progress(p, label), hide(), show(label) }
//  · UIKit.bar(el, fraction, text)  animated bar with a delayed damage "ghost" (markup: .uik-bar > .uik-ghost + .uik-fill)
//  · UIKit.count(el, value)         count-up number with a bump on its pill
//  · UIKit.banner(text, { icon, kind })       toast banner from the top (kind: good | bad | gold)
//  · UIKit.reward({ title, text, items, button })  reward popup with rays + burst (items: { icon, label, rarity })
//  · UIKit.celebrate({ title, sub })           level-up style celebration band
// In-game currency only: the kit has no purchase, token or payment helpers on purpose.
(() => {
  if (window.UIKit) return;
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  let key = 'uik', ctx = null, master = null, sfxBus = null, musicBus = null;
  const prefs = {
    get(k, d) { try { const v = localStorage.getItem(key + '_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(key + '_' + k, JSON.stringify(v)); } catch {} },
  };
  let muted = false, musicOn = true, hapticsOn = true, musicWanted = false;
  const listeners = new Set();
  const emit = () => listeners.forEach((f) => { try { f(); } catch {} });

  // ---------------- audio ----------------
  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      try { ctx = new AC(); } catch { return null; }
      master = ctx.createGain(); master.gain.value = muted ? 0 : 1; master.connect(ctx.destination);
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(master);
      sfxBus = ctx.createGain(); sfxBus.gain.value = 0.55; sfxBus.connect(comp);
      musicBus = ctx.createGain(); musicBus.gain.value = 0; musicBus.connect(comp);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  const unlock = () => { ac(); if (musicWanted && musicOn && !muted) startMusic(); };
  ['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.addEventListener(ev, unlock, { capture: true, passive: true }));
  function tone(f, dur, o = {}) {
    const c = ctx; const t = c.currentTime + (o.delay || 0);
    const osc = c.createOscillator(); const g = c.createGain();
    osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(f, t); if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), t + dur);
    if (o.detune) osc.detune.value = o.detune;
    const v = o.vol ?? 0.2, a = o.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(o.dest || sfxBus); osc.start(t); osc.stop(t + dur + 0.05);
  }
  let noiseBuf = null;
  function noise(dur, o = {}) {
    const c = ctx; const t = c.currentTime + (o.delay || 0);
    if (!noiseBuf) { noiseBuf = c.createBuffer(1, c.sampleRate * 1, c.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const src = c.createBufferSource(); src.buffer = noiseBuf; const f = c.createBiquadFilter(); f.type = o.filter || 'lowpass'; f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f || 2000, t); if (o.fTo) f.frequency.exponentialRampToValueAtTime(o.fTo, t + dur);
    const g = c.createGain(); const v = o.vol ?? 0.2; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + (o.attack ?? 0.005)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(o.dest || sfxBus); src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }
  const SFX = {
    tap: () => tone(1500, 0.04, { vol: 0.12, slide: 1900 }),
    click: () => { tone(1100, 0.05, { vol: 0.18, slide: 1650 }); tone(2200, 0.03, { vol: 0.05, delay: 0.01 }); },
    confirm: () => { tone(660, 0.1, { type: 'triangle', vol: 0.2 }); tone(990, 0.16, { type: 'triangle', vol: 0.2, delay: 0.07 }); tone(1980, 0.12, { vol: 0.05, delay: 0.08 }); },
    back: () => tone(720, 0.1, { type: 'triangle', vol: 0.16, slide: 420 }),
    open: () => { noise(0.22, { filter: 'bandpass', f: 500, fTo: 2600, q: 1.2, vol: 0.12, attack: 0.05 }); tone(520, 0.14, { vol: 0.08, slide: 820, attack: 0.03 }); },
    close: () => noise(0.18, { filter: 'bandpass', f: 2400, fTo: 500, q: 1.2, vol: 0.1, attack: 0.03 }),
    whoosh: () => noise(0.3, { filter: 'bandpass', f: 300, fTo: 3000, q: 2, vol: 0.14, attack: 0.08 }),
    hit: () => { noise(0.08, { f: 2600, vol: 0.32 }); tone(170, 0.1, { type: 'square', vol: 0.14, slide: 60 }); },
    crit: () => { noise(0.12, { f: 5000, vol: 0.34 }); tone(180, 0.14, { type: 'square', vol: 0.16, slide: 50 }); tone(1600, 0.16, { type: 'sawtooth', vol: 0.06, slide: 900 }); tone(2400, 0.2, { vol: 0.06, delay: 0.03 }); },
    hurt: () => { tone(240, 0.18, { type: 'sawtooth', vol: 0.12, slide: 80 }); noise(0.12, { f: 900, vol: 0.2 }); },
    heal: () => [523, 659, 784].forEach((f, i) => tone(f, 0.22, { type: 'sine', vol: 0.1, delay: i * 0.05 })),
    skill: () => { noise(0.2, { filter: 'bandpass', f: 600, fTo: 3600, q: 3, vol: 0.14, attack: 0.02 }); tone(440, 0.18, { type: 'triangle', vol: 0.1, slide: 990 }); },
    ready: () => tone(1760, 0.08, { vol: 0.06 }),
    coin: () => { tone(1976, 0.07, { type: 'square', vol: 0.05 }); tone(2637, 0.16, { type: 'square', vol: 0.05, delay: 0.06 }); },
    loot: () => [1568, 2093, 2637, 3136].forEach((f, i) => tone(f, 0.18, { vol: 0.09, delay: i * 0.05 })),
    levelup: () => { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.2, { type: 'triangle', vol: 0.16, delay: i * 0.07 })); [1047, 1319, 1568, 2093].forEach((f) => tone(f, 1.1, { vol: 0.06, delay: 0.38, attack: 0.02 })); noise(0.8, { filter: 'highpass', f: 6000, vol: 0.05, delay: 0.35, attack: 0.1 }); },
    reward: () => { [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.13, delay: i * 0.08 })); [2093, 2637, 3136].forEach((f, i) => tone(f, 0.5, { vol: 0.04, delay: 0.35 + i * 0.06 })); },
    error: () => { tone(210, 0.1, { type: 'square', vol: 0.08 }); tone(180, 0.14, { type: 'square', vol: 0.08, delay: 0.11 }); },
  };
  const lastPlayed = {};
  function sfx(name) {
    if (muted || !SFX[name]) return;
    const c = ac(); if (!c || c.state !== 'running') return;
    const t = performance.now(); if (t - (lastPlayed[name] || 0) < 45) return; lastPlayed[name] = t;
    try { SFX[name](); } catch {}
  }
  // ---- background music: gentle generated loop (Am - F - C - G), 84 bpm ----
  let musicTimer = null, nextBar = 0, barN = 0;
  const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 55, 64], [55, 59, 62]];
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function scheduleBar(t0) {
    const beat = 60 / 84; const ch = CHORDS[Math.floor(barN / 2) % CHORDS.length];
    if (barN % 2 === 0) ch.forEach((m) => { for (const det of [-6, 6]) { const o = ctx.createOscillator(); const g = ctx.createGain(); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; o.type = 'triangle'; o.detune.value = det; o.frequency.value = mtof(m - 12); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.05, t0 + 1.2); g.gain.linearRampToValueAtTime(0.0001, t0 + beat * 8 + 0.6); o.connect(f); f.connect(g); g.connect(musicBus); o.start(t0); o.stop(t0 + beat * 8 + 0.7); } });
    const arp = [ch[0], ch[1], ch[2], ch[0] + 12, ch[2], ch[1], ch[0] + 12, ch[2] + 12];
    arp.forEach((m, i) => { if (barN % 4 === 3 && i > 5) return; tone(mtof(m + 12), 0.5, { type: 'sine', vol: 0.028, delay: t0 - ctx.currentTime + i * beat / 2, attack: 0.01, dest: musicBus }); });
    barN++; return t0 + beat * 4;
  }
  function startMusic() {
    if (musicTimer || !ac() || ctx.state !== 'running') return;
    musicBus.gain.cancelScheduledValues(ctx.currentTime); musicBus.gain.setTargetAtTime(0.9, ctx.currentTime, 1.2);
    nextBar = ctx.currentTime + 0.1;
    musicTimer = setInterval(() => { if (!ctx) return; while (nextBar < ctx.currentTime + 1.2) nextBar = scheduleBar(nextBar); }, 250);
  }
  function stopMusic() { if (!musicTimer) return; clearInterval(musicTimer); musicTimer = null; if (ctx) musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.3); }
  function music(on) { musicWanted = !!on; if (on && musicOn && !muted) startMusic(); else stopMusic(); }
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) { stopMusic(); ctx.suspend().catch(() => {}); } else { ctx.resume().then(() => { if (musicWanted && musicOn && !muted) startMusic(); }).catch(() => {}); } });
  function setMuted(b) { muted = !!b; prefs.set('mute', muted); if (ctx) master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.05); if (muted) stopMusic(); else if (musicWanted && musicOn) startMusic(); emit(); }
  function setMusic(b) { musicOn = !!b; prefs.set('music', musicOn); if (musicOn && musicWanted && !muted) startMusic(); else stopMusic(); emit(); }
  function setHaptics(b) { hapticsOn = !!b; prefs.set('haptics', hapticsOn); emit(); }

  // ---------------- haptics ----------------
  const HAP = { tap: 8, hit: 12, crit: [10, 30, 24], hurt: [30], heal: 10, levelup: [20, 40, 20, 40, 70], loot: [8, 30, 8], reward: [15, 30, 15, 30, 40], error: [20, 40, 20] };
  function haptic(kind) { if (!hapticsOn || !navigator.vibrate) return; try { navigator.vibrate(HAP[kind] ?? kind); } catch {} }

  // ---------------- icons ----------------
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  defs.setAttribute('width', '0'); defs.setAttribute('height', '0'); defs.setAttribute('aria-hidden', 'true'); defs.style.position = 'absolute';
  defs.innerHTML = `<defs><linearGradient id="uikg-neon" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fe3ff"/><stop offset=".55" stop-color="#9b8bff"/><stop offset="1" stop-color="#ff8be0"/></linearGradient>
    <linearGradient id="uikg-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2b8"/><stop offset=".5" stop-color="#ffd36b"/><stop offset="1" stop-color="#e8962e"/></linearGradient>
    <linearGradient id="uikg-gem" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d4f6ff"/><stop offset=".5" stop-color="#59d6ff"/><stop offset="1" stop-color="#8c7bff"/></linearGradient></defs>`;
  const addDefs = () => document.body && !defs.isConnected && document.body.prepend(defs);
  if (document.body) addDefs(); else document.addEventListener('DOMContentLoaded', addDefs);
  const P = {
    quests: '<path d="M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path fill="none" d="M6 4a2 2 0 0 0-2 2v2h2M9.5 9h6M9.5 12.5h6M9.5 16h4"/>',
    bag: '<path d="M5 9.5a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3V18a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path fill="none" d="M9 6.5V5a3 3 0 0 1 6 0v1.5M8.5 13h7"/>',
    armory: '<path d="M3.5 3.5h3l8 8-3 3-8-8zM20.5 3.5h-3l-8 8 3 3 8-8z"/><path fill="none" d="M7 13.5l3.5 3.5M13.5 17l3.5-3.5M4.5 19.5L8 16M19.5 19.5L16 16"/>',
    craft: '<path d="M12.5 3.5l6 6-2.6 2.6-6-6z"/><path d="M13.6 9.9L5.2 18.3a1.7 1.7 0 0 0 2.4 2.4l8.4-8.4"/>',
    party: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0z"/><circle cx="16.6" cy="8.8" r="2.6"/><path d="M16 13.6a4.6 4.6 0 0 1 5 5.9h-4"/>',
    home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z"/>',
    market: '<path d="M4 9l1.5-4.5h13L20 9a2.7 2.7 0 0 1-5.3 0 2.7 2.7 0 0 1-5.4 0A2.7 2.7 0 0 1 4 9z"/><path fill="none" d="M5.5 11.5v8h13v-8M10 19.5V15h4v4.5"/>',
    land: '<path d="M12 3l5.5 7h-3l4 5.5h-13l4-5.5h-3z"/><path fill="none" d="M12 15.5V21"/>',
    law: '<path fill="none" d="M12 4v16M8 20h8M5 7h14"/><path d="M5 7l-2.6 6a2.6 2.6 0 0 0 5.2 0zM19 7l-2.6 6a2.6 2.6 0 0 0 5.2 0z"/>',
    more: '<circle cx="5.5" cy="12" r="2.1"/><circle cx="12" cy="12" r="2.1"/><circle cx="18.5" cy="12" r="2.1"/>',
    chat: '<path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-4.5 3.5V17H6a2 2 0 0 1-2-2z"/><path fill="none" d="M8 9.5h8M8 12.5h5"/>',
    sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path fill="none" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path fill="none" d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
    music: '<path fill="none" d="M9 17.5V6l10-2v11.5"/><circle cx="6.6" cy="17.5" r="2.5"/><circle cx="16.6" cy="15.5" r="2.5"/>',
    close: '<path fill="none" d="M6 6l12 12M18 6L6 18"/>',
    check: '<path fill="none" d="M5 12.5l4.5 4.5L19 7.5"/>',
    star: '<path d="M12 3l2.4 6.1 6.6.5-5 4.3 1.6 6.4L12 16.8l-5.6 3.5L8 13.9 3 9.6l6.6-.5z"/>',
    compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z" fill="#fff"/>',
    sword: '<path d="M19.5 4.5v3l-9 9-3-3 9-9z"/><path fill="none" d="M6 12.5l5.5 5.5M4 20l3.5-3.5"/>',
    shield: '<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
    bolt: '<path d="M13.5 3L5.5 13.5h5.5L10 21l8-10.5h-5.5z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path fill="none" d="M12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2L18 18M6 18l1.8-1.8M16.2 7.8L18 6"/>',
    vibrate: '<rect x="8" y="4" width="8" height="16" rx="2"/><path fill="none" d="M4.5 8.5v7M19.5 8.5v7"/>',
  };
  function icon(name, cls = '') {
    if (name === 'coin') return `<svg class="uik-ic uik-coin ${cls}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="url(#uikg-gold)" stroke="#9a5a08" stroke-width="1.2"/><circle cx="12" cy="12" r="6.6" fill="none" stroke="#fff6cf" stroke-opacity=".75" stroke-width="1.2"/><path d="M12 7.8l1.2 2.7 2.9.3-2.2 1.9.7 2.9-2.6-1.5-2.6 1.5.7-2.9-2.2-1.9 2.9-.3z" fill="#fff6cf"/></svg>`;
    if (name === 'gem') return `<svg class="uik-ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10l4 5-9 11L3 9z" fill="url(#uikg-gem)" stroke="#e8fbff" stroke-width="1.2" stroke-linejoin="round"/><path d="M3 9h18M9 4l3 16M15 4l-3 16" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1"/></svg>`;
    const p = P[name]; if (!p) return '';
    return `<svg class="uik-ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><g fill="url(#uikg-neon)" fill-opacity=".9" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${p}</g></svg>`;
  }

  // ---------------- splash ----------------
  const SIGIL = `<svg class="uik-sigil" viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="uikg-sig" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fe3ff"/><stop offset=".5" stop-color="#9b8bff"/><stop offset="1" stop-color="#ff8be0"/></linearGradient></defs>
    <g fill="none" stroke="url(#uikg-sig)" stroke-width="2"><circle cx="50" cy="50" r="44"/><circle cx="50" cy="50" r="36" stroke-dasharray="4 6"/><path d="M50 8L86 71H14z"/><path d="M50 92L14 29h72z"/><circle cx="50" cy="50" r="12"/></g>
    <circle cx="50" cy="50" r="5" fill="#fff"/></svg>`;
  function mountSplash(el, o = {}) {
    el.classList.add('uik-splash'); el.classList.remove('gone');
    el.innerHTML = `<div class="uik-aurora"></div><div class="uik-stars"></div><div class="uik-splash-in">${SIGIL}
      ${o.kicker ? `<div class="uik-kicker">${o.kicker}</div>` : ''}<h1 class="uik-logo" data-text="${o.title || ''}">${o.title || ''}</h1>
      <div class="uik-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
      <div class="uik-pct"><span class="uik-lab">${o.label || 'Loading'}</span><b>0%</b></div>
      <p class="uik-tip" aria-live="polite"></p></div>${o.fine ? `<div class="uik-fine">${o.fine}</div>` : ''}`;
    const bar = el.querySelector('.uik-progress'), fill = bar.firstElementChild, pct = el.querySelector('.uik-pct b'), lab = el.querySelector('.uik-lab'), tipEl = el.querySelector('.uik-tip');
    const tips = o.tips || []; let ti = Math.floor(Math.random() * Math.max(1, tips.length)), tipTimer = null, cur = 0, shown = 0, raf = 0;
    const nextTip = () => { if (!tips.length) return; tipEl.style.opacity = 0; setTimeout(() => { tipEl.innerHTML = `<b>TIP</b>${tips[ti++ % tips.length]}`; tipEl.style.opacity = 1; }, 300); };
    const anim = () => { shown += (cur - shown) * 0.18; if (Math.abs(cur - shown) < 0.002) shown = cur; fill.style.transform = `scaleX(${shown.toFixed(4)})`; pct.textContent = Math.round(shown * 100) + '%'; bar.setAttribute('aria-valuenow', Math.round(shown * 100)); raf = shown !== cur ? requestAnimationFrame(anim) : 0; };
    const api = {
      progress(p, label) { cur = Math.max(cur, Math.min(1, p)); if (label) lab.textContent = label; if (!raf) raf = requestAnimationFrame(anim); },
      hide() { api.progress(1); clearInterval(tipTimer); tipTimer = null; setTimeout(() => el.classList.add('gone'), 260); },
      // lite: keep only the progress bar moving (use it while a WebGL renderer starts up behind the splash — heavy compositing slows that down)
      show(label, o2 = {}) { cur = 0; shown = 0; fill.style.transform = 'scaleX(0)'; pct.textContent = '0%'; if (label) lab.textContent = label; el.classList.toggle('lite', !!o2.lite); el.classList.remove('gone'); if (!tipTimer && tips.length) { nextTip(); tipTimer = setInterval(nextTip, 3400); } },
    };
    if (tips.length) { tipEl.innerHTML = `<b>TIP</b>${tips[ti++ % tips.length]}`; tipTimer = setInterval(nextTip, 3400); }
    return api;
  }

  // ---------------- bars / numbers ----------------
  function bar(el, frac, text) {
    if (!el) return; const f = Math.max(0, Math.min(1, frac || 0));
    const fill = el.querySelector('.uik-fill'), ghost = el.querySelector('.uik-ghost');
    const prev = +(el.dataset.v ?? -1);
    if (ghost) {
      if (f >= prev || prev < 0) { ghost.style.transition = 'none'; ghost.style.width = f * 100 + '%'; void ghost.offsetWidth; ghost.style.transition = ''; if (prev >= 0 && f > prev + 0.001) { el.classList.add('heal'); clearTimeout(el._ht); el._ht = setTimeout(() => el.classList.remove('heal'), 500); } }
      else ghost.style.width = f * 100 + '%';
    }
    if (fill) fill.style.width = f * 100 + '%';
    el.dataset.v = f; el.classList.toggle('low', f > 0 && f < 0.25);
    if (text != null) { const t = el.querySelector('.uik-bar-t'); if (t) t.textContent = text; }
  }
  function count(el, value, o = {}) {
    if (!el) return; const to = Math.round(value); const from = +(el.dataset.n ?? to);
    el.dataset.n = to; if (from === to) { el.textContent = to.toLocaleString(); return; }
    const pill = el.closest('.uik-pill'); if (pill && to > from) { pill.classList.remove('bump'); void pill.offsetWidth; pill.classList.add('bump'); }
    if (api.reduce) { el.textContent = to.toLocaleString(); return; }
    const t0 = performance.now(), dur = o.ms || 550;
    const step = () => { const k = Math.min(1, (performance.now() - t0) / dur); const e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e).toLocaleString(); if (k < 1 && +el.dataset.n === to) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  // ---------------- banners / popups ----------------
  let bannerBox = null;
  function banner(text, o = {}) {
    if (!bannerBox) { bannerBox = document.createElement('div'); bannerBox.className = 'uik-banners'; bannerBox.setAttribute('aria-live', 'polite'); document.body.appendChild(bannerBox); }
    const b = document.createElement('div'); b.className = 'uik-banner ' + (o.kind || '');
    b.innerHTML = `${o.icon ? `<span class="uik-bi">${o.icon}</span>` : ''}<span class="uik-bt"></span>`; b.querySelector('.uik-bt').textContent = text;
    if (o.ms) b.style.animationDuration = o.ms + 'ms';
    bannerBox.appendChild(b); while (bannerBox.children.length > 3) bannerBox.firstChild.remove();
    setTimeout(() => b.remove(), (o.ms || 3200) + 50);
    return b;
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function burstHtml(n = 26) {
    const cols = ['#ffd36b', '#ff7ad9', '#59d6ff', '#ffffff', '#b79bff'];
    let h = '<div class="uik-burst">';
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + Math.random() * 0.3, r = 90 + Math.random() * 90; h += `<i style="--x:${(Math.cos(a) * r).toFixed(0)}px;--y:${(Math.sin(a) * r).toFixed(0)}px;--c:${cols[i % cols.length]};--d:${(Math.random() * 0.12).toFixed(2)}s"></i>`; }
    return h + '</div>';
  }
  function reward(o = {}) {
    return new Promise((res) => {
      const m = document.createElement('div'); m.className = 'uik-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', o.title || 'Reward');
      m.innerHTML = `<div class="uik-rays"></div><div class="uik-reward">${api.reduce ? '' : burstHtml()}<h2>${esc(o.title || 'Reward')}</h2>${o.text ? `<p>${esc(o.text)}</p>` : ''}
        <div class="uik-loot">${(o.items || []).map((it, i) => `<div class="uik-loot-i" style="--i:${i};--rc:var(--r-${esc(it.rarity || 'common')})"><span class="ic">${it.html || esc(it.icon || '✦')}</span><span>${esc(it.label || '')}</span></div>`).join('')}</div>
        <button class="uik-btn primary" type="button">${esc(o.button || 'Collect')}</button></div>`;
      document.body.appendChild(m); sfx('reward'); haptic('reward');
      let done = false;
      const close = () => { if (done) return; done = true; sfx('confirm'); m.classList.add('out'); setTimeout(() => { m.remove(); res(); }, 240); };
      m.querySelector('button').addEventListener('click', close);
      m.addEventListener('pointerdown', (e) => { if (e.target === m) close(); });
      if (o.ms) setTimeout(close, o.ms);
    });
  }
  function celebrate(o = {}) {
    const el = document.createElement('div'); el.className = 'uik-levelup'; el.setAttribute('role', 'status');
    el.innerHTML = `<div class="uik-lu-band"><h2>${esc(o.title || 'LEVEL UP')}</h2>${o.sub ? `<p>${o.sub}</p>` : ''}</div>`;
    document.body.appendChild(el); setTimeout(() => el.remove(), 2700);
    return el;
  }

  const api = {
    init(o = {}) { key = o.key || key; muted = !!prefs.get('mute', false); musicOn = prefs.get('music', true) !== false; hapticsOn = prefs.get('haptics', true) !== false; if (api.reduce) document.documentElement.classList.add('uik-reduce'); emit(); return api; },
    get reduce() { return mq.matches; }, get motion() { return mq.matches ? 0 : 1; },
    sfx, music, haptic, icon, mountSplash, bar, count, banner, reward, celebrate, esc,
    get muted() { return muted; }, setMuted, get musicOn() { return musicOn; }, setMusic, get hapticsOn() { return hapticsOn; }, setHaptics,
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
    get audioState() { return ctx ? ctx.state : 'none'; },
  };
  window.UIKit = api;
})();
