/* Офлайн-оболочка игры: страница открывается на планшете и без компьютера.
   Игровые данные при этом живут в localStorage, а запросы к программе (/api, /ws) не кэшируются. */
const CACHE = 'poker-kubiki-v1';
const SHELL = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'util.js',
  'command.js',
  'voice.js',
  'resample.js',
  'manifest.webmanifest',
  'favicon.png',
  'favicon-64.png',
  'favicon-maskable.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api') || url.pathname === '/ws') return;
  if (url.origin !== location.origin) return;

  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      if (hit) {
        // фон: добираем свежую версию на следующий запуск
        fetch(e.request).then((r) => {
          if (r && r.ok) caches.open(CACHE).then((c) => c.put(e.request, r.clone()));
        }).catch(() => { });
        return hit;
      }
      return fetch(e.request).then((r) => {
        if (r && r.ok) caches.open(CACHE).then((c) => c.put(e.request, r.clone()));
        return r;
      });
    })
  );
});
