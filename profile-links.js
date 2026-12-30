// Profile links: social media (one per platform), one personal website and up to 2 custom links, shown as icon
// buttons on /u/username. Free and paid members alike. Stored on users.links as a JSON array of
// { type, url, label } with url always a normalized https:// URL.
//
// Rules: https only (a missing scheme gets https:// added; http:, javascript:, data: and every other scheme are
// refused); no user:password@; a platform link must point at that platform's own domain (a bare @handle is turned
// into the platform's profile URL); labels up to 30 characters; at most 10 links in total.
const db = require('./db');

const MAX_LINKS = 10, MAX_CUSTOM = 2, LABEL_MAX = 30, URL_MAX = 300;
// type → display name, the domains its links may use, and how a bare handle becomes a URL (null: needs a full link).
const PLATFORMS = {
  instagram:  { name: 'Instagram',  hosts: ['instagram.com'], handle: (h) => `https://www.instagram.com/${h}` },
  tiktok:     { name: 'TikTok',     hosts: ['tiktok.com'], handle: (h) => `https://www.tiktok.com/@${h}` },
  youtube:    { name: 'YouTube',    hosts: ['youtube.com', 'youtu.be'], handle: (h) => `https://www.youtube.com/@${h}` },
  x:          { name: 'X',          hosts: ['x.com', 'twitter.com'], handle: (h) => `https://x.com/${h}` },
  facebook:   { name: 'Facebook',   hosts: ['facebook.com', 'fb.com', 'fb.me'], handle: (h) => `https://www.facebook.com/${h}` },
  snapchat:   { name: 'Snapchat',   hosts: ['snapchat.com'], handle: (h) => `https://www.snapchat.com/add/${h}` },
  twitch:     { name: 'Twitch',     hosts: ['twitch.tv'], handle: (h) => `https://www.twitch.tv/${h}` },
  soundcloud: { name: 'SoundCloud', hosts: ['soundcloud.com', 'on.soundcloud.com'], handle: (h) => `https://soundcloud.com/${h}` },
  spotify:    { name: 'Spotify',    hosts: ['spotify.com', 'spotify.link'], handle: null }
};
const TYPES = [...Object.keys(PLATFORMS), 'website', 'custom'];
const ORDER = Object.fromEntries(TYPES.map((t, i) => [t, i]));

const fail = (msg) => Object.assign(new Error(msg), { status: 400 });
// Plain text label: no control / bidi-override characters, whitespace collapsed.
const cleanLabel = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();

