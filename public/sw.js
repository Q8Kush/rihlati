// يحفظ واجهة زول سيوبر على الموبايل لتفتح بدون إنترنت (مهم للمشرف في الطريق)
const VERSION = 'rihlati-v19';
const SHELL = [
  '/', '/inspector',
  '/assets/base.css', '/assets/passenger.css', '/assets/inspector.css',
  '/assets/core.js', '/assets/splash.js', '/assets/i18n.js', '/assets/passenger.js', '/assets/inspector.js',
  '/manifest.webmanifest', '/inspector.webmanifest',
  '/icons/icon.svg', '/icons/inspector.svg', '/icons/company.svg', '/icons/admin.svg', '/icons/icon-192.png', '/icons/inspector-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // الصفحات: من الشبكة أولاً، وعند انقطاعها من النسخة المحفوظة
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      if (res.ok) caches.open(VERSION).then((c) => c.put(url.pathname, copy));
      return res;
    }).catch(() => caches.match(url.pathname).then((r) => r || caches.match('/'))));
    return;
  }
  // الملفات الثابتة: من المحفوظ فوراً مع تحديثه في الخلفية
  e.respondWith(caches.match(req).then((cached) => {
    const net = fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => cached);
    return cached || net;
  }));
});
