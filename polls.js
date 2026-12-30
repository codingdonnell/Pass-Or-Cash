// Wave 2 polls: poll posts, poll stickers on stories, and polls in live chat.
//   Post / story polls (table polls): 2-4 options; poll posts run 1-7 days, story polls until the story expires (24 h).
//   One vote per player (poll_votes primary key), no changing it. Results show after you vote, to the owner, and to
//   everyone once the poll has ended. The owner gets a notification when it ends (sweep()).
//   Live polls: the host of a live stream asks a question in chat; viewers vote once; kept in memory with the stream's
//   chat (live.js) and gone when the server restarts or the stream ends.
const db = require('./db');
const access = require('./access');
const pool = () => db.pool;
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const clock = { now: () => Date.now() }; // tests move time forward through this

const QUESTION_MAX = 120, OPTION_MAX = 40, MIN_OPTIONS = 2, MAX_OPTIONS = 4, MIN_DAYS = 1, MAX_DAYS = 7;
const clean = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

function cleanOptions(options) {
  const list = (Array.isArray(options) ? options : []).map(clean).filter(Boolean);
  if (list.length < MIN_OPTIONS || list.length > MAX_OPTIONS) throw httpErr(400, `Give your poll ${MIN_OPTIONS} to ${MAX_OPTIONS} options.`);
  if (list.some((o) => [...o].length > OPTION_MAX)) throw httpErr(400, `Options can be up to ${OPTION_MAX} characters.`);
  if (new Set(list.map((o) => o.toLowerCase())).size !== list.length) throw httpErr(400, 'Each option must be different.');
  return list;
}
function cleanQuestion(q) {
  const s = clean(q);
  if (!s) throw httpErr(400, 'Ask a question.');
  if ([...s].length > QUESTION_MAX) throw httpErr(400, `Questions can be up to ${QUESTION_MAX} characters.`);
  return s;
}
// { question, options, days } → { question, options, endsAt } (days: whole days 1-7; null for story polls)
function cleanPoll({ question, options, days } = {}, { endsAt = null } = {}) {
  const out = { question: cleanQuestion(question), options: cleanOptions(options) };
  if (endsAt) out.endsAt = endsAt;
  else {
    const d = Number(days ?? 1);
    if (!Number.isInteger(d) || d < MIN_DAYS || d > MAX_DAYS) throw httpErr(400, `Polls can run ${MIN_DAYS} to ${MAX_DAYS} days.`);
    out.endsAt = new Date(clock.now() + d * 864e5);
  }
  return out;
}

