// Animated actors: anime-proportion heroes (CC0 Quaternius Universal Base Characters + Modular Outfits, baked by
// tools/build-heroes.mjs into one skinned mesh + atlas per outfit, animated by the CC0 Universal Animation Library),
// CC0 KayKit skeletons and CC0 Quaternius animals; the player controller (walk / run / sprint / jump / swim / mount,
// stamina), and the orbit + first-person camera.
import * as THREE from 'three';
import * as SkeletonUtils from '../vendor/addons/utils/SkeletonUtils.js';
import { WATER } from './terrain.js';
import { OUTLINE_U } from './engine.js';

const V = new THREE.Vector3();
const HUMAN_SHOW = {
  knight: ['1H_Sword', 'Round_Shield', 'Knight_Helmet', 'Knight_Cape'], barbarian: ['1H_Axe', 'Barbarian_Round_Shield', 'Barbarian_Hat', 'Barbarian_Cape'],
  mage: ['2H_Staff', 'Mage_Hat', 'Mage_Cape'], rogue: ['Knife', 'Knife_Offhand', 'Rogue_Cape'], 'rogue-hooded': ['Knife', '1H_Crossbow', 'Rogue_Cape'],
  'skeleton-warrior': ['Skeleton_Warrior_Helmet', 'Skeleton_Warrior_Cloak'], 'skeleton-mage': ['Skeleton_Mage_Hat'], 'skeleton-minion': ['Skeleton_Minion_Cloak'],
};
const ACCESSORY = /(Sword|Shield|Axe|Mug|Spellbook|Wand|Staff|Crossbow|Knife|Throwable|Helmet|Hat|Cape|Cloak)/;

export class Actor {
  constructor(game, obj, clips, { height = 1.8, radius = 0.45, kind = 'humanoid', alias = null, fixedScale = 0 } = {}) {
    this.game = game; this.kind = kind; this.radius = radius; this.height = height;
    this.root = new THREE.Group(); this.root.add(obj); this.model = obj;
    // normalise size: measure in bind pose
    obj.updateMatrixWorld(true);
    const b = fixedScale ? null : new THREE.Box3().setFromObject(obj, true); const h = b ? Math.max(0.01, b.max.y - b.min.y) : 1;
    const s = fixedScale || height / h; obj.scale.multiplyScalar(s); obj.position.y = b ? -b.min.y * s : 0;
    this.mixer = new THREE.AnimationMixer(obj); this.actions = {}; this.cur = null; this.once = null;
    for (const c of clips || []) { const name = c.name.replace(/^.*\|/, ''); this.actions[name] = this.mixer.clipAction(c); }
    if (alias) for (const [k, v] of Object.entries(alias)) if (!this.actions[k] && this.actions[v]) this.actions[k] = this.actions[v];
    this.mixer.addEventListener('finished', (e) => { if (this.once && e.action === this.once.action) { const cb = this.once.cb; this.once = null; cb && cb(); } });
    this.pos = this.root.position; this.yaw = 0; this.vel = new THREE.Vector3(); this.onGround = true;
    this.meshes = []; obj.traverse((o) => { if (o.isMesh && !o.userData.outline) { this.meshes.push(o); o.castShadow = true; } });
    this.flashT = 0;
    this.outlines = game.engine && game.engine.q.outline ? addOutlines(obj) : []; this.olD2 = game.engine && game.engine.qKey === 'med' ? 324 : 900;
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
    if (this.geoLo || this.outlines.length) { // distance LOD: simplified hero mesh past lodD2 (8 m Low, 11 m Medium, 18 m High), no ink hull past olD2 (18 m Medium, 30 m High)
      const d2 = this.root.position.distanceToSquared(this.game.camera.position);
      if (this.geoLo) { const g = d2 > this.lodD2 ? this.geoLo : this.geoHi; if (this.heroMesh.geometry !== g) { this.heroMesh.geometry = g; for (const o of this.outlines) o.geometry = g; } }
      const ov = d2 < (this.olD2 || 900); if (this.outlines[0] && this.outlines[0].visible !== ov) for (const o of this.outlines) o.visible = ov;
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) for (const m of this.meshes) { const mt = m.material; if (mt.emissive && mt.userData.e0) { mt.emissive.copy(mt.userData.e0); mt.emissiveIntensity = mt.userData.ei ?? 1; } } }
    this.root.rotation.y = this.yaw;
  }
}

