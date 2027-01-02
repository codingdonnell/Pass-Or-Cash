// Aethelgard: Reborn — the Demon Lord arc in the 3D client.
// Act 1 foreshadowing (lore notes, the Hollow Warden's dying words, the Sigil vision), Act 2 Chapter 1 "The Starless Whisper"
// (path intros, the Regent's courier, the demon envoy, the Blighted Grove and Nyx the Beastcaller), corrupted monsters
// (cleanse with Purifying Dew / Soul Naming / Dread Aura → tame, or hunt), demon shrines, blood-moon raids on the town you
// protect, and the Herald hunt director. Rules and state live in systems.js (pure, tested in node); data in content.js.
import * as THREE from 'three';
import { makeAnimal } from './actors.js';

const C = window.AethContent, SY = window.AethSystems, R = window.AethRules;
const W = C.WORLD;
const tmp = new THREE.Vector3();
const PURPLE = 0x8a3aff, CYAN = 0x59d6ff;

let decalTex = null;
function radialTex() {
  if (decalTex) return decalTex; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 160; i++) { const a = Math.random() * 6.28, r = Math.random() * 60; g.fillStyle = `rgba(0,0,0,${Math.random() * 0.35})`; g.fillRect(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2 + Math.random() * 4, 2 + Math.random() * 4); }
  decalTex = new THREE.CanvasTexture(c); decalTex.colorSpace = THREE.SRGBColorSpace; return decalTex;
}
function muralTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, 256); bg.addColorStop(0, '#0b0620'); bg.addColorStop(1, '#1d0b2e'); g.fillStyle = bg; g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 220; i++) { g.fillStyle = `rgba(230,220,255,${0.3 + Math.random() * 0.7})`; const s = Math.random() < 0.1 ? 3 : 1.5; g.fillRect(Math.random() * 512, Math.random() * 256, s, s); }
  g.strokeStyle = 'rgba(190,150,255,.85)'; g.lineWidth = 2;
  for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(330, 90); g.quadraticCurveTo(250 - i * 12, 120 + i * 10, 140, 190); g.stroke(); }
  g.fillStyle = '#000'; g.beginPath(); g.arc(330, 90, 30, 0, 6.28); g.fill(); g.strokeStyle = '#b07bff'; g.lineWidth = 3; g.beginPath(); g.arc(330, 90, 34, 0, 6.28); g.stroke();
  g.fillStyle = '#ffd36b'; g.beginPath(); g.moveTo(140, 160); g.lineTo(150, 200); g.lineTo(130, 200); g.fill(); g.beginPath(); g.arc(140, 170, 10, 0, 6.28); g.strokeStyle = '#ffd36b'; g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Demon {
  constructor(game) { this.g = game; this.group = new THREE.Group(); this.wave = []; this.nextWaveT = 0; this.moteT = 0; this.allies = []; }
  get S() { return this.g.S; }
  get D() { return SY.demon(this.g.S); }

  // ---------------- world building (called once at boot, after World.build) ----------------
  build() {
    const w = this.g.world; w.group.add(this.group);
    this.barkMat = new THREE.MeshStandardMaterial({ color: 0x2a2026, roughness: 0.95 });
    this.blightMat = new THREE.MeshStandardMaterial({ color: 0x3a1a4a, roughness: 0.8, emissive: 0x1a0430, emissiveIntensity: 0.6 });
    this.stoneMat = new THREE.MeshStandardMaterial({ color: 0x2b2633, roughness: 0.7, metalness: 0.1 });
    this.crystalMat = new THREE.MeshStandardMaterial({ color: 0x1a0828, emissive: 0x6a22e0, emissiveIntensity: 1.15, roughness: 0.2, metalness: 0.2 });
    this.thornMat = new THREE.MeshStandardMaterial({ color: 0x140a18, roughness: 0.6 });
    this.buildGrove();
    for (const [id, sh] of Object.entries(C.SHRINES)) this.buildShrine(id, sh);
    this.buildLore();
    w.batchStatic(this.group);
  }
  // a terrain-hugging glow decal
  decal(x, z, r, color, opacity = 0.75, parent = this.group) {
    const geo = new THREE.RingGeometry(0.01, r, 40, 10).rotateX(-Math.PI / 2); const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, this.g.world.ground(x + p.getX(i), z + p.getZ(i)) + 0.12);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: radialTex(), color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.position.set(x, 0, z); m.userData.keep = true; m.renderOrder = 2; parent.add(m); return m;
  }
  blight(o) { o.traverse((m) => { if (!m.isMesh) return; const c = m.material.color || new THREE.Color(1, 1, 1); m.material = c.g > c.r * 1.05 ? this.blightMat : this.barkMat; }); }
  crystal(x, z, h, parent = this.group, keep = false) {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), this.crystalMat); m.scale.set(1, h / 0.9, 1);
    m.position.set(x, this.g.world.ground(x, z) + h * 0.4, z); m.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * 6, (Math.random() - 0.5) * 0.5); m.userData.keep = keep; parent.add(m); return m;
  }
  buildGrove() {
    const { x, z, r } = C.GROVE, w = this.g.world, g = this.group;
    this.decal(x, z, r + 8, 0x2a0a40, 0.85);
    const trees = ['PineTree_3', 'CommonTree_2', 'PineTree_1', 'Willow_2'];
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2 + (i % 3) * 0.11, rr = r + 1 + (i % 2) * 5, tx = x + Math.cos(a) * rr, tz = z + Math.sin(a) * rr;
      const t = w.place(trees[i % 4], tx, tz, { fit: { h: 8 + (i % 4) * 1.8 }, rot: a * 3, collide: null, parent: g }); this.blight(t); t.rotation.z = (Math.random() - 0.5) * 0.25;
      w.col.circle(tx, tz, 0.6, 'tree');
    }
    // thorn circle + crystal clusters + bones
    for (let i = 0; i < 46; i++) {
      const a = i / 46 * Math.PI * 2, rr = r - 1 + Math.random() * 2.5, tx = x + Math.cos(a) * rr, tz = z + Math.sin(a) * rr, h = 1.2 + Math.random() * 2.2;
      const th = new THREE.Mesh(new THREE.ConeGeometry(0.12 + Math.random() * 0.1, h, 5), this.thornMat); th.position.set(tx, w.ground(tx, tz) + h / 2 - 0.1, tz); th.rotation.set((Math.random() - 0.5) * 0.9, 0, (Math.random() - 0.5) * 0.9); g.add(th);
    }
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28 + 0.3, rr = 7 + (i % 3) * 4; for (let k = 0; k < 3; k++) this.crystal(x + Math.cos(a) * rr + (k - 1) * 0.6, z + Math.sin(a) * rr + (k % 2) * 0.5, 1.2 + Math.random() * 1.8); }
    for (const [dx, dz] of [[-5, 3], [6, -4], [3, 7], [-8, -6]]) w.place('Skull', x + dx, z + dz, { fit: 0.7, collide: null, parent: g, rot: Math.random() * 6 });
    for (const [dx, dz] of [[-12, 10], [13, 8], [-10, -13]]) { const rk = w.place('Rock_Moss_5', x + dx, z + dz, { fit: 3, parent: g, collide: 'circle' }); this.blight(rk); }
    // the Beastcaller's altar: a pedestal and a slowly turning heart-crystal (animated, kept out of the batch)
    w.place('Pedestal', x, z - 4, { fit: 2.2, parent: g, collide: 'circle' });
    const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), this.crystalMat); const hy = w.ground(x, z - 4) + 3.2; heart.position.set(x, hy, z - 4); heart.userData.keep = true; g.add(heart);
    w.anim.push((dt, t) => { heart.rotation.y += dt * 0.8; heart.position.y = hy + Math.sin(t * 1.5) * 0.25; });
    this.groveHeart = heart;
  }
  buildShrine(id, sh) {
    const w = this.g.world, g = this.group, { x, z } = sh;
    this.decal(x, z, 7, 0x3a0a1a, 0.8);
    for (const s of [-1, 1]) { const c = w.place('Column', x + s * 2.4, z, { fit: { h: 4.6 }, parent: g, collide: 'circle' }); c.traverse((m) => { if (m.isMesh) m.material = this.stoneMat; }); }
    w.place('Pedestal', x, z, { fit: 1.6, parent: g, collide: 'circle' });
    for (const [dx, dz] of [[1.2, 1.5], [-1.4, 1.2]]) w.place('Skull', x + dx, z + dz, { fit: 0.5, collide: null, parent: g, rot: Math.random() * 6 });
    const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), new THREE.MeshStandardMaterial({ color: 0x300010, emissive: 0xff2a5a, emissiveIntensity: 1.6, roughness: 0.3 }));
    const y = w.ground(x, z) + 2.4; cr.position.set(x, y, z); cr.userData.keep = true; g.add(cr);
    w.anim.push((dt, t) => { cr.rotation.y -= dt; cr.position.y = y + Math.sin(t * 2 + x) * 0.18; });
    w.addInteract({ id, label: 'Shrine · ' + sh.name.replace(/^Shrine of the |^Shrine of /, ''), x, z: z + 1.6, r: 3, kind: 'shrine' });
  }
  buildLore() {
    const w = this.g.world, T = 6, ox = W.dungeon.x, oz = W.dungeon.z;
    const bookMat = new THREE.MeshStandardMaterial({ color: 0x3a2414, roughness: 0.8 }), pageMat = new THREE.MeshStandardMaterial({ color: 0xf0e6cc, emissive: 0xffe0a0, emissiveIntensity: 0.6 });
    const book = (x, y, z, parent) => { const b = new THREE.Group(); const cover = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.46), bookMat); const pages = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.07, 0.42), pageMat); pages.position.y = 0.06; b.add(cover, pages); b.position.set(x, y, z); b.rotation.y = 0.4; parent.add(b); return b; };
    for (const n of C.LORE_NOTES) {
      if (n.where === 'dungeon' && n.id === 'rift_mural') {
        const x = ox + n.i * T + T / 2, zWall = oz + n.j * T + 0.7;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.5), new THREE.MeshStandardMaterial({ map: muralTex(), emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0.0, roughness: 0.9 }));
        m.material.emissive = new THREE.Color(0x221040); m.position.set(x, 3.2, zWall); w.dungeonGroup.add(m); m.userData.keep = true;
        w.addInteract({ id: 'lore_' + n.id, note: n.id, label: n.label, x, z: zWall + 2.2, r: 2.6, kind: 'lore', dungeon: true });
        continue;
      }
      let x, z, parent = this.group, y0 = null;
      if (n.where === 'town') { x = n.x; z = n.z; }
      else if (n.where === 'ruin') { x = W.ruin.x + n.dx; z = W.ruin.z + n.dz; }
      else { x = ox + n.i * T + T / 2; z = oz + n.j * T + T / 2; parent = w.dungeonGroup; y0 = 0; }
      const ped = w.place('Pedestal', x, z, { fit: 1.1, parent, collide: 'circle', y: y0 });
      const top = new THREE.Box3().setFromObject(ped).max.y; const bk = book(x, top + 0.05, z, parent); bk.userData.keep = true;
      w.addInteract({ id: 'lore_' + n.id, note: n.id, label: n.label, x, z, r: 2.4, kind: 'lore', dungeon: n.where === 'dungeon' });
    }
  }

  // ---------------- story beats ----------------
  // Sequence of cards in the fade overlay; unlocks the cutscene's codex entries.
  async cutscene(id) {
    const cs = C.CUTSCENES[id]; if (!cs) return; const S = this.S;
    for (const c of cs.codex || []) SY.unlockCodex(S, c);
    // wait for reward popups (quest complete / loot) to be collected first
    for (let i = 0; i < 2400 && document.querySelector('.uik-modal'); i++) await new Promise((r) => setTimeout(r, 250));
    this.g.input.releaseAll(); document.querySelector('#fade').classList.add('starless');
    for (const [title, text] of cs.lines) { if (this.g.mode !== 'play') break; await this.g.ui.fade(title, text, cs.kicker); }
    document.querySelector('#fade').classList.remove('starless');
  }
  onWardenDefeated() { setTimeout(() => this.cutscene('warden_death'), 2800); } // after the level-up band
  onSigil() { if (!this.D.codex.includes('sigil_vision')) this.cutscene('sigil_vision'); }
  // Act 2 starts once an Act 1 ending is chosen (and on load for saves that already have one).
  startAct2(announce = true) {
    const q = SY.startAct2(this.S); if (!q) return null;
    this.g.refreshNpcs();
    if (announce) { this.g.banner('Act 2 — The Starless Whisper', 'gold'); this.g.ui.toast('New quest: ' + C.QUESTS[q].name, 'gold'); this.cutscene('act2_start'); }
    return q;
  }
  onQuestResults(res) {
    for (const r of res || []) {
      if (r.advanced === 'q_whisper' && r.stage === 3) this.spawnNyx(true);
      if (r.advanced === 'q_whisper' && r.stage === 1) this.spawnGrove();
      if (r.advanced === 'q_a2_accord' && r.stage === 1) this.spawnCourier();
      if (r.name && r.next === 'q_whisper') { this.g.banner('The Regent\'s pact is exposed. New quest: The Starless Whisper', 'gold'); }
      if (r.id === 'q_whisper') setTimeout(() => this.cutscene('vaelgrim_reveal'), 600);
    }
  }
  readLore(it) {
    const S = this.S; const e = C.CODEX[it.note]; if (!e) return;
    const fresh = SY.unlockCodex(S, it.note); if (it.note === 'registry' || it.note === 'watch_page') SY.unlockCodex(S, 'first_reborn');
    this.g.ui.panel('📜 ' + e.title, `<p style="line-height:1.6">${e.text}</p><p style="font-size:12px;color:var(--uik-muted)">${fresh ? 'Added to your Codex (Tab → 📜 Codex).' : 'In your Codex.'}</p>`);
    if (fresh) window.UIKit?.sfx('ready');
  }
  shrine(it) {
    const S = this.S, sh = C.SHRINES[it.id]; const ready = SY.shrineReady(S, it.id);
    const who = Object.keys(sh.aff).map((n) => C.NPCS[n].name.replace(/^(Captain|Envoy) /, '').split(' ')[0]).join(', ');
    this.g.ui.panel('🕯️ ' + sh.name, `<p>A shrine to the Starless King. Cold light pulses in the crystal, and a voice like distant stars offers <b>${sh.buffName}</b>: ${sh.text}</p>
      <p style="font-size:13px">Price: <b style="color:#ff7a9a">karma ${sh.karma}</b> · ${who} will trust you less.</p>
      ${SY.buffActive(S, sh.buff) ? '<p><b>Its power already burns in you.</b></p>' : ''}
      <button class="uik-btn primary" id="shrine-accept" ${ready ? '' : 'disabled'}>${ready ? 'Accept the power' : 'The shrine is silent for now'}</button> <button class="uik-btn" id="shrine-no">Walk away</button>`, (b) => {
      b.querySelector('#shrine-no').onclick = () => this.g.ui.closeOverlays();
      b.querySelector('#shrine-accept').onclick = () => { const r = SY.useShrine(S, it.id); this.g.ui.closeOverlays(); if (!r.ok) return this.g.ui.toast(r.why, 'bad');
        this.g.fx.burst(this.g.player.actor.pos.clone().setY(this.g.player.actor.pos.y + 1.2), 0xff2a5a, 40, 4, 0.5, 0.9); this.g.banner(`${sh.buffName}: ${sh.text} (karma ${sh.karma})`, 'bad'); window.UIKit?.sfx('skill'); this.g.save(); };
    });
  }

  // ---------------- spawns ----------------
  alive(id) { const d = this.D.dead || {}; return d[id] == null || d[id] < this.S.world.day; }
  markDead(e) { if (e.demonId) { const d = this.D; (d.dead = d.dead || {})[e.demonId] = this.S.world.day; } }
  spawn(type, x, z, o = {}) { const e = this.g.combat.spawn(type, new THREE.Vector3(x, 0, z), o); if (o.demonId) e.demonId = o.demonId; if (o.killKind) e.killKind = o.killKind; if (o.faction !== undefined) e.faction = o.faction; if (o.corrupt) this.corruptFx(e); else if (e.def.demon) this.corruptFx(e, 0xff3a2a); return e; }
  spawnWorld() {
    const S = this.S, q = S.quests;
    if (q.q_a2_accord && !q.q_a2_accord.done && q.q_a2_accord.stage === 1) this.spawnCourier();
    if (S.flags.regent_pact) for (const [i, [x, z]] of [[70, -100], [58, -86], [110, -40]].entries()) if (this.alive('cw' + i)) this.spawn(i === 2 ? 'spider' : 'wolf', x, z, { corrupt: true, demonId: 'cw' + i });
    this.spawnGrove();
    if (this.D.bm?.active) this.g.engine.bloodTarget = 1;
    this.renderAlliance();
  }
  spawnGrove() {
    const wq = this.S.quests.q_whisper; if (!wq || wq.done || wq.stage < 1 || this.D.heralds.nyx === 'slain' || this.g.player.inDungeon) return;
    const { x, z } = C.GROVE;
    if (wq.stage <= 2) [[8, 6, 'wolf'], [-9, 4, 'wolf'], [2, -10, 'wolf'], [-4, 11, 'spider']].forEach(([dx, dz, t], i) => { const id = 'gp' + i; if (this.alive(id) && !this.g.combat.enemies.some((e) => e.demonId === id && !e.dead)) this.spawn(t, x + dx, z + dz, { corrupt: true, demonId: id }); });
    if (wq.stage >= 3) this.spawnNyx(false);
  }
  spawnCourier() {
    if (this.g.combat.enemies.some((e) => e.killKind === 'courier')) return; const r = W.ruin;
    const c = this.spawn('royal', r.x + 4, r.z + 6, { name: 'Regent\'s Courier', tint: '#6a2aa0', killKind: 'courier', faction: 'starless', hpMul: 1.3 });
    for (const [dx, dz] of [[-3, 8], [7, 3]]) this.spawn('royal', r.x + dx, r.z + dz, { name: 'Pact-sworn Guard', tint: '#3a1a5a', faction: 'starless' });
    return c;
  }
  spawnNyx(intro) {
    if (this.nyx && !this.nyx.dead && this.nyx.deathT == null) return this.nyx;
    if (this.g.player.inDungeon) return null;
    const { x, z } = C.GROVE; const e = this.spawn('nyx', x, z - 2, { id: 'nyx' }); e.thralls = []; this.nyx = e;
    const sh = new THREE.Mesh(new THREE.SphereGeometry(1.7, 24, 16), new THREE.MeshBasicMaterial({ color: 0xb04dff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
    sh.position.y = 1.3; sh.visible = false; e.actor.root.add(sh); e.shieldMesh = sh;
    if (intro) { this.cutscene('nyx_intro'); this.g.banner('Nyx the Beastcaller emerges from the dead pines!', 'bad'); }
    return e;
  }
  // purple-black aura: emissive + a ground ring that follows the beast
  corruptFx(e, color = PURPLE) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 1.15, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.y = 0.06; ring.scale.setScalar(Math.max(0.8, e.def.h)); e.actor.root.add(ring); e.aura = ring;
  }
  around(type, n, d, o = {}) { const p = this.g.player.actor.pos; const out = []; for (let i = 0; i < n; i++) { const a = Math.random() * 6.28; const e = this.spawn(type, p.x + Math.cos(a) * d, p.z + Math.sin(a) * d, o); e.state = 'chase'; e.event = true; out.push(e); } return out; }

  // ---------------- corruption: cleanse → tame, or hunt ----------------
  canCleanse(e, thr) { return !!(e && e.corrupt && !e.cleansed && e.def.beast && !e.dead && e.deathT == null && e.hp / e.maxHp < thr); }
  cleanseEnemy(e, how = 'dew') {
    const g = this.g; e.corrupt = false; e.cleansed = true; e.cleansedT = 150; e.hostile = false; e.state = 'idle'; e.faction = null; e.pact = false; e.thrall = false;
    e.name = 'Cleansed ' + (C.SPECIES[e.def.beast]?.name || e.def.name); e.home.copy(e.pos);
    if (e.aura) { e.aura.material.color.set(CYAN); e.aura.material.opacity = 0.35; }
    for (const m of e.actor.meshes) if (m.material.emissive) { m.material.emissive.set(0x1a6a8a); m.material.emissiveIntensity = 0.25; m.material.userData.ei = 0.25; m.material.userData.e0 = m.material.emissive.clone(); }
    g.fx.burst(e.pos.clone().setY(e.pos.y + e.def.h * 0.6), CYAN, 40, 4, 0.5, 0.9); g.numbers.add(e.pos.clone().setY(e.pos.y + e.def.h + 0.4), 'Cleansed!', 'heal');
    g.ui.toast(`${e.name}: the starlight leaves its eyes${how === 'soul' ? '' : ' — walk up and tame it, or let it go'}`, 'gold'); window.UIKit?.sfx('heal');
    g.onQuestResults(SY.cleanse(this.S));
  }
  useDew() {
    const g = this.g, S = this.S, thr = SY.dewThreshold(S);
    const e = g.combat.nearestEnemy(g.player.actor.pos, 7, false, (x) => x.corrupt && !x.cleansed && x.def.beast);
    if (!e) { g.ui.toast('Use the Dew near a corrupted beast.', 'info'); return false; }
    if (e.hp / e.maxHp >= thr) { g.ui.toast(`Weaken the ${e.name} below ${Math.round(thr * 100)}% health first.`, 'bad'); return false; }
    SY.take(S, 'p_purify'); this.cleanseEnemy(e, 'dew'); return true;
  }
  dreadCleanse() { const g = this.g; const thr = Math.min(0.3, SY.cleanseThreshold(this.S)); for (const e of g.combat.enemies) if (this.canCleanse(e, has(this.S, 'charm_heart') ? 0.4 : thr) && e.pos.distanceTo(g.player.actor.pos) < 12) { this.cleanseEnemy(e, 'dread'); g.ui.toast('Dread Aura breaks the Herald\'s hold through fear', 'info'); } }
  tame(e) {
    const g = this.g, S = this.S; if (!e || !e.cleansed || e.dead) return;
    const c = SY.tameCleansed(S, e.def.beast); if (!c) return;
    e.deathT = 0.01; e.remove(); e.dead = true; g.fx.burst(e.pos.clone().setY(e.pos.y + 1), CYAN, 30, 3, 0.4);
    g.refreshCompanion(); g.banner(`The cleansed ${C.SPECIES[c.species].name} joins you!`, 'gold'); g.ui.askName(c); g.save();
  }
  onKill(e) {
    this.markDead(e);
    if (e.corrupt) { this.g.onQuestResults(SY.huntCorrupt(this.S)); this.g.combat.dropLoot(e.pos, [['m_ichor', 1]]); }
    if (e.type === 'nyx') this.onNyxDefeated(e);
    if (e.bm) this.checkWave();
  }
  findInteract(p, bd) {
    let best = null;
    for (const e of this.g.combat.enemies) { if (!e.cleansed || e.dead || e.deathT != null) continue; const d = e.pos.distanceTo(p); if (d < 3.2 && d < bd) { bd = d; best = { kind: 'tame', e, label: 'Tame · ' + e.name }; } }
    return best;
  }

  // ---------------- Nyx the Beastcaller ----------------
  summon(e, n, type) { const out = []; for (let i = 0; i < n; i++) { const a = Math.random() * 6.28; const t = this.spawn(type, e.pos.x + Math.cos(a) * 5, e.pos.z + Math.sin(a) * 5, { corrupt: true, name: 'Thrall ' + (type === 'wolf' ? 'Wolf' : 'Spider') }); t.thrall = true; t.state = 'chase'; e.thralls.push(t); out.push(t); this.g.fx.burst(t.pos.clone().setY(t.pos.y + 0.5), PURPLE, 20, 3, 0.4); } return out; }
  nyxTick(e, dt) {
    const g = this.g, f = e.hp / e.maxHp;
    e.thralls = (e.thralls || []).filter((t) => !t.dead && t.deathT == null && !t.cleansed);
    e.shield = e.phase >= 2 && !e.veilBroken && e.thralls.length > 0; if (e.shieldMesh) { e.shieldMesh.visible = e.shield; e.shieldMesh.rotation.y += dt; }
    if (e.state !== 'chase' && e.state !== 'attack') return;
    if (!e.phase) { e.phase = 1; e.callT = 2; }
    if (e.phase === 1 && f < 0.66) { e.phase = 2; this.nyxPhase2(e); }
    else if (e.phase === 2 && f < 0.33) { e.phase = 3; e.slamT = 1.5; g.banner('Nyx howls at a moon that is not there — the grove answers!', 'bad'); g.rig.shake = 0.8; this.summon(e, 1, 'spider'); }
    e.callT -= dt;
    if (e.callT <= 0) { e.callT = e.phase === 3 ? 9 : 12; if (e.thralls.length < 3) { this.summon(e, e.phase === 1 ? 2 : 1, 'wolf'); e.actor.playOnce('Spellcast_Long', { speed: 1.4 }); } }
    if (e.phase === 3) {
      e.slamT -= dt;
      if (e.slamT <= 0) { // Moonhowl: telegraphed circle on the player, then a volley of dead-star orbs
        e.slamT = 5.5; const p = g.player.actor.pos.clone(); g.fx.ring(p, 4.2, 0xb04dff, 1.1, true); e.actor.playOnce('Spellcast_Shoot', { speed: 1 });
        setTimeout(() => { if (e.dead || e.deathT != null) return; g.fx.burst(p.clone().setY(p.y + 0.3), PURPLE, 44, 8, 0.6, 0.8); g.rig.shake = 0.9; if (g.player.actor.pos.distanceTo(p) < 4.3) g.combat.hitPlayer(24, e); }, 1100);
        for (let i = -1; i <= 1; i++) { const to = g.player.actor.pos.clone().add(new THREE.Vector3(i * 2.4, 1.1, 0)); g.combat.projectile(e.pos.clone().setY(e.pos.y + 2.4), to, { from: e, dmg: 9, kind: 'orb', color: 0xb04dff, speed: 13 }); }
      }
    }
  }
  nyxPhase2(e) {
    const g = this.g, S = this.S; g.banner('Nyx raises a veil of thorns — her thralls shield her!', 'bad'); this.summon(e, 3, 'wolf');
    if (SY.canFreeThralls(S) && !this.D.heralds.nyx_thralls) setTimeout(() => this.askThralls(e), 400);
  }
  askThralls(e) {
    const g = this.g, S = this.S; const comp = S.companions.find((c) => c.active) || S.companions.find((c) => !C.SPECIES[c.species].mount);
    this.pendingNyx = e;
    g.ui.panel('🐺 The thralls hesitate', `<p>Nyx\'s thralls falter. Your bond with <b>${comp ? comp.name : 'your beasts'}</b> calls to something still wild beneath the starlight.</p>
      <p style="font-size:13px"><b>Free the thralls:</b> they are cleansed and can be tamed; Nyx\'s veil shatters and she staggers. (+karma)<br><b>Cut them down:</b> they fight on, enraged, and her veil holds while they live. (+fame)</p>
      <button class="uik-btn primary" id="nyx-free">Free the thralls</button> <button class="uik-btn" id="nyx-cut">Cut them down</button>`, (b) => {
      b.querySelector('#nyx-free').onclick = () => this.chooseThralls('free');
      b.querySelector('#nyx-cut').onclick = () => this.chooseThralls('cut');
    });
  }
  chooseThralls(choice) {
    const g = this.g, S = this.S, e = this.pendingNyx || this.nyx; if (!SY.nyxThralls(S, choice)) return false;
    this.pendingNyx = null; g.ui.closeOverlays();
    if (!e) return true;
    if (choice === 'free') {
      for (const t of [...(e.thralls || [])]) if (!t.dead && t.deathT == null) { t.hp = Math.min(t.hp, t.maxHp * 0.3); this.cleanseEnemy(t, 'bond'); }
      e.veilBroken = true; e.shield = false; if (e.shieldMesh) e.shieldMesh.visible = false; e.stun = 3; e.thralls = [];
      g.banner('Your bond calls to them — the thralls are free! Nyx\'s veil shatters.', 'gold');
    } else { for (const t of e.thralls || []) t.dmgMul = 1.35; g.banner('Then cut them down. Her veil holds while they live.', 'bad'); }
    return true;
  }
  onNyxDefeated(e) {
    const g = this.g, S = this.S;
    if (!this.D.heralds.nyx_thralls) this.D.heralds.nyx_thralls = 'slain';
    for (const t of [...(e.thralls || [])]) if (!t.dead && t.deathT == null && t.corrupt) { t.hp = Math.min(t.hp, t.maxHp * 0.3); this.cleanseEnemy(t, 'bond'); }
    const res = SY.heraldDefeated(S, 'nyx'); g.onQuestResults(res);
    g.ui.lootToast([{ icon: R.ITEMS.t_nyx.icon, label: R.ITEMS.t_nyx.name, rarity: 'epic' }]);
    g.banner('Nyx the Beastcaller is defeated! The first Herald falls.', 'gold'); g.rig.shake = 1.4;
    setTimeout(() => this.cutscene('nyx_death'), 900); g.save(true);
  }

  // ---------------- blood moon ----------------
  bmCenter(t) { return t === 'highmarch' ? { x: W.highmarch.x, z: W.highmarch.z, r: 30 } : { x: 0, z: 0, r: W.town.r + 14 }; }
  startBloodMoon() {
    const g = this.g, S = this.S; const bm = SY.startBloodMoon(S); if (!bm) return null;
    g.engine.bloodTarget = 1; this.nextWaveT = 2.5; this.wave = [];
    if (bm.target === 'spared') { g.banner('The Host marches past Highmarch — your dark alliance holds. Lumina burns instead.', 'bad'); SY.addRep(S, { karma: -3 }); }
    else g.ui.toast(`Defend ${bm.target === 'highmarch' ? 'Highmarch' : 'Lumina'} until dawn: three waves are coming.`, 'bad');
    return bm;
  }
  spawnWave(n) {
    const g = this.g, bm = this.D.bm, c = this.bmCenter(bm.target); const list = [];
    const comp = [['imp', 'imp', 'imp'], ['imp', 'imp', 'wolf', 'wolf'], ['imp', 'imp', 'imp', 'wraith']][n - 1] || ['imp'];
    const p = g.player.actor.pos; const base = Math.atan2(p.z - c.z, p.x - c.x);
    comp.forEach((t, i) => { const a = base + (i - comp.length / 2) * 0.5; const d = c.r + 6; const e = this.spawn(t, c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, { corrupt: t !== 'imp', name: t === 'wraith' ? 'Ash Wraith' : undefined }); e.bm = true; e.state = 'chase'; if (t !== 'imp') e.faction = 'starless'; list.push(e); });
    this.wave = list; bm.waves = n;
    g.banner(`Blood moon — wave ${n} of 3!`, 'bad'); window.UIKit?.sfx('error');
    if (n === 3) { g.banner('Ysolde of Ash watches from the burning sky…', 'bad'); g.dragonFlyover(); SY.unlockCodex(this.S, 'h_ysolde'); }
  }
  checkWave() {
    const bm = this.D.bm; if (!bm?.active || !this.wave.length) return;
    if (this.wave.every((e) => e.dead || e.deathT != null || e.cleansed)) {
      this.wave = []; const n = SY.waveCleared(this.S); this.g.ui.toast(`Wave ${n} repelled!`, 'gold');
      if (n >= 3) this.endBloodMoon(); else this.nextWaveT = 4;
    }
  }
  endBloodMoon() {
    const g = this.g; const out = SY.endBloodMoon(this.S); g.engine.bloodTarget = 0; this.wave = []; if (!out) return null;
    if (out.defended) { g.banner(`The blood moon sets. ${out.target === 'highmarch' ? 'Highmarch' : 'Lumina'} stands! +${out.gold} gold, +fame`, 'gold'); g.ui.celebrate('DAWN', 'The raid is repelled'); }
    else if (out.target === 'spared') g.banner('Dawn. Your realm was spared — others were not.', 'info');
    else g.banner(`Dawn. ${out.target === 'highmarch' ? 'Highmarch\'s till was looted' : 'Lumina was raided — the townsfolk remember who was not there'}.`, 'bad');
    g.save(); return out;
  }
  updateBloodMoon(dt) {
    const g = this.g, bm = this.D.bm; if (!bm?.active) return;
    const t = g.engine.time; if (t > 5.5 && t < 12) { this.endBloodMoon(); return; }
    if (bm.target === 'spared' || g.player.inDungeon) return;
    const c = this.bmCenter(bm.target); const near = Math.hypot(g.player.actor.pos.x - c.x, g.player.actor.pos.z - c.z) < 170;
    if (near && !this.wave.length && bm.waves < 3 && bm.cleared === bm.waves) { this.nextWaveT -= dt; if (this.nextWaveT <= 0) this.spawnWave(bm.waves + 1); }
    if (this.wave.length) this.checkWave();
  }

  // ---------------- herald hunts, events ----------------
  heraldHunt() {
    const g = this.g; SY.unlockCodex(this.S, 'h_gorrun');
    this.around('hunter', 2, 24); g.rig.shake = 1.0;
    setTimeout(() => g.ui.toast('Far away, a giant laughs. Gorrun Ironmaw himself will come for you one day.', 'bad'), 1800);
  }
  corruptedPack() { this.around('wolf', 2, 22, { corrupt: true }); }
  hourTick(inTown) {
    const S = this.S; if (inTown || this.g.player.inDungeon) return;
    const ch = SY.heraldHuntChance(S); const last = S.events.last.herald_hunt ?? -1e9;
    if (ch > 0 && S.clock.hours - last >= 30 && Math.random() < ch) { S.events.last.herald_hunt = S.clock.hours; this.g.runEvent(C.EVENTS.find((e) => e.id === 'herald_hunt')); }
  }
  // dark alliance: imps idle in the Highmarch pens
  renderAlliance() {
    for (const a of this.allies) this.g.scene.remove(a.root); this.allies = [];
    if (this.S.world.dark_alliance !== 'yes') return;
    for (const [dx, dz] of [[8, 6], [10, 3]]) { const a = makeAnimal(this.g, 'Demon', { height: 1.3, glow: 0x5a1aaa }); if (!a) continue; const x = W.highmarch.x + dx, z = W.highmarch.z + dz; a.pos.set(x, this.g.world.ground(x, z), z); a.yaw = Math.random() * 6; a.play('Idle'); this.g.scene.add(a.root); this.allies.push(a); }
  }

  update(dt) {
    const g = this.g, P = g.player; if (!P) return;
    this.updateBloodMoon(dt);
    for (const e of g.combat.enemies) {
      if (e.cleansed && !e.dead && e.deathT == null) { e.cleansedT -= dt; if (e.cleansedT <= 0) { e.deathT = 0.01; g.fx.burst(e.pos.clone().setY(e.pos.y + 0.6), CYAN, 16, 2, 0.3); } }
      if (e.aura) e.aura.rotation.y += dt * 1.5;
      if (e.corrupt && Math.random() < dt * 5 && e.pos.distanceTo(P.actor.pos) < 40) g.fx.burst(tmp.copy(e.pos).setY(e.pos.y + e.def.h * (0.3 + Math.random() * 0.6)), PURPLE, 1, 0.8, 0.35, 0.7, 0.5);
    }
    if (this.nyx && (this.nyx.dead || this.nyx.deathT != null) && !this.nyx.thralls?.length) this.nyx = null;
    // grove motes
    if (!P.inDungeon && Math.hypot(P.actor.pos.x - C.GROVE.x, P.actor.pos.z - C.GROVE.z) < 70) { this.moteT -= dt; if (this.moteT <= 0) { this.moteT = 0.08; const a = Math.random() * 6.28, r = Math.random() * C.GROVE.r; const x = C.GROVE.x + Math.cos(a) * r, z = C.GROVE.z + Math.sin(a) * r; g.fx.burst(tmp.set(x, g.world.ground(x, z) + 0.5 + Math.random() * 2, z), PURPLE, 1, 0.6, 0.4, 1.4, 0.6); } }
    for (const a of this.allies) if (a.pos.distanceTo(P.actor.pos) < 60) a.update(dt);
  }
}
const has = (S, id) => SY.has(S, id);
