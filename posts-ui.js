// Pass or Cash: shared post cards for player pages and the public feed (photos, videos, locked posts,
// like / dislike, delete, report). Media for locked posts is only ever served by the server to the owner
// and the friends they picked; this file just shows the placeholder.
window.POC = window.POC || {};
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  POC.esc = POC.esc || esc;
  // ----- Celebration effects (reels: heart burst, token coins, confetti, big toast). Transform/opacity only, so they
  // stay cheap on phones; skipped entirely when the visitor prefers reduced motion. -----
  const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function fxCss() {
    if (document.getElementById('poc-fx-css')) return;
    const st = document.createElement('style'); st.id = 'poc-fx-css';
    st.textContent = `.poc-fx{position:fixed;pointer-events:none;z-index:120;will-change:transform,opacity}
      .poc-heart{font-size:96px;filter:drop-shadow(0 0 18px #ff6fb5) drop-shadow(0 0 40px rgba(255,111,181,.6));animation:pocHeart .9s cubic-bezier(.34,1.56,.64,1) forwards}
      @keyframes pocHeart{0%{transform:translate(-50%,-50%) scale(.2) rotate(-12deg);opacity:0}25%{transform:translate(-50%,-50%) scale(1.15) rotate(6deg);opacity:1}60%{transform:translate(-50%,-50%) scale(1) rotate(0);opacity:1}100%{transform:translate(-50%,-130%) scale(.9);opacity:0}}
      .poc-spark{width:10px;height:10px;border-radius:9999px;background:#ff6fb5;box-shadow:0 0 12px #ff6fb5;animation:pocSpark .7s ease-out forwards}
      @keyframes pocSpark{from{transform:translate(-50%,-50%);opacity:1}to{transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy))) scale(.3);opacity:0}}
      .poc-coin{width:30px;height:30px;border-radius:9999px;display:grid;place-items:center;font-size:15px;font-weight:900;color:#5b3a00;
        background:radial-gradient(circle at 35% 30%,#fff3b0,#ffcf64 45%,#e59a12);box-shadow:0 0 14px rgba(255,207,100,.9),inset 0 -2px 0 rgba(0,0,0,.2);
        animation:pocCoin 1.1s cubic-bezier(.2,.8,.3,1) forwards}
      @keyframes pocCoin{0%{transform:translate(-50%,-50%) scale(.4);opacity:0}15%{opacity:1}100%{transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy))) rotate(var(--r)) scale(1);opacity:0}}
      .poc-confetti{width:9px;height:14px;border-radius:2px;animation:pocConf var(--t) cubic-bezier(.15,.7,.35,1) forwards}
      @keyframes pocConf{0%{transform:translate(0,0) rotate(0);opacity:1}100%{transform:translate(var(--dx),var(--dy)) rotate(var(--r));opacity:0}}
      .poc-cheer{position:fixed;left:50%;top:22%;z-index:121;transform:translate(-50%,-50%);padding:14px 26px;border-radius:9999px;font-weight:900;font-size:22px;color:#241438;
        background:linear-gradient(100deg,#ff6fb5,#ffcf64 55%,#57d8ff);box-shadow:0 0 30px rgba(255,111,181,.65),0 0 60px rgba(87,216,255,.35);pointer-events:none;
        animation:pocCheer 2.4s cubic-bezier(.34,1.56,.64,1) forwards;white-space:nowrap}
      @keyframes pocCheer{0%{transform:translate(-50%,-50%) scale(.3);opacity:0}15%{transform:translate(-50%,-50%) scale(1.08);opacity:1}25%{transform:translate(-50%,-50%) scale(1)}80%{opacity:1}100%{transform:translate(-50%,-90%) scale(.95);opacity:0}}
      @media (prefers-reduced-motion: reduce){.poc-cheer{animation:none;opacity:1}}`;
    document.head.appendChild(st);
  }
  const spawn = (cls, x, y, html, vars) => {
    const el = document.createElement('div'); el.className = 'poc-fx ' + cls; el.style.left = x + 'px'; el.style.top = y + 'px';
    if (html) el.innerHTML = html;
    for (const [k, v] of Object.entries(vars || {})) el.style.setProperty(k, v);
    document.body.appendChild(el); el.addEventListener('animationend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 3000);
    return el;
  };
  POC.fx = {
    reduced,
    heart(x, y) {
      if (reduced()) return; fxCss();
      spawn('poc-heart', x, y, '💖');
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; spawn('poc-spark', x, y, '', { '--dx': Math.cos(a) * 80 + 'px', '--dy': Math.sin(a) * 80 + 'px' }); }
    },
    coins(x, y, n = 12) {
      if (reduced()) return; fxCss();
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, d = 90 + Math.random() * 120;
        spawn('poc-coin', x, y, '¢', { '--dx': Math.cos(a) * d + 'px', '--dy': Math.sin(a) * d + 'px', '--r': (Math.random() * 720 - 360) + 'deg', 'animation-delay': (i * 25) + 'ms' });
      }
    },
    confetti(n = 70) {
      if (reduced()) return; fxCss();
      const colors = ['#ff6fb5', '#57d8ff', '#ffcf64', '#a78bfa', '#72e6a5', '#ffffff'];
      const w = innerWidth;
      for (let i = 0; i < n; i++) {
        const el = spawn('poc-confetti', w / 2 + (Math.random() - 0.5) * 80, innerHeight * 0.35, '', {
          '--dx': (Math.random() - 0.5) * w * 0.9 + 'px', '--dy': (Math.random() * 0.6 + 0.2) * innerHeight + 'px',
          '--r': (Math.random() * 900 - 450) + 'deg', '--t': (1.2 + Math.random() * 1.1) + 's' });
        el.style.background = colors[i % colors.length];
      }
    },
    cheer(text) {
      fxCss();
      const el = document.createElement('div'); el.className = 'poc-cheer'; el.setAttribute('role', 'status'); el.textContent = text;
      document.body.appendChild(el); setTimeout(() => el.remove(), reduced() ? 2200 : 2500);
    },
    // Count a number up/down to its new value (and bump the element); instant with reduced motion.
    count(el, to, fmt = String) {
      if (!el) return;
      const from = Number(el.dataset.v ?? to) || 0; el.dataset.v = to;
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
      if (reduced() || from === to) { el.textContent = fmt(to); return; }
      const t0 = performance.now(), dur = 450;
      const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(Math.round(from + (to - from) * e)); if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
  };
  POC.fmtTokens = (n) => { n = Number(n) || 0; return Number.isInteger(n) ? String(n) : n.toFixed(1); };

  // The poster's key with a Copy button (after posting, and on their own key-locked posts).
  POC.showPostKey = (el, key, extra = '') => {
    el.innerHTML = `<p class="font-semibold">🔑 Key for this post</p>
      <div class="flex items-center gap-2 mt-1"><code class="key-text font-mono text-lg tracking-wider bg-dark-900 rounded-lg px-3 py-1 select-all">${esc(key)}</code>
      <button type="button" class="key-copy text-xs px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-semibold">Copy</button></div>
      <p class="text-xs text-slate-400 mt-1">Share it with the people you want to see this post. ${extra}</p>`;
    el.classList.remove('hidden');
    el.querySelector('.key-copy').addEventListener('click', async (e) => {
      try { await navigator.clipboard.writeText(key); e.target.textContent = 'Copied ✓'; }
      catch { const r = document.createRange(); r.selectNodeContents(el.querySelector('.key-text')); getSelection().removeAllRanges(); getSelection().addRange(r); e.target.textContent = 'Press Ctrl+C'; }
    });
  };

  const what = (p) => (p.kind === 'video' ? 'video' : p.kind === 'reel' ? 'reel' : p.kind === 'music' ? 'song' : 'photo');
  const views = (n) => `${Number(n) || 0} ${n === 1 ? 'view' : 'views'}`;
  // Music: cover art (or a 🎵 tile), title and an audio player.
  function musicHtml(p) {
    return `<div class="bg-dark-900 p-4 space-y-3">
      <div class="flex items-center gap-3">${p.cover ? `<img src="${esc(p.cover)}" alt="" loading="lazy" class="w-20 h-20 rounded-xl object-cover shrink-0">` : '<div class="w-20 h-20 rounded-xl bg-gradient-to-br from-fuchsia-600 to-indigo-700 grid place-items-center text-4xl shrink-0">🎵</div>'}
      <div class="min-w-0"><p class="text-xs uppercase tracking-wider text-fuchsia-300">Music</p><p class="font-bold truncate">${esc(p.title || 'Untitled')}</p><p class="text-xs text-slate-400 truncate">$${esc(p.author.username)}</p></div></div>
      <audio src="${p.media}" controls preload="none" class="w-full" aria-label="${esc(p.title || 'Song')}"></audio></div>`;
  }
  // Paid and locked: blurred preview (or cover art) with the price and an Unlock button. The media itself never loads.
  function payLockedHtml(p) {
    const img = p.kind === 'music' ? p.cover : p.preview;
    const bg = img ? `<img src="${esc(img)}" alt="" aria-hidden="true" class="absolute inset-0 w-full h-full object-cover ${p.kind === 'music' ? 'opacity-60 blur-sm' : 'blur-2xl scale-110'}">`
      : '<div class="absolute inset-0 bg-gradient-to-br from-fuchsia-700/60 via-indigo-800/60 to-dark-900"></div>';
    return `<div class="relative aspect-square overflow-hidden bg-dark-900 grid place-items-center text-center">${bg}
      <div class="relative z-10 p-6 space-y-2 bg-dark-900/60 rounded-2xl backdrop-blur-sm m-4">
        <div class="text-4xl">${p.kind === 'music' ? '🎵' : '🔒'}</div>
        ${p.kind === 'music' ? `<p class="font-bold">${esc(p.title || 'Untitled')}</p>` : ''}
        <p class="text-sm text-slate-200">Unlock this ${what(p)} for <b>${p.price} tokens</b></p>
        ${p.salesPaused ? '<p class="text-xs text-amber-300">Sales are paused right now.</p>'
          : `<button type="button" data-buy class="match-btn font-semibold px-5 py-2 rounded-lg">Unlock · ${p.price} tokens</button>`}
        <p class="buy-err text-xs text-rose-300"></p>
        <p class="text-[11px] text-slate-400">Yours for good once unlocked.</p></div></div>`;
  }

  function mediaHtml(p) {
    if (p.locked && p.payLocked) return payLockedHtml(p);
    if (p.locked && p.visibility === 'key') {
      return `<div class="aspect-square grid place-items-center bg-dark-900 text-center p-6">
        <form data-unlock class="w-full max-w-[240px] space-y-2"><div class="text-5xl">🔑</div><p class="font-bold">Locked with a key</p>
        <p class="text-xs text-slate-400">Got the key from $${esc(p.author.username)}? Enter it to see this ${what(p)}.</p>
        <input name="key" maxlength="24" autocomplete="off" spellcheck="false" placeholder="ABCD-2345" aria-label="Key" class="w-full bg-dark-800 border border-dark-700 rounded-lg px-3 py-2 text-center font-mono tracking-wider uppercase">
        <button class="w-full match-btn font-semibold py-2 rounded-lg">Enter key</button>
        <p class="unlock-err text-xs text-rose-300"></p></form></div>`;
    }
    if (p.locked) {
      return `<div class="aspect-square grid place-items-center bg-dark-900 text-center p-6">
        <div><div class="text-5xl mb-2">🔒</div><p class="font-bold">Locked</p>
        <p class="text-xs text-slate-400 mt-1">Only friends $${esc(p.author.username)} picked can see this ${what(p)}.</p></div></div>`;
    }
    if (p.kind === 'music') return musicHtml(p);
    // Reel: a vertical thumbnail that opens the full-screen player (/reels?r=ID).
    if (p.kind === 'reel') {
      return `<a href="/reels?r=${p.id}" class="block relative bg-black" aria-label="Watch this reel">
        <video src="${p.media}#t=0.1" muted playsinline preload="metadata" class="w-full aspect-[9/16] object-cover pointer-events-none"></video>
        <span class="absolute top-2 left-2 text-[11px] font-bold px-2 py-0.5 rounded-full bg-black/60">🎬 Reel</span>
        <span class="absolute bottom-2 left-2 text-xs font-semibold px-2 py-0.5 rounded-full bg-black/60">▶ ${views(p.views)}</span></a>`;
    }
    if (p.kind === 'photo') return `<img src="${p.media}" alt="${esc(p.caption || 'Photo')}" loading="lazy" class="w-full aspect-square object-cover bg-black">`;
    return `<video src="${p.media}" controls playsinline preload="metadata" class="w-full aspect-[9/12] object-cover bg-black"></video>`;
  }

  POC.postCard = (p, { showAuthor = false } = {}) => {
    const active = 'bg-indigo-600 text-white', idle = 'bg-dark-700 hover:bg-dark-600';
    const reactions = p.locked || p.paid || p.visibility !== 'public' ? '' : `
      <div class="flex items-center gap-2">
        <button data-react="like" ${p.canReact ? '' : 'disabled'} title="${p.canReact ? 'Like: gives the poster half a token' : 'Likes'}"
          class="px-3 py-1 rounded-lg text-sm ${p.myReaction === 'like' ? active : idle} disabled:opacity-70 disabled:cursor-default">👍 <span>${p.likes || 0}</span></button>
        <button data-react="dislike" ${p.canReact ? '' : 'disabled'} title="${p.canReact ? 'Dislike: takes half a reward token from the poster' : 'Dislikes'}"
          class="px-3 py-1 rounded-lg text-sm ${p.myReaction === 'dislike' ? 'bg-rose-600 text-white' : idle} disabled:opacity-70 disabled:cursor-default">👎 <span>${p.dislikes || 0}</span></button>
      </div>`;
    const keyBadge = p.visibility === 'key' && !p.locked
      ? (p.mine ? `<span class="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200">🔑 Key <button data-showkey class="underline font-mono">${esc(p.key)}</button> · ${p.unlocks || 0} unlocked</span>`
        : '<span class="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200">🔑 Unlocked with key</span>') : '';
    const paidBadge = p.paid
      ? (p.mine || p.sales != null
        ? `<span class="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200">💰 ${p.price} tokens · ${p.sales || 0} ${p.sales === 1 ? 'sale' : 'sales'} · ${POC.fmtTokens(p.earnedTokens || 0)} earned${p.salesPaused ? ' · paused' : ''}${p.underReview ? ' · under review' : ''}</span>`
        : (p.purchased ? '<span class="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200">💰 Unlocked</span>' : `<span class="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200">💰 ${p.price} tokens</span>`))
      : '';
    const badge = paidBadge || keyBadge || (p.visibility === 'locked' && !p.locked ? '<span class="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">🔒 Friends only</span>'
      : p.visibility === 'private' ? `<span class="text-xs px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300">👥 Private${p.mine ? ` · ${p.audienceCount || 0} ${p.audienceCount === 1 ? 'person' : 'people'}` : ' · shared with you'}</span>` : '');
    const action = p.mine
      ? `<span class="flex gap-3 shrink-0">${p.paid ? `<button data-pause class="text-xs text-emerald-300 hover:text-emerald-200">${p.salesPaused ? 'Resume sales' : 'Pause sales'}</button>` : ''}${p.visibility === 'private' ? '<button data-aud class="text-xs text-sky-300 hover:text-sky-200">Edit people</button>' : ''}${p.visibility === 'key' ? '<button data-chkey class="text-xs text-amber-200 hover:text-amber-100">Change key</button>' : ''}<button data-del class="text-xs text-rose-300 hover:text-rose-200">Delete</button></span>`
      : (p.locked ? '' : `<button data-rep class="text-xs text-slate-500 hover:text-amber-300 shrink-0">Report</button>`);
    return `<div class="rounded-2xl overflow-hidden border border-dark-700 bg-dark-800" data-post="${p.id}">
      ${showAuthor ? `<a href="/u/${encodeURIComponent(p.author.username)}" class="flex items-center gap-2 px-3 py-2 hover:bg-dark-700/40">${p.author.avatarUrl ? `<img src="${esc(p.author.avatarUrl)}" alt="" class="w-8 h-8 rounded-full object-cover">` : `<span class="text-2xl">${esc(p.author.avatar)}</span>`}<span class="font-semibold">$${esc(p.author.username)}</span></a>` : ''}
      ${mediaHtml(p)}
      <div class="p-3 space-y-2">
        ${p.caption ? `<p class="text-sm text-slate-300 break-words">${esc(p.caption)}</p>` : ''}
        <div class="flex items-center justify-between gap-2">${reactions || badge || '<span></span>'}${action}</div>
        ${reactions && badge ? badge : ''}
      </div>
    </div>`;
  };

  // Multi-select of mutual friends with a search box (private posts). Returns { selected(): [usernames] }.
  POC.audiencePicker = (el, friends, chosen = []) => {
    const sel = new Set(chosen.map((u) => u.toLowerCase()));
    const av = (f) => f.avatarUrl ? `<img src="${esc(f.avatarUrl)}" alt="" class="w-6 h-6 rounded-full object-cover">` : `<span class="w-6 text-center">${esc(f.avatar)}</span>`;
    if (!friends.length) {
      el.innerHTML = '<p class="text-sm text-amber-300">You have no friends to pick yet. Send friend requests first; once they accept, you can share private posts with them.</p>';
      return { selected: () => [] };
    }
    el.innerHTML = `<div class="rounded-xl border border-dark-700 bg-dark-900 p-2 space-y-2">
      <div class="flex gap-2 items-center"><input type="search" placeholder="Search friends" aria-label="Search friends" class="aud-q flex-1 min-w-0 bg-dark-800 border border-dark-700 rounded-lg px-3 py-1.5 text-sm">
      <span class="aud-n text-xs text-slate-400 whitespace-nowrap"></span></div>
      <ul class="aud-list max-h-56 overflow-y-auto space-y-0.5">${friends.map((f) => `<li data-name="${esc(f.username.toLowerCase())}"><label class="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-dark-700 cursor-pointer text-sm">
        <input type="checkbox" value="${esc(f.username)}" ${sel.has(f.username.toLowerCase()) ? 'checked' : ''}>${av(f)}<span class="truncate">$${esc(f.username)}</span></label></li>`).join('')}</ul></div>`;
    const count = () => { const n = el.querySelectorAll('.aud-list input:checked').length; el.querySelector('.aud-n').textContent = `${n} picked`; };
    el.querySelector('.aud-q').addEventListener('input', (e) => {
      const q = e.target.value.trim().replace(/^\$/, '').toLowerCase();
      el.querySelectorAll('.aud-list li').forEach((li) => li.classList.toggle('hidden', !!q && !li.dataset.name.includes(q)));
    });
    el.querySelectorAll('.aud-list input').forEach((c) => c.addEventListener('change', count));
    count();
    return { selected: () => [...el.querySelectorAll('.aud-list input:checked')].map((c) => c.value) };
  };

  async function editAudience(p, onChange) {
    const r = await fetch(`/api/posts/${p.id}/audience`, { cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { alert(d.error || 'Could not load who can see this post.'); return; }
    let m = document.getElementById('aud-modal');
    if (!m) {
      m = document.createElement('div'); m.id = 'aud-modal';
      m.className = 'fixed inset-0 z-[96] bg-dark-900/90 backdrop-blur flex items-center justify-center p-6';
      m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', 'Who can see this post');
      document.body.appendChild(m);
    }
    m.innerHTML = `<div class="max-w-md w-full bg-dark-800 border border-dark-700 rounded-2xl p-6 shadow-2xl space-y-3">
      <div class="flex justify-between items-center"><h2 class="text-xl font-bold">Who can see this post</h2><button type="button" data-x class="text-slate-400 hover:text-white text-xl" aria-label="Close">×</button></div>
      <p class="text-sm text-slate-400">Only you and the friends you pick can see it. People you remove lose access right away.</p>
      <div class="aud-box"></div><p class="aud-err text-sm text-rose-400"></p>
      <button type="button" class="aud-save w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2 rounded-lg">Save</button></div>`;
    m.classList.remove('hidden');
    const close = () => m.classList.add('hidden');
    m.querySelector('[data-x]').addEventListener('click', close);
    m.addEventListener('click', (e) => { if (e.target === m) close(); });
    const picker = POC.audiencePicker(m.querySelector('.aud-box'), d.friends || [], (d.audience || []).map((u) => u.username));
    m.querySelector('.aud-save').addEventListener('click', async () => {
      const res = await fetch(`/api/posts/${p.id}/audience`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: picker.selected() }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { m.querySelector('.aud-err').textContent = out.error || 'Could not save.'; return; }
      p.audienceCount = out.audienceCount; close(); onChange();
    });
  }

  // Owner: see the key (Copy) or change it to a new random or custom key. Changing it locks out everyone who used the old one.
  function keyModal(p, onChange, change) {
    let m = document.getElementById('key-modal');
    if (!m) {
      m = document.createElement('div'); m.id = 'key-modal';
      m.className = 'fixed inset-0 z-[96] bg-dark-900/90 backdrop-blur flex items-center justify-center p-6';
      m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', 'Post key');
      document.body.appendChild(m);
    }
    m.innerHTML = `<div class="max-w-md w-full bg-dark-800 border border-dark-700 rounded-2xl p-6 shadow-2xl space-y-3">
      <div class="flex justify-between items-center"><h2 class="text-xl font-bold">${change ? 'Change key' : 'Post key'}</h2><button type="button" data-x class="text-slate-400 hover:text-white text-xl" aria-label="Close">×</button></div>
      <div class="key-now"></div>
      ${change ? `<p class="key-note text-sm text-slate-400">A new key locks this post again for everyone who used the old key (${p.unlocks || 0} so far) until you share the new one.</p>
      <input class="key-custom w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 font-mono" maxlength="20" autocomplete="off" spellcheck="false" placeholder="Custom key (optional, 6-20 characters)">
      <p class="key-err text-sm text-rose-400"></p>
      <div class="flex gap-2"><button type="button" class="key-auto flex-1 bg-dark-700 hover:bg-dark-600 font-semibold py-2 rounded-lg">New random key</button>
      <button type="button" class="key-set flex-1 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2 rounded-lg">Use custom key</button></div>` : ''}</div>`;
    m.classList.remove('hidden');
    POC.showPostKey(m.querySelector('.key-now'), p.key, `${p.unlocks || 0} ${p.unlocks === 1 ? 'person has' : 'people have'} unlocked it with this key.`);
    const close = () => { m.classList.add('hidden'); onChange(); };
    m.querySelector('[data-x]').addEventListener('click', close);
    m.onclick = (e) => { if (e.target === m) close(); };
    const save = async (key) => {
      const res = await fetch(`/api/posts/${p.id}/key`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { m.querySelector('.key-err').textContent = out.error || 'Could not change the key.'; return; }
      Object.assign(p, { key: out.key, keyVersion: out.version, unlocks: 0 });
      POC.showPostKey(m.querySelector('.key-now'), p.key, 'New key saved. The old key no longer works.');
      m.querySelector('.key-err').textContent = ''; m.querySelector('.key-custom').value = '';
      m.querySelector('.key-note').textContent = 'Want another? Changing it again locks out everyone who used this key.';
    };
    m.querySelector('.key-auto')?.addEventListener('click', () => save(null));
    m.querySelector('.key-set')?.addEventListener('click', () => {
      const k = m.querySelector('.key-custom').value.trim();
      if (!k) { m.querySelector('.key-err').textContent = 'Type a custom key, or pick a new random one.'; return; }
      save(k);
    });
  }

  // Wire up the buttons in `container`. posts: array of post objects (mutated in place); onChange re-renders.
  POC.bindPosts = (container, posts, onChange) => {
    const find = (el) => posts.find((p) => String(p.id) === el.closest('[data-post]').dataset.post);
    container.querySelectorAll('[data-react]').forEach((b) => b.addEventListener('click', async () => {
      if (!window.POC?.me) { POC.openAuth?.('login'); return; }
      if (POC.isLocked?.('reactions')) { POC.showUpgrade?.('reactions'); return; }
      const p = find(b);
      const want = p.myReaction === b.dataset.react ? null : b.dataset.react;
      b.disabled = true;
      const r = await fetch(`/api/posts/${p.id}/react`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reaction: want }) });
      const d = await r.json().catch(() => ({}));
      b.disabled = false;
      if (!r.ok) {
        if (POC.handleGate?.(d)) return;
        if (r.status === 403 && POC.showJoin) POC.showJoin(); else alert(d.error || 'Could not save that.');
        return;
      }
      Object.assign(p, { myReaction: d.reaction, likes: d.likes, dislikes: d.dislikes });
      onChange();
    }));
    container.querySelectorAll('[data-aud]').forEach((b) => b.addEventListener('click', () => editAudience(find(b), onChange)));
    container.querySelectorAll('[data-showkey]').forEach((b) => b.addEventListener('click', () => keyModal(find(b), onChange, false)));
    container.querySelectorAll('[data-chkey]').forEach((b) => b.addEventListener('click', () => keyModal(find(b), onChange, true)));
    container.querySelectorAll('form[data-unlock]').forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!window.POC?.me) { POC.openAuth?.('login'); return; }
      const p = find(f), btn = f.querySelector('button'), err = f.querySelector('.unlock-err');
      btn.disabled = true; err.textContent = '';
      const r = await fetch(`/api/posts/${p.id}/unlock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: f.key.value }) });
      const d = await r.json().catch(() => ({}));
      btn.disabled = false;
      if (!r.ok) { err.textContent = d.error || 'That key didn\'t work.'; return; }
      // Reload so the caption and media come from the server now that this viewer is allowed.
      if (POC.reloadPosts) POC.reloadPosts(); else location.reload();
    }));
    container.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', async () => {
      if (!window.POC?.me) { POC.openAuth?.('login'); return; }
      const p = find(b), err = b.closest('[data-post]').querySelector('.buy-err');
      if (!confirm(`Unlock this ${what(p)} for ${p.price} tokens? It's yours for good.`)) return;
      b.disabled = true; err.textContent = '';
      const r = await fetch(`/api/posts/${p.id}/buy`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json().catch(() => ({}));
      b.disabled = false;
      if (!r.ok) { if (POC.handleGate?.(d)) return; err.textContent = d.error || 'Could not unlock.'; return; }
      POC.refresh?.();
      if (POC.reloadPosts) POC.reloadPosts(); else if (POC.reloadFeed) POC.reloadFeed(); else location.reload();
    }));
    container.querySelectorAll('[data-pause]').forEach((b) => b.addEventListener('click', async () => {
      const p = find(b);
      const r = await fetch(`/api/posts/${p.id}/sales`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paused: !p.salesPaused }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { alert(d.error || 'Could not change sales.'); return; }
      p.salesPaused = d.salesPaused; onChange();
    }));
    container.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const p = find(b);
      if (!confirm('Delete this post? A public post deleted within 24 hours gives back its half-token reward.')) return;
      const r = await fetch('/api/posts/' + p.id, { method: 'DELETE' });
      if (!r.ok) { const d = await r.json().catch(() => ({})); alert(d.error || 'Could not delete.'); return; }
      posts.splice(posts.indexOf(p), 1);
      onChange();
      POC.refresh?.();
    }));
    container.querySelectorAll('[data-rep]').forEach((b) => b.addEventListener('click', async () => {
      if (!window.POC?.me) { POC.openAuth?.('login'); return; }
      const reason = prompt('Why are you reporting this post? (nudity, minor, violence, harassment, spam, other)');
      if (reason === null) return;
      const r = await fetch(`/api/posts/${find(b).id}/report`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
      b.textContent = r.ok ? 'Reported' : 'Try again'; b.disabled = r.ok;
    }));
  };
})();
