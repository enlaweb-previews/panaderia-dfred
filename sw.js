/* Service worker de la vitrina pública D'fred (Fase 2). Reemplaza al antiguo service worker del panel que vivía en la raíz:
 * borra las cachés viejas «dfred-…» y sirve la vitrina desde la red (caché solo como respaldo sin señal). La API nunca se guarda. */
var CACHE = 'dfred-vitrina-202612261700';
self.addEventListener('install', function (e) { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('dfred-') === 0 && k !== CACHE && k.indexOf('dfred-panel-') !== 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) { if (r.ok) { var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, cp); }); } return r; })
    .catch(function () { return caches.match(e.request, { ignoreSearch: true }); }));
});
