/* Service worker del panel privado D'fred. Guarda la interfaz para abrir sin señal. Las llamadas a la API nunca se guardan. */
var CACHE = 'dfred-panel-202612261730';
var ARCHIVOS = ['./', './index.html', './panel.css?v=202612261730', './panel.js?v=202612261730', '../config.js?v=202612261730', './manifest.json', '../img/logo.jpg',
  '../img/p/tinto-sencillo.jpg', '../img/p/tinto-grande.jpg', '../img/p/cafe-con-leche.jpg', '../img/p/bunuelo.jpg', '../img/p/pandebono.jpg', '../img/p/empanada.jpg', '../img/p/pastel-pollo.jpg', '../img/p/torta-porcion.jpg'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ARCHIVOS); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('dfred-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) { if (r.ok) { var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, cp); }); } return r; }).catch(function () { return caches.match(e.request); }));
});
