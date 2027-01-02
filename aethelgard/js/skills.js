// The 25 Awakening skills, each with a visible effect in combat or exploration (names original; mechanics per the design doc).
import * as THREE from 'three';
import { makeHumanoid } from './actors.js';

const R = window.AethRules, SY = window.AethSystems;
const tmp = new THREE.Vector3();

export class Skills {
  constructor(game) {
    this.g = game; this.cd = {}; this.barrier = 0; this.barrierMax = 0; this.absorbed = 0; this.devourBuff = 0; this.runeT = 0; this.partyBuff = 0; this.ambush = false; this.ambushT = 0;
    this.dreadOn = false; this.superArmor = 0; this.lastStandUsed = false; this.bountyMark = null; this.bountyT = 0; this.spellAlt = 0; this.riftSight = 0; this.trailT = 0; this.hot = 0; this.traps = []; this.allies = [];
  }
  get S() { return this.g.S; }
  ready(id) { return (this.cd[id] || 0) <= 0; }
  cdFrac(id) { const s = R.SKILL[id]; return s && s.cd ? Math.max(0, (this.cd[id] || 0) / s.cd) : 0; }
  use(slot) {
    const id = this.S.skills[slot]; const s = R.SKILL[id]; if (!s) return;
    const g = this.g, P = g.player;
    if (P.dead) return;
    if (s.kind === 'passive') return this.passiveInfo(id);
    if (!this.ready(id)) { g.ui.toast(`${s.name} recharging`, 'bad'); return; }
    if (s.kind !== 'toggle' && P.mp < s.mp) { g.ui.toast('Not enough mana', 'bad'); window.UIKit?.sfx('error'); return; }
    const ok = this['do_' + id] ? this['do_' + id](s) : false;
    if (ok === false) return;
    if (s.kind !== 'toggle') P.mp = Math.max(0, P.mp - s.mp);
    this.cd[id] = s.cd; window.UIKit?.sfx('skill'); window.UIKit?.haptic('tap');
    g.ui.skillFlash(slot, s);
    SY.progress(this.S, {});
  }
  pot(id) { return R.skillPotency(this.S.skills, id); }
  atk() { return this.g.combat.playerAtk(); }
  ppos(h = 1.1) { const p = this.g.player.actor.pos; return new THREE.Vector3(p.x, p.y + h, p.z); }
  fwd() { const a = this.g.player.actor; return new THREE.Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw)); }
  need(range, what = 'foe') { const t = this.g.combat.target(range); if (!t) { this.g.ui.toast(`No ${what} in range`, 'bad'); } return t; }
  faceTo(e) { const a = this.g.player.actor; a.yaw = Math.atan2(e.pos.x - a.pos.x, e.pos.z - a.pos.z); }
  aoe(center, r, dmg, o = {}) { let n = 0; for (const e of [...this.g.combat.enemies]) { if (e.dead || e.deathT != null || e.yielded) continue; if (Math.hypot(e.pos.x - center.x, e.pos.z - center.z) <= r) { this.g.combat.damageEnemy(e, dmg, o); n++; } } return n; }
  passiveInfo(id) {
    const m = { laststand: this.lastStandUsed ? 'Last Stand spent this encounter.' : 'Last Stand is ready: you will survive one lethal hit.', deathecho: this.echoText() };
    this.g.ui.toast(m[id] || R.SKILL[id].desc, 'info');
  }
  echoText() { const h = this.g.combat.lastHits[this.g.combat.lastHits.length - 1]; return h ? `Death Echo: last hit — ${h.by}, ${h.dmg} damage.` : 'Death Echo: no hits recorded yet.'; }

  // ---------- Martial & Vanguard ----------
  do_devourer(s) {
    const g = this.g, P = g.player; let ate = 0;
    g.combat.proj = g.combat.proj.filter((p) => { if (!p.player && p.m.position.distanceTo(P.actor.pos) < 7) { p.m.parent?.remove(p.m); ate++; return false; } return true; });
    const e = g.combat.target(5);
    if (!e && !ate) { g.ui.toast('Nothing to devour nearby', 'bad'); return false; }
    if (e) { this.faceTo(e); g.combat.damageEnemy(e, this.atk() * 1.4 * this.pot('devourer'), { skill: 'devourer', melee: true }); }
    P.actor.playOnce('1H_Melee_Attack_Stab', { speed: 1.6 });
    this.devourBuff = 15; P.ctrl.st = P.ctrl.stMax; P.hp = Math.min(P.maxHp, P.hp + P.maxHp * 0.12 + ate * 5);
    g.fx.burst(this.ppos(), 0xc0103a, 30, 5, 0.5, 0.7, 0.2); g.numbers.add(this.ppos(2), ate ? `Devoured ${ate} projectile${ate > 1 ? 's' : ''}` : '+ATK · +Stamina', 'heal');
  }
  do_bastion() {
    const uses = (this.S.flags.bastionUses = (this.S.flags.bastionUses || 0) + 1);
    this.barrierMax = this.barrier = Math.round((30 + this.S.level * 6 + Math.min(uses, 20) * 2) * this.pot('bastion')); this.absorbed = 0; this.barrierT = 10;
    this.g.fx.ring(this.g.player.actor.pos, 2.2, 0x8c7bff, 0.9); this.g.ui.toast(`Bastion Ward: ${this.barrier} barrier (evolved ×${uses})`, 'info');
    this.g.player.actor.playOnce('Block', { speed: 1.5 });
  }
  checkBastion() {
    if (this.barrierMax && (this.absorbed >= this.barrierMax * 0.6 || this.barrier <= 0)) {
      const p = this.g.player.actor.pos; this.g.fx.ring(p, 5.5, 0xb89bff, 0.7); this.g.fx.burst(this.ppos(), 0xb89bff, 30, 7, 0.45);
      const n = this.aoe(p, 5.5, this.atk() * 1.2 * this.pot('bastion'), { skill: 'bastion', knock: 3 }); this.g.ui.toast(`Counter-aura! Hit ${n}`, 'gold'); this.barrierMax = 0; this.barrier = 0;
    }
  }
  do_starfall() {
    const e = this.need(4.5); if (!e) return false; this.faceTo(e); const g = this.g;
    g.player.actor.playOnce('2H_Melee_Attack_Spin', { speed: 1.8 });
    for (let i = 0; i < 6; i++) setTimeout(() => { if (e.dead || e.deathT != null) return; g.combat.damageEnemy(e, this.atk() * 0.45 * this.pot('starfall'), { skill: 'starfall', melee: true }); e.stun = Math.max(e.stun, 0.18); g.fx.burst(tmp.copy(e.pos).setY(e.pos.y + 1.2), 0xffe08a, 8, 4, 0.3, 0.4); }, i * 95);
    if (e.armored) { e.armored = false; setTimeout(() => g.numbers.add(e.pos.clone().setY(e.pos.y + e.def.h + 0.8), 'ARMOR BROKEN', 'crit'), 600); }
  }
  tryLastStand() {
    if (!this.S.skills.includes('laststand') || this.lastStandUsed) return false;
    this.lastStandUsed = true; this.superArmor = 3; this.g.banner('LAST STAND! You refuse to fall.', 'gold'); this.g.fx.burst(this.ppos(), 0xffb84d, 40, 6, 0.5); this.g.ui.celebrate?.('Last Stand', '1 HP · super armor');
    return true;
  }
  do_siegebreaker() {
    const g = this.g, p = g.player.actor.pos; g.player.actor.playOnce('2H_Melee_Attack_Spin', { speed: 1.2 });
    setTimeout(() => { g.fx.ring(p, 6, 0xff9a50, 0.6); g.fx.burst(this.ppos(0.3), 0xc08a50, 40, 7, 0.55, 0.8); g.rig.shake = 1.2;
      for (const e of [...g.combat.enemies]) if (!e.dead && e.deathT == null && !e.yielded && e.pos.distanceTo(p) < 6) { const arm = e.armored; g.combat.damageEnemy(e, this.atk() * 1.6 * this.pot('siegebreaker') * (arm ? 2 : 1), { skill: 'siegebreaker', knock: 6, pierce: true }); e.stun = Math.max(e.stun, 0.6); } }, 350);
  }
  // ---------- Arcane & Elemental ----------
  do_silentcast() {
    const g = this.g, e = g.combat.target(24); const frost = (this.spellAlt++ % 2) === 1;
    const from = this.ppos(1.4).add(this.fwd().multiplyScalar(0.6)); const to = e ? e.pos.clone().setY(e.pos.y + e.def.h * 0.55) : from.clone().add((g.rig.first ? g.rig.aimDir() : this.fwd()).multiplyScalar(24));
    const mag = R.ITEMS[this.S.equip.weapon]?.mag || 0;
    g.combat.projectile(from, to, { player: true, dmg: (this.atk() * 0.9 + mag * 1.5) * this.pot('silentcast'), kind: 'orb', color: frost ? 0x7fe3ff : 0xff7a30, speed: 30, element: frost ? 'frost' : 'fire', skill: 'silentcast', onHit: frost ? (en) => { en.slow = 3; } : null });
    g.player.actor.playOnce('Spellcast_Shoot', { speed: 2 });
  }
  do_cataclysm() {
    const g = this.g, P = g.player; if (P.mp < 30) { g.ui.toast('Cataclysm needs at least 30 mana', 'bad'); return false; }
    const e = g.combat.target(26); const at = e ? e.pos.clone() : P.actor.pos.clone().add(this.fwd().multiplyScalar(10)); at.y = g.world.ground(at.x, at.z, at.y + 2);
    const pool = P.mp; P.mp = 0; P.actor.playOnce('Spellcast_Long', { speed: 1.4 });
    g.fx.ring(at, 8, 0xff5ad0, 0.9, true);
    setTimeout(() => { g.fx.burst(at.clone().setY(at.y + 0.5), 0xff8a40, 80, 12, 0.9, 1.1); g.fx.burst(at.clone().setY(at.y + 1), 0xff5ad0, 60, 9, 0.7, 1); g.rig.shake = 1.5; const n = this.aoe(at, 8, (pool * 2.2 + this.atk()) * this.pot('cataclysm'), { skill: 'cataclysm', knock: 5 }); g.ui.toast(`Cataclysm! ${n} struck`, 'gold'); }, 800);
    P.ctrl.exhausted = 8; this.exhausted = 8; g.ui.toast('Exhausted…', 'bad');
    return true;
  }
  do_heartgrip() {
    const e = this.need(14); if (!e) return false; const g = this.g;
    g.player.actor.playOnce('Spellcast_Shoot', { speed: 1.6 }); g.fx.burst(tmp.copy(e.pos).setY(e.pos.y + 1.2), 0x3dff8a, 26, 3, 0.45, 0.8, 0.1);
    if (!e.def.boss && e.hp / e.maxHp < 0.25) { g.numbers.add(e.pos.clone().setY(e.pos.y + e.def.h + 0.6), 'EXECUTED', 'crit'); e.pact = false; g.combat.damageEnemy(e, e.hp + 999, { skill: 'heartgrip', pierce: true }); }
    else { e.stun = 2.5 * this.pot('heartgrip'); e.state = e.state === 'attack' ? 'chase' : e.state; g.numbers.add(e.pos.clone().setY(e.pos.y + e.def.h + 0.6), 'STUNNED', 'info'); g.combat.damageEnemy(e, this.atk() * 0.5, { skill: 'heartgrip' }); }
  }
  do_phantomhand() {
    const e = this.need(18); if (!e) return false; const g = this.g, p = g.player.actor.pos; const d = e.pos.distanceTo(p);
    const dir = tmp.subVectors(e.pos, p).setY(0).normalize();
    if (d < 7) { e.pos.addScaledVector(dir, 9 * this.pot('phantomhand')); g.numbers.add(e.pos.clone().setY(e.pos.y + 2), 'SHOVED', 'info'); }
    else { e.pos.copy(p).addScaledVector(dir, 2.2); g.numbers.add(e.pos.clone().setY(e.pos.y + 2), 'PULLED', 'info'); }
    e.state = 'chase'; e.cd = Math.max(e.cd, 1.2); e.stun = 0.5; e.actor.cancelOnce(); g.fx.burst(tmp.copy(e.pos).setY(e.pos.y + 1), 0xd0e0ff, 14, 2, 0.5, 0.5);
    g.player.actor.playOnce('Spellcast_Shoot', { speed: 2 });
  }
  do_riftattune() { this.riftSight = 20; this.g.ui.toast('Rift Sight: hidden rift energy revealed', 'info'); this.g.fx.ring(this.g.player.actor.pos, 30, 0x9b6bff, 1.2); this.g.revealHidden?.(true); }
  // ---------- Stealth / Mobility / Survival ----------
  do_umbral() {
    const e = this.need(15); if (!e) return false; const g = this.g, a = g.player.actor;
    g.fx.burst(this.ppos(), 0x20102a, 30, 3, 0.6, 0.7);
    const behind = new THREE.Vector3(Math.sin(e.actor.yaw), 0, Math.cos(e.actor.yaw)).multiplyScalar(-1.6); a.pos.copy(e.pos).add(behind); a.pos.y = g.world.ground(a.pos.x, a.pos.z, a.pos.y + 2); this.faceTo(e);
    this.ambush = true; this.ambushT = 4; g.fx.burst(this.ppos(), 0x6a3dff, 30, 3, 0.6, 0.7); g.ui.toast('Ambush ready: next strike crits ×2.5', 'gold');
  }
  do_pilfer() {
    const e = this.need(5); if (!e) return false; const g = this.g; if (e.pilfered) { g.ui.toast('Already picked clean', 'bad'); return false; }
    e.pilfered = true; g.player.actor.playOnce('PickUp', { speed: 2 });
    if (e.def.human && !e.def.boss) { e.disarmed = true; g.numbers.add(e.pos.clone().setY(e.pos.y + 2.2), 'DISARMED', 'info'); SY.give(this.S, Math.random() < 0.5 ? 'lockpick' : 'p_health'); g.ui.toast('Pilfered their kit — they fight at half strength', 'gold'); }
    else { const d = (e.def.drops || []).find(([id]) => id !== 'gold' && R.ITEMS[id]?.slot !== 'key') || ['p_ration']; SY.give(this.S, d[0]); g.ui.toast('Pilfered: ' + R.ITEMS[d[0]].name, 'gold'); }
  }
  do_blinkgate() {
    const g = this.g, a = g.player.actor; const dir = g.rig.aimDir(); const start = g.camera.position.clone(); let hit = null;
    for (let t = 2; t <= 26; t += 0.5) { const p = start.clone().addScaledVector(dir, t); const gy = g.world.ground(p.x, p.z, p.y); if (p.y <= gy + 0.2) { hit = p.setY(gy); break; } }
    if (!hit) { hit = a.pos.clone().add(g.rig.forward().multiplyScalar(14)); hit.y = g.world.ground(hit.x, hit.z, a.pos.y + 3); }
    if (hit.distanceTo(a.pos) > 22) hit = a.pos.clone().add(tmp.subVectors(hit, a.pos).setY(0).normalize().multiplyScalar(22)), hit.y = g.world.ground(hit.x, hit.z, a.pos.y + 3);
    g.fx.burst(this.ppos(), 0x59d6ff, 24, 3, 0.5, 0.5); a.pos.copy(hit); g.col.resolve(a.pos, a.radius); a.vel.set(0, 0, 0); g.fx.burst(this.ppos(), 0xff7ad9, 24, 3, 0.5, 0.5);
  }
  do_wayfinder() { this.trailT = 10; this.g.ui.toast('Wayfinder: follow the glowing trail', 'info'); }
  // ---------- Crafting / Utility / Economy ----------
  do_oracle() {
    const e = this.need(20, 'foe to analyze'); if (!e) return false; e.analyzed = true;
    const drops = (e.def.drops || []).map(([id]) => (id === 'gold' ? 'gold' : R.ITEMS[id]?.name)).join(', ');
    this.g.ui.infoCard(`🧠 ${e.name}`, `HP ${Math.ceil(e.hp)}/${e.maxHp} · Weak to: ${e.def.weak || 'nothing'}${e.armored ? ' · Armored (break with Starfall/Siegebreaker)' : ''}<br>Drops: ${drops || '—'}<br><small>Recipes: 3 ores/cores → Transmute gear. +20% damage to this foe.</small>`);
  }
  do_voidsatchel() { if (this.S.rations <= 0) { this.g.ui.toast('No rations left in the void today', 'bad'); return false; } this.S.rations--; this.hot = 5; this.g.player.actor.playOnce('Use_Item', { speed: 1.5 }); this.g.ui.toast(`Field ration (${this.S.rations} left today)`, 'info'); }
  do_transmute() {
    const g = this.g, S = this.S; const foes = g.combat.nearestEnemy(g.player.actor.pos, 20, true);
    const mats = ['m_ore', 'm_core', 'm_pelt'].map((id) => [id, SY.count(S, id)]).filter(([, n]) => n > 0); const total = mats.reduce((a, [, n]) => a + n, 0);
    if (!foes && total >= 3) {
      let left = 3; for (const [id, n] of mats) { const k = Math.min(n, left); SY.take(S, id, k); left -= k; if (!left) break; }
      const pool = mats[0][0] === 'm_core' ? ['w_staff', 'a_chain', 'w_fang'] : mats[0][0] === 'm_pelt' ? ['a_leather', 'a_leather', 'w_iron'] : ['w_iron', 'a_chain', 'w_fang'];
      const id = pool[Math.floor(Math.random() * pool.length)]; SY.give(S, id); g.ui.lootToast([{ icon: R.ITEMS[id].icon, label: 'Transmuted ' + R.ITEMS[id].name, rarity: R.ITEMS[id].rarity }]); g.fx.burst(this.ppos(), 0xffd36b, 30, 3, 0.4);
      return true;
    }
    const p = g.player.actor.pos.clone(); const ring = g.fx.ring(p, 2.5, 0xffd36b, 12, true); this.traps.push({ p, t: 12, ring, hit: new Set() }); g.ui.toast('Spike trap conjured', 'info');
  }
  do_appraiser() {
    const S = this.S; let relics = 0; for (const it of S.inv) if (it.id === 'r_relic' && !it.appraised) { it.appraised = true; relics += it.n; }
    const total = S.inv.reduce((a, it) => a + R.price(it.id, { selling: true, appraiser: true }) * it.n * (it.appraised ? R.ITEMS[it.id].trueValue / R.ITEMS[it.id].value : 1), 0);
    this.g.ui.infoCard('💎 Appraiser\'s Eye', `${relics ? `Appraised ${relics} relic${relics > 1 ? 's' : ''}: each is worth ${R.ITEMS.r_relic.trueValue} gold to a merchant.<br>` : ''}Your pack's true resale value: <b>${Math.round(total)} gold</b>.`);
  }
  do_runic() { this.runeT = 30 * this.pot('runic'); this.g.ui.toast('Flame rune engraved: +30% fire damage', 'gold'); this.g.fx.burst(this.ppos(1.2), 0xff7a30, 24, 2, 0.35); this.g.player.actor.playOnce('Use_Item', { speed: 1.5 }); }
  // ---------- Command / Social / Soulbound ----------
  do_soulnaming() {
    const g = this.g, S = this.S; const thr = SY.cleanseThreshold(S); const beast = g.combat.nearestEnemy(g.player.actor.pos, 7, false, (e) => e.def.beast && e.hp / e.maxHp < thr && !e.def.boss);
    if (beast) {
      if (beast.corrupt && g.demon) g.demon.cleanseEnemy(beast, 'soul'); // Soul Naming burns the corruption out as it binds
      const sp = beast.def.beast; beast.deathT = 0.01; beast.hp = 0;
      g.fx.burst(tmp.copy(beast.pos).setY(beast.pos.y + 1), 0x59d6ff, 40, 4, 0.5, 0.9);
      const c = SY.addCompanion(S, sp, null, { soul: true }); SY.setActive(S, c.id); g.refreshCompanion(); g.ui.askName(c); return true;
    }
    const comp = g.companion; const t = g.combat.target(20);
    if (comp && t) { comp.forced = t; g.ui.toast(`${comp.data.name}, attack!`, 'info'); return true; }
    g.ui.toast(`Weaken a beast below ${Math.round(thr * 100)}% HP, then name it`, 'info'); return false;
  }
  do_dread() { this.dreadOn = !this.dreadOn; this.g.ui.toast(this.dreadOn ? 'Dread Aura: ON' : 'Dread Aura: off', this.dreadOn ? 'bad' : 'info'); }
  do_pact() {
    const g = this.g; const e = g.combat.nearestEnemy(g.player.actor.pos, 9, false, (x) => x.def.human && !x.yielded && x.type !== 'warden');
    if (!e) { g.ui.toast('Offer a Binding Pact to a bandit or duelist (talk to Kael in Lumina)', 'info'); return false; }
    e.pact = true; e.state = 'chase'; e.hostile = true; g.banner(`Binding Pact sealed with ${e.name}: a non-lethal duel. Wager: their loot and favor.`, 'gold');
  }
  do_partylink() {
    const g = this.g, P = g.player; const c = g.companion;
    this.partyBuff = 10 * this.pot('partylink'); P.hp = Math.min(P.maxHp, P.hp + P.maxHp * 0.15); g.fx.ring(P.actor.pos, 3, 0x6dffb0, 0.8);
    if (c) { c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.15); g.fx.burst(tmp.copy(c.actor.pos).setY(c.actor.pos.y + 1), 0x6dffb0, 20, 3, 0.4); g.ui.toast(`Rally with ${c.data.name}: +20% attack`, 'gold'); }
    else { const sq = makeHumanoid(g, 'knight', { tint: '#59d6ff', glow: 0x2a6aff, height: 1.8 }); if (sq) { sq.pos.copy(P.actor.pos).add(new THREE.Vector3(1.5, 0, 1.5)); g.scene.add(sq.root); this.allies.push({ a: sq, t: 20, cd: 0 }); g.ui.toast('An Echo Squire answers the link (20s)', 'gold'); } }
  }
  do_merit() { const e = this.need(25); if (!e) return false; this.bountyMark = e; this.bountyT = 20; this.g.ui.toast(`Bounty marked: ${e.name} (20s, double merit)`, 'gold'); this.g.fx.ring(e.pos, 1.6, 0xffd36b, 1.2); }

  onKill(e) { if (this.S.skills.includes('partylink') && this.g.companion) for (const k of Object.keys(this.cd)) this.cd[k] = Math.max(0, this.cd[k] - 0.5); }
  endEncounter() { this.lastStandUsed = false; }
  update(dt) {
    const g = this.g, P = g.player, S = this.S;
    for (const k of Object.keys(this.cd)) this.cd[k] = Math.max(0, this.cd[k] - dt);
    this.devourBuff = Math.max(0, this.devourBuff - dt); this.runeT = Math.max(0, this.runeT - dt); this.partyBuff = Math.max(0, this.partyBuff - dt); this.superArmor = Math.max(0, this.superArmor - dt);
    if (this.exhausted > 0) this.exhausted -= dt;
    if (this.barrierT > 0) { this.barrierT -= dt; if (this.barrierT <= 0) { this.barrier = 0; this.barrierMax = 0; } }
    if (this.ambushT > 0) { this.ambushT -= dt; if (this.ambushT <= 0) this.ambush = false; }
    if (this.hot > 0) { this.hot -= dt; P.hp = Math.min(P.maxHp, P.hp + P.maxHp * 0.08 * dt); }
    if (this.dreadOn) { g.demon?.dreadCleanse(); P.mp -= (SY.has(S, 'charm_heart') ? 1 : 2) * dt; if (P.mp <= 0) { P.mp = 0; this.dreadOn = false; g.ui.toast('Dread Aura fades (no mana)', 'info'); } for (const e of g.combat.enemies) if (e.pos.distanceTo(P.actor.pos) < 14) e.morale = Math.max(0.3, (e.morale || 1) - dt * 0.08); if (Math.random() < dt * 8) g.fx.burst(this.ppos(0.2), 0x40104a, 2, 1.5, 0.6, 0.8, 0.1); }
    if (this.riftSight > 0) { this.riftSight -= dt; if (this.riftSight <= 0) g.revealHidden?.(false); }
    if (this.bountyT > 0) { this.bountyT -= dt; if (this.bountyT <= 0) this.bountyMark = null; else if (this.bountyMark && Math.random() < dt * 6) g.fx.trail(tmp.copy(this.bountyMark.pos).setY(this.bountyMark.pos.y + this.bountyMark.def.h + 0.5), 0xffd36b, 0.4); }
    if (this.trailT > 0) { this.trailT -= dt; const tg = g.questTarget(); if (tg && Math.random() < dt * 14) { const d = tmp.set(tg.x - P.actor.pos.x, 0, tg.z - P.actor.pos.z); const L = d.length(); if (L > 2) { const k = Math.random() * Math.min(L, 30); const p = P.actor.pos.clone().addScaledVector(d.normalize(), k); p.y = g.world.ground(p.x, p.z, p.y + 2) + 0.4; g.fx.trail(p, 0x6dffb0, 0.5); } } }
    if (this.runeT > 0 && Math.random() < dt * 10) g.fx.trail(this.ppos(1.2).add(this.fwd().multiplyScalar(0.5)), 0xff7a30, 0.25);
    // traps
    this.traps = this.traps.filter((t) => { t.t -= dt; for (const e of g.combat.enemies) if (!e.dead && e.deathT == null && !t.hit.has(e) && Math.hypot(e.pos.x - t.p.x, e.pos.z - t.p.z) < 2.5) { t.hit.add(e); e.slow = 3; e.stun = 0.8; g.combat.damageEnemy(e, this.atk() * 1.3 * this.pot('transmute'), { skill: 'transmute', pierce: true }); g.fx.burst(tmp.copy(e.pos).setY(e.pos.y + 0.4), 0xffd36b, 14, 3, 0.35); } return t.t > 0; });
    // Echo Squire allies
    this.allies = this.allies.filter((al) => {
      al.t -= dt; const a = al.a; const e = g.combat.nearestEnemy(a.pos, 16, true);
      if (e) { const d = a.pos.distanceTo(e.pos); if (d > 2) { const dir = tmp.subVectors(e.pos, a.pos).setY(0).normalize(); a.pos.addScaledVector(dir, 5 * dt); a.yaw = Math.atan2(dir.x, dir.z); a.play('Running_A'); } else { al.cd -= dt; if (al.cd <= 0) { al.cd = 1.1; a.playOnce('1H_Melee_Attack_Chop', { speed: 1.4 }); g.combat.damageEnemy(e, this.atk() * 0.6, { src: 'companion' }); } } }
      else { const d = a.pos.distanceTo(P.actor.pos); if (d > 3) { const dir = tmp.subVectors(P.actor.pos, a.pos).setY(0).normalize(); a.pos.addScaledVector(dir, 5 * dt); a.yaw = Math.atan2(dir.x, dir.z); a.play('Running_A'); } else a.play('Idle'); }
      a.pos.y = g.world.ground(a.pos.x, a.pos.z, a.pos.y + 1); a.update(dt);
      if (al.t <= 0) { g.fx.burst(a.pos.clone().setY(a.pos.y + 1), 0x59d6ff, 24, 3, 0.4); g.scene.remove(a.root); return false; }
      return true;
    });
  }
}
