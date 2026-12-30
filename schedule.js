// Wave 2 scheduled lives: paid members (the same players who can Go Live) announce a live ahead of time with a title,
// a start time and an optional cover. Players tap "Remind me" to get a notification (bell + Web Push) 15 minutes
// before and when it starts; anyone can download an .ics file for their calendar.
//   - Start time: 10 minutes to 30 days ahead. Up to 5 upcoming per host.
//   - When the host goes live within 2 hours of the slot (or up to 1 hour early), the schedule links to that stream
//     and "it's starting" goes out right away. A slot nobody started is marked missed 2 hours after its time.
//   - Hosts can cancel; everyone who asked for a reminder is told.
//   - Hidden from players in a block with the host.
const db = require('./db');
const media = require('./media');
const access = require('./access');
const live = require('./live');
const pool = () => db.pool;
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const clock = { now: () => Date.now() };

const MIN_AHEAD_MS = 10 * 60 * 1000, MAX_AHEAD_MS = 30 * 864e5;
const MAX_UPCOMING = 5;
const REMIND_BEFORE_MS = 15 * 60 * 1000;
const EARLY_MS = 60 * 60 * 1000, LATE_MS = 2 * 60 * 60 * 1000;
const USER_COLS = 'u.username, u.avatar, u.avatar_ver, (u.avatar_photo IS NOT NULL) AS has_photo';
const shapeUser = (x) => ({ username: x.username, avatar: x.avatar, avatarUrl: db.avatarUrl(x.username, x.has_photo, x.avatar_ver) });

function shape(s, { reminded = false, reminders = 0, mine = false } = {}) {
  return { id: s.id, title: s.title, category: s.category || null, startsAt: s.starts_at, status: s.status, host: shapeUser(s),
    cover: s.cover_mime ? `/api/live/schedules/${s.id}/cover?v=${s.cover_ver}` : null, streamId: s.status === 'live' ? s.stream_id : null,
    reminded, reminders, mine, ics: `/api/live/schedules/${s.id}/ics` };
}
async function decorateList(rows, viewerId) {
  if (!rows.length) return [];
  const ids = rows.map((s) => s.id);
  const ph = ids.map((_, i) => '$' + (i + 1)).join(',');
  const c = await pool().query(`SELECT schedule_id, count(*)::int AS n FROM live_reminders WHERE schedule_id IN (${ph}) GROUP BY schedule_id`, ids);
  const counts = Object.fromEntries(c.rows.map((x) => [x.schedule_id, x.n]));
  let mine = new Set();
  if (viewerId) {
    const m = await pool().query(`SELECT schedule_id FROM live_reminders WHERE user_id = $1 AND schedule_id IN (${ids.map((_, i) => '$' + (i + 2)).join(',')})`, [viewerId, ...ids]);
    mine = new Set(m.rows.map((x) => x.schedule_id));
  }
  const blocked = new Set(await access.blockedIds(viewerId));
  return rows.filter((s) => !blocked.has(s.host_id)).map((s) => shape(s, { reminded: mine.has(s.id), reminders: counts[s.id] || 0, mine: viewerId === s.host_id }));
}

