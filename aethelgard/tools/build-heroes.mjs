// Bakes Aethelgard's anime-proportion heroes from CC0 Quaternius Universal Base Characters heads + Modular Character
// Outfits (Fantasy) + hairstyles into one skinned mesh per outfit: one material, one 2048x1024 texture atlas
// (outfit | skin | hair 1 | hair 2 | eyes), a per-vertex _PART id (so hood / pauldron / scarf / each hairstyle can be
// toggled at runtime by filtering the index buffer), and a second primitive holding a simplified (Low tier) index set.
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { mat4, vec3 } from 'gl-matrix';
import sharp from 'sharp';
import { quantize } from '@gltf-transform/functions';
import fs from 'fs';
import path from 'path';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const U = '/tmp/ual', T = U + '/terra', MCO = U + '/mco', STDH = U + '/Universal Base Characters[Standard]/Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)';
const OUT = process.argv[2] || '/tmp/heroes';
fs.mkdirSync(OUT, { recursive: true });
await MeshoptSimplifier.ready;

export const PART = { base: 0, hood: 1, pauldron: 2, scarf: 3, belt: 4, beard: 5, hair0: 10 };
const HAIRS_M = [['SimpleParted', T + '/Hair_SimpleParted.gltf'], ['Ponytail', T + '/Hair_Ponytail.gltf'], ['SlickBack', T + '/Hair_SlickBack.gltf'], ['Long', STDH + '/Hair_Long.gltf'], ['Mohawk', T + '/Hair_Mohawk.gltf']];
const HAIRS_F = [['Buns', STDH + '/Hair_Buns.gltf'], ['Long', STDH + '/Hair_Long.gltf'], ['Ponytail', T + '/Hair_Ponytail.gltf'], ['SimpleParted', STDH + '/Hair_SimpleParted.gltf']];
const OUTFITS = {
  knight_m: { head: T + '/Regular_Male_OnlyHead.gltf', hairs: HAIRS_M, outfitTex: T + '/T_Knight_BaseColor.png',
    parts: [[T + '/Male_Knight_Arms.gltf'], [T + '/Male_Knight_Body_Armor.gltf'], [T + '/Male_Knight_Legs_Armor.gltf'], [T + '/Male_Knight_Feet_Armor.gltf'], [T + '/Male_Knight_Acc_Pauldron_Round.gltf', 'pauldron'], [T + '/Male_Knight_Acc_Scarf.gltf', 'scarf']] },
  wild_m: { head: T + '/Regular_Male_OnlyHead.gltf', hairs: HAIRS_M, outfitTex: MCO + '/T_Peasant_2_BaseColor.png', parts: [[MCO + '/Male_Peasant.gltf']] },
  wizard_m: { head: T + '/Regular_Male_OnlyHead.gltf', hairs: HAIRS_M, outfitTex: T + '/T_Wizard_BaseColor.png',
    parts: [[T + '/Male_Wizard_Arms.gltf'], [T + '/Male_Wizard_Body.gltf'], [T + '/Male_Wizard_Legs.gltf'], [T + '/Male_Wizard_Feet.gltf']] },
  ranger_m: { head: T + '/Regular_Male_OnlyHead.gltf', hairs: HAIRS_M, outfitTex: MCO + '/T_Ranger_3_BaseColor.png', parts: [[MCO + '/Male_Ranger.gltf']] },
  ranger_f: { head: T + '/Regular_Female_OnlyHead.gltf', hairs: HAIRS_F, outfitTex: MCO + '/T_Ranger_BaseColor.png', parts: [[MCO + '/Female_Ranger.gltf']] },
  peasant_f: { head: T + '/Regular_Female_OnlyHead.gltf', hairs: HAIRS_F, outfitTex: MCO + '/T_Peasant_BaseColor.png', parts: [[MCO + '/Female_Peasant.gltf']] },
};
const W = 2048, H = 1024, INSET = 3;
const REGION = { outfit: [0, 0, 1024, 1024], skin: [1024, 0, 512, 512], hair1: [1536, 0, 512, 512], hair2: [1536, 512, 512, 512], eyes: [1024, 512, 256, 256] };
const texRegion = (uri) => /Hair_1/.test(uri) ? 'hair1' : /Hair_2/.test(uri) ? 'hair2' : /Eye/.test(uri) ? 'eyes' : /Regular|Superhero/.test(uri) ? 'skin' : 'outfit';
const partOf = (meshName) => /Hood/.test(meshName) ? 'hood' : /Pauldron/.test(meshName) ? 'pauldron' : /Scarf/.test(meshName) ? 'scarf' : 'base';