const parseOpts = (s) => { try { const a = JSON.parse(s); return Array.isArray(a) ? a : []; } catch { return []; } };
async function counts(pollIds) {
  if (!pollIds.length) return {};
  const r = await pool().query(`SELECT poll_id, choice, count(*)::int AS n FROM poll_votes WHERE poll_id IN (${pollIds.map((_, i) => '$' + (i + 1)).join(',')}) GROUP BY poll_id, choice`, pollIds);
  const out = {};
  for (const x of r.rows) (out[x.poll_id] = out[x.poll_id] || {})[x.choice] = x.n;
  return out;
}
async function myVotes(pollIds, viewerId) {
  if (!viewerId || !pollIds.length) return {};
  const r = await pool().query(`SELECT poll_id, choice FROM poll_votes WHERE user_id = $1 AND poll_id IN (${pollIds.map((_, i) => '$' + (i + 2)).join(',')})`, [viewerId, ...pollIds]);
  return Object.fromEntries(r.rows.map((x) => [x.poll_id, x.choice]));
}
// What one viewer sees of a poll: votes only after they voted, for the owner, or once it ended.
function shapePoll(p, c = {}, mine, myVote) {
  const opts = parseOpts(p.options);
  const ended = new Date(p.ends_at).getTime() <= clock.now();
  const show = mine || ended || myVote != null;
  const total = opts.reduce((a, _, i) => a + (c[i] || 0), 0);
  return { id: p.id, question: p.question, endsAt: p.ends_at, ended, mine: !!mine, myVote: myVote ?? null, canVote: !mine && !ended && myVote == null,
    options: opts.map((text, i) => ({ text, ...(show ? { votes: c[i] || 0 } : {}) })), ...(show ? { total } : {}) };
}
async function shapeMany(rows, viewerId) {
  const ids = rows.map((p) => p.id);
  const [c, v] = await Promise.all([counts(ids), myVotes(ids, viewerId)]);
  return rows.map((p) => shapePoll(p, c[p.id], viewerId && viewerId === p.owner_id, v[p.id]));
}
// Polls for poll posts (keyed by post id). The caller already checked the viewer may see those posts.
async function forPosts(postIds, viewerId) {
  if (!postIds.length) return {};
  const r = await pool().query(`SELECT * FROM polls WHERE post_id IN (${postIds.map((_, i) => '$' + (i + 1)).join(',')})`, postIds);
  const shaped = await shapeMany(r.rows, viewerId);
  return Object.fromEntries(r.rows.map((p, i) => [p.post_id, shaped[i]]));
}
async function forStories(storyIds, viewerId) {
  if (!storyIds.length) return {};
  const r = await pool().query(`SELECT * FROM polls WHERE story_id IN (${storyIds.map((_, i) => '$' + (i + 1)).join(',')})`, storyIds);
  const shaped = await shapeMany(r.rows, viewerId);
  return Object.fromEntries(r.rows.map((p, i) => [p.story_id, shaped[i]]));
}
async function createForStory(client, ownerId, storyId, { question, options }, endsAt) {
  const q = cleanPoll({ question, options }, { endsAt });
  return (await client.query('INSERT INTO polls (owner_id, story_id, question, options, ends_at) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [ownerId, storyId, q.question, JSON.stringify(q.options), q.endsAt])).rows[0].id;
}

// May this viewer see (and so vote on) the poll's post or story?
async function canSee(p, viewerId, { admin = false } = {}) {
  if (p.post_id) {
    const posts = require('./posts');
    const meta = await posts.getPostMeta(p.post_id);
    if (!meta || meta.removed || meta.is_banned) return false;
    if (!(await access.canSeeAccount(meta.user_id, viewerId, { admin, ownerPrivate: meta.private_account }))) return false;
    return posts.canView(meta, viewerId, { admin });
  }
  if (p.story_id) return require('./stories').canSeeStory(p.story_id, viewerId);
  return false;
}
async function vote(userId, pollId, choice) {
  const p = (await pool().query('SELECT * FROM polls WHERE id = $1', [parseInt(pollId, 10) || 0])).rows[0];
  if (!p || !(await canSee(p, userId))) throw httpErr(404, 'Poll not found.');
  if (p.owner_id === userId) throw httpErr(400, "You can't vote on your own poll.");
  if (new Date(p.ends_at).getTime() <= clock.now()) throw httpErr(409, 'This poll has ended.');
  const opts = parseOpts(p.options);
  const c = Number(choice);
  if (!Number.isInteger(c) || c < 0 || c >= opts.length) throw httpErr(400, 'Pick one of the options.');
  const ins = await pool().query('INSERT INTO poll_votes (poll_id, user_id, choice) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING poll_id', [p.id, userId, c]);
  const already = !ins.rows.length;
  const [shaped] = await shapeMany([p], userId);
  return { poll: shaped, already };
}
async function get(pollId, viewerId) {
  const p = (await pool().query('SELECT * FROM polls WHERE id = $1', [parseInt(pollId, 10) || 0])).rows[0];
  if (!p || !(await canSee(p, viewerId))) throw httpErr(404, 'Poll not found.');
  return (await shapeMany([p], viewerId))[0];
}

// Polls that ended: tell the owner once, with the winning option.
async function sweep(notifications) {
  const r = await pool().query('SELECT * FROM polls WHERE NOT ended_notified AND ends_at <= $1 ORDER BY id LIMIT 200', [new Date(clock.now())]);
  const done = [];
  for (const p of r.rows) {
    const u = await pool().query('UPDATE polls SET ended_notified = TRUE WHERE id = $1 AND NOT ended_notified RETURNING id', [p.id]);
    if (!u.rows.length) continue;
    const c = (await counts([p.id]))[p.id] || {};
    const opts = parseOpts(p.options);
    const total = opts.reduce((a, _, i) => a + (c[i] || 0), 0);
    let best = -1; opts.forEach((_, i) => { if ((c[i] || 0) > (best < 0 ? -1 : c[best] || 0)) best = i; });
    const tie = best >= 0 && opts.filter((_, i) => (c[i] || 0) === (c[best] || 0)).length > 1;
    const result = !total ? 'No votes this time.' : tie ? `It's a tie (${total} ${total === 1 ? 'vote' : 'votes'}).` : `"${opts[best]}" won with ${c[best]} of ${total} ${total === 1 ? 'vote' : 'votes'}.`;
    const q = p.question.length > 60 ? p.question.slice(0, 57) + '…' : p.question;
    const link = p.post_id ? `/u/${encodeURIComponent((await pool().query('SELECT u.username FROM users u WHERE u.id = $1', [p.owner_id])).rows[0]?.username || '')}?p=${p.post_id}` : '/feed';
    if (notifications) await notifications.notify(p.owner_id, 'poll_end', { postId: p.post_id || null, text: `Your poll "${q}" ended. ${result}`, link, dedupe: `poll-end:${p.id}`, dedupeHours: 24 * 30 });
    done.push(p.id);
  }
  return done;
}

// ---------- Live polls (in memory, per stream) ----------
const live = new Map(); // streamId -> { id, question, options, votes: Map(userId -> choice), open, at }
let liveSeq = 0;
function liveCreate(streamId, { question, options }) {
  const poll = { id: ++liveSeq, question: cleanQuestion(question), options: cleanOptions(options), votes: new Map(), open: true, at: new Date(clock.now()).toISOString() };
  live.set(streamId, poll);
  return poll;
}
function liveClose(streamId) {
  const p = live.get(streamId);
  if (!p) throw httpErr(404, 'No poll is running.');
  p.open = false;
  return p;
}
function liveVote(streamId, userId, choice) {
  const p = live.get(streamId);
  if (!p) throw httpErr(404, 'No poll is running.');
  if (!p.open) throw httpErr(409, 'This poll is closed.');
  const c = Number(choice);
  if (!Number.isInteger(c) || c < 0 || c >= p.options.length) throw httpErr(400, 'Pick one of the options.');
  const already = p.votes.has(userId);
  if (!already) p.votes.set(userId, c);
  return { already };
}
function liveShape(streamId, viewerId, isHost) {
  const p = live.get(streamId);
  if (!p) return null;
  const myVote = viewerId != null && p.votes.has(viewerId) ? p.votes.get(viewerId) : null;
  const show = isHost || !p.open || myVote != null;
  const c = {}; for (const v of p.votes.values()) c[v] = (c[v] || 0) + 1;
  return { id: p.id, question: p.question, open: p.open, at: p.at, myVote, canVote: !isHost && p.open && myVote == null,
    options: p.options.map((text, i) => ({ text, ...(show ? { votes: c[i] || 0 } : {}) })), ...(show ? { total: p.votes.size } : {}) };
}
function liveDrop(streamId) { live.delete(streamId); }

module.exports = { clock, QUESTION_MAX, OPTION_MAX, MIN_OPTIONS, MAX_OPTIONS, MIN_DAYS, MAX_DAYS, cleanPoll, cleanQuestion, cleanOptions, forPosts, forStories,
  createForStory, vote, get, sweep, shapePoll, liveCreate, liveClose, liveVote, liveShape, liveDrop };
