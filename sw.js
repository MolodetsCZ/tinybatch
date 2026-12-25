const CACHE_VERSION = 'tinybatch-v4.0.1';
const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './vendor/jszip.min.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

function isDevInternalPath(pathname) {
  return pathname.startsWith('/@') || pathname.includes('/node_modules/');
}

function isMimeValidForRequest(request, response) {
  const ct = (response.headers.get('content-type') || '').toLowerCase();
  if (request.destination === 'style' && ct && !ct.includes('text/css')) {
    return false;
  }
  return true;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) =>
        Promise.all(
          APP_SHELL_ASSETS.map(async (assetUrl) => {
            const headers = assetUrl.endsWith('.css')
              ? { Accept: 'text/css,*/*;q=0.1' }
              : undefined;
            const req = new Request(assetUrl, { headers, cache: 'reload' });
            const res = await fetch(req);
            if (!res || !res.ok) return;
            // Skip caching Vite dev CSS-as-JS transforms so stylesheets stay valid
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (assetUrl.endsWith('.css') && !ct.includes('text/css')) return;
            await cache.put(assetUrl, res);
          })
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isDevInternalPath(url.pathname)) return;

  // Navigation requests fall back to cached index.html for offline relaunch
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Cache-first strategy for all local static assets (verifying MIME for styles)
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached && isMimeValidForRequest(request, cached)) {
        return cached;
      }
      return fetch(request).then((response) => {
        if (
          response &&
          response.ok &&
          response.type === 'basic' &&
          isMimeValidForRequest(request, response)
        ) {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
