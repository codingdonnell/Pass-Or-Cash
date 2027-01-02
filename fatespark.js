// Fatespark: Another Life — boot, Fate Roulette, the Board, the 3D life sim loop (movement, combat, taming, companions,
// jobs, inventions, land, aging), UI sheets and localStorage saves. Reuses the Aethelgard 3D stack (renderer with toon
// shading and painted sky, CC0 asset loader, anime heroes, camera rig, touch + desktop input). Pretend in-game marks only:
// no real money, no tokens, no purchases, no wagering and no server calls.
import * as THREE from 'three';
import { Engine, Ambience, autoQuality, isPhone } from '/aethelgard/js/engine.js';
import { Assets } from '/aethelgard/js/assets.js';
import { makeHumanoid, makeAnimal, CameraRig, WEAPON_MODELS } from '/aethelgard/js/actors.js';
import { Input } from '/aethelgard/js/input.js';
import { World, SPAWNS, HOLLOW, CAMP, PLOT, TOWN, LIMIT, FADEU, makeSlime, heightAt } from '/fatespark-world.js';

const R = window.FateRules, UIK = window.UIKit;
const LS_KEY = 'fatespark_save_v1';
const params = new URLSearchParams(location.search);
const SPEED = Math.max(0.1, Math.min(50, +(params.get('speed') || 1)));
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MODELS = ['hero_peasant_f', 'hero_ranger_m', 'hero_ranger_f', 'hero_wild_m', 'hero_knight_m', 'hero_wizard_m', 'animsHero', 'weapons', 'Fox', 'Wolf', 'Stag', 'Spider',
  'Well', 'Blacksmith', 'Inn', 'House_1', 'House_2', 'House_3', 'House_4', 'Bell_Tower', 'Mill', 'MarketStand_1', 'MarketStand_2', 'Barrel', 'Crate', 'Bench_1', 'Cart', 'Hay', 'Banner', 'Fence', 'Bonfire_Lit', 'Bags',
  'Rock_1', 'Rock_Moss_2', 'BushBerries_1', 'WoodLog_Moss', 'CommonTree_1', 'CommonTree_2', 'PineTree_1', 'BirchTree_1', 'Bush_1', 'Flowers', 'Column', 'Wall_Modular', 'Arch', 'Torch', 'Chest'];
const HAIRS = { m: ['SimpleParted', 'Ponytail', 'SlickBack', 'Long', 'Mohawk'], f: ['Buns', 'Long', 'Ponytail', 'SimpleParted'] };
const HAIR_COLORS = ['#ff7ad9', '#59d6ff', '#e8ecff', '#b18cff', '#ffd36b', '#2e3140', '#ff8a5c', '#7dffcf'];
const LOOKS = {
  orphan: { f: { body: 'peasant_f', outfit: '#8a7ab8', parts: [] }, m: { body: 'ranger_m', outfit: '#6a7a9a', parts: ['scarf'] } },
  commoner: { f: { body: 'peasant_f', outfit: '#ffb36b', parts: [] }, m: { body: 'wild_m', outfit: '#d89a5a', parts: [] } },
  noble: { f: { body: 'ranger_f', outfit: '#c77dff', parts: ['pauldron'] }, m: { body: 'knight_m', outfit: '#8c7bff', parts: ['scarf'] } },
};
const ANIM = {
  hero: { idle: 'Idle', walk: 'Walking_A', run: 'Running_A', atk: '1H_Melee_Attack_Chop', atk2: '2H_Melee_Attack_Chop', die: 'Death_A', hit: 'Hit_A', dodge: 'Dodge_Forward', cheer: 'Cheer', use: 'Use_Item', cast: 'Spellcast_Shoot' },
  animal: { idle: 'Idle', walk: 'Walk', run: 'Gallop', atk: 'Attack', die: 'Death', hit: 'Idle_HitReact_Left' },
  Stag: { idle: 'Idle', walk: 'Walk', run: 'Gallop', atk: 'Attack_Headbutt', die: 'Death', hit: 'Idle_HitReact_Left' },
  Spider: { idle: 'Spider_Idle', walk: 'Spider_Walk', run: 'Spider_Walk', atk: 'Spider_Attack', die: 'Spider_Death', hit: 'Spider_Idle' },
  slime: {},
};
const BANDIT = { id: 'bandit', name: 'Thornhat Raider', hp: 60, atk: 7, h: 1.8 };
const NPCS = [
  { id: 'orrin', name: 'Orrin', role: 'Blacksmith', x: -15.5, z: -2.5, face: [-12.5, -4.5], look: { body: 'wild_m', hair: 'SlickBack', hairColor: '#e8e8f0', outfit: '#5a4a6a', parts: [] } },
  { id: 'wren', name: 'Wren', role: 'Alchemist', x: -9.5, z: 13.5, face: [-12, 11], look: { body: 'wizard_m', hair: 'Long', hairColor: '#7dffcf', outfit: '#3a8a7a', parts: [] } },
  { id: 'pell', name: 'Pell', role: 'Merchant', x: 14.5, z: 10, face: [11.5, 8], look: { body: 'ranger_m', hair: 'Ponytail', hairColor: '#ffd36b', outfit: '#c77d3a', parts: [] } },
  { id: 'mara', name: 'Mara', role: 'Innkeeper', x: 16, z: -4, face: [13.5, -6.5], look: { body: 'peasant_f', hair: 'Buns', hairColor: '#ff8a5c', outfit: '#d86a8a', parts: [] } },
  { id: 'dov', name: 'Dov', role: 'Land Clerk', x: 32.5, z: 7.5, face: [30, 5], look: { body: 'ranger_f', hair: 'SimpleParted', hairColor: '#2e3140', outfit: '#4a6aa8', parts: [] } },
  { id: 'hale', name: 'Captain Hale', role: 'Gate Guard', x: 4.5, z: -38.5, face: [0, -34], look: { body: 'knight_m', hair: 'SimpleParted', hairColor: '#b0b4c0', outfit: '#8c7bff', parts: ['pauldron', 'scarf'], weapon: '1H_Sword', shield: 'Round_Shield' } },
];
const GOALS = [
  { id: 'weapon', text: 'Forge your first weapon at the Brightwater forge', done: (S) => S.weapons.length > 0 },
  { id: 'journeyman', text: 'Reach Journeyman Blacksmith (Job Mastery tier 2)', done: (S) => R.JobMastery.tier(S.jobs.smith).n >= 2 },
  { id: 'inventions', text: 'Perfect all 3 past-life inventions', done: (S) => R.INVENTION_IDS.every((id) => S.inventions[id] && S.inventions[id].perfect) },
  { id: 'tame', text: 'Tame a creature of Whisperwood', done: (S) => S.stats.tamed > 0 },
  { id: 'skirmish', text: 'Win the skirmish at the Thornhat raider camp', done: (S) => S.stats.skirmishes > 0 },
  { id: 'land', text: 'Buy the Hillcrest Plot from Dov at the Land Office', done: (S) => !!S.land.hillcrest },
  { id: 'youth', text: 'Grow up: reach Youth (train a year at the inn)', done: (S) => R.stageOf(S.age).id !== 'child' },
];
const V = new THREE.Vector3(), V2 = new THREE.Vector3();

// ---------------- mobs (wild creatures + raiders) ----------------
class Mob {
  constructor(g, type, x, z, o = {}) {
    this.g = g; this.type = type; this.sp = type === 'bandit' ? BANDIT : R.SPECIES[type]; this.name = this.sp.name; this.group = o.group || null;
    this.maxHp = this.sp.hp; this.hp = this.maxHp; this.atk = this.sp.atk; this.home = { x, z };
    this.hostile = type === 'wolf' || type === 'crawler' || type === 'bandit'; this.aggro = 0; this.state = 'idle'; this.t = Math.random() * 3; this.cd = 1 + Math.random(); this.wind = 0; this.koT = 0; this.respawnT = 0;
    this.actor = g.makeCreature(type); this.A = g.animFor(type);
    this.actor.pos.set(x, heightAt(x, z), z); this.baseScale = this.actor.root.scale.x; this.actor.yaw = Math.random() * 6; g.scene.add(this.actor.root); this.play('idle');
  }
  get pos() { return this.actor.pos; }
  alive() { return this.state !== 'ko' && this.state !== 'gone'; }
  play(k, once = false, o = {}) { const n = this.A[k]; if (!n) return; if (once) this.actor.playOnce(n, o); else this.actor.play(n); }
  hurt(dmg, src) {
    if (!this.alive()) return false;
    this.hp -= dmg; this.actor.flash(0xffffff); this.aggro = 12; this.g.lastFoe = this; this.g.lastFoeT = 4;
    if (this.hp <= 0) { this.hp = 0; this.knockOut(src); return true; }
    if (this.wind <= 0 && Math.random() < 0.5) this.play('hit', true, { speed: 1.4 });
    return false;
  }
  knockOut(src) {
    this.state = 'ko'; this.koT = 2.4; this.aggro = 0; this.actor.cancelOnce && this.actor.cancelOnce(); this.play('die', true, { hold: true });
    if (this.actor.slime) this.actor.moving = 0;
    this.g.onMobKO(this, src);
  }
  respawn() { this.hp = this.maxHp; this.state = 'idle'; this.actor.root.visible = true; this.actor.root.scale.setScalar(this.baseScale || 1); this.actor.pos.set(this.home.x, heightAt(this.home.x, this.home.z), this.home.z); this.actor.cancelOnce && this.actor.cancelOnce(); this.play('idle'); }
  update(dt) {
    const a = this.actor;
    if (this.state === 'gone') { if (this.respawnT > 0) { this.respawnT -= dt; if (this.respawnT <= 0 && !this.group) this.respawn(); } return; }
    if (this.state === 'ko') { this.koT -= dt; if (this.koT < 0.6) a.root.scale.setScalar(Math.max(0.01, (this.baseScale || 1) * this.koT / 0.6)); if (this.koT <= 0) { this.state = 'gone'; a.root.visible = false; this.respawnT = 45; } a.update(dt); return; }
    const P = this.g.P, pp = P.actor.pos; const dx = pp.x - a.pos.x, dz = pp.z - a.pos.z, d = Math.hypot(dx, dz);
    this.aggro = Math.max(0, this.aggro - dt);
    const aggroR = this.type === 'bandit' ? 13 : 9;
    const angry = !P.ko && ((this.hostile && d < aggroR) || this.aggro > 0) && d < 26;
    let speed = 0, tx = 0, tz = 0;
    const reach = 1.5 + (this.sp.h || 1) * 0.35;
    if (angry) {
      if (this.wind > 0) { this.wind -= dt; if (this.wind <= 0) { if (d < reach + 0.7) this.g.hurtPlayer(this.atk, this); this.cd = 1.5 + Math.random() * 0.5; } }
      else if (d > reach) { speed = this.type === 'bandit' ? 4.2 : 4.8; tx = dx / d; tz = dz / d; }
      else { this.cd -= dt; if (this.cd <= 0) { this.wind = 0.5; this.play('atk', true, { speed: 1.2 }); } }
      a.yaw = Math.atan2(dx, dz);
    } else {
      this.t -= dt;
      if (this.t <= 0) { this.t = 3 + Math.random() * 4; const r = Math.random() * 6; this.wander = Math.random() < 0.55 ? { x: this.home.x + Math.cos(r) * Math.random() * 7, z: this.home.z + Math.sin(r) * Math.random() * 7 } : null; }
      if (this.wander) { const wx = this.wander.x - a.pos.x, wz = this.wander.z - a.pos.z, wd = Math.hypot(wx, wz); if (wd > 0.6) { speed = 1.6; tx = wx / wd; tz = wz / wd; a.yaw = Math.atan2(wx, wz); } else this.wander = null; }
    }
    if (speed > 0) { a.pos.x += tx * speed * dt; a.pos.z += tz * speed * dt; this.g.world.col.resolve(a.pos, 0.45); }
    a.pos.y = heightAt(a.pos.x, a.pos.z);
    if (a.slime) a.moving = speed;
    if (!a.once) this.play(speed > 3 ? 'run' : speed > 0 ? 'walk' : 'idle');
    a.update(dt);
  }
}

