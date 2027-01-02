// CC0 Quaternius Universal Animation Library 1 + 2 (Standard, in-place) → one small clip file for Aethelgard's heroes:
// only the clips the game plays, rotation channels (+ pelvis translation), no mesh; rotations stored as normalized shorts.
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { resample, dedup, prune } from '@gltf-transform/functions';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const KEEP = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Roll', 'Sitting_Idle_Loop', 'Hit_Chest', 'Death01',
  'Spell_Simple_Shoot', 'Spell_Simple_Idle_Loop', 'Interact', 'PickUp_Table', 'Swim_Fwd_Loop', 'Swim_Idle_Loop', 'Idle_Talking_Loop', 'Pistol_Shoot', 'Sword_Idle', 'Punch_Cross',
  'Idle_Shield_Loop', 'Idle_Shield_Break', 'Sword_Block', 'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C', 'Sword_Dash', 'Consume', 'Yes', 'OverhandThrow', 'Shield_OneShot', 'Melee_Hook'];
const SRC = ['/tmp/ual/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb', '/tmp/ual/Universal Animation Library 2[Standard]/Unreal-Godot/UAL2_Standard.glb'];
const doc = new Document(); const buffer = doc.createBuffer(); const scene = doc.createScene('Scene');
const first = await io.read(SRC[0]); const map = new Map();
for (const n of first.getRoot().listNodes()) { if (n.getMesh()) continue; map.set(n.getName(), doc.createNode(n.getName()).setTranslation(n.getTranslation()).setRotation(n.getRotation()).setScale(n.getScale())); }
for (const n of first.getRoot().listNodes()) { if (n.getMesh()) continue; for (const c of n.listChildren()) if (map.has(c.getName()) && !c.getMesh()) map.get(n.getName()).addChild(map.get(c.getName())); }
for (const n of first.getRoot().listScenes()[0].listChildren()) if (map.has(n.getName())) scene.addChild(map.get(n.getName()));
for (const f of SRC) {
  const d = f === SRC[0] ? first : await io.read(f);
  for (const an of d.getRoot().listAnimations()) {
    if (!KEEP.includes(an.getName()) || doc.getRoot().listAnimations().some((a) => a.getName() === an.getName())) continue;
    const na = doc.createAnimation(an.getName());
    for (const ch of an.listChannels()) {
      const p = ch.getTargetPath(), nm = ch.getTargetNode().getName();
      if (p === 'scale' || p === 'weights' || (p === 'translation' && nm !== 'pelvis') || !map.has(nm)) continue;
      const s = ch.getSampler();
      const inp = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(s.getInput().getArray())).setBuffer(buffer);
      const out = doc.createAccessor().setType(s.getOutput().getType()).setArray(new Float32Array(s.getOutput().getArray())).setBuffer(buffer);
      const ns = doc.createAnimationSampler().setInput(inp).setOutput(out).setInterpolation(s.getInterpolation());
      na.addSampler(ns).addChannel(doc.createAnimationChannel().setTargetNode(map.get(nm)).setTargetPath(p).setSampler(ns));
    }
  }
}
await doc.transform(resample({ tolerance: 0.002 }), dedup(), prune({ keepLeaves: true }));
for (const an of doc.getRoot().listAnimations()) for (const s of an.listSamplers()) { const o = s.getOutput(); if (o.getType() !== 'VEC4' || o.getNormalized() || !(o.getArray() instanceof Float32Array)) continue; const a = o.getArray(); const q = new Int16Array(a.length); for (let i = 0; i < a.length; i++) q[i] = Math.round(Math.max(-1, Math.min(1, a[i])) * 32767); o.setArray(q).setNormalized(true); }
await doc.transform(dedup(), prune({ keepLeaves: true }));
const glb = await io.writeBinary(doc);
fs.writeFileSync(process.argv[2] || '/tmp/heroes/anims-hero.glb', glb);
console.log('clips', doc.getRoot().listAnimations().length, doc.getRoot().listAnimations().map((a) => a.getName()).join(' '), 'bytes', glb.length);
