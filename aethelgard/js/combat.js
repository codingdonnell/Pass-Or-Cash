// Combat: enemy types + AI (patrol, aggro, chase, melee/ranged, flee, leash, stun, surrender), the player's melee combo,
// damage rules (armor, block, barrier, dodge i-frames, crits), projectiles, loot bags with rarities, companions that
// follow and fight, particle bursts and floating damage numbers.
import * as THREE from 'three';
import { makeHumanoid, makeAnimal } from './actors.js';

const R = window.AethRules, C = window.AethContent;
const tmp = new THREE.Vector3();

export const ENEMY = {
  wolf: { name: 'Wolf', model: ['animal', 'Wolf'], h: 1.05, hp: 45, dmg: 7, speed: 6.6, aggro: 18, range: 1.9, cd: 1.3, windup: 0.35, xp: 26, merit: 2, flee: 0.5, beast: 'wolf', faction: 'bandits', weak: 'fire', drops: [['m_pelt', 0.8], ['p_ration', 0.15]], clips: { idle: 'Idle', walk: 'Walk', run: 'Gallop', attack: 'Attack', hit: 'Idle_HitReact_Left', death: 'Death' } },
  bandit: { name: 'Red Hand Cutthroat', model: ['human', 'rogue-hooded', '#c0302a'], h: 1.8, hp: 70, dmg: 10, speed: 5.0, aggro: 20, range: 2.1, cd: 1.6, windup: 0.42, xp: 40, merit: 4, faction: 'bandits', weak: 'frost', human: true, drops: [['m_insignia', 0.7], ['gold', 1, 6, 16], ['p_health', 0.25], ['lockpick', 0.3]] },
  archer: { name: 'Red Hand Archer', model: ['human', 'rogue-hooded', '#8a1f1a'], h: 1.8, hp: 50, dmg: 8, speed: 4.6, aggro: 26, range: 17, ranged: 'arrow', cd: 2.2, windup: 0.6, xp: 40, merit: 4, faction: 'bandits', human: true, drops: [['m_insignia', 0.6], ['gold', 1, 4, 12]] },
  brute: { name: 'Red Hand Brute', model: ['human', 'barbarian', '#5a1010'], h: 2.0, hp: 120, dmg: 15, speed: 4.2, aggro: 18, range: 2.4, cd: 2.0, windup: 0.6, armored: true, xp: 60, merit: 6, faction: 'bandits', human: true, drops: [['m_ore', 0.6], ['gold', 1, 10, 25]] },
  vask: { name: 'Vask the Red', model: ['human', 'barbarian', '#ff2a2a'], look: { hair: 'Mohawk', hairColor: '#ff3a2a', weapon: '2H_Axe' }, h: 2.15, hp: 220, dmg: 16, speed: 4.6, aggro: 22, range: 2.5, cd: 1.7, windup: 0.5, armored: true, xp: 120, merit: 15, faction: 'bandits', human: true, yields: true, boss: true, drops: [['k_ruin', 1], ['w_vask', 0.5], ['gold', 1, 40, 60]] },
  wraith: { name: 'Rift Wraith', model: ['human', 'skeleton-mage', '#6a3dff', '#9b6bff'], h: 1.9, hp: 60, dmg: 9, speed: 4.2, aggro: 22, range: 14, ranged: 'orb', cd: 2.0, windup: 0.55, xp: 48, merit: 5, faction: 'rift', rift: true, float: 0.5, weak: 'fire', drops: [['m_core', 0.6], ['p_mana', 0.3]] },
  minion: { name: 'Rift Husk', model: ['human', 'skeleton-minion', '#4a2d9a', '#8a5bff'], h: 1.7, hp: 50, dmg: 8, speed: 4.6, aggro: 16, range: 2.0, cd: 1.4, windup: 0.4, xp: 30, merit: 3, faction: 'rift', rift: true, weak: 'fire', drops: [['m_core', 0.3]] },
  captain: { name: 'Wraith Captain', model: ['human', 'skeleton-warrior', '#5030c0', '#b08bff'], h: 2.2, hp: 160, dmg: 13, speed: 4.4, aggro: 20, range: 2.5, cd: 1.6, windup: 0.5, armored: true, xp: 90, merit: 8, faction: 'rift', rift: true, drops: [['k_rift', 1], ['m_core', 1]] },
  warden: { name: 'The Hollow Warden', model: ['human', 'skeleton-warrior', '#2a1060', '#ff5ad0'], h: 3.7, hp: 900, dmg: 20, speed: 3.6, aggro: 40, range: 3.6, cd: 2.2, windup: 0.75, armored: true, xp: 400, merit: 40, faction: 'rift', rift: true, boss: true, bossAI: 'warden', drops: [['sigil', 1], ['w_rift', 1], ['a_rift', 0.6], ['gold', 1, 120, 160]] },
  spider: { name: 'Cave Spider', model: ['animal', 'Spider'], h: 0.9, hp: 40, dmg: 7, speed: 5.5, aggro: 14, range: 1.8, cd: 1.2, windup: 0.3, xp: 22, merit: 2, faction: 'rift', beast: 'spider', drops: [['m_core', 0.2]], clips: { idle: 'Spider_Idle', walk: 'Spider_Walk', run: 'Spider_Walk', attack: 'Spider_Attack', death: 'Spider_Death' } },
  stag: { name: 'Stag', model: ['animal', 'Stag'], h: 1.9, hp: 60, dmg: 6, speed: 8.5, aggro: 0, range: 2, cd: 2, windup: 0.4, xp: 15, merit: 0, passive: true, beast: 'stag', drops: [['m_pelt', 0.9], ['p_ration', 0.6]], clips: { idle: 'Idle', walk: 'Walk', run: 'Gallop', attack: 'Attack_Headbutt', death: 'Death' } },
  fox: { name: 'Fox', model: ['animal', 'Fox'], h: 0.75, hp: 25, dmg: 3, speed: 8, aggro: 0, range: 1.5, cd: 2, windup: 0.3, xp: 8, merit: 0, passive: true, beast: 'fox', drops: [['m_pelt', 0.5]], clips: { idle: 'Idle', walk: 'Walk', run: 'Gallop', attack: 'Attack', death: 'Death' } },
  raider: { name: 'Ember Raider', model: ['human', 'rogue', '#ff7a2a'], h: 1.8, hp: 80, dmg: 11, speed: 5.2, aggro: 24, range: 2.1, cd: 1.5, windup: 0.4, xp: 45, merit: 4, faction: 'accord', human: true, drops: [['gold', 1, 8, 20], ['p_health', 0.3]] },
  royal: { name: 'Royal Patrol', model: ['human', 'knight', '#3a5aff'], h: 1.85, hp: 100, dmg: 12, speed: 5.0, aggro: 24, range: 2.2, cd: 1.6, windup: 0.45, armored: true, xp: 55, merit: 5, faction: 'crown', human: true, drops: [['gold', 1, 12, 24], ['m_ore', 0.4]] },
  // Demon Lord arc
  imp: { name: 'Starless Imp', model: ['animal', 'Demon'], h: 1.35, hp: 55, dmg: 9, speed: 5.6, aggro: 28, range: 1.9, cd: 1.3, windup: 0.35, xp: 34, merit: 4, faction: 'starless', demon: true, weak: 'frost', drops: [['m_ichor', 0.35], ['gold', 1, 4, 12]], clips: { idle: 'Idle', walk: 'Walk', run: 'Walk', attack: 'Bite_Front', hit: 'HitRecieve', death: 'Death' } },
  hunter: { name: 'Ironmaw Hunter', model: ['human', 'barbarian', '#3a2a1a', '#ff5a1a'], h: 2.1, hp: 140, dmg: 14, speed: 5.2, aggro: 34, range: 2.4, cd: 1.6, windup: 0.5, armored: true, xp: 80, merit: 8, faction: 'starless', human: true, drops: [['gold', 1, 20, 40], ['m_ore', 0.6], ['p_health', 0.4]] },
  nyx: { name: 'Nyx the Beastcaller', model: ['human', 'mage', '#1a0626', '#9b3dff'], look: { body: 'peasant_f', hair: 'Long', hairColor: '#b04dff', weapon: '2H_Staff' }, h: 2.35, hp: 1250, dmg: 16, speed: 4.4, aggro: 26, range: 2.6, cd: 1.8, windup: 0.55, xp: 650, merit: 60, faction: 'starless', boss: true, bossAI: 'nyx', weak: 'fire', drops: [['gold', 1, 160, 220], ['m_ichor', 1], ['p_purify', 1]] },
  nemesis: { name: 'Nemesis', model: ['human', 'rogue-hooded', '#2a2a2a'], h: 1.9, hp: 150, dmg: 14, speed: 5.4, aggro: 30, range: 2.2, cd: 1.3, windup: 0.4, xp: 90, merit: 6, faction: 'bandits', human: true, drops: [['gold', 1, 30, 50], ['r_relic', 0.5]] },
};

