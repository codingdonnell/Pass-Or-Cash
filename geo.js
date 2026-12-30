// Coarse, IP-based location for public room matching only.
// Uses the offline fast-geoip database (GeoLite data by MaxMind, read from disk on demand so it uses little memory):
// no outside API calls, no precise location.
// Per user we keep country, region/state code and lat/lon rounded to 1 decimal (~10 km), refreshed at most daily.
// Nobody else ever sees these values; other players only see a room label such as "Virginia, US".
const db = require('./db');

const REFRESH_MS = 24 * 60 * 60 * 1000;
const COARSE_AREA_KM = 250; // geoip "area" is its accuracy radius; coordinates vaguer than this are dropped
const LOCAL_MILES = 100;

let geoip = null, geoipTried = false;
function geoipLookup(ip) {
  if (!geoipTried) {
    geoipTried = true;
    try { geoip = require('fast-geoip'); } catch (e) { console.error('fast-geoip not available; locations stay unknown:', e.message); }
  }
  return geoip ? geoip.lookup(ip) : null; // returns a Promise
}
let lookupFn = geoipLookup;
// Tests swap the lookup for a fake one.
function setLookup(fn) { lookupFn = fn || geoipLookup; }
function preload() { if (lookupFn === geoipLookup) Promise.resolve(geoipLookup('8.8.8.8')).catch(() => {}); }

const round1 = (x) => Math.round(x * 10) / 10;
const isPrivateIp = (ip) => !ip || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$|fc|fd|fe80:)/i.test(ip);

// ip -> { country, region, lat, lon } (coarse) or null when unknown.
async function lookupIp(ip) {
  ip = String(ip || '').trim().replace(/^::ffff:/i, '');
  if (isPrivateIp(ip)) return null;
  let g;
  try { g = await lookupFn(ip); } catch { g = null; }
  if (!g || !/^[A-Z]{2}$/.test(String(g.country || ''))) return null;
  const region = /^[A-Z0-9]{1,3}$/i.test(String(g.region || '')) ? String(g.region).toUpperCase() : null;
  const ll = Array.isArray(g.ll) ? g.ll : null;
  const precise = ll && Number.isFinite(+ll[0]) && Number.isFinite(+ll[1]) && !(g.area && g.area > COARSE_AREA_KM) && (region || g.city);
  return { country: g.country, region, lat: precise ? round1(+ll[0]) : null, lon: precise ? round1(+ll[1]) : null };
}

async function getUserGeo(userId) {
  const r = await db.pool.query('SELECT country, region, lat, lon, updated_at FROM user_geo WHERE user_id = $1', [userId]);
  const g = r.rows[0];
  if (!g || !g.country) return null;
  return { country: g.country, region: g.region || null, lat: g.lat == null ? null : +g.lat, lon: g.lon == null ? null : +g.lon };
}

// Store the user's coarse location from this request's IP. force=true at login; otherwise at most once a day.
// An unknown lookup never wipes a known location.
async function refreshUserGeo(userId, ip, force = false) {
  if (!userId) return null;
  const cur = (await db.pool.query('SELECT updated_at, country FROM user_geo WHERE user_id = $1', [userId])).rows[0];
  if (cur && !force && Date.now() - new Date(cur.updated_at).getTime() < REFRESH_MS) return null;
  const g = await lookupIp(ip);
  if (!g) {
    if (!cur) await db.pool.query('INSERT INTO user_geo (user_id, updated_at) VALUES ($1, now()) ON CONFLICT (user_id) DO NOTHING', [userId]);
    else if (!cur.country) await db.pool.query('UPDATE user_geo SET updated_at = now() WHERE user_id = $1', [userId]);
    return null;
  }
  await db.pool.query(
    `INSERT INTO user_geo (user_id, country, region, lat, lon, updated_at) VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (user_id) DO UPDATE SET country = $2, region = $3, lat = $4, lon = $5, updated_at = now()`,
    [userId, g.country, g.region, g.lat, g.lon]);
  return g;
}

function milesBetween(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}
const hasCoords = (g) => g && g.lat != null && g.lon != null;

// May a player at `viewer` join a public room of this region hosted from `host`?
//   local:        within ~100 miles (rounded coords), or same country + state when coordinates are missing.
//                 Unknown location can't join Local rooms.
//   out_of_state: both in the US, different states. If the joiner's location (or state) is unknown, allowed.
//   overseas:     joiner's country differs from the host's. If the joiner's location is unknown, allowed.
function eligible(region, host, viewer) {
  if (!host) return false;
  if (region === 'local') {
    if (!viewer) return false;
    if (hasCoords(host) && hasCoords(viewer)) return milesBetween(host, viewer) <= LOCAL_MILES;
    return viewer.country === host.country && !!viewer.region && viewer.region === host.region;
  }
  if (region === 'out_of_state') {
    if (!viewer) return true;
    if (viewer.country !== 'US') return false;
    if (!viewer.region || !host.region) return true;
    return viewer.region !== host.region;
  }
  if (region === 'overseas') {
    if (!viewer) return true;
    return viewer.country !== host.country;
  }
  return false;
}

// Can a host at this location open a public room of this region? (Their location is what the rule checks against.)
function canHost(region, host) {
  if (!host) return 'We could not work out your area, so you can only host friends-only rooms for now.';
  if (region === 'local' && !hasCoords(host) && !host.region) return 'We could not work out your area closely enough to host a Local room.';
  if (region === 'out_of_state' && (host.country !== 'US' || !host.region)) return 'Out of state rooms are for hosts in the US.';
  return null;
}

const US_STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'Washington DC', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky',
  LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee',
  TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico' };
let names = null;
try { names = new Intl.DisplayNames(['en'], { type: 'region' }); } catch {}
const countryName = (cc) => { try { return (names && names.of(cc)) || cc; } catch { return cc; } };
// "Virginia, US" for US players; "Canada" / "United Kingdom" elsewhere.
function placeLabel(g) {
  if (!g) return null;
  if (g.country === 'US') return g.region && US_STATES[g.region] ? `${US_STATES[g.region]}, US` : 'US';
  return countryName(g.country);
}
// What a public room shows to others: only the host's coarse area, never coordinates.
function roomLabel(region, host) {
  if (region === 'local') return placeLabel(host) || 'Local';
  if (region === 'out_of_state') return host && host.region && US_STATES[host.region] ? `Out of state · from ${US_STATES[host.region]}` : 'Out of state';
  if (region === 'overseas') return host && host.country ? `Overseas · from ${host.country}` : 'Overseas';
  return '';
}

module.exports = { lookupIp, setLookup, preload, getUserGeo, refreshUserGeo, eligible, canHost, milesBetween, placeLabel, roomLabel, LOCAL_MILES, REFRESH_MS };
