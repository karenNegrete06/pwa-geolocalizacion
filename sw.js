const CACHE_NAME = 'geopwa-v4';
const TILES_CACHE = 'geopwa-tiles-v1';
const MAX_TILES = 300;

// Cascarón de la aplicación
const ASSETS = [
  './', './index.html', './styles.css', './app.js',
  './manifest.json', './icon-192.png', './icon-512.png'
];

// Leaflet (para que el mapa cargue sin conexión)
const CDN = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(async (c) => {
      await c.addAll(ASSETS);
      await Promise.allSettled(CDN.map((url) => c.add(url)));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME && k !== TILES_CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

async function recortarCache(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_TILES) await cache.delete(keys[0]);
}

async function responderTesela(req) {
  const cache = await caches.open(TILES_CACHE);
  const guardada = await cache.match(req);
  if (guardada) return guardada;
  try {
    const res = await fetch(req);
    cache.put(req, res.clone());
    recortarCache(cache);
    return res;
  } catch (err) {
    return Response.error();
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Teselas del mapa: se guardan al verlas
  if (url.hostname.endsWith('tile.openstreetmap.org')) {
    e.respondWith(responderTesela(req));
    return;
  }

  // Archivos propios: primero red, y si no hay conexión, caché
  if (url.origin === self.location.origin) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copia = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copia));
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Leaflet y otros recursos externos: primero caché
  e.respondWith(caches.match(req).then((r) => r || fetch(req)));
});
