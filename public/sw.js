/**
 * Nellai72 City Bus Live Tracking - Service Worker
 * Strategy:
 *  - Core app shell: Stale-While-Revalidate / Precache
 *  - HTML navigation: Network-First with cache fallback
 *  - Real-time APIs (/api/*, Supabase, Socket.IO): Network-First (Never stale live bus data)
 */

const CACHE_NAME = 'nellai72-pwa-v1.1.0';

const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/css/style.css',
  '/data.json',
  '/silence.wav',
  '/assets/vetri-payanam-logo.png',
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
  '/js/proximity-alarm.js',
  '/js/cloud-db.js',
  '/js/i18n.js',
  '/js/where-is-my-bus.js',
  '/js/pwa.js',
  '/js/vendor/jsQR.js',
  '/js/vendor/qrcode.js'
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

// Activate Event: Clean up legacy caches & claim clients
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

  // Skip non-GET requests and browser extensions
  if (req.method !== 'GET' || !url.protocol.startsWith('http')) {
    return;
  }

  // 1. REALTIME & API TRAFFIC: Always Network First (never serve stale GPS or route data)
  if (
    url.pathname.startsWith('/api/') ||
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('firebase') ||
    url.pathname.includes('/socket.io/')
  ) {
    event.respondWith(
      fetch(req).catch(() => {
        // Return HTTP 503 offline JSON payload so callers do not confuse offline fallback with live API success
        return new Response(JSON.stringify({ offline: true, error: 'Network offline' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }

  // 2. HTML Navigation requests: Network first, fallback to cached App Shell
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
          const cached = await caches.match(req);
          if (cached) return cached;
          return caches.match('/index.html') || caches.match('/');
        })
    );
    return;
  }

  // 3. Static Assets (JS, CSS, Images, Fonts): Stale-While-Revalidate
  event.respondWith(
    caches.match(req).then((cachedResponse) => {
      const fetchPromise = fetch(req)
        .then((networkResponse) => {
          if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse || new Response('', { status: 504 }));

      return cachedResponse || fetchPromise;
    })
  );
});

