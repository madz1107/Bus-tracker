/**
 * Nellai72 City Bus Live Tracking - Service Worker
 * Strategy:
 *  - Real-time APIs (/api/*, Supabase, Firebase, Socket.IO): Network-Only (Never stale live bus data)
 *  - HTML navigation & same-origin App Shell (/css/*, /js/*, manifest*.json):
 *      Network-First (guarantees Phone & Laptop always receive the exact same latest version)
 *  - Images / Icons / Third-party CDN static files: Stale-While-Revalidate
 */

const CACHE_NAME = 'nellai72-pwa-v1.2.3';

const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/css/style.css',
  '/manifest.json',
  '/manifest-passenger.json',
  '/manifest-bus.json',
  '/manifest-admin.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/js/app.js',
  '/js/state.js',
  '/js/passenger-tools.js',
  '/js/passenger.js',
  '/js/Bus.js',
  '/js/admin.js',
  '/js/map-manager.js',
  '/js/geo-engine.js',
  '/js/priority-engine.js',
  '/js/cloud-db.js',
  '/js/i18n.js',
  '/js/where-is-my-bus.js',
  '/js/pwa.js'
];

// Install Event: Precache core assets & activate immediately
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('PWA Precache warning (some files skipped):', err);
      });
    }).then(() => self.skipWaiting())
  );
});

// Activate Event: Clean up all legacy caches & claim clients immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Skip non-GET requests and non-HTTP schemes
  if (req.method !== 'GET' || !url.protocol.startsWith('http')) {
    return;
  }

  // 1. REALTIME & API TRAFFIC: Always Network (never serve stale GPS or route data)
  if (
    url.pathname.startsWith('/api/') ||
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('firebase') ||
    url.pathname.includes('/socket.io/')
  ) {
    event.respondWith(
      fetch(req).catch(() => {
        return new Response(JSON.stringify({ offline: true, error: 'Network offline' }), {
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }

  // 2. HTML Navigation requests: Network-first so mobile & desktop always load latest HTML
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(req, { ignoreSearch: true });
          if (cached) return cached;
          return (await caches.match('/index.html')) || (await caches.match('/'));
        })
    );
    return;
  }

  // 3. Same-origin CSS, JS & Manifests: Network-First with cache-bust revalidation
  const isSameOrigin = url.origin === self.location.origin;
  const isAppAsset = isSameOrigin && (
    url.pathname.startsWith('/css/') ||
    url.pathname.startsWith('/js/') ||
    url.pathname.endsWith('.json') ||
    url.pathname === '/sw.js'
  );

  if (isAppAsset) {
    event.respondWith(
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cached = await caches.match(req, { ignoreSearch: true });
          return cached || new Response('', { status: 504 });
        })
    );
    return;
  }

  // 4. Images, Icons & Third-Party CDN Assets: Stale-While-Revalidate
  event.respondWith(
    caches.match(req).then((cachedResponse) => {
      const fetchPromise = fetch(req)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse || null);

      return cachedResponse || fetchPromise;
    })
  );
});
