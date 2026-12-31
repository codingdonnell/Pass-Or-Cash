// Pass or Cash wave 3 (every page): verified ✓ badges next to $usernames, the in-browser nudity check on uploads,
// fan subscriptions (Subscribe sheet, profile button, "Subscribers only" in the composer), and menu links to
// Creator stats and Privacy & safety.
window.POC = window.POC || {};
(() => {
  if (window.__w3) return; window.__w3 = true;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const css = document.createElement('style');
  css.textContent = `
    .w3-vbadge { display: inline-grid; place-items: center; width: 1.05em; height: 1.05em; margin-left: .22em; border-radius: 50%; vertical-align: -0.12em;
      background: linear-gradient(135deg, #57d8ff, #6d7dff); color: #fff; font-size: .72em; font-weight: 900; line-height: 1; box-shadow: 0 0 0 1.5px rgba(255,255,255,.85), 0 2px 8px rgba(87,216,255,.45); text-decoration: none; }
    .w3-subpill { display: inline-block; font-size: 10px; font-weight: 800; padding: 1px 6px; border-radius: 999px; background: linear-gradient(100deg, #ff6fb5, #ffb84d); color: #241438; vertical-align: 1px; }
    .w3-subs-lock { background: radial-gradient(circle at 30% 20%, rgba(255,111,181,.55), transparent 55%), radial-gradient(circle at 80% 80%, rgba(255,184,77,.45), transparent 50%), linear-gradient(145deg, #3e254e, #22183a); }
    .w3-sheet-bg { position: fixed; inset: 0; z-index: 120; background: rgba(20,10,35,.72); backdrop-filter: blur(6px); display: flex; align-items: flex-end; justify-content: center; }
    @media (min-width: 640px) { .w3-sheet-bg { align-items: center; } }
    .w3-sheet { width: 100%; max-width: 420px; max-height: 92vh; overflow-y: auto; background: linear-gradient(160deg, #3e254e, #22183a); border: 1px solid rgba(255,219,154,.28); border-radius: 24px 24px 0 0; padding: 20px; box-shadow: 0 -20px 60px rgba(0,0,0,.4); animation: w3up .2s ease-out; }
    @media (min-width: 640px) { .w3-sheet { border-radius: 24px; } }
    @keyframes w3up { from { transform: translateY(24px); opacity: 0; } to { transform: none; opacity: 1; } }
    .w3-price { font-size: 40px; font-weight: 900; letter-spacing: -.03em; background: linear-gradient(100deg, #fff, #ffcf64 45%, #ff79ba); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .w3-perks { background: rgba(26,15,42,.7); border: 1px solid rgba(255,219,154,.18); border-radius: 14px; padding: 12px; white-space: pre-line; font-size: 14px; color: #e6dcef; }
    .w3-checking { position: fixed; left: 50%; bottom: 90px; transform: translateX(-50%); z-index: 130; display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-radius: 999px;
      background: rgba(36,20,56,.95); border: 1px solid rgba(87,216,255,.45); color: #fff; font-size: 14px; font-weight: 700; box-shadow: 0 12px 30px rgba(0,0,0,.35); }
    .w3-spin { width: 16px; height: 16px; border-radius: 50%; border: 2.5px solid rgba(255,255,255,.25); border-top-color: #57d8ff; animation: w3spin .8s linear infinite; }
    @keyframes w3spin { to { transform: rotate(360deg); } }
    .w3-subbtn { background: linear-gradient(100deg, #a855f7, #ff6fb5) !important; color: #fff !important; }
  `;
  document.head.appendChild(css);
  const api = async (method, path, body) => {
    const r = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong.'), { status: r.status, data: d });
    return d;
  };

  // ---------- Verified ✓ next to $username everywhere ----------
  let verified = new Set();
  const NAME_RE = /\$([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])/g;
  const SKIP = 'script,style,textarea,input,select,option,title,[contenteditable],.w3-vbadge,[data-no-vbadge]';
  function decorate(root) {
    if (!verified.size || !root) return;
    const nodes = [];
    const w = document.createTreeWalker(root.nodeType === 3 ? root.parentNode : root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.nodeValue.includes('$') && n.parentElement && !n.parentElement.closest(SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    while (w.nextNode()) nodes.push(w.currentNode);
    for (let node of nodes) {
      NAME_RE.lastIndex = 0;
      let m;
      while ((m = NAME_RE.exec(node.nodeValue))) {
        if (!verified.has(m[1].toLowerCase())) continue;
        const end = m.index + m[0].length;
        const atEnd = end === node.nodeValue.length;
        if (atEnd && node.nextSibling && node.nextSibling.classList?.contains('w3-vbadge')) break;
        const rest = atEnd ? null : node.splitText(end);
        const b = document.createElement('span'); b.className = 'w3-vbadge'; b.textContent = '✓'; b.title = 'Verified'; b.setAttribute('aria-label', 'Verified');
        node.parentNode.insertBefore(b, rest || node.nextSibling);
        if (!rest) break;
        node = rest; NAME_RE.lastIndex = 0;
      }
    }
  }
  POC.isVerified = (name) => verified.has(String(name || '').replace(/^\$/, '').toLowerCase());
  async function loadVerified() {
    let names = null;
    try { const c = JSON.parse(sessionStorage.getItem('poc_verified') || 'null'); if (c && Date.now() - c.at < 120000) names = c.names; } catch {}
    if (!names) {
      try { names = (await api('GET', '/api/verified')).usernames || []; sessionStorage.setItem('poc_verified', JSON.stringify({ at: Date.now(), names })); } catch { names = []; }
    }
    verified = new Set(names.map((n) => n.toLowerCase()));
    if (!verified.size) return;
    decorate(document.body);
    let queued = new Set(), raf = 0;
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'characterData') queued.add(m.target);
        for (const n of m.addedNodes) if (!(n.classList && n.classList.contains('w3-vbadge'))) queued.add(n);
      }
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; const list = [...queued]; queued = new Set(); for (const n of list) if (n.isConnected) decorate(n); });
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  // ---------- Upload check (nudity) before posts, reels, stories and music covers ----------
  const origFetch = window.fetch.bind(window);
  let nsfwLoading = null;
  const loadNsfw = () => {
    if (POC.nsfw) return Promise.resolve(POC.nsfw);
    if (!nsfwLoading) nsfwLoading = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = '/nsfw-check.js'; s.onload = () => res(POC.nsfw); s.onerror = () => { nsfwLoading = null; rej(new Error('check unavailable')); }; document.head.appendChild(s);
    });
    return nsfwLoading;
  };
  POC.preloadNsfw = () => loadNsfw().then((n) => n.load()).catch(() => {});
  function checking(on, text) {
    let el = document.getElementById('w3-checking');
    if (!on) { el?.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'w3-checking'; el.className = 'w3-checking'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.innerHTML = `<span class="w3-spin" aria-hidden="true"></span><span>${esc(text)}</span>`;
  }
  const headerGet = (h, k) => (!h ? '' : h instanceof Headers ? h.get(k) || '' : (Object.entries(h).find(([x]) => x.toLowerCase() === k.toLowerCase()) || [])[1] || '');
  const headerSet = (h, k, v) => { if (h instanceof Headers) { h.set(k, v); return h; } return { ...(h || {}), [k]: v }; };
  const isUpload = (url, method) => {
    let p; try { p = new URL(url, location.href); } catch { return false; }
    if (p.origin !== location.origin) return false;
    if (method === 'POST' && /^\/api\/(posts|stories)$/.test(p.pathname)) return true;
    return method === 'PUT' && /^\/api\/posts\/\d+\/cover$/.test(p.pathname);
  };
  window.fetch = async (input, init = {}) => {
    try {
      const url = typeof input === 'string' ? input : input && input.url;
      const method = String((init && init.method) || 'GET').toUpperCase();
      const body = init && init.body;
      if (url && body instanceof Blob && isUpload(url, method)) {
        const type = (headerGet(init.headers, 'Content-Type') || body.type || '').split(';')[0];
        if (/^(image|video)\//.test(type)) {
          checking(true, 'Checking your upload…');
          let result = null;
          try { const n = await loadNsfw(); result = await n.check(body, type); } catch (e) { console.warn('nudity check could not run:', e.message); }
          if (result) {
            const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await body.arrayBuffer()))).map((b) => b.toString(16).padStart(2, '0')).join('');
            const r = await origFetch('/api/moderation/check', { method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sha256: hash, scores: result.scores, kind: result.kind, frames: result.frames, model: 'nsfwjs-mobilenet_v2' }) });
            const d = await r.json().catch(() => ({}));
            if (r.status === 422) { checking(false); return new Response(JSON.stringify({ error: d.error, blocked: true }), { status: 422, headers: { 'Content-Type': 'application/json' } }); }
            if (r.ok && d.token) init = { ...init, headers: headerSet(init.headers, 'X-Mod-Token', d.token) };
          }
          checking(true, 'Uploading…');
          try { return await origFetch(input, init); } finally { checking(false); }
        }
      }
    } catch (e) { checking(false); console.warn('upload check skipped:', e.message); }
    return origFetch(input, init);
  };

  // ---------- Fan subscriptions ----------
  POC.openSubscribe = async (username) => {
    POC.toast?.('Fan subscriptions are turned off.'); return; // 2026-12-31
    username = String(username || '').replace(/^\$/, '');
    if (!POC.me) { POC.openAuth?.('login'); return; }
    let offer;
    try { offer = (await api('GET', '/api/subs/offer/' + encodeURIComponent(username))).offer; } catch (e) { alert(e.message); return; }
    const bg = document.createElement('div'); bg.className = 'w3-sheet-bg';
    const sub = offer?.subscription;
    const bal = POC.me?.tokens ?? 0;
    const body = !offer ? `<p class="text-slate-300">$${esc(username)} doesn't offer subscriptions right now.</p>`
      : sub ? `<p class="text-emerald-300 font-semibold">⭐ You're subscribed${sub.status === 'grace' ? ' (renewal overdue)' : ''}.</p>
          <p class="text-sm text-slate-300">${sub.cancelAtPeriodEnd ? `Canceled. You keep access until <b>${new Date(sub.periodEnd).toLocaleDateString([], { month: 'short', day: 'numeric' })}</b>.`
            : sub.status === 'grace' ? `Top up ${sub.price} tokens by <b>${new Date(sub.graceUntil).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}</b> to keep access.`
            : `Renews for ${sub.price} tokens on <b>${new Date(sub.periodEnd).toLocaleDateString([], { month: 'short', day: 'numeric' })}</b>.`}</p>
          ${offer.perks ? `<div class="w3-perks">${esc(offer.perks)}</div>` : ''}
          ${sub.cancelAtPeriodEnd ? '<button type="button" data-go class="match-btn w-full py-3 rounded-xl font-extrabold">Keep my subscription</button>'
            : `${sub.status === 'grace' ? `<button type="button" data-go class="match-btn w-full py-3 rounded-xl font-extrabold">Pay ${sub.price} tokens now</button>` : ''}<button type="button" data-cancel class="w-full py-2.5 rounded-xl bg-dark-700 hover:bg-dark-600 font-semibold">Cancel subscription</button>`}`
      : `<div class="text-center"><p class="text-sm text-slate-300">Subscribe to <b>$${esc(username)}</b></p><p class="w3-price">${offer.price} <span class="text-lg">tokens/mo</span></p></div>
          ${offer.perks ? `<div class="w3-perks"><p class="text-xs font-bold uppercase tracking-wider text-amber-200 mb-1">What you get</p>${esc(offer.perks)}</div>` : ''}
          <ul class="text-sm text-slate-300 space-y-1"><li>⭐ Their subscribers-only posts, reels and stories</li><li>🏷 A Sub badge on your comments</li><li>🔁 Renews every 30 days from your tokens. Cancel anytime.</li></ul>
          <p class="text-xs text-slate-400">You have ${POC.fmtTokens ? POC.fmtTokens(bal) : bal} tokens. If you're short at renewal you get 3 days to top up.</p>
          <button type="button" data-go class="match-btn w-full py-3 rounded-xl font-extrabold">Subscribe · ${offer.price} tokens</button>`;
    bg.innerHTML = `<div class="w3-sheet space-y-3" role="dialog" aria-modal="true" aria-label="Subscribe to $${esc(username)}">
      <div class="flex justify-between items-center"><h2 class="text-xl font-extrabold">⭐ Fan subscription</h2><button type="button" data-x class="text-slate-400 hover:text-white text-2xl leading-none" aria-label="Close">×</button></div>
      ${body}<p data-msg class="text-sm text-rose-300"></p></div>`;
    document.body.appendChild(bg);
    const close = () => bg.remove();
    bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-x]')) close(); });
    const msg = bg.querySelector('[data-msg]');
    bg.querySelector('[data-go]')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await api('POST', '/api/subs/' + encodeURIComponent(username));
        close(); await POC.refresh?.();
        POC.pop?.celebrate?.(r.charged ? `⭐ Subscribed to $${username}!` : `⭐ Subscription kept`);
        setTimeout(() => location.reload(), r.charged ? 900 : 300);
      } catch (err) {
        e.currentTarget.disabled = false;
        if (err.data && POC.handleGate?.(err.data)) { close(); return; }
        msg.innerHTML = esc(err.message) + (err.status === 402 ? ' <a href="/#pricing" class="underline text-amber-200">Get tokens</a>' : '');
      }
    });
    bg.querySelector('[data-cancel]')?.addEventListener('click', async (e) => {
      if (!confirm(`Cancel your subscription to $${username}? You keep access until the end of the period you paid for.`)) return;
      e.currentTarget.disabled = true;
      try { await api('DELETE', '/api/subs/' + encodeURIComponent(username)); close(); POC.openSubscribe(username); } catch (err) { msg.textContent = err.message; e.currentTarget.disabled = false; }
    });
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-subscribe]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    POC.openSubscribe(b.dataset.subscribe);
  }, true);

  // Profile: Subscribe button (others) or subscriber count + Stats (your own page).
  async function profileSubs() {
    const m = /^\/u\/([^/?#]+)/.exec(location.pathname); if (!m) return;
    const name = decodeURIComponent(m[1]);
    for (let i = 0; i < 60 && !document.querySelector('#p-page:not(.hidden) #p-match'); i++) await new Promise((r) => setTimeout(r, 100));
    const anchor = document.getElementById('p-match'); // p-send (Send tokens) was removed 2026-12-31
    if (!anchor || document.getElementById('p-subscribe')) return;
    const mine = POC.me && POC.me.username.toLowerCase() === name.toLowerCase();
    if (mine) {
      const a = document.createElement('a'); a.id = 'p-subscribe'; a.href = '/stats';
      a.className = 'px-4 py-3 rounded-xl bg-dark-700 hover:bg-dark-600 font-semibold';
      a.textContent = '📊 Stats';
      anchor.parentElement.appendChild(a);
      return;
    }
    return; // fan subscriptions are turned off (2026-12-31): no Subscribe button or perks card on other profiles
    // eslint-disable-next-line no-unreachable
    let offer = null;
    if (!offer) return;
    const b = document.createElement('button'); b.id = 'p-subscribe'; b.type = 'button'; b.dataset.subscribe = name;
    b.className = 'px-5 py-3 rounded-xl font-extrabold w3-subbtn';
    b.textContent = offer.subscription ? (offer.subscription.cancelAtPeriodEnd ? '⭐ Subscribed (ends soon)' : '⭐ Subscribed') : `⭐ Subscribe · ${offer.price} tokens/mo`;
    anchor.insertAdjacentElement('afterend', b);
    if (offer.on && offer.perks && !offer.subscription) {
      const bio = document.getElementById('p-bio');
      const card = document.createElement('div'); card.id = 'p-sub-perks'; card.className = 'mx-6 mb-4 w3-perks';
      card.innerHTML = `<p class="text-xs font-bold uppercase tracking-wider text-amber-200 mb-1">⭐ Subscriber perks · ${offer.price} tokens/mo</p>${esc(offer.perks)}`;
      bio?.insertAdjacentElement('afterend', card);
    }
  }

  // Composer: "Subscribers only" next to Public / Friends / Private / Key when you offer subscriptions.
  function composerOption() {
    const pub = document.querySelector('input[name="c-vis"][value="public"]');
    return; // fan subscriptions are turned off (2026-12-31): no "Subscribers only" option
    // eslint-disable-next-line no-unreachable
    if (!pub || document.querySelector('input[name="c-vis"][value="subs"]') || !POC.me?.fanSubs) return;
    const lbl = document.createElement('label'); lbl.className = 'flex items-start gap-2'; lbl.id = 'c-vis-subs';
    lbl.innerHTML = POC.me.fanSubs.on
      ? `<input type="radio" name="c-vis" value="subs" class="mt-1"> <span><b>⭐ Subscribers only</b>: only your fan subscribers (${POC.me.fanSubs.price} tokens/mo) can see it. Others see a Subscribe card. No likes or post rewards.</span>`
      : `<input type="radio" name="c-vis" value="subs" class="mt-1" disabled> <span class="opacity-70"><b>⭐ Subscribers only</b>: <a href="/stats#subs" class="underline">turn on fan subscriptions</a>${POC.me.fanSubs.locked ? ' (paid members)' : ''} to post for subscribers.</span>`;
    (pub.closest('fieldset') || pub.closest('label').parentElement).appendChild(lbl);
    lbl.querySelector('input').addEventListener('change', () => { document.getElementById('c-audience')?.classList.add('hidden'); document.getElementById('c-keybox')?.classList.add('hidden'); });
  }

  // Menus: Creator stats + Privacy & safety (phone menu; the Settings modal links them too).
  const prevExtra = POC.mobileMenuExtra;
  const item = 'flex items-center w-full text-left px-3 py-3 rounded-lg hover:bg-dark-700 text-base';
  POC.mobileMenuExtra = (me) => (prevExtra ? prevExtra(me) : '') + (me ? `<a href="/stats" class="${item}">📊 Creator stats</a><a href="/settings/privacy" class="${item}">🛡 Privacy &amp; safety</a>` : '');

  // Preload the model while someone is choosing a file / recording, so the check is quick when they tap Post.
  document.addEventListener('change', (e) => { if (e.target.matches?.('input[type="file"]')) POC.preloadNsfw(); }, true);
  // Also start loading it once when a composer opens (new post, mode tabs, camera, reel camera, story add buttons)
  // or when the page opens straight into a composer (?compose= / ?new=). Idempotent: the model loads at most once.
  let composerPreloaded = false;
  const preloadOnce = () => { if (composerPreloaded) return; composerPreloaded = true; POC.preloadNsfw(); };
  const COMPOSER_OPENERS = '#c-new, [id^="c-mode-"], #c-cam, #c-reel-cam, [data-story-new], .w2-story-add, [data-ring-add]';
  document.addEventListener('click', (e) => { if (e.target.closest?.(COMPOSER_OPENERS)) preloadOnce(); }, true);
  try { const q = new URLSearchParams(location.search); if (q.has('compose') || q.has('new')) setTimeout(preloadOnce, 1500); } catch (e) {}

  function boot() {
    loadVerified();
    profileSubs();
    composerOption();
    document.addEventListener('poc:me', () => { composerOption(); POC.renderMobileMenu?.(); });
    const comp = document.getElementById('c-grid') || document.body;
    new MutationObserver(() => composerOption()).observe(comp === document.body ? document.body : comp.parentElement || document.body, { childList: true, subtree: false });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
