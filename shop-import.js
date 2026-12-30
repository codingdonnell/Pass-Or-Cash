// "Import from a link": fetch another site's product page server-side, safely, and read its Open Graph / JSON-LD Product data.
// SSRF protection:
//   - http/https only, ports 80/443 only, no user:pass@ in the URL;
//   - every hostname is resolved and EVERY address checked against private / loopback / link-local / reserved ranges
//     (IPv4 and IPv6, including IPv4-mapped and NAT64/6to4 embedded addresses);
//   - the connection is made to the address we checked (custom `lookup`), so DNS rebinding can't swap it afterwards;
//   - 5 s timeout per request, 2 MB cap for pages (5 MB for images), at most 3 redirects, each re-checked from scratch.
// Nothing from the page is trusted: text is stripped to plain text, images are sniffed and metadata-stripped (media.js).
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');
const media = require('./media');

const TIMEOUT_MS = 5000;
const PAGE_MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_MAX_BYTES = media.PHOTO_MAX_BYTES;
const MAX_REDIRECTS = 3;
const MAX_IMAGES = 4;

const blocked = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['2001:db8::', 32],
  ['100::', 64], ['2001::', 23], ['::', 96]]) blocked.addSubnet(a, p, 'ipv6');

function v4FromV6(addr) {
  // ::ffff:a.b.c.d, ::ffff:7f00:1, 64:ff9b::a.b.c.d (NAT64), 2002:AABB:CCDD:: (6to4)
  const a = addr.toLowerCase();
  let m = /^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (m) return m[1];
  const full = expandV6(a);
  if (!full) return null;
  const g = full.split(':').map((x) => parseInt(x, 16));
  const v4 = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return v4(g[6], g[7]);
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return v4(g[6], g[7]);
  if (g[0] === 0x2002) return v4(g[1], g[2]);
  return null;
}
function expandV6(a) {
  if (a.includes('.')) { // trailing dotted quad
    const i = a.lastIndexOf(':');
    const q = a.slice(i + 1).split('.').map(Number);
    if (q.length !== 4 || q.some((x) => !(x >= 0 && x <= 255))) return null;
    a = a.slice(0, i + 1) + ((q[0] << 8) | q[1]).toString(16) + ':' + ((q[2] << 8) | q[3]).toString(16);
  }
  const parts = a.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const fill = parts.length === 2 ? 8 - head.length - tail.length : 0;
  const all = [...head, ...Array(Math.max(0, fill)).fill('0'), ...tail];
  return all.length === 8 ? all.map((x) => x.padStart(4, '0')).join(':') : null;
}
function isBlockedIp(ip) {
  const fam = net.isIP(ip);
  if (fam === 4) return blocked.check(ip, 'ipv4');
  if (fam === 6) {
    const embedded = v4FromV6(ip);
    if (embedded && (net.isIP(embedded) !== 4 || blocked.check(embedded, 'ipv4'))) return true;
    return blocked.check(ip, 'ipv6');
  }
  return true; // not an IP at all: refuse
}

function importError(msg, code) { const e = new Error(msg); e.status = 400; e.code = code; return e; }

