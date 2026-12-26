/* Panel interno D'fred (demo ZASCA): toma de pedido interna, inventario, gastos y cuadre de caja.
 * Sin catálogo público y sin envío por WhatsApp. Habla con la API de Apps Script (config.js → API_URL). */
(function () {
  'use strict';
  var C = window.CONFIG || {}, API = String(C.API_URL || '');
  var TZ = 'America/Bogota';
  var $ = function (s) { return document.querySelector(s); };
  var LS = window.localStorage, SS = window.sessionStorage;
  var S = {
    pin: SS.getItem('dfred_pin') || '', tab: 'pedido', turno: LS.getItem('dfred_turno') || turnoPorHora(), medio: 'Efectivo', nota: '',
    carrito: {}, est: null, res: null, invSub: 'PRODUCTO', invItem: '', invMov: '', gastoCat: 'Gasto menudo', gastoMedio: 'Efectivo',
    base: {}, contado: {}, ocupado: false,
    gastoCompra: false, gastoValor: '', gastoValorTocado: false, gastoMedio: 'Efectivo',
    lote: null, admSub: 'PRODUCTO', caja: null, cajaModo: 'hoy', cajaDia: '', cajaDesde: '', cajaHasta: '', cajaMes: '', cajaNoDisponible: false, editando: null, editTipo: '', fotoBlob: null, fotoUrl: null, actualizado: 0
  };
  var cola = leerCola();

  /* ───── utilidades ───── */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function plata(n) { n = Math.round(Number(n) || 0); var s = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); return (n < 0 ? '-$' : '$') + s; }
  function cant(n) { n = Number(n) || 0; return (Math.round(n * 100) / 100).toString().replace('.', ','); }
  function partes(d) {
    var f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d || new Date());
    var o = {}; f.forEach(function (p) { o[p.type] = p.value; }); return o;
  }
  function ahoraTxt() { var p = partes(); return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute; }
  function turnoPorHora() { return Number(partes().hour) < 13 ? 'Mañana' : 'Tarde'; }
  function fechaLarga(iso) {
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00-05:00');
    return new Intl.DateTimeFormat('es-CO', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  }
  function txId(p) { return p + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7); }
  function toast(msg, error) {
    var t = $('#toast'); t.textContent = msg; t.className = 'toast ver' + (error ? ' error' : '');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = 'toast'; }, error ? 4200 : 2600);
  }
  function apiLista() { return /^https?:\/\//.test(API); }
  function rutaFoto(f) { f = String(f || ''); if (!f) return '../img/logo.jpg'; if (/^(https?:|data:|blob:)/.test(f)) return f; return '../' + f.replace(/^(\.\.\/)+/, '').replace(/^\.\//, ''); }

  /* ───── API ───── */
  function get(accion, extra) {
    var q = '?accion=' + encodeURIComponent(accion) + '&pin=' + encodeURIComponent(S.pin) + (extra || '') + '&_=' + Date.now();
    return fetch(API + q, { method: 'GET', redirect: 'follow' }).then(function (r) { return r.json(); });
  }
  function post(accion, datos) {
    var body = Object.assign({ accion: accion, pin: S.pin }, datos || {});
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
      .then(function (r) { return r.json(); });
  }
  function leerCola() { try { return JSON.parse(LS.getItem('dfred_cola') || '[]'); } catch (e) { return []; } }
  function guardarCola() { LS.setItem('dfred_cola', JSON.stringify(cola)); pintarPendientes(); }
  function pintarPendientes() {
    var el = $('#pendientes'); if (!el) return;
    el.textContent = cola.length + (cola.length === 1 ? ' pendiente sin señal' : ' pendientes sin señal');
    el.classList.toggle('oculto', !cola.length);
  }
  var vaciando = false;
  function vaciarCola() {
    if (vaciando || !cola.length || !apiLista()) return Promise.resolve();
    vaciando = true;
    var item = cola[0];
    return post(item.accion, item.datos).then(function (r) {
      cola.shift(); guardarCola();
      if (!r.ok) toast('No se pudo enviar un registro guardado: ' + (r.error || ''), true);
      vaciando = false;
      if (cola.length) return vaciarCola();
      toast('Registros sin señal enviados ✔'); return cargar();
    }).catch(function () { vaciando = false; });
  }
  window.addEventListener('online', function () { vaciarCola(); });
  setInterval(function () { vaciarCola(); }, 30000);

  /* ───── Caché local SWR (memoria + localStorage): pinta al instante y actualiza en segundo plano ───── */
  var CLAVE_EST = 'dfred_estado_v2', CLAVE_RES = 'dfred_resumen_v2', enCurso = null;
  function leerLocal(k) { try { var c = JSON.parse(LS.getItem(k) || 'null'); return c && c.ok ? c : null; } catch (e) { return null; } }
  function guardarLocal(k, r) { try { LS.setItem(k, JSON.stringify(r)); } catch (e) {} }
  function cargar(forzar) {
    if (enCurso && !forzar) return enCurso;
    var promesa = get('estado').then(function (r) {
      if (!r.ok) { if (r.codigo === 'PIN') { salir(); } else toast(r.error || 'Error al cargar', true); return r; }
      S.est = r; S.actualizado = Date.now(); guardarLocal(CLAVE_EST, r);
      if (S.tab === 'caja') return cargarCaja().then(function () { render(); return r; });
      render(); return r;
    }).catch(function () {
      if (!S.est) S.est = leerLocal(CLAVE_EST);
      toast('Sin conexión: trabajando con los últimos datos', true); render();
    });
    enCurso = promesa;
    promesa.then(function () { if (enCurso === promesa) enCurso = null; }, function () { if (enCurso === promesa) enCurso = null; });
    return promesa;
  }
  function cargarResumen() {
    return get('resumen').then(function (r) { if (r.ok) { S.res = r; guardarLocal(CLAVE_RES, r); } }).catch(function () { if (!S.res) S.res = leerLocal(CLAVE_RES); });
  }

  /* ───── PIN ───── */
  var pinTxt = '';
  function pintarTeclado() {
    var t = $('#teclado'), k = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
    t.innerHTML = k.map(function (x) { return '<button type="button" class="' + (x === '' ? 'vacio' : '') + '" data-k="' + x + '" aria-label="' + (x === '⌫' ? 'Borrar' : x) + '">' + x + '</button>'; }).join('');
    t.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || !b.dataset.k) return;
      if (b.dataset.k === '⌫') pinTxt = pinTxt.slice(0, -1); else if (pinTxt.length < 4) pinTxt += b.dataset.k;
      pintarPuntos(); if (pinTxt.length === 4) entrar(pinTxt);
    });
  }
  function pintarPuntos() { var is = document.querySelectorAll('#puntos i'); for (var i = 0; i < is.length; i++) is[i].className = i < pinTxt.length ? 'on' : ''; }
  function entrar(p) {
    var err = $('#pin-error'); err.textContent = '';
    if (!apiLista()) { err.textContent = 'Falta configurar la URL de la API en config.js'; pinTxt = ''; pintarPuntos(); return; }
    S.pin = p; err.textContent = 'Verificando…';
    get('estado').then(function (r) {
      if (!r.ok) { err.textContent = r.codigo === 'PIN' ? 'PIN incorrecto' : (r.error || 'Error'); pinTxt = ''; pintarPuntos(); return; }
      SS.setItem('dfred_pin', p); S.est = r; guardarLocal(CLAVE_EST, r); LS.setItem('dfred_pin_ok', p);
      err.textContent = ''; mostrarApp();
    }).catch(function () {
      var cache = leerLocal(CLAVE_EST);
      if (cache && LS.getItem('dfred_pin_ok') === p) { SS.setItem('dfred_pin', p); S.est = cache; mostrarApp(); toast('Sin conexión: trabajando con los últimos datos', true); }
      else { err.textContent = 'Sin conexión. Intenta de nuevo.'; pinTxt = ''; pintarPuntos(); }
    });
  }
  function mostrarApp() {
    $('#pin').classList.add('oculto'); $('#app').classList.remove('oculto'); $('#tabs').classList.remove('oculto');
    pintarPendientes(); render(); vaciarCola();
  }
  function salir() {
    SS.removeItem('dfred_pin'); S.pin = ''; pinTxt = ''; pintarPuntos();
    $('#app').classList.add('oculto'); $('#tabs').classList.add('oculto'); $('#pin').classList.remove('oculto');
  }

  /* ───── Render ───── */
  var TITULOS = { pedido: 'Pedido', inventario: 'Inventario', gastos: 'Gastos', caja: 'Caja', productos: 'Productos' };
  function render() {
    var e = S.est, v = $('#vista');
    $('#top-titulo').textContent = TITULOS[S.tab];
    $('#top-fecha').textContent = e ? (fechaLarga(e.hoy) + ' · Demo – cifras de ejemplo') : 'Demo – cifras de ejemplo';
    document.querySelectorAll('#seg-turno button').forEach(function (b) { b.classList.toggle('on', b.dataset.turno === S.turno); });
    document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === S.tab); });
    if (!e) { v.innerHTML = '<div class="cargando">Cargando…</div>'; return; }
    v.className = 'vista' + (S.tab === 'pedido' ? '' : ' sin-carrito');
    if (S.lote) { v.className = 'vista sin-carrito'; v.innerHTML = vLote(e); return; }
    v.innerHTML = S.tab === 'pedido' ? vPedido(e) : S.tab === 'inventario' ? vInventario(e) : S.tab === 'gastos' ? vGastos(e) : S.tab === 'productos' ? vProductos(e) : vCajaFechas(e);
  }
  function badgeStock(p, disp) {
    if (!p.controla) return '<span class="badge neutro">' + esc(p.categoria) + '</span>';
    if (disp <= 0) return '<span class="badge agotado">Agotado</span>';
    if (disp < p.minimo) return '<span class="badge bajo">Bajo: ' + cant(disp) + '</span>';
    return '<span class="badge">Quedan ' + cant(disp) + '</span>';
  }
  function badgeEstado(est) {
    if (est === 'OK') return '<span class="badge">OK</span>';
    if (est === 'AGOTADO') return '<span class="badge agotado">AGOTADO</span>';
    if (est === 'BAJO MÍNIMO') return '<span class="badge bajo">BAJO MÍNIMO</span>';
    return '<span class="badge neutro">' + esc(est) + '</span>';
  }
  function totalCarrito(e) {
    var t = 0, n = 0;
    e.productos.forEach(function (p) { var q = S.carrito[p.id] || 0; t += q * p.precio; n += q; });
    return { total: t, n: n };
  }
  function vPedido(e) {
    var h = '<h2>Toma de pedido interna</h2><p class="sub">Toca + para agregar. Al registrar, se descuenta del inventario del turno.</p><div class="grid">';
    e.productos.forEach(function (p) {
      var q = S.carrito[p.id] || 0, disp = p.controla ? p.stock - q : null, tope = p.controla && disp <= 0;
      h += '<div class="prod' + (q ? ' sel' : '') + '"><div class="foto"><img src="' + esc(rutaFoto(p.foto)) + '" alt="' + esc(p.nombre) + '" loading="lazy">' + badgeStock(p, p.controla ? disp : 0) + '</div>' +
        '<div class="info"><div class="nom">' + esc(p.nombre) + '</div><div class="pre">' + plata(p.precio) + '</div></div>' +
        '<div class="ctrl"><button type="button" class="menos" data-acc="menos" data-id="' + esc(p.id) + '"' + (q ? '' : ' disabled') + ' aria-label="Quitar ' + esc(p.nombre) + '">−</button><span class="n">' + q + '</span>' +
        '<button type="button" class="mas" data-acc="mas" data-id="' + esc(p.id) + '"' + (tope ? ' disabled' : '') + ' aria-label="Agregar ' + esc(p.nombre) + '">+</button></div></div>';
    });
    h += '</div><h2>Pedidos de hoy</h2>' + listaTickets(e);
    var tc = totalCarrito(e);
    h += '<div class="carrito"><div class="fila"><div style="flex:1"><div class="total" id="c-total">' + plata(tc.total) + '</div><div class="cuenta">' + tc.n + (tc.n === 1 ? ' producto' : ' productos') + ' · Turno ' + esc(S.turno) + '</div></div></div>' +
      '<div class="seg" id="seg-medio">' + e.medios.map(function (m) { return '<button type="button" data-acc="medio" data-v="' + esc(m) + '" class="' + (S.medio === m ? 'on' : '') + '">' + esc(m) + '</button>'; }).join('') + '</div>' +
      '<input id="c-nota" maxlength="100" placeholder="Nota corta (opcional): mesa, para llevar…" value="' + esc(S.nota) + '">' +
      '<div class="acciones"><button type="button" class="btn limpiar" data-acc="limpiar"' + (tc.n ? '' : ' disabled') + '>Limpiar</button>' +
      '<button type="button" class="btn" data-acc="registrar"' + (tc.n && !S.ocupado ? '' : ' disabled') + '>Registrar pedido / venta</button></div></div>';
    return h;
  }
  function listaTickets(e) {
    var pend = cola.filter(function (c) { return c.accion === 'venta'; }).map(function (c) { return c.vista; });
    var lista = pend.concat(e.tickets || []);
    if (!lista.length) return '<div class="vacio">Aún no hay pedidos hoy.</div>';
    return '<div class="lista">' + lista.map(function (t) {
      var items = t.items.map(function (i) { return i.cant + '× ' + i.nombre; }).join(', ');
      var acc = t.pendiente ? '<span class="badge ambar">Sin enviar</span>' : (t.anulada ? '<span class="badge bajo">Anulada</span>' : '<button type="button" class="anular" data-acc="anular-venta" data-id="' + esc(t.ticket) + '">Anular</button>');
      return '<div class="item' + (t.anulada ? ' anulada' : '') + '"><div class="cuerpo"><div class="l1"><span>' + esc(t.ticket) + ' · ' + esc(t.hora) + '</span><span>' + plata(t.total) + '</span></div>' +
        '<div class="l2">' + esc(items) + '</div><div class="l2">' + esc(t.turno) + ' · ' + esc(t.medio) + (t.nota ? ' · ' + esc(t.nota) : '') + '</div></div>' + acc + '</div>';
    }).join('') + '</div>';
  }
  function vInventario(e) {
    var esProd = S.invSub === 'PRODUCTO';
    var items = esProd ? e.productos.filter(function (p) { return p.controla; }) : e.insumos;
    var movs = esProd ? ['Producción / Horneado', 'Sobrante / Merma'] : ['Compra / Entrada', 'Consumo / Salida'];
    if (movs.indexOf(S.invMov) < 0) S.invMov = movs[0];
    if (!items.some(function (i) { return i.id === S.invItem; })) S.invItem = items.length ? items[0].id : '';
    var bajos = items.filter(function (i) { return i.estado !== 'OK'; });
    var h = '<div class="rapidos-inv"><button type="button" class="btn" data-acc="lote-abrir" data-v="HORNEADO">🥐 Horneado en lote</button><button type="button" class="btn sec" data-acc="lote-abrir" data-v="CONTEO">🔢 Conteo rápido</button></div>' +
      '<div class="seg" style="margin-bottom:12px"><button type="button" data-acc="inv-sub" data-v="PRODUCTO" class="' + (esProd ? 'on' : '') + '">Productos terminados</button><button type="button" data-acc="inv-sub" data-v="INSUMO" class="' + (esProd ? '' : 'on') + '">Insumos críticos</button></div>';
    if (bajos.length) h += '<div class="aviso">⚠️ ' + bajos.length + (bajos.length === 1 ? ' ítem está' : ' ítems están') + ' bajo el mínimo: ' + esc(bajos.map(function (b) { return b.nombre; }).join(', ')) + '</div>';
    h += '<div class="card"><table><thead><tr><th>' + (esProd ? 'Producto' : 'Insumo') + '</th><th class="num">Stock</th><th class="num">Mín.</th><th>Estado</th></tr></thead><tbody>' +
      items.map(function (i) {
        return '<tr class="' + (i.estado !== 'OK' ? 'alerta' : '') + '"><td><b>' + esc(i.nombre) + '</b>' + (i.unidad ? '<br><small style="color:var(--suave)">' + esc(i.unidad) + '</small>' : '') + '</td><td class="num"><b>' + cant(i.stock) + '</b></td><td class="num">' + cant(i.minimo) + '</td><td>' + badgeEstado(i.estado) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    var sel = items.filter(function (i) { return i.id === S.invItem; })[0];
    h += '<div class="card"><h2 style="margin-top:0">' + (esProd ? 'Producción y sobrantes' : 'Compras y consumo') + '</h2>' +
      '<div class="seg">' + movs.map(function (m) { return '<button type="button" data-acc="inv-mov" data-v="' + esc(m) + '" class="' + (S.invMov === m ? 'on' : '') + '">' + (m.indexOf('Producción') === 0 || m.indexOf('Compra') === 0 ? '＋ ' : '－ ') + esc(m) + '</button>'; }).join('') + '</div>' +
      '<label for="inv-item">' + (esProd ? 'Producto' : 'Insumo') + '</label><select id="inv-item" class="campo">' + items.map(function (i) { return '<option value="' + esc(i.id) + '"' + (i.id === S.invItem ? ' selected' : '') + '>' + esc(i.nombre) + ' (hay ' + cant(i.stock) + (i.unidad ? ' ' + esc(i.unidad) : '') + ')</option>'; }).join('') + '</select>' +
      '<div class="dos"><div><label for="inv-cant">Cantidad' + (sel && sel.unidad ? ' (' + esc(sel.unidad) + ')' : '') + '</label><input id="inv-cant" class="campo grande" type="number" inputmode="decimal" min="0" step="' + (esProd ? '1' : '0.25') + '" placeholder="0" value="' + esc(S.invCant || '') + '"></div>' +
      '<div><label>Turno</label><div class="campo" style="background:var(--crema2)">' + esc(S.turno) + '</div></div></div>' +
      '<label for="inv-nota">Nota (opcional)</label><input id="inv-nota" class="campo" maxlength="100" value="' + esc(S.invNota || '') + '" placeholder="' + (esProd ? 'Ej.: horneada de las 6 a. m.' : 'Ej.: proveedor, factura') + '">' +
      gastoCompraHtml(esProd, sel) +
      '<div style="margin-top:12px"><button type="button" class="btn osc" data-acc="guardar-mov"' + (S.ocupado ? ' disabled' : '') + '>Guardar movimiento</button></div></div>';
    var hoyMovs = (e.movimientosHoy || []).filter(function (m) { return m.tipo === S.invSub; });
    h += '<h2>Movimientos de hoy</h2>' + (hoyMovs.length ? '<div class="lista">' + hoyMovs.slice(0, 25).map(function (m) {
      var anulado = m.activo === false;
      var acc = anulado ? '<span class="badge bajo">Anulado</span>' : '<button type="button" class="anular" data-acc="anular-mov" data-id="' + esc(m.id) + '">Anular</button>';
      return '<div class="item' + (anulado ? ' anulada' : '') + '" data-mov="' + esc(m.id) + '"><div class="cuerpo"><div class="l1"><span>' + esc(m.nombre) + '</span><span style="color:' + (m.cant < 0 ? 'var(--rojo)' : 'var(--verde)') + '">' + (m.cant > 0 ? '+' : '') + cant(m.cant) + '</span></div><div class="l2">' + esc(m.hora) + ' · ' + esc(m.turno) + ' · ' + esc(m.movimiento) + (m.nota ? ' · ' + esc(m.nota) : '') + '</div></div>' + acc + '</div>';
    }).join('') + '</div>' : '<div class="vacio">Sin movimientos hoy.</div>');
    return h;
  }
  function vGastos(e) {
    var th = e.totalesHoy;
    var h = '<div class="card"><h2 style="margin-top:0">Registrar gasto del día</h2>' +
      '<label for="g-valor">Valor</label><input id="g-valor" class="campo grande" type="number" inputmode="numeric" min="0" step="100" placeholder="$ 0">' +
      '<label>Categoría</label><div class="chips">' + e.categoriasGasto.map(function (c) { return '<button type="button" data-acc="g-cat" data-v="' + esc(c) + '" class="' + (S.gastoCat === c ? 'on' : '') + '">' + esc(c) + '</button>'; }).join('') + '</div>' +
      '<label>Medio de pago</label><div class="seg">' + e.medios.map(function (m) { return '<button type="button" data-acc="g-medio" data-v="' + esc(m) + '" class="' + (S.gastoMedio === m ? 'on' : '') + '">' + esc(m) + '</button>'; }).join('') + '</div>' +
      '<label for="g-desc">Descripción</label><input id="g-desc" class="campo" maxlength="120" placeholder="Ej.: bolsas, gas, mandado, pago turno">' +
      '<p class="sub" style="margin:8px 0 0">Se registra en el turno <b>' + esc(S.turno) + '</b>.</p>' +
      '<div style="margin-top:12px"><button type="button" class="btn osc" data-acc="guardar-gasto"' + (S.ocupado ? ' disabled' : '') + '>Guardar gasto</button></div></div>';
    h += '<div class="kpis"><div class="kpi"><small>Gastos Mañana</small><b>' + plata(th['Mañana'].gastos) + '</b></div><div class="kpi"><small>Gastos Tarde</small><b>' + plata(th.Tarde.gastos) + '</b></div><div class="kpi osc" style="grid-column:1/-1"><small>Total gastos de hoy</small><b>' + plata(th.Total.gastos) + '</b></div></div>';
    var pend = cola.filter(function (c) { return c.accion === 'gasto'; }).map(function (c) { return c.vista; });
    var lista = pend.concat(e.gastos || []);
    h += '<h2>Gastos de hoy</h2>' + (lista.length ? '<div class="lista">' + lista.map(function (g) {
      var acc = g.pendiente ? '<span class="badge ambar">Sin enviar</span>' : (!g.activo ? '<span class="badge bajo">Anulado</span>' : '<button type="button" class="anular" data-acc="anular-gasto" data-id="' + esc(g.id) + '">Anular</button>');
      return '<div class="item' + (g.activo === false ? ' anulada' : '') + '"><div class="cuerpo"><div class="l1"><span>' + esc(g.descripcion || g.categoria) + '</span><span>' + plata(g.valor) + '</span></div><div class="l2">' + esc(g.hora) + ' · ' + esc(g.turno) + ' · ' + esc(g.categoria) + ' · ' + esc(g.medio) + '</div></div>' + acc + '</div>';
    }).join('') + '</div>' : '<div class="vacio">Aún no hay gastos hoy.</div>');
    return h;
  }
  function cuadreActual(e) {
    var t = S.turno, sug = e.cuadreSugerido[t], g = e.cuadres && e.cuadres[t];
    var base = S.base[t] != null ? S.base[t] : (g ? g.base : 100000);
    var contado = S.contado[t] != null ? S.contado[t] : (g ? g.contado : null);
    var esperado = base + sug.ventasEfectivo - sug.gastosEfectivo;
    var dif = contado == null || contado === '' ? null : Number(contado) - esperado;
    return { sug: sug, guardado: g, base: base, contado: contado, esperado: esperado, dif: dif };
  }
  function resultadoHtml(dif) {
    if (dif == null || isNaN(dif)) return '<div class="resultado pend" id="cj-res"><span>Escribe el efectivo contado</span><span></span></div>';
    if (dif === 0) return '<div class="resultado cuadra" id="cj-res"><span>✔ Cuadra</span><span>' + plata(0) + '</span></div>';
    if (dif > 0) return '<div class="resultado sobra" id="cj-res"><span>Sobra</span><span>' + plata(dif) + '</span></div>';
    return '<div class="resultado falta" id="cj-res"><span>Falta</span><span>' + plata(-dif) + '</span></div>';
  }
  function vCaja(e) {
    var c = cuadreActual(e), s = c.sug;
    var h = '<div class="card"><h2 style="margin-top:0">Cuadre de caja · Turno ' + esc(S.turno) + '</h2><p class="sub">Cambia el turno en la barra de arriba.</p>' +
      '<label for="cj-base">Base inicial de caja</label><input id="cj-base" class="campo" type="number" inputmode="numeric" min="0" step="1000" value="' + esc(c.base) + '">' +
      '<div style="margin-top:10px"><div class="renglon"><span>+ Ventas en efectivo</span><b>' + plata(s.ventasEfectivo) + '</b></div>' +
      '<div class="renglon"><span>− Gastos pagados en efectivo</span><b>' + plata(s.gastosEfectivo) + '</b></div>' +
      '<div class="renglon fuerte"><span>= Efectivo esperado</span><b id="cj-esp">' + plata(c.esperado) + '</b></div></div>' +
      '<label for="cj-contado">Efectivo contado en caja</label><input id="cj-contado" class="campo grande" type="number" inputmode="numeric" min="0" step="100" placeholder="$ 0" value="' + (c.contado == null ? '' : esc(c.contado)) + '">' +
      resultadoHtml(c.dif) +
      '<div style="margin-top:10px"><div class="renglon"><span>Ventas por Datáfono / Tarjeta</span><b>' + plata(s.datafono) + '</b></div>' +
      '<div class="renglon"><span>Ventas por Transferencia / QR</span><b>' + plata(s.transferencia) + '</b></div>' +
      '<div class="renglon fuerte"><span>Total ventas del turno</span><b>' + plata(s.totalVentas) + '</b></div></div>' +
      '<div style="margin-top:10px"><button type="button" class="btn" data-acc="guardar-cuadre"' + (S.ocupado ? ' disabled' : '') + '>Guardar cuadre del turno</button></div>' +
      (c.guardado ? '<div class="guardado">Guardado hoy: ' + esc(c.guardado.resultado) + (c.guardado.diferencia ? ' (' + plata(c.guardado.diferencia) + ')' : '') + '. Si lo guardas de nuevo, se actualiza.</div>' : '') + '</div>';
    var th = e.totalesHoy, m = th['Mañana'], t = th.Tarde, mx = Math.max(m.ventas, t.ventas, 1);
    var col = function (nom, o) {
      return '<div class="col"><h3>' + nom + '</h3><div class="barra"><i style="width:' + Math.round(o.ventas / mx * 100) + '%"></i></div>' +
        '<div class="renglon"><span>Ventas</span><b>' + plata(o.ventas) + '</b></div><div class="renglon"><span>Pedidos</span><b>' + o.tickets + '</b></div>' +
        '<div class="renglon"><span>Unidades</span><b>' + o.unidades + '</b></div><div class="renglon"><span>Gastos</span><b>' + plata(o.gastos) + '</b></div>' +
        '<div class="renglon fuerte"><span>Neto</span><b>' + plata(o.neto) + '</b></div></div>';
    };
    h += '<h2>Comparativo Mañana vs. Tarde (hoy)</h2><div class="comp">' + col('☀️ Mañana', m) + col('🌙 Tarde', t) + '</div>';
    h += '<div class="kpis" style="margin-top:8px"><div class="kpi osc"><small>Ventas de hoy</small><b>' + plata(th.Total.ventas) + '</b></div><div class="kpi osc"><small>Neto de hoy</small><b>' + plata(th.Total.neto) + '</b></div></div>';
    var r = S.res;
    h += '<h2>Resumen del mes</h2>';
    if (!r) h += '<div class="cargando">Cargando resumen…</div>';
    else {
      var tm = r.totalesMes, T = tm.Total;
      h += '<div class="kpis"><div class="kpi"><small>Ingresos (ventas)</small><b>' + plata(T.ventas) + '</b></div><div class="kpi"><small>Gastos</small><b>' + plata(T.gastos) + '</b></div>' +
        '<div class="kpi osc"><small>Neto del mes</small><b>' + plata(T.neto) + '</b></div><div class="kpi"><small>Pedidos</small><b>' + T.tickets + '</b></div></div>';
      h += '<div class="card" style="margin-top:10px"><table><thead><tr><th>Turno</th><th class="num">Ventas</th><th class="num">Gastos</th><th class="num">Neto</th></tr></thead><tbody>' +
        ['Mañana', 'Tarde'].map(function (k) { return '<tr><td><b>' + k + '</b></td><td class="num">' + plata(tm[k].ventas) + '</td><td class="num">' + plata(tm[k].gastos) + '</td><td class="num">' + plata(tm[k].neto) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      var mxm = Math.max.apply(null, Object.keys(T.medios).map(function (k) { return T.medios[k]; }).concat([1]));
      h += '<div class="card"><b>Por medio de pago</b>' + Object.keys(T.medios).map(function (k) {
        return '<div style="margin-top:8px"><div class="renglon" style="border:0;padding:0"><span>' + esc(k) + '</span><b>' + plata(T.medios[k]) + '</b></div><div class="barra"><i style="width:' + Math.round(T.medios[k] / mxm * 100) + '%"></i></div></div>';
      }).join('') + '</div>';
      h += '<div class="card"><b>Día por día</b><table style="margin-top:6px"><thead><tr><th>Día</th><th class="num">Mañana</th><th class="num">Tarde</th><th class="num">Neto</th></tr></thead><tbody>' +
        r.porDia.slice(0, 12).map(function (d) { return '<tr><td>' + esc(d.dia.slice(5)) + '</td><td class="num">' + plata(d.manana) + '</td><td class="num">' + plata(d.tarde) + '</td><td class="num"' + (d.neto < 0 ? ' style="color:var(--rojo)"' : '') + '>' + plata(d.neto) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    }
    if (C.SHEET_URL) h += '<a class="enlace" href="' + esc(C.SHEET_URL) + '" target="_blank" rel="noopener">Abrir la hoja de Google Sheets ↗</a>';
    return h;
  }



  /* ───── Caja por fecha: Hoy / Ayer / 7 días / Rango / Mes (filtrado local sobre datos_caja) ───── */
  var CLAVE_CAJA = 'dfred_caja_v1';
  function sumarDias(iso, n) { var d = new Date(iso + 'T12:00:00-05:00'); d = new Date(d.getTime() + n * 86400000); var p = partes(d); return p.year + '-' + p.month + '-' + p.day; }
  function fechaCorta(iso) {
    if (!iso) return '';
    return new Intl.DateTimeFormat('es-CO', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso + 'T12:00:00-05:00')).replace(/\./g, '');
  }
  function nombreMes(m) {
    if (!m) return '';
    var t = new Intl.DateTimeFormat('es-CO', { timeZone: TZ, month: 'long', year: 'numeric' }).format(new Date(m + '-15T12:00:00-05:00'));
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  function mesAnterior(m) { var y = Number(m.slice(0, 4)), mm = Number(m.slice(5, 7)) - 1; if (mm === 0) { mm = 12; y--; } return y + '-' + (mm < 10 ? '0' : '') + mm; }
  function hoyPanel() { return (S.est && S.est.hoy) || (S.caja && S.caja.hoy) || (function () { var p = partes(); return p.year + '-' + p.month + '-' + p.day; })(); }
  function cargarCaja() {
    return get('datos_caja').then(function (r) {
      if (r.ok) { S.caja = r; guardarLocal(CLAVE_CAJA, r); }
      else if (r.error && /no válida/i.test(r.error)) S.cajaNoDisponible = true;
      return r;
    }).catch(function () { if (!S.caja) S.caja = leerLocal(CLAVE_CAJA); });
  }
  function vacioT() { return { ventas: 0, unidades: 0, tickets: 0, gastos: 0, gastosEfectivo: 0, neto: 0, medios: { 'Efectivo': 0, 'Datáfono / Tarjeta': 0, 'Transferencia / QR': 0 } }; }
  function agregarT(dst, o) {
    if (!o) return;
    dst.ventas += o.v || 0; dst.unidades += o.u || 0; dst.tickets += o.tk || 0; dst.gastos += o.g || 0;
    Object.keys(dst.medios).forEach(function (m) { dst.medios[m] += (o.mp && o.mp[m]) || 0; });
    dst.gastosEfectivo += (o.gp && o.gp['Efectivo']) || 0;
    dst.neto = dst.ventas - dst.gastos;
  }
  function diasCaja() { return (S.caja && S.caja.dias) || []; }
  function diaCaja(iso) { var l = diasCaja(); for (var i = 0; i < l.length; i++) if (l[i].dia === iso) return l[i]; return null; }
  function totalesPeriodo(desde, hasta) {
    var t = { 'Mañana': vacioT(), 'Tarde': vacioT(), 'Total': vacioT() }, dias = [];
    diasCaja().forEach(function (x) {
      if (x.dia < desde || x.dia > hasta) return;
      dias.push(x);
      ['Mañana', 'Tarde'].forEach(function (tn) { agregarT(t[tn], x[tn]); agregarT(t.Total, x[tn]); });
    });
    return { t: t, dias: dias };
  }
  function periodoCaja() {
    var hoy = hoyPanel(), modo = S.cajaModo || 'hoy';
    if (modo === 'ayer') { var a = sumarDias(hoy, -1); return { tipo: 'dia', desde: a, hasta: a, etiqueta: 'Ayer · ' + fechaCorta(a) }; }
    if (modo === 'dia') { var x = S.cajaDia || hoy; return { tipo: 'dia', desde: x, hasta: x, etiqueta: fechaCorta(x) }; }
    if (modo === '7d') { var d7 = sumarDias(hoy, -6); return { tipo: 'rango', desde: d7, hasta: hoy, etiqueta: 'Últimos 7 días · ' + fechaCorta(d7) + ' – ' + fechaCorta(hoy) }; }
    if (modo === 'rango') {
      var de = S.cajaDesde || sumarDias(hoy, -6), ha = S.cajaHasta || hoy;
      if (de > ha) { var tmp = de; de = ha; ha = tmp; }
      if (de === ha) return { tipo: 'dia', desde: de, hasta: ha, etiqueta: fechaCorta(de) };
      return { tipo: 'rango', desde: de, hasta: ha, etiqueta: 'Del ' + fechaCorta(de) + ' al ' + fechaCorta(ha) };
    }
    if (modo === 'mes') {
      var m = S.cajaMes || hoy.slice(0, 7), y = Number(m.slice(0, 4)), mm = Number(m.slice(5, 7)), ult = new Date(Date.UTC(y, mm, 0)).getUTCDate();
      return { tipo: 'mes', mes: m, desde: m + '-01', hasta: m + '-' + (ult < 10 ? '0' : '') + ult, etiqueta: nombreMes(m) };
    }
    return { tipo: 'dia', desde: hoy, hasta: hoy, etiqueta: 'Hoy · ' + fechaCorta(hoy) };
  }
  function controlesCaja() {
    var modo = S.cajaModo || 'hoy', hoy = hoyPanel();
    var atajo = function (k, txt) { var on = modo === k || (k === 'hoy' && modo === 'dia' && S.cajaDia === hoy); return '<button type="button" data-acc="caja-modo" data-v="' + k + '" class="' + (on ? 'on' : '') + '">' + txt + '</button>'; };
    var h = '<div class="atajos-caja" id="atajos-caja">' + atajo('hoy', 'Hoy') + atajo('ayer', 'Ayer') + atajo('7d', '7 días') + atajo('rango', 'Rango') + atajo('mes', 'Mes') + '</div>';
    if (modo === 'rango' || modo === 'dia') {
      var de = modo === 'dia' ? (S.cajaDia || hoy) : (S.cajaDesde || sumarDias(hoy, -6)), ha = modo === 'dia' ? de : (S.cajaHasta || hoy);
      h += '<div class="card rango-caja"><div class="dos"><div><label for="caja-desde">Desde</label><input id="caja-desde" class="campo" type="date" max="' + esc(hoy) + '" value="' + esc(de) + '"></div>' +
        '<div><label for="caja-hasta">Hasta</label><input id="caja-hasta" class="campo" type="date" max="' + esc(hoy) + '" value="' + esc(ha) + '"></div></div>' +
        '<label for="caja-fecha">O elige un día</label><input id="caja-fecha" class="campo" type="date" max="' + esc(hoy) + '" value="' + (modo === 'dia' ? esc(S.cajaDia || hoy) : '') + '"></div>';
    }
    if (modo === 'mes') {
      var meses = ((S.caja && S.caja.meses) || []).map(function (m) { return m.mes; });
      if (meses.indexOf(hoy.slice(0, 7)) < 0) meses.push(hoy.slice(0, 7));
      meses.sort().reverse();
      var sel = S.cajaMes || hoy.slice(0, 7);
      h += '<div class="card rango-caja"><label for="caja-mes">Mes</label><select id="caja-mes" class="campo">' + meses.map(function (m) { return '<option value="' + esc(m) + '"' + (m === sel ? ' selected' : '') + '>' + esc(nombreMes(m)) + '</option>'; }).join('') + '</select></div>';
    }
    return h;
  }
  function kpisPeriodo(T, etiqueta) {
    return '<div class="kpis"><div class="kpi"><small>Ventas</small><b>' + plata(T.ventas) + '</b></div><div class="kpi"><small>Gastos</small><b>' + plata(T.gastos) + '</b></div>' +
      '<div class="kpi osc"><small>Neto</small><b>' + plata(T.neto) + '</b></div><div class="kpi"><small>Pedidos</small><b>' + T.tickets + '</b></div></div>';
  }
  function mediosHtml(T) {
    var mx = Math.max(T.medios['Efectivo'], T.medios['Datáfono / Tarjeta'], T.medios['Transferencia / QR'], 1);
    return '<div class="card"><b>Ventas por medio de pago</b>' + Object.keys(T.medios).map(function (k) {
      return '<div style="margin-top:8px"><div class="renglon" style="border:0;padding:0"><span>' + esc(k) + '</span><b>' + plata(T.medios[k]) + '</b></div><div class="barra"><i style="width:' + Math.round(T.medios[k] / mx * 100) + '%"></i></div></div>';
    }).join('') + '</div>';
  }
  function comparativoHtml(t, titulo) {
    var m = t['Mañana'], ta = t['Tarde'], mx = Math.max(m.ventas, ta.ventas, 1);
    var col = function (nom, o) {
      return '<div class="col"><h3>' + nom + '</h3><div class="barra"><i style="width:' + Math.round(o.ventas / mx * 100) + '%"></i></div>' +
        '<div class="renglon"><span>Ventas</span><b>' + plata(o.ventas) + '</b></div><div class="renglon"><span>Pedidos</span><b>' + o.tickets + '</b></div>' +
        '<div class="renglon"><span>Unidades</span><b>' + o.unidades + '</b></div><div class="renglon"><span>Gastos</span><b>' + plata(o.gastos) + '</b></div>' +
        '<div class="renglon fuerte"><span>Neto</span><b>' + plata(o.neto) + '</b></div></div>';
    };
    return '<h2>' + esc(titulo) + '</h2><div class="comp">' + col('☀️ Mañana', m) + col('🌙 Tarde', ta) + '</div>';
  }
  function cuadreDiaHtml(dia) {
    var t = S.turno, x = diaCaja(dia), g = x && x.cuadres ? x.cuadres[t] : null;
    var k = dia + '|' + t;
    var o = vacioT(); if (x) agregarT(o, x[t]);
    var base = S.base[k] != null ? S.base[k] : (g ? g.base : 100000);
    var contado = S.contado[k] != null ? S.contado[k] : (g ? g.contado : null);
    var esperado = base + o.medios['Efectivo'] - o.gastosEfectivo;
    var dif = contado == null || contado === '' ? null : Number(contado) - esperado;
    var h = '<div class="card" id="cuadre-card"><h2 style="margin-top:0">Cuadre del ' + esc(fechaCorta(dia)) + ' — Turno ' + esc(t) + '</h2><p class="sub">Cambia el turno en la barra de arriba. Puedes cuadrar hoy o un día anterior (por ejemplo, ayer).</p>' +
      '<label for="cj-base">Base inicial de caja</label><input id="cj-base" class="campo" type="number" inputmode="numeric" min="0" step="1000" value="' + esc(base) + '">' +
      '<div style="margin-top:10px"><div class="renglon"><span>+ Ventas en efectivo</span><b>' + plata(o.medios['Efectivo']) + '</b></div>' +
      '<div class="renglon"><span>− Gastos pagados en efectivo</span><b>' + plata(o.gastosEfectivo) + '</b></div>' +
      '<div class="renglon fuerte"><span>= Efectivo esperado</span><b id="cj-esp">' + plata(esperado) + '</b></div></div>' +
      '<label for="cj-contado">Efectivo contado en caja</label><input id="cj-contado" class="campo grande" type="number" inputmode="numeric" min="0" step="100" placeholder="$ 0" value="' + (contado == null ? '' : esc(contado)) + '">' +
      resultadoHtml(dif) +
      '<div style="margin-top:10px"><div class="renglon"><span>Ventas por Datáfono / Tarjeta</span><b>' + plata(o.medios['Datáfono / Tarjeta']) + '</b></div>' +
      '<div class="renglon"><span>Ventas por Transferencia / QR</span><b>' + plata(o.medios['Transferencia / QR']) + '</b></div>' +
      '<div class="renglon fuerte"><span>Total ventas del turno</span><b>' + plata(o.ventas) + '</b></div></div>' +
      '<div style="margin-top:10px"><button type="button" class="btn" data-acc="guardar-cuadre"' + (S.ocupado ? ' disabled' : '') + '>Guardar cuadre del ' + esc(fechaCorta(dia)) + ' · ' + esc(t) + '</button></div></div>';
    var guardados = x && x.cuadres ? ['Mañana', 'Tarde'].filter(function (tn) { return x.cuadres[tn]; }) : [];
    h += '<h2>Cuadres guardados del ' + esc(fechaCorta(dia)) + '</h2>' + (guardados.length ? '<div class="lista">' + guardados.map(function (tn) {
      var c = x.cuadres[tn];
      return '<div class="item"><div class="cuerpo"><div class="l1"><span>' + (tn === 'Mañana' ? '☀️' : '🌙') + ' Turno ' + esc(tn) + '</span><span>' + esc(c.resultado) + (c.diferencia ? ' ' + plata(c.diferencia) : '') + '</span></div>' +
        '<div class="l2">Base ' + plata(c.base) + ' · Esperado ' + plata(c.esperado) + ' · Contado ' + (c.contado == null ? '—' : plata(c.contado)) + (c.hora ? ' · registrado ' + esc(c.hora) : '') + (c.nota ? ' · ' + esc(c.nota) : '') + '</div></div></div>';
    }).join('') + '</div>' : '<div class="vacio">Todavía no hay cuadres guardados ese día.</div>');
    return h;
  }
  function vCajaFechas(e) {
    var P = periodoCaja(), h = controlesCaja();
    if (!S.caja) return h + '<div class="cargando">' + (S.cajaNoDisponible ? 'El servidor todavía no tiene los datos de caja por fecha. Actualiza el Apps Script.' : 'Cargando datos de caja…') + '</div>';
    h += '<p class="periodo-caja" id="periodo-caja">' + esc(P.etiqueta) + '</p>';
    var per = totalesPeriodo(P.desde, P.hasta), T = per.t.Total;
    if (P.tipo === 'dia') {
      h += kpisPeriodo(T) + '<div style="height:10px"></div>' + mediosHtml(T);
      h += comparativoHtml(per.t, 'Comparativo Mañana vs. Tarde · ' + P.etiqueta);
      h += '<h2>Cuadre de caja</h2>' + cuadreDiaHtml(P.desde);
    } else {
      h += kpisPeriodo(T) + '<div style="height:10px"></div>' + mediosHtml(T);
      h += comparativoHtml(per.t, 'Comparativo Mañana vs. Tarde · ' + (P.tipo === 'mes' ? nombreMes(P.mes) : 'período'));
      if (P.tipo === 'mes') {
        var pm = mesAnterior(P.mes), ant = totalesPeriodo(pm + '-01', pm + '-31').t.Total;
        h += '<h2>Comparativo con el mes anterior</h2>';
        if (!ant.ventas && !ant.gastos) h += '<div class="vacio">No hay datos de ' + esc(nombreMes(pm)) + '.</div>';
        else {
          var fila = function (nom, a, b, dinero) {
            var dif = b - a, pct = a ? Math.round(dif / Math.abs(a) * 100) : null, f = dinero ? plata : function (n) { return String(n); };
            return '<tr><td>' + nom + '</td><td class="num">' + f(a) + '</td><td class="num">' + f(b) + '</td><td class="num"' + (dif < 0 ? ' style="color:var(--rojo)"' : '') + '>' + (dif > 0 ? '+' : '') + f(dif) + (pct == null ? '' : ' (' + (pct > 0 ? '+' : '') + pct + ' %)') + '</td></tr>';
          };
          h += '<div class="card"><table><thead><tr><th></th><th class="num">' + esc(nombreMes(pm)) + '</th><th class="num">' + esc(nombreMes(P.mes)) + '</th><th class="num">Diferencia</th></tr></thead><tbody>' +
            fila('Ventas', ant.ventas, T.ventas, true) + fila('Gastos', ant.gastos, T.gastos, true) + fila('Neto', ant.neto, T.neto, true) + fila('Pedidos', ant.tickets, T.tickets, false) + '</tbody></table></div>';
        }
      }
      h += '<h2>Día por día</h2><p class="sub">Toca un día para ver su detalle y su cuadre.</p>';
      h += '<div class="card"><table class="tabla-dias"><thead><tr><th>Día</th><th class="num">Mañana</th><th class="num">Tarde</th><th class="num">Gastos</th><th class="num">Neto</th></tr></thead><tbody>' +
        (per.dias.length ? per.dias.slice().reverse().map(function (x) {
          var m = vacioT(), t = vacioT(); agregarT(m, x['Mañana']); agregarT(t, x['Tarde']);
          var neto = m.neto + t.neto;
          return '<tr class="fila-dia" data-acc="caja-dia" data-v="' + esc(x.dia) + '" tabindex="0"><td><b>' + esc(x.dia.slice(8) + '/' + x.dia.slice(5, 7)) + '</b></td><td class="num">' + plata(m.ventas) + '</td><td class="num">' + plata(t.ventas) + '</td><td class="num">' + plata(m.gastos + t.gastos) + '</td><td class="num"' + (neto < 0 ? ' style="color:var(--rojo)"' : '') + '>' + plata(neto) + '</td></tr>';
        }).join('') : '<tr><td colspan="5" class="vacio">Sin movimientos en este período.</td></tr>') + '</tbody></table></div>';
    }
    if (C.SHEET_URL) h += '<a class="enlace" href="' + esc(C.SHEET_URL) + '" target="_blank" rel="noopener">Abrir la hoja de Google Sheets ↗</a>';
    return h;
  }

  /* ───── Compra de insumo enlazada con Gastos ───── */
  function aplicaGastoCompra() { return S.invSub === 'INSUMO' && S.invMov === 'Compra / Entrada'; }
  function insumoSel() { var e = S.est; if (!e) return null; return (e.insumos || []).filter(function (i) { return i.id === S.invItem; })[0] || null; }
  function sugeridoGasto() {
    var i = insumoSel(), c = $('#inv-cant'), q = c ? Number(c.value) : 0;
    return i && i.costo > 0 && q > 0 ? Math.round(q * i.costo) : '';
  }
  function gastoCompraHtml(esProd, sel) {
    if (esProd || S.invMov !== 'Compra / Entrada') return '';
    var h = '<label class="casilla"><input type="checkbox" id="inv-gasto"' + (S.gastoCompra ? ' checked' : '') + '><span>Registrar también en Gastos (Insumos)</span></label>';
    if (S.gastoCompra) {
      var sug = S.gastoValorTocado ? S.gastoValor : (S.gastoValor !== '' ? S.gastoValor : sugeridoGasto());
      h += '<div class="gasto-compra" id="gasto-compra"><label for="inv-gasto-valor">Valor de la compra ($)</label>' +
        '<input id="inv-gasto-valor" class="campo grande" type="number" inputmode="numeric" min="0" step="100" placeholder="$ 0" value="' + esc(sug) + '">' +
        (sel && sel.costo > 0 ? '<p class="sub" style="margin:4px 0 0">Sugerido: cantidad × costo ref. (' + plata(sel.costo) + ' por ' + esc(sel.unidad || 'unidad') + '). Puedes cambiarlo.</p>' : '') +
        '<label>Medio de pago</label><div class="seg" id="seg-gasto-medio">' + (S.est.medios || ['Efectivo']).map(function (m) { return '<button type="button" data-acc="gasto-medio" data-v="' + esc(m) + '" class="' + (S.gastoMedio === m ? 'on' : '') + '">' + esc(m) + '</button>'; }).join('') + '</div></div>';
    }
    return h;
  }

  /* ───── Carga rápida en lote: horneado y conteo físico ───── */
  function itemsLote(e) {
    if (!S.lote) return [];
    if (S.lote.modo === 'HORNEADO') return (e.productos || []).filter(function (p) { return p.controla; }).map(function (p) { return Object.assign({ tipo: 'PRODUCTO' }, p); });
    return S.lote.sub === 'INSUMO' ? (e.insumos || []).map(function (i) { return Object.assign({ tipo: 'INSUMO' }, i); })
      : (e.productos || []).filter(function (p) { return p.controla; }).map(function (p) { return Object.assign({ tipo: 'PRODUCTO' }, p); });
  }
  function vLote(e) {
    var L = S.lote, hor = L.modo === 'HORNEADO', items = itemsLote(e);
    var h = '<div class="lote"><div class="lote-cab"><h2 style="margin:0">' + (hor ? '🥐 Horneado en lote' : '🔢 Conteo rápido') + '</h2><button type="button" class="btn sec chico" data-acc="lote-cerrar">Cerrar</button></div>' +
      '<p class="sub">' + (hor ? 'Escribe cuántas unidades salieron del horno de cada producto. Deja vacíos los que no horneaste.' : 'Escribe lo que contaste de cada ítem al cierre. Solo se ajustan los que cambian.') + ' Turno <b>' + esc(S.turno) + '</b>.</p>';
    if (!hor) h += '<div class="seg" style="margin-bottom:10px"><button type="button" data-acc="lote-sub" data-v="PRODUCTO" class="' + (L.sub !== 'INSUMO' ? 'on' : '') + '">Productos</button><button type="button" data-acc="lote-sub" data-v="INSUMO" class="' + (L.sub === 'INSUMO' ? 'on' : '') + '">Insumos</button></div>';
    h += '<div class="card lote-lista">' + (items.length ? items.map(function (i) {
      var k = i.tipo + '|' + i.id, v = L.valores[k] != null ? L.valores[k] : '';
      return '<div class="lote-fila"><div class="lote-nom"><b>' + esc(i.nombre) + '</b><small>Hay ' + cant(i.stock) + (i.unidad ? ' ' + esc(i.unidad) : '') + '</small></div>' +
        '<input class="campo lote-cant" type="number" inputmode="decimal" min="0" step="' + (i.tipo === 'INSUMO' ? '0.25' : '1') + '" placeholder="' + (hor ? 'Cant.' : 'Contado') + '" data-lote="' + esc(k) + '" value="' + esc(v) + '" aria-label="' + esc(i.nombre) + '"></div>';
    }).join('') : '<div class="vacio">No hay ítems para este lote.</div>') + '</div>' +
      '<label for="lote-nota">Nota (opcional)</label><input id="lote-nota" class="campo" maxlength="100" value="' + esc(L.nota || '') + '" placeholder="' + (hor ? 'Ej.: horneada de las 6 a. m.' : 'Ej.: conteo de cierre') + '">' +
      '<div class="lote-acciones"><button type="button" class="btn sec" data-acc="lote-cerrar">Cancelar</button><button type="button" class="btn" data-acc="lote-guardar"' + (S.ocupado ? ' disabled' : '') + '>Guardar todo</button></div></div>';
    return h;
  }
  function guardarLote() {
    var L = S.lote, e = S.est, items = [];
    itemsLote(e).forEach(function (i) {
      var k = i.tipo + '|' + i.id, v = L.valores[k];
      if (v == null || String(v).trim() === '') return;
      items.push({ tipo: i.tipo, id: i.id, cantidad: Number(String(v).replace(',', '.')) });
    });
    if (!items.length) return toast('Escribe al menos una cantidad', true);
    for (var j = 0; j < items.length; j++) {
      if (isNaN(items[j].cantidad) || items[j].cantidad < 0 || (L.modo === 'HORNEADO' && !(items[j].cantidad > 0))) return toast('Revisa las cantidades: deben ser números válidos', true);
    }
    S.ocupado = true; render();
    post('mov_inventario_lote', { modo: L.modo, turno: S.turno, nota: L.nota || '', items: items }).then(function (r) {
      S.ocupado = false;
      if (!r.ok) { toast(r.error || 'No se pudo guardar', true); render(); return; }
      S.lote = null;
      toast('✔ ' + r.registrados + (r.registrados === 1 ? ' movimiento registrado' : ' movimientos registrados') + (r.sinCambio ? ' · ' + r.sinCambio + ' sin cambio' : ''));
      return cargar(true);
    }).catch(function () { S.ocupado = false; toast('Sin conexión: el lote no se guardó', true); render(); });
  }
  function anularMov(id) {
    var m = ((S.est && S.est.movimientosHoy) || []).filter(function (x) { return x.id === id; })[0];
    if (!confirm('¿Anular este movimiento' + (m ? ' de ' + m.nombre + ' (' + (m.cant > 0 ? '+' : '') + cant(m.cant) + ')' : '') + '? El stock vuelve a como estaba antes. La fila queda marcada como ANULADO.')) return;
    post('anular_mov_inventario', { id: id, motivo: 'Anulado desde el panel' }).then(function (r) {
      if (!r.ok) return toast(r.error || 'No se pudo anular', true);
      toast('Movimiento anulado · stock de ' + r.nombre + ': ' + cant(r.stock)); return cargar(true);
    }).catch(function () { toast('Sin conexión: intenta de nuevo', true); });
  }

  /* ───── Productos e insumos: crear, editar, eliminar ───── */
  function normalCat(c) { return String(c || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }
  function listaAdmin(e, tipo) { return tipo === 'INSUMO' ? (e.insumosAdmin || e.insumos || []) : (e.productosAdmin || e.productos || []); }
  function categoriasProducto(e, actual) {
    var cats = [];
    (e.productosAdmin || e.productos || []).map(function (p) { return p.categoria; }).concat([actual || '']).forEach(function (c) {
      c = String(c || '').trim();
      if (c && normalCat(c) !== 'otros' && !cats.some(function (x) { return normalCat(x) === normalCat(c); })) cats.push(c);
    });
    cats.push('Otros');
    return cats;
  }
  function vProductos(e) {
    if (S.editando) return S.editTipo === 'INSUMO' ? vEditorInsumo(e) : vEditorProducto(e);
    var esIns = S.admSub === 'INSUMO', lista = listaAdmin(e, S.admSub);
    var h = '<div class="seg" style="margin-bottom:12px"><button type="button" data-acc="adm-sub" data-v="PRODUCTO" class="' + (esIns ? '' : 'on') + '">Productos</button><button type="button" data-acc="adm-sub" data-v="INSUMO" class="' + (esIns ? 'on' : '') + '">Insumos críticos</button></div>' +
      '<button type="button" class="btn" data-acc="adm-nuevo">+ ' + (esIns ? 'Nuevo insumo' : 'Nuevo producto') + '</button>';
    if (!esIns) h += '<div class="guia-foto"><b>Foto del producto</b><p>Tamaño recomendado: vertical 4:5 (800 × 1000 px). Al subirla se recorta sola al formato 4:5.</p></div>';
    h += '<div class="card lista-adm" style="margin-top:12px"><h2 style="margin-top:0">' + (esIns ? 'Insumos' : 'Productos') + ' (' + lista.length + ')</h2>' + (lista.length ? lista.map(function (x) {
      var oculto = x.activo === false;
      return '<div class="it-adm' + (oculto ? ' inactivo' : '') + '" data-adm-id="' + esc(x.id) + '">' + (esIns ? '' : '<img src="' + esc(rutaFoto(x.foto)) + '" alt="">') +
        '<div class="n"><b>' + esc(x.nombre) + '</b><small>' + (esIns ? esc(x.unidad || 'sin unidad') + ' · mín. ' + cant(x.minimo) + ' · costo ref. ' + plata(x.costo) : plata(x.precio) + ' · ' + esc(x.categoria) + (x.controla ? ' · controla inventario (mín. ' + cant(x.minimo) + ')' : ' · sin control de inventario')) + (oculto ? ' · oculto' : '') + '</small></div>' +
        '<div class="acc-adm"><button type="button" class="btn sec chico" data-acc="adm-editar" data-id="' + esc(x.id) + '">Editar</button><button type="button" class="anular" data-acc="adm-eliminar" data-id="' + esc(x.id) + '">Eliminar</button></div></div>';
    }).join('') : '<div class="vacio">Todavía no hay ' + (esIns ? 'insumos' : 'productos') + '.</div>') + '</div>' +
      '<p class="sub">Al eliminar, el ítem deja de aparecer en el catálogo, en Pedido y en Inventario, pero sus ventas y movimientos anteriores se conservan.</p>';
    return h;
  }
  function vEditorProducto(e) {
    var p = S.editando, cats = categoriasProducto(e, p.categoria), esOtros = !!p.otros;
    var prev = S.fotoUrl || (p.foto ? rutaFoto(p.foto) : '');
    return '<div class="card"><div class="lote-cab"><h2 style="margin:0">' + (p.id ? 'Editar producto' : 'Nuevo producto') + '</h2><button type="button" class="btn sec chico" data-acc="adm-cancelar">Cancelar</button></div>' +
      '<div class="foto-zona" id="foto-zona">' + (prev ? '<img id="foto-prev" src="' + esc(prev) + '" alt="">' : '<div class="ph">Agrega una foto del producto<br><small>Se ajusta sola al formato vertical 4:5</small></div>') + '</div>' +
      '<div class="foto-btns"><label>📷 Tomar foto<input type="file" accept="image/*" capture="environment" id="f-camara"></label><label>🖼️ Elegir de galería<input type="file" accept="image/*" id="f-galeria"></label></div>' +
      '<div class="guia-foto"><b>Tamaño recomendado: 4:5 (800 × 1000 px)</b><p>Si la foto tiene otra proporción, se recorta sola desde el centro al formato vertical 4:5.</p></div>' +
      '<label for="p-nombre">Nombre</label><input id="p-nombre" class="campo" maxlength="60" value="' + esc(p.nombre) + '" placeholder="Ej.: Croissant">' +
      '<div class="dos"><div><label for="p-precio">Precio ($)</label><input id="p-precio" class="campo grande" type="number" inputmode="numeric" min="0" step="100" value="' + (p.precio ? esc(p.precio) : '') + '" placeholder="$ 0"></div>' +
      '<div><label for="p-orden">Orden</label><input id="p-orden" class="campo" type="number" inputmode="numeric" min="1" value="' + (p.orden ? esc(p.orden) : '') + '" placeholder="Auto"></div></div>' +
      '<label for="p-cat">Categoría</label><select id="p-cat" class="campo">' + cats.map(function (c) { return '<option value="' + esc(c) + '"' + ((esOtros ? c === 'Otros' : normalCat(p.categoria) === normalCat(c)) ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<div id="p-cat-nueva-campo"' + (esOtros ? '' : ' class="oculto"') + '><label for="p-cat-nueva">Nombre de la nueva categoría</label><input id="p-cat-nueva" class="campo" maxlength="30" value="' + esc(p.categoriaNueva || '') + '" placeholder="Ej.: Postres" autocomplete="off"><p class="sub" style="margin:4px 0 0">Se guardará con este nombre y aparecerá como filtro en la vitrina.</p></div>' +
      '<label class="casilla"><input type="checkbox" id="p-controla"' + (p.controla ? ' checked' : '') + '><span>Controla inventario (las ventas descuentan stock)</span></label>' +
      '<label for="p-minimo">Stock mínimo</label><input id="p-minimo" class="campo" type="number" inputmode="numeric" min="0" value="' + esc(p.minimo || 0) + '">' +
      '<label class="casilla"><input type="checkbox" id="p-activo"' + (p.activo !== false ? ' checked' : '') + '><span>Visible en la vitrina y en Pedido</span></label>' +
      '<div style="margin-top:14px"><button type="button" class="btn" data-acc="adm-guardar"' + (S.ocupado ? ' disabled' : '') + '>Guardar producto</button></div>' +
      (p.id ? '<div style="margin-top:10px"><button type="button" class="btn sec btn-eliminar" data-acc="adm-eliminar" data-id="' + esc(p.id) + '">Eliminar producto</button></div>' : '') + '</div>';
  }
  function vEditorInsumo(e) {
    var x = S.editando;
    return '<div class="card"><div class="lote-cab"><h2 style="margin:0">' + (x.id ? 'Editar insumo' : 'Nuevo insumo') + '</h2><button type="button" class="btn sec chico" data-acc="adm-cancelar">Cancelar</button></div>' +
      '<label for="i-nombre">Nombre</label><input id="i-nombre" class="campo" maxlength="60" value="' + esc(x.nombre) + '" placeholder="Ej.: Harina de trigo">' +
      '<label for="i-unidad">Unidad</label><input id="i-unidad" class="campo" maxlength="20" value="' + esc(x.unidad || '') + '" placeholder="Ej.: kg, libra, cubeta x30">' +
      '<div class="dos"><div><label for="i-minimo">Stock mínimo</label><input id="i-minimo" class="campo" type="number" inputmode="decimal" min="0" step="0.25" value="' + esc(x.minimo || 0) + '"></div>' +
      '<div><label for="i-costo">Costo ref. por unidad ($)</label><input id="i-costo" class="campo" type="number" inputmode="numeric" min="0" step="100" value="' + (x.costo ? esc(x.costo) : '') + '" placeholder="$ 0"></div></div>' +
      '<div style="margin-top:14px"><button type="button" class="btn" data-acc="adm-guardar"' + (S.ocupado ? ' disabled' : '') + '>Guardar insumo</button></div>' +
      (x.id ? '<div style="margin-top:10px"><button type="button" class="btn sec btn-eliminar" data-acc="adm-eliminar" data-id="' + esc(x.id) + '">Eliminar insumo</button></div>' : '') + '</div>';
  }
  function leerEditor() {
    var p = S.editando; if (!p) return;
    if (S.editTipo === 'INSUMO') {
      if ($('#i-nombre')) { p.nombre = $('#i-nombre').value; p.unidad = $('#i-unidad').value; p.minimo = $('#i-minimo').value; p.costo = $('#i-costo').value; }
    } else if ($('#p-nombre')) {
      p.nombre = $('#p-nombre').value; p.precio = $('#p-precio').value; p.orden = $('#p-orden').value; p.categoria = $('#p-cat').value;
      p.otros = normalCat(p.categoria) === 'otros'; if ($('#p-cat-nueva')) p.categoriaNueva = $('#p-cat-nueva').value;
      p.controla = $('#p-controla').checked; p.minimo = $('#p-minimo').value; p.activo = $('#p-activo').checked;
    }
  }
  function abrirEditor(tipo, x) {
    S.editTipo = tipo; S.fotoBlob = null; S.fotoUrl = null;
    S.editando = x ? Object.assign({}, x) : (tipo === 'INSUMO' ? { nombre: '', unidad: '', minimo: 0, costo: 0 } : { nombre: '', precio: '', categoria: '', orden: '', controla: true, minimo: 0, activo: true, foto: '' });
    if (tipo !== 'INSUMO' && !x) S.editando.categoria = categoriasProducto(S.est, '')[0];
    render(); window.scrollTo(0, 0);
  }
  function reducirFoto(file) {
    return new Promise(function (ok, mal) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, proporcion = 4 / 5, sw = w, sh = h;
        if (w / h > proporcion) sw = h * proporcion; else sh = w * proporcion;
        var c = document.createElement('canvas'); c.width = 800; c.height = 1000;
        var ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        c.toBlob(function (b) { b ? ok(b) : mal(new Error('No se pudo leer la foto')); }, 'image/jpeg', 0.84);
      };
      img.onerror = function () { URL.revokeObjectURL(u); mal(new Error('Formato de foto no compatible')); }; img.src = u;
    });
  }
  function ponerFoto(file) {
    if (!file) return;
    leerEditor();
    reducirFoto(file).then(function (b) {
      S.fotoBlob = b; S.fotoUrl = URL.createObjectURL(b);
      var z = $('#foto-zona'); if (z) z.innerHTML = '<img id="foto-prev" src="' + S.fotoUrl + '" alt="">';
      toast('Foto ajustada a 4:5 (800 × 1000)');
    }).catch(function (err) { toast(err.message, true); });
  }
  function aBase64(b) { return new Promise(function (ok) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1]); }; r.readAsDataURL(b); }); }
  function guardarAdmin() {
    leerEditor();
    var p = S.editando, ins = S.editTipo === 'INSUMO';
    if (!String(p.nombre || '').trim()) return toast('Escribe el nombre', true);
    var datos;
    if (ins) {
      datos = { id: p.id || '', nombre: String(p.nombre).trim(), unidad: String(p.unidad || '').trim(), minimo: Number(String(p.minimo).replace(',', '.')) || 0, costo: Math.round(Number(p.costo) || 0) };
    } else {
      var precio = Math.round(Number(p.precio) || 0);
      if (!(precio > 0)) return toast('Escribe el precio', true);
      datos = { id: p.id || '', nombre: String(p.nombre).trim(), precio: precio, categoria: p.categoria, controla: !!p.controla, minimo: Number(p.minimo) || 0, activo: p.activo !== false };
      if (p.orden) datos.orden = Number(p.orden);
      if (p.otros) {
        var nueva = String(p.categoriaNueva || '').replace(/\s+/g, ' ').trim();
        if (!nueva || ['otros', 'todos'].indexOf(normalCat(nueva)) >= 0) { toast('Escribe un nombre para la nueva categoría, distinto de Otros o Todos', true); if ($('#p-cat-nueva')) $('#p-cat-nueva').focus(); return; }
        datos.categoria = nueva; datos.categoriaNueva = nueva;
      }
    }
    S.ocupado = true; var b = $('[data-acc="adm-guardar"]'); if (b) { b.disabled = true; b.textContent = S.fotoBlob ? 'Subiendo foto…' : 'Guardando…'; }
    (!ins && S.fotoBlob ? aBase64(S.fotoBlob) : Promise.resolve('')).then(function (b64) {
      if (b64) { datos.imagenBase64 = b64; datos.imagenTipo = 'image/jpeg'; }
      return post(ins ? 'guardar_insumo' : 'guardar_producto', datos);
    }).then(function (r) {
      S.ocupado = false;
      if (!r.ok) { if (b) { b.disabled = false; b.textContent = ins ? 'Guardar insumo' : 'Guardar producto'; } return toast(r.error || 'No se pudo guardar', true); }
      var nuevo = r.nuevo; S.editando = null; S.fotoBlob = null; S.fotoUrl = null;
      toast('✔ ' + (ins ? 'Insumo' : 'Producto') + (nuevo ? ' creado' : ' actualizado'));
      return cargar(true);
    }).catch(function () { S.ocupado = false; if (b) { b.disabled = false; b.textContent = 'Guardar'; } toast('Sin conexión: no se guardó', true); });
  }
  function eliminarAdmin(id) {
    var tipo = S.editando ? S.editTipo : S.admSub, ins = tipo === 'INSUMO';
    var x = listaAdmin(S.est, tipo).filter(function (y) { return y.id === id; })[0];
    if (!confirm('¿Eliminar ' + (ins ? 'el insumo' : 'el producto') + ' «' + (x ? x.nombre : id) + '»?\n\nDejará de aparecer en ' + (ins ? 'Inventario' : 'la vitrina, en Pedido y en Inventario') + '. Las ventas y movimientos anteriores se conservan.')) return;
    post(ins ? 'eliminar_insumo' : 'eliminar_producto', { id: id, confirmar: true }).then(function (r) {
      if (!r.ok) return toast(r.error || 'No se pudo eliminar', true);
      S.editando = null; toast((ins ? 'Insumo' : 'Producto') + ' eliminado. El historial se conserva.'); return cargar(true);
    }).catch(function () { toast('Sin conexión: intenta de nuevo', true); });
  }

  /* ───── Acciones ───── */
  function ocupado(v) { S.ocupado = v; }
  function registrarVenta() {
    var e = S.est, items = [], vistaItems = [], total = 0;
    e.productos.forEach(function (p) { var q = S.carrito[p.id] || 0; if (q) { items.push({ id: p.id, cant: q }); vistaItems.push({ id: p.id, nombre: p.nombre, cant: q }); total += q * p.precio; } });
    if (!items.length) return;
    var datos = { client_tx_id: txId('tx'), turno: S.turno, medio: S.medio, nota: S.nota, items: items, fecha: ahoraTxt() };
    ocupado(true); render();
    post('venta', datos).then(function (r) {
      ocupado(false);
      if (!r.ok) { toast(r.error || 'No se pudo registrar', true); render(); return; }
      S.carrito = {}; S.nota = '';
      toast('✔ Pedido ' + r.ticket + ' registrado · ' + plata(total));
      return cargar();
    }).catch(function () {
      ocupado(false);
      cola.push({ accion: 'venta', datos: datos, vista: { ticket: 'Sin enviar', hora: datos.fecha.slice(11), turno: datos.turno, medio: datos.medio, nota: datos.nota, total: total, items: vistaItems, pendiente: true } });
      e.productos.forEach(function (p) { if (p.controla && S.carrito[p.id]) p.stock -= S.carrito[p.id]; });
      S.carrito = {}; S.nota = ''; guardarCola();
      toast('Sin señal: el pedido quedó guardado en el celular y se enviará solo', true); render();
    });
  }
  function anularVenta(ticket) {
    if (!confirm('¿Anular el pedido ' + ticket + '? Las unidades vuelven al inventario.')) return;
    post('anular_venta', { ticket: ticket, motivo: 'Anulado desde el panel' }).then(function (r) {
      if (!r.ok) return toast(r.error || 'No se pudo anular', true);
      toast('Pedido ' + ticket + ' anulado'); return cargar();
    }).catch(function () { toast('Sin conexión: intenta anular de nuevo', true); });
  }
  function guardarGasto() {
    var valor = Math.round(Number($('#g-valor').value) || 0), desc = $('#g-desc').value.trim();
    if (!(valor > 0)) return toast('Escribe el valor del gasto', true);
    var datos = { client_tx_id: txId('g'), valor: valor, categoria: S.gastoCat, medio: S.gastoMedio, descripcion: desc, turno: S.turno, fecha: ahoraTxt() };
    ocupado(true); render();
    post('gasto', datos).then(function (r) {
      ocupado(false);
      if (!r.ok) { toast(r.error || 'No se pudo guardar', true); render(); return; }
      toast('✔ Gasto guardado · ' + plata(valor)); return cargar();
    }).catch(function () {
      ocupado(false);
      cola.push({ accion: 'gasto', datos: datos, vista: { id: '', hora: datos.fecha.slice(11), turno: datos.turno, categoria: datos.categoria, descripcion: desc, valor: valor, medio: datos.medio, activo: true, pendiente: true } });
      guardarCola(); toast('Sin señal: el gasto quedó guardado en el celular', true); render();
    });
  }
  function anularGasto(id) {
    if (!confirm('¿Anular este gasto?')) return;
    post('anular_gasto', { id: id }).then(function (r) {
      if (!r.ok) return toast(r.error || 'No se pudo anular', true);
      toast('Gasto anulado'); return cargar();
    }).catch(function () { toast('Sin conexión: intenta de nuevo', true); });
  }
  function guardarMov() {
    var q = Number($('#inv-cant').value), id = $('#inv-item').value, nota = $('#inv-nota').value.trim();
    if (!(q > 0)) return toast('Escribe una cantidad mayor que cero', true);
    var datos = { tipo_item: S.invSub, id: id, movimiento: S.invMov, cantidad: q, turno: S.turno, nota: nota };
    if (aplicaGastoCompra() && S.gastoCompra) {
      var vg = Math.round(Number(($('#inv-gasto-valor') || {}).value) || 0);
      if (!(vg > 0)) return toast('Escribe el valor de la compra para registrarla en Gastos', true);
      datos.registrar_gasto = true; datos.valor_gasto = vg; datos.medio_pago = S.gastoMedio;
    }
    ocupado(true); render();
    post('mov_inventario', datos).then(function (r) {
      ocupado(false);
      if (!r.ok) { toast(r.error || 'No se pudo guardar', true); render(); return; }
      S.gastoCompra = false; S.gastoValor = ''; S.gastoValorTocado = false; S.invCant = ''; S.invNota = '';
      toast('✔ ' + S.invMov + ' guardado · stock ' + cant(r.stock) + (r.gasto_id ? ' · gasto registrado ' + plata(r.gasto_valor) : '')); return cargar(true);
    }).catch(function () { ocupado(false); toast('Sin conexión: el movimiento no se guardó', true); render(); });
  }
  function guardarCuadre() {
    var P = periodoCaja(), dia = P.desde, t = S.turno, k = dia + '|' + t;
    var x = diaCaja(dia), g = x && x.cuadres ? x.cuadres[t] : null, o = vacioT(); if (x) agregarT(o, x[t]);
    var base = S.base[k] != null ? S.base[k] : (g ? g.base : 100000);
    var contado = S.contado[k] != null ? S.contado[k] : (g ? g.contado : null);
    if (contado == null || contado === '') return toast('Escribe el efectivo contado', true);
    ocupado(true); render();
    post('cuadre_caja', { turno: t, base: base, contado: Number(contado), dia: dia }).then(function (r) {
      ocupado(false);
      if (!r.ok) { toast(r.error || 'No se pudo guardar', true); render(); return; }
      delete S.base[k]; delete S.contado[k];
      toast('✔ Cuadre ' + fechaCorta(dia) + ' · ' + t + ': ' + r.resultado + (r.diferencia ? ' ' + plata(Math.abs(r.diferencia)) : ''));
      return cargar();
    }).catch(function () { ocupado(false); toast('Sin conexión: el cuadre no se guardó', true); render(); });
  }

  /* ───── Eventos ───── */
  function iniciar() {
    pintarTeclado();
    $('#salir').addEventListener('click', salir);
    $('#actualizar').addEventListener('click', function () {
      var b = $('#actualizar'); b.classList.add('girando');
      Promise.all([cargar(true), S.tab === 'caja' ? cargarCaja() : null]).then(function (r) { b.classList.remove('girando'); if (r[0] && r[0].ok) toast('Datos actualizados'); if (S.tab === 'caja') render(); });
    });
    $('#seg-turno').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      S.turno = b.dataset.turno; LS.setItem('dfred_turno', S.turno); render();
    });
    $('#tabs').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      S.tab = b.dataset.tab; S.lote = null; S.editando = null; window.scrollTo(0, 0); render();
      cargar();   // SWR: ya se pintó lo guardado; se refresca en segundo plano
      if (S.tab === 'caja') cargarCaja().then(render);
    });
    var v = $('#vista');
    v.addEventListener('click', function (e) {
      var b = e.target.closest('[data-acc]'); if (!b || b.disabled) return;
      var a = b.dataset.acc, id = b.dataset.id, val = b.dataset.v;
      if (a === 'mas') { S.carrito[id] = (S.carrito[id] || 0) + 1; render(); }
      else if (a === 'menos') { S.carrito[id] = Math.max(0, (S.carrito[id] || 0) - 1); if (!S.carrito[id]) delete S.carrito[id]; render(); }
      else if (a === 'medio') { S.medio = val; render(); }
      else if (a === 'limpiar') { S.carrito = {}; render(); }
      else if (a === 'registrar') registrarVenta();
      else if (a === 'anular-venta') anularVenta(id);
      else if (a === 'inv-sub') { S.invSub = val; render(); }
      else if (a === 'inv-mov') { S.invMov = val; render(); }
      else if (a === 'guardar-mov') guardarMov();
      else if (a === 'g-cat') { S.gastoCat = val; marcar(b); }
      else if (a === 'g-medio') { S.gastoMedio = val; marcar(b); }
      else if (a === 'guardar-gasto') guardarGasto();
      else if (a === 'anular-gasto') anularGasto(id);
      else if (a === 'guardar-cuadre') guardarCuadre();
      else if (a === 'caja-modo') {
        S.cajaModo = val;
        if (val === 'rango' && !S.cajaDesde) { S.cajaHasta = hoyPanel(); S.cajaDesde = sumarDias(S.cajaHasta, -6); }
        if (val === 'mes' && !S.cajaMes) S.cajaMes = hoyPanel().slice(0, 7);
        render();
      }
      else if (a === 'caja-dia') { S.cajaDia = val; S.cajaModo = 'dia'; window.scrollTo(0, 0); render(); }
      else if (a === 'anular-mov') anularMov(id);
      else if (a === 'gasto-medio') { S.gastoMedio = val; render(); }
      else if (a === 'lote-abrir') { S.lote = { modo: val, sub: S.invSub === 'INSUMO' ? 'INSUMO' : 'PRODUCTO', valores: {}, nota: '' }; window.scrollTo(0, 0); render(); }
      else if (a === 'lote-cerrar') { S.lote = null; render(); }
      else if (a === 'lote-sub') { S.lote.sub = val; S.lote.valores = {}; render(); }
      else if (a === 'lote-guardar') guardarLote();
      else if (a === 'adm-sub') { S.admSub = val; S.editando = null; render(); }
      else if (a === 'adm-nuevo') abrirEditor(S.admSub, null);
      else if (a === 'adm-editar') { var t0 = S.admSub; abrirEditor(t0, listaAdmin(S.est, t0).filter(function (x) { return x.id === id; })[0]); }
      else if (a === 'adm-cancelar') { S.editando = null; S.fotoBlob = null; render(); }
      else if (a === 'adm-guardar') guardarAdmin();
      else if (a === 'adm-eliminar') eliminarAdmin(id);
    });
    v.addEventListener('input', function (e) {
      var t = e.target;
      if (t.id === 'c-nota') S.nota = t.value;
      else if (t.id === 'inv-item') S.invItem = t.value;
      else if (t.id === 'inv-cant') S.invCant = t.value;
      else if (t.id === 'inv-nota') S.invNota = t.value;
      else if (t.dataset && t.dataset.lote && S.lote) S.lote.valores[t.dataset.lote] = t.value;
      else if (t.id === 'lote-nota' && S.lote) S.lote.nota = t.value;
      else if (t.id === 'inv-gasto-valor') { S.gastoValor = t.value; S.gastoValorTocado = true; }
      else if (t.id === 'inv-cant' && aplicaGastoCompra() && S.gastoCompra && !S.gastoValorTocado) { var gv = $('#inv-gasto-valor'); if (gv) { gv.value = sugeridoGasto(); S.gastoValor = gv.value; } }
      else if (t.id === 'cj-base' || t.id === 'cj-contado') {
        var Pd = periodoCaja(), kd = Pd.desde + '|' + S.turno;
        if (t.id === 'cj-base') S.base[kd] = Number(t.value) || 0; else S.contado[kd] = t.value === '' ? null : Number(t.value);
        var xd = diaCaja(Pd.desde), od = vacioT(); if (xd) agregarT(od, xd[S.turno]);
        var bd = S.base[kd] != null ? S.base[kd] : (xd && xd.cuadres && xd.cuadres[S.turno] ? xd.cuadres[S.turno].base : 100000);
        var cd = S.contado[kd];
        var espd = bd + od.medios['Efectivo'] - od.gastosEfectivo;
        $('#cj-esp').textContent = plata(espd);
        $('#cj-res').outerHTML = resultadoHtml(cd == null || cd === '' ? null : Number(cd) - espd);
      }
    });
    v.addEventListener('change', function (e) {
      var t = e.target;
      if (t.id === 'inv-item') { S.invItem = t.value; S.gastoValorTocado = false; S.gastoValor = ''; render(); }
      else if (t.id === 'inv-gasto') { S.gastoCompra = t.checked; S.gastoValorTocado = false; S.gastoValor = ''; render(); }
      else if (t.id === 'p-cat') { leerEditor(); render(); }
      else if (t.id === 'f-camara' || t.id === 'f-galeria') ponerFoto(t.files && t.files[0]);
      else if (t.id === 'caja-desde' || t.id === 'caja-hasta') {
        if (!t.value) return;
        var hoy0 = hoyPanel();
        var de0 = S.cajaModo === 'dia' ? (S.cajaDia || hoy0) : (S.cajaDesde || sumarDias(hoy0, -6));
        var ha0 = S.cajaModo === 'dia' ? de0 : (S.cajaHasta || hoy0);
        if (t.id === 'caja-desde') de0 = t.value; else ha0 = t.value;
        if (de0 > hoy0) de0 = hoy0; if (ha0 > hoy0) ha0 = hoy0;
        S.cajaDesde = de0; S.cajaHasta = ha0; S.cajaModo = 'rango'; render();
      }
      else if (t.id === 'caja-fecha') { if (!t.value) return; S.cajaDia = t.value > hoyPanel() ? hoyPanel() : t.value; S.cajaModo = 'dia'; render(); }
      else if (t.id === 'caja-mes') { S.cajaMes = t.value; S.cajaModo = 'mes'; render(); }
    });
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
    if (S.pin && apiLista()) {
      S.est = leerLocal(CLAVE_EST); S.res = leerLocal(CLAVE_RES); S.caja = leerLocal(CLAVE_CAJA);
      mostrarApp(); cargar();
    }
  }
  function marcar(b) { var hs = b.parentNode.querySelectorAll('button'); for (var i = 0; i < hs.length; i++) hs[i].classList.toggle('on', hs[i] === b); }
  iniciar();
})();
