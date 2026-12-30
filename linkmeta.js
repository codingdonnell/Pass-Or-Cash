// Link posts: a safe fetcher for a page's Open Graph / Twitter-card metadata, plus official embed players for
// YouTube, TikTok, Instagram, X, Facebook, Twitch, SoundCloud and Spotify.
// Fetcher rules (SSRF): https only, port 443, no user:pass in the URL, every DNS answer checked and the connection
// pinned to a checked public address (no private, loopback, link-local, CGNAT, multicast or reserved ranges, IPv4 or
// IPv6), 5 s for the whole fetch, 1 MB cap, at most 3 redirects (each checked the same way), HTML only.
// Results are cached in memory (6 h) and copied onto the post, so feeds never refetch.
const https = require('https');
const dns = require('dns');
const net = require('net');

const TIMEOUT_MS = 5000, MAX_BYTES = 1024 * 1024, MAX_REDIRECTS = 3;
const CACHE_TTL = 6 * 60 * 60 * 1000, CACHE_MAX = 500;
const URL_MAX = 2000, TITLE_MAX = 200, DESC_MAX = 400, SITE_MAX = 80;
const cache = new Map();

const blocked = (msg) => Object.assign(new Error(msg || "That link can't be shared."), { status: 400, blocked: true });

// ---------- address checks ----------
function v4ToInt(ip) { return ip.split('.').reduce((n, x) => n * 256 + Number(x), 0); }
const V4_BLOCKS = [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]].map(([a, bits]) => [v4ToInt(a), bits]);
function isPrivateIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const n = v4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase().split('%')[0];
    const mapped = /^(?:0*:)*(?:::)?ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x) || /^::(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mapped) return isPrivateIp(mapped[1]);
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(x)) { // ::ffff:7f00:1 form
      const [, a, b] = x.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      const h = parseInt(a, 16), l = parseInt(b, 16);
      return isPrivateIp(`${h >> 8}.${h & 255}.${l >> 8}.${l & 255}`);
    }
    if (x === '::' || x === '::1') return true;
    const first = parseInt(x.split(':')[0] || '0', 16);
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
    if ((first & 0xff00) === 0xff00) return true; // multicast
    if (first === 0x2001 && parseInt(x.split(':')[1] || '0', 16) === 0x0db8) return true; // documentation
    if (first === 0x64 && x.startsWith('64:ff9b:')) return true; // NAT64 can reach IPv4 private space
    if (first === 0x2002) return true; // 6to4 (embeds an IPv4 address)
    if (first === 0) return true;
    return false;
  }
  return true;
}

// Clean up what someone pasted: adds https:// when there is no scheme; refuses anything but https.
function normalizeUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) throw Object.assign(new Error('Paste a link to share.'), { status: 400 });
  if (s.length > URL_MAX) throw blocked('That link is too long.');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s.replace(/^\/\//, '');
  let u;
  try { u = new URL(s); } catch { throw Object.assign(new Error("That doesn't look like a link."), { status: 400 }); }
  if (u.protocol !== 'https:') throw blocked('Only https:// links can be shared.');
  if (u.username || u.password) throw blocked('Links with a username or password can\'t be shared.');
  if (u.port && u.port !== '443') throw blocked("Links to unusual ports can't be shared.");
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isPrivateIp(host)) throw blocked("Links to private or local addresses can't be shared.");
  if (!host.includes('.') || /\.(local|localhost|internal|lan|home|corp|intranet)$/i.test(host) || /^localhost$/i.test(host)) throw blocked("Links to private or local addresses can't be shared.");
  u.hash = '';
  return u;
}

// dns lookup that only ever hands a checked public address to the socket (stops DNS rebinding too).
const deps = {
  resolve: (host) => new Promise((ok, no) => dns.lookup(host, { all: true, verbatim: true }, (e, list) => (e ? no(e) : ok(list)))),
  request: (opts, cb) => https.request(opts, cb)
};
function safeLookup(hostname, options, cb) {
  if (typeof options === 'function') { cb = options; options = {}; }
  deps.resolve(hostname).then((list) => {
    const good = (list || []).filter((a) => !isPrivateIp(a.address));
    if (!list || !list.length || good.length !== list.length) return cb(blocked("Links to private or local addresses can't be shared."));
    if (options && options.all) return cb(null, good);
    cb(null, good[0].address, good[0].family);
  }, () => cb(Object.assign(new Error("Couldn't reach that site."), { status: 400 })));
}

