// The Lumina region: a 1 km² heightfield (river, lake, forested hills, northern mountains, a walled-town plateau), streamed
// as 4x4 chunks with 2 LODs, a splat-mapped PBR ground (CC0 Poly Haven textures), an animated water shader, instanced
// wind-blown grass near the player and instanced CC0 vegetation culled per chunk.
import * as THREE from 'three';
import { FOGU } from './engine.js';

const C = window.AethContent;
const W = C.WORLD;
export const SIZE = W.size, HALF = SIZE / 2, RES = 2, N = SIZE / RES + 1; // 513 x 513 samples, 2 m apart
export const WATER = W.water;

// ---------- noise ----------
function hash(x, z) { let h = (x * 374761393 + z * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z, oct = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; } return s; }
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
export const riverX = (z) => W.river.x0 + W.river.amp * Math.sin(z * W.river.freq);
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))); const x = ax + dx * t - px, z = az + dz * t - pz; return Math.sqrt(x * x + z * z); }
export function roadDist(x, z) { let d = 1e9; for (const path of [W.road, W.farmRoad]) for (let i = 0; i < path.length - 1; i++) d = Math.min(d, segDist(x, z, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1])); return d; }

// Raw height (before the grid is baked). Everything about the region's shape lives here.
function rawHeight(x, z) {
  let h = 10 + fbm(x / 160, z / 160) * 26 + fbm(x / 40 + 7, z / 40 - 3, 3) * 4;
  // forested hills east of town
  h += smooth(60, 130, x) * (1 - smooth(120, 180, Math.abs(z))) * 10 * fbm(x / 70, z / 70, 3);
  // northern mountain range (ridged) + outer rim
  const ridge = 1 - Math.abs(fbm(x / 110 + 11, z / 110, 4) * 2 - 1);
  h += smooth(-220, -400, z) * (70 + ridge * 120);
  const rim = Math.max(Math.abs(x), Math.abs(z));
  h += smooth(400, 505, rim) * (60 + ridge * 80);
  // flatten places
  const flat = (cx, cz, r, th, blend = 40) => { const d = Math.hypot(x - cx, z - cz); const t = 1 - smooth(r, r + blend, d); h = lerp(h, th, t); };
  flat(W.town.x, W.town.z, W.town.r + 8, W.townHeight, 50);
  flat(W.highmarch.x, W.highmarch.z, W.highmarch.r, W.highmarch.h, 40);
  flat(W.ruin.x, W.ruin.z, W.ruin.r, Math.max(W.water + 6, 16), 30);
  flat(-14, 104, 46, 10.5, 40); // farm fields
  flat(W.rift.x, W.rift.z, W.rift.r, rawBase(W.rift.x, W.rift.z), 24);
  // roads: ease toward a smooth local level
  const rd = roadDist(x, z); if (rd < 14) h = lerp(h, 10 + fbm(x / 160, z / 160) * 26 * 0.9 + (z < -200 ? smooth(-220, -400, z) * 70 : 0), (1 - smooth(4, 14, rd)) * 0.7);
  // river valley + lake
  const rz = z > -330 ? 1 : 0;
  const rdx = Math.abs(x - riverX(z)); if (rz) h = lerp(h, W.water - 3.2, 1 - smooth(W.river.width * 0.45, W.river.width * 1.6, rdx));
  const ld = Math.hypot(x - W.lake.x, z - W.lake.z); h = lerp(h, W.water - 5, 1 - smooth(W.lake.r * 0.55, W.lake.r * 1.25, ld));
  return h;
}
function rawBase(x, z) { return 10 + fbm(x / 160, z / 160) * 26 + smooth(-220, -400, z) * 40; }

