// Pocket Pals mini-games (Treat Catch, Bubble Pop, Peekaboo) and trick training. Rewards are pretend in-game coins,
// joy and growth for the pet. Nothing here talks to the server.
(() => {
  'use strict';
  const G = window.PetGame;
  const $ = (id) => document.getElementById(id);
  const ov = $('ov-game'), arena = $('arena');
  const rand = (a, b) => a + Math.random() * (b - a);
  let run = null; // the running game

  function open(title) {
    ov.classList.remove('hidden'); $('game-result').classList.add('hidden');
    $('game-title').textContent = title; $('game-score').textContent = '0'; arena.innerHTML = ''; arena.onpointerdown = arena.onpointermove = null;
  }
  function close() { stop(); ov.classList.add('hidden'); arena.innerHTML = ''; G.render(); }
  function stop() { if (run) { cancelAnimationFrame(run.raf); clearTimeout(run.to); run.stopped = true; } document.removeEventListener('keydown', keyDown); document.removeEventListener('keyup', keyUp); }
  $('game-quit').addEventListener('click', () => { G.sfx.click(); close(); });
  $('gr-done').addEventListener('click', () => { G.sfx.click(); close(); });
  $('gr-again').addEventListener('click', () => { G.sfx.click(); const k = run && run.kind, t = run && run.trick; if (k === 'train') train(t); else start(k); });
  const keys = {};
  function keyDown(e) { keys[e.key] = true; if (run && run.onKey) run.onKey(e); }
  function keyUp(e) { keys[e.key] = false; }
  function setScore(n) { run.score = Math.max(0, n); $('game-score').textContent = run.score; }
  function floatText(txt, x, y, col = '#fff') {
    const s = document.createElement('div'); s.className = 'g-msg'; s.textContent = txt;
    Object.assign(s.style, { top: 'auto', left: (x - 60) + 'px', width: '120px', transform: `translateY(${y}px)`, color: col, fontSize: '16px', transition: 'transform .7s, opacity .7s' });
    arena.appendChild(s); requestAnimationFrame(() => { s.style.transform = `translateY(${y - 40}px)`; s.style.opacity = '0'; }); setTimeout(() => s.remove(), 750);
  }

  function finish(title, line, rewards) {
    stop();
    const p = G.pet();
    $('gr-badge').textContent = rewards.badge || '🎉'; $('gr-title').textContent = title; $('gr-line').textContent = line;
    $('gr-rewards').innerHTML = [rewards.coins ? `🪙 +${rewards.coins}` : '', rewards.happy ? `💖 +${rewards.happy} joy` : '', rewards.xp ? `🎓 +${rewards.xp} xp` : '', rewards.energy ? `⚡ ${rewards.energy} energy` : ''].filter(Boolean).map((t) => `<span>${t}</span>`).join('');
    $('game-result').classList.remove('hidden');
    $('gr-again').textContent = run.kind === 'train' ? 'Train again' : 'Play again';
    const tired = p && p.energy + (rewards.energy || 0) < (run.kind === 'train' ? 15 : 10);
    $('gr-again').disabled = !!tired;
    if (p) G.reward(p, { coins: rewards.coins, happy: rewards.happy, energy: rewards.energy, growth: rewards.growth, kind: run.kind === 'train' ? 'train' : 'play' });
    G.sfx.level(); G.haptic([20, 40, 20]);
  }
  function playRewards(score, maxish) {
    const k = Math.min(1, score / maxish);
    return { coins: Math.max(2, Math.round(4 + k * 26)), happy: Math.round(10 + k * 16), energy: -8, growth: 6 };
  }
  function timer(seconds, onEnd) {
    run.t0 = performance.now(); run.len = seconds * 1000;
    const tick = () => {
      if (run.stopped) return;
      const left = Math.max(0, run.len - (performance.now() - run.t0));
      $('game-time').textContent = Math.ceil(left / 1000) + 's';
      run.left = left;
      if (left <= 0) return onEnd();
      run.to = setTimeout(tick, 200);
    };
    tick();
  }

  // ---------- Treat Catch ----------
  function catchGame() {
    const p = G.pet();
    open('🍓 Treat Catch');
    const W = arena.clientWidth, H = arena.clientHeight;
    const c = document.createElement('div'); c.className = 'catcher'; c.innerHTML = G.Art.svg(p, { mood: 'ecstatic' }); arena.appendChild(c);
    const cw = 86;
    run = { kind: 'catch', score: 0, x: W / 2, items: [], spawn: 0, last: performance.now(), W, H, caught: 0 };
    const place = () => { c.style.transform = `translate(${run.x - cw / 2}px, ${H - cw - 6}px)`; };
    place();
    const goods = ['🍓', '🍪', '🦴', '🐟', '🥕', '🍎', '🧁'];
    arena.onpointerdown = arena.onpointermove = (e) => { const r = arena.getBoundingClientRect(); run.x = Math.max(cw / 2, Math.min(W - cw / 2, e.clientX - r.left)); place(); };
    document.addEventListener('keydown', keyDown); document.addEventListener('keyup', keyUp);
    const loop = (now) => {
      if (run.stopped) return;
      const dt = Math.min(0.05, (now - run.last) / 1000); run.last = now;
      const prog = 1 - (run.left ?? run.len) / run.len;
      if (keys.ArrowLeft || keys.a) { run.x = Math.max(cw / 2, run.x - 420 * dt); place(); }
      if (keys.ArrowRight || keys.d) { run.x = Math.min(W - cw / 2, run.x + 420 * dt); place(); }
      run.spawn -= dt;
      if (run.spawn <= 0) {
        run.spawn = 0.62 - prog * 0.3;
        const r = Math.random(); const kind = r < 0.14 ? 'bad' : r < 0.22 ? 'gold' : 'good';
        const el = document.createElement('div'); el.className = 'faller'; el.textContent = kind === 'bad' ? '🌶️' : kind === 'gold' ? '⭐' : goods[Math.floor(Math.random() * goods.length)];
        arena.appendChild(el); run.items.push({ el, kind, x: rand(20, W - 50), y: -40, v: rand(150, 210) + prog * 140 });
      }
      for (const it of run.items) {
        it.y += it.v * dt; it.el.style.transform = `translate(${it.x}px, ${it.y}px)`;
        const cx = it.x + 15, cy = it.y + 15;
        if (!it.done && cy > H - cw + 4 && cy < H - 20 && Math.abs(cx - run.x) < cw / 2) {
          it.done = true; it.el.remove();
          if (it.kind === 'bad') { setScore(run.score - 15); G.sfx.bad(); G.haptic(40); floatText('-15 🔥', cx, H - cw - 20, '#ff5a7a'); c.classList.remove('shake'); void c.offsetWidth; }
          else { const pts = it.kind === 'gold' ? 30 : 10; run.caught++; setScore(run.score + pts); G.sfx.pop(); G.haptic(8); floatText('+' + pts, cx, H - cw - 20, it.kind === 'gold' ? '#ffcf64' : '#5cf2b0'); }
        } else if (!it.done && it.y > H) { it.done = true; it.el.remove(); }
      }
      run.items = run.items.filter((i) => !i.done);
      run.raf = requestAnimationFrame(loop);
    };
    run.raf = requestAnimationFrame(loop);
    timer(20, () => { const r = playRewards(run.score, 300); finish(run.score >= 200 ? 'Treat champion!' : 'Yum, nice catching!', `${p.name} caught ${run.caught} treats for ${run.score} points.`, r); });
  }

  // ---------- Bubble Pop ----------
  function bubbles() {
    const p = G.pet();
    open('🫧 Bubble Pop');
    const W = arena.clientWidth, H = arena.clientHeight;
    run = { kind: 'bubbles', score: 0, items: [], spawn: 0, last: performance.now(), popped: 0 };
    const inner = ['💖', '🐟', '⭐', '🍬', '🎵', '🦴'];
    arena.onpointerdown = (e) => {
      const b = e.target.closest('.bub'); if (!b) return;
      const it = run.items.find((i) => i.el === b); if (!it || it.done) return;
      it.done = true; run.popped++;
      const pts = it.gold ? 25 : 5; setScore(run.score + pts);
      b.style.setProperty('--tf', b.style.transform); b.classList.add('pop'); setTimeout(() => b.remove(), 260);
      G.sfx.pop(); G.haptic(6); floatText('+' + pts, it.x + 31, it.y, it.gold ? '#ffcf64' : '#57d8ff');
    };
    const loop = (now) => {
      if (run.stopped) return;
      const dt = Math.min(0.05, (now - run.last) / 1000); run.last = now;
      const prog = 1 - (run.left ?? run.len) / run.len;
      run.spawn -= dt;
      if (run.spawn <= 0) {
        run.spawn = 0.42 - prog * 0.18;
        const gold = Math.random() < 0.1;
        const el = document.createElement('button'); el.className = 'bub' + (gold ? ' gold' : ''); el.setAttribute('aria-label', gold ? 'Golden bubble' : 'Bubble'); el.textContent = gold ? '🌟' : inner[Math.floor(Math.random() * inner.length)];
        arena.appendChild(el); run.items.push({ el, gold, x: rand(6, W - 70), y: H + 10, v: rand(110, 170) + prog * 110, ph: rand(0, 6), x0: 0 });
      }
      for (const it of run.items) {
        if (it.done) continue;
        it.y -= it.v * dt; it.ph += dt * 2.4; const x = it.x + Math.sin(it.ph) * 14;
        it.el.style.transform = `translate(${x}px, ${it.y}px)`; it.cx = x;
        if (it.y < -70) { it.done = true; it.el.remove(); }
      }
      run.items = run.items.filter((i) => !i.done || i.el.isConnected);
      run.raf = requestAnimationFrame(loop);
    };
    run.raf = requestAnimationFrame(loop);
    timer(20, () => { const r = playRewards(run.score, 220); finish(run.score >= 150 ? 'Bubble master!' : 'Pop pop pop!', `You popped ${run.popped} bubbles with ${p.name}: ${run.score} points.`, r); });
  }

  // ---------- Peekaboo (find the pet under the box) ----------
  function peek() {
    const p = G.pet();
    open('🎁 Peekaboo');
    const W = arena.clientWidth;
    arena.innerHTML = `<div class="cups">${[0, 1, 2].map((i) => `<div class="cup" data-cup="${i}"><div class="c-pet">${i === 1 ? G.Art.svg(p, { mood: 'ecstatic' }) : ''}</div><div class="c-box">?</div></div>`).join('')}</div><div class="g-msg" id="pk-msg">Watch ${G.esc(p.name)}…</div>`;
    const cups = [...arena.querySelectorAll('.cup')];
    const cupW = Math.min(W * 0.28, 120);
    const slotX = (s) => W / 2 + (s - 1) * Math.min(W * 0.31, 150) - cupW / 2;
    run = { kind: 'peek', score: 0, round: 0, rounds: 5, pos: [0, 1, 2], hidden: 1, busy: true, correct: 0 };
    const place = () => cups.forEach((c, i) => { c.style.left = '0'; c.style.transform = `translateX(${slotX(run.pos[i])}px)`; });
    place();
    $('game-time').textContent = '1/5';
    const sleep = (ms) => new Promise((r) => { run.to = setTimeout(r, ms); });
    async function round() {
      if (run.stopped) return;
      run.round++; run.busy = true; $('game-time').textContent = `${run.round}/${run.rounds}`;
      const pm = $('pk-msg'); pm.textContent = `Round ${run.round}: watch ${p.name}!`;
      cups.forEach((c) => { c.classList.remove('pickable'); c.querySelector('.c-pet').innerHTML = ''; });
      cups[run.hidden].querySelector('.c-pet').innerHTML = G.Art.svg(p, { mood: 'ecstatic' });
      cups[run.hidden].classList.add('lift'); G.sfx.chirp();
      await sleep(900); if (run.stopped) return;
      cups[run.hidden].classList.remove('lift');
      await sleep(350);
      const swaps = 3 + run.round, dur = Math.max(200, 460 - run.round * 55);
      cups.forEach((c) => { c.style.transitionDuration = dur + 'ms'; });
      for (let k = 0; k < swaps; k++) {
        if (run.stopped) return;
        const a = Math.floor(Math.random() * 3); let b = Math.floor(Math.random() * 2); if (b >= a) b++;
        const ia = run.pos.indexOf(a), ib = run.pos.indexOf(b); run.pos[ia] = b; run.pos[ib] = a;
        place(); G.sfx.click(); await sleep(dur + 60);
      }
      await sleep(120); if (run.stopped) return; // let the last slide settle
      pm.textContent = `Where is ${p.name}?`;
      cups.forEach((c) => c.classList.add('pickable')); run.busy = false;
    }
    arena.onpointerdown = async (e) => {
      const c = e.target.closest('.cup'); if (!c || run.busy || run.stopped) return;
      run.busy = true; const i = +c.dataset.cup; cups.forEach((x) => x.classList.remove('pickable'));
      const pm = $('pk-msg');
      if (i === run.hidden) { run.correct++; setScore(run.score + 20 + run.round * 4); c.classList.add('lift'); pm.textContent = 'Found me! 🎉'; G.sfx.happy(); G.haptic([10, 30, 10]); }
      else { c.classList.add('lift'); cups[run.hidden].classList.add('lift'); pm.textContent = `Nope! ${p.name} was over here.`; G.sfx.bad(); }
      await sleep(1100); if (run.stopped) return;
      cups.forEach((x) => x.classList.remove('lift'));
      if (run.round >= run.rounds) { const r = playRewards(run.score, 190); r.badge = run.correct >= 4 ? '🕵️' : '🎁'; return finish(run.correct === 5 ? 'Eagle eyes!' : 'Peekaboo!', `You found ${p.name} ${run.correct} of 5 times.`, r); }
      await sleep(250); round();
    };
    run.pick = (i) => arena.onpointerdown({ target: cups[i] });
    round();
  }

  // ---------- Training ----------
  function train(trick) {
    const p = G.pet(); if (!p || !trick) return;
    open(`🎓 ${trick.name}`);
    const lv = G.skillLevel(p.skills[trick.id] || 0);
    const zw = Math.max(10, 26 - lv * 3), zx = rand(12, 88 - zw);
    arena.innerHTML = `<div class="train"><div class="t-pet"><div class="pet" id="t-pet">${G.Art.svg(p, { mood: 'happy' })}</div></div>
      <div class="t-dots" id="t-dots"><i></i><i></i><i></i></div>
      <div class="t-meter" aria-hidden="true"><div class="t-zone" style="left:${zx}%;width:${zw}%"></div><div class="t-mark" id="t-mark"></div></div>
      <button class="big-btn t-tap" id="t-tap">Tap! (Space)</button><p class="muted">Tap when the marker is in the green zone.</p></div>`;
    run = { kind: 'train', trick, score: 0, tries: 0, hits: 0, pos: 0, dir: 1, speed: 60 + lv * 14, zone: [zx, zx + zw], last: performance.now(), lock: false };
    $('game-time').textContent = '3 tries';
    const mark = $('t-mark');
    const loop = (now) => {
      if (run.stopped) return;
      const dt = Math.min(0.05, (now - run.last) / 1000); run.last = now;
      if (!run.lock) { run.pos += run.dir * run.speed * dt; if (run.pos >= 100) { run.pos = 100; run.dir = -1; } if (run.pos <= 0) { run.pos = 0; run.dir = 1; } mark.style.left = run.pos + '%'; }
      run.raf = requestAnimationFrame(loop);
    };
    run.raf = requestAnimationFrame(loop);
    const tap = () => {
      if (run.lock || run.stopped || run.tries >= 3) return;
      run.lock = true; const hit = run.pos >= run.zone[0] - 1 && run.pos <= run.zone[1] + 1;
      const dot = $('t-dots').children[run.tries]; run.tries++;
      if (hit) { run.hits++; dot.classList.add('ok'); setScore(run.score + 10); G.sfx.happy(); G.haptic(12); const el = $('t-pet'); el.innerHTML = G.Art.svg(p, { mood: 'ecstatic' }); G.petAnim(trick.anim, el); }
      else { dot.classList.add('miss'); G.sfx.bad(); const el = $('t-pet'); el.innerHTML = G.Art.svg(p, { mood: 'meh' }); G.petAnim('shake', el); }
      $('game-time').textContent = `${3 - run.tries} left`;
      run.to = setTimeout(() => {
        if (run.stopped) return;
        if (run.tries >= 3) return endTrain();
        run.lock = false; run.speed += 6;
      }, 900);
    };
    $('t-tap').addEventListener('click', tap);
    arena.onpointerdown = (e) => { if (e.target.closest('#t-tap')) return; tap(); };
    run.onKey = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); tap(); } };
    document.addEventListener('keydown', keyDown);
    run.tap = tap;
    function endTrain() {
      const before = G.skillLevel(p.skills[trick.id] || 0);
      const xp = run.hits * 8 + (run.hits === 3 ? 6 : 0);
      p.skills[trick.id] = (p.skills[trick.id] || 0) + xp;
      const after = G.skillLevel(p.skills[trick.id]);
      const coins = run.hits * 2 + (run.hits === 3 ? 3 : 0);
      const title = after > before ? `${trick.name} ★${after}!` : run.hits === 3 ? 'Perfect lesson!' : run.hits ? 'Good practice!' : 'Keep trying!';
      finish(title, after > before ? `${p.name} leveled up ${trick.name}! ${after >= 5 ? 'Mastered!' : ''}` : `${run.hits}/3 in the zone.`, { coins, happy: 4 + run.hits * 2, energy: -10, growth: 2 + run.hits * 2, xp, badge: after > before ? '🎓' : run.hits ? '⭐' : '💪' });
      if (after > before) setTimeout(() => G.toast(`🎓 ${p.name} learned ${trick.name} ★${after}`, 'gold'), 300);
    }
  }

  function start(kind) {
    const p = G.pet(); if (!p) return;
    if (p.asleep || p.sick || p.energy < 10) { G.toast(p.asleep ? 'Shh, sleeping.' : p.sick ? 'Too sick to play. Vet first!' : 'Too tired to play.'); return; }
    if (kind === 'catch') catchGame(); else if (kind === 'bubbles') bubbles(); else if (kind === 'peek') peek();
  }

  window.PetPlay = {
    start, train,
    state: () => run && { kind: run.kind, score: run.score, tries: run.tries, hits: run.hits, pos: run.pos, zone: run.zone, round: run.round, hidden: run.hidden, busy: run.busy, pos3: run.pos && Array.isArray(run.pos) ? [...run.pos] : null, left: run.left, x: run.x },
    pick: (i) => run && run.pick && run.pick(i),
    tap: () => run && run.tap && run.tap(),
    endNow: () => { if (run && run.len) run.len = 0; },
  };
})();
