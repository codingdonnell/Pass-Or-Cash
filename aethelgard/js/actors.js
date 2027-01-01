// Animated actors (CC0 KayKit humanoids sharing one rig + animation set; CC0 Quaternius animals), the player controller
// (walk / run / sprint / jump / swim / mount, stamina), and the orbit + first-person camera.
import * as THREE from 'three';
import { WATER } from './terrain.js';

const V = new THREE.Vector3();
const HUMAN_SHOW = {
  knight: ['1H_Sword', 'Round_Shield', 'Knight_Helmet', 'Knight_Cape'], barbarian: ['1H_Axe', 'Barbarian_Round_Shield', 'Barbarian_Hat', 'Barbarian_Cape'],
  mage: ['2H_Staff', 'Mage_Hat', 'Mage_Cape'], rogue: ['Knife', 'Knife_Offhand', 'Rogue_Cape'], 'rogue-hooded': ['Knife', '1H_Crossbow', 'Rogue_Cape'],
  'skeleton-warrior': ['Skeleton_Warrior_Helmet', 'Skeleton_Warrior_Cloak'], 'skeleton-mage': ['Skeleton_Mage_Hat'], 'skeleton-minion': ['Skeleton_Minion_Cloak'],
};
const ACCESSORY = /(Sword|Shield|Axe|Mug|Spellbook|Wand|Staff|Crossbow|Knife|Throwable|Helmet|Hat|Cape|Cloak)/;

export class Actor {
  constructor(game, obj, clips, { height = 1.8, radius = 0.45, kind = 'humanoid' } = {}) {
    this.game = game; this.kind = kind; this.radius = radius; this.height = height;
    this.root = new THREE.Group(); this.root.add(obj); this.model = obj;
    // normalise size: measure in bind pose
    obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj, true); const h = Math.max(0.01, b.max.y - b.min.y);
    const s = height / h; obj.scale.multiplyScalar(s); obj.position.y = -b.min.y * s;
    this.mixer = new THREE.AnimationMixer(obj); this.actions = {}; this.cur = null; this.once = null;
    for (const c of clips || []) { const name = c.name.replace(/^.*\|/, ''); this.actions[name] = this.mixer.clipAction(c); }
    this.mixer.addEventListener('finished', (e) => { if (this.once && e.action === this.once.action) { const cb = this.once.cb; this.once = null; cb && cb(); } });
    this.pos = this.root.position; this.yaw = 0; this.vel = new THREE.Vector3(); this.onGround = true;
    this.meshes = []; obj.traverse((o) => { if (o.isMesh) { this.meshes.push(o); o.castShadow = true; } });
    this.flashT = 0;
  }
  has(n) { return !!this.actions[n]; }
  play(name, { fade = 0.18, speed = 1, force = false } = {}) {
    const a = this.actions[name]; if (!a) return;
    a.timeScale = speed;
    if (this.cur === a && !force) return;
    if (this.once) return; // a one-shot is playing
    a.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(fade).play();
    if (this.cur && this.cur !== a) this.cur.fadeOut(fade);
    this.cur = a;
  }
  playOnce(name, { fade = 0.08, speed = 1, cb, hold = false } = {}) {
    const a = this.actions[name]; if (!a) { cb && cb(); return; }
    a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = hold; a.timeScale = speed; a.fadeIn(fade).play();
    if (this.cur && this.cur !== a) this.cur.fadeOut(fade);
    if (this.once && this.once.action !== a) this.once.action.fadeOut(fade);
    this.cur = a; this.once = { action: a, cb };
  }
  cancelOnce() { this.once = null; }
  flash(color = 0xff3344) {
    this.flashT = 0.16;
    for (const m of this.meshes) { const mt = m.material; if (mt.emissive) { mt.userData.e0 = mt.userData.e0 || mt.emissive.clone(); mt.emissive.set(color); mt.emissiveIntensity = 1.2; } }
  }
  update(dt) {
    this.mixer.update(dt);
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) for (const m of this.meshes) { const mt = m.material; if (mt.emissive && mt.userData.e0) { mt.emissive.copy(mt.userData.e0); mt.emissiveIntensity = mt.userData.ei ?? 1; } } }
    this.root.rotation.y = this.yaw;
  }
}

