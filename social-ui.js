// Pass or Cash wave 1 social, on every page (loaded by pop.js):
//   🔔 bell in the header with an unread badge → notifications sheet (mark read / all read, per-type settings, and a
//      friendly "Turn on alerts" card for Web Push — permission is only ever asked after a tap, never on page load)
//   POC.openComments(post)  comment sheet: threads + one-level replies, @mention autocomplete, ♥ likes, delete / hide /
//                           report, owner's "Turn comments off"
//   POC.openRepost(post)    repost to your followers with an optional quote (≤200), or undo
//   POC.toggleSave(post)    🔖 save / unsave
//   POC.follow(username, state) follow / unfollow / cancel a request
//   POC.mentionInput(textarea) @mention autocomplete on any text box
//   POC.openFollowList(username, which) followers / following list
window.POC = window.POC || {};
(() => {
  if (window.__pocSocial) return;
  window.__pocSocial = true;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (method, path, body) => {
    const r = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Try again.'), { status: r.status, data: d });
    return d;
  };
  const needLogin = () => { if (!POC.me) { POC.openAuth?.('login'); return true; } return false; };
  const gate = (e) => (e && e.data && POC.handleGate?.(e.data));
  const ago = (t) => {
    const s = Math.max(1, (Date.now() - new Date(t).getTime()) / 1000);
    if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 604800) return Math.floor(s / 86400) + 'd'; return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  };
  const av = (u) => (u?.avatarUrl ? `<img src="${esc(u.avatarUrl)}" alt="">` : `<span>${esc(u?.avatar || '🙂')}</span>`);
  // @mentions → links. known: the usernames the server resolved (comments); without it every @handle links (captions).
  POC.linkify = (text, known) => {
    const set = known ? new Set(known.map((x) => String(x).toLowerCase())) : null;
    const html = esc(text).replace(/(^|[^A-Za-z0-9_@$.&;])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])/g, (m, pre, name) =>
      (!set || set.has(name.toLowerCase()) ? `${pre}<a class="mention" href="/u/${encodeURIComponent(name)}">@${name}</a>` : m));
    // Wave 2: #hashtags → their page.
    return html.replace(/(^|[^A-Za-z0-9_&#;])#([A-Za-z][A-Za-z0-9_]{1,29})(?![A-Za-z0-9_])/g, (m, pre, t) => `${pre}<a class="hashtag" href="/explore/tags/${t.toLowerCase()}">#${t}</a>`);
  };
  function toast(html, ms = 3200, href) {
    document.querySelectorAll('.soc-toast').forEach((x) => x.remove());
    const el = document.createElement(href ? 'a' : 'div'); el.className = 'soc-toast'; el.setAttribute('role', 'status');
    if (href) el.href = href;
    el.innerHTML = html; document.body.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }
  POC.socialToast = toast;

  // ---------- Bottom sheet ----------
  function sheet({ title, cls = '', wrapCls = '', label }) {
    const wrap = document.createElement('div');
    wrap.className = 'soc-sheet-wrap ' + wrapCls;
    wrap.innerHTML = `<div class="soc-sheet ${cls}" role="dialog" aria-modal="true" aria-label="${esc(label || title)}"><div class="soc-grab md:hidden" aria-hidden="true"></div>
      <div class="soc-head"><h2>${title}</h2><button type="button" class="soc-x" aria-label="Close">×</button></div><div class="soc-body"></div><div class="soc-foot hidden"></div></div>`;
    document.body.appendChild(wrap);
    const prevOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const close = () => { wrap.remove(); document.body.style.overflow = prevOverflow; document.removeEventListener('keydown', onKey); s.onClose?.(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    wrap.querySelector('.soc-x').addEventListener('click', close);
    const s = { wrap, el: wrap.querySelector('.soc-sheet'), head: wrap.querySelector('.soc-head'), body: wrap.querySelector('.soc-body'), foot: wrap.querySelector('.soc-foot'), close };
    return s;
  }
  POC.sheet = sheet; // wave 2 (stories, polls, schedules, duets) reuses the bottom sheet

  // ---------- @mention autocomplete ----------
  POC.mentionInput = (ta, host = ta.parentElement) => {
    if (!ta || ta.dataset.mentions) return; ta.dataset.mentions = '1';
    let menu = null, items = [], sel = 0, tok = null, t = 0, seq = 0;
    const closeMenu = () => { menu?.remove(); menu = null; items = []; };
    const token = () => {
      const v = ta.value.slice(0, ta.selectionStart);
      const m = /(^|[^A-Za-z0-9_@$.])@([A-Za-z0-9_]{1,20})$/.exec(v);
      return m ? { q: m[2], start: v.length - m[2].length - 1, end: ta.selectionStart } : null;
    };
    const pick = (u) => {
      if (!tok) return;
      ta.value = ta.value.slice(0, tok.start) + '@' + u.username + ' ' + ta.value.slice(tok.end);
      const pos = tok.start + u.username.length + 2; ta.setSelectionRange(pos, pos); ta.focus();
      closeMenu(); ta.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const draw = () => {
      if (!items.length) { closeMenu(); return; }
      if (!menu) { menu = document.createElement('div'); menu.className = 'soc-menu'; menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', 'Mention someone'); if (getComputedStyle(host).position === 'static') host.style.position = 'relative'; host.appendChild(menu); }
      menu.innerHTML = items.map((u, i) => `<button type="button" role="option" aria-selected="${i === sel}" data-i="${i}">${u.avatarUrl ? `<img src="${esc(u.avatarUrl)}" alt="">` : `<span class="e">${esc(u.avatar)}</span>`}<span>@${esc(u.username)}</span></button>`).join('');
      menu.querySelectorAll('button').forEach((b) => b.addEventListener('mousedown', (e) => { e.preventDefault(); pick(items[+b.dataset.i]); }));
    };
    ta.addEventListener('input', () => {
      tok = token(); clearTimeout(t);
      if (!tok || !POC.me) { closeMenu(); return; }
      const my = ++seq;
      t = setTimeout(async () => {
        const d = await api('GET', '/api/mentions/suggest?q=' + encodeURIComponent(tok.q)).catch(() => ({ users: [] }));
        if (my !== seq) return;
        items = d.users || []; sel = 0; draw();
      }, 120);
    });
    ta.addEventListener('keydown', (e) => {
      if (!menu) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; draw(); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(items[sel]); }
      else if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); }
    });
    ta.addEventListener('blur', () => setTimeout(closeMenu, 150));
  };

  // ---------- Comments ----------
  POC.openComments = async (post, opts = {}) => {
    const s = sheet({ title: '💬 Comments <span class="soc-count text-sm font-bold text-slate-400"></span>', label: 'Comments' });
    s.el.dataset.comments = post.id;
    s.foot.classList.remove('hidden');
    let data = null, replyTo = null;
    const setCount = (n) => { s.head.querySelector('.soc-count').textContent = n ? `(${n})` : ''; post.commentCount = n; opts.onCount?.(n); };
    const row = (c, reply) => `<div class="soc-c${reply ? ' reply' : ''}${c.hidden ? ' hidden-c' : ''}" data-c="${c.id}">
        <a class="av" href="/u/${encodeURIComponent(c.author.username)}" aria-label="$${esc(c.author.username)}">${av(c.author)}</a>
        <div class="min-w-0 flex-1"><p><a class="nm hover:underline" href="/u/${encodeURIComponent(c.author.username)}">$${esc(c.author.username)}</a>${c.subscriber ? ' <span class="w3-subpill" title="Subscriber">⭐ Sub</span>' : ''} <span class="text-[11px] text-slate-400">${ago(c.at)}</span>
          ${c.hidden ? `<span class="text-[11px] font-bold text-amber-300">· hidden${c.hiddenBy === 'reports' ? ' after reports' : ''}</span>` : ''}</p>
          <p class="tx">${POC.linkify(c.text, c.mentions)}</p>
          <div class="meta">${data.canComment && !c.hidden ? `<button type="button" data-reply="${reply ? c.parentId : c.id}" data-name="${esc(c.author.username)}">Reply</button>` : ''}
            ${c.canHide ? `<button type="button" data-hide="${c.id}" data-on="${c.hidden ? 0 : 1}">${c.hidden ? 'Unhide' : 'Hide'}</button>` : ''}
            ${c.canDelete ? `<button type="button" data-del="${c.id}">Delete</button>` : ''}
            ${c.canReport && !c.hidden ? `<button type="button" data-rep="${c.id}">Report</button>` : ''}</div></div>
        ${c.hidden ? '' : `<button type="button" class="soc-like" data-like="${c.id}" aria-pressed="${!!c.liked}" aria-label="Like comment"${c.mine ? ' disabled' : ''}><span class="h">❤️</span><span>${c.likes || ''}</span></button>`}</div>`;
    const draw = () => {
      setCount(data.count);
      const owner = data.isOwner ? `<div class="flex items-center justify-between gap-3 px-1 py-2 text-sm"><span class="text-slate-300">${data.commentsOff ? '🔕 Comments are off for this post' : 'Comments are on'}</span>
          <button type="button" class="soc-act" data-off="${data.commentsOff ? 0 : 1}">${data.commentsOff ? 'Turn comments on' : 'Turn comments off'}</button></div>` : '';
      s.body.innerHTML = owner + (data.comments.length
        ? data.comments.map((c) => row(c) + c.replies.map((r) => row(r, true)).join('')).join('')
        : (POC.pop?.empty ? POC.pop.empty('💬', data.commentsOff ? 'Comments are off' : 'No comments yet', data.commentsOff ? '' : 'Start the conversation.') : '<p class="text-center text-slate-400 py-8">No comments yet.</p>'));
      bind();
      if (opts.focus) { const el = s.body.querySelector(`[data-c="${CSS.escape(String(opts.focus))}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('pop-focus'); } opts.focus = null; }
    };
    const drawFoot = () => {
      if (!POC.me) { s.foot.innerHTML = '<button type="button" class="soc-send w-full" data-login>Log in to comment</button>'; s.foot.querySelector('[data-login]').onclick = () => { s.close(); POC.openAuth?.('login'); }; return; }
      if (!data.canComment) { s.foot.innerHTML = `<p class="text-center text-sm text-slate-400 py-1">${data.commentsOff ? 'Comments are turned off for this post.' : esc(data.commentLimit || 'You can\'t comment on this post.')}</p>`; return; }
      s.foot.innerHTML = `<p class="soc-replying hidden text-xs text-cyan-200 mb-1 px-1"></p><form class="flex gap-2 items-end"><textarea class="soc-input" rows="1" maxlength="${data.max}" placeholder="Add a comment… @ to mention" aria-label="Write a comment"></textarea>
        <button class="soc-send" disabled>Post</button></form><p class="soc-err text-xs text-rose-300 mt-1 px-1"></p>`;
      const ta = s.foot.querySelector('textarea'), btn = s.foot.querySelector('.soc-send'), err = s.foot.querySelector('.soc-err');
      POC.mentionInput(ta, s.foot);
      ta.addEventListener('input', () => { btn.disabled = !ta.value.trim(); ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; });
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !s.foot.querySelector('.soc-menu')) { e.preventDefault(); if (!btn.disabled) s.foot.querySelector('form').requestSubmit(); } });
      s.foot.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault(); btn.disabled = true; err.textContent = '';
        try {
          const d = await api('POST', `/api/posts/${post.id}/comments`, { text: ta.value, parentId: replyTo?.id || null });
          ta.value = ''; ta.style.height = ''; setReply(null);
          if (d.comment.parentId) data.comments.find((c) => c.id === d.comment.parentId)?.replies.push(d.comment); else data.comments.unshift(d.comment);
          data.count = d.count; draw();
          s.body.querySelector(`[data-c="${d.comment.id}"]`)?.scrollIntoView({ block: 'nearest' });
        } catch (x) { if (!gate(x)) err.textContent = x.message; btn.disabled = !ta.value.trim(); }
      });
      if (opts.autofocus !== false && matchMedia('(hover: hover)').matches) ta.focus();
    };
    const setReply = (r) => {
      replyTo = r;
      const el = s.foot.querySelector('.soc-replying'); if (!el) return;
      el.classList.toggle('hidden', !r);
      el.innerHTML = r ? `↩ Replying to $${esc(r.name)} · <button type="button" class="underline">cancel</button>` : '';
      el.querySelector('button')?.addEventListener('click', () => setReply(null));
    };
    const find = (id) => { for (const c of data.comments) { if (c.id === id) return c; const r = c.replies.find((x) => x.id === id); if (r) return r; } return null; };
    function bind() {
      s.body.querySelectorAll('[data-reply]').forEach((b) => b.addEventListener('click', () => {
        if (needLogin()) return;
        setReply({ id: +b.dataset.reply, name: b.dataset.name });
        const ta = s.foot.querySelector('textarea'); if (!ta) return;
        if (b.dataset.name !== POC.me.username && !ta.value.includes('@' + b.dataset.name)) ta.value = `@${b.dataset.name} ` + ta.value;
        ta.focus(); ta.dispatchEvent(new Event('input'));
      }));
      s.body.querySelectorAll('[data-like]').forEach((b) => b.addEventListener('click', async () => {
        if (needLogin()) return;
        const c = find(+b.dataset.like), want = !c.liked;
        try { const d = await api('POST', `/api/comments/${c.id}/like`, { liked: want }); c.liked = d.liked; c.likes = d.likes; b.setAttribute('aria-pressed', String(d.liked)); b.lastElementChild.textContent = d.likes || '';
          if (d.liked) { const r = b.getBoundingClientRect(); POC.fx?.heart(r.left + r.width / 2, r.top); } }
        catch (x) { if (!gate(x)) toast(esc(x.message)); }
      }));
      s.body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
        if (!confirm('Delete this comment? Its replies go too.')) return;
        try { const d = await api('DELETE', `/api/comments/${b.dataset.del}`); data = await api('GET', `/api/posts/${post.id}/comments`); data.count = d.count; draw(); } catch (x) { toast(esc(x.message)); }
      }));
      s.body.querySelectorAll('[data-hide]').forEach((b) => b.addEventListener('click', async () => {
        try { await api('POST', `/api/comments/${b.dataset.hide}/hide`, { hidden: b.dataset.on === '1' }); data = await api('GET', `/api/posts/${post.id}/comments`); draw(); } catch (x) { toast(esc(x.message)); }
      }));
      s.body.querySelectorAll('[data-rep]').forEach((b) => b.addEventListener('click', async () => {
        const reason = prompt('Why are you reporting this comment? (harassment, hate, spam, nudity, other)');
        if (reason === null) return;
        try { const d = await api('POST', `/api/comments/${b.dataset.rep}/report`, { reason }); b.textContent = 'Reported'; b.disabled = true; if (d.hidden) { data = await api('GET', `/api/posts/${post.id}/comments`); draw(); } }
        catch (x) { toast(esc(x.message)); }
      }));
      s.body.querySelector('[data-off]')?.addEventListener('click', async (e) => {
        try { const d = await api('PUT', `/api/posts/${post.id}/comments-off`, { off: e.currentTarget.dataset.off === '1' }); data.commentsOff = d.commentsOff; data.canComment = !d.commentsOff; post.commentsOff = d.commentsOff; draw(); drawFoot(); }
        catch (x) { toast(esc(x.message)); }
      });
    }
    s.body.innerHTML = '<p class="text-center text-slate-400 py-10">Loading…</p>';
    try { data = await api('GET', `/api/posts/${post.id}/comments`); }
    catch (x) { s.body.innerHTML = `<p class="text-center text-slate-300 py-10">${esc(x.message)}</p>`; return s; }
    draw(); drawFoot();
    return s;
  };

  // ---------- Save / repost / follow ----------
  POC.toggleSave = async (post, btn) => {
    if (needLogin()) return null;
    const want = !post.saved;
    try {
      await api(want ? 'POST' : 'DELETE', `/api/posts/${post.id}/save`);
      post.saved = want;
      if (btn) { btn.setAttribute('aria-pressed', String(want)); btn.setAttribute('aria-label', want ? 'Saved' : 'Save'); const l = btn.querySelector('.lbl'); if (l) l.textContent = want ? 'Saved' : 'Save'; }
      toast(want ? '🔖 Saved. Find it in the Saved tab on your page.' : 'Removed from Saved', 2200);
      return want;
    } catch (x) { toast(esc(x.message)); return null; }
  };
  POC.openRepost = (post, onDone) => {
    if (needLogin()) return;
    const s = sheet({ title: post.reposted ? '↻ Your repost' : '↻ Repost', label: 'Repost', cls: 'right' });
    s.body.innerHTML = `<div class="space-y-3 py-2"><p class="text-sm text-slate-300">Share $${esc(post.author.username)}'s ${post.kind === 'reel' ? 'reel' : 'post'} with your followers. They'll see it in their Following feed with <b class="text-emerald-300">↻ reposted by you</b>. Reposts earn no tokens.</p>
      <div class="relative"><textarea class="soc-input" rows="3" maxlength="200" placeholder="Add a quote (optional)… @ to mention" aria-label="Quote">${esc(post.repostQuote || '')}</textarea></div>
      <p class="text-xs text-slate-400 text-right"><span class="q-n">0</span>/200</p><p class="r-err text-sm text-rose-300"></p>
      <div class="flex gap-2">${post.reposted ? '<button type="button" class="soc-act flex-1 justify-center py-2.5" data-undo>Undo repost</button>' : ''}<button type="button" class="soc-send flex-1" data-go>${post.reposted ? 'Update quote' : '↻ Repost'}</button></div></div>`;
    const ta = s.body.querySelector('textarea'), n = s.body.querySelector('.q-n'), err = s.body.querySelector('.r-err');
    POC.mentionInput(ta); const cnt = () => { n.textContent = ta.value.length; }; ta.addEventListener('input', cnt); cnt();
    s.body.querySelector('[data-go]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try { const d = await api('POST', `/api/posts/${post.id}/repost`, { quote: ta.value }); Object.assign(post, { reposted: true, repostCount: d.repostCount, repostQuote: d.quote }); s.close(); toast('↻ Reposted to your followers', 2400); onDone?.(); }
      catch (x) { if (!gate(x)) err.textContent = x.message; e.currentTarget.disabled = false; }
    });
    s.body.querySelector('[data-undo]')?.addEventListener('click', async () => {
      try { const d = await api('DELETE', `/api/posts/${post.id}/repost`); Object.assign(post, { reposted: false, repostCount: d.repostCount, repostQuote: '' }); s.close(); toast('Repost removed', 2000); onDone?.(); }
      catch (x) { err.textContent = x.message; }
    });
  };
  // state: 'none' | 'following' | 'requested'. Returns the new state.
  POC.follow = async (username, state) => {
    if (needLogin()) return state;
    try {
      if (state === 'none') { const d = await api('POST', `/api/users/${encodeURIComponent(username)}/follow`); if (d.follow === 'requested') toast(`🔐 Request sent. $${esc(username)} approves followers.`); return d.follow; }
      if (state === 'following' && !confirm(`Unfollow $${username}?`)) return state;
      const d = await api('DELETE', `/api/users/${encodeURIComponent(username)}/follow`); return d.follow;
    } catch (x) { if (!gate(x)) toast(esc(x.message)); return state; }
  };
  POC.followLabel = (st) => (st === 'following' ? 'Following' : st === 'requested' ? 'Requested' : 'Follow');
  POC.bindFollow = (root) => {
    root.querySelectorAll('[data-follow]').forEach((b) => {
      if (b.dataset.bound) return; b.dataset.bound = '1';
      b.addEventListener('click', async (e) => {
        e.preventDefault(); e.stopPropagation();
        const st = await POC.follow(b.dataset.follow, b.dataset.state || 'none');
        document.querySelectorAll(`[data-follow="${CSS.escape(b.dataset.follow)}"]`).forEach((x) => { x.dataset.state = st; x.textContent = POC.followLabel(st); x.classList.toggle('on', st !== 'none'); });
        POC.onFollowChange?.(b.dataset.follow, st);
      });
    });
  };
  POC.openFollowList = async (username, which) => {
    const s = sheet({ title: which === 'following' ? 'Following' : 'Followers', cls: 'right' });
    s.body.innerHTML = '<p class="text-center text-slate-400 py-8">Loading…</p>';
    try {
      const d = await api('GET', `/api/users/${encodeURIComponent(username)}/${which}`);
      s.body.innerHTML = d.users.length ? d.users.map((u) => `<div class="soc-c items-center"><a class="av" href="/u/${encodeURIComponent(u.username)}">${av(u)}</a>
          <a class="nm flex-1 truncate hover:underline" href="/u/${encodeURIComponent(u.username)}">$${esc(u.username)}</a>
          ${u.isMe || !POC.me ? '' : `<button type="button" class="soc-follow${u.follow !== 'none' ? ' on' : ''}" data-follow="${esc(u.username)}" data-state="${u.follow}">${POC.followLabel(u.follow)}</button>`}</div>`).join('')
        : (POC.pop?.empty ? POC.pop.empty(which === 'following' ? '🧭' : '👥', which === 'following' ? 'Not following anyone yet' : 'No followers yet') : '');
      POC.bindFollow(s.body);
    } catch (x) { s.body.innerHTML = `<p class="text-center text-slate-300 py-8">🔐 ${esc(x.message)}</p>`; }
  };

  // ---------- 🔔 Bell + notifications ----------
  let unread = 0, bell = null;
  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  function setUnread(n) {
    unread = Math.max(0, n | 0);
    if (!bell) return;
    const b = bell.querySelector('.soc-badge');
    b.textContent = unread > 99 ? '99+' : unread; b.classList.toggle('hidden', !unread);
    bell.setAttribute('aria-label', unread ? `Notifications, ${unread} unread` : 'Notifications');
  }
  function mountBell() {
    const me = POC.me;
    const area = document.getElementById('account-area');
    if (!area) return;
    if (!me) { bell?.remove(); bell = null; return; }
    if (!bell) {
      bell = document.createElement('button'); bell.type = 'button'; bell.id = 'soc-bell'; bell.className = 'soc-bell';
      bell.innerHTML = '<span class="pi" aria-hidden="true">' + (POC.icon ? POC.icon('bell', 21) : '🔔') + '</span><span class="soc-badge hidden"></span>';
      bell.addEventListener('click', openBell);
      // Desktop: in the account buttons. Phone (account buttons live in the ☰ menu): right before the ☰ button.
      const mq = matchMedia('(max-width: 767.98px)');
      const place = () => {
        if (!bell) return;
        if (mq.matches) { const menu = document.getElementById('menu-btn'); if (menu) { menu.insertAdjacentElement('beforebegin', bell); bell.classList.add('soc-bell-phone'); return; } }
        bell.classList.remove('soc-bell-phone');
        const mp = document.getElementById('messages-btn') || document.getElementById('mypage-btn');
        if (mp) mp.insertAdjacentElement('beforebegin', bell); else area.prepend(bell);
      };
      place(); setTimeout(place, 0);
      mq.addEventListener?.('change', place);
    }
    setUnread(me.notifUnread || 0);
  }
  async function pushState() {
    if (!pushSupported()) return { supported: false };
    const reg = await navigator.serviceWorker.getRegistration('/').catch(() => null);
    const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
    return { supported: true, permission: Notification.permission, subscribed: !!sub, reg, sub };
  }
  const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...raw].map((c) => c.charCodeAt(0))); };
  // Only ever called from a tap on "Turn on".
  POC.enablePush = async () => {
    const k = await api('GET', '/api/push/key').catch(() => ({}));
    if (!k.enabled || !pushSupported()) { toast('Alerts aren\'t available in this browser. Install the app or try Chrome.'); return false; }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast(perm === 'denied' ? 'Alerts are blocked. Allow notifications for this site in your browser settings.' : 'No problem. You can turn alerts on anytime from the 🔔.'); return false; }
    let reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(k.publicKey) });
    await api('POST', '/api/push/subscribe', { subscription: sub.toJSON() });
    toast('🔔 Alerts on. We\'ll ping you here.', 2600);
    return true;
  };
  POC.disablePush = async () => {
    const st = await pushState();
    if (st.sub) { await api('POST', '/api/push/unsubscribe', { endpoint: st.sub.endpoint }).catch(() => {}); await st.sub.unsubscribe().catch(() => {}); }
    toast('Alerts off on this device.', 2000);
  };
  const DISMISS = 'poc_push_card_dismissed';
  async function pushCardHtml() {
    if (!pushSupported()) return '';
    const st = await pushState();
    if (st.permission !== 'default' || st.subscribed) return '';
    try { if (Date.now() - Number(localStorage.getItem(DISMISS) || 0) < 7 * 864e5) return ''; } catch {}
    return `<div class="soc-pushcard" data-pushcard><p class="font-extrabold">🔔 Never miss a moment</p><p class="text-sm text-slate-200 mt-1">Get an alert when someone comments, follows you or goes live, even when Pass or Cash is closed.</p>
      <div class="flex gap-2 mt-3"><button type="button" class="soc-send flex-1" data-push-on>Turn on alerts</button><button type="button" class="soc-act" data-push-later>Not now</button></div></div>`;
  }
  let bellSheet = null;
  async function openBell() {
    if (needLogin()) return;
    if (bellSheet) { bellSheet.close(); return; }
    const s = bellSheet = sheet({ title: 'Notifications', cls: 'right', wrapCls: 'top-right' });
    s.onClose = () => { bellSheet = null; };
    s.head.insertAdjacentHTML('beforeend', '');
    s.head.querySelector('h2').insertAdjacentHTML('afterend', `<div class="soc-tabs" role="tablist"><button type="button" role="tab" data-tab="all" aria-selected="true">All</button><button type="button" role="tab" data-tab="settings" aria-selected="false">⚙️ Settings</button></div>`);
    let tab = 'all', list = [], next = null;
    const tabs = s.head.querySelectorAll('[data-tab]');
    tabs.forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; tabs.forEach((x) => x.setAttribute('aria-selected', String(x === b))); draw(); }));
    const item = (n) => `<a class="soc-n${n.read ? '' : ' unread'}" href="${esc(n.link || '#')}" data-n="${n.id}">
        <span class="ic">${n.actor ? av(n.actor) : `<span>${esc(n.icon)}</span>`}${n.actor ? `<span class="k">${esc(n.icon)}</span>` : ''}</span>
        <span class="flex-1 min-w-0 text-sm"><span class="block">${n.actor ? `<b>$${esc(n.actor.username)}</b> ` : ''}${esc(n.text)}</span><span class="text-xs text-slate-400">${ago(n.at)}</span></span>
        ${n.read ? '' : '<span class="dot" aria-label="unread"></span>'}</a>`;
    async function drawAll() {
      s.foot.classList.remove('hidden');
      s.foot.innerHTML = `<div class="flex justify-between items-center gap-2"><span class="text-xs text-slate-400">${unread ? `${unread} unread` : 'All caught up ✨'}</span><button type="button" class="soc-act" data-allread ${unread ? '' : 'disabled'}>✓ Mark all read</button></div>`;
      s.foot.querySelector('[data-allread]').addEventListener('click', async () => { const d = await api('POST', '/api/notifications/read', { all: true }); setUnread(d.unread); list.forEach((n) => { n.read = true; }); draw(); });
      const card = await pushCardHtml();
      s.body.innerHTML = card + (list.length ? list.map(item).join('') + (next ? '<button type="button" class="soc-act w-full justify-center mt-2" data-more>Load more</button>' : '')
        : (POC.pop?.empty ? POC.pop.empty('🔔', 'Nothing yet', 'Likes, comments and follows show up here.') : ''));
      s.body.querySelector('[data-push-on]')?.addEventListener('click', async () => { if (await POC.enablePush().catch(() => false)) s.body.querySelector('[data-pushcard]')?.remove(); });
      s.body.querySelector('[data-push-later]')?.addEventListener('click', () => { try { localStorage.setItem(DISMISS, String(Date.now())); } catch {} s.body.querySelector('[data-pushcard]')?.remove(); });
      s.body.querySelectorAll('[data-n]').forEach((a) => a.addEventListener('click', async (e) => {
        const n = list.find((x) => String(x.id) === a.dataset.n);
        if (!n.read) { e.preventDefault(); const d = await api('POST', '/api/notifications/read', { ids: [n.id] }).catch(() => null); if (d) setUnread(d.unread); n.read = true; if (n.link) location.href = n.link; else draw(); }
        else if (!n.link) e.preventDefault();
      }));
      s.body.querySelector('[data-more]')?.addEventListener('click', async () => { const d = await api('GET', '/api/notifications?before=' + next); list.push(...d.notifications); next = d.next; draw(); });
    }
    async function drawSettings() {
      s.foot.classList.add('hidden');
      s.body.innerHTML = '<p class="text-center text-slate-400 py-8">Loading…</p>';
      const d = await api('GET', '/api/notifications/settings');
      const st = await pushState();
      const deviceOn = st.subscribed && st.permission === 'granted';
      const tg = (key, kind, on) => `<button type="button" class="soc-toggle" role="switch" aria-checked="${on}" aria-label="${kind === 'app' ? 'Bell' : 'Push'}: ${esc(key)}" data-g="${key}" data-k="${kind}"></button>`;
      s.body.innerHTML = `<div class="soc-pushcard"><p class="font-extrabold">📲 Alerts on this device</p><p class="text-sm text-slate-200 mt-1">${!st.supported || !d.push.available ? 'This browser can\'t get push alerts. Install the app (Share → Add to Home Screen on iPhone) or use Chrome.'
          : st.permission === 'denied' ? 'Blocked in your browser settings. Allow notifications for this site to turn them on.' : deviceOn ? 'On. You\'ll get alerts here even when the app is closed.' : 'Off on this device.'}</p>
        ${st.supported && d.push.available && st.permission !== 'denied' ? `<button type="button" class="${deviceOn ? 'soc-act' : 'soc-send'} mt-3" data-device="${deviceOn ? 'off' : 'on'}">${deviceOn ? 'Turn off on this device' : 'Turn on alerts'}</button>` : ''}</div>
        <div class="flex justify-end gap-5 text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2 mt-3"><span>Bell</span><span>Push</span></div>
        ${d.groups.map((g) => `<div class="flex items-center gap-3 py-2.5 px-2 border-b border-white/5"><span class="flex-1 text-sm">${esc(g.label)}</span>${tg(g.key, 'app', g.app)}${tg(g.key, 'push', g.push)}</div>`).join('')}`;
      s.body.querySelectorAll('.soc-toggle').forEach((t) => t.addEventListener('click', async () => {
        const on = t.getAttribute('aria-checked') !== 'true';
        t.setAttribute('aria-checked', String(on));
        await api('PUT', '/api/notifications/settings', { groups: { [t.dataset.g]: { [t.dataset.k]: on } } }).catch((x) => { t.setAttribute('aria-checked', String(!on)); toast(esc(x.message)); });
      }));
      s.body.querySelector('[data-device]')?.addEventListener('click', async (e) => { if (e.currentTarget.dataset.device === 'on') await POC.enablePush().catch(() => {}); else await POC.disablePush(); drawSettings(); });
    }
    const draw = () => (tab === 'all' ? drawAll() : drawSettings());
    s.body.innerHTML = '<p class="text-center text-slate-400 py-8">Loading…</p>';
    try { const d = await api('GET', '/api/notifications'); list = d.notifications; next = d.next; setUnread(d.unread); } catch {}
    draw();
  }
  POC.openBell = openBell;

  // Live updates over the notice socket (notify.js): badge + a small toast.
  window.addEventListener('poc:notice', (e) => {
    const m = e.detail || {};
    if (m.type === 'notification') {
      setUnread(m.unread);
      if (bell) { bell.classList.remove('ring'); void bell.offsetWidth; bell.classList.add('ring'); }
      const n = m.item;
      if (n && !bellSheet && !document.hidden) toast(`<span class="text-xl">${esc(n.icon)}</span><span class="min-w-0"><span class="block truncate">${n.actor ? `<b>$${esc(n.actor.username)}</b> ` : ''}${esc(n.text)}</span></span>`, 4200, n.link || undefined);
    }
    if (m.type === 'notification-read') setUnread(m.unread);
  });
  // @mention autocomplete on the post composer's caption (and any box marked data-mention-input).
  const attachInputs = () => document.querySelectorAll('#c-caption, [data-mention-input]').forEach((el) => {
    if (el.dataset.mentions) return;
    const w = document.createElement('div'); w.className = 'relative w-full max-w-xl'; el.parentElement.insertBefore(w, el); w.appendChild(el);
    POC.mentionInput(el, w);
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attachInputs); else attachInputs();
  document.addEventListener('poc:me', mountBell);
  if (POC.me !== undefined) mountBell();
})();