// ---------------- particles ----------------
let dotTex = null;
function dot() {
  if (dotTex) return dotTex; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); dotTex = new THREE.CanvasTexture(c); return dotTex;
}
export class FX {
  constructor(scene) {
    this.scene = scene; this.n = 400; this.i = 0;
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(this.n * 3); this.col = new Float32Array(this.n * 3); this.size = new Float32Array(this.n);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3)); g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.vel = new Float32Array(this.n * 3); this.life = new Float32Array(this.n); this.max = new Float32Array(this.n);
    const m = new THREE.ShaderMaterial({ uniforms: { map: { value: dot() }, scale: { value: innerHeight * 0.5 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
      vertexShader: 'attribute float size; varying vec3 vC; uniform float scale; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform sampler2D map; varying vec3 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC * 2.0, t.a); }' });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false; scene.add(this.points);
    this.rings = [];
  }
  burst(p, color = 0xffffff, count = 14, speed = 4, size = 0.35, life = 0.6, up = 1) {
    const c = new THREE.Color(color);
    for (let k = 0; k < count; k++) {
      const i = this.i = (this.i + 1) % this.n;
      this.pos.set([p.x, p.y, p.z], i * 3); this.col.set([c.r, c.g, c.b], i * 3);
      const a = Math.random() * 6.28, e = Math.random() * 2 - 0.6; this.vel.set([Math.cos(a) * speed * Math.random(), (e + up) * speed * 0.6, Math.sin(a) * speed * Math.random()], i * 3);
      this.life[i] = this.max[i] = life * (0.6 + Math.random() * 0.6); this.size[i] = size * (0.6 + Math.random() * 0.8);
    }
  }
  trail(p, color, size = 0.25) { this.burst(p, color, 2, 0.6, size, 0.4, 0.2); }
  ring(p, r, color = 0xff5ad0, life = 0.8, fill = false) {
    const m = new THREE.Mesh(fill ? new THREE.CircleGeometry(r, 48) : new THREE.RingGeometry(r * 0.86, r, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2; m.position.copy(p).y += 0.08; this.scene.add(m); const o = { m, t: 0, life, grow: !fill }; this.rings.push(o); return o;
  }
  update(dt, cam) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.size[i] = 0; continue; }
      this.life[i] -= dt; const k = i * 3; this.vel[k + 1] -= 6 * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      const f = Math.max(0, this.life[i] / this.max[i]); this.size[i] *= 0.985 + 0.01 * f;
      if (this.life[i] <= 0) this.size[i] = 0;
    }
    const g = this.points.geometry; g.attributes.position.needsUpdate = true; g.attributes.size.needsUpdate = true; g.attributes.color.needsUpdate = true;
    this.rings = this.rings.filter((o) => { o.t += dt; const f = o.t / o.life; if (o.grow) o.m.scale.setScalar(0.3 + f * 0.9); o.m.material.opacity = 0.75 * (1 - f); if (f >= 1) { this.scene.remove(o.m); o.m.geometry.dispose(); o.m.material.dispose(); return false; } return true; });
  }
}