async function readPieces(file, forcePart) {
  const doc = await io.read(file); const root = doc.getRoot(); const skin = root.listSkins()[0];
  const jn = skin.listJoints().map((j) => j.getName()); const ibm = skin.getInverseBindMatrices().getArray();
  const out = [];
  for (const n of root.listNodes()) {
    const m = n.getMesh(); if (!m) continue;
    for (const p of m.listPrimitives()) {
      const bc = p.getMaterial()?.getBaseColorTexture(); const uri = bc ? bc.getURI() || bc.getName() : 'outfit';
      out.push({ name: n.getName(), part: forcePart || partOf(n.getName()), region: texRegion(uri), uri,
        pos: p.getAttribute('POSITION').getArray(), nrm: p.getAttribute('NORMAL').getArray(), uv: p.getAttribute('TEXCOORD_0').getArray(),
        joints: p.getAttribute('JOINTS_0'), weights: p.getAttribute('WEIGHTS_0'), idx: p.getIndices().getArray(), jn, ibm });
    }
  }
  return { doc, out, jn, ibm };
}

async function build(key, def) {
  const head = await readPieces(def.head);
  const canonJ = head.jn, canonIBM = head.ibm, canonInv = canonJ.map((_, i) => mat4.invert(mat4.create(), canonIBM.slice(i * 16, i * 16 + 16)));
  const pieces = [...head.out.map((p) => ({ ...p, part: /Eyebrows/.test(p.name) ? 'base' : 'base' }))];
  for (const [f, part] of def.parts) pieces.push(...(await readPieces(f, part)).out);
  def.hairs.forEach(([name, f], hi) => pieces.push({ __hair: hi, f }));
  const hairPieces = [];
  for (const p of pieces.filter((x) => x.__hair != null)) { const r = await readPieces(p.f); for (const q of r.out) hairPieces.push({ ...q, part: 'hair' + p.__hair }); }
  const all = [...pieces.filter((x) => x.__hair == null), ...hairPieces];
  // merged buffers
  const P = [], N = [], UV = [], J = [], Wt = [], PT = []; const hiIdx = [], loIdx = []; let base = 0; const tris = {};
  const M = mat4.create(), v = vec3.create(), nv = vec3.create();
  for (const pc of all) {
    const cnt = pc.pos.length / 3; const remap = pc.jn.map((n) => { const i = canonJ.indexOf(n); if (i < 0) throw new Error('joint ' + n); return i; });
    const srcIBM = pc.jn.map((_, i) => pc.ibm.slice(i * 16, i * 16 + 16));
    const [rx, ry, rw, rh] = REGION[pc.region]; const partId = pc.part.startsWith('hair') ? PART.hair0 + +pc.part.slice(4) : PART[pc.part];
    // LODs first (on the piece's own vertices), then keep only the vertices either LOD uses
    const idx = new Uint32Array(pc.idx); const pos = new Float32Array(pc.pos);
    const n3 = idx.length / 3; const dense = n3 > 2500;
    const simp = (ratio, err, lock = true, perm = false) => { const [r] = MeshoptSimplifier.simplify(idx, pos, 3, Math.max(3, Math.floor(idx.length * ratio / 3) * 3), err, lock ? ['LockBorder'] : perm ? ['Permissive'] : []); return r; };
    const isFace = pc.region === 'skin' && /Regular|Female_Regular|RegularMale/.test(pc.name);
    const isHair = pc.part.startsWith('hair');
    const sloppy = (ratio, err) => { const [r] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, Math.max(3, Math.floor(idx.length * ratio / 3) * 3), err); return r.length >= 3 ? r : idx; };
    let hi = isFace ? idx : n3 > 1200 ? simp(isHair ? 0.6 : 0.5, 0.015) : idx;
    if (hi.length / 3 > 1100 && !isFace) { const s2 = sloppy(1000 / n3, 0.06); if (s2.length < hi.length) hi = s2; }
    let lo = isFace ? simp(0.35, 0.05) : simp(isHair ? 0.3 : 0.2, 0.25, false, true);
    const loT = isFace ? 900 : isHair ? 280 : Math.min(500, Math.max(60, n3 * 0.1));
    if (lo.length / 3 > loT) { const s2 = sloppy(loT / n3, 0.2); if (s2.length < lo.length) lo = s2; }
    const used = new Map(); const keep = [];
    for (const i of [...hi, ...lo]) if (!used.has(i)) { used.set(i, keep.length); keep.push(i); }
    for (const i of keep) {
      const j4 = pc.joints.getElement(i, []), w4 = pc.weights.getElement(i, []);
      // linear-blend retarget from the piece's bind skeleton onto the canonical (head file) skeleton
      M.fill(0); let ws = 0;
      for (let k = 0; k < 4; k++) { const w = w4[k]; if (!w) continue; ws += w; const A = mat4.multiply(mat4.create(), canonInv[remap[j4[k]]], srcIBM[j4[k]]); for (let e = 0; e < 16; e++) M[e] += A[e] * w; }
      if (ws < 1e-6) mat4.identity(M); else for (let e = 0; e < 16; e++) M[e] /= ws;
      vec3.transformMat4(v, [pc.pos[i * 3], pc.pos[i * 3 + 1], pc.pos[i * 3 + 2]], M);
      const R = mat4.clone(M); R[12] = R[13] = R[14] = 0; vec3.transformMat4(nv, [pc.nrm[i * 3], pc.nrm[i * 3 + 1], pc.nrm[i * 3 + 2]], R); vec3.normalize(nv, nv);
      P.push(v[0], v[1], v[2]); N.push(nv[0], nv[1], nv[2]);
      const u = Math.min(1, Math.max(0, pc.uv[i * 2])), t = Math.min(1, Math.max(0, pc.uv[i * 2 + 1]));
      UV.push((rx + INSET + u * (rw - 2 * INSET)) / W, (ry + INSET + t * (rh - 2 * INSET)) / H);
      J.push(remap[j4[0]], remap[j4[1]], remap[j4[2]], remap[j4[3]]); Wt.push(...w4); PT.push(partId);
    }
    for (const i of hi) hiIdx.push(used.get(i) + base); for (const i of lo) loIdx.push(used.get(i) + base);
    const cnt2 = keep.length;
    tris[pc.part] = (tris[pc.part] || [0, 0]); tris[pc.part][0] += hi.length / 3; tris[pc.part][1] += lo.length / 3;
    base += cnt2;
  }
  // atlas
  const comps = []; const seen = new Set();
  for (const pc of all) { if (seen.has(pc.region)) continue; seen.add(pc.region);
    const [rx, ry, rw, rh] = REGION[pc.region];
    const file = pc.region === 'outfit' ? def.outfitTex : pc.region === 'skin' ? (/Female/.test(def.head) ? T + '/T_Regular_Female_Dark_BaseColor.png' : T + '/T_Regular_Male_Dark_BaseColor.png') : pc.region === 'hair1' ? T + '/T_Hair_1_BaseColor.png' : pc.region === 'hair2' ? T + '/T_Hair_2_BaseColor.png' : T + '/T_Eye_Brown.png';
    const buf = await sharp(file).removeAlpha().resize(rw - 2 * INSET, rh - 2 * INSET, { fit: 'fill' }).extend({ top: INSET, bottom: INSET, left: INSET, right: INSET, extendWith: 'copy' }).toBuffer();
    comps.push({ input: buf, left: rx, top: ry });
  }
  const atlas = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 200, g: 180, b: 170 } } }).composite(comps).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  // new document: canonical skeleton copied from the head file
  const doc = new Document(); const buffer = doc.createBuffer(); const scene = doc.createScene('Scene');
  const src = head.doc.getRoot(); const map = new Map();
  for (const n of src.listNodes()) { if (n.getMesh()) continue; const c = doc.createNode(n.getName()).setTranslation(n.getTranslation()).setRotation(n.getRotation()).setScale(n.getScale()); map.set(n, c); }
  for (const [n, c] of map) for (const ch of n.listChildren()) if (map.has(ch)) c.addChild(map.get(ch));
  const arm = [...map.entries()].find(([n]) => n.getName() === 'Armature')[1]; scene.addChild(arm);
  const skin = doc.createSkin('Hero').setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(new Float32Array(canonIBM)).setBuffer(buffer));
  const srcSkin = src.listSkins()[0]; for (const j of srcSkin.listJoints()) skin.addJoint(map.get(j)); skin.setSkeleton(map.get(srcSkin.listJoints()[0]));
  const img = doc.createTexture('atlas').setImage(atlas).setMimeType('image/jpeg').setURI(key + '.jpg');
  const mat = doc.createMaterial('Hero_' + key).setBaseColorTexture(img).setRoughnessFactor(0.7).setMetallicFactor(0);
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const aP = acc('VEC3', new Float32Array(P)), aN = acc('VEC3', new Float32Array(N)), aUV = acc('VEC2', new Float32Array(UV)), aJ = acc('VEC4', new Uint8Array(J)), aW = acc('VEC4', new Float32Array(Wt)), aPT = acc('SCALAR', new Uint8Array(PT));
  const prim = (ix) => doc.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', base > 65535 ? new Uint32Array(ix) : new Uint16Array(ix)))
    .setAttribute('POSITION', aP).setAttribute('NORMAL', aN).setAttribute('TEXCOORD_0', aUV).setAttribute('JOINTS_0', aJ).setAttribute('WEIGHTS_0', aW).setAttribute('_PART', aPT);
  const mesh = doc.createMesh('Hero').addPrimitive(prim(hiIdx)).addPrimitive(prim(loIdx));
  arm.addChild(doc.createNode('Hero').setMesh(mesh).setSkin(skin));
  await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8, pattern: /^(POSITION|NORMAL|TEXCOORD_0|WEIGHTS_0)$/ }));
  const glb = await io.writeBinary(doc);
  fs.writeFileSync(path.join(OUT, 'hero_' + key + '.glb'), glb);
  console.log(key, 'verts', base, 'hi tris', hiIdx.length / 3, 'lo tris', loIdx.length / 3, 'bytes', glb.length, JSON.stringify(Object.fromEntries(Object.entries(tris).map(([k, v]) => [k, v.map(Math.round)]))));
}
const only = process.argv[3];
for (const [k, d] of Object.entries(OUTFITS)) if (!only || only === k) await build(k, d);
