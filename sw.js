/* Service worker: guarda la interfaz para abrir sin señal. Las llamadas a la API nunca se guardan en caché. */
var CACHE = 'dfred-202612121335';
var ARCHIVOS = ['./', './index.html', './estilos.css?v=202612121330', './app.js?v=202612121330', './config.js?v=202612121330', './manifest.json', './img/logo.jpg',
  './img/p/tinto-sencillo.jpg', './img/p/tinto-grande.jpg', './img/p/cafe-con-leche.jpg', './img/p/bunuelo.jpg', './img/p/pandebono.jpg', './img/p/empanada.jpg', './img/p/pastel-pollo.jpg', './img/p/torta-porcion.jpg'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ARCHIVOS); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) { var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, cp); }); return r; }).catch(function () { return caches.match(e.request); }));
});
