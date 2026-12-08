// Where Am I: service worker. Installable, opens offline, keeps map tiles and photos you've seen.
const CACHE = 'whereami-next-v4';
const TILES = 'whereami-tiles-v2';   // v2: vector tiles (MapLibre); the old image tiles are dropped
const PHOTOS = 'whereami-photos-v1';
const MAX_TILES = 3000;
// Where the map comes from (see src/lib/map.ts). If you move to your own tile host, add its name here.
const MAP_HOSTS = ['tiles.openfreemap.org'];
// The screens. They're static pages (the trail id is in ?id=), so each is one cacheable file.
const SHELL = ['/', '/trails', '/trail', '/record', '/follow', '/guide', '/settings', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/maplibre-gl-worker.mjs'];

// Dev mode (registered as /sw.js?dev=1 by `npm run dev`): makes the app installable while you test,
// but saves nothing, so you always get the code you just changed.
const DEV = new URL(self.location.href).searchParams.has('dev');

self.addEventListener('install', e => {
  if (DEV) return self.skipWaiting();
  // each screen on its own, so one missing file can't stop the app from installing
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(SHELL.map(u => c.add(u)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  const keep = DEV ? [] : [CACHE, TILES, PHOTOS];   // dev: clear anything saved by a production build
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => !keep.includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trimTiles() {
  const c = await caches.open(TILES), keys = await c.keys();
  if (keys.length > MAX_TILES) await Promise.all(keys.slice(0, keys.length - MAX_TILES).map(k => c.delete(k)));
}

// Saved copy first (works offline), refreshed in the background.
function cacheFirst(cacheName, req, after) {
  return caches.open(cacheName).then(async c => {
    const hit = await c.match(req);
    const net = fetch(req).then(res => { if (res.ok || res.type === 'opaque') { c.put(req, res.clone()); after && after(); } return res; }).catch(() => hit);
    return hit || net;
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (DEV) { if (req.mode === 'navigate') e.respondWith(fetch(req)); return; }
  const url = new URL(req.url);

  if (MAP_HOSTS.includes(url.hostname)) {
    // the style and the tile index (/planet, which points at today's tiles): newest when online, saved copy offline.
    // tiles, fonts and icons: saved copy first (they're versioned), so places you've seen work offline.
    if (url.pathname.startsWith('/styles/') || url.pathname === '/planet') return e.respondWith(fetch(req).then(res => { if (res.ok) { const c = res.clone(); caches.open(TILES).then(x => x.put(req, c)); } return res; }).catch(() => caches.match(req).then(r => r || Response.error())));
    return e.respondWith(cacheFirst(TILES, req, trimTiles));
  }
  if (url.hostname === 'res.cloudinary.com') return e.respondWith(cacheFirst(PHOTOS, req));
  if (url.origin !== location.origin) return;   // the trails API and address lookups always go to the network

  // Next.js build files have a hash in their name: they never change, so the saved copy is right.
  if (url.pathname.startsWith('/_next/static/')) return e.respondWith(cacheFirst(CACHE, req));

  // Pages and other files: network first so updates show straight away, saved copy when offline.
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok && !url.pathname.startsWith('/t/')) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(async () => {
      // Offline. A page load gets the saved screen (the trail id is read from ?id= in the browser).
      // Anything else (e.g. Next.js fetching a screen's data in the background) must fail, not get a
      // page's HTML: Next.js then loads the page in full, which lands in the branch above.
      if (req.mode === 'navigate') return (await caches.match(req, { ignoreSearch: true })) || (await caches.match('/'));
      return (await caches.match(req)) || Response.error();
    })
  );
});
