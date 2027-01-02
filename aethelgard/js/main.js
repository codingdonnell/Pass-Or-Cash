// Aethelgard: Reborn — boot, title, creation, the game loop, world state, events, saving (localStorage + signed-in
// /api/aethelgard/save). Gold and merit are in-game values only.
import * as THREE from 'three';
import { Engine, Ambience, autoQuality, isPhone } from './engine.js';
import { Assets, MODEL_FILES, TEX, TEX_N } from './assets.js';
import { Terrain, WATER } from './terrain.js';
import { World, Colliders } from './world.js';
import { makeHumanoid, makeAnimal, CameraRig, PlayerController } from './actors.js';
import { Input } from './input.js';
import { Combat, Companion, FX, Numbers } from './combat.js';
import { Skills } from './skills.js';
import { UI, PRESETS } from './ui.js';
import { Demon } from './demon.js';

const R = window.AethRules, C = window.AethContent, SY = window.AethSystems, UIK = window.UIKit;
const W = C.WORLD;
const LS_KEY = 'aeth_save_v1';
const params = new URLSearchParams(location.search);
const $ = (s) => document.querySelector(s);

class Game {
  constructor() {
    this.tmpV = new THREE.Vector3(); this.paused = true; this.mode = 'boot'; this.npcs = []; this.trackQuest = null; this.signedIn = false; this.lastServerSave = 0; this.hourAcc = 0; this.weatherT = 3;
    window.Aeth = { ready: false, game: this, errors: [],
      // test / debug hooks (used by the Playwright suite; harmless in play)
      state: () => { const S = this.S, P = this.player; if (!S || !P) return { mode: this.mode }; return { mode: this.mode, name: S.name, skills: S.skills, level: S.level, xp: S.xp, merit: S.merit, rank: R.rankOf(S.merit), gold: S.gold, hp: P.hp, maxHp: P.maxHp, mp: P.mp,
        pos: { x: P.actor.pos.x, y: P.actor.pos.y, z: P.actor.pos.z }, inDungeon: P.inDungeon, quests: S.quests, inv: S.inv.map((i) => i.id + 'x' + i.n), flags: S.flags, world: S.world, demon: S.demon, frames: this.engine.frames, enemies: this.combat.enemies.length, paused: this.paused, dead: P.dead }; },
      debug: {
        teleport: (x, z) => { const P = this.player; P.actor.pos.set(x, this.world.ground(x, z, 500), z); P.actor.vel.set(0, 0, 0); if (this.companion) this.companion.actor.pos.set(x + 2, P.actor.pos.y, z); },
        face: (x, z) => { const P = this.player; this.rig.yaw = Math.atan2(-(x - P.actor.pos.x), -(z - P.actor.pos.z)); P.actor.yaw = this.rig.yaw + Math.PI; },
        give: (id, n = 1) => SY.give(this.S, id, n), gold: (n) => { this.S.gold += n; }, time: (h) => { this.engine.time = h; },
        npc: (id) => { const n = this.npcs.find((x) => x.id === id); return n ? { x: n.actor.pos.x, z: n.actor.pos.z } : null; },
        nearestEnemy: (type) => { const e = this.combat.enemies.filter((x) => x.type === type && !x.dead && x.deathT == null).sort((a, b) => a.pos.distanceTo(this.player.actor.pos) - b.pos.distanceTo(this.player.actor.pos))[0]; return e ? { x: e.pos.x, z: e.pos.z, hp: e.hp, maxHp: e.maxHp, state: e.state } : null; },
        hurtEnemy: (type, frac) => { const e = this.combat.enemies.find((x) => x.type === type && !x.dead && x.deathT == null); if (e) e.hp = e.maxHp * frac; return !!e; },
        interactLabel: () => this.curInteract && this.curInteract.label,
        event: (id) => { const ev = C.EVENTS.find((e) => e.id === id); if (ev) this.runEvent(ev); return !!ev; },
        save: () => this.save(true),
        // Demon Lord arc
        demon: () => this.demon, spawn: (type, x, z, o = {}) => { const e = this.demon.spawn(type, x, z, o); return !!e; },
        // art-pass helper: the five starting looks side by side in front of the player (screenshots)
        lineup: () => { const P = this.player.actor; (this._lineup || []).forEach((a) => this.scene.remove(a.root)); this._lineup = PRESETS.map((p, i) => { const a = makeHumanoid(this, p.model, { height: 1.8 }); const f = this.rig.forward(), r = new THREE.Vector3(-f.z, 0, f.x); a.pos.copy(P.pos).addScaledVector(f, 4).addScaledVector(r, (i - 2) * 1.3); a.pos.y = this.world.ground(a.pos.x, a.pos.z); a.yaw = this.rig.yaw; a.play('Idle'); a.mixer.update(0.3 + i * 0.4); this.scene.add(a.root); a.root.rotation.y = a.yaw; return a; }); P.model.visible = false; return this._lineup.length; },
      } };
  }
  async boot() {
    UIK.init({ key: 'aeth' });
    const splash = this.splash = UIK.mountSplash($('#splash'), { title: 'AETHELGARD', kicker: 'Reborn', label: 'Waking the world',
      tips: ['Three skills from three different paths grant Versatile Reborn: +5% XP and Royal Merit.', 'Tap the shield to dodge; hold it to block.', 'Rank C unlocks the Astral Ascent respec ritual.', 'Your choices decide who rules Lumina.', 'Gift people what they like to grow affinity.', 'Soul Naming binds a weakened beast as your companion.'],
      fine: 'Pretend in-game gold only · no real money' });
    splash.show('Starting the renderer', { lite: true });
    const q = params.get('q') || localStorage.getItem('aeth_quality') || autoQuality();
    const E = this.engine = new Engine($('#gl'), q);
    this.scene = E.scene; this.camera = E.camera;
    this.assets = new Assets(E.renderer);
    const models = Object.keys(MODEL_FILES);
    await this.assets.load(models, [...TEX, ...(E.q.normals ? TEX_N : [])], (f, label) => splash.progress(f * 0.6, label === 'Textures' ? 'Loading PBR textures' : 'Loading models'));
    this.col = new Colliders();
    this.terrain = new Terrain(E, this.assets, this.col);
    for (const [label, f] of this.terrain.build()) { splash.progress(0.6 + f * 0.05 + (label.startsWith('Planting') ? 0.12 : label.startsWith('Streaming') ? 0.06 : 0), label); await new Promise((r) => setTimeout(r, 0)); }
    splash.progress(0.86, 'Raising Lumina');
    await new Promise((r) => setTimeout(r, 0));
    this.world = new World(E, this.assets, this.terrain, this.col); this.world.build();
    this.demon = new Demon(this); this.demon.build();
    splash.progress(0.93, 'Lighting the sky');
    await new Promise((r) => E.loadEnv('/aethelgard/assets/tex/sky_1k.hdr', r));
    this.fx = new FX(this.scene); this.numbers = new Numbers($('#nums'), this.camera);
    this.rig = new CameraRig(this.camera); this.rig.sens = +(localStorage.getItem('aeth_sens') || (isPhone ? 1.1 : 1));
    this.ui = new UI(this); this.input = new Input($('#gl'), $('#hud')); this.input.enabled = false;
    this.ambience = new Ambience();
    addEventListener('pointerdown', () => { this.ambience.start(); if (UIK.muted) this.ambience.setMuted(true); }, { once: true });
    this.combat = new Combat(this); this.skills = new Skills(this);
    splash.progress(0.97, 'Reading your save');
    const save = await this.loadSaves();
    this.localSave = save;
    E.time = 17.6; this.mode = 'title';
    this.terrain.update(new THREE.Vector3(), new THREE.Vector3(), 0);
    splash.hide();
    this.ui.showTitle(save, this.signedIn ? `Signed in as ${this.username} — saves sync to your account.` : 'Playing as a guest — saves stay on this device.');
    this.last = performance.now(); requestAnimationFrame((t) => this.frame(t));
    addEventListener('pagehide', () => this.save(false, true));
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(false, true); });
    window.Aeth.ready = true;
  }
  // ---------------- saves ----------------
  async loadSaves() {
    let local = null; try { local = R.sanitizeSave(JSON.parse(localStorage.getItem(LS_KEY) || 'null')); } catch { local = null; }
    let server = null;
    try {
      const r = await fetch('/api/aethelgard/save', { credentials: 'same-origin', cache: 'no-store' });
      if (r.ok) { const j = await r.json(); this.signedIn = true; this.username = j.username; server = j.save ? R.sanitizeSave(j.save) : null; }
    } catch {}
    if (server && (!local || (server.updatedAt || 0) >= (local.updatedAt || 0))) return server;
    return local;
  }
  hydrate(clean) {
    const base = SY.newState();
    const S = { ...base, ...clean };
    for (const k of ['world', 'rep', 'path', 'guilds', 'household', 'settlement', 'events', 'clock', 'stats', 'demon']) S[k] = { ...base[k], ...(clean[k] || {}) };
    SY.demon(S);
    S.rep.bounty = S.rep.bounty || {}; S.guilds.member = S.guilds.member || []; S.guilds.ranks = S.guilds.ranks || {}; S.stats.kills = S.stats.kills || {};
    S.rel = clean.rel || {}; S.companions = clean.companions || []; S.props = clean.props || []; S.careers = clean.careers || ['adventurer']; S.household.members = S.household.members || []; S.settlement.buildings = S.settlement.buildings || []; S.events.last = S.events.last || {};
    return S;
  }
  async save(force = false, beacon = false) {
    if (!this.S || !this.S.created || this.mode !== 'play') return;
    const S = this.S, P = this.player;
    S.pos = { x: P.actor.pos.x, y: P.actor.pos.y, z: P.actor.pos.z }; S.yaw = this.rig.yaw; S.time = this.engine.time; S.weather = this.engine.weather; S.hp = P.hp; S.mp = P.mp; S.inDungeon = P.inDungeon; S.updatedAt = Date.now();
    try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch {}
    this.saveNote = 'Saved on this device.';
    if (this.signedIn && (force || beacon || Date.now() - this.lastServerSave > 45000)) {
      this.lastServerSave = Date.now();
      try { const r = await fetch('/api/aethelgard/save', { method: 'POST', credentials: 'same-origin', keepalive: beacon, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ save: S }) }); if (r.ok) this.saveNote = 'Saved to your Pass or Cash account.'; } catch {}
    }
  }
  // ---------------- title / creation ----------------
  toTitle() { this.clearPreview(); this.mode = 'title'; this.ui.showTitle(this.localSave); }
  previewPreset(i) {
    this.clearPreview(); const p = PRESETS[i]; const a = makeHumanoid(this, p.model, { height: 1.8 }); if (!a) return;
    a.pos.set(2, this.world.ground(2, 14), 14); a.yaw = 0.35; this.scene.add(a.root); a.play('Idle'); this.preview = a; this.mode = 'create';
    setTimeout(() => { if (this.preview === a) a.playOnce('Cheer', { cb: () => a.play('Idle') }); }, 300);
  }
  clearPreview() { if (this.preview) { this.scene.remove(this.preview.root); this.preview = null; } }
  continueGame() { if (!this.localSave) return; this.startPlay(this.hydrate(this.localSave)); }
  finishAwakening(base, skills, respec) {
    if (respec) { this.S.skills = skills; this.ui.setupSkillButtons(); this.recalcStats(); this.ui.fade('Astral Ascent', `The chamber reshapes your gifts: ${skills.map((id) => R.SKILL[id].name).join(', ')}. ${R.comboBonus(skills).name}.`, 'Respec complete'); this.save(true); return; }
    const S = SY.newState({ name: base.name, preset: base.preset, skills }); S.created = true; S.pos = { x: W.spawn.x, y: W.townHeight, z: W.spawn.z }; S.time = 9;
    this.clearPreview();
    const b = R.comboBonus(skills);
    this.startPlay(S, true);
    this.ui.fade(`${base.name} awakens`, `Light pours from the Awakening Chamber beneath the Guild Hall of Lumina. Your gifts: ${skills.map((id) => R.SKILL[id].name).join(' · ')}.  ${b.name}${b.text ? ': ' + b.text : ''}. Speak with Mira, the guild receptionist.`, 'The Awakening').then(() => this.save(true));
  }
  // ---------------- play ----------------
  startPlay(S, fresh = false) {
    this.S = S; this.mode = 'play'; $('#title').hidden = true; $('#create').hidden = true; $('#awaken').hidden = true;
    const P = this.player = { hp: 100, maxHp: 100, mp: 50, maxMp: 50, dead: false, inDungeon: false, moving: 0 };
    P.actor = makeHumanoid(this, PRESETS[S.preset]?.model || 'knight', { height: 1.8 }); this.scene.add(P.actor.root);
    P.ctrl = new PlayerController(this, P.actor);
    this.recalcStats(); P.hp = fresh ? P.maxHp : Math.min(P.maxHp, S.hp || P.maxHp); P.mp = Math.min(P.maxMp, S.mp ?? P.maxMp); if (P.hp <= 0) P.hp = P.maxHp * 0.5;
    this.engine.time = S.time ?? 9; this.engine.setWeather(S.weather || 'clear');
    const pos = S.pos || { x: W.spawn.x, z: W.spawn.z };
    if (S.inDungeon) { this.enterDungeon(true, pos); }
    else { P.actor.pos.set(pos.x, this.world.ground(pos.x, pos.z), pos.z); }
    this.rig.yaw = S.yaw || 0; P.actor.yaw = this.rig.yaw + Math.PI; this.rig.cur.copy(P.actor.pos).add(new THREE.Vector3(Math.sin(this.rig.yaw) * 6, 3, Math.cos(this.rig.yaw) * 6));
    this.spawnNpcs(); if (!P.inDungeon) this.spawnWorld(); this.refreshCompanion(); this.world.renderSettlement(S); this.refreshFarm();
    if (S.flags.rift_gate_open) this.world.openGate();
    if (S.world.act1) this.demon.startAct2(false); // saves from before Act 2 existed (or injected) pick up Chapter 1
    this.engine.bloodTarget = S.demon?.bm?.active ? 1 : 0; this.engine.blood = this.engine.bloodTarget;
    this.ui.setupSkillButtons(); this.applyEquipment();
    $('#hud').hidden = false; this.input.enabled = true; this.paused = false;
    if (UIK.musicOn && !UIK.muted) UIK.music(false); // ambience instead of the UI kit loop in the open world
    this.autosaveT = 20; window.Aeth.playing = true;
  }
  recalcStats() {
    const S = this.S, P = this.player, st = R.stats(S.level);
    const armor = R.ITEMS[S.equip.armor]?.def || 0;
    P.maxHp = Math.round(st.maxHp + armor * 2); P.maxMp = Math.max(20, st.maxMp - SY.soulManaCost(S)); if (P.ctrl) P.ctrl.stMax = st.maxSt;
    P.hp = Math.min(P.hp, P.maxHp); P.mp = Math.min(P.mp, P.maxMp);
  }
  applyEquipment() { this.recalcStats(); const a = this.player?.actor; if (a && a.setWeapon && a.curWeapon !== (this.S.equip.weapon || null)) { a.curWeapon = this.S.equip.weapon || null; a.setWeapon(a.curWeapon); } }
  pause() { this.paused = true; this.input.enabled = false; this.input.releaseAll(); }
  resume() { if (this.mode !== 'play') return; if (!$('#menu').hidden || !$('#dialog').hidden || !$('#panel').hidden || !$('#fade').hidden || !$('#death').hidden || !$('#awaken').hidden) return; this.paused = false; this.input.enabled = true; }
  banner(text, kind) { this.ui.banner(text, kind); }
  toggleCamera() { this.rig.first = !this.rig.first; this.player.actor.model.visible = !this.rig.first; this.ui.toast(this.rig.first ? 'First person' : 'Third person', 'info'); }
  // ---------------- NPCs ----------------
  spawnNpcs() {
    for (const n of this.npcs) this.scene.remove(n.actor.root); this.npcs = [];
    for (const [id, d] of Object.entries(C.NPCS)) {
      if (!d.spot) continue;
      const a = makeHumanoid(this, d.model, { tint: d.tint, height: 1.8 * (d.scale || 1), look: d.look }); if (!a) continue;
      a.pos.set(d.spot[0], this.world.ground(d.spot[0], d.spot[1]), d.spot[1]); a.yaw = Math.atan2(-d.spot[0], -d.spot[1]); this.scene.add(a.root); a.play('Idle');
      a.mixer.update(Math.random() * 3);
      const col = this.col.circle(d.spot[0], d.spot[1], 0.5, 'npc');
      this.npcs.push({ id, actor: a, col, home: a.pos.clone() });
    }
    this.refreshNpcs();
  }
  refreshNpcs() {
    const S = this.S; const w = S.world;
    for (const n of this.npcs) {
      let vis = true;
      if (n.id === 'dain' && w.control_lumina === 'accord') vis = false;
      if (n.id === 'lysander' && w.act1) vis = false;
      if (n.id === 'envoy') vis = w.act1 === 'sovereign' && !!S.demon?.ch1 && (!S.flags.regent_pact || w.dark_alliance === 'yes');
      if (n.id === 'nell' && S.household.members.some((m) => m.id === 'nell')) { const h = S.household.members.find((m) => m.id === 'nell').house; const p = C.PROPERTIES[h]; if (p) { n.actor.pos.set(p.x + 2, this.world.ground(p.x + 2, p.z + 3), p.z + 3); } }
      for (const m of S.household.members) if (m.id === n.id && m.role === 'spouse') { const p = C.PROPERTIES[m.house]; if (p) n.actor.pos.set(p.x - 2, this.world.ground(p.x - 2, p.z + 3), p.z + 3); }
      if (n.id === 'rhea' && w.control_lumina === 'accord') n.actor.pos.set(46, this.world.ground(46, 4), 4);
      n.actor.root.visible = vis; n.col.dead = !vis; n.col.x = n.actor.pos.x; n.col.z = n.actor.pos.z;
    }
  }
  npcHasQuest(id) {
    const S = this.S; const qs = (q, n) => S.quests[q] && !S.quests[q].done && S.quests[q].stage === n;
    if ((id === 'dain' && (qs('q_a2_crown', 0) || (qs('q_a2_crown', 2) && SY.has(S, 'p_purify')))) || (id === 'iris' && qs('q_a2_crown', 1)) || (id === 'rhea' && (qs('q_a2_accord', 0) || qs('q_a2_accord', 2)))
      || (id === 'envoy' && (qs('q_a2_sovereign', 0) || qs('q_a2_sovereign', 1) || qs('q_a2_sovereign', 2))) || (id === 'mira' && (qs('q_whisper', 0) || qs('q_whisper', 4)))) return true;
    for (const q of Object.keys(S.quests)) { const st = SY.questStep(S, q); if (st && st.type === 'talk' && st.npc === id) return true; }
    if (id === 'mira') return (!S.quests.q_arrival) || (S.quests.q_arrival?.done && !S.quests.q_road) || (S.quests.q_road?.done && !S.quests.q_rift);
    if (id === 'iris') return !S.quests.q_herbs; if (id === 'kael') return !S.quests.q_duel;
    if (S.quests.q_sigil && !S.quests.q_sigil.done) return id === 'dain' || id === 'rhea';
    return false;
  }
  // ---------------- world spawns ----------------
  spawnWorld() {
    const S = this.S, day = S.world.day; this.combat.clear((e) => !e.dungeon);
    const alive = (id) => S.flags['dead_' + id] == null || S.flags['dead_' + id] < day;
    const at = (x, z) => new THREE.Vector3(x, 0, z);
    [[95, -58], [102, -64], [88, -70], [78, -104], [84, -98], [110, -20]].forEach(([x, z], i) => { if (alive('wolf' + i)) this.combat.spawn('wolf', at(x, z), { id: 'wolf' + i }); });
    if (!S.flags.vask_dealt) {
      const r = W.ruin;
      [['bandit', 4, 6], ['bandit', -6, -6], ['archer', 8, -14], ['brute', -8, 8], ['bandit', 14, 4]].forEach(([t, dx, dz], i) => { if (alive('ruin' + i)) this.combat.spawn(t, at(r.x + dx, r.z + dz), { id: 'ruin' + i }); });
      const v = this.combat.spawn('vask', at(r.x, r.z + 2), { id: 'vask' }); v.pact = true;
    }
    [[-150, 40], [-142, 48], [-160, 30]].forEach(([x, z], i) => this.combat.spawn('stag', at(x, z), { id: 'stag' + i }));
    [[150, 160], [205, 150]].forEach(([x, z], i) => this.combat.spawn('fox', at(x, z), { id: 'fox' + i }));
    [[288, -262], [314, -266]].forEach(([x, z], i) => { if (alive('spider' + i)) this.combat.spawn('spider', at(x, z), { id: 'spider' + i }); });
    // town guards follow who controls Lumina
    const gtype = S.world.control_lumina === 'accord' ? 'raider' : 'royal', gname = S.world.control_lumina === 'accord' ? 'Accord Sentry' : 'Lumina Guard';
    for (const [x, z] of [[W.town.r + 4, -9], [-W.town.r - 4, 9]]) { const g = this.combat.spawn(gtype, at(x, z), { name: gname }); g.guard = true; }
    if (S.world.highmarch_claimed && !S.settlement.buildings.some((b) => b.key === 'tower')) [[W.highmarch.x + 30, W.highmarch.z + 20], [W.highmarch.x + 36, W.highmarch.z + 14]].forEach(([x, z]) => this.combat.spawn('bandit', at(x, z), { name: 'Claim Jumper' }));
    this.demon.spawnWorld();
  }
  // ---------------- companions ----------------
  refreshCompanion() {
    if (this.companion) { this.companion.remove(); this.companion = null; }
    if (this.horse && !this.player.ctrl.mounted) { this.horse.remove(); this.horse = null; }
    const S = this.S; const c = S.companions.find((x) => x.active && x.home === 'party' && !C.SPECIES[x.species].mount);
    if (c && !this.player.inDungeon) this.companion = new Companion(this, c);
    $('.ctl.mount').hidden = !S.companions.some((x) => C.SPECIES[x.species].mount);
    this.recalcStats();
  }
  toggleMount() {
    const S = this.S, P = this.player; const h = S.companions.find((x) => C.SPECIES[x.species].mount);
    if (!h) { this.ui.toast('You have no mount. Osric at the west stables sells horses.', 'info'); return; }
    if (P.inDungeon) return;
    if (P.ctrl.mounted) { P.ctrl.mounted = null; P.actor.model.position.y = P.actor.model.userData.y0 ?? P.actor.model.position.y; P.actor.cancelOnce(); this.horse.remove(); this.horse = null; this.ui.toast('Dismounted', 'info'); return; }
    this.horse = new Companion(this, h); this.horse.actor.pos.copy(P.actor.pos); P.ctrl.mounted = this.horse.actor;
    P.actor.model.userData.y0 = P.actor.model.position.y; P.actor.model.position.y += 1.05; this.ui.toast(`Riding ${h.name}`, 'gold'); UIK.sfx('whoosh');
  }
  // ---------------- dungeon ----------------
  enterDungeon(fromSave = false, pos) {
    const P = this.player; P.inDungeon = true; if (P.ctrl.mounted) this.toggleMount();
    this.world.setDungeon(true); this.terrain.setHidden(true); this.engine.setIndoor(true, { fog: 0x120820, density: 0.028 });
    const sp = fromSave && pos ? new THREE.Vector3(pos.x, pos.y, pos.z) : this.world.dungeonSpawn.clone();
    P.actor.pos.copy(sp); P.actor.pos.y = this.world.ground(sp.x, sp.z, 5); this.rig.yaw = 0;
    this.combat.clear(); for (const e of this.combat.bags) e.mesh.parent?.remove(e.mesh); this.combat.bags = [];
    if (this.companion) { this.companion.remove(); this.companion = null; }
    const S = this.S, hs = this.world.hallSpots;
    const sp2 = (t, v, o = {}) => { const e = this.combat.spawn(t, v.clone(), { dungeon: true, ...o }); e.dungeon = true; return e; };
    sp2('minion', hs[0]); sp2('minion', hs[1]); sp2('wraith', hs[4]);
    if (!S.flags.dead_captain) { sp2('captain', hs[2], { id: 'captain' }); sp2('wraith', hs[2].clone().add(new THREE.Vector3(3, 0, 2))); }
    if (!S.flags.warden_dead) { this.boss = sp2('warden', this.world.arenaCenter, { id: 'warden' }); }
    this.world.cache.visible = false;
    if (!fromSave) { const res = SY.progress(S, { reach: 'rift' }); this.onQuestResults(res); this.banner('The Astral Rift', 'bad'); }
    this.save();
  }
  exitDungeon() {
    const P = this.player; P.inDungeon = false; this.world.setDungeon(false); this.terrain.setHidden(false); this.engine.setIndoor(false);
    P.actor.pos.set(W.rift.x, 0, W.rift.z + 8); P.actor.pos.y = this.world.ground(P.actor.pos.x, P.actor.pos.z); this.rig.yaw = 0;
    this.combat.clear(); this.spawnWorld(); this.refreshCompanion(); this.save();
  }
  revealHidden(on) { this.revealed = on; if (this.world.cache) this.world.cache.visible = on && !this.S.flags.opened_rift_cache; if (on && this.player.inDungeon) this.ui.toast('A hidden rift cache shimmers nearby…', 'gold'); }
  // ---------------- interaction ----------------
  findInteract() {
    const P = this.player, p = P.actor.pos; let best = null, bd = 1e9;
    for (const n of this.npcs) { if (!n.actor.root.visible || P.inDungeon) continue; const d = n.actor.pos.distanceTo(p); if (d < 2.8 && d < bd) { bd = d; best = { kind: 'npc', id: n.id, label: 'Talk · ' + C.NPCS[n.id].name.split(' ')[0] }; } }
    for (const it of this.world.interact) {
      if (!!it.dungeon !== P.inDungeon) continue; if (it.hidden && !this.revealed) continue;
      const d = Math.hypot(it.x - p.x, it.z - p.z); if (d < it.r && d < bd) { bd = d; best = it; }
    }
    if (this.caravan && this.caravan.pos.distanceTo(p) < 4) best = { kind: 'caravan', label: 'Trade · Caravan' };
    for (const e of this.combat.enemies) if (e.yielded && e.type === 'vask' && e.pos.distanceTo(p) < 3) best = { kind: 'npc', id: 'vask', label: 'Talk · Vask' };
    if (!P.inDungeon) { const t = this.demon.findInteract(p, best ? bd : 1e9); if (t) best = t; }
    return best;
  }
  interact(it) {
    const S = this.S, P = this.player;
    if (!it) return;
    UIK.sfx('tap');
    switch (it.kind) {
      case 'npc': { const n = this.npcs.find((x) => x.id === it.id); if (n) { n.actor.yaw = Math.atan2(P.actor.pos.x - n.actor.pos.x, P.actor.pos.z - n.actor.pos.z); n.actor.playOnce('Interact', { cb: () => n.actor.play('Idle') }); } this.ui.openDialogue(it.id); break; }
      case 'chest': this.openChest(it); break;
      case 'portal': if (it.to === 'dungeon') this.enterDungeon(); else this.exitDungeon(); break;
      case 'door': if (S.flags.rift_gate_open) break; if (!SY.has(S, it.lock)) { this.ui.toast(`Sealed. It needs the ${R.ITEMS[it.lock].name}.`, 'bad'); break; } S.flags.rift_gate_open = true; this.world.openGate(); this.fx.burst(new THREE.Vector3(it.x, 2, it.z), 0x9b6bff, 50, 6, 0.6); this.banner('The rift seal shatters.', 'gold'); this.onQuestResults(SY.progress(S, { flag: 'rift_gate_open' })); break;
      case 'house': this.ui.house(it.prop); break;
      case 'board': this.ui.board(); break;
      case 'altar': this.ui.altar(); break;
      case 'forge': if (S.guilds.member.includes('smiths')) this.ui.forge(); else this.ui.toast("Join the Smiths' Guild first (talk to Borin)", 'info'); break;
      case 'stall': if (S.props.includes('stall_corner')) this.ui.business(); else this.ui.toast('Tobin sells this stall (250 gold).', 'info'); break;
      case 'plot': if (S.props.includes('plot_wren')) this.ui.farm(); else this.ui.toast('Rent this plot from Wren (60 gold).', 'info'); break;
      case 'settlement': this.ui.settlement(); break;
      case 'caravan': this.ui.shop('market', null); break;
      case 'lore': this.demon.readLore(it); break;
      case 'shrine': this.demon.shrine(it); break;
      case 'tame': this.demon.tame(it.e); break;
    }
  }
  openChest(it) {
    const S = this.S;
    if (S.flags['opened_' + it.id]) { this.ui.toast('Empty.', 'info'); return; }
    if (it.lock === 'lockpick') {
      if (!SY.has(S, 'lockpick')) { this.ui.toast('Locked. You need a lockpick (Tobin sells them).', 'bad'); return; }
      const skill = S.guilds.member.includes('thieves') || S.skills.includes('pilfer') ? 0.85 : 0.6;
      if (Math.random() > skill) { SY.take(S, 'lockpick'); this.ui.toast('The lockpick snaps!', 'bad'); UIK.sfx('error'); return; }
      const seen = this.npcs.some((n) => ['dain', 'kael'].includes(n.id) && n.actor.root.visible && n.actor.pos.distanceTo(this.player.actor.pos) < 22) || this.combat.enemies.some((e) => e.guard && e.pos.distanceTo(this.player.actor.pos) < 20);
      if (it.crime && seen) { SY.crime(S, it.owner, it.crime, -6); this.banner(`Thief! A guard saw you. Bounty +${it.crime}.`, 'bad'); }
    } else if (it.lock && !SY.has(S, it.lock)) { this.ui.toast(`Locked. It needs the ${R.ITEMS[it.lock].name}.`, 'bad'); return; }
    S.flags['opened_' + it.id] = true; const items = [];
    for (const l of it.loot) { if (l.startsWith('gold:')) { const n = +l.slice(5); S.gold += n; items.push({ icon: '🪙', label: n + ' gold' }); } else if (SY.give(S, l)) items.push({ icon: R.ITEMS[l].icon, label: R.ITEMS[l].name, rarity: R.ITEMS[l].rarity }); }
    const ch = this.world.chests?.[it.id]; if (ch) ch.rotation.x = -0.25;
    UIK.sfx('loot'); this.ui.lootToast(items);
    if (it.id === 'trial_chest' && S.flags.thief_trial && !S.guilds.member.includes('thieves')) { SY.applyEffects(S, 'join:thieves|karma-3|aff:sable+10'); this.banner('Sable nods from the shadows: you are Quiet Coin now.', 'gold'); }
    if (it.id === 'trial_chest') SY.addRep(S, { karma: -3 });
    this.save();
  }
  handleActions(actions, npcId) {
    let opened = false; const S = this.S;
    for (const a of actions) {
      if (a.type === 'open') {
        const [what, arg] = a.what.split(':'); opened = true;
        if (what === 'shop') this.ui.shop(arg, npcId); else if (what === 'guild') { $('#dialog').hidden = true; this.ui.openMenu('guild'); } else if (what === 'forge') this.ui.forge(); else if (what === 'business') this.ui.business(); else if (what === 'farm') this.ui.farm(); else if (what === 'recruits') this.ui.recruits(); else opened = false;
      } else if (a.type === 'duel') { $('#dialog').hidden = true; this.startDuel(a.npc); opened = true; }
      else if (a.type === 'rest') { $('#dialog').hidden = true; this.sleep('You rest at the Gilded Lantern.'); opened = true; }
      else if (a.type === 'name-companion') { const c = S.companions.find((x) => x.id === a.id); this.ui.askName(c); this.refreshCompanion(); }
      else if (a.type === 'ending') { $('#dialog').hidden = true; this.playEnding(a.id); opened = true; }
      else if (a.type === 'alliance') { this.demon.renderAlliance(); this.refreshCompanion(); }
      else if (a.type === 'fade') { $('#dialog').hidden = true; this.ui.fade(a.text, '', 'Family'); opened = true; this.refreshNpcs(); }
    }
    return opened;
  }
  startDuel(npcId) {
    const S = this.S; if (S.gold < 20) { this.ui.toast('The wager is 20 gold', 'bad'); return; }
    SY.startQuest(S, 'q_duel');
    const n = this.npcs.find((x) => x.id === npcId); const pos = n ? n.actor.pos.clone() : this.player.actor.pos.clone().add(new THREE.Vector3(3, 0, 0));
    if (n) n.actor.root.visible = false;
    const e = this.combat.spawn('royal', pos, { name: C.NPCS[npcId].name + ' (duel)', tint: C.NPCS[npcId].tint }); e.pact = true; e.duelNpc = npcId; e.faction = null; e.state = 'chase';
    this.duel = { npc: npcId, enemy: e }; this.resume(); this.banner(`Binding Pact duel with ${C.NPCS[npcId].name}! Wager: 20 gold. Non-lethal.`, 'gold');
  }
  endDuel() { const d = this.duel; if (!d) return; this.duel = null; d.enemy.deathT = 0.01; d.enemy.remove(); d.enemy.dead = true; this.refreshNpcs(); const n = this.npcs.find((x) => x.id === d.npc); if (n) n.actor.root.visible = true; }
  onDuelWon(e) { const S = this.S; S.gold += 20; SY.changeAff(S, e.duelNpc, 8); SY.addRep(S, { fame: 3 }); this.onQuestResults(SY.applyEffects(S, 'flag:kael_beaten').results); this.banner('You win the duel! +20 gold, +fame', 'gold'); setTimeout(() => this.endDuel(), 1500); }
  onDuelLost() { const S = this.S, d = this.duel; S.gold = Math.max(0, S.gold - 20); SY.changeAff(S, d.npc, 3); this.banner(`${C.NPCS[d.npc].name} wins the duel. You pay 20 gold.`, 'bad'); this.endDuel(); }
  async playEnding(id) {
    const e = C.ACT1_ENDINGS[id]; this.refreshNpcs(); this.spawnWorld(); this.world.renderSettlement(this.S);
    await this.ui.fade(e.title, e.text, 'End of Act 1');
    this.ui.celebrate('ACT 1 COMPLETE', e.title);
    setTimeout(() => { if (this.mode === 'play') { this.demon.startAct2(true); this.save(true); } }, 2600); this.save(true);
  }
  // ---------------- quests / progression callbacks ----------------
  onQuestResults(res) {
    for (const r of res || []) {
      if (r.advanced) { const st = SY.questStep(this.S, r.advanced); if (st) this.ui.toast('◆ ' + st.text, 'info'); }
      else if (r.name) {
        const items = [{ icon: '🪙', label: r.gold + ' gold' }]; if (r.xp) items.push({ icon: '✨', label: r.xp + ' XP' }); if (r.merit) items.push({ icon: '⚜️', label: r.merit + ' Royal Merit' }); if (r.item) items.push({ icon: R.ITEMS[r.item].icon, label: R.ITEMS[r.item].name, rarity: R.ITEMS[r.item].rarity });
        this.input.releaseAll(); UIK.reward({ title: 'Quest complete', text: r.name, items });
        if (r.levels) this.onLevelUp(r.levels);
        if (r.id === 'q_rift') SY.startQuest(this.S, 'q_sigil');
      }
    }
    this.demon?.onQuestResults(res);
    this.checkRank(); this.recalcStats();
  }
  checkRank() { const r = R.rankOf(this.S.merit); if (this.lastRank && r !== this.lastRank) { this.ui.celebrate(`RANK ${r}`, r === 'C' ? 'The Astral Ascent respec ritual is unlocked' : 'Adventurers\' Guild'); } this.lastRank = r; }
  onLevelUp(n) { this.recalcStats(); this.player.hp = this.player.maxHp; this.player.mp = this.player.maxMp; this.ui.celebrate('LEVEL UP', `Level ${this.S.level}`); UIK.sfx('levelup'); UIK.haptic('levelup'); }
  onBossDefeated() { this.S.flags.warden_dead = true; this.banner('The Hollow Warden is destroyed!', 'gold'); this.rig.shake = 1.5; this.demon.onWardenDefeated(); this.save(true); }
  onBossAggro(e) { this.banner(`${e.name} awakens!`, 'bad'); this.ui.focusEnemy(e); }
  onSigil() { this.banner('You hold the Aethel Sigil. Bring it back to Lumina.', 'gold'); setTimeout(() => this.demon.onSigil(), 1200); }
  onCompanionEvolved(comp, r) { this.banner(`${comp.data.name} evolves into a ${r.name}!`, 'gold'); this.recalcStats(); this.refreshCompanion(); }
  questTarget() {
    const S = this.S; if (!S) return null; const ids = Object.keys(S.quests).filter((id) => SY.questActive(S, id)); const id = ids.includes(this.trackQuest) ? this.trackQuest : ids[0];
    const poiXY = (pid) => { const p = C.POIS.find((x) => x.id === pid); return p ? { x: p.x, z: p.z } : null; };
    if (!id) { if (!S.quests.q_arrival) return { x: C.NPCS.mira.spot[0], z: C.NPCS.mira.spot[1] }; return null; }
    const st = SY.questStep(S, id);
    if (id === 'q_sigil') return { x: C.NPCS.dain.spot[0], z: C.NPCS.dain.spot[1] };
    if (this.player?.inDungeon) { if (st.type === 'flag') return this.world.interact.find((i) => i.id === 'rift_gate'); if (st.type === 'boss') return this.world.arenaCenter; if (st.type === 'talk') return this.world.interact.find((i) => i.id === 'rift_exit'); }
    if (st.type === 'talk') { const n = this.npcs.find((x) => x.id === st.npc); return n ? { x: n.actor.pos.x, z: n.actor.pos.z } : null; }
    if (st.type === 'item') return poiXY('whisperwood');
    if (st.poi) return poiXY(st.poi);
    if (id === 'q_rift') return poiXY('rift');
    if (id === 'q_duel') return { x: C.NPCS.kael.spot[0], z: C.NPCS.kael.spot[1] };
    if (C.QUESTS[id].act === 2) { const npc = id === 'q_a2_crown' ? 'dain' : C.QUESTS[id].giver; const n = this.npcs.find((x) => x.id === npc); if (n) return { x: n.actor.pos.x, z: n.actor.pos.z }; }
    return null;
  }
  // ---------------- death ----------------
  onPlayerDeath(src) {
    const P = this.player; if (P.dead) return; P.dead = true; P.hp = 0; P.actor.cancelOnce(); P.actor.playOnce('Death_A', { hold: true }); this.input.releaseAll(); this.input.enabled = false;
    const echo = this.S.skills.includes('deathecho') && (P.inDungeon || !this.companion);
    if (echo) {
      const h = this.combat.lastHits[this.combat.lastHits.length - 1]; this.deathEcho = { t: 2.8, at: h ? h.at : P.actor.pos.clone() };
      this.banner('Death Echo: replaying the fatal strike…', 'bad');
      setTimeout(() => this.ui.death(`Death Echo — ${h ? `${h.by} struck for ${h.dmg}. ${h.by.includes('Warden') ? 'Watch for the red circles: the slam lands a second after it appears.' : 'Block when it winds up, or dodge through the swing.'}` : ''}`), 2900);
    } else setTimeout(() => this.ui.death(''), 1400);
  }
  respawn() {
    const P = this.player, S = this.S; $('#death').hidden = true; P.dead = false; P.hp = P.maxHp; P.mp = P.maxMp; P.ctrl.st = P.ctrl.stMax; this.deathEcho = null;
    const lost = Math.floor(S.gold * 0.1); S.gold -= lost; if (lost) this.ui.toast(`You lost ${lost} gold`, 'bad');
    if (this.duel) this.endDuel();
    if (P.inDungeon) { P.actor.pos.copy(this.world.dungeonSpawn); P.actor.pos.y = this.world.ground(P.actor.pos.x, P.actor.pos.z, 5); }
    else { P.actor.pos.set(W.spawn.x, 0, W.spawn.z); P.actor.pos.y = this.world.ground(W.spawn.x, W.spawn.z); }
    P.actor.cancelOnce(); P.actor.play('Idle', { force: true }); this.input.enabled = true; this.paused = false; this.skills.lastStandUsed = false;
  }
  fallDamage(v) { if (v < 15) return; const d = Math.round((v - 15) * 5); this.combat.hitPlayer(d, { name: 'The fall' }); }
  useItem(id) {
    const S = this.S, P = this.player, it = R.ITEMS[id]; if (!SY.has(S, id)) return;
    // feeding gentle creatures tames them
    if (id === 'p_ration') { const beast = this.combat.nearestEnemy(P.actor.pos, 5, false, (e) => e.def.passive && ['fox', 'stag'].includes(e.def.beast)); if (beast) { SY.take(S, id); const c = SY.feed(S, beast.def.beast); if (c) { beast.deathT = 0.01; beast.remove(); beast.dead = true; SY.setActive(S, c.id); this.refreshCompanion(); this.ui.askName(c); this.banner(`The ${beast.name} trusts you now!`, 'gold'); } else this.ui.toast(`The ${beast.name} eats from your hand (${S.flags['tame_' + beast.def.beast]}/3)`, 'info'); return; } }
    if (id === 'p_purify') { this.demon.useDew(); return; }
    if (it.heal) { SY.take(S, id); P.hp = Math.min(P.maxHp, P.hp + P.maxHp * it.heal); this.numbers.add(P.actor.pos.clone().setY(P.actor.pos.y + 2), '+' + Math.round(P.maxHp * it.heal), 'heal'); UIK.sfx('heal'); }
    else if (it.mana) { SY.take(S, id); P.mp = Math.min(P.maxMp, P.mp + P.maxMp * it.mana); UIK.sfx('heal'); }
  }
  sleep(text = 'You sleep until morning.') {
    const S = this.S, P = this.player; const from = this.engine.time; const to = 7; const hours = (to - from + 24) % 24 || 24;
    this.advanceHours(hours); this.engine.time = to; P.hp = P.maxHp; P.mp = P.maxMp;
    this.ui.fade('Morning', text + ` (${Math.round(hours)} hours pass)`, `Day ${S.world.day}`); this.save(true);
  }
  fastTravel(p) {
    const P = this.player; const from = P.actor.pos.clone(); const d = Math.hypot(p.x - from.x, p.z - from.z);
    this.advanceHours(Math.max(0.5, d / 120)); const x = p.x + 6, z = p.z + 6;
    P.actor.pos.set(x, this.world.ground(x, z), z); P.actor.vel.set(0, 0, 0); if (P.ctrl.mounted) this.horse.actor.pos.copy(P.actor.pos);
    if (this.companion) this.companion.actor.pos.set(x - 2, P.actor.pos.y, z - 2);
    this.ui.toast(`Travelled to ${p.name} (${Math.max(1, Math.round(d / 120))} h)`, 'info'); this.save();
  }
  advanceHours(h) {
    const S = this.S; const whole = Math.floor(h); let t = this.engine.time;
    for (let i = 0; i < whole; i++) { t += 1; S.clock.hours += 1; if (t >= 24) { t -= 24; this.onNewDay(); } this.hourTick(true); }
    this.engine.time = t;
  }
  onNewDay() {
    const r = SY.newDay(this.S);
    if (r.wages) this.ui.toast(`Guard wages: +${r.wages} gold`, 'gold');
    for (const b of r.born) this.ui.fade('A new life', `${b.name} is born into your household. (Fade to black.) Welcome, little one.`, 'Family');
    if (!this.player.inDungeon) this.spawnWorld();
  }
  // one in-game hour passed: events, shop sales, guild jobs
  hourTick(silent = false) {
    const S = this.S, P = this.player;
    const nearStall = !P.inDungeon && Math.hypot(P.actor.pos.x + 16, P.actor.pos.z - 12) < 30;
    const sold = SY.simulateShop(S, 1, { present: nearStall, seed: S.clock.hours * 31 + 7 }); if (sold.length && !silent) this.ui.toast(`Your stall sold ${sold.length} item${sold.length > 1 ? 's' : ''}`, 'gold');
    for (const j of SY.resolveJobs(S, S.clock.hours * 13 + 1)) this.ui.toast(`Guild job "${j.job}": ${j.win ? 'success, +' + j.gold + ' gold' : 'failed'}`, j.win ? 'gold' : 'bad');
    if (silent || P.inDungeon || this.paused) return;
    const inTown = Math.hypot(P.actor.pos.x, P.actor.pos.z) < 70;
    const ev = SY.directEvents(S, { where: inTown ? 'town' : 'wild', night: this.engine.night > 0.5, seed: (S.clock.hours * 7919) ^ (Date.now() & 0xffff) });
    if (ev) this.runEvent(ev); else this.demon.hourTick(inTown);
  }
  runEvent(ev) {
    const S = this.S, P = this.player; const p = P.actor.pos; const ahead = (d) => { const f = this.rig.forward(); const v = new THREE.Vector3(p.x + f.x * d, 0, p.z + f.z * d); return v; };
    this.banner(ev.text, ev.size === 'large' ? 'gold' : 'info');
    const around = (n, type, d = 22, o = {}) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28; const e = this.combat.spawn(type, new THREE.Vector3(p.x + Math.cos(a) * d, 0, p.z + Math.sin(a) * d), o); e.state = 'chase'; e.event = true; } };
    switch (ev.id) {
      case 'caravan': { const v = ahead(18); const cart = this.world.place('Cart', v.x, v.z, { fit: 3.5, collide: null }); this.caravan = { pos: v, mesh: cart, until: S.clock.hours + 3 }; break; }
      case 'ambush': around(2, 'bandit'); around(1, 'archer', 26); break;
      case 'theft': { const lost = Math.min(30, Math.floor(S.gold * 0.1)); S.gold -= lost; const t = this.combat.spawn('bandit', ahead(8), { name: 'Pickpocket' }); t.state = 'flee'; t.fleeT = 20; t.stolen = lost; t.def = { ...t.def, drops: [['gold', 1, lost, lost]], flee: 1 }; this.ui.toast(`A pickpocket took ${lost} gold — catch them!`, 'bad'); break; }
      case 'festival': S.flags.festival = true; for (let i = 0; i < 8; i++) setTimeout(() => this.fx.burst(new THREE.Vector3((Math.random() - 0.5) * 60, W.townHeight + 20 + Math.random() * 10, (Math.random() - 0.5) * 60), [0xff7ad9, 0x59d6ff, 0xffd36b][i % 3], 60, 9, 0.7, 1.4, 0.2), i * 700); break;
      case 'wedding': SY.addRep(S, { fame: 1 }); for (const n of ['elsa', 'tobin', 'iris']) SY.changeAff(S, n, 2); this.fx.burst(new THREE.Vector3(0, W.townHeight + 3, 0), 0xffb3d9, 50, 4, 0.5, 1.2); break;
      case 'migration': { const v = ahead(30); for (let i = 0; i < 5; i++) { const e = this.combat.spawn('stag', v.clone().add(new THREE.Vector3(i * 3, 0, i * 2))); e.state = 'flee'; e.fleeT = 6; } break; }
      case 'incursion': this.fx.ring(ahead(20).setY(this.world.ground(ahead(20).x, ahead(20).z)), 6, 0x9b6bff, 2); around(2, 'minion', 18); around(1, 'wraith', 22); break;
      case 'plague': if (!S.quests.q_herbs) { SY.startQuest(S, 'q_herbs'); this.ui.toast('New quest: Fever in the Lanes', 'gold'); } break;
      case 'dragon': this.dragonFlyover(); break;
      case 'accord_raid': around(3, 'raider', 24); break;
      case 'royal_patrol': around(3, 'royal', 24); break;
      case 'bloodmoon': this.demon.startBloodMoon(); break;
      case 'herald_hunt': this.demon.heraldHunt(); break;
      case 'corrupted_pack': this.demon.corruptedPack(); break;
      case 'nemesis': { const id = SY.nemeses(S)[0]; around(1, 'nemesis', 20, { name: C.NPCS[id]?.name ? `${C.NPCS[id].name}'s hired blade` : 'Nemesis' }); break; }
    }
  }
  dragonFlyover() {
    // the Rift-born drake: Quaternius "Dragon" (CC0) flying over, with a procedural fallback
    const p = this.player.actor.pos; let g, mixer = null;
    const drake = makeAnimal(this, 'Dragon', { height: 7, tint: '#3a1030', glow: 0x400818 });
    if (drake) { g = drake.root; drake.play('Dragon_Flying', { speed: 0.8 }); mixer = drake; }
    else {
      g = new THREE.Group(); const mat = new THREE.MeshStandardMaterial({ color: 0x1a1020, roughness: 0.6, emissive: 0x300010 });
      g.add(new THREE.Mesh(new THREE.ConeGeometry(2.2, 18, 8).rotateX(Math.PI / 2), mat));
    }
    g.scale.multiplyScalar(drake ? 2.2 : 1);
    g.position.set(p.x - 300, 110, p.z - 120); this.scene.add(g); let t = 0; this.rig.shake = 0.8;
    const fly = (dt) => { t += dt; g.position.x += 60 * dt; g.position.z += 20 * dt; if (drake) { drake.yaw = Math.atan2(60, 20); drake.update(dt); } else g.lookAt(g.position.x + 60, g.position.y, g.position.z + 20); if (t > 10) { this.scene.remove(g); return false; } return true; };
    this.world.anim.push((dt) => { if (g.parent) fly(dt); });
  }
  mapImage() { if (!this._map) this._map = this.terrain.mapImage(256); const c = document.createElement('canvas'); c.width = c.height = 256; c.getContext('2d').drawImage(this._map, 0, 0); return c; }
  refreshFarm() { const f = this.S.farm; const m = this.world.plotMesh; if (!m) return; m.material.color.set(f?.crop ? (SY.farmReady(this.S) ? 0xc8b040 : 0x4a7a2a) : 0x5a3c22); }
  // ---------------- loop ----------------
  frame(t) {
    requestAnimationFrame((tt) => this.frame(tt));
    const dt = Math.min(0.05, (t - this.last) / 1000); this.last = t;
    try { this.tick(dt, t / 1000); } catch (e) { console.error(e); window.Aeth.errors.push(String(e && e.stack || e)); }
  }
  tick(dt, t) {
    const E = this.engine;
    if (this.mode !== 'play') { // title / creation camera
      const a = t * 0.05; let focus;
      if (this.preview) { const p = this.preview.pos; focus = new THREE.Vector3(p.x, p.y + 1.1, p.z); this.camera.position.set(p.x + Math.sin(0.35) * 4, p.y + 1.7, p.z + Math.cos(0.35) * 4); this.camera.lookAt(focus); this.preview.update(dt); }
      else { focus = new THREE.Vector3(0, W.townHeight + 4, 0); this.camera.position.set(Math.cos(a) * 85, W.townHeight + 38, Math.sin(a) * 85); this.camera.lookAt(focus); }
      E.time = this.preview ? 17.2 : 17.6; E.updateSky(dt, this.camera.position); E.sky.position.copy(this.camera.position); E.updateWeather(dt, this.camera.position);
      if (this.terrain.vegFadeU) this.terrain.vegFadeU.vfOn.value = 0;
      this.terrain.update(focus, this.camera.position, dt); this.world.update(dt, t, E.night || 0);
      E.render(); return;
    }
    const P = this.player, S = this.S;
    const inp = this.input.poll();
    if (!this.paused && !P.dead) {
      this.rig.look(inp.lookDX, inp.lookDY);
      if (inp.zoom) this.rig.dist = Math.max(2.5, Math.min(9, this.rig.dist + inp.zoom * 0.6));
      for (const a of this.input.take()) this.action(a, inp);
      if (this.input.attackHeld && this.combat.swingT <= 0) this.combat.swing();
    } else this.input.take();
    const busy = this.paused || P.dead || !!(P.actor.once && /Attack|Spellcast|Use_Item|PickUp|Hit_A|Block_Hit/.test(P.actor.cur?.getClip().name || ''));
    P.ctrl.update(this.paused ? 0 : dt, this.paused || P.dead ? { move: { x: 0, y: 0 }, block: false } : inp, busy);
    if (P.ctrl.iframes > 0) P.ctrl.iframes -= dt;
    P.moving = Math.hypot(P.actor.vel.x, P.actor.vel.z); P.actor.update(dt);
    // mana regen
    if (!this.skills.exhausted || this.skills.exhausted <= 0) P.mp = Math.min(P.maxMp, P.mp + dt * (2.2 + S.level * 0.1) * (S.skills.includes('riftattune') ? 2 : 1));
    if (!this.combat.encounter) P.hp = Math.min(P.maxHp, P.hp + dt * 0.8);
    // camera (death echo overrides)
    if (this.deathEcho && this.deathEcho.t > 0) { this.deathEcho.t -= dt; const at = this.deathEcho.at; const k = this.deathEcho.t; this.camera.position.set(at.x + Math.cos(k) * 6, at.y + 3, at.z + Math.sin(k) * 6); this.camera.lookAt(P.actor.pos.x, P.actor.pos.y + 1, P.actor.pos.z); }
    else this.rig.update(dt, P.actor.pos, (x, z) => this.world.ground(x, z, P.actor.pos.y + 4), P.ctrl.mounted ? 2.6 : 1.55, (a, b) => this.col.firstHit(a, b));
    // world sim (time passes even while a menu is open; combat does not)
    const simDt = this.paused ? 0 : dt;
    const prevT = E.time; E.updateSky(simDt, P.actor.pos); E.sky.position.copy(this.camera.position);
    if (!this.paused) { this.hourAcc += simDt * E.daySpeed; S.clock.hours += simDt * E.daySpeed; if (E.time < prevT) this.onNewDay(); if (this.hourAcc >= 1) { this.hourAcc -= 1; this.hourTick(); this.weatherT -= 1; if (this.weatherT <= 0) { this.weatherT = 2 + Math.random() * 4; E.setWeather(Math.random() < 0.3 ? 'rain' : 'clear'); } if (this.caravan && S.clock.hours > this.caravan.until) { this.caravan.mesh.parent?.remove(this.caravan.mesh); this.caravan = null; } } }
    E.updateWeather(dt, P.actor.pos);
    if (this.terrain.vegFadeU) this.terrain.vegFadeU.vfOn.value = 1; this.terrain.fadeHeadH = P.ctrl.mounted ? 2.6 : 1.55;
    this.terrain.update(P.actor.pos, this.camera.position, dt);
    if (!this.paused) { this.combat.update(dt); this.skills.update(dt); this.demon.update(dt); if (this.companion) this.companion.update(dt); if (this.horse && !P.ctrl.mounted) this.horse.update(dt); if (this.horse && P.ctrl.mounted) this.horse.actor.update(dt); }
    for (const n of this.npcs) { if (!n.actor.root.visible) continue; const d = n.actor.pos.distanceTo(P.actor.pos); n.actor.model.visible = d < 75; if (d < 60) n.actor.update(dt); }
    this.world.update(dt, t, E.night || 0);
    this.fx.update(dt, this.camera); this.numbers.update(dt);
    // interact prompt, discovery
    const it = this.paused ? null : this.findInteract(); this.curInteract = it; this.ui.setUse(it);
    if (!P.inDungeon) for (const poi of C.POIS) if (!S.discovered.includes(poi.id) && (!poi.cond || SY.evalCond(S, poi.cond)) && Math.hypot(poi.x - P.actor.pos.x, poi.z - P.actor.pos.z) < 36) { S.discovered.push(poi.id); this.ui.toast(`Discovered: ${poi.name}`, 'gold'); UIK.sfx('ready'); const x = R.addXp(S.level, S.xp, 15, S.skills); S.level = x.level; S.xp = x.xp; if (x.levels) this.onLevelUp(x.levels); SY.addRep(S, { fame: 1 }); this.onQuestResults(SY.progress(S, { reach: poi.id })); }
    // ambience
    const nearWater = !P.inDungeon && Math.abs(this.terrain.heightAt(P.actor.pos.x, P.actor.pos.z) - WATER) < 4 ? 1 : 0;
    this.ambience.update(dt, { wind: 0.3 + (P.actor.pos.y > 60 ? 0.6 : 0), rain: E.rainAmt, water: nearWater, night: E.night || 0, indoor: P.inDungeon });
    this.ui.updateHud(dt);
    this.autosaveT -= dt; if (this.autosaveT <= 0) { this.autosaveT = 20; this.save(); }
    E.render();
  }
  action(a, inp) {
    const P = this.player;
    if (a === 'attack') this.combat.swing();
    else if (a === 'jump') P.ctrl.jumpReq = true;
    else if (a === 'dodge') { const f = this.rig.forward(), r = new THREE.Vector3(-f.z, 0, f.x); const d = new THREE.Vector3().addScaledVector(r, inp.move.x).addScaledVector(f, inp.move.y); if (P.ctrl.dodge(d)) UIK.sfx('whoosh'); }
    else if (a === 'interact') this.interact(this.curInteract);
    else if (a.startsWith('skill')) this.skills.use(+a.slice(5));
    else if (a === 'menu' || a === 'escape') { if (document.pointerLockElement) document.exitPointerLock(); this.ui.openMenu(); }
    else if (a === 'map') { if (document.pointerLockElement) document.exitPointerLock(); this.ui.openMenu('map'); }
    else if (a === 'journal') { if (document.pointerLockElement) document.exitPointerLock(); this.ui.openMenu('journal'); }
    else if (a === 'inventory') { if (document.pointerLockElement) document.exitPointerLock(); this.ui.openMenu('inventory'); }
    else if (a === 'camera') this.toggleCamera();
    else if (a === 'mount') this.toggleMount();
  }
}

// keyboard shortcuts that close overlays
addEventListener('keydown', (e) => { if ((e.code === 'Escape' || e.code === 'Tab') && window.Aeth?.game?.ui && !document.querySelector('#menu').hidden) { e.preventDefault(); window.Aeth.game.ui.closeOverlays(); } });
addEventListener('error', (e) => { (window.Aeth = window.Aeth || { errors: [] }).errors?.push(String(e.message)); });

const game = new Game();
game.boot().catch((e) => { console.error(e); window.Aeth.errors.push(String(e && e.stack || e)); const s = document.querySelector('#splash'); if (s) s.insertAdjacentHTML('beforeend', `<p style="position:fixed;bottom:20px;left:0;right:0;text-align:center;color:#ff8aa0">Could not start: ${String(e.message || e).replace(/</g, '&lt;')}. Try Low graphics: <a href="?q=low" style="color:#9fdcff">reload on Low</a></p>`); });