function checkUrl(raw, test) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { throw importError('Paste a full link that starts with https://', 'bad_url'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw importError('Only http and https links can be imported.', 'bad_scheme');
  if (u.username || u.password) throw importError("Links with a username or password can't be imported.", 'bad_url');
  if (u.port && !['80', '443'].includes(u.port) && !(test && test.allowPorts && test.allowPorts.includes(u.port))) throw importError("That link uses an unusual port and can't be imported.", 'bad_port');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host || /^(localhost|.*\.localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i.test(host)) throw importError("That address can't be imported.", 'blocked_host');
  if (net.isIP(host) && isBlockedIp(host)) throw importError("That address can't be imported.", 'blocked_ip');
  return u;
}

// Resolve a hostname and refuse if ANY address is private. Returns the first safe address.
const deps = { lookupAll: (host) => dns.promises.lookup(host, { all: true, verbatim: true }) };
async function resolveSafe(host, test) {
  const allowed = (ip) => !!(test && test.allowIps && test.allowIps.includes(ip));
  if (net.isIP(host)) { if (isBlockedIp(host) && !allowed(host)) throw importError("That address can't be imported.", 'blocked_ip'); return { address: host, family: net.isIP(host) }; }
  let addrs;
  try { addrs = await deps.lookupAll(host); } catch { throw importError("Couldn't find that website.", 'dns'); }
  if (!addrs || !addrs.length) throw importError("Couldn't find that website.", 'dns');
  for (const a of addrs) if (isBlockedIp(a.address) && !allowed(a.address)) throw importError("That address can't be imported.", 'blocked_ip');
  return addrs[0];
}

// One HTTP(S) GET to an already-vetted address.
function requestOnce(u, pinned, maxBytes, accept) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, {
      method: 'GET',
      headers: { 'User-Agent': 'PassOrCashImporter/1.0 (+https://passorcash.com)', Accept: accept, 'Accept-Encoding': 'identity' },
      lookup: (hostname, options, cb) => { // connect only to the address we checked
        if (options && options.all) cb(null, [{ address: pinned.address, family: pinned.family }]);
        else cb(null, pinned.address, pinned.family);
      },
      timeout: TIMEOUT_MS
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) { res.resume(); return resolve({ redirect: res.headers.location, status }); }
      if (status < 200 || status >= 300) { res.resume(); return reject(importError(`That page answered with an error (${status}).`, 'http_status')); }
      const len = parseInt(res.headers['content-length'] || '0', 10);
      if (len && len > maxBytes) { res.destroy(); return reject(importError('That page is too big to import.', 'too_big')); }
      const chunks = []; let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) { res.destroy(); reject(importError('That page is too big to import.', 'too_big')); return; }
        chunks.push(c);
      });
      res.on('end', () => resolve({ status, body: Buffer.concat(chunks), type: String(res.headers['content-type'] || '') }));
      res.on('error', reject);
    });
    const hard = setTimeout(() => req.destroy(importError('That page took too long to answer.', 'timeout')), TIMEOUT_MS);
    req.on('timeout', () => req.destroy(importError('That page took too long to answer.', 'timeout')));
    req.on('error', (e) => { clearTimeout(hard); reject(e.code === 'timeout' || e.status ? e : importError("Couldn't load that page.", 'network')); });
    req.on('close', () => clearTimeout(hard));
    req.end();
  });
}

// `_test` ({ allowIps, allowPorts }) exists only so the test suite can reach a local server; routes never pass it.
async function safeFetch(raw, { maxBytes = PAGE_MAX_BYTES, accept = 'text/html,application/xhtml+xml', _test = null } = {}) {
  let u = checkUrl(raw, _test);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const pinned = await resolveSafe(host, _test);
    const r = await requestOnce(u, pinned, maxBytes, accept);
    if (!r.redirect) return { url: u.toString(), ...r };
    if (hop === MAX_REDIRECTS) throw importError('That link redirects too many times.', 'too_many_redirects');
    let next;
    try { next = new URL(r.redirect, u); } catch { throw importError('That link redirects somewhere invalid.', 'bad_redirect'); }
    u = checkUrl(next.toString(), _test); // re-checked from scratch: scheme, port, host, and (next loop) every resolved IP
  }
  throw importError('That link redirects too many times.', 'too_many_redirects');
}

