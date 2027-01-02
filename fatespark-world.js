// Fatespark: Another Life — the single-region slice: the town of Brightwater, the Whisperwood wilds, the Thornhat raider
// camp, the ruined Glimmer Hollow and the Hillcrest plot. Built from the CC0 models and the renderer Aethelgard already
// ships (served from /aethelgard/), plus procedural terrain, crystals and slimes (original code).
import * as THREE from 'three';
import { mergeGeometries } from '/aethelgard/vendor/addons/utils/BufferGeometryUtils.js';
import { dequantize } from '/aethelgard/js/assets.js';

export const SIZE = 330, HALF = SIZE / 2, LIMIT = 150;
export const TOWN = { x: 0, z: 0, r: 44 };
export const HOLLOW = { x: -56, z: -124, r: 18, y: -3.2 };
export const CAMP = { x: 50, z: -112 };
export const PLOT = { x: 62, z: 10, r: 11, y: 1.2 };
export const SPAWNS = { gate: { x: 0, z: -36, yaw: 0 }, mill: { x: -26, z: 20, yaw: Math.PI * 0.75 }, inn: { x: 13, z: -4, yaw: Math.PI * 0.6 }, hollow: { x: -56, z: -120, yaw: Math.PI }, home: { x: 58, z: 14, yaw: -Math.PI / 2 } };

// ---------- noise + height ----------
function hsh(x, z) { let h = (x * 374761393 + z * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vn(x, z) { const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf); const a = hsh(xi, zi), b = hsh(xi + 1, zi), c = hsh(xi, zi + 1), d = hsh(xi + 1, zi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
export function fbm(x, z, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vn(x * f, z * f); f *= 2.03; a *= 0.5; } return s; }
const sm = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
function segD(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(px - ax - dx * t, pz - az - dz * t); }
const ROAD = [[0, 30], [0, -40], [4, -70], [-6, -100], [-30, -118], [-46, -122]], ROAD2 = [[4, -70], [24, -92], [44, -108]], ROAD3 = [[30, 4], [52, 8]];
export function roadDist(x, z) { let d = 1e9; for (const P of [ROAD, ROAD2, ROAD3]) for (let i = 0; i < P.length - 1; i++) d = Math.min(d, segD(x, z, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1])); return d; }
export function heightAt(x, z) {
  let h = (fbm(x * 0.012 + 7, z * 0.012 - 3) - 0.5) * 16 + (fbm(x * 0.045, z * 0.045) - 0.5) * 2.2;
  // rim hills at the edge of the region
  const e = Math.max(Math.abs(x), Math.abs(z)); h += sm(120, 165, e) * 22;
  // flatten town, plot, camp, road
  const dt = Math.hypot(x - TOWN.x, z - TOWN.z); h = lerp(0, h, sm(TOWN.r - 2, TOWN.r + 22, dt));
  const dp = Math.hypot(x - PLOT.x, z - PLOT.z); h = lerp(PLOT.y, h, sm(PLOT.r + 1, PLOT.r + 12, dp));
  const dc = Math.hypot(x - CAMP.x, z - CAMP.z); h = lerp(h * 0.3 + 0.6, h, sm(9, 20, dc));
  const rd = roadDist(x, z); h = lerp(h * 0.55, h, sm(2.5, 8, rd));
  // the hollow: a sunken bowl
  const dh = Math.hypot(x - HOLLOW.x, z - HOLLOW.z); h = lerp(HOLLOW.y, h, sm(HOLLOW.r - 3, HOLLOW.r + 9, dh));
  return h;
}

// ---------- colliders (circles + rotated boxes in a spatial hash) ----------
export class Colliders {
  constructor() { this.cell = 16; this.map = new Map(); }
  key(i, j) { return i * 100003 + j; }
  insert(o, x0, z0, x1, z1) { for (let i = Math.floor(x0 / this.cell); i <= Math.floor(x1 / this.cell); i++) for (let j = Math.floor(z0 / this.cell); j <= Math.floor(z1 / this.cell); j++) { const k = this.key(i, j); (this.map.get(k) || this.map.set(k, []).get(k)).push(o); } }
  circle(x, z, r, tag) { const o = { t: 'c', x, z, r, tag }; this.insert(o, x - r, z - r, x + r, z + r); return o; }
  box(x, z, hw, hd, rot = 0, tag, yTop = 1e9) { const o = { t: 'b', x, z, hw, hd, c: Math.cos(rot), s: Math.sin(rot), tag, yTop }; const e = Math.hypot(hw, hd); this.insert(o, x - e, z - e, x + e, z + e); return o; }
  resolve(pos, r) {
    let hit = false; const seen = new Set();
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const list = this.map.get(this.key(Math.floor(pos.x / this.cell) + di, Math.floor(pos.z / this.cell) + dj)); if (!list) continue;
      for (const o of list) {
        if (o.dead || seen.has(o)) continue; seen.add(o);
        if (o.t === 'c') { const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz), m = o.r + r; if (d < m && d > 1e-5) { pos.x = o.x + dx / d * m; pos.z = o.z + dz / d * m; hit = true; } }
        else {
          const dx = pos.x - o.x, dz = pos.z - o.z; const lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c;
          const cx = Math.max(-o.hw, Math.min(o.hw, lx)), cz = Math.max(-o.hd, Math.min(o.hd, lz)); const ex = lx - cx, ez = lz - cz; const d = Math.hypot(ex, ez);
          if (d < r) { hit = true; let nx, nz; if (d < 1e-5) { const px = o.hw - Math.abs(lx), pz = o.hd - Math.abs(lz); if (px < pz) { nx = Math.sign(lx) * (px + r); nz = 0; } else { nx = 0; nz = Math.sign(lz) * (pz + r); } } else { nx = ex / d * (r - d); nz = ez / d * (r - d); } pos.x += nx * o.c - nz * o.s; pos.z += nx * o.s + nz * o.c; }
        }
      }
    }
    return hit;
  }
  firstHit(a, b, pad = 0.3) {
    const n = Math.max(2, Math.ceil(a.distanceTo(b) / 0.35));
    for (let i = 1; i <= n; i++) { const t = i / n, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
      for (const o of this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) || []) { if (o.t !== 'b' || y > o.yTop) continue; const dx = x - o.x, dz = z - o.z; const lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c; if (Math.abs(lx) < o.hw + pad && Math.abs(lz) < o.hd + pad) return Math.max(0, (i - 1) / n); } }
    return 1;
  }
}

