// Wave 2 Search & Explore: search (players, posts by caption, hashtags), #hashtags in captions and comments, hashtag
// pages, trending hashtags (last 24 h), trending posts and reels, and suggested creators.
// Everything respects blocks (either direction), private accounts (their posts only reach followers / mutual friends)
// and banned / removed content, through access.authorFilter and posts.shapeRows.
const db = require('./db');
const access = require('./access');
const posts = require('./posts');
const pool = () => db.pool;
const clock = { now: () => Date.now() };

// A hashtag: # then a letter, then letters, digits or _ (2-30 characters in all). Stored lowercase.
const TAG_RE = /(^|[^A-Za-z0-9_&#])#([A-Za-z][A-Za-z0-9_]{1,29})(?![A-Za-z0-9_])/g;
const MAX_TAGS = 20;
function parseTags(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(TAG_RE)) { out.add(m[2].toLowerCase()); if (out.size >= MAX_TAGS) break; }
  return [...out];
}
const cleanTag = (t) => { const s = String(t || '').replace(/^#/, '').trim().toLowerCase(); return /^[a-z][a-z0-9_]{1,29}$/.test(s) ? s : null; };

async function indexPost(postId) {
  const p = (await pool().query('SELECT id, user_id, caption, created_at FROM posts WHERE id = $1', [postId])).rows[0];
  if (!p) return [];
  const tags = parseTags(p.caption);
  for (const t of tags) await pool().query('INSERT INTO hashtags (tag, post_id, comment_id, user_id, created_at) VALUES ($1, $2, 0, $3, $4) ON CONFLICT DO NOTHING', [t, p.id, p.user_id, p.created_at]);
  return tags;
}
async function indexComment(commentId) {
  const c = (await pool().query('SELECT id, post_id, user_id, body, created_at FROM comments WHERE id = $1', [commentId])).rows[0];
  if (!c) return [];
  const tags = parseTags(c.body);
  for (const t of tags) await pool().query('INSERT INTO hashtags (tag, post_id, comment_id, user_id, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [t, c.post_id, c.id, c.user_id, c.created_at]);
  return tags;
}
// Boot: index captions and comments written before hashtags existed (idempotent).
async function backfill() {
  const r = await pool().query("SELECT id FROM posts WHERE caption LIKE '%#%' AND id NOT IN (SELECT post_id FROM hashtags WHERE comment_id = 0)");
  for (const x of r.rows) await indexPost(x.id);
  const c = await pool().query("SELECT id FROM comments WHERE body LIKE '%#%' AND id NOT IN (SELECT comment_id FROM hashtags WHERE comment_id > 0)");
  for (const x of c.rows) await indexComment(x.id);
  return r.rows.length + c.rows.length;
}

// Public, visible posts filter (author filter pushes its params).
async function visibleWhere(viewerId, params, { admin = false } = {}) {
  return "p.visibility = 'public' AND NOT p.removed AND NOT u.is_banned" + await access.authorFilter(viewerId, params, { admin });
}

// Trending hashtags: distinct players using each tag in the last 24 hours, on public posts they may see (captions and
// visible comments).
async function trendingTags(viewerId, { limit = 12, admin = false } = {}) {
  const params = [new Date(clock.now() - 864e5)];
  const w = await visibleWhere(viewerId, params, { admin });
  const r = await pool().query(`SELECT h.tag, count(DISTINCT h.user_id)::int AS people, count(*)::int AS uses FROM hashtags h
      JOIN posts p ON p.id = h.post_id JOIN users u ON u.id = p.user_id
      LEFT JOIN comments c ON c.id = h.comment_id
      WHERE h.created_at > $1 AND ${w} AND (h.comment_id = 0 OR (c.id IS NOT NULL AND NOT c.hidden))
      GROUP BY h.tag ORDER BY people DESC, uses DESC, h.tag LIMIT ${Math.min(50, Math.max(1, limit))}`, params);
  return r.rows.map((x) => ({ tag: x.tag, people: x.people, uses: x.uses }));
}

// Trending: likes + comments + reposts + views, decayed by age (posts from the last 7 days).
function trendScore(p, now) {
  const ageH = Math.max(0, (now - new Date(p.created_at).getTime()) / 3.6e6);
  const pts = Math.max(0, (p.like_count || 0) - 0.5 * (p.dislike_count || 0)) + 2 * (p.comment_count || 0) + 2 * (p.repost_count || 0) + (p.view_count || 0) / 10;
  return (pts + 1) / Math.pow(ageH + 2, 1.5);
}
async function trending(viewerId, { kind = 'posts', limit = 12, admin = false } = {}) {
  const params = [new Date(clock.now() - 7 * 864e5)];
  const w = await visibleWhere(viewerId, params, { admin });
  const r = await pool().query(`SELECT ${posts.LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
    WHERE p.created_at > $1 AND ${w} AND p.kind ${kind === 'reels' ? "= 'reel'" : "<> 'reel'"} ORDER BY p.id DESC LIMIT 400`, params);
  const now = clock.now();
  const rows = r.rows.map((p) => ({ p, s: trendScore(p, now) })).sort((a, b) => b.s - a.s || b.p.id - a.p.id).slice(0, limit).map((x) => x.p);
  return posts.shapeRows(rows, viewerId, { admin });
}

// Suggested creators: active public accounts you don't follow yet (not you, not blocked), ranked by followers and how
// much they posted in the last 14 days; people your follows follow get a boost.
async function suggested(viewerId, { limit = 10 } = {}) {
  const me = viewerId || 0;
  const r = await pool().query(`SELECT u.id, u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo, u.headline
    FROM users u WHERE NOT u.is_banned AND NOT u.private_account AND u.id <> $1
      AND u.id NOT IN (SELECT followee_id FROM follows WHERE follower_id = $1) ORDER BY u.id DESC LIMIT 500`, [me]);
  if (!r.rows.length) return [];
  const [fc, pc, via] = await Promise.all([
    pool().query("SELECT followee_id AS id, count(*)::int AS n FROM follows WHERE status = 'active' GROUP BY followee_id"),
    pool().query("SELECT user_id AS id, count(*)::int AS n FROM posts WHERE NOT removed AND visibility = 'public' AND created_at > $1 GROUP BY user_id", [new Date(clock.now() - 14 * 864e5)]),
    pool().query(`SELECT b.followee_id AS id, count(*)::int AS n FROM follows a JOIN follows b ON b.follower_id = a.followee_id
      WHERE a.follower_id = $1 AND a.status = 'active' AND b.status = 'active' GROUP BY b.followee_id`, [me])]);
  const m = (q) => new Map(q.rows.map((x) => [x.id, x.n]));
  const F = m(fc), P = m(pc), V = m(via);
  const blocked = new Set(await access.blockedIds(viewerId));
  return r.rows.map((x) => ({ ...x, followers: F.get(x.id) || 0, recent: P.get(x.id) || 0, via: V.get(x.id) || 0 }))
    .filter((x) => !blocked.has(x.id) && (x.recent > 0 || x.followers > 0))
    .map((x) => ({ x, s: x.followers * 2 + x.recent * 3 + x.via * 5 }))
    .sort((a, b) => b.s - a.s || b.x.id - a.x.id).slice(0, limit)
    .map(({ x }) => ({ username: x.username, avatar: x.avatar, avatarUrl: db.avatarUrl(x.username, x.has_photo, x.avatar_ver), headline: x.headline || '',
      followers: x.followers, recentPosts: x.recent, ...(x.via ? { followedByYourFollows: x.via } : {}), follow: 'none' }));
}

async function explore(viewerId, { admin = false } = {}) {
  const [tags, top, reels, people] = await Promise.all([trendingTags(viewerId, { admin }), trending(viewerId, { kind: 'posts', admin }),
    trending(viewerId, { kind: 'reels', limit: 9, admin }), suggested(viewerId)]);
  return { trendingTags: tags, trendingPosts: top, trendingReels: reels, suggested: people };
}

const likeArg = (q) => '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
async function search(viewerId, q, { admin = false } = {}) {
  q = String(q || '').trim().slice(0, 60);
  const out = { q, users: [], posts: [], tags: [] };
  if (!q) return out;
  const blocked = new Set(await access.blockedIds(viewerId));
  // Players: username contains (prefix first).
  const name = q.replace(/^[$@]/, '').toLowerCase();
  if (/^[a-z0-9_]{1,20}$/.test(name)) {
    const r = await pool().query(`SELECT u.id, u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo, u.headline, u.private_account
      FROM users u WHERE NOT u.is_banned AND lower(u.username) LIKE $1 ORDER BY (lower(u.username) LIKE $2) DESC, length(u.username), u.username LIMIT 40`, [likeArg(name), name + '%']);
    out.users = r.rows.filter((x) => !blocked.has(x.id)).slice(0, 10).map((x) => ({ username: x.username, avatar: x.avatar,
      avatarUrl: db.avatarUrl(x.username, x.has_photo, x.avatar_ver), headline: x.headline || '', private: !!x.private_account }));
  }
  // Hashtags: tags starting with the query (without #), by how many people used them.
  const tq = q.replace(/^#/, '').toLowerCase();
  if (/^[a-z][a-z0-9_]{0,29}$/.test(tq)) {
    const params = [tq + '%'];
    const w = await visibleWhere(viewerId, params, { admin });
    const r = await pool().query(`SELECT h.tag, count(DISTINCT h.post_id)::int AS posts FROM hashtags h JOIN posts p ON p.id = h.post_id JOIN users u ON u.id = p.user_id
      WHERE h.tag LIKE $1 AND ${w} GROUP BY h.tag ORDER BY posts DESC, h.tag LIMIT 10`, params);
    out.tags = r.rows.map((x) => ({ tag: x.tag, posts: x.posts }));
  }
  // Posts and reels: caption (or music title) contains the words.
  const params = [likeArg(q.toLowerCase())];
  const w = await visibleWhere(viewerId, params, { admin });
  const r = await pool().query(`SELECT ${posts.LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
    WHERE (lower(p.caption) LIKE $1 OR lower(p.title) LIKE $1) AND ${w} ORDER BY p.id DESC LIMIT 30`, params);
  out.posts = await posts.shapeRows(r.rows, viewerId, { admin });
  return out;
}

const TAG_PAGE = 18;
async function tagPage(tag, viewerId, { before, admin = false } = {}) {
  const t = cleanTag(tag);
  if (!t) throw Object.assign(new Error('That is not a hashtag.'), { status: 400 });
  const params = [t, TAG_PAGE + 1];
  let w = await visibleWhere(viewerId, params, { admin });
  const b = parseInt(before, 10);
  if (Number.isInteger(b) && b > 0) { params.push(b); w += ` AND p.id < $${params.length}`; }
  const r = await pool().query(`SELECT ${posts.LIST_COLS} FROM posts p JOIN users u ON u.id = p.user_id
    WHERE p.id IN (SELECT post_id FROM hashtags WHERE tag = $1 AND comment_id = 0) AND ${w} ORDER BY p.id DESC LIMIT $2`, params);
  const rows = r.rows.slice(0, TAG_PAGE);
  const cp = [t];
  const cw = await visibleWhere(viewerId, cp, { admin });
  const total = (await pool().query(`SELECT count(DISTINCT h.post_id)::int AS n FROM hashtags h JOIN posts p ON p.id = h.post_id JOIN users u ON u.id = p.user_id
    WHERE h.tag = $1 AND h.comment_id = 0 AND ${cw}`, cp)).rows[0].n;
  const day = (await trendingTags(viewerId, { limit: 50, admin })).find((x) => x.tag === t);
  return { tag: t, total, last24h: day ? day.people : 0, posts: await posts.shapeRows(rows, viewerId, { admin }), next: r.rows.length > TAG_PAGE ? rows[rows.length - 1].id : null };
}

module.exports = { clock, TAG_RE, parseTags, cleanTag, indexPost, indexComment, backfill, trendingTags, trending, trendScore, suggested, explore, search, tagPage, TAG_PAGE };