export class Terrain {
  constructor(engine, assets, colliders, onProgress) {
    this.engine = engine; this.assets = assets; this.colliders = colliders;
    this.h = new Float32Array(N * N);
    this.group = new THREE.Group(); engine.scene.add(this.group);
    this.chunks = []; this.veg = null; this.onProgress = onProgress || (() => {});
  }
  *build() { // generator: yields progress so the splash bar moves while the world is baked
    for (let j = 0; j < N; j++) { for (let i = 0; i < N; i++) this.h[j * N + i] = rawHeight(i * RES - HALF, j * RES - HALF); if (j % 64 === 0) yield ['Shaping the land', j / N]; }
    this.material = this.makeGroundMaterial();
    const CH = 4, cs = SIZE / CH;
    for (let cz = 0; cz < CH; cz++) for (let cx = 0; cx < CH; cx++) {
      const c = { x0: cx * cs - HALF, z0: cz * cs - HALF, size: cs, lods: [], cur: -1 };
      c.center = new THREE.Vector3(c.x0 + cs / 2, 0, c.z0 + cs / 2);
      this.chunks.push(c);
      yield ['Streaming terrain chunks', this.chunks.length / (CH * CH)];
    }
    this.buildWater();
    this.heightTex = this.makeHeightTexture();
    yield ['Planting forests', 0];
    yield* this.scatter();
    this.buildGrass();
  }
  heightAt(x, z) {
    const gx = (x + HALF) / RES, gz = (z + HALF) / RES;
    const i = Math.max(0, Math.min(N - 2, Math.floor(gx))), j = Math.max(0, Math.min(N - 2, Math.floor(gz)));
    const fx = Math.min(1, Math.max(0, gx - i)), fz = Math.min(1, Math.max(0, gz - j));
    const a = this.h[j * N + i], b = this.h[j * N + i + 1], c = this.h[(j + 1) * N + i], d = this.h[(j + 1) * N + i + 1];
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }
  normalAt(x, z, out = new THREE.Vector3()) { const e = 1.5; return out.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize(); }
  slopeAt(x, z) { return 1 - this.normalAt(x, z).y; }
  // splat weights for one point: [grass, forest, rock, snow] + [road, sand]
  splat(x, z, h, slope) {
    let rock = smooth(0.18, 0.42, slope) + smooth(70, 120, h) * 0.5;
    let snow = smooth(95, 135, h + fbm(x / 30, z / 30, 2) * 25) * (1 - smooth(0.5, 0.8, slope));
    let sand = 1 - smooth(W.water + 0.6, W.water + 2.6, h);
    const forestN = fbm(x / 90 + 50, z / 90, 3);
    let forest = smooth(0.45, 0.62, forestN) * (1 - smooth(120, 140, Math.abs(z) + 0)) + (x > 60 && x < 135 && Math.abs(z) < 130 ? 0.6 : 0);
    const dT = Math.hypot(x - W.town.x, z - W.town.z);
    let road = 1 - smooth(2.2, 4.5, roadDist(x, z));
    if (dT < W.town.r - 2) { // paved plaza + streets to the gates and buildings; gardens elsewhere
      const street = Math.min(Math.abs(z - W.town.z), dT < 24 ? 0 : 99, Math.abs(x + 22) < 3 && z < 0 ? 0 : 99, Math.abs(z - 30) < 3 ? 0 : 99);
      road = Math.max(road, 1 - smooth(14, 20, dT), 1 - smooth(2.5, 4.5, street), 0.35 * (1 - smooth(0.35, 0.6, fbm(x / 7, z / 7, 2))));
    }
    forest = Math.min(1, forest) * (1 - rock); snow *= 1; rock = Math.min(1, rock) * (1 - snow);
    let grass = Math.max(0, 1 - forest - rock - snow);
    return [grass, forest, rock, snow, road, sand];
  }
  makeGroundMaterial() {
    const A = this.assets.tex, q = this.engine.q;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, envMapIntensity: 0.5 }); // half the sky light: full HDRI irradiance washed slopes in shade to a pale lavender
    const u = { tG: { value: A.grass }, tF: { value: A.forest }, tR: { value: A.rock }, tS: { value: A.snow }, tC: { value: A.cobble }, tD: { value: A.sand },
      nG: { value: A.grass_n || null }, nR: { value: A.rock_n || null }, nC: { value: A.cobble_n || null } };
    const useN = !!(q.normals && A.grass_n && A.rock_n && A.cobble_n);
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 splatA; attribute vec2 splatB; varying vec4 vSA; varying vec2 vSB; varying vec3 vWP; varying vec3 vWN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSA = splatA; vSB = splatB; vWP = (modelMatrix * vec4(position,1.0)).xyz; vWN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D tG, tF, tR, tS, tC, tD; ${useN ? 'uniform sampler2D nG, nR, nC;' : ''}
        varying vec4 vSA; varying vec2 vSB; varying vec3 vWP; varying vec3 vWN;
        float th(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        float tn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(th(i),th(i+vec2(1,0)),f.x), mix(th(i+vec2(0,1)),th(i+vec2(1,1)),f.x), f.y); }
        vec3 triRock(vec3 p, vec3 n){ vec3 b = pow(abs(n), vec3(4.0)); b /= (b.x+b.y+b.z); return texture2D(tR, p.zy/9.0).rgb*b.x + texture2D(tR, p.xz/9.0).rgb*b.y + texture2D(tR, p.xy/9.0).rgb*b.z; }`)
        .replace('#include <map_fragment>', `
        // painted ground: each layer is a flat anime palette colour modulated by its photo texture's luminance, with
        // macro hue patches, noisy hand-painted borders between layers and tiny flowers in the meadows near the camera
        vec2 uv = vWP.xz / 7.0;
        float macro = tn(vWP.xz / 38.0) * 0.5 + tn(vWP.xz / 9.0) * 0.25;
        float lg = dot(texture2D(tG, uv).rgb, vec3(0.333)), lf = dot(texture2D(tF, uv * 0.8).rgb, vec3(0.333));
        vec3 cg = mix(vec3(0.19, 0.44, 0.09), vec3(0.40, 0.60, 0.12), smoothstep(0.25, 0.75, macro)) * (0.74 + 0.62 * lg);
        vec3 cf = mix(vec3(0.15, 0.30, 0.09), vec3(0.27, 0.36, 0.11), macro) * (0.7 + 0.7 * lf);
        float lr = dot(triRock(vWP, normalize(vWN)), vec3(0.333));
        vec3 cr = mix(vec3(0.22, 0.24, 0.22), vec3(0.47, 0.45, 0.34), smoothstep(0.18, 0.55, lr)); // mossy slate-to-ochre cliffs (paler ones read as haze in sunlight)
        vec3 cs = vec3(0.90, 0.94, 1.02) * (0.9 + 0.2 * dot(texture2D(tS, uv * 0.6).rgb, vec3(0.333)));
        vec3 cc = texture2D(tC, vWP.xz / 3.2).rgb; cc = mix(vec3(dot(cc, vec3(0.333))), cc, 0.7) * vec3(1.02, 0.96, 0.88);
        vec3 cd = vec3(0.86, 0.74, 0.52) * (0.82 + 0.35 * dot(texture2D(tD, uv).rgb, vec3(0.333)));
        float pn = tn(vWP.xz / 3.5) * 0.6 + tn(vWP.xz / 1.3) * 0.4;
        vec4 sa = vSA * (0.55 + 0.9 * vec4(pn, 1.0 - pn, pn, 1.0 - pn)); sa = pow(max(sa, 0.0), vec4(1.6)); vec2 sb = vSB;
        sb = smoothstep(0.35 - 0.2 * pn, 0.65 - 0.2 * pn, sb);
        vec3 col = cg * sa.x + cf * sa.y + cr * sa.z + cs * sa.w;
        col /= max(sa.x + sa.y + sa.z + sa.w, 0.001);
        col = mix(col, cd, sb.y);
        col = mix(col, cc, sb.x);
        float gw = sa.x / max(sa.x + sa.y + sa.z + sa.w, 0.001) * (1.0 - sb.x) * (1.0 - sb.y);
        vec2 fc = floor(vWP.xz * 1.6); float fh = th(fc); vec2 fp = fract(vWP.xz * 1.6) - 0.5;
        float fl = step(0.965, fh) * smoothstep(0.16, 0.08, length(fp)) * gw * (1.0 - smoothstep(25.0, 45.0, length(vWP - cameraPosition)));
        vec3 flowerC = fh > 0.988 ? vec3(1.0, 0.55, 0.75) : fh > 0.977 ? vec3(1.0, 0.92, 0.45) : vec3(0.98, 0.98, 1.0);
        col = mix(col, flowerC, fl);
        diffuseColor.rgb *= col;`)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = 0.95;`);
      if (useN) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `
        vec3 dn = (texture2D(nG, uv).xyz * 2.0 - 1.0) * (sa.x + sa.y) + (texture2D(nR, vWP.xz/9.0).xyz * 2.0 - 1.0) * sa.z * 1.4;
        dn = mix(dn, texture2D(nC, vWP.xz / 3.2).xyz * 2.0 - 1.0, sb.x);
        vec3 wn = normalize(normalize(vWN) + vec3(dn.x, 0.0, -dn.y) * 0.22);
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`);
    };
    return mat;
  }
  chunkGeometry(c, seg) {
    const step = c.size / seg, verts = (seg + 1) * (seg + 1);
    const pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), sa = new Float32Array(verts * 4), sb = new Float32Array(verts * 2);
    const n = new THREE.Vector3();
    for (let j = 0, k = 0; j <= seg; j++) for (let i = 0; i <= seg; i++, k++) {
      const x = c.x0 + i * step, z = c.z0 + j * step, h = this.heightAt(x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      this.normalAt(x, z, n); nor.set([n.x, n.y, n.z], k * 3);
      const s = this.splat(x, z, h, 1 - n.y); sa.set([s[0], s[1], s[2], s[3]], k * 4); sb.set([s[4], s[5]], k * 2);
    }
    const idx = []; for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + 1, c2 = a + seg + 1, d = c2 + 1; idx.push(a, c2, b, b, c2, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('splatA', new THREE.BufferAttribute(sa, 4)); g.setAttribute('splatB', new THREE.BufferAttribute(sb, 2));
    g.setIndex(idx); g.computeBoundingSphere(); g.computeBoundingBox();
    // skirt-less: LOD seams are hidden by using matching edge heights at both resolutions (same sampling grid)
    return g;
  }
  chunkMesh(c, lod) {
    if (c.lods[lod]) return c.lods[lod];
    const seg = lod === 0 ? this.engine.q.seg : Math.max(8, this.engine.q.seg / 4);
    const m = new THREE.Mesh(this.chunkGeometry(c, seg), this.material);
    m.receiveShadow = true; m.matrixAutoUpdate = false; m.visible = false; this.group.add(m);
    c.lods[lod] = m; return m;
  }
  // Stream: pick LOD per chunk by distance; hide chunks past the view distance.
  update(focus, camPos, dt) {
    const view = this.engine.q.view + 180;
    for (const c of this.chunks) {
      const dx = Math.max(Math.abs(camPos.x - c.center.x) - c.size / 2, 0), dz = Math.max(Math.abs(camPos.z - c.center.z) - c.size / 2, 0);
      const d = Math.hypot(dx, dz); const want = d > view ? -1 : d < 90 ? 0 : 1;
      if (want !== c.cur) { if (c.cur >= 0) c.lods[c.cur].visible = false; if (want >= 0) this.chunkMesh(c, want).visible = true; c.cur = want; }
    }
    if (this.veg) { this.updateVeg(camPos, dt); if (this.vegFadeU) { this.vegFadeU.vfCam.value.copy(camPos); this.vegFadeU.vfHead.value.set(focus.x, focus.y + (this.fadeHeadH || 1.55), focus.z); } }
    if (this.grass) this.updateGrass(focus, dt, camPos);
    if (this.water) { this.waterU.t.value += dt; this.waterU.sunDir.value.copy(this.engine.sunDir || this.waterU.sunDir.value); this.waterU.top.value.copy(this.engine.skyU.top.value); this.waterU.hor.value.copy(this.engine.skyU.hor.value); this.waterU.fogC.value.copy(this.engine.scene.fog.color); this.waterU.fogD.value = this.engine.scene.fog.density; this.waterU.night.value = this.engine.night || 0; this.water.position.x = Math.round(camPos.x / 64) * 64; this.water.position.z = Math.round(camPos.z / 64) * 64; }
  }
  updateVeg(cam, dt) {
    this.vegT -= dt; if (this.vegT > 0) return; this.vegT = 0.25;
    const q = this.engine.q, far = q.view * 0.75, lod = this.engine.qKey === 'high' ? 110 : this.engine.qKey === 'med' ? 70 : 38, smallFar = Math.min(far, 90);
    const bm = this.veg;
    for (const v of this.vegInst) {
      const d = Math.hypot(v.x - cam.x, v.z - cam.z); const show = d < (v.small ? smallFar : far);
      if (show !== v.vis) { bm.setVisibleAt(v.id, show); v.vis = show; }
      if (show) { const g = d < lod ? v.hi : v.lo; if (g !== v.cur) { bm.setGeometryIdAt(v.id, g); v.cur = g; } }
    }
  }
  setHidden(h) { this.hidden = h; this.group.visible = !h; if (this.water) this.water.visible = !h; if (this.grass) this.grass.visible = !h; }
  makeHeightTexture() {
    // water depth below the surface, 0..8 m packed in 8 bits (float textures can't be filtered on many phones)
    const S = 256, d = new Uint8Array(S * S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) d[j * S + i] = Math.round(255 * Math.min(1, Math.max(0, (WATER - this.heightAt(i / (S - 1) * SIZE - HALF, j / (S - 1) * SIZE - HALF)) / 8)));
    const t = new THREE.DataTexture(d, S, S, THREE.RedFormat, THREE.UnsignedByteType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
  }
  buildWater() {
    const u = this.waterU = { t: { value: 0 }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, fogC: { value: new THREE.Color() }, fogD: { value: 0.004 },
      hTex: { value: null }, wl: { value: WATER }, night: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false,
      vertexShader: 'varying vec3 vWP; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float t, fogD, wl, night; uniform vec3 sunDir, top, hor, fogC; uniform sampler2D hTex; varying vec3 vWP;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float wave(vec2 p){ return n(p*0.35 + vec2(t*0.25, t*0.18)) * 0.6 + n(p*0.9 - vec2(t*0.35, -t*0.22)) * 0.3 + n(p*2.3 + vec2(-t*0.6, t*0.5)) * 0.1; }
        void main(){
          vec2 p = vWP.xz; float e = 0.15;
          vec3 N = normalize(vec3(wave(p - vec2(e,0.0)) - wave(p + vec2(e,0.0)), 0.55, wave(p - vec2(0.0,e)) - wave(p + vec2(0.0,e))));
          vec3 V = normalize(cameraPosition - vWP); float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
          vec3 R = reflect(-V, N); vec3 sky = mix(hor, top, pow(max(R.y, 0.0), 0.5));
          float depth = texture2D(hTex, (vWP.xz + 512.0) / 1024.0).r * 8.0;
          // stylized anime water: banded turquoise→sapphire body, cel fresnel, drifting caustic lines in the shallows,
          // star glints toward the sun, crisp animated foam bands at the shore
          vec3 deep = mix(vec3(0.03, 0.24, 0.52), vec3(0.01,0.04,0.12), night); vec3 shallow = mix(vec3(0.16, 0.72, 0.70), vec3(0.04,0.12,0.16), night);
          float dz = smoothstep(0.2, 3.5, depth); dz = floor(dz * 3.0 + 0.5) / 3.0 * 0.6 + dz * 0.4;
          vec3 body = mix(shallow, deep, dz);
          float cau = smoothstep(0.72, 0.95, 1.0 - abs(n(p * 0.9 + vec2(t * 0.22, t * 0.1)) - n(p * 1.3 - vec2(t * 0.15, -t * 0.12))) * 3.2);
          body += vec3(0.55, 0.9, 0.85) * cau * (1.0 - smoothstep(0.4, 3.0, depth)) * 0.35 * (1.0 - night);
          float fb = smoothstep(0.25, 0.55, fres) * 0.55 + fres * 0.3;
          vec3 col = mix(body, mix(top, sky, 0.35) * vec3(0.85, 0.97, 1.05), clamp(fb, 0.0, 0.45)); // reflection mostly the zenith blue and capped, so grazing water stays blue instead of a pale sheet
          float spec = pow(max(dot(R, sunDir), 0.0), 180.0); col += vec3(1.0, 0.94, 0.8) * smoothstep(0.35, 0.6, spec) * (1.0 - night) * 1.6;
          vec2 gc = floor(p * 3.0); float gh = h(gc + floor(t * 2.5 + h(gc) * 7.0));
          float glint = step(0.975, gh) * smoothstep(0.35, 0.0, length(fract(p * 3.0) - 0.5)) * pow(max(dot(R, sunDir), 0.0), 8.0);
          col += vec3(1.0, 0.97, 0.9) * glint * 2.5 * (1.0 - night * 0.6);
          float wob = n(p * 1.5 + t * 0.4) * 0.25;
          float foam = step(depth, 0.18 + wob * 0.5) + step(abs(depth - (0.55 + 0.12 * sin(t * 1.3 + wob * 8.0))), 0.05) * 0.8;
          col = mix(col, vec3(0.96, 0.99, 1.0) * (1.0 - night * 0.7), clamp(foam, 0.0, 1.0) * 0.85);
          float alpha = clamp(0.62 + smoothstep(0.0, 2.0, depth) * 0.3 + fres * 0.2, 0.0, 0.97);
          float fd = length(vWP - cameraPosition); float ff = 1.0 - exp(-fogD * fogD * fd * fd);
          col = mix(col, fogC, ff);
          gl_FragColor = vec4(col, max(alpha * smoothstep(0.0, 0.12, depth), clamp(foam, 0.0, 1.0) * 0.9 * smoothstep(0.0, 0.03, depth)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400, 1, 1).rotateX(-Math.PI / 2), mat);
    this.water.position.y = WATER; this.water.renderOrder = 5; this.water.frustumCulled = false;
    this.engine.scene.add(this.water);
    queueMicrotask(() => { u.hTex.value = this.heightTex; });
  }
  // ---------- vegetation: deterministic scatter, instanced per chunk per mesh part ----------
  *scatter() {
    const q = this.engine.q, A = this.assets;
    const low = this.engine.qKey === 'low';
    const kinds = {
      pine: low ? ['PineTree_1'] : ['PineTree_1', 'PineTree_3', 'PineTree_5'], broad: low ? ['CommonTree_1'] : ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'BirchTree_1'],
      snow: ['PineTree_Snow_1'], willow: low ? [] : ['Willow_2'], bush: low ? ['Bush_1'] : ['Bush_1', 'BushBerries_1', 'Plant_3'],
      rock: low ? ['Rock_Moss_2', 'Rock_3'] : ['Rock_1', 'Rock_3', 'Rock_Moss_2', 'Rock_Moss_5'], snowrock: ['Rock_Snow_4'], deco: low ? [] : ['TreeStump_Moss', 'WoodLog_Moss', 'Flowers'],
    };
    const per = {}; // chunkIndex -> modelKey -> [matrices]
    const add = (key, x, z, s, ry, sink = 0.15) => {
      const ci = Math.floor((z + HALF) / (SIZE / 4)) * 4 + Math.floor((x + HALF) / (SIZE / 4)); if (ci < 0 || ci > 15) return;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, this.heightAt(x, z) - sink, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, s, s));
      ((per[ci] = per[ci] || {})[key] = per[ci][key] || []).push(m);
    };
    let seed = 1; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const maxTrees = Math.round(2600 * q.trees); let trees = 0;
    const tries = 26000;
    for (let t = 0; t < tries; t++) {
      const x = (r() - 0.5) * (SIZE - 40), z = (r() - 0.5) * (SIZE - 40), h = this.heightAt(x, z), sl = this.slopeAt(x, z);
      if (t % 2600 === 0) yield ['Planting forests', t / tries];
      if (h < WATER + 0.8) { if (h > WATER - 0.6 && kinds.willow.length && r() < 0.05) add(kinds.willow[0], x, z, 2.2 + r(), r() * 6.3); continue; }
      const dTown = Math.hypot(x - W.town.x, z - W.town.z); if (dTown < W.town.r + 14) continue;
      if (roadDist(x, z) < 7) continue;
      if (Math.hypot(x - W.highmarch.x, z - W.highmarch.z) < W.highmarch.r - 6 || Math.hypot(x - W.ruin.x, z - W.ruin.z) < 22 || Math.hypot(x - W.rift.x, z - W.rift.z) < 18 || Math.hypot(x + 14, z - 104) < 44) continue;
      const s = this.splat(x, z, h, sl);
      const roll = r();
      if (s[2] > 0.6 || sl > 0.45) { if (roll < 0.05) add(s[3] > 0.3 ? kinds.snowrock[0] : kinds.rock[Math.floor(r() * kinds.rock.length)], x, z, 1.5 + r() * 4, r() * 6.3, 0.4); continue; }
      const treeP = s[1] * 0.7 + s[0] * 0.05 + s[3] * 0.25;
      if (trees < maxTrees && roll < treeP) {
        trees++;
        const k = s[3] > 0.3 ? kinds.snow[0] : (s[1] > 0.3 || h > 40 ? kinds.pine : kinds.broad)[Math.floor(r() * (s[1] > 0.3 || h > 40 ? kinds.pine.length : kinds.broad.length))];
        const sc = (k.startsWith('Pine') ? 3.2 : 2.6) * (0.8 + r() * 0.6); add(k, x, z, sc, r() * 6.3);
        this.colliders.circle(x, z, 0.45 * sc / 3);
      } else if (roll < treeP + 0.05 * q.trees) add(kinds.bush[Math.floor(r() * kinds.bush.length)], x, z, 1.6 + r() * 1.5, r() * 6.3);
      else if (roll < treeP + 0.065 && kinds.deco.length) add(kinds.deco[Math.floor(r() * kinds.deco.length)], x, z, 1.5 + r(), r() * 6.3);
      else if (roll < treeP + 0.075) add(kinds.rock[Math.floor(r() * kinds.rock.length)], x, z, 1 + r() * 2, r() * 6.3, 0.2);
    }
    // One BatchedMesh for all vegetation: every species has a full model (near) and a cheap procedural stand-in (far),
    // per-instance frustum culling, and distance culling/LOD swaps every few frames. Usually 1–2 draw calls in total.
    const all = []; for (const ci of Object.keys(per)) for (const [key, mats] of Object.entries(per[ci])) for (const m of mats) all.push([key, m]);
    const keys = [...new Set(all.map(([k]) => k))];
    const geos = {}; let vCount = 0, iCount = 0;
    const leafy = !!q.leaves;
    for (const k of keys) { const hi = vegGeometry(A.parts(k), { cards: leafy && /CommonTree|Birch|Willow|Bush/.test(k), seed: k.length * 7 + 3 }); if (!hi) continue; const lo = treeLike(k) ? vegImpostor(k, hi) : hi; geos[k] = { hi, lo }; for (const g of new Set([hi, lo])) { vCount += g.attributes.position.count; iCount += g.index ? g.index.count : g.attributes.position.count; } }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, map: leafTexture() });
    if (leafy) { mat.alphaTest = 0.5; mat.side = THREE.DoubleSide; }
    // Third-person see-through: foliage, trunks and rocks that sit between the camera and the hero (a capsule from the
    // camera to the hero's chest/head) or right in front of the lens dissolve with an ordered dither, so the hero is never
    // hidden inside a tree crown. Opaque (no blending, no sorting) and it keeps casting its shadow.
    const vf = this.vegFadeU = { vfCam: { value: new THREE.Vector3(0, -1e4, 0) }, vfHead: { value: new THREE.Vector3(0, -1e4, 0) }, vfOn: { value: 1 } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, vf);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vVegWP;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          { vec4 vw = vec4(transformed, 1.0);
          #ifdef USE_BATCHING
            vw = batchingMatrix * vw;
          #endif
          vVegWP = (modelMatrix * vw).xyz; }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform vec3 vfCam, vfHead; uniform float vfOn; varying vec3 vVegWP;
        float vfBayer(vec2 p){ p = mod(floor(p), 4.0); float a = mod(p.x, 2.0), b = mod(p.y, 2.0), c = floor(p.x * 0.5), d = floor(p.y * 0.5);
          return (8.0 * mod(a + b, 2.0) + 4.0 * b + 2.0 * mod(c + d, 2.0) + d + 0.5) / 16.0; }
        float vfSeg(vec3 p, vec3 a, vec3 b, out float t){ vec3 ab = b - a; t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0); return distance(p, a + ab * t); }`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (vfOn > 0.5) {
          float t1, t2; float dh = vfSeg(vVegWP, vfCam, vfHead, t1), db = vfSeg(vVegWP, vfCam, vfHead - vec3(0.0, 1.1, 0.0), t2);
          float occ = max((1.0 - smoothstep(1.1, 2.1, dh)) * (1.0 - smoothstep(0.9, 1.0, t1)), (1.0 - smoothstep(0.9, 1.8, db)) * (1.0 - smoothstep(0.9, 1.0, t2)));
          float nearC = 1.0 - smoothstep(1.6, 3.4, distance(vVegWP, vfCam));
          float fade = max(occ, nearC);
          if (fade > 0.0 && fade >= vfBayer(gl_FragCoord.xy)) discard;
        }`);
    };
    mat.customProgramCacheKey = () => 'aeth-veg-fade';
    const bm = new THREE.BatchedMesh(all.length + 8, vCount + 16, iCount + 16, mat);
    bm.sortObjects = false; bm.perObjectFrustumCulled = true; bm.castShadow = this.engine.q.shadow > 0; bm.receiveShadow = true;
    const gid = {}; for (const k of Object.keys(geos)) { gid[k] = { hi: bm.addGeometry(geos[k].hi) }; gid[k].lo = geos[k].lo === geos[k].hi ? gid[k].hi : bm.addGeometry(geos[k].lo); }
    this.vegInst = [];
    for (const [k, m] of all) { if (!gid[k]) continue; const id = bm.addInstance(gid[k].lo); bm.setMatrixAt(id, m); const p = new THREE.Vector3().setFromMatrixPosition(m); this.vegInst.push({ id, k, x: p.x, z: p.z, hi: gid[k].hi, lo: gid[k].lo, cur: gid[k].lo, vis: true, small: !treeLike(k) }); }
    bm.computeBoundingSphere(); bm.frustumCulled = false;
    this.veg = bm; this.group.add(bm); this.vegT = 0;
    this.treeCount = trees;
  }
  // ---------- grass: instanced blades re-laid around the player, swaying in the wind ----------
  buildGrass() {
    const n = this.engine.q.grass; if (!n) return;
    const g = new THREE.BufferGeometry();
    const w = 0.1, hgt = 0.6; // a tapered 3-segment blade
    const p = [-w, 0, 0, w, 0, 0, -w * 0.7, hgt * 0.4, 0.02, w * 0.7, hgt * 0.4, 0.02, -w * 0.35, hgt * 0.75, 0.06, w * 0.35, hgt * 0.75, 0.06, 0, hgt, 0.12];
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]); g.computeVertexNormals();
    const col = []; for (let i = 0; i < 7; i++) { const t = p[i * 3 + 1] / hgt; col.push(0.2 + t * 0.2, 0.42 + t * 0.24, 0.09 + t * 0.06); }
    // toon grass: every blade shades like the ground it grows from (normals straight up)
    const nrm = new Float32Array(21); for (let i = 0; i < 7; i++) nrm[i * 3 + 1] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    const gu = this.grassU = { gt: { value: 0 }, gCenter: { value: new THREE.Vector3() }, gRadius: { value: 30 }, gCam: { value: new THREE.Vector3(0, -1e4, 0) } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, gu);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGTint;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vGTint;');
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float gt; uniform vec3 gCenter, gCam; uniform float gRadius; varying vec3 vGTint;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float k = position.y / 0.6; float ph = ip.x * 0.37 + ip.z * 0.23;
          float hv = fract(sin(dot(floor(ip.xz * 0.35), vec2(12.9898, 78.233))) * 43758.5453), hv2 = fract(sin(dot(ip.xz, vec2(39.3468, 11.135))) * 24634.6345);
          vGTint = mix(mix(vec3(0.92, 1.0, 0.85), vec3(1.12, 1.04, 0.62), hv), vec3(0.8, 0.95, 0.95), hv2 * 0.35);
          float gust = sin(gt * 0.9 + ip.x * 0.05 + ip.z * 0.03) * 0.5 + 0.5;
          float sw = (sin(gt * 1.9 + ph) * 0.16 + sin(gt * 3.7 + ph * 2.1) * 0.05) * (0.6 + gust * 0.9);
          transformed.x += sw * k * k; transformed.z += sw * 0.6 * k * k;
          float fade = 1.0 - smoothstep(gRadius * 0.7, gRadius, distance(ip.xz, gCenter.xz));
          fade *= smoothstep(1.0, 2.6, distance(ip, gCam)); // blades right at the lens would fill the screen
          transformed *= fade;`);
    };
    this.grass = new THREE.InstancedMesh(g, mat, n); this.grass.frustumCulled = false; this.grass.receiveShadow = true;
    this.grassU.gRadius.value = this.engine.qKey === 'high' ? 40 : 28;
    this.engine.scene.add(this.grass); this.grassCenter = new THREE.Vector3(1e9, 0, 0);
  }
  updateGrass(focus, dt, cam) {
    this.grassU.gt.value += dt; this.grassU.gCenter.value.copy(focus); if (cam) this.grassU.gCam.value.copy(cam);
    if (focus.distanceTo(this.grassCenter) < 8) return;
    this.grassCenter.copy(focus);
    const R = this.grassU.gRadius.value, n = this.grass.count, m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    let k = 0, seed = 7;
    const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let t = 0; t < n * 2 && k < n; t++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R, x = focus.x + Math.cos(a) * d, z = focus.z + Math.sin(a) * d;
      const h = this.heightAt(x, z); if (h < WATER + 0.3) continue;
      const sp = this.splat(x, z, h, this.slopeAt(x, z)); if (sp[0] + sp[1] * 0.5 < 0.5 || sp[4] > 0.3) continue;
      const sc = 0.7 + r() * 0.9; q.setFromAxisAngle(up, r() * 6.28); s.set(sc, sc * (0.8 + r() * 0.8), sc); v.set(x, h - 0.05, z);
      this.grass.setMatrixAt(k++, m.compose(v, q, s));
    }
    for (; k < n; k++) this.grass.setMatrixAt(k, m.makeScale(0, 0, 0));
    this.grass.instanceMatrix.needsUpdate = true;
  }
  // colour map for the world map screen
  mapImage(px = 256) {
    const cv = document.createElement('canvas'); cv.width = cv.height = px; const g = cv.getContext('2d'); const img = g.createImageData(px, px);
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
      const x = i / px * SIZE - HALF, z = j / px * SIZE - HALF, h = this.heightAt(x, z), s = this.splat(x, z, h, this.slopeAt(x, z));
      let c = [86 * s[0] + 48 * s[1] + 120 * s[2] + 235 * s[3], 130 * s[0] + 88 * s[1] + 112 * s[2] + 240 * s[3], 66 * s[0] + 50 * s[1] + 104 * s[2] + 250 * s[3]];
      if (s[4] > 0.4) c = [176, 150, 110]; if (h < WATER) c = [40, 110, 150];
      const sh = Math.max(0.55, Math.min(1.25, 1 + (this.heightAt(x - 4, z - 4) - h) * 0.06));
      const o = (j * px + i) * 4; img.data[o] = c[0] * sh; img.data[o + 1] = c[1] * sh; img.data[o + 2] = c[2] * sh; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0); return cv;
  }
}

// ---------- vegetation helpers ----------
const treeLike = (k) => /Tree|Willow/.test(k);
// merge a model's parts into one geometry with the material colours baked into vertex colours (position, normal, color, uv).
// Toon foliage: leafy parts get vivid colours and normals bent outward from the crown centre (soft, round anime shading);
// with cards on (Medium/High) broadleaf crowns also get alpha-cut leaf-cluster cards around their surface.
const WHITE_UV = [0.12, 0.5];
function vegGeometry(parts, { cards = false, seed = 1 } = {}) {
  if (!parts.length) return null;
  const pos = [], nor = [], col = [], uvs = [], idx = []; let base = 0;
  let rs = seed; const rnd = () => ((rs = (rs * 1664525 + 1013904223) >>> 0) / 4294967296);
  const hsl = {};
  for (const { geo, mat } of parts) {
    const c = (mat && mat.color ? mat.color : new THREE.Color(0x88aa66)).clone();
    const leaf = c.g > c.r * 1.2 && c.g > c.b * 1.1;
    if (leaf) { c.getHSL(hsl); c.setHSL(hsl.h - 0.015, Math.min(1, hsl.s * 1.3), Math.min(0.62, hsl.l * 1.12)); }
    const p = geo.attributes.position, n = geo.attributes.normal;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const ctr = geo.boundingBox.getCenter(new THREE.Vector3()), half = geo.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const v = new THREE.Vector3(), nn = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i)); pos.push(v.x, v.y, v.z);
      if (n) nn.set(n.getX(i), n.getY(i), n.getZ(i)); else nn.set(0, 1, 0);
      if (leaf) { const o = v.clone().sub(ctr).divide(half.clone().addScalar(0.001)).normalize(); nn.lerp(o, 0.9).normalize(); }
      nor.push(nn.x, nn.y, nn.z); col.push(c.r, c.g, c.b); uvs.push(WHITE_UV[0], WHITE_UV[1]);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) idx.push(geo.index.getX(i) + base); else for (let i = 0; i < p.count; i++) idx.push(i + base);
    base += p.count;
    if (cards && leaf && half.x > 0.05) {
      const count = Math.max(10, Math.min(30, Math.round(half.x * half.y * half.z * 40)));
      const sz = Math.max(0.12, Math.min(half.x, half.y, half.z) * 0.6);
      for (let k = 0; k < count; k++) {
        const d = new THREE.Vector3(rnd() * 2 - 1, rnd() * 1.6 - 0.45, rnd() * 2 - 1).normalize();
        const at = ctr.clone().add(d.clone().multiply(half).multiplyScalar(0.92 + rnd() * 0.12));
        const t1 = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(); const t2 = new THREE.Vector3().crossVectors(d, t1);
        const a = rnd() * Math.PI; const u1 = t1.clone().multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a)).multiplyScalar(sz * (0.8 + rnd() * 0.5)), u2 = t1.clone().multiplyScalar(-Math.sin(a)).addScaledVector(t2, Math.cos(a)).multiplyScalar(sz * (0.8 + rnd() * 0.5));
        const cc = c.clone().multiplyScalar(0.92 + rnd() * 0.22); const cn = d.clone().lerp(new THREE.Vector3(0, 1, 0), 0.25).normalize();
        const q = [[-1, -1, 0.5, 1], [1, -1, 1, 1], [1, 1, 1, 0], [-1, 1, 0.5, 0]];
        for (const [x, y, uu, vv] of q) { const pp = at.clone().addScaledVector(u1, x).addScaledVector(u2, y); pos.push(pp.x, pp.y, pp.z); nor.push(cn.x, cn.y, cn.z); col.push(cc.r, cc.g, cc.b); uvs.push(uu, vv); }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3); base += 4;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}
// 256x128 canvas: left half opaque white (trunks, rocks, stand-ins), right half an alpha-cut cluster of painted leaves
let leafTex = null;
function leafTexture() {
  if (leafTex) return leafTex;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128);
  let s = 11; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 26; i++) {
    const cx = 140 + r() * 104, cy = 12 + r() * 104, a = r() * Math.PI * 2, L = 16 + r() * 14;
    const gr = x.createLinearGradient(cx - L, cy, cx + L, cy); gr.addColorStop(0, '#c9d8c0'); gr.addColorStop(1, '#ffffff');
    x.save(); x.translate(cx, cy); x.rotate(a); x.fillStyle = gr; x.beginPath(); x.ellipse(0, 0, L, L * 0.42, 0, 0, Math.PI * 2); x.fill(); x.restore();
  }
  leafTex = new THREE.CanvasTexture(cv); leafTex.colorSpace = THREE.SRGBColorSpace; leafTex.generateMipmaps = true; return leafTex;
}
// far stand-in (~60 triangles): trunk + cone stack (conifers) or a lumpy crown (broadleaf), coloured like the real tree
function vegImpostor(key, hi) {
  const bb = hi.boundingBox, h = bb.max.y - bb.min.y, w = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
  const cols = hi.attributes.color; let leaf = new THREE.Color(0.2, 0.45, 0.2), trunk = new THREE.Color(0.35, 0.25, 0.15);
  // the greenest and the darkest-brown colours in the model
  let bestG = -1, bestB = 1e9; for (let i = 0; i < cols.count; i += 7) { const r = cols.getX(i), g = cols.getY(i), b = cols.getZ(i); if (g - r > bestG) { bestG = g - r; leaf = new THREE.Color(r, g, b); } if (r > g && r + g + b < bestB) { bestB = r + g + b; trunk = new THREE.Color(r, g, b); } }
  if (/Snow/.test(key)) leaf.lerp(new THREE.Color(0.9, 0.95, 1), 0.35);
  const parts = [];
  const t = new THREE.CylinderGeometry(w * 0.05, w * 0.07, h * 0.35, 5).translate(0, h * 0.175 + bb.min.y, 0); parts.push([t, trunk]);
  if (/Pine/.test(key)) { parts.push([new THREE.ConeGeometry(w * 0.5, h * 0.55, 7).translate(0, bb.min.y + h * 0.45, 0), leaf]); parts.push([new THREE.ConeGeometry(w * 0.36, h * 0.45, 7).translate(0, bb.min.y + h * 0.75, 0), leaf]); }
  else parts.push([new THREE.IcosahedronGeometry(w * 0.45, 0).scale(1, h * 0.55 / (w * 0.9), 1).translate(0, bb.min.y + h * 0.62, 0), leaf]);
  return vegGeometry(parts.map(([geo, c]) => ({ geo: geo.index ? geo : geo, mat: { color: c } })));
}