export function makeHumanoid(game, key, { tint = null, height = 1.8, show = null, glow = null } = {}) {
  const obj = game.assets.character(key); if (!obj) return null;
  const keep = new Set(show || HUMAN_SHOW[key] || []);
  obj.traverse((o) => {
    if (o.isMesh && ACCESSORY.test(o.name) && !keep.has(o.name)) o.visible = false;
    if (o.isMesh && tint && /(Body|Cape|Cloak|Hat|Hood|Helmet)/.test(o.name)) { o.material.color.lerp(new THREE.Color(tint), 0.5); }
    if (o.isMesh && glow) { o.material.emissive = new THREE.Color(glow); o.material.emissiveIntensity = /Eyes/.test(o.name) ? 4 : 0.35; o.material.userData.ei = o.material.emissiveIntensity; }
  });
  const clips = [...(game.assets.clips.animsHumanoid || []), ...(key.startsWith('skeleton') ? game.assets.clips.animsSkeleton || [] : [])];
  const a = new Actor(game, obj, clips, { height, radius: 0.42 * height / 1.8, kind: 'humanoid' });
  a.key = key; a.weaponNodes = {}; obj.traverse((o) => { if (o.isMesh && ACCESSORY.test(o.name)) a.weaponNodes[o.name] = o; });
  return a;
}
export function makeAnimal(game, key, { height = 1.1, tint = null, glow = null } = {}) {
  const obj = game.assets.character(key); if (!obj) return null;
  if (tint || glow) obj.traverse((o) => { if (o.isMesh) { if (tint) o.material.color.lerp(new THREE.Color(tint), 0.45); if (glow) { o.material.emissive = new THREE.Color(glow); o.material.emissiveIntensity = 0.4; o.material.userData.ei = 0.4; } } });
  return new Actor(game, obj, game.assets.clips[key] || [], { height, radius: height * 0.55, kind: 'animal' });
}

// ---------------- camera ----------------
export class CameraRig {
  constructor(camera) { this.cam = camera; this.yaw = 0; this.pitch = -0.28; this.dist = 5.6; this.first = false; this.cur = new THREE.Vector3(); this.shake = 0; this.sens = 1; }
  look(dx, dy) { this.yaw -= dx * 0.0042 * this.sens; this.pitch = Math.max(this.first ? -1.35 : -1.15, Math.min(this.first ? 1.35 : 0.55, this.pitch - dy * 0.0036 * this.sens)); }
  update(dt, target, groundFn, headH = 1.55, hitFn = null) {
    const head = V.set(target.x, target.y + headH, target.z);
    let want;
    if (this.first) want = head.clone();
    else {
      const d = this.dist, cp = Math.cos(this.pitch);
      want = new THREE.Vector3(head.x + Math.sin(this.yaw) * cp * d, head.y - Math.sin(this.pitch) * d + 0.3, head.z + Math.cos(this.yaw) * cp * d);
      // shoulder offset
      want.x += Math.cos(this.yaw) * 0.45; want.z -= Math.sin(this.yaw) * 0.45;
      if (hitFn) { const t = hitFn(head, want); if (t < 1) want.lerpVectors(head, want, Math.max(0.12, t)); }
      const gy = groundFn(want.x, want.z) + 0.45; if (want.y < gy) want.y = gy;
    }
    const k = this.first ? 1 : 1 - Math.exp(-dt * 14);
    this.cur.lerp(want, k); if (this.cur.distanceTo(want) > 30) this.cur.copy(want);
    this.cam.position.copy(this.cur);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 2.5); this.cam.position.x += (Math.random() - 0.5) * this.shake * 0.3; this.cam.position.y += (Math.random() - 0.5) * this.shake * 0.3; }
    const lookAt = this.first ? head.clone().add(new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch))) : head.clone().add(new THREE.Vector3(Math.cos(this.yaw) * 0.45, 0.1, -Math.sin(this.yaw) * 0.45));
    this.cam.lookAt(lookAt);
  }
  forward() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  aimDir() { const d = new THREE.Vector3(); this.cam.getWorldDirection(d); return d; }
}