async function create(host, { title, startsAt, category } = {}) {
  const t = live.cleanTitle(title);
  const cat = category ? live.CATEGORIES.find((x) => x.toLowerCase() === String(category).trim().toLowerCase()) || null : null;
  if (category && !cat) throw httpErr(400, 'Pick a category from the list, or none.');
  const at = new Date(startsAt);
  if (!startsAt || Number.isNaN(at.getTime())) throw httpErr(400, 'Pick a date and time.');
  const ahead = at.getTime() - clock.now();
  if (ahead < MIN_AHEAD_MS) throw httpErr(400, 'Schedule at least 10 minutes ahead. To start now, use Go live.');
  if (ahead > MAX_AHEAD_MS) throw httpErr(400, 'You can schedule up to 30 days ahead.');
  const n = (await pool().query("SELECT count(*)::int AS n FROM live_schedules WHERE host_id = $1 AND status = 'scheduled'", [host.id])).rows[0].n;
  if (n >= MAX_UPCOMING) throw httpErr(429, `You can have up to ${MAX_UPCOMING} upcoming lives. Cancel one first.`);
  const r = await pool().query('INSERT INTO live_schedules (host_id, title, category, starts_at) VALUES ($1, $2, $3, $4) RETURNING id', [host.id, t, cat, at]);
  return get(r.rows[0].id, host.id);
}
async function row(id) {
  return (await pool().query(`SELECT s.*, ${USER_COLS}, u.is_banned FROM live_schedules s JOIN users u ON u.id = s.host_id WHERE s.id = $1`, [parseInt(id, 10) || 0])).rows[0] || null;
}
async function get(id, viewerId) {
  const s = await row(id);
  if (!s || s.is_banned || (viewerId && await access.isBlocked(s.host_id, viewerId))) throw httpErr(404, 'That live is not scheduled.');
  return (await decorateList([s], viewerId))[0];
}
async function setCover(hostId, id, buf) {
  const s = await row(id);
  if (!s || s.host_id !== hostId) throw httpErr(404, 'That live is not scheduled.');
  const img = media.prepareImage(buf, media.COVER_MAX_BYTES, 'cover image');
  const r = await pool().query('UPDATE live_schedules SET cover = $2, cover_mime = $3, cover_ver = cover_ver + 1 WHERE id = $1 RETURNING cover_ver', [s.id, img.data, img.mime]);
  return { id: s.id, cover: `/api/live/schedules/${s.id}/cover?v=${r.rows[0].cover_ver}` };
}
async function getCover(id) {
  const d = (await pool().query('SELECT cover, cover_mime FROM live_schedules WHERE id = $1', [parseInt(id, 10) || 0])).rows[0];
  return d && d.cover ? { data: d.cover, mime: d.cover_mime } : null;
}
// Upcoming (and now live) slots: everyone's, or one host's.
async function upcoming(viewerId, { hostId = null, limit = 30 } = {}) {
  const params = [new Date(clock.now() - LATE_MS)];
  let w = "s.status IN ('scheduled', 'live') AND s.starts_at > $1 AND NOT u.is_banned";
  if (hostId) { params.push(hostId); w += ` AND s.host_id = $${params.length}`; }
  const r = await pool().query(`SELECT s.*, ${USER_COLS} FROM live_schedules s JOIN users u ON u.id = s.host_id WHERE ${w} ORDER BY s.starts_at LIMIT ${Math.min(100, limit)}`, params);
  // A "live" slot only while its stream is actually live.
  const rows = [];
  for (const s of r.rows) {
    if (s.status === 'live') { const st = s.stream_id ? await live.getStream(s.stream_id) : null; if (!st || !['starting', 'live'].includes(st.status)) continue; }
    rows.push(s);
  }
  return decorateList(rows, viewerId);
}
async function remind(userId, id, on) {
  const s = await row(id);
  if (!s || s.is_banned || s.status === 'canceled' || s.status === 'missed' || s.status === 'done' || await access.isBlocked(s.host_id, userId)) throw httpErr(404, 'That live is not scheduled.');
  if (s.host_id === userId) throw httpErr(400, "You're the host. We'll remind you anyway.");
  if (on) await pool().query('INSERT INTO live_reminders (schedule_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [s.id, userId]);
  else await pool().query('DELETE FROM live_reminders WHERE schedule_id = $1 AND user_id = $2', [s.id, userId]);
  return get(s.id, userId);
}
async function reminderIds(id) {
  return (await pool().query('SELECT user_id FROM live_reminders WHERE schedule_id = $1', [id])).rows.map((x) => x.user_id);
}
async function cancel(hostId, id, notifications) {
  const s = await row(id);
  if (!s || s.host_id !== hostId || s.status !== 'scheduled') throw httpErr(404, 'That live is not scheduled.');
  await pool().query("UPDATE live_schedules SET status = 'canceled' WHERE id = $1", [s.id]);
  if (notifications) await notifications.notifyMany(await reminderIds(s.id), 'live_reminder', { actorId: hostId, text: `canceled "${s.title}"`, link: `/u/${encodeURIComponent(s.username)}`, dedupe: `sched:${s.id}:cancel` });
  return { id: s.id, canceled: true };
}

const fmtWhen = (d) => new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
// The host went live: link the nearest scheduled slot and tell everyone waiting.
async function onGoLive(hostId, streamId, notifications) {
  const now = clock.now();
  const r = await pool().query(`SELECT s.*, ${USER_COLS} FROM live_schedules s JOIN users u ON u.id = s.host_id
    WHERE s.host_id = $1 AND s.status = 'scheduled' AND s.starts_at BETWEEN $2 AND $3`, [hostId, new Date(now - LATE_MS), new Date(now + EARLY_MS)]);
  const s = r.rows.sort((a, b) => Math.abs(new Date(a.starts_at) - now) - Math.abs(new Date(b.starts_at) - now))[0]; // the slot nearest to now
  if (!s) return null;
  await pool().query("UPDATE live_schedules SET status = 'live', stream_id = $2, reminded_start = TRUE, reminded_15 = TRUE WHERE id = $1", [s.id, streamId]);
  if (notifications && !s.reminded_start) await notifications.notifyMany(await reminderIds(s.id), 'live_reminder', { actorId: hostId, text: `is live now: ${s.title}`, link: `/live/${streamId}`, dedupe: `sched:${s.id}:start` });
  return s.id;
}
// Every minute: 15-minute and start reminders, then missed slots.
async function sweep(notifications) {
  const now = clock.now();
  const sent = [];
  const soon = await pool().query(`SELECT s.*, ${USER_COLS} FROM live_schedules s JOIN users u ON u.id = s.host_id
    WHERE s.status = 'scheduled' AND NOT u.is_banned AND ((NOT s.reminded_15 AND s.starts_at <= $1) OR (NOT s.reminded_start AND s.starts_at <= $2))`,
  [new Date(now + REMIND_BEFORE_MS), new Date(now)]);
  for (const s of soon.rows) {
    const start = new Date(s.starts_at).getTime() <= now;
    const col = start ? 'reminded_start' : 'reminded_15';
    const u = await pool().query(`UPDATE live_schedules SET ${col} = TRUE${start ? ', reminded_15 = TRUE' : ''} WHERE id = $1 AND NOT ${col} RETURNING id`, [s.id]);
    if (!u.rows.length) continue;
    const ids = await reminderIds(s.id);
    if (notifications) {
      if (start) await notifications.notifyMany(ids, 'live_reminder', { actorId: s.host_id, text: `is starting now: ${s.title}`, link: `/live?s=${s.id}`, dedupe: `sched:${s.id}:start` });
      else await notifications.notifyMany(ids, 'live_reminder', { actorId: s.host_id, text: `goes live in 15 minutes: ${s.title}`, link: `/live?s=${s.id}`, dedupe: `sched:${s.id}:15` });
      // The host gets the same nudge (no actor, so it isn't skipped as "your own action").
      await notifications.notify(s.host_id, 'live_reminder', { text: start ? `It's time: "${s.title}". Go live now.` : `Your live "${s.title}" starts in 15 minutes.`, link: '/live', dedupe: `sched:${s.id}:host:${start ? 'start' : '15'}` });
    }
    sent.push({ id: s.id, kind: start ? 'start' : '15', to: ids.length });
  }
  await pool().query("UPDATE live_schedules SET status = 'missed' WHERE status = 'scheduled' AND starts_at < $1", [new Date(now - LATE_MS)]);
  await pool().query("UPDATE live_schedules SET status = 'done' WHERE status = 'live' AND stream_id IN (SELECT id FROM live_streams WHERE status = 'ended')");
  return sent;
}

// iCalendar file (RFC 5545), one hour long, with a 15-minute alarm.
function ics(s, baseUrl) {
  const z = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const escTxt = (t) => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const start = new Date(s.startsAt), end = new Date(start.getTime() + 60 * 60 * 1000);
  const url = `${baseUrl}/live?s=${s.id}`;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ancient Intelligenz//Pass or Cash//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:live-${s.id}@passorcash.com`, `DTSTAMP:${z(clock.now())}`, `DTSTART:${z(start)}`, `DTEND:${z(end)}`,
    `SUMMARY:${escTxt(`🔴 $${s.host.username} live: ${s.title}`)}`, `DESCRIPTION:${escTxt(`Watch $${s.host.username} live on Pass or Cash. ${url}`)}`, `URL:${url}`,
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', `DESCRIPTION:${escTxt(s.title)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

module.exports = { clock, MIN_AHEAD_MS, MAX_AHEAD_MS, MAX_UPCOMING, REMIND_BEFORE_MS, create, get, setCover, getCover, upcoming, remind, cancel, onGoLive, sweep, ics, fmtWhen };
