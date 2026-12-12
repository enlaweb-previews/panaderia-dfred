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
    base: {}, contado: {}, ocupado: false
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

  function cargar() {
    return get('estado').then(function (r) {
      if (!r.ok) { if (r.codigo === 'PIN') { salir(); } else toast(r.error || 'Error al cargar', true); return; }
      S.est = r; LS.setItem('dfred_estado', JSON.stringify(r));
      if (S.tab === 'caja') return cargarResumen().then(render);
      render();
    }).catch(function () {
      if (!S.est) { try { S.est = JSON.parse(LS.getItem('dfred_estado') || 'null'); } catch (e) {} }
      toast('Sin conexión: trabajando con los últimos datos', true); render();
    });
  }
  function cargarResumen() {
    return get('resumen').then(function (r) { if (r.ok) S.res = r; }).catch(function () {});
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
      SS.setItem('dfred_pin', p); S.est = r; LS.setItem('dfred_estado', JSON.stringify(r)); LS.setItem('dfred_pin_ok', p);
      err.textContent = ''; mostrarApp();
    }).catch(function () {
      var cache = null; try { cache = JSON.parse(LS.getItem('dfred_estado') || 'null'); } catch (e) {}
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
  var TITULOS = { pedido: 'Pedido', inventario: 'Inventario', gastos: 'Gastos', caja: 'Caja' };
  function render() {
    var e = S.est, v = $('#vista');
    $('#top-titulo').textContent = TITULOS[S.tab];
    $('#top-fecha').textContent = e ? (fechaLarga(e.hoy) + ' · Demo – cifras de ejemplo') : 'Demo – cifras de ejemplo';
    document.querySelectorAll('#seg-turno button').forEach(function (b) { b.classList.toggle('on', b.dataset.turno === S.turno); });
    document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === S.tab); });
    if (!e) { v.innerHTML = '<div class="cargando">Cargando…</div>'; return; }
    v.className = 'vista' + (S.tab === 'pedido' ? '' : ' sin-carrito');
    v.innerHTML = S.tab === 'pedido' ? vPedido(e) : S.tab === 'inventario' ? vInventario(e) : S.tab === 'gastos' ? vGastos(e) : vCaja(e);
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
      h += '<div class="prod' + (q ? ' sel' : '') + '"><div class="foto"><img src="' + esc(p.foto) + '" alt="' + esc(p.nombre) + '" loading="lazy">' + badgeStock(p, p.controla ? disp : 0) + '</div>' +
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
    var h = '<div class="seg" style="margin-bottom:12px"><button type="button" data-acc="inv-sub" data-v="PRODUCTO" class="' + (esProd ? 'on' : '') + '">Productos terminados</button><button type="button" data-acc="inv-sub" data-v="INSUMO" class="' + (esProd ? '' : 'on') + '">Insumos críticos</button></div>';
    if (bajos.length) h += '<div class="aviso">⚠️ ' + bajos.length + (bajos.length === 1 ? ' ítem está' : ' ítems están') + ' bajo el mínimo: ' + esc(bajos.map(function (b) { return b.nombre; }).join(', ')) + '</div>';
    h += '<div class="card"><table><thead><tr><th>' + (esProd ? 'Producto' : 'Insumo') + '</th><th class="num">Stock</th><th class="num">Mín.</th><th>Estado</th></tr></thead><tbody>' +
      items.map(function (i) {
        return '<tr class="' + (i.estado !== 'OK' ? 'alerta' : '') + '"><td><b>' + esc(i.nombre) + '</b>' + (i.unidad ? '<br><small style="color:var(--suave)">' + esc(i.unidad) + '</small>' : '') + '</td><td class="num"><b>' + cant(i.stock) + '</b></td><td class="num">' + cant(i.minimo) + '</td><td>' + badgeEstado(i.estado) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    var sel = items.filter(function (i) { return i.id === S.invItem; })[0];
    h += '<div class="card"><h2 style="margin-top:0">' + (esProd ? 'Producción y sobrantes' : 'Compras y consumo') + '</h2>' +
      '<div class="seg">' + movs.map(function (m) { return '<button type="button" data-acc="inv-mov" data-v="' + esc(m) + '" class="' + (S.invMov === m ? 'on' : '') + '">' + (m.indexOf('Producción') === 0 || m.indexOf('Compra') === 0 ? '＋ ' : '－ ') + esc(m) + '</button>'; }).join('') + '</div>' +
      '<label for="inv-item">' + (esProd ? 'Producto' : 'Insumo') + '</label><select id="inv-item" class="campo">' + items.map(function (i) { return '<option value="' + esc(i.id) + '"' + (i.id === S.invItem ? ' selected' : '') + '>' + esc(i.nombre) + ' (hay ' + cant(i.stock) + (i.unidad ? ' ' + esc(i.unidad) : '') + ')</option>'; }).join('') + '</select>' +
      '<div class="dos"><div><label for="inv-cant">Cantidad' + (sel && sel.unidad ? ' (' + esc(sel.unidad) + ')' : '') + '</label><input id="inv-cant" class="campo grande" type="number" inputmode="decimal" min="0" step="' + (esProd ? '1' : '0.25') + '" placeholder="0"></div>' +
      '<div><label>Turno</label><div class="campo" style="background:var(--crema2)">' + esc(S.turno) + '</div></div></div>' +
      '<label for="inv-nota">Nota (opcional)</label><input id="inv-nota" class="campo" maxlength="100" placeholder="' + (esProd ? 'Ej.: horneada de las 6 a. m.' : 'Ej.: proveedor, factura') + '">' +
      '<div style="margin-top:12px"><button type="button" class="btn osc" data-acc="guardar-mov"' + (S.ocupado ? ' disabled' : '') + '>Guardar movimiento</button></div></div>';
    var hoyMovs = (e.movimientosHoy || []).filter(function (m) { return m.tipo === S.invSub; });
    h += '<h2>Movimientos de hoy</h2>' + (hoyMovs.length ? '<div class="lista">' + hoyMovs.slice(0, 15).map(function (m) {
      return '<div class="item"><div class="cuerpo"><div class="l1"><span>' + esc(m.nombre) + '</span><span style="color:' + (m.cant < 0 ? 'var(--rojo)' : 'var(--verde)') + '">' + (m.cant > 0 ? '+' : '') + cant(m.cant) + '</span></div><div class="l2">' + esc(m.hora) + ' · ' + esc(m.turno) + ' · ' + esc(m.movimiento) + (m.nota ? ' · ' + esc(m.nota) : '') + '</div></div></div>';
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
    ocupado(true); render();
    post('mov_inventario', { tipo_item: S.invSub, id: id, movimiento: S.invMov, cantidad: q, turno: S.turno, nota: nota }).then(function (r) {
      ocupado(false);
      if (!r.ok) { toast(r.error || 'No se pudo guardar', true); render(); return; }
      toast('✔ ' + S.invMov + ' guardado · stock ' + cant(r.stock)); return cargar();
    }).catch(function () { ocupado(false); toast('Sin conexión: el movimiento no se guardó', true); render(); });
  }
  function guardarCuadre() {
    var c = cuadreActual(S.est);
    if (c.contado == null || c.contado === '') return toast('Escribe el efectivo contado', true);
    ocupado(true); render();
    post('cuadre_caja', { turno: S.turno, base: c.base, contado: Number(c.contado) }).then(function (r) {
      ocupado(false);
      if (!r.ok) { toast(r.error || 'No se pudo guardar', true); render(); return; }
      delete S.base[S.turno]; delete S.contado[S.turno];
      toast('✔ Cuadre ' + S.turno + ': ' + r.resultado + (r.diferencia ? ' ' + plata(Math.abs(r.diferencia)) : '')); return cargar();
    }).catch(function () { ocupado(false); toast('Sin conexión: el cuadre no se guardó', true); render(); });
  }

  /* ───── Eventos ───── */
  function iniciar() {
    pintarTeclado();
    $('#salir').addEventListener('click', salir);
    $('#seg-turno').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      S.turno = b.dataset.turno; LS.setItem('dfred_turno', S.turno); render();
    });
    $('#tabs').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      S.tab = b.dataset.tab; window.scrollTo(0, 0); render();
      if (S.tab === 'caja') cargarResumen().then(render);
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
    });
    v.addEventListener('input', function (e) {
      var t = e.target;
      if (t.id === 'c-nota') S.nota = t.value;
      else if (t.id === 'inv-item') S.invItem = t.value;
      else if (t.id === 'cj-base' || t.id === 'cj-contado') {
        if (t.id === 'cj-base') S.base[S.turno] = Number(t.value) || 0; else S.contado[S.turno] = t.value === '' ? null : Number(t.value);
        var c = cuadreActual(S.est);
        $('#cj-esp').textContent = plata(c.esperado);
        $('#cj-res').outerHTML = resultadoHtml(c.dif);
      }
    });
    v.addEventListener('change', function (e) { if (e.target.id === 'inv-item') { S.invItem = e.target.value; render(); } });
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
    if (S.pin && apiLista()) {
      try { S.est = JSON.parse(LS.getItem('dfred_estado') || 'null'); } catch (e) {}
      mostrarApp(); cargar();
    }
  }
  function marcar(b) { var hs = b.parentNode.querySelectorAll('button'); for (var i = 0; i < hs.length; i++) hs[i].classList.toggle('on', hs[i] === b); }
  iniciar();
})();