function fetchOnce(u, deadline, { json = false } = {}) {
  return new Promise((resolve, reject) => {
    const left = deadline - Date.now();
    if (left <= 0) return reject(Object.assign(new Error('That site took too long to answer.'), { status: 400 }));
    const req = deps.request({
      protocol: 'https:', hostname: u.hostname.replace(/^\[|\]$/g, ''), port: 443, path: u.pathname + u.search, method: 'GET', lookup: safeLookup,
      servername: net.isIP(u.hostname) ? undefined : u.hostname, timeout: left,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PassOrCashBot/1.0; +https://passorcash.com)', Accept: json ? 'application/json' : 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1', 'Accept-Language': 'en' }
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) { res.resume(); return resolve({ redirect: res.headers.location }); }
      const type = String(res.headers['content-type'] || '');
      if (status >= 400) { res.resume(); return reject(Object.assign(new Error(`That page answered ${status}.`), { status: 400, soft: true })); }
      if (!(json ? /json/i : /text\/html|application\/xhtml/i).test(type)) { res.resume(); return resolve({ html: '', type }); }
      const len = Number(res.headers['content-length'] || 0);
      const parts = []; let got = 0;
      res.on('data', (c) => {
        got += c.length;
        if (got > MAX_BYTES) { parts.push(c.subarray(0, c.length - (got - MAX_BYTES))); res.destroy(); return; } // keep the first 1 MB
        parts.push(c);
      });
      const done = () => resolve({ html: Buffer.concat(parts).toString('utf8'), type });
      res.on('end', done); res.on('close', done);
      res.on('error', () => done());
      void len;
    });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('That site took too long to answer.'), { status: 400 })), left);
    req.on('error', (e) => { clearTimeout(timer); reject(e.status ? e : Object.assign(new Error("Couldn't reach that site."), { status: 400, soft: true })); });
    req.on('timeout', () => req.destroy(Object.assign(new Error('That site took too long to answer.'), { status: 400, soft: true })));
    req.on('close', () => clearTimeout(timer));
    req.end();
  });
}

