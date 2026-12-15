/* HAS BEAUTY v3.0.0: guarda o "esqueleto" do app para abrir mais rápido e mostra uma página amigável sem internet.
   Nunca guarda nada de /api (dados pessoais ficam sempre no servidor). */
const V = 'bh-v3.0.0', SHELL = ['/offline.html', '/favicon.svg', '/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('bh-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const okToCache = r => r && r.status === 200 && r.type === 'basic';
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { if (okToCache(r)) { const c = r.clone(); caches.open(V).then(x => x.put('/', c)); } return r; })
      .catch(() => caches.match('/').then(r => r || caches.match('/offline.html'))));
    return;
  }
  if (/\.(?:css|js|svg|png|jpg|webp|woff2?)$/.test(url.pathname) || url.pathname === '/site.webmanifest') {
    e.respondWith(caches.open(V).then(async c => {
      const hit = await c.match(req), net = fetch(req).then(r => { if (okToCache(r)) c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
  }
});
