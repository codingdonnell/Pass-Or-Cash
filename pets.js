// Pocket Pals (Pass or Cash Pets): adopt creatures, raise them from baby to adult, and keep them fed, happy, clean,
// rested and healthy. Stats decay in real time from timestamps (PetSim.catchUp), also while you're away.
// Signed-in players: the save lives on the server (/api/pets) and the server sends "your pet needs you" bell alerts.
// Guests: the save lives in localStorage, no alerts, and a prompt to log in.
// Coins are pretend in-game coins earned by caring and playing: no real money, no Pass or Cash tokens, nothing to buy
// with money, no wagering and no cash-out.
(() => {
  'use strict';
  const Sim = window.PetSim, Art = window.PetArt;
  const $ = (id) => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  const HOUR = Sim.HOUR, DAY = Sim.DAY;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rmq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const reduced = () => rmq.matches;
  const LS_KEY = 'pets_save_v1';
  const store = {
    get(k, d) { try { const v = localStorage.getItem('pets_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('pets_' + k, JSON.stringify(v)); } catch {} },
  };

  // ---------- Catalogs ----------
  const FOODS = [
    { id: 'kibble', name: 'Kibble', emoji: '🥣', price: 0, hunger: 22, happy: 2, note: 'Always free' },
    { id: 'apple', name: 'Crunchy apple', emoji: '🍎', price: 4, hunger: 16, happy: 4, health: 4 },
    { id: 'carrot', name: 'Carrot', emoji: '🥕', price: 4, hunger: 16, happy: 3, health: 5 },
    { id: 'berries', name: 'Berries', emoji: '🫐', price: 6, hunger: 18, happy: 8, health: 3 },
    { id: 'seeds', name: 'Seed mix', emoji: '🌻', price: 6, hunger: 22, happy: 6 },
    { id: 'bamboo', name: 'Bamboo', emoji: '🎋', price: 8, hunger: 28, happy: 6 },
    { id: 'fish', name: 'Fresh fish', emoji: '🐟', price: 10, hunger: 32, happy: 8 },
    { id: 'battery', name: 'Power cell', emoji: '🔋', price: 10, hunger: 30, happy: 6, energy: 10 },
    { id: 'honey', name: 'Honey drop', emoji: '🍯', price: 12, hunger: 10, happy: 6, energy: 18 },
    { id: 'steak', name: 'Juicy steak', emoji: '🥩', price: 14, hunger: 40, happy: 10 },
    { id: 'candy', name: 'Rainbow candy', emoji: '🍭', price: 16, hunger: 12, happy: 22, health: -2 },
    { id: 'cake', name: 'Party cake', emoji: '🍰', price: 18, hunger: 20, happy: 24, health: -4 },
  ];
  const FOOD_BY_ID = Object.fromEntries(FOODS.map((x) => [x.id, x]));
  const FAVS = { puppy: ['steak'], kitten: ['fish'], bunny: ['carrot'], hamster: ['seeds'], parrot: ['seeds', 'berries'], turtle: ['berries'], fox: ['berries'], panda: ['bamboo'], penguin: ['fish'],
    dragon: ['steak'], unicorn: ['candy'], slime: ['cake', 'candy'], phoenix: ['honey'], kitsune: ['honey'], axolotl: ['fish'], robot: ['battery'], ghost: ['cake'], owl: ['berries'] };
  const TRICKS = [
    { id: 'sit', name: 'Sit', emoji: '🪑', anim: 't-sit' },
    { id: 'spin', name: 'Spin', emoji: '🌀', anim: 't-spin' },
    { id: 'speak', name: 'Speak', emoji: '🗣️', anim: 't-speak' },
    { id: 'highfive', name: 'High five', emoji: '🙌', anim: 't-highfive' },
    { id: 'jump', name: 'Big jump', emoji: '⤴️', anim: 't-jump', stage: 'teen' },
    { id: 'roll', name: 'Roll over', emoji: '🔄', anim: 't-roll', stage: 'teen' },
    { id: 'fetch', name: 'Fetch', emoji: '🎾', anim: 't-fetch', stage: 'teen' },
    { id: 'dance', name: 'Dance', emoji: '💃', anim: 't-dance', stage: 'adult' },
    { id: 'fly', name: 'Fly', emoji: '🪽', anim: 't-fly', wings: true },
    { id: 'magic', name: 'Magic sparkle', emoji: '✨', anim: 't-magic', fantasy: true, stage: 'teen' },
  ];
  const TRICK_BY_ID = Object.fromEntries(TRICKS.map((t) => [t.id, t]));
  const SKILL_LV = [10, 30, 60, 100, 150];
  const skillLevel = (xp) => SKILL_LV.filter((x) => (xp || 0) >= x).length;
  const WALLS = [['dusk', 'Twilight', 0, '#5a2f73'], ['ocean', 'Ocean blue', 60, '#1f6d8e'], ['candy', 'Cotton candy', 60, '#ffb3d9'], ['mint', 'Mint', 60, '#a8f0d8'], ['forest', 'Forest', 80, '#2f6b4a'], ['sunset', 'Sunset', 80, '#ff9a62'], ['galaxy', 'Galaxy', 150, '#6b3bd6'], ['neon', 'Neon sign', 200, '#26124a']];
  const FLOORS = [['wood', 'Wood', 0, '#7a4a3a'], ['tiles', 'Tiles', 50, '#d9d0ec'], ['grass', 'Grass', 60, '#4fc36a'], ['cloud', 'Clouds', 90, '#e6e0ff'], ['neon', 'Neon grid', 150, '#1c1036']];
  const DECOR = [
    { id: 'plant', name: 'Plant', emoji: '🪴', slot: 'floorL', price: 40 }, { id: 'cactus', name: 'Cactus', emoji: '🌵', slot: 'floorL', price: 45 },
    { id: 'bed', name: 'Pet bed', emoji: '🛏️', slot: 'floorR', price: 90 }, { id: 'tank', name: 'Fish tank', emoji: '🐠', slot: 'floorR', price: 120 }, { id: 'arcade', name: 'Arcade', emoji: '🕹️', slot: 'floorR', price: 150 },
    { id: 'frame', name: 'Art print', emoji: '🖼️', slot: 'wallR', price: 50 }, { id: 'clock', name: 'Clock', emoji: '🕰️', slot: 'wallR', price: 60 },
    { id: 'lantern', name: 'Lantern', emoji: '🏮', slot: 'wallM', price: 70 }, { id: 'disco', name: 'Disco ball', emoji: '🪩', slot: 'wallM', price: 180 },
    { id: 'books', name: 'Books', emoji: '📚', slot: 'shelf', price: 40 }, { id: 'trophy', name: 'Trophy', emoji: '🏆', slot: 'shelf', price: 100 },
    { id: 'rug', name: 'Neon rug', emoji: '🟣', slot: 'rug', price: 70 }, { id: 'lights', name: 'Fairy lights', emoji: '✨', slot: 'lights', price: 90 },
  ];
  const DECOR_BY_ID = Object.fromEntries(DECOR.map((d) => [d.id, d]));
  const NAMES = ['Mochi', 'Biscuit', 'Pixel', 'Nova', 'Peanut', 'Bubbles', 'Luna', 'Ziggy', 'Waffles', 'Comet', 'Pudding', 'Sprout', 'Taro', 'Nugget', 'Echo', 'Sunny', 'Boba', 'Maple', 'Kiwi', 'Orbit', 'Pip', 'Miso', 'Juniper', 'Sparky', 'Noodle', 'Clover', 'Ember', 'Pebble'];
  const ACH = [
    { id: 'adopt1', name: 'First friend', desc: 'Adopt your first pet', icon: '🐣', r: 20, p: (s) => [s.counters.adopt || 0, 1] },
    { id: 'fantasy', name: 'Myth keeper', desc: 'Adopt a fantasy creature', icon: '🐉', r: 30, p: (s) => [s.counters.fantasy || 0, 1] },
    { id: 'roster3', name: 'Full house', desc: 'Care for 3 pets at once', icon: '🏠', r: 50, p: (s) => [s.pets.length, 3] },
    { id: 'feed10', name: 'Chef', desc: 'Feed your pets 10 times', icon: '🍽️', r: 25, p: (s) => [s.counters.feed || 0, 10] },
    { id: 'play10', name: 'Playmate', desc: 'Finish 10 mini-games', icon: '🎮', r: 40, p: (s) => [s.counters.play || 0, 10] },
    { id: 'clean10', name: 'Squeaky clean', desc: 'Give 10 baths', icon: '🫧', r: 30, p: (s) => [s.counters.bath || 0, 10] },
    { id: 'scoop20', name: 'Poop patrol', desc: 'Scoop 20 messes', icon: '🧹', r: 30, p: (s) => [s.counters.scoop || 0, 20] },
    { id: 'cuddle50', name: 'Cuddle bug', desc: 'Give 50 cuddles', icon: '🤗', r: 30, p: (s) => [s.counters.cuddle || 0, 50] },
    { id: 'trick3', name: 'Star pupil', desc: 'Train a trick to level 3', icon: '🎓', r: 50, p: (s) => [Math.max(0, ...s.pets.map((p) => Math.max(0, ...Object.values(p.skills).map(skillLevel)))), 3] },
    { id: 'vet1', name: 'Get well soon', desc: 'Nurse a sick pet back to health', icon: '🩺', r: 30, p: (s) => [s.counters.cured || 0, 1] },
    { id: 'teen', name: 'Growing up', desc: 'Raise a pet to Teen', icon: '🌱', r: 40, p: (s) => [s.counters.teen || 0, 1] },
    { id: 'adult', name: 'All grown up', desc: 'Raise a pet to Adult', icon: '🌟', r: 80, p: (s) => [s.counters.adult || 0, 1] },
    { id: 'streak3', name: 'On a roll', desc: 'Keep a 3-day care streak', icon: '🔥', r: 40, p: (s) => [s.streak.best, 3] },
    { id: 'streak7', name: 'Devoted', desc: 'Keep a 7-day care streak', icon: '💎', r: 100, p: (s) => [s.streak.best, 7] },
    { id: 'dress3', name: 'Fashionista', desc: 'Own 3 outfits', icon: '👒', r: 30, p: (s) => [s.inventory.wardrobe.length, 3] },
    { id: 'decor3', name: 'Interior designer', desc: 'Own 3 room items', icon: '🛋️', r: 30, p: (s) => [s.inventory.decor.length, 3] },
    { id: 'coins500', name: 'Coin collector', desc: 'Hold 500 coins', icon: '🪙', r: 50, p: (s) => [s.coins, 500] },
  ];
  const LINES = {
    ecstatic: ['Best day ever!', 'I love you!!', 'Wheee!', '✨ So happy ✨'], happy: ['Hi hi!', 'Play with me?', 'You\'re the best', 'La la la~'], meh: ['Hmm…', 'A little bored', 'What now?'],
    hungry: ['I\'m so hungry…', 'Food please? 🥺', 'My tummy is rumbling'], tired: ['So sleepy…', '*yawn*', 'Nap time?'], dirty: ['I feel icky', 'Bath time?', 'Stinky…'],
    sad: ['I missed you…', 'Stay with me?', 'Feeling lonely'], sick: ['I don\'t feel good…', 'Vet, please?', '*sniffle*'], sleeping: ['Zzz…'],
  };

  // ---------- Save ----------
  let S = null;              // the save (PetSim.newSave shape)
  let mode = 'guest';        // 'guest' | 'account' | 'offline'
  let username = null;
  let current = null;        // active pet id
  let transient = null, transientUntil = 0; // short moods: love, eating
  let lastSeen = {};         // per pet: last rendered stage / poops / sick, for change effects
  let evolveQueue = [];

  function loadLocal() { try { const raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); return raw ? { owner: raw.owner || null, save: Sim.sanitizeSave(raw, Date.now()) } : null; } catch { return null; } }
  function saveLocal() { try { localStorage.setItem(LS_KEY, JSON.stringify({ ...S, owner: username || null })); } catch {} }
  let syncTimer = null, syncing = false, syncAgain = false;
  function save() {
    S.active = current; S.updatedAt = Date.now();
    saveLocal();
    if (mode !== 'account') return;
    clearTimeout(syncTimer); syncTimer = setTimeout(sync, 1200);
  }
  async function sync(keepalive = false) {
    if (mode !== 'account') return;
    if (syncing && !keepalive) { syncAgain = true; return; }
    syncing = true;
    try {
      const r = await fetch('/api/pets', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', keepalive, body: JSON.stringify({ save: S }) });
      if (r.status === 401) { mode = 'guest'; username = null; renderSignin(); }
    } catch {}
    syncing = false;
    if (syncAgain) { syncAgain = false; sync(); }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'account') { clearTimeout(syncTimer); sync(true); } });

  async function boot() {
    const local = loadLocal();
    let server;
    try {
      const r = await fetch('/api/pets', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (r.ok) server = await r.json(); else server = { status: r.status };
    } catch { server = { status: 0 }; }
    if (server && server.username) {
      mode = 'account'; username = server.username;
      if (server.save) S = Sim.sanitizeSave(server.save, Date.now());
      else if (local && local.save.pets.length && (!local.owner || local.owner === username)) { S = local.save; toast('☁️ Your pets are now saved to your account'); setTimeout(() => sync(), 50); }
      else S = Sim.newSave();
    } else {
      mode = server.status === 401 || server.status === 503 ? 'guest' : 'offline';
      S = local && !local.owner ? local.save : local && mode === 'offline' ? local.save : Sim.newSave();
      if (local && local.owner && mode === 'guest') S = Sim.newSave(); // someone else's account save on this device: not shown signed out
    }
    const want = qs.get('pet');
    current = S.pets.some((p) => p.id === want) ? want : (S.active && S.pets.some((p) => p.id === S.active) ? S.active : S.pets[0]?.id || null);
    tickAll(true);
    for (const p of S.pets) lastSeen[p.id] = { stage: p.stage, poops: p.poops, sick: p.sick };
    renderSignin();
    if (!S.pets.length) showAdopt(true); else showHome();
    saveLocal();
    setInterval(() => tickAll(false), 1000);
    window.PetGame.ready = true;
  }

  // ---------- Time ----------
  function tickAll(silent) {
    const now = Date.now();
    const gone = [];
    for (const p of S.pets) {
      Sim.catchUp(p, now);
      if (p.away) { gone.push(p); continue; }
      const seen = lastSeen[p.id];
      if (seen && !silent) {
        if (seen.stage !== p.stage) onEvolve(p, seen.stage);
        if (p.sick && !seen.sick && p.id === current) { toast(`🤒 ${p.name} is feeling sick. Time for the vet!`); sfx.sad(); }
        if (p.poops > seen.poops && p.id === current) { sfx.plop(); }
      } else if (seen && silent && seen.stage !== p.stage) onEvolve(p, seen.stage);
      lastSeen[p.id] = { stage: p.stage, poops: p.poops, sick: p.sick };
    }
    for (const p of gone) {
      S.pets = S.pets.filter((x) => x !== p); S.sanctuary.unshift(p);
      toast(`🏡 ${p.name} went to stay at the Pet Sanctuary. You can adopt them back any time.`);
      if (current === p.id) current = S.pets[0]?.id || null;
    }
    if (gone.length) { save(); if (!S.pets.length) showAdopt(true); }
    if (S.pets.length && !$('scr-home').classList.contains('hidden')) render();
  }

  // ---------- Sound (WebAudio synth, no files) ----------
  let muted = store.get('muted', false);
  let ac = null;
  function audio() {
    if (muted) return null;
    if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { ac = new C(); } catch { return null; } }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }
  function tone(freq, dur = 0.12, type = 'sine', vol = 0.16, slide = 0, delay = 0) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur = 0.2, vol = 0.08, hp = 1200, delay = 0) {
    const a = audio(); if (!a) return;
    const len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = 'highpass'; f.frequency.value = hp; g.gain.value = vol;
    s.connect(f).connect(g).connect(a.destination); s.start(a.currentTime + delay);
  }
  const voice = () => (Sim.SPECIES_BY_ID[pet()?.species]?.voice || 600) * (pet()?.stage === 'baby' ? 1.25 : pet()?.stage === 'teen' ? 1.1 : 1);
  const sfx = {
    chirp() { const v = voice(); tone(v, 0.09, 'triangle', 0.14, v * 0.4); tone(v * 1.5, 0.1, 'sine', 0.1, 0, 0.08); },
    happy() { const v = voice(); [1, 1.25, 1.5].forEach((k, i) => tone(v * k, 0.1, 'triangle', 0.12, 0, i * 0.07)); },
    sad() { const v = voice(); tone(v, 0.3, 'sine', 0.12, -v * 0.35); },
    eat() { [0, 0.12, 0.24].forEach((d) => noise(0.06, 0.12, 900, d)); tone(300, 0.08, 'square', 0.04, -80, 0.05); },
    coin() { tone(988, 0.08, 'square', 0.07); tone(1319, 0.14, 'square', 0.07, 0, 0.07); },
    pop() { tone(700 + Math.random() * 500, 0.07, 'sine', 0.16, 400); },
    scrub() { noise(0.12, 0.05, 2400); },
    plop() { tone(220, 0.14, 'sine', 0.14, -120); },
    click() { tone(880, 0.04, 'triangle', 0.07); },
    bad() { tone(200, 0.2, 'sawtooth', 0.07, -60); },
    level() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.14, 'triangle', 0.13, 0, i * 0.08)); },
    evolve() { [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.22, 'triangle', 0.12, 0, i * 0.1)); noise(0.6, 0.04, 3000, 0.5); },
    sleep() { [523, 440, 392, 330].forEach((f, i) => tone(f, 0.3, 'sine', 0.08, 0, i * 0.25)); },
    wake() { [392, 523, 659].forEach((f, i) => tone(f, 0.12, 'triangle', 0.1, 0, i * 0.08)); },
    purr() { const a = audio(); if (!a) return; const o = a.createOscillator(), g = a.createGain(), l = a.createOscillator(), lg = a.createGain(); o.type = 'sawtooth'; o.frequency.value = 55; l.frequency.value = 22; lg.gain.value = 0.05; l.connect(lg).connect(g.gain); g.gain.value = 0.03; o.connect(g).connect(a.destination); const t = a.currentTime; o.start(t); l.start(t); o.stop(t + 0.5); l.stop(t + 0.5); },
  };
  const haptic = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
  function setMuted(m) {
    muted = m; store.set('muted', m);
    document.querySelectorAll('#btn-mute, .mute-sync').forEach((b) => { b.textContent = m ? '🔇' : '🔊'; b.setAttribute('aria-pressed', String(m)); b.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound'); });
  }

  // ---------- Particles ----------
  const fx = $('fx'); const ctx = fx.getContext('2d'); let parts = []; let fxRaf = 0;
  function sizeFx() { const r = fx.getBoundingClientRect(); const d = Math.min(2, window.devicePixelRatio || 1); fx.width = Math.max(1, r.width * d); fx.height = Math.max(1, r.height * d); ctx.setTransform(d, 0, 0, d, 0, 0); }
  function burst(kind, n = 10, at) {
    if (reduced()) return;
    const r = fx.getBoundingClientRect(); if (!r.width) return;
    const pr = $('pet-wrap').getBoundingClientRect();
    const x0 = at ? at.x - r.left : pr.left - r.left + pr.width / 2, y0 = at ? at.y - r.top : pr.top - r.top + pr.height * 0.45;
    const glyph = { hearts: ['💖', '💗', '💕'], bubbles: ['🫧'], sparkle: ['✨', '⭐', '💫'], crumbs: ['✦'], coins: ['🪙'], notes: ['🎵', '🎶'], stars: ['⭐', '🌟'], stink: ['💨'] }[kind] || ['✨'];
    for (let i = 0; i < n; i++) parts.push({ x: x0 + (Math.random() - 0.5) * 40, y: y0 + (Math.random() - 0.5) * 30, vx: (Math.random() - 0.5) * 3.2, vy: -1.5 - Math.random() * 3, g: kind === 'bubbles' ? -0.02 : 0.07, life: 1, d: 0.012 + Math.random() * 0.012, s: 14 + Math.random() * 12, t: glyph[i % glyph.length], rot: (Math.random() - 0.5) * 0.4 });
    if (!fxRaf) fxRaf = requestAnimationFrame(fxLoop);
  }
  function fxLoop() {
    const r = fx.getBoundingClientRect(); ctx.clearRect(0, 0, r.width, r.height);
    parts = parts.filter((p) => p.life > 0);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += p.g; p.life -= p.d;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6)); ctx.font = `${p.s}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot * (1 - p.life)); if (!(window.MiniIcons && MiniIcons.text(ctx, p.t, 0, p.s * 0.1, p.s * 1.05))) ctx.fillText(p.t, -p.s / 2, p.s / 2); ctx.restore();
    }
    ctx.globalAlpha = 1;
    fxRaf = parts.length ? requestAnimationFrame(fxLoop) : 0;
  }
  window.addEventListener('resize', sizeFx);

  // ---------- Helpers ----------
  const pet = () => S && S.pets.find((p) => p.id === current) || null;
  const sp = (p) => Sim.SPECIES_BY_ID[p.species];
  function toast(text, cls = '') {
    const t = document.createElement('div'); t.className = 'toast ' + cls; t.textContent = text; $('toasts').appendChild(t);
    $('sr').textContent = text;
    while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
    setTimeout(() => t.remove(), 3100);
  }
  let speechT = 0;
  function say(text, ms = 2200) { const b = $('speech'); b.textContent = text; b.classList.remove('hidden'); b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; clearTimeout(speechT); speechT = setTimeout(() => b.classList.add('hidden'), ms); }
  function petAnim(cls, el = $('pet')) { if (reduced()) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); setTimeout(() => el.classList.remove(cls), 1300); }
  function setTransient(m, ms) { transient = m; transientUntil = Date.now() + ms; renderPet(); setTimeout(() => { if (Date.now() >= transientUntil) { transient = null; renderPet(); } }, ms + 30); }
  function addCoins(n, why) {
    if (!n) return; S.coins = Math.max(0, S.coins + n);
    const el = $('hud-coins'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
    if (n > 0) sfx.coin();
    renderCoins(); if (why) toast(`🪙 +${n} ${why}`, 'gold');
  }
  function todayKey(t = Date.now()) { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  // Every care action counts toward today's care; 3 in a day keeps the daily streak going.
  function cared(p, kind, growth = 0) {
    const now = Date.now();
    if (p) { p.lastCare = now; p.growth += growth; p.stage = Sim.stageOf(p.growth); }
    S.counters[kind] = (S.counters[kind] || 0) + 1;
    const st = S.streak, today = todayKey(now);
    if (st.todayDay !== today) { st.todayDay = today; st.today = 0; }
    st.today++;
    if (st.today === 3 && st.day !== today) {
      st.count = st.day === todayKey(now - DAY) ? st.count + 1 : 1; st.day = today; st.best = Math.max(st.best, st.count);
      const bonus = 10 + 5 * Math.min(st.count, 10);
      setTimeout(() => { addCoins(bonus); toast(`🔥 Care streak: ${st.count} day${st.count === 1 ? '' : 's'}! +${bonus} coins`, 'gold'); }, 400);
    }
    checkAch();
    if (p && lastSeen[p.id] && lastSeen[p.id].stage !== p.stage) { onEvolve(p, lastSeen[p.id].stage); lastSeen[p.id].stage = p.stage; }
    save(); render();
  }
  function checkAch() {
    for (const a of ACH) {
      if (S.achievements[a.id]) continue;
      const [c, t] = a.p(S);
      if (c >= t) { S.achievements[a.id] = Date.now(); S.coins += a.r; setTimeout(() => { toast(`🏆 ${a.name}! +${a.r} coins`, 'gold'); sfx.level(); renderCoins(); }, 600); }
    }
  }
  function onEvolve(p, from) {
    if (p.stage === from) return;
    const order = ['baby', 'teen', 'adult'];
    if (order.indexOf(p.stage) < order.indexOf(from)) return;
    if (p.stage === 'teen' || p.stage === 'adult') S.counters[p.stage] = (S.counters[p.stage] || 0) + 1;
    evolveQueue.push({ id: p.id, from, to: p.stage });
    if (lastSeen[p.id]) lastSeen[p.id].stage = p.stage;
    checkAch();
    if ($('ov-evolve').classList.contains('hidden')) nextEvolve();
  }
  function nextEvolve() {
    const e = evolveQueue.shift(); if (!e) return;
    const p = S.pets.find((x) => x.id === e.id); if (!p) return nextEvolve();
    $('evo-pet').innerHTML = Art.svg(p, { mood: 'ecstatic' });
    $('evo-kicker').textContent = e.to === 'adult' ? 'Fully grown!' : 'Evolution!';
    $('evo-title').textContent = `${p.name} is now ${e.to === 'adult' ? 'an Adult' : 'a Teen'}!`;
    $('evo-line').textContent = e.to === 'adult' ? 'New look, new tricks to learn, and a lot more love to give.' : 'Growing fast! New tricks are ready to train.';
    $('ov-evolve').classList.remove('hidden'); sfx.evolve(); haptic([30, 60, 30, 60, 90]);
  }
  $('evo-ok').addEventListener('click', () => { $('ov-evolve').classList.add('hidden'); save(); render(); setTimeout(nextEvolve, 250); });

  // ---------- Rendering ----------
  let lastPetKey = '';
  function moodOf(p) { if (transient && Date.now() < transientUntil && !p.asleep) return transient; return Sim.mood(p); }
  function renderPet(force) {
    const p = pet(); if (!p) return;
    const m = moodOf(p);
    const key = [p.id, p.species, p.palette, p.stage, m, JSON.stringify(p.outfit)].join('|');
    if (key !== lastPetKey || force) { $('pet').innerHTML = Art.svg(p, { mood: m }); lastPetKey = key; }
    $('pet-wrap').setAttribute('aria-label', `Pet ${p.name}`);
  }
  function renderCoins() { $('coins').textContent = S.coins.toLocaleString(); }
  function renderRoster() {
    const el = $('roster');
    const html = S.pets.map((p) => {
      const n = Sim.needs(p).length;
      return `<button class="r-chip${p.id === current ? ' on' : ''}" role="tab" aria-selected="${p.id === current}" data-pet="${esc(p.id)}" aria-label="${esc(p.name)}${n ? `, needs ${n} thing${n > 1 ? 's' : ''}` : ''}">${Art.svg(p, { mood: Sim.mood(p) === 'sleeping' ? 'sleeping' : 'happy', cls: 'mini' })}${n ? `<span class="dot">${n}</span>` : ''}</button>`;
    }).join('') + (S.pets.length < Sim.MAX_PETS ? '<button class="r-chip add" id="roster-add" aria-label="Adopt another pet">＋</button>' : '');
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }
  function renderRoom() {
    const room = $('room');
    room.className = room.className.replace(/\b(wall|floor)-\S+/g, '').trim() + ` wall-${S.room.wall} floor-${S.room.floor}`;
    const html = S.room.items.map((id) => DECOR_BY_ID[id]).filter(Boolean).map((d) => `<span class="deco s-${d.slot}">${d.emoji}</span>`).join('');
    if ($('decor').dataset.html !== html) { $('decor').innerHTML = html; $('decor').dataset.html = html; }
  }
  function renderPoops(p) {
    const el = $('poops');
    if (+el.dataset.n === p.poops && el.dataset.pet === p.id) return;
    el.dataset.n = p.poops; el.dataset.pet = p.id;
    const xs = [12, 74, 26];
    el.innerHTML = Array.from({ length: p.poops }, (_, i) => `<button class="poop" data-i="${i}" style="left:${xs[i]}%" aria-label="Scoop the mess">💩</button>`).join('');
  }
  function render() {
    const p = pet(); if (!p) return;
    renderRoster(); renderCoins(); renderRoom(); renderPet(); renderPoops(p);
    $('pet-name').textContent = p.name;
    $('pet-stage').textContent = `${Sim.STAGES.find((s) => s.id === p.stage).name} ${sp(p).name.replace(/^Baby /, '')}`;
    const m = Sim.mood(p);
    $('pet-mood').textContent = Sim.MOOD_TEXT[m] || m;
    $('streak').textContent = `🔥 ${S.streak.count}`;
    for (const k of Sim.STATS) {
      const row = document.querySelector(`.stat[data-stat="${k}"]`); const v = Math.round(p[k]);
      row.querySelector('i').style.width = v + '%'; row.querySelector('b').textContent = v;
      row.classList.toggle('low', v < 25); row.classList.toggle('mid', v >= 25 && v < 50);
    }
    const next = Sim.STAGES.find((s) => s.at > p.growth);
    const prev = [...Sim.STAGES].reverse().find((s) => s.at <= p.growth);
    $('growth-fill').style.width = next ? ((p.growth - prev.at) / (next.at - prev.at) * 100).toFixed(1) + '%' : '100%';
    $('growth-lbl').textContent = next ? `${next.name} in ${next.at - p.growth} care` : 'Fully grown ★';
    const needs = Sim.needs(p);
    const need = { feed: needs.includes('hungry'), clean: needs.includes('dirty'), sleep: needs.includes('tired'), vet: needs.includes('sick'), cuddle: p.happy < 30, play: p.happy < 30 };
    document.querySelectorAll('#dock .act').forEach((b) => b.classList.toggle('need', !!need[b.dataset.act]));
    const sleepBtn = document.querySelector('.act[data-act="sleep"]');
    sleepBtn.querySelector('span').textContent = p.asleep ? '☀️' : '🌙'; sleepBtn.querySelector('em').textContent = p.asleep ? 'Wake' : 'Sleep';
    $('room').classList.toggle('dark', p.asleep);
    $('zzz').classList.toggle('hidden', !p.asleep);
    $('sleep-ui').classList.toggle('hidden', !p.asleep);
    const dirt = $('dirt');
    if (!bathing) {
      const spots = p.hygiene < 25 ? 5 : p.hygiene < 50 ? 3 : p.hygiene < 70 ? 1 : 0;
      if (+dirt.dataset.n !== spots) { dirt.dataset.n = spots; dirt.innerHTML = dirtSpots(spots); }
      dirt.classList.toggle('stink', p.hygiene < 25 || p.poops >= 2);
    }
    document.querySelectorAll('.si-name').forEach((e) => { e.textContent = p.name; });
  }
  const SPOTS = [[30, 44], [58, 60], [42, 72], [64, 38], [36, 58], [52, 50], [26, 66]];
  function dirtSpots(n) { return SPOTS.slice(0, n).map(([x, y], i) => `<i data-i="${i}" style="left:${x}%;top:${y}%"></i>`).join(''); }

  // ---------- Screens ----------
  function showHome() {
    $('scr-adopt').classList.add('hidden'); $('scr-home').classList.remove('hidden');
    render(); requestAnimationFrame(sizeFx);
  }
  let adoptFilter = 'all';
  function showAdopt(first) {
    $('scr-home').classList.add('hidden'); $('scr-adopt').classList.remove('hidden');
    $('adopt-back').classList.toggle('hidden', !S.pets.length);
    $('adopt-lead').textContent = first ? 'Choose a friend to raise from baby to adult.' : S.pets.length >= Sim.MAX_PETS ? `Your room is full (${Sim.MAX_PETS} pets). Send one to the sanctuary to make space.` : 'Another friend? Everyone gets along.';
    renderAdopt();
  }
  function renderAdopt() {
    document.querySelectorAll('#adopt-tabs .tab').forEach((t) => { const on = t.dataset.f === adoptFilter; t.classList.toggle('on', on); t.setAttribute('aria-selected', String(on)); });
    const grid = $('adopt-grid');
    if (adoptFilter === 'sanctuary') {
      grid.innerHTML = S.sanctuary.length ? S.sanctuary.map((p, i) => `<button class="sp-card" data-sanct="${i}" style="animation-delay:${i * 30}ms"><div class="sp-art">${Art.svg(p, { mood: 'happy' })}</div><b>${esc(p.name)}</b><small>${esc(sp(p).name)} · waiting for you</small></button>`).join('')
        : '<p class="empty">Nobody is at the sanctuary. 💞<br>If a pet is left alone for days with no care, it comes here safe and sound, and you can adopt it back.</p>';
      return;
    }
    grid.innerHTML = Sim.SPECIES.filter((s) => adoptFilter === 'all' || s.kind === adoptFilter).map((s, i) =>
      `<button class="sp-card" data-sp="${s.id}" style="animation-delay:${i * 25}ms" aria-label="${esc(s.name)}: ${esc(s.tagline)}">${s.kind === 'fantasy' ? '<span class="badge">✨</span>' : ''}<div class="sp-art">${Art.svg({ species: s.id, palette: 0, stage: 'baby' }, { mood: 'happy' })}</div><b>${esc(s.name)}</b><small>${esc(s.tagline)}</small></button>`).join('');
  }
  $('adopt-tabs').addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (!t) return; adoptFilter = t.dataset.f; sfx.click(); renderAdopt(); });
  $('adopt-back').addEventListener('click', () => { sfx.click(); showHome(); });
  let adoptSel = null;
  $('adopt-grid').addEventListener('click', (e) => {
    const s = e.target.closest('[data-sanct]');
    if (s) return readopt(+s.dataset.sanct);
    const c = e.target.closest('[data-sp]'); if (!c) return;
    if (S.pets.length >= Sim.MAX_PETS) { sfx.bad(); return toast(`Your room is full (${Sim.MAX_PETS} pets).`); }
    adoptSel = { species: c.dataset.sp, palette: 0 }; sfx.chirp(); openAdopt();
  });
  function openAdopt() {
    const s = Sim.SPECIES_BY_ID[adoptSel.species];
    $('ad-title').textContent = s.name; $('ad-tag').textContent = s.tagline;
    $('ad-swatches').innerHTML = s.palettes.map((pal, i) => `<button role="radio" aria-checked="${i === adoptSel.palette}" aria-label="Color ${i + 1}" data-pal="${i}" style="background:linear-gradient(135deg, ${pal[0]} 55%, ${pal[2]} 56%)"></button>`).join('');
    if (!$('ad-name').value || !$('ad-name').dataset.touched) $('ad-name').value = NAMES[Math.floor(Math.random() * NAMES.length)];
    drawAdopt();
    $('ov-adopt').classList.remove('hidden');
  }
  function drawAdopt() {
    const base = { species: adoptSel.species, palette: adoptSel.palette };
    $('ad-preview').innerHTML = Art.svg({ ...base, stage: 'baby' }, { mood: 'ecstatic' });
    $('ad-evo').innerHTML = ['baby', 'teen', 'adult'].map((st) => `<div title="${st}">${Art.svg({ ...base, stage: st }, { mood: 'happy' })}</div>`).join('<span>›</span>');
    document.querySelectorAll('#ad-swatches button').forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.pal === adoptSel.palette)));
  }
  $('ad-swatches').addEventListener('click', (e) => { const b = e.target.closest('[data-pal]'); if (!b) return; adoptSel.palette = +b.dataset.pal; sfx.click(); drawAdopt(); });
  $('ad-dice').addEventListener('click', () => { $('ad-name').value = NAMES[Math.floor(Math.random() * NAMES.length)]; $('ad-name').dataset.touched = '1'; sfx.click(); });
  $('ad-name').addEventListener('input', () => { $('ad-name').dataset.touched = '1'; });
  $('ad-cancel').addEventListener('click', () => $('ov-adopt').classList.add('hidden'));
  $('ad-go').addEventListener('click', adopt);
  $('ad-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') adopt(); });
  function adopt() {
    const name = Sim.cleanName($('ad-name').value) || Sim.SPECIES_BY_ID[adoptSel.species].name;
    const p = Sim.newPet({ species: adoptSel.species, name, palette: adoptSel.palette });
    S.pets.push(p); current = p.id; lastSeen[p.id] = { stage: p.stage, poops: 0, sick: null };
    S.counters.adopt = (S.counters.adopt || 0) + 1;
    if (Sim.SPECIES_BY_ID[p.species].kind === 'fantasy') S.counters.fantasy = (S.counters.fantasy || 0) + 1;
    $('ov-adopt').classList.add('hidden'); $('ad-name').value = ''; $('ad-name').dataset.touched = '';
    checkAch(); save(); showHome();
    sfx.happy(); haptic([20, 40, 20]);
    setTimeout(() => { burst('hearts', 14); say(`Hi! I'm ${p.name}!`); }, 250);
    renderSignin();
  }
  function readopt(i) {
    const p = S.sanctuary[i]; if (!p) return;
    if (S.pets.length >= Sim.MAX_PETS) { sfx.bad(); return toast(`Your room is full (${Sim.MAX_PETS} pets).`); }
    const now = Date.now();
    Object.assign(p, { away: false, awayAt: null, t: now, lastCare: now, hunger: 70, happy: 60, energy: 80, hygiene: 85, health: 80, sick: null, poops: 0, asleep: false });
    S.sanctuary.splice(i, 1); S.pets.push(p); current = p.id; lastSeen[p.id] = { stage: p.stage, poops: 0, sick: null };
    save(); showHome(); sfx.happy(); setTimeout(() => { burst('hearts', 16); say('You came back for me! 💞'); }, 250);
  }

  // ---------- Sign-in prompt (guests) ----------
  function renderSignin() {
    const show = mode === 'guest' && S && S.pets.length > 0 && (store.get('signin_x', 0) < Date.now() - 3 * DAY);
    $('signin').classList.toggle('hidden', !show);
  }
  $('signin-x').addEventListener('click', () => { store.set('signin_x', Date.now()); renderSignin(); });

  // ---------- Actions ----------
  function guard(p, { awake = true, well = false, energy = 0 } = {}) {
    if (awake && p.asleep) { say('Zzz…'); toast(`💤 ${p.name} is asleep. Tap ☀️ Lights on first.`); sfx.bad(); return false; }
    if (well && p.sick) { say('I don\'t feel good…'); toast(`🤒 ${p.name} is too sick. Visit the vet first.`); sfx.bad(); petAnim('shake'); return false; }
    if (energy && p.energy < energy) { say('*yawn* too tired…'); toast(`😴 ${p.name} is too tired. Let them sleep.`); sfx.bad(); return false; }
    return true;
  }
  function feed(id) {
    const p = pet(), f = FOOD_BY_ID[id]; if (!p || !f) return false;
    if (!guard(p)) return false;
    if (p.hunger >= 96) { say('I\'m stuffed!'); petAnim('shake'); sfx.bad(); return false; }
    if (f.price > S.coins) { toast('Not enough coins. Play mini-games to earn more!'); sfx.bad(); return false; }
    const fav = (FAVS[p.species] || []).includes(id);
    const wasHungry = p.hunger < 60;
    if (f.price) S.coins -= f.price;
    p.hunger = clamp(p.hunger + f.hunger, 0, 100);
    p.happy = clamp(p.happy + (f.happy || 0) + (fav ? 10 : 0), 0, 100);
    if (f.health) p.health = clamp(p.health + f.health, 0, 100);
    if (f.energy) p.energy = clamp(p.energy + f.energy, 0, 100);
    closeSheet();
    setTransient('eating', 1300); sfx.eat(); haptic(15); burst('crumbs', 8);
    setTimeout(() => { if (fav) { say('My favorite!! 😍'); burst('hearts', 12); sfx.happy(); } else say(['Yum!', 'Nom nom', 'Tasty!'][Math.floor(Math.random() * 3)]); petAnim('hop'); }, 1300);
    if (wasHungry) addCoins(2);
    cared(p, 'feed', 4);
    return true;
  }
  function toggleSleep() {
    const p = pet(); if (!p) return;
    if (p.asleep) { p.asleep = false; sfx.wake(); say('Good morning! ☀️'); petAnim('hop'); save(); render(); return; }
    if (p.energy >= 92) { say('I\'m not sleepy!'); petAnim('shake'); sfx.bad(); return; }
    p.asleep = true; sfx.sleep(); toast(`🌙 Lights off. ${p.name} recharges while asleep and wakes up rested.`);
    cared(p, 'sleep', 2);
  }
  let cuddleT = 0, cuddleCount = 0, cuddleWindow = 0;
  function cuddle(at) {
    const p = pet(); if (!p) return;
    const now = Date.now();
    if (now - cuddleT < 350) return; cuddleT = now;
    if (p.asleep) { burst('hearts', 3, at); say('*snore* 💤'); return; }
    if (now - cuddleWindow > 10 * 60000) { cuddleWindow = now; cuddleCount = 0; }
    cuddleCount++;
    const gain = cuddleCount <= 6 ? 4 : cuddleCount <= 12 ? 1 : 0; // diminishing: cuddles help, but play and care matter more
    p.happy = clamp(p.happy + gain, 0, 100); p.bond = clamp((p.bond || 0) + (gain ? 1 : 0), 0, 100);
    setTransient('love', 1400); burst('hearts', 6, at); sfx.purr(); sfx.chirp(); haptic(10); petAnim('squish');
    if (cuddleCount === 1 || Math.random() < 0.25) say(['Hehe!', '♡ ♡ ♡', 'More pets please', 'Purrfect'][Math.floor(Math.random() * 4)], 1400);
    cared(p, 'cuddle', gain ? 1 : 0);
  }
  // Pet the pet: tap, or stroke it with the mouse/finger held down.
  let stroking = false, strokeDist = 0, lastPt = null;
  const wrapEl = $('pet-wrap');
  wrapEl.addEventListener('pointerdown', (e) => { if (bathing) return scrubStart(e); stroking = true; strokeDist = 0; lastPt = { x: e.clientX, y: e.clientY }; wrapEl.setPointerCapture?.(e.pointerId); });
  wrapEl.addEventListener('pointermove', (e) => {
    if (bathing) return scrubMove(e);
    if (!stroking || !lastPt) return;
    strokeDist += Math.hypot(e.clientX - lastPt.x, e.clientY - lastPt.y); lastPt = { x: e.clientX, y: e.clientY };
    if (strokeDist > 90) { strokeDist = 0; cuddle({ x: e.clientX, y: e.clientY }); }
  });
  const endStroke = (e) => { if (bathing) return scrubEnd(e); if (stroking && strokeDist < 12 && e.type === 'pointerup') cuddle({ x: e.clientX, y: e.clientY }); stroking = false; lastPt = null; };
  wrapEl.addEventListener('pointerup', endStroke); wrapEl.addEventListener('pointercancel', endStroke);
  wrapEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (bathing) scrubKey(); else cuddle(); } });

  // Poops
  $('poops').addEventListener('click', (e) => {
    const b = e.target.closest('.poop'); const p = pet(); if (!b || !p || p.poops <= 0) return;
    b.classList.add('gone'); p.poops--; p.hygiene = clamp(p.hygiene + 4, 0, 100);
    sfx.pop(); haptic(12); burst('sparkle', 5, { x: e.clientX, y: e.clientY }); addCoins(1);
    setTimeout(() => { $('poops').dataset.n = -1; renderPoops(p); }, 280);
    if (p.poops === 0) say('Thank you! ✨');
    cared(p, 'scoop', 1);
  });

  // Bath (scrub the dirt spots away)
  let bathing = false, scrubbing = false, scrubHits = 0, scrubNeed = 0, spotHp = [];
  function startBath() {
    const p = pet(); if (!p || !guard(p)) return;
    if (p.hygiene >= 95 && p.poops === 0) { say('I\'m already sparkly!'); sfx.bad(); return; }
    bathing = true; $('room').classList.add('bathing'); $('bath').classList.remove('hidden'); $('scrub-ui').classList.remove('hidden');
    const n = Math.max(3, p.hygiene < 25 ? 6 : p.hygiene < 50 ? 5 : 4);
    $('dirt').innerHTML = dirtSpots(n); $('dirt').dataset.n = 'bath';
    spotHp = Array(n).fill(3); scrubNeed = n * 3; scrubHits = 0; updScrub();
    $('scrub-hint').textContent = p.poops ? 'Scrub the dirt spots! (Tap 💩 to scoop)' : 'Scrub the dirt spots!';
    say('Bath time! 🛁'); sfx.chirp();
  }
  function updScrub() { $('scrub-fill').style.width = (scrubHits / scrubNeed * 100).toFixed(0) + '%'; }
  function scrubAt(x, y) {
    const spots = [...$('dirt').querySelectorAll('i:not(.gone)')];
    for (const s of spots) {
      const r = s.getBoundingClientRect();
      if (x >= r.left - 14 && x <= r.right + 14 && y >= r.top - 14 && y <= r.bottom + 14) { hitSpot(s, x, y); return; }
    }
  }
  function hitSpot(s, x, y) {
    const i = +s.dataset.i; if (spotHp[i] <= 0) return;
    spotHp[i]--; scrubHits++; s.style.opacity = String(0.25 + spotHp[i] * 0.2);
    sfx.scrub(); haptic(6); burst('bubbles', 3, x != null ? { x, y } : undefined);
    if (spotHp[i] <= 0) { s.classList.add('gone'); sfx.pop(); }
    updScrub();
    if (scrubHits >= scrubNeed) finishBath(true);
  }
  function scrubKey() { const s = $('dirt').querySelector('i:not(.gone)'); if (s) hitSpot(s); }
  let lastScrub = 0;
  function scrubStart(e) { scrubbing = true; wrapEl.setPointerCapture?.(e.pointerId); scrubAt(e.clientX, e.clientY); }
  function scrubMove(e) { if (!scrubbing) return; const now = performance.now(); if (now - lastScrub < 70) return; lastScrub = now; scrubAt(e.clientX, e.clientY); }
  function scrubEnd() { scrubbing = false; }
  function finishBath(done) {
    const p = pet(); bathing = false; scrubbing = false;
    $('room').classList.remove('bathing'); $('bath').classList.add('hidden'); $('scrub-ui').classList.add('hidden'); $('dirt').dataset.n = -1;
    if (!p) return;
    if (done) {
      const was = p.hygiene; p.hygiene = 100; p.happy = clamp(p.happy + 6, 0, 100);
      if (p.sick === 'germs') p.health = clamp(p.health + 5, 0, 100);
      burst('bubbles', 16); burst('sparkle', 8); sfx.happy(); haptic([10, 30, 10]); say('So fresh! ✨'); petAnim('hop');
      if (was < 70) addCoins(3);
      cared(p, 'bath', 4);
    } else render();
  }
  $('scrub-done').addEventListener('click', () => finishBath(scrubHits >= scrubNeed * 0.6));
  $('btn-wake').addEventListener('click', toggleSleep);

  // ---------- Sheets ----------
  function openSheet(title, html, onClick) {
    $('sheet-title').textContent = title; $('sheet-body').innerHTML = html; $('sheet-body').scrollTop = 0;
    $('sheet-body').onclick = onClick || null;
    $('ov-sheet').classList.remove('hidden');
    setTimeout(() => $('sheet-x').focus({ preventScroll: true }), 50);
  }
  function closeSheet() { $('ov-sheet').classList.add('hidden'); }
  $('sheet-x').addEventListener('click', () => { sfx.click(); closeSheet(); });
  $('ov-sheet').addEventListener('click', (e) => { if (e.target === $('ov-sheet')) closeSheet(); });

  function openFeed() {
    const p = pet(); if (!p || !guard(p)) return;
    const favs = FAVS[p.species] || [];
    const html = `<p class="muted">${esc(p.name)} is ${Math.round(p.hunger)}% full. ⭐ = favorite food.</p><div class="list">${FOODS.map((f) => {
      const fav = favs.includes(f.id), can = f.price <= S.coins;
      const eff = [`+${f.hunger} food`, f.happy ? `+${f.happy + (fav ? 10 : 0)} joy` : '', f.energy ? `+${f.energy} energy` : '', f.health ? `${f.health > 0 ? '+' : ''}${f.health} health` : ''].filter(Boolean).join(' · ');
      return `<button class="row-item${fav ? ' fav' : ''}" data-food="${f.id}" aria-disabled="${!can}"><span class="ri-ico">${f.emoji}</span><span class="ri-txt"><b>${esc(f.name)}${fav ? ' ⭐' : ''}</b><small>${eff}${f.note ? ' · ' + f.note : ''}</small></span><span class="ri-end${f.price ? '' : ' free'}">${f.price ? `🪙 ${f.price}` : 'Free'}</span></button>`;
    }).join('')}</div>`;
    openSheet(`Feed ${p.name}`, html, (e) => { const b = e.target.closest('[data-food]'); if (b) feed(b.dataset.food); });
  }
  function openPlay() {
    const p = pet(); if (!p || !guard(p, { well: true, energy: 10 })) return;
    const html = `<p class="muted">Each game costs a little energy and earns coins + joy.</p><div class="list">
      <button class="row-item" data-game="catch"><span class="ri-ico">🍓</span><span class="ri-txt"><b>Treat Catch</b><small>Move ${esc(p.name)} to catch falling treats. Dodge the hot peppers!</small></span><span class="ri-end">20s</span></button>
      <button class="row-item" data-game="bubbles"><span class="ri-ico">🫧</span><span class="ri-txt"><b>Bubble Pop</b><small>Pop bubbles before they float away. Golden ones are worth 5×.</small></span><span class="ri-end">20s</span></button>
      <button class="row-item" data-game="peek"><span class="ri-ico">🎁</span><span class="ri-txt"><b>Peekaboo</b><small>${esc(p.name)} hides in a box. Watch the shuffle and find them!</small></span><span class="ri-end">5 rounds</span></button></div>`;
    openSheet('Play', html, (e) => { const b = e.target.closest('[data-game]'); if (b) { closeSheet(); window.PetPlay.start(b.dataset.game); } });
  }
  function tricksFor(p) {
    const order = ['baby', 'teen', 'adult'], s = sp(p);
    return TRICKS.filter((t) => (!t.wings || s.art.wings) && (!t.fantasy || s.kind === 'fantasy')).map((t) => ({ ...t, locked: t.stage && order.indexOf(p.stage) < order.indexOf(t.stage) }));
  }
  function openTrain() {
    const p = pet(); if (!p || !guard(p, { well: true, energy: 15 })) return;
    const html = `<p class="muted">Tap when the marker is in the green zone. 3 tries per lesson. Tricks level up to ★5.</p><div class="list">${tricksFor(p).map((t) => {
      const xp = p.skills[t.id] || 0, lv = skillLevel(xp), nx = SKILL_LV[lv];
      return `<button class="row-item" data-trick="${t.id}" aria-disabled="${t.locked}"><span class="ri-ico">${t.emoji}</span><span class="ri-txt"><b>${esc(t.name)}</b><small>${t.locked ? `Unlocks at ${t.stage === 'adult' ? 'Adult' : 'Teen'}` : lv >= 5 ? 'Mastered!' : `${xp}/${nx} xp`}</small><span class="lvl-pips">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= lv ? 'on' : ''}"></i>`).join('')}</span></span><span class="ri-end">${t.locked ? '🔒' : '▶'}</span></button>`;
    }).join('')}</div>`;
    openSheet(`Train ${p.name}`, html, (e) => { const b = e.target.closest('[data-trick]'); if (!b) return; const t = tricksFor(p).find((x) => x.id === b.dataset.trick); if (t.locked) { sfx.bad(); return toast(`🔒 ${t.name} unlocks when ${p.name} is ${t.stage === 'adult' ? 'an Adult' : 'a Teen'}.`); } closeSheet(); window.PetPlay.train(t); });
  }
  let vetStep = null;
  function openVet() {
    const p = pet(); if (!p) return;
    if (!p.sick) {
      const boost = p.health < 90;
      if (boost) { p.health = clamp(p.health + 15, 0, 100); cared(p, 'checkup', 2); }
      openSheet('Dr. Hoot\'s Clinic', `<div class="vet-card"><div class="vet-doc">🦉</div><h2>${boost ? 'Check-up done!' : 'All clear!'}</h2><p class="muted">${boost ? `${esc(p.name)} got a vitamin boost (+15 health).` : `${esc(p.name)} is healthy as can be.`}</p>
        <div class="note"><b>Tip:</b> pets get sick when they go hungry, stay dirty, skip sleep, or feel lonely for too long. Keep every bar above the red and they stay well.</div><button class="big-btn" id="vet-ok">Thanks, doc!</button></div>`, (e) => { if (e.target.id === 'vet-ok') closeSheet(); });
      sfx.chirp(); return;
    }
    vetStep = 'diagnose';
    const ill = Sim.ILLNESS[p.sick];
    const keys = Object.keys(Sim.ILLNESS);
    const html = `<div class="vet-card"><div class="vet-doc">🦉</div><h2>What's wrong with ${esc(p.name)}?</h2><p class="muted">Symptoms Dr. Hoot noticed:</p>
      <div class="sym">${ill.symptoms.map((s) => `<span>${esc(s)}</span>`).join('')}</div><p class="muted" id="vet-hint">Pick the diagnosis.</p>
      <div class="choice-grid" id="vet-choices">${keys.map((k) => `<button class="row-item" data-dx="${k}"><span>${Sim.ILLNESS[k].icon}</span><b>${esc(Sim.ILLNESS[k].name)}</b></button>`).join('')}</div></div>`;
    openSheet('Dr. Hoot\'s Clinic', html, vetClick);
  }
  function vetClick(e) {
    const p = pet(); if (!p || !p.sick) return;
    const ill = Sim.ILLNESS[p.sick];
    const dx = e.target.closest('[data-dx]'), tx = e.target.closest('[data-tx]');
    if (dx && vetStep === 'diagnose') {
      if (dx.dataset.dx !== p.sick) { dx.classList.remove('wrong'); void dx.offsetWidth; dx.classList.add('wrong'); sfx.bad(); $('vet-hint').textContent = `Hmm, not quite. Think about it: ${ill.cause.toLowerCase()}?`; return; }
      dx.classList.add('right'); sfx.level(); vetStep = 'treat';
      setTimeout(() => {
        $('vet-hint').textContent = `Diagnosis: ${ill.icon} ${ill.name}. Now pick a treatment.`;
        $('vet-choices').innerHTML = Object.entries(Sim.TREATMENTS).map(([k, t]) => `<button class="row-item" data-tx="${k}"><span>${t.icon}</span><b>${esc(t.name)}</b></button>`).join('');
      }, 450);
      return;
    }
    if (tx && vetStep === 'treat') {
      if (tx.dataset.tx !== ill.cure) { tx.classList.remove('wrong'); void tx.offsetWidth; tx.classList.add('wrong'); sfx.bad(); $('vet-hint').textContent = 'That won\'t fix this one. Try another treatment.'; return; }
      tx.classList.add('right'); vetStep = null;
      p.sick = null; p.health = Math.max(p.health, 75); p.happy = clamp(p.happy + 10, 0, 100);
      if (ill.cure === 'rest') p.energy = Math.max(p.energy, 60);
      if (ill.cure === 'bath') p.hygiene = Math.max(p.hygiene, 70);
      if (ill.cure === 'medicine') p.hunger = Math.max(p.hunger, 45);
      if (ill.cure === 'cuddles') p.happy = Math.max(p.happy, 60);
      S.counters.cured = (S.counters.cured || 0) + 1;
      setTimeout(() => { closeSheet(); burst('sparkle', 14); sfx.happy(); say('I feel better! 💖'); petAnim('hop'); toast(`🩺 ${p.name} is all better!`); addCoins(5); }, 500);
      cared(p, 'vet', 3);
    }
  }
  function openMenu() {
    const p = pet();
    const html = `<div class="menu-grid">
      <button class="row-item" data-m="wardrobe"><span class="ri-ico">👒</span><b>Wardrobe</b></button>
      <button class="row-item" data-m="room"><span class="ri-ico">🛋️</span><b>Room decor</b></button>
      <button class="row-item" data-m="ach"><span class="ri-ico">🏆</span><b>Achievements</b></button>
      <button class="row-item" data-m="pets"><span class="ri-ico">🐾</span><b>My pets</b></button>
      <button class="row-item" data-m="adopt"><span class="ri-ico">➕</span><b>Adopt</b></button>
      <button class="row-item" data-m="how"><span class="ri-ico">❓</span><b>How to play</b></button></div>
      <div class="note">${mode === 'account' ? `🔔 <b>Alerts are on.</b> We'll ping you (bell + push, if allowed) when ${esc(p?.name || 'your pet')} is hungry, needs a bath, is sick, sleepy, or misses you. Never between 10 PM and 8 AM ET. Turn “Pet care alerts” off any time in your 🔔 bell settings.` : mode === 'guest' ? `🔔 <b>Want alerts?</b> <a href="/?login=1&amp;next=/pets">Log in</a> to save your pets to your account and get a ping when they need you. Right now they're saved on this device only.` : 'Offline: your pets are saved on this device.'}</div>
      <p class="fine">Coins are pretend play coins earned by caring and playing. No real money, no tokens, nothing to buy.</p>`;
    openSheet('Menu', html, (e) => {
      const b = e.target.closest('[data-m]'); if (!b) return; sfx.click();
      const m = b.dataset.m;
      if (m === 'wardrobe') openWardrobe(); else if (m === 'room') openRoomShop(); else if (m === 'ach') openAch(); else if (m === 'pets') openPets(); else if (m === 'adopt') { closeSheet(); showAdopt(false); } else if (m === 'how') openHow();
    });
  }
  function openWardrobe() {
    const p = pet(); if (!p) return;
    const slots = [['head', 'Hats & headwear'], ['face', 'Glasses'], ['neck', 'Neck']];
    const html = `<p class="muted">Buy once with coins, wear on any pet. Tap again to take it off.</p>${slots.map(([slot, lbl]) => `<p class="sec-h">${lbl}</p><div class="grid-items">${Art.WARDROBE.filter((w) => w.slot === slot).map((w) => {
      const own = S.inventory.wardrobe.includes(w.id), on = p.outfit[slot] === w.id;
      return `<button class="shop-item${own ? ' owned' : ''}${on ? ' on' : ''}" data-w="${w.id}"><span class="si-e">${w.emoji}</span><b>${esc(w.name)}</b><small>${on ? 'Wearing' : own ? 'Owned' : `🪙 ${w.price}`}</small></button>`;
    }).join('')}</div>`).join('')}`;
    openSheet(`Wardrobe · 🪙 ${S.coins}`, html, (e) => {
      const b = e.target.closest('[data-w]'); if (!b) return;
      const w = Art.WARDROBE_BY_ID[b.dataset.w];
      if (!S.inventory.wardrobe.includes(w.id)) {
        if (S.coins < w.price) { sfx.bad(); return toast(`Need 🪙 ${w.price - S.coins} more coins.`); }
        S.coins -= w.price; S.inventory.wardrobe.push(w.id); sfx.coin(); toast(`👒 Bought ${w.name}!`);
        p.outfit[w.slot] = w.id;
      } else p.outfit[w.slot] = p.outfit[w.slot] === w.id ? undefined : w.id;
      if (!p.outfit[w.slot]) delete p.outfit[w.slot]; else { burst('sparkle', 8); say('How do I look? ✨'); }
      sfx.click(); checkAch(); save(); render(); openWardrobe();
    });
  }
  function openRoomShop() {
    const sw = (list, key) => list.map(([id, name, price, col]) => {
      const own = price === 0 || S.inventory.decor.includes(key + ':' + id), on = S.room[key] === id;
      return `<button class="shop-item${own ? ' owned' : ''}${on ? ' on' : ''}" data-${key}="${id}"><span class="swatch" style="background:${col}"></span><b>${esc(name)}</b><small>${on ? 'In use' : own ? 'Owned' : `🪙 ${price}`}</small></button>`;
    }).join('');
    const html = `<p class="sec-h">Wallpaper</p><div class="grid-items">${sw(WALLS, 'wall')}</div><p class="sec-h">Floor</p><div class="grid-items">${sw(FLOORS, 'floor')}</div>
      <p class="sec-h">Furniture &amp; decor</p><div class="grid-items">${DECOR.map((d) => { const own = S.inventory.decor.includes(d.id), on = S.room.items.includes(d.id); return `<button class="shop-item${own ? ' owned' : ''}${on ? ' on' : ''}" data-decor="${d.id}"><span class="si-e">${d.emoji}</span><b>${esc(d.name)}</b><small>${on ? 'Placed' : own ? 'Owned' : `🪙 ${d.price}`}</small></button>`; }).join('')}</div>`;
    openSheet(`Room decor · 🪙 ${S.coins}`, html, (e) => {
      const b = e.target.closest('[data-wall],[data-floor],[data-decor]'); if (!b) return;
      const buy = (key, price, label) => { if (S.inventory.decor.includes(key) || price === 0) return true; if (S.coins < price) { sfx.bad(); toast(`Need 🪙 ${price - S.coins} more coins.`); return false; } S.coins -= price; S.inventory.decor.push(key); sfx.coin(); toast(`🛋️ Bought ${label}!`); return true; };
      if (b.dataset.wall) { const w = WALLS.find((x) => x[0] === b.dataset.wall); if (!buy('wall:' + w[0], w[2], w[1])) return; S.room.wall = w[0]; }
      else if (b.dataset.floor) { const f = FLOORS.find((x) => x[0] === b.dataset.floor); if (!buy('floor:' + f[0], f[2], f[1])) return; S.room.floor = f[0]; }
      else { const d = DECOR_BY_ID[b.dataset.decor]; if (!buy(d.id, d.price, d.name)) return;
        if (S.room.items.includes(d.id)) S.room.items = S.room.items.filter((x) => x !== d.id);
        else S.room.items = S.room.items.filter((x) => DECOR_BY_ID[x]?.slot !== d.slot).concat(d.id); }
      sfx.click(); checkAch(); save(); render(); openRoomShop();
    });
  }
  function openAch() {
    const done = ACH.filter((a) => S.achievements[a.id]).length;
    const html = `<p class="muted">${done} of ${ACH.length} unlocked · 🔥 best streak ${S.streak.best} day${S.streak.best === 1 ? '' : 's'}</p><div class="list">${ACH.map((a) => {
      const [c, t] = a.p(S), ok = !!S.achievements[a.id];
      return `<div class="ach${ok ? ' done' : ''}"><span class="a-ico">${a.icon}</span><div class="a-txt"><b>${esc(a.name)}</b>${esc(a.desc)}<div class="a-prog"><i style="width:${Math.min(100, (ok ? 1 : c / t) * 100)}%"></i></div></div><span class="a-r">${ok ? '✓' : `🪙 ${a.r}`}</span></div>`;
    }).join('')}</div>`;
    openSheet('Achievements', html);
  }
  function openPets() {
    const html = `<div class="list">${S.pets.map((p) => `<div class="row-item"><span class="ri-ico">${Art.svg(p, { mood: Sim.mood(p) === 'sleeping' ? 'sleeping' : 'happy' })}</span><span class="ri-txt"><b>${esc(p.name)}</b><small>${Sim.STAGES.find((s) => s.id === p.stage).name} ${esc(sp(p).name)} · ${Sim.MOOD_TEXT[Sim.mood(p)]} · ${ageText(p)}</small></span><button class="chip-btn" data-go="${esc(p.id)}">Visit</button></div>`).join('')}</div>
      <p class="sec-h">Need space?</p><p class="muted">You can send a pet to the Pet Sanctuary. They're happy there and you can adopt them back any time.</p>
      <div class="list">${S.pets.length > 1 ? S.pets.map((p) => `<button class="row-item" data-rel="${esc(p.id)}"><span class="ri-txt"><b>Send ${esc(p.name)} to the sanctuary</b></span><span class="ri-end">🏡</span></button>`).join('') : '<p class="muted">(You need at least one pet at home.)</p>'}</div>`;
    openSheet('My pets', html, (e) => {
      const g = e.target.closest('[data-go]'); if (g) { switchPet(g.dataset.go); closeSheet(); return; }
      const r = e.target.closest('[data-rel]');
      if (r) { const p = S.pets.find((x) => x.id === r.dataset.rel); if (!p || S.pets.length <= 1) return;
        if (r.dataset.sure !== '1') { r.dataset.sure = '1'; r.querySelector('b').textContent = `Tap again to say goodbye to ${p.name}`; return; }
        p.away = true; p.awayAt = Date.now(); S.pets = S.pets.filter((x) => x !== p); S.sanctuary.unshift(p); if (current === p.id) current = S.pets[0].id;
        toast(`🏡 ${p.name} is at the sanctuary. Adopt them back any time.`); save(); render(); openPets(); }
    });
  }
  function ageText(p) { const h = (Date.now() - p.born) / HOUR; return h < 1 ? 'new' : h < 24 ? `${Math.floor(h)}h old` : `${Math.floor(h / 24)}d old`; }
  function openHow() {
    openSheet('How to play', `<div class="list">
      <div class="note">🍖 <b>Food, joy, energy, cleanliness and health</b> go down in real time, even when you're away. Keep the bars out of the red.</div>
      <div class="note">🤗 <b>Tap or stroke</b> your pet to cuddle. 🍖 Feed favorites for extra joy. 🛁 Scrub the dirt spots at bath time, and tap 💩 to scoop.</div>
      <div class="note">🌙 <b>Lights off</b> to sleep: energy refills and they wake up rested. 🎾 <b>Play</b> mini-games and 🎓 <b>train</b> tricks for coins.</div>
      <div class="note">🤒 Neglected pets get <b>sick</b>: visit 🩺 the vet, diagnose and treat. After days with no care, a pet goes to the safe <b>Pet Sanctuary</b>, and you can adopt them back.</div>
      <div class="note">🌱 Care makes pets <b>grow</b>: Baby → Teen → Adult, with a new look each time. 🔥 Care 3 times a day to keep your streak.</div>
      <div class="note">⌨️ Keys: 1–7 actions, ← → switch pets, Space cuddle, M mute, Esc close.</div></div>`);
  }
  function openRename() {
    const p = pet(); if (!p) return;
    openSheet('Rename', `<div class="name-row"><input id="rn-input" maxlength="16" value="${esc(p.name)}" autocomplete="off" spellcheck="false" aria-label="New name"><button class="chip-btn" id="rn-ok">Save</button></div>`, (e) => {
      if (e.target.id !== 'rn-ok') return; const n = Sim.cleanName($('rn-input').value); if (!n) return; p.name = n; save(); render(); closeSheet(); say(`${n}? I love it!`);
    });
    setTimeout(() => { const i = $('rn-input'); i.focus(); i.select(); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('rn-ok').click(); }); }, 60);
  }
  function switchPet(id) {
    if (!S.pets.some((p) => p.id === id) || id === current) return;
    if (bathing) finishBath(false);
    current = id; lastPetKey = ''; $('poops').dataset.n = -1; $('dirt').dataset.n = -1;
    sfx.chirp(); save(); render(); petAnim('hop');
    const p = pet(); const m = Sim.mood(p); const l = LINES[m]; if (l) say(l[Math.floor(Math.random() * l.length)]);
  }

  // ---------- Wiring ----------
  const ACT = { feed: openFeed, play: openPlay, clean: startBath, sleep: toggleSleep, train: openTrain, vet: openVet, cuddle: () => cuddle() };
  $('dock').addEventListener('click', (e) => { const b = e.target.closest('.act'); if (!b) return; sfx.click(); haptic(8); if (bathing && b.dataset.act !== 'clean') finishBath(false); if (b.dataset.act === 'clean' && bathing) return finishBath(scrubHits >= scrubNeed * 0.6); ACT[b.dataset.act](); });
  $('roster').addEventListener('click', (e) => { const b = e.target.closest('.r-chip'); if (!b) return; if (b.id === 'roster-add') { sfx.click(); return showAdopt(false); } switchPet(b.dataset.pet); });
  $('btn-menu').addEventListener('click', () => { sfx.click(); openMenu(); });
  $('btn-rename').addEventListener('click', openRename);
  document.querySelectorAll('#btn-mute, .mute-sync').forEach((b) => b.addEventListener('click', () => { setMuted(!muted); if (!muted) sfx.click(); }));
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea')) { if (e.key === 'Escape') closeSheet(); return; }
    if (e.key === 'Escape') { if (!$('ov-sheet').classList.contains('hidden')) closeSheet(); else if (!$('ov-adopt').classList.contains('hidden')) $('ov-adopt').classList.add('hidden'); else if (bathing) finishBath(false); return; }
    if (e.key === 'm' || e.key === 'M') { setMuted(!muted); return; }
    if (!$('ov-game').classList.contains('hidden') || !$('ov-sheet').classList.contains('hidden') || $('scr-home').classList.contains('hidden')) return;
    const acts = ['feed', 'play', 'clean', 'sleep', 'train', 'vet', 'cuddle'];
    if (/^[1-7]$/.test(e.key)) { document.querySelector(`.act[data-act="${acts[+e.key - 1]}"]`).click(); return; }
    if (e.key === ' ' && e.target === document.body) { e.preventDefault(); if (bathing) scrubKey(); else cuddle(); return; }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const i = S.pets.findIndex((p) => p.id === current); const n = S.pets[(i + (e.key === 'ArrowRight' ? 1 : -1) + S.pets.length) % S.pets.length]; if (n) switchPet(n.id); }
  });
  // Idle chatter
  setInterval(() => { const p = pet(); if (!p || document.hidden || $('scr-home').classList.contains('hidden') || bathing || !$('ov-sheet').classList.contains('hidden')) return; if (Math.random() < 0.35) { const l = LINES[Sim.mood(p)]; if (l) say(l[Math.floor(Math.random() * l.length)]); } }, 14000);
  const applyRm = () => document.documentElement.classList.toggle('rm', reduced());
  rmq.addEventListener?.('change', applyRm); applyRm();
  setMuted(muted);

  // ---------- API for pets-play.js and tests ----------
  window.PetGame = {
    ready: false,
    Sim, Art, sfx, haptic, toast, say, burst, petAnim, esc, clamp, skillLevel, SKILL_LV, TRICK_BY_ID,
    pet, save, render, addCoins, cared,
    get S() { return S; },
    reward(p, { coins = 0, happy = 0, energy = 0, growth = 0, kind = 'play' } = {}) {
      p.happy = clamp(p.happy + happy, 0, 100); p.energy = clamp(p.energy + energy, 0, 100);
      if (coins) addCoins(coins); cared(p, kind, growth);
    },
    state() {
      const p = pet();
      return { mode, username, coins: S.coins, current, pets: S.pets.map((x) => ({ ...x })), sanctuary: S.sanctuary.length, streak: { ...S.streak }, counters: { ...S.counters }, achievements: Object.keys(S.achievements), room: { ...S.room, items: [...S.room.items] }, inventory: JSON.parse(JSON.stringify(S.inventory)), mood: p ? Sim.mood(p) : null, bathing, needs: p ? Sim.needs(p) : [] };
    },
  };
  // Debug hooks (tests): ?debug=1 lets a test move time forward or set stats.
  if (qs.get('debug') === '1') {
    window.PetGame.debug = {
      advance(hours) { const ms = hours * HOUR; for (const p of S.pets) { p.t -= ms; p.lastCare -= ms; p.born -= ms; } tickAll(false); save(); render(); },
      set(patch, id) { const p = id ? S.pets.find((x) => x.id === id) : pet(); Object.assign(p, patch); if ('growth' in patch) p.stage = Sim.stageOf(p.growth); tickAll(false); save(); render(); },
      coins(n) { S.coins = n; save(); render(); },
      flush: () => sync(),
    };
  }
  boot();
})();