// ---------------- floating numbers (DOM) ----------------
export class Numbers {
  constructor(layer, camera) { this.layer = layer; this.cam = camera; this.list = []; }
  add(p, text, cls = '') {
    const el = document.createElement('div'); el.className = 'aeth-num ' + cls; el.textContent = text; this.layer.appendChild(el);
    this.list.push({ el, p: p.clone(), t: 0, dx: (Math.random() - 0.5) * 30 });
    if (this.list.length > 30) { const o = this.list.shift(); o.el.remove(); }
  }
  update(dt) {
    const w = innerWidth / 2, h = innerHeight / 2;
    this.list = this.list.filter((o) => {
      o.t += dt; tmp.copy(o.p); tmp.y += o.t * 1.2; tmp.project(this.cam);
      if (o.t > 1 || tmp.z > 1) { o.el.remove(); return false; }
      o.el.style.transform = `translate(${(tmp.x * w + w + o.dx * o.t).toFixed(1)}px, ${(-tmp.y * h + h).toFixed(1)}px) translate(-50%,-50%) scale(${(1 + Math.max(0, 0.25 - o.t) * 2).toFixed(2)})`;
      o.el.style.opacity = String(Math.min(1, (1 - o.t) * 2.5)); return true;
    });
  }
}

// ---------------- enemies ----------------
export class Enemy {
  constructor(game, type, pos, o = {}) {
    const d = ENEMY[type]; this.g = game; this.type = type; this.def = d; this.name = o.name || (o.corrupt ? 'Corrupted ' + d.name : d.name); this.id = o.id || null;
    const [k, key, tint0, glow0] = d.model; const tint = o.corrupt ? '#2a1038' : tint0, glow = o.corrupt ? 0x5a16a0 : glow0;
    this.actor = k === 'animal' ? makeAnimal(game, key, { height: d.h * (o.corrupt ? 1.12 : 1), tint: o.corrupt ? tint : o.tint, glow: o.corrupt ? glow : d.rift ? 0x7a4dff : d.demon ? 0x7a1a10 : null }) : makeHumanoid(game, key, { tint: o.tint || tint, glow, height: d.h, look: d.look });
    this.corrupt = !!o.corrupt; this.dmgMul = o.corrupt ? 1.2 : 1;
    if (!this.actor) { this.dead = true; return; }
    this.clips = d.clips || { idle: d.float ? 'Spellcasting' : 'Idle', walk: 'Walking_A', run: 'Running_A', attack: d.ranged ? (d.ranged === 'arrow' ? '1H_Ranged_Shoot' : 'Spellcast_Shoot') : (d.boss ? '2H_Melee_Attack_Spin' : '1H_Melee_Attack_Chop'), hit: 'Hit_A', death: 'Death_A' };
    if (type === 'wraith') this.clips.idle = 'Idle';
    this.maxHp = Math.round(d.hp * (o.hpMul || 1) * (o.corrupt ? 1.4 : 1)); this.hp = this.maxHp; this.home = pos.clone(); this.state = 'idle'; this.t = Math.random() * 3; this.cd = 1 + Math.random(); this.stun = 0;
    this.armored = !!d.armored; this.hostile = !d.passive; this.pact = false; this.disarmed = false; this.analyzed = false; this.slow = 0; this.pilfered = false;
    this.actor.pos.copy(pos); this.actor.pos.y = game.world.ground(pos.x, pos.z); this.actor.yaw = Math.random() * 6.28;
    this.group = o.dungeon ? game.world.dungeonGroup : game.scene; this.group.add(this.actor.root);
    this.actor.play(this.clips.idle); this.wander = pos.clone(); this.morale = 1; this.fleeT = 0; this.faction = d.faction;
    this.hpBar = null;
  }
  get pos() { return this.actor.pos; }
  remove() { this.group.remove(this.actor.root); this.actor.mixer.stopAllAction(); }
  isBoss() { return !!this.def.bossAI; }
  update(dt) {
    if (this.dead) return;
    const a = this.actor, g = this.g, pl = g.player.actor.pos, d = this.def;
    const dist = Math.hypot(pl.x - a.pos.x, pl.z - a.pos.z);
    const near = dist < 95; a.model.visible = near; // distance culling: far actors cost no draw calls
    if (!near && this.state === 'idle' && !this.isBoss()) { this.t -= dt; return; }
    if (this.deathT != null) { this.deathT -= dt; a.update(dt); if (this.deathT <= 0) { this.dead = true; this.remove(); } return; }
    if (this.stun > 0) { this.stun -= dt; a.update(dt); return; }
    if (this.yielded) { a.play('Sit_Floor_Idle'); a.update(dt); return; }
    const slowMul = this.slow > 0 ? 0.55 : 1; if (this.slow > 0) this.slow -= dt;
    const dread = g.skills && g.skills.dreadOn && dist < 14 ? 0.7 : 1;
    let mv = 0, target = null;
    const hostileNow = this.hostile && (!g.player.dead) && g.combat.playerHostileTo(this);
    if (this.state === 'idle' || this.state === 'patrol') {
      if (hostileNow && dist < d.aggro * (g.player.sneak ? 0.5 : 1)) { this.state = 'chase'; this.alert = true; if (this.isBoss()) g.onBossAggro && g.onBossAggro(this); }
      else {
        this.t -= dt;
        if (this.t <= 0) { this.t = 3 + Math.random() * 5; this.wander.set(this.home.x + (Math.random() - 0.5) * 16, 0, this.home.z + (Math.random() - 0.5) * 16); }
        if (Math.hypot(this.wander.x - a.pos.x, this.wander.z - a.pos.z) > 1.2) { target = this.wander; mv = d.speed * 0.32; }
      }
      if (d.passive && dist < 9 && g.player.moving > 3) { this.state = 'flee'; this.fleeT = 4; }
    }
    if (this.state === 'chase') {
      if (Math.hypot(a.pos.x - this.home.x, a.pos.z - this.home.z) > 70 && !d.boss) { this.state = 'return'; }
      else if (!hostileNow) this.state = 'idle';
      else if (this.hp / this.maxHp < 0.2 && d.flee && !this.fled && Math.random() < d.flee) { this.state = 'flee'; this.fleeT = 4; this.fled = true; }
      else if (this.morale < 0.6 && g.skills?.dreadOn && this.maxHp < 100 && !this.fled) { this.state = 'flee'; this.fleeT = 3; this.fled = true; g.banner && g.numbers.add(a.pos.clone().setY(a.pos.y + d.h), 'Fleeing!', 'info'); }
      else {
        const want = d.ranged ? Math.min(d.range * 0.7, 12) : d.range * 0.85;
        if (dist > want) { target = pl; mv = d.speed * slowMul; }
        else if (d.ranged && dist < 5) { target = tmp.set(a.pos.x * 2 - pl.x, 0, a.pos.z * 2 - pl.z); mv = d.speed * 0.6 * slowMul; }
        this.face(pl, dt);
        this.cd -= dt * dread * slowMul;
        if (this.cd <= 0 && dist <= d.range + 0.3) this.startAttack();
      }
    }
    if (this.state === 'attack') {
      this.face(pl, dt * 0.5); this.wind -= dt;
      if (this.wind <= 0 && !this.struck) { this.struck = true; this.strike(); }
      if (this.wind <= -0.5) { this.state = 'chase'; }
    }
    if (this.state === 'flee') { this.fleeT -= dt; target = tmp.set(a.pos.x * 2 - pl.x, 0, a.pos.z * 2 - pl.z); mv = d.speed * 1.1; if (this.fleeT <= 0) this.state = d.passive ? 'idle' : 'chase'; }
    if (this.state === 'return') { target = this.home; mv = d.speed; this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.2 * dt); if (Math.hypot(a.pos.x - this.home.x, a.pos.z - this.home.z) < 3) this.state = 'idle'; }
    // boss phases
    if (this.isBoss()) { if (this.def.bossAI === 'nyx') g.demon?.nyxTick(this, dt, dist); else this.bossTick(dt, dist); }
    // move
    if (target && mv > 0) {
      const dx = target.x - a.pos.x, dz = target.z - a.pos.z, l = Math.hypot(dx, dz) || 1;
      a.pos.x += dx / l * mv * dt; a.pos.z += dz / l * mv * dt; a.yaw = lerpAngle(a.yaw, Math.atan2(dx, dz), Math.min(1, dt * 8));
    }
    g.col.resolve(a.pos, a.radius * 0.8, a.pos.y + 0.5);
    const gy = g.world.ground(a.pos.x, a.pos.z, a.pos.y + 1);
    a.pos.y = gy + (d.float ? d.float + Math.sin(performance.now() / 500 + a.pos.x) * 0.15 : 0);
    if (!d.float && gy < 4.9 && !this.g.player.inDungeon) { a.pos.x -= (target ? (target.x - a.pos.x) : 0) * 0; } // (beasts avoid deep water by leash)
    if (this.state !== 'attack' && !a.once) a.play(mv > d.speed * 0.6 ? this.clips.run : mv > 0.1 ? this.clips.walk : this.clips.idle, { speed: mv > 0.1 ? Math.max(0.7, mv / (d.speed * 0.7)) : 1 });
    a.update(dt);
  }
  face(p, dt) { const a = this.actor; a.yaw = lerpAngle(a.yaw, Math.atan2(p.x - a.pos.x, p.z - a.pos.z), Math.min(1, dt * 10)); }
  startAttack() { this.state = 'attack'; this.wind = this.def.windup; this.struck = false; this.cd = this.def.cd * (0.85 + Math.random() * 0.3); this.actor.playOnce(this.clips.attack, { speed: 1.1 }); if (this.def.boss || this.def.armored) this.g.fx.ring(this.actor.pos, this.def.range, 0xff4d6d, this.def.windup, true); }
  strike() {
    const g = this.g, d = this.def, a = this.actor; const pl = g.player.actor.pos;
    if (d.ranged) { g.combat.projectile(a.pos.clone().setY(a.pos.y + d.h * 0.7), pl.clone().setY(pl.y + 1.1), { from: this, dmg: d.dmg, kind: d.ranged, color: d.ranged === 'arrow' ? 0xffe0a0 : 0xb07bff, speed: d.ranged === 'arrow' ? 26 : 14 }); return; }
    const dist = Math.hypot(pl.x - a.pos.x, pl.z - a.pos.z);
    if (dist <= d.range + 0.6) g.combat.hitPlayer(d.dmg * (this.dmgMul || 1) * (this.disarmed ? 0.5 : 1) * (g.skills?.dreadOn ? 0.9 : 1), this);
  }
  bossTick(dt, dist) {
    const g = this.g; this.bt = (this.bt || 6) - dt;
    if (!this.summoned && this.hp < this.maxHp * 0.5) { this.summoned = true; g.banner && g.banner('The Hollow Warden calls the husks!', 'bad'); for (let i = 0; i < 3; i++) g.combat.spawn('minion', this.actor.pos.clone().add(new THREE.Vector3(Math.cos(i * 2.1) * 6, 0, Math.sin(i * 2.1) * 6)), { dungeon: true }); }
    if (this.state === 'chase' && this.bt <= 0) {
      this.bt = 6 + Math.random() * 3;
      if (Math.random() < 0.5) { // ground slam: telegraphed circle, then damage
        const p = g.player.actor.pos.clone(); g.fx.ring(p, 4, 0xff3a6a, 1.1, true); this.actor.playOnce('2H_Melee_Attack_Chop', { speed: 0.9 });
        setTimeout(() => { if (this.dead || this.deathT != null) return; g.fx.burst(p.clone().setY(p.y + 0.3), 0xff5ad0, 40, 8, 0.6, 0.8); g.rig.shake = 1; if (g.player.actor.pos.distanceTo(p) < 4.2) g.combat.hitPlayer(26, this); }, 1100);
      } else { // orb volley
        this.actor.playOnce('Spellcast_Shoot');
        for (let i = -2; i <= 2; i++) { const to = g.player.actor.pos.clone().add(new THREE.Vector3(i * 2.2, 1.1, 0)); g.combat.projectile(this.actor.pos.clone().setY(this.actor.pos.y + 3), to, { from: this, dmg: 10, kind: 'orb', color: 0xff5ad0, speed: 12 }); }
      }
    }
  }
}
const lerpAngle = (a, b, t) => { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * t; };

