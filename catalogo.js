/* Vitrina pública Panadería & Pastelería D'fred (demo ZASCA): catálogo, fichas por producto y pedido por WhatsApp.
 * Con WHATSAPP_DEMO: true el envío muestra la vista previa del mensaje sin abrir WhatsApp. */
(function () {
  'use strict';
  var C = window.CONFIG || {}, T = window.DFRED || {}, BASE = T.base || './';
  var estaticos = {}; (T.productos || []).forEach(function (p) { estaticos[p.id] = 1; });
  var productos = (T.productos || []).slice(), filtro = 'Todos';
  var CLAVE = 'dfred_pedido_catalogo_v1', pedido = leer();
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var WA = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.6.3a2.6 2.6 0 0 0-.8 1.9c0 1.1.8 2.2 1 2.4.1.1 1.6 2.5 3.9 3.5 1.5.6 2 .7 2.7.6.4-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2 0-.1-.2-.2-.4-.3Z"/></svg>';

  function leer() { try { return JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch (e) { return {}; } }
  function guardar() { try { localStorage.setItem(CLAVE, JSON.stringify(pedido)); } catch (e) {} }
  function pesos(n) { return '$ ' + Math.round(n || 0).toLocaleString('es-CO').replace(/,/g, '.'); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function prod(id) { for (var i = 0; i < productos.length; i++) if (productos[i].id === id) return productos[i]; return null; }
  function foto(p) {
    var f = String(p.foto || '');
    if (/^https?:\/\//.test(f)) return f;
    if (f) return BASE + f.replace(/^(\.\.\/)+/, '').replace(/^\.\//, '');
    return BASE + 'img/logo.jpg';
  }
  function enlace(p) { return estaticos[p.id] ? BASE + 'p/' + (p.slug || p.id) + '/' : BASE + 'p/?id=' + encodeURIComponent(p.id); }
  function enlaceAbs(p) { return new URL(enlace(p), location.href).href; }
  function agotado(p) { return p.controla && p.estado === 'AGOTADO'; }
  function toast(t) { var el = $('#toast'); if (!el) return; el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(function () { el.classList.remove('on'); }, 2200); }

  function sumar(id, d) {
    var n = (pedido[id] || 0) + d; if (n <= 0) delete pedido[id]; else pedido[id] = Math.min(n, 99);
    guardar(); pintarBarra(); if (T.pagina === 'catalogo') pintarGrilla();
    if ($('#hoja').classList.contains('on')) pintarHoja();
  }
  function resumen() {
    var und = 0, total = 0, lineas = [];
    Object.keys(pedido).forEach(function (id) { var p = prod(id); if (!p) return; und += pedido[id]; total += pedido[id] * p.precio; lineas.push({ p: p, n: pedido[id] }); });
    return { und: und, total: total, lineas: lineas };
  }
  function pintarFiltros() {
    var cats = ['Todos']; productos.forEach(function (p) { if (p.categoria && cats.indexOf(p.categoria) < 0) cats.push(p.categoria); });
    if (cats.indexOf(filtro) < 0) filtro = 'Todos';
    var el = $('#filtros'); if (!el) return;
    el.innerHTML = cats.map(function (c) { return '<button type="button" class="filtro' + (c === filtro ? ' on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>'; }).join('');
  }
  function tarjeta(p) {
    var n = pedido[p.id] || 0, ag = agotado(p);
    return '<article class="tarjeta' + (ag ? ' agotado' : '') + '" data-id="' + esc(p.id) + '"><a class="foto" href="' + enlace(p) + '"><img loading="lazy" decoding="async" src="' + esc(foto(p)) + '" alt="' + esc(p.nombre) + '">' +
      '<span class="cat">' + esc(ag ? 'Agotado' : p.categoria) + '</span></a><div class="info"><h3>' + esc(p.nombre) + '</h3><div class="precio">' + pesos(p.precio) + '</div>' +
      '<div class="acciones-t">' + (ag ? '<span class="agotado-txt">Agotado por hoy</span>' : '<button type="button" class="b-pedir' + (n ? ' en-pedido' : '') + '" data-pedir="' + esc(p.id) + '">' + (n ? 'En tu pedido: ' + n : 'Pedir') + '</button>') +
      '<button type="button" class="b-comp" data-compartir="' + esc(p.id) + '" aria-label="Compartir ' + esc(p.nombre) + '">Compartir</button>' +
      '<a class="b-ficha" href="' + enlace(p) + '">Ver ficha</a></div></div></article>';
  }
  function pintarGrilla() {
    var lista = productos.filter(function (p) { return filtro === 'Todos' || p.categoria === filtro; });
    $('#grilla').innerHTML = lista.map(tarjeta).join('') || '<p class="vacio">No hay productos en esta categoría.</p>';
  }
  function pintarBarra() {
    var r = resumen(), b = $('#barra'); if (!b) return;
    b.innerHTML = r.und ? '<button type="button" class="btn-wa" id="ver-pedido">' + WA + 'Ver pedido y enviar <span class="cant">' + r.und + ' · ' + pesos(r.total) + '</span></button>'
      : (T.pagina === 'catalogo' ? '<button type="button" class="btn-wa" id="ver-pedido">' + WA + 'Pedir por WhatsApp</button>' : '');
    b.style.display = b.innerHTML ? '' : 'none';
  }
  function abrirHoja() { pintarHoja(); $('#velo').classList.add('on'); $('#hoja').classList.add('on'); }
  function cerrarHoja() { $('#velo').classList.remove('on'); $('#hoja').classList.remove('on'); }
  function pintarHoja() {
    var r = resumen(), h = $('#hoja-cuerpo');
    if (!r.und) { h.innerHTML = '<button type="button" class="cerrar" data-cerrar aria-label="Cerrar">×</button><h2>Tu pedido</h2><p class="vacio">Tu pedido está vacío. Toca «Pedir» en los productos que quieras.</p>'; return; }
    h.innerHTML = '<button type="button" class="cerrar" data-cerrar aria-label="Cerrar">×</button><h2>Tu pedido</h2>' + r.lineas.map(function (l) {
      return '<div class="linea"><img src="' + esc(foto(l.p)) + '" alt=""><div class="n">' + esc(l.p.nombre) + '<small>' + pesos(l.p.precio) + ' c/u · ' + pesos(l.n * l.p.precio) + '</small></div>' +
        '<span class="contador"><button type="button" data-menos="' + esc(l.p.id) + '" aria-label="Quitar uno">−</button><span>' + l.n + '</span><button type="button" data-mas="' + esc(l.p.id) + '" aria-label="Agregar uno">+</button></span></div>';
    }).join('') + '<div class="total-linea"><span>Total</span><span>' + pesos(r.total) + '</span></div>' +
      '<label class="campo">Tu nombre (opcional)<input id="f-nombre" maxlength="60" autocomplete="name"></label>' +
      '<label class="campo">Nota (opcional)<input id="f-nota" maxlength="120" placeholder="Ej.: para recoger a las 4 p. m."></label>' +
      '<div style="display:grid;gap:10px;margin-top:14px"><button type="button" class="btn-wa" id="enviar">' + WA + 'Enviar pedido por WhatsApp</button><button type="button" class="btn-sec" data-cerrar>Seguir viendo</button></div>';
  }
  function mensaje() {
    var r = resumen(), nombre = (($('#f-nombre') || {}).value || '').trim(), nota = (($('#f-nota') || {}).value || '').trim();
    return "Hola, Panadería & Pastelería D'fred. Quiero hacer este pedido:\n" + r.lineas.map(function (l) { return '• ' + l.n + ' × ' + l.p.nombre + ' – ' + pesos(l.n * l.p.precio); }).join('\n') +
      '\nTotal: ' + pesos(r.total) + (nombre ? '\nNombre: ' + nombre : '') + (nota ? '\nNota: ' + nota : '') + '\n(Pedido desde el catálogo web)';
  }
  function enviar() {
    if (!resumen().und) return;
    var t = mensaje(), num = String(C.WHATSAPP || '').replace(/\D/g, '');
    if (C.WHATSAPP_DEMO !== false || !num) {
      $('#hoja-cuerpo').innerHTML = '<button type="button" class="cerrar" data-cerrar aria-label="Cerrar">×</button><h2>Vista previa del mensaje</h2>' +
        '<div class="aviso-demo"><b>Modo demostración.</b> Así llegaría el pedido al WhatsApp de la panadería. En esta demo no se abre WhatsApp ni se envía nada.</div>' +
        '<div class="previa" id="previa">' + esc(t) + '</div><div style="display:grid;gap:10px;margin-top:14px"><button type="button" class="btn-sec" id="editar">Volver al pedido</button><button type="button" class="btn-sec" data-cerrar>Cerrar</button></div>';
      return;
    }
    location.href = 'https://wa.me/' + num + '?text=' + encodeURIComponent(t);
  }
  function compartir(p) {
    var url = p ? enlaceAbs(p) : location.href, titulo = p ? p.nombre + ' – ' + pesos(p.precio) + " | D'fred" : document.title;
    if (navigator.share) { navigator.share({ title: titulo, text: titulo, url: url }).catch(function () {}); return; }
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast('Enlace copiado: ' + url); }, function () { prompt('Copia el enlace', url); });
  }
  function pintarFichaDinamica() {
    var id = new URLSearchParams(location.search).get('id'), p = prod(id), el = $('#ficha-dinamica'); if (!el) return;
    if (!p) { el.innerHTML = '<p class="vacio">Este producto no está disponible. <a href="../">Volver al catálogo</a></p>'; return; }
    document.title = p.nombre + ' – ' + pesos(p.precio) + " | D'fred";
    el.innerHTML = '<div class="ficha-top"><img src="' + esc(foto(p)) + '" alt="' + esc(p.nombre) + '"><a class="volver" href="../">← Catálogo</a><button type="button" class="compartir" id="compartir">Compartir</button></div>' +
      '<section class="ficha"><span class="cat-ficha">' + esc(p.categoria) + '</span><h1>' + esc(p.nombre) + '</h1><p class="precio">' + pesos(p.precio) + '</p>' +
      '<div class="cant-grande"><button type="button" id="cant-menos" aria-label="Menos">−</button><b id="cant-ficha" data-n="1">1</b><button type="button" id="cant-mas" aria-label="Más">+</button></div>' +
      '<div class="acciones"><button type="button" class="btn-wa" data-pedir="' + esc(p.id) + '">Pedir por WhatsApp</button><button type="button" class="btn-sec" id="agregar-ficha" data-id="' + esc(p.id) + '">Agregar y seguir viendo</button></div></section>';
  }
  function actualizarFicha() {
    var f = $('.ficha'); if (!f) return;
    var p = prod(T.id);
    if (!p) { f.innerHTML = '<h1>Producto no disponible</h1><p>Este producto ya no está en el catálogo.</p><a class="btn-sec" href="' + BASE + '">Volver al catálogo</a>'; return; }
    var h = $('h1', f), precio = $('.precio', f), cat = $('.cat-ficha', f), im = $('.ficha-top img');
    if (h) h.textContent = p.nombre;
    if (precio) precio.textContent = pesos(p.precio);
    if (cat) cat.textContent = p.categoria;
    if (im && p.foto) im.src = foto(p);
    Array.prototype.forEach.call(document.querySelectorAll('.carrusel a'), function (a) {
      var m = a.getAttribute('href').match(/p\/([^/]+)\/$/) || a.getAttribute('href').match(/\.\.\/([^/]+)\/$/);
      if (m && !prod(decodeURIComponent(m[1]))) a.remove();
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button,a'); if (!b) return;
    if (b.dataset.cat) { filtro = b.dataset.cat; pintarFiltros(); pintarGrilla(); return; }
    if (b.dataset.compartir) { compartir(prod(b.dataset.compartir)); return; }
    if (b.dataset.mas) { sumar(b.dataset.mas, 1); return; }
    if (b.dataset.menos) { sumar(b.dataset.menos, -1); return; }
    if (b.dataset.pedir) {
      var cf = $('#cant-ficha'), n = T.pagina !== 'catalogo' && cf ? Number(cf.dataset.n || 1) : 1;
      if (T.pagina === 'catalogo') sumar(b.dataset.pedir, 1); else { pedido[b.dataset.pedir] = Math.min(99, (pedido[b.dataset.pedir] || 0) + n); guardar(); pintarBarra(); }
      abrirHoja(); return;
    }
    if (b.id === 'ver-pedido') { abrirHoja(); return; }
    if (b.id === 'enviar') { enviar(); return; }
    if (b.id === 'editar') { pintarHoja(); return; }
    if (b.hasAttribute('data-cerrar')) { cerrarHoja(); return; }
    if (b.id === 'cant-menos' || b.id === 'cant-mas') { var c = $('#cant-ficha'), v = Math.max(1, Math.min(99, Number(c.dataset.n || 1) + (b.id === 'cant-mas' ? 1 : -1))); c.dataset.n = v; c.textContent = v; return; }
    if (b.id === 'agregar-ficha') { sumar(b.dataset.id, Number($('#cant-ficha').dataset.n || 1)); toast('Agregado al pedido'); return; }
    if (b.id === 'compartir') { compartir(T.pagina === 'ficha-dinamica' ? prod(new URLSearchParams(location.search).get('id')) : null); }
  });
  $('#velo') && $('#velo').addEventListener('click', cerrarHoja);
  function pintarTodo() { if (T.pagina === 'catalogo') { pintarFiltros(); pintarGrilla(); } if (T.pagina === 'ficha-dinamica') pintarFichaDinamica(); pintarBarra(); }
  pintarTodo();
  // Productos, precios y fotos en vivo desde la hoja (acción pública «catalogo»).
  if (C.API_URL && /^https?:/.test(C.API_URL)) {
    fetch(C.API_URL + (C.API_URL.indexOf('?') < 0 ? '?' : '&') + 'accion=catalogo').then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok || !Array.isArray(d.productos)) return;
      productos = d.productos.map(function (p) { p.slug = p.slug || p.id; return p; });
      Object.keys(pedido).forEach(function (id) { if (!prod(id)) delete pedido[id]; });
      guardar();
      if (T.pagina === 'ficha') actualizarFicha();
      pintarTodo();
    }).catch(function () {});
  }
})();
