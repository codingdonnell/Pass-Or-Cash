// Pass or Cash tycoon kit: the shared engine behind Civic Hall (courthouse), Glossy Tips (nail salon) and Crown & Curl
// (beauty supply). One game = one config passed to TycoonKit.start(cfg). The kit builds the page (HUD, canvas floor, tab
// sheet, overlays) and runs the loop: customers arrive, wait (patience), get served at stations by you or your staff, pay,
// and leave a review; hire / train staff, buy upgrades, decor and expansions, unlock services, a day clock with an
// end-of-day report, goals, levels, capped "while you were away" earnings and a localStorage save.
// Pretend play money only: no real money, no tokens, no wagering, nothing to buy, no server calls.
// Test hooks: ?seed=N repeatable customers, ?speed=N faster clock, window[cfg.apiName].
(() => {
  'use strict';
  const qs = new URLSearchParams(location.search);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
  const I = (k, cls) => (window.TIcons ? TIcons.svg(k, cls) : '');
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const starStr = (n) => '★'.repeat(clamp(Math.round(n), 0, 5)) + '☆'.repeat(5 - clamp(Math.round(n), 0, 5));
  const FIRST = ['Ava', 'Maya', 'Leo', 'Nia', 'Omar', 'Zoe', 'Kai', 'Ivy', 'Luis', 'Tess', 'Jade', 'Ben', 'Aria', 'Dev', 'Rosa', 'Theo', 'Mia', 'Eli', 'Kira', 'Noah', 'Lena', 'Sam', 'Ruby', 'Jon', 'Amir', 'Cleo', 'Drew', 'Fay', 'Gus', 'Hana', 'Iris', 'Jules', 'Kofi', 'Lola', 'Milo', 'Nora', 'Otis', 'Pia', 'Quinn', 'Remy', 'Sade', 'Tariq', 'Uma', 'Vera', 'Wes', 'Yara', 'Zed', 'Bea', 'Cruz', 'Dara'];
  const LAST = 'ABCDEFGHJKLMNPRSTVWY'.split('');
  const SKIN = [['#ffe1c8', '#e0a880'], ['#f1c6a0', '#c98e62'], ['#d9a077', '#a86a42'], ['#b57a52', '#7e4c2c'], ['#8d5a3a', '#5a3420'], ['#6a4030', '#3e2216']];
  const HAIR = ['#2a1a14', '#4a2a1a', '#7a4a2a', '#c98a4a', '#e8c070', '#1a1020', '#b04a8a', '#5a8ad8', '#e05a7a', '#8a6ae0', '#f2f2f2'];
  const SHIRT = [['#ff9bd0', '#d9408f'], ['#a8f0ff', '#2fa8d8'], ['#fff1a8', '#e0a030'], ['#d9c8ff', '#7c5ce0'], ['#b8ffe0', '#2fbf86'], ['#ffc2a8', '#e0603a'], ['#c8d4ff', '#5a6ae0'], ['#ffffff', '#b8b0d8']];

  const Kit = {};
  Kit.start = function (cfg) {
    const SPEED = clamp(Number(qs.get('speed')) || 1, 0.25, 80);
    let seed = Number(qs.get('seed')) || ((Date.now() ^ (Math.random() * 1e9)) >>> 0);
    const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const wpick = (arr, wf) => { const ws = arr.map(wf); const tot = ws.reduce((a, b) => a + b, 0); if (tot <= 0) return arr[0]; let x = rnd() * tot; for (let i = 0; i < arr.length; i++) { x -= ws[i]; if (x <= 0) return arr[i]; } return arr[arr.length - 1]; };
    const KEY = cfg.saveKey;
    const DAY0 = cfg.dayStart || 540, DAY1 = cfg.dayEnd || 1080;
    const MS_PER_MIN = cfg.msPerMin || 240;
    const SVC = Object.fromEntries(cfg.services.map((s) => [s.id, s]));
    const ST = Object.fromEntries(cfg.stations.map((s) => [s.id, s]));
    const ROLE = Object.fromEntries(cfg.roles.map((r) => [r.id, r]));
    const UPG = Object.fromEntries(cfg.upgrades.map((u) => [u.id, u]));
    const L = Object.assign({ customer: 'customer', customers: 'customers', services: 'Services', serve: 'Serve', staff: 'Team', shop: 'Upgrades', floor: 'Floor', you: 'You', cash: 'cash', goals: 'Goals', open: 'Open the doors', closed: 'Closed' }, cfg.labels || {});
    document.body.style.setProperty('--accent', cfg.accent || '#ff6fb5');
    document.body.style.setProperty('--accent2', cfg.accent2 || '#57d8ff');

    // ---------- DOM ----------
    const app = document.getElementById('app');
    const TABS = [{ id: 'floor', label: L.floor, icon: 'queue', badge: true }, ...(cfg.tabs || []), { id: 'staff', label: L.staff, icon: 'staff' }, { id: 'shop', label: L.shop, icon: 'up' }, { id: 'services', label: L.services, icon: cfg.servicesIcon || 'review' }, { id: 'goals', label: L.goals, icon: 'goal' }];
    app.innerHTML = `
    <header class="hud glass" id="hud">
      <a href="/" class="icon-btn" id="btn-home" aria-label="Back to Pass or Cash">‹</a>
      <div class="h-cash"><span class="lbl">${esc(cfg.cashLabel || 'Cash')}</span><b id="hud-cash">$0</b><i id="hud-delta" class="delta" aria-hidden="true"></i></div>
      <div class="h-clock"><span class="lbl" id="hud-day">Day 1</span><b id="hud-time">9:00 AM</b><span class="bar"><i id="hud-bar"></i></span></div>
      <button class="h-rep" id="hud-rep" aria-label="Rating and level">${I('star')}<span id="hud-stars">4.0</span><span class="h-lvl" id="hud-lvl">Lv1</span></button>
      <button class="icon-btn" id="btn-speed" data-speed="1" aria-label="Game speed">1×</button>
      <button class="icon-btn" id="btn-pause" aria-label="Pause and menu">❚❚</button>
    </header>
    <div class="subbar"><button class="goal glass" id="goal" aria-live="polite">${I('goal')}<span id="goal-text">Goal</span><span class="g-prog" id="goal-prog"></span></button>
    <div class="chip-row" id="chips"></div></div>
    <div class="stage" id="stage"><canvas id="floor" class="floor" aria-label="${esc(cfg.floorLabel || 'Your floor. Tap a waiting customer to serve them yourself.')}"></canvas></div>
    <div class="toasts" id="toasts" aria-live="polite"></div>
    <nav class="sheet glass" id="sheet">
      <div class="tabs" role="tablist">${TABS.map((t, i) => `<button role="tab" data-tab="${t.id}" class="${i ? '' : 'on'}" aria-selected="${i ? 'false' : 'true'}">${I(t.icon)}<span>${esc(t.label)}</span>${t.badge ? '<i class="badge" id="badge-q" data-n="0"></i>' : ''}</button>`).join('')}</div>
      <div class="panel" id="panel" role="tabpanel"></div>
    </nav>
    <canvas id="fx" class="fx" aria-hidden="true"></canvas>
    <div class="sr" id="sr" aria-live="polite"></div>
    <section class="overlay" id="ov-start" aria-label="${esc(cfg.name)}">
      <div class="start">
        <div class="hero" aria-hidden="true"><canvas id="hero"></canvas></div>
        <p class="kicker">Pass or Cash Arcade</p>
        <h1 class="logo">${cfg.logo || esc(cfg.name)}</h1>
        <p class="tag">${esc(cfg.tagline)}</p>
        <div class="start-save hidden" id="start-save"></div>
        <div class="start-btns">
          <button class="big-btn" id="btn-continue" hidden>Continue</button>
          <button class="big-btn" id="btn-new">${esc(cfg.newLabel || 'Start a new game')}</button>
          <button class="ghost-btn" id="btn-how">How to play</button>
        </div>
        <p class="fine">Just for fun: all money in ${esc(cfg.name)} is pretend ${esc(L.cash)}. No real money, no tokens, nothing to buy or bet. Your game saves on this device.</p>
        <a class="credits-link" href="${esc(cfg.creditsUrl)}">Credits</a>
      </div>
    </section>
    <section class="overlay hidden" id="ov-how" aria-label="How to play"><div class="card"><p class="kicker">How to play</p><h2>${esc(cfg.howTitle || 'Run the place')}</h2>
      <ul class="how">${(cfg.how || []).map(([ic, t]) => `<li>${I(ic)}<span>${t}</span></li>`).join('')}</ul>
      <p class="fine">Keys: <b>Space</b> serve next · <b>1–${TABS.length}</b> tabs · <b>F</b> speed · <b>P</b> pause</p>
      <button class="big-btn" id="how-ok">Got it</button></div></section>
    <section class="overlay hidden" id="ov-day" aria-label="Day report"><div class="card"><p class="kicker" id="dy-kicker">End of day</p><h2 id="dy-title">Day 1 report</h2>
      <ul class="lines" id="dy-lines"></ul><div class="total"><span>Net</span><b id="dy-net">$0</b></div><div class="quotes" id="dy-quotes"></div>
      <button class="big-btn" id="dy-ok">Open day 2</button></div></section>
    <section class="overlay hidden" id="ov-level" aria-label="Level up"><div class="card"><p class="kicker">Level up</p><h2 id="lv-title">Level 2</h2><ul class="lines" id="lv-list"></ul><button class="big-btn" id="lv-ok">Nice!</button></div></section>
    <section class="overlay hidden" id="ov-away" aria-label="While you were away"><div class="card"><p class="kicker">Welcome back</p><h2>While you were away</h2><p class="note" id="aw-text"></p><div class="total"><span>Earned</span><b id="aw-cash">$0</b></div><button class="big-btn" id="aw-ok">Collect</button></div></section>
    <section class="overlay hidden" id="ov-menu" aria-label="Paused"><div class="card"><p class="kicker">Paused</p><h2 id="mn-title">${esc(cfg.name)}</h2><div class="kv" id="mn-stats"></div>
      <button class="big-btn" id="mn-resume">Resume</button><button class="ghost-btn" id="mn-how">How to play</button><button class="ghost-btn danger" id="mn-new">Start over</button>
      <a class="ghost-btn" href="${esc(cfg.creditsUrl)}">Credits</a><a class="ghost-btn" href="/">Back to Pass or Cash</a>
      <p class="fine">Pretend ${esc(L.cash)} only. No real money, no tokens, nothing to buy.</p></div></section>
    <section class="overlay hidden" id="ov-confirm" aria-label="Confirm"><div class="card"><h2 id="cf-title">Sure?</h2><p class="note" id="cf-text"></p><button class="big-btn danger" id="cf-yes">Yes</button><button class="ghost-btn" id="cf-no">Cancel</button></div></section>
    ${cfg.extraHTML || ''}`;
    const $ = (id) => document.getElementById(id);
    const show = (id) => $(id).classList.remove('hidden');
    const hide = (id) => $(id).classList.add('hidden');
    const anyOverlay = () => !!document.querySelector('.overlay:not(.hidden)');

    // ---------- sound ----------
    let AC = null, muted = localStorage.getItem(KEY + '_mute') === '1';
    function play(kind) {
      if (muted) return;
      try {
        AC = AC || new (window.AudioContext || window.webkitAudioContext)();
        const tones = { cash: [[660, 0, 0.08], [990, 0.07, 0.12]], click: [[520, 0, 0.05]], bad: [[220, 0, 0.18]], level: [[523, 0, 0.1], [659, 0.1, 0.1], [784, 0.2, 0.18]], bell: [[880, 0, 0.12]] }[kind] || [];
        const t0 = AC.currentTime;
        tones.forEach(([f, d, len]) => { const o = AC.createOscillator(), g = AC.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.08, t0 + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + len); o.connect(g).connect(AC.destination); o.start(t0 + d); o.stop(t0 + d + len + 0.02); });
      } catch {}
    }

    // ---------- state ----------
    let S = null;
    const RT = { cust: [], busy: {}, working: {}, you: null, nextId: 1, spawnAcc: 0, tab: 'floor', dirty: true, floats: [], paused: true, speed: 1, pdown: false, layout: null, hover: null, goalsDone: 0, lastSave: 0 };
    function newState() {
      const s = { v: 1, cash: cfg.startCash || 500, day: 1, t: DAY0, open: false, level: 1, xp: 0, reviews: [4, 4, 5, 4], revText: [], stations: {}, staff: [], up: {}, svcOwned: {}, goals: [], cands: [], uid: 1,
        today: null, life: { served: 0, lost: 0, revenue: 0, tips: 0, days: 0, idle: 0, best: 0, svc: {} }, lastSeen: Date.now(), x: {} };
      cfg.stations.forEach((st) => { s.stations[st.id] = st.start || 0; });
      cfg.services.forEach((sv) => { if (!sv.buy) s.svcOwned[sv.id] = true; });
      s.today = blankDay();
      (cfg.startStaff || []).forEach((st) => s.staff.push(makeStaff(st.role, st.skill, s)));
      if (cfg.init) cfg.init(s, api);
      return s;
    }
    function blankDay() { return { served: 0, lost: 0, revenue: 0, tips: 0, supplies: 0, waits: [], stars: [], quotes: [], goals: [], extra: {} }; }
    function makeStaff(role, skill, s = S) {
      const R = ROLE[role];
      const st = { uid: s.uid++, role, name: pick(FIRST) + ' ' + pick(LAST) + '.', skill: skill || rint(1, 3), look: makeLook(true) };
      if (R.skills) st.sk = Object.fromEntries(R.skills.map((k) => [k, clamp(st.skill + rint(-1, 1), 1, 5)]));
      return st;
    }
    const wageOf = (st) => Math.round(ROLE[st.role].wage * (0.7 + 0.15 * st.skill));
    function makeLook(staff) { return { skin: pick(SKIN), hair: pick(HAIR), hs: rint(0, 5), shirt: staff ? null : pick(SHIRT), acc: rnd() < 0.2 ? rint(1, 2) : 0 }; }
    function save() { if (!S) return; S.lastSeen = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} RT.lastSave = performance.now(); }
    function loadSave() { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && v.v === 1 && v.stations && Array.isArray(v.staff) ? v : null; } catch { return null; } }
    const rep = () => { const r = S.reviews.slice(-40); return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 4; };
    const up = (id) => (S.up[id] || 0);
    const count = (role) => S.staff.filter((x) => x.role === role).length;
    const xpNeed = (l) => Math.round(90 * Math.pow(l, 1.45));
    const svcOpen = (sv) => S.level >= (sv.lvl || 1) && S.svcOwned[sv.id] && (S.stations[sv.station] || 0) > 0 && (!sv.needs || sv.needs(S));
    const openServices = () => cfg.services.filter(svcOpen);
    const clock = (m) => { m = Math.floor(m); const h = Math.floor(m / 60) % 24, mm = m % 60; return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
    const dayEnd = () => DAY1 + (cfg.extraHours ? cfg.extraHours(S) * 60 : 0);

    // ---------- customers ----------
    function spawn(svcId, extra) {
      const opts = openServices(); if (!opts.length) return null;
      const sv = svcId ? SVC[svcId] : wpick(opts, (x) => (x.w || 1) * (cfg.demand ? cfg.demand(S, x) : 1));
      if (!sv) return null;
      const basePat = (cfg.patience ? cfg.patience(S, sv) : 60) * (0.8 + rnd() * 0.5);
      const c = { id: RT.nextId++, name: pick(FIRST) + ' ' + pick(LAST) + '.', look: makeLook(false), svc: sv.id, phase: 'enter', pt: 0, pat: basePat, waited: 0, prog: 0, dur: 0, q: null, x: null, y: null, a: 0, x2: {} };
      if (extra) Object.assign(c.x2, extra);
      if (cfg.spawn) cfg.spawn(S, c, api);
      RT.cust.push(c); RT.dirty = true;
      return c;
    }
    function arrive(c) {
      const r = cfg.arrive ? cfg.arrive(S, c, api) : null;
      if (r && r.leave) { leave(c, r.stars, r.text, !r.noLost); return; }
      c.phase = 'wait'; c.waited = 0; RT.dirty = true;
      play('bell');
    }
    function leave(c, stars, text, lost) {
      c.phase = 'leave'; c.pt = 0; RT.dirty = true;
      if (lost) { S.today.lost++; S.life.lost++; if (cfg.onLost) cfg.onLost(S, c, api); }
      if (stars) review(c, stars, text);
    }
    function review(c, stars, text) {
      S.reviews.push(stars); if (S.reviews.length > 60) S.reviews.splice(0, S.reviews.length - 60);
      S.today.stars.push(stars);
      const t = text || (cfg.reviewText ? cfg.reviewText(stars, SVC[c.svc], c, api) : '');
      const q = { name: c.name, stars, text: t, day: S.day };
      S.revText.unshift(q); S.revText.length = Math.min(S.revText.length, 14);
      S.today.quotes.unshift(q); S.today.quotes.length = Math.min(S.today.quotes.length, 6);
    }
    function stationKeys(type) { const n = S.stations[type] || 0; return Array.from({ length: n }, (_, i) => type + ':' + i); }
    const freeStation = (type) => stationKeys(type).find((k) => !RT.busy[k]);
    function workerOk(st, sv) { const R = ROLE[st.role]; return R.works && R.works.includes(sv.station); }
    function speedOf(sv, st) {
      let m = 1;
      if (st === 'you') m = cfg.youSpeed || 0.9;
      else { const sk = cfg.skillFor ? cfg.skillFor(st, sv) : st.skill; m = 1.3 - 0.1 * sk; }
      if (cfg.speed) m *= cfg.speed(S, sv, st, api);
      return Math.max(0.2, m);
    }
    function qualityOf(sv, st, c) {
      let q = st === 'you' ? (cfg.youQuality || 0.78) : 0.42 + 0.1 * (cfg.skillFor ? cfg.skillFor(st, sv) : st.skill);
      if (cfg.quality) q += cfg.quality(S, sv, st, c, api);
      return clamp(q, 0, 1);
    }
    function startJob(c, worker, key, q) {
      const sv = SVC[c.svc];
      c.phase = 'serve'; c.prog = 0; c.st = key; c.worker = worker === 'you' ? 'you' : worker.uid;
      c.dur = sv.mins * speedOf(sv, worker) * (c.x2.durMult || 1);
      if (q != null) c.q = q;
      RT.busy[key] = c.id;
      if (worker === 'you') RT.you = c.id; else RT.working[worker.uid] = c.id;
      S.today.waits.push(c.waited);
      RT.dirty = true;
    }
    function finish(c) {
      const sv = SVC[c.svc];
      const worker = c.worker === 'you' ? 'you' : S.staff.find((x) => x.uid === c.worker);
      delete RT.busy[c.st]; if (c.worker === 'you') RT.you = null; else delete RT.working[c.worker];
      const q = c.q != null ? c.q : qualityOf(sv, worker || { skill: 2, role: cfg.roles[0].id }, c);
      const waitScore = 1 - clamp(c.waited / c.pat, 0, 1);
      const amb = cfg.ambience ? cfg.ambience(S) : 0;
      const score = clamp(q * 0.68 + waitScore * 0.32 + amb + (rnd() - 0.5) * 0.12, 0, 1);
      const stars = clamp(Math.round(1 + score * 4.1), 1, 5);
      const pay = Math.round(cfg.price ? cfg.price(S, sv, c, api) : sv.price);
      const tip = stars >= 4 ? Math.round(pay * (stars - 3) * 0.08 * (cfg.tipMult ? cfg.tipMult(S) : 1)) : 0;
      const supply = Math.round(sv.supply ? sv.supply * (cfg.supplyMult ? cfg.supplyMult(S) : 1) : 0);
      addCash(pay + tip - supply);
      S.today.served++; S.today.revenue += pay; S.today.tips += tip; S.today.supplies += supply;
      S.life.served++; S.life.revenue += pay + tip; S.life.tips += tip; S.life.svc[sv.id] = (S.life.svc[sv.id] || 0) + 1;
      addXP(Math.round((sv.xp || 10) * (stars >= 4 ? 1.2 : 1)));
      const outcome = cfg.outcome ? cfg.outcome(sv, c, stars, api) : '';
      review(c, stars, null);
      if (cfg.onServed) cfg.onServed(S, c, stars, api);
      toast(sv.icon, `<b>${esc(c.name)}</b> · ${esc(outcome || sv.name)}`, '+' + money(pay + tip), 'good');
      floatText(c, '+' + money(pay + tip), '#5cf2b0'); if (tip) floatText(c, starStr(stars), '#ffcf64', 0.6);
      play('cash');
      leave(c, 0, null, false);
    }
    function addCash(n) {
      S.cash += n;
      const d = $('hud-delta'); d.textContent = (n >= 0 ? '+' : '') + money(n); d.className = 'delta show ' + (n >= 0 ? 'up' : 'down'); void d.offsetWidth; d.classList.add('show');
      RT.dirty = true;
    }
    function addXP(n) {
      S.xp += n;
      while (S.xp >= xpNeed(S.level)) { S.xp -= xpNeed(S.level); S.level++; levelUp(); }
    }
    function levelUp() {
      const L2 = S.level;
      const items = [
        ...cfg.services.filter((x) => x.lvl === L2).map((x) => [x.icon, `${esc(x.name)}${x.buy ? ' (unlock in ' + esc(L.services) + ')' : ''}`]),
        ...cfg.stations.filter((x) => x.lvl === L2).map((x) => [x.icon, `${esc(x.name)} (buy in ${esc(L.shop)})`]),
        ...cfg.roles.filter((x) => x.lvl === L2).map((x) => [x.icon, `Hire ${esc(x.plural || x.name + 's')}`]),
        ...cfg.upgrades.filter((x) => x.lvl === L2).map((x) => [x.icon, esc(x.name)]),
      ];
      RT.layout = null;
      RT.pendingLevel = { level: L2, items: items.length ? items : [['star', 'More ' + esc(L.customers) + ' find you']] };
      play('level'); confetti();
    }
    const showLevel = () => {
      const pl = RT.pendingLevel; if (!pl) return false; RT.pendingLevel = null;
      $('lv-title').textContent = `Level ${pl.level}`;
      $('lv-list').innerHTML = pl.items.map(([ic, t]) => `<li>${I(ic)}<span>${t}</span></li>`).join('');
      show('ov-level'); return true;
    };

    function youServe(cid) {
      const c = RT.cust.find((x) => x.id === cid);
      if (!c || c.phase !== 'wait') return false;
      const sv = SVC[c.svc];
      if (RT.you) { toast('clock', `You're busy with another ${esc(L.customer)}. Hire help in ${esc(L.staff)}!`, '', 'bad'); play('bad'); return false; }
      if (cfg.playerStations && !cfg.playerStations.includes(sv.station)) { toast('lock', esc(cfg.playerNo ? cfg.playerNo(sv) : `Staff only: ${sv.name}`), '', 'bad'); play('bad'); return false; }
      const key = freeStation(sv.station);
      if (!key) { toast('clock', `Every ${esc(ST[sv.station].name.toLowerCase())} is in use`, '', 'bad'); play('bad'); return false; }
      play('click');
      if (cfg.minigame && (!cfg.manual || cfg.manual(sv, c))) {
        RT.mg = true; c.hold = true;
        cfg.minigame(c, sv, api, (q) => { RT.mg = false; c.hold = false; if (c.phase !== 'wait' || RT.busy[key]) { const k2 = freeStation(sv.station); if (c.phase !== 'wait' || !k2) return; startJob(c, 'you', k2, q); } else startJob(c, 'you', key, q); c.dur *= 0.55; });
        return true;
      }
      startJob(c, 'you', key, qualityOf(sv, 'you', c));
      return true;
    }
    function autoAssign() {
      const waiting = RT.cust.filter((c) => c.phase === 'wait' && !c.hold);
      if (cfg.order) waiting.sort((a, b) => cfg.order(S, a, b, api));
      for (const c of waiting) {
        const sv = SVC[c.svc];
        const key = freeStation(sv.station); if (!key) continue;
        const idle = S.staff.filter((st) => !RT.working[st.uid] && workerOk(st, sv) && (!cfg.canWork || cfg.canWork(S, st, sv, c, api)));
        if (!idle.length) continue;
        idle.sort((a, b) => (cfg.skillFor ? cfg.skillFor(b, sv) - cfg.skillFor(a, sv) : b.skill - a.skill));
        startJob(c, idle[0], key, null);
      }
    }
    function spawnRate() {
      const h = S.t / 60;
      const curve = h < (DAY0 / 60) + 1 ? 0.7 : (h >= 11.5 && h < 14) ? 1.35 : (h >= 16.5 && h < 18) ? 1.2 : h > dayEnd() / 60 - 1 ? 0.65 : 1;
      const r = rep();
      return (cfg.baseRate || 0.06) * (0.45 + r / 5 * 0.75) * (1 + 0.07 * (S.level - 1)) * curve * (cfg.rate ? cfg.rate(S, api) : 1);
    }
    const queueCap = () => (cfg.queueCap ? cfg.queueCap(S) : 8);

    function tick(dm) {
      if (!S || !S.open) return;
      S.t += dm;
      // arrivals
      if (S.t < dayEnd() - 10) {
        RT.spawnAcc += spawnRate() * dm;
        while (RT.spawnAcc >= 1) { RT.spawnAcc -= 1; if (RT.cust.filter((c) => c.phase === 'wait' || c.phase === 'enter' || c.phase === 'browse').length < queueCap()) spawn(); }
      }
      for (const c of RT.cust) {
        if (c.phase === 'enter') { c.pt += dm; if (c.pt >= 2.5) { if (cfg.browse && cfg.browse(S, c, api)) { c.phase = 'browse'; c.pt = 0; c.bdur = c.bdur || 6; RT.dirty = true; } else arrive(c); } }
        else if (c.phase === 'browse') { c.pt += dm; if (c.pt >= c.bdur) arrive(c); }
        else if (c.phase === 'wait') { if (!c.hold) c.waited += dm; if (c.waited > c.pat) { leave(c, c.x2.noReview ? 0 : rint(1, 2), cfg.walkoutText ? cfg.walkoutText(SVC[c.svc], c, api) : 'Waited forever and left.', true); toast('clock', `<b>${esc(c.name)}</b> got tired of waiting and left`, '', 'bad'); play('bad'); } }
        else if (c.phase === 'serve') { c.prog += dm / c.dur; if (c.prog >= 1) finish(c); }
        else if (c.phase === 'leave') c.pt += dm;
      }
      RT.cust = RT.cust.filter((c) => !(c.phase === 'leave' && c.pt > 3));
      autoAssign();
      if (cfg.onTick) cfg.onTick(S, dm, api);
      if (S.t >= dayEnd()) closeDay();
    }

    // ---------- day cycle ----------
    function openDay() {
      S.open = true; S.t = DAY0; RT.spawnAcc = 0.6;
      if (cfg.onDayStart) cfg.onDayStart(S, api);
      RT.dirty = true; save();
      toast('sun', `Day ${S.day}: doors open!`, '', 'info');
    }
    function closeDay() {
      if (!S.open) return;
      S.open = false; S.t = dayEnd();
      // finish work in progress, send the queue home
      for (const c of RT.cust) if (c.phase === 'serve') finish(c);
      const waiting = RT.cust.filter((c) => c.phase === 'wait' || c.phase === 'enter' || c.phase === 'browse');
      if (cfg.onClose) cfg.onClose(S, waiting, api);
      RT.cust = []; RT.busy = {}; RT.working = {}; RT.you = null;
      const T = S.today;
      const wages = S.staff.reduce((a, st) => a + wageOf(st), 0);
      const costs = cfg.dayCosts ? cfg.dayCosts(S, api) : [];
      const costTot = costs.reduce((a, x) => a + x.amount, 0);
      S.cash -= wages + costTot;
      const net = T.revenue + T.tips - T.supplies - wages - costTot + (T.extra.income || 0) - (T.extra.spend || 0);
      S.life.days++; S.life.best = Math.max(S.life.best, net);
      const avgWait = T.waits.length ? T.waits.reduce((a, b) => a + b, 0) / T.waits.length : 0;
      const lines = [
        ['queue', `${cap(L.customers)} served`, String(T.served), ''],
        ['clock', 'Walked out', String(T.lost), T.lost ? 'down' : ''],
        ['clock', 'Average wait', `${Math.round(avgWait)} min`, ''],
        ['cash', 'Revenue', money(T.revenue), 'up'],
        ['heart', 'Tips', money(T.tips), 'up'],
        ...(T.supplies ? [['box', cfg.suppliesLabel || 'Supplies', '−' + money(T.supplies), 'down']] : []),
        ['staff', `Wages (${S.staff.length})`, '−' + money(wages), 'down'],
        ...costs.map((x) => [x.icon || 'receipt', x.label, (x.amount >= 0 ? '−' : '+') + money(Math.abs(x.amount)), x.amount >= 0 ? 'down' : 'up']),
        ...(cfg.reportExtra ? cfg.reportExtra(S, T, api) : []),
        ['star', 'Rating', rep().toFixed(2) + ' ★', ''],
      ];
      RT.report = { day: S.day, lines, net, quotes: T.quotes.slice(0, 3) };
      S.day++; S.t = DAY0; S.today = blankDay(); refreshCands();
      save(); RT.dirty = true;
      showReport();
    }
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    function showReport() {
      const R = RT.report; if (!R) return;
      $('dy-title').textContent = `Day ${R.day} report`;
      $('dy-lines').innerHTML = R.lines.map(([ic, l, v, cl]) => `<li>${I(ic)}<span>${esc(l)}</span><b class="${cl}">${esc(v)}</b></li>`).join('');
      $('dy-net').textContent = (R.net >= 0 ? '+' : '') + money(R.net); $('dy-net').style.color = R.net >= 0 ? 'var(--good)' : 'var(--bad)';
      $('dy-quotes').innerHTML = R.quotes.map((q) => `<div class="quote"><span class="stars">${starStr(q.stars)}</span><b>${esc(q.name)}</b> ${esc(q.text)}</div>`).join('');
      $('dy-ok').textContent = `Open day ${S.day}`;
      show('ov-day');
    }

    // ---------- staff ----------
    function refreshCands() {
      const roles = cfg.roles.filter((r) => S.level >= (r.lvl || 1));
      const n = 3 + (cfg.candBonus ? cfg.candBonus(S) : 0);
      S.cands = Array.from({ length: n }, () => { const r = pick(roles); const sk = clamp(rint(1, 2) + (rnd() < 0.15 * S.level ? rint(1, 2) : 0), 1, 5); return makeStaff(r.id, sk); });
    }
    const hireCost = (st) => wageOf(st) * 3;
    const trainCost = (st) => Math.round(ROLE[st.role].wage * 2.2 * st.skill * st.skill);
    function hire(i) {
      const st = S.cands[i]; if (!st) return false;
      const cost = hireCost(st); if (S.cash < cost) { toast('cash', 'Not enough ' + esc(L.cash), '', 'bad'); play('bad'); return false; }
      addCash(-cost); S.staff.push(st); S.cands.splice(i, 1);
      toast(ROLE[st.role].icon, `Hired <b>${esc(st.name)}</b> (${esc(ROLE[st.role].name)})`, '−' + money(cost), 'good'); play('level');
      RT.dirty = true; save(); return true;
    }
    function train(uid) {
      const st = S.staff.find((x) => x.uid === uid); if (!st || st.skill >= 5) return false;
      const cost = trainCost(st); if (S.cash < cost) { toast('cash', 'Not enough ' + esc(L.cash), '', 'bad'); play('bad'); return false; }
      addCash(-cost); st.skill++; if (st.sk) Object.keys(st.sk).forEach((k) => { st.sk[k] = clamp(st.sk[k] + 1, 1, 5); });
      toast('up', `<b>${esc(st.name)}</b> trained to ${st.skill}★`, '−' + money(cost), 'good'); play('cash');
      RT.dirty = true; save(); return true;
    }
    function fire(uid) {
      const i = S.staff.findIndex((x) => x.uid === uid); if (i < 0) return;
      const c = RT.cust.find((x) => x.worker === uid && x.phase === 'serve'); if (c) finish(c);
      S.staff.splice(i, 1); RT.dirty = true; save();
    }
    // ---------- shop ----------
    const upCost = (u) => { const l = up(u.id); return Array.isArray(u.costs) ? u.costs[l] : Math.round(u.costs(l)); };
    function buyUp(id) {
      const u = UPG[id]; if (!u) return false;
      const l = up(id); if (l >= (u.max || u.costs.length)) return false;
      if (S.level < (u.lvl || 1)) return false;
      const cost = upCost(u); if (S.cash < cost) { toast('cash', 'Not enough ' + esc(L.cash), '', 'bad'); play('bad'); return false; }
      addCash(-cost); S.up[id] = l + 1;
      if (u.onBuy) u.onBuy(S, api);
      toast(u.icon, `<b>${esc(u.name)}</b>${(u.max || u.costs.length) > 1 ? ' level ' + (l + 1) : ''}`, '−' + money(cost), 'good'); play('level'); confetti(0.4);
      RT.dirty = true; save(); return true;
    }
    const stCost = (st) => Math.round(st.cost(S.stations[st.id] || 0));
    function buyStation(id) {
      const st = ST[id]; if (!st) return false;
      if ((S.stations[id] || 0) >= st.max || S.level < (st.lvl || 1)) return false;
      const cost = stCost(st); if (S.cash < cost) { toast('cash', 'Not enough ' + esc(L.cash), '', 'bad'); play('bad'); return false; }
      addCash(-cost); S.stations[id] = (S.stations[id] || 0) + 1;
      toast(st.icon, `New <b>${esc(st.name)}</b> built`, '−' + money(cost), 'good'); play('level'); confetti(0.5);
      RT.layout = null; RT.dirty = true; save(); return true;
    }
    function unlockSvc(id) {
      const sv = SVC[id]; if (!sv || S.svcOwned[id] || S.level < (sv.lvl || 1)) return false;
      if (S.cash < sv.buy) { toast('cash', 'Not enough ' + esc(L.cash), '', 'bad'); play('bad'); return false; }
      addCash(-sv.buy); S.svcOwned[id] = true;
      toast(sv.icon, `<b>${esc(sv.name)}</b> unlocked`, '−' + money(sv.buy), 'good'); play('level'); confetti(0.5);
      RT.dirty = true; save(); return true;
    }

    // ---------- goals ----------
    function curGoal() { return cfg.goals.find((g) => !S.goals.includes(g.id)); }
    function checkGoals() {
      let changed = false;
      for (const g of cfg.goals) {
        if (S.goals.includes(g.id)) continue;
        if (g.val(S, api) >= g.target) {
          S.goals.push(g.id); S.today.goals.push(g.id); changed = true;
          if (g.reward) addCash(g.reward);
          toast('goal', `Goal done: <b>${esc(g.text)}</b>`, g.reward ? '+' + money(g.reward) : '', 'good'); play('level'); confetti(0.7);
          $('goal').classList.remove('pop'); void $('goal').offsetWidth; $('goal').classList.add('pop');
        }
      }
      if (changed) { RT.dirty = true; save(); }
    }

    // ---------- toasts / fx ----------
    function toast(ic, html, amt, cls) {
      const box = $('toasts'); const t = document.createElement('div');
      t.className = 'toast ' + (cls || ''); t.innerHTML = `${I(ic)}<span>${html}</span>${amt ? `<b class="t-amt">${esc(amt)}</b>` : ''}`;
      box.prepend(t); while (box.children.length > 2) box.lastChild.remove();
      $('sr').textContent = t.textContent;
      setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 360); }, 2600);
    }
    const fx = $('fx'), fxc = fx.getContext('2d'); let parts = [];
    function confetti(k = 1) {
      if (reduced()) return;
      const W = innerWidth, cols = ['#ff6fb5', '#57d8ff', '#ffcf64', '#a78bfa', '#5cf2b0'];
      for (let i = 0; i < 60 * k; i++) parts.push({ x: W / 2 + (Math.random() - 0.5) * W * 0.4, y: innerHeight * 0.35, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 9 - 3, r: 3 + Math.random() * 4, c: cols[i % 5], a: 1, rot: Math.random() * 6 });
    }
    function drawFx() {
      if (!parts.length) { if (fx.width) { fx.width = 0; } return; }
      if (fx.width !== innerWidth) { fx.width = innerWidth; fx.height = innerHeight; }
      fxc.clearRect(0, 0, fx.width, fx.height);
      parts.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vy += 0.32; p.a -= 0.012; p.rot += 0.2; fxc.save(); fxc.globalAlpha = Math.max(0, p.a); fxc.translate(p.x, p.y); fxc.rotate(p.rot); fxc.fillStyle = p.c; fxc.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); fxc.restore(); });
      parts = parts.filter((p) => p.a > 0 && p.y < innerHeight + 20);
    }
    function floatText(c, text, col, delay = 0) { RT.floats.push({ cid: c.id, x: c.x, y: c.y, text, col, life: 1 + delay, d: delay }); }

    // ---------- canvas floor ----------
    const cv = $('floor'), ctx = cv.getContext('2d');
    let W = 0, H = 0, DPR = 1;
    function resize() {
      const r = $('stage').getBoundingClientRect(); DPR = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(50, r.width); H = Math.max(50, r.height);
      cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR); RT.layout = null;
    }
    function cells() {
      const list = [];
      if (cfg.decoCells) cfg.decoCells(S, api).forEach((d) => list.push(Object.assign({ deco: true }, d)));
      cfg.stations.forEach((st) => { for (let i = 0; i < (S.stations[st.id] || 0); i++) list.push({ key: st.id + ':' + i, type: st.id, idx: i, name: st.name, icon: st.icon, color: st.color }); });
      // one ghost slot per station type you can still build: shows where the next one goes, tap it to open the shop
      if (W * H > 300000) cfg.stations.forEach((st) => { if ((S.stations[st.id] || 0) < st.max && S.level >= (st.lvl || 1)) list.push({ ghost: true, type: st.id, name: st.name, icon: st.icon }); });
      return list;
    }
    function layout() {
      if (RT.layout) return RT.layout;
      const pad = 10, bandH = clamp(H * 0.25, 56, 120);
      const area = { x: pad, y: pad, w: W - pad * 2, h: H - bandH - pad * 1.5 };
      const list = cells(); const n = Math.max(1, list.length);
      let best = null;
      for (let cols = 1; cols <= n; cols++) { const rows = Math.ceil(n / cols); const cw = area.w / cols, ch = area.h / rows; const sc = Math.min(cw / 1.25, ch); if (!best || sc > best.sc) best = { cols, rows, cw, ch, sc }; }
      const g = 6;
      const capW = clamp(W * 0.24, 300, 440); best.cw = Math.min(best.cw, capW); best.ch = Math.min(best.ch, capW * 0.78, best.cw * 0.95);
      const ox = area.x + (area.w - best.cols * best.cw) / 2, oy = area.y + Math.max(0, (area.h - best.rows * best.ch) / 2);
      list.forEach((c, i) => { const col = i % best.cols, row = Math.floor(i / best.cols); c.r = { x: ox + col * best.cw + g / 2, y: oy + row * best.ch + g / 2, w: best.cw - g, h: best.ch - g }; });
      const pr = clamp(Math.min(best.cw, best.ch) * 0.14, 7, 24);
      const band = { x: pad, y: H - bandH, w: W - pad * 2, h: bandH - pad };
      RT.layout = { list, byKey: Object.fromEntries(list.filter((c) => c.key).map((c) => [c.key, c])), band, pr, door: { x: band.x + pr * 1.6, y: band.y + band.h * 0.55 } };
      return RT.layout;
    }
    function queueSpot(i, Lo) {
      const sp = Lo.pr * 2.7, x0 = Lo.door.x + Lo.pr * 3.2, perRow = Math.max(1, Math.floor((Lo.band.w - (x0 - Lo.band.x) - Lo.pr) / sp));
      const row = Math.floor(i / perRow), col = i % perRow;
      return { x: x0 + col * sp, y: Lo.band.y + Lo.band.h * 0.5 - row * Lo.pr * 1.2 + (col % 2) * 2 };
    }
    function targetOf(c, Lo, qi) {
      if (c.phase === 'enter') return { x: Lo.door.x + Lo.pr * 2, y: Lo.door.y };
      if (c.phase === 'browse') { const d = Lo.list.find((x) => x.deco && x.id === c.x2.deco) || Lo.list[0]; return d && d.r ? { x: d.r.x + d.r.w * (0.3 + (c.id % 5) * 0.1), y: d.r.y + d.r.h * 0.82 } : { x: W / 2, y: H / 2 }; }
      if (c.phase === 'wait') return queueSpot(qi, Lo);
      if (c.phase === 'serve') { const s = Lo.byKey[c.st]; return s ? { x: s.r.x + s.r.w / 2, y: s.r.y + s.r.h * 0.84 } : { x: W / 2, y: H / 2 }; }
      return { x: Lo.door.x - Lo.pr * 2, y: Lo.door.y };
    }
    function person(x, y, r, look, opts = {}) {
      const sh = opts.shirt || look.shirt || ['#d9c8ff', '#7c5ce0'];
      ctx.save();
      ctx.globalAlpha = opts.alpha == null ? 1 : opts.alpha;
      ctx.fillStyle = 'rgba(10,4,24,.35)'; ctx.beginPath(); ctx.ellipse(x, y + r * 2.05, r * 1.15, r * 0.35, 0, 0, Math.PI * 2); ctx.fill();
      let g = ctx.createLinearGradient(x, y + r * 0.6, x, y + r * 2.1); g.addColorStop(0, sh[0]); g.addColorStop(1, sh[1]);
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - r * 1.05, y + r * 2.05); ctx.quadraticCurveTo(x - r * 1.05, y + r * 0.7, x, y + r * 0.72); ctx.quadraticCurveTo(x + r * 1.05, y + r * 0.7, x + r * 1.05, y + r * 2.05); ctx.closePath(); ctx.fill();
      if (opts.ring) { ctx.strokeStyle = opts.ring; ctx.lineWidth = Math.max(1.5, r * 0.16); ctx.stroke(); }
      const hair = look.hair, hs = look.hs;
      ctx.fillStyle = hair;
      if (hs === 2) { ctx.beginPath(); ctx.ellipse(x, y + r * 0.25, r * 1.05, r * 1.2, 0, 0, Math.PI * 2); ctx.fill(); }
      if (hs === 3) { ctx.beginPath(); ctx.arc(x, y - r * 0.18, r * 1.08, 0, Math.PI * 2); ctx.fill(); }
      g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r); g.addColorStop(0, look.skin[0]); g.addColorStop(1, look.skin[1]);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 0.82, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = hair; ctx.beginPath();
      if (hs === 0 || hs === 2 || hs === 4) { ctx.arc(x, y - r * 0.05, r * 0.86, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(x, y - r * 0.5, x - r * 0.84, y - r * 0.1); ctx.fill(); }
      if (hs === 1) { ctx.arc(x, y - r * 0.05, r * 0.86, Math.PI, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x, y - r * 0.95, r * 0.42, 0, Math.PI * 2); ctx.fill(); }
      if (hs === 5) { ctx.arc(x, y - r * 0.1, r * 0.84, Math.PI * 1.1, Math.PI * 1.9); ctx.fill(); }
      if (hs === 4) { ctx.strokeStyle = hair; ctx.lineWidth = r * 0.22; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x - r * 0.78, y); ctx.lineTo(x - r * 0.9, y + r * 1.2); ctx.moveTo(x + r * 0.78, y); ctx.lineTo(x + r * 0.9, y + r * 1.2); ctx.stroke(); }
      ctx.fillStyle = '#2a0f45'; ctx.beginPath(); ctx.arc(x - r * 0.28, y + r * 0.08, r * 0.09, 0, Math.PI * 2); ctx.arc(x + r * 0.28, y + r * 0.08, r * 0.09, 0, Math.PI * 2); ctx.fill();
      if (opts.mood != null) { ctx.strokeStyle = '#8a2f4a'; ctx.lineWidth = Math.max(1, r * 0.1); ctx.beginPath(); const m = opts.mood; ctx.moveTo(x - r * 0.22, y + r * 0.38 - m * r * 0.05); ctx.quadraticCurveTo(x, y + r * 0.38 + m * r * 0.18, x + r * 0.22, y + r * 0.38 - m * r * 0.05); ctx.stroke(); }
      if (look.acc === 1) { ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(1, r * 0.09); ctx.beginPath(); ctx.arc(x - r * 0.28, y + r * 0.08, r * 0.2, 0, Math.PI * 2); ctx.arc(x + r * 0.28, y + r * 0.08, r * 0.2, 0, Math.PI * 2); ctx.stroke(); }
      if (look.acc === 2) { ctx.fillStyle = '#ffcf64'; ctx.beginPath(); ctx.arc(x + r * 0.8, y + r * 0.3, r * 0.13, 0, Math.PI * 2); ctx.arc(x - r * 0.8, y + r * 0.3, r * 0.13, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(x - r * 0.35, y - r * 0.35, r * 0.2, r * 0.11, -0.6, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); };
    function iconAt(k, x, y, s, alpha = 1) { const im = window.TIcons && TIcons.img(k); if (im && im.complete && im.naturalWidth) { ctx.save(); ctx.globalAlpha = alpha; ctx.drawImage(im, x - s / 2, y - s / 2, s, s); ctx.restore(); } }
    function drawStationDefault(c, t) {
      const { x, y, w, h } = c.r; const col = c.color || ['#8a6ae0', '#3a2270'];
      const busy = c.key && RT.busy[c.key];
      ctx.save();
      let g = ctx.createLinearGradient(x, y, x, y + h); g.addColorStop(0, hexA(col[0], 0.34)); g.addColorStop(1, hexA(col[1], 0.2));
      rr(x, y, w, h, Math.min(16, w * 0.12)); ctx.fillStyle = g; ctx.fill();
      ctx.lineWidth = busy ? 2 : 1.2; ctx.strokeStyle = busy ? hexA(col[0], 0.95) : 'rgba(255,255,255,.16)';
      if (busy) { ctx.shadowColor = col[0]; ctx.shadowBlur = 14; }
      ctx.stroke(); ctx.shadowBlur = 0;
      if (cfg.drawStation) cfg.drawStation(ctx, c, t, { busy, iconAt, rr, hexA, S, api });
      else {
        g = ctx.createLinearGradient(x, y + h * 0.55, x, y + h * 0.72); g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(1, 'rgba(255,255,255,.08)');
        rr(x + w * 0.1, y + h * 0.56, w * 0.8, h * 0.14, 6); ctx.fillStyle = g; ctx.fill();
      }
      const isz = clamp(Math.min(w, h) * 0.26, 14, 34);
      iconAt(c.icon, x + isz * 0.5 + 5, y + isz * 0.5 + 4, isz, 0.95);
      if (w > 74) { ctx.font = `800 ${clamp(w * 0.085, 9, 12)}px Inter, system-ui, sans-serif`; ctx.fillStyle = 'rgba(255,244,251,.82)'; ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText(c.label || (c.name + (c.idx != null ? ' ' + (c.idx + 1) : '')), x + w - 7, y + 6, w - isz - 18); }
      ctx.restore();
    }
    function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
    function draw(now) {
      if (!W) resize();
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const t = now / 1000;
      // floor
      let g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, cfg.floorTop || '#2a1a4a'); g.addColorStop(1, cfg.floorBottom || '#1a0f30');
      rr(0, 0, W, H, 18); ctx.fillStyle = g; ctx.fill();
      ctx.save(); rr(0, 0, W, H, 18); ctx.clip();
      ctx.strokeStyle = 'rgba(255,255,255,.045)'; ctx.lineWidth = 1; const ts = 28;
      for (let x = (W % ts) / 2; x < W; x += ts) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += ts) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      g = ctx.createRadialGradient(W * 0.2, H * 0.1, 0, W * 0.2, H * 0.1, W * 0.7); g.addColorStop(0, hexA(cfg.accent || '#ff6fb5', 0.14)); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      g = ctx.createRadialGradient(W * 0.9, H * 0.9, 0, W * 0.9, H * 0.9, W * 0.6); g.addColorStop(0, hexA(cfg.accent2 || '#57d8ff', 0.12)); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      if (cfg.heroIcons && W > 500 && H > 360) { const s2 = Math.min(W, H) * 0.5; iconAt(cfg.heroIcons[0], W / 2, (H - clamp(H * 0.25, 56, 120)) / 2, s2, 0.05); }
      if (!S) { ctx.restore(); return; }
      const Lo = layout();
      // waiting band
      const b = Lo.band;
      rr(b.x, b.y, b.w, b.h, 14); ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.stroke();
      if (cfg.drawBand) cfg.drawBand(ctx, b, t, { iconAt, rr, hexA, S, api, pr: Lo.pr });
      ctx.font = `900 ${clamp(b.h * 0.13, 8, 11)}px Inter, system-ui, sans-serif`; ctx.fillStyle = 'rgba(198,179,224,.6)'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      ctx.fillText((cfg.bandLabel || 'WAITING AREA'), b.x + b.w - 8, b.y + b.h - 5);
      // door
      const d = Lo.door; g = ctx.createLinearGradient(d.x, d.y - Lo.pr * 2, d.x, d.y + Lo.pr * 2);
      g.addColorStop(0, hexA(cfg.accent2 || '#57d8ff', 0.6)); g.addColorStop(1, hexA(cfg.accent || '#ff6fb5', 0.4));
      rr(d.x - Lo.pr * 0.9, d.y - Lo.pr * 1.9, Lo.pr * 1.8, Lo.pr * 3.8, 6); ctx.fillStyle = g; ctx.fill();
      ctx.save(); ctx.shadowColor = cfg.accent2 || '#57d8ff'; ctx.shadowBlur = 12; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
      // stations
      Lo.list.forEach((c) => {
        if (c.ghost) {
          const { x, y, w, h } = c.r; ctx.save(); ctx.setLineDash([6, 6]); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,.18)'; rr(x + 4, y + 4, w - 8, h - 8, 14); ctx.stroke(); ctx.setLineDash([]);
          iconAt(c.icon, x + w / 2, y + h / 2 - 8, clamp(Math.min(w, h) * 0.26, 14, 44), 0.22);
          ctx.font = `800 ${clamp(w * 0.07, 9, 13)}px Inter, system-ui, sans-serif`; ctx.fillStyle = 'rgba(255,244,251,.4)'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText('+ ' + c.name, x + w / 2, y + h / 2 + clamp(Math.min(w, h) * 0.14, 8, 24), w - 16); ctx.restore();
          return;
        }
        if (c.deco) { if (cfg.drawDeco) cfg.drawDeco(ctx, c, t, { iconAt, rr, hexA, S, api }); else drawStationDefault(c, t); } else drawStationDefault(c, t); });
      // staff at stations
      const pr = Lo.pr;
      const stationStaff = [], floaters = [];
      S.staff.forEach((st) => { const R = ROLE[st.role]; if (R.works && R.works.length) stationStaff.push(st); else floaters.push(st); });
      const homeUsed = {};
      stationStaff.forEach((st) => {
        const cid = RT.working[st.uid]; let key = null;
        if (cid) { const c = RT.cust.find((x) => x.id === cid); key = c && c.st; }
        if (!key) { for (const type of ROLE[st.role].works) { for (const k of stationKeys(type)) { if (!RT.busy[k] && !homeUsed[k]) { key = k; break; } } if (key) break; } }
        const cell = key && Lo.byKey[key];
        if (cell) { homeUsed[key] = 1; const bob = Math.sin(t * 2 + st.uid) * 1.2; person(cell.r.x + cell.r.w / 2, cell.r.y + cell.r.h * 0.36 + bob, pr, st.look, { shirt: ROLE[st.role].shirt, ring: cid ? null : 'rgba(255,255,255,.25)', mood: 1 }); }
        else st._off = true;
      });
      // "you"
      if (RT.you) { const c = RT.cust.find((x) => x.id === RT.you); const cell = c && Lo.byKey[c.st]; if (cell) person(cell.r.x + cell.r.w / 2, cell.r.y + cell.r.h * 0.36, pr, cfg.youLook || { skin: SKIN[2], hair: '#1a1020', hs: 1 }, { shirt: ['#fff1a8', '#ff6fb5'], ring: '#ffcf64', mood: 1 }); }
      floaters.forEach((st, i) => { const x = b.x + b.w - pr * 1.6 - i * pr * 2.4, y = b.y + pr * 1.1 + Math.sin(t * 1.6 + i) * 1.5; if (x > b.x + b.w * 0.45) person(x, y, pr * 0.85, st.look, { shirt: ROLE[st.role].shirt, mood: 1 }); });
      // customers
      const waiting = RT.cust.filter((c) => c.phase === 'wait');
      RT.cust.forEach((c) => {
        const tg = targetOf(c, Lo, waiting.indexOf(c));
        if (c.x == null) { c.x = d.x; c.y = d.y; }
        const k = reduced() ? 1 : 0.12; c.x += (tg.x - c.x) * k; c.y += (tg.y - c.y) * k;
        const alpha = c.phase === 'leave' ? clamp(1 - c.pt / 3, 0, 1) : c.phase === 'enter' ? clamp(c.pt / 1.2, 0.2, 1) : 1;
        const mood = c.phase === 'wait' ? 1 - 2 * clamp(c.waited / c.pat, 0, 1) : c.phase === 'serve' ? 1 : 0.5;
        const bob = c.phase === 'wait' ? Math.sin(t * 3 + c.id) * 1 : 0;
        person(c.x, c.y - pr * 1.3 + bob, pr * 0.92, c.look, { alpha, mood, ring: RT.hover === c.id ? '#fff' : null });
        if (c.phase === 'wait' || c.phase === 'browse') {
          const bx = c.x, by = c.y - pr * 3.1 + bob, br = pr * 0.95;
          ctx.save(); ctx.globalAlpha = alpha;
          ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.moveTo(bx - br * 0.3, by + br * 0.8); ctx.lineTo(bx, by + br * 1.35); ctx.lineTo(bx + br * 0.3, by + br * 0.8); ctx.fill();
          if (c.phase === 'wait') { const f = 1 - clamp(c.waited / c.pat, 0, 1); ctx.strokeStyle = f > 0.5 ? '#2fbf86' : f > 0.25 ? '#f0a830' : '#ff4d6d'; ctx.lineWidth = Math.max(2, br * 0.2); ctx.beginPath(); ctx.arc(bx, by, br + 2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f); ctx.stroke(); }
          iconAt(cfg.bubbleIcon ? cfg.bubbleIcon(c, SVC[c.svc]) : SVC[c.svc].icon, bx, by, br * 1.45, 1);
          ctx.restore();
        }
        if (c.phase === 'serve') {
          const cell = Lo.byKey[c.st];
          if (cell) { const px = cell.r.x + cell.r.w - pr * 1.1, py = cell.r.y + cell.r.h - pr * 1.1; ctx.save(); ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.beginPath(); ctx.arc(px, py, pr * 0.7, 0, Math.PI * 2); ctx.stroke(); ctx.strokeStyle = cfg.accent2 || '#57d8ff'; ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 8; ctx.beginPath(); ctx.arc(px, py, pr * 0.7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(c.prog, 0, 1)); ctx.stroke(); ctx.restore(); }
        }
      });
      // floats
      RT.floats.forEach((f) => { if (f.d > 0) { f.d -= 0.016; return; } f.life -= 0.012; const c = RT.cust.find((x) => x.id === f.cid); if (c) { f.x = c.x; } f.y = (f.y || 0) - 0.5; ctx.save(); ctx.globalAlpha = clamp(f.life, 0, 1); ctx.font = `1000 ${clamp(pr, 11, 16)}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.fillStyle = f.col; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 4; ctx.fillText(f.text, f.x, f.y - pr * 3); ctx.restore(); });
      RT.floats = RT.floats.filter((f) => f.life > 0);
      // dusk tint
      const dayFrac = clamp((S.t - DAY0) / (dayEnd() - DAY0), 0, 1);
      if (dayFrac > 0.7) { ctx.fillStyle = `rgba(40,10,80,${(dayFrac - 0.7) * 0.5})`; ctx.fillRect(0, 0, W, H); }
      if (!S.open && !anyOverlay()) { ctx.fillStyle = 'rgba(12,6,26,.55)'; ctx.fillRect(0, 0, W, H); ctx.font = '1000 18px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText(L.closed, W / 2, H / 2); }
      ctx.restore();
    }
    cv.addEventListener('pointermove', (e) => { const h = hitCust(e); RT.hover = h ? h.id : null; cv.style.cursor = h ? 'pointer' : 'default'; });
    cv.addEventListener('click', (e) => {
      const h = hitCust(e); if (h) { if (h.phase === 'wait') youServe(h.id); return; }
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; const Lo = RT.layout;
      const g = Lo && Lo.list.find((c) => c.ghost && x >= c.r.x && x <= c.r.x + c.r.w && y >= c.r.y && y <= c.r.y + c.r.h);
      if (g) { play('click'); setTab('shop'); }
    });
    function hitCust(e) {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; const Lo = RT.layout; if (!Lo) return null;
      let best = null, bd = 1e9;
      RT.cust.forEach((c) => { if (c.phase !== 'wait' || c.x == null) return; const dd = Math.hypot(c.x - x, (c.y - Lo.pr * 2) - y); if (dd < Lo.pr * 2.6 && dd < bd) { bd = dd; best = c; } });
      return best;
    }

    // ---------- hero ----------
    function drawHero(now) {
      const hc = $('hero'); if (!hc || $('ov-start').classList.contains('hidden')) return;
      const r = hc.getBoundingClientRect(); if (!r.width) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      if (hc.width !== Math.round(r.width * dpr)) { hc.width = Math.round(r.width * dpr); hc.height = Math.round(r.height * dpr); }
      const h = hc.getContext('2d'); h.setTransform(dpr, 0, 0, dpr, 0, 0); h.clearRect(0, 0, r.width, r.height);
      const cx = r.width / 2, cy = r.height / 2, R = Math.min(r.width, r.height) * 0.42, t = reduced() ? 0 : now / 1000;
      let g = h.createRadialGradient(cx, cy, 0, cx, cy, R * 1.3); g.addColorStop(0, hexA(cfg.accent || '#ff6fb5', 0.35)); g.addColorStop(1, 'rgba(0,0,0,0)'); h.fillStyle = g; h.fillRect(0, 0, r.width, r.height);
      h.save(); h.strokeStyle = hexA(cfg.accent2 || '#57d8ff', 0.5); h.lineWidth = 2; h.setLineDash([4, 8]); h.lineDashOffset = -t * 20; h.beginPath(); h.ellipse(cx, cy, R * 1.25, R * 0.62, 0, 0, Math.PI * 2); h.stroke(); h.restore();
      const icons = cfg.heroIcons || [];
      const main = icons[0]; const im = main && TIcons.img(main);
      icons.slice(1).forEach((k, i, arr) => { const a = t * 0.5 + i / arr.length * Math.PI * 2; const x = cx + Math.cos(a) * R * 1.25, y = cy + Math.sin(a) * R * 0.62; const s = R * (0.42 + 0.12 * Math.sin(a)); const m = TIcons.img(k); if (m && m.complete) { h.globalAlpha = 0.7 + 0.3 * Math.sin(a); h.drawImage(m, x - s / 2, y - s / 2, s, s); h.globalAlpha = 1; } });
      if (im && im.complete) { const s = R * 1.25, bob = Math.sin(t * 1.5) * 4; h.save(); h.shadowColor = cfg.accent || '#ff6fb5'; h.shadowBlur = 30; h.drawImage(im, cx - s / 2, cy - s / 2 + bob, s, s); h.restore(); }
    }

    // ---------- HUD + panels ----------
    function hud() {
      if (!S) return;
      const cb = $('hud-cash'); const an = Math.abs(S.cash); cb.textContent = an >= 1e6 ? (S.cash < 0 ? '−' : '') + '$' + (an / 1e6).toFixed(2) + 'M' : an >= 1e4 ? (S.cash < 0 ? '−' : '') + '$' + (an / 1e3).toFixed(1) + 'k' : money(S.cash); cb.title = money(S.cash); cb.classList.toggle('neg', S.cash < 0);
      $('hud-day').textContent = `Day ${S.day}` + (cfg.dayTag ? ' · ' + cfg.dayTag(S) : '');
      $('hud-time').textContent = S.open ? clock(S.t) : 'Closed';
      $('hud-bar').style.width = (clamp((S.t - DAY0) / (dayEnd() - DAY0), 0, 1) * 100).toFixed(1) + '%';
      $('hud-stars').textContent = rep().toFixed(1); $('hud-lvl').textContent = 'Lv' + S.level;
      const g = curGoal();
      if (g) { $('goal-text').textContent = g.text; const v = Math.min(g.val(S, api), g.target); $('goal-prog').textContent = g.fmt ? g.fmt(v, g.target) : `${Math.floor(v)}/${g.target}`; }
      else { $('goal-text').textContent = 'Every goal done. Legend!'; $('goal-prog').textContent = ''; }
      const nq = RT.cust.filter((c) => c.phase === 'wait').length; const bq = $('badge-q'); bq.textContent = nq || ''; bq.dataset.n = nq;
      if (cfg.chips) { const html = cfg.chips(S, api).map(([ic, t]) => `<span class="chip glass">${I(ic)}<span class="c-t">${esc(t)}</span></span>`).join(''); if ($('chips').innerHTML !== html) $('chips').innerHTML = html; }
    }
    const stars = (n) => `<span class="stars" aria-label="${n} stars">${starStr(n)}</span>`;
    function rowHTML({ icon, iconHTML, title, sub, subCls, right, cls, attrs, bar }) {
      return `<div class="row ${cls || ''}" ${attrs || ''}><span class="ic">${iconHTML || I(icon)}</span><span class="tx"><b>${title}</b>${sub ? `<small class="${subCls || ''}">${sub}</small>` : ''}${bar || ''}</span>${right || ''}</div>`;
    }
    function tabFloor() {
      const waiting = RT.cust.filter((c) => c.phase === 'wait');
      const serving = RT.cust.filter((c) => c.phase === 'serve');
      let h = '';
      if (!S.open) return `<div class="empty">${I('door')}${esc(L.closed)}. ${S.t >= dayEnd() ? 'See you tomorrow!' : ''}</div><button class="btn" data-act="open" style="width:100%">${esc(L.open)}</button>`;
      h += `<div class="sec">${I('queue')}Waiting (${waiting.length})</div>`;
      if (!waiting.length) h += `<div class="empty">${I('door')}No one waiting. ${esc(cfg.emptyText || 'More are on the way.')}</div>`;
      waiting.forEach((c) => {
        const sv = SVC[c.svc]; const f = 1 - clamp(c.waited / c.pat, 0, 1);
        const canYou = !cfg.playerStations || cfg.playerStations.includes(sv.station);
        h += rowHTML({ icon: sv.icon, title: esc(c.name) + ' · ' + esc(cfg.custTitle ? cfg.custTitle(c, sv) : sv.name), sub: esc(cfg.custSub ? cfg.custSub(c, sv, api) : `${money(cfg.price ? cfg.price(S, sv, c, api) : sv.price)} · ${Math.round(sv.mins)} min · ${ST[sv.station].name}`),
          bar: `<span class="pbar ${f < 0.3 ? 'low' : ''}"><i data-pat="${c.id}" style="width:${(f * 100).toFixed(0)}%"></i></span>`, cls: c.hold ? 'hot' : '',
          right: canYou ? `<button class="btn" data-act="serve" data-c="${c.id}" ${RT.you ? 'disabled' : ''}>${esc(L.serve)}</button>` : `<small class="note" style="margin:0;max-width:74px;text-align:right">${esc(cfg.staffOnlyText || 'Staff only')}</small>` });
      });
      h += `<div class="sec">${I('clock')}In progress (${serving.length})</div>`;
      if (!serving.length) h += `<div class="empty">Nothing in progress.</div>`;
      serving.forEach((c) => {
        const sv = SVC[c.svc]; const w = c.worker === 'you' ? L.you : (S.staff.find((x) => x.uid === c.worker) || {}).name || 'Staff';
        h += rowHTML({ icon: sv.icon, title: esc(c.name) + ' · ' + esc(sv.name), sub: `${esc(w)} · ${esc(ST[sv.station].name)} ${Number(c.st.split(':')[1]) + 1}`, bar: `<span class="pbar work"><i data-prog="${c.id}" style="width:${(c.prog * 100).toFixed(0)}%"></i></span>` });
      });
      if (cfg.floorExtra) h += cfg.floorExtra(S, api);
      h += `<button class="btn ghost" data-act="close" style="width:100%;margin-top:10px">${I('moon')}Close early &amp; see today's report</button>`;
      return h;
    }
    function tabStaff() {
      let h = `<div class="sec">${I('staff')}Your ${esc(L.staff.toLowerCase())} (${S.staff.length})</div>`;
      if (!S.staff.length) h += `<div class="empty">${I('hire')}No staff yet. Hire someone below.</div>`;
      S.staff.forEach((st) => {
        const R = ROLE[st.role]; const busy = RT.working[st.uid];
        const skills = st.sk ? Object.entries(st.sk).map(([k, v]) => `${esc(R.skillNames ? R.skillNames[k] : k)} ${v}`).join(' · ') : '';
        h += rowHTML({ icon: R.icon, title: `${esc(st.name)} ${stars(st.skill)}`, sub: `${esc(R.name)} · ${money(wageOf(st))}/day${skills ? ' · ' + skills : ''} · ${busy ? 'working' : (R.works && R.works.length ? 'free' : esc(R.passive || 'on the floor'))}`, subCls: busy ? 'ok' : '',
          right: `<span style="display:grid;gap:4px">${st.skill < 5 ? `<button class="btn sm" data-act="train" data-u="${st.uid}" ${S.cash < trainCost(st) ? 'disabled' : ''}>${I('up')}${money(trainCost(st))}</button>` : '<small class="note" style="margin:0">Max</small>'}<button class="btn sm ghost" data-act="fire" data-u="${st.uid}">Let go</button></span>` });
      });
      h += `<div class="sec">${I('hire')}Hire (new faces every day)</div>`;
      if (!S.cands.length) h += `<div class="empty">No applicants left today. Check back tomorrow.</div>`;
      S.cands.forEach((st, i) => {
        const R = ROLE[st.role];
        const skills = st.sk ? Object.entries(st.sk).map(([k, v]) => `${esc(R.skillNames ? R.skillNames[k] : k)} ${v}`).join(' · ') : '';
        h += rowHTML({ icon: R.icon, title: `${esc(st.name)} ${stars(st.skill)}`, sub: `${esc(R.name)} · ${esc(R.desc || '')} · ${money(wageOf(st))}/day${skills ? ' · ' + skills : ''}`,
          right: `<button class="btn" data-act="hire" data-i="${i}" ${S.cash < hireCost(st) ? 'disabled' : ''}>Hire ${money(hireCost(st))}</button>` });
      });
      const locked = cfg.roles.filter((r) => S.level < (r.lvl || 1));
      locked.forEach((r) => { h += rowHTML({ icon: r.icon, title: esc(r.name), sub: `Unlocks at level ${r.lvl} · ${esc(r.desc || '')}`, cls: 'dim', right: I('lock') }); });
      return h;
    }
    function tabShop() {
      let h = '';
      const cats = cfg.upgradeCats || [['upgrade', 'Upgrades', 'up'], ['decor', 'Decor', 'decor']];
      h += `<div class="sec">${I('expand')}${esc(cfg.expandLabel || 'Expansion')}</div>`;
      cfg.stations.forEach((st) => {
        const n = S.stations[st.id] || 0; const lock = S.level < (st.lvl || 1);
        h += rowHTML({ icon: st.icon, title: `${esc(st.name)} <small style="color:var(--muted)">×${n}</small>`, sub: lock ? `Unlocks at level ${st.lvl}` : (n >= st.max ? 'Fully built' : esc(st.desc || '')), cls: lock ? 'dim' : '',
          right: lock ? I('lock') : n >= st.max ? I('check') : `<button class="btn" data-act="station" data-s="${st.id}" ${S.cash < stCost(st) ? 'disabled' : ''}>${money(stCost(st))}</button>` });
      });
      cats.forEach(([cat, label, ic]) => {
        const list = cfg.upgrades.filter((u) => (u.cat || 'upgrade') === cat); if (!list.length) return;
        h += `<div class="sec">${I(ic)}${esc(label)}</div>`;
        list.forEach((u) => {
          const l = up(u.id), max = u.max || u.costs.length, lock = S.level < (u.lvl || 1);
          h += rowHTML({ icon: u.icon, title: `${esc(u.name)}${max > 1 ? ` <small style="color:var(--muted)">${l}/${max}</small>` : ''}`, sub: lock ? `Unlocks at level ${u.lvl}` : esc(typeof u.desc === 'function' ? u.desc(l, S) : u.desc), cls: lock ? 'dim' : '',
            right: lock ? I('lock') : l >= max ? I('check') : `<button class="btn" data-act="up" data-u="${u.id}" ${S.cash < upCost(u) ? 'disabled' : ''}>${money(upCost(u))}</button>` });
        });
      });
      return h;
    }
    function tabServices() {
      let h = `<div class="sec">${I(cfg.servicesIcon || 'review')}${esc(cfg.servicesTitle || L.services)}</div>`;
      cfg.services.forEach((sv) => {
        const lock = S.level < (sv.lvl || 1), owned = S.svcOwned[sv.id], noSt = !(S.stations[sv.station] > 0);
        const sub = lock ? `Unlocks at level ${sv.lvl}` : !owned ? `${esc(sv.desc || '')}` : noSt ? `Needs a ${esc(ST[sv.station].name)} (${esc(L.shop)})` : (sv.needs && !sv.needs(S)) ? esc(sv.needsText || 'Not ready yet') : `${money(cfg.price ? cfg.price(S, sv, null, api) : sv.price)} · ${Math.round(sv.mins)} min · ${esc(ST[sv.station].name)} · done ${S.life.svc[sv.id] || 0}×`;
        h += rowHTML({ icon: sv.icon, title: esc(sv.name), sub, subCls: owned && !lock && !noSt ? 'ok' : '', cls: lock ? 'dim' : '',
          right: lock ? I('lock') : !owned ? `<button class="btn" data-act="unlock" data-s="${sv.id}" ${S.cash < sv.buy ? 'disabled' : ''}>Unlock ${money(sv.buy)}</button>` : I('check') });
      });
      if (cfg.servicesExtra) h += cfg.servicesExtra(S, api);
      return h;
    }
    function tabGoals() {
      let h = `<div class="sec">${I('goal')}Goals</div>`;
      cfg.goals.forEach((g) => {
        const done = S.goals.includes(g.id); const v = Math.min(g.val(S, api), g.target);
        h += rowHTML({ icon: done ? 'check' : 'goal', title: esc(g.text), sub: done ? 'Done!' : `${g.fmt ? g.fmt(v, g.target) : Math.floor(v) + ' / ' + g.target}${g.reward ? ' · reward ' + money(g.reward) : ''}`, subCls: done ? 'ok' : '', cls: done ? 'dim' : (g === curGoal() ? 'hot' : ''),
          bar: done ? '' : `<span class="pbar work"><i style="width:${(v / g.target * 100).toFixed(0)}%"></i></span>` });
      });
      h += `<div class="sec">${I('review')}Latest reviews · ${rep().toFixed(2)} ★</div>`;
      if (!S.revText.length) h += `<div class="empty">No reviews yet.</div>`;
      S.revText.slice(0, 8).forEach((q) => { h += `<div class="quote" style="margin-top:5px"><span class="stars">${starStr(q.stars)}</span><b>${esc(q.name)}</b> ${esc(q.text)} <small style="color:var(--muted)">· day ${q.day}</small></div>`; });
      h += `<div class="sec">${I('chart')}Level ${S.level}</div><span class="pbar work"><i style="width:${(S.xp / xpNeed(S.level) * 100).toFixed(0)}%"></i></span><p class="note">${S.xp} / ${xpNeed(S.level)} XP to level ${S.level + 1}</p>`;
      return h;
    }
    function renderPanel(force) {
      if (!S) return;
      if (RT.pdown && !force) return;
      const p = $('panel');
      const extra = (cfg.tabs || []).find((t) => t.id === RT.tab);
      const html = RT.tab === 'floor' ? tabFloor() : RT.tab === 'staff' ? tabStaff() : RT.tab === 'shop' ? tabShop() : RT.tab === 'services' ? tabServices() : RT.tab === 'goals' ? tabGoals() : extra ? extra.render(S, api) : '';
      if (html !== RT.lastHTML) { const st = p.scrollTop; p.innerHTML = html; p.scrollTop = st; RT.lastHTML = html; }
      RT.dirty = false;
    }
    function updateBars() {
      document.querySelectorAll('[data-pat]').forEach((el) => { const c = RT.cust.find((x) => x.id === +el.dataset.pat); if (c) { const f = 1 - clamp(c.waited / c.pat, 0, 1); el.style.width = (f * 100).toFixed(0) + '%'; el.parentElement.classList.toggle('low', f < 0.3); } });
      document.querySelectorAll('[data-prog]').forEach((el) => { const c = RT.cust.find((x) => x.id === +el.dataset.prog); if (c) el.style.width = (clamp(c.prog, 0, 1) * 100).toFixed(0) + '%'; });
    }
    function setTab(id) {
      RT.tab = id;
      document.querySelectorAll('.tabs [data-tab]').forEach((b) => { const on = b.dataset.tab === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
      RT.lastHTML = null; renderPanel(true); $('panel').scrollTop = 0;
    }
    document.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { play('click'); setTab(b.dataset.tab); } });
    const panel = $('panel');
    panel.addEventListener('pointerdown', () => { RT.pdown = true; });
    window.addEventListener('pointerup', () => { setTimeout(() => { RT.pdown = false; }, 0); });
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
      const a = b.dataset.act;
      if (a === 'serve') youServe(+b.dataset.c);
      else if (a === 'hire') hire(+b.dataset.i);
      else if (a === 'train') train(+b.dataset.u);
      else if (a === 'fire') { const st = S.staff.find((x) => x.uid === +b.dataset.u); confirmBox(`Let ${st.name} go?`, 'They leave the team today. You can always hire again.', () => fire(st.uid)); }
      else if (a === 'up') buyUp(b.dataset.u);
      else if (a === 'station') buyStation(b.dataset.s);
      else if (a === 'unlock') unlockSvc(b.dataset.s);
      else if (a === 'open') { openDay(); }
      else if (a === 'close') confirmBox('Close for the day?', `Anyone still waiting goes home. ${cfg.closeNote || ''}`, () => closeDay());
      else if (cfg.onAction) cfg.onAction(a, b, S, api);
      RT.pdown = false; renderPanel(true); hud();
    });
    let cfYes = null;
    function confirmBox(title, text, yes) { $('cf-title').textContent = title; $('cf-text').textContent = text; cfYes = yes; show('ov-confirm'); }
    $('cf-yes').addEventListener('click', () => { hide('ov-confirm'); const f = cfYes; cfYes = null; if (f) f(); renderPanel(true); });
    $('cf-no').addEventListener('click', () => { hide('ov-confirm'); cfYes = null; });

    // ---------- flow ----------
    function begin(fresh) {
      if (fresh || !S) { S = newState(); refreshCands(); }
      hide('ov-start');
      RT.cust = []; RT.busy = {}; RT.working = {}; RT.you = null; RT.layout = null;
      resize();
      if (fresh) { show('ov-how'); RT.afterHow = () => { openDay(); }; }
      else {
        const away = awayEarnings();
        if (!S.open && S.t >= DAY0) { /* closed between days: show the open button */ }
        if (away) { $('aw-text').textContent = away.text; $('aw-cash').textContent = '+' + money(away.cash); show('ov-away'); RT.away = away; }
      }
      RT.dirty = true; renderPanel(true); hud(); save();
    }
    function awayEarnings() {
      const mins = (Date.now() - (S.lastSeen || Date.now())) / 60000;
      if (mins < 2 || !S.staff.length) return null;
      const capMin = (cfg.idleCapHours ? cfg.idleCapHours(S) : 2) * 60;
      const m = Math.min(mins, capMin);
      const perMin = (cfg.idleRate ? cfg.idleRate(S, api) : S.staff.length * 1.2) * (rep() / 5);
      const cash = Math.round(m * perMin);
      if (cash <= 0) return null;
      const capped = mins > capMin;
      return { cash, text: `Your ${S.staff.length} staff kept things running for ${m >= 60 ? (m / 60).toFixed(1) + ' h' : Math.round(m) + ' min'}${capped ? ` (away earnings cap at ${capMin / 60} h; upgrades raise it)` : ''}.` };
    }
    $('aw-ok').addEventListener('click', () => { if (RT.away) { addCash(RT.away.cash); S.life.idle += RT.away.cash; RT.away = null; save(); } hide('ov-away'); play('cash'); });
    $('btn-new').addEventListener('click', () => { play('click'); if (loadSave()) confirmBox('Start over?', 'Your current save on this device will be replaced.', () => { localStorage.removeItem(KEY); S = null; begin(true); }); else begin(true); });
    $('btn-continue').addEventListener('click', () => { play('click'); S = loadSave(); if (!S) return begin(true); S.today = S.today || blankDay(); if (!S.cands) refreshCands(); if (cfg.migrate) cfg.migrate(S, api); begin(false); });
    $('btn-how').addEventListener('click', () => { show('ov-how'); });
    $('how-ok').addEventListener('click', () => { hide('ov-how'); const f = RT.afterHow; RT.afterHow = null; if (f) f(); });
    $('dy-ok').addEventListener('click', () => { hide('ov-day'); RT.report = null; if (!showLevel()) openDay(); else RT.afterLevel = openDay; });
    $('lv-ok').addEventListener('click', () => { hide('ov-level'); const f = RT.afterLevel; RT.afterLevel = null; if (f) f(); });
    $('btn-pause').addEventListener('click', () => { play('click'); menu(); });
    function menu() {
      if (!S) return;
      const kv = [['Day', S.day], ['Level', S.level], ['Rating', rep().toFixed(2) + ' ★'], [cap(L.customers) + ' served', S.life.served], ['Lifetime earnings', money(S.life.revenue)], ['Best day', money(S.life.best)], ['Staff', S.staff.length], ['Goals', `${S.goals.length}/${cfg.goals.length}`]];
      $('mn-stats').innerHTML = kv.map(([k, v]) => `<span>${esc(k)}</span><b>${esc(v)}</b>`).join('');
      show('ov-menu');
    }
    $('mn-resume').addEventListener('click', () => hide('ov-menu'));
    $('mn-how').addEventListener('click', () => { hide('ov-menu'); show('ov-how'); });
    $('mn-new').addEventListener('click', () => { hide('ov-menu'); confirmBox('Start over?', 'Your save on this device will be wiped.', () => { localStorage.removeItem(KEY); S = null; begin(true); }); });
    $('btn-speed').addEventListener('click', () => { RT.speed = RT.speed >= 3 ? 1 : RT.speed + 1; const b = $('btn-speed'); b.textContent = RT.speed + '×'; b.dataset.speed = RT.speed; play('click'); });
    $('hud-rep').addEventListener('click', () => setTab('goals'));
    $('goal').addEventListener('click', () => setTab('goals'));
    document.addEventListener('keydown', (e) => {
      if (e.target.closest && e.target.closest('input, textarea, select')) return;
      if (e.key === 'Escape') { const o = [...document.querySelectorAll('.overlay:not(.hidden)')].pop(); if (o && ['ov-menu', 'ov-how', 'ov-confirm'].includes(o.id)) { o.classList.add('hidden'); if (o.id === 'ov-how' && RT.afterHow) { const f = RT.afterHow; RT.afterHow = null; f(); } } return; }
      if (anyOverlay() || !S) return;
      if (e.key === ' ') { e.preventDefault(); const c = RT.cust.find((x) => x.phase === 'wait' && (!cfg.playerStations || cfg.playerStations.includes(SVC[x.svc].station))); if (c) youServe(c.id); }
      else if (/^[1-9]$/.test(e.key) && TABS[+e.key - 1]) setTab(TABS[+e.key - 1].id);
      else if (e.key === 'p' || e.key === 'P') menu();
      else if (e.key === 'f' || e.key === 'F') $('btn-speed').click();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
    window.addEventListener('pagehide', save);
    window.addEventListener('resize', () => { resize(); });
    if (window.ResizeObserver) new ResizeObserver(() => resize()).observe($('stage'));

    // ---------- loop ----------
    let last = performance.now(), acc = 0, slow = 0;
    function frame(now) {
      const dt = Math.min(250, now - last); last = now;
      const running = S && S.open && !anyOverlay() && !RT.mg && !document.hidden;
      if (running) {
        acc += dt * RT.speed * SPEED / MS_PER_MIN;
        let steps = 0; while (acc >= 0.25 && steps < 400) { tick(0.25); acc -= 0.25; steps++; }
      } else acc = 0;
      slow += dt;
      if (S) { hud(); if (slow > 250) { slow = 0; checkGoals(); if (RT.dirty) renderPanel(); else updateBars(); if (performance.now() - RT.lastSave > 8000) save(); if (!anyOverlay() && RT.pendingLevel && !RT.mg) showLevel(); } }
      draw(now); drawHero(now); drawFx();
      requestAnimationFrame(frame);
    }

    // ---------- API ----------
    const api = {
      cfg, rnd, rint, pick, money, esc, I, toast, play, confetti, clamp, starStr,
      state: () => S, rt: () => RT, rep, up, count, wageOf, svc: (id) => SVC[id], station: (id) => ST[id], open: openServices,
      spawn, arrive, leave, review, youServe, hire, train, fire, buyUp, buyStation, unlockSvc, openDay, closeDay, save, setTab, addCash, addXP, confirmBox,
      dirty: () => { RT.dirty = true; }, render: () => renderPanel(true), relayout: () => { RT.layout = null; },
      advance: (mins) => { let m = mins; while (m > 0 && S && S.open) { const d = Math.min(0.25, m); tick(d); m -= d; } renderPanel(true); hud(); },
      customers: () => RT.cust, clock, dayEnd, DAY0, show, hide,
    };
    window[cfg.apiName || 'Tycoon'] = api;

    // start screen
    const sv = loadSave();
    if (sv) { $('btn-continue').hidden = false; $('btn-new').textContent = 'New game'; $('btn-new').classList.replace('big-btn', 'ghost-btn'); const ss = $('start-save'); ss.classList.remove('hidden'); ss.innerHTML = `Saved: Day ${sv.day} · Level ${sv.level} · ${money(sv.cash)} · ${(sv.reviews.slice(-40).reduce((a, b) => a + b, 0) / Math.max(1, sv.reviews.slice(-40).length)).toFixed(1)} ★`; }
    requestAnimationFrame((n) => { last = n; frame(n); });
    return api;
  };
  window.TycoonKit = Kit;
})();
