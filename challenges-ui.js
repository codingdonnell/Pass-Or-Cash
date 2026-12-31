// Pass or Cash: daily challenges list (used on /challenges and in the wallet on the main page).
// POC.Challenges.render(el, { compact }) draws today's live challenges with progress, reward and the next action.
window.POC = window.POC || {};
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => { n = Number(n) || 0; return Number.isInteger(n) ? String(n) : n.toFixed(1); };
  async function api(path, body) {
    const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status, data });
    return data;
  }
  const BADGE = {
    in_progress: ['In progress', 'bg-dark-700 text-slate-300'],
    claim: ['Ready to claim', 'bg-amber-400 text-dark-900'],
    submit: ['Submit proof', 'bg-dark-700 text-slate-300'],
    pending: ['Pending review', 'bg-sky-500/20 text-sky-200'],
    rejected: ['Not approved', 'bg-rose-500/20 text-rose-200'],
    done: ['Done', 'bg-emerald-500/20 text-emerald-200'],
    full: ['Full', 'bg-dark-700 text-slate-400']
  };
  function ends(at) {
    const ms = new Date(at) - Date.now();
    if (ms <= 0) return 'ended';
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
    return h >= 24 ? 'ends ' + new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' }) : `ends in ${h ? h + 'h ' : ''}${m}m`;
  }
  function card(c, state) {
    const [label, cls] = BADGE[c.status] || BADGE.in_progress;
    const pct = Math.round((Math.min(c.progress, c.target) / c.target) * 100);
    const canAct = state.loggedIn && state.member;
    let action = '';
    if (c.status === 'claim' && canAct) action = `<button data-claim="${c.id}" class="match-btn px-4 py-2 rounded-lg font-bold text-sm">Claim ${fmt(c.reward)}</button>`;
    if ((c.status === 'submit' || c.status === 'rejected') && canAct) action = `
      <form data-submit="${c.id}" class="mt-3 space-y-2">
        <input name="post" placeholder="Link to one of your posts (or post number)" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm" required>
        <input name="note" maxlength="300" placeholder="Note (optional)" class="w-full bg-dark-900 border border-dark-700 rounded-lg px-3 py-2 text-sm">
        <button class="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-semibold text-sm">${c.status === 'rejected' ? 'Submit again' : 'Submit for review'}</button>
      </form>`;
    const bar = c.auto ? `<div class="mt-3"><div class="h-2 rounded-full bg-dark-900 overflow-hidden"><div class="h-full rounded-full ${c.status === 'done' ? 'bg-emerald-400' : 'bg-amber-400'}" style="width:${pct}%"></div></div>
      <p class="text-xs text-slate-400 mt-1">${fmt(c.progress)} / ${fmt(c.target)} ${esc(c.unit)} · ${ends(c.endsAt)}${c.spotsLeft != null ? ` · ${c.spotsLeft} spot${c.spotsLeft === 1 ? '' : 's'} left` : ''}</p></div>`
      : `<p class="text-xs text-slate-400 mt-2">Reviewed by the team · ${ends(c.endsAt)}${c.spotsLeft != null ? ` · ${c.spotsLeft} spot${c.spotsLeft === 1 ? '' : 's'} left` : ''}</p>`;
    const extra = c.status === 'done' && c.paid < c.reward ? `<p class="text-xs text-slate-400 mt-1">Paid ${fmt(c.paid)} (daily limit).</p>`
      : c.status === 'rejected' && c.adminNote ? `<p class="text-xs text-rose-200 mt-1">${esc(c.adminNote)}</p>` : '';
    return `<div class="rounded-xl border border-dark-700 bg-dark-800 p-4">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0"><p class="font-bold">${esc(c.title)}</p>${!state.compact && c.description ? `<p class="text-sm text-slate-400 mt-0.5">${esc(c.description)}</p>` : ''}</div>
        <div class="text-right shrink-0"><p class="font-extrabold text-amber-300">+${fmt(c.reward)}</p><span class="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${cls}">${label}</span></div>
      </div>${bar}${extra}${action ? `<div class="mt-3 flex justify-end">${action.includes('<form') ? '' : action}</div>${action.includes('<form') ? action : ''}` : ''}
      <p data-msg="${c.id}" class="text-sm mt-2 hidden"></p>
    </div>`;
  }
  async function render(el, opts = {}) {
    if (!el) return;
    let data;
    try { data = await api('/api/challenges'); } catch (e) { el.innerHTML = `<p class="text-sm text-slate-500">${esc(e.message)}</p>`; return; }
    const state = { ...data, compact: !!opts.compact };
    const list = opts.compact ? data.challenges.slice(0, 3) : data.challenges;
    let head = '';
    if (!data.loggedIn) head = '<p class="text-sm text-slate-400 mb-3">Log in to track your progress and earn reward tokens.</p>';
    else if (!data.member) head = '<p class="text-sm text-amber-200 mb-3">Challenges are for members. Join free to start earning reward tokens.</p>';
    else head = `<p class="text-xs text-slate-400 mb-3">Earned today: ${fmt(data.earnedToday)} / ${data.dailyCap} challenge tokens. Rewards are promotional in-app tokens with no cash value.</p>`;
    el.innerHTML = head + (list.length ? `<div class="grid gap-3 ${opts.compact ? '' : 'sm:grid-cols-2'}">${list.map((c) => card(c, state)).join('')}</div>`
      : (POC.pop ? POC.pop.empty('🏆', 'No challenges today.', 'Check back tomorrow.') : '<p class="text-sm text-slate-500">No challenges today. Check back tomorrow.</p>'))
      + (opts.compact && data.challenges.length > list.length ? `<p class="text-sm mt-2"><a href="/challenges" class="underline text-slate-300">See all ${data.challenges.length} challenges</a></p>` : '');
    const say = (id, text, good) => { const m = el.querySelector(`[data-msg="${id}"]`); if (m) { m.textContent = text; m.className = 'text-sm mt-2 ' + (good ? 'text-emerald-400' : 'text-rose-400'); } };
    el.querySelectorAll('[data-claim]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await api(`/api/challenges/${b.dataset.claim}/claim`, {});
        say(b.dataset.claim, `+${fmt(r.reward)} reward tokens${r.capped ? ' (daily limit reached)' : ''}!`, true);
        POC.fx?.coinsAt(b, 14); POC.pop?.celebrate(`🏆 Challenge complete! +${fmt(r.reward)}`);
        POC.refresh?.(); setTimeout(() => render(el, opts), 900);
      } catch (e) { say(b.dataset.claim, e.message); b.disabled = false; }
    }));
    el.querySelectorAll('[data-submit]').forEach((f) => f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const id = f.dataset.submit;
      try {
        await api(`/api/challenges/${id}/submit`, { post: f.post.value, note: f.note.value });
        say(id, 'Sent for review. You get your reward when it is approved.', true); setTimeout(() => render(el, opts), 900);
      } catch (e) { say(id, e.message); }
    }));
  }
  POC.Challenges = { render };
  // Auto-render any container on the page.
  const boot = () => {
    const full = document.getElementById('challenges-list');
    if (full) render(full);
    const home = document.getElementById('home-challenges-list');
    if (home) render(home, { compact: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