// ---------- see-through dither for anything between the camera and the hero (trees, rocks, roofs) ----------
export const FADEU = { fsCam: { value: new THREE.Vector3(0, -1e4, 0) }, fsHead: { value: new THREE.Vector3(0, -1e4, 0) } };
function addFade(mat, key) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, FADEU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFsWP;').replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 fw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        fw = instanceMatrix * fw;
      #endif
        vFsWP = (modelMatrix * fw).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform vec3 fsCam, fsHead; varying vec3 vFsWP;
      float fsBayer(vec2 p){ p = mod(floor(p), 4.0); float a = mod(p.x, 2.0), b = mod(p.y, 2.0), c = floor(p.x * 0.5), d = floor(p.y * 0.5); return (8.0 * mod(a + b, 2.0) + 4.0 * b + 2.0 * mod(c + d, 2.0) + d + 0.5) / 16.0; }
      float fsSeg(vec3 p, vec3 a, vec3 b, out float t){ vec3 ab = b - a; t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0); return distance(p, a + ab * t); }`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      { float t1; float dh = fsSeg(vFsWP, fsCam, fsHead, t1);
        float occ = (1.0 - smoothstep(1.0, 2.0, dh)) * (1.0 - smoothstep(0.86, 0.98, t1));
        float nearC = 1.0 - smoothstep(1.4, 3.0, distance(vFsWP, fsCam));
        float fade = max(occ, nearC); if (fade > 0.0 && fade >= fsBayer(gl_FragCoord.xy)) discard; }`);
  };
  mat.customProgramCacheKey = () => 'fs-fade-' + key;
  return mat;
}
// a model's parts → one geometry with material colours baked into vertex colours (leafy parts brighter, rounder shading)
function bakedGeometry(parts) {
  const geos = [];
  for (const { geo, mat } of parts) {
    const g = geo.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const c = (mat && mat.color ? mat.color : new THREE.Color(0x88aa66)).clone(); const hsl = {};
    const leaf = c.g > c.r * 1.2 && c.g > c.b * 1.05;
    if (leaf) { c.getHSL(hsl); c.setHSL(hsl.h - 0.02, Math.min(1, hsl.s * 1.35), Math.min(0.6, hsl.l * 1.15));
      g.computeBoundingBox(); const ctr = g.boundingBox.getCenter(new THREE.Vector3()), half = g.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(0.5).addScalar(0.001);
      const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), nn = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) { v.set(p.getX(i), p.getY(i), p.getZ(i)).sub(ctr).divide(half).normalize(); nn.set(n.getX(i), n.getY(i), n.getZ(i)).lerp(v, 0.85).normalize(); n.setXYZ(i, nn.x, nn.y, nn.z); } }
    const col = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < col.length; i += 3) { col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g.index ? g : g.toNonIndexed());
  }
  const all = geos.every((g) => g.index) ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g));
  return mergeGeometries(all, false);
}

