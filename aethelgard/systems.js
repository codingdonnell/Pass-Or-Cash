// Aethelgard: Reborn — game systems as pure functions over the save state S (browser: window.AethSystems; node: require).
// Story/quests, the dialogue condition + effect DSL, reputation (karma, fame, titles, bounties), relationships (affinity,
// romance, marriage, households, adoption, children, nemeses), guilds (join / found / recruit / rank / jobs), companions
// (tame, level, evolve, mounts), the world-event director, and the economy (shops, clerks, farming, smithing, property,
// settlement). The 3D client calls these and renders the results; tests call them directly.
// In-game gold only. Duels stake in-game items/gold. Romance/family are all-ages, fade-to-black.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./content'), require('./rules'));
  else root.AethSystems = factory(root.AethContent, root.AethRules);
})(typeof self !== 'undefined' ? self : this, function (C, R) {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rng = (seed) => { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };

  // ---------- state ----------
  function newState(o = {}) {
    return {
      v: 1, created: false, name: o.name || 'Reborn', preset: o.preset || 0, skills: o.skills || [],
      level: 1, xp: 0, merit: 0, gold: 25, hp: 104, mp: 58, pos: null, yaw: 0, inDungeon: false, time: 9, weather: 'clear',
      inv: [{ id: 'w_rusty', n: 1 }, { id: 'a_cloth', n: 1 }, { id: 'p_health', n: 2 }, { id: 'p_ration', n: 2 }],
      equip: { weapon: 'w_rusty', armor: 'a_cloth' }, quests: {}, flags: {}, companion: null, discovered: ['lumina'], rations: 3, played: 0,
      world: { control_lumina: 'crown', guards: 'friendly', crown: 'neutral', accord: 'neutral', day: 1 },
      rep: { karma: 0, fame: 0, bounty: {} }, rel: {}, path: { crown: 0, accord: 0, sovereign: 0 },
      guilds: { member: [], ranks: {}, own: null }, companions: [], props: [], business: null, farm: null, careers: ['adventurer'],
      household: { members: [] }, settlement: { buildings: [], residents: [] }, events: { last: {}, log: [] }, clock: { hours: 0 },
      stats: { kills: {} }, demon: newDemon(),
    };
  }
  const newDemon = () => ({ codex: [], buffs: {}, shrines: {}, bm: null, heralds: {}, ch1: null, cleansed: 0, hunted: 0, raids: { won: 0, lost: 0 } });
  function D(S) { const d = (S.demon = S.demon || newDemon()); for (const [k, v] of Object.entries(newDemon())) if (d[k] == null) d[k] = v; return d; }
  const has = (S, id, n = 1) => (S.inv.find((x) => x.id === id)?.n || 0) >= n;
  const count = (S, id) => S.inv.find((x) => x.id === id)?.n || 0;
  function give(S, id, n = 1) {
    if (!R.ITEMS[id]) return false;
    const it = S.inv.find((x) => x.id === id);
    if (it) it.n += n; else { if (S.inv.length >= R.bagSize(S.skills)) return false; S.inv.push({ id, n }); }
    return true;
  }
  function take(S, id, n = 1) {
    const it = S.inv.find((x) => x.id === id); if (!it || it.n < n) return false;
    it.n -= n; if (it.n <= 0) { S.inv.splice(S.inv.indexOf(it), 1); if (S.equip.weapon === id && !has(S, id)) S.equip.weapon = null; if (S.equip.armor === id && !has(S, id)) S.equip.armor = null; }
    return true;
  }

  // ---------- reputation ----------
  const bountyTotal = (S) => Object.values(S.rep.bounty || {}).reduce((a, b) => a + b, 0);
  const isOutlaw = (S) => S.rep.karma <= -30 || bountyTotal(S) > 0;
  function addRep(S, { karma = 0, fame = 0 }) { S.rep.karma = clamp(S.rep.karma + karma, -100, 100); S.rep.fame = Math.max(0, S.rep.fame + fame); }
  function crime(S, faction, amount, karma = -5) { S.rep.bounty[faction] = (S.rep.bounty[faction] || 0) + amount; addRep(S, { karma }); }
  function title(S) { for (const t of [...C.TITLES].reverse().filter((t) => t.id !== 'unknown' && t.id !== 'wanderer').concat(C.TITLES.filter((t) => t.id === 'wanderer' || t.id === 'unknown'))) if (evalCond(S, t.cond)) return t; return C.TITLES[0]; }
  // Price multiplier: good renown and friendship make things cheaper; outlaws pay more. Appraiser's Eye handled by rules.price.
  function priceMult(S, npcId) {
    let m = 1 - clamp(S.rep.karma, -50, 50) / 500 - Math.min(S.rep.fame, 50) / 1000;
    const a = npcId ? affinity(S, npcId) : 0; m -= clamp(a, -50, 60) / 600;
    if (isOutlaw(S)) m += 0.25;
    if (S.flags.festival) m -= 0.15;
    return clamp(m, 0.6, 1.6);
  }
  // Who attacks the player: faction attitude + bounties. 'hostile' factions' guards/patrols attack on sight.
  function factionHostile(S, faction) {
    if (faction === 'bandits' || faction === 'rift' || faction === 'starless') return true;
    if (S.world[faction] === 'hostile') return true;
    if (faction === 'crown' && (S.rep.bounty.crown || 0) >= 100) return true;
    return false;
  }

  // ---------- relationships ----------
  function relOf(S, id) { return (S.rel[id] = S.rel[id] || { aff: 0, status: 'neutral' }); }
  const affinity = (S, id) => (S.rel[id] ? S.rel[id].aff : 0);
  function statusFromAff(r) {
    if (['partner', 'spouse', 'family'].includes(r.status)) return r.status;
    if (r.aff <= -60) return 'nemesis'; if (r.aff <= -20) return 'rival'; if (r.aff >= 60) return 'close'; if (r.aff >= 30) return 'friend'; return 'neutral';
  }
  function changeAff(S, id, d) {
    const r = relOf(S, id); r.aff = clamp(r.aff + d, -100, 100); r.status = statusFromAff(r);
    if (r.aff <= -60 && ['partner', 'spouse'].includes(r.status)) r.status = 'nemesis';
    return r;
  }
  function giftNpc(S, id, itemId) {
    const npc = C.NPCS[id]; if (!npc || !take(S, itemId)) return { ok: false };
    const liked = npc.likes.includes(itemId); const d = liked ? 10 : itemId === 'flower' || itemId === 'ring_silver' ? 6 : 2;
    changeAff(S, id, d); return { ok: true, liked, d };
  }
  function romance(S, id) { const npc = C.NPCS[id]; if (!npc || !npc.romance || affinity(S, id) < 45) return false; relOf(S, id).status = 'partner'; return true; }
  // Marriage: partner at 80+ affinity, a Silver Band and a house for the household. Several households are allowed,
  // one per house. The ceremony is an event (fade-to-black in the client).
  function canMarry(S, id) { const r = S.rel[id]; return !!(r && r.status === 'partner' && r.aff >= 80 && has(S, 'ring_silver') && freeHouse(S)); }
  function freeHouse(S) { const houses = S.props.filter((p) => C.PROPERTIES[p]?.kind === 'house'); const used = new Set((S.household.members || []).filter((m) => m.role === 'spouse').map((m) => m.house)); return houses.find((h) => !used.has(h)) || (houses.length ? houses[0] : null); }
  function marry(S, id) {
    if (!canMarry(S, id)) return false; take(S, 'ring_silver'); const house = freeHouse(S);
    relOf(S, id).status = 'spouse'; S.household.members.push({ id, role: 'spouse', house, since: S.world.day });
    return true;
  }
  function adopt(S, id, name) {
    const house = freeHouse(S); if (!house) return false;
    if (id && C.NPCS[id]) { relOf(S, id).status = 'family'; S.household.members.push({ id, role: 'child', house, adopted: true, since: S.world.day }); return true; }
    S.household.members.push({ name: name || 'Little One', role: 'child', house, adopted: true, since: S.world.day }); return true;
  }
  // "Start a family" with a spouse: after 3 in-game days a child joins the household (fade-to-black, no detail).
  function planFamily(S, spouseId) { const m = S.household.members.find((x) => x.id === spouseId && x.role === 'spouse'); if (!m) return false; m.expecting = S.world.day + 3; return true; }
  function tickFamily(S) {
    const born = [];
    for (const m of S.household.members) if (m.expecting && S.world.day >= m.expecting) {
      delete m.expecting; const child = { name: ['Aria', 'Bram', 'Cassia', 'Dorian', 'Elin', 'Finn'][S.household.members.length % 6], role: 'child', house: m.house, parent: m.id, since: S.world.day };
      S.household.members.push(child); born.push(child);
    }
    return born;
  }
  const nemeses = (S) => Object.keys(S.rel).filter((k) => S.rel[k].status === 'nemesis');

  // ---------- quests ----------
  function startQuest(S, id) { if (!C.QUESTS[id] || S.quests[id]) return false; S.quests[id] = { stage: 0, done: false, count: 0 }; return true; }
  const questActive = (S, id) => !!(S.quests[id] && !S.quests[id].done);
  const questStep = (S, id) => (questActive(S, id) ? C.QUESTS[id].steps[S.quests[id].stage] : null);
  function completeQuest(S, id) {
    const q = S.quests[id]; if (!q || q.done) return null; q.done = true; q.stage = C.QUESTS[id].steps.length;
    const rw = C.QUESTS[id].reward || {}; const out = { id, name: C.QUESTS[id].name, gold: rw.gold || 0, xp: 0, merit: 0, item: rw.item || null, levels: 0 };
    if (rw.gold) S.gold += rw.gold;
    if (rw.xp) { const r = R.addXp(S.level, S.xp, rw.xp, S.skills); S.level = r.level; S.xp = r.xp; out.xp = r.gained; out.levels = r.levels; }
    if (rw.merit) { out.merit = R.meritGain(rw.merit, S.skills); S.merit += out.merit; }
    if (rw.fame || rw.karma) addRep(S, { fame: rw.fame || 0, karma: rw.karma || 0 });
    if (rw.item) give(S, rw.item);
    // Act 2, Chapter 1: every path's intro quest converges on The Starless Whisper
    if (C.QUESTS[id].chapter === 1 && C.QUESTS[id].path && !S.quests.q_whisper) { startQuest(S, 'q_whisper'); S.flags.whisper_started = true; unlockCodex(S, 'regent_pact'); unlockCodex(S, 'heralds'); out.next = 'q_whisper'; }
    if (id === 'q_whisper') { D(S).heralds.nyx = D(S).heralds.nyx || 'slain'; unlockCodex(S, 'vaelgrim'); for (const h of ['gorrun', 'ysolde', 'sereth', 'obol']) unlockCodex(S, 'h_' + h); }
    return out;
  }
  function advance(S, id) { // move to the next step; completes at the end
    const q = S.quests[id]; if (!q || q.done) return null; q.stage++; q.count = 0;
    if (q.stage >= C.QUESTS[id].steps.length) return completeQuest(S, id);
    return { advanced: id, stage: q.stage };
  }
  // Progress hooks from gameplay. Returns completion/advance results for the UI.
  function progress(S, ev) {
    const out = [];
    for (const id of Object.keys(S.quests)) {
      const st = questStep(S, id); if (!st) continue;
      let hit = false;
      if (st.type === 'kill' && ev.kill === st.kind) { S.quests[id].count++; hit = S.quests[id].count >= st.n; }
      else if (st.type === 'reach' && ev.reach === st.poi) hit = true;
      else if (st.type === 'flag' && ev.flag === st.flag) hit = true;
      else if (st.type === 'boss' && ev.boss === st.id) hit = true;
      else if (st.type === 'item' && ev.item && count(S, st.id) >= st.n) hit = true;
      if (hit) { const r = advance(S, id); if (r) out.push(r); }
    }
    return out;
  }

  // ---------- dialogue DSL ----------
  const RANK_ORDER = ['F', 'E', 'D', 'C', 'B', 'A', 'S'];
  function cmp(a, op, b) { return op === '>=' ? a >= b : op === '<=' ? a <= b : op === '>' ? a > b : op === '<' ? a < b : op === '=' ? a == b : !!a; }
  function evalAtom(S, t) {
    let m;
    if ((m = t.match(/^quest:(\w+)(?:=(\d+))?$/))) return questActive(S, m[1]) && (m[2] == null || S.quests[m[1]].stage === +m[2]);
    if ((m = t.match(/^done:(\w+)$/))) return !!S.quests[m[1]]?.done;
    if ((m = t.match(/^flag:(\w+)$/))) return !!S.flags[m[1]];
    if ((m = t.match(/^world:(\w+)(?:=(\w+))?$/))) return m[2] == null ? !!S.world[m[1]] : String(S.world[m[1]]) === m[2];
    if ((m = t.match(/^aff:(\w+)(>=|<=|>|<|=)(-?\d+)$/))) return cmp(affinity(S, m[1]), m[2], +m[3]);
    if ((m = t.match(/^rel:(\w+)=(\w+)$/))) return (S.rel[m[1]]?.status || 'neutral') === m[2];
    if ((m = t.match(/^(karma|fame|gold|merit|level)(>=|<=|>|<|=)(-?\d+|bounty)$/))) {
      const v = m[1] === 'karma' || m[1] === 'fame' ? S.rep[m[1]] : S[m[1]]; return cmp(v, m[2], m[3] === 'bounty' ? bountyTotal(S) : +m[3]);
    }
    if ((m = t.match(/^bounty(>|>=)(\d+)$/))) return cmp(bountyTotal(S), m[1], +m[2]);
    if ((m = t.match(/^item:(\w+)(?:>=(\d+))?$/))) return has(S, m[1], m[2] ? +m[2] : 1);
    if ((m = t.match(/^guild:(\w+)$/))) return S.guilds.member.includes(m[1]);
    if (t === 'ownguild') return !!S.guilds.own;
    if ((m = t.match(/^own:(\w+)$/))) return S.props.includes(m[1]);
    if (t === 'house') return S.props.some((p) => C.PROPERTIES[p]?.kind === 'house');
    if ((m = t.match(/^companion:(\w+)$/))) return S.companions.some((c) => c.species === m[1]);
    if ((m = t.match(/^path:(\w+)(>=|<=|>|<|=)(\d+)$/))) return cmp(S.path[m[1]] || 0, m[2], +m[3]);
    if ((m = t.match(/^rank(>=|<=|=)([A-Z])$/))) return cmp(RANK_ORDER.indexOf(R.rankOf(S.merit)), m[1], RANK_ORDER.indexOf(m[2]));
    if ((m = t.match(/^skill:(\w+)$/))) return S.skills.includes(m[1]);
    if (t === 'ending') return !!S.world.act1;
    if (t === 'outlaw') return isOutlaw(S);
    if (t === 'nemesis') return nemeses(S).length > 0;
    if ((m = t.match(/^codex:(\w+)$/))) return D(S).codex.includes(m[1]);
    return false;
  }
  function evalCond(S, cond) {
    if (!cond) return true;
    return cond.split('&').map((x) => x.trim()).filter(Boolean).every((t) => (t[0] === '!' ? !evalAtom(S, t.slice(1)) : evalAtom(S, t)));
  }
  // Apply an effect string; returns { actions: [...for the client UI], results: [quest results], msgs: [] }.
  function applyEffects(S, fx) {
    const out = { actions: [], results: [], msgs: [] };
    if (!fx) return out;
    for (const e of fx.split('|').map((x) => x.trim()).filter(Boolean)) {
      let m;
      if ((m = e.match(/^quest:(\w+)=(\d+|done)$/))) {
        if (m[2] === 'done') { const r = S.quests[m[1]] ? completeQuest(S, m[1]) : null; if (r) out.results.push(r); }
        else { if (!S.quests[m[1]]) { startQuest(S, m[1]); out.msgs.push('New quest: ' + C.QUESTS[m[1]].name); } S.quests[m[1]].stage = +m[2]; }
      } else if ((m = e.match(/^quest:(\w+)\+1$/))) { const r = advance(S, m[1]); if (r) out.results.push(r); }
      else if ((m = e.match(/^flag:(\w+)$/))) { S.flags[m[1]] = true; out.results.push(...progress(S, { flag: m[1] })); }
      else if ((m = e.match(/^aff:(\w+)([+-]\d+)$/))) changeAff(S, m[1], +m[2]);
      else if ((m = e.match(/^(karma|fame)([+-]\d+)$/))) addRep(S, { [m[1]]: +m[2] });
      else if ((m = e.match(/^merit([+-]\d+)$/))) S.merit = Math.max(0, S.merit + R.meritGain(+m[1], S.skills, { bounty: true }));
      else if ((m = e.match(/^gold([+-]\d+)$/))) S.gold = Math.max(0, S.gold + +m[1]);
      else if ((m = e.match(/^path:(\w+)([+-]\d+)$/))) S.path[m[1]] = (S.path[m[1]] || 0) + +m[2];
      else if ((m = e.match(/^give:(\w+)(?:\*(\d+))?$/))) { give(S, m[1], m[2] ? +m[2] : 1); out.msgs.push('Received ' + R.ITEMS[m[1]]?.name); }
      else if ((m = e.match(/^take:(\w+)(?:\*(\d+))?$/))) take(S, m[1], m[2] ? +m[2] : 1);
      else if ((m = e.match(/^join:(\w+)$/))) { if (!S.guilds.member.includes(m[1])) { S.guilds.member.push(m[1]); S.guilds.ranks[m[1]] = 0; out.msgs.push('Joined the ' + C.GUILDS[m[1]].name); } }
      else if ((m = e.match(/^career:(\w+)$/))) { if (!S.careers.includes(m[1])) { S.careers.push(m[1]); out.msgs.push('New career: ' + C.CAREERS[m[1]].name); } }
      else if ((m = e.match(/^buy:(\w+)$/))) { if (!S.props.includes(m[1])) { S.props.push(m[1]); out.msgs.push('You now own: ' + C.PROPERTIES[m[1]].name); if (C.PROPERTIES[m[1]].kind === 'shop') S.business = S.business || { stock: [], clerk: false, sales: [], till: 0 }; if (C.PROPERTIES[m[1]].kind === 'plot') S.farm = S.farm || { crop: null, at: 0 }; } }
      else if ((m = e.match(/^romance:(\w+)$/))) { if (romance(S, m[1])) out.msgs.push(C.NPCS[m[1]].name + ' is now your partner ♥'); }
      else if ((m = e.match(/^adopt:(\w+)$/))) { if (adopt(S, m[1])) { out.msgs.push(C.NPCS[m[1]].name + ' joined your household'); out.actions.push({ type: 'fade', text: 'A new home, a new family.' }); } }
      else if ((m = e.match(/^recruit:(\w+)$/))) { recruitNamed(S, m[1]); out.msgs.push(C.NPCS[m[1]].name + ' will follow your banner'); }
      else if ((m = e.match(/^pet:(\w+)$/))) { const c = addCompanion(S, m[1]); out.actions.push({ type: 'name-companion', id: c.id }); }
      else if ((m = e.match(/^ending:(\w+)$/))) { const r = chooseEnding(S, m[1]); if (r) out.actions.push({ type: 'ending', id: m[1] }); }
      else if ((m = e.match(/^open:(.+)$/))) out.actions.push({ type: 'open', what: m[1] });
      else if ((m = e.match(/^duel:(\w+)$/))) out.actions.push({ type: 'duel', npc: m[1] });
      else if ((m = e.match(/^codex:(\w+)$/))) { if (unlockCodex(S, m[1])) out.msgs.push('Codex: ' + C.CODEX[m[1]].title); }
      else if ((m = e.match(/^world:(\w+)=(\w+)$/))) S.world[m[1]] = m[2];
      else if (e === 'alliance') { darkAlliance(S); out.msgs.push('Dark alliance sealed: a Starless Imp now guards your pens'); out.actions.push({ type: 'alliance' }); }
      else if (e === 'rest') out.actions.push({ type: 'rest' });
      else if (e === 'paybounty') { const b = bountyTotal(S); if (S.gold >= b) { S.gold -= b; S.rep.bounty = {}; out.msgs.push('Bounty paid.'); } }
    }
    return out;
  }
  function dialogueNode(S, npcId, nodeId) {
    const d = C.DIALOGUE[C.NPCS[npcId]?.dialog || npcId]; if (!d) return null;
    const n = d.nodes[nodeId || d.start]; if (!n) return null;
    return { id: nodeId || d.start, text: n.text, choices: n.choices.map((c, i) => ({ i, text: c.text, to: c.to })).filter((c, i) => evalCond(S, n.choices[i].if)) };
  }
  function choose(S, npcId, nodeId, i) {
    const d = C.DIALOGUE[C.NPCS[npcId]?.dialog || npcId]; const n = d && d.nodes[nodeId]; const c = n && n.choices[i];
    if (!c || !evalCond(S, c.if)) return null;
    const res = applyEffects(S, c.do); res.next = c.to || null; return res;
  }
  function talk(S, npcId) { changeAff(S, npcId, 0); return progress(S, { talk: npcId }); }

  // ---------- story: Act 1 endings flip the world ----------
  function chooseEnding(S, id) {
    const e = C.ACT1_ENDINGS[id]; if (!e || S.world.act1) return null;
    S.world.act1 = id; Object.assign(S.world, e.set); S.flags.act1_done = true; progress(S, { flag: 'act1_done' });
    if (id === 'sovereign') { if (!S.props.includes('claim_highmarch')) S.props.push('claim_highmarch'); }
    take(S, 'sigil'); addRep(S, { fame: 15 });
    return e;
  }

  // ---------- guilds ----------
  function foundGuild(S, name) {
    if (S.guilds.own) return { ok: false, why: 'You already lead a guild.' };
    if (RANK_ORDER.indexOf(R.rankOf(S.merit)) < RANK_ORDER.indexOf('D')) return { ok: false, why: 'Founding a guild needs Rank D.' };
    if (S.gold < 500) return { ok: false, why: 'The charter costs 500 gold.' };
    S.gold -= 500; S.guilds.own = { name: String(name || 'Starbound Company').slice(0, 30), members: [], jobs: [], renown: 0, nextId: 1 };
    return { ok: true };
  }
  function recruitPool(S, seed = S.world.day) {
    const r = rng(seed * 7919 + 13); const out = [];
    for (let i = 0; i < 4; i++) { const name = C.RECRUIT_NAMES[Math.floor(r() * C.RECRUIT_NAMES.length)]; out.push({ key: seed + '-' + i, name, power: 6 + Math.floor(r() * 10), fee: 40 + Math.floor(r() * 60) }); }
    return out;
  }
  function recruit(S, cand) {
    const g = S.guilds.own; if (!g || S.gold < cand.fee || g.members.length >= 12) return false;
    if (g.members.some((m) => m.key === cand.key)) return false;
    S.gold -= cand.fee; g.members.push({ id: g.nextId++, key: cand.key, name: cand.name, power: cand.power, rank: 0, xp: 0, busy: 0, injured: 0 }); return true;
  }
  function recruitNamed(S, npcId) {
    S.settlement.residents = S.settlement.residents || []; if (!S.settlement.residents.includes(npcId)) S.settlement.residents.push(npcId);
    const g = S.guilds.own; if (g && !g.members.some((m) => m.npc === npcId)) g.members.push({ id: g.nextId++, npc: npcId, name: C.NPCS[npcId].name, power: 18, rank: 1, xp: 0, busy: 0, injured: 0 });
  }
  function setRank(S, memberId, rank) { const m = S.guilds.own?.members.find((x) => x.id === memberId); if (!m) return false; m.rank = clamp(rank, 0, C.GUILD_RANKS.length - 1); return true; }
  const memberPower = (m) => m.power + m.rank * 4;
  function sendJob(S, jobId, memberIds) {
    const g = S.guilds.own, job = C.GUILD_JOBS.find((j) => j.id === jobId); if (!g || !job) return { ok: false };
    if (job.guild && !S.guilds.member.includes(job.guild)) return { ok: false, why: 'Needs the ' + C.GUILDS[job.guild].name };
    const team = g.members.filter((m) => memberIds.includes(m.id) && !m.busy && !m.injured); if (!team.length) return { ok: false, why: 'Pick free members.' };
    const now = S.clock.hours; team.forEach((m) => (m.busy = now + job.hours));
    g.jobs.push({ job: jobId, team: team.map((m) => m.id), done: now + job.hours, power: team.reduce((a, m) => a + memberPower(m), 0) });
    return { ok: true, hours: job.hours };
  }
  function resolveJobs(S, seed = 1) {
    const g = S.guilds.own; if (!g) return [];
    const r = rng(seed); const now = S.clock.hours; const out = [];
    g.jobs = g.jobs.filter((j) => {
      if (j.done > now) return true;
      const job = C.GUILD_JOBS.find((x) => x.id === j.job); const chance = clamp(0.35 + (j.power - job.power) / 40, 0.1, 0.95); const win = r() < chance;
      const team = g.members.filter((m) => j.team.includes(m.id));
      const gold = win ? Math.round(job.gold[0] + r() * (job.gold[1] - job.gold[0])) : 0;
      if (win) { S.gold += gold; addRep(S, { fame: job.fame || 0, karma: job.karma || 0 }); g.renown += 1; if (job.loot) give(S, job.loot, 1 + Math.floor(r() * 2)); }
      team.forEach((m) => { m.busy = 0; m.xp += win ? 10 : 3; if (m.xp >= 30 * (m.rank + 1) && m.rank < 3) { m.xp = 0; m.power += 2; } if (r() < job.risk) m.injured = now + 12; });
      out.push({ job: job.name, win, gold, team: team.map((m) => m.name) });
      return false;
    });
    g.members.forEach((m) => { if (m.injured && m.injured <= now) m.injured = 0; });
    return out;
  }

  // ---------- companions ----------
  function addCompanion(S, species, name, o = {}) {
    const sp = C.SPECIES[species]; const c = { id: 'c' + (S.companions.length + 1) + '_' + species, species, name: name || sp.name, level: 1, xp: 0, wins: 0, evolved: false, home: o.home || 'party', soul: !!o.soul };
    S.companions.push(c); if (!sp.mount && !S.companions.some((x) => x.active)) c.active = true; return c;
  }
  function companionStats(c) { const sp = C.SPECIES[c.species]; const k = 1 + (c.level - 1) * 0.12 + (c.evolved ? 0.5 : 0); return { hp: Math.round(sp.hp * k), atk: Math.round(sp.atk * k), speed: sp.speed * (c.evolved ? 1.1 : 1), name: c.evolved ? sp.evolve : sp.name }; }
  // Soul Naming: bind a weakened wild beast (costs max mana), evolve after 5 victories (costs more).
  const soulManaCost = (S) => S.companions.filter((c) => c.soul).reduce((a, c) => a + 20 + (c.evolved ? 10 : 0), 0);
  function companionWin(S, id) {
    const c = S.companions.find((x) => x.id === id); if (!c) return null;
    c.wins++; c.xp += 10; if (c.xp >= 25 * c.level) { c.xp = 0; c.level++; }
    if (!c.evolved && c.wins >= 5 && (c.soul || S.skills.includes('soulnaming'))) { c.evolved = true; return { evolved: true, name: C.SPECIES[c.species].evolve }; }
    return { evolved: false };
  }
  // Feeding tames gentle creatures over a few visits; residents can live in town or your settlement.
  function feed(S, species) { S.flags['tame_' + species] = (S.flags['tame_' + species] || 0) + 1; if (S.flags['tame_' + species] >= 3) { S.flags['tame_' + species] = 0; return addCompanion(S, species); } return null; }
  function setHome(S, id, home) { const c = S.companions.find((x) => x.id === id); if (!c) return false; c.home = home; if (home !== 'party') c.active = false; return true; }
  function setActive(S, id) { S.companions.forEach((c) => (c.active = c.id === id && !C.SPECIES[c.species].mount)); const c = S.companions.find((x) => x.id === id); if (c) c.home = 'party'; return !!c; }

  // ---------- world event director ----------
  // Called once per in-game hour with where the player is. Picks at most one event whose condition holds, off cooldown.
  function directEvents(S, { where = 'wild', night = false, seed = 1, chance = 0.35 } = {}) {
    const r = rng(seed); if (r() > chance) return null;
    const now = S.clock.hours;
    const w = (e) => (e.fameWeight ? e.weight * (1 + Math.min(S.rep.fame, 200) / 25) : e.weight);
    const pool = C.EVENTS.filter((e) => (e.where === 'any' || e.where === where || (e.where === 'road' && where === 'wild'))
      && (!e.when || (e.when === 'night') === night) && (now - (S.events.last[e.id] ?? -1e9)) >= e.cooldown && evalCond(S, e.cond));
    if (!pool.length) return null;
    let t = r() * pool.reduce((a, e) => a + w(e), 0);
    for (const e of pool) { t -= w(e); if (t <= 0) { S.events.last[e.id] = now; S.events.log = [{ id: e.id, at: now }, ...(S.events.log || [])].slice(0, 20); return e; } }
    return null;
  }

  // ---------- economy ----------
  // Your stall sells while time passes: each hour, each stocked item sells with a chance that falls as the price rises
  // above its value (and rises with fame and festivals). A clerk (wage 15/day) lets it sell while you are away.
  function stockShop(S, itemId, n, price) { if (!S.business || !take(S, itemId, n)) return false; const s = S.business.stock.find((x) => x.id === itemId); if (s) { s.n += n; s.price = price; } else S.business.stock.push({ id: itemId, n, price: Math.max(1, Math.round(price)) }); return true; }
  function setPrice(S, itemId, price) { const s = S.business?.stock.find((x) => x.id === itemId); if (!s) return false; s.price = Math.max(1, Math.round(price)); return true; }
  function simulateShop(S, hours, { present = false, seed = 1 } = {}) {
    const b = S.business; if (!b || (!present && !b.clerk)) return [];
    const r = rng(seed); const sold = [];
    for (let h = 0; h < hours; h++) for (const s of b.stock) {
      if (s.n <= 0) continue; const v = R.ITEMS[s.id].value || 1; const ratio = s.price / v;
      const p = clamp(0.22 * (1.6 - ratio) * (1 + Math.min(S.rep.fame, 40) / 80) * (S.flags.festival ? 1.4 : 1), 0, 0.6);
      if (r() < p) { s.n--; b.till += s.price; sold.push({ id: s.id, price: s.price, hour: S.clock.hours + h }); }
    }
    b.stock = b.stock.filter((s) => s.n > 0); b.sales = [...sold, ...(b.sales || [])].slice(0, 30);
    return sold;
  }
  function collectTill(S) { const g = S.business?.till || 0; if (g) { S.gold += g; S.business.till = 0; } return g; }
  function plant(S, crop) {
    const c = C.CROPS[crop]; if (!S.farm || S.farm.crop || !c) return false;
    const seed = crop === 'wheat' ? 'seed_wheat' : 'seed_herb';
    if (!take(S, seed, 1)) { if (S.gold < c.seed) return false; S.gold -= c.seed; }
    S.farm = { crop, at: S.clock.hours }; return true;
  }
  function farmReady(S) { return !!(S.farm?.crop && S.clock.hours - S.farm.at >= C.CROPS[S.farm.crop].hours); }
  function harvest(S) { if (!farmReady(S)) return null; const [id, n] = C.CROPS[S.farm.crop].yield; give(S, id, n); S.farm = { crop: null, at: 0 }; return { id, n }; }
  // Smithing: the timing minigame returns hits 0..1 per strike; the average decides the rarity of the forged item.
  function forge(S, scores, kind = 'weapon') {
    if (!take(S, 'm_ore', 2)) return { ok: false, why: 'Needs 2 Iron Ore.' };
    const q = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const table = kind === 'weapon' ? ['w_rusty', 'w_iron', 'w_fang', 'w_vask'] : ['a_cloth', 'a_leather', 'a_chain', 'a_rift'];
    const id = table[q >= 0.9 ? 3 : q >= 0.7 ? 2 : q >= 0.4 ? 1 : 0]; give(S, id); return { ok: true, id, quality: q };
  }
  function buyProperty(S, propId) { const p = C.PROPERTIES[propId]; if (!p || S.props.includes(propId) || S.gold < p.price) return false; S.gold -= p.price; applyEffects(S, 'buy:' + propId); return true; }
  // Daily wages and costs (called when the day rolls over).
  function newDay(S) {
    S.world.day++; S.rations = 3; const out = { wages: 0, clerk: 0, born: [] };
    if (S.careers.includes('guard') && !isOutlaw(S) && S.world.guards !== 'hostile') { S.gold += 25; out.wages += 25; }
    if (S.business?.clerk) { const w = Math.min(15, S.gold + (S.business.till || 0)); S.business.till -= w; if (S.business.till < 0) { S.gold += S.business.till; S.business.till = 0; } out.clerk = w; }
    out.born = tickFamily(S); delete S.flags.festival; delete S.flags.road_safe_today; return out;
  }
  function buildInSettlement(S, key, slot) {
    const b = C.SETTLEMENT_BUILDINGS[key]; if (!b || !S.world.highmarch_claimed) return { ok: false, why: 'Claim Highmarch first.' };
    if (b.needs && !evalCond(S, b.needs)) return { ok: false, why: 'Needs the dark alliance.' };
    if (S.gold < b.gold) return { ok: false, why: 'Not enough gold.' };
    for (const [m, n] of Object.entries(b.mats)) if (!has(S, m, n)) return { ok: false, why: 'Needs ' + n + ' ' + R.ITEMS[m].name };
    if (S.settlement.buildings.some((x) => x.slot === slot)) return { ok: false, why: 'That plot is taken.' };
    S.gold -= b.gold; for (const [m, n] of Object.entries(b.mats)) take(S, m, n);
    S.settlement.buildings.push({ key, slot }); return { ok: true };
  }
  const prosperity = (S) => S.settlement.buildings.reduce((a, b) => a + (C.SETTLEMENT_BUILDINGS[b.key]?.prosperity || 0), 0) + (S.settlement.residents || []).length + S.companions.filter((c) => c.home === 'settlement').length;

  // ---------- the Demon Lord arc ----------
  function unlockCodex(S, id) { const d = D(S); if (!C.CODEX[id] || d.codex.includes(id)) return false; d.codex.push(id); return true; }
  const introQuest = (path) => 'q_a2_' + path;
  // After an Act 1 ending: Act 2, Chapter 1 starts with the intro quest of that path.
  function startAct2(S) {
    const d = D(S); const path = S.world.act1; if (!path || d.ch1) return null;
    d.ch1 = path; S.flags.starless_seen = true; startQuest(S, introQuest(path)); unlockCodex(S, 'shrines'); return introQuest(path);
  }
  // Demon shrines: a day of power (buff) for karma and the trust of people who know you; once per 2 days each.
  function shrineReady(S, id) { const last = D(S).shrines[id]; return last == null || S.clock.hours - last >= 48; }
  function useShrine(S, id) {
    const sh = C.SHRINES[id]; if (!sh) return { ok: false, why: 'Unknown shrine.' };
    if (!shrineReady(S, id)) return { ok: false, why: 'The shrine is silent. Come back in a day or two.' };
    const d = D(S); d.shrines[id] = S.clock.hours; d.buffs[sh.buff] = S.clock.hours + 24;
    addRep(S, { karma: sh.karma }); for (const [npc, n] of Object.entries(sh.aff || {})) changeAff(S, npc, n); unlockCodex(S, 'shrines');
    return { ok: true, buff: sh.buff, until: d.buffs[sh.buff] };
  }
  const buffActive = (S, b) => (D(S).buffs[b] || -1) > S.clock.hours;
  // Corruption: cleanse (Dew, Soul Naming, Dread Aura) → tame, or hunt. Both count for "cleanse, tame or slay".
  const cleanseThreshold = (S) => (has(S, 'charm_heart') ? 0.65 : 0.45);
  const dewThreshold = (S) => (has(S, 'charm_heart') ? 0.65 : 0.5);
  function cleanse(S) { D(S).cleansed++; addRep(S, { karma: 2 }); return progress(S, { kill: 'corrupt' }); }
  function huntCorrupt(S) { D(S).hunted++; return progress(S, { kill: 'corrupt' }); }
  function tameCleansed(S, species) { if (!C.SPECIES[species]) return null; const c = addCompanion(S, species); if (!C.SPECIES[species].mount) setActive(S, c.id); return c; }
  // Nyx's thralls: a Reborn with befriended beasts may free them instead of cutting them down.
  const canFreeThralls = (S) => S.companions.some((c) => !C.SPECIES[c.species].mount);
  function nyxThralls(S, choice) {
    const d = D(S); if (d.heralds.nyx_thralls) return false;
    if (choice === 'free') { if (!canFreeThralls(S)) return false; d.heralds.nyx_thralls = 'freed'; addRep(S, { karma: 6, fame: 2 }); }
    else { d.heralds.nyx_thralls = 'slain'; addRep(S, { fame: 4 }); }
    return true;
  }
  function heraldDefeated(S, id) {
    const d = D(S); d.heralds[id] = 'slain'; unlockCodex(S, 'h_' + id);
    if (id === 'nyx') give(S, 't_nyx');
    return progress(S, { boss: id });
  }
  // Herald hunts scale with fame (after Chapter 1): chance per wild hour.
  const heraldHuntChance = (S) => (S.quests.q_whisper?.done ? clamp((S.rep.fame - 15) / 300, 0, 0.15) : 0);
  // Blood moon: raids on the town you own or protect. Three waves; defend until dawn.
  const bloodMoonTarget = (S) => (S.world.dark_alliance === 'yes' ? 'spared' : S.world.act1 === 'sovereign' && S.world.highmarch_claimed ? 'highmarch' : 'lumina');
  function startBloodMoon(S) { const d = D(S); if (d.bm?.active) return null; d.bm = { active: true, day: S.world.day, waves: 0, cleared: 0, target: bloodMoonTarget(S) }; unlockCodex(S, 'blood_moon'); return d.bm; }
  function waveCleared(S) { const bm = D(S).bm; if (!bm?.active) return null; bm.cleared++; return bm.cleared; }
  function endBloodMoon(S) {
    const d = D(S); const bm = d.bm; if (!bm?.active) return null; bm.active = false;
    const defended = bm.cleared >= 3; const out = { defended, target: bm.target, gold: 0 };
    if (bm.target === 'spared') return out;
    if (defended) { out.gold = 80; S.gold += 80; addRep(S, { fame: 5, karma: 3 }); d.raids.won++; }
    else { d.raids.lost++; if (bm.target === 'lumina') for (const n of ['tobin', 'elsa', 'wren']) changeAff(S, n, -2); else if (S.business) S.business.till = Math.floor((S.business.till || 0) / 2); out.lost = true; }
    return out;
  }
  // Dark alliance (Sovereign path): a Starless Imp in the pens, the Starless Spire unlocked, karma cost paid by the dialogue.
  function darkAlliance(S) {
    S.flags.dark_alliance = true; S.world.dark_alliance = 'yes';
    if (!S.companions.some((c) => c.species === 'imp')) addCompanion(S, 'imp', 'Cinder', { home: 'settlement' });
    return true;
  }

  return { newState, has, count, give, take, rng,
    bountyTotal, isOutlaw, addRep, crime, title, priceMult, factionHostile,
    relOf, affinity, changeAff, giftNpc, romance, canMarry, marry, adopt, planFamily, tickFamily, nemeses,
    startQuest, questActive, questStep, completeQuest, advance, progress,
    evalCond, applyEffects, dialogueNode, choose, talk, chooseEnding,
    foundGuild, recruitPool, recruit, recruitNamed, setRank, sendJob, resolveJobs,
    addCompanion, companionStats, soulManaCost, companionWin, feed, setHome, setActive,
    unlockCodex, startAct2, shrineReady, useShrine, buffActive, cleanseThreshold, dewThreshold, cleanse, huntCorrupt, tameCleansed, canFreeThralls, nyxThralls, heraldDefeated,
    heraldHuntChance, bloodMoonTarget, startBloodMoon, waveCleared, endBloodMoon, darkAlliance, demon: D,
    directEvents, stockShop, setPrice, simulateShop, collectTill, plant, farmReady, harvest, forge, buyProperty, newDay, buildInSettlement, prosperity };
});
