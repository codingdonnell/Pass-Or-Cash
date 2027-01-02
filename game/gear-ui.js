// Isekai — the Armory: gear, shop rotation, wardrobe, forge (enhance / craft / salvage), talents and familiars.
// Also draws equipped weapons, outfits and familiars on characters in the world. In-game gold only.
// Talks to the server with { t: 'gear', op } messages; state arrives in the 'me' message as me.gear.
(() => {
  const G = window.ISEKAI, GR = window.ISEKAI_GEAR, ART = window.ISEKAI_ART;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = () => window.__isekai || {};
  const RC = (r) => GR.RARITY[r].color;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let me = null, open = false, tab = 'gear', sel = null, filter = 'all', forgeSel = null, drawerFor = null, lastRot = null;

  // ---------- DOM ----------
  const root = document.createElement('div'); root.id = 'armory'; root.className = 'arm hidden'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Armory');
  root.innerHTML = `<div class="arm-card"><div class="arm-sheen"></div>
    <header class="arm-head"><div class="arm-title"><span class="arm-crest">⚔️</span><div><h3>Armory</h3><small id="arm-sub"></small></div></div>
      <div class="arm-gold" title="In-game gold">🪙 <b id="arm-gold">0</b></div><button class="arm-x" id="arm-x" aria-label="Close armory">✕</button></header>
    <nav class="arm-tabs" id="arm-tabs" role="tablist">
      ${[['gear', '🧍', 'Gear'], ['shop', '🛒', 'Shop'], ['wardrobe', '👘', 'Wardrobe'], ['forge', '⚒️', 'Forge'], ['talents', '🌟', 'Talents'], ['pets', '🐾', 'Familiars']]
        .map(([k, i, n]) => `<button role="tab" data-atab="${k}"><span>${i}</span>${n}<i class="arm-badge hidden"></i></button>`).join('')}
      <span class="arm-ink" id="arm-ink"></span></nav>
    <div class="arm-body" id="arm-body"></div></div>
    <div class="arm-drawer" id="arm-drawer" aria-hidden="true"><div class="arm-dcard" id="arm-dcard"></div></div>
    <div class="arm-burst" id="arm-burst"></div>`;
  document.body.appendChild(root);
  const btn = document.createElement('button'); btn.className = 'hb glass arm-hb'; btn.id = 'hb-armory'; btn.setAttribute('aria-label', 'Armory'); btn.innerHTML = '⚔️<i class="dot hidden" id="arm-dot"></i>';
  const menu = $('hud-menu'); if (menu) menu.insertBefore(btn, menu.children[2] || null);
  btn.addEventListener('click', () => show(true));
  $('arm-x').addEventListener('click', () => show(false));
  root.addEventListener('pointerdown', (e) => { if (e.target === root) show(false); });
  $('arm-drawer').addEventListener('pointerdown', (e) => { if (e.target.id === 'arm-drawer') closeDrawer(); });
  $('arm-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-atab]'); if (b) setTab(b.dataset.atab); });
  document.addEventListener('keydown', (e) => { if (!open) return; if (e.key === 'Escape') { if (drawerFor) closeDrawer(); else show(false); e.stopPropagation(); } }, true);
  ['keydown', 'keyup'].forEach((ev) => root.addEventListener(ev, (e) => e.stopPropagation()));

  function show(on, t) {
    open = on; root.classList.toggle('hidden', !on);
    if (on) { if (t) tab = t; requestAnimationFrame(() => root.classList.add('on')); render(); } else { root.classList.remove('on'); closeDrawer(); }
  }
  function setTab(t) { if (t === tab) return; tab = t; closeDrawer(); render(true); }
  const net = (m) => I().net && I().net({ t: 'gear', ...m });
  const gear = () => me && me.gear;
  const itemOf = (u) => gear()?.items.find((x) => x.u === u);
  const eqSlotOf = (u) => GR.SLOTS.find((k) => gear()?.eq[k] === u);
  const fmt = (n) => Math.round(n).toLocaleString();
  const statLine = (k, v) => `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10}${GR.PCT.has(k) ? '%' : ''} ${GR.STAT_NAME[k].replace(' %', '')}`;
  function near(role) {
    const s = I(); const map = s.map, p = s.pred; if (!map || !p || !map.npcs) return false;
    const n = map.npcs.find((x) => x.role === role); return !!n && Math.hypot(n.x + 0.5 - p.x, n.y + 0.5 - p.y) <= 2.6;
  }
  const iconImg = (id, cls = '') => `<img class="arm-ic ${cls}" src="${ART.icon(id, 96)}" alt="" draggable="false">`;
  function tile(it, opts = {}) {
    const g = GR.GEAR[it.id]; const eq = eqSlotOf(it.u); const lock = !g.cosmetic && me.level < g.lvl;
    return `<button class="arm-tile r-${g.rarity} ${eq ? 'eq' : ''} ${lock ? 'lock' : ''} ${opts.cls || ''}" data-u="${it.u}" style="--i:${opts.i || 0}" aria-label="${esc(g.name)}${it.p ? ' +' + it.p : ''}${eq ? ' (equipped)' : ''}">
      ${iconImg(it.id)}${it.p ? `<b class="arm-plus">+${it.p}</b>` : ''}${eq ? '<i class="arm-eqd">E</i>' : ''}${lock ? `<i class="arm-lv">Lv${g.lvl}</i>` : ''}</button>`;
  }

  // ---------- rendering ----------
  function render(anim) {
    if (!open || !me || !gear()) return;
    $('arm-gold').textContent = fmt(me.gold);
    $('arm-sub').textContent = `Lv ${me.level} · ${gear().points} talent point${gear().points === 1 ? '' : 's'} · ${gear().items.length}/${GR.ARMORY_SLOTS} items`;
    root.querySelectorAll('[data-atab]').forEach((b) => { const on = b.dataset.atab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    const tb = root.querySelector(`[data-atab="${tab}"]`), ink = $('arm-ink');
    if (tb) { ink.style.width = tb.offsetWidth + 'px'; ink.style.transform = `translateX(${tb.offsetLeft}px)`; if (anim) tb.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }); }
    const tbadge = root.querySelector('[data-atab="talents"] .arm-badge'); tbadge.textContent = gear().points; tbadge.classList.toggle('hidden', !gear().points);
    const body = $('arm-body'); const y = body.scrollTop;
    body.innerHTML = `<div class="arm-pane ${anim ? 'in' : ''}" data-pane="${tab}">${({ gear: paneGear, shop: paneShop, wardrobe: paneWardrobe, forge: paneForge, talents: paneTalents, pets: panePets })[tab]()}</div>`;
    if (!anim) body.scrollTop = y; else body.scrollTop = 0;
    wire(body);
    const cv = body.querySelector('#arm-doll'); if (cv) ART.doll(cv, { origin: me.origin, look: lookOf() });
    body.querySelectorAll('[data-countdown]').forEach(tickCountdown);
    if (drawerFor) drawer(drawerFor, true);
  }
  function lookOf() { // same shape as the server's GEAR.look (used for the doll)
    const s = gear(); const o = {};
    for (const slot of GR.SLOTS) { const it = itemOf(s.eq[slot]); if (it) { const g = GR.GEAR[it.id]; o[slot] = slot === 'weapon' ? [g.cls, g.rarity, it.p] : [g.style, g.colors[0], g.colors[1], g.rarity]; } }
    if (s.pet) o.pet = [s.pet, s.pets[s.pet]];
    return o;
  }
  function statBlock() {
    const st = me.stats || {}, b = gear().bonus || {};
    const rows = [['⚔️', 'ATK', st.atk, b.atk + (b.atkPct ? ` +${b.atkPct}%` : '')], ['🛡️', 'DEF', st.def, b.def], ['❤️', 'HP', st.hp, b.hp + (b.hpPct ? ` +${b.hpPct}%` : '')], ['🍀', 'Luck', st.luck, b.luck],
      ['👟', 'Speed', st.spd, b.spd ? b.spd + '%' : 0], ['💥', 'Crit', Math.round(((st.crit || 0) * 100)) + '%', 0], ['🔮', 'Skill', '×' + (st.skillPower || 1).toFixed(2), 0], ['💧', 'Regen', '×' + (st.regen || 1).toFixed(2), 0],
      ['💰', 'Gold find', '+' + Math.round(((st.goldMult || 1) - 1) * 100) + '%', 0], ['📚', 'XP', '+' + Math.round(((st.xpMult || 1) - 1) * 100) + '%', 0]];
    return `<div class="arm-stats">${rows.map(([i, n, v, bn]) => `<div class="arm-stat"><span>${i}</span><small>${n}</small><b>${v}</b>${bn && bn !== '0' && bn !== 0 ? `<em>+${esc(String(bn))}</em>` : ''}</div>`).join('')}</div>`;
  }
  function setsBlock() {
    const sets = gear().sets || {}; const list = Object.entries(sets);
    if (!list.length) return '';
    return `<div class="arm-sets">${list.map(([sid, n]) => { const S = GR.SETS[sid]; const on = n >= 4; return `<div class="arm-set ${on ? 'on' : ''} r-${S.rarity}"><b>${esc(S.name)}</b> <span>${n}/4</span><small>${on ? '✦ ' : ''}Set bonus: ${Object.entries(S.bonus).map(([k, v]) => statLine(k, v)).join(', ')}</small></div>`; }).join('')}</div>`;
  }
  function slotBtn(slot) {
    const s = gear(); const it = itemOf(s.eq[slot]); const lab = { weapon: '⚔️', head: '🎩', body: '👕', legs: '👖', feet: '👢', acc: '💍', skin: '✨' }[slot];
    if (!it) return `<button class="arm-slot empty" data-slot="${slot}" aria-label="${GR.SLOT_NAME[slot]}: empty"><span>${lab}</span><small>${GR.SLOT_NAME[slot].replace('Cosmetic skin', 'Skin')}</small></button>`;
    const g = GR.GEAR[it.id];
    return `<button class="arm-slot r-${g.rarity}" data-u="${it.u}" aria-label="${GR.SLOT_NAME[slot]}: ${esc(g.name)}">${iconImg(it.id)}${it.p ? `<b class="arm-plus">+${it.p}</b>` : ''}</button>`;
  }
  function paneGear() {
    const s = gear(); const pet = s.pet && GR.PETS[s.pet];
    let items = s.items.slice();
    if (filter !== 'all') items = items.filter((x) => { const sl = GR.GEAR[x.id].slot; return filter === 'armor' ? GR.ARMOR_SLOTS.includes(sl) : sl === filter; });
    items.sort((a, b) => (eqSlotOf(b.u) ? 1 : 0) - (eqSlotOf(a.u) ? 1 : 0) || GR.RARITY[GR.GEAR[b.id].rarity].order - GR.RARITY[GR.GEAR[a.id].rarity].order || GR.power(b) - GR.power(a));
    const gs = Object.values(s.eq).reduce((sum, u) => sum + (itemOf(u) ? GR.power(itemOf(u)) : 0), 0);
    return `<section class="arm-hero"><div class="arm-col">${['head', 'body', 'legs', 'feet'].map(slotBtn).join('')}</div>
      <div class="arm-stage"><div class="arm-halo"></div><canvas id="arm-doll" width="300" height="420" aria-label="Your character"></canvas>
        ${pet ? `<button class="arm-petbub" data-atab-go="pets" title="${esc(pet.name)}" style="--pc:${pet.color}">${pet.icon}<small>${s.pets[s.pet]}</small></button>` : ''}
        <div class="arm-gs"><small>Gear score</small><b>${fmt(gs)}</b></div></div>
      <div class="arm-col">${['weapon', 'acc', 'skin'].map(slotBtn).join('')}<button class="arm-slot pet" data-atab-go="pets" aria-label="Familiar">${pet ? `<span class="arm-pet-ic">${pet.icon}</span>` : '<span>🐾</span><small>Familiar</small>'}</button></div></section>
      ${statBlock()}${setsBlock()}
      <div class="arm-filter" role="group" aria-label="Filter">${[['all', 'All'], ['weapon', 'Weapons'], ['armor', 'Armor'], ['acc', 'Accessories'], ['skin', 'Skins']].map(([k, n]) => `<button data-filter="${k}" class="${filter === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="arm-grid">${items.map((it, i) => tile(it, { i })).join('') || '<p class="arm-empty">Nothing here yet. Visit the Shop tab!</p>'}</div>
      <p class="arm-note">Gear stats apply once you reach the item's level. Sets of 4 pieces unlock a set bonus. Armory items stay with you and can't be traded.</p>`;
  }
  function countdownText(until) { const ms = Math.max(0, until - Date.now()); const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60; return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s).padStart(2, '0')}s`; }
  function tickCountdown(el) { const until = +el.dataset.countdown; const t = () => { if (!el.isConnected) return; el.textContent = countdownText(until); if (until <= Date.now() && open) net({ op: 'view' }); else setTimeout(t, 1000); }; t(); }
  function priceChip(price) { const can = me.gold >= price; return `<span class="arm-price ${can ? '' : 'no'}">🪙 ${fmt(price)}</span>`; }
  function shopHint() { return near('shop') ? '<div class="arm-hint ok">🪙 Merchant Bram is right here — tap an item to buy.</div>' : '<div class="arm-hint">Browse anywhere · buy at <b>Merchant Bram</b>’s stall in Lumina Town.</div>'; }
  function paneShop() {
    const sh = gear().shop; const feat = sh.list.find((x) => x.featured);
    const card = (o, i) => { const g = GR.GEAR[o.id]; return `<button class="arm-offer r-${g.rarity} ${o.sold ? 'sold' : ''} ${o.featured ? 'feat' : ''}" data-offer="${o.id}" style="--i:${i}">
      <div class="arm-oic">${iconImg(o.id)}</div><div class="arm-otx"><b style="color:${RC(g.rarity)}">${esc(g.name)}</b><small>${GR.RARITY[g.rarity].name} · ${g.slot === 'weapon' ? GR.WCLASS[g.cls].name : GR.SLOT_NAME[g.slot]} · Lv${g.lvl}</small></div>
      ${o.sold ? '<span class="arm-sold">Sold</span>' : priceChip(o.price)}</button>`; };
    const fg = feat && GR.GEAR[feat.id];
    return shopHint() + `<div class="arm-restock"><span>🔄 New stock in <b data-countdown="${sh.restockAt}"></b></span><small>Everyone's stock is different · every offer shows its exact item</small></div>
      ${feat ? `<button class="arm-featured r-${fg.rarity} ${feat.sold ? 'sold' : ''}" data-offer="${feat.id}"><div class="arm-fglow"></div><div class="arm-fic">${iconImg(feat.id)}</div>
        <div class="arm-ftx"><span class="arm-ftag">★ Featured · ${Math.round(GR.FEATURED_OFF * 100)}% off</span><b style="color:${RC(fg.rarity)}">${esc(fg.name)}</b><small>${GR.RARITY[fg.rarity].name} ${fg.slot === 'weapon' ? GR.WCLASS[fg.cls].name : GR.SLOT_NAME[fg.slot]} · ${Object.entries(fg.stats).map(([k, v]) => statLine(k, v)).join(' · ')}</small>
        ${feat.sold ? '<span class="arm-sold">Sold</span>' : `<span class="arm-fprice"><s>🪙 ${fmt(fg.price)}</s> ${priceChip(feat.price)}</span>`}</div></button>` : ''}
      <h4 class="arm-h">Today's stock</h4><div class="arm-offers">${sh.list.filter((x) => !x.featured).map(card).join('')}</div>
      <h4 class="arm-h">Materials</h4><div class="arm-mats">${Object.entries(GR.MATERIAL_SHOP).map(([k, p]) => `<div class="arm-mat"><span class="arm-mic">${G.ITEMS[k].icon}</span><div><b>${G.ITEMS[k].name}</b><small>Used to enhance gear · you have ${me.bag[k] || 0}</small></div>
        <button class="btn ghost sm" data-bmat="${k}" data-n="1">1 · 🪙${p}</button><button class="btn primary sm" data-bmat="${k}" data-n="5">5 · 🪙${p * 5}</button></div>`).join('')}</div>
      <p class="arm-note">In-game gold only. No real money, no tokens, no random boxes. Sell gear back to Bram for ${Math.round(GR.SELL_RATE * 100)}% of its price.</p>`;
  }
  function paneWardrobe() {
    const s = gear(); const owned = new Map(s.items.filter((x) => GR.GEAR[x.id].cosmetic).map((x) => [x.id, x]));
    const skins = Object.values(GR.GEAR).filter((g) => g.cosmetic);
    const worn = itemOf(s.eq.skin);
    return shopHint() + `<p class="arm-lead">Cosmetic skins change your whole look and keep your gear's stats.</p><div class="arm-skins">${skins.map((g, i) => { const it = owned.get(g.id); const on = worn && worn.id === g.id;
      return `<div class="arm-skin r-${g.rarity} ${on ? 'on' : ''}" style="--i:${i}"><canvas data-skin="${g.style}" data-c1="${g.colors[0]}" data-c2="${g.colors[1]}" width="180" height="250"></canvas>
        <b style="color:${RC(g.rarity)}">${esc(g.name)}</b><small>${GR.RARITY[g.rarity].name}</small>
        ${it ? (on ? '<button class="btn ghost sm" data-unslot="skin">Take off</button>' : `<button class="btn primary sm" data-equip="${it.u}">Wear</button>`) : `<button class="btn primary sm" data-buy="${g.id}" ${me.gold >= g.price ? '' : 'disabled'}>🪙 ${fmt(g.price)}</button>`}</div>`; }).join('')}</div>`;
  }
  function costChips(c) {
    return `<div class="arm-costs"><span class="arm-cost ${me.gold >= c.gold ? 'ok' : 'no'}">🪙 ${fmt(c.gold)}</span>${Object.entries(c.mats).map(([k, n]) => `<span class="arm-cost ${(me.bag[k] || 0) >= n ? 'ok' : 'no'}">${G.ITEMS[k].icon} ${me.bag[k] || 0}/${n}</span>`).join('')}</div>`;
  }
  function paneForge() {
    const s = gear(); const bench = near('craft');
    const list = s.items.filter((x) => !GR.GEAR[x.id].cosmetic).sort((a, b) => GR.RARITY[GR.GEAR[b.id].rarity].order - GR.RARITY[GR.GEAR[a.id].rarity].order || (b.p - a.p));
    if (!forgeSel || !itemOf(forgeSel) || GR.GEAR[itemOf(forgeSel).id].cosmetic) forgeSel = (itemOf(s.eq.weapon) || list[0] || {}).u;
    const it = itemOf(forgeSel); const g = it && GR.GEAR[it.id]; const c = it && GR.enhanceCost(it);
    let enh = '<p class="arm-empty">No gear to enhance.</p>';
    if (it) {
      const now = GR.itemStats(it), nxt = c ? GR.itemStats({ ...it, p: it.p + 1 }) : null;
      enh = `<div class="arm-enh r-${g.rarity}" id="arm-enh"><div class="arm-anvil"><div class="arm-ering"></div>${iconImg(it.id, 'big')}<b class="arm-plus big">+${it.p}</b></div>
        <div class="arm-etx"><b style="color:${RC(g.rarity)}">${esc(g.name)}</b><div class="arm-pips">${Array.from({ length: GR.MAX_PLUS }, (_, i) => `<i class="${i < it.p ? 'on' : ''}"></i>`).join('')}</div>
        <ul class="arm-elist">${Object.keys(now).map((k) => `<li><span>${GR.STAT_NAME[k]}</span><b>${now[k]}</b>${nxt ? `<em>→ ${nxt[k]}</em>` : ''}</li>`).join('')}</ul>
        ${c ? costChips(c) + `<button class="btn primary arm-go" data-enh="${it.u}">✦ Enhance to +${c.to}</button><small class="arm-sm">Always succeeds. Each + adds 6% to every stat.</small>` : '<p class="arm-max">✦ Maximum enhancement reached</p>'}</div></div>`;
    }
    const recipes = Object.values(GR.GEAR).filter((x) => GR.recipeFor(x.id)).sort((a, b) => GR.RARITY[a.rarity].order - GR.RARITY[b.rarity].order || a.lvl - b.lvl);
    return (bench ? '<div class="arm-hint ok">⚒️ You are at a crafting bench.</div>' : '<div class="arm-hint">Enhance, forge and salvage at a <b>crafting bench</b>: the town Workshop, your home, or your land’s cabin/workshop.</div>') +
      `<h4 class="arm-h">Enhance</h4><div class="arm-pick">${list.map((x, i) => tile(x, { i, cls: x.u === forgeSel ? 'sel' : '' }).replace('data-u=', 'data-fsel=')).join('')}</div>${enh}
      <h4 class="arm-h">Forge recipes</h4><div class="arm-recipes">${recipes.map((x, i) => { const r = GR.recipeFor(x.id); const can = me.gold >= r.gold && Object.entries(r.mats).every(([k, n]) => (me.bag[k] || 0) >= n) && me.level >= x.lvl;
        return `<div class="arm-recipe r-${x.rarity}" style="--i:${i}"><div class="arm-oic">${iconImg(x.id)}</div><div class="arm-otx"><b style="color:${RC(x.rarity)}">${esc(x.name)}</b><small>${GR.RARITY[x.rarity].name} · Lv${x.lvl}</small>${costChips(r)}</div>
        <button class="btn ${can ? 'primary' : 'ghost'} sm" data-forge="${x.id}" ${can ? '' : 'disabled'}>Forge</button></div>`; }).join('')}</div>
      <p class="arm-note">Salvage unwanted gear (tap it → Salvage) for Arcane Essence and Enhance Stones. Star Crystals and Titan Cores drop from the forest's toughest foes.</p>`;
  }
  function paneTalents() {
    const s = gear();
    return `<div class="arm-tp"><div><b>${s.points}</b><small>points left</small></div><p>Earn 1 talent point every level. Deeper talents need ${GR.REQ_RANKS} ranks in the one above.</p><button class="btn ghost sm" data-respec ${Object.keys(s.tal).length ? '' : 'disabled'}>Reset · 🪙${fmt(s.respec)}</button></div>
      <div class="arm-tree">${Object.entries(GR.BRANCHES).map(([bid, B]) => `<div class="arm-branch" style="--bc:${B.color}"><h5>${B.icon} ${B.name}</h5>${GR.TALENTS.filter((t) => t.b === bid).map((t, i) => {
        const r = s.tal[t.id] || 0; const locked = t.req && (s.tal[t.req] || 0) < GR.REQ_RANKS; const can = !locked && r < t.max && s.points > 0;
        return `${i ? `<i class="arm-link ${locked ? '' : 'on'}"></i>` : ''}<button class="arm-node ${r ? 'has' : ''} ${r >= t.max ? 'max' : ''} ${locked ? 'locked' : ''} ${can ? 'can' : ''}" data-tal="${t.id}" aria-label="${esc(t.name)} ${r}/${t.max}">
          <span class="arm-nic">${locked ? '🔒' : t.icon}</span><b>${esc(t.name)}</b><small>${Object.entries(t.per).map(([k, v]) => statLine(k, v)).join(', ')} / rank</small><em>${r}/${t.max}</em></button>`; }).join('')}</div>`).join('')}</div>`;
  }
  function panePets() {
    const s = gear();
    return shopHint() + `<p class="arm-lead">Familiars follow you around and grant a passive bonus. Feed them treats to raise their bond (max ${GR.PET_MAX}).</p><div class="arm-pets">${Object.entries(GR.PETS).map(([k, P], i) => { const lv = s.pets[k]; const active = s.pet === k; const lock = me.level < P.lvl;
      return `<div class="arm-pet ${lv ? 'own' : ''} ${active ? 'on' : ''}" style="--pc:${P.color};--i:${i}"><div class="arm-pav"><span>${P.icon}</span></div><div class="arm-ptx"><b>${esc(P.name)}</b><small>${esc(P.text)}</small>
        <small class="arm-pper">${Object.entries(P.per).map(([k2, v]) => statLine(k2, v * (lv || 1))).join(' · ')}${lv ? '' : ' (bond 1)'}</small>
        ${lv ? `<div class="arm-pips sm">${Array.from({ length: GR.PET_MAX }, (_, j) => `<i class="${j < lv ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>
        <div class="arm-pact">${lv ? `${active ? '<button class="btn ghost sm" data-pet-set="">Dismiss</button>' : `<button class="btn primary sm" data-pet-set="${k}">Summon</button>`}${lv < GR.PET_MAX ? `<button class="btn ghost sm" data-pet-feed="${k}" ${me.gold >= GR.petTreatCost(k, lv) ? '' : 'disabled'}>🍖 ${fmt(GR.petTreatCost(k, lv))}</button>` : '<small class="arm-max">Max bond</small>'}`
          : `<button class="btn primary sm" data-pet-buy="${k}" ${lock || me.gold < P.price ? 'disabled' : ''}>${lock ? 'Lv' + P.lvl : '🪙 ' + fmt(P.price)}</button>`}</div></div>`; }).join('')}</div>`;
  }

  // ---------- item drawer (details + compare + actions) ----------
  function compareRows(item, against) {
    const a = GR.itemStats(item), b = against ? GR.itemStats(against) : {};
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    return `<ul class="arm-cmp">${keys.map((k) => { const d = Math.round(((a[k] || 0) - (b[k] || 0)) * 10) / 10; return `<li><span>${GR.STAT_NAME[k]}</span><b>${a[k] || 0}</b>${against && d ? `<em class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}</em>` : ''}</li>`; }).join('')}</ul>`;
  }
  function drawer(spec, refresh) {
    drawerFor = spec; const d = $('arm-drawer'), card = $('arm-dcard');
    let it, offer = null;
    if (spec.u) { it = itemOf(spec.u); if (!it) return closeDrawer(); } else { offer = gear().shop.list.find((x) => x.id === spec.id) || { id: spec.id, price: GR.GEAR[spec.id].price }; it = { id: spec.id, p: 0, u: 0 }; }
    const g = GR.GEAR[it.id]; const cur = itemOf(gear().eq[g.slot]); const eq = it.u && eqSlotOf(it.u);
    const setInfo = g.set ? (() => { const S = GR.SETS[g.set]; const have = GR.ARMOR_SLOTS.filter((sl) => gear().items.some((x) => GR.GEAR[x.id].set === g.set && GR.GEAR[x.id].slot === sl)).length; return `<div class="arm-dset"><b>${esc(S.name)} set</b> <span>${have}/4 owned</span><small>4 pieces: ${Object.entries(S.bonus).map(([k, v]) => statLine(k, v)).join(', ')}</small></div>`; })() : '';
    const lock = !g.cosmetic && me.level < g.lvl;
    let actions = '';
    if (offer) actions = offer.sold ? '<button class="btn ghost" disabled>Sold out until restock</button>' : `<button class="btn primary arm-go" data-buy="${g.id}" ${me.gold >= offer.price ? '' : 'disabled'}>Buy · 🪙 ${fmt(offer.price)}</button>`;
    else {
      actions = (eq ? `<button class="btn ghost" data-unslot="${g.slot}">Unequip</button>` : `<button class="btn primary arm-go" data-equip="${it.u}" ${lock ? 'disabled' : ''}>${lock ? 'Requires Lv' + g.lvl : 'Equip'}</button>`)
        + (g.cosmetic ? '' : `<button class="btn ghost" data-go-forge="${it.u}">⚒️ Enhance</button>`)
        + (g.cosmetic || eq ? '' : `<button class="btn ghost" data-sell="${it.u}">Sell · 🪙${fmt(GR.sellValue(it))}</button><button class="btn ghost" data-salv="${it.u}">Salvage · ✨${GR.salvageYield(it).essence}</button>`);
    }
    card.className = `arm-dcard r-${g.rarity}`;
    card.innerHTML = `<div class="arm-dgrab"></div><div class="arm-dtop"><div class="arm-dic">${iconImg(g.id, 'big')}${it.p ? `<b class="arm-plus big">+${it.p}</b>` : ''}</div>
      <div><span class="arm-rtag" style="--rc:${RC(g.rarity)}">${GR.RARITY[g.rarity].name}</span><h4 style="color:${RC(g.rarity)}">${esc(g.name)}${it.p ? ' +' + it.p : ''}</h4>
      <small>${g.slot === 'weapon' ? GR.WCLASS[g.cls].icon + ' ' + GR.WCLASS[g.cls].name : GR.SLOT_NAME[g.slot]}${g.cosmetic ? ' · looks only' : ` · Level ${g.lvl}`}${eq ? ' · <b class="arm-on">Equipped</b>' : ''}</small></div>
      <button class="arm-x sm" data-dclose aria-label="Close">✕</button></div>
      ${g.slot === 'weapon' ? `<p class="arm-dnote">${esc(GR.WCLASS[g.cls].text)}</p>` : ''}
      ${g.cosmetic ? '<p class="arm-dnote">A cosmetic skin: changes your look, keeps your gear stats.</p>' : compareRows(it, cur && cur.u !== it.u ? cur : null)}
      ${!g.cosmetic && cur && cur.u !== it.u ? `<small class="arm-vs">Compared with your ${esc(GR.GEAR[cur.id].name)}${cur.p ? ' +' + cur.p : ''}</small>` : ''}
      ${setInfo}<div class="arm-dact">${actions}</div>`;
    d.classList.add('on'); d.setAttribute('aria-hidden', 'false');
    wire(card);
    if (!refresh) card.querySelector('.arm-go, .btn')?.focus({ preventScroll: true });
  }
  function closeDrawer() { drawerFor = null; const d = $('arm-drawer'); d.classList.remove('on'); d.setAttribute('aria-hidden', 'true'); }

  // ---------- events ----------
  function wire(el) {
    const on = (sel2, fn) => el.querySelectorAll(sel2).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); }));
    on('[data-u]', (b) => drawer({ u: +b.dataset.u }));
    on('[data-slot]', (b) => { filter = b.dataset.slot === 'skin' ? 'skin' : GR.ARMOR_SLOTS.includes(b.dataset.slot) ? 'armor' : b.dataset.slot; if (b.dataset.slot === 'skin') setTab('wardrobe'); else render(); });
    on('[data-atab-go]', (b) => setTab(b.dataset.atabGo));
    on('[data-filter]', (b) => { filter = b.dataset.filter; render(); });
    on('[data-offer]', (b) => drawer({ id: b.dataset.offer }));
    on('[data-buy]', (b) => { b.classList.add('busy'); net({ op: 'buy', id: b.dataset.buy }); });
    on('[data-bmat]', (b) => net({ op: 'buy-mat', item: b.dataset.bmat, n: +b.dataset.n }));
    on('[data-equip]', (b) => net({ op: 'equip', u: +b.dataset.equip }));
    on('[data-unslot]', (b) => net({ op: 'unequip', slot: b.dataset.unslot }));
    on('[data-go-forge]', (b) => { forgeSel = +b.dataset.goForge; setTab('forge'); });
    on('[data-sell]', (b) => { if (b.dataset.armed) { closeDrawer(); net({ op: 'sell', u: +b.dataset.sell }); } else { b.dataset.armed = 1; b.textContent = 'Tap again to sell'; b.classList.add('warn'); } });
    on('[data-salv]', (b) => { if (b.dataset.armed) { closeDrawer(); net({ op: 'salvage', u: +b.dataset.salv }); } else { b.dataset.armed = 1; b.textContent = 'Tap again to salvage'; b.classList.add('warn'); } });
    on('[data-fsel]', (b) => { forgeSel = +b.dataset.fsel; render(); });
    on('[data-enh]', (b) => { b.classList.add('busy'); $('arm-enh')?.classList.add('charging'); net({ op: 'enhance', u: +b.dataset.enh }); });
    on('[data-forge]', (b) => net({ op: 'forge', id: b.dataset.forge }));
    on('[data-tal]', (b) => { if (b.classList.contains('can')) net({ op: 'talent', id: b.dataset.tal }); else b.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], 220); });
    on('[data-respec]', (b) => { if (b.dataset.armed) net({ op: 'respec' }); else { b.dataset.armed = 1; b.textContent = 'Tap again to reset'; } });
    on('[data-pet-buy]', (b) => net({ op: 'pet-buy', id: b.dataset.petBuy }));
    on('[data-pet-set]', (b) => net({ op: 'pet-set', id: b.dataset.petSet || null }));
    on('[data-pet-feed]', (b) => net({ op: 'pet-feed', id: b.dataset.petFeed }));
    on('[data-dclose]', () => closeDrawer());
    el.querySelectorAll('canvas[data-skin]').forEach((cv) => ART.doll(cv, { origin: me.origin, look: { ...lookOf(), skin: [cv.dataset.skin, cv.dataset.c1, cv.dataset.c2] } }));
  }

  // ---------- feedback animations ----------
  function burst(kind, rarity, text) {
    const b = $('arm-burst'); const col = RC(rarity || 'rare');
    const el = document.createElement('div'); el.className = `arm-fx ${kind} r-${rarity || 'common'}`; el.style.setProperty('--rc', col);
    el.innerHTML = `<div class="arm-fxring"></div>${Array.from({ length: reduce ? 0 : 14 }, (_, i) => `<i style="--a:${i * 360 / 14}deg;--d:${60 + (i % 3) * 22}px"></i>`).join('')}${text ? `<b>${esc(text)}</b>` : ''}`;
    b.appendChild(el); setTimeout(() => el.remove(), 1400);
  }
  function fx(m) {
    const s = I(); const e = s.ents && s.ents.get && s.ents.get(s.me?.id);
    const col = m.rarity ? GR.RARITY[m.rarity].hex : 0xffd36b;
    if (e && s.emit) s.emit(e.rx, e.ry - 0.5, m.op === 'enhance' || m.op === 'forge' ? 26 : 14, { color: [col, 0xffffff], speed: 50, vy: -30, size: 7, life: 0.8 });
    if (m.text && s.toast) s.toast(m.text);
    if (!open) return;
    if (m.op === 'buy' || m.op === 'forge') burst('get', m.rarity, m.op === 'forge' ? 'FORGED!' : 'NEW!');
    else if (m.op === 'enhance') burst('enh', m.rarity, '+' + m.plus);
    else if (m.op === 'equip') { const st = root.querySelector('.arm-stage'); st && st.classList.remove('pop'); void (st && st.offsetWidth); st && st.classList.add('pop'); burst('eq', m.rarity); }
    else if (m.op === 'talent' || m.op === 'pet-feed' || m.op === 'pet-buy') burst('eq', 'epic');
    else if (m.op === 'sell' || m.op === 'buy-mat') burst('coin', 'legendary');
    if (m.op === 'buy') { closeDrawer(); }
  }

  // ---------- world: weapons, outfit tint, familiars on characters ----------
  const texCache = new Map();
  function petTex(k, cv) { const key = 'pet' + k; if (!texCache.has(key)) texCache.set(key, new PIXI.Texture(new PIXI.BaseTexture(cv, { resolution: 4, scaleMode: PIXI.SCALE_MODES.LINEAR }))); return texCache.get(key); }
  function weaponTex(cls, rarity) { const k = cls + rarity; if (!texCache.has(k)) texCache.set(k, PIXI.Texture.from(ART.weaponCanvas(cls, rarity, 64))); return texCache.get(k); }
  const mix = (hex, k) => { const n = parseInt(String(hex).slice(1), 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255; const f = (c) => Math.round(255 + (c - 255) * k); return (f(r) << 16) | (f(g) << 8) | f(b); };
  function decorate(e) {
    if (!e || e.k !== 'p' || !window.PIXI) return;
    if (e.gearC) { e.gearC.destroy({ children: true }); e.gearC = null; }
    const lk = e.look; if (!lk) { e.body.tint = 0xffffff; return; }
    const c = new PIXI.Container(); e.gearC = c;
    if (lk.weapon) {
      const [cls, rar] = lk.weapon;
      if (rar === 'epic' || rar === 'legendary') { const gl = new PIXI.Graphics(); gl.beginFill(GR.RARITY[rar].hex, 0.5).drawCircle(0, 0, 5).endFill(); gl.blendMode = PIXI.BLEND_MODES.ADD; gl.position.set(6, -7); c.addChild(gl); c.wglow = gl; }
      const w = new PIXI.Sprite(weaponTex(cls, rar)); w.anchor.set(0.5); w.scale.set(11 / 64 * (['spear', 'staff', 'bow'].includes(cls) ? 1.35 : 1)); w.position.set(6, -7); c.addChild(w); c.w = w;
    }
    if (lk.pet && GR.PETS[lk.pet[0]]) {
      const P = GR.PETS[lk.pet[0]];
      const pg = new PIXI.Graphics(); pg.beginFill(parseInt(P.color.slice(1), 16), 0.35).drawEllipse(0, 0, 5, 2).endFill(); pg.position.set(-10, 0); c.addChild(pg);
      const cv = window.IsekaiIcons && window.IsekaiIcons.canvas(P.icon, 96);
      const t = cv ? new PIXI.Sprite(petTex(P.icon, cv)) : new PIXI.Text(P.icon, { fontSize: 22, fontFamily: 'Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif' });
      t.anchor.set(0.5, 1); if (cv) t.width = t.height = 10; else t.scale.set(0.42); t.position.set(-10, -1); c.addChild(t); c.pet = t; c.petShadow = pg; c.petSX = t.scale.x;
      if (t.texture && t.texture.baseTexture) t.texture.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
    }
    const outfit = lk.skin || lk.body;
    e.body.tint = outfit ? mix(outfit[1], 0.28) : 0xffffff;
    e.c.addChild(c);
  }
  function tickEnt(e, t) {
    const c = e.gearC; if (!c) return;
    const f = e.face || 1; c.scale.x = f;
    if (c.w) { c.w.y = -7 + e.body.y * 0.8; c.w.rotation = 0.35 + Math.sin(e.walk * 0.5) * 0.08; if (c.wglow) { c.wglow.y = c.w.y; c.wglow.alpha = 0.35 + 0.25 * Math.sin(t / 250); } }
    if (c.pet) { const bob = Math.abs(Math.sin(t / 220 + 1)) * 2.2; c.pet.y = -1 - bob; c.petShadow.scale.x = 1 - bob * 0.08; c.pet.scale.x = c.petSX; }
  }

  // ---------- hooks from client.js ----------
  function onMe(m) {
    const prev = me; me = m;
    const sk0 = $('sk-0'); const w = m.gear && m.gear.items.find((x) => x.u === m.gear.eq.weapon);
    const wk = w && m.level >= GR.GEAR[w.id].lvl ? w.id : null;
    if (sk0 && !wk && sk0.dataset.w) { delete sk0.dataset.w; sk0.querySelector('.ic').textContent = m.bag?.crossbow ? '🎯' : '👊'; }
    if (sk0 && wk && sk0.dataset.w !== wk) { sk0.dataset.w = wk; sk0.querySelector('.ic').innerHTML = `<img src="${ART.icon(wk, 96)}" alt="" style="width:30px;height:30px">`; }
    const dot = $('arm-dot'); if (dot && m.gear) dot.classList.toggle('hidden', !(m.gear.points > 0));
    const e = I().ents && I().ents.get(m.id); const lk = m.gear ? lookOf() : null;
    if (e && lk && JSON.stringify(lk) !== JSON.stringify(e.look || null)) { e.look = lk; decorate(e); }
    if (m.gear && lastRot != null && m.gear.shop.rot !== lastRot && I().toast) I().toast('🔄 The Armory restocked — new gear at Bram\'s!');
    if (m.gear) lastRot = m.gear.shop.rot;
    if (open) render();
    void prev;
  }
  // one-time, non-blocking banner (doesn't stop play or steal taps)
  function welcome(m) {
    const el = document.createElement('div'); el.className = 'arm-welcome'; el.setAttribute('role', 'status');
    el.innerHTML = `<span class="arm-wic">⚔️</span><div><b>${esc(m.title)}</b><small>${esc(m.text)}</small></div><button class="btn primary sm">Open</button><button class="arm-wx" aria-label="Dismiss">✕</button>`;
    document.body.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
    const bye = () => { el.classList.remove('on'); setTimeout(() => el.remove(), 400); };
    el.querySelector('.btn').addEventListener('click', () => { bye(); show(true, 'gear'); });
    el.querySelector('.arm-wx').addEventListener('click', bye);
    btn.classList.add('new'); setTimeout(bye, 15000);
  }
  btn.addEventListener('click', () => btn.classList.remove('new'));
  window.IsekaiGear = { onMe, fx, welcome, decorate, tickEnt, show, get open() { return open; }, get tab() { return tab; }, lookOf: () => (gear() ? lookOf() : null) };
})();
