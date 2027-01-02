// Tow Tycoon: on-scene work mini-games (wheel-lift alignment, flatbed tilt + winch, tie-downs, winch-outs, jump starts in
// the right clamp order, lug nuts in a star pattern, lockouts, pre-tow photos, debris sweep, rotator rigging).
// Four step kinds: timing (tap when the marker is in the zone), hold (hold, release in the zone), tension (hold to winch,
// keep the cable tension in the green), seq (tap targets; some in a set order). Exposes window.TowHook.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const C = () => window.TowCity;

  // ---------- Plans ----------
  // bed: 'wheel-lift' | 'flatbed' | 'rotator'; o: { winch: 0-3, tools: 0-3, photos, debris, awd, kind:'car'|'box'|'semi' }
  function plan(type, bed, o = {}) {
    const steps = [], easy = (o.tools || 0) * 0.04, wz = 0.18 + (o.winch || 0) * 0.05;
    const photos = () => steps.push({ kind: 'seq', scene: 'photos', text: 'Photograph all four sides before you touch it. It protects you from damage claims.', order: false,
      targets: [{ x: 0.5, y: 0.12, label: 'Front' }, { x: 0.86, y: 0.5, label: 'Driver side' }, { x: 0.5, y: 0.88, label: 'Rear' }, { x: 0.14, y: 0.5, label: 'Passenger side' }], btnLbl: '📸' });
    const debris = () => steps.push({ kind: 'seq', scene: 'debris', text: 'Clear the scene: sweep the glass and pick up the bumper parts. (Towers clean the road.)', order: false,
      targets: [{ x: 0.22, y: 0.3, label: 'Glass' }, { x: 0.45, y: 0.66, label: 'Bumper cover' }, { x: 0.7, y: 0.36, label: 'Glass' }, { x: 0.83, y: 0.72, label: 'Fluid: kitty litter' }], btnLbl: '🧹' });
    const straps = (scene) => steps.push({ kind: 'seq', scene, text: 'Secure it: wheel straps, then both safety chains, then plug in the tow lights.', order: true,
      targets: [{ x: 0.3, y: 0.62, at: 'fw', dx: -24, dy: -36, label: 'L strap' }, { x: 0.38, y: 0.5, at: 'fw', dx: 22, dy: 22, label: 'R strap' }, { x: 0.53, y: 0.7, at: 'chain', dx: -6, dy: 30, label: 'Chain' }, { x: 0.6, y: 0.58, at: 'chain', dx: 40, dy: -6, label: 'Chain' }, { x: 0.07, y: 0.55, at: 'tail', dx: 4, dy: -36, label: 'Tow lights' }], btnLbl: '⛓️' });
    const tiedown = () => steps.push({ kind: 'seq', scene: 'flatbed', text: '4-point tie-down: strap every wheel to the deck.', order: false,
      targets: [{ x: 0.42, y: 0.34, at: 'rw', dx: -26, dy: -32, label: 'RR' }, { x: 0.43, y: 0.5, at: 'rw', dx: -26, dy: 22, label: 'LR' }, { x: 0.69, y: 0.25, at: 'fw', dx: 26, dy: -32, label: 'RF' }, { x: 0.7, y: 0.41, at: 'fw', dx: 26, dy: 22, label: 'LF' }], btnLbl: '🔗' });
    if (o.photos) photos();
    if (o.debris) debris();
    if (type === 'jump') {
      steps.push({ kind: 'seq', scene: 'jump', text: 'Clamp order matters: red on the dead +, red on the pack +, black on the pack −, black on bare engine metal (not the dead −).', order: true,
        targets: [{ x: 0.2, y: 0.36, label: '+ dead' }, { x: 0.72, y: 0.36, label: '+ pack' }, { x: 0.86, y: 0.36, label: '− pack' }, { x: 0.36, y: 0.78, label: 'Ground' }], btnLbl: '🔋', hintOrder: true });
      steps.push({ kind: 'timing', scene: 'jump', key: 'crank', text: 'Tell them to crank it. Tap when the needle is in the green.', zone: [0.72, 0.18 + easy], speed: 0.7, btn: 'Crank!' });
    } else if (type === 'lockout') {
      steps.push({ kind: 'timing', scene: 'lockout', key: 'wedge', text: 'Slide the air wedge into the top of the door frame. Gentle: tap in the green.', zone: [0.5, 0.2 + easy], speed: 0.75, btn: 'Wedge' });
      steps.push({ kind: 'timing', scene: 'lockout', key: 'rod', text: 'Long-reach tool onto the unlock button. Tap in the green.', zone: [0.34, 0.12 + easy], speed: 0.85, btn: 'Press' });
    } else if (type === 'tire') {
      steps.push({ kind: 'seq', scene: 'tire', key: 'loose', text: 'Break the lug nuts loose on the ground first, in a star pattern (skip one each time).', order: true, star: true, targets: lugTargets(), btnLbl: '🔧' });
      steps.push({ kind: 'hold', scene: 'tire', key: 'jack', text: 'Jack it up on the pinch weld. Release with the tire just off the ground.', zone: [0.55, 0.8], rate: 0.55, btn: 'Hold to jack' });
      steps.push({ kind: 'seq', scene: 'tire', key: 'tight', text: 'Spare on. Snug the lugs in the same star pattern.', order: true, star: true, targets: lugTargets(), btnLbl: '🔧' });
    } else if (type === 'winch') {
      steps.push({ kind: 'tension', scene: 'winch', key: 'pull', text: 'Winch it out slow. Hold to pull, let off to ease. Keep the cable tension in the green.', green: [0.4, 0.4 + wz + 0.1], btn: 'Hold to winch' });
    } else if (type === 'semi') {
      steps.push({ kind: 'timing', scene: 'rotator', key: 'boom', text: 'Swing the rotator boom over the trailer. Tap in the green.', zone: [0.62, 0.16 + easy], speed: 0.5, btn: 'Lock boom' });
      steps.push({ kind: 'seq', scene: 'rotator', text: 'Rig it: recovery straps around the trailer and chains to the frame.', order: false,
        targets: [{ x: 0.16, y: 0.55, at: 'trailer', dx: -40, dy: -10, label: 'Strap' }, { x: 0.34, y: 0.52, at: 'trailer', dx: 30, dy: -10, label: 'Strap' }, { x: 0.24, y: 0.78, at: 'trailer', dx: -20, dy: 34, label: 'Chain' }, { x: 0.44, y: 0.78, at: 'trailer', dx: 60, dy: 34, label: 'Chain' }], btnLbl: '🪢' });
      steps.push({ kind: 'tension', scene: 'rotator', key: 'pull', text: 'Two-line pull: upright it smooth. Keep the tension in the green.', green: [0.42, 0.42 + wz + 0.06], btn: 'Hold to pull' });
    } else if (bed === 'flatbed') {
      steps.push({ kind: 'hold', scene: 'flatbed', key: 'bed', text: 'Tilt and slide the bed back. Release when the tail just kisses the ground.', zone: [0.78, 0.94], rate: 0.5, btn: 'Hold to lower bed' });
      steps.push({ kind: 'hold', scene: 'flatbed', key: 'pull', text: 'Winch it up the deck. Stop before it hits the headboard!', zone: [0.8, 0.93 + (o.winch || 0) * 0.015], rate: 0.42, btn: 'Hold to winch' });
      tiedown();
    } else {
      const sc = o.kind === 'box' ? 'box' : 'wheellift';
      steps.push({ kind: 'timing', scene: sc, key: 'align', text: o.kind === 'box' ? 'Back the underlift under the front axle. Tap when it lines up.' : 'Back the wheel-lift under the tires. Tap when the forks line up.', zone: [0.5, 0.2 + easy], speed: 0.62, btn: 'Set forks' });
      steps.push({ kind: 'hold', scene: sc, key: 'lift', text: 'Lift it. Release with the tires about 4 inches off the ground.', zone: [0.6, 0.82], rate: 0.55, btn: 'Hold to lift' });
      straps(sc);
    }
    return steps;
  }
  function lugTargets() { // 5 lugs on a circle, star order 1-3-5-2-4
    const pts = [0, 1, 2, 3, 4].map((k) => { const a = -Math.PI / 2 + k * (2 * Math.PI / 5); return { x: 0.5 + Math.cos(a) * 0.17, y: 0.5 + Math.sin(a) * 0.3, label: String(k + 1) }; });
    return [pts[0], pts[2], pts[4], pts[1], pts[3]];
  }

  // ---------- Runner ----------
  const H = { anc: {}, open: false, steps: [], i: 0, scores: [], notes: [], t: 0, anim: {}, st: null, done: null, sfx: null, buzz: () => {}, parts: [], shake: 0, ctx: null };
  const el = {};
  function bind() {
    if (el.ov) return;
    Object.assign(el, { ov: $('ov-hook'), title: $('hk-title'), kicker: $('hk-kicker'), ico: $('hk-ico'), step: $('hk-step'), canvas: $('hk-canvas'), targets: $('hk-targets'), text: $('hk-text'),
      meter: $('hk-meter'), zone: document.querySelector('#hk-meter .zone'), fill: document.querySelector('#hk-meter .fill'), mark: document.querySelector('#hk-meter .mark'), prog: $('hk-prog'), progFill: document.querySelector('#hk-prog i'),
      main: $('hk-main'), auto: $('hk-auto'), msg: $('hk-msg'), dots: $('hk-dots') });
    H.ctx = el.canvas.getContext('2d');
    const down = (e) => { if (e) { e.preventDefault(); try { el.main.setPointerCapture(e.pointerId); } catch {} } press(true); };
    const up = (e) => { if (e) e.preventDefault(); press(false); };
    el.main.addEventListener('pointerdown', down); el.main.addEventListener('pointerup', up); el.main.addEventListener('pointerleave', () => { if (H.holding) press(false); }); el.main.addEventListener('pointercancel', up);
    el.main.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) press(true); } });
    el.main.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press(false); } });
    document.addEventListener('keydown', (e) => { if (!H.open || e.target === el.main || e.repeat) return; if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press(true); } else if (/^[1-9]$/.test(e.key)) { const b = el.targets.querySelectorAll('button')[+e.key - 1]; if (b) b.click(); } });
    document.addEventListener('keyup', (e) => { if (!H.open || e.target === el.main) return; if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press(false); } });
    el.auto.addEventListener('click', () => { if (!H.open) return; H.sfx && H.sfx('click'); finish(true); });
    el.targets.addEventListener('click', (e) => { const b = e.target.closest('button[data-k]'); if (b) tapTarget(+b.dataset.k, b); });
  }
  function run(cfg, done) {
    bind();
    Object.assign(H, { anc: {}, open: true, steps: cfg.steps, i: -1, scores: [], notes: [], t: 0, anim: { align: 0, bed: 0, pull: 0, lift: 0, jack: 0, crank: 0, wedge: 0, rod: 0, boom: 0, cables: 0, taps: {} }, done, sfx: cfg.sfx, buzz: cfg.buzz || (() => {}), parts: [], car: cfg.car || { color: '#57d8ff' }, truck: cfg.truck || { type: 'wrecker', livery: '#ff6fb5' } });
    el.title.textContent = cfg.title; el.kicker.textContent = cfg.kicker || 'On scene'; el.ico.textContent = cfg.icon || '🪝';
    el.dots.innerHTML = cfg.steps.map(() => '<i></i>').join('');
    el.text.textContent = cfg.steps[0] ? cfg.steps[0].text : ''; el.step.textContent = `1/${cfg.steps.length}`; el.targets.innerHTML = '';
    el.ov.classList.remove('hidden');
    requestAnimationFrame(() => { size(); next(); loop(); });
  }
  function size() { const r = el.canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); el.canvas.width = Math.max(10, r.width * d); el.canvas.height = Math.max(10, r.height * d); H.W = r.width; H.Hh = r.height; H.dpr = d; }
  window.addEventListener('resize', () => { if (H.open) size(); });
  function next() {
    H.i++;
    [...el.dots.children].forEach((d, k) => { d.className = k < H.i ? 'on' : k === H.i ? 'cur' : ''; });
    if (H.i >= H.steps.length) return finish(false);
    const s = H.steps[H.i]; H.st = { t: 0, val: 0, tension: 0.2, prog: 0, tries: 0, slips: 0, red: 0, errs: 0, next: 0, got: new Set(), settled: false };
    H.holding = false;
    el.step.textContent = `${H.i + 1}/${H.steps.length}`;
    el.text.textContent = s.text; el.msg.textContent = ''; el.msg.className = 'hk-msg';
    el.targets.innerHTML = '';
    el.meter.classList.toggle('hidden', s.kind === 'seq'); el.main.classList.toggle('hidden', s.kind === 'seq');
    el.prog.classList.toggle('hidden', s.kind !== 'tension');
    el.meter.dataset.kind = s.kind;
    if (s.kind === 'timing') { el.zone.style.left = ((s.zone[0] - s.zone[1] / 2) * 100) + '%'; el.zone.style.width = (s.zone[1] * 100) + '%'; el.main.textContent = s.btn; }
    if (s.kind === 'hold') { el.zone.style.left = (s.zone[0] * 100) + '%'; el.zone.style.width = ((s.zone[1] - s.zone[0]) * 100) + '%'; el.main.textContent = s.btn; }
    if (s.kind === 'tension') { el.zone.style.left = (s.green[0] * 100) + '%'; el.zone.style.width = ((s.green[1] - s.green[0]) * 100) + '%'; el.main.textContent = s.btn; }
    if (s.kind === 'seq' && s.star) {
      const rad = Math.min(H.W * 0.2, H.Hh * 0.38), r = rad * 0.42, base = lugTargets();
      s.targets = base.map((t) => { const a = Math.atan2((t.y - 0.5) / 0.3, (t.x - 0.5) / 0.17); return { ...t, x: 0.5 + Math.cos(a) * r / H.W, y: 0.5 + Math.sin(a) * r / H.Hh }; });
    }
    if (s.kind === 'seq') {
      el.targets.innerHTML = s.targets.map((tg, k) => `<button type="button" data-k="${k}" class="hk-tg" ${tg.at ? `data-at="${tg.at}" data-dx="${tg.dx || 0}" data-dy="${tg.dy || 0}"` : ''} style="left:${tg.x * 100}%;top:${tg.y * 100}%" aria-label="${tg.label}"><span>${s.star ? tg.label : s.btnLbl || '●'}</span><small>${s.star ? '' : tg.label}</small></button>`).join('');
      if (s.star) [...el.targets.children].forEach((b) => b.querySelector('span').textContent = '');
    }
    el.main.focus({ preventScroll: true });
  }
  function score(v, note) { H.scores.push(clamp(v, 0, 1)); if (note) H.notes.push(note); }
  function say(text, good) { el.msg.textContent = text; el.msg.className = 'hk-msg ' + (good ? 'good' : 'bad') + ' show'; }
  function press(down) {
    if (!H.open) return;
    const s = H.steps[H.i], st = H.st; if (!s || st.settled) return;
    if (s.kind === 'timing' && down) {
      const m = markerPos(s, st), dist = Math.abs(m - s.zone[0]), half = s.zone[1] / 2;
      if (dist <= half) {
        const q = 1 - (dist / half) * 0.35 - st.tries * 0.2;
        H.anim[s.key] = 1; st.settled = true; score(q, dist < half * 0.3 ? 'Dead-on ' + (s.key === 'align' ? 'alignment' : s.key) : null);
        say(dist < half * 0.3 ? 'Perfect!' : 'Good', true); H.sfx && H.sfx('good'); H.buzz(15); spark(0.5, 0.55, '#5cf2b0');
        setTimeout(next, 650);
      } else {
        st.tries++; H.sfx && H.sfx('bad'); H.buzz([30, 40, 30]); H.shake = 0.3;
        if (st.tries >= 3) { st.settled = true; score(0.25, 'Fumbled the ' + s.key); say('Got it on the last try…', false); setTimeout(next, 700); } else say(st.tries === 1 ? 'Missed: try again' : 'One more try', false);
      }
    } else if (s.kind === 'hold') {
      if (down) { H.holding = true; el.main.classList.add('down'); H.sfx && H.sfx('winch', true); }
      else if (H.holding) {
        H.holding = false; el.main.classList.remove('down'); H.sfx && H.sfx('winch', false);
        if (st.val >= s.zone[0] && st.val <= s.zone[1]) {
          const c = (s.zone[0] + s.zone[1]) / 2, q = 1 - Math.abs(st.val - c) / ((s.zone[1] - s.zone[0]) / 2) * 0.3;
          st.settled = true; score(q); if (s.key === 'pull') H.anim.pullDone = H.t; say('Nice and smooth', true); H.sfx && H.sfx('good'); H.buzz(15); setTimeout(next, 600);
        } else if (st.val > 0.05) say('Keep going…', true);
      }
    } else if (s.kind === 'tension') {
      H.holding = down; el.main.classList.toggle('down', down); H.sfx && H.sfx('winch', down);
    }
  }
  function markerPos(s, st) { return 0.5 - 0.5 * Math.cos(2 * Math.PI * s.speed * st.t * (1 + st.tries * 0.15)); }
  function tapTarget(k, b) {
    const s = H.steps[H.i], st = H.st; if (!s || s.kind !== 'seq' || st.got.has(k) || st.settled) return;
    if (s.order && k !== st.next) {
      st.errs++; b.classList.add('wrong'); setTimeout(() => b.classList.remove('wrong'), 400);
      H.sfx && H.sfx('spark'); H.buzz([40, 30, 40]); H.shake = 0.35; spark(s.targets[k].x, s.targets[k].y, '#ffcf64');
      const hint = s.star ? 'Star pattern: skip a lug each time' : 'Wrong order!';
      say(hint + (s.hintOrder && k === 3 - 0 ? '' : ''), false);
      if (s.star && st.errs >= 1) [...el.targets.children].forEach((bb, kk) => { if (!st.got.has(kk)) bb.querySelector('span').textContent = String(kk + 1); });
      if (s.hintOrder && st.errs >= 2) [...el.targets.children][st.next].classList.add('hint');
      return;
    }
    st.got.add(k); b.classList.add('done'); if (s.order) st.next++;
    H.anim.taps[H.i + ':' + k] = H.t;
    H.sfx && H.sfx(s.scene === 'photos' ? 'camera' : 'ratchet'); H.buzz(12); spark(s.targets[k].x, s.targets[k].y, '#57d8ff');
    if (st.got.size === s.targets.length) {
      st.settled = true; const q = 1 - st.errs * 0.18 - Math.max(0, st.t - s.targets.length * 1.6) * 0.03;
      score(q, st.errs ? null : (s.scene === 'jump' ? 'Textbook clamp order' : null)); say(st.errs ? 'Done' : 'Clean work', true); H.sfx && H.sfx('good');
      setTimeout(next, 600);
    }
  }
  function finish(quick) {
    const res = quick ? { q: 0.7, quick: true, notes: ['Crew-standard hookup'] } : { q: H.scores.length ? H.scores.reduce((a, b) => a + b, 0) / H.scores.length : 0.7, notes: H.notes.slice(0, 3) };
    H.open = false; el.ov.classList.add('hidden'); H.sfx && H.sfx('winch', false);
    const cb = H.done; H.done = null; if (cb) cb(res);
  }
  function spark(fx, fy, color) {
    if (reduced()) return;
    for (let k = 0; k < 14; k++) { const a = Math.random() * 6.283, v = 60 + Math.random() * 160; H.parts.push({ x: fx * H.W, y: fy * H.Hh, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.5 + Math.random() * 0.3, t: 0, c: color }); }
  }

  let last = 0;
  function loop(ts) {
    if (!H.open) return;
    const now = ts || performance.now(), dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
    H.t += dt; update(dt); render(dt);
    requestAnimationFrame(loop);
  }
  function update(dt) {
    const s = H.steps[H.i], st = H.st; if (!s || !st) return;
    st.t += dt;
    if (s.kind === 'timing') {
      const m = st.settled ? null : markerPos(s, st);
      if (m !== null) { el.mark.style.left = (m * 100) + '%'; if (s.key === 'align') H.anim.align = (m - s.zone[0]) * 2; if (s.key === 'boom') H.anim.boomAim = m; if (s.key === 'crank') H.anim.needle = m; if (s.key === 'wedge') H.anim.wedgeAim = m; if (s.key === 'rod') H.anim.rodAim = m; }
      else if (s.key === 'align') H.anim.align = lerp(H.anim.align, 0, 0.2);
    } else if (s.kind === 'hold') {
      if (H.holding && !st.settled) {
        st.val = Math.min(1, st.val + s.rate * dt * (st.val > s.zone[0] - 0.1 ? 0.7 : 1));
        if (st.val >= 1) { st.settled = true; H.holding = false; if (s.key === 'pull') H.anim.pullDone = H.t; el.main.classList.remove('down'); H.sfx && H.sfx('winch', false); H.sfx && H.sfx('bad'); H.buzz([60, 30, 60]); H.shake = 0.5;
          score(0.3, s.key === 'pull' ? 'Bumped the headboard' : s.key === 'bed' ? 'Bed dug into the pavement' : 'Over-lifted it'); say(s.key === 'pull' ? 'Clunk! Hit the headboard' : 'Too far!', false); setTimeout(next, 800); }
      }
      el.fill.style.width = (st.val * 100) + '%'; H.anim[s.key] = st.val;
    } else if (s.kind === 'tension') {
      if (!st.settled) {
        const jerk = Math.sin(st.t * 2.3) * 0.18 + Math.sin(st.t * 5.1) * 0.08;
        st.tension = clamp(st.tension + (H.holding ? 0.75 + jerk : -0.6) * dt, 0, 1);
        const inG = st.tension >= s.green[0] && st.tension <= s.green[1];
        if (inG) st.prog = Math.min(1, st.prog + 0.2 * dt); else if (H.holding && st.tension > s.green[0]) st.prog = Math.min(1, st.prog + 0.05 * dt);
        if (st.tension > s.green[1] + 0.03) { st.red += dt; if (st.red > 0.6) { st.slips++; st.red = 0; st.tension = 0.25; H.sfx && H.sfx('snap'); H.buzz([80, 40, 80]); H.shake = 0.5; say('Cable shock! Ease off', false); } } else st.red = Math.max(0, st.red - dt);
        el.fill.style.width = (st.tension * 100) + '%'; el.fill.classList.toggle('hot', st.tension > s.green[1]); el.progFill.style.width = (st.prog * 100) + '%';
        H.anim[s.key] = st.prog;
        if (st.prog >= 1) { st.settled = true; H.holding = false; el.main.classList.remove('down'); H.sfx && H.sfx('winch', false); score(1 - st.slips * 0.2 - Math.max(0, st.t - 9) * 0.02, st.slips ? 'Cable shocked ×' + st.slips : 'Smooth pull'); say('Out and clear!', true); H.sfx && H.sfx('good'); setTimeout(next, 700); }
      }
    }
    H.shake = Math.max(0, H.shake - dt);
  }

  // ---------- Scene art (side view) ----------
  function render(dt) {
    const g = H.ctx, W = H.W, Hh = H.Hh; if (!g || !W) return;
    g.setTransform(H.dpr, 0, 0, H.dpr, 0, 0); g.clearRect(0, 0, W, Hh);
    const s = H.steps[Math.max(0, Math.min(H.i, H.steps.length - 1))]; if (!s) return;
    g.save();
    if (H.shake > 0 && !reduced()) g.translate((Math.random() - 0.5) * 8 * H.shake, (Math.random() - 0.5) * 6 * H.shake);
    const k = Math.min(W / 420, Hh / 210); // scene scale
    // sky / backdrop
    const sky = g.createLinearGradient(0, 0, 0, Hh); sky.addColorStop(0, '#2a1a4a'); sky.addColorStop(1, '#130b24'); g.fillStyle = sky; g.fillRect(0, 0, W, Hh);
    const A = H.anim, T = H.t;
    switch (s.scene) {
      case 'wheellift': case 'box': sceneLift(g, W, Hh, k, A, s.scene === 'box'); break;
      case 'flatbed': sceneFlat(g, W, Hh, k, A); break;
      case 'winch': sceneWinch(g, W, Hh, k, A); break;
      case 'rotator': sceneRot(g, W, Hh, k, A); break;
      case 'jump': sceneJump(g, W, Hh, k, A); break;
      case 'tire': sceneTire(g, W, Hh, k, A); break;
      case 'lockout': sceneLock(g, W, Hh, k, A); break;
      case 'photos': scenePhotos(g, W, Hh, k, A); break;
      case 'debris': sceneDebris(g, W, Hh, k, A); break;
    }
    // targets that follow the art
    for (const b of el.targets.children) { const a = b.dataset.at && H.anc[b.dataset.at]; if (a) { const sc = Math.min(1.2, Math.max(0.7, k)); const x = clamp(a.x + b.dataset.dx * sc, 22, W - 22), y = clamp(a.y + b.dataset.dy * sc, 22, Hh - 26); b.style.left = x + 'px'; b.style.top = y + 'px'; const t = s.targets && s.targets[+b.dataset.k]; if (t) { t.x = x / W; t.y = y / Hh; } } }
    // particles
    H.parts = H.parts.filter((p) => (p.t += dt) < p.life);
    for (const p of H.parts) { p.vy += 400 * dt; p.x += p.vx * dt; p.y += p.vy * dt; g.globalAlpha = 1 - p.t / p.life; g.fillStyle = p.c; g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); }
    g.globalAlpha = 1; g.restore();
  }
  function ground(g, W, Hh, gy) {
    const gr = g.createLinearGradient(0, gy, 0, Hh); gr.addColorStop(0, '#2b2540'); gr.addColorStop(1, '#1a1528'); g.fillStyle = gr; g.fillRect(0, gy, W, Hh - gy);
    g.strokeStyle = 'rgba(87,216,255,.45)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, gy); g.lineTo(W, gy); g.stroke();
    g.strokeStyle = 'rgba(255,207,100,.5)'; g.setLineDash([18, 14]); g.beginPath(); g.moveTo(0, gy + (Hh - gy) * 0.55); g.lineTo(W, gy + (Hh - gy) * 0.55); g.stroke(); g.setLineDash([]);
  }
  const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };
  function wheel(g, x, y, r) {
    g.fillStyle = '#0c0a14'; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(x - r * 0.2, y - r * 0.2, 1, x, y, r * 0.6); gr.addColorStop(0, '#e6ebf5'); gr.addColorStop(1, '#6d7690'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 0.55, 0, 6.283); g.fill();
    g.fillStyle = '#2a2d3c'; g.beginPath(); g.arc(x, y, r * 0.16, 0, 6.283); g.fill();
  }
  // Car side profile facing right; (x, gy) = rear-wheel contact; L length. rot in radians about the rear wheel.
  function carSide(g, x, gy, L, color, rot = 0, wreck = false) {
    const r = L * 0.12;
    g.save(); g.translate(x, gy - r); g.rotate(-rot);
    const bx = -L * 0.2;
    const body = g.createLinearGradient(0, -L * 0.34, 0, 0); body.addColorStop(0, C().shade(color, 0.35)); body.addColorStop(0.55, color); body.addColorStop(1, C().shade(color, -0.4));
    g.fillStyle = body; g.beginPath();
    g.moveTo(bx, -r * 0.2); g.lineTo(bx, -L * 0.2); g.quadraticCurveTo(bx + L * 0.02, -L * 0.24, bx + L * 0.16, -L * 0.24);
    g.lineTo(bx + L * 0.3, -L * 0.38); g.quadraticCurveTo(bx + L * 0.5, -L * 0.42, bx + L * 0.62, -L * 0.37);
    g.lineTo(bx + L * 0.78, -L * 0.24); g.quadraticCurveTo(bx + L * 0.98, -L * 0.22, bx + L, -L * 0.14); g.lineTo(bx + L, -r * 0.2); g.closePath(); g.fill();
    g.fillStyle = 'rgba(180,225,255,.85)'; g.beginPath(); g.moveTo(bx + L * 0.33, -L * 0.36); g.quadraticCurveTo(bx + L * 0.5, -L * 0.4, bx + L * 0.6, -L * 0.355); g.lineTo(bx + L * 0.72, -L * 0.25); g.lineTo(bx + L * 0.22, -L * 0.25); g.closePath(); g.fill();
    g.strokeStyle = C().shade(color, -0.45); g.lineWidth = 2; g.beginPath(); g.moveTo(bx + L * 0.47, -L * 0.39); g.lineTo(bx + L * 0.47, -L * 0.05); g.stroke();
    g.fillStyle = '#fff6c8'; g.fillRect(bx + L - 4, -L * 0.17, 4, 4); g.fillStyle = '#ff2a55'; g.fillRect(bx, -L * 0.19, 3, 5);
    if (wreck) { g.strokeStyle = 'rgba(15,8,25,.9)'; g.lineWidth = 2; g.beginPath(); g.moveTo(bx + L * 0.9, -L * 0.2); g.lineTo(bx + L * 0.95, -L * 0.1); g.lineTo(bx + L * 0.88, -L * 0.05); g.stroke(); }
    wheel(g, 0, 0, r); wheel(g, L * 0.6, 0, r);
    g.restore();
    const c = Math.cos(rot), sn = Math.sin(rot), P = (px, py) => ({ x: x + px * c + py * sn, y: gy - r - px * sn + py * c });
    H.anc.rw = P(0, 0); H.anc.fw = P(L * 0.6, 0); H.anc.tail = P(-L * 0.2, -L * 0.18);
  }
  // Tow truck side profile facing right, rear at x, ground gy. Returns handy points.
  function truckSide(g, x, gy, L, type, livery, A) {
    const r = L * 0.085, cab = L * 0.27, fx = x + L;
    const bodyTop = gy - r * 2.5;
    wheel(g, x + L * 0.2, gy - r, r); wheel(g, x + L * 0.82, gy - r, r);
    g.fillStyle = '#262a3a'; rr(g, x, bodyTop, L - cab, r * 1.3, 3); g.fill();
    const cg = g.createLinearGradient(0, gy - L * 0.36, 0, gy); cg.addColorStop(0, C().shade(livery, 0.3)); cg.addColorStop(1, C().shade(livery, -0.35));
    g.fillStyle = cg; g.beginPath(); g.moveTo(fx - cab, bodyTop + r * 1.3); g.lineTo(fx - cab, gy - L * 0.34); g.lineTo(fx - cab * 0.35, gy - L * 0.34); g.lineTo(fx, gy - L * 0.18); g.lineTo(fx, bodyTop + r * 1.3); g.closePath(); g.fill();
    g.fillStyle = 'rgba(180,225,255,.9)'; g.beginPath(); g.moveTo(fx - cab * 0.55, gy - L * 0.32); g.lineTo(fx - cab * 0.35, gy - L * 0.32); g.lineTo(fx - cab * 0.08, gy - L * 0.2); g.lineTo(fx - cab * 0.55, gy - L * 0.2); g.closePath(); g.fill();
    const on = Math.floor(H.t * 6) % 2; g.fillStyle = on ? '#ffb020' : '#8a5a10'; g.fillRect(fx - cab * 0.9, gy - L * 0.37, cab * 0.5, 3.5);
    if (!reduced()) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = on ? 0.5 : 0.15; const gl = g.createRadialGradient(fx - cab * 0.65, gy - L * 0.37, 0, fx - cab * 0.65, gy - L * 0.37, 40); gl.addColorStop(0, '#ffb020'); gl.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gl; g.fillRect(fx - cab * 0.65 - 40, gy - L * 0.37 - 40, 80, 80); g.restore(); }
    g.fillStyle = C().shade(livery, -0.3); rr(g, x + L * 0.08, bodyTop - r * 1.2, L * 0.5, r * 1.2, 2); g.fill();
    g.font = `900 ${Math.max(7, L * 0.045)}px Inter, sans-serif`; g.fillStyle = 'rgba(255,255,255,.85)'; g.textAlign = 'left'; g.fillText('24/7 TOWING', x + L * 0.1, bodyTop - r * 0.3);
    return { bodyTop, r, cab, fx };
  }
  function sceneLift(g, W, Hh, k, A, box) {
    const gy = Hh * 0.8; ground(g, W, Hh, gy);
    const L = 190 * k, tx = W * 0.5, p = truckSide(g, tx, gy, L, box ? 'medium' : 'wrecker', H.truck.livery, A);
    // boom
    g.strokeStyle = '#d7deec'; g.lineWidth = 6 * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(tx + L * 0.55, p.bodyTop); g.lineTo(tx + L * 0.05, p.bodyTop - L * 0.25); g.stroke();
    // wheel-lift arm: extends left from rear under car front wheel
    const carL = box ? 150 * k : 120 * k, carRear = W * 0.08 + (box ? 0 : 10 * k), frontWheelX = carRear + carL * 0.6;
    const armEnd = frontWheelX + A.align * 50 * k, lift = (A.lift || 0) * 22 * k;
    H.anc.chain = { x: tx + 10 * k, y: gy - p.r * 2 };
    g.strokeStyle = '#3a3f52'; g.lineWidth = 5 * k; g.beginPath(); g.moveTo(tx + 4, gy - p.r * 1.5); g.lineTo(armEnd + 14 * k, gy - 4 * k - lift); g.stroke();
    g.strokeStyle = '#ffcf64'; g.lineWidth = 4 * k; g.beginPath(); g.moveTo(armEnd - 10 * k, gy - 3 * k - lift); g.lineTo(armEnd + 10 * k, gy - 3 * k - lift); g.stroke();
    const rot = Math.atan2(lift, carL * 0.6);
    if (box) { g.save(); g.translate(carRear, gy); g.rotate(-rot); g.fillStyle = '#e9ecf5'; rr(g, -8 * k, -70 * k, carL * 0.7, 62 * k, 4); g.fill(); g.fillStyle = H.car.color; rr(g, carL * 0.62, -55 * k, carL * 0.3, 47 * k, 6); g.fill(); g.restore(); wheel(g, carRear + 12 * k, gy - 10 * k, 10 * k); wheel(g, frontWheelX, gy - 10 * k - lift, 10 * k); H.anc.fw = { x: frontWheelX, y: gy - 10 * k - lift }; H.anc.tail = { x: carRear, y: gy - 40 * k }; }
    else carSide(g, carRear, gy, carL, H.car.color, rot, H.car.wreck);
    if (Math.abs(A.align) < 0.12 && A.lift === 0) { g.strokeStyle = '#5cf2b0'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(frontWheelX, gy - 50 * k); g.lineTo(frontWheelX, gy + 6); g.stroke(); g.setLineDash([]); }
    drawTaps(g, W, Hh);
  }
  function sceneFlat(g, W, Hh, k, A) {
    const gy = Hh * 0.82; ground(g, W, Hh, gy);
    const L = 240 * k, tx = W * 0.42, p = truckSide(g, tx, gy, L, 'rollback', H.truck.livery, A);
    const b = A.pullDone ? Math.max(0, (A.bed || 0) - (H.t - A.pullDone) * 1.4) : (A.bed || 0), bedL = L * 0.78, slide = b * L * 0.28, pivotX = tx + L * 0.72 - slide * 0.2, pivotY = p.bodyTop - 2;
    const ang = b * Math.atan2(gy - 4 - pivotY, bedL * 0.92);
    const cos = Math.cos(ang), sin = Math.sin(ang), rear = { x: pivotX - (bedL + slide) * cos, y: pivotY + (bedL + slide) * sin };
    const dg = g.createLinearGradient(0, pivotY - 8, 0, pivotY + 8); dg.addColorStop(0, '#aab6d2'); dg.addColorStop(1, '#5a6482');
    g.strokeStyle = dg; g.lineWidth = 9 * k; g.lineCap = 'butt'; g.beginPath(); g.moveTo(pivotX + 8 * k, pivotY); g.lineTo(rear.x, rear.y); g.stroke();
    g.fillStyle = '#2a2f40'; g.fillRect(pivotX + 2 * k, pivotY - 34 * k, 7 * k, 34 * k); // headboard
    g.fillStyle = '#ffcf64'; g.beginPath(); g.arc(rear.x, rear.y, 3 * k, 0, 6.283); g.fill();
    // car: starts on ground behind, winched up the deck
    const carL = 120 * k, pull = A.pull || 0;
    const startX = W * 0.02, deckStart = rear.x + 6 * k, endAlong = bedL + slide - carL * 0.82;
    let cx, cy, rot;
    if (pull < 0.15) { cx = lerp(startX, deckStart - carL * 0.62, pull / 0.15); cy = gy; rot = 0; }
    else { const u = (pull - 0.15) / 0.85, along = u * endAlong; cx = rear.x + along * cos + 4 * k; cy = rear.y - 5 * k - along * sin; rot = ang; }
    carSide(g, cx, cy, carL, H.car.color, rot, H.car.wreck);
    if (pull > 0) { g.strokeStyle = '#d7deec'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(pivotX, pivotY - 6 * k); g.lineTo(cx + carL * 0.78 * Math.cos(rot), cy - 10 * k - carL * 0.78 * Math.sin(rot)); g.stroke(); }
    drawTaps(g, W, Hh);
  }
  function sceneWinch(g, W, Hh, k, A) {
    const gy = Hh * 0.55, pull = A.pull || 0;
    const gr = g.createLinearGradient(0, gy, 0, Hh); gr.addColorStop(0, '#2b2540'); gr.addColorStop(1, '#1a1528');
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, Hh); g.lineTo(0, Hh * 0.88); g.quadraticCurveTo(W * 0.22, Hh * 0.98, W * 0.42, gy); g.lineTo(W, gy); g.lineTo(W, Hh); g.closePath(); g.fill();
    g.fillStyle = 'rgba(230,240,255,.5)'; for (let x = 0; x < W * 0.4; x += 9) { g.beginPath(); g.arc(x, Hh * 0.9 - Math.sin(x) * 2, 3, 0, 6.283); g.fill(); }
    g.strokeStyle = 'rgba(87,216,255,.5)'; g.beginPath(); g.moveTo(W * 0.42, gy); g.lineTo(W, gy); g.stroke();
    const L = 190 * k, tx = W * 0.54, p = truckSide(g, tx, gy, L, 'wrecker', H.truck.livery, A);
    const boomTip = { x: tx + L * 0.02, y: p.bodyTop - L * 0.26 };
    g.strokeStyle = '#d7deec'; g.lineWidth = 6 * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(tx + L * 0.55, p.bodyTop); g.lineTo(boomTip.x, boomTip.y); g.stroke();
    const carL = 110 * k, cx = lerp(W * 0.02, W * 0.3, pull), cy = lerp(Hh * 0.93, gy + 2, pull), rot = lerp(-0.35, 0, pull);
    carSide(g, cx, cy, carL, H.car.color, rot);
    const hook = { x: cx + carL * 0.78, y: cy - carL * 0.1 - lerp(-0.35, 0, pull) * carL * 0.78 };
    const st = H.st || {}; const taut = st.tension || 0.2;
    g.strokeStyle = taut > 0.8 ? '#ff4d6d' : '#e6ebf5'; g.lineWidth = 1.6 + taut; g.beginPath(); g.moveTo(boomTip.x, boomTip.y);
    g.quadraticCurveTo((boomTip.x + hook.x) / 2, (boomTip.y + hook.y) / 2 + (1 - taut) * 24 * k, hook.x, hook.y); g.stroke();
  }
  function sceneRot(g, W, Hh, k, A) {
    const gy = Hh * 0.82; ground(g, W, Hh, gy);
    const L = 250 * k, tx = W * 0.5, p = truckSide(g, tx, gy, L, 'rotator', H.truck.livery, A);
    const aim = A.boom ? 0.62 : (A.boomAim ?? 0.3), ang = lerp(0.15, 1.1, aim), bl = L * 0.75;
    const base = { x: tx + L * 0.5, y: p.bodyTop - 6 * k }, tip = { x: base.x - Math.cos(ang) * bl, y: base.y - Math.sin(ang) * bl };
    const bg = g.createLinearGradient(base.x, base.y, tip.x, tip.y); bg.addColorStop(0, '#e6ebf5'); bg.addColorStop(1, '#ffcf64');
    g.strokeStyle = bg; g.lineWidth = 9 * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(base.x, base.y); g.lineTo(tip.x, tip.y); g.stroke();
    g.fillStyle = '#ffcf64'; g.fillRect(tx + L * 0.08, gy - 6 * k, 8 * k, 6 * k); g.fillRect(tx + L * 0.6, gy - 6 * k, 8 * k, 6 * k);
    // trailer on its side → upright
    const up = A.pull || 0, trL = 170 * k, trH = 60 * k;
    H.anc.trailer = { x: W * 0.04 + trL / 2, y: gy - lerp(trH * 0.55, trH, up) / 2 };
    g.save(); g.translate(W * 0.04 + trL / 2, gy - lerp(trH * 0.55, trH, up) / 2);
    const hH = lerp(trH * 0.55, trH, up); // as it uprights the visible height grows
    g.fillStyle = '#eef0f8'; rr(g, -trL / 2, -hH / 2, trL, hH, 4); g.fill();
    g.fillStyle = 'rgba(0,0,0,.12)'; for (let x = -trL / 2 + 8; x < trL / 2; x += 10) g.fillRect(x, -hH / 2, 1.5, hH);
    g.fillStyle = H.car.color; g.fillRect(-trL / 2, -hH / 2 + hH * 0.42, trL, hH * 0.14);
    if (up < 0.5) { g.globalAlpha = 1 - up * 2; g.fillStyle = '#2a2d3c'; g.fillRect(-trL / 2, -hH / 2 - 7 * k, trL, 7 * k); for (const wx of [-trL * 0.42, -trL * 0.3, trL * 0.3, trL * 0.42]) { g.fillStyle = '#0c0a14'; g.beginPath(); g.ellipse(wx, -hH / 2 - 9 * k, 9 * k, 4 * k, 0, 0, 6.283); g.fill(); } g.globalAlpha = 1; }
    g.restore();
    if (up > 0.5) { wheel(g, W * 0.04 + 20 * k, gy - 9 * k, 9 * k); wheel(g, W * 0.04 + 44 * k, gy - 9 * k, 9 * k); }
    g.strokeStyle = '#e6ebf5'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(tip.x, tip.y); g.lineTo(W * 0.04 + trL * 0.5, gy - lerp(trH * 0.55, trH, up) - 8 * k); g.stroke();
    drawTaps(g, W, Hh);
  }
  function battery(g, x, y, w, h, label, color) {
    g.fillStyle = 'rgba(0,0,0,.35)'; rr(g, x + 4, y + 6, w, h, 8); g.fill();
    const gr = g.createLinearGradient(x, y, x, y + h); gr.addColorStop(0, '#3a3f58'); gr.addColorStop(1, '#22253a'); g.fillStyle = gr; rr(g, x, y, w, h, 8); g.fill();
    g.fillStyle = color; rr(g, x, y + h * 0.62, w, h * 0.16, 0); g.fill();
    g.font = `900 ${h * 0.16}px Inter, sans-serif`; g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(label, x + w / 2, y + h * 0.5);
  }
  function sceneJump(g, W, Hh, k, A) {
    g.fillStyle = '#1d1830'; rr(g, W * 0.04, Hh * 0.08, W * 0.5, Hh * 0.86, 14); g.fill();
    g.fillStyle = '#2a2540'; rr(g, W * 0.24, Hh * 0.62, W * 0.24, Hh * 0.28, 8); g.fill(); g.fillStyle = 'rgba(255,255,255,.4)'; g.font = `800 ${10 * k + 2}px Inter`; g.textAlign = 'center'; g.fillText('ENGINE', W * 0.36, Hh * 0.76);
    g.fillStyle = '#8a93ab'; g.beginPath(); g.arc(W * 0.36, Hh * 0.78, 6 * k, 0, 6.283); g.fill();
    battery(g, W * 0.09, Hh * 0.2, W * 0.24, Hh * 0.34, 'DEAD', '#ff4d6d');
    battery(g, W * 0.64, Hh * 0.2, W * 0.28, Hh * 0.34, 'JUMP PACK', '#5cf2b0');
    const T = [[0.2, 0.36], [0.72, 0.36], [0.86, 0.36], [0.36, 0.78]];
    const st = H.st || {}; const s = H.steps[H.i] || {};
    const got = s.scene === 'jump' && s.kind === 'seq' ? st.got : new Set([0, 1, 2, 3]);
    const cable = (a, b, col) => { g.strokeStyle = col; g.lineWidth = 4 * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(T[a][0] * W, T[a][1] * Hh); g.bezierCurveTo(T[a][0] * W, Hh * 0.05, T[b][0] * W, Hh * 0.05, T[b][0] * W, T[b][1] * Hh); g.stroke(); };
    if (got && got.has(0) && got.has(1)) cable(0, 1, '#ff4d6d');
    if (got && got.has(2) && got.has(3)) cable(3, 2, '#20222e');
    g.font = `900 ${13 * k + 4}px Inter`; g.textAlign = 'center';
    [['+', 0, '#ff4d6d'], ['+', 1, '#ff4d6d'], ['−', 2, '#c8cde0']].forEach(([t, i, c]) => { g.fillStyle = c; g.beginPath(); g.arc(T[i][0] * W, T[i][1] * Hh, 8 * k, 0, 6.283); g.fill(); g.fillStyle = '#111'; g.fillText(t, T[i][0] * W, T[i][1] * Hh + 5 * k); });
    g.fillStyle = '#c8cde0'; g.beginPath(); g.arc(W * 0.27, Hh * 0.36, 8 * k, 0, 6.283); g.fill(); g.fillStyle = '#111'; g.fillText('−', W * 0.27, Hh * 0.36 + 5 * k);
    if (s.kind === 'timing') { // dash gauge
      const cx = W * 0.5, cy = Hh * 0.98, rad = Math.min(W * 0.2, Hh * 0.3), n = H.anim.needle ?? (H.anim.crank ? 0.72 : 0);
      g.strokeStyle = 'rgba(255,255,255,.15)'; g.lineWidth = 8; g.beginPath(); g.arc(cx, cy, rad, Math.PI, 0); g.stroke();
      g.strokeStyle = '#5cf2b0'; g.beginPath(); g.arc(cx, cy, rad, Math.PI + (s.zone[0] - s.zone[1] / 2) * Math.PI, Math.PI + (s.zone[0] + s.zone[1] / 2) * Math.PI); g.stroke();
      const a = Math.PI + n * Math.PI; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); g.stroke();
      if (H.anim.crank) { g.fillStyle = '#5cf2b0'; g.font = `900 ${14 * k + 6}px Inter`; g.fillText('VROOM', cx, cy - rad - 8); }
    }
  }
  function sceneTire(g, W, Hh, k, A) {
    const jack = A.jack || 0, rad = Math.min(W * 0.2, Hh * 0.38), cx = W * 0.5, cy = Hh * 0.5 - jack * 14 * k, gy = Hh * 0.5 + rad;
    const gr = g.createLinearGradient(0, gy, 0, Hh); gr.addColorStop(0, '#2b2540'); gr.addColorStop(1, '#1a1528'); g.fillStyle = gr; g.fillRect(0, gy, W, Hh - gy);
    g.strokeStyle = 'rgba(87,216,255,.45)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, gy); g.lineTo(W, gy); g.stroke();
    // body panel with a wheel arch
    const col = H.car.color, bodyTop = cy - rad * 1.55, bodyBot = cy + rad * 0.25;
    const bg = g.createLinearGradient(0, bodyTop, 0, bodyBot); bg.addColorStop(0, C().shade(col, 0.3)); bg.addColorStop(0.6, col); bg.addColorStop(1, C().shade(col, -0.45));
    g.save(); g.beginPath(); rr(g, W * 0.02, bodyTop, W * 0.96, bodyBot - bodyTop, 26); g.arc(cx, cy, rad * 1.18, 0, 6.283, true); g.fillStyle = bg; g.fill('evenodd'); g.restore();
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(W * 0.06, bodyTop + 10 * k, W * 0.88, 2);
    g.fillStyle = '#0c0a14'; g.beginPath(); g.arc(cx, cy, rad * 1.16, Math.PI, 0); g.fill();
    // tire + rim
    g.fillStyle = '#121019'; g.beginPath(); g.arc(cx, cy, rad, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 3; for (let a = 0; a < 6.28; a += 0.26) { g.beginPath(); g.moveTo(cx + Math.cos(a) * rad * 0.8, cy + Math.sin(a) * rad * 0.8); g.lineTo(cx + Math.cos(a) * rad * 0.97, cy + Math.sin(a) * rad * 0.97); g.stroke(); }
    const rim = g.createRadialGradient(cx - rad * 0.2, cy - rad * 0.2, 2, cx, cy, rad * 0.7); rim.addColorStop(0, '#f4f6fb'); rim.addColorStop(1, '#6d7690'); g.fillStyle = rim; g.beginPath(); g.arc(cx, cy, rad * 0.68, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(20,16,30,.55)'; for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + Math.PI / 5 + i * 1.2566; g.beginPath(); g.ellipse(cx + Math.cos(a) * rad * 0.5, cy + Math.sin(a) * rad * 0.5, rad * 0.11, rad * 0.06, a, 0, 6.283); g.fill(); }
    g.fillStyle = '#4a5068'; g.beginPath(); g.arc(cx, cy, rad * 0.18, 0, 6.283); g.fill();
    if (jack < 0.05) { g.fillStyle = 'rgba(12,10,20,.9)'; g.beginPath(); g.ellipse(cx, gy - 2, rad * 0.9, 5, 0, 0, 6.283); g.fill(); } // flat tire bulge
    if (jack > 0.02) { g.fillStyle = '#ffcf64'; const jx = cx + rad * 1.35; g.beginPath(); g.moveTo(jx - 14 * k, gy); g.lineTo(jx + 14 * k, gy); g.lineTo(jx + 4 * k, bodyBot); g.lineTo(jx - 4 * k, bodyBot); g.closePath(); g.fill(); }
    const s = H.steps[H.i] || {};
    if (s.kind === 'hold') { g.fillStyle = 'rgba(255,255,255,.75)'; g.font = `800 ${9 * k + 3}px Inter, sans-serif`; g.textAlign = 'center'; g.fillText(jack > 0.55 ? (jack > 0.8 ? 'TOO HIGH' : 'OFF THE GROUND ✓') : 'ON THE GROUND', cx, Math.min(Hh - 6, gy + 16)); }
    if (s.kind === 'seq' && s.star && H.st && H.st.errs) { g.strokeStyle = 'rgba(87,216,255,.35)'; g.lineWidth = 1.5; g.beginPath(); s.targets.forEach((t, i) => (i ? g.lineTo(t.x * W, t.y * Hh) : g.moveTo(t.x * W, t.y * Hh))); g.closePath(); g.stroke(); }
    if (s.kind !== 'seq') for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * 1.2566; g.fillStyle = '#d7dcea'; g.beginPath(); g.arc(cx + Math.cos(a) * rad * 0.42, cy + Math.sin(a) * rad * 0.42, rad * 0.07, 0, 6.283); g.fill(); }
  }
  function sceneLock(g, W, Hh, k, A) {
    const c = H.car.color; g.fillStyle = C().shade(c, -0.2); rr(g, W * 0.06, Hh * 0.08, W * 0.88, Hh * 0.9, 20); g.fill();
    g.fillStyle = 'rgba(180,225,255,.75)'; rr(g, W * 0.14, Hh * 0.14, W * 0.72, Hh * 0.38, 12); g.fill();
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(W * 0.56, Hh * 0.6, W * 0.12, 8 * k);
    const btnX = W * (0.18 + 0.64 * 0.34), btnY = Hh * 0.46;
    g.fillStyle = '#2a2d3c'; rr(g, btnX - 10 * k, btnY - 6 * k, 20 * k, 12 * k, 3); g.fill(); g.fillStyle = A.rod ? '#5cf2b0' : '#ff4d6d'; g.beginPath(); g.arc(btnX, btnY, 3 * k, 0, 6.283); g.fill();
    const wedgeX = W * (0.18 + 0.64 * (A.wedge ? 0.5 : (A.wedgeAim ?? 0.5))); const open = A.wedge ? 10 * k : 0;
    g.fillStyle = '#3b82f6'; rr(g, wedgeX - 18 * k, Hh * 0.08 - 6 * k, 36 * k, 14 * k + open, 6); g.fill();
    if (A.wedge) { const rx = W * (0.18 + 0.64 * (A.rod ? 0.34 : (A.rodAim ?? 0.5))); g.strokeStyle = '#ffcf64'; g.lineWidth = 3 * k; g.beginPath(); g.moveTo(wedgeX, Hh * 0.06); g.lineTo(rx, btnY - 4 * k); g.stroke(); }
    if (A.rod) { g.fillStyle = '#5cf2b0'; g.font = `900 ${12 * k + 5}px Inter`; g.textAlign = 'center'; (window.MiniIcons ? MiniIcons.fillText(g, '🔓 UNLOCKED', W * 0.5, Hh * 0.8) : g.fillText('🔓 UNLOCKED', W * 0.5, Hh * 0.8)); }
  }
  function scenePhotos(g, W, Hh, k) {
    g.fillStyle = '#231d36'; g.fillRect(0, 0, W, Hh);
    g.strokeStyle = 'rgba(255,255,255,.2)'; g.setLineDash([6, 6]); g.strokeRect(W * 0.3, Hh * 0.22, W * 0.4, Hh * 0.56); g.setLineDash([]);
    g.save(); g.translate(W / 2, Hh / 2); g.rotate(-Math.PI / 2); g.scale(k * 5.2, k * 5.2); C().drawCar(g, H.car.color, 19, 9.5, { wreck: H.car.wreck }); g.restore();
    drawTaps(g, W, Hh, true);
  }
  function sceneDebris(g, W, Hh, k) {
    g.fillStyle = '#1a1728'; g.fillRect(0, 0, W, Hh);
    g.strokeStyle = 'rgba(255,207,100,.6)'; g.setLineDash([16, 12]); g.beginPath(); g.moveTo(0, Hh / 2); g.lineTo(W, Hh / 2); g.stroke(); g.setLineDash([]);
    const s = H.steps[H.i] || {}, st = H.st || {};
    if (s.scene === 'debris' && s.targets) s.targets.forEach((t, i) => { if (st.got && st.got.has(i)) return; g.fillStyle = i === 3 ? 'rgba(90,60,30,.8)' : 'rgba(200,235,255,.75)'; for (let q = 0; q < 6; q++) { g.beginPath(); g.moveTo(t.x * W + Math.cos(q) * 14 * k, t.y * Hh + Math.sin(q * 2) * 9 * k); g.lineTo(t.x * W + Math.cos(q + 1) * 6 * k, t.y * Hh + Math.sin(q) * 12 * k); g.lineTo(t.x * W + Math.cos(q + 2) * 10 * k, t.y * Hh + 4); g.fill(); } });
  }
  function drawTaps(g, W, Hh, flash) {
    if (!flash) return;
    for (const [key, t0] of Object.entries(H.anim.taps)) { const age = H.t - t0; if (age < 0.25) { g.fillStyle = `rgba(255,255,255,${0.5 * (1 - age / 0.25)})`; g.fillRect(0, 0, W, Hh); } void key; }
  }

  window.TowHook = { plan, run, isOpen: () => H.open, finishQuick: () => H.open && finish(true),
    debugGoto: (i, anim) => { if (!H.open) return; H.i = i - 1; next(); Object.assign(H.anim, anim || {}); } };
})();
