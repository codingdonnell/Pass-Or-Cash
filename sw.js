// Pass or Cash service worker: makes the site installable, receives "Share to Pass or Cash" and shows Web Push notifications
// (Web Share Target). Pages are never cached here, so the site is always fresh.
// A share arrives as a multipart POST to /share-target: files are kept in the 'poc-share' cache for the composer,
// then the browser is sent to /post?shared=1 with the title / text / url, where the composer opens prefilled.
const SHARE_CACHE = 'poc-share';
const MAX_FILES = 4, MAX_FILE_BYTES = 40 * 1024 * 1024;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.origin === location.origin && url.pathname === '/share-target') {
    event.respondWith(receiveShare(event.request));
  }
});
async function receiveShare(request) {
  const q = new URLSearchParams({ shared: '1' });
  try {
    const form = await request.formData();
    for (const k of ['title', 'text', 'url']) { const v = form.get(k); if (typeof v === 'string' && v.trim()) q.set(k, v.slice(0, 2000)); }
    const files = form.getAll('media').filter((f) => f && typeof f === 'object' && f.size > 0 && f.size <= MAX_FILE_BYTES && /^(image|video)\//.test(f.type)).slice(0, MAX_FILES);
    const cache = await caches.open(SHARE_CACHE);
    for (const key of await cache.keys()) await cache.delete(key);
    for (let i = 0; i < files.length; i++) {
      await cache.put(`/__share/${i}`, new Response(files[i], { headers: { 'Content-Type': files[i].type, 'X-Name': encodeURIComponent(files[i].name || 'shared') } }));
    }
    if (files.length) q.set('files', String(files.length));
  } catch (e) { q.set('share_error', '1'); }
  return Response.redirect('/post?' + q.toString(), 303);
}

// ---------- Web Push (wave 1): show the notification, open its page when tapped ----------
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : '' }; }
  const title = d.title || 'Pass or Cash';
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: d.tag || undefined, renotify: !!d.tag,
    data: { url: typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/' }
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) { if (w.url === url && 'focus' in w) return w.focus(); }
    for (const w of wins) { if ('navigate' in w && 'focus' in w) { await w.focus(); return w.navigate(url); } }
    return self.clients.openWindow(url);
  })());
});
