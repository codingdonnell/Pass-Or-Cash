// Privacy & safety settings (wave 3).
//
// users.privacy (JSON) holds who may interact with a player:
//   comments  everyone | followers | friends | off   who can comment on their posts and reels
//   mentions  everyone | followers | friends | off   who can @mention them (others' mentions just don't link or notify)
//   duets     everyone | followers | friends | off   who can duet / stitch their reels (on top of each reel's own toggle)
//   messages  friends | off                          DMs are friends-only already; "off" closes them
//   hideLikes true | false                           hide like / dislike counts on their posts from everyone else
// "followers" means people who follow this player (approved); "friends" means mutual friends. The owner is never limited.
// users.muted_words (JSON array) hides comments containing any of those words on the owner's posts from everyone but
// the comment's author (who isn't told).
// The private-account toggle and the block list already exist (wave 1, access.js / social.js) and are reused here.
const db = require('./db');
const pool = () => db.pool;

const LEVELS = ['everyone', 'followers', 'friends', 'off'];
const DEFAULTS = { comments: 'everyone', mentions: 'everyone', duets: 'everyone', messages: 'friends', hideLikes: false };
const MUTED_MAX = 100, MUTED_LEN = 40;
const err = (m, status = 400) => Object.assign(new Error(m), { status });

function parse(raw) {
  let o = {}; try { o = JSON.parse(raw || '{}') || {}; } catch {}
  return {
    comments: LEVELS.includes(o.comments) ? o.comments : DEFAULTS.comments,
    mentions: LEVELS.includes(o.mentions) ? o.mentions : DEFAULTS.mentions,
    duets: LEVELS.includes(o.duets) ? o.duets : DEFAULTS.duets,
    messages: ['friends', 'off'].includes(o.messages) ? o.messages : DEFAULTS.messages,
    hideLikes: o.hideLikes === true
  };
}
function parseMuted(raw) { let a = []; try { a = JSON.parse(raw || '[]'); } catch {} return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : []; }

async function get(userId) {
  const r = (await pool().query('SELECT privacy, muted_words, private_account FROM users WHERE id = $1', [userId])).rows[0];
  return { ...parse(r?.privacy), privateAccount: !!r?.private_account, mutedWords: parseMuted(r?.muted_words) };
}
async function set(userId, input = {}) {
  const cur = await get(userId);
  const next = { comments: cur.comments, mentions: cur.mentions, duets: cur.duets, messages: cur.messages, hideLikes: cur.hideLikes };
  for (const k of ['comments', 'mentions', 'duets']) if (input[k] !== undefined) {
    if (!LEVELS.includes(input[k])) throw err(`Pick everyone, followers, friends or off for ${k}.`);
    next[k] = input[k];
  }
  if (input.messages !== undefined) {
    if (!['friends', 'off'].includes(input.messages)) throw err('Messages can be friends or off.');
    next.messages = input.messages;
  }
  if (input.hideLikes !== undefined) next.hideLikes = input.hideLikes === true;
  await pool().query('UPDATE users SET privacy = $2 WHERE id = $1', [userId, JSON.stringify(next)]);
  if (input.privateAccount !== undefined) await require('./social').setPrivate(userId, !!input.privateAccount);
  if (input.mutedWords !== undefined) await setMuted(userId, input.mutedWords);
  return get(userId);
}
function cleanWords(list) {
  const arr = Array.isArray(list) ? list : String(list || '').split(/[\n,]/);
  const out = [];
  for (let w of arr) {
    w = String(w || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!w) continue;
    if (w.length > MUTED_LEN) throw err(`Muted words can be up to ${MUTED_LEN} characters each.`);
    if (!out.includes(w)) out.push(w);
  }
  if (out.length > MUTED_MAX) throw err(`You can mute up to ${MUTED_MAX} words.`);
  return out;
}
async function setMuted(userId, list) {
  const words = cleanWords(list);
  await pool().query('UPDATE users SET muted_words = $2 WHERE id = $1', [userId, JSON.stringify(words)]);
  return words;
}

// Does `actorId` pass `level` for owner `ownerId`?
async function passes(level, ownerId, actorId) {
  if (!actorId) return false;
  if (actorId === ownerId) return true;
  if (level === 'everyone') return true;
  if (level === 'off') return false;
  const friends = (await pool().query('SELECT count(*)::int AS n FROM friends WHERE (owner_id = $1 AND friend_id = $2) OR (owner_id = $2 AND friend_id = $1)', [ownerId, actorId])).rows[0].n === 2;
  if (friends) return true;
  if (level === 'friends') return false;
  return (await pool().query("SELECT 1 FROM follows WHERE follower_id = $1 AND followee_id = $2 AND status = 'active'", [actorId, ownerId])).rows.length > 0;
}
const WORD = { comments: 'comment on', mentions: 'mention', duets: 'duet or stitch' };
const WHO = { followers: 'followers', friends: 'friends' };
// Throws a 403 with a friendly reason when the owner's setting excludes this actor.
async function check(kind, ownerId, actorId, ownerName) {
  const p = parse((await pool().query('SELECT privacy FROM users WHERE id = $1', [ownerId])).rows[0]?.privacy);
  const level = p[kind];
  if (await passes(level, ownerId, actorId)) return true;
  const who = ownerName ? `$${ownerName}` : 'This player';
  if (level === 'off') throw err(kind === 'duets' ? `${who} turned off duets and stitches.` : kind === 'comments' ? `${who} turned off comments.` : `${who} doesn't allow mentions.`, 403);
  throw err(`Only ${who}'s ${WHO[level]} can ${WORD[kind]} ${kind === 'mentions' ? 'them' : 'their posts'}.`, 403);
}
async function allows(kind, ownerId, actorId) {
  try { return await check(kind, ownerId, actorId); } catch { return false; }
}
// Comment text hidden by the post owner's muted words?
function mutedHit(text, words) {
  if (!words || !words.length) return false;
  const t = String(text || '').toLowerCase();
  return words.some((w) => {
    if (/^[a-z0-9_]+( [a-z0-9_]+)*$/.test(w)) return new RegExp(`(^|[^a-z0-9_])${w.replace(/ /g, '\\s+')}($|[^a-z0-9_])`).test(t);
    return t.includes(w);
  });
}
async function mutedWordsOf(userId) {
  return parseMuted((await pool().query('SELECT muted_words FROM users WHERE id = $1', [userId])).rows[0]?.muted_words);
}

module.exports = { LEVELS, DEFAULTS, MUTED_MAX, parse, parseMuted, get, set, setMuted, cleanWords, passes, check, allows, mutedHit, mutedWordsOf };