// ---------------- player movement ----------------
export class PlayerController {
  constructor(game, actor) {
    this.g = game; this.a = actor; this.st = 100; this.stMax = 100; this.stDelay = 0; this.sprint = false; this.swimming = false; this.mounted = null;
    this.dodgeT = 0; this.jumpReq = false; this.speedMul = 1; this.exhausted = 0;
  }
  update(dt, input, busy) {
    const a = this.a, g = this.g, rig = g.rig;
    const f = rig.forward(), r = new THREE.Vector3(-f.z, 0, f.x);
    const mx = input.move.x, mz = input.move.y; const mag = Math.min(1, Math.hypot(mx, mz));
    const wish = new THREE.Vector3().addScaledVector(r, mx).addScaledVector(f, mz); if (wish.lengthSq() > 1e-4) wish.normalize();
    const blocking = input.block && !this.mounted;
    let speed = mag < 0.02 ? 0 : (mag < 0.55 && !input.keyboard ? 2.4 : 5.4);
    const wantSprint = (input.sprint || this.sprint) && mag > 0.2 && !blocking;
    if (this.mounted) speed = mag > 0.02 ? (wantSprint ? 15 : 10) : 0;
    else if (wantSprint && this.st > 1 && !this.swimming) { speed = 8.6; this.st -= 17 * dt; this.stDelay = 0.9; }
    if (blocking) speed = Math.min(speed, 2.2);
    if (this.swimming) speed = Math.min(speed, 3.0);
    if (this.exhausted > 0) { speed *= 0.55; this.exhausted -= dt; }
    speed *= this.speedMul * (g.S.skills.includes('wayfinder') ? 1.1 : 1);
    if (busy) speed = 0;
    if (this.dodgeT > 0) { this.dodgeT -= dt; speed = 11; wish.copy(this.dodgeDir); }
    // horizontal velocity eases toward the wish
    const tv = wish.multiplyScalar(speed);
    const acc = this.a.onGround || this.swimming ? 14 : 3;
    a.vel.x += (tv.x - a.vel.x) * Math.min(1, dt * acc); a.vel.z += (tv.z - a.vel.z) * Math.min(1, dt * acc);
    // jump / gravity
    if (this.jumpReq && a.onGround && !this.swimming && !busy && this.st > 8) { a.vel.y = this.mounted ? 7.5 : 6.4; a.onGround = false; this.st -= 8; this.stDelay = 0.6; if (!this.mounted) a.playOnce('Jump_Start', { speed: 1.4, cb: () => a.play('Jump_Idle') }); }
    this.jumpReq = false;
    a.vel.y -= 19 * dt;
    const prev = a.pos.clone();
    a.pos.x += a.vel.x * dt; a.pos.z += a.vel.z * dt; a.pos.y += a.vel.y * dt;
    g.col.resolve(a.pos, a.radius * (this.mounted ? 1.4 : 1), a.pos.y + 0.5);
    // ground, slope limit, water
    const gh = g.world.ground(a.pos.x, a.pos.z, a.pos.y);
    const inDungeon = a.pos.x > 1500;
    if (!inDungeon && gh - prev.y > 1.0 && a.onGround) { a.pos.x = prev.x; a.pos.z = prev.z; } // too steep to climb
    const surf = WATER - 1.15;
    this.swimming = !inDungeon && gh < surf - 0.05 && a.pos.y <= surf + 0.05;
    if (this.swimming) { a.pos.y = surf; a.vel.y = 0; a.onGround = false; }
    else if (a.pos.y <= gh) { if (!a.onGround && a.vel.y < -12) g.fallDamage && g.fallDamage(-a.vel.y); a.pos.y = gh; a.vel.y = 0; if (!a.onGround) { a.onGround = true; if (!this.mounted && a.cur === a.actions.Jump_Idle) a.playOnce('Jump_Land', { speed: 1.6 }); } }
    else if (a.pos.y > gh + 0.25) a.onGround = false;
    else if (a.onGround) a.pos.y = gh; // stick to slopes when walking down
    // facing: toward movement, or toward the camera when blocking / aiming in first person
    const hv = Math.hypot(a.vel.x, a.vel.z);
    if (rig.first || blocking) a.yaw = rig.yaw + Math.PI;
    else if (hv > 0.3) { const ty = Math.atan2(a.vel.x, a.vel.z); let d = ty - a.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); a.yaw += d * Math.min(1, dt * 12); }
    // stamina regen
    if (this.stDelay > 0) this.stDelay -= dt; else this.st = Math.min(this.stMax, this.st + (blocking ? 4 : 16) * dt);
    this.moving = hv; this.blocking = blocking;
    // animation
    if (this.mounted) { a.play('Sit_Floor_Idle'); this.mounted.pos.copy(a.pos); this.mounted.yaw = a.yaw; this.mounted.play(hv > 11 ? 'Gallop' : hv > 0.5 ? 'Walk' : 'Idle', { speed: hv > 11 ? 1.2 : Math.max(0.6, hv / 5) }); return; }
    if (a.once) return;
    if (this.dodgeT > 0) return;
    if (blocking) a.play('Blocking');
    else if (this.swimming) a.play(hv > 0.4 ? 'Walking_A' : 'Idle', { speed: 0.6 });
    else if (!a.onGround && a.vel.y < -3) a.play('Jump_Idle');
    else if (hv > 6.5) a.play('Running_A', { speed: 1.25 });
    else if (hv > 3.2) a.play('Running_A', { speed: 0.95 });
    else if (hv > 0.35) a.play('Walking_A', { speed: Math.max(0.7, hv / 2.2) });
    else a.play('Idle');
  }
  dodge(dir) {
    if (this.st < 20 || this.dodgeT > 0 || this.mounted) return false;
    this.st -= 20; this.stDelay = 0.7; this.dodgeT = 0.38; this.iframes = 0.38;
    this.dodgeDir = dir.lengthSq() > 0.01 ? dir.clone().normalize() : new THREE.Vector3(Math.sin(this.a.yaw), 0, Math.cos(this.a.yaw)).negate();
    const fwd = new THREE.Vector3(Math.sin(this.a.yaw), 0, Math.cos(this.a.yaw));
    this.a.playOnce(this.dodgeDir.dot(fwd) >= 0 ? 'Dodge_Forward' : 'Dodge_Backward', { speed: 1.5 });
    return true;
  }
}
