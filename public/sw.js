'use strict';

// Minimální service worker: aplikace se po instalaci načte i při krátkém výpadku sítě.
// Data z API (/api/) se nikdy necachují, aby pokladna vždy ukazovala aktuální stav.
const CACHE = 'bara-shell-v3';
const SHELL = [
  '/',
  '/styles.css',
  '/app.js',
  '/pages-ops.js',
  '/pages-tools.js',
  '/pages-cash.js',
  '/pages-admin.js',
  '/sklad/index.html',
  '/pokladna/index.html',
  '/manifest.json',
  '/manifest-sklad.json',
  '/pokladna-icon.svg',
  '/sklad-icon.svg',
  '/icons/sklad-192.png',
  '/icons/pokladna-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }
  // Nejdřív síť (aktuální verze), při výpadku záloha z cache.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('/pokladna/index.html')))
  );
});
