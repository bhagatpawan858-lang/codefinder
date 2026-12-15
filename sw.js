/* BE Code Finder — service worker (offline support) */
const VERSION = 'becf-v1';
const CORE = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
const CDN_HOSTS = ['cdn.jsdelivr.net', 'tessdata.projectnaptha.com'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.all(CORE.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    try {
      const r = await fetch(TESS_URL);
      if (r && r.ok) await cache.put(TESS_URL, r);
    } catch (_) { /* cached later when online */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    e.respondWith(networkFirst(req, e));
  } else if (CDN_HOSTS.includes(url.hostname)) {
    e.respondWith(cacheFirst(req));
  }
});

// Own files: always try the network first (so a re-uploaded data.enc is picked up),
// but fall back to the saved copy when offline or the network is slow.
async function networkFirst(req, e) {
  const cache = await caches.open(VERSION);
  const fresh = fetch(req.url, { cache: 'no-cache' }).then(async (res) => {
    if (res && res.ok) { try { await cache.put(req, res.clone()); } catch (_) {} }
    return res;
  });
  fresh.catch(() => {});
  try {
    return await Promise.race([
      fresh,
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
    ]);
  } catch (_) {
    let hit = await cache.match(req, { ignoreSearch: true });
    if (!hit && req.mode === 'navigate') hit = (await cache.match('index.html')) || (await cache.match('./'));
    if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
    return fresh;
  }
}

// OCR engine files (versioned CDN URLs): save on first use, serve from the phone afterwards.
async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === 'opaque')) { try { await cache.put(req, res.clone()); } catch (_) {} }
  return res;
}
