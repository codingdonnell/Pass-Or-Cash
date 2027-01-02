// Hand-held weapons for Aethelgard's heroes, lifted from the CC0 KayKit Adventurers models (swords, axes, staff, wand,
// knife, crossbow, shield) into one file: one node per weapon, one 512x512 atlas (the four KayKit palettes).
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const M = '/workspace/work/wt-art/aethelgard/assets/models/';
const SRC = { knight: ['1H_Sword', '2H_Sword', 'Round_Shield', 'Badge_Shield'], barbarian: ['1H_Axe', '2H_Axe'], mage: ['2H_Staff', '1H_Wand'], 'rogue-hooded': ['Knife', '1H_Crossbow'] };
const Q = { knight: [0, 0], barbarian: [256, 0], mage: [0, 256], 'rogue-hooded': [256, 256] };
const doc = new Document(); const buffer = doc.createBuffer(); const scene = doc.createScene('Scene');
const comps = [];
const out = {};
for (const [file, names] of Object.entries(SRC)) {
  const d = await io.read(M + file + '.glb'); const r = d.getRoot();
  const tex = r.listTextures()[0]; comps.push({ input: await sharp(Buffer.from(tex.getImage())).resize(256, 256).removeAlpha().toBuffer(), left: Q[file][0], top: Q[file][1] });
  for (const nm of names) {
    const n = r.listNodes().find((x) => x.getName() === nm); const p = n.getMesh().listPrimitives()[0];
    const pa = p.getAttribute('POSITION'), na = p.getAttribute('NORMAL'), ua = p.getAttribute('TEXCOORD_0');
    const P = [], N = [], UV = []; const e = [];
    for (let i = 0; i < pa.getCount(); i++) { pa.getElement(i, e); P.push(e[0], e[1], e[2]); na.getElement(i, e); N.push(e[0], e[1], e[2]); ua.getElement(i, e); UV.push((Q[file][0] + 1 + e[0] * 254) / 512, (Q[file][1] + 1 + e[1] * 254) / 512); }
    const idx = p.getIndices().getArray();
    out[nm] = { P, N, UV, idx: Array.from(idx) };
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], P[i + k]); mx[k] = Math.max(mx[k], P[i + k]); }
    console.log(nm, 'tris', idx.length / 3, 'min', mn.map((v) => v.toFixed(2)).join(','), 'max', mx.map((v) => v.toFixed(2)).join(','));
  }
}
const atlas = await sharp({ create: { width: 512, height: 512, channels: 3, background: { r: 128, g: 128, b: 128 } } }).composite(comps).png().toBuffer();
const img = doc.createTexture('weapons').setImage(atlas).setMimeType('image/png');
const mat = doc.createMaterial('Weapons').setBaseColorTexture(img).setRoughnessFactor(0.5).setMetallicFactor(0.2);
for (const [nm, g] of Object.entries(out)) {
  const acc = (t, a) => doc.createAccessor().setType(t).setArray(a).setBuffer(buffer);
  const prim = doc.createPrimitive().setMaterial(mat).setAttribute('POSITION', acc('VEC3', new Float32Array(g.P))).setAttribute('NORMAL', acc('VEC3', new Float32Array(g.N))).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(g.UV))).setIndices(acc('SCALAR', new Uint16Array(g.idx)));
  scene.addChild(doc.createNode(nm).setMesh(doc.createMesh(nm).addPrimitive(prim)));
}
const glb = await io.writeBinary(doc); fs.writeFileSync(process.argv[2] || '/tmp/heroes/weapons.glb', glb); console.log('bytes', glb.length);
