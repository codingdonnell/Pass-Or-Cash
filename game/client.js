// Isekai mini-MMO — browser client. PixiJS (WebGL) world with day/night lighting, particles, screen shake and smooth
// camera; HTML glass UI on top. The server is authoritative: we send inputs, render what it says, and predict only
// our own movement (same collision rules) so it feels instant.
(() => {
  const G = window.ISEKAI;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const now = () => performance.now();
  const api = async (method, path, body) => {
    const r = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong.'), { data: d, status: r.status });
    return d;
  };
  const show = (id, on = true) => $(id).classList.toggle('hidden', !on);
  const MAPS = G.maps();
  const RANKC = Object.fromEntries(G.RANKS.map((r) => [r.id, r.color]));
  const isTouch = matchMedia('(hover: none), (pointer: coarse)').matches;
  // presentation polish: shared UI kit (sound, haptics, splash, bars, banners, popups). Safe no-op stand-in if it failed to load.
  const K = window.UIKit || { sfx() {}, haptic() {}, music() {}, bar() {}, count(el, v) { if (el) el.textContent = Math.round(v).toLocaleString(); }, banner() {}, reward: () => Promise.resolve(), celebrate() {}, icon: () => '', motion: 1, reduce: false, muted: true, setMuted() {}, musicOn: false, setMusic() {}, hapticsOn: false, setHaptics() {}, onChange() {} };
  const splash = window.__isekaiSplash || { progress() {}, hide() { $('loading').classList.add('gone'); }, show() { $('loading').classList.remove('gone'); } };
  const icons = (root) => root.querySelectorAll('[data-ic]').forEach((el) => { if (!el.firstChild) el.innerHTML = K.icon(el.dataset.ic); });
  const timeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
  // PixiJS (450 KB) loads lazily: prefetched while the title screen is up, awaited when you enter the world.
  let pixiP = null;
  const loadPixi = () => pixiP || (pixiP = window.PIXI ? Promise.resolve() : new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = '/game/vendor/pixi.min.js'; sc.async = true; sc.onload = () => res(); sc.onerror = () => { pixiP = null; rej(new Error('Could not load the world renderer. Check your connection.')); }; document.head.appendChild(sc); }));

  // ---------------- toasts + System windows ----------------
  function toast(text) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = text; $('toasts').appendChild(t); setTimeout(() => t.remove(), 2700); }
  const sysQueue = []; let sysOpen = false;
  function sysPop(title, text, kind = '', btn = 'OK', ms = 5200) {
    return new Promise((res) => { sysQueue.push({ title, text, kind, btn, ms, res }); if (!sysOpen) nextSys(); });
  }
  function nextSys() {
    const s = sysQueue.shift(); if (!s) { sysOpen = false; return; }
    sysOpen = true;
    const el = document.createElement('div');
    el.className = 'sysbox sys-pop ' + (s.kind || '');
    el.innerHTML = `<div class="sys-head"><span class="sys-tag">◆ SYSTEM</span><span class="sys-sub">${esc(s.title)}</span></div><div class="sys-body"></div><div class="row"><button class="btn primary sm">${esc(s.btn)}</button></div>`;
    $('sys-layer').appendChild(el); K.sfx('whoosh');
    const body = el.querySelector('.sys-body'); let i = 0;
    const type = setInterval(() => { i += 2; body.textContent = s.text.slice(0, i); if (i >= s.text.length) clearInterval(type); }, 16);
    let done = false;
    const close = () => { if (done) return; done = true; clearInterval(type); el.classList.add('out'); setTimeout(() => { el.remove(); s.res(); nextSys(); }, 280); };
    el.querySelector('button').addEventListener('click', close);
    if (s.ms) setTimeout(close, s.ms);
  }

  // ---------------- boot / title ----------------
  let state = null;
  async function boot() {
    splash.progress(0.15, 'Opening the gate');
    const fonts = document.fonts ? timeout(Promise.all(['italic 900 40px "UIK Display"', '800 16px "UIK Display"', '700 14px "UIK Body"'].map((f) => document.fonts.load(f))).then(() => splash.progress(0.4, 'Summoning fonts')), 2500) : Promise.resolve();
    const art = timeout(new Promise((r) => { const im = new Image(); im.onload = im.onerror = () => { splash.progress(0.6, 'Painting the sky'); r(); }; im.src = '/game/assets/keyart.webp'; }), 3000);
    const st = api('GET', '/api/game/state').catch(() => ({ loggedIn: false })).then((x) => { splash.progress(0.85, 'Reading your status'); if (x.loggedIn && x.joined) loadPixi().catch(() => {}); return x; });
    [state] = await Promise.all([st, fonts, art]);
    // players who can play: the loading bar also covers the world renderer, so "Tap to Start" is instant (logged-out visitors never download it)
    if (state.loggedIn && state.joined) { splash.progress(0.9, 'Loading the world'); await timeout(loadPixi().catch(() => {}), 12000); }
    icons(document);
    splash.hide();
    if (!state.loggedIn) return title('Log in to wake up in another world.', `<a class="uik-btn primary" href="/?auth=login&next=/game">Log in</a><a class="uik-btn" href="/?auth=signup&next=/game">Sign up</a>`);
    if (!state.joined) return title('Join Pass or Cash (free or paid) to play.', `<a class="uik-btn primary" href="/#pricing">Join free</a>`);
    const c = state.character;
    if (!c || !c.created) return title('Your new life is waiting.', `<button class="uik-hero" id="t-start" type="button">Tap to Start</button>`, () => $('t-start').addEventListener('click', () => intro()));
    title(`Welcome back, ${c.name}. Lv ${c.level} · Rank ${c.rank}`, `<button class="uik-hero" id="t-start" type="button">Tap to Start</button>`, () => $('t-start').addEventListener('click', () => { show('scr-title', false); startGame(); }));
  }
  function title(msg, actions, after) {
    $('title-msg').textContent = msg; $('title-actions').innerHTML = actions; show('scr-title');
    const c = state && state.character;
    if (c && c.created && G.ORIGINS[c.origin]) { const rk = G.RANKS.find((r) => r.id === c.rank); $('title-hero').innerHTML = `<div class="hero-frame"><img src="/game/assets/portrait-${G.ORIGINS[c.origin].portrait}.webp" alt=""></div><div class="hero-plate"><span class="rk" style="background:${rk ? rk.css : '#9aa4b8'}">${esc(c.rank)}</span><b>${esc(c.name)}</b><small>LV ${+c.level}</small></div>`; }
    else if (state && state.loggedIn) $('title-hero').innerHTML = `<div class="hero-fan">${['knight', 'sage', 'noble'].map((k) => `<img src="/game/assets/portrait-${k}.webp" alt="">`).join('')}<b>?</b></div>`;
    else $('title-hero').innerHTML = '';
    const ts = $('t-start'); if (ts) ts.addEventListener('click', () => { K.sfx('confirm'); K.haptic('tap'); }, { capture: true });
    $('title-actions').querySelectorAll('a').forEach((a) => a.addEventListener('click', () => K.sfx('click')));
    K.music(true);
    if (state && state.loggedIn && state.joined) loadPixi().catch(() => {}); // the renderer downloads in the background while the splash / title are up
    after && after();
  }
  // title sound toggle (also in ⋯ Menu → Settings)
  const syncSoundBtn = () => { const b = $('title-sound'); if (!b) return; b.innerHTML = K.icon(K.muted ? 'mute' : 'sound'); b.setAttribute('aria-label', K.muted ? 'Sound off' : 'Sound on'); };
  $('title-sound')?.addEventListener('click', () => { K.setMuted(!K.muted); syncSoundBtn(); K.sfx('click'); });
  syncSoundBtn(); K.onChange(syncSoundBtn);

  // ---------------- intro cinematic ----------------
  async function intro() {
    show('scr-title', false); show('scr-intro');
    const box = $('intro-text'); let skip = false;
    $('intro-skip').onclick = () => { skip = true; };
    const wait = (ms) => new Promise((r) => { const t0 = Date.now(); (function w() { if (skip || Date.now() - t0 >= ms) r(); else setTimeout(w, 30); })(); });
    const typeLine = async (s, ms = 34) => { box.textContent = ''; for (let i = 1; i <= s.length && !skip; i++) { box.textContent = s.slice(0, i); await wait(ms); } box.textContent = s; };
    await typeLine('Another late night.\nYou\'re walking home, phone in hand, thinking about tomorrow…'); await wait(1300);
    await typeLine('The crosswalk light turns green.'); await wait(900);
    if (!skip) { box.innerHTML = '<span class="horn">HOOOONK—!!</span>'; $('scr-intro').classList.add('shake'); await wait(900); $('intro-flash').classList.add('go'); await wait(700); }
    $('scr-intro').classList.remove('shake'); box.textContent = ''; await wait(900);
    await typeLine('…'); await wait(700);
    await typeLine('Birdsong. Warm sunlight. The smell of grass.\nYou open your eyes in a forest you have never seen.'); await wait(1400);
    show('scr-intro', false);
    $('intro-flash').classList.remove('go');
    await create();
  }

  // ---------------- character creation ----------------
  async function create() {
    show('scr-create'); show('create-origin'); show('create-skills', false);
    await sysPop('Welcome', 'Welcome, Otherworlder.\nYour soul has crossed into this world.\nInitializing your Status…', '', 'Continue', 0);
    let r;
    try { r = await api('POST', '/api/game/roll'); } catch (e) { toast(e.message); return; }
    const card = $('origin-card');
    const reveal = (o, left) => {
      const O = G.ORIGINS[o];
      card.classList.remove('flipped');
      setTimeout(() => {
        $('oc-portrait').src = `/game/assets/portrait-${O.portrait}.webp`;
        $('oc-name').textContent = O.name; $('oc-rarity').textContent = O.rarity; $('oc-rarity').className = 'rarity ' + O.rarity;
        $('oc-perk').textContent = '✦ ' + O.perk; $('oc-text').textContent = O.perkText;
        card.classList.add('flipped');
      }, 350);
      $('reroll-left').textContent = `(${left} left)`; $('btn-reroll').disabled = left <= 0;
    };
    reveal(r.origin, r.rerollsLeft);
    $('btn-reroll').onclick = async () => { $('btn-reroll').disabled = true; try { const x = await api('POST', '/api/game/reroll'); r = x; reveal(x.origin, 0); } catch (e) { toast(e.message); } };
    $('btn-accept').onclick = () => { show('create-origin', false); show('create-skills'); };
    $('btn-back').onclick = () => { show('create-skills', false); show('create-origin'); };
    // skills
    const pick = new Set();
    const grid = $('skill-grid');
    grid.innerHTML = Object.entries(G.SKILLS).map(([k, s]) => `<button class="sg" data-k="${k}" aria-pressed="false"><span class="i">${s.icon}</span><span class="n">${esc(s.name)}</span><span class="d">${esc(s.desc)}</span></button>`).join('');
    const sync = () => {
      grid.querySelectorAll('.sg').forEach((b) => { const on = pick.has(b.dataset.k); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      const set = [...pick];
      const has = new Set(set);
      const combo = set.length === 3 && (G.UNIQUES.find((u) => u.set.length === 3 && u.set.every((k) => has.has(k))) || G.UNIQUES.find((u) => u.set.length === 2 && u.set.every((k) => has.has(k))));
      $('combo-hint').textContent = set.length < 3 ? `${set.length}/3 selected` : combo ? '✦ These skills resonate… a hidden Unique Skill sleeps here ✦' : '3/3 selected';
      $('btn-create').disabled = set.length !== 3 || $('char-name').value.trim().length < 2;
    };
    grid.onclick = (e) => { const b = e.target.closest('.sg'); if (!b) return; const k = b.dataset.k; if (pick.has(k)) pick.delete(k); else if (pick.size < 3) pick.add(k); else toast('Only 3 Major Skills. Unselect one first.'); sync(); };
    $('char-name').oninput = sync; sync();
    $('btn-create').onclick = async () => {
      $('create-err').textContent = '';
      $('btn-create').disabled = true;
      try {
        await api('POST', '/api/game/create', { name: $('char-name').value.trim(), skills: [...pick] });
        show('scr-create', false);
        await sysPop('Status Registered', `Name: ${$('char-name').value.trim()}\nOrigin: ${G.ORIGINS[r.origin].name}\nMajor Skills: ${[...pick].map((k) => G.SKILLS[k].name).join(' · ')}\n\nYour skills are now bound to your soul.`, '', 'Begin', 0);
        startGame();
      } catch (e) { $('create-err').textContent = e.message; $('btn-create').disabled = false; }
    };
  }

  // ================= RENDERER =================
  let app, world, top, ui, groundSprite, objSprite, propLayer, entLayer, fxLayer, lightRT, lightSprite, lightCont, ambientG, cloud, tex = {}, zoom = 3;
  const SHEETS = {};
  // every character, monster and prop comes from one hi-res vector atlas (world-art.js); a 16x16 tile box with room to overflow
  const T = (id) => {
    const A = SHEETS.art; const key = A.has(id) ? id : 'x'; const k = 'a' + key;
    if (tex[k]) return tex[k];
    const [cx, cy] = A.cells[key], C = A.CELL;
    return (tex[k] = new PIXI.Texture(SHEETS.atlas, new PIXI.Rectangle(cx * C, cy * C, C, C), new PIXI.Rectangle(0, 0, 16, 16), new PIXI.Rectangle(-A.OX, -A.OY, C, C)));
  };
  // vector icon (icons.js) as a texture for the world layer
  const iconTex = (key) => { const k = 'i' + key; if (tex[k]) return tex[k]; const cv = window.IsekaiIcons?.canvas(key, 96); return (tex[k] = cv ? new PIXI.Texture(new PIXI.BaseTexture(cv, { resolution: 4, scaleMode: PIXI.SCALE_MODES.LINEAR })) : PIXI.Texture.EMPTY); };
  const iconSprite = (key, size) => { const s = new PIXI.Sprite(iconTex(key)); s.anchor.set(0.5, 1); s.width = s.height = size; return s; };
  // world label: a leading emoji becomes a vector icon in front of the text
  function mkLabel(s, size, fill) {
    const c = new PIXI.Container(); const I = window.IsekaiIcons; const m = I && String(s).match(I.RE); I && (I.RE.lastIndex = 0);
    const t = mkText(I ? I.strip(s) : s, size, fill); c.addChild(t);
    if (m) { const ic = iconSprite(I.key(m[0]), size * 1.5); ic.x = -t.width / 2 - size * 0.55; ic.y = size * 0.08; c.addChild(ic); c.x = size * 0.4; }
    c.t = t; return c;
  }
  const clean = (s) => (window.IsekaiIcons ? window.IsekaiIcons.strip(s) : s);
  function canvasTex(size, draw) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size); return PIXI.Texture.from(c, { scaleMode: PIXI.SCALE_MODES.LINEAR }); }
  const radial = (stops) => (g, s) => { const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); stops.forEach(([o, c]) => gr.addColorStop(o, c)); g.fillStyle = gr; g.fillRect(0, 0, s, s); };
  async function initPixi() {
    PIXI.BaseTexture.defaultOptions.scaleMode = PIXI.SCALE_MODES.LINEAR;
    app = new PIXI.Application({ resizeTo: window, backgroundColor: 0x0a1020, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, powerPreference: 'high-performance' });
    $('stage').appendChild(app.view);
    const A = window.IsekaiArt.atlas(); SHEETS.art = A;
    SHEETS.atlas = new PIXI.BaseTexture(A.canvas, { resolution: A.R, scaleMode: PIXI.SCALE_MODES.LINEAR });
    tex.glow = canvasTex(128, radial([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]));
    tex.light = canvasTex(256, radial([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,.6)'], [1, 'rgba(255,255,255,0)']]));
    tex.shadow = canvasTex(64, radial([[0, 'rgba(0,0,0,.55)'], [0.6, 'rgba(0,0,0,.3)'], [1, 'rgba(0,0,0,0)']]));
    tex.dot = canvasTex(32, radial([[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,.8)'], [1, 'rgba(255,255,255,0)']]));
    tex.spark = canvasTex(64, (g, s) => { g.translate(s / 2, s / 2); g.fillStyle = '#fff'; for (let i = 0; i < 2; i++) { g.rotate(Math.PI / 2 * i); g.beginPath(); g.moveTo(0, -s / 2); g.quadraticCurveTo(3, -3, s / 2, 0); g.quadraticCurveTo(3, 3, 0, s / 2); g.quadraticCurveTo(-3, 3, -s / 2, 0); g.quadraticCurveTo(-3, -3, 0, -s / 2); g.fill(); } });
    tex.leaf = canvasTex(32, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.ellipse(16, 16, 12, 6, 0.6, 0, Math.PI * 2); g.fill(); });
    tex.cloud = canvasTex(512, (g, s) => { for (let i = 0; i < 9; i++) { const x = (i * 137) % s, y = (i * 263) % s, r = 60 + (i * 37) % 90; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(0,0,0,.9)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); } });
    world = new PIXI.Container(); top = new PIXI.Container(); ui = new PIXI.Container();
    entLayer = new PIXI.Container(); entLayer.sortableChildren = true; fxLayer = new PIXI.Container();
    groundSprite = new PIXI.Sprite(); objSprite = new PIXI.Sprite();
    cloud = new PIXI.TilingSprite(tex.cloud, 2048, 2048); cloud.alpha = 0.10; cloud.tileScale.set(1.6);
    propLayer = new PIXI.Container();
    world.addChild(groundSprite, objSprite, propLayer, cloud, entLayer, fxLayer);
    lightCont = new PIXI.Container(); ambientG = new PIXI.Graphics(); lightCont.addChild(ambientG);
    lightSprite = new PIXI.Sprite(); lightSprite.blendMode = PIXI.BLEND_MODES.MULTIPLY;
    app.stage.addChild(world, lightSprite, top, ui);
    resize(); window.addEventListener('resize', resize);
    app.ticker.add(frame);
  }
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    zoom = clamp(Math.round(Math.min(w, h) / 130 * 2) / 2, 2.5, 4.5);
    if (lightRT) lightRT.destroy(true);
    lightRT = PIXI.RenderTexture.create({ width: Math.ceil(w / 2), height: Math.ceil(h / 2), scaleMode: PIXI.SCALE_MODES.LINEAR });
    lightSprite.texture = lightRT; lightSprite.scale.set(2);
  }
  // Paint the whole zone once (ground, soft paths, plaza, houses, trees, props) at a resolution that stays crisp at the current zoom.
  let bakedLights = [];
  function bakeMap(map) {
    const W = map.w * 16, H = map.h * 16;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.max(1.5, Math.min(zoom * dpr * 0.75, 3, 2900 / Math.max(W, H), Math.sqrt(7e6 / (W * H))));
    const b = window.IsekaiArt.bake(map, scale, { sprites: true }); bakedLights = b.lights;
    // trees and cottages as crisp sprites over the painted ground (depth sorted)
    for (const ch of propLayer.removeChildren()) ch.destroy({ texture: !!ch.ownTex, baseTexture: !!ch.ownTex });
    const TA = window.IsekaiArt.treeAtlas();
    if (!SHEETS.trees) SHEETS.trees = new PIXI.BaseTexture(TA.canvas, { resolution: TA.R, scaleMode: PIXI.SCALE_MODES.LINEAR });
    for (const t of b.trees) {
      const k = 'tr' + t.kind + t.v; if (!tex[k]) { const [cx, cy] = TA.cells[t.kind + t.v]; tex[k] = new PIXI.Texture(SHEETS.trees, new PIXI.Rectangle(cx, cy, TA.W, TA.H)); }
      const sp = new PIXI.Sprite(tex[k]); sp.anchor.set(TA.AX / TA.W, TA.AY / TA.H); sp.position.set(t.x, t.y); sp.scale.set(t.s); sp.zIndex = t.y; sp.cullable = true; propLayer.addChild(sp);
    }
    for (const h of b.houses) {
      const hc = window.IsekaiArt.houseCanvas(h, dpr > 1 ? 5 : 4);
      const sp = new PIXI.Sprite(new PIXI.Texture(new PIXI.BaseTexture(hc.canvas, { resolution: hc.res, scaleMode: PIXI.SCALE_MODES.LINEAR }))); sp.ownTex = true;
      sp.position.set(hc.x0, hc.y0); sp.zIndex = h.z; sp.cullable = true; propLayer.addChild(sp);
    }
    propLayer.sortableChildren = true; propLayer.sortChildren(); propLayer.sortableChildren = false;
    const bt = new PIXI.BaseTexture(b.canvas, { resolution: b.canvas.width / W, scaleMode: PIXI.SCALE_MODES.LINEAR });
    if (groundSprite.texture && groundSprite.texture !== PIXI.Texture.EMPTY) groundSprite.texture.destroy(true);
    groundSprite.texture = new PIXI.Texture(bt); objSprite.texture = PIXI.Texture.EMPTY;
    cloud.width = W + 400; cloud.height = H + 400; cloud.position.set(-200, -200);
    drawMinimapBase(map);
  }
  const textStyle = (size, fill = '#ffffff', extra = {}) => new PIXI.TextStyle({ fontFamily: '"UIK Body", ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"', fontSize: size, fontWeight: '800', fill, stroke: '#0a0f1f', strokeThickness: Math.max(2, size / 5), lineJoin: 'round', ...extra });
  const mkText = (s, size, fill, extra) => { const t = new PIXI.Text(s, textStyle(size, fill, extra)); t.resolution = Math.min(window.devicePixelRatio || 1, 2); t.anchor.set(0.5, 1); return t; };

  // ================= WORLD STATE =================
  const ents = new Map(); // id -> entity
  let me = null, myId = null, zoneInfo = null, map = null, ws = null, plots = [], plotDefs = [], objs = new Map(), nodeCd = {}, eventInfo = null, personalInfo = null, festivalUntil = 0;
  // update 2: market stalls, land, raid structures, town damage, trade window, shop/bounty data
  let stalls = [], lands = [], structs = {}, townDamagedUntil = 0, shopsData = null, trade = null, tradeInvite = null, bountyData = null;
  const TITLE = Object.fromEntries(G.TITLES.map((t) => [t.id, t]));
  let pred = null, cam = { x: 0, y: 0 }, shake = 0, target = null, moveTo = null, interactTarget = null, dayT0 = 0, dayMs = 1, clockSkew = 0;
  const cooldowns = {};
  const particles = []; const tweens = [];
  function tween(dur, fn, done) { tweens.push({ t0: now(), dur, fn, done }); }
  function emit(x, y, n, o = {}) {
    for (let i = 0; i < n; i++) {
      const s = new PIXI.Sprite(o.tex || tex.dot); s.anchor.set(0.5); s.blendMode = o.blend ?? PIXI.BLEND_MODES.ADD; s.tint = Array.isArray(o.color) ? o.color[i % o.color.length] : (o.color ?? 0xffffff);
      const a = o.angle != null ? o.angle + (Math.random() - 0.5) * (o.spread ?? 6.3) : Math.random() * Math.PI * 2;
      const sp = (o.speed ?? 40) * (0.4 + Math.random() * 0.8);
      const sc = (o.size ?? 6) * (0.6 + Math.random() * 0.8) / 32;
      s.scale.set(sc); s.position.set(x * 16 + (Math.random() - 0.5) * (o.jitter ?? 4), y * 16 + (Math.random() - 0.5) * (o.jitter ?? 4));
      (o.layer || fxLayer).addChild(s);
      particles.push({ s, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + (o.vy ?? 0), g: o.gravity ?? 0, life: (o.life ?? 0.7) * (0.6 + Math.random() * 0.6), t: 0, sc, grow: o.grow ?? -0.6, drag: o.drag ?? 0.9, spin: o.spin ?? 0 });
    }
  }
  function tickParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]; p.t += dt;
      if (p.t >= p.life) { p.s.destroy(); particles.splice(i, 1); continue; }
      const k = p.t / p.life;
      p.vx *= Math.pow(p.drag, dt * 10); p.vy = p.vy * Math.pow(p.drag, dt * 10) + p.g * dt;
      p.s.x += p.vx * dt; p.s.y += p.vy * dt; p.s.alpha = 1 - k * k; p.s.scale.set(Math.max(0.01, p.sc * (1 + p.grow * k))); p.s.rotation += p.spin * dt;
    }
    for (let i = tweens.length - 1; i >= 0; i--) { const tw = tweens[i]; const k = clamp((now() - tw.t0) / tw.dur, 0, 1); tw.fn(k); if (k >= 1) { tweens.splice(i, 1); tw.done && tw.done(); } }
  }
  const tempLights = [];
  function flashLight(x, y, color = 0xffffff, radius = 4, ms = 400) { tempLights.push({ x, y, color, radius, t0: now(), ms }); }

  // ---------- entities ----------
  function makeEnt(e) {
    const c = new PIXI.Container();
    const shadow = new PIXI.Sprite(tex.shadow); shadow.anchor.set(0.5); shadow.width = 14 * (e.scale || 1); shadow.height = 5 * (e.scale || 1); shadow.alpha = 0.8;
    const aura = new PIXI.Sprite(tex.glow); aura.anchor.set(0.5); aura.blendMode = PIXI.BLEND_MODES.ADD; aura.alpha = 0; aura.y = -6;
    const body = new PIXI.Sprite(T(e.sprite)); body.anchor.set(0.5, 1); body.scale.set(e.scale || 1);
    const flash = new PIXI.Sprite(body.texture); flash.anchor.set(0.5, 1); flash.scale.set(e.scale || 1); flash.blendMode = PIXI.BLEND_MODES.ADD; flash.alpha = 0;
    const bike = new PIXI.Graphics(); bike.visible = false;
    bike.lineStyle(1.2, 0x2b2f3a, 1).drawCircle(-5, -1.5, 3).drawCircle(5, -1.5, 3).moveTo(-5, -1.5).lineTo(-1, -6).lineTo(5, -1.5).moveTo(-1, -6).lineTo(3, -6);
    c.addChild(shadow, aura, bike, body, flash);
    const label = mkText('', e.k === 'p' ? 12 : 11, e.k === 'p' ? '#ffffff' : e.boss ? '#ffb4b4' : '#ffd9a8');
    const hpbar = new PIXI.Graphics();
    const lab = new PIXI.Container(); lab.addChild(hpbar, label);
    entLayer.addChild(c); ui.addChild(lab);
    const sub = mkText('', 10, '#ffd36b'); sub.y = -15; lab.addChild(sub);
    if (e.guard) body.tint = 0xc9dcff; if (e.faction === 'bandits') body.tint = 0xffc4c4; if (e.elite) body.tint = 0xd7a8ff;
    const ent = { ...e, c, body, flash, shadow, aura, bike, label, hpbar, lab, sub, buf: [], rx: e.x, ry: e.y, walk: Math.random() * 6, born: now(), flashT: 0, squash: 0 };
    ent.buf.push({ t: now(), x: e.x, y: e.y });
    setLabel(ent);
    c.alpha = 0; tween(350, (k) => { c.alpha = k; });
    return ent;
  }
  function setLabel(e) {
    if (e.k === 'p') { e.label.text = `${e.name}  Lv${e.lvl}`; const rc = RANKC[e.rank] || 0x9aa4b8; e.aura.tint = rc; e.aura.alpha = e.rank === 'F' ? 0 : 0.35 + 0.1 * 'FEDC'.indexOf(e.rank); e.aura.width = e.aura.height = 26 + 6 * 'FEDC'.indexOf(e.rank); e.label.style.fill = e.id === myId ? '#9eeaff' : '#ffffff'; e.bike.visible = !!e.bike_; }
    else { e.label.text = e.name; e.label.style.fill = e.guard ? '#b9d4ff' : e.civ ? '#e8f0ff' : e.faction === 'bandits' ? '#ff9c9c' : e.elite ? '#e0b0ff' : e.boss ? '#ffb4b4' : '#ffd9a8'; }
    if (e.sub) {
      const t = e.k === 'p' && TITLE[e.title];
      const stars = e.wanted ? ' ' + '★'.repeat(e.wanted) : '';
      e.sub.text = e.k === 'p' ? ((e.jailed ? 'Jailed' : t && e.title !== 'wanderer' ? t.name : '') + stars).trim() : '';
      e.sub.style.fill = e.wanted ? '#ff4d6d' : t ? t.color : '#b9d4ff';
    }
  }
  function addEnt(e) {
    if (ents.has(e.id)) { const x = ents.get(e.id); Object.assign(x, { hp: e.hp, maxhp: e.maxhp }); return; }
    if (e.k === 'p') e.bike_ = e.bike;
    const ent = makeEnt(e); ents.set(e.id, ent);
    if (e.id === myId) { pred = { x: e.x, y: e.y }; }
    if (e.boss) { ent.aura.tint = 0xff3b3b; ent.aura.alpha = 0.5; ent.aura.width = ent.aura.height = 90; }
    if (e.k === 'p' && e.look) window.IsekaiGear?.decorate(ent); // equipped weapon, outfit tint, familiar
  }
  function delEnt(id, quiet) {
    const e = ents.get(id); if (!e) return;
    ents.delete(id);
    if (target === id) target = null;
    if (!quiet && e.k === 'm') {
      emit(e.rx, e.ry - 0.4, 18, { color: [0xffffff, 0xffd36b, 0xa0e8ff], speed: 70, size: 7, life: 0.6 });
      emit(e.rx, e.ry - 0.4, 6, { tex: tex.spark, color: 0xffe9a8, speed: 30, size: 10, life: 0.8, grow: 0.5 });
      tween(300, (k) => { e.c.alpha = 1 - k; e.c.scale.set(1 + k * 0.4, 1 - k * 0.7); e.lab.alpha = 1 - k; }, () => { e.c.destroy({ children: true }); e.lab.destroy({ children: true }); });
    } else { e.c.destroy({ children: true }); e.lab.destroy({ children: true }); }
  }
  // damage / heal / XP numbers: display font, gradient fill, dark stroke; crits are bigger, gold-to-orange with a glow and a CRITICAL tag
  const lighten = (hex) => { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.round(v + (255 - v) * 0.65); return '#' + ((f(n >> 16 & 255) << 16) | (f(n >> 8 & 255) << 8) | f(n & 255)).toString(16).padStart(6, '0'); };
  function dmgText(x, y, s, color, size = 16, crit = false) {
    const numeric = /^[-+✦]?\d/.test(s);
    const fill = crit ? ['#fffbe0', '#ffd36b', '#ff7a3d'] : /^#[0-9a-f]{6}$/i.test(color) ? [lighten(color), color] : color;
    const st = textStyle(crit ? size * 1.75 : numeric ? size * 1.2 : size, fill, { fontFamily: '"UIK Display", ui-sans-serif, system-ui, sans-serif', fontStyle: numeric ? 'italic' : 'normal', fontWeight: '900', fillGradientStops: crit ? [0.2, 0.55, 1] : [0.25, 1], stroke: crit ? '#3a0a00' : '#140a30', strokeThickness: crit ? 6 : 4.5, letterSpacing: 0.5,
      ...(crit ? { dropShadow: true, dropShadowColor: '#ff8a3d', dropShadowBlur: 10, dropShadowDistance: 0, dropShadowAlpha: 0.9 } : { dropShadow: true, dropShadowColor: '#000000', dropShadowBlur: 2, dropShadowDistance: 2, dropShadowAlpha: 0.6 }) });
    const t = new PIXI.Text(crit ? s.replace(/^✦/, '') : s, st); t.resolution = Math.min(window.devicePixelRatio || 1, 2); t.anchor.set(0.5, 1);
    if (crit) { const tag = mkText('CRITICAL', 11, '#ffe9a8', { fontFamily: '"UIK Display", sans-serif', fontStyle: 'italic', fontWeight: '900', letterSpacing: 2, stroke: '#3a0a00', strokeThickness: 4 }); t.addChild(tag); tag.y = -t.height * 0.78; }
    ui.addChild(t); const wx = x, wy = y; const dx = (Math.random() - 0.5) * (crit ? 0.4 : 0.9); const rot = crit ? (Math.random() - 0.5) * 0.12 : 0;
    const t0 = now(); const dur = crit ? 1150 : 900;
    tween(dur, (k) => {
      const arc = numeric ? Math.sin(Math.min(1, k * 1.6) * Math.PI / 2) : k;
      const sp = toScreen(wx + dx * arc, wy - 0.9 - arc * (crit ? 1.3 : 1.0)); t.position.set(sp.x, sp.y); t.rotation = rot;
      t.alpha = k < 0.72 ? 1 : 1 - (k - 0.72) / 0.28;
      const b = k < 0.12 ? 0.3 + k / 0.12 * (crit ? 1.25 : 1.0) : k < 0.24 ? (crit ? 1.55 : 1.3) - (k - 0.12) / 0.12 * 0.35 : (crit ? 1.2 : 0.95) - (k - 0.24) * 0.12; t.scale.set(b);
    }, () => t.destroy({ children: true }));
    return t0;
  }
  // loot pop: "+3 [icon]  +12 [coin]" with vector icons, rises and fades like damage numbers
  function lootText(x, y, parts) {
    const c = new PIXI.Container(); let cx = 0;
    for (const [n, emo] of parts) {
      const t = new PIXI.Text('+' + n, textStyle(14, ['#fffbe0', '#ffd36b'], { fontFamily: '"UIK Display", ui-sans-serif, system-ui, sans-serif', fontStyle: 'italic', fontWeight: '900', fillGradientStops: [0.25, 1], stroke: '#2a1400', strokeThickness: 4.5 }));
      t.resolution = Math.min(window.devicePixelRatio || 1, 2); t.anchor.set(0, 1); t.x = cx; c.addChild(t); cx += t.width + 1;
      const ic = iconSprite(window.IsekaiIcons?.key(emo) || 'star', 22); ic.anchor.set(0, 1); ic.x = cx; ic.y = 3; c.addChild(ic); cx += 28;
    }
    c.pivot.x = cx / 2; ui.addChild(c);
    tween(1100, (k) => { const s = toScreen(x, y - Math.sin(Math.min(1, k * 1.6) * Math.PI / 2) * 1.1); c.position.set(s.x, s.y); c.alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3; c.scale.set(k < 0.12 ? 0.4 + k / 0.12 * 0.75 : 1.15 - Math.min(0.15, (k - 0.12) * 0.6)); }, () => c.destroy({ children: true }));
  }
  function iconPop(x, y, key, size = 30, ms = 1300) {
    const ic = iconSprite(key, size); ui.addChild(ic);
    tween(ms, (k) => { const s = toScreen(x, y - k * 1.2); ic.position.set(s.x, s.y); ic.alpha = 1 - k * k; const sc = (0.6 + Math.min(1, k * 3) * 0.6) * size / 96 * 4; ic.scale.set(sc); }, () => ic.destroy());
  }
  function hitFlash(e, color = 0xffffff) { if (!e) return; e.flashT = 1; e.flash.tint = color; e.squash = 1; }
  function toScreen(x, y) { return { x: (x * 16 - cam.x) * zoom + app.screen.width / 2 + shakeX, y: (y * 16 - cam.y) * zoom + app.screen.height / 2 + shakeY }; }
  function toWorld(sx, sy) { return { x: ((sx - app.screen.width / 2) / zoom + cam.x) / 16, y: ((sy - app.screen.height / 2) / zoom + cam.y) / 16 }; }
  let shakeX = 0, shakeY = 0;
  const addShake = (n) => { shake = Math.min(14, shake + n * K.motion); }; // off when the player prefers reduced motion

  // ---------- static decorations per zone (NPC markers, nodes, portals, plot signs, objects) ----------
  let deco = [];
  function clearDeco() { for (const d of deco) { d.c?.destroy({ children: true }); d.lab?.destroy({ children: true }); } deco = []; }
  function buildDeco() {
    clearDeco();
    for (const n of map.npcs) {
      const sprite = n.sprite;
      const c = new PIXI.Container(); const sh = new PIXI.Sprite(tex.shadow); sh.anchor.set(0.5); sh.width = 14; sh.height = 5;
      const b = new PIXI.Sprite(T(sprite)); b.anchor.set(0.5, 1); c.addChild(sh, b); c.position.set((n.x + 0.5) * 16, (n.y + 0.9) * 16); c.zIndex = (n.y + 0.9) * 16; entLayer.addChild(c);
      const icon = { quests: 'scroll', shop: 'coin', craft: 'tools', property: 'home', market: 'clipboard', bounty: 'scales', bank: 'bank' }[n.role];
      const lab = new PIXI.Container(); const t = mkText(n.name.replace(/ \(.*\)/, ''), 11, '#ffe9a8'); const ic = iconSprite(icon, 24); ic.y = -18; const icg = new PIXI.Sprite(tex.glow); icg.anchor.set(0.5); icg.width = icg.height = 34; icg.tint = 0xffd36b; icg.alpha = 0.32; icg.blendMode = PIXI.BLEND_MODES.ADD; icg.y = -29; lab.addChild(t, icg, ic); ui.addChild(lab);
      deco.push({ kind: 'npc', n, c, lab, ic, icg, body: b, x: n.x + 0.5, y: n.y + 0.9 });
    }
    for (const n of map.nodes) {
      const tid = { tree: 1000 + 0, rock: 0, herb: 29, bush: 5, ore: 0 }[n.type];
      const c = new PIXI.Container(); c.position.set((n.x + 0.5) * 16, (n.y + 0.95) * 16); c.zIndex = c.y;
      const sh = new PIXI.Sprite(tex.shadow); sh.anchor.set(0.5); sh.width = 16; sh.height = 6; c.addChild(sh);
      if (n.type === 'rock' || n.type === 'ore') { const s = new PIXI.Sprite(T(n.type)); s.anchor.set(0.5, 1); s.scale.set(0.85); c.addChild(s); }
      else { const s = new PIXI.Sprite(T(n.type === 'tree' ? 28 : tid)); s.anchor.set(0.5, 1); if (n.type === 'tree') s.scale.set(1.6); c.addChild(s); }
      const glint = new PIXI.Sprite(tex.spark); glint.anchor.set(0.5); glint.scale.set(0.12); glint.blendMode = PIXI.BLEND_MODES.ADD; glint.y = -10; glint.tint = 0xfff2a8; c.addChild(glint);
      entLayer.addChild(c);
      deco.push({ kind: 'node', n, c, glint, x: n.x + 0.5, y: n.y + 0.5 });
    }
    for (const p of map.portals) {
      const c = new PIXI.Container(); c.position.set((p.x + 0.5) * 16, (p.y + 1) * 16);
      const g = new PIXI.Sprite(tex.glow); g.anchor.set(0.5); g.width = 40; g.height = 56; g.tint = 0x59d6ff; g.blendMode = PIXI.BLEND_MODES.ADD; c.addChild(g); fxLayer.addChild(c);
      const lab = new PIXI.Container(); lab.addChild(mkText(p.to === 'forest' ? 'Whispering Forest →' : '← Lumina Town', 11, '#9eeaff')); ui.addChild(lab);
      deco.push({ kind: 'portal', p, c, glow: g, lab, x: p.x + (p.x === 0 ? 1 : 0), y: p.y + 1 });
    }
    if (map.id === 'town') for (const pd of plotDefs) {
      const lab = new PIXI.Container(); const t = mkText('', 10, '#ffe9a8'); lab.addChild(t); ui.addChild(lab);
      deco.push({ kind: 'plot', pd, lab, t, x: pd.sign[0] + 0.5, y: pd.sign[1] + 0.2 });
    }
    // update 2 decorations
    if (map.stalls) for (const st of map.stalls) {
      const c = new PIXI.Container(); c.position.set((st.x + 0.5) * 16, (st.y + 0.2) * 16); c.zIndex = (st.y + 1) * 16;
      const aw = new PIXI.Graphics(); c.addChild(aw); entLayer.addChild(c);
      const lab = new PIXI.Container(); const t = mkText('', 10, '#ffe9a8'); lab.addChild(t); ui.addChild(lab);
      deco.push({ kind: 'stall', st, c, aw, lab, t, x: st.x + 0.5, y: st.y - 0.2 });
    }
    if (map.parcels) for (const pc of map.parcels) {
      const c = new PIXI.Container(); c.position.set(pc.x * 16, pc.y * 16); c.zIndex = (pc.y + pc.h - 1) * 16;
      const g = new PIXI.Graphics(); c.addChild(g); const b = new PIXI.Container(); c.addChild(b); entLayer.addChild(c);
      const lab = new PIXI.Container(); const t = mkText('', 10, '#ffe9a8'); lab.addChild(t); ui.addChild(lab);
      deco.push({ kind: 'parcel', pc, c, g, b, lab, t, x: pc.sign[0] + 0.5, y: pc.sign[1] + 0.1 });
    }
    if (map.jail) { const lab = new PIXI.Container(); lab.addChild(mkLabel('⛓ Jail', 11, '#ff9c9c')); ui.addChild(lab); deco.push({ kind: 'label', lab, x: (map.jail.x0 + map.jail.x1 + 1) / 2, y: map.jail.y0 - 0.1 }); }
    if (map.banditCamp) { const lab = new PIXI.Container(); lab.addChild(mkLabel('☠ Bandit Camp', 11, '#ff9c9c')); ui.addChild(lab); deco.push({ kind: 'label', lab, x: map.banditCamp.x, y: map.banditCamp.y - 4 }); }
    for (const z of G.PVP_ZONES) if (z.zone === map.id) {
      const g = new PIXI.Graphics(); g.lineStyle(1, 0xff4d6d, 0.55); for (let y = z.y0 + 2; y < z.y1 - 2; y += 1) { g.moveTo(z.x0 * 16, y * 16); g.lineTo(z.x0 * 16, y * 16 + 9); } fxLayer.addChild(g);
      const lab = new PIXI.Container(); lab.addChild(mkLabel('⚠ Lawless Wilds · PvP', 11, '#ff7a7a')); ui.addChild(lab); deco.push({ kind: 'label', c: g, lab, x: z.x0 + 1.5, y: 22.2 });
    }
    if (map.structures) for (const sd of map.structures) { const lab = new PIXI.Container(); const g = new PIXI.Graphics(); const t = mkText(sd.name, 10, '#ffd9a8'); t.y = -6; lab.addChild(g, t); ui.addChild(lab); deco.push({ kind: 'struct', sd, lab, g, t, x: sd.x + 0.5, y: sd.y - 0.2 }); }
    syncPlotLabels(); syncObjs(); syncStalls(); syncLand();
  }
  function syncStalls() {
    for (const d of deco) if (d.kind === 'stall') {
      const s = stalls.find((x) => x.id === d.st.id);
      const col = !s || !s.owned ? 0x9aa4b8 : s.open ? [0xff7ad9, 0x59d6ff, 0xffd36b, 0x6dffb0, 0xff7a2f, 0xb084ff][+d.st.id.slice(1) - 1] : 0x5a6070;
      d.aw.clear(); d.aw.beginFill(0x3b2a1a).drawRect(-9, -14, 2, 16).drawRect(7, -14, 2, 16).endFill();
      for (let i = 0; i < 6; i++) d.aw.beginFill(i % 2 ? 0xffffff : col).drawRect(-10 + i * 3.4, -18, 3.4, 6).endFill();
      d.aw.beginFill(col).drawPolygon([-10, -12, 10.4, -12, 8, -9, -8, -9]).endFill();
      d.t.text = !s ? '' : !s.owned ? `For sale · ${s.price}g` : `${s.title || 'Shop'}${s.open ? ` · ${s.n} items` : ` · ${s.why || 'Closed'}`}`;
      d.t.style.fill = !s || !s.owned ? '#ffd36b' : s.open ? '#9effc9' : '#ff9c9c';
    }
  }
  function syncLand() {
    for (const d of deco) if (d.kind === 'parcel') {
      const l = lands.find((x) => x.id === d.pc.id); const mine = l && l.mineFlag;
      const w = d.pc.w * 16, h = d.pc.h * 16; d.g.clear();
      d.g.lineStyle(1, mine ? 0x59d6ff : l?.ownerId ? 0xffb46b : 0xffe9a8, 0.7);
      for (let x = 0; x < w; x += 6) { d.g.moveTo(x, 0).lineTo(Math.min(w, x + 3), 0); d.g.moveTo(x, h).lineTo(Math.min(w, x + 3), h); }
      for (let y = 0; y < h; y += 6) { d.g.moveTo(0, y).lineTo(0, Math.min(h, y + 3)); d.g.moveTo(w, y).lineTo(w, Math.min(h, y + 3)); }
      d.b.removeChildren().forEach((x) => x.destroy());
      const bld = l && l.building;
      if (bld === 'cabin' || bld === 'workshop') {
        const k = 'b' + bld; if (!tex[k]) { const b = window.IsekaiArt.building(bld, 3); tex[k] = new PIXI.Texture(new PIXI.BaseTexture(b.canvas, { resolution: window.IsekaiArt.R, scaleMode: PIXI.SCALE_MODES.LINEAR })); tex[k].pad = b.pad; }
        const sp = new PIXI.Sprite(tex[k]); sp.position.set(16 - tex[k].pad, 2 - tex[k].pad); d.b.addChild(sp);
        if (bld === 'workshop') { const cart = new PIXI.Sprite(T(57)); cart.position.set(66, 14); d.b.addChild(cart); }
      } else if (bld === 'farm') {
        const g = new PIXI.Graphics(); g.beginFill(0x6b4a2a, 0.9).drawRoundedRect(6, 6, w - 12, h - 12, 4).endFill();
        for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) g.beginFill(r % 2 ? 0x9be36b : 0x6dbf4a).drawCircle(12 + i * 9, 13 + r * 12, 3.2).endFill();
        d.b.addChild(g); const hive = new PIXI.Sprite(T(94)); hive.position.set(w - 20, -4); d.b.addChild(hive);
      }
      d.t.text = !l ? '' : !l.ownerId ? `${d.pc.name} · ${l.price}g` : mine ? `Your land${bld ? ' · ' + bld : ''}${l.taxStatus && l.taxStatus !== 'ok' ? ' · TAX DUE' : ''}` : `${l.ownerName}'s land`;
      d.t.style.fill = !l || !l.ownerId ? '#ffd36b' : mine ? '#9eeaff' : '#ffb46b';
    }
  }
  function syncPlotLabels() {
    for (const d of deco) if (d.kind === 'plot') {
      const p = plots.find((x) => x.id === d.pd.id);
      d.t.text = !p ? '' : p.mine ? (p.rented ? `Yours · rented to ${p.renterName}` : 'Your home') : p.renting ? 'Your rented home' : !p.owned ? `For sale · ${p.price}g` : p.forRent ? `For rent · ${p.rentPrice}g/day` : `${p.ownerName}'s home`;
      d.t.style.fill = p && (p.mine || p.renting) ? '#9eeaff' : !p?.owned || p?.forRent ? '#ffd36b' : '#d0d8ee';
    }
  }
  let objViews = new Map();
  function syncObjs() {
    for (const [id, v] of objViews) if (!objs.has(id)) { v.c.destroy({ children: true }); v.lab?.destroy({ children: true }); objViews.delete(id); }
    for (const o of objs.values()) {
      if (objViews.has(o.id)) continue;
      const c = new PIXI.Container(); c.position.set(o.x * 16, (o.y + 0.4) * 16); c.zIndex = c.y;
      const sh = new PIXI.Sprite(tex.shadow); sh.anchor.set(0.5); sh.width = 16; sh.height = 6; c.addChild(sh);
      let label = '';
      if (o.type === 'caravan') { const s = new PIXI.Sprite(T(57)); s.anchor.set(0.5, 1); s.scale.set(1.8); c.addChild(s); const m2 = new PIXI.Sprite(T(1086)); m2.anchor.set(0.5, 1); m2.x = 18; c.addChild(m2); label = '🐫 Caravan'; }
      if (o.type === 'meteor') { const g = new PIXI.Sprite(tex.glow); g.anchor.set(0.5); g.width = g.height = 34; g.tint = 0x8f7bff; g.blendMode = PIXI.BLEND_MODES.ADD; const cr = new PIXI.Graphics(); cr.beginFill(0xbfe9ff).drawPolygon([0, -14, 5, -6, 3, 0, -3, 0, -5, -6]).endFill(); cr.beginFill(0x7f6bff, 0.8).drawPolygon([0, -14, 5, -6, 0, -4]).endFill(); c.addChild(g, cr); label = '💎 Meteor'; }
      if (o.type === 'lost') { const s = new PIXI.Sprite(T(1100)); s.anchor.set(0.5, 1); c.addChild(s); label = '❗ Lost traveler'; }
      if (o.type === 'chest') { const g = new PIXI.Sprite(tex.glow); g.anchor.set(0.5); g.width = g.height = 30; g.tint = 0xffd36b; g.blendMode = PIXI.BLEND_MODES.ADD; g.y = -6; const s = new PIXI.Sprite(T(1089)); s.anchor.set(0.5, 1); c.addChild(g, s); label = '🎁 Chest'; }
      entLayer.addChild(c);
      const lab = new PIXI.Container(); lab.addChild(mkLabel(label, 11, '#ffe9a8')); ui.addChild(lab);
      objViews.set(o.id, { o, c, lab });
      if (o.type === 'meteor') { emit(o.x, o.y - 6, 30, { color: [0xbfe9ff, 0x8f7bff], speed: 20, vy: 260, size: 8, life: 0.4 }); }
    }
  }

  // ---------- minimap ----------
  let mmBase = null;
  function drawMinimapBase(m) {
    const c = document.createElement('canvas'); c.width = m.w; c.height = m.h; const g = c.getContext('2d');
    for (let i = 0; i < m.w * m.h; i++) { const t = m.ground[i]; g.fillStyle = m.solid[i] ? (m.obj[i] >= 48 && m.obj[i] < 100 ? '#c45a4a' : '#2f6b3a') : (t === 43 ? '#9aa3a8' : [12, 13, 14, 24, 25, 26, 36, 37, 38].includes(t) ? '#d9a066' : '#5fae5a'); g.fillRect(i % m.w, Math.floor(i / m.w), 1, 1); }
    mmBase = c;
  }
  // round, player-centred minimap (north up): ~34 tiles across, glowing dots, quest/event diamonds, compass arrow
  function drawMinimap() {
    const cv = $('minimap'); if (!mmBase || !map || !pred) return; const g = cv.getContext('2d');
    const W = cv.width, c = W / 2, sc = W / 34; const X = (x) => c + (x - pred.x) * sc, Y = (y) => c + (y - pred.y) * sc;
    g.clearRect(0, 0, W, W); g.save(); g.beginPath(); g.arc(c, c, c, 0, 7); g.clip();
    g.fillStyle = '#0b0c22'; g.fillRect(0, 0, W, W); g.imageSmoothingEnabled = false; g.globalAlpha = 0.9; g.drawImage(mmBase, X(0), Y(0), map.w * sc, map.h * sc); g.globalAlpha = 1;
    const vg = g.createRadialGradient(c, c, W * 0.28, c, c, c); vg.addColorStop(0, 'rgba(12,8,36,0)'); vg.addColorStop(1, 'rgba(12,8,36,.8)'); g.fillStyle = vg; g.fillRect(0, 0, W, W);
    g.shadowBlur = 6;
    for (const e of ents.values()) { if (e.id === myId) continue; g.fillStyle = g.shadowColor = e.k === 'p' ? '#59d6ff' : e.boss ? '#ff3b3b' : e.owner ? '#ff7ad9' : e.civ || e.guard ? '#c8d4ff' : '#ffb15c'; g.beginPath(); g.arc(X(e.rx), Y(e.ry), e.boss ? 5 : e.k === 'p' ? 3.2 : 2.5, 0, 7); g.fill(); }
    for (const d of deco) if (d.kind === 'npc' || d.kind === 'portal') { g.fillStyle = g.shadowColor = d.kind === 'portal' ? '#9eeaff' : '#ffe9a8'; g.beginPath(); g.arc(X(d.x), Y(d.y), d.kind === 'portal' ? 4 : 2.6, 0, 7); g.fill(); }
    for (const o of objs.values()) { const x = X(o.x), y = Y(o.y); g.fillStyle = g.shadowColor = '#ffd36b'; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 4, y); g.lineTo(x, y + 5); g.lineTo(x - 4, y); g.fill(); }
    g.shadowColor = '#ffffff'; g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.arc(c, c, 11, 0, 7); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); const f = (myEnt()?.face || 1) > 0 ? 0 : Math.PI; g.save(); g.translate(c, c); g.rotate(f); g.moveTo(6, 0); g.lineTo(-4, -4.5); g.lineTo(-2, 0); g.lineTo(-4, 4.5); g.closePath(); g.fill(); g.restore();
    g.shadowBlur = 0;
    // compass: arrow from you toward the boss / event
    if (me?.bag?.compass) {
      const goal = [...objs.values()][0] || (map.bossSpot ? { x: map.bossSpot[0], y: map.bossSpot[1] } : null);
      if (goal) { const a = Math.atan2(goal.y - pred.y, goal.x - pred.x); g.save(); g.translate(c, c); g.rotate(a); g.fillStyle = '#ffd36b'; g.beginPath(); g.moveTo(c - 4, 0); g.lineTo(c - 14, -6); g.lineTo(c - 14, 6); g.fill(); g.restore(); }
    }
    g.restore();
  }

  // ---------- day / night ----------
  function daylight() {
    const ph = window.__isekai?.dayPhase ?? (((Date.now() + clockSkew - dayT0) % dayMs) + dayMs) % dayMs / dayMs; // 0..1 (tests may pin it)
    // 0-.45 day, .45-.55 dusk, .55-.9 night, .9-1 dawn
    const day = [1, 1, 1], dusk = [1, 0.72, 0.55], night = [0.32, 0.38, 0.62];
    let c;
    if (ph < 0.45) c = day; else if (ph < 0.5) c = mix(day, dusk, (ph - 0.45) / 0.05); else if (ph < 0.56) c = mix(dusk, night, (ph - 0.5) / 0.06); else if (ph < 0.9) c = night; else if (ph < 0.95) c = mix(night, dusk, (ph - 0.9) / 0.05); else c = mix(dusk, day, (ph - 0.95) / 0.05);
    const dark = map?.dark || 0;
    c = c.map((v) => v * (1 - dark * 0.55));
    return { color: c, night: c[0] < 0.6 };
  }
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgb = (c) => (Math.round(clamp(c[0], 0, 1) * 255) << 16) | (Math.round(clamp(c[1], 0, 1) * 255) << 8) | Math.round(clamp(c[2], 0, 1) * 255);
  const lightPool = [];
  function renderLights(dl) {
    const w = lightRT.width, h = lightRT.height;
    ambientG.clear().beginFill(rgb(dl.color)).drawRect(0, 0, w, h).endFill();
    let n = 0;
    const L = (x, y, r, color, a = 1) => {
      if (a < 0.02) return;
      let s = lightPool[n]; if (!s) { s = new PIXI.Sprite(tex.light); s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD; lightCont.addChild(s); lightPool.push(s); }
      const p = toScreen(x, y); s.visible = true; s.position.set(p.x / 2, p.y / 2); s.width = s.height = r * 16 * zoom / 2; s.tint = color; s.alpha = a; n++;
    };
    const night = 1 - dl.color[0];
    if (pred) L(pred.x, pred.y - 0.4, me?.bag?.lantern ? 9 : 5.5, me?.bag?.lantern ? 0xffd9a0 : 0xc8d8ff, 0.35 + night * 0.9);
    for (const e of ents.values()) if (e.k === 'p' && e.id !== myId) L(e.rx, e.ry - 0.4, 4, 0xc8d8ff, 0.2 + night * 0.6);
    for (const l of bakedLights) L(l.x, l.y, l.r, l.color, night * 0.95);
    for (const d of deco) { if (d.kind === 'portal') L(d.x, d.y, 6, 0x59d6ff, 0.6 + night * 0.4); if (d.kind === 'npc') L(d.x, d.y - 0.5, 4.5, 0xffc27a, 0.3 + night * 0.7); }
    for (const v of objViews.values()) L(v.o.x, v.o.y, v.o.type === 'meteor' ? 6 : 4, v.o.type === 'meteor' ? 0x9f8bff : 0xffd36b, 0.5 + night * 0.5);
    for (const f of fireflies) L(f.x, f.y, 1.6, 0xd8ff7a, f.a * night);
    const t = now();
    for (let i = tempLights.length - 1; i >= 0; i--) { const l = tempLights[i]; const k = (t - l.t0) / l.ms; if (k >= 1) { tempLights.splice(i, 1); continue; } L(l.x, l.y, l.radius * (1 + k * 0.3), l.color, 1 - k); }
    for (let i = n; i < lightPool.length; i++) lightPool[i].visible = false;
    app.renderer.render(lightCont, { renderTexture: lightRT, clear: true });
  }
  // ambient: fireflies (night), leaves / petals (day)
  const fireflies = []; let ambT = 0, moteT = 0;
  function ambient(dt, dl) {
    if (!pred || !map) return;
    while (fireflies.length < (map.id === 'forest' ? 14 : 6)) fireflies.push({ x: pred.x + (Math.random() - 0.5) * 18, y: pred.y + (Math.random() - 0.5) * 12, vx: 0, vy: 0, a: 0, ph: Math.random() * 6 });
    for (const f of fireflies) { f.ph += dt; f.vx += (Math.random() - 0.5) * dt * 2; f.vy += (Math.random() - 0.5) * dt * 2; f.vx *= 0.98; f.vy *= 0.98; f.x += f.vx * dt; f.y += f.vy * dt; f.a = 0.5 + 0.5 * Math.sin(f.ph * 3); if (Math.abs(f.x - pred.x) > 12 || Math.abs(f.y - pred.y) > 9) { f.x = pred.x + (Math.random() - 0.5) * 18; f.y = pred.y + (Math.random() - 0.5) * 12; } }
    moteT += dt;
    if (moteT > 0.5 && !K.reduce) { moteT = 0; emit(pred.x + (Math.random() - 0.5) * 14, pred.y + (Math.random() - 0.5) * 8, 1, { color: [0x9eeaff, 0xc9a8ff, 0xff9ae4][Math.floor(Math.random() * 3)], speed: 3, vy: -7, size: 5, life: 4.5, grow: -0.3, drag: 1 }); }
    ambT += dt;
    if (ambT > (festivalUntil > Date.now() ? 0.05 : 0.35)) {
      ambT = 0;
      const x = pred.x + (Math.random() - 0.5) * 16, y = pred.y - 6;
      if (festivalUntil > Date.now()) emit(x, y, 1, { blend: PIXI.BLEND_MODES.NORMAL, tex: tex.leaf, color: [0xff7ad9, 0x59d6ff, 0xffd36b, 0x6dffb0], speed: 10, vy: 40, size: 9, life: 4, grow: 0, drag: 1, spin: 4 });
      else if (!dl.night) emit(x, y, 1, { blend: PIXI.BLEND_MODES.NORMAL, tex: tex.leaf, color: map.id === 'forest' ? [0x8fcf5a, 0xd9a04a] : [0xffc0d8, 0xffffff], speed: 12, vy: 22, size: 8, life: 5, grow: 0, drag: 1, spin: 2 });
      else if (map.id === 'forest') emit(x, y + 6, 1, { color: 0xd8ff7a, speed: 6, size: 5, life: 3, grow: 0, drag: 1 });
    }
  }

  // ---------- frame ----------
  let lastFrame = now(), lastInputSent = 0, sentInput = { x: 0, y: 0 };
  let mmT = 0, joyOn = false; const joyEl = $('joy'); const look = { x: 0, y: 0 };
  function frame() {
    const t = now(); const dt = Math.min(0.05, (t - lastFrame) / 1000); lastFrame = t;
    if (!map) return;
    // input → predicted movement
    const inp = currentInput();
    if (pred && me && myEnt() && !(myEnt().dead)) {
      const sp = me.stats?.spd || 4.2;
      if (inp.x || inp.y) { const p = stepMove(pred, inp, sp, dt); pred.x = p.x; pred.y = p.y; }
      const srv = myEnt().buf[myEnt().buf.length - 1];
      if (srv) { const d = Math.hypot(srv.x - pred.x, srv.y - pred.y); if (d > 1.6) { pred.x = srv.x; pred.y = srv.y; } else if (!(inp.x || inp.y)) { pred.x = lerp(pred.x, srv.x, 0.12); pred.y = lerp(pred.y, srv.y, 0.12); } else { pred.x = lerp(pred.x, srv.x, 0.015); pred.y = lerp(pred.y, srv.y, 0.015); } }
    }
    sendInput(inp, t);
    // entities: interpolate ~110 ms in the past
    const rt = t - 110;
    for (const e of ents.values()) {
      let x, y;
      if (e.id === myId && pred) { x = pred.x; y = pred.y; }
      else {
        const b = e.buf; let i = b.length - 1; while (i > 0 && b[i - 1].t > rt) i--;
        const a = b[Math.max(0, i - 1)], c = b[i];
        if (!c) continue;
        if (a === c || c.t <= rt) { x = c.x; y = c.y; } else { const k = clamp((rt - a.t) / (c.t - a.t), 0, 1); x = lerp(a.x, c.x, k); y = lerp(a.y, c.y, k); }
      }
      const moving = Math.hypot(x - e.rx, y - e.ry) > 0.004;
      if (x < e.rx - 0.01) e.face = -1; else if (x > e.rx + 0.01) e.face = 1;
      e.rx = x; e.ry = y;
      e.walk += dt * (moving ? 14 : 2.2);
      const hop = moving ? Math.abs(Math.sin(e.walk)) * 1.6 : 0;
      const breathe = moving ? 0 : Math.sin(e.walk) * 0.03;
      e.squash = Math.max(0, e.squash - dt * 6);
      const sx = (e.face || 1) * (e.scale || 1) * (1 + e.squash * 0.25), sy = (e.scale || 1) * (1 + breathe - e.squash * 0.2);
      e.body.scale.set(sx, sy); e.flash.scale.set(sx, sy); e.body.y = e.flash.y = -hop + (e.bike_ ? -3 : 0);
      e.flashT = Math.max(0, e.flashT - dt * 5); e.flash.alpha = e.flashT * 0.9;
      let lx = 0, ly = 0; if (e.lungeT > 0) { e.lungeT = Math.max(0, e.lungeT - dt * 6); const kk = Math.sin((1 - e.lungeT) * Math.PI) * 3.2 * K.motion; lx = e.lungeX * kk; ly = e.lungeY * kk; }
      e.c.position.set(x * 16 + lx, y * 16 + ly); e.c.zIndex = y * 16;
      e.shadow.scale.x = (14 * (e.scale || 1) / 64) * (1 - hop * 0.08);
      e.bike.visible = !!e.bike_;
      if (e.aura.alpha > 0 && e.k === 'p') { e.aura.alpha = (0.32 + 0.1 * 'FEDC'.indexOf(e.rank)) * (0.8 + 0.2 * Math.sin(t / 300)); if (e.rank === 'C' && Math.random() < dt * 6) emit(x, y - 0.5, 1, { tex: tex.spark, color: 0xe0b0ff, speed: 8, vy: -20, size: 7, life: 0.9, grow: 0 }); }
      if (e.guard) { if (!e.guardG) { e.guardG = new PIXI.Sprite(tex.glow); e.guardG.anchor.set(0.5); e.guardG.tint = 0x7ec8ff; e.guardG.blendMode = PIXI.BLEND_MODES.ADD; e.guardG.y = -7; e.c.addChild(e.guardG); } e.guardG.visible = true; e.guardG.width = e.guardG.height = 30 + Math.sin(t / 120) * 2; e.guardG.alpha = 0.55; } else if (e.guardG) e.guardG.visible = false;
      if (e.gearC) window.IsekaiGear.tickEnt(e, t);
      if (e.petOn) { e.petA = (e.petA || 0) + dt * 3; if (Math.random() < dt * 30) emit(x + Math.cos(e.petA) * 0.9, y - 0.6 + Math.sin(e.petA) * 0.4, 1, { color: e.petColor || 0x5ce1ff, speed: 4, size: 8, life: 0.5 }); }
      // labels in screen space (crisp text)
      const s = toScreen(x, y - (e.scale || 1) - 0.15);
      e.lab.position.set(s.x, s.y); e.lab.visible = !e.dead;
      const showHp = e.k === 'm' ? e.hp < e.maxhp || target === e.id : e.hp < e.maxhp;
      e.hpbar.clear();
      if (showHp && e.maxhp) { const w = e.boss ? 110 : 36; e.hpbar.beginFill(0x000000, 0.55).drawRoundedRect(-w / 2 - 1, 1, w + 2, 6, 3).endFill(); e.hpbar.beginFill(e.k === 'p' ? 0x6dffb0 : e.boss ? 0xff3b3b : 0xff6b6b).drawRoundedRect(-w / 2, 2, w * clamp(e.hp / e.maxhp, 0, 1), 4, 2).endFill(); }
      if (target === e.id) { e.hpbar.lineStyle(2, 0xff5a7a, 0.9 + 0.1 * Math.sin(t / 100)).drawEllipse(0, s.y - toScreen(x, y).y > 0 ? 0 : (toScreen(x, y).y - s.y), 12 * zoom / 3 * (e.scale || 1), 5 * zoom / 3 * (e.scale || 1)); }
      if (e.bubble) { const k = (t - e.bubble.t0) / 4500; if (k >= 1) { e.bubble.c.destroy({ children: true }); e.bubble = null; } else { e.bubble.c.position.set(s.x, s.y - 18); e.bubble.c.alpha = k > 0.85 ? (1 - k) / 0.15 : 1; } }
    }
    // decorations
    for (const d of deco) {
      const s = toScreen(d.x, d.y - (d.kind === 'npc' ? 1.05 : d.kind === 'portal' ? 0.6 : 0));
      if (d.lab) d.lab.position.set(s.x, s.y);
      if (d.kind === 'npc') { d.ic.y = -18 + Math.sin(t / 300 + d.x) * 3; d.icg.y = d.ic.y - 11; d.icg.alpha = 0.26 + Math.sin(t / 420 + d.x) * 0.08; d.body.scale.y = 1 + Math.sin(t / 500 + d.x) * 0.03; }
      if (d.kind === 'struct') { const sv = structs[d.sd.id]; const dmg = sv && sv.hp < sv.maxhp; d.lab.visible = !!dmg; if (dmg) { d.g.clear(); d.g.beginFill(0x000000, 0.6).drawRoundedRect(-31, 0, 62, 7, 3).endFill(); d.g.beginFill(sv.hp > 0 ? 0xffb84d : 0x555555).drawRoundedRect(-30, 1, 60 * clamp(sv.hp / sv.maxhp, 0, 1), 5, 2).endFill(); if (sv.hp <= 0 && Math.random() < dt * 25) emit(d.sd.x + Math.random() * 2 - 0.5, d.sd.y + 1.5, 1, { color: [0xff7a2f, 0x555555, 0xffd36b], speed: 8, vy: -30, size: 9, life: 1.2 }); } }
      if (d.kind === 'portal') { d.glow.alpha = 0.6 + 0.3 * Math.sin(t / 250); if (Math.random() < dt * 20) emit(d.x + (Math.random() - 0.5) * 0.8, d.y + 0.4, 1, { color: [0x59d6ff, 0x8c7bff], speed: 4, vy: -26, size: 7, life: 1.2, grow: -0.4 }); }
      if (d.kind === 'node') { const cd = (nodeCd[d.n.id] || 0) > Date.now() + clockSkew; d.c.alpha = cd ? 0.35 : 1; d.glint.alpha = cd ? 0 : Math.max(0, Math.sin(t / 400 + d.x * 3)) * 0.9; d.glint.rotation = t / 600; }
    }
    for (const v of objViews.values()) { const s = toScreen(v.o.x, v.o.y - 1.2); v.lab.position.set(s.x, s.y + Math.sin(t / 250) * 2); if (v.o.type === 'meteor' && Math.random() < dt * 12) emit(v.o.x, v.o.y - 0.4, 1, { color: 0xbfe9ff, speed: 10, vy: -20, size: 6, life: 0.8 }); }
    // camera: smooth follow + clamp + shake
    if (pred) {
      const la = 1 - Math.pow(0.08, dt); look.x = lerp(look.x, inp.x * 18 * K.motion, la); look.y = lerp(look.y, inp.y * 12 * K.motion, la);
      const tx = pred.x * 16 + look.x, ty = (pred.y - 0.3) * 16 + look.y;
      cam.x = lerp(cam.x, tx, 1 - Math.pow(0.002, dt)); cam.y = lerp(cam.y, ty, 1 - Math.pow(0.002, dt));
      const hw = app.screen.width / 2 / zoom, hh = app.screen.height / 2 / zoom;
      cam.x = map.w * 16 > hw * 2 ? clamp(cam.x, hw, map.w * 16 - hw) : map.w * 8; cam.y = map.h * 16 > hh * 2 ? clamp(cam.y, hh, map.h * 16 - hh) : map.h * 8;
    }
    shake = Math.max(0, shake - dt * 30); shakeX = (Math.random() - 0.5) * shake; shakeY = (Math.random() - 0.5) * shake;
    world.scale.set(zoom); world.position.set(Math.round(app.screen.width / 2 - cam.x * zoom + shakeX), Math.round(app.screen.height / 2 - cam.y * zoom + shakeY));
    cloud.tilePosition.set(t / 90 - cam.x * 0.15, t / 160 - cam.y * 0.15);
    const dl = daylight();
    ambient(dt, dl);
    tickParticles(dt);
    renderLights(dl);
    // HUD bits
    updateCooldowns();
    if (t - mmT > 110) { mmT = t; drawMinimap(); }
    const jon = !!(inp.x || inp.y) && !!(joy.x || joy.y); if (jon !== joyOn) { joyOn = jon; joyEl.classList.toggle('on', jon); } if (jon) joyEl.style.setProperty('--ja', (Math.atan2(joy.x, -joy.y) * 180 / Math.PI - 30).toFixed(0) + 'deg');
    updateInteract();
    autoActions(t);
  }
  const myEnt = () => ents.get(myId);

  // client copy of the server's movement rules (prediction only)
  const R = 0.3;
  function solidAt(x, y) { const tx = Math.floor(x), ty = Math.floor(y); if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return true; return !!map.solid[ty * map.w + tx]; }
  const blocked = (x, y) => solidAt(x - R, y - R) || solidAt(x + R, y - R) || solidAt(x - R, y + R) || solidAt(x + R, y + R);
  function stepMove(pos, inp, speed, dt) { let { x, y } = pos; let dx = inp.x, dy = inp.y; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } const nx = x + dx * speed * dt; if (!blocked(nx, y)) x = nx; const ny = y + dy * speed * dt; if (!blocked(x, ny)) y = ny; return { x, y }; }

  // ================= INPUT =================
  const keys = new Set(); let joy = { x: 0, y: 0 };
  function currentInput() {
    if (chatOpen || sheetOpen) return { x: 0, y: 0 };
    let x = 0, y = 0;
    if (keys.has('a') || keys.has('arrowleft')) x -= 1; if (keys.has('d') || keys.has('arrowright')) x += 1;
    if (keys.has('w') || keys.has('arrowup')) y -= 1; if (keys.has('s') || keys.has('arrowdown')) y += 1;
    if (joy.x || joy.y) { x = joy.x; y = joy.y; }
    if (x || y) { moveTo = null; return { x, y }; }
    if (moveTo && pred) {
      const dx = moveTo.x - pred.x, dy = moveTo.y - pred.y, d = Math.hypot(dx, dy);
      if (d < (moveTo.stop || 0.15)) { const cb = moveTo.then; moveTo = null; cb && cb(); return { x: 0, y: 0 }; }
      if (moveTo.t0 && now() - moveTo.t0 > 8000) { moveTo = null; return { x: 0, y: 0 }; }
      return { x: dx / d, y: dy / d };
    }
    return { x: 0, y: 0 };
  }
  function sendInput(inp, t) {
    const changed = Math.abs(inp.x - sentInput.x) > 0.05 || Math.abs(inp.y - sentInput.y) > 0.05;
    const moving = inp.x || inp.y;
    if (changed || (moving && t - lastInputSent > 120)) { net({ t: 'in', x: +inp.x.toFixed(3), y: +inp.y.toFixed(3) }); sentInput = { ...inp }; lastInputSent = t; }
  }
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') { if (e.key === 'Escape') closeChat(); return; }
    const k = e.key.toLowerCase(); keys.add(k);
    if (k === 'enter') { e.preventDefault(); openChat(); }
    if (k === '1' || k === '2' || k === '3') cast(+k); if (k === ' ' || k === 'f' || k === 'q') { e.preventDefault(); cast(0); } if (k === 'r') cast(4); if (k === 'e') doInteract();
    if (k === 'escape') closeSheet();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());
  // joystick
  (function joystick() {
    const el = $('joy'), knob = el.querySelector('.joy-knob'); let id = null, cx = 0, cy = 0;
    const R2 = 50;
    // one finger owns the stick (by pointerId): a second finger landing on it, or on any button, never steals or cancels it
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); if (id !== null) return; id = e.pointerId; try { el.setPointerCapture(id); } catch {} const r = el.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; mv(e); });
    const mv = (e) => { if (e.pointerId !== id) return; let dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy); if (d > R2) { dx *= R2 / d; dy *= R2 / d; } knob.style.transform = `translate(${dx}px, ${dy}px)`; const m = Math.hypot(dx, dy) / R2; joy = m < 0.18 ? { x: 0, y: 0 } : { x: dx / R2, y: dy / R2 }; };
    el.addEventListener('pointermove', mv);
    const up = (e) => { if (e.pointerId !== id) return; id = null; joy = { x: 0, y: 0 }; knob.style.transform = ''; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    window.addEventListener('blur', () => { id = null; joy = { x: 0, y: 0 }; knob.style.transform = ''; });
  })();
  // skills buttons
  document.querySelectorAll('.sk[data-slot]').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.classList.add('press'); setTimeout(() => b.classList.remove('press'), 120); cast(+b.dataset.slot); }));
  $('sk-act').addEventListener('pointerdown', (e) => { e.preventDefault(); doInteract(); });
  function cast(slot) {
    if (!me || myEnt()?.dead) return;
    if (slot === 4 && me.unique?.hidden) { toast(me.unique.exists ? 'A hidden condition has not been met yet… (evolve all 3 skills to tier 2)' : 'No Unique Skill resonates with your three skills.'); return; }
    net({ t: 'skill', s: slot, target: target || undefined });
  }
  // tap / click on the world
  let downAt = null;
  function onStageDown(e) { downAt = { x: e.clientX, y: e.clientY, t: now() }; }
  function onStageUp(e) {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 12) { downAt = null; return; }
    downAt = null;
    const w = toWorld(e.clientX, e.clientY);
    // entities first
    let best = null, bd = 0.9;
    for (const en of ents.values()) { if (en.id === myId) continue; const d = Math.hypot(en.rx - w.x, en.ry - 0.5 * (en.scale || 1) - w.y); const r = 0.9 * (en.scale || 1); if (d < r && d < bd + (en.scale || 1)) { bd = d; best = en; } }
    if (best && best.k === 'm' && (best.civ || best.guard)) { npcMenu(best); return; }
    if (best && best.k === 'm') { target = best.id; cast(0); return; }
    if (best && best.k === 'p') { playerMenu(best); return; }
    const it = interactables().find((x) => Math.hypot(x.x - w.x, x.y - w.y) < 1.1);
    if (it) { walkThen(it.x, it.y, 1.2, () => interact(it)); return; }
    if (!isTouch) { moveTo = { x: w.x, y: w.y, t0: now() }; emit(w.x, w.y, 6, { color: 0x9eeaff, speed: 30, size: 6, life: 0.4 }); }
  }
  function walkThen(x, y, stop, cb) { if (!pred) return; if (Math.hypot(x - pred.x, y - pred.y) <= stop + 0.1) return cb(); moveTo = { x, y, stop, then: cb, t0: now() }; }
  // interactables near you
  function interactables() {
    const out = [];
    if (!map) return out;
    for (const n of map.npcs) out.push({ kind: 'npc', id: n.id, x: n.x + 0.5, y: n.y + 0.5, label: { quests: 'Quests', shop: 'Shop', craft: 'Craft', property: 'Property', market: 'Market', bounty: 'Bounties', bank: 'Bank' }[n.role] || 'Talk', r: 2.4 });
    if (map.stalls) for (const st of map.stalls) out.push({ kind: 'stall', id: st.id, x: st.front[0] + 0.5, y: st.front[1] + 0.5, label: 'Stall', r: 1.6 });
    if (map.stashes) for (const st of map.stashes) out.push({ kind: 'stash', id: 'stash:' + st.id, x: st.x + 0.5, y: st.y + 0.5, label: st.bandit ? 'Loot' : 'Steal', r: 1.5 });
    if (map.parcels) for (const pc of map.parcels) { out.push({ kind: 'parcel', id: pc.id, x: pc.sign[0] + 0.5, y: pc.sign[1] + 0.5, label: 'Land', r: 1.8 }); const l = lands.find((x) => x.id === pc.id); if (l && l.ownerId && me && l.mineFlag && l.building) out.push({ kind: l.building === 'cabin' ? 'home' : 'parcel', id: pc.id, x: pc.door[0] + 0.5, y: pc.door[1] + 0.5, label: l.building === 'farm' ? 'Farm' : l.building === 'cabin' ? 'Cabin' : 'Workshop', r: 2 }); }
    for (const e of ents.values()) { if (e.k !== 'm' || e.dead) continue; if (e.civ) out.push({ kind: 'civ', id: e.id, x: e.rx, y: e.ry, label: 'Talk', r: 1.5 }); else if (e.faction === 'bandits' && !e.aggro) out.push({ kind: 'rob', id: e.id, x: e.rx, y: e.ry, label: 'Rob', r: 1.4 }); }
    for (const n of map.nodes) if (!((nodeCd[n.id] || 0) > Date.now() + clockSkew)) out.push({ kind: 'node', id: n.id, x: n.x + 0.5, y: n.y + 0.5, label: 'Gather', r: 1.7 });
    for (const o of objs.values()) out.push({ kind: 'obj', id: o.id, x: o.x, y: o.y, label: o.type === 'caravan' ? 'Trade' : o.type === 'meteor' ? 'Mine' : o.type === 'lost' ? 'Help' : 'Open', r: 1.6 });
    if (map.id === 'town') for (const p of plotDefs) out.push({ kind: 'plot', id: p.id, x: p.sign[0] + 0.5, y: p.sign[1] + 0.5, label: 'Property', r: 2 }), out.push({ kind: 'home', id: p.id, x: p.door[0] + 0.5, y: p.door[1] + 0.5, label: 'Home', r: 2 });
    return out;
  }
  let nearIt = null;
  function updateInteract() {
    if (!pred) return;
    let best = null, bd = 9;
    for (const it of interactables()) { if (it.kind === 'home' && me?.homePlot !== it.id && !(me?.land && me.land.id === it.id)) continue; const d = Math.hypot(it.x - pred.x, it.y - pred.y); if (d < it.r && d < bd) { bd = d; best = it; } }
    if ((best && best.id) !== (nearIt && nearIt.id) || (best && nearIt && best.kind !== nearIt.kind)) { nearIt = best; show('sk-act', !!best); if (best) $('sk-act').querySelector('em').textContent = best.label; }
  }
  function doInteract() { if (nearIt) interact(nearIt); }
  function interact(it) {
    if (it.kind === 'npc') net({ t: 'talk', npc: it.id });
    else if (it.kind === 'node') { net({ t: 'gather', id: it.id }); const e = myEnt(); if (e) e.squash = 1; emit(it.x, it.y - 0.3, 8, { color: 0xfff2a8, speed: 40, size: 6, life: 0.5 }); }
    else if (it.kind === 'obj') net({ t: 'touch', id: it.id });
    else if (it.kind === 'plot') openSheet('property', it.id);
    else if (it.kind === 'home') openSheet('bag', 'home');
    else if (it.kind === 'stall') { net({ t: 'shop', op: 'list' }); openSheet('stall', it.id); }
    else if (it.kind === 'stash') net({ t: 'steal', id: it.id });
    else if (it.kind === 'parcel') { net({ t: 'land', op: 'list' }); openSheet('land', it.id); }
    else if (it.kind === 'civ') { const e = ents.get(it.id); if (e) npcMenu(e); }
    else if (it.kind === 'rob') net({ t: 'steal', id: it.id });
  }
  // auto attack when you're touching your target (keeps combat flowing on phones)
  let autoT = 0;
  function autoActions(t) { if (!target || !ents.has(target) || t - autoT < 700) return; const e = ents.get(target); if (pred && Math.hypot(e.rx - pred.x, e.ry - pred.y) < 1.4) { autoT = t; cast(0); } }

  // ================= NETWORK =================
  let queue = [];
  function net(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); else queue.push(m); }
  async function startGame() {
    splash.show('Entering the world', { lite: true }); splash.progress(0.1);
    K.music(true);
    if (!app) {
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); // let the tap land and the loading screen paint before the heavy WebGL start-up
      try { await loadPixi(); } catch (e) { splash.hide(); show('scr-title'); toast(e.message); return; }
      splash.progress(0.35, 'Building the world');
      await initPixi();
    }
    splash.progress(0.7, 'Connecting to the other world');
    const stageEl = app.view; stageEl.addEventListener('pointerdown', onStageDown); stageEl.addEventListener('pointerup', onStageUp);
    connect();
  }
  let retry = 0;
  function connect() {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/game-ws');
    ws.onopen = () => { retry = 0; queue.splice(0).forEach(net); };
    ws.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; } handle(m); };
    ws.onclose = () => { if (kicked) return; setTimeout(connect, Math.min(8000, 800 * 2 ** retry++)); toast('Reconnecting…'); };
  }
  let kicked = false;
  function handle(m) {
    switch (m.t) {
      case 'login-required': kicked = true; location.href = '/?auth=login&next=/game'; break;
      case 'need-character': kicked = true; location.reload(); break;
      case 'kicked': kicked = true; sysPop('Session', m.text, '', 'OK', 0); break;
      case 'me': me = m; myId = m.id; townDamagedUntil = m.townDamagedUntil || 0; if (m.standing) { const e = myEnt(); if (e && (e.title !== m.standing.title || e.wanted !== m.standing.wanted)) { e.title = m.standing.title; e.wanted = m.standing.wanted; setLabel(e); } } lands = lands.map((l) => ({ ...l, mineFlag: l.ownerName === m.name })); renderHud(); if (sheetOpen && !['trade', 'trade-invite'].includes(sheetOpen)) refreshSheet(); window.IsekaiGear?.onMe(m); break;
      case 'zone': enterZone(m); break;
      case 'plots': plots = m.plots; plotDefs = m.plotDefs || plotDefs; syncPlotLabels(); if (sheetOpen === 'property') refreshSheet(); break;
      case 'add': for (const e of m.ents) addEnt(e); break;
      case 'del': for (const id of m.ids) delEnt(id, true); break;
      case 'die': delEnt(m.id, m.quiet); break;
      case 's': snapshot(m); break;
      case 'upd': { const e = ents.get(m.id); if (!e) break; if (m.title !== undefined) e.title = m.title; if (m.wanted !== undefined) e.wanted = m.wanted; if (m.jailed !== undefined) e.jailed = m.jailed; if (m.lvl) e.lvl = m.lvl; if (m.rank) e.rank = m.rank; if (m.maxhp) e.maxhp = m.maxhp; if (m.bike !== undefined) e.bike_ = m.bike; if (m.look !== undefined) { e.look = m.look; window.IsekaiGear?.decorate(e); } setLabel(e); break; }
      case 'hit': { const e = ents.get(m.id); if (e) { e.hp = m.hp; hitFlash(e, m.crit ? 0xffe27a : 0xffffff); dmgText(e.rx, e.ry - (e.scale || 1) * 0.4, (m.crit ? '✦' : '') + m.dmg, m.crit ? '#ffd36b' : '#ffffff', 15, m.crit); emit(e.rx, e.ry - 0.4, m.crit ? 10 : 5, { color: m.crit ? 0xffd36b : 0xffffff, speed: 50, size: 5, life: 0.35 }); if (!K.reduce) { emit(e.rx, e.ry - 0.45, m.crit ? 6 : 3, { tex: tex.spark, color: m.crit ? [0xffd36b, 0xff9a3d] : [0xfff2c0, 0xbfe9ff], speed: m.crit ? 70 : 45, size: m.crit ? 11 : 8, life: 0.32, grow: 0.5 }); flashLight(e.rx, e.ry - 0.4, m.crit ? 0xffc46b : 0xdfe8ff, m.crit ? 3 : 1.8, 220); } if (m.by === myId) { addShake(m.crit ? 4 : 1.2); K.sfx(m.crit ? 'crit' : 'hit'); if (m.crit) K.haptic('crit'); } if (m.crit && !K.reduce) ring(e.rx, e.ry - 0.2, 1.1, 0xffd36b, 300, 3); } break; }
      case 'hurt': { const e = ents.get(m.id); if (e) { e.hp = m.hp; hitFlash(e, 0xff4a4a); dmgText(e.rx, e.ry - 0.6, '-' + m.dmg, '#ff6b81', 14); if (!K.reduce) emit(e.rx, e.ry - 0.45, 4, { color: [0xff5a7a, 0xffb0c0], speed: 40, size: 5, life: 0.3 }); } if (m.id === myId) { me.hp = m.hp; renderHud(); addShake(3); redFlash(); K.sfx('hurt'); K.haptic('hurt'); } break; }
      case 'heal': { const e = ents.get(m.id); if (e) { e.hp = m.hp; if (m.n) dmgText(e.rx, e.ry - 0.6, '+' + m.n, '#6dffb0', 14); emit(e.rx, e.ry - 0.3, 12, { color: [0x6dffb0, 0xffffff], speed: 16, vy: -30, size: 7, life: 0.9 }); } if (m.id === myId) { me.hp = m.hp; renderHud(); if (m.n) K.sfx('heal'); } break; }
      case 'fx': fx(m); break;
      case 'xp': if (m.n) { const e = myEnt(); if (e) dmgText(e.rx, e.ry - 1.1, `+${m.n} XP`, '#9eeaff', 12); } break;
      case 'loot': loot(m); break;
      case 'cd': cooldowns[m.slot] = { until: performance.now() + (m.until - Date.now() - clockSkew) + 0, ms: m.ms || cooldowns[m.slot]?.ms || 1000 }; break;
      case 'toast': toast(m.text); break;
      case 'sys': sysPop(m.title, m.text, m.kind === 'evolve' ? 'evolve' : m.kind === 'unique' ? 'unique' : ''); break;
      case 'chat': chat(m); break;
      case 'node': nodeCd[m.id] = m.until; break;
      case 'objs': objs = new Map(m.objs.map((o) => [o.id, o])); syncObjs(); break;
      case 'event': eventMsg(m); break;
      case 'event-end': if (m.personal) { personalInfo = null; if (m.text) toast(m.text); } else eventInfo = null; renderBanner(); break;
      case 'panel': panel(m); break;
      case 'invite': inviteFrom = { id: m.from, name: m.name }; sysPop('Party Invite', `${m.name} invites you to a party.`, '', 'Open party', 8000).then(() => {}); K.banner(`${m.name} invited you to a party. Open Party to accept.`, { icon: '👥', kind: 'good' }); K.sfx('confirm'); K.haptic('tap'); break;
      case 'dead': myEnt() && (myEnt().dead = true); show('dead'); deadCountdown(m); break;
      case 'intro': sysPop('Awakening', `You awaken in ${zoneInfo?.name || 'this world'}.\n\nMove: ${isTouch ? 'joystick' : 'WASD / click'}  ·  Attack: ${isTouch ? '👊' : 'Space'}  ·  Skills: ${isTouch ? 'the round buttons' : '1 2 3, R for Unique'}\nTalk to Guild Receptionist Mira in Lumina Town for daily quests. Craft things you remember from your old world.`, '', 'Got it', 0).then(() => net({ t: 'intro-done' })); break;
      case 'pong': break;
      case 'rep': repToast(m); break;
      case 'crime': if (m.seen) { redFlash(); addShake(4); } toast((m.seen ? '🚨 ' : '🤫 ') + m.text); break;
      case 'shops': shopsData = m; townDamagedUntil = m.townDamagedUntil || 0; if (['market', 'stall'].includes(sheetOpen)) refreshSheet(); break;
      case 'stalls': stalls = m.stalls; syncStalls(); break;
      case 'land': lands = m.land.map((l) => ({ ...l, mineFlag: !!me && l.ownerName === me.name })); syncLand(); if (sheetOpen === 'land') refreshSheet(); break;
      case 'structs': for (const x of m.structs) structs[x.id] = x; if (m.hitBy) { const sd = (map?.structures || []).find((x) => x.id === m.structs[0].id); if (sd) { emit(sd.x + 0.5, sd.y + 1, 6, { color: [0xff7a2f, 0xffd36b], speed: 50, size: 6, life: 0.5 }); flashLight(sd.x + 0.5, sd.y + 1, 0xff7a2f, 3, 300); } } break;
      case 'town': townDamagedUntil = m.damagedUntil; K.banner('Lumina Town was damaged: player shops closed, prices up.', { icon: '🔥', kind: 'bad' }); K.sfx('error'); break;
      case 'trade': trade = m.trade; if (trade) { tradeInvite = null; if (sheetOpen !== 'trade') openSheet('trade'); else refreshSheet(); } else { if (sheetOpen === 'trade') closeSheet(); if (m.text) toast((m.done ? '🤝 ' : '') + m.text); } break;
      case 'trade-invite': tradeInvite = { from: m.from, name: m.name }; openSheet('trade-invite'); break;
      case 'gear-fx': window.IsekaiGear?.fx(m); break;
      case 'gear-welcome': window.IsekaiGear?.welcome(m); break;
    }
  }
  function enterZone(m) {
    clockSkew = m.now - Date.now(); dayT0 = m.dayT0; dayMs = m.dayMs;
    const changing = !map || map.id !== m.zone;
    for (const id of [...ents.keys()]) delEnt(id, true);
    map = MAPS[m.zone]; zoneInfo = m; myId = m.you; target = null; moveTo = null;
    nodeCd = m.nodes || {}; objs = new Map((m.objs || []).map((o) => [o.id, o])); festivalUntil = m.festivalUntil || 0;
    for (const v of objViews.values()) { v.c.destroy({ children: true }); v.lab.destroy({ children: true }); } objViews = new Map();
    if (changing) bakeMap(map);
    pred = { x: m.x, y: m.y }; cam.x = m.x * 16; cam.y = m.y * 16;
    for (const e of m.ents) addEnt(e);
    buildDeco();
    eventInfo = m.event ? { ...m.event } : null; renderBanner();
    structs = Object.fromEntries((m.structs || []).map((x) => [x.id, x])); townDamagedUntil = m.townDamagedUntil || 0; stalls = m.stalls || stalls; lands = (m.land || lands).map((l) => ({ ...l, mineFlag: !!me && l.ownerName === me.name })); syncStalls(); syncLand();
    $('hud-zone').textContent = `${m.zone === 'town' ? '🏘️' : '🌲'} ${m.name} · ${m.inst.split('#')[1] ? 'Ch.' + m.inst.split('#')[1] : ''}`;
    show('hud'); splash.hide(); show('dead', false);
    // zone title card
    const card = mkText(m.name, 34, '#ffffff', { dropShadow: true, dropShadowColor: '#59d6ff', dropShadowBlur: 12, dropShadowDistance: 0 }); card.anchor.set(0.5); ui.addChild(card);
    tween(2600, (k) => { card.position.set(app.screen.width / 2, app.screen.height * 0.32 - k * 10); card.alpha = k < 0.2 ? k / 0.2 : k > 0.75 ? (1 - k) / 0.25 : 1; card.scale.set(0.9 + k * 0.1); }, () => card.destroy());
    if (myEnt()) emit(m.x, m.y - 0.4, 24, { color: [0x59d6ff, 0x8c7bff, 0xffffff], speed: 50, size: 8, life: 0.8 });
  }
  function snapshot(m) {
    const t = now();
    for (const [id, x, y, hp, dir, fl] of m.p) {
      const e = ents.get(id); if (!e) continue;
      e.buf.push({ t, x, y }); if (e.buf.length > 12) e.buf.shift();
      e.hp = hp; e.guard = !!(fl & 1); e.petOn = !!(fl & 2); const jl = !!(fl & 8); if (jl !== !!e.jailed) { e.jailed = jl; setLabel(e); }
      const dead = !!(fl & 4); if (e.dead && !dead && id === myId) { show('dead', false); }
      e.dead = dead; e.c.alpha = dead ? 0.35 : e.c.alpha < 1 && !e.born ? 1 : e.c.alpha;
      if (id === myId && me) { if (me.hp !== hp) { me.hp = hp; renderHudBars(); } }
    }
    for (const [id, x, y, hp, ag] of m.m) { const e = ents.get(id); if (!e) continue; e.buf.push({ t, x, y }); if (e.buf.length > 12) e.buf.shift(); e.hp = hp; e.aggro = !!ag; }
  }
  // ---------- FX ----------
  const SKC = (k) => (G.SKILLS[k]?.color ?? 0xffffff);
  function projectile(fx0, fy0, tx, ty, color, ms, size = 12, then) {
    const s = new PIXI.Sprite(tex.glow); s.anchor.set(0.5); s.tint = color; s.blendMode = PIXI.BLEND_MODES.ADD; s.width = s.height = size; fxLayer.addChild(s);
    tween(ms, (k) => { const x = lerp(fx0, tx, k), y = lerp(fy0, ty, k) - Math.sin(k * Math.PI) * 0.6; s.position.set(x * 16, y * 16); emit(x, y, 1, { color, speed: 6, size: size * 0.5, life: 0.3 }); }, () => { s.destroy(); then && then(); });
  }
  function ring(x, y, r, color, ms = 450, width = 3) {
    const g = new PIXI.Graphics(); g.blendMode = PIXI.BLEND_MODES.ADD; fxLayer.addChild(g);
    tween(ms, (k) => { g.clear().lineStyle(width * (1 - k) + 0.5, color, 1 - k).drawEllipse(x * 16, y * 16, r * 16 * (0.2 + k * 0.8), r * 16 * (0.2 + k * 0.8) * 0.6); }, () => g.destroy());
  }
  function slash(x, y, tx, ty, color) {
    const g = new PIXI.Graphics(); g.blendMode = PIXI.BLEND_MODES.ADD; fxLayer.addChild(g);
    const a = Math.atan2(ty - y, tx - x);
    tween(220, (k) => { g.clear(); g.lineStyle(4 * (1 - k) + 1, color, 1 - k * 0.8); g.arc(x * 16, (y - 0.4) * 16, 14 + k * 6, a - 1.1 + k * 0.4, a + 1.1 * k); }, () => g.destroy());
  }
  function bolt(points, color) {
    const g = new PIXI.Graphics(); g.blendMode = PIXI.BLEND_MODES.ADD; fxLayer.addChild(g);
    tween(320, (k) => {
      g.clear(); if (k > 0.85) return;
      for (const w of [3.5, 1.4]) { g.lineStyle(w, w > 2 ? color : 0xffffff, w > 2 ? 0.55 : 1); g.moveTo(points[0][0] * 16, points[0][1] * 16); for (let i = 1; i < points.length; i++) { const [ax, ay] = points[i - 1], [bx, by] = points[i]; for (let j = 1; j <= 4; j++) { const t2 = j / 4; g.lineTo(lerp(ax, bx, t2) * 16 + (j < 4 ? (Math.random() - 0.5) * 8 : 0), lerp(ay, by, t2) * 16 + (j < 4 ? (Math.random() - 0.5) * 8 : 0)); } } }
    }, () => g.destroy());
  }
  function fx(m) {
    if (m.fx === 'witness') { for (const id of m.ids || []) { const w = ents.get(id); if (w) { iconPop(w.rx, w.ry - 0.9, 'exclaim', 24, 900); hitFlash(w, 0xff4d6d); } } emit(m.x, m.y - 0.4, 14, { color: [0xff4d6d, 0xffd36b], speed: 60, size: 6, life: 0.5 }); return; }
    const e = ents.get(m.id); const ex = e ? e.rx : m.x, ey = e ? e.ry : m.y;
    if (m.fx === 'skill') {
      const color = m.skill === 'basic' ? 0xffe6b0 : m.unique ? m.color : SKC(m.copied && m.copied !== 'mimic' ? m.copied : m.skill);
      const tier = m.tier || 1; const big = 1 + (tier - 1) * 0.35;
      if (e) { e.squash = 0.8; if (m.tx != null && (m.kind === 'melee' || m.kind === 'dash' || m.kind === 'bolt' || m.kind === 'aoe')) { e.lungeT = 1; e.lungeX = clamp(m.tx - ex, -1, 1); e.lungeY = clamp(m.ty - ey, -1, 1) * 0.5; } }
      if (m.id === myId && m.skill !== 'basic') K.sfx('skill');
      flashLight(ex, ey, color, 3 + tier, 300);
      switch (m.kind) {
        case 'melee': if (m.tx != null) { slash(ex, ey, m.tx, m.ty, color); emit(m.tx, m.ty - 0.4, 6 * big, { color, speed: 60, size: 5, life: 0.3 }); } break;
        case 'bolt': projectile(ex, ey - 0.5, m.tx, m.ty - 0.4, color, 160, 10 * big); break;
        case 'aoe': projectile(ex, ey - 0.5, m.tx, m.ty - 0.4, color, 260, 16 * big, () => { emit(m.tx, m.ty - 0.3, 26 * big, { color: [color, 0xffffff, 0xffd36b], speed: 90 * big, size: 9, life: 0.6 }); ring(m.tx, m.ty, m.r || 1.6, color); flashLight(m.tx, m.ty, color, 5, 500); if (m.id === myId) addShake(4); }); break;
        case 'chain': bolt([[ex, ey - 0.5], ...(m.chain || []).map(([x, y]) => [x, y - 0.4])], color); (m.chain || []).forEach(([x, y]) => emit(x, y - 0.4, 8, { color, speed: 60, size: 5, life: 0.3 })); if (m.id === myId) addShake(2); break;
        case 'dash': if (m.fromX != null) { for (let i = 0; i < 5; i++) { const gh = new PIXI.Sprite(e ? e.body.texture : tex.dot); gh.anchor.set(0.5, 1); gh.tint = color; gh.alpha = 0.5; gh.blendMode = PIXI.BLEND_MODES.ADD; gh.position.set(lerp(m.fromX, ex, i / 5) * 16, lerp(m.fromY, ey, i / 5) * 16); fxLayer.addChild(gh); tween(350, (k) => { gh.alpha = 0.5 * (1 - k); }, () => gh.destroy()); } } if (m.tx != null) { slash(m.tx - 0.3, m.ty, m.tx, m.ty, color); emit(m.tx, m.ty - 0.4, 14, { color: [color, 0x000000], speed: 60, size: 7, life: 0.4, blend: PIXI.BLEND_MODES.NORMAL }); } break;
        case 'heal': ring(ex, ey, m.r || 5, color, 700, 2); emit(ex, ey - 0.2, 26, { tex: tex.spark, color: [color, 0xffffff], speed: 25, vy: -40, size: 8, life: 1 }); break;
        case 'guard': ring(ex, ey, 2.2, color, 500, 4); emit(ex, ey - 0.4, 16, { color, speed: 50, size: 6, life: 0.5 }); break;
        case 'pet': if (e) { e.petColor = color; } ring(ex, ey, 1.5, color, 600); emit(ex, ey - 0.4, 30, { tex: tex.spark, color: [color, 0xffffff], speed: 60, size: 8, life: 0.8 }); break;
        case 'pull': { for (let i = 0; i < 40; i++) { const a = Math.random() * 6.28, r = (m.r || 4); const p = { x: ex + Math.cos(a) * r, y: ey + Math.sin(a) * r * 0.6 }; const s = new PIXI.Sprite(tex.dot); s.anchor.set(0.5); s.tint = color; s.blendMode = PIXI.BLEND_MODES.ADD; s.scale.set(0.25); fxLayer.addChild(s); tween(450 + Math.random() * 200, (k) => { const kk = k * k; s.position.set(lerp(p.x, ex, kk) * 16, lerp(p.y, ey - 0.3, kk) * 16); s.alpha = 1 - k * 0.5; }, () => s.destroy()); } ring(ex, ey, m.r || 4, color, 500); if (m.id === myId) addShake(3); break; }
        case 'nova': {
          const r = m.r || 4; for (let i = 0; i < 3; i++) setTimeout(() => ring(ex, ey, r * (0.6 + i * 0.25), color, 700, 6), i * 120);
          emit(ex, ey - 0.4, 80, { color: [color, 0xffffff, 0xffd36b], speed: 160, size: 10, life: 0.9 });
          if (m.unique === 'meteor') for (let i = 0; i < 6; i++) setTimeout(() => { const tx = ex + (Math.random() - 0.5) * r * 1.4, ty = ey + (Math.random() - 0.5) * r; projectile(tx - 3, ty - 8, tx, ty, 0xff7a2f, 260, 22, () => emit(tx, ty, 30, { color: [0xff7a2f, 0xffd36b], speed: 100, size: 9, life: 0.6 })); }, i * 90);
          flashLight(ex, ey, color, 12, 900); if (m.id === myId) { addShake(12); screenFlash(color); }
          const name = G.UNIQUES.find((u) => u.id === m.unique)?.name; if (name && e) { const t = mkText(name, 26, '#ffffff', { dropShadow: true, dropShadowColor: '#' + color.toString(16).padStart(6, '0'), dropShadowBlur: 14, dropShadowDistance: 0 }); ui.addChild(t); tween(1400, (k) => { const s = toScreen(ex, ey - 2 - k); t.position.set(s.x, s.y); t.alpha = k > 0.7 ? (1 - k) / 0.3 : 1; t.scale.set(1 + (1 - Math.min(1, k * 4)) * 0.6); }, () => t.destroy()); }
          break;
        }
      }
    } else if (m.fx === 'pet') { const color = m.skill === 'beast' ? 0xc9a26b : 0x5ce1ff; if (e) projectile(ex + 0.6, ey - 0.8, m.tx, m.ty - 0.4, color, 200, 9); }
    else if (m.fx === 'levelup') {
      const s = new PIXI.Sprite(tex.glow); s.anchor.set(0.5, 1); s.tint = 0xffd36b; s.blendMode = PIXI.BLEND_MODES.ADD; s.position.set(ex * 16, ey * 16); fxLayer.addChild(s);
      tween(1100, (k) => { s.width = 26 * (1 - k * 0.5); s.height = 120 * Math.sin(k * Math.PI); s.alpha = 1 - k; }, () => s.destroy());
      emit(ex, ey - 0.5, 50, { tex: tex.spark, color: [0xffd36b, 0xffffff, 0x9eeaff], speed: 70, vy: -60, size: 9, life: 1.2 }); ring(ex, ey, 2.4, 0xffd36b, 700, 4); flashLight(ex, ey, 0xffd36b, 8, 900);
      if (m.id === myId) { K.sfx('levelup'); K.haptic('levelup'); setTimeout(() => K.celebrate({ title: 'LEVEL UP', sub: `Level <b>${me ? +me.level : ''}</b> reached` }), 120); }
      if (m.id === myId) addShake(5);
    } else if (m.fx === 'evolve') {
      const color = m.rank === 'skill' ? 0x9eeaff : RANKC[m.rank] || 0xffd36b;
      for (let i = 0; i < 4; i++) setTimeout(() => ring(ex, ey, 3 + i, color, 900, 6), i * 150);
      emit(ex, ey - 0.5, 120, { tex: tex.spark, color: [color, 0xffffff], speed: 120, vy: -40, size: 10, life: 1.5 }); flashLight(ex, ey, color, 14, 1400);
      if (m.id === myId) { addShake(m.rank === 'skill' ? 5 : 14); screenFlash(color); }
    } else if (m.fx === 'craft') { const itc = G.ITEMS[m.item]; if (m.id === myId && itc) K.reward({ title: 'Crafted!', text: 'A memory of your old world takes shape.', items: [{ icon: itc.icon, label: itc.name, rarity: itc.key ? 'epic' : 'rare' }], button: 'Nice', ms: 2600 }); emit(ex, ey - 0.6, 30, { tex: tex.spark, color: [0xffd36b, 0xffffff], speed: 40, vy: -30, size: 8, life: 1 }); const it = G.ITEMS[m.item]; if (it && e) iconPop(ex, ey - 1.6, window.IsekaiIcons?.key(it.icon) || 'star', 34); }
    else if (m.fx === 'telegraph') { const g = new PIXI.Graphics(); fxLayer.addChild(g); tween(m.ms, (k) => { g.clear().beginFill(0xff2a2a, 0.12 + 0.15 * k).drawEllipse(m.x * 16, m.y * 16, m.r * 16, m.r * 16 * 0.6).endFill().lineStyle(2, 0xff5a5a, 0.9).drawEllipse(m.x * 16, m.y * 16, m.r * 16 * k, m.r * 16 * 0.6 * k); }, () => g.destroy()); }
    else if (m.fx === 'stomp') { ring(m.x, m.y, m.r * 1.2, 0xff7a4a, 600, 8); emit(m.x, m.y, 60, { color: [0xc9a26b, 0x8a6a4a, 0xff7a4a], speed: 140, size: 9, life: 0.7, blend: PIXI.BLEND_MODES.NORMAL }); addShake(10); }
    else if (m.fx === 'chest' || m.fx === 'rescue') { emit(m.x, m.y - 0.4, 50, { tex: tex.spark, color: [0xffd36b, 0xffffff, 0x9eeaff], speed: 80, vy: -30, size: 9, life: 1.1 }); flashLight(m.x, m.y, 0xffd36b, 7, 900); }
  }
  function loot(m) {
    const parts = Object.entries(m.items || {}).filter(([, n]) => n > 0).map(([k, n]) => [n, G.ITEMS[k].icon]);
    if (m.gold) parts.push([m.gold, '🪙']);
    if (!parts.length) return;
    const e = myEnt(); const fx0 = m.at.x, fy0 = m.at.y;
    for (let i = 0; i < 6; i++) { const s = new PIXI.Sprite(tex.dot); s.anchor.set(0.5); s.tint = 0xffd36b; s.blendMode = PIXI.BLEND_MODES.ADD; s.scale.set(0.3); fxLayer.addChild(s); const ox = (Math.random() - 0.5) * 1.2, oy = -Math.random(); tween(600 + i * 40, (k) => { const tx = e ? e.rx : fx0, ty = e ? e.ry - 0.5 : fy0; const kk = k < 0.4 ? 0 : (k - 0.4) / 0.6; s.position.set(lerp(fx0 + ox * Math.min(1, k * 3), tx, kk * kk) * 16, lerp(fy0 + oy * Math.min(1, k * 3), ty, kk * kk) * 16); }, () => s.destroy()); }
    lootText(fx0, fy0 - 0.8, parts);
    // rarity beam on the drop spot: cyan for materials, violet for valuable, orange for the best finds, gold for coins
    const best = Math.max(0, ...Object.entries(m.items || {}).filter(([, n]) => n > 0).map(([k]) => G.ITEMS[k]?.sell || 0));
    const hasItems = Object.values(m.items || {}).some((n) => n > 0);
    const beamC = best >= 60 ? 0xffb84d : best >= 25 ? 0xc77dff : hasItems ? 0x59d6ff : 0xffd36b;
    lootBeam(fx0, fy0, beamC, best >= 25);
    K.sfx(hasItems ? 'loot' : 'coin'); if (best >= 25) K.haptic('loot');
  }
  function lootBeam(x, y, color, big) {
    const s = new PIXI.Sprite(tex.glow); s.anchor.set(0.5, 1); s.tint = color; s.blendMode = PIXI.BLEND_MODES.ADD; s.position.set(x * 16, y * 16); fxLayer.addChild(s);
    const core = new PIXI.Sprite(tex.glow); core.anchor.set(0.5, 1); core.tint = 0xffffff; core.blendMode = PIXI.BLEND_MODES.ADD; core.position.set(x * 16, y * 16); fxLayer.addChild(core);
    const H = big ? 140 : 90, dur = big ? 1600 : 1100;
    tween(dur, (k) => { const up = Math.min(1, k * 5), fade = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1; s.width = (big ? 22 : 16) * (1 - k * 0.3); s.height = H * up; s.alpha = 0.85 * fade; core.width = s.width * 0.35; core.height = H * 0.9 * up; core.alpha = 0.9 * fade; }, () => { s.destroy(); core.destroy(); });
    ring(x, y, big ? 1.6 : 1.1, color, 600, 3);
    emit(x, y - 0.3, big ? 22 : 10, { tex: tex.spark, color: [color, 0xffffff], speed: 30, vy: -50, size: 7, life: 1, grow: -0.3 });
  }
  let redEl = null;
  function redFlash() { if (!redEl) { redEl = document.createElement('div'); redEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;box-shadow:inset 0 0 120px rgba(255,40,70,.75);opacity:0;transition:opacity .35s'; document.body.appendChild(redEl); } redEl.style.transition = 'none'; redEl.style.opacity = '1'; requestAnimationFrame(() => { redEl.style.transition = 'opacity .5s'; redEl.style.opacity = '0'; }); }
  function screenFlash(color) { const el = document.createElement('div'); el.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:5;background:#${color.toString(16).padStart(6, '0')};mix-blend-mode:screen;opacity:${K.reduce ? 0.18 : 0.55};transition:opacity .6s`; document.body.appendChild(el); requestAnimationFrame(() => { el.style.opacity = '0'; }); setTimeout(() => el.remove(), 700); }
  function deadCountdown(m) { let s = Math.ceil(m.ms / 1000); const tick = () => { $('dead-t').textContent = `${m.lostXp ? `Lost ${m.lostXp} XP. ` : ''}Waking up ${m.home ? 'at home' : 'in town'} in ${s}…`; if (s-- > 0) setTimeout(tick, 1000); }; tick(); }

  // ---------- chat ----------
  let chatOpen = false;
  function openChat() { chatOpen = true; show('chat-form'); $('chat-in').focus(); }
  function closeChat() { chatOpen = false; show('chat-form', false); $('chat-in').blur(); }
  $('chat-btn').addEventListener('click', () => (chatOpen ? closeChat() : openChat()));
  $('chat-form').addEventListener('submit', (e) => { e.preventDefault(); const v = $('chat-in').value.trim(); if (v) net({ t: 'chat', text: v }); $('chat-in').value = ''; closeChat(); });
  function chat(m) {
    const log = $('chat-log'); const p = document.createElement('p'); p.className = m.sys ? 'sys' : m.party ? 'party' : '';
    p.innerHTML = m.sys ? esc(m.text) : `<b>${esc(m.name)}</b>${m.party ? ' (party)' : ''}: ${esc(m.text)}`;
    log.appendChild(p); while (log.children.length > 6) log.firstChild.remove(); setTimeout(() => p.remove(), 25000);
    const e = m.id && ents.get(m.id);
    if (e) {
      if (e.bubble) e.bubble.c.destroy({ children: true });
      const c = new PIXI.Container(); const t = new PIXI.Text(m.text, new PIXI.TextStyle({ fontFamily: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial', fontSize: 12, fontWeight: '700', fill: '#10162a', wordWrap: true, wordWrapWidth: 160 }));
      t.resolution = 2; t.anchor.set(0.5, 1); const g = new PIXI.Graphics(); g.beginFill(0xffffff, 0.95).drawRoundedRect(-t.width / 2 - 8, -t.height - 6, t.width + 16, t.height + 10, 9).endFill().beginFill(0xffffff, 0.95).drawPolygon([-5, 4, 5, 4, 0, 10]).endFill();
      t.y = -1; c.addChild(g, t); ui.addChild(c); e.bubble = { c, t0: now() };
    }
  }
  // ---------- events banner ----------
  function eventMsg(m) {
    if (m.key === 'festival') festivalUntil = m.until - clockSkew;
    if (m.personal) personalInfo = m; else eventInfo = m;
    sysPop(m.personal ? 'Surprise Encounter' : 'World Event', `${m.icon} ${m.name}\n${m.text}`, '', 'OK', 4500);
    if (!m.personal) chat({ sys: true, text: `${m.icon} ${m.name}: ${m.text}` });
    renderBanner();
  }
  function renderBanner() {
    const b = $('event-banner'); const e = personalInfo || eventInfo;
    if (!e || e.until - clockSkew < Date.now()) { show('event-banner', false); return; }
    b.classList.toggle('personal', !!personalInfo);
    const left = Math.max(0, Math.round((e.until - clockSkew - Date.now()) / 1000));
    b.textContent = `${e.icon} ${e.name} · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; show('event-banner');
  }
  setInterval(() => { if (personalInfo && personalInfo.until - clockSkew < Date.now()) personalInfo = null; renderBanner();
    if (me?.standing?.jailUntil) { const left = Math.ceil((me.standing.jailUntil - clockSkew - Date.now()) / 1000); show('jail', left > 0); $('jail-t').textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''; } }, 1000);
  function repToast(m) {
    const names = { karma: 'Karma', townsfolk: 'Townsfolk', guards: 'Guards', merchants: 'Merchants', bandits: 'Bandits' };
    const parts = Object.entries(m.d).filter(([, v]) => v).map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${names[k]}`);
    if (!parts.length) return; const e = myEnt(); if (e) dmgText(e.rx, e.ry - 1.4, parts.slice(0, 2).join(' · '), m.d.karma < 0 ? '#ff9c9c' : '#9effc9', 11);
  }

  // ================= HUD =================
  function renderHud() {
    if (!me) return;
    $('hud-portrait').src = `/game/assets/portrait-${G.ORIGINS[me.origin].portrait}.webp`;
    $('hud-name').textContent = me.name; $('hud-lvl').textContent = 'Lv ' + me.level; $('hud-lvb').textContent = me.level;
    const rk = $('hud-rank'); rk.textContent = me.rank; rk.style.background = G.RANKS.find((r) => r.id === me.rank).css; rk.style.color = '#071020';
    K.count($('hud-gold'), me.gold);
    $('hud-tok').textContent = me.tokensToday ? `✦ ${me.tokensToday}/15` : '';
    if (me.standing) { const sd = me.standing; const law = $('hud-law'); law.innerHTML = `<span style="color:${sd.titleColor}">${esc(sd.titleName)}</span>${sd.wanted ? ` <b class="wanted">${'★'.repeat(sd.wanted)}</b>` : ''}${townDamagedUntil > Date.now() + clockSkew ? ' <span class="dmg">🔥</span>' : ''}`; show('jail', sd.jailUntil > Date.now() + clockSkew); }
    renderHudBars();
    me.skills.forEach((s, i) => { const b = $('sk-' + (i + 1)); const S = G.SKILLS[s.id]; b.querySelector('.ic').textContent = S.icon; b.querySelector('.tier').textContent = ['I', 'II', 'III'][s.tier - 1]; b.setAttribute('aria-label', `${S.tiers[s.tier - 1]} (${s.uses} uses)`); b.title = `${S.tiers[s.tier - 1]} · ${S.desc}`; });
    const u = $('sk-4'); u.classList.toggle('locked', !!me.unique.hidden); u.querySelector('.ic').textContent = me.unique.hidden ? '？' : me.unique.icon; u.title = me.unique.hidden ? 'Hidden Unique Skill' : me.unique.name;
    if (!$('sk-0').dataset.w) $('sk-0').querySelector('.ic').textContent = me.bag?.crossbow ? '🎯' : '👊'; // gear-ui.js shows the equipped weapon
    $('q-dot').classList.toggle('hidden', !me.quests.some((q) => !q.done && q.have >= q.n));
    renderQuestTrack();
    const e = myEnt(); if (e && e.rank !== me.rank) { e.rank = me.rank; e.lvl = me.level; setLabel(e); }
  }
  function renderHudBars() {
    if (!me) return; const mx = me.stats.hp;
    K.bar($('hud-hpbar'), me.hp / mx, `${Math.max(0, Math.round(me.hp))}/${mx}`);
    K.bar($('hud-xpbar'), me.xp / me.xpNext);
  }
  // quest tracker: the first unfinished daily quest (ready-to-claim ones first); tap to open Quests. Finishing one pops a reward.
  let questSeen = null;
  function renderQuestTrack() {
    const el = $('quest-track'); if (!el || !me || !me.quests) return;
    const qs = me.quests; const q = qs.find((x) => !x.done && x.have >= x.n) || qs.find((x) => !x.done);
    if (questSeen) for (const x of qs) if (x.done && questSeen[x.id] === false) questReward(x);
    questSeen = Object.fromEntries(qs.map((x) => [x.id, !!x.done]));
    if (!q) { el.classList.add('hidden'); return; }
    const key = q.id + ':' + q.have; if (el.dataset.k && el.dataset.k !== key && !el.classList.contains('hidden')) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    el.dataset.k = key; el.classList.remove('hidden'); el.classList.toggle('ready', q.have >= q.n);
    el.innerHTML = `<span class="qt-h">${K.icon('quests')}${q.have >= q.n ? 'Ready to turn in' : `Daily quest · ${qs.filter((x) => x.done).length}/${qs.length}`}</span><span class="qt-t">${esc(q.text)}</span><span class="qt-p"><i><b style="width:${clamp(q.have / q.n * 100, 0, 100)}%"></b></i>${q.have}/${q.n}</span>`;
  }
  function questReward(q) {
    const items = [{ icon: '✦', label: `+${q.xp} XP`, rarity: 'rare' }, { html: K.icon('coin'), label: `+${q.gold}`, rarity: 'legendary' }];
    K.reward({ title: 'Quest Complete', text: q.text, items, button: 'Collect', ms: 3200 });
  }
  $('quest-track')?.addEventListener('click', () => openSheet('quests'));
  // HUD menu icons (the Armory button comes from gear-ui.js, which loads after this file)
  document.addEventListener('DOMContentLoaded', () => { const a = $('hb-armory'); if (a && !a.querySelector('[data-ic]')) { const dot = a.querySelector('.dot'); a.textContent = ''; const sp = document.createElement('span'); sp.dataset.ic = 'armory'; a.appendChild(sp); if (dot) a.appendChild(dot); icons(a); } });
  const cdWas = {};
  function updateCooldowns() {
    const t = performance.now();
    for (let s = 0; s <= 4; s++) {
      const c = cooldowns[s]; const b = $('sk-' + s); const el = b.querySelector('.cdr'); const txt = b.querySelector('.cd-t');
      if (!c || c.until <= t) {
        el.style.setProperty('--p', '0%');
        if (cdWas[s]) { cdWas[s] = false; b.classList.remove('cooling'); if (txt) txt.textContent = ''; if (s > 0 && c && c.ms >= 1500) { b.classList.remove('ready'); void b.offsetWidth; b.classList.add('ready'); K.sfx('ready'); } }
        continue;
      }
      el.style.setProperty('--p', clamp((c.until - t) / c.ms * 100, 0, 100) + '%');
      if (!cdWas[s]) { cdWas[s] = true; b.classList.add('cooling'); }
      if (txt && c.ms >= 1500) { const left = (c.until - t) / 1000; const v = left >= 1 ? String(Math.ceil(left)) : left.toFixed(1); if (txt.textContent !== v) txt.textContent = v; }
    }
  }

  // ================= SHEETS (panels) =================
  let sheetOpen = null, sheetArg = null, inviteFrom = null, lastPanel = null;
  let sheetTab = null;
  // Menus: glass panel that slides up with a sound; the main menus share a tab strip so players hop between them.
  const NAV = [['quests', 'quests', 'Quests'], ['bag', 'bag', 'Bag'], ['craft', 'craft', 'Craft'], ['party', 'party', 'Party'], ['property', 'home', 'Home'], ['market', 'market', 'Market'], ['land', 'land', 'Land'], ['law', 'law', 'Law']];
  let sheetHideT = 0;
  function renderNav() {
    const nav = $('sheet-nav'); const on = NAV.some(([k]) => k === sheetOpen) && !(sheetOpen === 'bag' && sheetArg === 'home') && !(sheetOpen === 'quests' && sheetArg && sheetArg.greet);
    nav.classList.toggle('hidden', !on); if (!on) return;
    if (!nav.childElementCount) { nav.innerHTML = NAV.map(([k, ic, n]) => `<button type="button" data-nav="${k}" role="tab">${K.icon(ic)}<span>${n}</span></button>`).join(''); nav.addEventListener('click', (e) => { const b = e.target.closest('[data-nav]'); if (!b || b.dataset.nav === sheetOpen) return; K.sfx('tap'); const k = b.dataset.nav; if (k === 'property') net({ t: 'plot', op: 'list' }); if (k === 'market') net({ t: 'shop', op: 'list' }); if (k === 'land') net({ t: 'land', op: 'list' }); openSheet(k); }); }
    nav.querySelectorAll('[data-nav]').forEach((b) => { const sel = b.dataset.nav === sheetOpen; b.classList.toggle('on', sel); b.setAttribute('aria-selected', sel); if (sel && b.scrollIntoView && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, b.offsetLeft - nav.clientWidth / 2 + b.offsetWidth / 2); });
  }
  function openSheet(kind, arg) {
    const wasClosed = $('sheet').classList.contains('hidden') || $('sheet').classList.contains('closing');
    clearTimeout(sheetHideT); $('sheet').classList.remove('closing');
    if (kind !== sheetOpen) sheetTab = null; const switching = !!sheetOpen && kind !== sheetOpen; sheetOpen = kind; sheetArg = arg; show('sheet');
    if (wasClosed) K.sfx('open'); else if (switching) K.sfx('tap');
    $('sheet').classList.toggle('refresh', !wasClosed && !switching);
    refreshSheet(); renderNav();
  }
  function closeSheet() {
    keptFor = null; const was = sheetOpen; sheetOpen = null;
    if (!was || $('sheet').classList.contains('hidden')) { show('sheet', false); return; }
    K.sfx('close'); $('sheet').classList.add('closing'); clearTimeout(sheetHideT);
    sheetHideT = setTimeout(() => { $('sheet').classList.remove('closing'); show('sheet', false); }, 170);
  }
  $('sheet-x').addEventListener('click', closeSheet);
  $('sheet-body').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled && !b.dataset.set) K.sfx(b.classList.contains('primary') ? 'confirm' : 'click'); });
  $('hud-menu').addEventListener('click', (e) => { if (e.target.closest('#hb-armory')) K.sfx('open'); });
  $('sheet').addEventListener('pointerdown', (e) => { if (e.target.id === 'sheet') closeSheet(); });
  document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.open; if (k === 'property') net({ t: 'plot', op: 'list' }); if (k === 'market') net({ t: 'shop', op: 'list' }); if (k === 'land') net({ t: 'land', op: 'list' }); openSheet(k); }));
  function panel(m) { lastPanel = m; if (m.panel === 'bounty') bountyData = m; openSheet(m.panel === 'shop' ? 'shop' : m.panel, m); }
  const icon = (k) => G.ITEMS[k]?.icon || '❔';
  const rar = (k) => { const I = G.ITEMS[k]; if (!I) return ''; const v = I.sell || 0; return I.key ? 'r-epic' : v >= 60 ? 'r-legendary' : v >= 25 ? 'r-epic' : v >= 8 ? 'r-rare' : v >= 4 ? 'r-uncommon' : ''; };
  // Re-rendering a panel keeps whatever the player was typing (prices, amounts) instead of resetting it.
  const fieldKey = (el) => el.id || [...el.attributes].filter((x) => x.name.startsWith('data-') && x.name !== 'data-dirty').map((x) => x.name + '=' + x.value).join('&');
  $('sheet-body').addEventListener('input', (e) => { if (e.target.matches('input,select')) e.target.dataset.dirty = '1'; });
  $('sheet-body').addEventListener('change', (e) => { if (e.target.matches('input,select')) e.target.dataset.dirty = '1'; });
  let keptFor = null;
  function refreshSheet() {
    const body = $('sheet-body'); const keep = {};
    if (keptFor === sheetOpen) $('sheet').classList.add('refresh');
    if (keptFor === sheetOpen) body.querySelectorAll('input[data-dirty],select[data-dirty]').forEach((el) => { keep[fieldKey(el)] = el.value; });
    refreshSheetInner();
    keptFor = sheetOpen;
    body.querySelectorAll('input,select').forEach((el) => { const k = fieldKey(el); if (k in keep && !el.disabled) { el.value = keep[k]; el.dataset.dirty = '1'; } });
  }
  function refreshSheetInner() {
    const body = $('sheet-body'), title = $('sheet-title');
    if (!me) return;
    const k = sheetOpen;
    if (k === 'quests') {
      title.textContent = '📜 Daily System Quests';
      const greet = sheetArg && sheetArg.greet ? `<p class="npc-greet">“${esc(sheetArg.greet)}” — Mira</p>` : '';
      body.innerHTML = greet + me.quests.map((q) => `<div class="it ${q.done ? 'done' : ''}"><span class="ic">${q.done ? '✅' : '📜'}</span><div class="tx"><b>${esc(q.text)}</b><small>${q.have}/${q.n} · +${q.xp} XP · +${q.gold} gold${q.tokens ? ` · +${q.tokens} reward token${q.tokens > 1 ? 's' : ''}` : ''}</small><div class="prog"><i style="width:${Math.min(100, q.have / q.n * 100)}%"></i></div></div></div>`).join('') +
        `<p class="note">Quests reset at midnight (New York). Rewards are paid by the System the moment you finish. Reward tokens are in-app rewards with no cash value — max 5 per quest and 15 per day (today: ${me.tokensToday || 0}/15).</p>`;
    } else if (k === 'bag') {
      title.textContent = sheetArg === 'home' ? '🏠 Home storage' : '🎒 Bag';
      const atHome = me.homePlot && sheetArg === 'home';
      const rows = (inv, where) => Object.entries(inv || {}).filter(([, n]) => n > 0).map(([it, n]) => { const I = G.ITEMS[it]; return `<div class="it ${rar(it)}"><span class="ic">${I.icon}</span><div class="tx"><b>${esc(I.name)}</b> ×${n}${I.key ? '<small>' + esc(Object.values(G.BLUEPRINTS).find((b) => b.out === it)?.effect || '') + '</small>' : ''}</div>${where === 'bag' && I.use ? `<button class="btn primary sm" data-use="${it}">Use</button>` : ''}${atHome && !I.key ? `<button class="btn ghost sm" data-${where === 'bag' ? 'dep' : 'wd'}="${it}" data-n="${n}">${where === 'bag' ? 'Store' : 'Take'}</button>` : ''}</div>`; }).join('');
      body.innerHTML = (atHome ? '<p class="note">Your home: storage, crafting bench and respawn point.</p><h4>Storage</h4>' + (rows(me.home, 'home') || '<p class="note">Empty.</p>') + '<h4>Bag</h4>' : '') + (rows(me.bag, 'bag') || '<p class="note">Your bag is empty. Defeat monsters and gather materials in the forest.</p>') + `<p class="note">${Object.keys(me.bag).length}/${G.BAG_SLOTS} slots · 🪙 ${me.gold} gold</p>`;
      body.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => net({ t: 'use', item: b.dataset.use })));
      body.querySelectorAll('[data-dep]').forEach((b) => b.addEventListener('click', () => net({ t: 'home', op: 'deposit', item: b.dataset.dep, n: +b.dataset.n })));
      body.querySelectorAll('[data-wd]').forEach((b) => b.addEventListener('click', () => net({ t: 'home', op: 'withdraw', item: b.dataset.wd, n: +b.dataset.n })));
    } else if (k === 'craft') {
      title.textContent = '🛠️ Crafting — memories of your old world';
      const alch = me.skills.some((s) => s.id === 'alchemy');
      body.innerHTML = '<p class="note">Craft at the Workshop in Lumina Town or at your home bench.</p>' + Object.entries(G.BLUEPRINTS).map(([id, b]) => {
        const known = me.blueprints.includes(id); const I = G.ITEMS[b.out]; const owned = I.key && me.bag[b.out];
        const mats = Object.entries(b.mats).map(([m, n]) => { const need = alch ? Math.max(1, n - 1) : n; const have = me.bag[m] || 0; return `<span class="${have >= need ? 'ok' : 'no'}">${icon(m)} ${have}/${need}</span>`; }).join('');
        const can = known && !owned && Object.entries(b.mats).every(([m, n]) => (me.bag[m] || 0) >= (alch ? Math.max(1, n - 1) : n));
        return `<div class="it ${known ? '' : 'done'}"><span class="ic">${known ? I.icon : '🔒'}</span><div class="tx"><b>${esc(I.name)}</b>${b.qty > 1 ? ' ×' + b.qty : ''}<small>${known ? esc(b.effect) : `Remembered at level ${b.level}`}</small><div class="mats">${mats}</div></div>${owned ? '<small>Owned</small>' : `<button class="btn primary sm" data-craft="${id}" ${can ? '' : 'disabled'}>Craft</button>`}</div>`;
      }).join('');
      body.querySelectorAll('[data-craft]').forEach((b) => b.addEventListener('click', () => net({ t: 'craft', bp: b.dataset.craft })));
    } else if (k === 'shop') {
      const m = sheetArg || lastPanel || {}; title.textContent = m.caravan ? '🐫 Merchant Caravan' : '🪙 Merchant Bram';
      const sellList = Object.entries(me.bag).filter(([it]) => !G.ITEMS[it].key && G.ITEMS[it].sell).map(([it, n]) => ({ id: it, n, price: Math.round(G.ITEMS[it].sell * (me.origin === 'merchant' ? 1.1 : 1)) }));
      body.innerHTML = (m.greet ? `<p class="npc-greet">“${esc(m.greet)}” — Bram</p>` : '') + (m.caravan ? '' : '<button class="btn primary arm-open" data-armory>⚔️ Browse the Armory — weapons, outfits &amp; familiars</button>') + (me.standing && me.standing.priceMult !== 1 ? `<p class="note">${me.standing.priceMult > 1 ? '⬆' : '⬇'} Prices ×${me.standing.priceMult} (${townDamagedUntil > Date.now() + clockSkew ? 'town damaged / ' : ''}your standing with merchants)</p>` : '') + `<div class="tabs"><button class="on" data-tab="buy">Buy</button><button data-tab="sell">Sell</button></div><div data-pane="buy">${(m.items || []).map((x) => `<div class="it ${rar(x.id)}"><span class="ic">${icon(x.id)}</span><div class="tx"><b>${esc(G.ITEMS[x.id].name)}</b><small>${x.price} gold each</small></div><button class="btn ghost sm" data-buy="${x.id}" data-n="1">Buy 1</button><button class="btn primary sm" data-buy="${x.id}" data-n="5">×5</button></div>`).join('')}</div>
        <div data-pane="sell" class="hidden">${sellList.map((x) => `<div class="it"><span class="ic">${icon(x.id)}</span><div class="tx"><b>${esc(G.ITEMS[x.id].name)}</b> ×${x.n}<small>${x.price} gold each</small></div><button class="btn ghost sm" data-sell="${x.id}" data-n="1">Sell 1</button><button class="btn primary sm" data-sell="${x.id}" data-n="${x.n}">All</button></div>`).join('') || '<p class="note">Nothing to sell.</p>'}</div><p class="note">🪙 ${me.gold} gold${me.origin === 'merchant' ? ' · Haggler: 15% off' : ''}</p>`;
      body.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { body.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b)); body.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== b.dataset.tab)); }));
      body.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => net({ t: 'buy', item: b.dataset.buy, n: +b.dataset.n, caravan: !!m.caravan })));
      body.querySelector('[data-armory]')?.addEventListener('click', () => { closeSheet(); window.IsekaiGear?.show(true, 'shop'); });
      body.querySelectorAll('[data-sell]').forEach((b) => b.addEventListener('click', () => net({ t: 'sell', item: b.dataset.sell, n: +b.dataset.n })));
    } else if (k === 'property') {
      title.textContent = '🏠 Lumina Town Property';
      const only = typeof sheetArg === 'string' ? sheetArg : null;
      const list = plots.filter((p) => !only || p.id === only);
      const ownsOne = plots.some((p) => p.mine);
      body.innerHTML = `<p class="note">Buy or rent with in-game gold only (never real tokens). A home gives you storage, a crafting bench and a respawn point. 1 in-game day = 1 real hour. Owners can rent theirs out and end a lease only at the end of its term.</p>` + list.map((p) => {
        let act = '';
        if (!p.owned) act = ownsOne ? '' : `<button class="btn primary sm" data-pbuy="${p.id}">Buy ${p.price}g</button>`;
        else if (p.mine) act = p.rented ? `<button class="btn ghost sm" data-evict="${p.id}" data-on="${!p.evictAtEnd}">${p.evictAtEnd ? 'Let lease renew' : 'End lease at term end'}</button>` : `<input class="rent-in" data-rp="${p.id}" type="number" min="${G.RENT_MIN}" max="${G.RENT_MAX}" value="${p.rentPrice || 25}" style="width:70px;padding:6px;border-radius:8px;border:1px solid #445;background:#0b1020;color:#fff"> <button class="btn primary sm" data-prent="${p.id}">${p.rentPrice != null ? 'Update' : 'Rent out'}</button>${p.rentPrice != null ? `<button class="btn ghost sm" data-poff="${p.id}">Stop</button>` : ''}`;
        else if (p.forRent && !p.renting) act = `<select data-days="${p.id}" style="padding:6px;border-radius:8px;background:#0b1020;color:#fff">${Array.from({ length: p.maxDays }, (_, i) => `<option value="${i + 1}">${i + 1} day${i ? 's' : ''}</option>`).join('')}</select> <button class="btn primary sm" data-pr="${p.id}">Rent</button>`;
        const status = !p.owned ? `For sale · ${p.price} gold` : p.mine ? (p.rented ? `Yours · rented to ${esc(p.renterName)} until ${new Date(p.rentUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : p.rentPrice != null ? `Yours · listed at ${p.rentPrice}g/day` : 'Your home') : p.renting ? `You rent this until ${new Date(p.rentUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : p.forRent ? `${esc(p.ownerName)} rents it out · ${p.rentPrice}g/day (max ${p.maxDays} days)` : p.rented ? `${esc(p.ownerName)}'s · rented` : `${esc(p.ownerName)}'s home`;
        return `<div class="it ${p.mine || p.renting ? 'ready' : ''}"><span class="ic">${p.mine || p.renting ? '🏡' : !p.owned ? '🪧' : '🏠'}</span><div class="tx"><b>${esc(p.name)}</b><small>${status}</small></div><div>${act}</div></div>`;
      }).join('') + (only ? `<button class="btn ghost sm" data-all>See all plots</button>` : '') + `<p class="note">🪙 ${me.gold} gold</p>`;
      body.querySelectorAll('[data-pbuy]').forEach((b) => b.addEventListener('click', () => net({ t: 'plot', op: 'buy', id: b.dataset.pbuy })));
      body.querySelectorAll('[data-prent]').forEach((b) => b.addEventListener('click', () => net({ t: 'plot', op: 'set-rent', id: b.dataset.prent, price: +body.querySelector(`[data-rp="${b.dataset.prent}"]`).value, maxDays: 7 })));
      body.querySelectorAll('[data-poff]').forEach((b) => b.addEventListener('click', () => net({ t: 'plot', op: 'set-rent', id: b.dataset.poff, price: null })));
      body.querySelectorAll('[data-pr]').forEach((b) => b.addEventListener('click', () => net({ t: 'plot', op: 'rent', id: b.dataset.pr, days: +body.querySelector(`[data-days="${b.dataset.pr}"]`).value })));
      body.querySelectorAll('[data-evict]').forEach((b) => b.addEventListener('click', () => net({ t: 'plot', op: 'evict', id: b.dataset.evict, on: b.dataset.on === 'true' })));
      body.querySelector('[data-all]')?.addEventListener('click', () => { sheetArg = null; refreshSheet(); });
    } else if (k === 'party') {
      title.textContent = '👥 Party';
      const inv = inviteFrom ? `<div class="it ready"><span class="ic">✉️</span><div class="tx"><b>${esc(inviteFrom.name)}</b> invited you</div><button class="btn primary sm" data-acc>Accept</button></div>` : '';
      body.innerHTML = inv + (me.party.length ? me.party.map((p) => `<div class="it"><span class="ic">${p.id === myId ? '⭐' : '🙂'}</span><div class="tx"><b>${esc(p.name)}</b><small>Lv ${p.lvl}</small></div></div>`).join('') + '<button class="btn ghost sm" data-leave>Leave party</button>' : '<p class="note">You are adventuring solo. Tap another player in the world to invite them (parties of up to 4 share XP and count for party quests). Type /p in chat to talk to your party.</p>');
      body.querySelector('[data-acc]')?.addEventListener('click', () => { net({ t: 'party-accept', from: inviteFrom.id }); inviteFrom = null; closeSheet(); });
      body.querySelector('[data-leave]')?.addEventListener('click', () => { net({ t: 'party-leave' }); closeSheet(); });
    } else if (['market', 'stall', 'land', 'trade', 'trade-invite', 'bounty', 'bank', 'law', 'refused'].includes(k)) {
      sheet2(k, body, title);
    } else if (k === 'more') {
      title.textContent = '⋯ Menu';
      body.innerHTML = `<div class="it"><span class="ic">ℹ️</span><div class="tx"><b>${esc(me.name)}</b><small>${esc(G.ORIGINS[me.origin].name)} · ${esc(G.ORIGINS[me.origin].perk)}: ${esc(G.ORIGINS[me.origin].perkText)}</small><small>HP ${me.stats.hp} · ATK ${me.stats.atk} · DEF ${me.stats.def} · LUCK ${me.stats.luck} · SPD ${me.stats.spd}</small><small>Skills: ${me.skills.map((s) => `${G.SKILLS[s.id].tiers[s.tier - 1]} (${s.uses})`).join(' · ')}</small><small>Unique: ${me.unique.hidden ? (me.unique.exists ? '??? (a hidden condition exists)' : 'none for this combination') : esc(me.unique.name)}</small></div></div>
        <h4>Settings</h4><div class="set-row"><button class="uik-btn ${K.muted ? 'off' : ''}" data-set="sound">${K.icon(K.muted ? 'mute' : 'sound')} Sound ${K.muted ? 'off' : 'on'}</button><button class="uik-btn ${K.musicOn && !K.muted ? '' : 'off'}" data-set="music">${K.icon('music')} Music ${K.musicOn ? 'on' : 'off'}</button>${navigator.vibrate ? `<button class="uik-btn ${K.hapticsOn ? '' : 'off'}" data-set="haptics">${K.icon('vibrate')} Vibration ${K.hapticsOn ? 'on' : 'off'}</button>` : ''}</div>
        <button class="btn ghost" data-go="law">⚖️ Reputation &amp; law</button><button class="btn ghost" data-go="market">📋 Market board</button><button class="btn ghost" data-go="land">🌲 Land parcels</button>
        <a class="btn ghost" href="/game/credits">Credits</a><a class="btn ghost" href="/">Back to Pass or Cash</a>`;
      body.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => { const w = b.dataset.set; if (w === 'sound') K.setMuted(!K.muted); if (w === 'music') K.setMusic(!K.musicOn); if (w === 'haptics') { K.setHaptics(!K.hapticsOn); K.haptic('tap'); } K.sfx('click'); refreshSheet(); }));
      body.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { const k2 = b.dataset.go; if (k2 === 'market') net({ t: 'shop', op: 'list' }); if (k2 === 'land') net({ t: 'land', op: 'list' }); openSheet(k2); }));
    }
  }
  // ---------- update 2 sheets ----------
  const itemName = (k) => `${icon(k)} ${esc(G.ITEMS[k]?.name || k)}`;
  const ago = (iso) => { const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + 'm ago' : Math.round(s / 3600) + 'h ago'; };
  const hrsLeft = (ms) => { const h = (ms - Date.now() - clockSkew) / 3600000; return h <= 0 ? 'overdue' : h < 1 ? Math.round(h * 60) + ' min' : h.toFixed(1) + ' h'; };
  function sheet2(k, body, title) {
    const on = (sel, ev, fn) => body.querySelectorAll(sel).forEach((b) => b.addEventListener(ev, () => fn(b)));
    if (k === 'refused') { const m = sheetArg || {}; title.textContent = `🚫 ${m.npc || 'Closed'}`; body.innerHTML = `<p class="npc-greet">“${esc(m.greet || 'Leave.')}”</p><p class="note">Your reputation is too low or you are wanted. Pay your fine to Guard Captain Rhea, do good deeds (defend the town, help travelers, finish quests) to earn back people's trust.</p>`; return; }
    if (k === 'law') {
      const sd = me.standing; title.textContent = '⚖️ Reputation & Law';
      const bar = (v) => `<div class="repbar"><i style="left:${50 + Math.min(0, v) / 20}%;width:${Math.abs(v) / 20}%;background:${v >= 0 ? '#6dffb0' : '#ff6b81'}"></i></div>`;
      body.innerHTML = `<div class="it"><span class="ic">${sd.karma >= 60 ? '😇' : sd.karma <= -200 ? '😈' : '🙂'}</span><div class="tx"><b style="color:${sd.titleColor}">${esc(sd.titleName)}</b><small>Karma ${sd.karma}</small>${bar(sd.karma)}</div></div>` +
        Object.entries(G.FACTIONS).map(([f, nm]) => `<div class="it sm"><span class="ic">${{ townsfolk: '🏘️', guards: '🛡️', merchants: '🪙', bandits: '☠️' }[f]}</span><div class="tx"><b>${nm}</b> <small>${sd.rep[f]}</small>${bar(sd.rep[f])}</div></div>`).join('') +
        `<div class="it ${sd.wanted ? 'danger' : ''}"><span class="ic">${sd.wanted ? '🚨' : '✅'}</span><div class="tx"><b>${sd.wanted ? `WANTED ${'★'.repeat(sd.wanted)}` : 'No bounty'}</b><small>${sd.wanted ? `Bounty ${sd.bounty} gold. Guards attack on sight. Lie low and it fades, pay it to Captain Rhea, or get caught (fine from carried gold, the rest in jail).` : 'Crimes only count when someone sees them.'}</small></div></div>
        <div class="it"><span class="ic">🏦</span><div class="tx"><b>Bank: ${sd.bank} gold</b><small>Banked gold can't be stolen, fined or dropped. Banker Lys, next to the guild.</small></div></div>
        <p class="note">Good deeds: defend raids, help lost travelers, quests, hunt bounties. Crimes: killing innocents or guards, killing players outside the Lawless Wilds, stealing, trespassing on land. NPC prices, greetings and service follow your standing; bandits leave outlaws alone.</p>`;
      return;
    }
    if (k === 'bank') {
      title.textContent = '🏦 Banker Lys'; const sd = me.standing; const m = sheetArg || {};
      body.innerHTML = (m.greet ? `<p class="npc-greet">“${esc(m.greet)}”</p>` : '') + `<div class="it"><span class="ic">🪙</span><div class="tx"><b>Carried: ${me.gold}</b><small>Can be stolen (5%), fined, or dropped in the Lawless Wilds.</small></div></div><div class="it"><span class="ic">🏦</span><div class="tx"><b>Banked: ${sd.bank}</b><small>Safe from thieves and fines.</small></div></div>
        <div class="row"><input id="bank-n" type="number" min="1" value="${Math.max(1, Math.floor(me.gold / 2))}" class="num"><button class="btn primary sm" data-dep>Deposit</button><button class="btn ghost sm" data-wd>Withdraw</button></div>`;
      on('[data-dep]', 'click', () => net({ t: 'bank', op: 'deposit', n: +$('bank-n').value })); on('[data-wd]', 'click', () => net({ t: 'bank', op: 'withdraw', n: +$('bank-n').value }));
      return;
    }
    if (k === 'bounty') {
      title.textContent = '⚖️ Bounty Board'; const m = bountyData || sheetArg || {}; const sd = me.standing;
      body.innerHTML = (m.greet ? `<p class="npc-greet">“${esc(m.greet)}” — Captain Rhea</p>` : '') + (sd.bounty ? `<div class="it danger"><span class="ic">🚨</span><div class="tx"><b>Your bounty: ${sd.bounty} gold</b><small>Pay it now and your record is clean.</small></div><button class="btn primary sm" data-fine ${me.gold >= sd.bounty ? '' : 'disabled'}>Pay ${sd.bounty}g</button></div>` : '') +
        ((m.list || []).filter((x) => !x.me).map((x) => `<div class="it"><span class="ic">🪧</span><div class="tx"><b>${esc(x.name)}</b> <b class="wanted">${'★'.repeat(x.wanted)}</b><small>Lv ${x.level} · ${x.bounty} gold · ${x.online ? (x.zone === 'forest' ? 'seen in the forest' : 'seen in town') : 'in hiding (offline)'}</small></div></div>`).join('') || '<p class="note">No wanted outlaws right now. Lumina is safe… for now.</p>') +
        '<p class="note">Defeat a wanted player anywhere to bring them in: you get the fine they pay plus a guard bonus (one claim per outlaw per day). Hunting bounties is never a crime.</p>';
      on('[data-fine]', 'click', () => net({ t: 'fine' }));
      return;
    }
    if (k === 'trade-invite') {
      title.textContent = '🤝 Trade request'; const ti = tradeInvite;
      body.innerHTML = ti ? `<div class="it ready"><span class="ic">🤝</span><div class="tx"><b>${esc(ti.name)}</b> wants to trade with you.</div></div><div class="row"><button class="btn primary" data-acc>Accept</button><button class="btn ghost" data-dec>Decline</button></div>` : '<p class="note">The request expired.</p>';
      on('[data-acc]', 'click', () => { net({ t: 'trade', op: 'accept', from: ti.from }); tradeInvite = null; });
      on('[data-dec]', 'click', () => { net({ t: 'trade', op: 'decline', from: ti.from }); tradeInvite = null; closeSheet(); });
      return;
    }
    if (k === 'trade') {
      const tr = trade; if (!tr) { body.innerHTML = '<p class="note">No trade open.</p>'; return; }
      title.textContent = `🤝 Trade with ${tr.with}`;
      const list = (o) => Object.entries(o.items || {}).map(([it, n]) => `<span class="chip">${itemName(it)} ×${n}</span>`).join('') + (o.gold ? `<span class="chip gold">🪙 ${o.gold}</span>` : '') || '<span class="muted">nothing yet</span>';
      const frozen = tr.stage === 'confirm';
      const mine = tr.mine || { items: {}, gold: 0 };
      const bagRows = Object.entries(me.bag).filter(([it, n]) => n > 0 && !G.ITEMS[it].key).map(([it, n]) => `<div class="it sm"><span class="ic">${icon(it)}</span><div class="tx"><b>${esc(G.ITEMS[it].name)}</b> <small>you have ${n} · offering ${mine.items[it] || 0}</small></div><button class="btn ghost sm" data-tadd="${it}" data-n="1" ${frozen ? 'disabled' : ''}>+1</button><button class="btn ghost sm" data-tadd="${it}" data-n="${n}" ${frozen ? 'disabled' : ''}>All</button>${mine.items[it] ? `<button class="btn ghost sm" data-trem="${it}" ${frozen ? 'disabled' : ''}>✕</button>` : ''}</div>`).join('');
      body.innerHTML = `<div class="trade-grid"><div class="tside ${tr.locked.me ? 'locked' : ''}"><h4>You offer ${tr.locked.me ? '🔒' : ''}${tr.confirmed.me ? ' ✅' : ''}</h4><div class="chips">${list(mine)}</div></div><div class="tside ${tr.locked.them ? 'locked' : ''}"><h4>${esc(tr.with)} offers ${tr.locked.them ? '🔒' : ''}${tr.confirmed.them ? ' ✅' : ''}</h4><div class="chips">${list(tr.theirs || {})}</div></div></div>
        <div class="row"><span>🪙 Gold</span><input id="tr-gold" type="number" min="0" max="${me.gold}" value="${mine.gold || 0}" class="num" ${frozen ? 'disabled' : ''}><button class="btn ghost sm" data-tgold ${frozen ? 'disabled' : ''}>Set</button></div>
        <div class="row">${frozen ? `<button class="btn primary" data-tconf ${tr.confirmed.me ? 'disabled' : ''}>✅ Confirm trade</button>` : `<button class="btn primary" data-tlock ${tr.locked.me ? 'disabled' : ''}>🔒 Lock offer</button>`}${tr.locked.me && !frozen ? '<button class="btn ghost sm" data-tunlock>Unlock</button>' : ''}<button class="btn ghost danger" data-tcancel>Cancel</button></div>
        <p class="note">${frozen ? 'Both offers are locked. Check them, then both confirm. Nothing changes hands until both confirm.' : 'Add items and gold, then lock. Any change unlocks both sides.'} In-game items and gold only.</p>${frozen ? '' : '<h4>Your bag</h4>' + bagRows}`;
      const send2 = (items, gold) => net({ t: 'trade', op: 'offer', offer: { items, gold } });
      on('[data-tadd]', 'click', (b) => { const items = { ...mine.items }; items[b.dataset.tadd] = Math.min(me.bag[b.dataset.tadd] || 0, (items[b.dataset.tadd] || 0) + +b.dataset.n); if (b.dataset.n !== '1') items[b.dataset.tadd] = +b.dataset.n; send2(items, mine.gold); });
      on('[data-trem]', 'click', (b) => { const items = { ...mine.items }; delete items[b.dataset.trem]; send2(items, mine.gold); });
      on('[data-tgold]', 'click', () => send2(mine.items, Math.max(0, Math.floor(+$('tr-gold').value || 0))));
      on('[data-tlock]', 'click', () => net({ t: 'trade', op: 'lock' })); on('[data-tunlock]', 'click', () => net({ t: 'trade', op: 'unlock' }));
      on('[data-tconf]', 'click', () => net({ t: 'trade', op: 'confirm' })); on('[data-tcancel]', 'click', () => net({ t: 'trade', op: 'cancel' }));
      return;
    }
    if (k === 'land') {
      title.textContent = '🌲 Outskirts Land'; const only = typeof sheetArg === 'string' ? sheetArg : null;
      const ownsOne = lands.some((l) => l.mineFlag);
      body.innerHTML = `<p class="note">Parcels in the Whispering Forest outskirts (south-west, down the trail). In-game gold only. Tax ${G.LAND.tax} gold per in-game day (1 real hour), prepay up to ${G.LAND.maxPrepayDays}; unpaid ${G.LAND.seizeDays} days and the town seizes it. One parcel each.</p>` + lands.filter((l) => !only || l.id === only).map((l) => {
        const pc = G.maps().forest.parcels.find((x) => x.id === l.id); let act = '';
        if (!l.ownerId) act = ownsOne ? '' : `<button class="btn primary sm" data-lbuy="${l.id}">Buy ${l.price + G.LAND.tax}g</button>`;
        else if (l.mineFlag) {
          act = `<div class="row"><select data-ld="${l.id}" class="num">${[1, 2, 3, 5, 7].map((d) => `<option value="${d}">${d} day${d > 1 ? 's' : ''} (${d * G.LAND.tax}g)</option>`).join('')}</select><button class="btn ghost sm" data-ltax="${l.id}">Pay tax</button></div>`;
          if (!l.building) act += Object.entries(G.LAND.buildings).map(([bk, B]) => `<button class="btn primary sm" data-lbuild="${l.id}" data-kind="${bk}" title="${esc(B.text)}">${B.icon} ${B.name} · ${B.gold}g + ${Object.entries(B.mats).map(([mm, n]) => n + icon(mm)).join(' ')}</button>`).join('');
          if (l.building === 'farm') act += `<button class="btn primary sm" data-lharv="${l.id}" ${l.harvestAt > Date.now() + clockSkew ? 'disabled' : ''}>🌾 Harvest${l.harvestAt > Date.now() + clockSkew ? ' in ' + hrsLeft(l.harvestAt) : ''}</button>`;
        }
        const status = !l.ownerId ? `For sale · ${l.price} gold` : l.mineFlag ? `Yours${l.building ? ` · ${G.LAND.buildings[l.building].icon} ${G.LAND.buildings[l.building].name}` : ' · empty'} · tax paid ${hrsLeft(l.taxUntil)}${l.taxStatus === 'overdue' ? ` · ⚠ ${l.overdueDays + 1} day(s) overdue` : ''}` : `${esc(l.ownerName)}'s${l.building ? ' ' + G.LAND.buildings[l.building].name : ' land'} (private: don't trespass)`;
        return `<div class="it ${l.mineFlag ? 'ready' : ''}"><span class="ic">${l.building ? G.LAND.buildings[l.building].icon : l.ownerId ? '🚧' : '🪧'}</span><div class="tx"><b>${esc(pc?.name || l.name)}</b><small>${status}</small><div class="acts">${act}</div></div></div>`;
      }).join('') + (only ? '<button class="btn ghost sm" data-lall>See all parcels</button>' : '') + `<p class="note">🪙 ${me.gold} gold · Cabin: ${esc(G.LAND.buildings.cabin.text)} Farm: ${esc(G.LAND.buildings.farm.text)} Workshop: ${esc(G.LAND.buildings.workshop.text)}</p>`;
      on('[data-lbuy]', 'click', (b) => net({ t: 'land', op: 'buy', id: b.dataset.lbuy }));
      on('[data-ltax]', 'click', (b) => net({ t: 'land', op: 'tax', id: b.dataset.ltax, days: +body.querySelector(`[data-ld="${b.dataset.ltax}"]`).value }));
      on('[data-lbuild]', 'click', (b) => net({ t: 'land', op: 'build', id: b.dataset.lbuild, kind: b.dataset.kind }));
      on('[data-lharv]', 'click', (b) => net({ t: 'land', op: 'harvest', id: b.dataset.lharv }));
      on('[data-lall]', 'click', () => { sheetArg = null; refreshSheet(); });
      return;
    }
    // market board / one stall
    const sd = shopsData; const shops = sd?.shops || [];
    const stallId = k === 'stall' ? sheetArg : null;
    if (k === 'stall') { const s0 = shops.find((x) => x.id === stallId); title.textContent = `🏪 ${s0?.title || MAPS.town.stalls.find((x) => x.id === stallId)?.name || 'Stall'}`; }
    else title.textContent = '📋 Lumina Market Board';
    if (!sd) { body.innerHTML = '<p class="note">Loading…</p>'; return; }
    const tab = sheetTab || (k === 'stall' && shops.find((x) => x.id === stallId)?.mine ? 'mine' : 'browse');
    const mineShop = shops.find((x) => x.mine);
    const damaged = townDamagedUntil > Date.now() + clockSkew;
    const listRows = (s) => s.listings.map((x) => `<div class="it sm"><span class="ic">${icon(x.item)}</span><div class="tx"><b>${esc(G.ITEMS[x.item]?.name)}</b> ×${x.qty}<small>${x.price} gold each${k === 'market' ? ` · ${esc(s.title || s.name)}` : ''}</small></div>${s.mine ? '' : `<button class="btn ghost sm" data-sbuy="${s.id}" data-item="${x.item}" data-n="1" ${s.open && me.gold >= x.price ? '' : 'disabled'}>Buy 1</button>${x.qty > 1 ? `<button class="btn primary sm" data-sbuy="${s.id}" data-item="${x.item}" data-n="${Math.min(x.qty, 5)}" ${s.open && me.gold >= x.price * Math.min(x.qty, 5) ? '' : 'disabled'}>×${Math.min(x.qty, 5)}</button>` : ''}`}</div>`).join('');
    let html = `<div class="tabs"><button data-stab="browse" class="${tab === 'browse' ? 'on' : ''}">${k === 'stall' ? 'Goods' : 'All listings'}</button><button data-stab="mine" class="${tab === 'mine' ? 'on' : ''}">My shop</button>${sd.claims.length ? `<button data-stab="claims" class="${tab === 'claims' ? 'on' : ''}">Claims (${sd.claims.length})</button>` : ''}</div>`;
    if (damaged) html += `<p class="note warn">🔥 The town was damaged in a raid: player shops are closed until repairs finish.</p>`;
    if (tab === 'browse') {
      const list = k === 'stall' ? shops.filter((x) => x.id === stallId) : shops.filter((x) => x.owned);
      if (k === 'stall') { const s0 = list[0]; if (s0 && !s0.owned) html += `<div class="it ready"><span class="ic">🪧</span><div class="tx"><b>${esc(s0.name)} is for sale</b><small>${s0.price} gold + ${G.SHOPS.upkeep}g first day's upkeep. Stock it from your bag; an NPC clerk sells while you're offline.</small></div><button class="btn primary sm" data-sbuystall="${s0.id}" ${mineShop ? 'disabled' : ''}>Buy</button></div>`; }
      html += list.map((s) => `<div class="shop-h"><b>${esc(s.title || s.name)}</b> <small>${esc(s.ownerName || '')} · ${s.open ? '<span class="ok">Open</span>' : `<span class="no">${esc(s.why || 'Closed')}</span>`}</small></div>` + (listRows(s) || '<p class="note">Empty shelves.</p>')).join('') || '<p class="note">No player shops yet. Buy a stall on Market Row (north-east of the plaza)!</p>';
      if (k === 'market') html += `<p class="note">Stalls for sale: ${shops.filter((x) => !x.owned).map((x) => `${esc(x.name)} (${x.price}g)`).join(', ') || 'none'}.</p>`;
    } else if (tab === 'mine') {
      if (!mineShop) html += `<p class="note">You don't own a shop. Stalls for sale: ${shops.filter((x) => !x.owned).map((x) => `<button class="btn ghost sm" data-sbuystall="${x.id}">${esc(x.name)} · ${x.price}g</button>`).join(' ') || 'none'}</p>`;
      else {
        const s = mineShop;
        html += `<div class="it ready"><span class="ic">🏪</span><div class="tx"><b>${esc(s.title)}</b><small>${esc(s.name)} · ${s.open ? 'Open' : esc(s.why || 'Closed')} · upkeep paid ${hrsLeft(s.upkeepUntil)}${s.overdueDays ? ' · ⚠ overdue' : ''}</small></div></div>
          <div class="row"><input id="sh-title" maxlength="24" value="${esc(s.title)}" class="txt"><button class="btn ghost sm" data-sren>Rename</button></div>
          <div class="row"><b>Till: ${s.till} gold</b><button class="btn primary sm" data-scol ${s.till ? '' : 'disabled'}>Collect</button><select id="sh-days" class="num">${[1, 2, 3, 5, 7].map((d) => `<option value="${d}">${d}d (${d * G.SHOPS.upkeep}g)</option>`).join('')}</select><button class="btn ghost sm" data-supk>Pay upkeep</button></div>
          <h4>On the shelves (${s.listings.length}/${G.SHOPS.maxListings})</h4>` + (s.listings.map((x) => `<div class="it sm"><span class="ic">${icon(x.item)}</span><div class="tx"><b>${esc(G.ITEMS[x.item].name)}</b> ×${x.qty}<small>${x.price}g each</small></div><input class="num sm" type="number" min="1" value="${x.price}" data-rp="${x.item}"><button class="btn ghost sm" data-srep="${x.item}">Price</button><button class="btn ghost sm" data-sun="${x.item}">Take back</button></div>`).join('') || '<p class="note">Nothing on the shelves.</p>') +
          `<h4>Stock from your bag</h4>` + (Object.entries(me.bag).filter(([it, n]) => n > 0 && !G.ITEMS[it].key).map(([it, n]) => `<div class="it sm"><span class="ic">${icon(it)}</span><div class="tx"><b>${esc(G.ITEMS[it].name)}</b> <small>×${n} · NPC buys at ${G.ITEMS[it].sell || 0}g</small></div><input class="num sm" type="number" min="1" max="${n}" value="${n}" data-sq="${it}"><input class="num sm" type="number" min="1" value="${Math.max(1, Math.round((G.ITEMS[it].sell || 2) * 1.6))}" data-sp="${it}"><button class="btn primary sm" data-sstock="${it}">Stock</button></div>`).join('') || '<p class="note">Your bag is empty.</p>') +
          `<h4>Sales log</h4>` + ((sd.sales || []).map((x) => `<div class="log">${ago(x.at)} · <b>${esc(x.buyer)}</b> bought ${x.qty} ${itemName(x.item)} · +${x.total}g</div>`).join('') || '<p class="note">No sales yet.</p>');
      }
    } else if (tab === 'claims') {
      html += sd.claims.map((c) => `<div class="it sm"><span class="ic">${c.item ? icon(c.item) : '🪙'}</span><div class="tx"><b>${c.item ? `${esc(G.ITEMS[c.item]?.name)} ×${c.qty}` : `${c.gold} gold`}</b><small>${esc(c.reason)}</small></div>${c.item || c.gold ? `<button class="btn primary sm" data-sclaim="${c.id}">Collect</button>` : ''}</div>`).join('');
    }
    html += `<p class="note">🪙 ${me.gold} gold · Shops: ${G.SHOPS.upkeep}g upkeep per in-game day, unpaid ${G.SHOPS.seizeDays} days → repossessed (stock waits here as a claim). Visit the stall or this board to buy.</p>`;
    body.innerHTML = html;
    on('[data-stab]', 'click', (b) => { sheetTab = b.dataset.stab; refreshSheet(); });
    const id = mineShop?.id;
    on('[data-sbuy]', 'click', (b) => net({ t: 'shop', op: 'buy', id: b.dataset.sbuy, item: b.dataset.item, n: +b.dataset.n }));
    on('[data-sbuystall]', 'click', (b) => net({ t: 'shop', op: 'buy-stall', id: b.dataset.sbuystall }));
    on('[data-sren]', 'click', () => net({ t: 'shop', op: 'rename', id, title: $('sh-title').value }));
    on('[data-scol]', 'click', () => net({ t: 'shop', op: 'collect', id }));
    on('[data-supk]', 'click', () => net({ t: 'shop', op: 'upkeep', id, days: +$('sh-days').value }));
    on('[data-srep]', 'click', (b) => net({ t: 'shop', op: 'reprice', id, item: b.dataset.srep, price: +body.querySelector(`[data-rp="${b.dataset.srep}"]`).value }));
    on('[data-sun]', 'click', (b) => net({ t: 'shop', op: 'unstock', id, item: b.dataset.sun }));
    on('[data-sstock]', 'click', (b) => net({ t: 'shop', op: 'stock', id, item: b.dataset.sstock, n: +body.querySelector(`[data-sq="${b.dataset.sstock}"]`).value, price: +body.querySelector(`[data-sp="${b.dataset.sstock}"]`).value }));
    on('[data-sclaim]', 'click', (b) => net({ t: 'shop', op: 'claim', claim: +b.dataset.sclaim }));
  }
  function playerMenu(e) {
    openSheet('player'); $('sheet-title').textContent = `${e.name}`;
    const t = TITLE[e.title]; const lawless = map && G.PVP_ZONES.some((z) => z.zone === map.id && e.rx >= z.x0 && e.rx < z.x1);
    $('sheet-body').innerHTML = `<div class="it"><span class="ic">🙂</span><div class="tx"><b>${esc(e.name)}</b><small>Lv ${e.lvl} · Rank ${esc(e.rank)}${t ? ` · <span style="color:${t.color}">${esc(t.name)}</span>` : ''}${e.wanted ? ` · <b class="wanted">${'★'.repeat(e.wanted)} WANTED</b>` : ''}</small></div></div>
      <button class="btn primary" data-inv>👥 Invite to party</button><button class="btn primary" data-trade>🤝 Trade</button>
      <button class="btn ghost" data-pick>🫳 Pickpocket</button><button class="btn ghost danger" data-atk>⚔️ Attack</button>
      <p class="note">${e.wanted ? 'Wanted: bring them in for the bounty — no crime.' : lawless ? 'Lawless Wilds: fighting here is not a crime.' : 'Attacking or robbing an innocent player is a crime if anyone sees it.'} Pickpocketing takes a little carried gold, never banked gold.</p>`;
    const b = $('sheet-body');
    b.querySelector('[data-inv]').addEventListener('click', () => { net({ t: 'party-invite', id: e.id }); closeSheet(); });
    b.querySelector('[data-trade]').addEventListener('click', () => { net({ t: 'trade', op: 'request', id: e.id }); closeSheet(); });
    b.querySelector('[data-pick]').addEventListener('click', () => { closeSheet(); walkThen(e.rx, e.ry, 1.2, () => net({ t: 'steal', id: e.id })); });
    b.querySelector('[data-atk]').addEventListener('click', () => { target = e.id; closeSheet(); cast(0); });
  }
  function npcMenu(e) {
    openSheet('npc'); $('sheet-title').textContent = e.guard ? '🛡 Town Guard' : `🙂 ${e.name}`;
    const lines = e.guard ? ['Keep the peace, citizen.', 'Move along.', 'Crime doesn\'t pay in Lumina.'] : ['Lovely weather today!', 'Did you hear about the bandits on the road?', 'Mind your purse near the market…', 'The guild has work if you want it.'];
    const sd = me?.standing; const scared = sd && (sd.wanted >= 2 || sd.karma <= -200); const hero = sd && sd.karma >= 200;
    const say = scared ? (e.guard ? 'I know your face from the posters…' : 'P-please, don\'t hurt me!') : hero ? (e.guard ? 'An honor, hero.' : 'It\'s the hero! Thank you for protecting us!') : lines[Math.floor(Math.random() * lines.length)];
    $('sheet-body').innerHTML = `<p class="npc-greet">“${esc(say)}”</p>${e.guard ? '' : '<button class="btn ghost" data-pick>🫳 Pickpocket</button>'}<button class="btn ghost danger" data-atk>⚔️ Attack (crime)</button><p class="note">Crimes seen by anyone (townsfolk, guards or players with a clear view) put a bounty on you and the guards will hunt you. Unseen crimes still cost a little karma.</p>`;
    const b = $('sheet-body');
    b.querySelector('[data-pick]')?.addEventListener('click', () => { closeSheet(); walkThen(e.rx, e.ry, 1.1, () => net({ t: 'steal', id: e.id })); });
    b.querySelector('[data-atk]').addEventListener('click', () => { target = e.id; closeSheet(); cast(0); });
  }

  // expose a little for tests
  window.__isekai = { dayPhase: undefined, get me() { return me; }, get joy() { return joy; }, get ents() { return ents; }, get pred() { return pred; }, net, openSheet, fx, get map() { return map; }, playerMenu, npcMenu, emit, toast };
  boot();
})();
