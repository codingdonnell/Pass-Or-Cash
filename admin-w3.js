// Admin (wave 3): upload moderation queue (approve / reject posts and stories held for review) and verified badges
// (requests, grant / revoke by username).
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (method, path, body) => {
    const r = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Something went wrong.');
    return d;
  };
  const main = document.querySelector('main');
  if (!main) return;
  const st = document.createElement('style');
  st.textContent = `.mq { display: grid; grid-template-columns: 96px 1fr; gap: 12px; align-items: start; }
    .mq img, .mq video { width: 96px; height: 96px; object-fit: cover; border-radius: 10px; background: #000; filter: blur(14px); transition: filter .2s; cursor: zoom-in; }
    .mq img.show, .mq video.show { filter: none; }
    .vbadge { display: inline-grid; place-items: center; width: 16px; height: 16px; border-radius: 50%; background: linear-gradient(135deg,#57d8ff,#6d7dff); color: #fff; font-size: 11px; font-weight: 900; }`;
  document.head.appendChild(st);
  const mod = document.createElement('div');
  mod.className = 'card'; mod.id = 'moderation';
  mod.innerHTML = `<h2>🛡 Upload review</h2><p class="muted">Posts and stories held because the in-browser nudity check flagged them as borderline, or they were uploaded without the check. They stay hidden until you approve. Rejecting removes them and erases the media. Previews are blurred: tap to see.</p><div id="mq-list" class="status">Loading…</div>`;
  const ver = document.createElement('div');
  ver.className = 'card'; ver.id = 'verification';
  ver.innerHTML = `<h2><span class="vbadge">✓</span> Verified badges</h2>
    <form id="vf-grant" class="row"><input id="vf-user" type="text" placeholder="$username" autocomplete="off" style="flex:1" required><button class="go" type="submit">Grant ✓</button><button class="plain" type="button" id="vf-revoke">Revoke</button></form>
    <div id="vf-msg" class="status"></div><h2 style="margin-top:14px;font-size:16px">Requests</h2><div id="vf-list" class="status">Loading…</div><p class="muted" id="vf-all"></p>`;
  const first = main.querySelector('#find');
  main.insertBefore(mod, first); main.insertBefore(ver, first);
  const nav = main.querySelector('p.muted');
  if (nav) nav.insertAdjacentHTML('beforeend', ' · <a href="#moderation">Upload review</a> · <a href="#verification">Verified</a>');

  async function loadQueue() {
    const box = document.getElementById('mq-list');
    let d; try { d = await api('GET', '/api/admin/moderation'); } catch (e) { box.innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
    const items = [...d.posts, ...d.stories];
    if (!items.length) { box.innerHTML = '<span class="ok">Nothing waiting. 🎉</span>'; return; }
    box.innerHTML = items.map((x) => `<div class="item mq" data-type="${x.type === 'post' ? 'posts' : 'stories'}" data-id="${x.id}">
      ${/^video/.test(x.mime) ? `<video src="${esc(x.media)}" muted playsinline preload="metadata"></video>` : /^image/.test(x.mime) ? `<img src="${esc(x.media)}" alt="">` : '<div>—</div>'}
      <div><b>$${esc(x.username)}</b> <span class="pill">${x.type === 'post' ? esc(x.kind) : 'story'}</span>${x.visibility ? ` <span class="pill">${esc(x.visibility)}</span>` : ''}
        <div class="muted">${esc(x.reason || '')} · ${new Date(x.at).toLocaleString()}</div>${x.caption ? `<div class="clip">“${esc(x.caption)}”</div>` : ''}
        <div class="row"><button class="go small" data-act="approve">Approve</button><button class="ban small" data-act="reject">Reject</button><a class="small" href="${esc(x.media)}" target="_blank" rel="noopener">Open</a></div></div></div>`).join('');
    box.querySelectorAll('img,video').forEach((m) => m.addEventListener('click', () => m.classList.toggle('show')));
    box.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
      const it = b.closest('[data-id]');
      if (b.dataset.act === 'reject' && !confirm('Reject and erase this upload?')) return;
      b.disabled = true;
      try { await api('POST', `/api/admin/moderation/${it.dataset.type}/${it.dataset.id}/${b.dataset.act}`, {}); it.remove(); if (!box.querySelector('[data-id]')) box.innerHTML = '<span class="ok">Nothing waiting. 🎉</span>'; }
      catch (e) { b.disabled = false; alert(e.message); }
    }));
  }
  async function loadVerify() {
    const box = document.getElementById('vf-list');
    let d; try { d = await api('GET', '/api/admin/verification'); } catch (e) { box.innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
    document.getElementById('vf-all').textContent = d.verified.length ? `Verified now: ${d.verified.map((n) => '$' + n).join(', ')}` : 'Nobody is verified yet.';
    box.innerHTML = d.requests.length ? d.requests.map((r) => `<div class="item" data-id="${r.id}"><b>$${esc(r.username)}</b> <span class="muted">${r.followers} followers · joined ${new Date(r.joined).toLocaleDateString()}</span>
      <div>${r.links.map((l) => `<a href="${esc(l)}" target="_blank" rel="noopener nofollow" class="clip">${esc(l)}</a>`).join('<br>')}</div><div class="clip">“${esc(r.reason)}”</div>
      <div class="row"><button class="go small" data-v="approve">Approve ✓</button><input type="text" placeholder="Note if denying (optional)" style="flex:1;min-width:140px" data-note><button class="plain small" data-v="deny">Deny</button></div></div>`).join('')
      : '<span class="muted">No requests waiting.</span>';
    box.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', async () => {
      const it = b.closest('[data-id]'); b.disabled = true;
      try { await api('POST', `/api/admin/verification/${it.dataset.id}/${b.dataset.v}`, { note: it.querySelector('[data-note]').value }); loadVerify(); } catch (e) { b.disabled = false; alert(e.message); }
    }));
  }
  const vmsg = (t, ok) => { const el = document.getElementById('vf-msg'); el.textContent = t; el.className = 'status ' + (ok ? 'ok' : 'err'); };
  const setV = async (on) => {
    const u = document.getElementById('vf-user').value.trim().replace(/^\$/, '');
    if (!u) return;
    try { await api('POST', `/api/admin/users/${encodeURIComponent(u)}/verified`, { on }); vmsg(on ? `$${u} is verified ✓` : `Removed the ✓ from $${u}`, true); loadVerify(); } catch (e) { vmsg(e.message, false); }
  };
  document.getElementById('vf-grant').addEventListener('submit', (e) => { e.preventDefault(); setV(true); });
  document.getElementById('vf-revoke').addEventListener('click', () => setV(false));
  loadQueue(); loadVerify();
})();