// ---------------- companions ----------------
const COMP_CLIPS = { imp: { Attack: 'Bite_Front', Gallop: 'Walk', Walk: 'Walk', Idle: 'Idle', Death: 'Death' } };
export class Companion {
  clip(n) { return COMP_CLIPS[this.data.species]?.[n] || n; }
  constructor(game, data) {
    this.g = game; this.data = data; const sp = C.SPECIES[data.species];
    const st = window.AethSystems.companionStats(data);
    this.actor = makeAnimal(game, sp.model, { height: (sp.mount ? 1.9 : data.species === 'stag' ? 1.8 : 1.0) * (data.evolved ? 1.3 : 1), glow: data.evolved ? 0x59d6ff : null });
    this.maxHp = st.hp; this.hp = st.hp; this.atk = st.atk; this.speed = st.speed; this.cd = 0; this.mount = !!sp.mount;
    const p = game.player.actor.pos; this.actor.pos.set(p.x - 2, p.y, p.z + 2); game.scene.add(this.actor.root); this.group = game.scene;
  }
  remove() { this.group.remove(this.actor.root); }
  update(dt) {
    const g = this.g, a = this.actor, pl = g.player.actor.pos; if (this.down) { this.down -= dt; if (this.down <= 0) { this.down = 0; this.hp = this.maxHp * 0.5; } a.play(this.clip('Death')); a.update(dt); return; }
    if (this.mount && g.player.ctrl.mounted === a) { a.update(dt); return; }
    let target = null, mv = 0;
    const foe = g.combat.nearestEnemy(a.pos, 14, true);
    if (foe && !this.mount) { target = foe.pos; const d = a.pos.distanceTo(foe.pos); if (d > 1.8) mv = this.speed; else { this.cd -= dt; if (this.cd <= 0) { this.cd = 1.2; a.playOnce(this.clip('Attack')); g.combat.damageEnemy(foe, this.atk * (g.skills?.partyBuff > 0 ? 1.2 : 1) * (window.AethSystems.has(g.S, 'charm_heart') ? 1.25 : 1), { src: 'companion', comp: this }); } } }
    else { const d = Math.hypot(pl.x - a.pos.x, pl.z - a.pos.z); if (d > 3.5) { target = pl; mv = Math.min(this.speed * (d > 10 ? 1.4 : 1), d * 2); } }
    if (target && mv) { const dx = target.x - a.pos.x, dz = target.z - a.pos.z, l = Math.hypot(dx, dz) || 1; a.pos.x += dx / l * mv * dt; a.pos.z += dz / l * mv * dt; a.yaw = lerpAngle(a.yaw, Math.atan2(dx, dz), Math.min(1, dt * 8)); }
    if (a.pos.distanceTo(pl) > 60) a.pos.set(pl.x - 2, pl.y, pl.z - 2);
    g.col.resolve(a.pos, 0.4, a.pos.y + 0.5); a.pos.y = g.world.ground(a.pos.x, a.pos.z, a.pos.y + 1);
    if (!a.once) a.play(this.clip(mv > 6 ? 'Gallop' : mv > 0.2 ? 'Walk' : 'Idle'));
    a.update(dt);
  }
}

