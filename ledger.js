// Midnight Ledger: a one-city crime sim for Pass or Cash. Pick a side: Detective (procedural cases: scene, interviews,
// alibis, case board, accusation) or Crime Boss (crew, heists, fronts, heat, rival turf). Both sides share one city map and
// feed each other: the boss's past jobs become the detective's "From the Ledger" cases, and a high-ranking detective
// makes police sweeps likelier for the boss. All-ages: no violence shown, outcomes are text that fades in from black.
// Pretend "city cash" only. Saves in localStorage on this device.
// Test hooks: ?seed=N repeatable city, ?speed=N faster playback, window.MidnightLedger.
(() => {
  'use strict';
  const G = window.LedgerGen, A = window.LedgerArt;
  const $ = (id) => document.getElementById(id);
  const ic = A.icon;
  const Q = new URLSearchParams(location.search);
  const SPEED = Math.max(1, Number(Q.get('speed')) || 1);
  const KEY = 'midnightledger_v1';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const cc = (n) => `${fmt(n)} city cash`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms / SPEED));
  let S = null, tab = null, boardSel = null, talk = null, plan = null, map = null, locOpen = null;

  // ---------- save ----------
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
  function load() { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && v.v === 1 && v.seed ? v : null; } catch { return null; } }
  const YOU_LOOK = { coat: '#3a1a5a', skin: '#c98e6a', hair: '#1c1424', style: 'short', hat: 'fedora', extra: 'tie', accent: '#ff6fb5' };
  function newDet() { return { cash: 800, rep: 0, night: 1, hours: 10, kit: {}, caseN: 0, active: null, leads: [], solved: [], ledgerUsed: 0 }; }
  function newBoss() {
    const used = new Set();
    const b = { cash: 3000, cred: 0, heat: 10, night: 1, ap: 4, crew: [], recruits: [], fronts: {}, shut: {}, jobs: [], control: G.initialControl(S.seed), challenges: [], history: [], rolls: 0, won: false };
    b.crew.push({ id: 'you', name: 'You', role: 'Boss', look: YOU_LOOK, smarts: 6, nerve: 5, stealth: 5, charm: 6, xp: 0, lvl: 1, wage: 0, away: 0 });
    const st = G.makeRecruit(S.seed, 'starter', used); st.wage = Math.round(st.wage * 0.7); b.crew.push(st);
    refreshBossOffers(b);
    return b;
  }
  const D = () => S.det, B = () => S.boss;
  const side = () => S && S.side;

  // ---------- detective ----------
  const maxHours = () => 10 + (D().kit.coffee ? 2 : 0);
  function fillLeads() {
    const d = D();
    while (d.leads.length < 2) {
      let from = null;
      const hist = S.boss ? S.boss.history : [];
      if (hist.length > d.ledgerUsed) from = hist[d.ledgerUsed++];
      const c = G.makeCase(S.seed, ++d.caseN, from);
      c.openedNight = d.night;
      d.leads.push(c);
    }
  }
  function spendHours(h) {
    const d = D();
    if (d.hours < h) { toast('clock', 'Out of time tonight. End the night to rest up.', 'bad'); return false; }
    d.hours -= h; return true;
  }
  const activeCase = () => D().active;
  const sus = (c, id) => c.suspects.find((s) => s.id === id);
  function takeCase(id) {
    const d = D();
    if (d.active) return toast('file', 'Finish your current case first.', 'bad');
    const i = d.leads.findIndex((c) => c.id === id); if (i < 0) return;
    d.active = d.leads.splice(i, 1)[0]; d.active.status = 'open'; d.active.openedNight = d.night;
    save(); toast('file', `Case opened: ${d.active.title}`, 'good');
    const v = G.venue(d.active.venue); map && map.pulse(v.x, v.y, '#ff6fb5');
    tab = 'cases'; render();
  }
  function openScene() {
    const c = activeCase(); if (!c) return;
    if (!spendHours(1)) return;
    c.scene = true; save(); render();
    const v = G.venue(c.venue);
    $('sc-title').textContent = v.name;
    $('sc-kicker').textContent = 'Crime scene · ' + c.title;
    const sc = A.scene(v.type);
    $('scene-art').innerHTML = sc.svg;
    const lamp = !!D().kit.lamp;
    $('hot').innerHTML = c.spots.map((s, i) => {
      const [x, y] = sc.slots[s.slot];
      const yy = ((y * 2.4 + 20 - 18) / 240) * 100;
      const faded = lamp && !s.found && (s.kind === 'none' || s.kind === 'herring');
      return `<button class="hs${s.found ? ' found' : ''}${faded ? ' faded' : ''}" data-spot="${i}" style="left:${x}%;top:${yy}%" aria-label="Search spot ${i + 1}">${s.found ? ic('check') : ic('search')}</button>`;
    }).join('');
    $('scene-msg').innerHTML = c.spots.some((s) => s.found) ? 'You are back at the scene. Anything you missed?' : 'Tap the glowing spots to search.';
    show('ov-scene');
  }
  function searchSpot(i) {
    const c = activeCase(); const s = c && c.spots[i]; if (!s) return;
    const first = !s.found; s.found = true;
    const el = document.querySelector(`.hs[data-spot="${i}"]`); if (el) { el.classList.add('found'); el.classList.remove('faded'); el.innerHTML = ic('check'); }
    if (s.kind === 'trace') { $('scene-msg').innerHTML = `<b>Evidence:</b> ${esc(s.text)}. Whoever carries this trace was here.`; if (first) toast('search', 'New evidence for the case board', 'good'); }
    else if (s.kind === 'log') $('scene-msg').innerHTML = `<b>Note:</b> ${esc(s.text)}`;
    else $('scene-msg').textContent = s.text;
    save(); render();
  }
  // Interview: 3 questions per visit (1 hour).
  function openTalk(sid) {
    const c = activeCase(); if (!c) return;
    const s = sus(c, sid); if (!s) return;
    if (c.wrong.includes(sid)) return toast('user', `${s.name} has been cleared.`, '');
    if (!spendHours(1)) return;
    const n = c.notes[sid] = c.notes[sid] || {};
    talk = { sid, left: 3 };
    $('tk-face').innerHTML = A.portrait(s.look);
    $('tk-name').textContent = s.name; $('tk-job').textContent = cap1(s.job);
    $('tk-log').innerHTML = '';
    line('them', n.met ? `"Back again, detective? Make it quick."` : `"${esc(pickGreet(s))}"`);
    if (!n.met) { n.met = true; line('note', `You notice: ${esc(G.trace(s.trace).obs)}.`); }
    save(); drawChoices(); show('ov-talk'); render();
  }
  const GREETS = ['Detective. I already told the officers everything.', 'Is this going to take long? I have places to be.', 'Oh! Sit, sit. Terrible business, all of it.', 'I figured you would come knocking.'];
  const pickGreet = (s) => GREETS[G.hash(s.name) % GREETS.length];
  const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  function line(who, html) { const d = document.createElement('div'); d.className = 'bubble ' + who; d.innerHTML = html; $('tk-log').appendChild(d); d.scrollIntoView({ block: 'nearest' }); }
  function drawChoices() {
    const c = activeCase(), s = sus(c, talk.sid), n = c.notes[s.id];
    $('tk-q').innerHTML = [0, 1, 2].map((i) => `<i class="${i < 3 - talk.left ? 'used' : ''}"></i>`).join('');
    const opts = [];
    if (talk.left > 0) {
      if (!n.claim) opts.push({ k: 'alibi', icon: 'clock', text: 'Where were you around 11 last night?' });
      if (!n.motive) {
        opts.push({ k: 'motive-gentle', icon: 'chat', text: `How did you know ${c.victim.name}?`, tone: 'Gentle' });
        opts.push({ k: 'motive-firm', icon: 'bolt', text: `You had a reason to want this, didn't you?`, tone: 'Firm' });
      }
      const others = c.suspects.filter((o) => o.id !== s.id && !(c.notes[o.id] || {}).motive);
      if (others.length) opts.push({ k: 'rumor', icon: 'eye', text: 'Heard anything about the others?', tone: D().kit.informant ? 'Free' : '' });
    }
    opts.push({ k: 'leave', icon: 'arrow', text: talk.left > 0 ? "That's all for now." : 'Leave' });
    $('tk-choices').innerHTML = opts.map((o) => `<button class="choice" data-ask="${o.k}">${ic(o.icon)}<span>${esc(o.text)}</span>${o.tone ? `<span class="tone">${o.tone}</span>` : ''}</button>`).join('');
  }
  function ask(k) {
    const c = activeCase(), s = sus(c, talk.sid), n = c.notes[s.id];
    if (k === 'leave') { hide('ov-talk'); talk = null; render(); return; }
    const v = G.venue(s.alibi);
    if (k === 'alibi') {
      line('you', 'Where were you around 11 last night?');
      line('them', `"At ${esc(v.name)}, all evening. Ask ${esc(v.witness)} if you don't believe me."`);
      n.claim = true; line('note', `Lead: check the alibi at ${esc(v.name)} on the map.`);
      talk.left--;
    } else if (k.startsWith('motive')) {
      const tone = k.split('-')[1];
      line('you', tone === 'gentle' ? `How did you know ${esc(c.victim.name)}?` : `You had a reason to want this, didn't you?`);
      if (tone !== s.temper) {
        line('them', tone === 'gentle' ? '"Save the sweet talk, detective. Ask me straight or don\'t ask."' : '"I don\'t have to take that tone from you."');
        line('note', tone === 'gentle' ? 'They seem to respect a direct approach.' : 'A softer touch might work better.');
      } else {
        n.motive = true;
        line('them', s.motive ? `"...Fine. I ${esc(s.motiveText)}. That doesn't make me a thief."` : `"Me? I ${esc(s.motiveText)}. Why would I ruin that?"`);
        line('note', s.motive ? `Motive found: ${esc(s.name)}.` : `${esc(s.name)} had no reason to do it.`);
        if (s.motive) toast('file', 'New evidence: a motive', 'good');
      }
      talk.left--;
    } else if (k === 'rumor') {
      const others = c.suspects.filter((o) => o.id !== s.id && !(c.notes[o.id] || {}).motive);
      const o = others[G.hash(s.id + c.id + talk.left) % others.length];
      line('you', 'Heard anything about the others?');
      const on = c.notes[o.id] = c.notes[o.id] || {};
      on.motive = true;
      line('them', o.motive ? `"Word is ${esc(o.name)} ${esc(o.motiveText)}. Just saying."` : `"${esc(o.name)}? Honestly, they ${esc(o.motiveText)}."`);
      line('note', o.motive ? `Motive found: ${esc(o.name)}.` : `${esc(o.name)} had no reason to do it.`);
      if (o.motive) toast('file', 'New evidence: a motive', 'good');
      if (!D().kit.informant) talk.left--;
    }
    if (talk.left <= 0) line('them', '"I\'ve said enough. We\'re done here."');
    save(); drawChoices(); render();
  }
  function checkAlibi(sid) {
    const c = activeCase(); const s = c && sus(c, sid); if (!s) return;
    if (!spendHours(1)) return;
    const n = c.notes[sid]; n.alibiChecked = true;
    const v = G.venue(s.alibi);
    map && map.pulse(v.x, v.y, s.alibiBroken ? '#ff5a7a' : '#5cf2b0');
    save(); hide('ov-loc'); render();
    playText({ kicker: v.name, title: 'Alibi check: ' + s.name, beats: [], out: s.alibiBroken
      ? { grade: 'lose', head: 'Alibi broken', text: `${cap1(v.witness)} shakes their head: "${s.name}? Not last night. Their usual seat stayed empty." New evidence for the board.` }
      : { grade: 'win', head: 'Alibi holds', text: `${cap1(v.witness)} nods: "${s.name} was here from ten till well past midnight. Never left."` } });
  }
  function pinCard(cardId, sid) {
    const c = activeCase(); if (!c) return;
    if (c.pins[cardId] === sid) delete c.pins[cardId]; else c.pins[cardId] = sid;
    boardSel = null; save(); drawBoard(); render();
  }
  function openAccuse() {
    const c = activeCase(); if (!c) return;
    $('ac-text').textContent = `Pick the suspect you can prove did it. You need at least two pieces of evidence pinned to them. A wrong call costs reputation.`;
    $('ac-grid').innerHTML = c.suspects.map((s) => {
      const n = Object.values(c.pins).filter((x) => x === s.id).length, out = c.wrong.includes(s.id);
      return `<button class="sus${out ? ' out' : ''}" data-accuse="${s.id}" ${out || n < 2 ? 'disabled' : ''}><span class="mini-face">${A.portrait(s.look)}</span><b>${esc(s.name)}</b><small>${out ? 'Cleared' : `${n} pinned`}</small></button>`;
    }).join('');
    show('ov-accuse');
  }
  function accuse(sid) {
    const d = D(), c = activeCase(); if (!c) return;
    const j = G.judge(c, sid), s = sus(c, sid);
    hide('ov-accuse'); hide('ov-board');
    if (j.correct) {
      const pay = Math.round(c.reward * (1 + 0.2 * j.valid)), rep = 10 + 6 * j.kinds;
      d.cash += pay; d.rep += rep;
      d.solved.unshift({ title: c.title, stars: j.stars, night: d.night, culprit: s.name });
      d.active = null; save(); render();
      playText({ kicker: 'Case closed', title: c.title, beats: [`You lay the evidence out, piece by piece.`, `${s.name} goes quiet, then finally talks.`, `${cap1(c.prize)} is recovered without a fuss.`].map((t) => ({ text: t, ok: true })),
        out: { grade: 'win', head: 'Solved', stars: j.stars, text: `${j.valid} piece${j.valid === 1 ? '' : 's'} of evidence held up. +${cc(pay)}, +${rep} reputation.` } });
    } else {
      c.wrong.push(sid); c.accusations++;
      for (const k of Object.keys(c.pins)) if (c.pins[k] === sid) delete c.pins[k];
      d.rep = Math.max(0, d.rep - 8);
      let text = `${s.name} had a solid answer for everything. -8 reputation. The real culprit is still out there.`;
      if (c.accusations >= 3) { d.rep = Math.max(0, d.rep - 5); d.solved.unshift({ title: c.title, stars: 0, night: d.night, cold: true }); d.active = null; text = `Three wrong calls. The case has gone cold. -13 reputation.`; }
      save(); render();
      playText({ kicker: 'Wrong call', title: c.title, beats: [{ text: `You name ${s.name} in front of everyone.`, ok: false }], out: { grade: 'lose', head: c.accusations >= 3 || !d.active ? 'Case gone cold' : 'Not them', text } });
    }
  }
  function buyKit(id) {
    const d = D(), k = G.KIT.find((x) => x.id === id); if (!k || d.kit[id]) return;
    if (d.cash < k.cost) return toast('cash', 'Not enough city cash yet.', 'bad');
    d.cash -= k.cost; d.kit[id] = true; if (id === 'coffee') d.hours += 2;
    save(); toast('check', `${k.name} added to your kit`, 'good'); render();
  }
  function endNightDet() {
    const d = D(); const lines = [];
    const before = d.leads.map((c) => c.id);
    d.night++; d.hours = maxHours();
    fillLeads();
    for (const c of d.leads) if (!before.includes(c.id)) lines.push({ i: 'file', t: `New lead: ${c.title}${c.fromLedger ? ' (from the Ledger)' : ''}` });
    if (d.active) lines.push({ i: 'board', t: `Your case is still open: ${d.active.title}.` });
    lines.push({ i: 'clock', t: `${maxHours()} hours of legwork ready for night ${d.night}.` });
    save(); render(); report(`Night ${d.night - 1} is over`, lines, `Start night ${d.night}`);
  }

  // ---------- crime boss ----------
  const avail = (b, m) => (m.away || 0) <= b.night;
  function refreshBossOffers(b) {
    b.jobs = [];
    for (let i = 0; i < 12 && b.jobs.length < 3; i++) { const h = G.makeHeist(S.seed, b.night, i); if (!b.jobs.some((j) => j.venue === h.venue)) b.jobs.push(h); }
    const used = new Set(b.crew.map((m) => m.name));
    b.recruits = [0, 1, 2].map((i) => G.makeRecruit(S.seed, `${b.night}:${i}`, used)).filter((r) => !b.crew.some((m) => m.name === r.name));
  }
  function spendAP(n) { const b = B(); if (b.ap < n) { toast('moon', 'No moves left tonight. End the night.', 'bad'); return false; } b.ap -= n; return true; }
  function openPlanner(jid) {
    const b = B(), h = b.jobs.find((j) => j.id === jid); if (!h) return;
    const ready = b.crew.filter((m) => avail(b, m));
    plan = { jid, crew: ready.slice(0, 3).map((m) => m.id), approach: 'quiet' };
    hide('ov-loc'); drawPlanner(); show('ov-heist');
  }
  function drawPlanner() {
    const b = B(), h = b.jobs.find((j) => j.id === plan.jid), v = G.venue(h.venue);
    $('hp-kicker').textContent = `Plan the job · ${G.district(v.d).name}`;
    $('hp-title').textContent = cap1(h.title);
    $('hp-facts').innerHTML = `<div>Take<b>${fmt(h.pay)}</b></div><div>Security<b>${h.diff}</b></div><div>Heat<b>+${h.heat}</b></div>`;
    $('hp-crew').innerHTML = b.crew.map((m) => {
      const on = plan.crew.includes(m.id), away = !avail(b, m);
      return `<button class="cm" data-cm="${m.id}" aria-pressed="${on}" ${away ? 'disabled' : ''}><span class="mini-face">${A.portrait(m.look)}</span><span><b>${esc(m.name)}</b><small>${away ? 'Laying low' : `${m.role} · S${m.smarts} N${m.nerve} St${m.stealth} C${m.charm}`}</small></span></button>`;
    }).join('');
    $('hp-appr').innerHTML = Object.entries(G.APPROACH).map(([k, a]) => `<button data-appr="${k}" aria-pressed="${plan.approach === k}">${esc(a.name)}<small>${a.stats.join(' + ')}</small></button>`).join('');
    const crew = b.crew.filter((m) => plan.crew.includes(m.id));
    const o = G.heistOdds(h, crew, plan.approach, b.control[v.d].you), a = G.APPROACH[plan.approach];
    $('hp-odds').innerHTML = `<div class="kv"><span>Chance it works</span><b>${Math.round(o.win * 100)}%</b></div><div class="meter"><i style="width:${Math.round(o.win * 100)}%;background-position:${100 - Math.round(o.win * 100)}% 0"></i></div>`
      + `<div class="kv"><span>Crew score ${o.score} vs security ${h.diff}</span><span>Pays <b>${fmt(h.pay * a.pay)}</b> · Heat <b>+${Math.round(h.heat * a.heat)}</b></span></div>`;
    $('hp-go').disabled = !crew.length || b.ap < 2;
    $('hp-go').innerHTML = `${ic('van')} Run the job <small style="opacity:.75">(2 moves)</small>`;
  }
  async function runJob() {
    const b = B(), h = b.jobs.find((j) => j.id === plan.jid); if (!h) return;
    const crew = b.crew.filter((m) => plan.crew.includes(m.id) && avail(b, m)); if (!crew.length) return;
    if (!spendAP(2)) return;
    const v = G.venue(h.venue);
    const res = G.runHeist(S.seed, h.id + ':' + b.rolls++, h, crew, plan.approach, b.control[v.d].you);
    b.cash += res.pay; b.cred += res.cred; b.heat = Math.min(100, b.heat + res.heat);
    for (const m of crew) { m.xp += res.grade === 'blown' ? 2 : 6; if (m.xp >= m.lvl * 14 && m.id !== 'you') { m.xp = 0; m.lvl++; const st = G.STATS.filter((k) => m[k] < 10); if (st.length) m[st[G.hash(m.id + m.lvl) % st.length]]++; } }
    let bench = null;
    if (res.benched) { bench = b.crew.find((m) => m.id === res.benched); bench.away = b.night + 2; }
    if (res.grade !== 'blown') G.shift(b.control[v.d], 'you', res.grade === 'clean' ? 6 : 3);
    b.jobs = b.jobs.filter((j) => j.id !== h.id);
    b.history.push({ title: cap1(h.title), venue: h.venue, prize: h.prize, grade: res.grade, night: b.night, crew: crew.filter((m) => m.id !== 'you').slice(0, 3).map((m) => ({ name: m.name, look: m.look })) });
    save(); hide('ov-heist'); render();
    const grades = { clean: 'Clean job', messy: 'Messy, but paid', blown: 'Blown' };
    await playText({ kicker: v.name, title: cap1(h.title), beats: res.beats, out: { grade: res.grade, head: grades[res.grade],
      text: res.grade === 'blown' ? `The crew walks away empty-handed and the cops start asking questions. +${res.heat} heat.${bench ? ` ${bench.name === 'You' ? 'You lay' : bench.name + ' lays'} low for two nights.` : ''}`
        : `+${cc(res.pay)}, +${res.cred} street cred, +${res.heat} heat.` } });
  }
  function hire(rid) {
    const b = B(), r = b.recruits.find((x) => x.id === rid); if (!r) return;
    if (b.crew.length >= 6) return toast('crew', 'Your crew is full (6).', 'bad');
    if (b.cash < r.fee) return toast('cash', 'Not enough city cash for the signing fee.', 'bad');
    b.cash -= r.fee; b.recruits = b.recruits.filter((x) => x.id !== rid); b.crew.push({ ...r, away: 0 });
    save(); toast('crew', `${r.name} joins the crew`, 'good'); render();
  }
  function letGo(mid) {
    const b = B(); const m = b.crew.find((x) => x.id === mid); if (!m || m.id === 'you') return;
    confirmBox(`Let ${m.name} go?`, 'They part ways on good terms. You can always recruit someone new.', () => { b.crew = b.crew.filter((x) => x.id !== mid); save(); render(); });
  }
  function buyFront(fid) {
    const b = B(), f = G.FRONTS.find((x) => x.id === fid); if (!f) return;
    const lvl = b.fronts[fid] || 0; if (lvl >= 3) return;
    const cost = lvl ? G.frontUpgrade(f, lvl) : f.cost;
    if (b.cash < cost) return toast('cash', 'Not enough city cash yet.', 'bad');
    b.cash -= cost; b.fronts[fid] = lvl + 1;
    if (!lvl) G.shift(b.control[f.d], 'you', 5);
    save(); toast('store', lvl ? `${f.name} upgraded to level ${lvl + 1}` : `You now run ${f.name}`, 'good'); hide('ov-loc'); render();
  }
  function lawyer() {
    const b = B(); if (b.heat <= 0) return;
    if (b.cash < 800) return toast('cash', 'A good lawyer costs 800 city cash.', 'bad');
    b.cash -= 800; b.heat = Math.max(0, b.heat - 15); save(); toast('scale', 'Your lawyer smooths things over. -15 heat', 'good'); render();
  }
  function openTurf(did, chId) {
    const b = B(), row = b.control[did], dd = G.district(did);
    const ch = chId ? b.challenges.find((c) => c.id === chId) : null;
    const rvId = ch ? ch.rv : G.RIVALS.map((r) => r.id).sort((x, y) => row[y] - row[x])[0];
    const rv = G.rival(rvId), crew = b.crew.filter((m) => avail(b, m));
    hide('ov-loc');
    $('turf-card').innerHTML = `<p class="kicker">${ch ? 'Turf challenge' : 'Turf play'} · ${esc(dd.name)}</p><h2>${ch ? `${esc(rv.name)} want ${esc(dd.name)}` : `Push into ${esc(dd.name)}`}</h2>`
      + `<p class="cf-text">${ch ? `They are muscling in on your storefronts. Settle it with strategy.` : `Win over shopkeepers and routes from the strongest crew here.`} Rival: <b style="color:${rv.color}">${esc(rv.name)}</b>. ${esc(rv.hint)}</p>`
      + ctlBar(row) + `<div class="choices" style="margin-top:10px">` + Object.entries(G.TACTICS).map(([k, t]) => {
        const o = G.turfOdds(crew, k, rv.id, b.night);
        return `<button class="choice" data-tactic="${k}" data-d="${did}" data-rv="${rv.id}" data-ch="${ch ? ch.id : ''}">${ic(k === 'negotiate' ? 'handshake' : k === 'outsmart' ? 'brain' : 'shield')}<span>${esc(t.name)} <small style="color:var(--muted)">(${t.stat})</small></span><span class="tone">${Math.round(o.win * 100)}%</span></button>`;
      }).join('') + `</div>`
      + (ch ? `<button class="ghost-btn" data-cede="${ch.id}">Let them have it (-10 control)</button>` : `<p class="fine">Costs 1 move and 400 city cash.</p>`)
      + `<button class="ghost-btn" data-close="ov-turf">Not now</button>`;
    show('ov-turf');
  }
  async function turf(did, rvId, tactic, chId) {
    const b = B(), row = b.control[did];
    if (!chId) { if (b.cash < 400) return toast('cash', 'A turf play costs 400 city cash.', 'bad'); if (!spendAP(1)) return; b.cash -= 400; }
    const crew = b.crew.filter((m) => avail(b, m));
    const o = G.turfOdds(crew, tactic, rvId, b.night);
    const r = G.rng(S.seed, `turf:${b.night}:${did}:${b.rolls++}`);
    const win = r() < o.win, rv = G.rival(rvId), t = G.TACTICS[tactic];
    if (win) { G.shift(row, 'you', chId ? 12 : 15); b.cred += 5; } else { G.shift(row, rvId, chId ? 10 : 5); b.heat = Math.min(100, b.heat + 3); }
    if (chId) b.challenges = b.challenges.filter((c) => c.id !== chId);
    checkWin(b); save(); hide('ov-turf'); render();
    await playText({ kicker: G.district(did).name, title: `${t.name} vs ${rv.name}`, beats: [{ text: t.line, ok: true }, { text: win ? `${rv.name} blink first and pull back.` : `${rv.name} were a step ahead this time.`, ok: win }],
      out: { grade: win ? 'win' : 'lose', head: win ? 'Turf won' : 'Turf lost', text: win ? `Your hold on ${G.district(did).name} grows. +5 street cred.` : `${rv.name} gain ground in ${G.district(did).name}.` } });
  }
  function cede(chId) {
    const b = B(), ch = b.challenges.find((c) => c.id === chId); if (!ch) return;
    G.shift(b.control[ch.d], ch.rv, 10); b.challenges = b.challenges.filter((c) => c.id !== chId);
    save(); hide('ov-turf'); render();
  }
  const held = (b) => G.DISTRICTS.filter((d) => b.control[d.id].you >= 50).length;
  function checkWin(b) { if (!b.won && held(b) >= 4) { b.won = true; toast('crown', 'You own the night: 4 districts are yours!', 'good'); } }
  function endNightBoss(layLow) {
    const b = B(), r = G.rng(S.seed, 'night:' + b.night), lines = [];
    // fronts
    let income = 0, cover = 0;
    for (const f of G.FRONTS) {
      const lvl = b.fronts[f.id]; if (!lvl) continue;
      if ((b.shut[f.id] || 0) > b.night) { lines.push({ i: 'lock', t: `${f.name} stayed closed after the sweep.`, c: 'bad' }); continue; }
      income += G.frontIncome(f, lvl); cover += f.cover; G.shift(b.control[f.d], 'you', 3);
    }
    if (income) lines.push({ i: 'store', t: 'Front businesses', a: `+${fmt(income)}`, c: 'good' });
    const wages = b.crew.reduce((a, m) => a + (m.wage || 0), 0);
    b.cash += income - wages;
    if (wages) lines.push({ i: 'crew', t: 'Crew wages', a: `-${fmt(wages)}`, c: 'bad' });
    while (b.cash < 0 && b.crew.length > 1) { const m = b.crew.filter((x) => x.id !== 'you').sort((x, y) => y.wage - x.wage)[0]; b.crew = b.crew.filter((x) => x !== m); b.cash += m.wage; lines.push({ i: 'user', t: `${m.name} walked: you could not cover their wage.`, c: 'bad' }); }
    // unanswered challenges
    for (const ch of b.challenges) { G.shift(b.control[ch.d], ch.rv, 10); lines.push({ i: 'flame', t: `You ignored ${G.rival(ch.rv).name} in ${G.district(ch.d).name}. They took ground.`, c: 'bad' }); }
    b.challenges = [];
    // heat
    const h0 = b.heat; b.heat = Math.max(0, b.heat - 4 - cover - (layLow ? 20 : 0));
    lines.push({ i: 'flame', t: layLow ? 'You laid low all night' : 'Heat cools off', a: `${b.heat - h0}` });
    // police sweep
    const detRank = S.det ? G.rankOf(G.DET_RANKS, S.det.rep).i : 0;
    if (b.heat >= 55 && r() < (b.heat - 45) / 100 + detRank * 0.04) {
      const owned = G.FRONTS.filter((f) => b.fronts[f.id]);
      if (owned.length && r() < 0.5) { const f = r.pick(owned); b.shut[f.id] = b.night + 2; lines.push({ i: 'lock', t: `Police sweep: ${f.name} is closed for a night of inspections.`, c: 'bad' }); }
      else { const fine = Math.round(Math.max(0, b.cash) * 0.1); b.cash -= fine; lines.push({ i: 'scale', t: 'Police sweep: legal fees', a: `-${fmt(fine)}`, c: 'bad' }); }
      b.heat = Math.max(0, b.heat - 10);
    }
    if (detRank > 0) lines.push({ i: 'badge', t: `Word on the street: a ${G.rankOf(G.DET_RANKS, S.det.rep).name.toLowerCase()} is reopening old files.` });
    // rivals move
    for (const rv of G.RIVALS) {
      const did = r() < 0.45 ? rv.home : r.pick(G.DISTRICTS).id;
      const row = b.control[did], before = row.you;
      G.shift(row, rv.id, 6);
      if (row.you < before || (before >= 15 && r() < 0.5)) {
        if (!b.challenges.some((c) => c.d === did)) b.challenges.push({ id: `t${b.night}-${rv.id}`, d: did, rv: rv.id });
        lines.push({ i: 'flame', t: `${rv.name} are moving on ${G.district(did).name}. Respond in Turf.`, c: 'bad' });
      }
    }
    b.night++; b.ap = 4;
    refreshBossOffers(b);
    checkWin(b);
    if (b.won) lines.push({ i: 'crown', t: `You hold ${held(b)} districts. The night is yours.`, c: 'good' });
    lines.push({ i: 'van', t: 'Three new jobs on the board, fresh faces looking for work.' });
    save(); render(); report(`Night ${b.night - 1} is over`, lines, `Start night ${b.night}`);
  }

  // ---------- playback (fade to black) ----------
  let playDone = null, playSkip = false;
  async function playText({ kicker, title, beats, out }) {
    $('pl-kicker').textContent = kicker; $('pl-title').textContent = title;
    $('pl-beats').innerHTML = ''; $('pl-out').classList.add('hidden'); $('pl-ok').classList.add('hidden'); $('pl-skip').classList.remove('hidden');
    playSkip = false; show('ov-play');
    for (const b of beats) {
      if (!playSkip) await sleep(700);
      const li = document.createElement('li'); li.className = b.ok ? 'ok' : 'no'; li.innerHTML = `${ic(b.ok ? 'check' : 'x')}<span>${esc(b.text)}</span>`; $('pl-beats').appendChild(li);
    }
    if (!playSkip) await sleep(beats.length ? 900 : 500);
    const o = $('pl-out');
    o.innerHTML = `<div class="grade ${out.grade}">${esc(out.head)}</div>${out.stars != null ? `<div class="stars" aria-label="${out.stars} of 3 stars">${[1, 2, 3].map((i) => `<span class="${i <= out.stars ? '' : 'off'}">★</span>`).join('')}</div>` : ''}<p>${esc(out.text)}</p>`;
    o.classList.remove('hidden'); $('pl-ok').classList.remove('hidden'); $('pl-skip').classList.add('hidden'); $('pl-ok').focus({ preventScroll: true });
    return new Promise((res) => { playDone = res; });
  }

  // ---------- UI helpers ----------
  const OV = ['ov-start', 'ov-how', 'ov-loc', 'ov-scene', 'ov-talk', 'ov-board', 'ov-accuse', 'ov-heist', 'ov-play', 'ov-turf', 'ov-report', 'ov-menu', 'ov-confirm'];
  function show(id) { $(id).classList.remove('hidden'); }
  function hide(id) { $(id).classList.add('hidden'); if (id === 'ov-board') boardSel = null; }
  const topOverlay = () => OV.slice().reverse().find((id) => !$(id).classList.contains('hidden'));
  function toast(icon, text, kind) {
    if (['ov-talk', 'ov-scene', 'ov-board'].includes(topOverlay()) && kind === 'good') return; // those screens say it inline
    const t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.innerHTML = `${ic(icon)}<span>${esc(text)}</span>`;
    const box = $('toasts'); box.appendChild(t); while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, 2600);
  }
  let cfYes = null;
  function confirmBox(title, text, yes) { $('cf-title').textContent = title; $('cf-text').textContent = text; cfYes = yes; show('ov-confirm'); }
  function report(title, lines, btn) {
    $('rp-title').textContent = title; $('rp-ok').textContent = btn;
    $('rp-lines').innerHTML = lines.map((l) => `<li class="${l.c || ''}">${ic(l.i)}<span>${esc(l.t)}</span>${l.a ? `<span class="amt">${esc(l.a)}</span>` : ''}</li>`).join('');
    show('ov-report');
  }
  function ctlBar(row) {
    const seg = (k, col) => row[k] > 0 ? `<i style="width:${row[k]}%;background:${col}" title="${k}"></i>` : '';
    return `<div class="ctl">${seg('you', 'linear-gradient(90deg,#ffcf64,#ffb020)')}${G.RIVALS.map((r) => seg(r.id, r.color)).join('')}</div>`
      + `<div class="legend"><span style="--c:#ffcf64">You ${row.you}%</span>${G.RIVALS.map((r) => `<span style="--c:${r.color}">${esc(r.name)} ${row[r.id]}%</span>`).join('')}</div>`;
  }

  // ---------- render ----------
  const TABS = {
    det: [['cases', 'file', 'Cases'], ['people', 'user', 'Suspects'], ['kit', 'badge', 'Kit']],
    boss: [['jobs', 'van', 'Jobs'], ['crew', 'crew', 'Crew'], ['fronts', 'store', 'Fronts'], ['turf', 'map', 'Turf']],
  };
  function render() {
    if (!S || !S.side) return;
    const sd = S.side, det = sd === 'det';
    $('app').dataset.side = sd;
    // HUD
    $('hud-side-ico').innerHTML = ic(det ? 'hat' : 'crown');
    $('hud-side-name').textContent = det ? 'Detective' : 'Crime Boss';
    const rk = det ? G.rankOf(G.DET_RANKS, D().rep) : G.rankOf(G.BOSS_RANKS, B().cred);
    $('hud-rank').textContent = rk.name;
    $('hud-cash').textContent = fmt(det ? D().cash : B().cash);
    if (det) {
      $('hud-meter-lbl').textContent = 'Rep ' + D().rep; $('hud-meter').classList.remove('heat');
      $('hud-meter-fill').style.width = (rk.next ? ((D().rep - rk.at) / (rk.next - rk.at)) * 100 : 100) + '%';
      $('hud-night').textContent = 'Night ' + D().night; $('hud-left').textContent = D().hours + 'h left';
    } else {
      $('hud-meter-lbl').textContent = 'Heat ' + B().heat; $('hud-meter').classList.add('heat');
      $('hud-meter-fill').style.width = B().heat + '%';
      $('hud-night').textContent = 'Night ' + B().night; $('hud-left').textContent = B().ap + ' moves';
    }
    // tabs
    const tabs = TABS[sd];
    if (!tabs.some((t) => t[0] === tab)) tab = tabs[0][0];
    const badge = { people: det && D().active ? D().active.suspects.filter((s) => !(D().active.notes[s.id] || {}).met).length : 0, turf: !det ? B().challenges.length : 0, jobs: 0 };
    $('tabs').innerHTML = tabs.map(([k, i, n]) => `<button role="tab" data-tab="${k}" class="${k === tab ? 'on' : ''}" aria-selected="${k === tab}">${ic(i)}<span>${n}</span>${badge[k] ? `<i class="badge">${badge[k]}</i>` : ''}</button>`).join('');
    const st = $('panel').scrollTop;
    $('panel').innerHTML = det ? detPanel() : bossPanel();
    $('panel').scrollTop = st;
    $('btn-end').innerHTML = `${ic('moon')} End night`;
    $('foot-note').textContent = det ? (D().hours ? `${D().hours} hours of legwork left tonight.` : 'Out of time. End the night.') : (B().ap ? `${B().ap} moves left tonight.` : 'No moves left. End the night.');
    goal(); pins();
    if (map) map.setTints(det ? {} : Object.fromEntries(G.DISTRICTS.map((d) => { const c = G.controller(B().control[d.id]); return [d.id, c === 'you' ? '#ffcf64' : c ? G.rival(c).color : '#6a5a8a']; })));
  }
  function goal() {
    let t;
    if (side() === 'det') {
      const c = D().active;
      if (!c) t = 'Pick a lead in Cases and take the case';
      else if (!c.scene) t = `Search the crime scene at ${G.venue(c.venue).name}`;
      else if (c.suspects.some((s) => !(c.notes[s.id] || {}).met)) t = 'Interview every suspect';
      else if (c.suspects.some((s) => (c.notes[s.id] || {}).claim && !(c.notes[s.id] || {}).alibiChecked)) t = 'Check alibis: tap the blue pins';
      else if (c.suspects.some((s) => !(c.notes[s.id] || {}).claim || !(c.notes[s.id] || {}).motive)) t = 'Dig for motives and alibis';
      else t = 'Pin the evidence on the case board, then accuse';
    } else {
      const b = B();
      if (b.challenges.length) t = `${G.rival(b.challenges[0].rv).name} are contesting ${G.district(b.challenges[0].d).name}`;
      else if (!b.history.length) t = 'Plan your first job: tap a gold pin';
      else if (b.crew.length < 3) t = 'Recruit more crew in the Crew tab';
      else if (!Object.keys(b.fronts).length) t = 'Buy a front business to earn every night';
      else t = b.won ? `You own the night (${held(b)}/6 districts)` : `Hold 4 districts to own the night (${held(b)}/4)`;
    }
    $('goal').innerHTML = `${ic(side() === 'det' ? 'search' : 'crown')}<span>${esc(t)}</span>`;
  }
  function pins() {
    if (!map || !S || !S.side) return;
    const det = side() === 'det', out = [];
    const c = det ? D().active : null;
    for (const v of G.VENUES) {
      let k = 'dim', label = v.name, icon = 'pin';
      if (det && c) {
        if (c.venue === v.id) { k = 'scene'; label = 'Crime scene'; icon = 'search'; }
        else { const s = c.suspects.find((x) => x.alibi === v.id && (c.notes[x.id] || {}).claim); if (s) { const chk = c.notes[s.id].alibiChecked; k = chk ? 'done' : 'alibi'; label = (chk ? 'Checked: ' : 'Alibi: ') + s.name.split(' ')[0]; icon = chk ? 'check' : 'clock'; } }
      } else if (!det) {
        const j = B().jobs.find((x) => x.venue === v.id);
        if (j) { k = 'job'; label = 'Job: ' + fmt(j.pay); icon = 'van'; }
      }
      const p = map.toPx(v.x, v.y);
      out.push(`<button class="pin k-${k}${k === 'dim' ? ' dim' : ''}" data-venue="${v.id}" style="left:${p.x}px;top:${p.y}px" aria-label="${esc(v.name)}${k !== 'dim' ? ': ' + esc(label) : ''}"><span class="dot">${ic(icon)}</span><span class="tagl">${esc(label)}</span></button>`);
    }
    if (!det) for (const f of G.FRONTS) if (B().fronts[f.id]) { const d = G.district(f.d); const x = (d.poly[2][0] + d.poly[3][0]) / 2, y = d.poly[2][1] - 5; const p = map.toPx(x, y); out.push(`<button class="pin k-front" data-district="${d.id}" style="left:${p.x}px;top:${p.y}px" aria-label="${esc(f.name)}"><span class="dot">${ic('store')}</span><span class="tagl">${esc(f.name.split(' ')[0])} L${B().fronts[f.id]}</span></button>`); }
    $('pins').innerHTML = out.join('');
  }

  function detPanel() {
    const d = D();
    if (tab === 'cases') {
      let h = '';
      const c = d.active;
      if (c) {
        const met = c.suspects.filter((s) => (c.notes[s.id] || {}).met).length;
        const claims = c.suspects.filter((s) => (c.notes[s.id] || {}).claim), checked = claims.filter((s) => c.notes[s.id].alibiChecked).length;
        const cards = G.evidenceCards(c);
        h += `<div class="sec"><span>Open case</span><span>Night ${c.openedNight}</span></div><div class="card-i hl"><h3>${esc(c.title)}</h3><p>${esc(c.summary)} The victim: ${esc(c.victim.name)}, ${esc(c.victim.role)}.</p>`
          + (c.fromLedger ? `<div class="chips"><span class="chip gold">${ic('crown')} From the Ledger: a job from your boss side</span></div>` : '')
          + `<div class="prog"><div class="${c.scene ? 'done' : ''}">${ic(c.scene ? 'check' : 'search')}Crime scene searched</div><div class="${met === 4 ? 'done' : ''}">${ic(met === 4 ? 'check' : 'chat')}Suspects interviewed ${met}/4</div><div class="${claims.length && checked === claims.length ? 'done' : ''}">${ic('clock')}Alibis checked ${checked}/${claims.length}</div><div class="${cards.length ? 'done' : ''}">${ic('board')}Evidence found ${cards.length}</div></div>`
          + `<div class="btns"><button class="btn pri" data-act="scene">${ic('search')} ${c.scene ? 'Back to the scene' : 'Search the scene'} <span class="cost">1h</span></button><button class="btn" data-act="board">${ic('board')} Case board</button><button class="btn" data-act="accuse">${ic('scale')} Accuse</button></div>`
          + (c.accusations ? `<p class="meta">${c.accusations} wrong call${c.accusations > 1 ? 's' : ''} so far. Three and the case goes cold.</p>` : '') + `</div>`;
      }
      h += `<div class="sec"><span>Leads</span><span>${d.leads.length}</span></div>`;
      h += d.leads.map((l) => `<div class="card-i"><div class="row"><div class="grow"><h3>${esc(l.title)}</h3><div class="meta">${esc(G.venue(l.venue).name)} · ${esc(G.district(G.venue(l.venue).d).name)}</div></div><span class="chip gold">${ic('cash')} ${fmt(l.reward)}+</span></div><p>${esc(l.summary)}</p>`
        + (l.fromLedger ? `<div class="chips"><span class="chip pk">${ic('crown')} From the Ledger</span></div>` : '')
        + `<div class="btns"><button class="btn ${c ? '' : 'pri'}" data-take="${l.id}" ${c ? 'disabled' : ''}>${ic('file')} Take the case</button></div></div>`).join('');
      if (d.solved.length) h += `<div class="sec"><span>Closed files</span><span>${d.solved.filter((x) => !x.cold).length} solved</span></div>` + d.solved.slice(0, 6).map((x) => `<div class="card-i"><div class="row"><div class="grow"><h3>${esc(x.title)}</h3><div class="meta">${x.cold ? 'Went cold' : `Culprit: ${esc(x.culprit)}`} · night ${x.night}</div></div><span class="stars" style="font-size:15px">${[1, 2, 3].map((i) => `<span class="${i <= x.stars ? '' : 'off'}">★</span>`).join('')}</span></div></div>`).join('');
      return h;
    }
    if (tab === 'people') {
      const c = d.active;
      if (!c) return `<div class="empty">${ic('user')}Take a case to meet your suspects.</div>`;
      return `<div class="sec"><span>Suspects</span><span>${esc(c.title)}</span></div>` + c.suspects.map((s) => {
        const n = c.notes[s.id] || {}, out = c.wrong.includes(s.id), v = G.venue(s.alibi);
        const chips = [];
        if (n.met) chips.push(`<span class="chip cy">${ic('eye')} ${esc(G.trace(s.trace).obs)}</span>`);
        if (n.motive) chips.push(s.motive ? `<span class="chip pk">${ic('flame')} Motive</span>` : `<span class="chip ok">${ic('check')} No motive</span>`);
        if (n.claim) chips.push(n.alibiChecked ? (s.alibiBroken ? `<span class="chip bad">${ic('x')} Alibi broken</span>` : `<span class="chip ok">${ic('check')} Alibi holds</span>`) : `<span class="chip">${ic('clock')} Says: ${esc(v.name)}</span>`);
        if (out) chips.push(`<span class="chip">${ic('x')} Cleared</span>`);
        return `<div class="card-i"><div class="row"><span class="mini-face">${A.portrait(s.look)}</span><div class="grow"><h3>${esc(s.name)}</h3><div class="meta">${esc(cap1(s.job))}</div></div></div>`
          + (chips.length ? `<div class="chips">${chips.join('')}</div>` : '') + (n.motive ? `<p>${esc(s.name)} ${esc(s.motiveText)}.</p>` : '')
          + `<div class="btns"><button class="btn pri" data-talk="${s.id}" ${out ? 'disabled' : ''}>${ic('chat')} Interview <span class="cost">1h</span></button>`
          + (n.claim && !n.alibiChecked ? `<button class="btn" data-alibi="${s.id}">${ic('clock')} Check alibi <span class="cost">1h</span></button>` : '') + `</div></div>`;
      }).join('');
    }
    // kit
    const rk = G.rankOf(G.DET_RANKS, d.rep);
    return `<div class="card-i hl"><div class="row"><span class="loc-ico" style="--c:var(--cyan)">${ic('badge')}</span><div class="grow"><h3>${esc(rk.name)}</h3><div class="meta">${d.rep} reputation${rk.next ? ` · ${rk.next - d.rep} to the next rank` : ' · top rank'}</div></div></div>`
      + `<div class="stats" style="margin-top:10px"><div>Solved<b>${d.solved.filter((x) => !x.cold).length}</b></div><div>Perfect (3 stars)<b>${d.solved.filter((x) => x.stars === 3).length}</b></div></div></div>`
      + `<div class="sec"><span>Detective kit</span><span>${fmt(d.cash)} city cash</span></div>`
      + G.KIT.map((k) => `<div class="card-i"><div class="row"><div class="grow"><h3>${esc(k.name)}</h3><p>${esc(k.desc)}</p></div></div><div class="btns">${d.kit[k.id] ? `<span class="chip ok">${ic('check')} In your kit</span>` : `<button class="btn pri" data-kit="${k.id}" ${d.cash < k.cost ? 'disabled' : ''}>${ic('cash')} Buy <span class="cost">${fmt(k.cost)}</span></button>`}</div></div>`).join('');
  }
  function crewCard(m, b, extra) {
    const away = !avail(b, m);
    return `<div class="card-i"><div class="row"><span class="mini-face">${A.portrait(m.look)}</span><div class="grow"><h3>${esc(m.name)}</h3><div class="meta">${esc(m.role)}${m.lvl > 1 ? ` · level ${m.lvl}` : ''}${m.wage ? ` · wage ${fmt(m.wage)}/night` : ''}${away ? ' · laying low' : ''}</div></div></div>`
      + `<div class="statbars">${G.STATS.map((k) => `<div class="sb">${cap1(k)} ${m[k]}<i><b style="width:${m[k] * 10}%"></b></i></div>`).join('')}</div>${extra || ''}</div>`;
  }
  function bossPanel() {
    const b = B();
    if (tab === 'jobs') {
      const heatHint = b.heat >= 55 ? 'The cops are circling. Sweeps are likely.' : b.heat >= 30 ? 'Some attention from the precinct.' : 'Nobody is looking your way.';
      let h = `<div class="card-i${b.heat >= 55 ? ' hl' : ''}"><div class="row"><span class="loc-ico" style="--c:${b.heat >= 55 ? 'var(--bad)' : 'var(--gold)'}">${ic('flame')}</span><div class="grow"><h3>Heat ${b.heat}/100</h3><div class="meta">${heatHint}</div></div></div>`
        + `<div class="btns"><button class="btn" data-act="lawyer" ${b.heat <= 0 ? 'disabled' : ''}>${ic('scale')} Lawyer up <span class="cost">800</span></button><button class="btn" data-act="laylow">${ic('moon')} Lay low tonight</button></div></div>`;
      h += `<div class="sec"><span>Jobs tonight</span><span>2 moves each</span></div>`;
      h += b.jobs.length ? b.jobs.map((j) => { const v = G.venue(j.venue); return `<div class="card-i"><div class="row"><div class="grow"><h3>${esc(cap1(j.title))}</h3><div class="meta">${esc(G.district(v.d).name)} · security ${j.diff} · heat +${j.heat}</div></div><span class="chip gold">${ic('cash')} ${fmt(j.pay)}</span></div><div class="btns"><button class="btn pri" data-plan="${j.id}">${ic('van')} Plan the job</button></div></div>`; }).join('')
        : `<div class="empty">${ic('van')}No more jobs tonight. New ones show up after sunrise.</div>`;
      if (b.history.length) h += `<div class="sec"><span>The Ledger</span><span>${b.history.length} jobs</span></div>` + b.history.slice(-5).reverse().map((x) => `<div class="card-i"><div class="row"><div class="grow"><h3>${esc(x.title)}</h3><div class="meta">Night ${x.night}</div></div><span class="chip ${x.grade === 'clean' ? 'ok' : x.grade === 'messy' ? 'gold' : 'bad'}">${esc(x.grade)}</span></div></div>`).join('');
      return h;
    }
    if (tab === 'crew') {
      let h = `<div class="sec"><span>Your crew</span><span>${b.crew.length}/6</span></div>` + b.crew.map((m) => crewCard(m, b, m.id === 'you' ? '' : `<div class="btns"><button class="btn" data-letgo="${m.id}">Let go</button></div>`)).join('');
      h += `<div class="sec"><span>Looking for work</span><span>signing fee</span></div>` + (b.recruits.length ? b.recruits.map((r) => crewCard(r, b, `<div class="btns"><button class="btn pri" data-hire="${r.id}" ${b.cash < r.fee || b.crew.length >= 6 ? 'disabled' : ''}>${ic('plus')} Recruit <span class="cost">${fmt(r.fee)}</span></button></div>`)).join('') : `<div class="empty">${ic('crew')}Nobody new tonight.</div>`);
      return h;
    }
    if (tab === 'fronts') {
      return `<div class="sec"><span>Front businesses</span><span>earn every night</span></div>` + G.FRONTS.map((f) => {
        const lvl = b.fronts[f.id] || 0, shut = (b.shut[f.id] || 0) > b.night;
        const cost = lvl ? G.frontUpgrade(f, lvl) : f.cost;
        return `<div class="card-i${lvl ? ' hl' : ''}"><div class="row"><span class="loc-ico" style="--c:${G.district(f.d).tint}">${ic('store')}</span><div class="grow"><h3>${esc(f.name)}</h3><div class="meta">${esc(G.district(f.d).name)}${lvl ? ` · level ${lvl}` : ''}${shut ? ' · closed tonight' : ''}</div></div></div>`
          + `<div class="chips"><span class="chip gold">${ic('cash')} ${fmt(G.frontIncome(f, Math.max(1, lvl)))}/night</span><span class="chip cy">${ic('flame')} -${f.cover} heat/night</span><span class="chip">${ic('map')} +turf</span></div>`
          + `<div class="btns">${lvl >= 3 ? `<span class="chip ok">${ic('check')} Fully upgraded</span>` : `<button class="btn pri" data-front="${f.id}" ${b.cash < cost ? 'disabled' : ''}>${ic(lvl ? 'plus' : 'store')} ${lvl ? 'Upgrade' : 'Buy'} <span class="cost">${fmt(cost)}</span></button>`}</div></div>`;
      }).join('');
    }
    // turf
    let h = '';
    if (b.challenges.length) h += `<div class="sec"><span>Challenges</span><span>answer tonight</span></div>` + b.challenges.map((ch) => `<div class="card-i hl"><h3>${esc(G.rival(ch.rv).name)} → ${esc(G.district(ch.d).name)}</h3><p>${esc(G.rival(ch.rv).hint)}</p><div class="btns"><button class="btn pri" data-respond="${ch.id}" data-d="${ch.d}">${ic('shield')} Respond</button></div></div>`).join('');
    h += `<div class="sec"><span>The city</span><span>${held(b)}/4 held</span></div>`;
    h += G.DISTRICTS.map((d) => `<div class="card-i"><div class="row"><div class="grow"><h3 style="color:${d.tint}">${esc(d.name)}</h3><div class="meta">${esc(d.blurb)}</div></div>${b.control[d.id].you >= 50 ? `<span class="chip gold">${ic('crown')} Yours</span>` : ''}</div>${ctlBar(b.control[d.id])}<div class="btns"><button class="btn" data-turf="${d.id}" ${b.ap < 1 ? 'disabled' : ''}>${ic('map')} Turf play <span class="cost">1 move · 400</span></button></div></div>`).join('');
    return h;
  }

  function drawBoard() {
    const c = activeCase(); if (!c) return hide('ov-board');
    $('bd-title').textContent = c.title;
    const cards = G.evidenceCards(c);
    const count = (id) => Object.values(c.pins).filter((x) => x === id).length;
    $('bd-sus').innerHTML = c.suspects.map((s) => `<button class="sus${boardSel ? ' target' : ''}${c.wrong.includes(s.id) ? ' out' : ''}" data-bsus="${s.id}" aria-label="Pin to ${esc(s.name)}"><span class="mini-face">${A.portrait(s.look)}</span><b>${esc(s.name.split(' ')[0])}</b><small>${esc(s.job)}</small><span class="n">${count(s.id)} pinned</span></button>`).join('');
    $('bd-ev').innerHTML = cards.length ? cards.map((k, i) => { const to = c.pins[k.id] ? sus(c, c.pins[k.id]) : null; return `<button class="ev k-${k.kind}${boardSel === k.id ? ' sel' : ''}" data-ev="${k.id}" style="--r:${((i * 37) % 5) - 2}deg"><b>${esc(k.title)}</b><span>${esc(k.text)}</span>${to ? `<span class="to">${ic('link')} ${esc(to.name)}</span>` : ''}</button>`; }).join('')
      : `<div class="empty" style="grid-column:1/-1">${ic('search')}No evidence yet. Search the scene, find motives and break alibis.</div>`;
    const n = Math.max(0, ...c.suspects.map((s) => count(s.id)));
    $('bd-accuse').innerHTML = `${ic('scale')} Accuse a suspect`;
    $('bd-accuse').disabled = n < 2;
    $('bd-help').textContent = boardSel ? 'Now tap the suspect this points to (tap again to unpin).' : n < 2 ? 'Tap an evidence card, then tap the suspect it points to. Pin two or more on one suspect to accuse.' : 'Ready when you are. Strong cases have motive, opportunity and a physical trace.';
    requestAnimationFrame(drawStrings);
  }
  function drawStrings() {
    const c = activeCase(); const svg = $('strings'); if (!c || !svg) return;
    const box = $('board').getBoundingClientRect(); const cols = { motive: '#ff6fb5', opportunity: '#57d8ff', physical: '#ffcf64' };
    const cards = G.evidenceCards(c);
    svg.innerHTML = cards.filter((k) => c.pins[k.id]).map((k) => {
      const a = document.querySelector(`[data-ev="${k.id}"]`), b = document.querySelector(`[data-bsus="${c.pins[k.id]}"]`); if (!a || !b) return '';
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const x1 = ra.left + ra.width / 2 - box.left, y1 = ra.top - box.top + 1, x2 = rb.left + rb.width / 2 - box.left, y2 = rb.bottom - box.top - 4;
      return `<path d="M${x1} ${y1} Q${(x1 + x2) / 2} ${Math.max(y1, y2) + 24} ${x2} ${y2}" stroke="${cols[k.kind]}" stroke-width="2.4" fill="none" stroke-linecap="round" style="filter:drop-shadow(0 0 4px ${cols[k.kind]})" opacity=".9"/><circle cx="${x2}" cy="${y2}" r="4" fill="${cols[k.kind]}"/>`;
    }).join('');
  }

  // place + district cards
  function openVenue(vid) {
    const v = G.venue(vid), dd = G.district(v.d); locOpen = vid;
    let body = '';
    if (side() === 'det') {
      const c = D().active;
      if (c && c.venue === vid) body += `<div class="card-i hl"><h3>${esc(c.title)}</h3><p>${esc(c.summary)}</p><div class="btns"><button class="btn pri" data-act="scene">${ic('search')} Search the scene <span class="cost">1h</span></button></div></div>`;
      if (c) for (const s of c.suspects) { const n = c.notes[s.id] || {}; if (s.alibi === vid && n.claim) body += `<div class="card-i"><div class="row"><span class="mini-face">${A.portrait(s.look)}</span><div class="grow"><h3>${esc(s.name)}</h3><div class="meta">Claims to have been here around 11</div></div></div><div class="btns">${n.alibiChecked ? `<span class="chip ${s.alibiBroken ? 'bad' : 'ok'}">${s.alibiBroken ? 'Alibi broken' : 'Alibi holds'}</span>` : `<button class="btn pri" data-alibi="${s.id}">${ic('clock')} Ask ${esc(v.witness)} <span class="cost">1h</span></button>`}</div></div>`; }
      if (!body) body = `<p class="cf-text">${c ? 'Nothing here for your case tonight.' : 'Quiet tonight. Take a case and the city will start talking.'}</p>`;
    } else {
      const b = B(); const j = b.jobs.find((x) => x.venue === vid);
      if (j) body += `<div class="card-i hl"><h3>${esc(cap1(j.title))}</h3><div class="chips"><span class="chip gold">${ic('cash')} ${fmt(j.pay)}</span><span class="chip">Security ${j.diff}</span><span class="chip bad">${ic('flame')} +${j.heat}</span></div><div class="btns"><button class="btn pri" data-plan="${j.id}">${ic('van')} Plan the job</button></div></div>`;
      else body += `<p class="cf-text">No job lined up here tonight.</p>`;
      body += districtBoss(dd);
    }
    $('loc-card').innerHTML = `<div class="loc-top"><span class="loc-ico" style="--c:${dd.tint}">${ic('pin')}</span><div><p class="kicker" style="color:${dd.tint}">${esc(dd.name)}</p><h2 style="margin:0">${esc(v.name)}</h2></div></div>${body}<button class="ghost-btn" data-close="ov-loc">Close</button>`;
    show('ov-loc');
  }
  function districtBoss(dd) {
    const b = B(), f = G.FRONTS.find((x) => x.d === dd.id), lvl = b.fronts[f.id] || 0, cost = lvl ? G.frontUpgrade(f, lvl) : f.cost;
    return `<div class="card-i"><h3>Turf</h3>${ctlBar(b.control[dd.id])}<div class="btns"><button class="btn" data-turf="${dd.id}" ${b.ap < 1 ? 'disabled' : ''}>${ic('map')} Turf play <span class="cost">1 move · 400</span></button></div></div>`
      + `<div class="card-i"><h3>${esc(f.name)}</h3><div class="meta">Front business${lvl ? ` · level ${lvl}` : ''} · ${fmt(G.frontIncome(f, Math.max(1, lvl)))}/night</div><div class="btns">${lvl >= 3 ? `<span class="chip ok">Fully upgraded</span>` : `<button class="btn pri" data-front="${f.id}" ${b.cash < cost ? 'disabled' : ''}>${ic('store')} ${lvl ? 'Upgrade' : 'Buy'} <span class="cost">${fmt(cost)}</span></button>`}</div></div>`;
  }
  function openDistrict(did) {
    const dd = G.district(did);
    let body = `<p class="cf-text">${esc(dd.blurb)}</p>`;
    if (side() === 'boss') body += districtBoss(dd);
    body += `<div class="btns">${G.VENUES.filter((v) => v.d === did).map((v) => `<button class="btn" data-venue="${v.id}">${ic('pin')} ${esc(v.name)}</button>`).join('')}</div>`;
    $('loc-card').innerHTML = `<div class="loc-top"><span class="loc-ico" style="--c:${dd.tint}">${ic('map')}</span><div><p class="kicker" style="color:${dd.tint}">District</p><h2 style="margin:0">${esc(dd.name)}</h2></div></div>${body}<button class="ghost-btn" data-close="ov-loc">Close</button>`;
    map.sel = did; show('ov-loc');
  }

  // ---------- start / sides ----------
  function drawStart() {
    $('art-det').innerHTML = ic('hat'); $('art-boss').innerHTML = ic('crown');
    const d = S && S.det, b = S && S.boss;
    $('save-det').textContent = d ? `Night ${d.night} · ${G.rankOf(G.DET_RANKS, d.rep).name} · ${d.solved.filter((x) => !x.cold).length} solved` : 'New detective';
    $('save-boss').textContent = b ? `Night ${b.night} · ${G.rankOf(G.BOSS_RANKS, b.cred).name} · ${held(b)} districts` : 'New crime boss';
    $('how-list').innerHTML = `<h4>Detective</h4>
      <li><b>${ic('file')}</b><span>Take a lead. Every case is freshly made: four suspects, one culprit, hidden motives and alibis.</span></li>
      <li><b>${ic('search')}</b><span>Search the crime scene for a physical trace, then interview suspects and notice what they carry.</span></li>
      <li><b>${ic('chat')}</b><span>Pick your tone: some people open up to a gentle question, others only to a firm one. Three questions per visit.</span></li>
      <li><b>${ic('clock')}</b><span>Check alibis at the places on the map. Each visit takes an hour of your night.</span></li>
      <li><b>${ic('board')}</b><span>Pin evidence to suspects on the case board. Motive, opportunity and a trace each point to two people; only the culprit fits them all.</span></li>
      <h4>Crime Boss</h4>
      <li><b>${ic('crew')}</b><span>Recruit a crew with smarts, nerve, stealth and charm.</span></li>
      <li><b>${ic('van')}</b><span>Plan jobs: pick crew and a quiet, smooth or bold approach. Bolder pays more and brings more heat.</span></li>
      <li><b>${ic('store')}</b><span>Run front businesses for nightly income, less heat and a foothold in the district.</span></li>
      <li><b>${ic('map')}</b><span>Rival crews compete for turf. Outplay them with the right tactic. Hold 4 districts to own the night.</span></li>
      <li><b>${ic('link')}</b><span>Both sides share the city: your boss jobs come back as detective cases "From the Ledger".</span></li>`;
  }
  function pickSide(sd) {
    if (!S) S = { v: 1, seed: Q.get('seed') || String(Date.now() % 1e9), side: null, det: null, boss: null, how: false };
    S.side = sd;
    if (sd === 'det' && !S.det) { S.det = newDet(); fillLeads(); }
    if (sd === 'boss' && !S.boss) S.boss = newBoss();
    if (sd === 'det') fillLeads();
    tab = null; save(); hide('ov-start'); render();
    if (!S.how) { S.how = true; save(); show('ov-how'); }
  }

  // ---------- events ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, a'); if (!t) return;
    const ds = t.dataset;
    if (ds.close) return hide(ds.close);
    if (ds.side) return pickSide(ds.side);
    if (ds.tab) { tab = ds.tab; $('panel').scrollTop = 0; return render(); }
    if (ds.take) return takeCase(ds.take);
    if (ds.talk) { hide('ov-loc'); return openTalk(ds.talk); }
    if (ds.alibi) return checkAlibi(ds.alibi);
    if (ds.ask) return ask(ds.ask);
    if (ds.spot != null) return searchSpot(+ds.spot);
    if (ds.kit) return buyKit(ds.kit);
    if (ds.ev) { boardSel = boardSel === ds.ev ? null : ds.ev; return drawBoard(); }
    if (ds.bsus) { if (boardSel) pinCard(boardSel, ds.bsus); return; }
    if (ds.accuse) return accuse(ds.accuse);
    if (ds.venue) { hide('ov-loc'); return openVenue(ds.venue); }
    if (ds.district) return openDistrict(ds.district);
    if (ds.plan) return openPlanner(ds.plan);
    if (ds.cm) { const i = plan.crew.indexOf(ds.cm); if (i >= 0) plan.crew.splice(i, 1); else if (plan.crew.length < 3) plan.crew.push(ds.cm); else toast('crew', 'Three crew max on a job.', 'bad'); return drawPlanner(); }
    if (ds.appr) { plan.approach = ds.appr; return drawPlanner(); }
    if (ds.hire) return hire(ds.hire);
    if (ds.letgo) return letGo(ds.letgo);
    if (ds.front) return buyFront(ds.front);
    if (ds.turf) return openTurf(ds.turf);
    if (ds.respond) return openTurf(ds.d, ds.respond);
    if (ds.tactic) return turf(ds.d, ds.rv, ds.tactic, ds.ch || null);
    if (ds.cede) return cede(ds.cede);
    if (ds.act === 'scene') { hide('ov-loc'); return openScene(); }
    if (ds.act === 'board') { boardSel = null; drawBoard(); return show('ov-board'); }
    if (ds.act === 'accuse') return openAccuse();
    if (ds.act === 'lawyer') return lawyer();
    if (ds.act === 'laylow') return confirmBox('Lay low tonight?', 'Your crew stays home: the night ends now and heat drops an extra 20.', () => endNightBoss(true));
  });
  $('btn-end').addEventListener('click', () => {
    if (side() === 'det') { if (D().hours > 0) confirmBox('End the night?', `You still have ${D().hours} hours of legwork left.`, endNightDet); else endNightDet(); }
    else { if (B().ap > 0) confirmBox('End the night?', `You still have ${B().ap} moves left tonight.`, () => endNightBoss(false)); else endNightBoss(false); }
  });
  $('btn-home').innerHTML = ic('back'); $('btn-menu').innerHTML = ic('pause');
  $('sc-close').innerHTML = ic('x'); $('bd-close').innerHTML = ic('x'); $('hp-close').innerHTML = ic('x');
  $('sc-close').addEventListener('click', () => hide('ov-scene'));
  $('bd-close').addEventListener('click', () => hide('ov-board'));
  $('hp-close').addEventListener('click', () => hide('ov-heist'));
  $('bd-accuse').addEventListener('click', openAccuse);
  $('ac-cancel').addEventListener('click', () => hide('ov-accuse'));
  $('hp-go').addEventListener('click', runJob);
  $('pl-ok').addEventListener('click', () => { hide('ov-play'); const f = playDone; playDone = null; f && f(); render(); });
  $('pl-skip').addEventListener('click', () => { playSkip = true; });
  $('rp-ok').addEventListener('click', () => hide('ov-report'));
  $('how-ok').addEventListener('click', () => hide('ov-how'));
  $('btn-how').addEventListener('click', () => show('ov-how'));
  $('btn-menu').addEventListener('click', () => {
    const det = side() === 'det';
    $('mn-title').textContent = det ? 'Detective' : 'Crime Boss';
    $('mn-stats').innerHTML = det
      ? `<div>Rank<b>${G.rankOf(G.DET_RANKS, D().rep).name}</b></div><div>Night<b>${D().night}</b></div><div>Cases solved<b>${D().solved.filter((x) => !x.cold).length}</b></div><div>City cash<b>${fmt(D().cash)}</b></div>`
      : `<div>Rank<b>${G.rankOf(G.BOSS_RANKS, B().cred).name}</b></div><div>Night<b>${B().night}</b></div><div>Districts held<b>${held(B())}/6</b></div><div>City cash<b>${fmt(B().cash)}</b></div>`;
    show('ov-menu');
  });
  $('mn-resume').addEventListener('click', () => hide('ov-menu'));
  $('mn-how').addEventListener('click', () => { hide('ov-menu'); show('ov-how'); });
  const toStart = () => { hide('ov-menu'); drawStart(); show('ov-start'); };
  $('mn-switch').addEventListener('click', toStart);
  $('hud-side').addEventListener('click', toStart);
  $('mn-reset').addEventListener('click', () => { hide('ov-menu'); confirmBox('Start this side over?', 'This side\'s progress on this device will be wiped. The other side keeps its save.', () => { if (side() === 'det') { S.det = newDet(); fillLeads(); } else S.boss = newBoss(); save(); render(); }); });
  $('cf-yes').addEventListener('click', () => { hide('ov-confirm'); const f = cfYes; cfYes = null; f && f(); });
  $('cf-no').addEventListener('click', () => { hide('ov-confirm'); cfYes = null; });
  // close overlays by tapping the backdrop (not the start / playback screens)
  for (const id of ['ov-loc', 'ov-how', 'ov-menu', 'ov-turf', 'ov-accuse', 'ov-scene', 'ov-board', 'ov-heist']) $(id).addEventListener('click', (e) => { if (e.target.id === id) hide(id); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { const top = topOverlay(); if (top && !['ov-start', 'ov-play', 'ov-report'].includes(top)) hide(top); else if (top === 'ov-play' && !$('pl-ok').classList.contains('hidden')) $('pl-ok').click(); }
  });
  // map taps -> district (pins are buttons on top)
  function inPoly(pt, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c; } return c; }
  $('map').addEventListener('pointerup', (e) => {
    if (!S || !S.side || !map) return;
    const r = $('map').getBoundingClientRect(); const x = (e.clientX - r.left - map.ox) / map.s, y = (e.clientY - r.top - map.oy) / map.s;
    const d = G.DISTRICTS.find((dd) => inPoly([x, y], dd.poly)); if (d) openDistrict(d.id);
  });
  $('ov-loc').addEventListener('transitionend', () => {});
  new MutationObserver(() => { if ($('ov-loc').classList.contains('hidden') && map) map.sel = null; }).observe($('ov-loc'), { attributes: true, attributeFilter: ['class'] });
  let rz = 0;
  const onResize = () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (map) { map.resize(); pins(); } if (!$('ov-board').classList.contains('hidden')) drawStrings(); }); };
  window.addEventListener('resize', onResize);
  if (window.ResizeObserver) new ResizeObserver(onResize).observe($('map-wrap'));

  // ---------- boot ----------
  S = load();
  if (S && Q.get('seed') && S.seed !== Q.get('seed') && !S.det && !S.boss) S = null;
  map = new A.CityMap($('map'), G);
  drawStart();
  if (S && S.side) { render(); }
  show('ov-start');

  window.MidnightLedger = {
    state: () => JSON.parse(JSON.stringify(S)),
    G,
    reset: () => { localStorage.removeItem(KEY); S = null; },
  };
})();