export class World {
  constructor(game) {
    this.g = game; this.engine = game.engine; this.assets = game.assets; this.scene = game.scene; this.q = game.engine.q;
    this.col = new Colliders(); this.group = new THREE.Group(); this.scene.add(this.group);
    this.nodes = []; this.stations = []; this.anim = []; this.plotGroup = new THREE.Group(); this.scene.add(this.plotGroup);
  }
  ground(x, z) { return heightAt(x, z); }
  place(key, x, z, { rot = 0, fit = null, y = null, collide = 'box', pad = 0.85, parent = this.group, tint = null } = {}) {
    const o = this.assets.prop(key);
    const box = new THREE.Box3().setFromObject(o); const sz = box.getSize(new THREE.Vector3());
    const s = fit ? (fit.h ? fit.h / Math.max(sz.y, 0.01) : fit / Math.max(sz.x, sz.z, 0.01)) : 1;
    o.scale.setScalar(s); o.rotation.y = rot; o.position.set(x, y == null ? this.ground(x, z) : y, z);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = this.q.shadow > 0; m.receiveShadow = true; if (tint) { m.material = m.material.clone(); m.material.color.lerp(new THREE.Color(tint), 0.5); } } });
    o.updateMatrixWorld(true); parent.add(o);
    if (collide) {
      const hx = sz.x * s / 2 * pad, hz = sz.z * s / 2 * pad;
      const lc = box.getCenter(new THREE.Vector3()).multiplyScalar(s); const ox = lc.x * Math.cos(rot) + lc.z * Math.sin(rot), oz = -lc.x * Math.sin(rot) + lc.z * Math.cos(rot);
      const wb = new THREE.Box3().setFromObject(o);
      if (collide === 'circle') this.col.circle(x + ox, z + oz, Math.max(hx, hz), key); else this.col.box(x + ox, z + oz, hx, hz, -rot, key, wb.max.y);
    }
    return o;
  }
  build() {
    this.buildGround(); this.buildTown(); this.buildWilds(); this.buildHollow(); this.buildCamp(); this.buildPlot(); this.buildVeg();
    this.batchStatic(this.group);
    // buildings and props dissolve too when they sit between the camera and the hero
    const seen = new Set(); this.group.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.material && !Array.isArray(o.material) && o.material.isMeshStandardMaterial && !seen.has(o.material) && !o.material.onBeforeCompile.toString().includes('fsCam')) { seen.add(o.material); if (o.material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile) addFade(o.material, 'prop'); } });
  }
  // ---------- terrain ----------
  buildGround() {
    const seg = this.q.seg >= 96 ? 150 : this.q.seg >= 64 ? 120 : 90;
    const g = new THREE.PlaneGeometry(SIZE, SIZE, seg, seg); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
    const grassA = new THREE.Color('#7fd65a'), grassB = new THREE.Color('#3fae5c'), meadow = new THREE.Color('#b6e36a'), forest = new THREE.Color('#2f8f5a'), path = new THREE.Color('#e8cf9a'), hollowC = new THREE.Color('#5a4a9a'), hollowC2 = new THREE.Color('#3a7a9a'), rim = new THREE.Color('#7a9a6a');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i); const y = heightAt(x, z); p.setY(i, y);
      const n = fbm(x * 0.08, z * 0.08, 3);
      c.copy(grassA).lerp(grassB, sm(0.3, 0.72, n)); c.lerp(new THREE.Color('#2f7f4a'), sm(0.55, 0.85, fbm(x * 0.2 + 5, z * 0.2, 2)) * 0.35); c.lerp(new THREE.Color('#d8f08a'), sm(0.6, 0.9, fbm(x * 0.15 - 9, z * 0.15 + 4, 2)) * 0.3);
      if (z < -50) c.lerp(forest, sm(-50, -75, z) * 0.7);
      c.lerp(meadow, sm(0.62, 0.8, fbm(x * 0.03 + 11, z * 0.03, 2)) * 0.5);
      c.lerp(rim, sm(125, 160, Math.max(Math.abs(x), Math.abs(z))) * 0.6);
      const rd = roadDist(x, z); c.lerp(path, (1 - sm(1.6, 3.4, rd)) * 0.9);
      const dh = Math.hypot(x - HOLLOW.x, z - HOLLOW.z); c.lerp(hollowC.clone().lerp(hollowC2, n), 1 - sm(HOLLOW.r - 4, HOLLOW.r + 4, dh));
      const dp = Math.hypot(x - PLOT.x, z - PLOT.z); if (dp < PLOT.r) c.lerp(meadow, 0.35);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    const tex = this.assets.tex.grass; if (tex) { tex.repeat.set(SIZE / 7, SIZE / 7); }
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: tex || null, roughness: 0.95, metalness: 0 });
    if (tex) { m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n vec4 texelColor = texture2D( map, vMapUv ); float tl = dot(texelColor.rgb, vec3(0.3,0.59,0.11)); diffuseColor.rgb *= mix(0.6, 1.32, smoothstep(0.04, 0.55, tl));\n#endif'); }; m.customProgramCacheKey = () => 'fs-ground'; }
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.userData.keep = true; this.scene.add(mesh); this.groundMesh = mesh;
    // cobbled plaza
    const ct = this.assets.tex.cobble; if (ct) { ct.repeat.set(6, 6); }
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(13, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: ct || null, color: '#f4e6ff', roughness: 0.9 }));
    plaza.position.y = 0.04; plaza.receiveShadow = true; plaza.userData.keep = true; this.scene.add(plaza);
    // a pond west of town
    const pond = new THREE.Mesh(new THREE.CircleGeometry(9, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#4ad6ff', roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.82, emissive: '#0a3a6a', emissiveIntensity: 0.4 }));
    pond.position.set(-62, heightAt(-62, -10) + 0.35, -10); pond.userData.keep = true; this.scene.add(pond); this.col.circle(-62, -10, 8, 'pond');
  }
  // ---------- Brightwater ----------
  buildTown() {
    const face = (x, z) => Math.atan2(-x, -z);
    this.place('Well', 0, 0, { fit: 3.2, collide: 'circle' });
    this.forge = this.place('Blacksmith', -20, -8, { fit: 13, rot: face(-20, -8) + Math.PI / 2 });
    this.inn = this.place('Inn', 20, -12, { fit: 14, rot: face(20, -12) - Math.PI / 2 });
    this.place('House_2', -18, 16, { fit: 10, rot: face(-18, 16) });
    this.place('House_3', 26, 26, { fit: 9, rot: face(26, 26) });
    this.place('House_1', -30, -24, { fit: 9, rot: face(-30, -24) });
    this.place('House_4', 30, -34, { fit: 9, rot: face(30, -34) });
    this.place('Bell_Tower', -4, 34, { fit: { h: 17 }, rot: 0.3 });
    this.place('Mill', -34, 26, { fit: 12, rot: 0.9 });
    for (const [x, z, k] of [[9, 11, 'MarketStand_1'], [14, 4, 'MarketStand_2']]) this.place(k, x, z, { fit: 3.6, rot: face(x, z) });
    for (const [x, z, k, f] of [[-14, -3, 'Barrel', 1.1], [-15, -5, 'Crate', 1.2], [16, 8, 'Crate', 1.1], [11, -6, 'Bench_1', 2], [-6, 12, 'Bench_1', 2], [20, 14, 'Cart', 3.5], [-24, 6, 'Hay', 1.8]]) this.place(k, x, z, { fit: f, rot: (x * 7 + z) % 6 });
    // gate (north) and fence ring
    for (const gx of [-4.2, 4.2]) this.place('Banner', gx, -42, { fit: { h: 5 }, collide: 'circle' });
    const R = 44; for (let i = 0; i < 40; i++) { const a = (i + 0.5) / 40 * Math.PI * 2; const x = Math.sin(a) * R, z = -Math.cos(a) * R; if (Math.abs(x) < 7 && z < 0) continue; if (x > 20 && Math.abs(z - 6) < 8) continue; if (Math.abs(x) < 7 && z > 0) continue; this.place('Fence', x, z, { fit: 7, rot: -a, pad: 0.5, y: this.ground(x, z) }); }
    // stations
    this.station('forge', -12.5, -4.5, 'Forge', '⚒️'); this.place('Bonfire_Lit', -13.5, -7.2, { fit: 1.2, collide: 'circle' });
    this.station('cauldron', -12, 11, 'Cauldron', '⚗️'); this.cauldronMesh(-12.8, 12.4);
    this.station('market', 11.5, 8, 'Market', '🛒');
    this.station('inn', 13.5, -6.5, 'Lantern Inn', '🏮');
    this.station('land', 30, 5, 'Land Office', '📜'); this.place('Banner', 31.5, 3.5, { fit: { h: 3.2 }, collide: 'circle' });
    this.station('commons', -2, 24, 'Commons Garden', '🌱');
    this.fieldPlots = [];
    for (let i = 0; i < 3; i++) this.fieldPlot('c' + (i + 1), -6 + i * 4, 21);
  }
  station(id, x, z, label, icon) { const s = { id, x, z, r: 3.2, label, icon }; this.stations.push(s); return s; }
  cauldronMesh(x, z) {
    const grp = new THREE.Group(); const y = this.ground(x, z);
    const pot = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), new THREE.MeshStandardMaterial({ color: '#3a3550', roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide }));
    pot.rotation.x = Math.PI; pot.position.y = 0.75;
    const brew = new THREE.Mesh(new THREE.CircleGeometry(0.6, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#6dffb0', emissive: '#2aff9a', emissiveIntensity: 1.2 }));
    brew.position.y = 0.92; grp.add(pot, brew); grp.position.set(x, y, z); grp.userData.keep = true; this.group.add(grp); this.col.circle(x, z, 0.8, 'cauldron');
    this.anim.push((t) => { brew.material.emissiveIntensity = 0.9 + Math.sin(t * 3) * 0.3; });
  }
  fieldPlot(id, x, z, parent = this.group) {
    const y = this.ground(x, z);
    const soil = new THREE.Mesh(new THREE.BoxGeometry(3, 0.3, 3), new THREE.MeshStandardMaterial({ color: '#7a5236', roughness: 1 }));
    soil.position.set(x, y + 0.1, z); soil.receiveShadow = true; soil.userData.keep = true; parent.add(soil);
    const crop = new THREE.Group(); crop.position.set(x, y + 0.25, z); crop.userData.keep = true; parent.add(crop);
    const p = { id, x, z, crop }; this.fieldPlots.push(p); return p;
  }
  setCrop(plot, stage, kind) { // stage: null | 0..1 grow | 'ready'
    const grp = plot.crop; while (grp.children.length) grp.remove(grp.children[0]);
    if (stage == null) return;
    const ready = stage === 'ready'; const k = ready ? 1 : Math.max(0.15, stage);
    const mat = new THREE.MeshStandardMaterial({ color: kind === 'wheat' ? '#ffd36b' : '#6dffb0', emissive: ready ? (kind === 'wheat' ? '#7a5a00' : '#0a7a4a') : '#000', emissiveIntensity: ready ? 0.6 : 0, roughness: 0.7 });
    for (let i = 0; i < 9; i++) { const s = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.9 * k, 5), mat); s.position.set((i % 3 - 1) * 0.9, 0.45 * k, (Math.floor(i / 3) - 1) * 0.9); grp.add(s); }
  }
  // ---------- Whisperwood: gathering nodes ----------
  buildWilds() {
    const ore = [[-20, -60], [26, -64], [-36, -88], [38, -84], [14, -128]];
    ore.forEach(([x, z], i) => this.node('ore' + i, 'iron_ore', x, z));
    const herbs = [[-12, -74], [18, -100], [-24, -104], [34, -70], [-44, -70], [8, -56]];
    herbs.forEach(([x, z], i) => this.node('herb' + i, 'herb', x, z));
    const wood = [[-30, -62], [30, -118], [-8, -140], [44, -60]];
    wood.forEach(([x, z], i) => this.node('wood' + i, 'wood', x, z));
    this.place('Bench_1', 6, -60, { fit: 2 }); this.place('Cart', -10, -58, { fit: 3.4, rot: 1.2 });
  }
  node(id, item, x, z) {
    const y = this.ground(x, z); let o;
    if (item === 'iron_ore' || item === 'glimmer_ore') {
      o = this.place(item === 'glimmer_ore' ? 'Rock_Moss_2' : 'Rock_1', x, z, { fit: 2.2, collide: 'circle', pad: 0.6 });
      const fleck = new THREE.MeshStandardMaterial({ color: item === 'glimmer_ore' ? '#7fe3ff' : '#ffb36b', emissive: item === 'glimmer_ore' ? '#2aa8ff' : '#7a3a00', emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.6 });
      const gg = new THREE.Group(); for (let i = 0; i < 5; i++) { const f = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), fleck); f.position.set(Math.cos(i * 1.3) * 0.8, 0.5 + (i % 2) * 0.5, Math.sin(i * 1.3) * 0.8); gg.add(f); }
      gg.position.set(x, y, z); gg.userData.keep = true; this.group.add(gg); o = gg;
    } else if (item === 'herb') { o = this.place('BushBerries_1', x, z, { fit: 1.8, collide: null }); o.userData.keep = true; }
    else if (item === 'wood') { o = this.place('WoodLog_Moss', x, z, { fit: 3, collide: 'circle', pad: 0.5 }); o.userData.keep = true; }
    else if (item === 'crystal') { o = this.crystal(x, z, 1.2); }
    const n = { id, item, x, z, r: 2.8, obj: o, ready: true, t: 0 }; this.nodes.push(n); return n;
  }
  crystal(x, z, s = 1, color = '#8c7bff') {
    const y = this.ground(x, z); const grp = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.92 });
    for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), m); c.scale.set(0.5, 1.6 + i * 0.3, 0.5); c.position.set(Math.cos(i * 1.7) * 0.4, 0.7 + i * 0.1, Math.sin(i * 1.7) * 0.4); c.rotation.z = Math.cos(i) * 0.35; grp.add(c); }
    grp.scale.setScalar(s); grp.position.set(x, y, z); grp.userData.keep = true; this.group.add(grp);
    this.anim.push((t) => { m.emissiveIntensity = 0.75 + Math.sin(t * 2 + x) * 0.25; });
    return grp;
  }
  // ---------- Glimmer Hollow (ruined dungeon bowl) ----------
  buildHollow() {
    const { x: hx, z: hz, r } = HOLLOW;
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; if (Math.abs(Math.sin(a - 0.6)) < 0.2 && Math.cos(a - 0.6) > 0) continue; const x = hx + Math.cos(a) * (r - 2), z = hz + Math.sin(a) * (r - 2); this.place(i % 3 ? 'Column' : 'Wall_Modular', x, z, { fit: i % 3 ? { h: 5 } : 4, rot: -a + Math.PI / 2, collide: i % 3 ? 'circle' : 'box' }); }
    const ea = 0.6, ex = hx + Math.cos(ea) * (r - 1), ez = hz + Math.sin(ea) * (r - 1); this.place('Arch', ex, ez, { fit: 6, rot: -ea + Math.PI / 2, collide: null });
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.4; this.place('Torch', hx + Math.cos(a) * 9, hz + Math.sin(a) * 9, { fit: { h: 2.2 }, collide: 'circle' }); }
    this.crystal(hx - 4, hz + 3, 1.6, '#ff7ad9'); this.crystal(hx + 6, hz - 5, 1.9, '#59d6ff'); this.crystal(hx - 8, hz - 7, 1.3, '#8c7bff');
    this.node('glim0', 'glimmer_ore', hx + 8, hz + 4); this.node('glim1', 'glimmer_ore', hx - 10, hz + 1);
    this.node('cry0', 'crystal', hx + 2, hz - 10); this.node('cry1', 'crystal', hx - 3, hz + 11);
    this.place('Chest', hx, hz - 2, { fit: 1.3 });
    const L = new THREE.PointLight('#a98bff', 6, 26, 1.6); L.position.set(hx, HOLLOW.y + 4, hz); this.scene.add(L); this.hollowLight = L;
  }
  // ---------- Thornhat raider camp (skirmish) ----------
  buildCamp() {
    const { x, z } = CAMP;
    this.place('Bonfire_Lit', x, z, { fit: 1.8, collide: 'circle' });
    for (const [dx, dz, k, f, r] of [[4, 3, 'Cart', 3.5, 0.8], [-4, 4, 'Crate', 1.3, 0.3], [-3, 5.5, 'Barrel', 1.1, 0], [5, -3, 'Hay', 1.8, 0.5], [-5, -4, 'Bags', 1.2, 0.2], [0, 7, 'Banner', 0, 0]]) this.place(k, x + dx, z + dz, { fit: k === 'Banner' ? { h: 4 } : f, rot: r, tint: k === 'Banner' ? '#ff4d6d' : null });
    const fire = new THREE.PointLight('#ff9a4d', 4, 14, 1.8); fire.position.set(x, this.ground(x, z) + 1.5, z); this.scene.add(fire);
    this.anim.push((t) => { fire.intensity = 3.4 + Math.sin(t * 13) * 0.4 + Math.sin(t * 7.3) * 0.3; });
  }
  // ---------- Hillcrest plot ----------
  buildPlot() {
    const { x, z, r } = PLOT;
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; if (i === 8) continue; const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; this.place('Fence', px, pz, { fit: 4.2, rot: -a + Math.PI / 2, pad: 0.4, collide: null }); }
    this.station('plot', x - r + 2, z, 'Hillcrest Plot', '🏡');
    this.saleSign = this.place('Banner', x - r + 1, z - 2.2, { fit: { h: 3 }, collide: 'circle', tint: '#ffd36b' }); this.saleSign.userData.keep = true;
  }
  ownPlot(owned) {
    const P = this.plotGroup; while (P.children.length) P.remove(P.children[0]);
    if (this.saleSign) this.saleSign.visible = !owned;
    this.fieldPlots = this.fieldPlots.filter((f) => !f.id.startsWith('h'));
    this.stations = this.stations.filter((s) => s.id !== 'home' && s.id !== 'homefield');
    if (!owned) return;
    const { x, z } = PLOT;
    this.place('House_1', x + 4, z - 3, { fit: 8, rot: -Math.PI / 2, parent: P });
    this.place('Hay', x + 5, z + 6, { fit: 1.8, parent: P }); this.place('Barrel', x - 1, z - 7, { fit: 1.1, parent: P });
    for (let i = 0; i < 4; i++) this.fieldPlot('h' + (i + 1), x - 5 + (i % 2) * 4, z + 3 + Math.floor(i / 2) * 4, P);
    this.station('home', x - 1, z - 2, 'Your Cottage', '🏡'); this.station('homefield', x - 3, z + 5, 'Your Garden', '🌱');
  }
  // ---------- instanced vegetation with see-through dither ----------
  buildVeg() {
    const dens = this.q.trees || 0.5;
    const rnd = ((s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296))(1234);
    const spots = { CommonTree_1: [], CommonTree_2: [], PineTree_1: [], BirchTree_1: [], Bush_1: [], Rock_Moss_2: [], Flowers: [] };
    const clear = (x, z) => Math.hypot(x - TOWN.x, z - TOWN.z) < TOWN.r + 4 || Math.hypot(x - HOLLOW.x, z - HOLLOW.z) < HOLLOW.r + 4 || Math.hypot(x - CAMP.x, z - CAMP.z) < 13 || Math.hypot(x - PLOT.x, z - PLOT.z) < PLOT.r + 4 || roadDist(x, z) < 5 || Math.hypot(x + 62, z + 10) < 11
      || [...this.nodes, ...this.stations].some((n) => Math.hypot(x - n.x, z - n.z) < 4);
    const N = Math.round(900 * dens);
    for (let i = 0; i < N; i++) {
      const x = (rnd() - 0.5) * (SIZE - 24), z = (rnd() - 0.5) * (SIZE - 24); if (clear(x, z)) continue;
      const wood = z < -48 ? 1 : 0.25 + 0.5 * sm(50, 120, Math.hypot(x, z));
      const f = fbm(x * 0.03 + 3, z * 0.03 - 9, 2);
      if (rnd() > wood * (0.35 + f)) { if (rnd() < 0.25) spots[rnd() < 0.5 ? 'Flowers' : 'Bush_1'].push([x, z]); continue; }
      const r = rnd(); const k = z < -90 && r < 0.45 ? 'PineTree_1' : r < 0.35 ? 'CommonTree_1' : r < 0.62 ? 'CommonTree_2' : r < 0.78 ? 'BirchTree_1' : r < 0.9 ? 'Bush_1' : 'Rock_Moss_2';
      spots[k].push([x, z]);
    }
    const mat = addFade(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }), 'veg');
    const SIZES = { CommonTree_1: 8, CommonTree_2: 7.5, PineTree_1: 9, BirchTree_1: 8, Bush_1: 1.6, Rock_Moss_2: 2.2, Flowers: 0.9 };
    this.vegMeshes = [];
    for (const [k, list] of Object.entries(spots)) {
      if (!list.length || !this.assets.has(k)) continue;
      const parts = this.assets.parts(k); const geo = bakedGeometry(parts); if (!geo) continue;
      geo.computeBoundingBox(); const hgt = geo.boundingBox.max.y - geo.boundingBox.min.y; const s0 = SIZES[k] / Math.max(0.01, hgt);
      const im = new THREE.InstancedMesh(geo, mat, list.length); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
      list.forEach(([x, z], i) => { const s = s0 * (0.8 + rnd() * 0.45); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28); sc.set(s, s, s); p.set(x, heightAt(x, z) - 0.1, z); m4.compose(p, q, sc); im.setMatrixAt(i, m4);
        if (/Tree/.test(k)) this.col.circle(x, z, 0.55, 'tree'); else if (k === 'Rock_Moss_2') this.col.circle(x, z, 0.9 * s / s0, 'rock'); });
      im.castShadow = this.q.shadow > 0 && /Tree|Rock/.test(k); im.receiveShadow = true; im.computeBoundingSphere(); this.scene.add(im); this.vegMeshes.push(im);
    }
    this.treeCount = this.vegMeshes.reduce((s, m) => s + m.count, 0);
  }
  // merge static meshes that share a material (fewer draw calls)
  batchStatic(root) {
    root.updateMatrixWorld(true);
    const groups = new Map(), drop = [];
    const kept = (o) => { for (let n = o; n && n !== root; n = n.parent) if (n.userData.keep) return true; return false; };
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || kept(o) || !o.visible) return;
      const g = dequantize(o.geometry); g.applyMatrix4(o.matrixWorld); if (!g.index) return;
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      const key = o.material.uuid + '|' + Object.keys(g.attributes).sort().join(',');
      if (!groups.has(key)) groups.set(key, { mat: o.material, geos: [] }); groups.get(key).geos.push(g); drop.push(o);
    });
    for (const o of drop) o.parent.remove(o);
    for (const { mat, geos } of groups.values()) { const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false); if (!merged) continue; merged.computeBoundingSphere(); const m = new THREE.Mesh(merged, mat); m.castShadow = this.q.shadow > 0; m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m); }
    root.updateMatrixWorld(true);
  }
  update(t) { for (const f of this.anim) f(t); }
}

