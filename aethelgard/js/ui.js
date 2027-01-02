// All screens and HUD: title, character creation, Awakening Chamber, HUD bars + compass + quest tracker, dialogue,
// the Tab menu (inventory, skills, journal, map + fast travel, character/reputation, relationships & family, companions,
// guilds, property & business, settings), shops, the forge minigame, farm, settlement, house, death and fade screens.
const R = window.AethRules, C = window.AethContent, SY = window.AethSystems, UIK = window.UIKit;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const PRESETS = [
  { model: 'knight', name: 'Vanguard', icon: '🛡️', desc: 'Plate & shield' },
  { model: 'barbarian', name: 'Wildborn', icon: '🪓', desc: 'Axe & fur' },
  { model: 'mage', name: 'Starseer', icon: '🔮', desc: 'Robes & staff' },
  { model: 'rogue', name: 'Nightblade', icon: '🗡️', desc: 'Leathers & knives' },
  { model: 'rogue-hooded', name: 'Hooded Wanderer', icon: '🧥', desc: 'Cloak & crossbow' },
];

export class UI {
  constructor(game) {
    this.g = game; this.hud = $('#hud'); this.menuTab = 'inventory'; this.awTab = 'martial'; this.picked = [];
    if (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window) document.body.classList.add('touch');
    addEventListener('touchstart', () => document.body.classList.add('touch'), { once: true, passive: true });
    for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => this.closeOverlays());
    $('#tb-menu').addEventListener('click', () => this.openMenu());
    $('#tb-map').addEventListener('click', () => this.openMenu('map'));
    $('#tb-cam').addEventListener('click', () => this.g.toggleCamera());
    $('#btn-respawn').addEventListener('click', () => this.g.respawn());
    this.lastHud = 0;
  }
  // ---------------- small things ----------------
  toast(text, kind = '') { const box = $('#toasts'); const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = text; box.appendChild(t); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => t.remove(), 2900); }
  banner(text, kind) { UIK?.banner(text, { kind, icon: kind === 'gold' ? '✦' : kind === 'bad' ? '⚠️' : '◆' }); }
  infoCard(title, html) { const d = document.createElement('div'); d.className = 'infocard uik-glass'; d.innerHTML = `<h4>${esc(title)}</h4>${html}`; document.body.appendChild(d); setTimeout(() => d.remove(), 5200); }
  lootToast(items) { if (!items.length) return; const rare = items.some((i) => ['rare', 'epic', 'legendary'].includes(i.rarity)); if (rare) { this.g.input.releaseAll(); UIK?.reward({ title: 'Loot!', items, ms: 3500 }); } else this.toast('Looted: ' + items.map((i) => i.icon + ' ' + i.label).join(', '), 'gold'); }
  celebrate(title, sub) { UIK?.celebrate({ title, sub }); }
  hurtFlash() { const h = $('#hurt'); h.classList.add('on'); clearTimeout(this._hf); this._hf = setTimeout(() => h.classList.remove('on'), 120); }
  anyOpen() { return ['#menu', '#dialog', '#panel', '#fade', '#death', '#title', '#create', '#awaken'].some((s) => !$(s).hidden); }
  closeOverlays() { for (const s of ['#menu', '#dialog', '#panel']) $(s).hidden = true; this.g.resume(); UIK?.sfx('close'); }
  // ---------------- title ----------------
  showTitle(save, acctNote) {
    $('#title').hidden = false; this.hud.hidden = true;
    const c = $('#btn-continue');
    if (save && save.created) { c.hidden = false; $('#cont-info').textContent = `${save.name} · Lv ${save.level} · Rank ${R.rankOf(save.merit)}`; } else c.hidden = true;
    $('#acct-note').textContent = acctNote || '';
    c.onclick = () => { UIK?.sfx('confirm'); this.g.continueGame(); };
    $('#btn-new').onclick = () => { UIK?.sfx('tap'); if (save && save.created && !confirm('Start a new Reborn? Your current save will be replaced.')) return; this.showCreate(); };
    $('#btn-title-settings').onclick = () => { this.openMenu('settings', true); };
  }
  // ---------------- create ----------------
  showCreate() {
    $('#title').hidden = true; $('#create').hidden = false; let sel = 0;
    const box = $('#presets');
    box.innerHTML = PRESETS.map((p, i) => `<button type="button" class="preset" role="radio" aria-checked="${i === 0}" data-i="${i}"><span class="pi">${p.icon}</span>${esc(p.name)}<small>${esc(p.desc)}</small></button>`).join('');
    const pick = (i) => { sel = i; box.querySelectorAll('.preset').forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.i === i))); this.g.previewPreset(i); UIK?.sfx('tap'); };
    box.onclick = (e) => { const b = e.target.closest('.preset'); if (b) pick(+b.dataset.i); };
    pick(0);
    $('#cr-back').onclick = () => { $('#create').hidden = true; this.g.toTitle(); };
    $('#cr-next').onclick = () => {
      const name = $('#cr-name').value.trim().replace(/[<>]/g, '').slice(0, 20);
      if (!name) { $('#cr-name').focus(); this.toast('Choose a name', 'bad'); return; }
      $('#create').hidden = true; this.showAwaken({ name, preset: sel });
    };
  }
  // ---------------- Awakening Chamber ----------------
  showAwaken(base, respec = false) {
    this.picked = respec ? [] : []; $('#awaken').hidden = false; this.awBase = base; this.awRespec = respec;
    $('#aw-tabs').innerHTML = C.CATEGORIES ? '' : '';
    $('#aw-tabs').innerHTML = R.CATEGORIES.map((c) => `<button type="button" role="tab" data-cat="${c.id}" class="${c.id === this.awTab ? 'on' : ''}" style="--cat:${c.color}">${c.icon} ${esc(c.short)}</button>`).join('');
    $('#aw-tabs').onclick = (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; this.awTab = b.dataset.cat; this.drawAwaken(); };
    $('#aw-grid').onclick = (e) => { const b = e.target.closest('.sk-card'); if (!b) return; const id = b.dataset.id; const i = this.picked.indexOf(id); if (i >= 0) this.picked.splice(i, 1); else if (this.picked.length < 3) this.picked.push(id); UIK?.sfx(i >= 0 ? 'back' : 'tap'); this.drawAwaken(); };
    $('#aw-confirm').onclick = () => { if (this.picked.length !== 3) return; $('#awaken').hidden = true; UIK?.sfx('levelup'); this.g.finishAwakening(this.awBase, [...this.picked], this.awRespec); };
    this.drawAwaken();
  }
  drawAwaken() {
    $('#aw-tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.cat === this.awTab));
    $('#aw-grid').innerHTML = R.CATEGORIES.map((c) => `<div class="aw-col ${c.id === this.awTab ? 'on' : ''}" style="--cat:${c.color}"><h3 style="color:${c.color}">${c.icon} ${esc(c.name)}</h3>${R.SKILLS.filter((s) => s.cat === c.id).map((s) => {
      const on = this.picked.includes(s.id); return `<button type="button" class="sk-card" data-id="${s.id}" aria-pressed="${on}" ${!on && this.picked.length >= 3 ? 'disabled' : ''} style="--cat:${c.color}"><b><span>${s.icon}</span>${esc(s.name)}<span class="k">${s.kind}${s.cd ? ' · ' + s.cd + 's' : ''}</span></b><p>${esc(s.desc)}</p></button>`; }).join('')}</div>`).join('');
    $('#aw-picked').innerHTML = this.picked.length ? this.picked.map((id) => `<span style="--cat:${R.CAT[R.SKILL[id].cat].color}">${R.SKILL[id].icon} ${esc(R.SKILL[id].name)}</span>`).join('') : '<span>No skills chosen yet</span>';
    const b = R.comboBonus(this.picked); const el = $('#aw-bonus');
    el.className = 'aw-bonus ' + b.type; el.textContent = b.valid ? `${b.name}: ${b.text || 'no bonus'}` : b.text;
    $('#aw-confirm').disabled = !b.valid;
  }
  // ---------------- HUD ----------------
  setupSkillButtons() {
    const S = this.g.S;
    for (let i = 0; i < 3; i++) { const s = R.SKILL[S.skills[i]]; const b = $('#sk' + i); if (!s) { b.hidden = true; continue; } b.hidden = false; b.innerHTML = `<span>${s.icon}</span><span class="sk-n">${esc(s.name.split(' ')[0])}</span>`; b.classList.toggle('passive', s.kind === 'passive'); b.setAttribute('aria-label', `${s.name} (${i + 1})`); b.title = `${s.name} [${i + 1}] — ${s.desc}`; }
    $('.ctl.mount').hidden = !S.companions.some((c) => C.SPECIES[c.species].mount);
    $('#h-name').textContent = S.name;
  }
  skillFlash(i) { const b = $('#sk' + i); b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); }
  focusEnemy(e) { this.foe = e; this.foeT = 6; }
  updateHud(dt) {
    const g = this.g, S = g.S, P = g.player; const now = performance.now();
    if (this.foeT > 0) this.foeT -= dt;
    if (now - this.lastHud < 90) return; this.lastHud = now;
    UIK.bar($('#b-hp'), P.hp / P.maxHp, `${Math.ceil(P.hp)} / ${P.maxHp}`); UIK.bar($('#b-mp'), P.mp / P.maxMp, `${Math.floor(P.mp)} / ${P.maxMp}`); UIK.bar($('#b-st'), P.ctrl.st / P.ctrl.stMax);
    $('#h-lv').textContent = 'Lv ' + S.level; $('#h-rank').textContent = 'Rank ' + R.rankOf(S.merit);
    UIK.count($('#h-gold'), S.gold); UIK.count($('#h-merit'), S.merit);
    $('#hurt').classList.toggle('low', P.hp / P.maxHp < 0.25);
    for (let i = 0; i < 3; i++) { const id = S.skills[i]; const b = $('#sk' + i); if (!id) continue; b.style.setProperty('--cd', g.skills.cdFrac(id).toFixed(3)); b.classList.toggle('toggled', id === 'dread' && g.skills.dreadOn); }
    const e = this.foe; const show = e && this.foeT > 0 && !e.dead && e.deathT == null;
    $('#foe').hidden = !show; if (show) { $('#foe-name').textContent = e.name + (e.armored ? ' 🛡' : '') + (e.analyzed ? ` · weak: ${e.def.weak || '—'}` : '') + (e.pact ? ' · Pact' : ''); UIK.bar($('#foe-bar'), e.hp / e.maxHp); $('#foe').classList.toggle('boss', !!e.def.boss); }
    const h = Math.floor(g.engine.time), m = Math.floor((g.engine.time % 1) * 60);
    const boons = Object.values(C.SHRINES || {}).filter((x) => SY.buffActive(S, x.buff)).map((x) => ' · ' + ({ fury: '🔥', ashskin: '🛡', hunger: '🩸' }[x.buff] || '✦') + x.buffName).join('');
    $('#clock').textContent = `Day ${S.world.day} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}${g.engine.weather === 'rain' ? ' · 🌧' : ''}${S.demon?.bm?.active ? ' · Blood moon' : ''}${boons}`;
    this.updateTracker(); this.updateCompass(); this.updateLabels();
    $('#cross').classList.toggle('on', g.rig.first);
  }
  updateTracker() {
    const S = this.g.S; const act = Object.keys(S.quests).filter((id) => SY.questActive(S, id));
    const main = act.find((id) => id === this.g.trackQuest) || act[0];
    if (!main) { $('#tracker').innerHTML = S.quests.q_arrival ? '' : '<b>The Awakening</b><br>Speak with Mira at the Guild Hall.'; return; }
    const st = SY.questStep(S, main); const q = S.quests[main];
    $('#tracker').innerHTML = `<b>${esc(C.QUESTS[main].name)}</b><br>${esc(st.text)}${st.type === 'kill' ? ` (${q.count}/${st.n})` : ''}`;
  }
  updateCompass() {
    const g = this.g, yaw = g.rig.yaw, p = g.player.actor.pos, S = g.S; const strip = $('#cmp-strip'); const w = strip.clientWidth || 300;
    const heading = (bx, bz) => { const a = Math.atan2(bx - p.x, -(bz - p.z)); let d = a - (-yaw); d = Math.atan2(Math.sin(d), Math.cos(d)); return d; };
    const items = [];
    const camA = -yaw; // heading angle: 0 = north (-z)
    for (const [n, a] of [['N', 0], ['E', Math.PI / 2], ['S', Math.PI], ['W', -Math.PI / 2], ['NE', Math.PI / 4], ['SE', 3 * Math.PI / 4], ['SW', -3 * Math.PI / 4], ['NW', -Math.PI / 4]]) { let d = a - camA; d = Math.atan2(Math.sin(d), Math.cos(d)); items.push([d, n, n.length === 1 ? 'card' : '']); }
    if (!g.player.inDungeon) {
      const way = S.skills.includes('wayfinder');
      for (const poi of C.POIS) { if (poi.cond && !SY.evalCond(S, poi.cond)) continue; const disc = S.discovered.includes(poi.id); if (!disc && !way && Math.hypot(poi.x - p.x, poi.z - p.z) > 140) continue; items.push([heading(poi.x, poi.z), poi.icon, 'poi' + (disc ? '' : ' undisc')]); }
      if (way) for (const e of g.combat.enemies) if (!e.dead && e.hostile && e.pos.distanceTo(p) < 60 && g.combat.playerHostileTo(e)) items.push([heading(e.pos.x, e.pos.z), '●', 'foe']);
    }
    const tq = g.questTarget(); if (tq) items.push([heading(tq.x, tq.z), '◆', 'q']);
    const fov = Math.PI * 0.75;
    strip.innerHTML = items.filter(([d]) => Math.abs(d) < fov / 2).map(([d, t, c]) => `<span class="${c}" style="left:${(50 + d / fov * 100).toFixed(1)}%">${t}</span>`).join('');
  }
  updateLabels() {
    const g = this.g, L = $('#labels'), cam = g.camera, w = innerWidth / 2, h = innerHeight / 2; let html = '';
    const v = g.tmpV;
    for (const n of g.npcs) {
      if (!n.actor.root.visible) continue; const d = n.actor.pos.distanceTo(g.player.actor.pos); if (d > 14) continue;
      v.copy(n.actor.pos); v.y += n.actor.height + 0.5; v.project(cam); if (v.z > 1) continue;
      const q = g.npcHasQuest(n.id);
      html += `<div class="npc-label${q ? ' q' : ''}" style="transform:translate(${(v.x * w + w).toFixed(0)}px,${(-v.y * h + h).toFixed(0)}px) translate(-50%,-100%)">${esc(C.NPCS[n.id].name)}<small>${esc(C.NPCS[n.id].role)}</small></div>`;
    }
    L.innerHTML = html;
  }
  setUse(it) { const b = $('#use'); if (!it) { b.hidden = true; return; } b.hidden = false; $('#use-t').textContent = it.label; }
  // ---------------- dialogue ----------------
  openDialogue(npcId, nodeId) {
    const g = this.g, S = g.S; g.pause(); this.closePanels();
    const res = nodeId ? null : SY.talk(S, npcId); if (res && res.length) g.onQuestResults(res);
    const npc = C.NPCS[npcId]; const node = SY.dialogueNode(S, npcId, nodeId); if (!node) { g.resume(); return; }
    $('#dialog').hidden = false; $('#dlg-name').textContent = npc.name; $('#dlg-role').textContent = npc.role;
    const r = S.rel[npcId]; $('#dlg-aff').textContent = r ? `${r.aff >= 0 ? '♥' : '💢'} ${r.aff} · ${r.status}` : '';
    $('#dlg-text').textContent = node.text;
    const extra = [];
    if (node.id === C.DIALOGUE[npc.dialog].start && npcId !== 'vask') {
      extra.push({ text: '🎁 Give a gift…', act: 'gift' });
      if (npc.romance && r && r.status === 'partner' && SY.canMarry(S, npcId)) extra.push({ text: '💍 Will you marry me?', act: 'marry' });
      if (r && r.status === 'spouse' && !S.household.members.some((m) => m.id === npcId && m.expecting)) extra.push({ text: '🏡 Shall we start a family?', act: 'family' });
    }
    const box = $('#dlg-choices');
    box.innerHTML = node.choices.map((c) => `<button type="button" data-i="${c.i}" class="${c.to === null && /Farewell|Later|Not|Maybe/.test(c.text) ? 'end' : ''}">${esc(c.text)}</button>`).join('') + extra.map((x) => `<button type="button" data-x="${x.act}">${esc(x.text)}</button>`).join('');
    box.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return; UIK?.sfx('tap');
      if (b.dataset.x === 'gift') return this.giftMenu(npcId);
      if (b.dataset.x === 'marry') { if (SY.marry(S, npcId)) { $('#dialog').hidden = true; g.resume(); this.fade('A wedding in Lumina', `${npc.name} says yes. Friends fill the square, lanterns glow, and a new household begins. ♥`, 'Married'); g.save(); } return; }
      if (b.dataset.x === 'family') { SY.planFamily(S, npcId); $('#dialog').hidden = true; g.resume(); this.fade('A quiet evening', 'You talk late into the night about the future — and a family. (In a few days, your household will grow.)', 'Family'); return; }
      const out = SY.choose(S, npcId, node.id, +b.dataset.i); if (!out) return;
      for (const m of out.msgs) this.toast(m, 'gold');
      g.onQuestResults(out.results);
      const more = g.handleActions(out.actions, npcId);
      if (out.next && !more) this.openDialogue(npcId, out.next);
      else if (!more) { $('#dialog').hidden = true; g.resume(); }
      g.refreshNpcs();
    };
    UIK?.sfx('open');
  }
  giftMenu(npcId) {
    const S = this.g.S; const gifts = S.inv.filter((it) => !['key'].includes(R.ITEMS[it.id].slot) && it.id !== S.equip.weapon && it.id !== S.equip.armor);
    $('#dlg-text').textContent = `What will you give ${C.NPCS[npcId].name}? (They like: ${C.NPCS[npcId].likes.map((i) => R.ITEMS[i]?.name).join(', ') || 'kindness'})`;
    $('#dlg-choices').innerHTML = gifts.map((it) => `<button type="button" data-g="${it.id}">${R.ITEMS[it.id].icon} ${esc(R.ITEMS[it.id].name)} ×${it.n}</button>`).join('') + '<button type="button" data-g="" class="end">Never mind</button>';
    $('#dlg-choices').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.g) { const r = SY.giftNpc(S, npcId, b.dataset.g); if (r.ok) this.toast(`${C.NPCS[npcId].name} ${r.liked ? 'loves it! ♥' : 'thanks you.'} (+${r.d})`, r.liked ? 'gold' : 'info'); } this.openDialogue(npcId, C.DIALOGUE[C.NPCS[npcId].dialog].start); };
  }
  closePanels() { $('#panel').hidden = true; $('#menu').hidden = true; }
  // ---------------- generic panel ----------------
  panel(title, html, bind) { this.g.pause(); $('#dialog').hidden = true; $('#panel').hidden = false; $('#panel-title').textContent = title; const b = $('#panel-body'); b.innerHTML = html; if (bind) bind(b); UIK?.sfx('open'); }
  shop(shopId, npcId) {
    const g = this.g, S = g.S, sh = R.SHOPS[shopId]; const apr = S.skills.includes('appraiser');
    const draw = () => {
      const mult = SY.priceMult(S, npcId);
      const buy = sh.stock.map((id) => { const p = Math.max(1, Math.round(R.price(id, { appraiser: apr }) * mult)); const it = R.ITEMS[id]; return `<div class="li r-${it.rarity}"><span class="ic">${it.icon}</span><span class="grow">${esc(it.name)}<small>${it.slot}${it.atk ? ' · ATK ' + it.atk : ''}${it.def ? ' · DEF ' + it.def : ''}</small></span><button class="uik-btn" data-buy="${id}" data-p="${p}" ${S.gold < p ? 'disabled' : ''}>${p} 🪙</button></div>`; }).join('');
      const sell = S.inv.filter((it) => R.ITEMS[it.id].slot !== 'key' && (sh.fence || !R.ITEMS[it.id].stolen)).map((it) => { const base = R.price(it.id, { selling: true, appraiser: apr }); const p = Math.max(1, Math.round((it.appraised ? Math.floor(R.ITEMS[it.id].trueValue * 0.5) : base) / Math.max(0.7, mult))); return `<div class="li"><span class="ic">${R.ITEMS[it.id].icon}</span><span class="grow">${esc(R.ITEMS[it.id].name)} ×${it.n}${it.id === S.equip.weapon || it.id === S.equip.armor ? '<small>equipped</small>' : ''}</span><button class="uik-btn" data-sell="${it.id}" data-p="${p}">Sell ${p}</button></div>`; }).join('');
      $('#panel-body').innerHTML = `<p style="font-size:12px;color:var(--uik-muted)">Prices ×${mult.toFixed(2)} from renown and friendship${apr ? ' · Appraiser\'s Eye: better deals' : ''}. Gold: <b>${S.gold}</b></p><h4>Buy</h4><div class="list">${buy}</div><h4>Sell</h4><div class="list">${sell || '<p>Nothing to sell.</p>'}</div>`;
    };
    this.panel(sh.name, '', (b) => { b.onclick = (e) => { const x = e.target.closest('button'); if (!x) return; const p = +x.dataset.p; if (x.dataset.buy) { if (S.gold >= p && SY.give(S, x.dataset.buy)) { S.gold -= p; UIK?.sfx('coin'); } } else if (x.dataset.sell) { const id = x.dataset.sell; if (SY.take(S, id)) { S.gold += p; UIK?.sfx('coin'); if (R.ITEMS[id].stolen && npcId !== 'sable') SY.crime(S, 'crown', 20, -3); } } draw(); }; });
    draw();
  }
  business() {
    const S = this.g.S; const draw = () => {
      const b = S.business; if (!b) return;
      const stock = b.stock.map((s) => `<div class="li"><span class="ic">${R.ITEMS[s.id].icon}</span><span class="grow">${esc(R.ITEMS[s.id].name)} ×${s.n}<small>worth ~${R.ITEMS[s.id].value}</small></span><input class="price" type="number" min="1" value="${s.price}" data-price="${s.id}" aria-label="Price"> 🪙</div>`).join('') || '<p>Your shelves are empty.</p>';
      const inv = S.inv.filter((it) => !['key'].includes(R.ITEMS[it.id].slot) && it.id !== S.equip.weapon && it.id !== S.equip.armor).map((it) => `<div class="li"><span class="ic">${R.ITEMS[it.id].icon}</span><span class="grow">${esc(R.ITEMS[it.id].name)} ×${it.n}</span><button class="uik-btn" data-stock="${it.id}">Stock 1</button></div>`).join('');
      const sales = (b.sales || []).slice(0, 8).map((s) => `<div class="li"><span class="ic">${R.ITEMS[s.id].icon}</span><span class="grow">${esc(R.ITEMS[s.id].name)}<small>hour ${Math.round(s.hour)}</small></span>+${s.price}</div>`).join('') || '<p>No sales yet.</p>';
      $('#panel-body').innerHTML = `<div class="kv"><div>Till<b>${b.till} 🪙</b></div><div>Clerk<b>${b.clerk ? 'Hired (15/day)' : 'None'}</b></div><div>Items on sale<b>${b.stock.reduce((a, s) => a + s.n, 0)}</b></div></div>
        <div class="row-btns" style="margin:10px 0"><button class="uik-btn gold" data-collect>Collect till</button><button class="uik-btn" data-clerk>${b.clerk ? 'Dismiss clerk' : 'Hire clerk'}</button></div>
        <p style="font-size:12px;color:var(--uik-muted)">Items sell each in-game hour while you are here, or any time with a clerk. Price above value sells slower.</p>
        <h4>On the shelves</h4><div class="list">${stock}</div><h4>Stock from your bag</h4><div class="list">${inv}</div><h4>Recent sales</h4><div class="list">${sales}</div>`;
    };
    this.panel('Corner Market Stall', '', (el) => {
      el.onclick = (e) => { const x = e.target.closest('button'); if (!x) return; if (x.dataset.stock) SY.stockShop(S, x.dataset.stock, 1, R.ITEMS[x.dataset.stock].value); if (x.hasAttribute('data-collect')) { const n = SY.collectTill(S); if (n) UIK?.sfx('coin'); } if (x.hasAttribute('data-clerk')) S.business.clerk = !S.business.clerk; draw(); };
      el.onchange = (e) => { const i = e.target.closest('[data-price]'); if (i) SY.setPrice(S, i.dataset.price, +i.value); };
    });
    draw();
  }
  farm() {
    const S = this.g.S; const draw = () => {
      const f = S.farm; const ready = SY.farmReady(S); const left = f?.crop ? Math.max(0, C.CROPS[f.crop].hours - (S.clock.hours - f.at)) : 0;
      $('#panel-body').innerHTML = f?.crop ? `<p>${C.CROPS[f.crop].name} ${ready ? 'is ready to harvest!' : `is growing — about ${Math.ceil(left)} in-game hours left.`}</p>${ready ? '<button class="uik-btn gold" data-h>Harvest</button>' : ''}`
        : `<p>The soil is turned and waiting.</p><div class="list">${Object.entries(C.CROPS).map(([k, c]) => `<div class="li"><span class="ic">🌱</span><span class="grow">${c.name}<small>${c.hours} h · yields ${c.yield[1]} ${R.ITEMS[c.yield[0]].name}</small></span><button class="uik-btn" data-p="${k}">Plant (${SY.has(S, k === 'wheat' ? 'seed_wheat' : 'seed_herb') ? 'seed' : c.seed + ' 🪙'})</button></div>`).join('')}</div>`;
    };
    this.panel('Your field plot', '', (el) => { el.onclick = (e) => { const x = e.target.closest('button'); if (!x) return; if (x.dataset.p) { if (!SY.plant(S, x.dataset.p)) this.toast('Need a seed or gold', 'bad'); else this.g.refreshFarm(); } if (x.hasAttribute('data-h')) { const r = SY.harvest(S); if (r) { this.lootToast([{ icon: R.ITEMS[r.id].icon, label: r.n + ' ' + R.ITEMS[r.id].name, rarity: 'common' }]); this.g.refreshFarm(); } } draw(); }; });
    draw();
  }
  forge() {
    const S = this.g.S; let scores = [], raf = 0, t0 = 0, kind = 'weapon'; const zone = { l: 0, w: 0 };
    const start = () => { scores = []; next(); };
    const next = () => { zone.w = 14 + Math.random() * 8; zone.l = 10 + Math.random() * (80 - zone.w); const z = $('#fz'); z.style.left = zone.l + '%'; z.style.width = zone.w + '%'; t0 = performance.now(); cancelAnimationFrame(raf); const loop = () => { const x = (Math.sin((performance.now() - t0) / 380) * 0.5 + 0.5) * 100; $('#fm').style.left = x + '%'; $('#fm').dataset.x = x; raf = requestAnimationFrame(loop); }; loop(); };
    const strike = () => { const x = +$('#fm').dataset.x; const c = zone.l + zone.w / 2; const s = Math.max(0, 1 - Math.abs(x - c) / (zone.w * 0.9)); scores.push(s); UIK?.sfx(s > 0.7 ? 'crit' : 'hit'); UIK?.haptic('hit'); $('#fs').textContent = `Strike ${scores.length}/5 · ${s > 0.8 ? 'Perfect!' : s > 0.4 ? 'Good' : 'Miss'}`;
      if (scores.length >= 5) { cancelAnimationFrame(raf); const r = SY.forge(S, scores, kind); if (!r.ok) this.toast(r.why, 'bad'); else this.lootToast([{ icon: R.ITEMS[r.id].icon, label: `Forged ${R.ITEMS[r.id].name} (${Math.round(r.quality * 100)}%)`, rarity: R.ITEMS[r.id].rarity }]); $('#fs').textContent = 'Forge again?'; scores = []; } else next(); };
    this.panel("Borin's Forge", `<p>Strike when the glowing mark is in the gold zone. 5 strikes; the average decides the quality. Costs 2 Iron Ore (you have ${SY.count(S, 'm_ore')}).</p>
      <div class="uik-tabs"><button class="on" data-k="weapon">Weapon</button><button data-k="armor">Armor</button></div>
      <div class="forge-bar"><div class="zone" id="fz"></div><div class="mark" id="fm"></div></div><p id="fs">Ready</p><button class="uik-btn primary" id="fstrike" type="button">🔨 Strike</button>`, (el) => {
      el.querySelector('.uik-tabs').onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; kind = b.dataset.k; el.querySelectorAll('.uik-tabs button').forEach((x) => x.classList.toggle('on', x === b)); };
      $('#fstrike').onpointerdown = (e) => { e.preventDefault(); strike(); };
    });
    start();
    const obs = new MutationObserver(() => { if ($('#panel').hidden) { cancelAnimationFrame(raf); obs.disconnect(); } }); obs.observe($('#panel'), { attributes: true });
  }
  settlement() {
    const S = this.g.S; const draw = () => {
      if (!S.world.highmarch_claimed) { $('#panel-body').innerHTML = '<p>An empty plateau with no lord. Whoever holds the Aethel Sigil and chooses to keep it could claim this land and found a realm. (Act 1 ending: Sovereign.)</p>'; return; }
      const slots = this.g.world.settleSlots.map((_, i) => { const b = S.settlement.buildings.find((x) => x.slot === i); return b ? `<div class="li"><span class="ic">🏠</span><span class="grow">Plot ${i + 1}: ${esc(C.SETTLEMENT_BUILDINGS[b.key].name)}</span></div>` : `<div class="li"><span class="ic">⬜</span><span class="grow">Plot ${i + 1}: empty</span><select data-slot="${i}" aria-label="Build">${'<option value="">Build…</option>' + Object.entries(C.SETTLEMENT_BUILDINGS).filter(([, d]) => !d.needs || SY.evalCond(S, d.needs)).map(([k, d]) => `<option value="${k}">${d.name} · ${d.gold}🪙${Object.entries(d.mats).map(([m, n]) => ` ${n} ${R.ITEMS[m].name}`).join('')}</option>`).join('')}</select></div>`; }).join('');
      const res = [...(S.settlement.residents || []).map((id) => C.NPCS[id]?.name), ...S.companions.filter((c) => c.home === 'settlement').map((c) => c.name + ' (' + C.SPECIES[c.species].name + ')')];
      $('#panel-body').innerHTML = `<div class="kv"><div>Prosperity<b>${SY.prosperity(S)}</b></div><div>Buildings<b>${S.settlement.buildings.length}/6</b></div><div>Residents<b>${res.length}</b></div></div><h4>Plots</h4><div class="list">${slots}</div><h4>Residents</h4><p>${esc(res.join(', ') || 'None yet — recruit NPCs (e.g. Vask) or send tamed monsters to live here from the Companions tab.')}</p>`;
    };
    this.panel('Highmarch — your realm', '', (el) => { el.onchange = (e) => { const s = e.target.closest('[data-slot]'); if (!s || !s.value) return; const r = SY.buildInSettlement(S, s.value, +s.dataset.slot); if (!r.ok) this.toast(r.why, 'bad'); else { this.toast('Built ' + C.SETTLEMENT_BUILDINGS[s.value].name, 'gold'); this.g.world.renderSettlement(S); } draw(); }; });
    draw();
  }
  house(propId) {
    const S = this.g.S, p = C.PROPERTIES[propId];
    if (!S.props.includes(propId)) { this.panel(p.name, `<p>${esc(p.desc)}</p><p>The door is locked. Price: <b>${p.price} 🪙</b></p><button class="uik-btn gold" id="hbuy" ${S.gold < p.price ? 'disabled' : ''}>Buy the house</button>`, () => { $('#hbuy').onclick = () => { if (SY.buyProperty(S, propId)) { UIK?.sfx('reward'); this.toast('You own ' + p.name + '!', 'gold'); this.house(propId); this.g.save(); } }; }); return; }
    const fam = S.household.members.filter((m) => m.house === propId).map((m) => `<div class="li"><span class="ic">${m.role === 'spouse' ? '💞' : '🧒'}</span><span class="grow">${esc(m.id ? C.NPCS[m.id].name : m.name)}<small>${m.role}${m.adopted ? ' (adopted)' : ''}${m.expecting ? ' · a new arrival is coming' : ''}</small></span></div>`).join('') || '<p>An empty, quiet home.</p>';
    this.panel(p.name, `<p>Home. Sleep here to pass the night, heal and save.</p><div class="row-btns"><button class="uik-btn primary" id="hsleep">Sleep until morning</button><button class="uik-btn" id="hadopt">Adopt from the orphanage (50 🪙)</button></div><h4>Household</h4><div class="list">${fam}</div>`, () => {
      $('#hsleep').onclick = () => { this.closeOverlays(); this.g.sleep(); };
      $('#hadopt').onclick = () => { if (S.gold < 50) return this.toast('Need 50 gold for the orphanage fee', 'bad'); const name = prompt('Name your child:', 'Pip'); if (!name) return; S.gold -= 50; SY.adopt(S, null, name.slice(0, 16).replace(/[<>]/g, '')); this.fade('A new family member', `${name} comes home with you, clutching a wooden sword. Welcome home.`, 'Adoption'); };
    });
  }
  recruits() {
    const S = this.g.S; const pool = SY.recruitPool(S);
    const draw = () => { $('#panel-body').innerHTML = `<p>Adventurers looking for a guild. Fee is paid once.</p><div class="list">${pool.map((c) => `<div class="li"><span class="ic">🧑‍🚀</span><span class="grow">${esc(c.name)}<small>power ${c.power}</small></span><button class="uik-btn" data-k="${c.key}" ${S.gold < c.fee || S.guilds.own?.members.some((m) => m.key === c.key) ? 'disabled' : ''}>Recruit ${c.fee} 🪙</button></div>`).join('')}</div>`; };
    this.panel('Recruits at the Gilded Lantern', '', (el) => { el.onclick = (e) => { const x = e.target.closest('[data-k]'); if (!x) return; if (SY.recruit(S, pool.find((c) => c.key === x.dataset.k))) this.toast('Recruited!', 'gold'); draw(); }; });
    draw();
  }
  board() {
    const S = this.g.S; const bounties = [['wolf', 'Wolf pelts wanted', 3], ['bandit', 'Red Hand cutthroats', 2], ['wraith', 'Rift wraiths', 2]];
    this.panel('Guild board', `<p>Standing bounties (Royal Merit on every kill):</p><div class="list">${bounties.map(([k, t, n]) => `<div class="li"><span class="ic">📜</span><span class="grow">${t}<small>defeated so far: ${S.stats.kills[k] || 0}</small></span></div>`).join('')}</div><h4>Your rank</h4><p>Rank ${R.rankOf(S.merit)} · ${S.merit} merit${R.nextRank(S.merit) ? ` · next: Rank ${R.nextRank(S.merit).id} at ${R.nextRank(S.merit).merit}` : ''}</p>`);
  }
  altar() {
    const S = this.g.S; const ok = R.canRespec(S);
    this.panel('Astral Ascent altar', `<p>At Rank C, an Astral Ascent Rift Shard lets a Reborn re-enter the Awakening Chamber and choose again.</p><p>Rank: <b>${R.rankOf(S.merit)}</b> · Shard: <b>${SY.has(S, 'rift_shard') ? 'yes' : 'no'}</b></p><button class="uik-btn primary" id="respec" ${ok ? '' : 'disabled'}>Perform the ritual</button>`, () => { $('#respec').onclick = () => { SY.take(S, 'rift_shard'); this.closeOverlays(); this.g.pause(); this.showAwaken({ name: S.name, preset: S.preset }, true); }; });
  }
  askName(c) { setTimeout(() => { const n = prompt(`Name your ${C.SPECIES[c.species].name}:`, c.name); if (n) { c.name = n.slice(0, 20).replace(/[<>]/g, ''); this.g.refreshCompanion(); this.toast(`${c.name} is bound to you`, 'gold'); } }, 50); }
  // ---------------- fade / death ----------------
  fade(title, text, kicker = '') { return new Promise((res) => { this.g.pause(); $('#fade').hidden = false; $('#fade-k').textContent = kicker; $('#fade-t').textContent = title; $('#fade-p').textContent = text; $('#fade-b').onclick = () => { $('#fade').hidden = true; this.g.resume(); res(); }; }); }
  death(echo) { $('#death').hidden = false; $('#death-echo').textContent = echo || ''; }
  // ---------------- Tab menu ----------------
  openMenu(tab, fromTitle = false) {
    const g = this.g; if (!fromTitle) g.pause(); this.fromTitle = fromTitle; if (tab) this.menuTab = tab; $('#menu').hidden = false; $('#dialog').hidden = true;
    const tabs = fromTitle ? ['settings'] : ['inventory', 'skills', 'journal', 'codex', 'map', 'character', 'people', 'companions', 'guild', 'property', 'settings'];
    const label = { inventory: '🎒 Bag', skills: '✨ Skills', journal: '📖 Journal', codex: '📜 Codex', map: '🗺️ Map', character: '👤 You', people: '💞 People', companions: '🐺 Beasts', guild: '⚜️ Guilds', property: '🏠 Property', settings: '⚙️ Settings' };
    $('#menu-tabs').innerHTML = tabs.map((t) => `<button type="button" role="tab" data-t="${t}" class="${t === this.menuTab ? 'on' : ''}">${label[t]}</button>`).join('');
    $('#menu-tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { this.menuTab = b.dataset.t; UIK?.sfx('tap'); this.openMenu(null, fromTitle); } };
    if (fromTitle) this.menuTab = 'settings';
    this['tab_' + this.menuTab]($('#menu-body'));
    UIK?.sfx('open');
  }
  tab_inventory(el) {
    const S = this.g.S; const draw = () => {
      const w = R.ITEMS[S.equip.weapon], a = R.ITEMS[S.equip.armor];
      el.innerHTML = `<div class="kv"><div>Weapon<b>${w ? w.icon + ' ' + esc(w.name) : '—'}</b></div><div>Armor<b>${a ? a.icon + ' ' + esc(a.name) : '—'}</b></div><div>Bag<b>${S.inv.length}/${R.bagSize(S.skills)}</b></div><div>Gold<b>${S.gold} 🪙</b></div></div><h4>Items</h4><div class="list">${S.inv.map((it) => { const d = R.ITEMS[it.id]; const eq = it.id === S.equip.weapon || it.id === S.equip.armor;
        const act = d.slot === 'weapon' || d.slot === 'armor' ? (eq ? '<span>equipped</span>' : `<button class="uik-btn" data-eq="${it.id}">Equip</button>`) : d.slot === 'use' && it.id !== 'lockpick' ? `<button class="uik-btn" data-use="${it.id}">Use</button>` : '';
        return `<div class="li r-${d.rarity}"><span class="ic">${d.icon}</span><span class="grow">${esc(d.name)} ×${it.n}<small>${d.rarity} ${d.slot}${d.atk ? ' · ATK ' + d.atk : ''}${d.mag ? ' · MAG ' + d.mag : ''}${d.def ? ' · DEF ' + d.def : ''}${it.appraised ? ' · appraised ' + d.trueValue + 'g' : ''}</small>${d.desc ? `<small>${esc(d.desc)}</small>` : ''}</span>${act}</div>`; }).join('')}</div>`;
    };
    el.onclick = (e) => { const x = e.target.closest('button'); if (!x) return; if (x.dataset.eq) { const d = R.ITEMS[x.dataset.eq]; S.equip[d.slot] = x.dataset.eq; this.g.applyEquipment(); UIK?.sfx('confirm'); } if (x.dataset.use) this.g.useItem(x.dataset.use); draw(); };
    draw();
  }
  tab_skills(el) {
    const S = this.g.S; const b = R.comboBonus(S.skills);
    el.innerHTML = `<p><b>${esc(b.name)}</b> — ${esc(b.text || 'no combo bonus')}</p><div class="list">${S.skills.map((id, i) => { const s = R.SKILL[id]; return `<div class="li"><span class="ic">${s.icon}</span><span class="grow"><b>[${i + 1}] ${esc(s.name)}</b> <small>${R.CAT[s.cat].name} · ${s.kind}${s.cd ? ` · ${s.cd}s` : ''}${s.mp ? ` · ${s.mp} mana` : ''}</small><small>${esc(s.desc)}</small></span></div>`; }).join('')}</div><p style="font-size:12px;color:var(--uik-muted)">Respec: reach Rank C, carry an Astral Ascent Rift Shard, and use the altar by the Guild Hall.</p>`;
  }
  tab_journal(el) {
    const S = this.g.S; const ids = Object.keys(S.quests);
    const act = ids.filter((id) => !S.quests[id].done), done = ids.filter((id) => S.quests[id].done);
    const pathTxt = `Crown ${S.path.crown} · Ember Accord ${S.path.accord} · Sovereign ${S.path.sovereign}`;
    el.innerHTML = `<h4>Act 1 — The Sigil</h4><p style="font-size:13px">${S.world.act1 ? `<b>${esc(C.ACT1_ENDINGS[S.world.act1].title)}</b> — ${esc(C.ACT1_ENDINGS[S.world.act1].text)}` : `Your leanings: ${pathTxt}`}</p>
      ${S.demon?.ch1 ? `<h4>Act 2 — The Starless Whisper</h4><p style="font-size:13px">${S.quests.q_whisper?.done ? '<b>Chapter 1 complete.</b> Nyx the Beastcaller is defeated and Vaelgrim\'s story is known. Four Heralds remain — see the 📜 Codex. <i>Chapter 2 (The Iron Hunt) is coming.</i>' : S.flags.regent_pact ? 'The Regent\'s pact with the Starless King is exposed. Follow the corruption to its source.' : 'Something beyond the stars has noticed you.'}</p>` : ''}
      <h4>Active</h4><div class="list">${act.map((id) => { const st = SY.questStep(S, id); return `<div class="li"><span class="ic">◆</span><span class="grow"><b>${esc(C.QUESTS[id].name)}</b><small>${esc(st.text)}</small></span><button class="uik-btn" data-track="${id}">${this.g.trackQuest === id ? 'Tracked' : 'Track'}</button></div>`; }).join('') || '<p>No active quests. Visit Mira at the Guild Hall.</p>'}</div>
      <h4>Completed</h4><div class="list">${done.map((id) => `<div class="li"><span class="ic">✔</span><span class="grow">${esc(C.QUESTS[id].name)}</span></div>`).join('') || '<p>—</p>'}</div>
      <h4>Recent world events</h4><p style="font-size:12px">${(S.events.log || []).slice(0, 6).map((e) => C.EVENTS.find((x) => x.id === e.id)?.name).filter(Boolean).join(' · ') || 'Quiet so far.'}</p>`;
    el.onclick = (e) => { const x = e.target.closest('[data-track]'); if (x) { this.g.trackQuest = x.dataset.track; this.tab_journal(el); } };
  }
  tab_codex(el) {
    const S = this.g.S, d = SY.demon(S), known = (id) => d.codex.includes(id);
    const H = C.HERALDS; const heraldsKnown = known('heralds');
    const card = (ic, title, text, sub = '') => `<div class="li codex"><span class="ic">${ic}</span><span class="grow"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}<small>${esc(text)}</small></span></div>`;
    const lord = known('vaelgrim') ? card('👑', C.DEMON_LORD.name, C.CODEX.vaelgrim.text) : known('first_reborn') ? card('❔', 'The Starless King', C.CODEX.first_reborn.text, 'A name struck from the records…') : card('❔', '???', 'Something beyond the stars. Keep exploring: lore hides in the ruin, the Rift and the Guild Hall.');
    const heralds = Object.entries(H).map(([id, h]) => { const k = known('h_' + id); const st = d.heralds[id] === 'slain' ? 'DEFEATED' : h.status === 'hunting' && k ? 'hunting you' : h.status === 'outlined' ? 'coming in a later chapter' : ''; return heraldsKnown || k ? card(h.icon, h.name, k ? h.text + ' Fought: ' + h.where + '.' : 'Herald of the ' + R.CAT[h.path].name + ' path.', [R.CAT[h.path].short, st].filter(Boolean).join(' · ')) : card('❔', '??? — Herald', 'Herald of the ' + R.CAT[h.path].name + ' path.'); }).join('');
    const lore = Object.entries(C.CODEX).filter(([id, e]) => e.cat !== 'Herald' && id !== 'vaelgrim' && known(id)).map(([, e]) => card(e.cat === 'Lore' ? '📜' : e.cat === 'World' ? '🌍' : '⭐', e.title, e.text, e.cat)).join('');
    const boons = Object.entries(C.SHRINES).map(([id, x]) => SY.buffActive(S, x.buff) ? card('🕯️', x.buffName, x.text, `until hour ${Math.round(d.buffs[x.buff])} · from the ${x.name}`) : '').join('');
    const endings = known('vaelgrim') ? `<h4>Act 3 — The Throne of Stars</h4><p style="font-size:12px;color:var(--uik-muted)">Four fates await at the Throne of Stars: ${Object.values(C.ACT3_ENDINGS).map((e) => esc(e.title)).join(' · ')}.</p>` : '';
    el.innerHTML = `<h4>The Demon Lord</h4><div class="list">${lord}</div><h4>The Five Heralds</h4><div class="list">${heralds}</div>${boons ? `<h4>Dark boons</h4><div class="list">${boons}</div>` : ''}<h4>Lore (${d.codex.length}/${Object.keys(C.CODEX).length})</h4><div class="list">${lore || '<p>Nothing recorded yet.</p>'}</div>
      <p style="font-size:12px;color:var(--uik-muted)">Raids: ${d.raids?.won || 0} defended · ${d.raids?.lost || 0} lost · Beasts cleansed: ${d.cleansed || 0} · hunted: ${d.hunted || 0}</p>${endings}`;
  }
  tab_map(el) {
    const g = this.g, S = g.S; const img = g.mapImage();
    const pos = (x, z) => [((x + 512) / 1024 * 100).toFixed(2), ((z + 512) / 1024 * 100).toFixed(2)];
    const me = g.player.inDungeon ? [pos(C.WORLD.rift.x, C.WORLD.rift.z)] : [pos(g.player.actor.pos.x, g.player.actor.pos.z)];
    const tq = g.questTarget();
    el.innerHTML = `<div class="mapwrap" id="mapwrap"></div><p style="font-size:12px;color:var(--uik-muted);text-align:center">Tap a discovered place to fast travel${g.combat.encounter ? ' (not during combat)' : ''}. ◆ = quest.</p>`;
    const wrap = $('#mapwrap'); wrap.appendChild(img);
    wrap.insertAdjacentHTML('beforeend', C.POIS.filter((p) => !p.cond || SY.evalCond(S, p.cond)).map((p) => { const [x, y] = pos(p.x, p.z); const d = S.discovered.includes(p.id); return `<button class="mk ${d ? '' : 'undisc'}" style="left:${x}%;top:${y}%" data-poi="${p.id}" aria-label="${esc(p.name)}">${p.icon}<span>${d ? esc(p.name) : '?'}</span></button>`; }).join('')
      + (tq ? `<span class="mk q" style="left:${pos(tq.x, tq.z)[0]}%;top:${pos(tq.x, tq.z)[1]}%">◆</span>` : '')
      + `<span class="mk me" style="left:${me[0][0]}%;top:${me[0][1]}%;transform:translate(-50%,-50%) rotate(${(-g.rig.yaw * 180 / Math.PI).toFixed(0)}deg)">🔺</span>`);
    wrap.onclick = (e) => { const b = e.target.closest('[data-poi]'); if (!b) return; const p = C.POIS.find((x) => x.id === b.dataset.poi); if (!S.discovered.includes(p.id)) return this.toast('Undiscovered', 'bad'); if (g.combat.encounter) return this.toast('You cannot fast travel during combat', 'bad'); if (g.player.inDungeon) return this.toast('Leave the Rift first', 'bad'); this.closeOverlays(); g.fastTravel(p); };
  }
  tab_character(el) {
    const S = this.g.S, st = R.stats(S.level), P = this.g.player; const t = SY.title(S);
    const bounty = SY.bountyTotal(S);
    el.innerHTML = `<div class="kv"><div>Name<b>${esc(S.name)}</b></div><div>Title<b>${esc(t.name)}</b></div><div>Level<b>${S.level}</b></div><div>XP<b>${S.xp}/${R.xpForLevel(S.level)}</b></div><div>Rank<b>${R.rankOf(S.merit)} (${S.merit} merit)</b></div><div>Karma<b>${S.rep.karma >= 0 ? '😇' : '😈'} ${S.rep.karma}</b></div><div>Fame<b>⭐ ${S.rep.fame}</b></div><div>Bounty<b>${bounty ? bounty + ' 🪙 (guards may attack)' : 'none'}</b></div>
      <div>Health<b>${P.maxHp}</b></div><div>Mana<b>${P.maxMp}</b></div><div>Attack<b>${Math.round(this.g.combat.playerAtk())}</b></div><div>Careers<b>${S.careers.map((c) => C.CAREERS[c].name).join(', ')}</b></div></div>
      <h4>Factions</h4><div class="list">${Object.entries(C.FACTIONS).map(([k, f]) => `<div class="li"><span class="ic">⚑</span><span class="grow">${esc(f.name)}<small>${esc(f.desc)}</small></span>${SY.factionHostile(S, k) ? '<b style="color:#ff5a7a">hostile</b>' : S.world[k] || 'neutral'}</div>`).join('')}</div>
      <h4>World state</h4><p style="font-size:12px">Lumina is held by: <b>${esc(C.FACTIONS[S.world.control_lumina]?.name || S.world.control_lumina)}</b> · Guards: ${esc(S.world.guards)}${S.world.highmarch_claimed ? ' · Highmarch: your realm' : ''}</p>`;
  }
  tab_people(el) {
    const S = this.g.S; const rows = Object.keys(C.NPCS).filter((id) => S.rel[id]).map((id) => { const r = S.rel[id]; const n = C.NPCS[id]; const icon = { nemesis: '⚔️', rival: '💢', neutral: '🙂', friend: '🤝', close: '💛', partner: '💞', spouse: '💍', family: '🏡' }[r.status] || '🙂'; return `<div class="li"><span class="ic">${icon}</span><span class="grow">${esc(n.name)}<small>${esc(n.role)} · ${r.status}${n.romance ? ' · can be courted' : ''}</small></span><b>${r.aff}</b></div>`; }).join('');
    const fam = S.household.members.map((m) => `${m.id ? C.NPCS[m.id].name : m.name} (${m.role})`).join(', ');
    el.innerHTML = `<p style="font-size:12px;color:var(--uik-muted)">Affinity grows with kindness, gifts and choices; cruelty creates rivals and nemeses who may come for you. Romance is all-ages: courtship, marriage (Silver Band + a house), adopting, and family.</p><div class="list">${rows || '<p>You have not met anyone yet.</p>'}</div><h4>Household</h4><p>${esc(fam || 'No household yet. Buy a house to start one.')}</p>`;
  }
  tab_companions(el) {
    const S = this.g.S; const draw = () => {
      el.innerHTML = `<p style="font-size:12px;color:var(--uik-muted)">Tame beasts with Soul Naming (weaken, then name), by feeding gentle creatures 3 times (use a ration near a fox or stag), or buy a hound from Wren and a horse from Osric. Evolve after 5 victories.</p><div class="list">${S.companions.map((c) => { const st = SY.companionStats(c); return `<div class="li"><span class="ic">${c.species === 'horse' ? '🐎' : c.species === 'wolf' ? '🐺' : c.species === 'dog' ? '🐕' : c.species === 'fox' ? '🦊' : c.species === 'stag' ? '🦌' : c.species === 'imp' ? '😈' : '🕷️'}</span><span class="grow">${esc(c.name)}${c.active ? ' ★' : ''}<small>${esc(st.name)} · Lv ${c.level} · HP ${st.hp} · ATK ${st.atk} · wins ${c.wins}${c.evolved ? ' · EVOLVED' : ''} · lives: ${c.home}</small></span>${C.SPECIES[c.species].mount ? '' : `<button class="uik-btn" data-act="${c.id}">Follow me</button>`}<select data-home="${c.id}" aria-label="Home"><option ${c.home === 'party' ? 'selected' : ''} value="party">With me</option><option ${c.home === 'town' ? 'selected' : ''} value="town">Lumina</option>${S.world.highmarch_claimed ? `<option ${c.home === 'settlement' ? 'selected' : ''} value="settlement">Highmarch</option>` : ''}</select></div>`; }).join('') || '<p>No companions yet.</p>'}</div>`;
    };
    el.onclick = (e) => { const x = e.target.closest('[data-act]'); if (x) { SY.setActive(S, x.dataset.act); this.g.refreshCompanion(); draw(); } };
    el.onchange = (e) => { const s = e.target.closest('[data-home]'); if (s) { SY.setHome(S, s.dataset.home, s.value); this.g.refreshCompanion(); draw(); } };
    draw();
  }
  tab_guild(el) {
    const S = this.g.S; const draw = () => {
      const own = S.guilds.own;
      const member = Object.entries(C.GUILDS).map(([k, g]) => `<div class="li"><span class="ic">⚜️</span><span class="grow">${esc(g.name)}<small>${esc(g.perk)} · join: ${esc(g.join)}</small></span>${S.guilds.member.includes(k) ? '<b>member</b>' : ''}</div>`).join('');
      let ownHtml;
      if (!own) ownHtml = `<p>Found your own guild: Rank D and 500 gold for the charter.</p><div class="row-btns"><input class="price" style="width:180px" id="gname" maxlength="30" placeholder="Guild name"><button class="uik-btn gold" id="gfound">Found guild</button></div>`;
      else ownHtml = `<div class="kv"><div>Guild<b>${esc(own.name)}</b></div><div>Members<b>${own.members.length}/12</b></div><div>Renown<b>${own.renown}</b></div></div>
        <h4>Members</h4><div class="list">${own.members.map((m) => `<div class="li"><label><input type="checkbox" data-m="${m.id}" ${m.busy || m.injured ? 'disabled' : ''}></label><span class="grow">${esc(m.name)}<small>power ${m.power} · ${m.busy ? 'on a job' : m.injured ? 'injured' : 'ready'}</small></span><select data-rank="${m.id}" aria-label="Rank">${C.GUILD_RANKS.map((r, i) => `<option value="${i}" ${m.rank === i ? 'selected' : ''}>${r}</option>`).join('')}</select></div>`).join('') || '<p>Recruit members at the Gilded Lantern (talk to Elsa).</p>'}</div>
        <h4>Send on a job</h4><div class="list">${C.GUILD_JOBS.map((j) => `<div class="li"><span class="ic">📜</span><span class="grow">${esc(j.name)}<small>${j.hours} h · difficulty ${j.power} · ${j.gold[0]}–${j.gold[1]} 🪙${j.guild ? ' · needs ' + C.GUILDS[j.guild].name : ''}</small></span><button class="uik-btn" data-job="${j.id}">Send</button></div>`).join('')}</div>
        <h4>Out on jobs</h4><p>${own.jobs.map((j) => `${C.GUILD_JOBS.find((x) => x.id === j.job).name} (back in ${Math.max(0, Math.ceil(j.done - S.clock.hours))} h)`).join('<br>') || 'Nobody is out.'}</p>`;
      el.innerHTML = `<h4>Guilds</h4><div class="list">${member}</div><h4>Your guild</h4>${ownHtml}`;
    };
    el.onclick = (e) => { const x = e.target.closest('button'); if (!x) return;
      if (x.id === 'gfound') { const r = SY.foundGuild(S, $('#gname').value.trim() || 'Starbound Company'); this.toast(r.ok ? 'Guild founded!' : r.why, r.ok ? 'gold' : 'bad'); }
      if (x.dataset.job) { const ids = [...el.querySelectorAll('[data-m]:checked')].map((c) => +c.dataset.m); const r = SY.sendJob(S, x.dataset.job, ids); this.toast(r.ok ? `Sent! Back in ${r.hours} h` : r.why || 'Pick members first', r.ok ? 'gold' : 'bad'); }
      draw(); };
    el.onchange = (e) => { const s = e.target.closest('[data-rank]'); if (s) SY.setRank(S, +s.dataset.rank, +s.value); };
    draw();
  }
  tab_property(el) {
    const S = this.g.S;
    el.innerHTML = `<div class="list">${Object.entries(C.PROPERTIES).map(([k, p]) => `<div class="li"><span class="ic">${p.kind === 'house' ? '🏠' : p.kind === 'shop' ? '🏪' : '🌾'}</span><span class="grow">${esc(p.name)}<small>${esc(p.desc)} · ${p.price} 🪙</small></span>${S.props.includes(k) ? '<b>owned</b>' : ''}</div>`).join('')}</div>
      <h4>Careers</h4><div class="list">${Object.entries(C.CAREERS).map(([k, c]) => `<div class="li"><span class="ic">${S.careers.includes(k) ? '✔' : '·'}</span><span class="grow">${esc(c.name)}<small>${esc(c.desc)}</small></span></div>`).join('')}</div>
      ${S.business ? `<h4>Your stall</h4><p>Till: ${S.business.till} 🪙 · ${S.business.stock.length} goods on sale · clerk: ${S.business.clerk ? 'yes' : 'no'} (manage it at the stall)</p>` : ''}`;
  }
  tab_settings(el) {
    const g = this.g; const q = g.engine.qKey;
    el.innerHTML = `<h4>Graphics</h4><div class="uik-tabs" id="qtabs">${['low', 'med', 'high'].map((k) => `<button data-q="${k}" class="${k === q ? 'on' : ''}">${{ low: 'Low', med: 'Medium', high: 'High' }[k]}</button>`).join('')}</div><p style="font-size:12px;color:var(--uik-muted)">Auto-picked for this device. Low turns off shadows, grass, bloom and post effects. Changing it reloads the world.</p>
      <h4>Sound & feel</h4><div class="row-btns"><button class="uik-btn" id="s-mute">${UIK.muted ? '🔇 Sound off' : '🔊 Sound on'}</button><button class="uik-btn" id="s-music">${UIK.musicOn ? '🎵 Music on' : '🎵 Music off'}</button><button class="uik-btn" id="s-hap">${UIK.hapticsOn ? '📳 Haptics on' : '📳 Haptics off'}</button></div>
      <h4>Camera</h4><div class="row-btns"><button class="uik-btn" id="s-cam">${g.rig.first ? 'First person' : 'Third person'}</button><label style="font-size:13px">Look speed <input type="range" id="s-sens" min="0.4" max="2" step="0.1" value="${g.rig.sens}"></label></div>
      ${this.fromTitle ? '' : `<h4>Game</h4><div class="row-btns"><button class="uik-btn primary" id="s-save">Save now</button><button class="uik-btn" id="s-title">Save & quit to title</button></div><p style="font-size:12px;color:var(--uik-muted)" id="s-info"></p>`}`;
    $('#qtabs').onclick = (e) => { const b = e.target.closest('[data-q]'); if (!b) return; localStorage.setItem('aeth_quality', b.dataset.q); if (!this.fromTitle) g.save(); location.reload(); };
    $('#s-mute').onclick = () => { UIK.setMuted(!UIK.muted); g.ambience.setMuted(UIK.muted); this.tab_settings(el); };
    $('#s-music').onclick = () => { UIK.setMusic(!UIK.musicOn); this.tab_settings(el); };
    $('#s-hap').onclick = () => { UIK.setHaptics(!UIK.hapticsOn); this.tab_settings(el); };
    $('#s-cam').onclick = () => { g.toggleCamera(); this.tab_settings(el); };
    $('#s-sens').oninput = (e) => { g.rig.sens = +e.target.value; localStorage.setItem('aeth_sens', e.target.value); };
    if (!this.fromTitle) { $('#s-save').onclick = async () => { await g.save(true); $('#s-info').textContent = g.saveNote || 'Saved.'; }; $('#s-title').onclick = async () => { await g.save(true); location.reload(); }; }
  }
}
