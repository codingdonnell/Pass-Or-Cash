// Pass or Cash: shared post cards for player pages and the public feed (photos, videos, locked posts,
// like / dislike, delete, report). Media for locked posts is only ever served by the server to the owner
// and the friends they picked; this file just shows the placeholder.
window.POC = window.POC || {};
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  POC.esc = POC.esc || esc;
  POC.fmtTokens = (n) => { n = Number(n) || 0; return Number.isInteger(n) ? String(n) : n.toFixed(1); };

  function mediaHtml(p) {
    if (p.locked) {
      return `<div class="aspect-square grid place-items-center bg-dark-900 text-center p-6">
        <div><div class="text-5xl mb-2">🔒</div><p class="font-bold">Locked</p>
        <p class="text-xs text-slate-400 mt-1">Only friends $${esc(p.author.username)} picked can see this ${p.kind === 'video' ? 'video' : 'photo'}.</p></div></div>`;
    }
    if (p.kind === 'photo') return `<img src="${p.media}" alt="${esc(p.caption || 'Photo')}" loading="lazy" class="w-full aspect-square object-cover bg-black">`;
    return `<video src="${p.media}" controls playsinline preload="metadata" class="w-full aspect-[9/12] object-cover bg-black"></video>`;
  }

  POC.postCard = (p, { showAuthor = false } = {}) => {
    const active = 'bg-indigo-600 text-white', idle = 'bg-dark-700 hover:bg-dark-600';
    const reactions = p.locked || p.visibility !== 'public' ? '' : `
      <div class="flex items-center gap-2">
        <button data-react="like" ${p.canReact ? '' : 'disabled'} title="${p.canReact ? 'Like: gives the poster half a token' : 'Likes'}"
          class="px-3 py-1 rounded-lg text-sm ${p.myReaction === 'like' ? active : idle} disabled:opacity-70 disabled:cursor-default">👍 <span>${p.likes || 0}</span></button>
        <button data-react="dislike" ${p.canReact ? '' : 'disabled'} title="${p.canReact ? 'Dislike: takes half a reward token from the poster' : 'Dislikes'}"
          class="px-3 py-1 rounded-lg text-sm ${p.myReaction === 'dislike' ? 'bg-rose-600 text-white' : idle} disabled:opacity-70 disabled:cursor-default">👎 <span>${p.dislikes || 0}</span></button>
      </div>`;
    const badge = p.visibility === 'locked' && !p.locked ? '<span class="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">🔒 Friends only</span>' : '';
    const action = p.mine
      ? `<button data-del class="text-xs text-rose-300 hover:text-rose-200 shrink-0">Delete</button>`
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

  // Wire up the buttons in `container`. posts: array of post objects (mutated in place); onChange re-renders.
  POC.bindPosts = (container, posts, onChange) => {
    const find = (el) => posts.find((p) => String(p.id) === el.closest('[data-post]').dataset.post);
    container.querySelectorAll('[data-react]').forEach((b) => b.addEventListener('click', async () => {
      if (!window.POC?.me) { POC.openAuth?.('login'); return; }
      const p = find(b);
      const want = p.myReaction === b.dataset.react ? null : b.dataset.react;
      b.disabled = true;
      const r = await fetch(`/api/posts/${p.id}/react`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reaction: want }) });
      const d = await r.json().catch(() => ({}));
      b.disabled = false;
      if (!r.ok) {
        if (r.status === 403 && POC.showJoin) POC.showJoin(); else alert(d.error || 'Could not save that.');
        return;
      }
      Object.assign(p, { myReaction: d.reaction, likes: d.likes, dislikes: d.dislikes });
      onChange();
    }));
    container.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const p = find(b);
      if (!confirm('Delete this post? A public post deleted within 24 hours gives back its half-token reward.')) return;
      const r = await fetch('/api/posts/' + p.id, { method: 'DELETE' });
      if (!r.ok) { alert('Could not delete.'); return; }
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