// ---------------- companion (one active from the roster) ----------------
class Companion {
  constructor(g, entry) {
    this.g = g; this.entry = entry; this.sp = R.SPECIES[entry.species]; this.actor = g.makeCreature(entry.species, true); this.A = g.animFor(entry.species); this.cd = 0; this.wind = 0;
    const p = g.P.actor.pos; this.actor.pos.set(p.x + 2, p.y, p.z + 2); g.scene.add(this.actor.root); this.heart = 0;
  }
  remove() { this.g.scene.remove(this.actor.root); }
  play(k, once = false) { const n = this.A[k]; if (!n) return; if (once) this.actor.playOnce(n, { speed: 1.3 }); else this.actor.play(n); }
  update(dt) {
    const g = this.g, a = this.actor, pp = g.P.actor.pos;
    let target = null, best = 10;
    for (const m of g.mobs) { if (!m.alive() || !(m.hostile || m.aggro > 0)) continue; const dp = Math.hypot(m.pos.x - pp.x, m.pos.z - pp.z); if (dp < best && (m.aggro > 0 || dp < 7)) { best = dp; target = m; } }
    let speed = 0, tx = 0, tz = 0;
    if (target) {
      const dx = target.pos.x - a.pos.x, dz = target.pos.z - a.pos.z, d = Math.hypot(dx, dz); a.yaw = Math.atan2(dx, dz);
      if (this.wind > 0) { this.wind -= dt; if (this.wind <= 0) { const dmg = Math.round(this.sp.atk * (1 + (this.entry.level - 1) * 0.15) * (R.has(g.S, 'beast-kin') ? 1.2 : 1)); target.hurt(dmg, 'pet'); g.num(target.pos, dmg, 'pet'); this.cd = 1.3; } }
      else if (d > 1.7) { speed = 5.6; tx = dx / d; tz = dz / d; }
      else { this.cd -= dt; if (this.cd <= 0) { this.wind = 0.35; this.play('atk', true); } }
    } else {
      const f = g.rig.forward(); const want = V.set(pp.x - f.x * 2.2 + f.z * 1.6, 0, pp.z - f.z * 2.2 - f.x * 1.6);
      const dx = want.x - a.pos.x, dz = want.z - a.pos.z, d = Math.hypot(dx, dz);
      if (d > 30) { a.pos.set(want.x, heightAt(want.x, want.z), want.z); }
      else if (d > 1.2) { speed = Math.min(g.P.speedNow + 1.2, d > 6 ? 8 : 4); tx = dx / d; tz = dz / d; a.yaw = Math.atan2(dx, dz); }
    }
    if (speed > 0) { a.pos.x += tx * speed * dt; a.pos.z += tz * speed * dt; g.world.col.resolve(a.pos, 0.4); }
    a.pos.y = heightAt(a.pos.x, a.pos.z);
    if (a.slime) a.moving = speed;
    if (!a.once) this.play(speed > 3.5 ? 'run' : speed > 0 ? 'walk' : 'idle');
    a.update(dt);
  }
}