// ---------- procedural slime (the Dew Slime origin and wild slimes) ----------
export function makeSlime(color = '#7af0ff', scale = 1) {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.18, metalness: 0.05, transparent: true, opacity: 0.88, emissive: color, emissiveIntensity: 0.18 });
  mat.defines = { TOON_RIM: '' };
  const blob = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 20), mat); blob.scale.set(1, 0.78, 1); blob.position.y = 0.39; blob.castShadow = true; body.add(blob);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ff7ad9', emissiveIntensity: 1.2 })); core.position.set(0, 0.36, 0); body.add(core);
  const eyeM = new THREE.MeshBasicMaterial({ color: '#1a1030' }), shine = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  for (const sx of [-0.15, 0.15]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), eyeM); e.scale.set(1, 1.35, 0.6); e.position.set(sx, 0.5, 0.44); body.add(e); const s = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 5), shine); s.position.set(sx - 0.02, 0.53, 0.485); body.add(s); }
  const hl = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55 })); hl.scale.set(1.4, 0.6, 0.6); hl.position.set(-0.2, 0.66, 0.25); body.add(hl);
  root.scale.setScalar(scale);
  const a = { root, model: body, pos: root.position, yaw: 0, vel: new THREE.Vector3(), slime: true, t: Math.random() * 6, moving: 0, once: null, mat, meshes: [blob],
    has: () => true, play() {}, playOnce(n, o = {}) { this.once = { n, t: 0.35 }; o.cb && setTimeout(o.cb, 350); }, cancelOnce() { this.once = null; },
    flash() { mat.emissiveIntensity = 1.2; this.flashT = 0.15; },
    update(dt) { this.t += dt * (this.moving > 0.1 ? 9 : 3); const sq = Math.sin(this.t) * (this.moving > 0.1 ? 0.12 : 0.05); body.scale.set(1 + sq, 1 - sq, 1 + sq); body.position.y = this.moving > 0.1 ? Math.abs(Math.sin(this.t)) * 0.12 : 0;
      if (this.once) { this.once.t -= dt; body.scale.multiplyScalar(1.15); if (this.once.t <= 0) this.once = null; }
      if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) mat.emissiveIntensity = 0.18; }
      root.rotation.y = this.yaw; },
    setColor(c) { mat.color.set(c); mat.emissive.set(c); } };
  return a;
}
