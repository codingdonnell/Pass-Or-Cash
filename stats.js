// Creator stats (wave 3, /stats, your own account only): followers over time, views / likes / comments per post and
// reel, top posts, and earnings by source for the last 7, 30 or 90 days.
//
// Followers over time counts your CURRENT followers by the day they followed you (unfollows aren't kept as history).
// Views: reels count distinct viewers per New York day (as before); photo, video and music posts now count the same way
// when their media is opened (wave 3), so older posts start from 0.
// Earnings are tokens credited to you (regular + reward), net of the 20% fee, from the ledger.
const db = require('./db');
const subs = require('./subs');
const pool = () => db.pool;

const RANGES = [7, 30, 90];
const SOURCES = {
  tips: { label: 'Token sends (retired)', kinds: ['tip', 'live_tip', 'transfer'] },
  unlocks: { label: 'Unlocks', kinds: ['post_unlock'] },
  subs: { label: 'Subscriptions', kinds: ['fan_sub'] },
  live: { label: 'Live rewards', kinds: ['live_reward'] },
  challenges: { label: 'Challenges', kinds: ['challenge_reward'] }
};
const nyDay = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

async function forUser(userId, days = 30, now = new Date(subs.clock.now())) {
  days = RANGES.includes(Number(days)) ? Number(days) : 30;
  const since = new Date(now.getTime() - days * 864e5);
  // Day buckets (New York days), oldest first.
  const dayList = [];
  for (let i = days - 1; i >= 0; i--) dayList.push(nyDay(now.getTime() - i * 864e5));

  // Followers over time.
  const f = await pool().query("SELECT created_at FROM follows WHERE followee_id = $1 AND status = 'active'", [userId]);
  const before = f.rows.filter((x) => new Date(x.created_at) < since).length;
  const perDay = {};
  for (const x of f.rows) if (new Date(x.created_at) >= since) { const d = nyDay(x.created_at); perDay[d] = (perDay[d] || 0) + 1; }
  let run = before;
  const followers = dayList.map((d) => { run += perDay[d] || 0; return { day: d, count: run }; });

  // Earnings by source.
  const kinds = Object.values(SOURCES).flatMap((s) => s.kinds);
  const e = await pool().query(`SELECT kind, net, halves, created_at FROM ledger WHERE to_user = $1 AND created_at > $2 AND kind IN (${kinds.map((_, i) => '$' + (i + 3)).join(',')})`,
    [userId, since, ...kinds]);
  const earnings = Object.fromEntries(Object.keys(SOURCES).map((k) => [k, 0]));
  const byDay = Object.fromEntries(dayList.map((d) => [d, 0]));
  for (const x of e.rows) {
    const amt = x.halves != null ? x.halves / 2 : x.net;
    const src = Object.keys(SOURCES).find((k) => SOURCES[k].kinds.includes(x.kind));
    earnings[src] += amt;
    const d = nyDay(x.created_at); if (d in byDay) byDay[d] += amt;
  }
  const total = Object.values(earnings).reduce((a, b) => a + b, 0);

  // Posts and reels: views, likes, comments (all time totals; "new in range" for posts made in the range).
  const p = await pool().query(`SELECT id, kind, caption, title, visibility, view_count, like_count, dislike_count, comment_count, created_at, price, sale_count
    FROM posts WHERE user_id = $1 AND NOT removed ORDER BY id DESC LIMIT 200`, [userId]);
  const list = p.rows.map((x) => ({ id: x.id, kind: x.kind, title: x.title || x.caption || '', visibility: x.visibility, views: x.view_count || 0, likes: x.like_count || 0,
    dislikes: x.dislike_count || 0, comments: x.comment_count || 0, at: x.created_at, paid: x.price > 0, sales: x.sale_count || 0,
    link: x.kind === 'reel' ? `/reels?r=${x.id}` : null, score: (x.like_count || 0) * 3 + (x.comment_count || 0) * 4 + (x.view_count || 0) }));
  const top = [...list].sort((a, b) => b.score - a.score || b.id - a.id).slice(0, 5);
  const totals = list.reduce((a, x) => ({ views: a.views + x.views, likes: a.likes + x.likes, comments: a.comments + x.comments }), { views: 0, likes: 0, comments: 0 });

  return { days, ranges: RANGES, since, followers: { series: followers, now: run, gained: run - before },
    earnings: { total, bySource: Object.entries(SOURCES).map(([key, s]) => ({ key, label: s.label, tokens: earnings[key] })), byDay: dayList.map((d) => ({ day: d, tokens: byDay[d] })) },
    posts: list.filter((x) => x.kind !== 'reel'), reels: list.filter((x) => x.kind === 'reel'), top, totals, subscriptions: await subs.creatorSummary(userId) };
}

module.exports = { RANGES, SOURCES, forUser };
