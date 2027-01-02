// Asset loading with real progress: CC0 glTF models (KayKit characters, Quaternius nature/village/dungeon/animals),
// CC0 Poly Haven textures. Everything is served from /aethelgard/assets (no CDN).
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from '../vendor/addons/utils/SkeletonUtils.js';

const M = '/aethelgard/assets/models/';
export const MODEL_FILES = {
  // anime heroes: CC0 Quaternius Universal Base Characters heads + Modular Character Outfits (Fantasy) + hairstyles, baked
  // one outfit per file (tools/build-heroes.mjs); CC0 Universal Animation Library 1+2 clips; KayKit CC0 weapons
  hero_knight_m: 'hero_knight_m.glb', hero_wild_m: 'hero_wild_m.glb', hero_wizard_m: 'hero_wizard_m.glb', hero_ranger_m: 'hero_ranger_m.glb', hero_ranger_f: 'hero_ranger_f.glb', hero_peasant_f: 'hero_peasant_f.glb',
  animsHero: 'anims-hero.glb', weapons: 'weapons.glb',
  // skeletons (KayKit, CC0) + the shared KayKit humanoid animation set they use
  'skeleton-warrior': 'skeleton-warrior.glb', 'skeleton-mage': 'skeleton-mage.glb', 'skeleton-minion': 'skeleton-minion.glb',
  animsHumanoid: 'anims-humanoid.glb', animsSkeleton: 'anims-skeleton.glb',
  // animals / monsters (Quaternius, CC0)
  Wolf: 'Wolf.glb', Husky: 'Husky.glb', Horse: 'Horse.glb', Stag: 'Stag.glb', Fox: 'Fox.glb', Cow: 'Cow.glb', Spider: 'Spider.glb', Rat: 'Rat.glb',
  // Demon Lord arc (Quaternius Cute Animated Monsters "Demon" + Animated Monster "Dragon", CC0)
  Demon: 'Demon.glb', Dragon: 'Dragon.glb',
};
const NATURE = ['PineTree_1', 'PineTree_3', 'PineTree_5', 'PineTree_Snow_1', 'CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'BirchTree_1', 'Willow_2', 'Bush_1', 'BushBerries_1',
  'Rock_1', 'Rock_3', 'Rock_Moss_2', 'Rock_Moss_5', 'Rock_Snow_4', 'Grass', 'Grass_2', 'Flowers', 'TreeStump_Moss', 'WoodLog_Moss', 'Plant_3', 'Lilypad', 'Wheat'];
const VILLAGE = ['Blacksmith', 'Inn', 'House_1', 'House_2', 'House_3', 'House_4', 'MarketStand_1', 'MarketStand_2', 'Well', 'Bell_Tower', 'Cart', 'Barrel', 'Crate', 'Bonfire_Lit',
  'Bench_1', 'Fence', 'Hay', 'Bags', 'Stable', 'Mill', 'Door_Round', 'Wall', 'WallBricks', 'WallEntranceBricks', 'Tower', 'LargeTower', 'Bridge', 'Watchtower', 'Banner', 'Dummy', 'SmallTower'];
const DUNGEON = ['Floor_Modular', 'Wall_Modular', 'Arch', 'Arch_Door', 'Arch_bars', 'Column', 'Torch', 'Chest', 'Skull', 'Cobweb', 'Pedestal', 'Banner_wall', 'Trap_spikes', 'Bag_Coins'];
for (const k of [...NATURE, ...VILLAGE, ...DUNGEON]) MODEL_FILES[k] = k + '.glb';
export const TEX = ['grass', 'forest', 'rock', 'snow', 'cobble', 'sand'];
export const TEX_N = ['grass_n', 'rock_n', 'cobble_n'];

export class Assets {
  constructor(renderer) {
    this.renderer = renderer; this.gltf = {}; this.tex = {}; this.clips = {};
    this.loader = new GLTFLoader(); this.tl = new THREE.TextureLoader();
  }
  // keys: model keys to load. Calls onProgress(fraction, label).
  async load(keys, texKeys, onProgress) {
    const jobs = [...keys.map((k) => ['m', k]), ...texKeys.map((k) => ['t', k])];
    let done = 0; const tick = (label) => { done++; onProgress && onProgress(done / jobs.length, label); };
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const run = async ([type, k]) => {
      if (type === 'm') {
        if (this.gltf[k]) return tick();
        try { const g = await this.loader.loadAsync(M + MODEL_FILES[k]); this.prep(g); this.gltf[k] = g; if (g.animations.length) this.clips[k] = g.animations; }
        catch (e) { console.warn('model failed', k, e && e.message); }
        tick('Models');
      } else {
        if (this.tex[k]) return tick();
        try {
          const t = await this.tl.loadAsync('/aethelgard/assets/tex/' + k + '.jpg');
          t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; if (!k.endsWith('_n')) t.colorSpace = THREE.SRGBColorSpace;
          this.tex[k] = t;
        } catch (e) { console.warn('texture failed', k); }
        tick('Textures');
      }
    };
    // a few at a time (phones choke on dozens of parallel decodes)
    const q = jobs.slice(); const workers = Array.from({ length: 4 }, async () => { while (q.length) await run(q.shift()); });
    await Promise.all(workers);
  }
  prep(g) {
    g.scene.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        // unlit (KHR_materials_unlit) monsters get a PBR material so they sit in the lit, tone-mapped world
        if (o.isSkinnedMesh && o.material && o.material.isMeshBasicMaterial) { const b = o.material; if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); o.material = new THREE.MeshStandardMaterial({ map: b.map, color: b.color, roughness: 0.6, metalness: 0.05, side: b.side }); }
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) { if (m.isMeshStandardMaterial) { m.roughness = Math.max(m.roughness, 0.6); m.metalness = Math.min(m.metalness, 0.3); m.envMapIntensity = 0.6; if (o.isSkinnedMesh) m.defines = { ...(m.defines || {}), TOON_RIM: '' }; } }
      }
    });
  }
  has(k) { return !!this.gltf[k]; }
  // Static prop: plain clone (shares geometry/material).
  prop(k) { const g = this.gltf[k]; return g ? g.scene.clone(true) : new THREE.Group(); }
  // Skinned character/animal: SkeletonUtils clone + its own materials (so tints/flashes are per-instance).
  character(k) {
    const g = this.gltf[k]; if (!g) return null;
    const s = SkeletonUtils.clone(g.scene);
    s.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.frustumCulled = false; } });
    return s;
  }
  // First mesh geometries of a model merged in its local space, for instancing (trees, rocks, grass tufts).
  parts(k) {
    const g = this.gltf[k]; if (!g) return [];
    if (g._parts) return g._parts;
    g.scene.updateMatrixWorld(true);
    const out = [];
    g.scene.traverse((o) => { if (o.isMesh) { const geo = dequantize(o.geometry); geo.applyMatrix4(o.matrixWorld); out.push({ geo, mat: o.material }); } });
    g._parts = out; return out;
  }
}

// KHR_mesh_quantization stores normalized ints; baking a transform into them would clamp, so expand to float first.
export function dequantize(geo) {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geo.attributes)) {
    if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute) { g.setAttribute(name, a.clone()); continue; }
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent ? a.getComponent(i, c) : [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)][c];
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  if (geo.index) g.setIndex(geo.index.clone());
  for (const gr of geo.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  return g;
}
