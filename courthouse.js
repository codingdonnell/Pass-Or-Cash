// Civic Hall: Courthouse Tycoon (a Pass or Cash game). Run a county courthouse: help visitors at the clerk windows, set
// the docket for your courtrooms, hire clerks, bailiffs, judges and mediators, cut the backlog and wait times and keep
// public satisfaction high. All ages: no violence, no real legal advice; case outcomes are light, friendly text.
// Pretend "county cash" only. Built on tycoon-kit.js; test hook window.CourtTycoon.
(() => {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (k) => TIcons.svg(k);
  const COURT = ['traffic', 'claims', 'civil'];
  const OUT = {
    records: ['Birth certificate copy, ready in a blink', 'Property record printed and stamped', 'Old deed found in the archive', 'Court record copy for a job application'],
    notary: ['Documents signed, stamped and sealed', 'Affidavit notarized with a smile', 'Car title transfer notarized', 'Permission slip for a school trip notarized'],
    license: ['Marriage license issued. Congrats!', 'Happy couple heads out with their license', 'License issued; the couple hugged the clerk'],
    traffic: ['Ticket reduced after a safe-driving class', 'Fine paid, lesson learned', 'Broken taillight fixed, ticket dismissed', 'Payment plan set up for the fine', 'Parking ticket waived: the sign was hidden by a tree'],
    claims: ['Neighbors split the fence repair 50/50', 'Dry cleaner refunds the ruined jacket', 'Landlord returns the security deposit', 'Mechanic redoes the repair for free', 'Borrowed lawnmower returned, plus a tune-up'],
    civil: ['Contract dispute settled; both sides shake hands', 'Builder agrees to finish the porch by spring', 'Shop owners agree on a shared parking plan', 'Partners split the food-truck business fairly'],
    family: ['Parents agree on a shared weekend calendar', 'Siblings agree how to care for Grandma\'s garden', 'Holiday schedule agreed, everyone smiles', 'Co-parents set a homework-night plan'],
  };
  const REV = {
    5: ['Fast, friendly and clear. Best government visit ever!', 'In and out. The staff explained everything.', 'Felt heard. Thank you, Civic Hall!', 'Clean lobby, kind clerks, zero confusion.'],
    4: ['Pretty smooth. A short wait but worth it.', 'Helpful staff. Signs could be bigger.', 'Good experience overall.'],
    3: ['It was fine. Took a while.', 'Got it done, eventually.', 'Okay visit. Long line at the window.'],
    2: ['Too slow. I lost my whole lunch break.', 'Confusing lines and not enough staff.'],
    1: ['Waited forever and gave up.', 'Nobody could help me today.'],
  };
  const pickA = (a, r) => a[Math.floor(r() * a.length)];

  const cfg = {
    id: 'courthouse', name: 'Civic Hall', apiName: 'CourtTycoon', saveKey: 'civichall_v1', creditsUrl: '/courthouse/credits',
    logo: 'CIVIC HALL<small>Courthouse Tycoon</small>', tagline: 'Run the county courthouse: cut the line, clear the docket, win the public.',
    newLabel: 'Open a courthouse', accent: '#a78bfa', accent2: '#57d8ff', heroIcons: ['court', 'gavel', 'scales', 'stamp', 'handshake', 'car', 'folder'],
    floorTop: '#2a1c4e', floorBottom: '#160e2c', bandLabel: 'LOBBY BENCHES', floorLabel: 'Courthouse floor. Tap a waiting visitor to help them at a clerk window.',
    labels: { customer: 'visitor', customers: 'visitors', services: 'Cases', serve: 'Help', staff: 'Staff', shop: 'Build', floor: 'Lobby', cash: 'county cash', open: 'Open the courthouse', closed: 'Courthouse closed', you: 'You (administrator)' },
    servicesIcon: 'folder', servicesTitle: 'Case types & services', staffOnlyText: 'Needs a judge', emptyText: 'Visitors are on the way.', suppliesLabel: 'Paper & postage',
    startCash: 800, dayStart: 480, dayEnd: 1020, msPerMin: 230, baseRate: 0.078,
    closeNote: 'Cases still waiting move to tomorrow\'s backlog.',
    how: [
      ['window', 'Visitors line up in the <em>Lobby</em>. Tap one (or <em>Help</em>) to serve them yourself at a <em>clerk window</em>: records, notary stamps, licenses.'],
      ['gavel', 'Court cases (traffic, small claims, civil) need a <em>judge</em> in a courtroom. Family cases go to a <em>mediator</em>.'],
      ['calendar', 'Set the <em>Docket</em>: which case types your courtrooms hear first. Judges who hear the same type back to back work faster.'],
      ['shield', '<em>Bailiffs</em> keep the hall calm: faster hearings and more patient visitors.'],
      ['folder', 'Cases not heard by closing time join tomorrow\'s <em>backlog</em>. A big backlog hurts public satisfaction.'],
      ['star', 'Short waits and good service earn 5-star reviews. Reviews bring more visitors. Fees pay for staff and expansion.'],
      ['moon', 'At closing you get a day report. Staff keep handling paperwork while you are away (capped).'],
    ],
    stations: [
      { id: 'window', name: 'Clerk window', icon: 'window', color: ['#ff9bd0', '#8a3a7a'], start: 1, max: 6, cost: (n) => 300 * Math.pow(n, 1.5), desc: 'Records, notary, licenses' },
      { id: 'courtroom', name: 'Courtroom', icon: 'gavel', color: ['#a78bfa', '#3a2270'], start: 1, max: 4, cost: (n) => 1600 * Math.pow(n, 1.6), desc: 'Traffic, small claims, civil' },
      { id: 'mediation', name: 'Mediation room', icon: 'handshake', color: ['#5cf2b0', '#1a6a5a'], start: 0, max: 3, lvl: 3, cost: (n) => 1100 * Math.pow(n + 1, 1.4), desc: 'Family mediation' },
    ],
    services: [
      { id: 'records', name: 'Records & copies', icon: 'book', station: 'window', mins: 6, price: 18, w: 3, xp: 8, supply: 2 },
      { id: 'traffic', name: 'Traffic ticket', icon: 'car', station: 'courtroom', mins: 14, price: 42, w: 3, xp: 14 },
      { id: 'claims', name: 'Small claims', icon: 'receipt', station: 'courtroom', mins: 22, price: 75, w: 2, xp: 22, lvl: 2 },
      { id: 'notary', name: 'Notary & stamps', icon: 'stamp', station: 'window', mins: 8, price: 30, w: 2, xp: 10, lvl: 2, buy: 300, supply: 3, desc: 'Commission a notary desk at the clerk office' },
      { id: 'license', name: 'Marriage licenses', icon: 'heart', station: 'window', mins: 10, price: 40, w: 1.4, xp: 12, lvl: 3, buy: 450, supply: 2, desc: 'Issue licenses at the clerk windows' },
      { id: 'family', name: 'Family mediation', icon: 'handshake', station: 'mediation', mins: 32, price: 110, w: 1.6, xp: 30, lvl: 3 },
      { id: 'civil', name: 'Civil hearing', icon: 'folder', station: 'courtroom', mins: 38, price: 160, w: 1.2, xp: 40, lvl: 4, buy: 900, desc: 'Open a civil calendar for contract and property disputes' },
    ],
    roles: [
      { id: 'clerk', name: 'Clerk', plural: 'clerks', icon: 'clerk', works: ['window'], wage: 42, desc: 'Staffs a clerk window', shirt: ['#ff9bd0', '#c0306f'] },
      { id: 'judge', name: 'Judge', plural: 'judges', icon: 'judge', works: ['courtroom'], wage: 115, desc: 'Hears cases in a courtroom', shirt: ['#5a4a7a', '#1a1030'] },
      { id: 'bailiff', name: 'Bailiff', plural: 'bailiffs', icon: 'bailiff', works: [], wage: 48, desc: 'Keeps order: faster hearings, calmer lobby', passive: 'keeping order', shirt: ['#7fb8ff', '#2a3a8a'] },
      { id: 'mediator', name: 'Mediator', plural: 'mediators', icon: 'mediator', works: ['mediation'], wage: 85, lvl: 3, desc: 'Runs family mediation', shirt: ['#b8ffe0', '#2fbf86'] },
    ],
    startStaff: [{ role: 'judge', skill: 2 }],
    playerStations: ['window'], playerNo: (sv) => sv.station === 'mediation' ? 'Family cases need a mediator' : 'Court cases need a judge on the bench',
    upgrades: [
      { id: 'kiosk', name: 'E-filing kiosks', icon: 'kiosk', costs: [400, 900, 1800], desc: (l) => `Clerk windows ${12 * (l + 1)}% faster`, lvl: 1 },
      { id: 'sched', name: 'Online appointments', icon: 'calendar', costs: [500, 1200], desc: (l) => `Visitors wait patiently +${20 * (l + 1)}%`, lvl: 2 },
      { id: 'digitize', name: 'Records digitization', icon: 'book', costs: [700, 1600], desc: 'Records, notary and licenses 20% faster per level', lvl: 2 },
      { id: 'selfhelp', name: 'Self-help center', icon: 'review', costs: [600, 1400], desc: 'Visitors arrive prepared: better outcomes', lvl: 2 },
      { id: 'interp', name: 'Interpreter program', icon: 'handshake', costs: [800], desc: 'Better outcomes and +5% fees', lvl: 3 },
      { id: 'evening', name: 'Evening session', icon: 'moon', costs: [1500], desc: 'Stay open an extra hour every day', lvl: 4 },
      { id: 'archive', name: 'Remote records portal', icon: 'kiosk', costs: [1200, 2600], desc: 'Staff earn more while you are away (+1 h cap each)', lvl: 3 },
      { id: 'benches', name: 'Comfy benches', icon: 'bench', cat: 'decor', costs: [250, 600, 1200], desc: 'More patient visitors, nicer lobby' },
      { id: 'signs', name: 'Clear wayfinding signs', icon: 'sign', cat: 'decor', costs: [200], desc: 'Fewer lost visitors: more patience' },
      { id: 'plants', name: 'Plants & skylight', icon: 'decor', cat: 'decor', costs: [300, 800], desc: 'A brighter hall: happier reviews' },
      { id: 'coffee', name: 'Lobby coffee cart', icon: 'coffee', cat: 'decor', costs: [450], desc: 'Patience +10%, happier reviews', lvl: 2 },
      { id: 'mural', name: 'Community mural', icon: 'palette', cat: 'decor', costs: [900], desc: 'Local pride: more visitors, better reviews', lvl: 3 },
    ],
    goals: [
      { id: 'first', text: 'Help 5 visitors', target: 5, val: (S) => S.life.served, reward: 100 },
      { id: 'clerk', text: 'Hire a clerk', target: 1, val: (S) => S.staff.filter((x) => x.role === 'clerk').length, reward: 150 },
      { id: 'traffic10', text: 'Hear 10 traffic cases', target: 10, val: (S) => S.life.svc.traffic || 0, reward: 200 },
      { id: 'window2', text: 'Open a second clerk window', target: 2, val: (S) => S.stations.window, reward: 200 },
      { id: 'lvl3', text: 'Reach level 3', target: 3, val: (S) => S.level, reward: 300 },
      { id: 'clean', text: 'Finish a 10+ visitor day with no walkouts', target: 1, val: (S) => S.x.cleanDays || 0, reward: 400 },
      { id: 'court2', text: 'Build a second courtroom', target: 2, val: (S) => S.stations.courtroom, reward: 500 },
      { id: 'mediate', text: 'Settle 5 family cases', target: 5, val: (S) => S.life.svc.family || 0, reward: 600 },
      { id: 'rep', text: 'Reach 4.5★ public satisfaction', target: 45, val: (S, api) => Math.floor(api.rep() * 10), fmt: (v) => (v / 10).toFixed(1) + ' / 4.5★', reward: 700 },
      { id: 'big', text: 'Collect $25,000 in fees', target: 25000, val: (S) => S.life.revenue, fmt: (v, t) => `$${Math.floor(v).toLocaleString()} / $${t.toLocaleString()}`, reward: 1500 },
    ],
    init(S) { S.x = { docket: COURT.slice(), backlog: [], backlogFirst: true, cleanDays: 0 }; },
    migrate(S) { S.x = Object.assign({ docket: COURT.slice(), backlog: [], backlogFirst: true, cleanDays: 0 }, S.x || {}); },
    patience(S, sv) { const bail = S.staff.filter((x) => x.role === 'bailiff').length; return 85 * (1 + 0.2 * up(S, 'sched') + 0.15 * up(S, 'benches') + 0.1 * up(S, 'signs') + 0.1 * up(S, 'coffee') + 0.06 * Math.min(bail, 3)) * (sv.station === 'courtroom' ? 1.35 : sv.station === 'mediation' ? 1.5 : 1); },
    rate: (S) => 1 + 0.08 * up(S, 'mural') + 0.05 * up(S, 'signs'),
    queueCap: (S) => 9 + 2 * up(S, 'benches'),
    ambience: (S) => 0.015 * up(S, 'benches') + 0.02 * up(S, 'plants') + 0.02 * up(S, 'coffee') + 0.03 * up(S, 'mural'),
    extraHours: (S) => up(S, 'evening'),
    idleCapHours: (S) => 2 + up(S, 'archive'),
    idleRate: (S) => S.staff.length * 1.1 * (1 + 0.25 * up(S, 'archive')),
    price: (S, sv) => sv.price * (1 + 0.05 * up(S, 'interp')),
    speed(S, sv, st) {
      let m = 1;
      if (sv.station === 'window') m *= 1 - 0.12 * up(S, 'kiosk');
      if (['records', 'notary', 'license'].includes(sv.id)) m *= 1 - 0.2 * up(S, 'digitize');
      if (sv.station === 'courtroom') { const bail = S.staff.filter((x) => x.role === 'bailiff').length; m *= 1 - 0.1 * Math.min(bail, S.stations.courtroom); if (st !== 'you' && st.lastSvc === sv.id) m *= 0.85; }
      return m;
    },
    quality(S, sv, st, c) {
      let q = 0.04 * up(S, 'selfhelp') + 0.06 * up(S, 'interp');
      if (sv.station === 'courtroom') q += 0.05 * Math.min(S.staff.filter((x) => x.role === 'bailiff').length, S.stations.courtroom);
      if (c && c.x2.backlog) q -= 0.08;
      return q;
    },
    order(S, a, b, api) {
      if (S.x.backlogFirst && !!a.x2.backlog !== !!b.x2.backlog) return a.x2.backlog ? -1 : 1;
      const ia = S.x.docket.indexOf(a.svc), ib = S.x.docket.indexOf(b.svc);
      if (ia >= 0 && ib >= 0 && ia !== ib) return ia - ib;
      return a.id - b.id;
    },
    onServed(S, c) { const st = S.staff.find((x) => x.uid === c.worker); if (st) st.lastSvc = c.svc; },
    outcome: (sv, c, stars, api) => pickA(OUT[sv.id] || ['All done'], api.rnd),
    reviewText: (stars, sv, c, api) => pickA(REV[stars], api.rnd),
    walkoutText: (sv) => sv.station === 'courtroom' ? 'Waited all morning for my hearing. Rescheduled. Ugh.' : 'The line never moved, so I left.',
    custSub(c, sv, api) { const S = api.state(); return `${c.x2.backlog ? 'Backlog · ' : ''}${api.money(cfg.price(S, sv))} fee · ${Math.round(sv.mins)} min · ${api.station(sv.station).name}`; },
    bubbleIcon: (c, sv) => sv.icon,
    onClose(S, waiting, api) {
      const T = S.today;
      let n = 0;
      waiting.forEach((c) => { if (S.x.backlog.length < 14) { S.x.backlog.push({ svc: c.svc }); n++; } });
      T.extra.moved = n;
      if (T.lost === 0 && T.served >= 10) S.x.cleanDays = (S.x.cleanDays || 0) + 1;
      // a big backlog costs public trust
      if (S.x.backlog.length >= 6) { S.reviews.push(2); T.extra.trust = true; }
    },
    onDayStart(S, api) {
      const bl = S.x.backlog.splice(0);
      bl.forEach((b) => { const sv = api.svc(b.svc); if (sv && api.open().includes(sv)) { const c = api.spawn(b.svc, { backlog: true }); if (c) { c.pat *= 0.9; c.phase = 'wait'; } } });
      if (bl.length) api.toast('folder', `${bl.length} backlog case${bl.length > 1 ? 's' : ''} from yesterday are first in line`, '', 'info');
    },
    dayCosts: (S) => [{ icon: 'court', label: 'Building upkeep', amount: Math.round(40 + 14 * S.stations.window + 55 * S.stations.courtroom + 30 * S.stations.mediation) }],
    reportExtra(S, T) {
      const out = [['folder', 'Moved to backlog', String(T.extra.moved || 0), T.extra.moved ? 'down' : '']];
      if (T.extra.trust) out.push(['review', 'Big backlog: public trust dipped', '−★', 'down']);
      return out;
    },
    chips: (S) => [['folder', `Backlog ${S.x.backlog.length}`]],
    tabs: [{
      id: 'docket', label: 'Docket', icon: 'calendar',
      render(S, api) {
        const names = { traffic: 'Traffic', claims: 'Small claims', civil: 'Civil' };
        let h = `<div class="sec">${I('calendar')}Courtroom docket</div><p class="note">Courtrooms call cases in this order. A judge who hears the same case type back to back works 15% faster, so group your calendar.</p>`;
        S.x.docket.forEach((id, i) => {
          const sv = api.svc(id); const open = api.open().includes(sv);
          const waiting = api.customers().filter((c) => c.phase === 'wait' && c.svc === id).length;
          h += `<div class="row ${open ? '' : 'dim'}"><span class="ic">${I(sv.icon)}</span><span class="tx"><b>${i + 1}. ${esc(names[id])}</b><small>${open ? `${waiting} waiting · ${Math.round(sv.mins)} min · ${api.money(cfg.price(S, sv))}` : 'Not open yet'}</small></span>`
            + `<span style="display:flex;gap:4px"><button class="btn sm alt" data-act="dk-up" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Move ${esc(names[id])} up">▲</button><button class="btn sm alt" data-act="dk-down" data-i="${i}" ${i < S.x.docket.length - 1 ? '' : 'disabled'} aria-label="Move ${esc(names[id])} down">▼</button></span></div>`;
        });
        h += `<div class="sec">${I('folder')}Backlog</div>`;
        h += `<div class="row"><span class="ic">${I('folder')}</span><span class="tx"><b>Call backlog cases first</b><small>${S.x.backlog.length} case${S.x.backlog.length === 1 ? '' : 's'} carried to tomorrow · backlog visitors start less patient</small></span><span class="seg"><button data-act="bl" data-v="1" class="${S.x.backlogFirst ? 'on' : ''}">On</button><button data-act="bl" data-v="0" class="${S.x.backlogFirst ? '' : 'on'}">Off</button></span></div>`;
        const judges = S.staff.filter((x) => x.role === 'judge').length, bail = S.staff.filter((x) => x.role === 'bailiff').length;
        const waits = S.today.waits; const avg = waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 0;
        h += `<div class="sec">${I('chart')}Today</div><div class="kv"><span>Courtrooms / judges</span><b>${S.stations.courtroom} / ${judges}</b><span>Bailiffs on duty</span><b>${bail}</b><span>Average wait</span><b>${Math.round(avg)} min</b><span>Cases heard</span><b>${S.today.served}</b><span>Public satisfaction</span><b>${api.rep().toFixed(2)} ★</b></div>`;
        if (judges < S.stations.courtroom) h += `<p class="note" style="color:var(--gold)">${S.stations.courtroom - judges} courtroom${S.stations.courtroom - judges > 1 ? 's have' : ' has'} no judge. Hire one in Staff.</p>`;
        return h;
      },
    }],
    onAction(a, b, S, api) {
      if (a === 'dk-up' || a === 'dk-down') { const i = +b.dataset.i, j = a === 'dk-up' ? i - 1 : i + 1; const d = S.x.docket; [d[i], d[j]] = [d[j], d[i]]; api.play('click'); api.save(); }
      if (a === 'bl') { S.x.backlogFirst = b.dataset.v === '1'; api.save(); }
    },
    drawStation(ctx, c, t, k) {
      const { x, y, w, h } = c.r;
      if (c.type === 'window') {
        let g = ctx.createLinearGradient(x, y + h * 0.18, x, y + h * 0.56); g.addColorStop(0, 'rgba(201,243,255,.22)'); g.addColorStop(1, 'rgba(201,243,255,.06)');
        k.rr(x + w * 0.12, y + h * 0.16, w * 0.76, h * 0.42, 8); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(201,243,255,.35)'; ctx.lineWidth = 1; ctx.stroke();
        g = ctx.createLinearGradient(x, y + h * 0.56, x, y + h * 0.7); g.addColorStop(0, '#f6e9ff'); g.addColorStop(1, '#a890d8');
        k.rr(x + w * 0.06, y + h * 0.56, w * 0.88, h * 0.12, 5); ctx.fillStyle = g; ctx.fill();
        ctx.fillStyle = 'rgba(255,111,181,.8)'; ctx.fillRect(x + w * 0.42, y + h * 0.58, w * 0.16, 2);
      } else if (c.type === 'courtroom') {
        let g = ctx.createLinearGradient(x, y + h * 0.42, x, y + h * 0.64); g.addColorStop(0, '#c48a5a'); g.addColorStop(1, '#6a3a1e');
        k.rr(x + w * 0.16, y + h * 0.44, w * 0.68, h * 0.2, 6); ctx.fillStyle = g; ctx.fill();
        ctx.fillStyle = 'rgba(255,207,100,.85)'; ctx.fillRect(x + w * 0.16, y + h * 0.44, w * 0.68, 2);
        k.iconAt('scales', x + w / 2, y + h * 0.55, Math.min(w, h) * 0.13, 0.9);
        ctx.fillStyle = 'rgba(255,255,255,.08)';
        for (let i = 0; i < 2; i++) { k.rr(x + w * 0.1, y + h * (0.72 + i * 0.1), w * 0.24, h * 0.05, 2); ctx.fill(); k.rr(x + w * 0.66, y + h * (0.72 + i * 0.1), w * 0.24, h * 0.05, 2); ctx.fill(); }
      } else if (c.type === 'mediation') {
        const g = ctx.createRadialGradient(x + w / 2, y + h * 0.6, 2, x + w / 2, y + h * 0.6, w * 0.3); g.addColorStop(0, '#f6fff9'); g.addColorStop(1, '#5cbf9a');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x + w / 2, y + h * 0.6, w * 0.3, h * 0.1, 0, 0, Math.PI * 2); ctx.fill();
        k.iconAt('decor', x + w * 0.86, y + h * 0.78, Math.min(w, h) * 0.2, 0.8);
      }
    },
    drawBand(ctx, b, t, k) {
      const n = Math.max(1, Math.floor(b.w / 110));
      for (let i = 0; i < n; i++) { const bx = b.x + b.w * (0.2 + i * 0.75 / n); ctx.fillStyle = 'rgba(196,138,90,.35)'; k.rr(bx, b.y + b.h * 0.72, Math.min(70, b.w / n * 0.7), 6, 3); ctx.fill(); }
    },
  };
  const up = (S, id) => S.up[id] || 0;
  window.CourtConfig = cfg;
  TycoonKit.start(cfg);
})();