// ---------------- the game ----------------
class Game {
  constructor() {
    this.mode = 'boot'; this.paused = true; this.mobs = []; this.npcs = []; this.later = []; this.fx = []; this.autoQ = null; this.saveT = 0; this.lastFoe = null; this.lastFoeT = 0; this.cur = null; this.zoneName = '';
    const self = this;
    window.Fatespark = { ready: false, errors: [], game: this,
      state: () => { const S = this.S; if (!S) return { mode: this.mode }; const P = this.P; return { mode: this.mode, origin: S.origin, name: S.name, age: S.age, stage: R.stageOf(S.age).id, core: S.core, coreForm: R.coreForm(S).name, board: S.board.slice(), drafted: S.drafted, story: S.story, level: S.level,
        coins: S.coins, inv: { ...S.inv }, jobs: { ...S.jobs }, smithTier: R.JobMastery.tier(S.jobs.smith).n, inventions: JSON.parse(JSON.stringify(S.inventions)), weapon: S.weapon && S.weapon.name, weapons: S.weapons.length,
        roster: S.roster.map((c) => ({ species: c.species, name: c.name, active: c.active })), land: { ...S.land }, stats: { ...S.stats }, traits: { ...S.traits }, hp: P ? Math.round(P.hp) : 0, maxHp: P ? P.maxHp : 0, ko: P ? P.ko : false,
        pos: P ? { x: P.actor.pos.x, y: P.actor.pos.y, z: P.actor.pos.z } : null, zone: this.zoneName, sheet: $('#sheet').hidden ? null : this.sheetId, frames: this.engine ? this.engine.frames : 0, companion: this.companion ? this.companion.entry.species : null,
        bandits: this.mobs.filter((m) => m.type === 'bandit' && m.alive()).length, goals: GOALS.map((g) => g.done(S)) }; },
      debug: {
        teleport: (x, z) => { const P = self.P; P.actor.pos.set(x, heightAt(x, z), z); if (self.companion) self.companion.actor.pos.set(x + 1.5, heightAt(x + 1.5, z), z); self.rig.cur.set(x, P.actor.pos.y + 3, z + 5); },
        face: (x, z) => { const P = self.P; self.rig.yaw = Math.atan2(-(x - P.actor.pos.x), -(z - P.actor.pos.z)); P.actor.yaw = Math.atan2(x - P.actor.pos.x, z - P.actor.pos.z); },
        give: (id, n = 1) => { R.give(self.S, id, n); self.hud(); if (self.sheetId) self.renderSheet(); }, coins: (n) => { self.S.coins += n; self.hud(); if (self.sheetId) self.renderSheet(); }, autoMini: (q) => { self.autoQ = q; },
        station: (id) => { const s = self.world.stations.find((x) => x.id === id); return s ? { x: s.x, z: s.z } : null; },
        nearest: (type) => { const P = self.P.actor.pos; const m = self.mobs.filter((x) => (!type || x.type === type) && x.alive()).sort((a, b) => a.pos.distanceTo(P) - b.pos.distanceTo(P))[0]; return m ? { type: m.type, x: m.pos.x, z: m.pos.z, hp: m.hp, maxHp: m.maxHp } : null; },
        hurt: (type, frac) => { const P = self.P.actor.pos; const m = self.mobs.filter((x) => x.type === type && x.alive()).sort((a, b) => a.pos.distanceTo(P) - b.pos.distanceTo(P))[0]; if (m) { m.hp = Math.max(1, m.maxHp * frac); m.aggro = 0; } return !!m; },
        heal: () => { self.P.hp = self.P.maxHp; self.hud(); }, time: (h) => { self.engine.time = h; }, interactLabel: () => self.cur && self.cur.label,
        growAll: () => { for (const f of self.S.field) f.at -= 1e7; self.refreshCrops(); }, save: () => self.save(),
        luck: (v) => { self.forceRoll = v; },
      } };
  }
  async boot() {
    UIK.init({ key: 'fatespark' });
    if (window.MiniIcons) MiniIcons.decorate(document.body);
    const splash = this.splash = UIK.mountSplash($('#splash'), { title: 'FATESPARK', kicker: 'Another Life', label: 'Weaving fate',
      tips: ['Fate picks your origin. You pick what you make of it.', 'What you train as a kid counts double for the rest of your life.', 'Weaken a creature below half health, then press Tame. A Berry Treat helps.', 'Past-life memories let you build Earth inventions at the forge.', 'Journeyman smiths make fewer mistakes and better blades.', 'Buy the Hillcrest Plot to get your own cottage and garden.'],
      fine: 'Pretend in-game marks only · no real money' });
    splash.show('Starting the renderer', { lite: true });
    const q = params.get('q') || localStorage.getItem('fatespark_quality') || autoQuality();
    const E = this.engine = new Engine($('#gl'), q);
    this.scene = E.scene; this.camera = E.camera; E.time = 8.5;
    this.assets = new Assets(E.renderer);
    await this.assets.load(MODELS, ['grass', 'cobble'], (f) => splash.progress(f * 0.75, 'Loading the vale'));
    splash.progress(0.8, 'Raising Brightwater'); await sleep(0);
    this.world = new World(this); this.world.build();
    splash.progress(0.9, 'Lighting the sky');
    await new Promise((r) => E.loadEnv('/aethelgard/assets/tex/sky_1k.hdr', r));
    this.rig = new CameraRig(this.camera); this.rig.sens = isPhone ? 1.15 : 1;
    this.input = new Input($('#look'), $('#hud')); this.input.enabled = false;
    this.ambience = new Ambience();
    addEventListener('pointerdown', () => { this.ambience.start(); if (UIK.muted) this.ambience.setMuted(true); }, { once: true });
    this.spawnNpcs();
    this.bindUi();
    splash.progress(0.97, 'Reading your save');
    let save = null; try { save = R.sanitizeSave(JSON.parse(localStorage.getItem(LS_KEY) || 'null')); } catch { save = null; }
    this.localSave = save;
    this.mode = 'title'; splash.hide(); this.showTitle();
    this.last = performance.now(); requestAnimationFrame((t) => this.frame(t));
    addEventListener('pagehide', () => this.save()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); });
    window.Fatespark.ready = true;
  }
  // ---------------- actors ----------------
  animFor(type) { if (type === 'bandit') return ANIM.hero; if (type === 'slime') return ANIM.slime; const sp = R.SPECIES[type]; return ANIM[sp.model] || ANIM.animal; }
  makeCreature(type, tame = false) {
    if (type === 'slime') { const s = makeSlime(tame ? '#ffb3ec' : '#7af0ff', 1.1); return s; }
    if (type === 'bandit') return makeHumanoid(this, 'fs-bandit', { height: 1.78, look: { body: 'wild_m', hair: 'Mohawk', hairColor: '#ff4d6d', outfit: '#4a3a5a', parts: [], weapon: '1H_Axe', shield: null, offhand: null } });
    const sp = R.SPECIES[type]; const a = makeAnimal(this, sp.model, { height: sp.h * (tame ? 1.05 : 1), tint: tame ? '#ffd0f4' : sp.tint, glow: sp.glow || (tame ? 0x7a3a6a : null) });
    return a || makeSlime();
  }
  playerLook() {
    const S = this.S, r = R.rng('look:' + S.seed), sex = S.story.sex === 'f' ? 'f' : 'm';
    const base = (LOOKS[S.origin] || LOOKS.commoner)[sex];
    const w = S.weapon; if (w) WEAPON_MODELS.fs_w = { m: w.model, tint: w.tint, glow: w.glow };
    return { ...base, hair: R.pick(r, HAIRS[sex]), hairColor: R.pick(r, HAIR_COLORS), weapon: w ? w.model : null, shield: null, offhand: null };
  }
  buildPlayerActor() {
    const S = this.S, st = R.stageOf(S.age), P = this.P;
    const old = P && P.actor; const at = old ? old.pos.clone() : null, yaw = old ? old.yaw : 0;
    if (old) this.scene.remove(old.root);
    let a;
    if (S.origin === 'slime') { const k = R.AGE.indexOf(st); a = makeSlime(['#7af0ff', '#8cf5d8', '#b18cff', '#ffd36b'][k], 0.85 + k * 0.45); if (k >= 1) this.slimeCrown(a, k); }
    else { a = makeHumanoid(this, 'fs-hero', { height: 1.8 * st.scale, look: this.playerLook() }); if (S.weapon) a.setWeapon('fs_w'); }
    a.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    if (at) a.pos.copy(at); a.yaw = yaw;
    this.scene.add(a.root); this.P.actor = a;
    this.rig.dist = 3.6 + st.scale * 2.4;
    if (this.bike) { this.bike.removeFromParent(); this.bike = null; } this.syncBike();
  }
  slimeCrown(a, k) { const m = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 5), new THREE.MeshStandardMaterial({ color: '#ffd36b', emissive: '#aa6a00', emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.3 })); for (let i = 0; i < Math.min(k + 2, 5); i++) { const c = m.clone(); const ang = i / Math.min(k + 2, 5) * Math.PI * 2; c.position.set(Math.cos(ang) * 0.2, 0.82, Math.sin(ang) * 0.2); a.model.add(c); } }
  spawnNpcs() {
    for (const n of NPCS) {
      const a = makeHumanoid(this, 'fs-npc', { height: 1.8, look: { weapon: null, shield: null, offhand: null, ...n.look } }); if (!a) continue;
      a.pos.set(n.x, heightAt(n.x, n.z), n.z); a.yaw = Math.atan2(n.face[0] - n.x, n.face[1] - n.z); a.play('Idle'); a.mixer.update(Math.random() * 2); this.scene.add(a.root);
      this.npcs.push({ ...n, actor: a }); this.world.col.circle(n.x, n.z, 0.5, 'npc');
    }
    this.world.station('gate', 3, -36.5, 'Captain Hale', '🗣');
  }
  spawnMobs() {
    for (const m of this.mobs) this.scene.remove(m.actor.root);
    this.mobs = [];
    const add = (type, x, z, o) => { const m = new Mob(this, type, x, z, o); this.mobs.push(m); return m; };
    for (const [x, z] of [[-14, -80], [22, -78], [-30, -96]]) add('fox', x, z);
    for (const [x, z] of [[30, -98], [-20, -120]]) add('wolf', x, z);
    for (const [x, z] of [[8, -104], [-42, -80]]) add('stag', x, z);
    for (const [x, z] of [[HOLLOW.x + 8, HOLLOW.z - 8], [HOLLOW.x - 9, HOLLOW.z - 6]]) add('crawler', x, z);
    for (const [x, z] of [[HOLLOW.x - 3, HOLLOW.z + 5], [HOLLOW.x + 3, HOLLOW.z - 6], [HOLLOW.x + 9, HOLLOW.z - 1]]) add('slime', x, z);
    this.spawnBandits();
  }
  spawnBandits() {
    for (const m of this.mobs.filter((m) => m.type === 'bandit')) this.scene.remove(m.actor.root);
    this.mobs = this.mobs.filter((m) => m.type !== 'bandit');
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + 0.5; const m = new Mob(this, 'bandit', CAMP.x + Math.cos(a) * 4, CAMP.z + Math.sin(a) * 4, { group: 'camp' }); this.mobs.push(m); }
    this.campState = 'idle';
  }
  syncBike() {
    const S = this.S, on = !!(S && S.riding && S.inventions.bicycle && S.inventions.bicycle.perfect);
    $('#tb-bike').hidden = !(S && S.inventions.bicycle && S.inventions.bicycle.perfect); $('#tb-bike').classList.toggle('on', on);
    if (!on) { if (this.bike) this.bike.visible = false; return; }
    if (!this.bike) {
      const g = new THREE.Group(), frameM = new THREE.MeshStandardMaterial({ color: '#ff7ad9', metalness: 0.5, roughness: 0.3, emissive: '#5a1a4a', emissiveIntensity: 0.3 }), tireM = new THREE.MeshStandardMaterial({ color: '#7af0ff', roughness: 0.3, transparent: true, opacity: 0.9 });
      this.wheels = [];
      for (const z of [-0.55, 0.55]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.06, 8, 20), tireM); w.rotation.y = Math.PI / 2; w.position.set(0, 0.36, z); g.add(w); this.wheels.push(w); }
      const bar = (x1, y1, z1, x2, y2, z2) => { const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, a.distanceTo(b), 6), frameM); m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); g.add(m); };
      bar(0, 0.36, -0.55, 0, 0.62, 0); bar(0, 0.62, 0, 0, 0.36, 0.55); bar(0, 0.62, 0, 0, 0.82, 0.4); bar(-0.22, 0.86, 0.42, 0.22, 0.86, 0.42); bar(0, 0.36, -0.55, 0, 0.36, 0.05);
      this.bike = g; this.scene.add(g);
    }
    this.bike.visible = true;
  }
  // ---------------- screens ----------------
  showTitle() {
    this.mode = 'title'; this.paused = true; this.input.enabled = false;
    for (const id of ['#hud', '#fate', '#board', '#sheet', '#mini', '#fade']) $(id).hidden = true;
    $('#title').hidden = false;
    const s = this.localSave; $('#btn-continue').hidden = !s;
    if (s) $('#cont-info').textContent = `${s.name} · ${R.stageOf(s.age).name}, age ${s.age}`;
  }
  newLife() {
    const seed = params.get('seed') ? params.get('seed') + ':' + (this.lives = (this.lives || 0) + 1) : String(Date.now() % 1e9) + Math.floor(Math.random() * 1e6);
    this.S = R.newGame(seed, params.get('origin'), params.get('core'));
    this.clearWorldState();
    $('#title').hidden = true; this.showFate();
  }
  clearWorldState() { for (const m of this.mobs) this.scene.remove(m.actor.root); this.mobs = []; if (this.companion) { this.companion.remove(); this.companion = null; } this.world.ownPlot(false); }
  async showFate() {
    this.mode = 'fate'; const S = this.S; $('#fate').hidden = false; $('#story').hidden = true; $('#fate-h').textContent = 'The wheel of fate turns…';
    $('#fate').classList.remove('revealed'); const W = $('#fate-wheel'); W.innerHTML = R.ORIGIN_IDS.map((id) => { const o = R.ORIGINS[id]; return `<div class="fate-card" data-o="${id}" role="listitem"><span class="fi">${o.icon}</span>${esc(o.name)}<small>${esc(o.status)}</small></div>`; }).join('');
    const cards = [...W.children], target = R.ORIGIN_IDS.indexOf(S.origin);
    if (!UIK.reduce && !params.get('fast')) {
      const steps = 14 + target; let i = 0;
      for (let k = 0; k <= steps; k++) { cards.forEach((c) => c.classList.remove('hot')); i = k % cards.length; cards[i].classList.add('hot'); UIK.sfx('tap'); await sleep(60 + k * k * 1.6); }
    }
    cards.forEach((c, j) => { c.classList.remove('hot'); c.classList.toggle('won', j === target); c.classList.toggle('lost', j !== target); });
    UIK.sfx('reward'); UIK.haptic && UIK.haptic('reward');
    const o = R.ORIGINS[S.origin], st = S.story, core = R.CORE[S.core.id];
    $('#fate-h').textContent = `You are reborn as: ${o.name}`;
    $('#st-ic').textContent = o.icon; $('#st-name').textContent = S.name; $('#st-status').textContent = `${o.status} · ${R.stageOf(S.age).id === 'child' ? (S.origin === 'slime' ? 'Hatchling' : 'Child') : ''}, age ${S.age}${st.house ? ' · House ' + st.house : ''}`;
    $('#st-open').textContent = st.open; $('#st-twist').textContent = st.twist; $('#st-earth').textContent = st.earth; $('#st-hook').textContent = st.hook;
    $('#st-core').style.setProperty('--core', core.color);
    $('#st-core').innerHTML = `<span class="ci">${core.icon}</span><div><em>Core Power · evolves with use</em><b>${esc(core.forms[0])}</b><small>${esc(core.text)} Evolves into ${esc(core.forms[1])}, then ${esc(core.forms[2])}.</small></div>`;
    $('#fate').classList.add('revealed'); $('#story').hidden = false;
  }
  showBoard() {
    this.mode = 'board'; $('#fate').hidden = true; $('#board').hidden = false; const picks = this.picks = [];
    const grid = $('#board-grid');
    grid.innerHTML = R.BOARD.map((b) => `<button type="button" class="pw" data-id="${b.id}" aria-pressed="false"><b><span>${b.icon}</span>${esc(b.name)}</b><p>${esc(b.text)}</p></button>`).join('');
    const sync = () => {
      for (const el of grid.children) { const on = picks.includes(el.dataset.id); el.setAttribute('aria-pressed', on); el.disabled = !on && picks.length >= R.BOARD_PICKS; }
      $('#board-picked').innerHTML = `Chosen <span>${picks.length}</span> / ${R.BOARD_PICKS}`; $('#board-go').disabled = picks.length !== R.BOARD_PICKS;
    };
    grid.onclick = (e) => { const el = e.target.closest('.pw'); if (!el || el.disabled) return; const id = el.dataset.id; const i = picks.indexOf(id); if (i >= 0) picks.splice(i, 1); else if (picks.length < R.BOARD_PICKS) picks.push(id); UIK.sfx('tap'); sync(); };
    sync();
  }
  confirmBoard() {
    if (!R.validDraft(this.picks)) return;
    this.S.board = this.picks.slice(); this.S.drafted = true; this.S.hp = R.maxHp(this.S);
    $('#board').hidden = true; this.enterWorld(true);
  }
  continueLife() {
    const S = R.sanitizeSave(this.localSave); if (!S) return this.newLife();
    this.S = S; this.clearWorldState(); $('#title').hidden = true;
    if (!S.drafted) { this.showBoard(); return; }
    this.enterWorld(false);
  }
  enterWorld(fresh) {
    const S = this.S;
    this.P = { actor: null, hp: S.hp || R.maxHp(S), maxHp: R.maxHp(S), atkCd: 0, coreCd: 0, dodgeT: 0, dodgeCd: 0, dodgeDir: new THREE.Vector3(), ko: false, insight: 0, speedNow: 0, regenT: 0, hurtT: 0 };
    this.buildPlayerActor();
    const sp = S.pos || SPAWNS[(R.ORIGINS[S.origin] || R.ORIGINS.commoner).spawn];
    this.P.actor.pos.set(sp.x, heightAt(sp.x, sp.z), sp.z); this.P.actor.yaw = S.pos ? S.yaw : sp.yaw; this.rig.yaw = this.P.actor.yaw + Math.PI; this.rig.pitch = -0.32;
    this.rig.cur.set(sp.x, heightAt(sp.x, sp.z) + 3, sp.z + 5);
    this.world.ownPlot(!!S.land.hillcrest);
    this.spawnMobs(); this.spawnCompanion(); this.refreshCrops();
    if (S.hour) this.engine.time = S.hour;
    this.mode = 'play'; $('#hud').hidden = false; this.setCoreButton(); this.hud(true);
    this.save();
    if (fresh) this.fade('Day 1', `${S.story.open} ${S.story.twist}`, R.ORIGINS[S.origin].name).then(() => this.resume());
    else this.resume();
  }
  resume() { if (this.mode !== 'play') return; if (!$('#sheet').hidden || !$('#mini').hidden || !$('#fade').hidden) return; this.paused = false; this.input.enabled = !this.P.ko; }
  pause() { this.paused = true; this.input.enabled = false; this.input.releaseAll(); }
  fade(kicker, text, title = '', button = 'Continue') {
    this.pause(); $('#fade-k').textContent = kicker; $('#fade-t').textContent = title || kicker; $('#fade-p').textContent = text; $('#fade-b').textContent = button; $('#fade').hidden = false;
    return new Promise((res) => { $('#fade-b').onclick = () => { UIK.sfx('confirm'); $('#fade').hidden = true; res(); this.resume(); }; });
  }
  // ---------------- UI wiring ----------------
  bindUi() {
    $('#btn-new').onclick = () => { UIK.sfx('confirm'); this.newLife(); };
    $('#btn-continue').onclick = () => { UIK.sfx('confirm'); this.continueLife(); };
    $('#fate-next').onclick = () => { UIK.sfx('confirm'); this.showBoard(); };
    $('#board-go').onclick = () => { UIK.sfx('confirm'); this.confirmBoard(); };
    $('#tb-menu').innerHTML = UIK.icon('more'); $('#tb-menu').onclick = () => this.openMenu();
    $('.ctl.big').innerHTML = UIK.icon('sword');
    $('#tb-mute').onclick = () => { UIK.setMuted(!UIK.muted); this.ambience.setMuted(UIK.muted); this.syncMute(); }; this.syncMute();
    $('#tb-bike').innerHTML = '<svg viewBox="0 0 32 32" width="62%" height="62%" fill="none" stroke="#eaf2ff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="21" r="5.5" stroke="#59d6ff"/><circle cx="24" cy="21" r="5.5" stroke="#59d6ff"/><path d="M8 21l5-9h8l3 9M13 12l4 9M11 9h4M21 12l-1-4h3" stroke="#ff7ad9"/></svg>'; $('#tb-bike').onclick = () => this.toggleBike();
    $('#sheet [data-close]').onclick = () => this.closeSheet();
    $('#sheet').addEventListener('pointerdown', (e) => { if (e.target.id === 'sheet') this.closeSheet(); });
    $('#mini-go').onclick = () => this.miniStrike && this.miniStrike();
    addEventListener('keydown', (e) => {
      if (this.mode !== 'play') return;
      if (!$('#mini').hidden && (e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); this.miniStrike && this.miniStrike(); return; }
      if (!$('#sheet').hidden && (e.code === 'Escape' || e.code === 'Tab')) { e.preventDefault(); this.closeSheet(); return; }
      if (this.paused) return;
      if (e.code === 'KeyT') this.act('tame'); if (e.code === 'KeyB') this.toggleBike();
    });
  }
  syncMute() { $('#tb-mute').textContent = UIK.muted ? '🔇' : '🔊'; }
  setCoreButton() { const c = R.CORE[this.S.core.id]; $('#core-ic').textContent = c.icon; $('#ctl-core').style.setProperty('--core', c.color); $('#ctl-core').setAttribute('aria-label', 'Core Power: ' + R.coreForm(this.S).name); }
  toggleBike() { const S = this.S; if (!(S.inventions.bicycle && S.inventions.bicycle.perfect)) return; S.riding = !S.riding; UIK.sfx('tap'); this.syncBike(); UIK.banner(S.riding ? 'Riding your bicycle: +45% speed' : 'Bicycle parked', { icon: '🛞' }); }
  hud(force) {
    const S = this.S, P = this.P; if (!S || !P) return;
    const st = R.stageOf(S.age);
    $('#h-name').textContent = S.name; $('#h-stage').textContent = `${S.origin === 'slime' ? st.alt : st.name} · ${S.age}`;
    UIK.bar($('#b-hp'), P.hp / P.maxHp, `${Math.ceil(P.hp)} / ${P.maxHp}`); UIK.bar($('#b-xp'), S.xp / R.levelXp(S.level), '');
    UIK.count($('#h-coins'), S.coins);
    const g = GOALS.find((x) => !x.done(S)); $('#goal').textContent = g ? g.text : 'Your life is yours now. Keep growing.';
  }
  num(pos, text, kind = '') {
    const el = document.createElement('div'); el.className = 'num ' + kind; el.textContent = text; $('#nums').appendChild(el);
    this.fx.push({ el, pos: pos.clone().add(V2.set((Math.random() - 0.5) * 0.6, 1.6 + Math.random() * 0.4, 0)), t: 0, dur: 0.95 });
  }
  // ---------------- sheets ----------------
  openSheet(id, tab) {
    this.pause(); this.sheetId = id; this.sheetTab = tab || null; $('#sheet').hidden = false; UIK.sfx('open'); this.renderSheet();
  }
  closeSheet() { if ($('#sheet').hidden) return; $('#sheet').hidden = true; this.sheetId = null; UIK.sfx('close'); this.hud(); this.save(); this.resume(); }
  renderSheet() {
    const id = this.sheetId; if (!id) return;
    const spec = this.sheets()[id]; if (!spec) return;
    const tabs = spec.tabs || []; if (tabs.length && !tabs.includes(this.sheetTab)) this.sheetTab = tabs[0];
    $('#sheet-title').textContent = spec.title;
    $('#sheet-tabs').innerHTML = tabs.map((t) => `<button type="button" class="${t === this.sheetTab ? 'on' : ''}" data-tab="${esc(t)}" role="tab" aria-selected="${t === this.sheetTab}">${esc(t)}</button>`).join('');
    $('#sheet-tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; this.sheetTab = b.dataset.tab; UIK.sfx('tap'); this.renderSheet(); };
    const body = $('#sheet-body'); body.innerHTML = spec.body(this.sheetTab);
    body.onclick = (e) => { const b = e.target.closest('[data-do]'); if (!b || b.disabled) return; UIK.sfx('tap'); spec.on && spec.on(b.dataset.do, b.dataset.arg, b); };
  }
  row(icon, title, sub, btns = '', extra = '', cls = '') { return `<div class="row ${cls}"><span class="ri">${icon}</span><div class="rt"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}${extra}</div>${btns}</div>`; }
  btn(action, arg, label, on = true, cls = 'primary') { return `<button type="button" class="uik-btn ${cls}" data-do="${action}" data-arg="${esc(arg)}" ${on ? '' : 'disabled'}>${label}</button>`; }
  say(who, text) { return `<div class="say"><b>${esc(who)}</b>${esc(text)}</div>`; }
  needText(need) { const S = this.S; return Object.entries(need).map(([k, n]) => `${R.ITEMS[k].icon} ${R.ITEMS[k].name} ${Math.min(S.inv[k] || 0, n)}/${n}`).join(' · '); }
  sheets() {
    const S = this.S, I = R.ITEMS, JM = R.JobMastery;
    const tierLine = (job) => { const t = JM.tier(S.jobs[job]); const nx = R.TIERS[t.n]; return `${t.name} (tier ${t.n}/5) · ${Math.round(S.jobs[job])} XP${nx ? ` · ${nx.name} at ${nx.xp}` : ''}`; };
    const ladder = (job) => `<div class="ladder">${R.TIERS.map((t) => `<i class="${JM.tier(S.jobs[job]).n >= t.n ? 'on' : ''}"></i>`).join('')}</div>`;
    return {
      forge: { title: 'Brightwater Forge', tabs: ['Smelt', 'Forge', 'Goods', 'Blueprints'],
        body: (tab) => {
          let h = this.say('Orrin, blacksmith', S.flags.mentor ? 'My apprentice! Show me what that strange head of yours has cooked up today.' : 'Heat, hammer, patience. Mistakes are how the iron teaches you.');
          h += `<div class="row on"><span class="ri">🔨</span><div class="rt"><b>Blacksmith · ${JM.tier(S.jobs.smith).name}</b><small>${tierLine('smith')} · mistake chance ${Math.round(R.TIERS[JM.tier(S.jobs.smith).n - 1].fail * 100)}%</small>${ladder('smith')}</div></div>`;
          if (tab === 'Smelt') h += `<div class="h4">Smelt ore into ingots</div><div class="rows">${this.row(I.iron_ingot.icon, 'Iron Ingot', `2 ${I.iron_ore.icon} Iron Ore (have ${S.inv.iron_ore || 0})`, this.btn('smelt', 'iron', 'Smelt', (S.inv.iron_ore || 0) >= 2))}${this.row(I.glimmer_ingot.icon, 'Glimmersteel Ingot', `2 ${I.glimmer_ore.icon} Glimmer Ore (have ${S.inv.glimmer_ore || 0}) · mined in Glimmer Hollow`, this.btn('smelt', 'glimmer', 'Smelt', (S.inv.glimmer_ore || 0) >= 2))}</div>`;
          if (tab === 'Forge') {
            const f = this.forgeSel = this.forgeSel || { arch: 'sword', mat: 'iron', catalyst: '' };
            h += `<div class="h4">Archetype</div><div class="grid2">${Object.entries(R.ARCH).map(([k, a]) => `<button type="button" class="tile" data-do="arch" data-arg="${k}" aria-pressed="${f.arch === k}"><b>${a.name}</b><small>Base power ${a.atk}${a.speed ? ` · speed ×${a.speed}` : ''}</small></button>`).join('')}</div>`;
            h += `<div class="h4">Material (2 ingots)</div><div class="grid2">${Object.entries(R.MATS).map(([k, m]) => `<button type="button" class="tile" data-do="mat" data-arg="${k}" aria-pressed="${f.mat === k}"><b>${I[m.ingot].icon} ${m.name}</b><small>have ${S.inv[m.ingot] || 0} · power ×${m.mul}</small></button>`).join('')}</div>`;
            h += `<div class="h4">Monster catalyst (optional)</div><div class="grid2"><button type="button" class="tile" data-do="cat" data-arg="" aria-pressed="${!f.catalyst}"><b>None</b><small>Plain steel</small></button>${Object.entries(R.CATALYST).map(([k, c]) => `<button type="button" class="tile" data-do="cat" data-arg="${k}" aria-pressed="${f.catalyst === k}" ${(S.inv[k] || 0) ? '' : 'disabled'}><b>${I[k].icon} ${I[k].name}</b><small>${c.el}: ${c.text} · have ${S.inv[k] || 0}</small></button>`).join('')}</div>`;
            const ok = (S.inv[R.MATS[f.mat].ingot] || 0) >= 2 && (!f.catalyst || (S.inv[f.catalyst] || 0) > 0);
            h += `<div class="btnrow">${this.btn('forge', '', 'Forge weapon', ok)}</div><p>Higher mastery means fewer flaws (Brittle, Heavy, Dull) and more masterwork traits (Keen, Weightless, Self-Mending, Armor-Breaker).</p>`;
          }
          if (tab === 'Goods') h += `<div class="h4">Custom orders</div><div class="rows">${this.row(I.nails.icon, 'Iron Nails (crate)', `1 ${I.iron_ingot.icon} Iron Ingot (have ${S.inv.iron_ingot || 0}) · Pell buys crates for ${I.nails.price} marks`, this.btn('nails', '', 'Make', (S.inv.iron_ingot || 0) >= 1))}</div>`;
          if (tab === 'Blueprints') {
            h += `<p>Past-life memories: sketch an Earth invention, build a prototype, then test and refine it until it works.</p><div class="rows">`;
            for (const id of R.INVENTION_IDS) {
              const v = R.INVENTIONS[id], st = S.inventions[id] || {}; const pct = st.perfect ? 100 : st.progress || 0;
              const btn = st.perfect ? '<span class="chip good">Perfected</span>' : st.built ? this.btn('test', id, 'Test & refine') : this.btn('build', id, 'Build prototype', R.canBuild(S, id));
              h += this.row(v.icon, v.name, st.perfect ? v.effect : `${esc(v.memory)}<br>${st.built ? 'Prototype built' : 'Needs: ' + this.needText(v.need)}`, btn, `<div class="meter"><i style="width:${pct}%"></i></div>`);
            }
            h += '</div>';
          }
          return h;
        },
        on: (act, arg) => this.forgeAct(act, arg) },
      cauldron: { title: "Wren's Cauldron", body: () => {
        let h = this.say('Wren, alchemist', 'Moonleaf, a slow stir, and never, ever sneeze into the pot.');
        h += `<div class="row on"><span class="ri">🫙</span><div class="rt"><b>Alchemist · ${JM.tier(S.jobs.alchemy).name}</b><small>${tierLine('alchemy')}</small>${ladder('alchemy')}</div></div><div class="h4">Brew</div><div class="rows">`;
        h += this.row(I.tonic.icon, 'Healing Tonic', `2 ${I.herb.icon} Moonleaf (have ${S.inv.herb || 0}) · heals 40%${S.inventions.soap && S.inventions.soap.perfect ? ' (+50% with antiseptic)' : ''}`, this.btn('brew', 'tonic', 'Brew', (S.inv.herb || 0) >= 2));
        h += this.row(I.treat.icon, 'Berry Treats ×2', `1 ${I.herb.icon} Moonleaf + 1 ${I.wheat.icon} Sunwheat · creatures love them (taming +20%)`, this.btn('brew', 'treat', 'Brew', (S.inv.herb || 0) >= 1 && (S.inv.wheat || 0) >= 1));
        h += `</div><div class="btnrow">${this.btn('drink', '', `Drink a Healing Tonic (${S.inv.tonic || 0})`, (S.inv.tonic || 0) > 0, '')}</div>`;
        return h;
      }, on: (act, arg) => (act === 'drink' ? this.drinkTonic() : this.brew(arg)) },
      market: { title: "Pell's Market", tabs: ['Buy', 'Sell'], body: (tab) => {
        let h = this.say('Pell, merchant', R.greet(S, 'shop'));
        if (tab === 'Buy') h += `<div class="rows">${R.SHOP.map((k) => this.row(I[k].icon, I[k].name, `${R.priceOf(S, k)} marks`, this.btn('buy', k, 'Buy', S.coins >= R.priceOf(S, k)) + this.btn('buy5', k, '×5', S.coins >= R.priceOf(S, k) * 5, ''))).join('')}</div>`;
        else { const inv = Object.entries(S.inv).filter(([, n]) => n > 0); h += inv.length ? `<div class="rows">${inv.map(([k, n]) => this.row(I[k].icon, `${I[k].name} ×${n}`, `sells for ${R.priceOf(S, k, true)} each`, this.btn('sell', k, 'Sell 1', true, '') + this.btn('sellall', k, 'All'))).join('')}</div>` : '<div class="empty">Your bag is empty.</div>';
          if (S.weapons.length > 1) h += `<div class="h4">Spare weapons</div><div class="rows">${S.weapons.filter((w) => !S.weapon || w.uid !== S.weapon.uid).map((w) => this.row('🗡', esc(w.name), `power ${w.atk}`, this.btn('sellw', w.uid, `Sell ${Math.round(w.atk * 3)}`, true, ''))).join('')}</div>`; }
        return h;
      }, on: (act, arg) => this.marketAct(act, arg) },
      inn: { title: 'The Lantern Inn', tabs: ['Rest', 'Train a year'], body: (tab) => this.restBody(tab, 'inn'), on: (act, arg) => this.restAct(act, arg, 'inn') },
      home: { title: 'Your Cottage', tabs: ['Rest', 'Train a year'], body: (tab) => this.restBody(tab, 'home'), on: (act, arg) => this.restAct(act, arg, 'home') },
      land: { title: 'Land Office', body: () => {
        const L = R.LAND.hillcrest, own = !!S.land.hillcrest;
        let h = this.say('Dov, land clerk', own ? 'The Hillcrest deed is yours, signed and sealed. Build something lovely.' : `${R.greet(S, 'shop')} The Hillcrest Plot is the best view in the vale.`);
        h += this.row('🏡', L.name, `${L.text}<br>${own ? 'Owned' : `Price: ${L.price} marks (you have ${S.coins})`}`, own ? '<span class="chip good">Yours</span>' : this.btn('buyland', 'hillcrest', 'Buy', S.coins >= L.price));
        if (!own && S.coins < L.price) h += `<p>You need ${L.price - S.coins} more marks. Sell crafted goods, forged weapons and loot to Pell.</p>`;
        return h;
      }, on: (act, arg) => this.buyLand(arg) },
      plot: { title: 'Hillcrest Plot', body: () => S.land.hillcrest ? `<p>Your own land. Rest and train in the cottage, grow crops in the garden, and your companions lounge here.</p>` : this.row('📋', 'For sale', `${R.LAND.hillcrest.text} Ask Dov at the Land Office in Brightwater (${R.LAND.hillcrest.price} marks).`) },
      commons: { title: 'Commons Garden', body: () => this.gardenBody('c'), on: (act, arg) => this.gardenAct(act, arg) },
      homefield: { title: 'Your Garden', body: () => this.gardenBody('h'), on: (act, arg) => this.gardenAct(act, arg) },
      gate: { title: 'Captain Hale', body: () => this.say('Captain Hale, gate guard', R.greet(S, 'guard')) + `<p>Whisperwood lies north. Foxes and stags are gentle unless you bother them; Mossback wolves and the Thornhat raiders are not. Glimmer Hollow is the glowing ruin to the northwest.</p>` },
      menu: { title: 'Your Life', tabs: ['Life', 'Powers', 'Jobs', 'Bag', 'Inventions', 'Companions', 'Goals', 'Settings'], body: (tab) => this.menuBody(tab), on: (act, arg) => this.menuAct(act, arg) },
    };
  }
  openMenu(tab) { this.openSheet('menu', tab); }
  menuBody(tab) {
    const S = this.S, o = R.ORIGINS[S.origin], st = R.stageOf(S.age), I = R.ITEMS;
    if (tab === 'Life') {
      let h = this.row(o.icon, `${esc(S.name)} · ${o.name}`, `${o.status} · ${S.origin === 'slime' ? st.alt : st.name}, age ${S.age} · Level ${S.level} · Day ${S.day}${S.story.house ? ' · House ' + S.story.house : ''}`);
      h += `<p>${esc(S.story.open)} ${esc(S.story.twist)}</p><p><i>${esc(S.story.earth)}</i></p><p><b>Calling:</b> ${esc(S.story.hook)}</p>`;
      h += `<div class="h4">Life stages</div><div class="chips">${R.AGE.map((a) => `<span class="chip ${a.id === st.id ? 'good' : ''}">${S.origin === 'slime' ? a.alt : a.name} ${a.from}+</span>`).join('')}</div>`;
      h += `<div class="h4">Childhood traits (permanent)</div><div class="chips">${Object.keys(R.FOCUS).map((f) => `<span class="chip">${R.FOCUS[f].icon} ${R.FOCUS[f].name} ${S.traits[f] || 0}</span>`).join('')}</div>`;
      return h;
    }
    if (tab === 'Powers') {
      const c = R.CORE[S.core.id], f = R.coreForm(S);
      let h = this.row(c.icon, `Core Power · ${f.name}`, `${c.text}<br>Form ${f.tier + 1}/3 · ${Math.round(S.core.xp)} growth${f.next ? ` · evolves at ${f.next}` : ' · fully evolved'}`, '', `<div class="meter"><i style="width:${f.next ? Math.min(100, S.core.xp / f.next * 100) : 100}%"></i></div>`, 'on');
      h += `<div class="h4">Your Board (5 of ${R.BOARD.length})</div><div class="rows">${S.board.map((id) => { const b = R.BOARD.find((x) => x.id === id); return this.row(b.icon, b.name, b.text); }).join('')}</div><p>The full Board of 50 opens in a later chapter.</p>`;
      return h;
    }
    if (tab === 'Jobs') return `<p>One mastery ladder for every job: Apprentice → Journeyman → Artisan → Master → Grandmaster.</p><div class="rows">${Object.values(R.JOBS).map((j) => { const t = R.JobMastery.tier(S.jobs[j.id]); return this.row(j.icon, `${j.name} · ${t.name}`, `${t.text} ${Math.round(S.jobs[j.id])} XP`, '', `<div class="ladder">${R.TIERS.map((x) => `<i class="${t.n >= x.n ? 'on' : ''}"></i>`).join('')}</div><div class="meter"><i style="width:${R.JobMastery.progress(S.jobs[j.id]) * 100}%"></i></div>`); }).join('')}</div>`;
    if (tab === 'Bag') {
      let h = `<div class="h4">Weapons</div>`;
      h += S.weapons.length ? `<div class="rows">${S.weapons.map((w) => this.row('🗡', esc(w.name), `power ${w.atk}${w.traits.length ? ' · ' + w.traits.join(', ') : ''}`, S.weapon && S.weapon.uid === w.uid ? '<span class="chip good">Equipped</span>' : this.btn('equip', w.uid, 'Equip', true, ''), '', S.weapon && S.weapon.uid === w.uid ? 'on' : '')).join('')}</div>` : '<div class="empty">No weapons yet. Forge one in Brightwater.</div>';
      const inv = Object.entries(S.inv).filter(([, n]) => n > 0);
      h += `<div class="h4">Items</div>` + (inv.length ? `<div class="chips">${inv.map(([k, n]) => `<span class="chip">${I[k].icon} ${I[k].name} ×${n}</span>`).join('')}</div>` : '<div class="empty">Empty.</div>');
      if ((S.inv.tonic || 0) > 0) h += `<div class="btnrow">${this.btn('drink', '', 'Drink a Healing Tonic')}</div>`;
      return h;
    }
    if (tab === 'Inventions') return `<div class="rows">${R.INVENTION_IDS.map((id) => { const v = R.INVENTIONS[id], s = S.inventions[id] || {}; return this.row(v.icon, v.name, s.perfect ? v.effect : s.built ? `Prototype ${s.progress}% · test it at the forge` : `Needs ${this.needText(v.need)}`, s.perfect ? '<span class="chip good">Perfected</span>' : '', `<div class="meter"><i style="width:${s.perfect ? 100 : s.progress || 0}%"></i></div>`); }).join('')}</div>`;
    if (tab === 'Companions') return S.roster.length ? `<p>One roster for every companion. Only one follows you at a time.</p><div class="rows">${S.roster.map((c) => this.row(c.species === 'slime' ? '🫧' : c.species === 'fox' ? '🦊' : c.species === 'wolf' ? '🐶' : c.species === 'stag' ? '🦄' : '🐾', `${esc(c.name)} · ${R.SPECIES[c.species].name}`, `Level ${c.level} · bond ${Math.round(c.bond)}`, this.btn('summon', c.id, c.active ? 'Rest' : 'Follow me', true, c.active ? '' : 'primary'), '', c.active ? 'on' : '')).join('')}</div>` : '<div class="empty">No companions yet. Weaken a creature below half health, then press Tame.</div>';
    if (tab === 'Goals') return `<p>This is a sandbox: no main quest. These are just ideas for your first weeks.</p><div class="rows">${GOALS.map((g) => this.row(g.done(S) ? '✅' : '⭐', esc(g.text), '', '', '', g.done(S) ? 'on' : '')).join('')}</div>`;
    if (tab === 'Settings') {
      const q = this.engine.qKey;
      return `<div class="h4">Graphics</div><div class="grid2">${['low', 'med', 'high'].map((k) => `<button type="button" class="tile" data-do="quality" data-arg="${k}" aria-pressed="${q === k}"><b>${{ low: 'Low', med: 'Medium', high: 'High' }[k]}</b><small>${{ low: 'Fastest, for older phones', med: 'Balanced', high: 'Shadows, bloom, god rays' }[k]}</small></button>`).join('')}</div>
        <div class="btnrow">${this.btn('sound', '', UIK.muted ? 'Sound: off' : 'Sound: on', true, '')}${this.btn('savenow', '', 'Save now', true, '')}</div>
        <div class="btnrow">${this.btn('title', '', 'Back to title', true, '')}${this.btn('restart', '', 'Start a new life', true, '')}</div><p>Saves stay on this device. Marks are pretend in-game money.</p><p><a href="/fatespark/credits" style="color:#9fdcff">Credits</a> · <a href="/" style="color:#9fdcff">Pass or Cash</a></p>`;
    }
    return '';
  }
  menuAct(act, arg) {
    const S = this.S;
    if (act === 'equip') { const w = S.weapons.find((x) => x.uid === arg); if (w) { S.weapon = w; this.buildPlayerActor(); UIK.banner('Equipped ' + w.name, { icon: '🗡' }); } }
    else if (act === 'drink') this.drinkTonic();
    else if (act === 'summon') { R.Roster.setActive(S, arg); this.spawnCompanion(); }
    else if (act === 'quality') { localStorage.setItem('fatespark_quality', arg); this.engine.setQuality(arg); }
    else if (act === 'sound') { UIK.setMuted(!UIK.muted); this.ambience.setMuted(UIK.muted); this.syncMute(); }
    else if (act === 'savenow') { this.save(); UIK.banner('Saved on this device', { icon: '✅', kind: 'good' }); }
    else if (act === 'title') { this.save(); $('#sheet').hidden = true; this.sheetId = null; $('#hud').hidden = true; this.localSave = R.sanitizeSave(JSON.parse(localStorage.getItem(LS_KEY) || 'null')); this.showTitle(); return; }
    else if (act === 'restart') { if (!confirm('Start a brand-new life? This replaces your current save.')) return; localStorage.removeItem(LS_KEY); this.localSave = null; $('#sheet').hidden = true; this.sheetId = null; $('#hud').hidden = true; this.newLife(); return; }
    this.save(); this.hud(); this.renderSheet();
  }
  restBody(tab, where) {
    const S = this.S, st = R.stageOf(S.age); let h = '';
    if (where === 'inn') h += this.say('Mara, innkeeper', S.origin === 'noble' ? 'Your room is ready, love. No names, no questions.' : S.origin === 'slime' ? 'A slime at my inn! Just... keep off the pillows.' : 'Warm bed, hot soup, quiet nights.');
    if (tab === 'Rest') {
      const cost = where === 'inn' ? (S.origin === 'noble' ? 6 : 12) : 0;
      h += this.row('🛏', 'Sleep until morning', `Restores all health. ${cost ? cost + ' marks' : 'Free in your own cottage.'}`, this.btn('sleep', String(cost), 'Sleep', S.coins >= cost));
      return h;
    }
    h += `<p>Time-skip: spend a whole year training. You are <b>${S.origin === 'slime' ? st.alt : st.name}</b>, age ${S.age}. ${st.id === 'child' ? 'Childhood years count <b>double</b> toward your future ceiling.' : ''} ${R.AGE[R.AGE.indexOf(st) + 1] ? `${S.origin === 'slime' ? R.AGE[R.AGE.indexOf(st) + 1].alt : R.AGE[R.AGE.indexOf(st) + 1].name} begins at ${R.AGE[R.AGE.indexOf(st) + 1].from}.` : ''}</p>`;
    h += `<div class="grid2">${Object.entries(R.FOCUS).map(([k, f]) => `<button type="button" class="tile" data-do="train" data-arg="${k}"><span class="ti">${f.icon}</span><b>${f.name}</b><small>${esc(f.text)} (now ${S.traits[k] || 0})</small></button>`).join('')}</div>`;
    return h;
  }
  async restAct(act, arg) {
    const S = this.S;
    if (act === 'sleep') { const cost = +arg || 0; if (S.coins < cost) return; S.coins -= cost; this.P.hp = this.P.maxHp; this.engine.time = 7; S.day++; $('#sheet').hidden = true; this.sheetId = null; await this.fade('Morning', 'You sleep deeply and wake up fully rested.', `Day ${S.day}`); this.save(); this.hud(); return; }
    if (act === 'train') {
      const r = R.trainYear(S, arg); if (!r) return;
      $('#sheet').hidden = true; this.sheetId = null;
      this.P.maxHp = R.maxHp(S); this.P.hp = this.P.maxHp;
      const f = R.FOCUS[arg];
      await this.fade('A year passes', `You spend the year on ${f.name.toLowerCase()} training${r.weight > 1 ? ' (childhood training counts double)' : ''}. You are now ${S.age}.`, `Age ${S.age}`);
      if (r.stageUp) { this.buildPlayerActor(); UIK.celebrate({ title: S.origin === 'slime' ? r.stageUp.alt.toUpperCase() : r.stageUp.name.toUpperCase(), sub: S.origin === 'slime' ? 'Your slime body swells and shimmers: an evolution!' : 'You have grown up. Bigger, stronger, faster.' }); UIK.sfx('levelup'); }
      this.setCoreButton(); this.save(); this.hud();
    }
  }
  gardenBody(prefix) {
    const S = this.S, I = R.ITEMS; const plots = this.world.fieldPlots.filter((p) => p.id.startsWith(prefix));
    let h = `<div class="row on"><span class="ri">🌾</span><div class="rt"><b>Farmer · ${R.JobMastery.tier(S.jobs.farm).name}</b><small>${Math.round(S.jobs.farm)} XP · seeds ${S.inv.seed || 0} (Pell sells them)</small></div></div><div class="rows">`;
    for (const p of plots) {
      const f = S.field.find((x) => x.plot === p.id);
      if (!f) h += this.row('🟫', 'Empty bed', 'Plant a seed', this.btn('plant', p.id + ':herb', `${I.herb.icon} Moonleaf`, (S.inv.seed || 0) > 0) + this.btn('plant', p.id + ':wheat', `${I.wheat.icon} Wheat`, (S.inv.seed || 0) > 0, ''));
      else { const g = this.growth(f); h += g >= 1 ? this.row(f.crop === 'wheat' ? I.wheat.icon : I.herb.icon, 'Ready to harvest', f.crop === 'wheat' ? 'Sunwheat' : 'Moonleaf', this.btn('harvest', p.id, 'Harvest')) : this.row('🌱', 'Growing', `${Math.round(g * 100)}%`, '', `<div class="meter"><i style="width:${g * 100}%"></i></div>`); }
    }
    return h + '</div>';
  }
  growth(f) { const verdant = this.S.core.id === 'verdant' ? 1 + R.coreForm(this.S).tier * 0.25 : 1; return Math.min(1, (Date.now() - f.at) / (45000 / SPEED) * verdant * (f.boost || 1)); }
  gardenAct(act, arg) {
    const S = this.S;
    if (act === 'plant') { const [plot, crop] = arg.split(':'); if (!R.take(S, 'seed', 1)) return; S.field = S.field.filter((f) => f.plot !== plot); S.field.push({ plot, crop, at: Date.now() }); const g = R.JobMastery.gain(S, 'farm', 0.3); this.jobToast('farm', g); }
    if (act === 'harvest') { const f = S.field.find((x) => x.plot === arg); if (!f || this.growth(f) < 1) return; S.field = S.field.filter((x) => x !== f); const n = 2 + (R.has(S, 'pocket-realm') ? 1 : 0) + (R.JobMastery.tier(S.jobs.farm).n >= 2 ? 1 : 0); R.give(S, f.crop, n); if (Math.random() < 0.5) R.give(S, 'seed', 1); const g = R.JobMastery.gain(S, 'farm', 0.85); UIK.banner(`Harvested ${n} ${R.ITEMS[f.crop].name}`, { icon: R.ITEMS[f.crop].icon, kind: 'good' }); this.jobToast('farm', g); }
    this.refreshCrops(); this.save(); this.hud(); this.renderSheet();
  }
  refreshCrops() { const S = this.S; if (!S) return; for (const p of this.world.fieldPlots) { const f = S.field.find((x) => x.plot === p.id); const g = f ? this.growth(f) : null; const key = f ? (g >= 1 ? 'ready' : Math.floor(g * 4) / 4) + f.crop : 'none'; if (p.key === key) continue; p.key = key; this.world.setCrop(p, f ? (g >= 1 ? 'ready' : g) : null, f && f.crop); } }
  jobToast(job, g) { if (g.tierUp) { UIK.celebrate({ title: g.tierUp.name.toUpperCase(), sub: `${R.JOBS[job].name} mastery tier ${g.tierUp.n}: ${g.tierUp.text}` }); UIK.sfx('levelup'); this.prodigy(job, g.tierUp); } }
  prodigy(job, tier) {
    const S = this.S; if (R.stageOf(S.age).id !== 'child' || S.flags.prodigy) return;
    S.flags.prodigy = true; S.flags.mentor = true;
    setTimeout(() => this.fade('Child Prodigy', `Word spreads of a ${S.age}-year-old ${R.JOBS[job].name.toLowerCase()} who works like a grown master. Orrin the smith offers to take you on as his apprentice: your blacksmithing grows faster from now on.${S.origin === 'noble' ? ' Somewhere, a rival house hears the rumor too.' : ''}`, 'A mentor appears'), 900);
  }
  // ---------------- timing mini-game ----------------
  runMini({ kicker = 'Forge', title = '', text = 'Strike when the spark crosses the glowing zone.', strikes = 3, speed = 3.2 } = {}) {
    const S = this.S;
    if (this.autoQ != null) { const q = this.autoQ; return Promise.resolve(q); }
    return new Promise((res) => {
      $('#mini').hidden = false; $('#mini-k').textContent = kicker; $('#mini-t').textContent = title; $('#mini-p').textContent = text; $('#mini-hits').innerHTML = '';
      let w = 0.14 * (R.has(S, 'twin-mind') ? 1.35 : 1) + (this.P.insight > 0 ? 0.04 : 0) + (R.JobMastery.tier(S.jobs.smith).n - 1) * 0.01;
      let c = 0.3 + Math.random() * 0.4, t = Math.random() * 3, done = 0; const scores = []; let raf = 0, last = performance.now();
      const setZone = () => { $('#mini-zone').style.left = (c - w / 2) * 100 + '%'; $('#mini-zone').style.width = w * 100 + '%'; };
      setZone();
      const loop = (now) => { t += (now - last) / 1000 * speed * (1 + done * 0.15); last = now; const x = 0.5 + 0.5 * Math.sin(t); $('#mini-needle').style.left = x * 100 + '%'; this.miniX = x; raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
      this.miniStrike = () => {
        const x = this.miniX ?? 0.5, d = Math.abs(x - c);
        const s = d <= w * 0.25 ? 1 : d <= w / 2 ? 0.75 : Math.max(0, 0.4 - d); scores.push(s);
        const k = s >= 1 ? ['p', 'Perfect'] : s >= 0.75 ? ['g', 'Good'] : ['m', 'Miss']; $('#mini-hits').insertAdjacentHTML('beforeend', `<span class="${k[0]}">${k[1]}</span>`);
        UIK.sfx(s >= 1 ? 'crit' : s >= 0.75 ? 'hit' : 'error'); UIK.haptic && UIK.haptic(s >= 0.75 ? 'hit' : 'light');
        done++; c = 0.25 + Math.random() * 0.5; setZone();
        if (done >= strikes) { this.miniStrike = null; cancelAnimationFrame(raf); setTimeout(() => { $('#mini').hidden = true; res(scores.reduce((a, b) => a + b, 0) / scores.length); }, 380); }
      };
    });
  }
  roll() { if (this.forceRoll != null) return this.forceRoll; return Math.random(); }
  // ---------------- forge ----------------
  async forgeAct(act, arg) {
    const S = this.S, JM = R.JobMastery;
    if (act === 'arch') { this.forgeSel.arch = arg; return this.renderSheet(); }
    if (act === 'mat') { this.forgeSel.mat = arg; return this.renderSheet(); }
    if (act === 'cat') { this.forgeSel.catalyst = arg; return this.renderSheet(); }
    const boost = this.P.insight > 0 ? 0.15 : 0;
    if (act === 'smelt') {
      const ore = arg === 'glimmer' ? 'glimmer_ore' : 'iron_ore', ingot = arg === 'glimmer' ? 'glimmer_ingot' : 'iron_ingot';
      if ((S.inv[ore] || 0) < 2) return;
      const q = Math.min(1, (await this.runMini({ kicker: 'Smelting', title: R.ITEMS[ingot].name, strikes: 2 })) + boost);
      R.take(S, ore, 2);
      if (this.roll() < JM.failChance(S, 'smith', q)) { const g = JM.gain(S, 'smith', q * 0.5); UIK.banner('The melt cracked into slag. You learned something anyway.', { icon: '💥', kind: 'bad' }); this.jobToast('smith', g); }
      else { R.give(S, ingot, 1); const g = JM.gain(S, 'smith', q); UIK.banner(`Smelted a ${R.ITEMS[ingot].name} (+${g.xp} XP)`, { icon: R.ITEMS[ingot].icon, kind: 'good' }); this.jobToast('smith', g); }
    }
    if (act === 'forge') {
      const f = this.forgeSel, M = R.MATS[f.mat]; if ((S.inv[M.ingot] || 0) < 2 || (f.catalyst && !(S.inv[f.catalyst] > 0))) return;
      const q = Math.min(1, (await this.runMini({ kicker: 'Forging', title: `${M.name} ${R.ARCH[f.arch].name}`, strikes: 3 })) + boost);
      R.take(S, M.ingot, 2); if (f.catalyst) R.take(S, f.catalyst, 1);
      const w = R.makeWeapon(S, { arch: f.arch, mat: f.mat, catalyst: f.catalyst || null, quality: q, seed: R.hash(S.seed + ':' + (S.stats.crafted || 0) + ':' + Date.now()) });
      S.weapons.push(w); S.stats.crafted = (S.stats.crafted || 0) + 1;
      const g = JM.gain(S, 'smith', q);
      if (!S.weapon || w.atk >= S.weapon.atk) { S.weapon = w; this.buildPlayerActor(); }
      UIK.reward({ title: 'Weapon forged', text: `${w.name} · power ${w.atk}${S.weapon === w ? ' · equipped' : ''} · +${g.xp} Blacksmith XP`, items: [{ icon: '🗡', label: w.name.split(' ').slice(-1)[0], rarity: w.traits.some((t) => ['keen', 'weightless', 'selfmend', 'breaker'].includes(t)) ? 'epic' : w.traits.length ? 'common' : 'rare' }], ms: this.autoQ != null ? 600 : 0 });
      this.jobToast('smith', g);
    }
    if (act === 'nails') {
      if (!R.take(S, 'iron_ingot', 1)) return;
      const q = Math.min(1, (await this.runMini({ kicker: 'Custom order', title: 'Iron Nails', strikes: 2, speed: 3.8 })) + boost);
      if (this.roll() < JM.failChance(S, 'smith', q)) { const g = JM.gain(S, 'smith', q * 0.5); UIK.banner('Bent nails. Back into the scrap bin.', { icon: '💥', kind: 'bad' }); this.jobToast('smith', g); }
      else { R.give(S, 'nails', 1); const g = JM.gain(S, 'smith', q); UIK.banner(`A crate of Iron Nails (+${g.xp} XP)`, { icon: R.ITEMS.nails.icon, kind: 'good' }); this.jobToast('smith', g); }
    }
    if (act === 'build') {
      const r = R.buildPrototype(S, arg); if (!r.ok) return UIK.banner(r.msg, { kind: 'bad' });
      UIK.banner(`Prototype built: ${R.INVENTIONS[arg].name}. Now test and refine it.`, { icon: R.INVENTIONS[arg].icon, kind: 'good' });
    }
    if (act === 'test') {
      const v = R.INVENTIONS[arg];
      const q = Math.min(1, (await this.runMini({ kicker: 'Prototype test', title: v.name, text: 'Keep the test rig steady: tap when it lines up.', strikes: 2 })) + boost);
      const r = R.testPrototype(S, arg, q); if (!r.ok) return;
      if (r.perfect) {
        UIK.reward({ title: 'Invention perfected!', text: `${v.name}: ${v.effect}`, items: [{ icon: v.icon, label: v.name, rarity: 'legendary' }], ms: this.autoQ != null ? 600 : 0 });
        if (arg === 'bicycle') { S.riding = true; this.syncBike(); }
        if (arg === 'lamp') this.syncLamp();
        if (R.stageOf(S.age).id === 'child') this.prodigy('smith', null);
      } else UIK.banner(`${r.note} (+${r.gain}%)`, { icon: v.icon });
      this.jobToast('smith', r.learned);
    }
    this.save(); this.hud(); this.renderSheet();
  }
  async brew(kind) {
    const S = this.S;
    if (kind === 'tonic' && (S.inv.herb || 0) < 2) return; if (kind === 'treat' && !((S.inv.herb || 0) >= 1 && (S.inv.wheat || 0) >= 1)) return;
    const q = await this.runMini({ kicker: 'Alchemy', title: kind === 'tonic' ? 'Healing Tonic' : 'Berry Treats', text: 'Stir when the swirl passes the glowing band.', strikes: 2, speed: 2.6 });
    if (kind === 'tonic') R.take(S, 'herb', 2); else { R.take(S, 'herb', 1); R.take(S, 'wheat', 1); }
    if (this.roll() < R.JobMastery.failChance(S, 'alchemy', q)) { UIK.banner('The brew curdles. Wren pats your shoulder.', { icon: '💥', kind: 'bad' }); this.jobToast('alchemy', R.JobMastery.gain(S, 'alchemy', q * 0.5)); }
    else { R.give(S, kind, kind === 'tonic' ? 1 : 2); const g = R.JobMastery.gain(S, 'alchemy', q); UIK.banner(`Brewed ${kind === 'tonic' ? 'a Healing Tonic' : '2 Berry Treats'} (+${g.xp} XP)`, { icon: R.ITEMS[kind].icon, kind: 'good' }); this.jobToast('alchemy', g); }
    this.save(); this.hud(); this.renderSheet();
  }
  drinkTonic() { const S = this.S; if (!R.take(S, 'tonic', 1)) return; const heal = Math.round(this.P.maxHp * 0.4 * (S.inventions.soap && S.inventions.soap.perfect ? 1.5 : 1)); this.P.hp = Math.min(this.P.maxHp, this.P.hp + heal); this.num(this.P.actor.pos, '+' + heal, 'heal'); UIK.sfx('heal'); this.hud(); if (this.sheetId) this.renderSheet(); }
  marketAct(act, arg) {
    const S = this.S;
    if (act === 'buy' || act === 'buy5') { const n = act === 'buy5' ? 5 : 1, p = R.priceOf(S, arg) * n; if (S.coins < p) return; S.coins -= p; R.give(S, arg, n); UIK.sfx('coin'); }
    if (act === 'sell' || act === 'sellall') { const n = act === 'sellall' ? S.inv[arg] || 0 : 1; if (!n || !R.take(S, arg, n)) return; S.coins += R.priceOf(S, arg, true) * n; UIK.sfx('coin'); }
    if (act === 'sellw') { const i = S.weapons.findIndex((w) => w.uid === arg); if (i < 0 || (S.weapon && S.weapon.uid === arg)) return; S.coins += Math.round(S.weapons[i].atk * 3); S.weapons.splice(i, 1); UIK.sfx('coin'); }
    this.save(); this.hud(); this.renderSheet();
  }
  buyLand(id) {
    const S = this.S, L = R.LAND[id]; if (!L || S.land[id] || S.coins < L.price) return;
    S.coins -= L.price; S.land[id] = true; this.world.ownPlot(true); this.refreshCrops();
    UIK.reward({ title: 'Deed signed!', text: `${L.name} is yours: a cottage to rest and train in, garden beds and room for your companions.`, items: [{ icon: '🏡', label: L.name, rarity: 'legendary' }], ms: this.autoQ != null ? 600 : 0 });
    this.save(); this.hud(); this.renderSheet();
  }
  syncLamp() {
    const on = !!(this.S.inventions.lamp && this.S.inventions.lamp.perfect);
    if (on && !this.lamp) { this.lamp = new THREE.PointLight('#cfe8ff', 3, 16, 1.5); this.scene.add(this.lamp); }
    if (this.lamp) this.lamp.visible = on;
  }
  spawnCompanion() {
    if (this.companion) { this.companion.remove(); this.companion = null; }
    const e = R.Roster.active(this.S); if (e && this.P) this.companion = new Companion(this, e);
  }
  // ---------------- combat ----------------
  act(a) {
    const P = this.P, S = this.S; if (!P || P.ko || this.paused) return;
    if (a === 'attack') this.attack();
    else if (a === 'skill0' || a === 'dodge') this.useCore();
    else if (a === 'jump') this.dodge();
    else if (a === 'interact') this.interact();
    else if (a === 'tame') this.tame();
    else if (a === 'menu' || a === 'map' || a === 'journal' || a === 'escape') { if (document.pointerLockElement) document.exitPointerLock(); this.openMenu(); }
    else if (a === 'inventory') { if (document.pointerLockElement) document.exitPointerLock(); this.openMenu('Bag'); }
  }
  softLock(range) { const P = this.P.actor; let best = null, bd = range; for (const m of this.mobs) { if (!m.alive()) continue; const d = Math.hypot(m.pos.x - P.pos.x, m.pos.z - P.pos.z); if (d < bd && (m.hostile || m.aggro > 0 || d < 3)) { bd = d; best = m; } } return best; }
  attack() {
    const P = this.P, S = this.S; if (P.atkCd > 0) return;
    const w = S.weapon, spd = w ? w.speed || 1 : 1.1; P.atkCd = 0.55 / spd;
    const tgt = this.softLock(4.5); if (tgt) P.actor.yaw = Math.atan2(tgt.pos.x - P.actor.pos.x, tgt.pos.z - P.actor.pos.z);
    if (P.actor.slime) P.actor.playOnce('bounce'); else P.actor.playOnce(w && /^2H/.test(w.model) ? ANIM.hero.atk2 : ANIM.hero.atk, { speed: 1.35 * spd });
    UIK.sfx('whoosh');
    this.later.push({ t: 0.2, fn: () => {
      const a = P.actor, reach = 1.9 + R.stageOf(S.age).scale * 0.8, fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
      for (const m of this.mobs) {
        if (!m.alive()) continue; const dx = m.pos.x - a.pos.x, dz = m.pos.z - a.pos.z, d = Math.hypot(dx, dz); if (d > reach + (m.sp.h || 1) * 0.3) continue;
        if (d > 0.5 && (dx * fx + dz * fz) / d < 0.15) continue;
        const crit = P.insight > 0 || Math.random() < 0.08 + (w && w.catalyst === 'fang' ? 0.1 : 0);
        const dmg = Math.round(R.attack(S) * (0.9 + Math.random() * 0.2) * (crit ? 1.6 : 1) * (w && w.traits.includes('breaker') && m.type === 'bandit' ? 1.2 : 1));
        m.hurt(dmg, 'player'); this.num(m.pos, dmg, crit ? 'crit' : ''); UIK.sfx(crit ? 'crit' : 'hit');
        if (w && w.catalyst === 'ember_core') this.num(m.pos, 'burn', 'info');
        if (w && w.catalyst === 'ember_core' && m.alive()) this.later.push({ t: 0.8, fn: () => { if (m.alive()) { m.hurt(4, 'player'); this.num(m.pos, 4, ''); } } });
      }
    } });
  }
  useCore() {
    const P = this.P, S = this.S; if (P.coreCd > 0) return;
    const id = S.core.id, f = R.coreForm(S), pw = 1 + f.tier * 0.5, a = P.actor, atk = R.attack(S) * (1 + (S.traits.mana || 0) * 0.08);
    P.coreCd = 6 * (R.has(S, 'silent-cast') ? 0.65 : 1);
    if (!a.slime) a.playOnce(ANIM.hero.cast, { speed: 1.4 });
    const color = R.CORE[id].color; let hit = false;
    if (id === 'hunger') { this.ring(a.pos, color, 5); for (const m of this.mobs) if (m.alive() && m.pos.distanceTo(a.pos) < 5.5) { const d = Math.round(atk * 1.2 * pw); m.hurt(d, 'core'); this.num(m.pos, d, 'crit'); hit = true; } }
    else if (id === 'spark') { const targets = this.mobs.filter((m) => m.alive() && m.pos.distanceTo(a.pos) < 14).sort((x, y) => x.pos.distanceTo(a.pos) - y.pos.distanceTo(a.pos)).slice(0, 1 + f.tier); let from = a.pos.clone().setY(a.pos.y + 1.2); for (const m of targets) { this.bolt(from, m.pos.clone().setY(m.pos.y + 0.6), color); const d = Math.round(atk * 1.6 * pw); m.hurt(d, 'core'); this.num(m.pos, d, 'crit'); from = m.pos.clone().setY(m.pos.y + 0.6); hit = true; } }
    else if (id === 'insight') { P.insight = 8 + f.tier * 3; this.ring(a.pos, color, 3); this.num(a.pos, 'Weak points revealed', 'info'); hit = true; }
    else if (id === 'verdant') { const h = Math.round(P.maxHp * (0.25 + f.tier * 0.1)); P.hp = Math.min(P.maxHp, P.hp + h); this.num(a.pos, '+' + h, 'heal'); this.ring(a.pos, color, 4); for (const fl of S.field) fl.boost = Math.min(3, (fl.boost || 1) + 0.15); hit = true; }
    else if (id === 'echo') { const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw); this.ring(a.pos, color, 1.5); a.pos.x += fx * (6 + f.tier * 2); a.pos.z += fz * (6 + f.tier * 2); this.world.col.resolve(a.pos, 0.45); P.dodgeT = 0.01; P.iframes = 0.6; this.ring(a.pos, color, 1.5); hit = true; }
    UIK.sfx('skill');
    const evo = hit ? R.coreUse(S, 6) : null;
    if (evo) { UIK.celebrate({ title: 'EVOLUTION', sub: `Your Core Power evolves into <b>${esc(evo)}</b>!` }); UIK.sfx('levelup'); this.setCoreButton(); }
    this.hud();
  }
  dodge() {
    const P = this.P, S = this.S; if (P.dodgeCd > 0) return;
    const inp = this.input.move; const f = this.rig.forward(), r = V.set(-f.z, 0, f.x);
    const dir = new THREE.Vector3().addScaledVector(r, inp.x).addScaledVector(f, inp.y); if (dir.lengthSq() < 0.01) dir.set(Math.sin(P.actor.yaw), 0, Math.cos(P.actor.yaw)); dir.normalize();
    P.dodgeDir.copy(dir); P.dodgeT = R.has(S, 'shade-dash') ? 0.42 : 0.3; P.iframes = R.has(S, 'shade-dash') ? 0.45 : 0.25; P.dodgeCd = 0.8;
    P.actor.yaw = Math.atan2(dir.x, dir.z); if (!P.actor.slime) P.actor.playOnce(ANIM.hero.dodge, { speed: 1.6 }); UIK.sfx('whoosh');
  }
  hurtPlayer(dmg, src) {
    const P = this.P; if (P.ko) return;
    if (P.iframes > 0) { this.num(P.actor.pos, 'Dodged', 'info'); return; }
    const d = Math.max(1, Math.round(dmg * (0.85 + Math.random() * 0.3))); P.hp -= d; P.regenT = 5; this.num(P.actor.pos, '-' + d, 'me'); UIK.sfx('hurt');
    const h = $('#hurt'); h.classList.add('on'); setTimeout(() => h.classList.remove('on'), 120);
    this.rig.shake = 0.35 * (UIK.motion || 0);
    if (P.hp <= 0) this.knockOut(); else if (!P.actor.slime && !P.actor.once) P.actor.playOnce(ANIM.hero.hit, { speed: 1.4 });
    this.hud();
  }
  async knockOut() {
    const P = this.P, S = this.S; P.ko = true; P.hp = 0; this.input.enabled = false; this.input.releaseAll(); S.stats.knockouts = (S.stats.knockouts || 0) + 1;
    if (!P.actor.slime) P.actor.playOnce(ANIM.hero.die, { hold: true }); for (const m of this.mobs) m.aggro = 0;
    await sleep(900);
    const home = S.land.hillcrest ? 'home' : S.origin === 'slime' && !S.flags.leftHollow ? 'hollow' : 'inn';
    const place = { home: 'your cottage on Hillcrest', hollow: 'a quiet corner of Glimmer Hollow', inn: 'a spare bed at the Lantern Inn' }[home];
    await this.fade('Knocked out', `Everything fades to black… You wake up in ${place}, sore but safe. Nothing was lost.`, 'Knocked out', 'Get up');
    const sp = SPAWNS[home]; P.actor.pos.set(sp.x, heightAt(sp.x, sp.z), sp.z); P.actor.cancelOnce(); P.actor.play('Idle');
    P.hp = Math.round(P.maxHp * 0.6); P.ko = false; this.rig.cur.set(sp.x, P.actor.pos.y + 3, sp.z + 5); if (this.companion) this.companion.actor.pos.set(sp.x + 1.5, P.actor.pos.y, sp.z);
    this.hud(); this.save(); this.resume();
  }
  onMobKO(m, src) {
    const S = this.S; const sp = m.sp;
    const xp = Math.round((sp.hp / 3) * (m.type === 'bandit' ? 1.5 : 1)); const ups = R.gainXp(S, xp);
    this.num(m.pos, `+${xp} XP`, 'info');
    const drops = m.type === 'bandit' ? {} : { ...(sp.drops || {}) };
    if (src === 'core' && S.core.id === 'hunger') for (const k of Object.keys(drops)) drops[k] += 1;
    if (R.has(S, 'fortune-thread') && Object.keys(drops).length && Math.random() < 0.4) { const k = Object.keys(drops)[0]; drops[k] += 1; }
    for (const [k, n] of Object.entries(drops)) { R.give(S, k, n); setTimeout(() => this.num(m.pos, `+${n} ${R.ITEMS[k].icon}`, 'info'), 250); }
    if (this.companion) { const e = this.companion.entry; e.xp = (e.xp || 0) + xp; e.bond = Math.min(100, (e.bond || 10) + 2); while (e.xp >= 40 * e.level) { e.xp -= 40 * e.level; e.level++; UIK.banner(`${e.name} grew to level ${e.level}`, { icon: '🐾', kind: 'good' }); } }
    if (m.type === 'bandit' && this.mobs.filter((x) => x.type === 'bandit' && x.alive()).length === 0) this.winSkirmish();
    if (ups) { UIK.celebrate({ title: 'LEVEL UP', sub: `Level ${S.level}` }); UIK.sfx('levelup'); this.P.maxHp = R.maxHp(S); this.P.hp = this.P.maxHp; }
    this.hud();
  }
  winSkirmish() {
    const S = this.S; S.stats.skirmishes = (S.stats.skirmishes || 0) + 1; this.campState = 'won';
    const pay = Math.round(110 * (R.has(S, 'fortune-thread') ? 1.2 : 1)); S.coins += pay; R.give(S, 'ember_core', 1); R.gainXp(S, 40);
    UIK.reward({ title: 'Skirmish won!', text: `The Thornhat raiders are knocked out cold and flee into the woods, leaving their loot behind. +${pay} marks.`, items: [{ icon: '🪙', label: `${pay} marks`, rarity: 'rare' }, { icon: R.ITEMS.ember_core.icon, label: 'Ember Core', rarity: 'epic' }], ms: this.autoQ != null ? 600 : 0 });
    this.later.push({ t: 180, fn: () => this.spawnBandits() });
    this.save(); this.hud();
  }
  tameTarget() {
    const a = this.P.actor; let best = null, bd = 4.2;
    for (const m of this.mobs) { if (!m.alive() || m.type === 'bandit' || m.hp / m.maxHp > 0.5) continue; const d = Math.hypot(m.pos.x - a.pos.x, m.pos.z - a.pos.z); if (d < bd) { bd = d; best = m; } }
    return best;
  }
  tame() {
    const m = this.tameTarget(), S = this.S; if (!m) return;
    if (S.roster.length >= R.Roster.max) return UIK.banner('Your roster is full.', { kind: 'bad' });
    const treat = R.take(S, 'treat', 1);
    const p = R.Roster.tameChance(S, m.type, m.hp / m.maxHp, treat);
    this.P.actor.yaw = Math.atan2(m.pos.x - this.P.actor.pos.x, m.pos.z - this.P.actor.pos.z);
    if (!this.P.actor.slime) this.P.actor.playOnce(ANIM.hero.use, { speed: 1.3 });
    if (this.roll() < p) {
      const names = { fox: ['Puff', 'Mochi', 'Kit', 'Sunny'], wolf: ['Moss', 'Rook', 'Ash', 'Nova'], stag: ['Glim', 'Aurora', 'Sprig'], crawler: ['Prism', 'Clink', 'Shard'], slime: ['Bloop', 'Gel', 'Drip', 'Boba'] }[m.type] || ['Buddy'];
      const e = R.Roster.add(S, { species: m.type, name: R.pick(Math.random, names) });
      S.stats.tamed = (S.stats.tamed || 0) + 1;
      this.mobs = this.mobs.filter((x) => x !== m); this.scene.remove(m.actor.root);
      this.later.push({ t: 60, fn: () => { const n = new Mob(this, m.type, m.home.x, m.home.z); this.mobs.push(n); } });
      this.spawnCompanion(); this.companion.actor.pos.copy(m.pos);
      this.ring(m.pos, '#6dffb0', 2.5);
      UIK.reward({ title: 'Tamed!', text: `${e.name} the ${R.SPECIES[m.type].name} joins your companions${treat ? ' (the Berry Treat helped)' : ''}.`, items: [{ icon: '🐾', label: e.name, rarity: 'epic' }], ms: this.autoQ != null ? 600 : 0 });
    } else { m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.15); m.aggro = 8; UIK.banner(`The ${R.SPECIES[m.type].name} shook free! (${Math.round(p * 100)}% chance)`, { icon: '🐾', kind: 'bad' }); }
    this.save(); this.hud();
  }
  ring(pos, color, r) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.45, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(pos.x, pos.y + 0.15, pos.z); this.scene.add(m); this.fx.push({ mesh: m, t: 0, dur: 0.55, r });
  }
  bolt(a, b, color) {
    const pts = []; const n = 7; for (let i = 0; i <= n; i++) { const p = a.clone().lerp(b, i / n); if (i && i < n) p.add(new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6)); pts.push(p); }
    const m = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending }));
    this.scene.add(m); this.fx.push({ mesh: m, t: 0, dur: 0.3, line: true });
  }
  // ---------------- interaction ----------------
  findInteract() {
    const a = this.P.actor.pos; let best = null, bd = 1e9;
    for (const s of this.world.stations) { const d = Math.hypot(s.x - a.x, s.z - a.z); if (d < s.r && d < bd) { bd = d; best = { kind: 'station', s, label: `${s.icon} ${s.label}` }; } }
    for (const n of this.world.nodes) { if (!n.ready) continue; const d = Math.hypot(n.x - a.x, n.z - a.z); if (d < n.r && d < bd) { bd = d; best = { kind: 'node', n, label: `${R.ITEMS[n.item].icon} Gather ${R.ITEMS[n.item].name}` }; } }
    return best;
  }
  interact() {
    const c = this.cur; if (!c) return;
    if (c.kind === 'station') { if (document.pointerLockElement) document.exitPointerLock(); this.openSheet(c.s.id); return; }
    const n = c.n, S = this.S; if (!n.ready) return;
    let k = 1 + (R.has(S, 'pocket-realm') ? 1 : 0) + ((n.item === 'iron_ore' || n.item === 'glimmer_ore') && S.inventions.lamp && S.inventions.lamp.perfect ? 1 : 0);
    R.give(S, n.item, k); n.ready = false; n.t = 40 / SPEED; if (n.obj) n.obj.visible = false;
    if (!this.P.actor.slime) this.P.actor.playOnce(ANIM.hero.use, { speed: 1.5 });
    this.num(n.obj ? n.obj.position : this.P.actor.pos, `+${k} ${R.ITEMS[n.item].icon}`, 'info'); UIK.sfx('loot');
    this.save(); this.hud();
  }
  // ---------------- saves ----------------
  save() {
    if (!this.S || this.mode !== 'play' || !this.P) return;
    const S = this.S, a = this.P.actor;
    S.pos = { x: a.pos.x, y: a.pos.y, z: a.pos.z }; S.yaw = a.yaw; S.hp = Math.max(1, Math.round(this.P.hp)); S.hour = this.engine.time; S.updatedAt = Date.now();
    try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch {}
    this.localSave = S;
  }
  // ---------------- loop ----------------
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    let dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    try { this.tick(dt); } catch (e) { console.error(e); if (window.Fatespark.errors.length < 20) window.Fatespark.errors.push(String(e && e.stack || e)); }
  }
  tick(dt) {
    const E = this.engine, t = performance.now() / 1000;
    if (this.mode !== 'play' || !this.P) {
      const ang = t * 0.05; const fx = 6, fz = -40;
      this.camera.position.set(fx + Math.cos(ang) * 70, 34, fz + Math.sin(ang) * 70); this.camera.lookAt(fx, 2, fz);
      E.time = 17.4; E.updateSky(0, this.camera.position); E.sky.position.copy(this.camera.position); E.updateWeather(dt, this.camera.position);
      for (const n of this.npcs) n.actor.update(dt);
      this.world.update(t); FADEU.fsCam.value.set(0, -1e4, 0); E.render(); return;
    }
    const P = this.P, S = this.S, a = P.actor, inp = this.input.poll();
    const simDt = this.paused ? 0 : dt;
    if (!this.paused) for (const x of this.input.take()) this.act(x);
    // movement
    this.rig.look(inp.lookDX, inp.lookDY);
    if (inp.zoom) this.rig.dist = Math.max(2.5, Math.min(9, this.rig.dist + inp.zoom * 0.5));
    const st = R.stageOf(S.age), riding = !!(S.riding && S.inventions.bicycle && S.inventions.bicycle.perfect);
    let speed = 0; const f = this.rig.forward(), r = V.set(-f.z, 0, f.x);
    const wish = new THREE.Vector3().addScaledVector(r, inp.move.x).addScaledVector(f, inp.move.y); const mag = Math.min(1, wish.length());
    if (simDt && !P.ko) {
      if (P.dodgeT > 0) { P.dodgeT -= simDt; a.pos.addScaledVector(P.dodgeDir, (R.has(S, 'shade-dash') ? 13 : 11) * simDt); }
      else if (mag > 0.05) {
        wish.normalize(); speed = (mag < 0.55 && !inp.keyboard ? 2.6 : 5.2) * st.speed * (inp.sprint ? 1.45 : 1) * (riding ? 1.45 : 1) * (1 + (S.traits.wild || 0) * 0.02);
        a.pos.addScaledVector(wish, speed * simDt);
        const ty = Math.atan2(wish.x, wish.z); let dy = ty - a.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2; a.yaw += dy * Math.min(1, simDt * 12);
      }
      this.world.col.resolve(a.pos, 0.4 * st.scale + 0.05);
      a.pos.x = Math.max(-LIMIT, Math.min(LIMIT, a.pos.x)); a.pos.z = Math.max(-LIMIT, Math.min(LIMIT, a.pos.z));
    }
    a.pos.y = heightAt(a.pos.x, a.pos.z); P.speedNow = speed;
    if (a.slime) a.moving = speed;
    else if (!a.once && !P.ko) a.play(riding && speed > 0 ? 'Idle' : speed > 6 ? 'Running_A' : speed > 0.1 ? (speed > 3.5 ? 'Running_A' : 'Walking_A') : 'Idle', { speed: speed > 6 ? 1.25 : 1 });
    a.update(simDt || dt * 0.0001);
    if (this.bike && this.bike.visible) { this.bike.position.copy(a.pos); this.bike.rotation.y = a.yaw; for (const w of this.wheels) w.rotation.x += speed * simDt * 3; a.root.position.y = a.pos.y + (a.slime ? 0.55 : 0.42); }
    if (this.lamp && this.lamp.visible) this.lamp.position.set(a.pos.x, a.pos.y + 2.2, a.pos.z);
    // timers
    P.atkCd = Math.max(0, P.atkCd - simDt); P.coreCd = Math.max(0, P.coreCd - simDt); P.dodgeCd = Math.max(0, P.dodgeCd - simDt); P.iframes = Math.max(0, (P.iframes || 0) - simDt); P.insight = Math.max(0, P.insight - simDt);
    P.regenT -= simDt; if (P.regenT <= 0 && P.hp < P.maxHp && !P.ko) { P.hp = Math.min(P.maxHp, P.hp + P.maxHp * 0.02 * simDt * 2); if (Math.random() < 0.05) this.hud(); }
    const coreMax = 6 * (R.has(S, 'silent-cast') ? 0.65 : 1); $('#core-cd').style.height = (P.coreCd / coreMax * 100).toFixed(1) + '%';
    for (let i = this.later.length - 1; i >= 0; i--) { const L = this.later[i]; L.t -= simDt; if (L.t <= 0) { this.later.splice(i, 1); L.fn(); } }
    // world sim
    if (simDt) {
      for (const m of this.mobs) m.update(simDt);
      if (this.companion) this.companion.update(simDt);
      for (const n of this.world.nodes) if (!n.ready) { n.t -= simDt; if (n.t <= 0) { n.ready = true; if (n.obj) n.obj.visible = true; } }
      const dc = Math.hypot(a.pos.x - CAMP.x, a.pos.z - CAMP.z);
      if (this.campState === 'idle' && dc < 17 && this.mobs.some((m) => m.type === 'bandit' && m.alive())) { this.campState = 'fight'; UIK.banner('Skirmish! Three Thornhat raiders block the path.', { icon: '⚠', kind: 'bad' }); for (const m of this.mobs) if (m.type === 'bandit') m.aggro = 20; }
      if (S.origin === 'slime' && !S.flags.leftHollow && Math.hypot(a.pos.x - HOLLOW.x, a.pos.z - HOLLOW.z) > HOLLOW.r + 14) { S.flags.leftHollow = true; UIK.banner('You squeeze out of Glimmer Hollow into the wide world!', { icon: '🫧', kind: 'good' }); }
      const prev = E.time; E.time = (E.time + simDt * E.daySpeed) % 24; if (E.time < prev) { S.day++; } E.time = prev; // updateSky advances it
      this.saveT += simDt; if (this.saveT > 12) { this.saveT = 0; this.save(); this.refreshCrops(); }
    }
    for (const n of this.npcs) n.actor.update(dt);
    if (this.npcs.length && !this.npcT) { this.npcT = 1; }
    // interaction prompt + tame button
    if (!this.paused) {
      const c = this.cur = this.findInteract(); const use = $('#use');
      if (c) { if (use.hidden || $('#use-t').textContent !== c.label) { use.hidden = false; $('#use-t').textContent = c.label; } } else if (!use.hidden) use.hidden = true;
      const tt = this.tameTarget(); $('#ctl-tame').hidden = !tt;
      this.lastFoeT -= dt; const fo = this.lastFoe; const show = fo && this.lastFoeT > 0 && fo.alive();
      $('#foe').hidden = !show; if (show) { $('#foe-name').textContent = `${fo.name}${fo.hp / fo.maxHp <= 0.5 && fo.type !== 'bandit' ? ' · can be tamed' : ''}`; UIK.bar($('#foe-bar'), fo.hp / fo.maxHp); }
      const z = this.zoneAt(a.pos); if (z !== this.zoneName) { this.zoneName = z; $('#zone-name').textContent = z; }
    }
    // camera + see-through
    const headH = (a.slime ? 0.7 : 1.5) * (a.slime ? a.root.scale.y : st.scale) + (riding ? 0.4 : 0);
    this.rig.update(dt, a.pos, (x, z) => heightAt(x, z), headH, (h, w) => this.world.col.firstHit(h, w));
    FADEU.fsCam.value.copy(this.camera.position); FADEU.fsHead.value.set(a.pos.x, a.pos.y + headH, a.pos.z);
    E.updateSky(simDt, a.pos); E.sky.position.copy(this.camera.position); E.updateWeather(simDt, a.pos);
    const inHollow = Math.hypot(a.pos.x - HOLLOW.x, a.pos.z - HOLLOW.z) < HOLLOW.r + 6;
    this.ambience.update(dt, { wind: inHollow ? 0.1 : 0.35, night: E.night || 0, indoor: false });
    this.world.update(t);
    if (this.mode === 'play' && !this.paused && Math.random() < dt * 0.5) this.refreshCrops();
    // fx + floating numbers
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const x = this.fx[i]; x.t += dt; const k = x.t / x.dur;
      if (x.el) { V2.copy(x.pos).project(this.camera); if (V2.z > 1) x.el.style.opacity = 0; else { x.el.style.transform = `translate(${((V2.x + 1) / 2 * innerWidth).toFixed(0)}px, ${((1 - V2.y) / 2 * innerHeight - k * 40).toFixed(0)}px) translate(-50%, -50%)`; x.el.style.opacity = String(1 - Math.max(0, k - 0.6) / 0.4); } }
      if (x.mesh) { if (x.r) x.mesh.scale.setScalar(1 + k * x.r * 2); x.mesh.material.opacity = 1 - k; }
      if (k >= 1) { if (x.el) x.el.remove(); if (x.mesh) { this.scene.remove(x.mesh); x.mesh.geometry.dispose(); x.mesh.material.dispose(); } this.fx.splice(i, 1); }
    }
    E.render();
  }
  zoneAt(p) {
    if (Math.hypot(p.x - TOWN.x, p.z - TOWN.z) < TOWN.r + 2) return 'Brightwater';
    if (Math.hypot(p.x - HOLLOW.x, p.z - HOLLOW.z) < HOLLOW.r + 6) return 'Glimmer Hollow';
    if (Math.hypot(p.x - CAMP.x, p.z - CAMP.z) < 20) return 'Thornhat Camp';
    if (Math.hypot(p.x - PLOT.x, p.z - PLOT.z) < PLOT.r + 4) return this.S.land.hillcrest ? 'Your Land · Hillcrest' : 'Hillcrest Plot';
    return p.z < -48 ? 'Whisperwood' : 'Brightwater Fields';
  }
}

const game = new Game();
game.boot().catch((e) => { console.error(e); window.Fatespark.errors.push(String(e && e.stack || e)); const s = $('#splash'); if (s) s.insertAdjacentHTML('beforeend', `<p style="position:fixed;bottom:20px;left:0;right:0;text-align:center;color:#ff8aa8">Something went wrong starting the game. Try reloading.</p>`); });