// ---------- Parsing ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
function decodeEntities(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
function plain(s, max) {
  return decodeEntities(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]*>/g, ' '))
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim().slice(0, max);
}
function metaTags(html) {
  const out = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const attr = (n) => { const r = new RegExp(`\\b${n}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return r ? (r[2] ?? r[3] ?? r[4]) : null; };
    const key = (attr('property') || attr('name') || attr('itemprop') || '').toLowerCase();
    const content = attr('content');
    if (key && content != null && !(key in out)) out[key] = decodeEntities(content);
  }
  return out;
}
function findProduct(node, depth = 0) {
  if (!node || depth > 6) return null;
  if (Array.isArray(node)) { for (const n of node) { const p = findProduct(n, depth + 1); if (p) return p; } return null; }
  if (typeof node !== 'object') return null;
  const t = node['@type'];
  if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) return node;
  if (node['@graph']) return findProduct(node['@graph'], depth + 1);
  if (node.mainEntity) return findProduct(node.mainEntity, depth + 1);
  return null;
}
function jsonLdProduct(html) {
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const p = findProduct(JSON.parse(m[1].trim())); if (p) return p; } catch { /* broken JSON-LD: skip */ }
  }
  return null;
}
function toCents(v) {
  if (v == null) return null;
  const s = String(typeof v === 'object' ? (v.price ?? v.lowPrice ?? v.value ?? '') : v).replace(/[^0-9.,]/g, '');
  if (!s) return null;
  // "1,299.99" → 1299.99; "12,50" (comma decimal) → 12.50
  const norm = /,\d{2}$/.test(s) && !/\.\d{2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  const n = Number(norm);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}
function imagesOf(v) {
  const out = [];
  const add = (x) => { if (!x) return; if (typeof x === 'string') out.push(x); else if (typeof x === 'object') add(x.url || x.contentUrl || x['@id']); };
  if (Array.isArray(v)) v.forEach(add); else add(v);
  return out;
}
// Returns { title, description, priceCents, currency, imageUrls } with everything as plain text / absolute http(s) URLs.
function parseProduct(html, baseUrl) {
  html = String(html || '');
  const meta = metaTags(html);
  const ld = jsonLdProduct(html);
  let offers = ld && ld.offers;
  if (Array.isArray(offers)) offers = offers[0];
  if (offers && offers['@type'] === 'AggregateOffer' && offers.offers) offers = Array.isArray(offers.offers) ? offers.offers[0] : offers.offers;
  const currency = String((offers && (offers.priceCurrency || offers.priceSpecification?.priceCurrency)) || meta['product:price:currency'] || meta['og:price:currency'] || '').toUpperCase() || null;
  const priceRaw = (offers && (offers.price ?? offers.lowPrice ?? offers.priceSpecification?.price)) ?? meta['product:price:amount'] ?? meta['og:price:amount'] ?? null;
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = plain((ld && ld.name) || meta['og:title'] || meta['twitter:title'] || (titleTag && titleTag[1]) || '', 80);
  const description = plain((ld && ld.description) || meta['og:description'] || meta.description || meta['twitter:description'] || '', 4000);
  const urls = [...imagesOf(ld && ld.image), ...imagesOf(meta['og:image']), ...imagesOf(meta['og:image:secure_url']), ...imagesOf(meta['twitter:image'])];
  const imageUrls = [];
  for (const raw of urls) {
    try {
      const abs = new URL(decodeEntities(raw), baseUrl).toString();
      if (/^https?:/i.test(abs) && !imageUrls.includes(abs)) imageUrls.push(abs);
    } catch { /* skip */ }
    if (imageUrls.length >= MAX_IMAGES) break;
  }
  let priceCents = toCents(priceRaw);
  if (currency && currency !== 'USD') priceCents = null; // only USD prices pre-fill; the seller types theirs otherwise
  return { title, description, priceCents, currency, imageUrls };
}

// Full import: page → product fields → downloaded, sniffed, metadata-stripped photos. `fetcher` is swappable for tests.
const io = { fetch: safeFetch };
async function importFromUrl(url) {
  const page = await io.fetch(url, { maxBytes: PAGE_MAX_BYTES });
  if (page.type && !/html|xml|text\/plain/i.test(page.type)) throw importError("That link isn't a web page.", 'not_html');
  const p = parseProduct(page.body.toString('utf8'), page.url);
  const images = [];
  for (const imgUrl of p.imageUrls) {
    try {
      const r = await io.fetch(imgUrl, { maxBytes: IMAGE_MAX_BYTES, accept: 'image/avif,image/webp,image/png,image/jpeg,image/*' });
      const t = media.sniff(r.body);
      if (!t || !['image/jpeg', 'image/png', 'image/webp'].includes(t.mime)) continue;
      images.push({ mime: t.mime, data: media.stripMetadata(r.body, t.mime) });
    } catch { /* one bad image doesn't fail the import */ }
  }
  return { title: p.title, description: p.description, priceCents: p.priceCents, currency: p.currency, images, foundImages: p.imageUrls.length };
}

module.exports = { safeFetch, checkUrl, isBlockedIp, resolveSafe, parseProduct, importFromUrl, io, deps, decodeEntities,
  TIMEOUT_MS, PAGE_MAX_BYTES, IMAGE_MAX_BYTES, MAX_REDIRECTS, MAX_IMAGES };
