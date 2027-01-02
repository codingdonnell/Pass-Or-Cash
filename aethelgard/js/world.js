// Places built from CC0 models: the walled town of Lumina (guild hall, inn, smithy, market, houses), the stables and
// Wren's farm, Stonebrook Bridge, the Old Watch ruin, the Astral Rift gate, the Highmarch claim, and the rift dungeon
// interior. Also colliders (circles + rotated boxes in a spatial hash), walkable platforms and interactables.
import * as THREE from 'three';
import { WATER, riverX } from './terrain.js';
import { mergeGeometries } from '../vendor/addons/utils/BufferGeometryUtils.js';
import { dequantize } from './assets.js';

const C = window.AethContent;
const W = C.WORLD;

export class Colliders {
  constructor() { this.cell = 16; this.map = new Map(); this.platforms = []; }
  key(i, j) { return i * 100003 + j; }
  insert(o, x0, z0, x1, z1) { for (let i = Math.floor(x0 / this.cell); i <= Math.floor(x1 / this.cell); i++) for (let j = Math.floor(z0 / this.cell); j <= Math.floor(z1 / this.cell); j++) { const k = this.key(i, j); (this.map.get(k) || this.map.set(k, []).get(k)).push(o); } }
  circle(x, z, r, tag) { const o = { t: 'c', x, z, r, tag }; this.insert(o, x - r, z - r, x + r, z + r); return o; }
  box(x, z, hw, hd, rot = 0, tag, yTop = 1e9) { const o = { t: 'b', x, z, hw, hd, c: Math.cos(rot), s: Math.sin(rot), tag, yTop }; const e = Math.hypot(hw, hd); this.insert(o, x - e, z - e, x + e, z + e); return o; }
  remove(o) { o.dead = true; }
  // platform: a walkable rectangle at height y (bridge decks, dungeon floors)
  platform(x, z, hw, hd, y, rot = 0) { const p = { x, z, hw, hd, y, c: Math.cos(rot), s: Math.sin(rot) }; this.platforms.push(p); return p; }
  floorAt(x, z, below = 1e9) {
    let best = -1e9;
    for (const p of this.platforms) { const dx = x - p.x, dz = z - p.z; const lx = dx * p.c + dz * p.s, lz = -dx * p.s + dz * p.c; if (Math.abs(lx) <= p.hw && Math.abs(lz) <= p.hd && p.y <= below + 0.6 && p.y > best) best = p.y; }
    return best;
  }
  // first blocked point along a segment (camera collision against walls/buildings); returns t in 0..1
  firstHit(a, b, pad = 0.35) {
    const n = Math.max(2, Math.ceil(a.distanceTo(b) / 0.3));
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
      for (const o of this.near(x, z)) {
        if (o.dead || o.t !== 'b' || y > o.yTop) continue;
        const dx = x - o.x, dz = z - o.z; const lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c;
        if (Math.abs(lx) < o.hw + pad && Math.abs(lz) < o.hd + pad) return Math.max(0, (i - 1) / n);
      }
    }
    return 1;
  }
  near(x, z) { return this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) || []; }
  // push a circle (pos, radius) out of everything nearby; returns true if it hit something
  resolve(pos, r, y = 0) {
    let hit = false; const seen = new Set();
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const list = this.map.get(this.key(Math.floor(pos.x / this.cell) + di, Math.floor(pos.z / this.cell) + dj)); if (!list) continue;
      for (const o of list) {
        if (o.dead || seen.has(o)) continue; seen.add(o);
        if (o.t === 'c') { const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz), m = o.r + r; if (d < m && d > 1e-5) { pos.x = o.x + dx / d * m; pos.z = o.z + dz / d * m; hit = true; } }
        else {
          if (y > o.yTop) continue;
          const dx = pos.x - o.x, dz = pos.z - o.z; const lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c;
          const cx = Math.max(-o.hw, Math.min(o.hw, lx)), cz = Math.max(-o.hd, Math.min(o.hd, lz)); let ex = lx - cx, ez = lz - cz; let d = Math.hypot(ex, ez);
          if (d < r) {
            hit = true; let nx, nz;
            if (d < 1e-5) { const px = o.hw - Math.abs(lx), pz = o.hd - Math.abs(lz); if (px < pz) { nx = Math.sign(lx) * (px + r); nz = 0; } else { nx = 0; nz = Math.sign(lz) * (pz + r); } }
            else { nx = ex / d * (r - d); nz = ez / d * (r - d); }
            pos.x += nx * o.c - nz * o.s; pos.z += nx * o.s + nz * o.c;
          }
        }
      }
    }
    return hit;
  }
}