// Returns a normalized https URL string or throws.
function cleanUrl(raw, type) {
  let s = String(raw ?? '').trim();
  if (!s) throw fail('Add a link.');
  const p = PLATFORMS[type];
  // A bare handle (letters, digits, . _ -, optional leading @) for a platform that has profile URLs.
  if (p && p.handle && /^@?[A-Za-z0-9._-]{1,60}$/.test(s) && !/\.(com|tv|be|me|link)$/i.test(s)) s = p.handle(s.replace(/^@/, ''));
  if (/[\s<>"'`\\]/.test(s) || /[\u0000-\u001f\u007f]/.test(s)) throw fail('Links can\'t contain spaces or quotes.');
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(s);
  if (scheme && !/^https?$/i.test(scheme[1]) && !/^[^:/]+:\d+(\/|$)/.test(s)) throw fail('Only https:// links are allowed.'); // javascript:, data:, mailto:, ...
  if (/^http:/i.test(s)) throw fail('Only https:// links are allowed.');
  if (!/^https:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  let u;
  try { u = new URL(s); } catch { throw fail('That doesn\'t look like a link.'); }
  if (u.protocol !== 'https:') throw fail('Only https:// links are allowed.');
  if (u.username || u.password) throw fail('Links can\'t include a username or password.');
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || host.endsWith('.') || /^[\d.]+$/.test(host) || host.startsWith('[') || host === 'localhost') throw fail('Use a link to a real website.');
  if (p && !p.hosts.some((h) => host === h || host.endsWith('.' + h))) throw fail(`That isn't a ${p.name} link.`);
  if (u.href.length > URL_MAX) throw fail(`Links can be up to ${URL_MAX} characters.`);
  return u.href;
}

// Validate a whole list from the settings form. Empty urls are skipped (that's how a link is removed).
function cleanLinks(input) {
  if (!Array.isArray(input)) throw fail('Send a list of links.');
  const out = [], seen = new Set();
  let custom = 0;
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const type = String(raw.type || '').toLowerCase();
    if (!TYPES.includes(type)) throw fail('Unknown link type.');
    if (!String(raw.url ?? '').trim()) continue;
    if (type === 'custom') { if (++custom > MAX_CUSTOM) throw fail(`You can add up to ${MAX_CUSTOM} custom links.`); }
    else if (seen.has(type)) throw fail(type === 'website' ? 'You can add one personal website.' : `Add one ${PLATFORMS[type].name} link.`);
    seen.add(type);
    const label = cleanLabel(raw.label);
    if (label.length > LABEL_MAX) throw fail(`Link names can be up to ${LABEL_MAX} characters.`);
    if (type === 'custom' && !label) throw fail('Give your custom link a name.');
    const url = cleanUrl(raw.url, type);
    out.push({ type, url, label: label || (PLATFORMS[type]?.name || 'Website') });
  }
  if (out.length > MAX_LINKS) throw fail(`You can show up to ${MAX_LINKS} links.`);
  return out.sort((a, b) => ORDER[a.type] - ORDER[b.type]);
}

// Stored links are re-checked on the way out, so nothing unsafe is ever sent to a page even if the column was edited.
function parseStored(text) {
  let list;
  try { list = JSON.parse(text || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const l of list.slice(0, MAX_LINKS)) {
    try { out.push({ type: l.type, url: cleanUrl(l.url, TYPES.includes(l.type) ? l.type : 'custom'), label: cleanLabel(l.label).slice(0, LABEL_MAX) }); } catch { /* drop */ }
  }
  return out;
}

async function get(userId) {
  const r = await db.pool.query('SELECT links FROM users WHERE id = $1', [userId]);
  return parseStored(r.rows[0]?.links);
}
async function set(userId, input) {
  const links = cleanLinks(input);
  await db.pool.query('UPDATE users SET links = $2 WHERE id = $1', [userId, JSON.stringify(links)]);
  return links;
}
async function clear(userId) {
  const before = await get(userId);
  await db.pool.query("UPDATE users SET links = '[]' WHERE id = $1", [userId]);
  return { cleared: before.length };
}
// Report a profile (its links, bio, photo...). Logged in reports with a snapshot of the links at that moment.
async function report(reporterId, targetId, reason) {
  if (reporterId === targetId) throw fail("You can't report your own page.");
  const already = await db.pool.query("SELECT 1 FROM reports WHERE reporter = $1 AND reported = $2 AND reason LIKE 'profile:%' AND created_at > now() - interval '24 hours'", [reporterId, targetId]);
  if (already.rows.length) return { already: true };
  const links = await get(targetId);
  const snap = links.map((l) => `${l.type}=${l.url}`).join(' ').slice(0, 1500);
  await db.pool.query('INSERT INTO reports (reporter, reported, reason) VALUES ($1, $2, $3)',
    [reporterId, targetId, `profile: ${cleanLabel(reason).slice(0, 180)}${snap ? ' | links: ' + snap : ''}`]);
  return { reported: true };
}
// Admin: recent profile reports for a player.
async function reportsFor(targetId) {
  const r = await db.pool.query(
    `SELECT r.reason, r.created_at, u.username FROM reports r LEFT JOIN users u ON u.id = r.reporter
     WHERE r.reported = $1 AND r.reason LIKE 'profile:%' ORDER BY r.id DESC LIMIT 20`, [targetId]);
  return r.rows.map((x) => ({ by: x.username, reason: x.reason, at: x.created_at }));
}

module.exports = { PLATFORMS, TYPES, MAX_LINKS, MAX_CUSTOM, LABEL_MAX, cleanUrl, cleanLinks, parseStored, get, set, clear, report, reportsFor };