export function makeHumanoid(game, key, { tint = null, height = 1.8, show = null, glow = null, look = null } = {}) {
  if ((HERO_LOOKS[key] || look) && game.assets.has('hero_' + ((look && look.body) || HERO_LOOKS[key]?.body))) return makeHero(game, key, { tint, height, glow, look });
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

// ---------------- anime heroes ----------------
// One baked GLB per outfit (hero_<body>.glb): a single skinned mesh + one 2048x1024 atlas (outfit | skin | hair | eyes), a
// per-vertex _part id (0 body, 1 hood, 2 pauldron, 3 scarf, 10+ hairstyles) and a second, simplified primitive for the Low
// tier. A look picks the outfit, which optional parts and which hairstyle are drawn (the index buffer is filtered once per
// variant and shared), hair/outfit/skin colours (atlas-region tints in the shader) and the weapons in hand.
export const HERO_BODIES = ['knight_m', 'wild_m', 'wizard_m', 'ranger_m', 'ranger_f', 'peasant_f'];
const HAIRS = { m: ['SimpleParted', 'Ponytail', 'SlickBack', 'Long', 'Mohawk'], f: ['Buns', 'Long', 'Ponytail', 'SimpleParted'] };
const PARTS = { hood: 1, pauldron: 2, scarf: 3 };
export const HERO_LOOKS = {
  knight: { body: 'knight_m', hair: 'SimpleParted', hairColor: '#f0cf78', parts: ['pauldron', 'scarf'], weapon: '1H_Sword', shield: 'Round_Shield' },
  barbarian: { body: 'wild_m', hair: 'Ponytail', hairColor: '#d8452e', weapon: '1H_Axe' },
  mage: { body: 'wizard_m', hair: 'Long', hairColor: '#e4eaff', weapon: '2H_Staff' },
  rogue: { body: 'ranger_f', hair: 'Buns', hairColor: '#6a44a8', parts: ['pauldron'], weapon: 'Knife', offhand: 'Knife' },
  'rogue-hooded': { body: 'ranger_m', hair: 'SlickBack', hairColor: '#2e3140', parts: ['hood', 'pauldron'], weapon: '1H_Crossbow' },
};
// equipped item → model in hand (KayKit CC0 weapon meshes, see weapons.glb)
export const WEAPON_MODELS = { w_rusty: { m: '1H_Sword', tint: '#d9c2ae' }, w_iron: { m: '1H_Sword' }, w_fang: { m: '1H_Sword', tint: '#cfe8ff', scale: 1.1 }, w_staff: { m: '2H_Staff' },
  w_vask: { m: '2H_Axe', tint: '#ff5a48' }, w_rift: { m: '2H_Sword', tint: '#b89bff', glow: 0x7a4dff } };
// KayKit clip names the game plays → Universal Animation Library clips
const UAL_ALIAS = { Idle: 'Idle_Loop', Walking_A: 'Walk_Loop', Running_A: 'Jog_Fwd_Loop', Jump_Idle: 'Jump_Loop', Blocking: 'Idle_Shield_Loop', Block: 'Sword_Block', Block_Hit: 'Idle_Shield_Break',
  Dodge_Forward: 'Roll', Dodge_Backward: 'Roll', Sit_Floor_Idle: 'Sitting_Idle_Loop', '1H_Melee_Attack_Chop': 'Sword_Regular_A', '1H_Melee_Attack_Stab': 'Sword_Regular_B',
  '2H_Melee_Attack_Chop': 'Sword_Regular_C', '2H_Melee_Attack_Spin': 'Sword_Dash', Spellcast_Shoot: 'Spell_Simple_Shoot', Spellcast_Long: 'Spell_Simple_Idle_Loop', Spellcasting: 'Spell_Simple_Idle_Loop',
  Use_Item: 'Consume', PickUp: 'PickUp_Table', Cheer: 'Yes', Hit_A: 'Hit_Chest', Death_A: 'Death01', '1H_Ranged_Shoot': 'Pistol_Shoot' };
// grips in the hero rig's bone space (fingers along +Y, index toward +Z, palm toward -X on the right hand)
// the blade is tilted 40° from the thumb toward the fingers, so a relaxed (idle) hand points it forward-down instead of at
// whoever stands in front of the hero; swings still read as a straight fist grip
const GRIP_TILT = 0.7, GT_C = Math.cos(GRIP_TILT), GT_S = Math.sin(GRIP_TILT);
const GRIP_R = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, GT_C, -GT_S), new THREE.Vector3(0, GT_S, GT_C), new THREE.Vector3(1, 0, 0)).setPosition(-0.025, 0.075, 0.005);
const GRIP_L = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0)).setPosition(0.025, 0.075, 0.005);
const SHIELD_L = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)).setPosition(-0.075, 0.15, 0);
const geoCache = new Map(), wMatCache = new Map(), clipCache = new Map();
// the Universal Animation Library mannequin stands a little shorter than the Regular bodies: scale its pelvis height
const UAL_PELVIS = 0.917;
function heroClips(game, pelvisZ) {
  const r = Math.round(pelvisZ / UAL_PELVIS * 1000) / 1000; if (clipCache.has(r)) return clipCache.get(r);
  const out = (game.assets.clips.animsHero || []).map((c) => { const c2 = c.clone(); for (const t of c2.tracks) if (t.name === 'pelvis.position') { t.values = t.values.slice(); for (let i = 0; i < t.values.length; i++) t.values[i] *= r; } return c2; });
  clipCache.set(r, out); return out;
}
function heroGeometry(body, baseGeo, index, show) {
  const key = body + '|' + (index === baseGeo.index ? 'hi' : 'lo') + '|' + [...show].sort().join(',');
  if (geoCache.has(key)) return geoCache.get(key);
  const part = baseGeo.attributes._part, src = index.array, out = [];
  for (let i = 0; i < src.length; i += 3) if (show.has(Math.round(part.getX(src[i])))) out.push(src[i], src[i + 1], src[i + 2]);
  const g = new THREE.BufferGeometry();
  for (const [n, a] of Object.entries(baseGeo.attributes)) if (n !== '_part') g.setAttribute(n, a);
  g.setIndex(out); g.boundingSphere = baseGeo.boundingSphere; g.boundingBox = baseGeo.boundingBox;
  geoCache.set(key, g); return g;
}
// atlas region → toon palette (hair / outfit / skin / eyes), shared by the per-pixel and per-vertex paths
const HERO_COL = `
  uniform vec3 hairCol, tintCol, skinCol, eyeCol; uniform float tintAmt, metalAmt;
  vec3 heroCol(vec3 c, vec3 cb, vec2 auv) { float l = dot(c, vec3(0.3, 0.59, 0.11));
    if (auv.x > 0.748) return hairCol * (0.5 + 1.25 * l);                                                     // hair + brows
    if (auv.x < 0.5) { vec3 o = clamp(mix(vec3(l), c, 1.45) * 1.18, 0.0, 1.0);                             // outfit: punchier
      // plate armour: the source texture bakes mottled reflections into the steel; saturated and cel-lit up close that read
      // as noise. Grey (low-chroma) texels become a smooth two-tone anime steel taken from a blurred mip of the atlas.
      float lb = dot(cb, vec3(0.3, 0.59, 0.11)); float mx = max(cb.r, max(cb.g, cb.b)), mn = min(cb.r, min(cb.g, cb.b));
      float grey = metalAmt * (1.0 - smoothstep(0.22, 0.42, (mx - mn) / max(mx, 0.03)));
      float ls = smoothstep(0.02, 0.75, lb); ls = mix(ls, smoothstep(0.3, 0.7, ls), 0.35);
      vec3 steel = mix(vec3(0.15, 0.18, 0.24), vec3(0.68, 0.73, 0.80), ls);
      o = mix(o, steel, grey);
      return mix(o, tintCol * (0.3 + 1.5 * l), tintAmt); }
    if (auv.y < 0.5) return mix(c, vec3(1.0, 0.84, 0.74) * (0.7 + 0.5 * l), 0.35) * skinCol;                    // skin: flatter, brighter
    return mix(c, eyeCol * (0.4 + 1.6 * l), step(0.08, abs(c.r - c.b)) * 0.6); }
`;
// The simplified (Low / far) index set collapses across UV seams, so a triangle can span unrelated atlas islands and the
// interpolated UV sweeps the whole texture (a mottled, noisy look). Each vertex also carries its own colour sampled from a
// blurred mip; wherever the UV changes faster than the texture's own detail (seam-spanning triangles, far away) the
// fragment uses that smooth per-vertex colour instead of the atlas.
const HERO_FRAG = `
  { vec3 hc = heroCol(diffuseColor.rgb, texture2D(map, vMapUv, 1.75).rgb, vMapUv); vec2 fw = fwidth(vMapUv) * vec2(2048.0, 1024.0);
    diffuseColor.rgb = mix(hc, vHeroC, smoothstep(6.0, 18.0, max(fw.x, fw.y))); }
`;
function heroMaterial(src, L, tint, glow) {
  const m = new THREE.MeshStandardMaterial({ map: src.map, roughness: 0.78, metalness: 0, envMapIntensity: 0.45 });
  m.defines = { TOON_RIM: '', TOON_SOFT: '' };
  const u = { hairCol: { value: new THREE.Color(L.hairColor || '#4a3a2a') }, tintCol: { value: new THREE.Color(tint || L.outfit || '#ffffff') }, tintAmt: { value: tint || L.outfit ? 0.5 : 0 },
    skinCol: { value: new THREE.Color(L.skin || '#ffffff') }, eyeCol: { value: new THREE.Color(L.eyes || '#4f8fd8') },
    metalAmt: { value: L.body === 'knight_m' ? 1 : 0 } };
  // trilinear + anisotropic filtering on the atlas, so the small packed armour islands don't shimmer on grazing plates
  if (src.map) { src.map.anisotropy = Math.max(src.map.anisotropy || 1, 4); src.map.minFilter = THREE.LinearMipmapLinearFilter; src.map.needsUpdate = true; }
  m.userData.heroU = u;
  m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform sampler2D map; varying vec3 vHeroC;' + HERO_COL)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvHeroC = heroCol(textureLod(map, vMapUv, 4.5).rgb, textureLod(map, vMapUv, 4.5).rgb, vMapUv);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vHeroC;' + HERO_COL).replace('#include <map_fragment>', '#include <map_fragment>' + HERO_FRAG); };
  m.customProgramCacheKey = () => 'aeth-hero3';
  if (glow) { m.emissive = new THREE.Color(glow); m.emissiveIntensity = 0.35; m.userData.ei = 0.35; }
  return m;
}
function weaponMesh(game, name, { tint = null, glow = null, scale = 1 } = {}) {
  const w = game.assets.gltf.weapons; const src = w && w.scene.getObjectByName(name); if (!src || !src.isMesh) return null;
  const mk = name + '|' + tint + '|' + glow;
  let mat = wMatCache.get(mk);
  if (!mat) { mat = src.material.clone(); mat.defines = { ...(mat.defines || {}), TOON_RIM: '' }; mat.roughness = 0.45; mat.metalness = 0.25; if (tint) mat.color = new THREE.Color(tint); if (glow) { mat.emissive = new THREE.Color(glow); mat.emissiveIntensity = 1.4; } wMatCache.set(mk, mat); }
  const m = new THREE.Mesh(src.geometry, mat); m.castShadow = true; m.userData.weapon = true; m.userData.wscale = 0.55 * scale; return m;
}
function attach(bone, mesh, grip) { if (!bone || !mesh) return; mesh.matrixAutoUpdate = true; const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); grip.decompose(p, q, sc); mesh.position.copy(p); mesh.quaternion.copy(q); mesh.scale.setScalar(mesh.userData.wscale); bone.add(mesh); }
function makeHero(game, key, { tint, height, glow, look }) {
  const L = Object.assign({}, HERO_LOOKS[key] || HERO_LOOKS.knight, look || {});
  const g = game.assets.gltf['hero_' + L.body]; if (!g) return null;
  const obj = SkeletonUtils.clone(g.scene);
  const sk = []; obj.traverse((o) => { if (o.isSkinnedMesh) sk.push(o); });
  const main = sk[0], lo = sk[1]; const low = game.engine.qKey === 'low';
  const fem = L.body.endsWith('_f'); const show = new Set([0]);
  for (const p of L.parts || []) if (PARTS[p]) show.add(PARTS[p]);
  const hi = HAIRS[fem ? 'f' : 'm'].indexOf(L.hair); if (hi >= 0 && !(L.parts || []).includes('hood')) show.add(10 + hi);
  const base = main.geometry;
  // full mesh up close on every tier (the simplified one collapses across texture seams and looks mottled near the
  // camera); the simplified mesh takes over past 8 m on Low, 11 m on Medium and 24 m on High
  main.geometry = heroGeometry(L.body, base, base.index, show);
  const geoLo = lo ? heroGeometry(L.body, base, lo.geometry.index, show) : null;
  if (lo) lo.removeFromParent();
  main.material = heroMaterial(main.material, L, tint, glow); main.frustumCulled = false;
  obj.updateMatrixWorld(true);
  const head = obj.getObjectByName('Head'); const hy = head ? head.getWorldPosition(new THREE.Vector3()).y : 1.6;
  const pelvis = obj.getObjectByName('pelvis');
  const a = new Actor(game, obj, heroClips(game, pelvis ? pelvis.position.z : UAL_PELVIS), { height, radius: 0.42 * height / 1.8, kind: 'hero', alias: UAL_ALIAS, fixedScale: height / (hy + 0.17) * (fem ? 0.97 : 1) });
  a.key = key; a.look = L; a.hero = true; a.weaponNodes = {}; a.heroMesh = main; a.geoHi = main.geometry; a.geoLo = geoLo; a.lodD2 = low ? 64 : game.engine.qKey === 'med' ? 121 : 324; a.olD2 = game.engine.qKey === 'med' ? 324 : 900;
  const handR = obj.getObjectByName('hand_r'), handL = obj.getObjectByName('hand_l'), armL = obj.getObjectByName('lowerarm_l');
  a.setWeapon = (itemId) => {
    for (const k of Object.keys(a.weaponNodes)) { a.weaponNodes[k].removeFromParent(); delete a.weaponNodes[k]; }
    const wm = itemId && WEAPON_MODELS[itemId];
    const main = wm ? weaponMesh(game, wm.m, wm) : L.weapon ? weaponMesh(game, L.weapon) : null;
    if (main) { attach(handR, main, GRIP_R); a.weaponNodes.main = main; }
    const twoHanded = wm ? /^2H/.test(wm.m) : /^2H/.test(L.weapon || '');
    if (!twoHanded && L.shield) { const sh = weaponMesh(game, L.shield); if (sh) { attach(armL, sh, SHIELD_L); a.weaponNodes.shield = sh; } }
    if (!twoHanded && L.offhand) { const o = weaponMesh(game, L.offhand); if (o) { attach(handL, o, GRIP_L); a.weaponNodes.off = o; } }
  };
  a.setWeapon(null);
  return a;
}
// inverted-hull ink outlines for skinned characters (Medium/High): share the mesh's geometry and skeleton, extrude in
// clip space by a fixed pixel width that thins with distance.
let outlineMat = null;
function getOutlineMaterial() {
  if (outlineMat) return outlineMat;
  const m = new THREE.MeshBasicMaterial({ color: 0x20162a, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, OUTLINE_U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float olPx; uniform vec2 olRes;').replace('#include <project_vertex>', `#include <project_vertex>
      vec3 onv = normalize(normalMatrix * objectNormal); vec4 nc = projectionMatrix * vec4(onv, 0.0);
      float olk = clamp(9.0 / gl_Position.w, 0.25, 1.0);
      gl_Position.xy += normalize(nc.xy + vec2(1e-5)) * olPx * olk * gl_Position.w * 2.0 / olRes;
      // push the hull a few cm away from the camera so it never pokes through the body in folds (mottled ink specks)
      { vec4 back = projectionMatrix * vec4(mvPosition.xyz + normalize(mvPosition.xyz) * 0.05, 1.0); gl_Position.z = back.z / back.w * gl_Position.w; }`); };
  m.customProgramCacheKey = () => 'aeth-outline';
  return (outlineMat = m);
}
export function addOutlines(obj) {
  const list = [], out = []; obj.traverse((o) => { if (o.isSkinnedMesh && o.visible && !o.userData.outline) list.push(o); });
  for (const mesh of list) {
    const o = new THREE.SkinnedMesh(mesh.geometry, getOutlineMaterial()); o.bind(mesh.skeleton, mesh.bindMatrix); o.bindMode = mesh.bindMode;
    o.position.copy(mesh.position); o.quaternion.copy(mesh.quaternion); o.scale.copy(mesh.scale);
    o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; o.userData.outline = true; o.renderOrder = 1; mesh.parent.add(o); out.push(o);
  }
  return out;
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
    else if (this.swimming) { if (a.has('Swim_Fwd_Loop')) a.play(hv > 0.4 ? 'Swim_Fwd_Loop' : 'Swim_Idle_Loop', { speed: 0.9 }); else a.play(hv > 0.4 ? 'Walking_A' : 'Idle', { speed: 0.6 }); }
    else if (!a.onGround && a.vel.y < -3) a.play('Jump_Idle');
    else if (hv > 6.5) { if (a.has('Sprint_Loop')) a.play('Sprint_Loop', { speed: 1.0 }); else a.play('Running_A', { speed: 1.25 }); }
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