export class World {
  constructor(engine, assets, terrain, colliders) {
    this.engine = engine; this.assets = assets; this.terrain = terrain; this.col = colliders;
    this.group = new THREE.Group(); engine.scene.add(this.group);
    this.dungeonGroup = new THREE.Group(); this.dungeonGroup.visible = false; engine.scene.add(this.dungeonGroup);
    this.interact = []; this.lights = []; this.anim = []; this.settlementGroup = new THREE.Group(); this.settlementGroup.userData.keep = true; this.group.add(this.settlementGroup);
  }
  ground(x, z, below) { if (x > 1500) { const f = this.col.floorAt(x, z, below); return f > -1e8 ? f : -50; } return Math.max(this.terrain.heightAt(x, z), this.col.floorAt(x, z, below)); }
  // place a model; fit: target size in metres for the largest horizontal side (or {h: height}); collide: 'box'|'circle'|null
  place(key, x, z, { rot = 0, scale = null, fit = null, y = null, collide = 'box', parent = this.group, pad = 0.85, shadow = true } = {}) {
    const o = this.assets.prop(key);
    let s = scale || 1;
    const box = new THREE.Box3().setFromObject(o); const sz = box.getSize(new THREE.Vector3());
    if (fit) s = fit.h ? fit.h / Math.max(sz.y, 0.01) : fit / Math.max(sz.x, sz.z, 0.01);
    o.scale.setScalar(s); o.rotation.y = rot;
    o.position.set(x, y == null ? this.ground(x, z) : y, z);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = shadow && this.engine.q.shadow > 0; m.receiveShadow = true; } });
    o.updateMatrixWorld(true); parent.add(o);
    if (collide) {
      const wb = new THREE.Box3().setFromObject(o); const c = wb.getCenter(new THREE.Vector3());
      // local half-extents (unrotated) for a rotated box
      const hx = sz.x * s / 2 * pad, hz = sz.z * s / 2 * pad;
      const lc = box.getCenter(new THREE.Vector3()).multiplyScalar(s); const ox = lc.x * Math.cos(rot) + lc.z * Math.sin(rot), oz = -lc.x * Math.sin(rot) + lc.z * Math.cos(rot);
      if (collide === 'circle') this.col.circle(x + ox, z + oz, Math.max(hx, hz), key);
      else this.col.box(x + ox, z + oz, hx, hz, -rot, key, wb.max.y);
      o.userData.center = c;
    }
    return o;
  }
  addInteract(o) { this.interact.push(o); return o; }
  build() {
    this.buildTown(); this.buildOutskirts(); this.buildBridge(); this.buildRuin(); this.buildRift(); this.buildHighmarch(); this.buildDungeon();
    this.batchStatic(this.group); this.batchStatic(this.dungeonGroup);
  }
  // Merge every static mesh that shares a material into one mesh (hundreds of draw calls → a few dozen).
  // Objects marked userData.keep (chests, gates, lanterns, portals, settlement) stay separate.
  batchStatic(root) {
    root.updateMatrixWorld(true);
    const groups = new Map(), drop = [];
    const kept = (o) => { for (let n = o; n && n !== root; n = n.parent) if (n.userData.keep) return true; return false; };
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh || Array.isArray(o.material) || kept(o) || !o.visible) return;
      let g = dequantize(o.geometry); g.applyMatrix4(o.matrixWorld); if (!g.index) return;
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      const key = o.material.uuid + '|' + Object.keys(g.attributes).sort().join(',') + '|' + o.castShadow;
      if (!groups.has(key)) groups.set(key, { mat: o.material, cast: o.castShadow, geos: [] });
      groups.get(key).geos.push(g); drop.push(o);
    });
    for (const o of drop) o.parent.remove(o);
    for (const { mat, cast, geos } of groups.values()) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false); if (!merged) continue;
      merged.computeBoundingSphere(); const m = new THREE.Mesh(merged, mat); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m);
    }
    root.updateMatrixWorld(true);
  }
  buildTown() {
    const t = W.town, y = W.townHeight;
    // plaza paving ring + wall with two gates (east, west)
    const R = t.r, segs = 44;
    for (let i = 0; i < segs; i++) {
      const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2, am = (a0 + a1) / 2;
      const gate = Math.abs(Math.sin(am)) < 0.1; // around angle 0 and π
      const x = Math.cos(am) * R, z = Math.sin(am) * R;
      if (gate) continue;
      const len = 2 * R * Math.sin(Math.PI / segs) + 0.3;
      const w = this.place('WallBricks', x, z, { fit: 1, rot: -am + Math.PI / 2, collide: null, y: y - 0.5 });
      const bb = new THREE.Box3().setFromObject(this.assets.prop('WallBricks')).getSize(new THREE.Vector3());
      w.scale.set(len / bb.x, 6 / bb.y, 2.4 / Math.max(bb.z, 0.01));
      this.col.box(x, z, len / 2, 1.3, am + Math.PI / 2, 'wall');
      if (i % 6 === 3) this.place('Tower', x * 1.01, z * 1.01, { fit: { h: 11 }, collide: 'circle', y: y - 0.5 });
    }
    for (const gx of [R, -R]) for (const dz of [-6.5, 6.5]) this.place('LargeTower', gx, dz, { fit: { h: 13 }, collide: 'circle', y: y - 0.5 });
    for (const gx of [R + 1, -R - 1]) { this.place('Banner', gx, -4, { fit: { h: 5 }, collide: null, y: y + 6 }); this.place('Banner', gx, 4, { fit: { h: 5 }, collide: null, y: y + 6 }); }
    // buildings (face the plaza)
    const face = (x, z) => Math.atan2(-x, -z);
    this.buildings = {};
    this.buildings.guild = this.place('House_2', -22, -20, { fit: 15, rot: face(-22, -20) });
    this.place('Bell_Tower', -34, -8, { fit: { h: 19 }, rot: face(-34, -8) });
    this.buildings.inn = this.place('Inn', 24, -22, { fit: 15, rot: face(24, -22) });
    this.buildings.smith = this.place('Blacksmith', 28, 20, { fit: 14, rot: face(28, 20) });
    this.place('House_1', -38, 12, { fit: 9, rot: face(-38, 12) });
    this.buildings.rosewood = this.place('House_3', -30, 32, { fit: 9, rot: face(-30, 32) });
    this.place('House_4', -6, 42, { fit: 9, rot: face(-6, 42) });
    this.buildings.empty = this.place('House_1', 16, 40, { fit: 9, rot: face(16, 40) });
    this.place('House_2', 40, -6, { fit: 10, rot: face(40, -6) + 0.2 });
    this.place('Well', 0, 0, { fit: 3.2, collide: 'circle' });
    for (const [x, z, k] of [[-8, 16, 'MarketStand_1'], [2, 20, 'MarketStand_2'], [-16, 12, 'MarketStand_1'], [10, 16, 'MarketStand_2']]) this.place(k, x, z, { fit: 3.4, rot: face(x, z) });
    for (const [x, z, k] of [[-24, -2, 'Barrel'], [-25, 0, 'Crate'], [20, 12, 'Barrel'], [33, 12, 'Crate'], [12, -12, 'Bench_1'], [-10, -8, 'Bench_1'], [6, 10, 'Bags'], [-30, -2, 'Cart']])
      this.place(k, x, z, { fit: k === 'Cart' ? 3.5 : 1.2, rot: Math.random() * 6 });
    this.place('Dummy', 38, -30, { fit: { h: 2 }, collide: 'circle' }); this.place('Dummy', 34, -34, { fit: { h: 2 }, collide: 'circle' });
    this.place('Bonfire_Lit', 6, -10, { fit: 1.6, collide: 'circle' });
    this.addFireLight(6, y + 1.2, -10, 0xffa050);
    // lanterns for the festival / night ambience
    this.lanterns = [];
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; const m = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffc070, emissive: 0xff9a40, emissiveIntensity: 2.2 })); m.position.set(Math.cos(a) * 14, y + 3.2, Math.sin(a) * 14); m.userData.keep = true; this.group.add(m); this.lanterns.push(m); }
    // interactables
    this.addInteract({ id: 'rosewood', label: 'Rosewood Cottage', x: -27, z: 27, r: 3.5, kind: 'house', prop: 'house_rosewood' });
    this.addInteract({ id: 'trial_chest', label: 'Locked chest', x: 20, z: 48, r: 2.2, kind: 'chest', lock: 'lockpick', loot: ['ledger'], owner: 'crown', crime: 30 });
    this.chestModel(20, 48, 'trial_chest');
    this.addInteract({ id: 'notice', label: 'Guild board', x: -14, z: -8, r: 2.2, kind: 'board' });
    this.board = this.place('Crate', -14, -9, { fit: 1.4 });
    this.addInteract({ id: 'altar', label: 'Astral Ascent altar (respec)', x: -30, z: -12, r: 2.4, kind: 'altar' });
    const altar = new THREE.Mesh(new THREE.OctahedronGeometry(0.8, 0), new THREE.MeshStandardMaterial({ color: 0x9b7bff, emissive: 0x7a4dff, emissiveIntensity: 1.6, metalness: 0.2, roughness: 0.2 }));
    altar.position.set(-30, y + 1.6, -12); altar.userData.keep = true; this.group.add(altar); this.anim.push((dt, t) => { altar.rotation.y += dt; altar.position.y = y + 1.6 + Math.sin(t * 2) * 0.15; });
    this.addInteract({ id: 'forge', label: 'Forge (smithing)', x: 24, z: 24, r: 2.6, kind: 'forge' });
    this.addInteract({ id: 'stall_corner', label: 'Corner Market Stall', x: -16, z: 12, r: 2.4, kind: 'stall' });
  }
  chestModel(x, z, id, parent = this.group, y = null) { const c = this.place('Chest', x, z, { fit: 1.3, parent, y, collide: 'box' }); c.userData.id = id; c.userData.keep = true; (this.chests = this.chests || {})[id] = c; return c; }
  addFireLight(x, y, z, color, parent = this.group, dist = 18) {
    if (this.lights.length >= 6) return null;
    const l = new THREE.PointLight(color, 0, dist, 1.6); l.position.set(x, y, z); parent.add(l); this.lights.push(l); l.userData.base = 30; return l;
  }
  buildOutskirts() {
    // stables
    this.place('Stable', -80, 10, { fit: 12, rot: Math.PI / 2 });
    for (let i = 0; i < 5; i++) this.place('Fence', -68, -4 + i * 3.2, { fit: 3.2, rot: Math.PI / 2, pad: 0.6 });
    this.place('Hay', -74, -6, { fit: 1.8 });
    // farm
    this.place('Mill', -40, 116, { fit: 12 });
    this.buildings.millview = this.place('House_4', -20, 124, { fit: 9, rot: Math.PI });
    this.addInteract({ id: 'millview', label: 'Millview House', x: -20, z: 118, r: 3.5, kind: 'house', prop: 'house_millview' });
    const wheat = this.assets.parts('Wheat');
    if (wheat.length) {
      const mats = []; for (let i = 0; i < 18; i++) for (let j = 0; j < 10; j++) { const x = 4 + i * 1.6, z = 90 + j * 1.6; mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, this.ground(x, z), z), new THREE.Quaternion(), new THREE.Vector3(1.4, 1.4, 1.4))); }
      for (const p of wheat) { const im = new THREE.InstancedMesh(p.geo, p.mat, mats.length); mats.forEach((m, i) => im.setMatrixAt(i, m)); im.receiveShadow = true; this.group.add(im); }
    }
    for (let i = 0; i < 9; i++) this.place('Fence', 2 + i * 3.2, 87, { fit: 3.2, pad: 0.6 });
    // the player's plot
    const plot = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5a3c22, roughness: 1 }));
    plot.position.set(-30, this.ground(-30, 92) + 0.06, 92); plot.userData.keep = true; this.group.add(plot); this.plotMesh = plot;
    this.addInteract({ id: 'plot', label: 'Field plot', x: -30, z: 92, r: 3.5, kind: 'plot' });
    // lake lilypads
    const lily = this.assets.parts('Lilypad');
    if (lily.length) { const mats = []; for (let i = 0; i < 40; i++) { const a = i * 2.4, d = W.lake.r * (0.55 + (i % 7) / 20); const x = W.lake.x + Math.cos(a) * d, z = W.lake.z + Math.sin(a) * d; mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, WATER + 0.03, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), new THREE.Vector3(2, 2, 2))); } for (const p of lily) { const im = new THREE.InstancedMesh(p.geo, p.mat, mats.length); mats.forEach((m, i) => im.setMatrixAt(i, m)); this.group.add(im); } }
    // Frostspire overlook marker
    this.place('Watchtower', 120, -370, { fit: { h: 9 }, collide: 'circle' });
  }
  buildBridge() {
    const z = 11, xc = riverX(z), len = 46, wdt = 6;
    const top = WATER + 2.6;
    const mat = new THREE.MeshStandardMaterial({ map: this.assets.tex.cobble, normalMap: this.assets.tex.cobble_n || null, roughness: 0.85 });
    if (mat.map) { mat.map = mat.map.clone(); mat.map.repeat.set(len / 4, wdt / 4); mat.map.needsUpdate = true; }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(len, 1.2, wdt), mat); deck.position.set(xc, top - 0.6, z); deck.castShadow = deck.receiveShadow = true; this.group.add(deck);
    const stone = new THREE.MeshStandardMaterial({ color: 0x8a8578, roughness: 0.9 });
    for (const s of [-1, 1]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 1, 0.5), stone); rail.position.set(xc, top + 0.5, z + s * (wdt / 2 - 0.25)); rail.castShadow = true; this.group.add(rail); this.col.box(xc, z + s * (wdt / 2 + 0.1), len / 2, 0.35, 0, 'rail'); }
    for (const dx of [-12, 0, 12]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, 8, 10), stone); p.position.set(xc + dx, top - 4.6, z); this.group.add(p); }
    this.col.platform(xc, z, len / 2 + 2, wdt / 2, top);
  }
  buildRuin() {
    const { x, z } = W.ruin;
    this.place('Watchtower', x + 6, z - 8, { fit: { h: 14 }, collide: 'circle' });
    const broken = [[-10, -12, 0], [-10, 0, 0], [8, 10, Math.PI / 2], [-2, 12, Math.PI / 2], [14, -2, 0]];
    for (const [dx, dz, r] of broken) { const w = this.place('WallBricks', x + dx, z + dz, { fit: 7, rot: r, collide: 'box' }); w.scale.y *= 0.55 + Math.random() * 0.3; w.rotation.z = (Math.random() - 0.5) * 0.08; }
    this.place('Bonfire_Lit', x - 2, z, { fit: 1.6, collide: 'circle' }); this.addFireLight(x - 2, this.ground(x - 2, z) + 1.3, z, 0xff8a40);
    for (const [dx, dz, k] of [[-4, 4, 'Crate'], [-5, 5.5, 'Barrel'], [3, 5, 'Bags'], [2, -4, 'Crate']]) this.place(k, x + dx, z + dz, { fit: 1.3 });
    this.addInteract({ id: 'ruin_chest', label: 'Old Watch strongbox', x: x + 10, z: z - 10, r: 2.2, kind: 'chest', lock: 'k_ruin', loot: ['w_fang', 'gold:60', 'r_relic'] });
    this.chestModel(x + 10, z - 10, 'ruin_chest');
  }
  buildRift() {
    const { x, z } = W.rift; const y = this.ground(x, z);
    const arch = this.place('Arch', x, z, { fit: 10, collide: null });
    const bb = new THREE.Box3().setFromObject(arch); const h = bb.max.y - y;
    for (const s of [-1, 1]) this.col.circle(x + s * 4.2, z, 1.2, 'arch');
    const u = { t: { value: 0 } };
    const portal = new THREE.Mesh(new THREE.CircleGeometry(3.2, 48), new THREE.ShaderMaterial({ uniforms: u, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float t; varying vec2 vUv; void main(){ vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x); float sw = sin(a * 5.0 + r * 12.0 - t * 3.0) * 0.5 + 0.5; vec3 c = mix(vec3(0.4,0.2,1.0), vec3(1.0,0.35,0.85), sw) * (1.2 - r) * 2.2 + vec3(0.2,0.9,1.0) * pow(1.0 - r, 6.0) * 2.0; gl_FragColor = vec4(c, smoothstep(1.0, 0.75, r)); }' }));
    portal.position.set(x, y + Math.min(h * 0.45, 3.6), z); portal.userData.keep = true; this.group.add(portal); this.portalOut = portal;
    this.anim.push((dt) => { u.t.value += dt; });
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; this.place(i % 2 ? 'Rock_Moss_5' : 'Rock_3', x + Math.cos(a) * 9, z + Math.sin(a) * 9 + 3, { fit: 2 + (i % 3), rot: a, collide: 'circle' }); }
    this.addFireLight(x, y + 3, z, 0xa070ff, this.group, 24);
    this.addInteract({ id: 'rift_enter', label: 'Enter the Astral Rift', x, z: z + 1.5, r: 3.5, kind: 'portal', to: 'dungeon' });
  }
  buildHighmarch() {
    const { x, z } = W.highmarch;
    this.place('Banner', x, z, { fit: { h: 6 }, collide: 'circle' });
    this.addInteract({ id: 'highmarch', label: 'Highmarch claim', x, z, r: 4, kind: 'settlement' });
    this.settleSlots = [[-14, -10], [12, -12], [-16, 10], [14, 12], [0, -20], [0, 20]].map(([dx, dz]) => [x + dx, z + dz]);
  }
  renderSettlement(S) {
    const g = this.settlementGroup; while (g.children.length) g.remove(g.children[0]);
    for (const b of S.settlement.buildings || []) { const def = C.SETTLEMENT_BUILDINGS[b.key]; const slot = this.settleSlots[b.slot]; if (def && slot) { const o = this.place(def.model, slot[0], slot[1], { fit: b.key === 'hall' ? { h: 14 } : b.key === 'spire' ? { h: 16 } : 9, parent: g, rot: Math.atan2(W.highmarch.x - slot[0], W.highmarch.z - slot[1]) });
      if (def.dark) { const m = new THREE.MeshStandardMaterial({ color: 0x241a30, roughness: 0.6, emissive: 0x3a0a6a, emissiveIntensity: 0.5 }); o.traverse((x) => { if (x.isMesh) x.material = m; }); } } }
  }
  // ---------------- dungeon interior (off-map at W.dungeon) ----------------
  buildDungeon() {
    const ox = W.dungeon.x, oz = W.dungeon.z, T = 6, g = this.dungeonGroup;
    const floorMat = new THREE.MeshStandardMaterial({ map: this.assets.tex.cobble, normalMap: this.assets.tex.cobble_n || null, color: 0x8a86a0, roughness: 0.8 });
    // room rectangles in tiles: entry hall, corridor, antechamber, arena
    const rooms = [{ x: 0, z: 0, w: 5, d: 4 }, { x: 2, z: -3, w: 1, d: 3 }, { x: 1, z: -6, w: 3, d: 3 }, { x: -1, z: -12, w: 7, d: 6 }];
    const solid = new Set(); const open = (i, j) => rooms.some((r) => i >= r.x && i < r.x + r.w && j >= r.z && j < r.z + r.d);
    let minI = 1e9, maxI = -1e9, minJ = 1e9, maxJ = -1e9;
    for (const r of rooms) { minI = Math.min(minI, r.x); maxI = Math.max(maxI, r.x + r.w); minJ = Math.min(minJ, r.z); maxJ = Math.max(maxJ, r.z + r.d); }
    for (let i = minI; i < maxI; i++) for (let j = minJ; j < maxJ; j++) if (open(i, j)) {
      const cx = ox + i * T + T / 2, cz = oz + j * T + T / 2;
      this.place('Floor_Modular', cx, cz, { fit: T, y: 0, parent: g, collide: null, shadow: false });
      this.col.platform(cx, cz, T / 2, T / 2, 0);
      for (const [di, dj, rot] of [[1, 0, Math.PI / 2], [-1, 0, Math.PI / 2], [0, 1, 0], [0, -1, 0]]) if (!open(i + di, j + dj)) {
        const wx = cx + di * T / 2, wz = cz + dj * T / 2; const k = wx + ',' + wz; if (solid.has(k)) continue; solid.add(k);
        this.place('Wall_Modular', wx, wz, { fit: T, y: 0, rot, parent: g, collide: null, shadow: false });
        this.col.box(wx, wz, rot ? 0.5 : T / 2, rot ? T / 2 : 0.5, 0, 'dwall');
      }
    }
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(80, 120).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x120c1e, roughness: 1 }));
    ceil.position.set(ox + 10, 6.5, oz - 20); g.add(ceil);
    const P = (i, j) => [ox + i * T + T / 2, oz + j * T + T / 2];
    this.dungeonSpawn = new THREE.Vector3(P(2, 2)[0], 0, P(2, 2)[1] - 1);
    // torches + columns + decor
    for (const [i, j] of [[0, 0], [4, 0], [0, 3], [4, 3], [1, -6], [3, -6], [-1, -12], [5, -12], [-1, -7], [5, -7]]) { const [x, z] = P(i, j); this.place('Column', x, z, { fit: { h: 6 }, y: 0, parent: g, collide: 'circle', shadow: false }); }
    for (const [i, j] of [[1, 0], [3, 3], [2, -5], [0, -9], [4, -9]]) { const [x, z] = P(i, j); this.place('Torch', x, z, { fit: { h: 1.6 }, y: 2.4, parent: g, collide: null }); }
    for (const [i, j, k] of [[0, 2, 'Skull'], [4, 1, 'Cobweb'], [2, -4, 'Skull'], [0, -11, 'Banner_wall'], [4, -11, 'Banner_wall'], [1, -8, 'Trap_spikes'], [3, 1, 'Skull']]) { const [x, z] = P(i, j); this.place(k, x, z, { fit: k === 'Banner_wall' ? { h: 4 } : 1.4, y: 0, parent: g, collide: null, shadow: false }); }
    this.dungeonLights = [];
    for (const [i, j, c] of [[2, 1, 0xff9a50], [2, -5, 0x9a6bff], [2, -9, 0xff5ad0]]) { const [x, z] = P(i, j); const l = new THREE.PointLight(c, 40, 26, 1.5); l.position.set(x, 4.5, z); g.add(l); this.dungeonLights.push(l); }
    const amb = new THREE.AmbientLight(0x3a2a6a, 0.35); g.add(amb);
    // the sealed gate between antechamber and arena
    const [gx, gz] = P(2, -6); const gate = this.place('Arch_bars', gx, gz + 0.2, { fit: T, y: 0, parent: g, collide: null }); gate.userData.keep = true;
    this.gate = { mesh: gate, col: this.col.box(gx, gz, T / 2, 0.6, 0, 'gate') };
    this.addInteract({ id: 'rift_gate', label: 'Sealed gate', x: gx, z: gz + 2, r: 2.6, kind: 'door', lock: 'k_rift', dungeon: true });
    // hidden rift cache (only visible with Rift Sight / Wayfinder)
    const [cx, cz] = P(0, -5); this.cache = this.chestModel(cx, cz, 'rift_cache', g, 0); this.cache.visible = false;
    this.addInteract({ id: 'rift_cache', label: 'Hidden rift cache', x: cx, z: cz, r: 2.2, kind: 'chest', hidden: true, loot: ['m_core', 'm_core', 'p_mana', 'gold:45'], dungeon: true });
    this.addInteract({ id: 'rift_exit', label: 'Leave the Rift', x: P(2, 3)[0], z: P(2, 3)[1] + 1, r: 2.5, kind: 'portal', to: 'world', dungeon: true });
    const ex = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.18, 10, 40), new THREE.MeshStandardMaterial({ color: 0x59d6ff, emissive: 0x59d6ff, emissiveIntensity: 1.6 }));
    ex.position.set(P(2, 3)[0], 2, P(2, 3)[1] + 2.2); ex.userData.keep = true; g.add(ex); this.anim.push((dt) => { ex.rotation.z += dt; });
    this.arenaCenter = new THREE.Vector3(...[P(2, -9)[0], 0, P(2, -9)[1]]);
    this.hallSpots = [P(1, 1), P(3, 2), P(2, -7), P(0, 0), P(4, 2)].map(([x, z]) => new THREE.Vector3(x, 0, z));
  }
  openGate() { if (!this.gate) return; this.gate.mesh.visible = false; this.col.remove(this.gate.col); }
  update(dt, t, nightAmt) {
    for (const f of this.anim) f(dt, t);
    for (const l of this.lights) l.intensity = (l.userData.base || 20) * (0.55 + 0.45 * nightAmt) * (0.9 + Math.sin(t * 13 + l.position.x) * 0.06 + Math.sin(t * 7.3) * 0.04);
    if (this.lanterns) for (const m of this.lanterns) m.visible = nightAmt > 0.3;
  }
  setDungeon(on) { this.dungeonGroup.visible = on; this.group.visible = !on; }
}