// ---------- HTML → metadata ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = (s) => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ENT[e.toLowerCase()] ?? m;
});
const clean = (s, max) => { const t = decode(s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max - 1) + '…' : t; };
function parseMeta(html, base) {
  const head = html.slice(0, 600000);
  const meta = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const attr = (n) => { const m = new RegExp(`\\b${n}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? (m[2] ?? m[3] ?? m[4]) : null; };
    const key = (attr('property') || attr('name') || '').toLowerCase();
    const content = attr('content');
    if (key && content != null && meta[key] == null) meta[key] = content;
  }
  const titleTag = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head) || [])[1];
  const pick = (...keys) => keys.map((k) => meta[k]).find((v) => v && String(v).trim());
  let image = pick('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src');
  if (image) { try { const iu = new URL(decode(image).trim(), base); image = iu.protocol === 'https:' && !net.isIP(iu.hostname) ? iu.href.slice(0, URL_MAX) : null; } catch { image = null; } }
  return {
    title: clean(pick('og:title', 'twitter:title') || titleTag || '', TITLE_MAX),
    description: clean(pick('og:description', 'twitter:description', 'description') || '', DESC_MAX),
    image: image || null,
    siteName: clean(pick('og:site_name', 'application-name') || '', SITE_MAX)
  };
}

// ---------- official embeds ----------
const PLATFORM_NAMES = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', x: 'X', facebook: 'Facebook', twitch: 'Twitch', soundcloud: 'SoundCloud', spotify: 'Spotify' };
// Returns { provider, src, ratio (w/h) | height (px), needsParent } or null. The src is always built here from an id
// we parsed (never HTML from the other site). Twitch needs ?parent=<our host>, which the browser adds.
function embedFor(raw) {
  let u; try { u = new URL(raw); } catch { return null; }
  const h = u.hostname.toLowerCase().replace(/^(www|m|mobile|music)\./, '');
  const p = u.pathname.split('/').filter(Boolean);
  const id = (s, re) => (s && re.test(s) ? s : null);
  if (h === 'youtube.com' || h === 'youtube-nocookie.com' || h === 'youtu.be') {
    let v = null, shorts = false;
    if (h === 'youtu.be') v = p[0];
    else if (p[0] === 'watch') v = u.searchParams.get('v');
    else if (['embed', 'shorts', 'live', 'v'].includes(p[0])) { v = p[1]; shorts = p[0] === 'shorts'; }
    v = id(v, /^[A-Za-z0-9_-]{11}$/);
    if (!v) return null;
    const t = parseInt(u.searchParams.get('t') || u.searchParams.get('start') || '', 10);
    return { provider: 'youtube', src: `https://www.youtube-nocookie.com/embed/${v}?rel=0&playsinline=1${t > 0 ? '&start=' + t : ''}`, ratio: shorts ? 9 / 16 : 16 / 9 };
  }
  if (h === 'tiktok.com') {
    const i = p.indexOf('video'); const v = id(i >= 0 ? p[i + 1] : (p[0] === 'embed' ? p[p.length - 1] : null), /^\d{6,25}$/);
    return v ? { provider: 'tiktok', src: `https://www.tiktok.com/player/v1/${v}?music_info=1&description=1&rel=0`, ratio: 9 / 16, maxWidth: 340 } : null;
  }
  if (h === 'instagram.com') {
    const i = p.findIndex((x) => ['p', 'reel', 'reels', 'tv'].includes(x)); const c = id(i >= 0 ? p[i + 1] : null, /^[A-Za-z0-9_-]{5,40}$/);
    return c ? { provider: 'instagram', src: `https://www.instagram.com/${p[i] === 'reels' ? 'reel' : p[i]}/${c}/embed/`, height: 620, maxWidth: 420 } : null;
  }
  if (h === 'x.com' || h === 'twitter.com') {
    const i = p.indexOf('status'); const s = id(i >= 0 ? p[i + 1] : null, /^\d{5,25}$/);
    return s ? { provider: 'x', src: `https://platform.twitter.com/embed/Tweet.html?id=${s}&theme=dark&dnt=true`, height: 560, maxWidth: 550 } : null;
  }
  if (h === 'facebook.com' || h === 'fb.watch') {
    if (h === 'fb.watch' || p.includes('videos') || p[0] === 'watch' || p[0] === 'reel') {
      return { provider: 'facebook', src: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(u.href)}&show_text=false`, ratio: p[0] === 'reel' ? 9 / 16 : 16 / 9, maxWidth: p[0] === 'reel' ? 340 : undefined };
    }
    if (p.includes('posts') || p[0] === 'permalink.php' || p[0] === 'photo' || p.includes('photos') || p[0] === 'share') {
      return { provider: 'facebook', src: `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(u.href)}&show_text=true`, height: 600, maxWidth: 500 };
    }
    return null;
  }
  if (h === 'twitch.tv' || h === 'clips.twitch.tv') {
    if (h === 'clips.twitch.tv' && id(p[0], /^[A-Za-z0-9_-]{3,100}$/)) return { provider: 'twitch', src: `https://clips.twitch.tv/embed?clip=${p[0]}&autoplay=false`, ratio: 16 / 9, needsParent: true };
    if (p[1] === 'clip' && id(p[2], /^[A-Za-z0-9_-]{3,100}$/)) return { provider: 'twitch', src: `https://clips.twitch.tv/embed?clip=${p[2]}&autoplay=false`, ratio: 16 / 9, needsParent: true };
    if (p[0] === 'videos' && id(p[1], /^\d{3,20}$/)) return { provider: 'twitch', src: `https://player.twitch.tv/?video=v${p[1]}&autoplay=false`, ratio: 16 / 9, needsParent: true };
    if (p.length === 1 && id(p[0], /^[A-Za-z0-9_]{3,25}$/) && !['directory', 'videos', 'settings', 'p', 'search'].includes(p[0])) return { provider: 'twitch', src: `https://player.twitch.tv/?channel=${p[0]}&autoplay=false`, ratio: 16 / 9, needsParent: true };
    return null;
  }
  if (h === 'soundcloud.com' && p.length >= 2 && !['discover', 'search', 'you', 'stream'].includes(p[0])) {
    return { provider: 'soundcloud', src: `https://w.soundcloud.com/player/?url=${encodeURIComponent('https://soundcloud.com/' + p.join('/'))}&color=%23ff6fb5&auto_play=false&visual=${p[1] === 'sets' ? 'false' : 'true'}&show_comments=false`, height: p[1] === 'sets' ? 380 : 300 };
  }
  if (h === 'open.spotify.com') {
    const q = p[0] && p[0].startsWith('intl-') ? p.slice(1) : p;
    if (['track', 'album', 'playlist', 'episode', 'show', 'artist'].includes(q[0]) && id(q[1], /^[A-Za-z0-9]{10,40}$/)) {
      return { provider: 'spotify', src: `https://open.spotify.com/embed/${q[0]}/${q[1]}?theme=0`, height: q[0] === 'track' || q[0] === 'episode' ? 152 : 352 };
    }
  }
  return null;
}

// ---------- fetch with redirects + cache ----------
// GET with up to 3 checked redirects; returns { u: final URL, html } (html = body text, JSON for oEmbed).
async function getFollow(start, deadline, opts) {
  let u = start, redirects = 0;
  for (;;) {
    const r = await fetchOnce(u, deadline, opts);
    if (!r.redirect) return { u, html: r.html || '' };
    if (++redirects > MAX_REDIRECTS) throw Object.assign(new Error('That link redirects too many times.'), { status: 400, soft: true });
    let next; try { next = new URL(r.redirect, u); } catch { throw Object.assign(new Error('That link redirects somewhere broken.'), { status: 400, soft: true }); }
    u = normalizeUrl(next.href); // https only, no private hosts, every hop
  }
}
// Official oEmbed endpoints (public, no key): used for the title / thumbnail / author when a site's page doesn't give
// good Open Graph tags to a bot (YouTube often doesn't). Only the metadata is used; the player src is always ours.
const OEMBED = {
  youtube: (u) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u)}`,
  tiktok: (u) => `https://www.tiktok.com/oembed?url=${encodeURIComponent(u)}`,
  spotify: (u) => `https://open.spotify.com/oembed?url=${encodeURIComponent(u)}`,
  soundcloud: (u) => `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(u)}`,
  x: (u) => `https://publish.twitter.com/oembed?omit_script=1&dnt=true&url=${encodeURIComponent(u)}`
};
async function oembed(provider, url, deadline) {
  if (!OEMBED[provider]) return null;
  const r = await getFollow(normalizeUrl(OEMBED[provider](url)), deadline, { json: true });
  const j = JSON.parse(r.html || 'null');
  if (!j || typeof j !== 'object') return null;
  let thumb = typeof j.thumbnail_url === 'string' ? j.thumbnail_url : null;
  try { if (thumb && new URL(thumb).protocol !== 'https:') thumb = null; } catch { thumb = null; }
  return { title: clean(j.title || '', TITLE_MAX), author: clean(j.author_name || '', SITE_MAX), image: thumb, siteName: clean(j.provider_name || '', SITE_MAX) };
}
async function fetchMeta(raw) {
  const start = normalizeUrl(raw);
  const key = start.href;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.value;
  const deadline = Date.now() + TIMEOUT_MS;
  const early = embedFor(start.href);
  const swallow = (e) => { if (e && e.blocked) throw e; return { err: e }; };
  // The page and (for known players) its oEmbed are fetched side by side, inside the same 5 s.
  const [page, oe0] = await Promise.all([getFollow(start, deadline).catch(swallow), early ? oembed(early.provider, start.href, deadline).catch(() => null) : null]);
  if (page.err && !oe0) throw page.err;
  const u = page.err ? start : page.u;
  const embed = embedFor(u.href) || early;
  const oe = oe0 || (embed && !early ? await oembed(embed.provider, u.href, deadline).catch(() => null) : null); // short link → real URL
  const meta = parseMeta(page.err ? '' : page.html, u.href);
  if (oe) {
    if (oe.title) meta.title = oe.title;
    if (oe.image) meta.image = oe.image;
    if (!meta.siteName && oe.siteName) meta.siteName = oe.siteName;
    if (!meta.description && oe.author) meta.description = 'by ' + oe.author;
  }
  if (!meta.image && embed && embed.provider === 'youtube') meta.image = `https://i.ytimg.com/vi/${/embed\/([A-Za-z0-9_-]{11})/.exec(embed.src)[1]}/hqdefault.jpg`;
  const value = { url: start.href, finalUrl: u.href, host: u.hostname.replace(/^www\./, ''), ...meta };
  value.embed = embed;
  if (!value.siteName && value.embed) value.siteName = PLATFORM_NAMES[value.embed.provider];
  if (!value.title) value.title = value.siteName || value.host;
  cache.set(key, { at: Date.now(), value });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return value;
}

// A preview even when the site can't be fetched (down, slow, blocks bots): the host name and the embed if we know it.
// Blocked links (http, private addresses, bad redirects to them) are never shared.
async function preview(raw) {
  try { return await fetchMeta(raw); } catch (e) {
    if (e.blocked) throw e;
    const u = normalizeUrl(raw);
    const embed = embedFor(u.href);
    return { url: u.href, finalUrl: u.href, host: u.hostname.replace(/^www\./, ''), title: embed ? PLATFORM_NAMES[embed.provider] : u.hostname.replace(/^www\./, ''),
      description: '', image: null, siteName: embed ? PLATFORM_NAMES[embed.provider] : '', embed, unfetched: true };
  }
}

module.exports = { fetchMeta, preview, normalizeUrl, isPrivateIp, embedFor, parseMeta, deps, cache, PLATFORM_NAMES, TIMEOUT_MS, MAX_BYTES, MAX_REDIRECTS };