// ---------------- combat system ----------------
export class Combat {
  constructor(game) { this.g = game; this.enemies = []; this.proj = []; this.bags = []; this.combo = 0; this.comboT = 0; this.swingT = 0; this.encounter = false; this.lastHits = []; }
  spawn(type, pos, o = {}) { const e = new Enemy(this.g, type, pos, o); if (!e.dead) this.enemies.push(e); return e; }
  clear(filter = () => true) { this.enemies = this.enemies.filter((e) => { if (filter(e)) { e.remove(); return false; } return true; }); }
  playerHostileTo(e) {
    if (e.pact) return true;
    if (!e.faction) return true;
    return window.AethSystems.factionHostile(this.g.S, e.faction);
  }
  nearestEnemy(p, r = 10, hostileOnly = false, filter) {
    let best = null, bd = r;
    for (const e of this.enemies) { if (e.dead || e.deathT != null || e.yielded) continue; if (hostileOnly && !(e.hostile && (e.state === 'chase' || e.state === 'attack'))) continue; if (filter && !filter(e)) continue; const d = e.pos.distanceTo(p); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  // the foe in front of the player (soft lock for skills)
  target(range = 12) {
    const p = this.g.player.actor.pos, f = this.g.rig.first ? this.g.rig.forward() : new THREE.Vector3(Math.sin(this.g.player.actor.yaw), 0, Math.cos(this.g.player.actor.yaw));
    let best = null, bs = -1e9;
    for (const e of this.enemies) { if (e.dead || e.deathT != null || e.yielded) continue; const d = tmp.subVectors(e.pos, p); const dist = Math.hypot(d.x, d.z); if (dist > range) continue; const dot = (d.x * f.x + d.z * f.z) / (dist || 1); const s = dot * 2 - dist / range + (e.state === 'chase' ? 0.3 : 0); if (dot > -0.2 && s > bs) { bs = s; best = e; } }
    return best;
  }
  playerAtk() { const S = this.g.S, st = R.stats(S.level), w = R.ITEMS[S.equip.weapon]; return st.atk + (w?.atk || 0) + (w?.mag || 0) * 0.3; }
  swing() {
    const P = this.g.player; if (this.swingT > 0 || P.dead || P.ctrl.mounted) return;
    if (P.ctrl.st < 6) { this.g.ui.toast('Too tired to swing', 'bad'); return; }
    const w = R.ITEMS[this.g.S.equip.weapon];
    P.ctrl.st -= 7; P.ctrl.stDelay = 0.6;
    this.combo = this.comboT > 0 ? (this.combo + 1) % 3 : 0; this.comboT = 0.9; this.swingT = 0.5;
    const clip = ['1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Stab'][this.combo];
    const tgt = this.target(3.5); if (tgt && !this.g.rig.first) P.actor.yaw = Math.atan2(tgt.pos.x - P.actor.pos.x, tgt.pos.z - P.actor.pos.z);
    P.actor.playOnce(clip, { speed: 1.5 });
    window.UIKit?.sfx('whoosh');
    setTimeout(() => this.resolveSwing(this.combo), 230);
  }
  resolveSwing(combo) {
    const P = this.g.player, p = P.actor.pos, f = new THREE.Vector3(Math.sin(P.actor.yaw), 0, Math.cos(P.actor.yaw)); let hit = 0;
    for (const e of this.enemies) {
      if (e.dead || e.deathT != null || e.yielded) continue; const d = tmp.subVectors(e.pos, p); const dist = Math.hypot(d.x, d.z);
      if (dist > 2.6 + e.actor.radius) continue; if ((d.x * f.x + d.z * f.z) / (dist || 1) < 0.25) continue;
      this.damageEnemy(e, this.playerAtk() * (combo === 2 ? 1.35 : 1), { melee: true }); hit++;
    }
    if (hit) { this.g.rig.shake = Math.max(this.g.rig.shake, 0.25); window.UIKit?.haptic('hit'); }
  }
  // all player-side damage goes through here
  damageEnemy(e, base, o = {}) {
    if (!e || e.dead || e.deathT != null) return 0;
    const g = this.g, S = g.S, sk = g.skills;
    let dmg = base * (0.9 + Math.random() * 0.2), crit = Math.random() < 0.1;
    if (o.skill) dmg *= R.skillPotency(S.skills, o.skill);
    if (sk) { if (sk.devourBuff > 0) dmg *= 1.2; if (sk.runeT > 0 && o.melee) { dmg *= 1.3; g.fx.burst(e.pos.clone().setY(e.pos.y + 1), 0xff7a30, 6, 3, 0.3); } if (sk.partyBuff > 0) dmg *= 1.2; if (sk.ambush && o.melee) { dmg *= 2.5; crit = true; sk.ambush = false; } if (sk.dreadOn) dmg *= 1.2; }
    if (e.analyzed) dmg *= 1.2;
    if (e.def.rift && S.skills.includes('riftattune')) dmg *= 1.15;
    if (o.element && e.def.weak === o.element) { dmg *= 1.5; crit = true; }
    if (e.armored && !o.pierce) dmg *= 0.5;
    if (crit) dmg *= 1.8;
    const SYS = window.AethSystems;
    if (SYS.buffActive(S, 'fury')) dmg *= 1.25;
    if (e.shield) { dmg *= 0.35; if (Math.random() < 0.3) g.numbers.add(e.pos.clone().setY(e.pos.y + e.def.h + 0.8), 'Veiled', 'info'); }
    dmg = Math.max(1, Math.round(dmg));
    if (e.pact && e.hp - dmg <= e.maxHp * 0.1) { e.hp = Math.max(1, Math.round(e.maxHp * 0.1)); this.yieldPact(e); }
    else e.hp -= dmg;
    e.actor.flash(o.element === 'frost' ? 0x59d6ff : 0xff3355);
    if (e.state === 'idle' || e.state === 'patrol') { e.state = 'chase'; e.hostile = true; if (e.def.passive) { e.state = 'flee'; e.fleeT = 5; } }
    if (!e.once && e.clips.hit && Math.random() < 0.5 && !e.def.boss && e.state !== 'attack') e.actor.playOnce(e.clips.hit, { speed: 1.4 });
    const top = e.pos.clone(); top.y += e.def.h + 0.2;
    g.numbers.add(top, String(dmg), crit ? 'crit' : o.src === 'companion' ? 'comp' : '');
    g.fx.burst(top.clone().setY(e.pos.y + e.def.h * 0.6), crit ? 0xffd36b : 0xff6a8a, crit ? 16 : 8, 3, 0.3, 0.45);
    window.UIKit?.sfx(crit ? 'crit' : 'hit');
    this.encounter = true; g.ui.focusEnemy(e);
    if (o.knock) { const k = tmp.subVectors(e.pos, g.player.actor.pos).setY(0).normalize().multiplyScalar(o.knock); e.pos.add(k); }
    if (o.src !== 'companion' && SYS.buffActive(S, 'hunger')) g.player.hp = Math.min(g.player.maxHp, g.player.hp + dmg * 0.08);
    if (e.hp <= 0 && !e.pact) this.kill(e, o);
    return dmg;
  }
  yieldPact(e) {
    e.yielded = true; e.pact = false; e.state = 'idle'; const g = this.g;
    g.banner(`${e.name} yields! The Binding Pact is honoured.`, 'gold');
    if (e.type === 'vask') { g.ui.openDialogue('vask'); g.S.stats.vaskSpared = 1; }
    else if (e.duelNpc) g.onDuelWon && g.onDuelWon(e);
    else { const loot = [['gold', 1, 10, 30], ['m_insignia', 1]]; this.dropLoot(e.pos, loot); window.AethSystems.addRep(g.S, { fame: 2 }); g.S.merit += R.meritGain(6, g.S.skills, { bounty: true }); g.ui.toast('Capture: +Royal Merit', 'gold'); setTimeout(() => { e.deathT = 0.01; }, 4000); }
  }
  kill(e, o = {}) {
    const g = this.g, S = g.S, d = e.def;
    e.hp = 0; e.deathT = 2.6; e.actor.cancelOnce(); e.actor.playOnce(e.clips.death, { hold: true });
    const xp = R.addXp(S.level, S.xp, d.xp, S.skills); const lv = xp.levels; S.level = xp.level; S.xp = xp.xp;
    let merit = d.merit ? R.meritGain(d.merit, S.skills, { bounty: true }) : 0; if (g.skills?.bountyMark === e) { merit *= 2; g.skills.bountyMark = null; g.ui.toast('Bounty fulfilled: double merit!', 'gold'); }
    S.merit += merit; S.stats.kills[e.type] = (S.stats.kills[e.type] || 0) + 1;
    g.numbers.add(e.pos.clone().setY(e.pos.y + d.h + 0.6), `+${xp.gained} XP${merit ? ` · +${merit} Merit` : ''}`, 'xp');
    const res = window.AethSystems.progress(S, { kill: e.killKind || d.beast || e.type, boss: e.type === 'warden' ? 'warden' : null });
    if (e.type === 'bandit' || e.type === 'archer' || e.type === 'brute') window.AethSystems.progress(S, {});
    g.onQuestResults(res);
    if (lv) g.onLevelUp(lv);
    if (e.id) S.flags['dead_' + e.id] = S.world.day;
    if (o.comp) { const r = window.AethSystems.companionWin(S, o.comp.data.id); if (r?.evolved) g.onCompanionEvolved(o.comp, r); }
    this.dropLoot(e.pos, d.drops);
    if (e.type === 'warden') g.onBossDefeated(e);
    g.demon?.onKill(e);
    if (e.type === 'captain') g.banner('The Wraith Captain falls — a key glints in the dust.', 'gold');
    if (e.type === 'vask') window.AethSystems.applyEffects(S, 'flag:vask_dealt');
    if (e.def.human && e.faction === 'crown') window.AethSystems.crime(S, 'crown', 100, -10);
    window.UIKit?.haptic('crit');
    if (this.g.skills) this.g.skills.onKill(e);
  }
  dropLoot(pos, table) {
    const items = []; let gold = 0;
    for (const [id, p, lo, hi] of table || []) { if (Math.random() > p) continue; if (id === 'gold') gold += Math.round(lo + Math.random() * (hi - lo)); else items.push(id); }
    if (!items.length && !gold) return;
    const bag = this.g.assets.prop('Bag_Coins'); const b = new THREE.Box3().setFromObject(bag); bag.scale.setScalar(0.7 / Math.max(0.01, b.max.y - b.min.y));
    const glowC = items.some((i) => ['epic', 'legendary'].includes(R.ITEMS[i]?.rarity)) ? 0xffb84d : items.some((i) => R.ITEMS[i]?.rarity === 'rare') ? 0x59d6ff : 0x8cffb0;
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.4, 3, 12, 1, true), new THREE.MeshBasicMaterial({ color: glowC, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    glow.position.y = 1.5; bag.add(glow);
    bag.position.set(pos.x, this.g.world.ground(pos.x, pos.z, pos.y + 1) + 0.05, pos.z); (this.g.player.inDungeon ? this.g.world.dungeonGroup : this.g.scene).add(bag);
    this.bags.push({ mesh: bag, items, gold, t: 0 });
  }
  pickup(bag) {
    const g = this.g, S = g.S; const got = [];
    for (const id of bag.items) { if (window.AethSystems.give(S, id)) got.push({ icon: R.ITEMS[id].icon, label: R.ITEMS[id].name, rarity: R.ITEMS[id].rarity }); else g.ui.toast('Bag full!', 'bad'); }
    if (bag.gold) { S.gold += bag.gold; got.push({ icon: '🪙', label: bag.gold + ' gold', rarity: 'common' }); }
    bag.mesh.parent?.remove(bag.mesh); this.bags.splice(this.bags.indexOf(bag), 1);
    window.UIKit?.sfx('loot'); g.ui.lootToast(got);
    const res = window.AethSystems.progress(S, { item: true }); g.onQuestResults(res);
    if (bag.items.includes('sigil')) g.onSigil && g.onSigil();
  }
  projectile(from, to, o) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(o.kind === 'arrow' ? 0.08 : 0.28, 10, 8), new THREE.MeshBasicMaterial({ color: o.color || 0xffffff }));
    if (o.kind === 'arrow') m.scale.set(1, 1, 8);
    m.position.copy(from); const dir = to.clone().sub(from).normalize(); m.lookAt(to);
    (this.g.player.inDungeon ? this.g.world.dungeonGroup : this.g.scene).add(m);
    this.proj.push({ m, dir, speed: o.speed || 16, life: 3, ...o });
  }
  hitPlayer(dmg, src) {
    const g = this.g, P = g.player, sk = g.skills; if (P.dead) return;
    if (P.ctrl.iframes > 0) { g.numbers.add(P.actor.pos.clone().setY(P.actor.pos.y + 2), 'Dodged', 'info'); return; }
    let d = dmg;
    const armor = R.ITEMS[g.S.equip.armor]?.def || 0; d = d * (100 / (100 + (armor + R.stats(g.S.level).def) * 4));
    if (P.ctrl.blocking && src && P.ctrl.st > 4) {
      const f = new THREE.Vector3(Math.sin(P.actor.yaw), 0, Math.cos(P.actor.yaw)); const to = tmp.subVectors(src.pos || src.actor?.pos || P.actor.pos, P.actor.pos).setY(0).normalize();
      if (f.dot(to) > 0.2) { d *= 0.3; P.ctrl.st -= 10; P.actor.playOnce('Block_Hit', { speed: 1.4 }); g.fx.burst(P.actor.pos.clone().setY(P.actor.pos.y + 1.2), 0x59d6ff, 10, 3, 0.3); window.UIKit?.sfx('tap'); }
    }
    if (sk && sk.barrier > 0) { const ab = Math.min(sk.barrier, d); sk.barrier -= ab; sk.absorbed += ab; d -= ab; g.fx.burst(P.actor.pos.clone().setY(P.actor.pos.y + 1.2), 0x8c7bff, 8, 2, 0.35); sk.checkBastion(); }
    if (sk && sk.superArmor > 0) d *= 0.5;
    if (window.AethSystems.buffActive(g.S, 'ashskin')) d *= 0.7;
    d = Math.round(d);
    this.lastHits.push({ by: src?.name || 'Unknown', dmg: d, t: performance.now(), at: (src?.pos || src?.actor?.pos || P.actor.pos).clone() }); if (this.lastHits.length > 6) this.lastHits.shift();
    if (d <= 0) return;
    if (g.duel && P.hp - d <= P.maxHp * 0.1) { P.hp = Math.max(1, Math.round(P.maxHp * 0.1)); g.onDuelLost(); return; }
    if (P.hp - d <= 0 && sk && sk.tryLastStand()) { P.hp = 1; }
    else P.hp -= d;
    this.encounter = true;
    g.numbers.add(P.actor.pos.clone().setY(P.actor.pos.y + 2), '-' + d, 'hurt'); g.rig.shake = Math.max(g.rig.shake, 0.4); window.UIKit?.sfx('hurt'); window.UIKit?.haptic('hurt'); g.ui.hurtFlash();
    if (!P.actor.once && !P.ctrl.blocking && !(sk && sk.superArmor > 0) && Math.random() < 0.4) P.actor.playOnce('Hit_A', { speed: 1.5 });
    if (P.hp <= 0) g.onPlayerDeath(src);
  }
  update(dt) {
    const g = this.g; this.comboT -= dt; this.swingT -= dt;
    for (const e of this.enemies) e.update(dt);
    this.enemies = this.enemies.filter((e) => !e.dead);
    // projectiles
    const pp = g.player.actor.pos;
    this.proj = this.proj.filter((p) => {
      p.life -= dt; p.m.position.addScaledVector(p.dir, p.speed * dt); if (p.kind !== 'arrow') g.fx.trail(p.m.position, p.color, 0.3);
      let done = p.life <= 0;
      if (p.player) { for (const e of this.enemies) { if (e.dead || e.deathT != null || e.yielded) continue; if (p.m.position.distanceTo(tmp.copy(e.pos).setY(e.pos.y + e.def.h * 0.5)) < e.actor.radius + 0.6) { this.damageEnemy(e, p.dmg, p); if (p.onHit) p.onHit(e); done = true; break; } } }
      else if (p.m.position.distanceTo(tmp.copy(pp).setY(pp.y + 1.0)) < 0.8) { this.hitPlayer(p.dmg, p.from); done = true; }
      const gy = g.world.ground(p.m.position.x, p.m.position.z, p.m.position.y); if (p.m.position.y < gy) done = true;
      if (done) { g.fx.burst(p.m.position, p.color, 8, 2, 0.3, 0.4); p.m.parent?.remove(p.m); p.m.geometry.dispose(); }
      return !done;
    });
    // loot bags: bob + auto pickup
    for (const b of [...this.bags]) { b.t += dt; b.mesh.rotation.y += dt; if (b.mesh.position.distanceTo(pp) < 1.6) this.pickup(b); }
    // encounter ends when nothing is chasing
    if (this.encounter && !this.enemies.some((e) => !e.dead && e.deathT == null && (e.state === 'chase' || e.state === 'attack'))) { this.encounter = false; g.skills && g.skills.endEncounter(); }
  }
}
