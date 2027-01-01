// Cart Rush · Price Guess. See a grocery item and its size, guess its typical U.S. price. 10 items a round: items 1-3
// are pick-from-4, items 4-10 are typed on a register-style keypad. Scored by closeness (exact / 5% / 10% / 25%), with a
// streak multiplier and a speed bonus. Prices are built-in approximate typical U.S. prices: no live prices, no brands,
// no money, no server calls. Best score and best streak stay in localStorage.
(() => {
  'use strict';
  const K = window.CartRushKit; if (!K) return;
  const { $, sfx, tone, buzz, burst, confetti, popText, announce, store, reduced, rnd, shuffle, money, clamp } = K;

  // [emoji, name, size, typical price in cents] — typical U.S. supermarket prices, approximate.
  const ITEMS = [
    ['🍌', 'Bananas', '1 lb', 65], ['🍎', 'Apples', '1 lb', 189], ['🥑', 'Avocado', '1 each', 129], ['🍋', 'Lemon', '1 each', 69],
    ['🍓', 'Strawberries', '1 lb', 399], ['🫐', 'Blueberries', '1 pint', 449], ['🍇', 'Grapes', '1 lb', 299], ['🍊', 'Oranges', '1 lb', 149],
    ['🍉', 'Watermelon', '1 whole', 699], ['🍍', 'Pineapple', '1 each', 299], ['🍑', 'Peaches', '1 lb', 229], ['🥥', 'Coconut', '1 each', 299],
    ['🥔', 'Potatoes', '5 lb bag', 449], ['🧅', 'Onions', '3 lb bag', 349], ['🍅', 'Tomatoes', '1 lb', 229], ['🥕', 'Carrots', '1 lb bag', 119],
    ['🥦', 'Broccoli', '1 lb', 229], ['🥬', 'Lettuce', '1 head', 219], ['🫑', 'Bell pepper', '1 each', 129], ['🌽', 'Sweet corn', '1 ear', 69],
    ['🥒', 'Cucumber', '1 each', 89], ['🍄', 'Mushrooms', '8 oz', 249], ['🧄', 'Garlic', '1 bulb', 69],
    ['🥛', 'Milk', '1 gal', 409], ['🥚', 'Eggs', '1 dozen', 429], ['🧈', 'Butter', '1 lb', 499], ['🧀', 'Cheddar cheese', '8 oz block', 329],
    ['🍦', 'Ice cream', '1.5 qt', 549], ['🥄', 'Yogurt', '32 oz tub', 429], ['🧃', 'Orange juice', '52 oz', 449],
    ['🍞', 'Sliced bread', '20 oz loaf', 279], ['🥯', 'Bagels', '6 pack', 399], ['🫓', 'Flour tortillas', '10 count', 329],
    ['🥩', 'Ground beef', '1 lb', 599], ['🍗', 'Chicken breast', '1 lb', 429], ['🥓', 'Bacon', '12 oz', 649], ['🐟', 'Salmon fillet', '1 lb', 1099],
    ['🍤', 'Frozen shrimp', '1 lb bag', 899], ['🌭', 'Hot dogs', '8 pack', 349], ['🦃', 'Deli turkey', '1 lb', 999], ['🍕', 'Frozen pizza', '1 pizza', 649],
    ['🍝', 'Spaghetti', '1 lb box', 149], ['🍚', 'White rice', '2 lb bag', 299], ['🥣', 'Cereal', '12 oz box', 449], ['🥜', 'Peanut butter', '16 oz jar', 299],
    ['☕', 'Ground coffee', '12 oz bag', 899], ['🍵', 'Tea bags', '20 count', 349], ['🍯', 'Honey', '12 oz', 549], ['🫒', 'Olive oil', '16.9 oz', 899],
    ['🌾', 'Flour', '5 lb bag', 379], ['🧂', 'Table salt', '26 oz', 129], ['🥫', 'Canned soup', '10.5 oz can', 179], ['🫘', 'Black beans', '15 oz can', 109],
    ['🍜', 'Instant ramen', '1 pack', 50], ['🍶', 'Soy sauce', '10 oz bottle', 329],
    ['🥤', 'Soda', '12 pack cans', 799], ['💧', 'Bottled water', '24 pack', 499], ['🥔', 'Potato chips', '8 oz bag', 499], ['🍪', 'Cookies', '13 oz pack', 449],
    ['🥨', 'Pretzels', '16 oz bag', 349], ['🍿', 'Microwave popcorn', '3 pack', 399], ['🍫', 'Chocolate bar', '1.5 oz', 179],
    ['🧻', 'Paper towels', '6 rolls', 999], ['🧴', 'Dish soap', '19 oz', 349], ['🪥', 'Toothpaste', '4 oz tube', 399],
  ].map(([emoji, name, size, price]) => ({ emoji, name, size, price }));

  const ROUND = 10, CHOICE_ROUNDS = 3;
  const TIERS = [
    { id: 'exact', max: 0.01, pts: 1000, label: 'EXACT!' },
    { id: '5', max: 0.05, pts: 700, label: 'SO CLOSE!' },
    { id: '10', max: 0.10, pts: 450, label: 'NICE!' },
    { id: '25', max: 0.25, pts: 200, label: 'NOT BAD' },
    { id: 'miss', max: Infinity, pts: 0, label: 'MISS' },
  ];
  const tierOf = (guess, price) => { const pct = Math.abs(guess - price) / price; return guess === price ? TIERS[0] : TIERS.find((t) => pct <= t.max); };

  const G = { mode: 'idle', idx: 0, items: [], score: 0, shownScore: 0, streak: 0, bestStreak: 0, entry: '', choices: [], t: 0, results: [], raf: 0, last: 0 };
  const el = { num: $('g-num'), score: $('g-score'), streak: $('g-streak'), dots: $('g-dots'), card: $('g-card'), emoji: $('g-emoji'), tag: $('g-tag'), price: $('g-price'),
    name: $('g-name'), size: $('g-size'), choices: $('g-choices'), pad: $('g-pad'), display: $('g-display'), lock: $('g-lock'), input: $('g-input'), reveal: $('g-reveal'),
    stamp: $('g-stamp'), you: $('g-you'), real: $('g-real'), line: $('g-line'), pts: $('g-pts'), next: $('g-next') };

  function bests() {
    $('best-guess').textContent = store.get('guessBest', 0).toLocaleString('en-US');
    $('best-guess-streak').textContent = store.get('guessBestStreak', 0);
  }
  function start() {
    $('scr-guess').classList.remove('hidden');
    $('ov-guess-done').classList.add('hidden'); $('ov-pause2').classList.add('hidden');
    G.items = shuffle(ITEMS.slice()).slice(0, ROUND);
    G.idx = 0; G.score = 0; G.shownScore = 0; G.streak = 0; G.bestStreak = 0; G.results = [];
    el.score.textContent = '0'; renderStreak();
    el.dots.innerHTML = Array.from({ length: ROUND }, () => '<i></i>').join('');
    G.last = performance.now(); cancelAnimationFrame(G.raf); G.raf = requestAnimationFrame(loop);
    showItem();
  }
  function stop() { G.mode = 'idle'; cancelAnimationFrame(G.raf); $('scr-guess').classList.add('hidden'); $('ov-pause2').classList.add('hidden'); $('ov-guess-done').classList.add('hidden'); }

  function showItem() {
    const it = G.items[G.idx];
    G.mode = 'ask'; G.t = 0; G.entry = '';
    el.num.textContent = G.idx + 1;
    [...el.dots.children].forEach((d, i) => d.classList.toggle('cur', i === G.idx));
    el.emoji.textContent = it.emoji; el.name.textContent = it.name; el.size.textContent = it.size;
    el.price.textContent = '$?.??'; el.tag.classList.remove('win', 'flip');
    el.card.classList.remove('enter'); void el.card.offsetWidth; el.card.classList.add('enter');
    el.reveal.classList.add('hidden'); el.input.classList.remove('hidden');
    const choice = G.idx < CHOICE_ROUNDS;
    el.choices.classList.toggle('hidden', !choice); el.pad.classList.toggle('hidden', choice);
    if (choice) {
      // Decoys sit well outside 25% of the real price, so a wrong pick is a clear miss.
      const mults = shuffle([0.5, 0.62, 1.4, 1.6, 1.85, 2.2]).slice(0, 3);
      const decoy = (m) => { let c = Math.round(it.price * m); c = c >= 100 ? Math.round(c / 10) * 10 - 1 : Math.max(9, c); return c; };
      G.choices = shuffle([it.price, ...mults.map(decoy)]);
      el.choices.classList.remove('done');
      el.choices.innerHTML = G.choices.map((c, i) => `<button type="button" class="g-choice" data-c="${c}"><small>${i + 1}</small>${money(c)}</button>`).join('');
    } else renderEntry();
    announce(`Item ${G.idx + 1} of ${ROUND}: ${it.name}, ${it.size}. ${choice ? 'Pick a price, 1 to 4.' : 'Type a price.'}`);
  }
  const entryCents = () => Number(G.entry || '0');
  function renderEntry(bump) {
    el.display.textContent = money(entryCents());
    el.display.classList.toggle('empty', !G.entry);
    el.lock.disabled = !entryCents();
    if (bump && !reduced()) { el.display.classList.remove('bump'); void el.display.offsetWidth; el.display.classList.add('bump'); }
  }
  function key(k) {
    if (G.mode !== 'ask' || G.idx < CHOICE_ROUNDS) return;
    if (k === 'C') G.entry = '';
    else if (k === 'B') G.entry = G.entry.slice(0, -1);
    else if (/^\d$/.test(k)) { if (G.entry.length >= 5 || (!G.entry && k === '0')) return; G.entry += k; }
    tone(k === 'B' || k === 'C' ? 500 : 700 + 30 * Number(k || 0), 0.05, 'sine', 0.1); buzz(5);
    const b = el.pad.querySelector(`[data-k="${k}"]`); if (b) { b.classList.remove('press'); void b.offsetWidth; b.classList.add('press'); setTimeout(() => b.classList.remove('press'), 120); }
    renderEntry(true);
  }

  function submit(guess, btn) {
    if (G.mode !== 'ask' || !guess) return;
    const it = G.items[G.idx];
    const choice = G.idx < CHOICE_ROUNDS;
    const tier = choice ? (guess === it.price ? TIERS[0] : TIERS[4]) : tierOf(guess, it.price);
    const base = choice && tier.id === 'exact' ? 600 : tier.pts; // pick-from-4 is easier, so a right pick is worth less than a typed exact
    const hit = ['exact', '5', '10'].includes(tier.id);
    G.streak = hit ? G.streak + 1 : 0; G.bestStreak = Math.max(G.bestStreak, G.streak);
    const mult = hit ? 1 + 0.1 * Math.min(G.streak - 1, 10) : 1;
    const speed = base ? Math.round(clamp(1 - (G.t - 2) / 8, 0, 1) * 200 / 10) * 10 : 0; // full speed bonus within 2s, gone after 10s
    const pts = Math.round(((base + speed) * mult) / 5) * 5;
    G.score += pts;
    G.results.push({ emoji: it.emoji, name: it.name, size: it.size, price: it.price, guess, tier: tier.id, pts });
    G.mode = 'reveal';
    if (choice) {
      el.choices.classList.add('done');
      [...el.choices.children].forEach((b) => { const c = Number(b.dataset.c); if (c === it.price) b.classList.add('right'); else if (b === btn) b.classList.add('wrong'); });
    }
    sfx.click();
    const dot = el.dots.children[G.idx]; dot.classList.remove('cur'); dot.classList.add('t-' + tier.id);
    reveal(it, guess, tier, pts, speed, mult, choice);
  }

  function reveal(it, guess, tier, pts, speed, mult, choice) {
    const show = () => {
      el.input.classList.add('hidden'); el.reveal.classList.remove('hidden');
      el.stamp.className = 'g-stamp t-' + tier.id; el.stamp.textContent = choice && tier.id === 'exact' ? 'CORRECT!' : tier.label;
      const off = Math.round((Math.abs(guess - it.price) / it.price) * 100);
      el.line.textContent = tier.id === 'exact' && !choice ? `Nailed it: ${money(it.price)}` : `You said ${money(guess)} · price ${money(it.price)}` + (tier.id === 'exact' ? '' : ` · off ${off}%`);
      const parts = [`+${pts.toLocaleString('en-US')}`]; if (speed) parts.push(`⚡${speed}`); if (mult > 1) parts.push(`🔥×${mult.toFixed(1)}`);
      el.pts.textContent = parts.join('  ');
      // Closeness scale: centre = real price, edges = ±50%.
      const pos = (c) => clamp(50 + ((c - it.price) / it.price) * 100, 2, 98);
      el.real.style.left = '50%'; el.you.style.left = reduced() ? pos(guess) + '%' : '50%';
      if (!reduced()) requestAnimationFrame(() => requestAnimationFrame(() => { el.you.style.left = pos(guess) + '%'; }));
      el.next.textContent = G.idx + 1 >= ROUND ? 'See results ▸' : 'Next item ▸';
      el.next.focus({ preventScroll: true });
      renderStreak(true);
      const r = el.tag.getBoundingClientRect();
      if (tier.id === 'exact') { sfx.win(true); buzz([20, 50, 20, 50, 40]); confetti(); burst(r.left + r.width / 2, r.top + r.height / 2, 30, 1.3); el.tag.classList.add('win'); }
      else if (tier.id === '5' || tier.id === '10') { sfx.win(false); buzz([20, 40, 20]); burst(r.left + r.width / 2, r.top + r.height / 2, 18, 1); }
      else if (tier.id === '25') { tone(520, 0.2, 'triangle', 0.16); tone(660, 0.25, 'triangle', 0.14, 0, 0.1); buzz(20); }
      else { sfx.bust(); buzz([60, 40, 60]); }
      announce(`${el.stamp.textContent} ${el.line.textContent}. ${pts} points.`);
    };
    el.tag.classList.remove('flip'); void el.tag.offsetWidth;
    if (reduced()) { el.price.textContent = money(it.price); show(); return; }
    el.tag.classList.add('flip');
    // Register-style count-up to the real price with ticks.
    const dur = 850, t0 = performance.now(); let lastTick = 0;
    const step = (now) => {
      if (G.mode !== 'reveal' && G.mode !== 'paused') return;
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.price.textContent = money(Math.round(it.price * e));
      if (now - lastTick > 70 && k < 1) { lastTick = now; tone(1200 + 400 * e, 0.025, 'square', 0.04); }
      if (k < 1) requestAnimationFrame(step); else show();
    };
    requestAnimationFrame(step);
  }
  function next() {
    if (G.mode !== 'reveal') return;
    sfx.click();
    G.idx += 1;
    if (G.idx >= ROUND) finish(); else showItem();
  }
  function finish() {
    G.mode = 'done';
    const best = store.get('guessBest', 0), isBest = G.score > best;
    if (isBest) store.set('guessBest', G.score);
    store.set('guessBestStreak', Math.max(store.get('guessBestStreak', 0), G.bestStreak));
    const c = (id) => G.results.filter((r) => r.tier === id).length;
    const close = c('exact') + c('5') + c('10');
    $('gd-badge').textContent = close >= 8 ? '🏆' : close >= 5 ? '🛍️' : '🧾';
    $('gd-title').textContent = close >= 8 ? 'Price pro!' : close >= 5 ? 'Sharp shopper!' : 'Keep shopping!';
    $('gd-best').classList.toggle('hidden', !isBest);
    $('gd-score').textContent = G.score.toLocaleString('en-US');
    $('gd-break').innerHTML = [['🎯 Exact', c('exact')], ['Within 5%', c('5')], ['Within 10%', c('10')], ['Within 25%', c('25')], ['Misses', c('miss')], ['🔥 Best streak', G.bestStreak],
      ['Best score', Math.max(best, G.score).toLocaleString('en-US'), 'total']].map(([k, v, cls]) => `<li class="${cls || ''}"><span>${k}</span><b>${v}</b></li>`).join('');
    $('gd-recap').innerHTML = G.results.map((r) => `<li class="t-${r.tier}"><span>${r.emoji}</span><span>${r.name}</span><b>${money(r.guess)} / ${money(r.price)}</b><i>${r.tier === 'exact' ? 'EXACT' : r.tier === 'miss' ? 'MISS' : r.tier + '%'}</i></li>`).join('');
    $('ov-guess-done').classList.remove('hidden');
    $('gd-again').focus({ preventScroll: true });
    if (isBest) { confetti(); sfx.win(true); } else sfx.win(false);
    announce(`Round over. Score ${G.score}.`);
  }
  function renderStreak(b) {
    el.streak.innerHTML = `🔥 <b>${G.streak}</b>`;
    el.streak.classList.toggle('hot', G.streak >= 3);
    if (b && G.streak > 0) { el.streak.classList.remove('bump'); void el.streak.offsetWidth; el.streak.classList.add('bump'); }
  }
  function pause() { if (G.mode !== 'ask' && G.mode !== 'reveal') return; G.prev = G.mode; G.mode = 'paused'; $('p2-line').textContent = 'The shelves will wait for you.'; $('ov-pause2').classList.remove('hidden'); }
  function resume() { if (G.mode !== 'paused') return; G.mode = G.prev; $('ov-pause2').classList.add('hidden'); G.last = performance.now(); }
  function loop(now) {
    const dt = Math.min(0.05, (now - G.last) / 1000); G.last = now;
    if (G.mode === 'ask') G.t += dt;
    if (G.shownScore !== G.score) {
      const d = G.score - G.shownScore, s = Math.sign(d) * Math.max(1, Math.abs(d) * Math.min(1, dt * 6));
      G.shownScore = Math.abs(s) >= Math.abs(d) || reduced() ? G.score : Math.round(G.shownScore + s);
      el.score.textContent = G.shownScore.toLocaleString('en-US');
    }
    G.raf = requestAnimationFrame(loop);
  }

  // ---------- Input ----------
  el.choices.addEventListener('click', (e) => { const b = e.target.closest('.g-choice'); if (b) submit(Number(b.dataset.c), b); });
  $('g-keys').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) key(b.dataset.k); });
  el.lock.addEventListener('click', () => submit(entryCents()));
  el.next.addEventListener('click', next);
  $('g-pause').addEventListener('click', () => (G.mode === 'paused' ? resume() : pause()));
  $('gd-again').addEventListener('click', () => { sfx.click(); start(); });
  document.addEventListener('keydown', (e) => {
    if (document.body.dataset.game !== 'guess' || G.mode === 'idle' || G.mode === 'done') return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { G.mode === 'paused' ? resume() : pause(); return; }
    if (G.mode === 'ask') {
      if (G.idx < CHOICE_ROUNDS && /^[1-4]$/.test(e.key)) { const b = el.choices.children[Number(e.key) - 1]; submit(Number(b.dataset.c), b); }
      else if (G.idx >= CHOICE_ROUNDS) {
        if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('B'); else if (e.key === 'Delete') key('C');
        else if (e.key === 'Enter' && entryCents()) { e.preventDefault(); submit(entryCents()); }
      }
    } else if (G.mode === 'reveal' && (e.key === 'Enter' || e.key === ' ') && !(e.target.closest && e.target.closest('button'))) { e.preventDefault(); next(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && document.body.dataset.game === 'guess') pause(); });
  // Shared pause sheet routes to whichever extra mode is running.
  $('p2-resume').addEventListener('click', () => { if (document.body.dataset.game === 'guess') resume(); });
  $('p2-restart').addEventListener('click', () => { if (document.body.dataset.game === 'guess') { $('ov-pause2').classList.add('hidden'); start(); } });

  K.register('guess', {
    start, stop, bests,
    state: () => ({ mode: G.mode, idx: G.idx, score: G.score, streak: G.streak, bestStreak: G.bestStreak, entry: entryCents(), choice: G.idx < CHOICE_ROUNDS,
      choices: G.choices.slice(), item: G.items[G.idx] ? { ...G.items[G.idx] } : null, results: G.results.map((r) => ({ ...r })), itemCount: ITEMS.length }),
  });
})();
