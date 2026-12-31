// Pass or Cash: Creator stats (/stats, your own account) + Fan subscriptions settings. Charts are inline SVG.
window.POC = window.POC || {};
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => { n = Number(n) || 0; return n >= 10000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : Number.isInteger(n) ? String(n) : n.toFixed(1); };
  const api = async (method, path, body) => {
    const r = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong.'), { status: r.status, data: d });
    return d;
  };
  const css = document.createElement('style');
  css.textContent = `
    .w3-seg { display: inline-flex; padding: 4px; gap: 4px; border-radius: 14px; background: rgba(26,15,42,.75); border: 1px solid rgba(255,219,154,.22); }
    .w3-seg button { padding: 6px 14px; border-radius: 10px; font-weight: 800; font-size: 14px; color: #c7b9b2; }
    .w3-seg button[aria-selected="true"] { background: linear-gradient(100deg, #ff6fb5, #ffb84d); color: #241438; }
    .w3-card { border-radius: 22px; border: 1px solid rgba(255,219,154,.22); background: linear-gradient(145deg, rgba(62,37,78,.92), rgba(34,24,58,.92)); padding: 18px; box-shadow: 0 24px 64px rgba(10,5,25,.28); }
    .w3-tiles { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 10px; }
    @media (min-width: 768px) { .w3-tiles { grid-template-columns: repeat(5, minmax(0,1fr)); } }
    .w3-tile { border-radius: 18px; padding: 12px 14px; background: rgba(26,15,42,.7); border: 1px solid rgba(255,219,154,.16); }
    .w3-tile b { display: block; font-size: 26px; font-weight: 900; letter-spacing: -.02em; }
    .w3-tile span { font-size: 12px; color: #c7b9b2; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; }
    .w3-tile small { display: block; font-size: 12px; color: #72e6a5; font-weight: 700; }
    .w3-src { display: grid; grid-template-columns: 110px 1fr 56px; align-items: center; gap: 10px; font-size: 14px; margin-top: 8px; }
    .w3-src i { display: block; height: 12px; border-radius: 999px; background: linear-gradient(90deg, var(--c1), var(--c2)); width: var(--w); min-width: 4px; transition: width .6s ease; }
    .w3-src .tr { background: rgba(255,255,255,.07); border-radius: 999px; }
    .w3-table { width: 100%; font-size: 14px; border-collapse: collapse; }
    .w3-table th { text-align: left; font-size: 11px; color: #c7b9b2; text-transform: uppercase; letter-spacing: .06em; padding: 6px 4px; }
    .w3-table td { padding: 8px 4px; border-top: 1px solid rgba(255,219,154,.12); }
    .w3-table td.n { text-align: right; font-variant-numeric: tabular-nums; font-weight: 700; }
    .w3-top { display: flex; gap: 10px; overflow-x: auto; padding-bottom: 4px; }
    .w3-top a { flex: 0 0 140px; border-radius: 16px; overflow: hidden; background: #1a0f2a; border: 1px solid rgba(255,219,154,.16); }
    .w3-top .th { height: 120px; background: #120a1e center/cover no-repeat; display: grid; place-items: center; font-size: 34px; position: relative; }
    .w3-top .rk { position: absolute; top: 6px; left: 6px; font-size: 12px; font-weight: 900; padding: 2px 8px; border-radius: 999px; background: linear-gradient(100deg, #ff6fb5, #ffb84d); color: #241438; }
    .w3-axis { fill: #9d8fa8; font-size: 17px; font-weight: 600; }
  `;
  document.head.appendChild(css);

  const COLORS = { tips: ['#ffcf64', '#ff9f43'], unlocks: ['#72e6a5', '#22c55e'], subs: ['#ff6fb5', '#a855f7'], live: ['#ff6b6b', '#ff6fb5'], challenges: ['#57d8ff', '#6d7dff'] };
  let days = 30;
  const shortDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString([], { month: 'short', day: 'numeric' }); };

  function lineChart(series, { color = '#57d8ff', label }) {
    const W = 640, H = 210, P = 44;
    const max = Math.max(1, ...series.map((x) => x.v));
    const x = (i) => P + (i * (W - P * 2)) / Math.max(1, series.length - 1);
    const y = (v) => H - P - (v / max) * (H - P * 2);
    const pts = series.map((s, i) => `${x(i).toFixed(1)},${y(s.v).toFixed(1)}`).join(' ');
    const area = `${P},${H - P} ${pts} ${x(series.length - 1)},${H - P}`;
    const ticks = [0, Math.floor((series.length - 1) / 2), series.length - 1].filter((v, i, a) => a.indexOf(v) === i);
    return `<svg viewBox="0 0 ${W} ${H}" class="w-full h-auto" role="img" aria-label="${esc(label)}">
      <defs><linearGradient id="g-${color.slice(1)}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".45"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      ${[0, 0.5, 1].map((f) => `<line x1="${P}" x2="${W - P}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="rgba(255,255,255,.08)"/><text x="${P - 6}" y="${y(max * f) + 3}" text-anchor="end" class="w3-axis">${fmt(Math.round(max * f))}</text>`).join('')}
      <polygon points="${area}" fill="url(#g-${color.slice(1)})"/>
      <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${x(series.length - 1)}" cy="${y(series[series.length - 1].v)}" r="5" fill="${color}" stroke="#241438" stroke-width="2"/>
      ${ticks.map((i) => `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === series.length - 1 ? 'end' : 'middle'}" class="w3-axis">${esc(shortDay(series[i].d))}</text>`).join('')}
    </svg>`;
  }
  function barChart(series, label) {
    const W = 640, H = 190, P = 44;
    const max = Math.max(1, ...series.map((x) => x.v));
    const bw = (W - P * 2) / series.length;
    return `<svg viewBox="0 0 ${W} ${H}" class="w-full h-auto" role="img" aria-label="${esc(label)}">
      <defs><linearGradient id="gb" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffcf64"/><stop offset="1" stop-color="#ff6fb5"/></linearGradient></defs>
      <line x1="${P}" x2="${W - P}" y1="${H - P}" y2="${H - P}" stroke="rgba(255,255,255,.12)"/>
      <text x="${P - 6}" y="${P + 3}" text-anchor="end" class="w3-axis">${fmt(max)}</text>
      ${series.map((s, i) => { const h = (s.v / max) * (H - P * 2); return `<rect x="${(P + i * bw + bw * 0.15).toFixed(1)}" y="${(H - P - h).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${Math.max(s.v ? 2 : 0, h).toFixed(1)}" rx="${Math.min(4, bw * 0.3).toFixed(1)}" fill="url(#gb)"><title>${esc(shortDay(s.d))}: ${fmt(s.v)} tokens</title></rect>`; }).join('')}
      <text x="${P}" y="${H - 8}" class="w3-axis">${esc(shortDay(series[0].d))}</text><text x="${W - P}" y="${H - 8}" text-anchor="end" class="w3-axis">${esc(shortDay(series[series.length - 1].d))}</text>
    </svg>`;
  }
  const kindIcon = (k) => ({ photo: '📷', video: '🎥', reel: '🎬', music: '🎵', link: '🔗', poll: '📊' }[k] || '📄');
  const postLink = (p) => (p.kind === 'reel' ? `/reels?r=${p.id}` : `/u/${encodeURIComponent(POC.me.username)}?p=${p.id}`);
  const thumb = (p) => (['photo'].includes(p.kind) ? `style="background-image:url('/api/posts/${p.id}/media')"` : '');
  function table(list, empty) {
    if (!list.length) return `<p class="text-sm text-slate-400 py-3">${empty}</p>`;
    return `<div class="overflow-x-auto"><table class="w3-table"><thead><tr><th></th><th class="text-right">Views</th><th class="text-right">Likes</th><th class="text-right">Comments</th></tr></thead><tbody>
      ${list.map((p) => `<tr><td class="max-w-[12rem] sm:max-w-none"><a href="${postLink(p)}" class="hover:underline block truncate">${kindIcon(p.kind)} ${esc(p.title || (p.kind === 'reel' ? 'Reel' : 'Post'))} <span class="text-xs text-slate-500">${new Date(p.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}${p.visibility === 'subs' ? ' · ⭐' : ''}</span></a></td>
        <td class="n">${fmt(p.views)}</td><td class="n">${fmt(p.likes)}</td><td class="n">${fmt(p.comments)}</td></tr>`).join('')}</tbody></table></div>`;
  }

  async function subsCard(box) {
    let st; try { st = await api('GET', '/api/subs/settings'); } catch (e) { box.innerHTML = `<p class="text-rose-300">${esc(e.message)}</p>`; return; }
    let list = []; try { list = (await api('GET', '/api/subs/subscribers')).subscribers || []; } catch {}
    const locked = POC.me?.fanSubs?.locked;
    box.innerHTML = `<div class="flex flex-wrap items-start justify-between gap-3"><div><h2 class="text-xl font-extrabold">⭐ Fan subscriptions</h2>
        <p class="text-sm text-slate-400">Fans pay a monthly price in tokens to see your Subscribers-only posts, reels and stories. You get ${100 - st.feePercent}% (${st.feePercent}% platform fee) as in-app tokens.</p></div>
        <span class="text-xs font-bold px-3 py-1 rounded-full ${st.on ? 'bg-emerald-500/20 text-emerald-200' : 'bg-dark-700 text-slate-300'}">${st.on ? 'On' : 'Off'}</span></div>
      <div class="w3-tiles !grid-cols-2 mt-3"><div class="w3-tile"><span>Subscribers</span><b data-subn>${st.subscribers}</b></div><div class="w3-tile"><span>This month</span><b>${fmt(st.monthlyEarnings)}</b><small>${fmt(st.monthlyEarnedCash)} from regular tokens</small></div></div>
      ${locked ? `<p class="mt-3 text-sm text-amber-200">Offering subscriptions is for paid members. <button type="button" id="sb-up" class="underline">Upgrade for $10</button>. Anyone who has joined can subscribe to others.</p>` : `
      <form id="sb-form" class="mt-3 grid gap-2">
        <label class="text-sm font-semibold">Monthly price <span class="text-slate-400 font-normal">(${st.min}-${st.max} tokens)</span>
          <input id="sb-price" type="number" min="${st.min}" max="${st.max}" step="1" required value="${st.price || 100}" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2"></label>
        <label class="text-sm font-semibold">Perks <span class="text-slate-400 font-normal">(what subscribers get, up to ${st.perksMax} characters)</span>
          <textarea id="sb-perks" maxlength="${st.perksMax}" rows="3" placeholder="Behind-the-scenes clips, a monthly live Q&A, first look at new drops…" class="mt-1 w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2">${esc(st.perks)}</textarea></label>
        <div class="flex gap-2"><button class="flex-1 match-btn font-bold py-2.5 rounded-lg">${st.on ? 'Save' : 'Turn on subscriptions'}</button>${st.on ? '<button type="button" id="sb-off" class="px-4 rounded-lg bg-dark-700 hover:bg-dark-600 font-semibold">Turn off</button>' : ''}</div>
        <p class="text-xs text-slate-400">Price changes apply to new subscribers; current subscribers keep their price. Turning subscriptions off stops renewals; fans keep access until the period they paid for ends.</p>
        <p id="sb-msg" class="text-sm"></p>
      </form>`}
      ${list.length ? `<details class="mt-3"><summary class="text-sm font-semibold cursor-pointer">Your subscribers (${list.length})</summary><ul class="mt-2 space-y-1 text-sm">${list.map((s) => `<li class="flex justify-between gap-2 bg-dark-900/60 rounded-lg px-3 py-1.5"><a href="/u/${encodeURIComponent(s.username)}" class="hover:underline">$${esc(s.username)}</a><span class="text-slate-400">${s.price} tokens · ${s.status === 'grace' ? '<span class="text-amber-300">renewal overdue</span>' : s.cancelAtPeriodEnd ? 'ends ' + new Date(s.periodEnd).toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'renews ' + new Date(s.periodEnd).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span></li>`).join('')}</ul></details>` : ''}`;
    $('sb-up')?.addEventListener('click', () => POC.join?.($('sb-up')));
    const msg = (t, ok) => { const el = $('sb-msg'); el.textContent = t; el.className = 'text-sm ' + (ok ? 'text-emerald-400' : 'text-rose-400'); };
    $('sb-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('PUT', '/api/subs/settings', { price: Number($('sb-price').value), perks: $('sb-perks').value }); await POC.refresh?.(); await subsCard(box); msg('Saved. Pick "⭐ Subscribers only" when you post.', true); }
      catch (err) { if (err.data && POC.handleGate?.(err.data)) return; msg(err.message, false); }
    });
    $('sb-off')?.addEventListener('click', async () => {
      if (!confirm('Turn off fan subscriptions? Renewals stop; current subscribers keep access until their paid month ends.')) return;
      try { await api('PUT', '/api/subs/settings', { on: false }); await POC.refresh?.(); await subsCard(box); } catch (err) { msg(err.message, false); }
    });
  }

  async function render() {
    const root = $('st-root');
    const seg = $('st-range');
    seg.innerHTML = [7, 30, 90].map((d) => `<button type="button" role="tab" aria-selected="${d === days}" data-d="${d}">${d} days</button>`).join('');
    seg.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => { days = +b.dataset.d; render(); }));
    if (!POC.me) { root.innerHTML = '<div class="w3-card text-center py-10"><p class="text-lg font-bold mb-2">Log in to see your stats</p><button type="button" class="match-btn px-5 py-2 rounded-lg font-bold" onclick="POC.openAuth(\'login\')">Log in</button></div>'; return; }
    let d;
    try { d = await api('GET', '/api/stats?days=' + days); } catch (e) { root.innerHTML = `<p class="text-rose-300">${esc(e.message)}</p>`; return; }
    const src = d.earnings.bySource;
    const srcMax = Math.max(1, ...src.map((s) => s.tokens));
    root.innerHTML = `
      <div class="w3-tiles">
        <div class="w3-tile"><span>Followers</span><b>${fmt(d.followers.now)}</b><small>${d.followers.gained >= 0 ? '+' : ''}${fmt(d.followers.gained)} in ${d.days} days</small></div>
        <div class="w3-tile"><span>Views</span><b>${fmt(d.totals.views)}</b></div>
        <div class="w3-tile"><span>Likes</span><b>${fmt(d.totals.likes)}</b></div>
        <div class="w3-tile"><span>Comments</span><b>${fmt(d.totals.comments)}</b></div>
        <div class="w3-tile col-span-2 md:col-span-1"><span>Earned</span><b>${fmt(d.earnings.total)}</b><small>tokens in ${d.days} days</small></div>
      </div>
      <div class="grid lg:grid-cols-2 gap-4 mt-4">
        <section class="w3-card"><h2 class="font-extrabold text-lg">Followers over time</h2>${lineChart(d.followers.series.map((x) => ({ d: x.day, v: x.count })), { color: '#57d8ff', label: 'Followers per day' })}
          <p class="text-[11px] text-slate-500">Your current followers by the day they followed you.</p></section>
        <section class="w3-card"><h2 class="font-extrabold text-lg">Earnings by day</h2>${barChart(d.earnings.byDay.map((x) => ({ d: x.day, v: x.tokens })), 'Tokens earned per day')}
          <div>${src.map((s) => `<div class="w3-src"><span class="font-semibold">${esc(s.label)}</span><span class="tr"><i style="--w:${Math.round((s.tokens / srcMax) * 100)}%;--c1:${COLORS[s.key][0]};--c2:${COLORS[s.key][1]}"></i></span><b class="text-right">${fmt(s.tokens)}</b></div>`).join('')}</div>
          <p class="text-[11px] text-slate-500 mt-2">Tokens you received after the 20% fee, including reward tokens. Tokens are in-app rewards with no cash value.</p></section>
      </div>
      <section class="w3-card mt-4"><h2 class="font-extrabold text-lg mb-2">🏆 Top posts</h2>${d.top.length ? `<div class="w3-top">${d.top.map((p, i) => `<a href="${postLink(p)}" class="hover:brightness-110"><div class="th" ${thumb(p)}><span class="rk">#${i + 1}</span>${p.kind === 'photo' ? '' : kindIcon(p.kind)}</div><div class="p-2 text-xs"><p class="font-semibold truncate">${esc(p.title || (p.kind === 'reel' ? 'Reel' : 'Post'))}</p><p class="text-slate-400">▶ ${fmt(p.views)} · ❤️ ${fmt(p.likes)} · 💬 ${fmt(p.comments)}</p></div></a>`).join('')}</div>` : '<p class="text-sm text-slate-400">Post something to see your top posts here.</p>'}</section>
      <div class="grid lg:grid-cols-2 gap-4 mt-4">
        <section class="w3-card"><h2 class="font-extrabold text-lg">Posts</h2>${table(d.posts, 'No posts yet.')}</section>
        <section class="w3-card"><h2 class="font-extrabold text-lg">Reels</h2>${table(d.reels, 'No reels yet.')}</section>
      </div>
      <section id="subs" class="w3-card mt-4"></section>
      <p class="text-xs text-slate-500 mt-3">Views count once per viewer per day (photos and videos since this update; reels since launch). Your own views don't count.</p>`;
    await subsCard($('subs'));
    if (location.hash === '#subs') $('subs').scrollIntoView({ block: 'start' });
  }
  let started = false, loggedOut = false;
  const go = () => { if (started) return; started = true; loggedOut = !POC.me; render(); };
  document.addEventListener('poc:me', () => { if (!started) go(); else if (loggedOut && POC.me) { loggedOut = false; render(); } });
  setTimeout(go, 2500); // logged out: POC.me stays null
})();
