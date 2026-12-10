/*
 * App de Solicitudes — Clínica San José de Cúcuta
 * Interfaz web instalable (PWA). Habla con el servidor de Apps Script
 * y recibe notificaciones push con Firebase Cloud Messaging.
 * No es necesario editar este archivo: la configuración va en config.js.
 */
import { ICO, ILU, iconoTipo, iconoEquipo } from './diseno.js';

const CFG = self.APP_CONFIG || {};
const FIREBASE_VERSION = '10.12.2';
const ESTADOS_ABIERTOS = ['Pendiente', 'Reabierta', 'Asignada', 'En proceso', 'En pausa', 'Por confirmar'];
const CLASE_ESTADO = {
  'Pendiente': 'e-pendiente', 'Reabierta': 'e-reabierta', 'Asignada': 'e-asignada', 'En proceso': 'e-proceso', 'En pausa': 'e-pausa',
  'Por confirmar': 'e-confirmar', 'Cerrada': 'e-cerrada', 'Cancelada': 'e-cancelada'
};
const ORDEN_PRIORIDAD = { 'Urgente': 0, 'Alta': 1, 'Media': 2, 'Normal': 2, 'Baja': 3 };
const CLASE_PRIORIDAD = { 'Urgente': 'p-urgente', 'Alta': 'p-alta', 'Media': 'p-media', 'Normal': 'p-media', 'Baja': 'p-baja' };

const E = {
  token: leer('token'),
  usuario: leer('usuario'),
  config: leer('config'),
  contadores: {},
  noLeidas: 0,
  filtroModulo: 'Todos',
  lista: { datos: [], q: '', pagina: 1 },
  instalador: null
};

// ----------------------------- utilidades -----------------------------
function leer(k) { try { return JSON.parse(localStorage.getItem('csj_' + k)); } catch (e) { return null; } }
function guardar(k, v) { try { localStorage.setItem('csj_' + k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } }
function borrar(k) { try { localStorage.removeItem('csj_' + k); } catch (e) { /* nada */ } }
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
function esc(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function fechaCorta(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
}
function hace(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'ahora';
  if (m < 60) return 'hace ' + m + ' min';
  const h = Math.round(m / 60);
  if (h < 24) return 'hace ' + h + ' h';
  const d = Math.round(h / 24);
  return d === 1 ? 'ayer' : 'hace ' + d + ' días';
}
const esAdmin = () => E.usuario && (E.usuario.rol === 'Admin' || E.usuario.rol === 'Coordinador');
const esLider = () => E.usuario && E.usuario.rol === 'Líder';
const esPersonal = () => E.usuario && E.usuario.rol !== 'Área';
const MODULO_TURNOS = 'Mantenimiento e infraestructura';
/** Técnicos de mantenimiento: llenan el reporte de turno. */
const esTecnicoTurnos = () => E.usuario && E.usuario.rol === 'Técnico' && E.usuario.modulo === MODULO_TURNOS;
/** Líder de mantenimiento y Admin: ven el historial de turnos. */
// Módulos cuyo líder crea actividades internas y cuyos técnicos registran actividades externas
const MODULOS_INTERNOS = ['Mantenimiento e infraestructura'];
const haceInternas = () => E.usuario && (esLider() || E.usuario.rol === 'Técnico') && MODULOS_INTERNOS.indexOf(E.usuario.modulo) >= 0;
const textoReportar = () => !haceInternas() ? 'Reportar' : esLider() ? 'Nueva actividad' : 'Actividad externa';
const veTurnos = () => E.usuario && (esAdmin() || (esLider() && E.usuario.modulo === MODULO_TURNOS));
/** Enlace de una notificación o aviso: los reportes de turno empiezan por T-. */
const rutaDe = (id) => !id ? '#/' : (/^T-/.test(id) ? '#/turno/' : '#/solicitud/') + encodeURIComponent(id);
const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const esInstalada = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// ------------------------------- servidor -------------------------------
async function api(accion, datos) {
  if (!CFG.API_URL || /PEGUE/.test(CFG.API_URL)) throw new Error('Falta configurar API_URL en config.js');
  let r;
  try {
    // Sin cabeceras extra para que el navegador no haga una petición previa (CORS) que Apps Script no acepta.
    r = await fetch(CFG.API_URL, { method: 'POST', body: JSON.stringify({ accion, token: E.token, datos: datos || {} }) });
  } catch (e) {
    throw new Error('Sin conexión con el servidor. Revise el internet e intente de nuevo.');
  }
  let j;
  try { j = await r.json(); } catch (e) { throw new Error('Respuesta inválida del servidor'); }
  if (!j.ok) {
    if (j.error === 'SESION_VENCIDA') { cerrarSesionLocal(); throw new Error('Su sesión venció. Inicie sesión de nuevo.'); }
    throw new Error(j.error || 'Error desconocido');
  }
  // Si se cambió algo (asignar, terminar, reportar…), lo guardado deja de servir
  if (LECTURAS.indexOf(accion) < 0 && accion !== 'registrarDispositivo') limpiarCacheApi();
  return j.datos;
}

// ---------------- rapidez: mostrar lo último guardado y actualizar por detrás ----------------
const LECTURAS = ['inicio', 'misReportes', 'panelModulo', 'misActividades', 'notificaciones', 'dashboard', 'detalle', 'tecnicos', 'terminadas',
  'turnosHoy', 'turno', 'historialTurnos'];
const GUARDAR_EN_CELULAR = ['inicio', 'misReportes', 'panelModulo', 'misActividades', 'notificaciones', 'dashboard', 'turnosHoy', 'historialTurnos'];
let CACHE_API = (() => { try { return JSON.parse(localStorage.getItem('csj_cacheApi')) || {}; } catch (e) { return {}; } })();
const EN_VUELO = {};
function claveApi(accion, datos) { return accion + '|' + JSON.stringify(datos || {}); }
function persistirCache() {
  const o = {};
  Object.keys(CACHE_API).forEach((k) => { if (GUARDAR_EN_CELULAR.indexOf(k.split('|')[0]) >= 0) o[k] = CACHE_API[k]; });
  try { localStorage.setItem('csj_cacheApi', JSON.stringify(o)); } catch (e) { /* sin espacio */ }
}
function limpiarCacheApi() { CACHE_API = {}; try { localStorage.removeItem('csj_cacheApi'); } catch (e) { /* nada */ } }
/** Pide al servidor; si ya hay una petición igual en camino, la reutiliza. */
function apiFresco(accion, datos) {
  const k = claveApi(accion, datos);
  if (EN_VUELO[k]) return EN_VUELO[k];
  const p = api(accion, datos).then((r) => {
    CACHE_API[k] = { d: r, t: Date.now(), u: E.usuario && E.usuario.usuario };
    persistirCache();
    return r;
  }).finally(() => { delete EN_VUELO[k]; });
  EN_VUELO[k] = p;
  return p;
}
/** Devuelve al instante lo último que se vio (si hay) y lo actualiza por detrás; si cambió, vuelve a pintar la pantalla. */
async function apiRapido(accion, datos) {
  const k = claveApi(accion, datos);
  const c = CACHE_API[k];
  if (c && (!c.u || !E.usuario || c.u === E.usuario.usuario)) {
    if (Date.now() - c.t > 4000) {
      const ruta = location.hash;
      apiFresco(accion, datos).then((r) => {
        if (JSON.stringify(r) === JSON.stringify(c.d) || location.hash !== ruta) return;
        const activo = document.activeElement;
        const escribiendo = activo && /INPUT|TEXTAREA|SELECT/.test(activo.tagName);
        const buscando = $('#buscar-act') && $('#buscar-act').value;
        if (!document.querySelector('.modal-fondo') && !escribiendo && !buscando) enrutar();
      }).catch(() => { /* se queda lo guardado */ });
    }
    return c.d;
  }
  return apiFresco(accion, datos);
}

// ------------------------------ interfaz base ------------------------------
function toast(mensaje, opciones) {
  const o = opciones || {};
  const t = document.createElement('div');
  t.className = 'toast' + (o.error ? ' toast-error' : '');
  t.innerHTML = '<span>' + esc(mensaje) + '</span>' + (o.accion ? '<button type="button">Ver</button>' : '');
  if (o.accion) $('button', t).addEventListener('click', () => { o.accion(); t.remove(); });
  $('#toasts').appendChild(t);
  setTimeout(() => t.classList.add('saliendo'), o.duracion || 4500);
  setTimeout(() => t.remove(), (o.duracion || 4500) + 400);
}
const mostrarError = (m) => toast(m, { error: true, duracion: 6000 });

function abrirModal(html) {
  const m = $('#modal');
  m.innerHTML = '<div class="modal-fondo"></div><div class="modal-caja" role="dialog" aria-modal="true">' + html + '</div>';
  m.hidden = false;
  $('.modal-fondo', m).addEventListener('click', cerrarModal);
  return m;
}
function cerrarModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; }

/** Pide un texto en una ventana. Devuelve el texto o null si cancela. */
function pedirTexto(o) {
  return new Promise((resolver) => {
    const m = abrirModal(
      '<h3>' + esc(o.titulo) + '</h3>' + (o.mensaje ? '<p class="suave">' + esc(o.mensaje) + '</p>' : '') +
      (o.linea ? '<input id="modal-texto" maxlength="' + (o.max || 80) + '" placeholder="' + esc(o.placeholder || '') + '" value="' + esc(o.valor || '') + '" autocomplete="name">'
        : '<textarea id="modal-texto" rows="3" maxlength="500" placeholder="' + esc(o.placeholder || '') + '">' + esc(o.valor || '') + '</textarea>') +
      '<div class="modal-botones"><button type="button" class="btn btn-sec" id="modal-no">Volver</button>' +
      '<button type="button" class="btn ' + (o.peligro ? 'btn-peligro' : 'btn-pri') + '" id="modal-si">' + esc(o.boton || 'Aceptar') + '</button></div>');
    $('#modal-texto', m).focus();
    $('#modal-no', m).addEventListener('click', () => { cerrarModal(); resolver(null); });
    $('#modal-si', m).addEventListener('click', () => {
      const v = $('#modal-texto', m).value.trim();
      if (o.requerido && !v) { $('#modal-texto', m).classList.add('invalido'); return; }
      cerrarModal(); resolver(v);
    });
  });
}
function confirmar(o) {
  return new Promise((resolver) => {
    const m = abrirModal('<h3>' + esc(o.titulo) + '</h3><p class="suave">' + esc(o.mensaje) + '</p>' +
      '<div class="modal-botones"><button type="button" class="btn btn-sec" id="modal-no">Volver</button>' +
      '<button type="button" class="btn ' + (o.peligro ? 'btn-peligro' : 'btn-pri') + '" id="modal-si">' + esc(o.boton || 'Aceptar') + '</button></div>');
    $('#modal-no', m).addEventListener('click', () => { cerrarModal(); resolver(false); });
    $('#modal-si', m).addEventListener('click', () => { cerrarModal(); resolver(true); });
  });
}

/** Ejecuta una acción mostrando el botón ocupado. */
async function conBoton(boton, textoOcupado, fn) {
  const original = boton.innerHTML;
  boton.disabled = true;
  boton.innerHTML = '<span class="girando"></span>' + esc(textoOcupado);
  try { return await fn(); } finally { boton.disabled = false; boton.innerHTML = original; }
}

function pintar(html) { $('#app').innerHTML = html; window.scrollTo(0, 0); }
function cargando() { $('#app').innerHTML = '<div class="cargando"><span class="girando grande"></span>Cargando…</div>'; }

function chipEstado(e) { return '<span class="chip ' + (CLASE_ESTADO[e] || '') + '">' + esc(e) + '</span>'; }
function chipPrioridad(p) { return p ? '<span class="chip ' + (CLASE_PRIORIDAD[p] || '') + '">' + esc(p === 'Normal' ? 'Media' : p) + '</span>' : ''; }

const CLASE_PRIO = { Urgente: 'prio-urgente', Alta: 'prio-alta', Media: 'prio-media', Normal: 'prio-media', Baja: 'prio-baja' };

/** Tarjeta de una solicitud (diseño de Administrar actividades). o.asignar: muestra el botón Asignar. */
function tarjeta(s, opciones) {
  const o = opciones || {};
  const prio = s.prioridad === 'Normal' ? 'Media' : s.prioridad;
  const icoPrio = prio === 'Baja' ? ICO.check : prio === 'Media' ? ICO.reloj : ICO.alerta;
  return '<article class="act ' + (CLASE_PRIO[s.prioridad] || '') + '" data-id="' + esc(s.id) + '">' +
    '<a class="act-icono" href="#/solicitud/' + encodeURIComponent(s.id) + '" aria-label="Ver ' + esc(s.id) + '">' + iconoTipo(s.tipo) + '</a>' +
    '<a class="act-info" href="#/solicitud/' + encodeURIComponent(s.id) + '">' +
    '<span class="act-id">' + esc(s.id) + '</span>' +
    '<h3>' + esc(tituloFalla(s)) + '</h3>' +
    '<span class="act-linea">' + ICO.edificio + esc(o.mostrarArea === false ? s.modulo : s.area + ' · ' + s.modulo) + '</span>' +
    '<span class="act-linea">' + ICO.pin + (s.servicio ? esc(s.servicio) + ' · ' : '') + 'Piso ' + esc(s.piso) + ' · ' + esc(s.ubicacion) + '</span>' +
    '<span class="act-linea">' + ICO.calendario + esc(hace(s.fecha)) + (s.tecnicoNombre ? ' · ' + esc(s.tecnicoNombre) : '') + '</span>' +
    (s.estado === 'En pausa' && s.motivoPausa ? '<span class="act-linea act-pausa">' + ICO.pausa + 'En pausa: ' + esc(s.motivoPausa) + '</span>' : '') +
    '</a>' +
    '<div class="act-estado"><span class="badge-prio">' + icoPrio + esc(prio) + '</span>' +
    '<span class="badge-estado ' + (CLASE_ESTADO[s.estado] || '') + '">' + (s.estado === 'En pausa' ? ICO.pausa : ICO.reloj) + esc(s.estado) + '</span></div>' +
    '<div class="act-botones"><a class="btn btn-borde" href="#/solicitud/' + encodeURIComponent(s.id) + '">' + ICO.ojo + 'Ver detalles</a>' +
    (o.asignar ? '<button type="button" class="btn btn-pri btn-asignar" data-id="' + esc(s.id) + '">' + ICO.asignar + 'Asignar</button>' : '') +
    '</div></article>';
}

/** "Aire acondicionado · No enfría", o lo escrito en "Otro". */
function tituloFalla(s) {
  const partes = [s.tipo === 'Otro' && s.elemento ? s.elemento : s.tipo];
  if (s.detalle && s.detalle !== 'Otro') partes.push(s.detalle);
  else if (s.detalle === 'Otro' && s.elemento) partes.push(s.elemento);
  return partes.join(' · ');
}

function vacio(texto) { return '<div class="vacio">' + esc(texto) + '</div>'; }

function pestanas(lista, activa) {
  return '<nav class="pestanas">' + lista.map((p) =>
    '<a href="' + p.href + '" class="' + (p.id === activa ? 'activa' : '') + '">' + esc(p.texto) +
    (p.n ? ' <span class="mini">' + p.n + '</span>' : '') + '</a>').join('') + '</nav>';
}

function ponerBarra(titulo, conAtras) {
  $('#barra').hidden = false;
  $('#barra-titulo').textContent = titulo;
  $('#btn-atras').hidden = !conAtras;
}

function cargoDe(u) {
  if (!u) return '';
  if (u.rol === 'Área') return 'Cuenta de ' + u.nombre;
  if (esAdmin()) return 'Gerente Financiero';
  return u.rol + ' de ' + u.modulo;
}
function iniciales(u) {
  const n = nombreSaludo(u) || (u && u.nombre) || '';
  return n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p.charAt(0)).join('').toUpperCase() || '?';
}
/** Foto de perfil (o iniciales). editable: muestra el botón de cámara para cambiarla. */
function avatar(u, tam, editable) {
  const cont = '<span>' + esc(iniciales(u)) + '</span>' + (u && u.foto ? '<img src="' + esc(u.foto) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">' : '');
  return '<div class="avatar avatar-' + tam + '">' + cont +
    (editable ? '<label class="avatar-camara" title="Cambiar foto de perfil"><input type="file" accept="image/*" class="input-avatar">' + ICO.camara + '</label>' : '') + '</div>';
}
function conectarAvatar() {
  $$('.input-avatar').forEach((inp) => {
    // Tocar cualquier parte de la foto (no solo la cámara) abre el selector
    const marco = inp.closest('.avatar');
    if (marco) { marco.classList.add('avatar-editable'); marco.addEventListener('click', (e) => { if (!e.target.closest('label')) inp.click(); }); }
  });
  $$('.input-avatar').forEach((inp) => inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const caja = inp.closest('.avatar');
    caja.classList.add('subiendo');
    try {
      // Foto pequeña (240 px) para guardarla directamente en la hoja
      let foto = await recortarCuadrado(f, 240, 0.82);
      if (foto.length > 45000) foto = await recortarCuadrado(f, 200, 0.7);
      const r = await api('subirFotoPerfil', { foto });
      E.usuario.foto = r.foto; guardar('usuario', E.usuario);
      cerrarModal();
      toast('Foto de perfil actualizada');
      pintarLateral();
      if ((location.hash || '#/') === '#/' || location.hash === '') vistaInicio(); else caja.classList.remove('subiendo');
    } catch (e) {
      caja.classList.remove('subiendo');
      mostrarError(/Acción no válida/.test(e.message)
        ? 'El servidor todavía no tiene la función de foto de perfil. Hay que publicar la nueva versión de Apps Script (Implementar → Gestionar implementaciones → ✏️ → Nueva versión).'
        : e.message);
    } finally { inp.value = ''; } // permite volver a elegir la misma foto
  }));
}
/** Recorta la foto al centro en cuadrado y la reduce para que suba rápido. */
function recortarCuadrado(archivo, lado, calidad) {
  return new Promise((resolver, rechazar) => {
    const img = new Image(); const url = URL.createObjectURL(archivo);
    img.onload = () => {
      const m = Math.min(img.width, img.height);
      const c = document.createElement('canvas'); c.width = lado; c.height = lado;
      c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, lado, lado);
      URL.revokeObjectURL(url); resolver(c.toDataURL('image/jpeg', calidad || 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rechazar(new Error('No se pudo abrir esa foto' + (/heic|heif/i.test(archivo.type + archivo.name) ? ' (formato HEIC del iPhone)' : '') + '. Pruebe con otra foto o con una captura de pantalla.')); };
    img.src = url;
  });
}

function menuPorRol() {
  const u = E.usuario;
  const items = [['#/', 'Inicio', ICO.inicio]];
  if (u.rol === 'Área') items.push(['#/reportar', 'Reportar', ICO.reportar], ['#/mis-reportes', 'Mis reportes', ICO.lista]);
  else if (esAdmin()) items.push(['#/dashboard', 'Historial', ICO.historial], ['#/turnos-historial', 'Turnos mantenimiento', ICO.turno], ['#/reportar', 'Reportar', ICO.reportar]);
  else {
    items.push(['#/administrar', esLider() ? 'Actividades' : 'Mis actividades', ICO.actividades]);
    if (esLider()) items.push(['#/dashboard', 'Dashboard', ICO.historial]);
    if (veTurnos()) items.push(['#/turnos-historial', 'Turnos mantenimiento', ICO.turno]);
    if (esTecnicoTurnos()) items.push(['#/turnos', 'Reporte de turno', ICO.turno]);
    items.push(['#/reportar', textoReportar(), ICO.reportar]);
  }
  items.push(['#/notificaciones', 'Notificaciones', ICO.campana]);
  return items;
}
/** Menú lateral azul (se ve en computador y tableta). */
function pintarLateral() {
  const l = $('#lateral');
  if (!E.token || !E.usuario || document.body.classList.contains('en-login')) {
    l.hidden = true; document.body.classList.remove('con-lateral'); return;
  }
  l.hidden = false; document.body.classList.add('con-lateral');
  const h = location.hash || '#/';
  const items = menuPorRol();
  const activo = (href) => href === '#/' ? (h === '#/' || h === '#') :
    (h.indexOf(href) === 0 || (href === '#/reportar' && h === '#/mis-reportes' && !items.some((x) => x[0] === '#/mis-reportes')));
  l.innerHTML = '<a class="lat-marca" href="#/"><img src="icon-192.png" alt=""><span>Clínica<br>San José</span></a>' +
    '<nav class="lat-nav">' + items.map(([href, t, ico]) => '<a href="' + href + '" class="' + (activo(href) ? 'activo' : '') + '">' + ico +
      '<span>' + t + '</span>' + (href === '#/notificaciones' && E.noLeidas ? '<b class="lat-cont">' + (E.noLeidas > 99 ? '99+' : E.noLeidas) + '</b>' : '') + '</a>').join('') + '</nav>' +
    '<div class="lat-pie"><button type="button" class="lat-usuario" id="lat-usuario">' + avatar(E.usuario, 's', false) +
    '<span class="lat-nombre">' + esc(nombreSaludo(E.usuario) || E.usuario.nombre) + '<small>' + esc(cargoDe(E.usuario)) + '</small></span>' + ICO.chevron + '</button>' +
    '<div class="credito">Creado por: David Vega y Jaider Landinez</div></div>';
  $('#lat-usuario').addEventListener('click', abrirCuenta);
}

function actualizarContador() {
  const c = $('#contador-notif');
  c.textContent = E.noLeidas > 99 ? '99+' : String(E.noLeidas);
  c.hidden = !E.noLeidas;
  const lc = $('#lateral .lat-cont');
  if (lc || E.noLeidas) pintarLateral();
}

function aplicarResumen(r) {
  E.usuario = r.usuario; E.config = r.config; E.contadores = r.contadores; E.noLeidas = r.noLeidas;
  guardar('usuario', E.usuario); guardar('config', E.config);
  actualizarContador();
}

async function refrescarResumen() {
  if (!E.token) return;
  try { aplicarResumen(await apiFresco('inicio')); } catch (e) { /* silencioso */ }
}

// -------------------------------- rutas --------------------------------
const RUTAS = [
  [/^#\/login$/, vistaLogin],
  [/^#\/?$/, vistaInicio],
  [/^#\/reportar(?:\/(otro))?$/, vistaReportar],
  [/^#\/reportar\/historial$/, vistaHistorialInternas],
  [/^#\/mis-reportes$/, vistaMisReportes],
  [/^#\/administrar(?:\/([a-z-]+))?$/, vistaAdministrar],
  [/^#\/solicitud\/(.+)$/, vistaDetalle],
  [/^#\/notificaciones$/, vistaNotificaciones],
  [/^#\/dashboard(?:\/([a-z]+))?$/, vistaDashboard],
  [/^#\/turnos$/, vistaTurnos],
  [/^#\/turno\/([^/]+)\/(\d+)$/, vistaInspeccion],
  [/^#\/turno\/([^/]+)$/, vistaTurno],
  [/^#\/turnos-historial(?:\/([a-z]+))?$/, vistaHistorialTurnos]
];

const PILA = []; // pantallas visitadas, para el botón Atrás

async function enrutar() {
  cerrarModal();
  document.body.classList.remove('en-login', 'en-inicio', 'en-pagina', 'en-historial');
  const h = location.hash || '#/';
  if (PILA[PILA.length - 1] !== h) {
    if (PILA[PILA.length - 2] === h) PILA.pop(); else PILA.push(h);
  }
  if (!E.token && h !== '#/login') {
    if (/^#\/(solicitud|turno)\//.test(h)) guardar('despuesLogin', h);
    location.replace('#/login');
    return;
  }
  if (E.token && h === '#/login') { location.replace('#/'); return; }
  pintarLateral();
  for (const [patron, vista] of RUTAS) {
    const m = h.match(patron);
    if (m) {
      try { await vista(...m.slice(1).map((x) => (x ? decodeURIComponent(x) : undefined))); } catch (e) {
        pintar('<div class="error-caja"><p>' + esc(e.message) + '</p><button class="btn btn-pri" id="reintentar">Reintentar</button></div>');
        $('#reintentar').addEventListener('click', enrutar);
      }
      return;
    }
  }
  location.replace('#/');
}

// -------------------------------- login --------------------------------
const SVG_USUARIO = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const SVG_CANDADO = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="15.5" r="1.4" fill="currentColor"/></svg>';
const SVG_OJO = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const SVG_OJO_NO = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M2 12s3.6-7 10-7c2 0 3.7.7 5.1 1.6M22 12s-3.6 7-10 7c-2 0-3.7-.7-5.1-1.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 21L21 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const SVG_ENTRAR = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l4-4-4-4M14 12H3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

async function vistaLogin() {
  $('#barra').hidden = true;
  document.body.classList.add('en-login');
  pintar(
    '<div class="login-escena" aria-hidden="true">' +
    '<div class="login-foto"></div>' +
    '<svg class="login-curva curva-arriba" viewBox="0 0 600 300" preserveAspectRatio="none"><path d="M0 0H600C430 30 250 90 120 190 70 228 30 262 0 300Z" fill="#00335a"/><path d="M0 300C40 240 120 170 260 110 360 66 470 36 600 20" fill="none" stroke="#2f74d0" stroke-opacity=".55" stroke-width="10"/></svg>' +
    '<svg class="login-curva curva-abajo" viewBox="0 0 600 300" preserveAspectRatio="none"><path d="M600 300H0C170 280 350 220 480 120 530 82 570 40 600 0Z" fill="#00335a"/><path d="M600 0C560 60 480 130 340 190 240 232 130 262 0 280" fill="none" stroke="#2f74d0" stroke-opacity=".55" stroke-width="10"/></svg>' +
    '<svg class="login-cruz cruz-1" viewBox="0 0 100 100"><path d="M36 6h28v30h30v28H64v30H36V64H6V36h30z" fill="none" stroke="#9ab8e0" stroke-width="3" stroke-linejoin="round"/></svg>' +
    '<svg class="login-cruz cruz-2" viewBox="0 0 100 100"><path d="M36 6h28v30h30v28H64v30H36V64H6V36h30z" fill="#cddcf2"/></svg>' +
    '</div>' +
    '<div class="login">' +
    '<img src="icon-512.png" alt="Clínica San José de Cúcuta" class="login-logo">' +
    '<h1>' + esc(CFG.NOMBRE_APP || 'Solicitudes') + '</h1>' +
    '<p class="login-clinica">' + esc(CFG.NOMBRE_CLINICA || '') + '</p>' +
    '<div class="login-divisor"><svg viewBox="0 0 40 20" width="32" height="16" aria-hidden="true"><path d="M0 10h11l3-7 5 14 4-10 3 3h14" fill="none" stroke="#00436e" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg></div>' +
    '<form id="form-login" class="login-tarjeta" autocomplete="on">' +
    '<div class="login-campo"><span class="login-icono">' + SVG_USUARIO + '</span><label>Usuario<input name="usuario" autocomplete="username" autocapitalize="none" required placeholder="Ej: urgencias"></label></div>' +
    '<div class="login-campo"><span class="login-icono">' + SVG_CANDADO + '</span><label>PIN<span class="con-ojo"><input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required placeholder="Ingrese su PIN">' +
    '<button type="button" class="ver-pin" aria-label="Mostrar PIN">' + SVG_OJO_NO + '</button></span></label></div>' +
    '<button class="btn btn-pri btn-ancho btn-entrar" type="submit">' + SVG_ENTRAR + 'Entrar</button>' +
    '</form>' +
    '<div class="login-divisor info"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="#00436e" stroke-width="1.6"/><path d="M12 11v6M12 7.5v.5" stroke="#00436e" stroke-width="2" stroke-linecap="round"/></svg></div>' +
    '<p class="login-ayuda">¿No tiene usuario? Pídalo al líder de Mantenimiento e Infraestructura, Sistemas o Equipos Biomédicos.</p>' +
    '<p class="credito credito-login">Creado por: David Vega y Jaider Landinez</p>' +
    '</div>');
  const verPin = $('.ver-pin');
  verPin.addEventListener('click', () => {
    const campo = $('#form-login').pin;
    const mostrar = campo.type === 'password';
    campo.type = mostrar ? 'text' : 'password';
    verPin.innerHTML = mostrar ? SVG_OJO : SVG_OJO_NO;
    verPin.setAttribute('aria-label', mostrar ? 'Ocultar PIN' : 'Mostrar PIN');
  });
  $('#form-login').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    await conBoton($('button[type=submit]', f), 'Entrando…', async () => {
      try {
        const r = await api('login', { usuario: f.usuario.value, pin: f.pin.value });
        E.token = r.token; E.usuario = r.usuario; E.config = r.config;
        guardar('token', E.token); guardar('usuario', E.usuario); guardar('config', E.config);
        if (estadoPush() === 'activo' || (window.Notification && Notification.permission === 'granted')) activarPush(true);
        const destino = leer('despuesLogin'); borrar('despuesLogin');
        location.hash = destino || '#/';
      } catch (e) { mostrarError(e.message); }
    });
  });
}

function cerrarSesionLocal() {
  E.token = null; E.usuario = null; E.noLeidas = 0;
  borrar('token'); borrar('usuario');
  limpiarCacheApi();
  actualizarContador();
  location.hash = '#/login';
}

async function cerrarSesion() {
  const tokenPush = leer('tokenPush');
  try { await api('cerrarSesion', { tokenPush }); } catch (e) { /* igual se cierra */ }
  borrar('tokenPush');
  cerrarSesionLocal();
}

// -------------------------------- inicio --------------------------------
/** Nombre completo de la persona; vacío si en "Nombre" quedó un cargo (ej. "Líder de Sistemas"). */
function nombreSaludo(u) {
  if (!u || u.rol === 'Área') return '';
  const n = String(u.nombre || '').trim();
  if (!n || /^(l[ií]der|t[eé]cnico|auxiliar|admin|coordinador|jefe)\b/i.test(n)) return '';
  return n.replace(/\s+/g, ' ');
}

function textoNotif() {
  const st = estadoPush();
  const t = {
    activo: ['Notificaciones activas', 'Recibes alertas en tiempo real cuando una actividad es asignada o cambia de estado.', 'Gestionar notificaciones'],
    inactivo: ['Activar notificaciones', 'Recibe alertas en tiempo real cuando una actividad sea asignada o se actualice su estado.', 'Activar notificaciones'],
    bloqueado: ['Notificaciones bloqueadas', 'Actívelas en los ajustes del navegador (ícono del candado junto a la dirección) y vuelva a intentar.', 'Gestionar notificaciones'],
    'ios-instalar': ['Instale la app para recibir alertas', 'En Safari toque Compartir y luego "Agregar a inicio". Abra la app desde el ícono e inicie sesión.', 'Ver cómo'],
    'no-soportado': ['Notificaciones no disponibles', 'Este navegador no admite notificaciones. En Android use Google Chrome.', 'Gestionar notificaciones']
  }[st];
  return { st, titulo: t[0], texto: t[1], boton: t[2] };
}

/** Encabezado del inicio con la foto de la clínica, el saludo y la foto de perfil. */
function heroInicio(u, c) {
  const nombre = nombreSaludo(u);
  const hoy = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
  const oscuro = false; // el Admin usa el mismo encabezado claro de los líderes
  let desc, cifras = [];
  if (u.rol === 'Área') desc = 'Reporta daños o necesidades y da seguimiento a las solicitudes de tu área.';
  else if (esAdmin()) desc = 'Panel de gestión y seguimiento de solicitudes';
  else if (esLider()) desc = 'Asigna y da seguimiento a las actividades de ' + u.modulo + '.';
  else desc = 'Gestiona tus actividades y mantente informado sobre las solicitudes de la clínica.';
  if (esAdmin()) cifras = [[c.abiertos, 'Mis reportes en trámite', ICO.reportar, '#/mis-reportes']];
  else if (esLider()) cifras = [[c.pendientes, 'Por asignar', ICO.actividades, '#/administrar/por-asignar'], [c.enCurso, 'En curso', ICO.reloj, '#/administrar/en-curso'], [c.porConfirmar, 'Por confirmar', ICO.confirmar, '#/administrar/por-confirmar']];
  else if (esPersonal() && !esAdmin()) cifras = [[c.activas, 'Por hacer', ICO.actividades, '#/administrar'], [c.abiertos, 'En trámite', ICO.reloj, '#/mis-reportes']];
  const cifrasHtml = cifras.map(([n, t, ico, href]) => '<a class="cifra" href="' + href + '"><span class="cifra-ico">' + ico + '</span>' +
    '<span class="cifra-txt"><strong>' + (n || 0) + '</strong>' + esc(t) + '</span><span class="cifra-ir">' + ICO.flecha + '</span></a>').join('');
  return '<section class="hero2 ' + (oscuro ? 'hero-oscuro' : 'hero-claro') + (esAdmin() ? ' rol-admin' : esLider() ? ' rol-lider' : '') + '">' +
    '<div class="hero2-foto"></div><span class="nv-nieve" aria-hidden="true"></span>' +
    '<div class="hero2-int">' +
    '<div class="hero2-texto">' +
    '<div class="hero2-fecha">' + esc(hoy.charAt(0).toUpperCase() + hoy.slice(1)) + '</div>' +
    '<div class="hero2-saludo">' + avatar(u, 'xl', true) +
    '<div class="hero2-nombre"><h1 class="' + (nombre.length > 24 ? 'largo' : '') + '"><span class="hola">Hola' + (nombre ? ',' : '') + '</span>' + (nombre ? '<span class="nom">' + esc(nombre) + '</span>' : '') + '</h1>' +
    '<div class="hero2-cargo">' + esc(cargoDe(u)) + '</div></div></div>' +
    '<p class="hero2-desc">' + esc(desc) + '</p><span class="hero2-linea"></span>' +
    (oscuro ? '<a class="cifra-vidrio" href="#/reportar"><span class="cifra-ico">' + ICO.reportar + '</span><span class="cifra-txt"><strong>' + (c.abiertos || 0) +
      '</strong>Mis reportes en trámite</span></a>' : '') +
    '</div>' +
    (cifrasHtml ? '<div class="hero2-cifras">' + cifrasHtml + '</div>' : '') +
    '</div></section>';
}

function tarjetaGrande(ilu, titulo, texto, boton, destino, clase) {
  const esLink = destino.charAt(0) === '#';
  return '<div class="tg ' + (clase || '') + '"><div class="tg-ilu">' + ilu + '</div><div class="tg-cuerpo"><h2>' + esc(titulo) + '</h2><p>' + esc(texto) + '</p>' +
    (esLink ? '<a class="btn btn-pri tg-btn" href="' + destino + '">' : '<button type="button" class="btn ' + (clase === 'tg-notif' ? 'btn-borde' : 'btn-pri') + ' tg-btn" id="' + destino + '">') +
    esc(boton) + ICO.flecha + (esLink ? '</a>' : '</button>') + '</div></div>';
}
function filaOpcion(ilu, titulo, texto, destino, clase) {
  const esLink = destino.charAt(0) === '#';
  return (esLink ? '<a class="fila-op ' + (clase || '') + '" href="' + destino + '">' : '<button type="button" class="fila-op ' + (clase || '') + '" id="' + destino + '">') +
    '<span class="fila-ilu">' + ilu + '</span><span class="fila-txt"><strong>' + esc(titulo) + '</strong><span>' + esc(texto) + '</span></span>' +
    '<span class="fila-ir">' + ICO.flecha + '</span>' + (esLink ? '</a>' : '</button>');
}

async function vistaInicio() {
  ponerBarra(CFG.NOMBRE_APP || 'Solicitudes', false);
  document.body.classList.add('en-inicio');
  if (!E.usuario) cargando();
  try { aplicarResumen(await apiRapido('inicio')); } catch (e) { if (!E.usuario) throw e; }
  const u = E.usuario;
  if (!u) throw new Error('No se pudo cargar su información. Revise la conexión.');
  const c = E.contadores || {};
  const n = textoNotif();
  let html = heroInicio(u, c);
  if (E.instalador) html += '<div class="aviso aviso-accion"><div><strong>Instale la app</strong><br><span class="suave">Queda con su ícono en la pantalla de inicio.</span></div><button class="btn btn-sec" id="btn-instalar">Instalar</button></div>';
  if (esAdmin()) {
    html += '<div class="filas-op">' +
      filaOpcion(ILU.campana, n.titulo, n.texto, 'btn-notif', 'fila-notif') +
      filaOpcion(ILU.historial, 'Historial', 'Consulta el historial de solicitudes, la efectividad de cada módulo y descarga los PDF.', '#/dashboard') +
      filaOpcion(ILU.turno, 'Turnos de mantenimiento', 'Revisa las rondas de equipos de cada turno y descárgalas en PDF.', '#/turnos-historial') +
      filaOpcion(ILU.reportar, 'Reportar actividades', 'Informa un daño o una necesidad a Mantenimiento e infraestructura, Sistemas o Equipos Biomédicos.', '#/reportar') +
      '</div>';
  } else if (u.rol === 'Área') {
    html += '<div class="tg-grid">' +
      tarjetaGrande(ILU.campana, n.titulo, n.texto, n.boton, 'btn-notif', 'tg-notif') +
      tarjetaGrande(ILU.reportar, 'Reportar actividades', 'Informa un daño o una necesidad a Mantenimiento e infraestructura, Sistemas o Equipos Biomédicos y sigue su estado.', 'Reportar aquí', '#/reportar', 'tg-acento') +
      '</div>';
  } else {
    html += '<div class="tg-grid">' +
      tarjetaGrande(ILU.administrar, 'Administrar actividades', esLider() ? 'Asigna, sigue y confirma las actividades de ' + u.modulo + '.' : 'Consulta tus actividades asignadas y da seguimiento a su estado.',
        esLider() ? 'Ver actividades' : 'Ver mis actividades', '#/administrar') +
      (!haceInternas() ? tarjetaGrande(ILU.herramienta, 'Reportar actividades', 'Informa un daño o una necesidad a cualquier módulo de la clínica.', 'Reportar aquí', '#/reportar', 'tg-acento')
        : esLider() ? tarjetaGrande(ILU.herramienta, 'Nueva actividad', 'Crea una actividad interna y asígnala directamente a un técnico: área, piso y ubicación.', 'Crear actividad', '#/reportar', 'tg-acento')
          : tarjetaGrande(ILU.herramienta, 'Actividad externa', 'Registra una actividad que te salió en el momento. Queda a tu nombre, en curso, y el líder recibe un aviso.', 'Registrar actividad', '#/reportar', 'tg-acento')) +
      (esTecnicoTurnos() ? tarjetaGrande(ILU.turno, 'Reporte turno mantenimiento', 'Haz la ronda de equipos de tu turno: mañana, tarde o noche, con foto de cada equipo.', 'Ir al reporte', '#/turnos', 'tg-turno') : '') +
      (esLider() ? tarjetaGrande(ILU.historial, 'Dashboard de ' + u.modulo, 'Efectividad, tiempos, técnicos, áreas y fallas más reportadas de tu módulo.', 'Ver dashboard', '#/dashboard') : '') +
      (veTurnos() ? tarjetaGrande(ILU.turno, 'Turnos de mantenimiento', 'Historial de las rondas de cada turno, con fotos y novedades. Descárgalo en PDF.', 'Ver turnos', '#/turnos-historial', 'tg-acento') : '') +
      '</div>' + tarjetaGrande(ILU.campana, n.titulo, n.texto, n.boton, 'btn-notif', 'tg-notif tg-ancha');
  }
  html += '<p class="credito credito-pagina">Creado por: David Vega y Jaider Landinez</p>';
  pintar(html);
  conectarAvatar();
  const bn = $('#btn-notif');
  if (bn) bn.addEventListener('click', () => {
    if (n.st === 'inactivo') conBoton(bn, 'Activando…', () => activarPush(false)); else abrirCuenta();
  });
  const i = $('#btn-instalar');
  if (i) i.addEventListener('click', async () => { E.instalador.prompt(); await E.instalador.userChoice; E.instalador = null; enrutar(); });
}

// ------------------------------ reportar ------------------------------
function pestanasReportar(activa) {
  const tabs = [{ id: 'nuevo', texto: haceInternas() ? textoReportar() : 'Nuevo reporte', href: '#/reportar' }];
  if (haceInternas() && esLider()) tabs.push({ id: 'historial', texto: 'Historial', href: '#/reportar/historial' });
  if (haceInternas()) tabs.push({ id: 'otro', texto: 'A otro módulo', href: '#/reportar/otro' });
  tabs.push({ id: 'mios', texto: 'Mis reportes', href: '#/mis-reportes' });
  return pestanas(tabs, activa);
}

/**
 * Formulario de reporte. Tres formas:
 *  - normal (áreas, Admin y líderes/técnicos de Sistemas y Biomédicos): a quién va dirigido + falla + lugar;
 *  - interna (líder de mantenimiento): técnico al que se asigna + falla + área, piso y ubicación;
 *  - externa (técnico de mantenimiento): una actividad que le salió en el momento, queda a su nombre en curso;
 *  - "otro" (líder o técnico de mantenimiento): reporte normal a Sistemas o Equipos Biomédicos.
 */
async function vistaReportar(modo) {
  const interna = haceInternas() && modo !== 'otro';
  const lider = esLider();
  ponerBarra(interna ? textoReportar() : 'Reportar actividades', true);
  if (!E.config || !E.config.torres) await refrescarResumen();
  const cfg = E.config;
  const miModulo = E.usuario.modulo;
  const modulos = haceInternas() ? cfg.modulos.filter((m) => m !== miModulo) : cfg.modulos;
  let html = pestanasReportar(interna || !haceInternas() ? 'nuevo' : 'otro');
  if (interna) {
    html += '<div class="aviso-interna">' + ICO.mia + '<div><strong>' + (lider ? 'Actividad interna de ' + esc(miModulo) : 'Actividad externa') + '</strong><br>' +
      (lider ? 'Se asigna de una vez al técnico que elija. Solo la ven usted, el técnico y gerencia.'
        : 'Para lo que le salió en el momento. Queda a su nombre, en curso, y el líder recibe un aviso. Termínela con foto como las demás.') + '</div></div>';
  } else if (haceInternas()) {
    html += '<p class="suave">Para reportar algo a otro módulo de la clínica.</p>';
  }
  html += '<form id="form-reporte" class="formulario" novalidate>';
  if (interna && lider) html += '<label>¿A quién le asigna la actividad?<select name="tecnico" required><option value="" disabled selected hidden>Cargando técnicos…</option></select></label>';
  if (!interna) {
    html += '<div class="campo"><span class="etiqueta">¿A quién va dirigido?</span><div class="modulos">' +
      modulos.map((m) => '<label class="modulo-op"><input type="radio" name="modulo" value="' + esc(m) + '" required><span>' + esc(m) + '</span></label>').join('') +
      '</div></div>';
  }
  html += '<label>Falla en<select name="tipo" required' + (interna ? '' : ' disabled') + '><option value="">Primero elija a quién va dirigido</option></select></label>' +
    '<label id="campo-detalle" hidden><span id="etiqueta-detalle"></span><select name="detalle"></select></label>' +
    '<label id="campo-otro" class="campo-otro" hidden><span class="otro-titulo">Equipo, infraestructura o mobiliario afectado</span>' +
    '<span class="otro-ayuda">Describa el elemento afectado brevemente con sus palabras. De no tener nada que añadir, puede saltarse esta pregunta.</span>' +
    '<input name="elemento" maxlength="200" placeholder="Tu respuesta"></label>' +
    '<div class="campo"><span class="etiqueta">' + (interna ? 'Torre' : 'Ubicación del servicio') + '</span><div class="modulos torres">' +
    cfg.torres.map((t) => '<label class="modulo-op"><input type="radio" name="torre" value="' + esc(t) + '" required><span>' + esc(t) + '</span></label>').join('') +
    '</div></div>' +
    '<label id="campo-servicio" hidden><span id="etiqueta-servicio">Servicio</span><select name="servicio" required></select></label>' +
    '<div class="fila2"><label>Piso<select name="piso" required><option value="" disabled selected hidden>Elija</option>' +
    cfg.pisos.map((p) => '<option>' + esc(p) + '</option>').join('') + '</select></label>' +
    '<label>Ubicación exacta<input name="ubicacion" required maxlength="120" placeholder="Ej: Habitación 304"></label></div>' +
    '<label>Descripción<textarea name="descripcion" rows="4" required maxlength="1500" placeholder="' + (interna ? '¿Qué hay que hacer?' : '¿Qué pasa? Sea lo más claro posible.') + '"></textarea></label>' +
    '<div class="campo"><span class="etiqueta">Prioridad</span><div class="prioridades">' +
    cfg.prioridades.map((p) => '<label class="prio-op ' + (CLASE_PRIORIDAD[p] || '') + '"><input type="radio" name="prioridad" value="' + esc(p) + '"' + (p === 'Media' || p === 'Normal' ? ' checked' : '') + '><span>' + esc(p === 'Urgente' ? 'Urgente (afecta pacientes)' : p) + '</span></label>').join('') +
    '</div></div>';
  if (!interna) html += '<label>Nombre de quien reporta<input name="reportadoPor" required maxlength="80" value="' + esc(leer('ultimoNombre') || '') + '" placeholder="Su nombre"></label>';
  html += campoFoto('foto', 'Fotos (opcional, hasta 3)') +
    '<button class="btn btn-pri btn-ancho" type="submit">' + (!interna ? 'Enviar reporte' : lider ? 'Crear y asignar' : 'Registrar actividad') + '</button>' +
    '</form>';
  pintar(html);

  const f = $('#form-reporte');
  // "Falla en" → lista con el nombre de la falla → si es "Otro", el campo para describir el elemento afectado
  const detalles = cfg.detalles || {};
  const moduloElegido = () => interna ? miModulo : (($('input[name=modulo]:checked', f) || {}).value || '');
  const mostrarOtro = () => {
    const otro = f.tipo.value === 'Otro' || f.detalle.value === 'Otro';
    $('#campo-otro').hidden = !otro;
    if (!otro) f.elemento.value = '';
  };
  const llenarTipos = (modulo) => {
    const tipos = (cfg.tipos[modulo] || []).slice();
    if (tipos.indexOf('Otro') < 0) tipos.push('Otro');
    f.tipo.disabled = false;
    f.tipo.innerHTML = '<option value="" disabled selected hidden>Elija una opción</option>' + tipos.map((t) => '<option>' + esc(t) + '</option>').join('');
    $('#campo-detalle').hidden = true; f.detalle.innerHTML = '';
    mostrarOtro();
  };
  if (interna) llenarTipos(miModulo);
  $$('input[name=modulo]', f).forEach((r) => r.addEventListener('change', () => llenarTipos(r.value)));
  f.tipo.addEventListener('change', () => {
    const ops = ((detalles[moduloElegido()] || {})[f.tipo.value]) || [];
    $('#campo-detalle').hidden = !ops.length;
    $('#etiqueta-detalle').textContent = f.tipo.value; // la lista se titula con la falla elegida
    f.detalle.innerHTML = ops.length ? '<option value="" disabled selected hidden>Elija una opción</option>' + ops.concat(['Otro']).map((t) => '<option>' + esc(t) + '</option>').join('') : '';
    mostrarOtro();
  });
  f.detalle.addEventListener('change', mostrarOtro);
  $$('input[name=torre]', f).forEach((r) => r.addEventListener('change', () => {
    const servicios = (cfg.servicios || {})[r.value] || [];
    $('#campo-servicio').hidden = false;
    $('#etiqueta-servicio').textContent = (interna ? 'Área ' : 'Servicio ') + r.value.split(',')[0];
    f.servicio.innerHTML = '<option value="" disabled selected hidden>' + (interna ? 'Elija el área' : 'Elija el servicio') + '</option>' + servicios.map((x) => '<option>' + esc(x) + '</option>').join('');
    f.ubicacion.placeholder = 'Ej: Habitación 304';
  }));
  f.servicio.addEventListener('change', () => {
    f.ubicacion.placeholder = /no está en la lista/i.test(f.servicio.value) ? 'Escriba el servicio y el lugar exacto' : 'Ej: Habitación 304';
  });
  if (interna && lider) {
    apiRapido('tecnicos', { modulo: miModulo }).then((lista) => {
      f.tecnico.innerHTML = '<option value="" disabled selected hidden>Elija el técnico</option>' +
        lista.map((t) => '<option value="' + esc(t.usuario) + '">' + esc(t.nombre) + '</option>').join('');
    }).catch((e) => mostrarError(e.message));
  }
  conectarFoto(f, 'foto');
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const torreSel = $('input[name=torre]:checked', f);
    const datos = {
      modulo: moduloElegido(), tipo: f.tipo.value, detalle: f.detalle.value, elemento: f.elemento.value.trim(), torre: torreSel ? torreSel.value : '', servicio: f.servicio.value,
      piso: f.piso.value, ubicacion: f.ubicacion.value, descripcion: f.descripcion.value, prioridad: f.prioridad.value
    };
    if (interna && lider) datos.tecnico = f.tecnico.value;
    if (!interna) datos.reportadoPor = f.reportadoPor.value;
    const faltan = [];
    if (interna && lider && !datos.tecnico) faltan.push('el técnico');
    if (!datos.modulo) faltan.push('a quién va dirigido');
    if (!datos.tipo) faltan.push('en qué es la falla');
    else if (!$('#campo-detalle').hidden && !datos.detalle) faltan.push('la opción de ' + datos.tipo);
    if (!datos.torre) faltan.push(interna ? 'la torre' : 'la ubicación del servicio');
    else if (!datos.servicio) faltan.push(interna ? 'el área' : 'el servicio');
    if (!datos.piso) faltan.push('el piso');
    if (!datos.ubicacion.trim()) faltan.push('la ubicación');
    if (!datos.descripcion.trim()) faltan.push('la descripción');
    if (!interna && !datos.reportadoPor.trim()) faltan.push('su nombre');
    if (faltan.length) { mostrarError('Falta: ' + faltan.join(', ')); return; }
    await conBoton($('button[type=submit]', f), 'Enviando…', async () => {
      try {
        datos.fotos = await fotosDe(f, 'foto');
        if (interna) {
          const r = await api('crearInterna', datos);
          toast(lider ? 'Actividad ' + r.id + ' creada y asignada. El técnico fue notificado.' : 'Actividad ' + r.id + ' registrada a su nombre. El líder fue notificado.');
          refrescarResumen();
          location.hash = '#/solicitud/' + encodeURIComponent(r.id);
          return;
        }
        const r = await api('crearSolicitud', datos);
        guardar('ultimoNombre', datos.reportadoPor.trim());
        toast('Reporte ' + r.id + ' enviado. El líder de ' + datos.modulo + ' ya fue notificado.');
        location.hash = '#/mis-reportes';
      } catch (e) { mostrarError(e.message); }
    });
  });
}

/** Historial de las actividades internas del módulo (las que crea el líder y las externas de los técnicos), con PDF. */
async function vistaHistorialInternas() {
  if (!(haceInternas() && esLider())) { location.replace('#/reportar'); return; }
  ponerBarra('Nueva actividad', true);
  document.body.classList.add('en-historial');
  cargando();
  const lista = (await apiRapido('panelModulo', {})).filter((s) => s.origen === 'Interna');
  const cuenta = (f) => lista.filter(f).length;
  pintar(pestanasReportar('historial') +
    '<p class="suave">Todas las actividades internas de ' + esc(E.usuario.modulo) + ': las que usted crea y asigna y las externas que registran los técnicos.</p>' +
    '<section class="kpis">' + kpi('Actividades', lista.length, '') +
    kpi('En curso', cuenta((s) => s.estado === 'Asignada' || s.estado === 'En proceso'), cuenta((s) => s.estado === 'Por confirmar') + ' por confirmar') +
    kpi('En pausa', cuenta((s) => s.estado === 'En pausa'), '') + kpi('Cerradas', cuenta((s) => s.estado === 'Cerrada'), '') + '</section>' +
    botonPdf().replace('Descargar historial en PDF', 'Descargar actividades internas en PDF') +
    '<label class="buscador buscador-internas">' + ICO.buscar + '<input type="search" id="buscar-act" placeholder="Buscar actividad…" autocomplete="off"></label>' +
    '<div id="lista-act" class="lista-act"></div>');
  $('#btn-pdf').addEventListener('click', () => abrirDescargaPdf({ internas: true }));
  montarLista(lista, { vacio: 'Todavía no hay actividades internas.' });
}

async function vistaMisReportes() {
  ponerBarra('Reportar actividades', true);
  cargando();
  const lista = await apiRapido('misReportes');
  const abiertos = lista.filter((s) => ESTADOS_ABIERTOS.indexOf(s.estado) >= 0);
  const cerrados = lista.filter((s) => ESTADOS_ABIERTOS.indexOf(s.estado) < 0);
  let html = pestanasReportar('mios');
  if (!lista.length) html += vacio('Todavía no hay reportes de esta cuenta.');
  if (abiertos.length) html += '<h3 class="subtitulo">En trámite</h3><div class="lista-act">' + abiertos.map((s) => tarjeta(s, { mostrarArea: false })).join('') + '</div>';
  if (cerrados.length) html += '<h3 class="subtitulo">Cerrados</h3><div class="lista-act">' + cerrados.slice(0, 40).map((s) => tarjeta(s, { mostrarArea: false })).join('') + '</div>';
  pintar(html);
}

// ----------------------------- administrar -----------------------------
const POR_PAGINA = 8;

function cabeceraPagina(icono, titulo, desc) {
  return '<section class="cab-pag"><div class="cab-foto"></div><span class="nv-nieve" aria-hidden="true"></span><div class="cab-int"><div class="cab-icono">' + icono + '</div>' +
    '<div><h1>' + esc(titulo) + '</h1><p>' + esc(desc) + '</p></div></div></section>';
}

function pestanasAct(lista, activa) {
  return '<nav class="pest-act">' + lista.map((p) => '<a href="' + p.href + '" class="' + (p.id === activa ? 'activa' : '') + '">' + p.ico +
    '<span>' + esc(p.texto) + '</span>' + (p.n !== undefined ? '<b>' + p.n + '</b>' : '') + '</a>').join('') + '</nav>';
}

function sinTildes(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

/** Pinta la lista filtrada por la búsqueda, con paginación. */
function pintarListaAct() {
  const L = E.lista;
  const q = sinTildes(L.q).trim();
  const filtrada = !q ? L.datos : L.datos.filter((x) => sinTildes([x.id, x.tipo, x.area, x.modulo, x.servicio, x.ubicacion, x.tecnicoNombre, x.reportadoPor, x.prioridad, x.estado].join(' ')).indexOf(q) >= 0);
  const paginas = Math.max(1, Math.ceil(filtrada.length / POR_PAGINA));
  if (L.pagina > paginas) L.pagina = paginas;
  const desde = (L.pagina - 1) * POR_PAGINA;
  const visibles = filtrada.slice(desde, desde + POR_PAGINA);
  const caja = $('#lista-act');
  if (!caja) return;
  caja.innerHTML = (visibles.map((x) => tarjeta(x, { asignar: L.conAsignar })).join('') || vacio(q ? 'No hay actividades que coincidan con la búsqueda.' : L.vacio)) +
    (filtrada.length ? '<div class="paginacion"><span>Mostrando ' + (desde + 1) + '–' + (desde + visibles.length) + ' de ' + filtrada.length + ' actividades</span>' +
      '<div class="pag-botones"><button type="button" data-p="' + (L.pagina - 1) + '"' + (L.pagina <= 1 ? ' disabled' : '') + ' aria-label="Anterior">' + ICO.izquierda + '</button>' +
      Array.from({ length: paginas }, (_, i) => i + 1).filter((n) => paginas <= 7 || Math.abs(n - L.pagina) <= 2 || n === 1 || n === paginas)
        .map((n) => '<button type="button" data-p="' + n + '" class="' + (n === L.pagina ? 'activa' : '') + '">' + n + '</button>').join('') +
      '<button type="button" data-p="' + (L.pagina + 1) + '"' + (L.pagina >= paginas ? ' disabled' : '') + ' aria-label="Siguiente">' + ICO.derecha + '</button></div></div>' : '');
  $$('.paginacion button', caja).forEach((b) => b.addEventListener('click', () => { L.pagina = Number(b.dataset.p); pintarListaAct(); $('#lista-act').scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
  $$('.btn-asignar', caja).forEach((b) => b.addEventListener('click', () => abrirAsignar(L.datos.find((x) => x.id === b.dataset.id))));
}

function montarLista(datos, opciones) {
  E.lista = Object.assign({ datos, q: '', pagina: 1 }, opciones);
  const b = $('#buscar-act');
  if (b) b.addEventListener('input', () => { E.lista.q = b.value; E.lista.pagina = 1; pintarListaAct(); });
  pintarListaAct();
}

/** Asignación rápida desde la lista (misma acción "asignar" del detalle). */
async function abrirAsignar(sol) {
  if (!sol) return;
  const m = abrirModal('<h3>Asignar ' + esc(sol.id) + '</h3><p class="suave">' + esc(sol.tipo) + ' · ' + esc(sol.area) + ' · Piso ' + esc(sol.piso) + ' · ' + esc(sol.ubicacion) + '</p>' +
    '<label>Personal de ' + esc(sol.modulo) + '<select id="asig-tecnico"><option value="">Cargando…</option></select></label>' +
    '<div class="modal-botones"><button type="button" class="btn btn-sec" id="modal-no">Cancelar</button><button type="button" class="btn btn-pri" id="asig-si">Asignar</button></div>');
  $('#modal-no', m).addEventListener('click', cerrarModal);
  try {
    const lista = await apiRapido('tecnicos', { modulo: sol.modulo });
    $('#asig-tecnico', m).innerHTML = '<option value="" disabled selected hidden>Elija una persona</option>' + lista.map((t) =>
      '<option value="' + esc(t.usuario) + '">' + esc(t.nombre) + (t.rol === 'Líder' ? ' (líder)' : '') + '</option>').join('');
  } catch (e) { mostrarError(e.message); }
  const b = $('#asig-si', m);
  b.addEventListener('click', () => conBoton(b, 'Asignando…', async () => {
    const t = $('#asig-tecnico', m).value;
    if (!t) { mostrarError('Elija a quién asignar'); return; }
    try {
      await api('asignar', { id: sol.id, tecnico: t });
      cerrarModal(); toast('Asignada. El técnico fue notificado.'); refrescarResumen(); enrutar();
    } catch (e) { mostrarError(e.message); }
  }));
}

async function vistaAdministrar(pestana) {
  if (!esPersonal() || esAdmin()) { location.replace('#/'); return; }
  ponerBarra('Administrar actividades', true);
  document.body.classList.add('en-pagina');
  cargando();
  const u = E.usuario;
  const buscador = '<label class="buscador">' + ICO.buscar + '<input type="search" id="buscar-act" placeholder="Buscar actividad…" autocomplete="off"></label>';
  if (!esLider()) {
    const lista = await apiRapido('misActividades');
    const activas = lista.filter((s) => s.estado === 'Asignada' || s.estado === 'En proceso').sort(porPrioridad);
    const pausadas = lista.filter((s) => s.estado === 'En pausa').sort(porPrioridad);
    const otras = lista.filter((s) => ['Asignada', 'En proceso', 'En pausa'].indexOf(s.estado) < 0);
    const p = ['terminadas', 'en-pausa'].indexOf(pestana) >= 0 ? pestana : 'activas';
    pintar(cabeceraPagina(ILU.administrar, 'Administrar actividades', 'Consulta tus actividades asignadas: inícialas y termínalas con evidencia.') +
      '<div class="barra-act">' + pestanasAct([
        { id: 'activas', texto: 'Por hacer', href: '#/administrar/activas', n: activas.length, ico: ICO.play },
        { id: 'en-pausa', texto: 'En pausa', href: '#/administrar/en-pausa', n: pausadas.length, ico: ICO.pausa },
        { id: 'terminadas', texto: 'Terminadas', href: '#/administrar/terminadas', ico: ICO.pasado }
      ], p) + buscador + '</div><div id="lista-act" class="lista-act"></div>');
    montarLista(p === 'activas' ? activas : p === 'en-pausa' ? pausadas : otras, {
      vacio: p === 'activas' ? 'No tiene actividades pendientes.' : p === 'en-pausa' ? 'No tiene actividades en pausa.' : 'Aún no ha terminado actividades.' });
    return;
  }
  const [lista, mias] = await Promise.all([apiRapido('panelModulo', {}), apiRapido('misActividades')]);
  const grupos = {
    'por-asignar': lista.filter((s) => s.estado === 'Pendiente' || s.estado === 'Reabierta').sort(porPrioridad),
    'en-curso': lista.filter((s) => s.estado === 'Asignada' || s.estado === 'En proceso'),
    'en-pausa': lista.filter((s) => s.estado === 'En pausa').sort(porPrioridad),
    'por-confirmar': lista.filter((s) => s.estado === 'Por confirmar'),
    'historial': lista.filter((s) => s.estado === 'Cerrada' || s.estado === 'Cancelada'),
    'mias': mias.filter((s) => s.estado === 'Asignada' || s.estado === 'En proceso' || s.estado === 'En pausa')
  };
  const p = grupos[pestana] ? pestana : 'por-asignar';
  const tabs = [
    { id: 'por-asignar', texto: 'Por asignar', href: '#/administrar/por-asignar', n: grupos['por-asignar'].length, ico: ICO.actividades },
    { id: 'en-curso', texto: 'En curso', href: '#/administrar/en-curso', n: grupos['en-curso'].length, ico: ICO.play },
    { id: 'en-pausa', texto: 'En pausa', href: '#/administrar/en-pausa', n: grupos['en-pausa'].length, ico: ICO.pausa },
    { id: 'por-confirmar', texto: 'Por confirmar', href: '#/administrar/por-confirmar', n: grupos['por-confirmar'].length, ico: ICO.confirmar },
    { id: 'historial', texto: 'Historial', href: '#/administrar/historial', ico: ICO.pasado }
  ];
  if (grupos.mias.length || p === 'mias') tabs.push({ id: 'mias', texto: 'Mías', href: '#/administrar/mias', n: grupos.mias.length, ico: ICO.mia });
  const textosVacios = {
    'por-asignar': 'No hay solicitudes por asignar.', 'en-curso': 'No hay actividades en curso.', 'en-pausa': 'No hay actividades en pausa.',
    'por-confirmar': 'No hay actividades terminadas esperando su confirmación.', 'historial': 'El historial está vacío.',
    'mias': 'No tiene actividades asignadas.'
  };
  pintar(cabeceraPagina(ILU.administrar, 'Administrar actividades', 'Gestiona y da seguimiento a las actividades de ' + u.modulo + ' reportadas por las diferentes áreas de la clínica.') +
    '<div class="barra-act">' + pestanasAct(tabs, p) + buscador + '</div>' + (p === 'historial' ? botonPdf() : '') +
    '<div id="lista-act" class="lista-act"></div>');
  conectarBotonPdf();
  montarLista(grupos[p], { vacio: textosVacios[p], conAsignar: p === 'por-asignar' });
}

function porPrioridad(a, b) {
  const d = (ORDEN_PRIORIDAD[a.prioridad] || 9) - (ORDEN_PRIORIDAD[b.prioridad] || 9);
  return d !== 0 ? d : new Date(a.fecha) - new Date(b.fecha);
}

// ------------------------------- detalle -------------------------------
/** Fotos de una solicitud: una sola se ve grande; dos o tres, en cuadrícula. Al tocarlas se abren completas. */
function galeria(fotos, alt) {
  if (!fotos.length) return '';
  return '<div class="galeria galeria-' + Math.min(fotos.length, 3) + '">' + fotos.map((u, i) =>
    '<a href="' + esc(u) + '" target="_blank" rel="noopener"><img class="foto" src="' + esc(u) + '" alt="' + esc(alt) + (fotos.length > 1 ? ' ' + (i + 1) : '') + '" loading="lazy" referrerpolicy="no-referrer"></a>').join('') + '</div>';
}

async function vistaDetalle(id) {
  ponerBarra('Solicitud ' + id, true);
  cargando();
  const s = await apiRapido('detalle', { id });
  const a = s.acciones || [];
  let html = '<article class="detalle">' +
    '<div class="detalle-cabeza"><span class="tarjeta-id">' + esc(s.id) + '</span>' + chipPrioridad(s.prioridad) + chipEstado(s.estado) + '</div>' +
    '<h2>' + esc(tituloFalla(s)) + '</h2><p class="suave">' + esc(s.modulo) + '</p>' +
    '<dl class="datos">' +
    dato('Falla en', s.tipo) + (s.detalle ? dato(s.tipo, s.detalle) : '') + (s.elemento ? dato('Elemento afectado', s.elemento) : '') +
    dato(s.origen === 'Interna' ? 'Área (servicio)' : 'Área', s.area) + dato(s.origen === 'Interna' ? 'Creada por' : 'Reportado por', s.reportadoPor) +
    (s.origen === 'Interna' ? dato('Origen', 'Actividad interna') : '') +
    (s.torre ? dato('Torre', s.torre) : '') + (s.servicio && s.origen !== 'Interna' ? dato('Servicio', s.servicio) : '') +
    dato('Ubicación', 'Piso ' + s.piso + ' · ' + s.ubicacion) +
    dato('Fecha', fechaCorta(s.fecha)) + 
    (s.tecnicoNombre ? dato('Atiende', s.tecnicoNombre) : '') + '</dl>' +
    (s.estado === 'En pausa' ? '<div class="aviso-pausa">' + ICO.pausa + '<div><strong>Actividad en pausa</strong><br>' + esc(s.motivoPausa || 'Sin motivo') + '</div></div>' : '') +
    '<h3 class="subtitulo">Descripción</h3><p class="texto-largo">' + esc(s.descripcion) + '</p>' +
    galeria(s.fotos || (s.foto ? [s.foto] : []), 'Foto del reporte');
  if (s.trabajo) {
    html += '<h3 class="subtitulo">Trabajo realizado</h3><p class="texto-largo">' + esc(s.trabajo) + '</p>' +
      galeria(s.fotosEvidencia || (s.fotoEvidencia ? [s.fotoEvidencia] : []), 'Foto de evidencia');
  }
  if (s.comentario) html += '<h3 class="subtitulo">' + (s.estado === 'Cerrada' ? 'Comentario del líder' : 'Lo que pidió corregir el líder') + '</h3><p class="texto-largo">' + esc(s.comentario) + '</p>';
  html += '</article>';
  html += panelAcciones(s, a);
  html += '<h3 class="subtitulo">Historial</h3><ol class="historial">' +
    (s.historial || []).slice().reverse().map((l) => '<li>' + esc(l) + '</li>').join('') + '</ol>';
  pintar(html);
  conectarAcciones(s, a);
}

function dato(k, v) { return '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>'; }

function panelAcciones(s, a) {
  if (!a.length) return '';
  let h = '<section class="acciones">';
  if (a.indexOf('confirmar') >= 0) {
    h += '<div class="accion-bloque destacado"><h3>¿Quedó bien el trabajo?</h3><p class="suave">' + esc(s.tecnicoNombre || 'El técnico') + ' marcó esta actividad como terminada. Revise el trabajo y la foto: confírmela para cerrarla o devuélvala si falta algo.</p>' +
      '<div class="botones-2"><button class="btn btn-ok" id="ac-conforme">Sí, cerrar</button>' +
      '<button class="btn btn-peligro" id="ac-reabrir">No, devolver</button></div></div>';
  }
  if (a.indexOf('iniciar') >= 0) h += '<button class="btn btn-pri btn-ancho" id="ac-iniciar">Iniciar trabajo</button>';
  if (a.indexOf('reanudar') >= 0) h += '<button class="btn btn-pri btn-ancho" id="ac-reanudar">' + ICO.play + 'Reanudar trabajo</button>';
  if (a.indexOf('pausar') >= 0) h += '<button class="btn btn-pausa btn-ancho" id="ac-pausar">' + ICO.pausa + 'Pausar actividad</button>';
  if (a.indexOf('terminar') >= 0) {
    h += '<form class="accion-bloque" id="form-terminar" novalidate><h3>Terminar actividad</h3>' +
      '<label>Trabajo realizado<textarea name="trabajo" rows="3" required maxlength="1500" placeholder="Describa lo que hizo"></textarea></label>' +
      campoFoto('evidencia', 'Fotos del trabajo terminado (obligatoria al menos una, hasta 3)') +
      '<button class="btn btn-ok btn-ancho" type="submit">Marcar como terminada</button></form>';
  }
  if (a.indexOf('asignar') >= 0) {
    h += '<div class="accion-bloque"><h3>' + (s.tecnico ? 'Reasignar' : 'Asignar técnico') + '</h3>' +
      '<label>Personal de ' + esc(s.modulo) + '<select id="ac-tecnico"><option value="">Cargando…</option></select></label>' +
      '<button class="btn btn-pri btn-ancho" id="ac-asignar">' + (s.tecnico ? 'Reasignar' : 'Asignar') + '</button></div>';
  }
  if (a.indexOf('cambiarModulo') >= 0) {
    h += '<div class="accion-bloque"><h3>¿No le corresponde a ' + esc(s.modulo) + '?</h3>' +
      '<label>Remitir a<select id="ac-modulo">' + E.config.modulos.filter((m) => m !== s.modulo).map((m) => '<option>' + esc(m) + '</option>').join('') + '</select></label>' +
      '<button class="btn btn-sec btn-ancho" id="ac-remitir">Remitir</button></div>';
  }
  if (a.indexOf('cancelar') >= 0) h += '<button class="btn btn-texto-peligro btn-ancho" id="ac-cancelar">Cancelar solicitud</button>';
  return h + '</section>';
}

function conectarAcciones(s, a) {
  const hecho = (msg) => { toast(msg); refrescarResumen(); vistaDetalle(s.id); };
  const ejecutar = (boton, ocupado, accion, datos, msg) => conBoton(boton, ocupado, async () => {
    try { await api(accion, Object.assign({ id: s.id }, datos || {})); hecho(msg); } catch (e) { mostrarError(e.message); }
  });
  const on = (sel, fn) => { const el = $(sel); if (el) el.addEventListener('click', () => fn(el)); };

  on('#ac-conforme', async (b) => {
    const c = await pedirTexto({ titulo: 'Confirmar y cerrar', mensaje: 'El área recibirá el aviso de que su solicitud quedó realizada. Puede dejar un comentario (opcional).', boton: 'Confirmar y cerrar' });
    if (c !== null) ejecutar(b, 'Cerrando…', 'confirmar', { conforme: true, comentario: c }, 'Solicitud cerrada. El área fue notificada.');
  });
  on('#ac-reabrir', async (b) => {
    const c = await pedirTexto({ titulo: '¿Qué falta por hacer?', mensaje: 'La actividad vuelve al técnico con su comentario.', boton: 'Devolver al técnico', requerido: true, peligro: true, placeholder: 'Ej: el aire sigue goteando' });
    if (c) ejecutar(b, 'Devolviendo…', 'confirmar', { conforme: false, comentario: c }, 'Actividad devuelta. El técnico fue notificado.');
  });
  on('#ac-iniciar', (b) => ejecutar(b, 'Iniciando…', 'iniciar', {}, 'Trabajo iniciado'));
  on('#ac-pausar', async (b) => {
    const quien = esLider() ? 'El técnico' : 'El líder';
    const motivo = await pedirTexto({ titulo: 'Pausar actividad', mensaje: '¿Por qué se pausa? Por ejemplo, llegó una actividad más urgente. ' + quien +
      (s.origen === 'Interna' ? '' : ' y el área') + ' recibirán el motivo.', boton: 'Pausar', requerido: true, placeholder: 'Ej: llegó una urgencia en UCI' });
    if (motivo) ejecutar(b, 'Pausando…', 'pausar', { motivo }, 'Actividad en pausa');
  });
  on('#ac-reanudar', (b) => ejecutar(b, 'Reanudando…', 'reanudar', {}, 'Trabajo reanudado'));
  on('#ac-remitir', async (b) => {
    const m = $('#ac-modulo').value;
    if (await confirmar({ titulo: 'Remitir a ' + m, mensaje: 'El líder de ' + m + ' recibirá la solicitud.', boton: 'Remitir' })) {
      ejecutar(b, 'Remitiendo…', 'cambiarModulo', { modulo: m }, 'Solicitud remitida a ' + m);
    }
  });
  on('#ac-cancelar', async (b) => {
    const motivo = await pedirTexto({ titulo: 'Cancelar solicitud', mensaje: 'El área recibirá el motivo.', boton: 'Cancelar solicitud', requerido: true, peligro: true });
    if (motivo) ejecutar(b, 'Cancelando…', 'cancelar', { motivo }, 'Solicitud cancelada');
  });

  if (a.indexOf('asignar') >= 0) {
    apiRapido('tecnicos', { modulo: s.modulo }).then((lista) => {
      const sel = $('#ac-tecnico');
      if (!sel) return;
      sel.innerHTML = '<option value="" disabled selected hidden>Elija una persona</option>' + lista.map((t) =>
        '<option value="' + esc(t.usuario) + '"' + (t.usuario === s.tecnico ? ' selected' : '') + '>' + esc(t.nombre) + (t.rol === 'Líder' ? ' (líder)' : '') + '</option>').join('');
    }).catch((e) => mostrarError(e.message));
    on('#ac-asignar', (b) => {
      const t = $('#ac-tecnico').value;
      if (!t) { mostrarError('Elija a quién asignar'); return; }
      ejecutar(b, 'Asignando…', 'asignar', { tecnico: t }, 'Asignada. El técnico fue notificado.');
    });
  }

  const ft = $('#form-terminar');
  if (ft) {
    conectarFoto(ft, 'evidencia');
    ft.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!ft.trabajo.value.trim()) { mostrarError('Describa el trabajo realizado'); return; }
      if (!((ft._fotos || {}).evidencia || []).length) { mostrarError('Suba al menos una foto del trabajo terminado'); return; }
      await conBoton($('button[type=submit]', ft), 'Enviando…', async () => {
        try {
          const fotos = await fotosDe(ft, 'evidencia');
          await api('terminar', { id: s.id, trabajo: ft.trabajo.value, fotos });
          hecho('Actividad terminada. El líder fue notificado para confirmarla.');
        } catch (e) { mostrarError(e.message); }
      });
    });
  }
}

// ------------------------------- fotos -------------------------------
const MAX_FOTOS = 3;
/** Campo para adjuntar hasta 3 fotos (cámara o galería), con miniaturas para quitarlas. */
function campoFoto(nombre, etiqueta) {
  return '<div class="campo campo-fotos" data-fotos="' + nombre + '"><span class="etiqueta">' + esc(etiqueta) + '</span>' +
    '<div class="fotos-grid" data-previa="' + nombre + '"></div>' +
    '<label class="foto-btn"><input type="file" name="' + nombre + '" accept="image/*" multiple hidden>' +
    '<span class="foto-btn-txt">' + ICO.camara + ' Agregar foto</span><small class="foto-cuenta">0 de ' + MAX_FOTOS + '</small></label></div>';
}
function conectarFoto(form, nombre) {
  const input = form.querySelector('input[name=' + nombre + ']');
  const grid = form.querySelector('[data-previa=' + nombre + ']');
  const boton = input.closest('.foto-btn');
  form._fotos = form._fotos || {};
  const lista = form._fotos[nombre] = [];
  function pintarFotos() {
    grid.innerHTML = lista.map((f, i) => '<div class="foto-mini"><img src="' + f.url + '" alt="Foto ' + (i + 1) + '">' +
      '<button type="button" class="foto-quitar" data-i="' + i + '" aria-label="Quitar foto ' + (i + 1) + '">×</button></div>').join('');
    $$('.foto-quitar', grid).forEach((b) => b.addEventListener('click', () => {
      const [q] = lista.splice(Number(b.dataset.i), 1); URL.revokeObjectURL(q.url); pintarFotos();
    }));
    $('.foto-cuenta', boton).textContent = lista.length + ' de ' + MAX_FOTOS;
    $('.foto-btn-txt', boton).innerHTML = ICO.camara + (lista.length ? ' Agregar otra foto' : ' Agregar foto');
    boton.hidden = lista.length >= MAX_FOTOS;
  }
  input.addEventListener('change', () => {
    const nuevos = Array.from(input.files || []);
    const libres = MAX_FOTOS - lista.length;
    nuevos.slice(0, libres).forEach((archivo) => lista.push({ archivo, url: URL.createObjectURL(archivo) }));
    if (nuevos.length > libres) toast('Solo se pueden adjuntar ' + MAX_FOTOS + ' fotos. Se agregaron las primeras.');
    input.value = '';
    pintarFotos();
  });
  pintarFotos();
}
/** Devuelve las fotos elegidas, ya reducidas, listas para enviar. */
async function fotosDe(form, nombre) {
  const lista = (form._fotos && form._fotos[nombre]) || [];
  const salida = [];
  for (const f of lista) salida.push(await comprimirImagen(f.archivo));
  return salida;
}
/** Reduce la foto a máximo 1280 px y calidad 70% para que suba rápido. */
function comprimirImagen(archivo) {
  return new Promise((resolver, rechazar) => {
    const img = new Image();
    const url = URL.createObjectURL(archivo);
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolver(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rechazar(new Error('No se pudo leer la foto')); };
    img.src = url;
  });
}

// ------------------------------ dashboard ------------------------------
const PERIODOS = [['hoy', 'Hoy'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['todo', 'Todo']];

function duracion(h) {
  if (h === null || h === undefined) return '—';
  if (h < 1) return Math.round(h * 60) + ' min';
  if (h < 48) return (Math.round(h * 10) / 10).toString().replace('.', ',') + ' h';
  return Math.round(h / 24) + ' días';
}
function porc(n) { return (n === null || n === undefined) ? '—' : String(n).replace('.', ',') + '%'; }

/** Barras horizontales: una fila por elemento, ancho proporcional al mayor. */
function barras(lista, opciones) {
  const o = opciones || {};
  if (!lista.length) return vacio(o.vacio || 'Sin datos en este periodo.');
  const max = Math.max(1, ...lista.map((x) => x.total));
  return '<div class="barras">' + lista.map((x) =>
    '<div class="barra-fila" title="' + esc(x.nombre + ': ' + x.total + ' reportes (' + porc(x.pct) + ')') + '">' +
    '<div class="barra-nombre">' + esc(x.nombre) + (o.conArea && x.area ? '<span class="barra-sub">' + esc(x.area) + '</span>' : '') + '</div>' +
    '<div class="barra-pista"><div class="barra-relleno" style="width:' + (x.total ? Math.max(2, x.total * 100 / max) : 0) + '%"></div></div>' +
    '<div class="barra-valor">' + x.total + ' <span>' + porc(x.pct) + '</span></div></div>').join('') + '</div>';
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** Gráfica de líneas de reportes en el tiempo, con el día (u hora, o mes) exacto debajo de cada punto. */
function columnas(serie, periodo) {
  if (!serie.length) return vacio('Sin reportes en este periodo.');
  // Se dibuja después de pintar la pantalla, con el ancho real disponible
  return '<div class="graf-caja" data-periodo="' + esc(periodo) + '" data-serie="' + esc(JSON.stringify(serie)) + '"><div class="graf-eje"></div><div class="graf-desliza"></div></div>';
}

function dibujarGraficas() {
  $$('.graf-caja[data-serie]').forEach((caja) => {
    const desliza = $('.graf-desliza', caja);
    const g = svgLinea(JSON.parse(caja.dataset.serie), caja.dataset.periodo, desliza.clientWidth);
    $('.graf-eje', caja).innerHTML = g.eje; // los números de la izquierda quedan fijos al deslizar
    desliza.innerHTML = g.svg;
    desliza.scrollLeft = desliza.scrollWidth; // muestra primero los días más recientes
    const aviso = caja.nextElementSibling && caja.nextElementSibling.classList.contains('graf-aviso') ? caja.nextElementSibling : null;
    if (desliza.scrollWidth > desliza.clientWidth + 4) {
      if (!aviso) caja.insertAdjacentHTML('afterend', '<p class="graf-aviso">‹ Desliza hacia la izquierda para ver los días anteriores</p>');
    } else if (aviso) aviso.remove();
  });
}
let RESIZE_GRAF = null;
window.addEventListener('resize', () => { clearTimeout(RESIZE_GRAF); RESIZE_GRAF = setTimeout(dibujarGraficas, 200); });

function svgLinea(serie, periodo, anchoDisponible) {
  const n = serie.length;
  // "Todo" puede venir por día o por mes: se decide por la etiqueta (AAAA-MM-DD o AAAA-MM)
  if (periodo === 'todo' && serie[0] && serie[0].etiqueta.length === 10) periodo = 'dias';
  // Etiquetas de dos líneas: día + mes (o hora, o mes + año)
  const etq = (e) => {
    if (periodo === 'hoy') return [e.slice(0, 2) + ':00', ''];
    if (periodo === 'todo') return [MESES_CORTOS[Number(e.slice(5, 7)) - 1], e.slice(0, 4)];
    const f = new Date(e + 'T12:00:00');
    return [e.slice(8) + ' ' + MESES_CORTOS[f.getMonth()], DIAS_CORTOS[f.getDay()]];
  };
  // Se dibuja al tamaño real de la pantalla (sin estirar) y, si no cabe, se desliza de lado
  const ancho = Math.max(280, anchoDisponible || 320);
  const PASO = periodo === 'todo' ? 80 : periodo === 'hoy' ? 50 : 52;
  const IZQ = 22, DER = 24, ARR = 34, ALTO_G = 190, ABA = 46;
  const W = Math.max(ancho, IZQ + DER + (n - 1) * PASO + 20);
  const H = ARR + ALTO_G + ABA;
  const paso = n > 1 ? (W - IZQ - DER - 20) / (n - 1) : 0;
  const max = Math.max(1, ...serie.map((x) => x.total));
  const tope = max <= 4 ? max + 1 : Math.ceil(max * 1.15);
  const X = (i) => IZQ + 10 + (n > 1 ? i * paso : (W - IZQ - DER - 20) / 2);
  const Y = (v) => ARR + ALTO_G - (v / tope) * ALTO_G;
  const pts = serie.map((x, i) => [X(i), Y(x.total)]);

  // Curva suave que no baja de cero (monótona)
  function curva(p) {
    if (p.length < 2) return '';
    const m = [], d = [];
    for (let i = 0; i < p.length - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
    m[0] = d[0]; m[p.length - 1] = d[d.length - 1];
    for (let i = 1; i < p.length - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    let c = 'M' + p[0][0].toFixed(1) + ' ' + p[0][1].toFixed(1);
    for (let i = 0; i < p.length - 1; i++) {
      const h = (p[i + 1][0] - p[i][0]) / 3;
      c += ' C' + (p[i][0] + h).toFixed(1) + ' ' + (p[i][1] + m[i] * h).toFixed(1) + ' ' + (p[i + 1][0] - h).toFixed(1) + ' ' + (p[i + 1][1] - m[i + 1] * h).toFixed(1) + ' ' + p[i + 1][0].toFixed(1) + ' ' + p[i + 1][1].toFixed(1);
    }
    return c;
  }
  const linea = curva(pts);
  const base = Y(0);
  const area = linea ? linea + ' L' + pts[n - 1][0].toFixed(1) + ' ' + base + ' L' + pts[0][0].toFixed(1) + ' ' + base + ' Z' : '';

  // Líneas guía horizontales con su número
  const marcas = [];
  const salto = Math.max(1, Math.ceil(tope / 4));
  for (let v = 0; v <= tope; v += salto) marcas.push(v);
  let svg = '<svg class="graf-linea" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Reportes ' + (periodo === 'hoy' ? 'por hora' : periodo === 'todo' ? 'por mes' : 'por día') + '">' +
    '<defs><linearGradient id="gl-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#1d5bd1" stop-opacity=".32"/><stop offset="1" stop-color="#1d5bd1" stop-opacity="0"/></linearGradient>' +
    '<linearGradient id="gl-linea" x1="0" x2="1"><stop offset="0" stop-color="#0a3a74"/><stop offset="1" stop-color="#1d5bd1"/></linearGradient></defs>';
  let eje = '<svg class="graf-linea" width="34" height="' + H + '" viewBox="0 0 34 ' + H + '" aria-hidden="true">';
  marcas.forEach((v) => {
    svg += '<line x1="0" x2="' + (W - DER) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" class="gl-guia' + (v === 0 ? ' gl-cero' : '') + '"/>';
    eje += '<text x="28" y="' + (Y(v) + 4) + '" class="gl-eje" text-anchor="end">' + v + '</text>';
  });
  eje += '</svg>';
  // Línea vertical suave en cada punto, para seguir la fecha
  pts.forEach(([x]) => { svg += '<line x1="' + x + '" x2="' + x + '" y1="' + ARR + '" y2="' + base + '" class="gl-vert"/>'; });
  if (area) svg += '<path d="' + area + '" fill="url(#gl-area)"/>';
  if (linea) svg += '<path d="' + linea + '" class="gl-trazo"/>';
  const iMax = serie.reduce((a, x, i) => (x.total > serie[a].total ? i : a), 0);
  serie.forEach((x, i) => {
    const [px, py] = pts[i];
    const [l1, l2] = etq(x.etiqueta);
    const tit = (periodo === 'hoy' ? 'Hora ' + l1 : periodo === 'todo' ? l1 + ' ' + l2 : l2 + ' ' + l1) + ': ' + x.total + (x.total === 1 ? ' reporte' : ' reportes');
    svg += '<g class="gl-punto' + (x.total ? '' : ' gl-vacio') + (x.total && i === iMax ? ' gl-max' : '') + '"><title>' + esc(tit) + '</title>' +
      '<circle cx="' + px + '" cy="' + py + '" r="' + (x.total ? 6 : 3.5) + '"/>' +
      (x.total ? '<text x="' + px + '" y="' + (py - 13) + '" class="gl-valor" text-anchor="middle">' + x.total + '</text>' : '') + '</g>' +
      '<text x="' + px + '" y="' + (base + 20) + '" class="gl-dia" text-anchor="middle">' + esc(l1) + '</text>' +
      (l2 ? '<text x="' + px + '" y="' + (base + 36) + '" class="gl-dia2" text-anchor="middle">' + esc(l2) + '</text>' : '');
  });
  svg += '</svg>';
  return { svg, eje };
}

async function vistaDashboard(periodo) {
  if (!esAdmin() && !esLider()) { location.replace('#/'); return; }
  document.body.classList.add('en-historial');
  const p = PERIODOS.some((x) => x[0] === periodo) ? periodo : 'mes';
  const lider = !esAdmin();
  ponerBarra(lider ? 'Dashboard · ' + E.usuario.modulo : 'Historial', true);
  cargando();
  const d = await apiRapido('dashboard', { periodo: p });
  const g = d.general;
  const unidad = p === 'hoy' ? 'por hora' : (p === 'todo' && d.serie && d.serie[0] && d.serie[0].etiqueta.length === 7) ? 'por mes' : 'por día';
  const conReportes = d.areas.filter((a) => a.total > 0);
  const menos = d.areas.slice().sort((a, b) => a.total - b.total || a.nombre.localeCompare(b.nombre)).slice(0, 5);
  const personasMenos = d.personas.slice().sort((a, b) => a.total - b.total || a.nombre.localeCompare(b.nombre)).slice(0, 5);
  let html = '<nav class="pestanas">' + PERIODOS.map(([id, t]) =>
    '<a href="#/dashboard/' + id + '" class="' + (id === p ? 'activa' : '') + '">' + t + '</a>').join('') + '</nav>';
  html += '<p class="suave pequeno rango">' + (d.desde ? 'Reportes del ' + esc(fechaDia(d.desde)) + ' al ' + esc(fechaDia(d.hasta)) : 'Todos los reportes registrados') + '</p>';

  html += botonPdf();
  html += '<section class="kpis">' +
    kpi('Reportes', d.total, '') +
    kpi('Efectividad', porc(g.efectividad), 'cerradas de las no canceladas') +
    kpi('En trámite', g.enTramite, g.porConfirmar ? g.porConfirmar + ' por confirmar' : '') +
    kpi('Tiempo de cierre', duracion(g.horasPromedio), 'promedio') + '</section>';

  if (lider) html = cabeceraPagina(ICO.historial, 'Dashboard de ' + E.usuario.modulo, 'Indicadores de las solicitudes de tu módulo: efectividad, tiempos, técnicos, áreas y fallas.') + html;
  html += '<h3 class="subtitulo">' + (lider ? 'Efectividad de ' + esc(E.usuario.modulo) : 'Efectividad por módulo') + '</h3><div class="modulos-dash' + (lider ? ' un-modulo' : '') + '">' + d.modulos.map((m) =>
    '<div class="tarjeta-dash"><div class="dash-modulo">' + esc(m.modulo) + '</div>' +
    '<div class="dash-grande">' + porc(m.efectividad) + '</div>' +
    '<div class="progreso" title="' + esc(m.cerradas + ' cerradas de ' + (m.total - m.canceladas)) + '"><div style="width:' + (m.efectividad || 0) + '%"></div></div>' +
    '<div class="dash-detalle">' + m.cerradas + ' cerradas de ' + (m.total - m.canceladas) + ' · ' + m.enTramite + ' en trámite<br>' +
    'Cierre promedio: ' + duracion(m.horasPromedio) + (m.devueltas ? ' · ' + m.devueltas + ' devueltas al técnico' : '') +
    (m.canceladas ? ' · ' + m.canceladas + ' canceladas' : '') + '</div></div>').join('') + '</div>';

  html += '<h3 class="subtitulo">Reportes ' + unidad + '</h3><div class="tarjeta-dash">' + columnas(d.serie, p) + '</div>';

  html += '<h3 class="subtitulo">Desempeño de los técnicos</h3><div class="tarjeta-dash">' + tablaTecnicos(d.tecnicos || [], !lider) + '</div>';
  html += '<h3 class="subtitulo">Fallas más reportadas</h3><div class="tarjeta-dash">' +
    barras((d.fallas || []).slice(0, 10), { vacio: 'Sin fallas registradas en este periodo.' }) + '</div>';

  html += '<h3 class="subtitulo">Porcentaje de reportes por área</h3><div class="tarjeta-dash">' +
    barras(conReportes.slice(0, 10), { vacio: 'Ningún área ha reportado en este periodo.' }) +
    (conReportes.length > 10 ? '<details><summary>Ver todas las áreas (' + conReportes.length + ')</summary>' + barras(conReportes.slice(10)) + '</details>' : '') + '</div>';

  html += '<div class="dos-col">' +
    '<div><h3 class="subtitulo">Áreas que más reportan</h3><div class="tarjeta-dash">' + ranking(conReportes.slice(0, 5)) + '</div></div>' +
    '<div><h3 class="subtitulo">Áreas que menos reportan</h3><div class="tarjeta-dash">' + ranking(menos) + '</div></div></div>';

  html += '<div class="dos-col">' +
    '<div><h3 class="subtitulo">Personas que más reportan</h3><div class="tarjeta-dash">' + ranking(d.personas.slice(0, 5), true) + '</div></div>' +
    '<div><h3 class="subtitulo">Personas que menos reportan</h3><div class="tarjeta-dash">' + ranking(personasMenos, true) + '</div></div></div>' +
    '<p class="suave pequeno">Se cuentan por el nombre que escriben al reportar. Quien no ha reportado nada en el periodo no aparece.</p>';

  html += '<h3 class="subtitulo">Servicios con más reportes</h3><div class="tarjeta-dash">' + barras(d.servicios.slice(0, 10), { vacio: 'Sin servicios registrados en este periodo.' }) + '</div>';

  html += '<h3 class="subtitulo">Reportes por prioridad</h3><div class="prioridades-dash">' + d.prioridades.map((x) =>
    '<div class="prio-dash"><span class="chip ' + (CLASE_PRIORIDAD[x.nombre] || '') + '">' + esc(x.nombre) + '</span>' +
    '<strong>' + x.total + '</strong><span class="suave">' + porc(x.pct) + '</span></div>').join('') + '</div>';

  html += '<p class="suave pequeno">Efectividad = solicitudes cerradas por el líder ÷ solicitudes del periodo que no fueron canceladas. ' +
    'Tiempo de cierre = desde que se reporta hasta que el líder la cierra.</p>';
  pintar(html);
  dibujarGraficas();
  conectarBotonPdf();
}

/** Lista de técnicos: asignadas, terminadas, en curso, efectividad y tiempo promedio de trabajo. */
function tablaTecnicos(lista, conModulo) {
  if (!lista.length) return vacio('No hay técnicos activos en este módulo.');
  return '<div class="tec-lista">' + lista.map((t) =>
    '<div class="tec-fila"><div class="tec-nombre">' + esc(t.nombre) + (conModulo ? '<small>' + esc(t.modulo) + '</small>' : '') + '</div>' +
    '<div class="tec-cifras">' +
      '<span><b>' + t.asignadas + '</b>asignadas</span>' +
      '<span><b>' + t.cerradas + '</b>cerradas</span>' +
      '<span><b>' + t.enCurso + '</b>en curso</span>' +
      '<span><b>' + porc(t.efectividad) + '</b>efectividad</span>' +
      '<span><b>' + duracion(t.horasPromedio) + '</b>tiempo promedio</span>' +
    '</div><div class="progreso"><div style="width:' + (t.efectividad || 0) + '%"></div></div></div>').join('') + '</div>' +
    '<p class="suave pequeno">Tiempo promedio = desde que se le asigna la actividad hasta que la marca como terminada.</p>';
}

function kpi(titulo, valor, nota) {
  return '<div class="kpi"><div class="kpi-titulo">' + esc(titulo) + '</div><div class="kpi-valor">' + esc(valor) + '</div>' +
    (nota ? '<div class="kpi-nota">' + esc(nota) + '</div>' : '') + '</div>';
}
function ranking(lista, conArea) {
  if (!lista.length) return vacio('Sin datos en este periodo.');
  return '<ol class="ranking">' + lista.map((x) => '<li><span class="rk-nombre">' + esc(x.nombre) +
    (conArea && x.area ? '<span class="barra-sub">' + esc(x.area) + '</span>' : '') + '</span>' +
    '<span class="rk-valor">' + x.total + ' <span>' + porc(x.pct) + '</span></span></li>').join('') + '</ol>';
}
function fechaDia(k) {
  const d = new Date(k + 'T12:00:00');
  return isNaN(d) ? k : d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ------------------------- PDF de actividades terminadas -------------------------
const ICONO_PDF = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 3v5h5M12 11v6M9.5 14.5 12 17l2.5-2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function botonPdf() {
  return '<button type="button" class="btn btn-sec btn-ancho btn-pdf" id="btn-pdf">' + ICONO_PDF + 'Descargar historial en PDF</button>';
}
function conectarBotonPdf() { const b = $('#btn-pdf'); if (b) b.addEventListener('click', () => abrirDescargaPdf()); }

function diaLocal(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

function abrirDescargaPdf(opciones) {
  const internas = !!(opciones && opciones.internas); // solo las actividades internas del módulo (Nueva actividad)
  const hoy = new Date();
  const lunes = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - ((hoy.getDay() + 6) % 7));
  const rangos = {
    'esta-semana': [diaLocal(lunes), diaLocal(hoy)],
    'semana-anterior': [diaLocal(new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() - 7)), diaLocal(new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() - 1))],
    'este-mes': [diaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), diaLocal(hoy)],
    'mes-anterior': [diaLocal(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)), diaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 0))],
    'este-ano': [diaLocal(new Date(hoy.getFullYear(), 0, 1)), diaLocal(hoy)],
    'todo': ['2000-01-01', diaLocal(hoy)]
  };
  const m = abrirModal('<h3>' + (internas ? 'Descargar actividades internas en PDF' : 'Descargar historial en PDF') + '</h3>' +
    '<div class="pdf-tipo" role="radiogroup" aria-label="Qué descargar">' +
      '<label><input type="radio" name="pdf-tipo" value="todos" checked><span><strong>' + (internas ? 'Todas las actividades internas' : 'Todos los reportes') + '</strong><small>Cualquier estado: ' + (internas ? '' : 'pendientes, ') + 'asignados, en proceso, en pausa, por confirmar, cerrados y cancelados. Según la fecha ' + (internas ? 'de creación' : 'del reporte') + '.</small></span></label>' +
      '<label><input type="radio" name="pdf-tipo" value="terminadas"><span><strong>Solo actividades terminadas</strong><small>Las cerradas (confirmadas por el líder), según la fecha de cierre.</small></span></label>' +
    '</div>' +
    (esAdmin() && !internas ? '<label>Módulo<select id="pdf-modulo"><option value="Todos">Todos los módulos</option>' +
      E.config.modulos.map((x) => '<option>' + esc(x) + '</option>').join('') + '</select></label>' :
      '<p>Módulo: <strong>' + esc(E.usuario.modulo) + '</strong></p>') +
    '<div class="atajos-fecha"><button type="button" data-r="esta-semana">Esta semana</button><button type="button" data-r="semana-anterior">Semana anterior</button><button type="button" data-r="este-mes" class="activo">Este mes</button><button type="button" data-r="mes-anterior">Mes anterior</button><button type="button" data-r="este-ano">Este año</button><button type="button" data-r="todo">Todo</button></div>' +
    '<div class="fila-fechas"><label>Desde<input type="date" id="pdf-desde" value="' + rangos['este-mes'][0] + '"></label>' +
    '<label>Hasta<input type="date" id="pdf-hasta" value="' + rangos['este-mes'][1] + '"></label></div>' +
    '<div class="modal-botones"><button type="button" class="btn btn-sec" id="modal-no">Cancelar</button>' +
    '<button type="button" class="btn btn-pri" id="pdf-generar">Descargar PDF</button></div>');
  $('#modal-no', m).addEventListener('click', cerrarModal);
  $$('.atajos-fecha button', m).forEach((b) => b.addEventListener('click', () => {
    $$('.atajos-fecha button', m).forEach((x) => x.classList.toggle('activo', x === b));
    $('#pdf-desde', m).value = rangos[b.dataset.r][0]; $('#pdf-hasta', m).value = rangos[b.dataset.r][1];
  }));
  const gen = $('#pdf-generar', m);
  gen.addEventListener('click', () => conBoton(gen, 'Generando…', async () => {
    try {
      const desde = $('#pdf-desde', m).value, hasta = $('#pdf-hasta', m).value;
      if (!desde || !hasta) throw new Error('Elija las dos fechas');
      const todos = $('input[name=pdf-tipo]:checked', m).value === 'todos';
      const datos = await api('terminadas', { desde, hasta, todos, internas, modulo: esAdmin() && !internas ? $('#pdf-modulo', m).value : '' });
      if (!datos.lista.length) throw new Error(internas ? 'No hay actividades internas en ese rango de fechas.' : todos ? 'No hay reportes en ese rango de fechas.' : 'No hay actividades terminadas en ese rango de fechas.');
      const bytes = await construirPdfTerminadas(datos);
      const nombre = ((internas ? 'actividades-internas_' : todos ? 'historial-reportes_' : 'actividades-terminadas_') + datos.modulo + '_' + (datos.desde <= '2000-01-01' ? 'desde-el-inicio' : datos.desde) + '_a_' + datos.hasta)
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_.-]+/g, '-').toLowerCase() + '.pdf';
      descargarArchivo(bytes, nombre);
      cerrarModal();
      toast('PDF descargado: ' + datos.lista.length + (todos ? ' reportes' : ' actividades'));
    } catch (e) { mostrarError(e.message); }
  }));
}

function descargarArchivo(bytes, nombre) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function fechaPdf(iso, conHora, corto) {
  if (!iso) return '';
  const d = new Date(iso);
  const p2 = (n) => String(n).padStart(2, '0');
  return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + (corto ? String(d.getFullYear()).slice(2) : d.getFullYear()) + (conHora ? ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) : '');
}
function fechaCorta2(k) { const [a, m, d] = k.split('-'); return d + '/' + m + '/' + a; }

const COLOR_PRIORIDAD_PDF = { Urgente: [192, 57, 43], Alta: [214, 110, 20], Media: [150, 115, 0], Baja: [47, 116, 208] };

const COLOR_ESTADO_PDF = { 'Pendiente': [196, 94, 0], 'Reabierta': [196, 94, 0], 'Asignada': [20, 80, 184], 'En proceso': [20, 80, 184], 'En pausa': [150, 90, 0],
  'Por confirmar': [110, 60, 170], 'Cerrada': [25, 120, 60], 'Cancelada': [90, 90, 90] };

async function construirPdfTerminadas(datos) {
  const { PDFSimple } = await import('./pdf.js');
  const AZUL = [0, 51, 90], NEGRO = [0, 0, 0], LINEA = [0, 40, 80];
  const pdf = new PDFSimple(842, 595); // A4 horizontal
  const M = 28, ANCHO = 842 - 2 * M, PIE = 560;
  let logo = null;
  try { logo = pdf.agregarImagen(new Uint8Array(await (await fetch('logo-pdf.jpg')).arrayBuffer()), 160, 160); } catch (e) { /* sin logo */ }

  const todos = !!datos.todos;
  const lista = datos.lista;
  const horas = lista.map((x) => x.horas).filter((h) => h !== null);
  const promedio = horas.length ? horas.reduce((a, b) => a + b, 0) / horas.length : null;
  const desdeInicio = datos.desde <= '2000-01-01';
  const rango = (todos ? 'Reportados ' : 'Cerradas ') + (desdeInicio ? 'desde el inicio hasta el ' + fechaCorta2(datos.hasta) : 'del ' + fechaCorta2(datos.desde) + ' al ' + fechaCorta2(datos.hasta));
  const moduloTxt = datos.modulo === 'Todos' ? 'Todos los módulos' : datos.modulo;
  const titulo = datos.internas ? (todos ? 'Historial de actividades internas' : 'Actividades internas terminadas') : todos ? 'Historial de reportes' : 'Actividades terminadas';

  const columnas = todos ? [
    { t: 'ID', w: 46 }, { t: 'Fechas', w: 82 }, { t: 'Área / reportó', w: 86 }, { t: 'Ubicación', w: 92 },
    { t: 'Módulo / tipo', w: 88 }, { t: 'Prioridad', w: 46 }, { t: 'Estado', w: 58 }, { t: 'Descripción', w: 110 }, { t: 'Trabajo realizado', w: 112 }, { t: 'Técnico', w: 66 }
  ] : [
    { t: 'ID', w: 46 }, { t: 'Fechas', w: 82 }, { t: 'Área / reportó', w: 92 }, { t: 'Ubicación', w: 98 },
    { t: 'Módulo / tipo', w: 92 }, { t: 'Prioridad', w: 44 }, { t: 'Descripción', w: 124 }, { t: 'Trabajo realizado', w: 132 }, { t: 'Técnico', w: 76 }
  ];
  const COL_PRIO = 5, COL_ESTADO = todos ? 6 : -1;
  const TAM = 7.6, LH = 9.4, PAD = 4;

  const celdas = (x) => {
    const fechas = 'Rep.: ' + fechaPdf(x.fechaReporte, true, true) +
      (x.fechaCierre ? '\nCerr.: ' + fechaPdf(x.fechaCierre, true, true) + '\nTiempo: ' + duracion(x.horas) : '');
    const c = [
      x.id, fechas,
      x.area + (x.reportadoPor ? '\n' + x.reportadoPor : ''),
      (x.torre ? x.torre.split(',')[0] + (x.servicio ? ' · ' + x.servicio : '') + '\n' : (x.servicio ? x.servicio + '\n' : '')) + 'Piso ' + x.piso + ' · ' + x.ubicacion,
      x.modulo + '\n' + x.tipo,
      x.prioridad
    ];
    if (todos) c.push(x.estado || '');
    c.push(x.descripcion, (x.motivoPausa ? 'En pausa: ' + x.motivoPausa + (x.trabajo || x.comentario ? '\n' : '') : '') + (x.trabajo || '') + (x.comentario ? '\nComentario del líder: ' + x.comentario : ''), x.tecnico || (todos ? 'Sin asignar' : ''));
    return c;
  };

  // Líneas verticales entre columnas, de arriba a abajo de la fila
  function lineasColumnas(y0, y1, color, grosor) {
    let cx = M;
    columnas.forEach((c, j) => { if (j > 0) pdf.linea(cx, y0, cx, y1, color, grosor); cx += c.w; });
  }
  function encabezadoTabla(y) {
    pdf.rect(M, y, ANCHO, 20, AZUL);
    let cx = M;
    columnas.forEach((c) => { pdf.texto(cx + PAD, y + 13.5, c.t, 8, { negrita: true, color: [255, 255, 255] }); cx += c.w; });
    lineasColumnas(y, y + 20, [255, 255, 255], 0.5);
    return y + 20;
  }
  function nuevaPagina(primera) {
    pdf.nuevaPagina();
    if (primera) {
      if (logo) pdf.imagen(logo, M, 22, 46, 46);
      pdf.texto(M + 58, 42, titulo, 19, { negrita: true, color: AZUL });
      pdf.texto(M + 58, 60, (CFG.NOMBRE_CLINICA || 'Clínica San José de Cúcuta') + '  ·  ' + moduloTxt, 10, { color: NEGRO });
      pdf.texto(M + ANCHO, 42, rango, 10.5, { negrita: true, color: NEGRO, alinear: 'derecha' });
      pdf.texto(M + ANCHO, 60, 'Generado el ' + fechaPdf(new Date().toISOString(), true) + ' por ' + (datos.generadoPor || ''), 8.5, { color: NEGRO, alinear: 'derecha' });
      pdf.linea(M, 78, M + ANCHO, 78, AZUL, 1.2);
      let resumen;
      if (todos) {
        const cuenta = (est) => lista.filter((x) => est.indexOf(x.estado) >= 0).length;
        resumen = 'Total: ' + lista.length + ' reportes   ·   Pendientes: ' + cuenta(['Pendiente', 'Reabierta']) +
          '   ·   En curso: ' + cuenta(['Asignada', 'En proceso']) + '   ·   En pausa: ' + cuenta(['En pausa']) + '   ·   Por confirmar: ' + cuenta(['Por confirmar']) +
          '   ·   Cerradas: ' + cuenta(['Cerrada']) + '   ·   Canceladas: ' + cuenta(['Cancelada']);
      } else {
        resumen = 'Total: ' + lista.length + ' actividades terminadas   ·   Tiempo promedio de cierre: ' + duracion(promedio);
      }
      if (datos.modulo === 'Todos') {
        resumen += '   ·   ' + E.config.modulos.map((m) => m + ': ' + lista.filter((x) => x.modulo === m).length).join('   ·   ');
      }
      const lineasResumen = pdf.partir(resumen, ANCHO, 9, true);
      lineasResumen.forEach((l, k) => pdf.texto(M, 96 + k * 12, l, 9, { negrita: true, color: NEGRO }));
      return encabezadoTabla(106 + (lineasResumen.length - 1) * 12);
    }
    if (logo) pdf.imagen(logo, M, 16, 24, 24);
    pdf.texto(M + 32, 32, titulo + '  ·  ' + moduloTxt + '  ·  ' + rango, 9, { negrita: true, color: AZUL });
    return encabezadoTabla(48);
  }
  function cerrarTabla(yIni, yFin) {
    // Marco exterior de la tabla en esta página
    pdf.linea(M, yIni, M, yFin, LINEA, 1); pdf.linea(M + ANCHO, yIni, M + ANCHO, yFin, LINEA, 1);
    pdf.linea(M, yFin, M + ANCHO, yFin, LINEA, 1);
  }

  let y = nuevaPagina(true), yTabla = y - 20;
  lista.forEach((x, i) => {
    const textos = celdas(x);
    let lineas = textos.map((t, j) => pdf.partir(t, columnas[j].w - 2 * PAD, TAM, j === 0 || j === COL_PRIO || j === COL_ESTADO));
    const maxLineas = Math.floor((PIE - 70 - 2 * PAD) / LH);
    lineas = lineas.map((l) => l.length > maxLineas ? l.slice(0, maxLineas - 1).concat(['(continúa en la hoja de cálculo)']) : l);
    const alto = Math.max(...lineas.map((l) => l.length)) * LH + 2 * PAD;
    if (y + alto > PIE) { cerrarTabla(yTabla, y); y = nuevaPagina(false); yTabla = y - 20; }
    if (i % 2 === 1) pdf.rect(M, y, ANCHO, alto, [236, 242, 249]);
    let cx = M;
    lineas.forEach((ls, j) => {
      let color = NEGRO;
      if (j === COL_PRIO) color = COLOR_PRIORIDAD_PDF[x.prioridad] || NEGRO;
      if (j === COL_ESTADO) color = COLOR_ESTADO_PDF[x.estado] || NEGRO;
      const opc = { negrita: j === 0 || j === COL_PRIO || j === COL_ESTADO, color };
      ls.forEach((l, k) => pdf.texto(cx + PAD, y + PAD + 7 + k * LH, l, TAM, opc));
      cx += columnas[j].w;
    });
    lineasColumnas(y, y + alto, LINEA, 0.5);
    pdf.linea(M, y + alto, M + ANCHO, y + alto, LINEA, 0.9); // separación entre reportes
    y += alto;
  });
  cerrarTabla(yTabla, y);

  const total = pdf.paginas.length;
  pdf.paginas.forEach((pag, i) => {
    pdf.actual = pag;
    pdf.texto(M, 578, 'Solicitudes CSJ · ' + (CFG.NOMBRE_CLINICA || ''), 7.5, { color: NEGRO });
    pdf.texto(M + ANCHO, 578, 'Página ' + (i + 1) + ' de ' + total, 7.5, { color: NEGRO, alinear: 'derecha' });
  });
  return pdf.generar(titulo + ' - ' + moduloTxt + ' - ' + rango);
}

// ----------------------- reporte de turno de mantenimiento -----------------------
const ICONO_TURNO = { 'Mañana': () => ICO.sol, 'Tarde': () => ICO.atardecer, 'Noche': () => ICO.luna };
const RESUMEN_TURNO = { 'Mañana': 'Equipos críticos', 'Tarde': 'Lavado de trampas', 'Noche': 'Planta de diálisis y subestación' };
const CLASE_EQUIPO = { 'Normal': 'eq-normal', 'Con observaciones': 'eq-obs', 'Fuera de servicio': 'eq-fuera' };
function fechaLarga(k) {
  const d = new Date(k + 'T12:00:00');
  const t = d.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function chipEquipo(estado) {
  return '<span class="chip-eq ' + (CLASE_EQUIPO[estado] || 'eq-pend') + '">' + esc(estado || 'Pendiente') + '</span>';
}
function barraAvance(hechos, total) {
  const pct = total ? Math.round(hechos * 100 / total) : 0;
  return '<div class="avance"><div class="avance-barra"><div style="width:' + pct + '%"></div></div><span>' + hechos + ' de ' + total + ' equipos</span></div>';
}

async function vistaTurnos() {
  if (!esTecnicoTurnos()) { location.replace('#/'); return; }
  ponerBarra('Reporte turno mantenimiento', true);
  cargando();
  const d = await apiRapido('turnosHoy');
  // (datos guardados de una versión anterior traían un solo total para los tres turnos)
  [].concat(d.turnos, d.abiertos || []).forEach((t) => { if (t.total === undefined) t.total = d.totalEquipos || 0; });
  let html = cabeceraPagina(ICO.turno, 'Reporte turno mantenimiento', fechaLarga(d.fecha) + '. Elija su turno y revise cada equipo de la ronda.');
  (d.abiertos || []).forEach((t) => {
    html += '<a class="aviso aviso-accion turno-abierto" href="#/turno/' + encodeURIComponent(t.id) + '"><div><strong>Tiene un turno sin finalizar</strong><br>' +
      '<span class="suave">Turno ' + esc(t.turno.toLowerCase()) + ' del ' + esc(fechaDia(t.fecha)) + ' · ' + t.revisados + ' de ' + t.total + ' equipos</span></div>' +
      '<span class="btn btn-pri">Continuar</span></a>';
  });
  html += '<div class="turnos-grid">' + d.turnos.map((t) => {
    const fin = t.estado === 'Finalizado', curso = t.estado === 'En curso';
    return '<button type="button" class="turno-card turno-' + sinTildes(t.turno) + (fin ? ' hecho' : '') + '" data-turno="' + esc(t.turno) + '" data-id="' + esc(t.id || '') + '">' +
      '<span class="turno-ico">' + ICONO_TURNO[t.turno]() + '</span>' +
      '<span class="turno-nombre">Turno ' + esc(t.turno.toLowerCase()) + '</span>' +
      '<span class="turno-estado">' + (fin ? ICO.check + 'Registrado' : curso ? 'En curso' : 'Sin iniciar') + '</span>' +
      '<span class="turno-pie">' + esc(RESUMEN_TURNO[t.turno] || '') + '</span>' +
      (t.id ? barraAvance(t.revisados, t.total) : '<span class="turno-pie">' + t.total + ' por revisar</span>') +
      (t.fueraServicio || t.conObservaciones ? '<span class="turno-novedad">' + ICO.alerta + (t.fueraServicio + t.conObservaciones) + ' con novedad</span>' : '') +
      '<span class="btn ' + (fin ? 'btn-borde' : 'btn-pri') + ' turno-btn">' + (fin ? 'Ver reporte' : curso ? 'Continuar ronda' : 'Iniciar ronda') + ICO.flecha + '</span></button>';
  }).join('') + '</div>';
  html += '<p class="suave pequeno">Cada equipo lleva su lista de verificación, el estado, observaciones y foto obligatoria. ' +
    'Si un equipo queda con observaciones o fuera de servicio, el líder de mantenimiento recibe un aviso de inmediato.</p>';
  pintar(html);
  $$('.turno-card').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.id) { location.hash = '#/turno/' + encodeURIComponent(b.dataset.id); return; }
    pedirNombreTurno('Turno ' + b.dataset.turno.toLowerCase()).then((nombre) => {
      if (!nombre) return;
      conBoton(b, 'Iniciando…', async () => {
        try { const r = await api('iniciarTurno', { turno: b.dataset.turno, nombre }); location.hash = '#/turno/' + encodeURIComponent(r.id); }
        catch (e) { mostrarError(e.message); }
      });
    });
  }));
}

/** Pide el nombre del técnico que hace el turno (recuerda el último escrito en este celular). */
async function pedirNombreTurno(titulo, actual) {
  const nombre = await pedirTexto({ titulo, mensaje: '¿Quién hace el turno? Escriba el nombre del técnico.', boton: 'Continuar', requerido: true,
    linea: true, placeholder: 'Nombre del técnico', valor: actual || leer('nombreTurno') || nombreSaludo(E.usuario) || '' });
  if (nombre) guardar('nombreTurno', nombre);
  return nombre;
}

/** Detalle de una inspección ya guardada (para consultar). */
function tablaLecturas(lecturas) {
  if (!lecturas || !lecturas.length) return '';
  return '<dl class="lecturas-ver">' + lecturas.map((l) => '<div><dt>' + esc(l.nombre) + '</dt><dd>' + esc(l.valor) + (l.unidad ? ' <small>' + esc(l.unidad) + '</small>' : '') + '</dd></div>').join('') + '</dl>';
}

function inspeccionDetalle(x) {
  return '<div class="insp-detalle">' + tablaLecturas(x.lecturas) +
    '<ul class="verif-lista">' + x.verificacion.map((v) => '<li class="' + (v.ok ? 'ok' : 'no') + '">' + (v.ok ? ICO.check : '<b>✕</b>') + esc(v.item) + '</li>').join('') + '</ul>' +
    (x.observaciones ? '<p class="insp-obs"><strong>Observaciones:</strong> ' + esc(x.observaciones) + '</p>' : '') +
    galeria(x.fotos || [], 'Foto de ' + x.equipo) +
    '<p class="suave pequeno">Revisado ' + esc(fechaCorta(x.fecha)) + '</p></div>';
}

/** Arma el árbol de la ronda: grupos (que se despliegan) y equipos, en el orden de la hoja. */
function arbolRonda(equipos) {
  const raiz = { hijos: [] };
  equipos.forEach((e, i) => {
    let nodo = raiz;
    (e.grupo || []).forEach((g, k) => {
      let h = nodo.hijos.find((x) => x.grupo && x.nombre === g);
      if (!h) { h = { grupo: true, nombre: g, ruta: e.grupo.slice(0, k + 1).join(' > '), hijos: [] }; nodo.hijos.push(h); }
      nodo = h;
    });
    nodo.hijos.push({ e, i });
  });
  return raiz.hijos;
}
function hojasDe(nodo) { return nodo.grupo ? nodo.hijos.reduce((a, h) => a.concat(hojasDe(h)), []) : [nodo]; }
const GRUPOS_ABIERTOS = new Set(); // grupos que el técnico dejó abiertos (se conservan al volver de una inspección)

async function vistaTurno(id) {
  cargando();
  const t = await apiRapido('turno', { id });
  ponerBarra('Turno ' + t.turno.toLowerCase(), true);
  const porEquipo = {};
  t.inspecciones.forEach((x) => { porEquipo[x.equipo] = x; });
  const total = t.estado === 'Finalizado' ? t.inspecciones.length : t.equipos.length;
  const hechos = t.equipos.filter((e) => porEquipo[e.clave]).length;
  let html = '<section class="ronda-cab"><div class="ronda-ico">' + ICONO_TURNO[t.turno]() + '</div><div class="ronda-txt">' +
    '<h1>Ronda de turno ' + esc(t.turno.toLowerCase()) + '</h1>' +
    '<p>' + ICO.calendario + esc(fechaLarga(t.fecha)) + '</p>' +
    '<p class="ronda-tecnico">' + ICO.persona + 'Técnico: <strong>' + esc(t.tecnicoNombre) + '</strong>' +
      (t.puedeEditar ? '<button type="button" class="btn-link" id="btn-nombre-turno">Cambiar</button>' : '') + '</p>' +
    barraAvance(hechos, total) + '</div>' +
    '<span class="ronda-estado ' + (t.estado === 'Finalizado' ? 'fin' : '') + '">' + esc(t.estado) + '</span></section>';
  if (t.puedeEditar) html += '<p class="suave">Toque cada equipo para revisarlo; los grupos se despliegan. La foto es obligatoria en todos.</p>';

  const fila = (nodo, nivel) => {
    if (nodo.grupo) {
      const hojas = hojasDe(nodo);
      const listos = hojas.filter((h) => porEquipo[h.e.clave]);
      const novedad = listos.filter((h) => porEquipo[h.e.clave].estado !== 'Normal').length;
      const completo = listos.length === hojas.length;
      const abierto = GRUPOS_ABIERTOS.has(t.id + '|' + nodo.ruta) || (!t.puedeEditar && novedad > 0);
      const chip = completo ? (novedad ? '<span class="chip-eq eq-obs">' + novedad + ' con novedad</span>' : '<span class="chip-eq eq-normal">Revisado</span>')
        : '<span class="chip-eq eq-pend">' + listos.length + ' de ' + hojas.length + '</span>';
      return '<details class="grupo-eq nivel-' + nivel + '" data-ruta="' + esc(nodo.ruta) + '"' + (abierto ? ' open' : '') + '>' +
        '<summary class="equipo-fila grupo-fila"><span class="eq-ico">' + iconoEquipo(nodo.nombre, nodo.ruta) + '</span>' +
        '<span class="eq-txt"><strong>' + esc(nodo.nombre) + '</strong><small>' + hojas.length + (/trampa/i.test(nodo.ruta) ? (hojas.length === 1 ? ' lugar' : ' lugares') : (hojas.length === 1 ? ' equipo' : ' equipos')) + '</small></span>' +
        chip + '<span class="eq-ir grupo-flecha">' + ICO.abrir + '</span></summary>' +
        '<div class="grupo-hijos">' + nodo.hijos.map((h) => fila(h, nivel + 1)).join('') + '</div></details>';
    }
    const { e, i } = nodo;
    const x = porEquipo[e.clave];
    const cuerpo = '<span class="eq-ico">' + iconoEquipo(e.equipo, e.grupo.join(' ')) + '</span><span class="eq-txt"><strong>' + esc(e.equipo) + '</strong>' +
      (e.ubicacion ? '<small>' + ICO.pin + esc(e.ubicacion) + '</small>' : '') +
      (e.lecturas && e.lecturas.length ? '<small class="eq-lect">' + (x && x.lecturas.length ? esc(x.lecturas.map((l) => l.valor + (l.unidad ? ' ' + l.unidad : '')).join(' · '))
        : e.lecturas.length === 1 ? 'Anotar ' + esc(e.lecturas[0].unidad || e.lecturas[0].nombre) : 'Anotar ' + e.lecturas.length + ' lecturas') + '</small>' : '') +
      '</span>' + chipEquipo(x && x.estado);
    if (t.puedeEditar) return '<a class="equipo-fila" data-clave="' + esc(e.clave) + '" href="#/turno/' + encodeURIComponent(t.id) + '/' + i + '">' + cuerpo + '<span class="eq-ir">' + ICO.derecha + '</span></a>';
    return '<details class="equipo-fila equipo-ver"' + (x && x.estado !== 'Normal' ? ' open' : '') + '><summary>' + cuerpo + '</summary>' + (x ? inspeccionDetalle(x) : '<p class="suave">Sin revisar.</p>') + '</details>';
  };
  html += '<div class="equipos-lista">' + arbolRonda(t.equipos).map((n) => fila(n, 0)).join('') + '</div>';
  if (t.novedades) html += '<h3 class="subtitulo">Novedades del turno</h3><p class="texto-largo">' + esc(t.novedades) + '</p>';
  if (t.fin) html += '<p class="suave pequeno">Iniciado ' + esc(fechaCorta(t.inicio)) + ' · finalizado ' + esc(fechaCorta(t.fin)) + '</p>';
  if (t.puedeEditar) {
    const listo = hechos === t.equipos.length;
    html += '<button type="button" class="btn btn-pri btn-ancho btn-finalizar" id="btn-finalizar"' + (listo ? '' : ' aria-disabled="true"') + '>' + ICO.bandera + 'Finalizar recorrido</button>' +
      (listo ? '' : '<p class="suave pequeno centro">Faltan ' + (t.equipos.length - hechos) + ' equipos por revisar.</p>');
  }
  pintar(html);
  $$('.grupo-eq').forEach((d) => d.addEventListener('toggle', () => {
    const k = t.id + '|' + d.dataset.ruta;
    if (d.open) GRUPOS_ABIERTOS.add(k); else GRUPOS_ABIERTOS.delete(k);
  }));
  // Al volver de una inspección, se ve el equipo que se acaba de revisar
  if (E.ultimoEquipo) {
    const el = $$('.equipo-fila[data-clave]').find((a) => a.dataset.clave === E.ultimoEquipo);
    E.ultimoEquipo = null;
    if (el) el.scrollIntoView({ block: 'center' });
  }
  const bn = $('#btn-nombre-turno');
  if (bn) bn.addEventListener('click', async () => {
    const nombre = await pedirNombreTurno('Técnico del turno', t.tecnicoNombre);
    if (!nombre || nombre === t.tecnicoNombre) return;
    try { await api('nombreTurno', { id: t.id, nombre }); toast('Nombre actualizado'); vistaTurno(t.id); } catch (e) { mostrarError(e.message); }
  });
  const bf = $('#btn-finalizar');
  if (bf) bf.addEventListener('click', async () => {
    if (hechos < t.equipos.length) { mostrarError('Revise todos los equipos antes de finalizar (faltan ' + (t.equipos.length - hechos) + ')'); return; }
    const novedades = await pedirTexto({ titulo: 'Finalizar recorrido', mensaje: 'Si hubo algo más durante el turno, escríbalo aquí (opcional).', boton: 'Finalizar turno', placeholder: 'Novedades generales del turno' });
    if (novedades === null) return;
    conBoton(bf, 'Finalizando…', async () => {
      try { const r = await api('finalizarTurno', { id: t.id, novedades }); pantallaTurnoRegistrado(r); refrescarResumen(); }
      catch (e) { mostrarError(e.message); }
    });
  });
}

function pantallaTurnoRegistrado(r) {
  ponerBarra('Reporte turno mantenimiento', true);
  pintar('<section class="turno-ok"><div class="ok-ico">' + ICO.check + '</div><h1>¡Turno registrado!</h1>' +
    '<p>La información de la ronda quedó guardada correctamente.</p>' +
    '<dl class="ok-resumen">' + dato('Turno', r.turno) + dato('Técnico', r.tecnicoNombre) + dato('Fecha', fechaLarga(r.fecha)) + dato('Equipos revisados', String(r.revisados)) +
    dato('Con observaciones', String(r.conObservaciones)) + dato('Fuera de servicio', String(r.fueraServicio)) + dato('Finalizado', fechaCorta(r.fin)) + '</dl>' +
    '<a class="btn btn-pri btn-ancho" href="#/">Continuar</a></section>');
}

async function vistaInspeccion(id, indice) {
  cargando();
  const t = await apiRapido('turno', { id });
  const e = t.equipos[Number(indice)];
  if (!t.puedeEditar || !e) { location.replace('#/turno/' + encodeURIComponent(id)); return; }
  ponerBarra('Inspección de equipo', true);
  const x = t.inspecciones.find((i) => i.equipo === e.clave);
  const marcado = (item) => x ? x.verificacion.some((v) => v.item === item && v.ok) : false;
  const valorDe = (nombre) => { const l = x && x.lecturas.find((v) => v.nombre === nombre); return l ? l.valor : ''; };
  let html = '<section class="insp-cab"><span class="insp-ico">' + iconoEquipo(e.equipo, e.grupo.join(' ')) + '</span><div>' +
    (e.grupo.length ? '<p class="insp-ruta">' + esc(e.grupo.join(' › ')) + '</p>' : '') + '<h1>' + esc(e.equipo) + '</h1>' +
    (e.ubicacion ? '<p>' + ICO.pin + esc(e.ubicacion) + '</p>' : '') + '<p class="suave">Turno ' + esc(t.turno.toLowerCase()) + ' · ' + esc(fechaLarga(t.fecha)) + '</p></div></section>' +
    '<form id="form-insp" class="formulario" novalidate>';
  if (e.parametros.length) html += '<div class="campo"><span class="etiqueta">Parámetros de referencia</span><ul class="parametros">' + e.parametros.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul></div>';
  if (e.lecturas.length) {
    html += '<div class="campo"><span class="etiqueta">Lecturas del equipo</span><div class="lecturas">' + e.lecturas.map((l, k) =>
      '<label class="lectura"><span>' + esc(l.nombre) + '</span><span class="lectura-caja"><input name="lect' + k + '" inputmode="decimal" autocomplete="off" maxlength="12" value="' + esc(valorDe(l.nombre)) + '"' +
      (l.referencia ? ' placeholder="' + esc(l.referencia) + '"' : '') + ' data-nombre="' + esc(l.nombre) + '">' + (l.unidad ? '<b>' + esc(l.unidad) + '</b>' : '') + '</span>' +
      (l.referencia ? '<small>Referencia: ' + esc(l.referencia) + (l.unidad ? ' ' + esc(l.unidad) : '') + '</small>' : '') + '</label>').join('') + '</div></div>';
  }
  if (e.verificaciones.length) {
    html += '<div class="campo"><span class="etiqueta">Lista de verificación</span><div class="verif-ops">' + e.verificaciones.map((v) =>
      '<label class="verif-op"><input type="checkbox" name="verif" value="' + esc(v) + '"' + (marcado(v) ? ' checked' : '') + '><span class="verif-caja">' + ICO.check + '</span><span>' + esc(v) + '</span></label>').join('') + '</div></div>';
  }
  html += '<div class="campo"><span class="etiqueta">Estado del equipo</span><div class="estado-eq">' +
    [['Normal', 'eq-normal', ICO.check], ['Con observaciones', 'eq-obs', ICO.alerta], ['Fuera de servicio', 'eq-fuera', '<b class="x">✕</b>']].map(([v, c, ico]) =>
      '<label class="estado-op ' + c + '"><input type="radio" name="estado" value="' + v + '"' + (x && x.estado === v ? ' checked' : '') + '><span>' + ico + v + '</span></label>').join('') + '</div></div>' +
    '<label>Observaciones<textarea name="observaciones" rows="3" maxlength="1000" placeholder="Sin novedades.">' + esc(x ? x.observaciones : '') + '</textarea></label>';
  if (x && x.fotos.length) html += '<div class="campo"><span class="etiqueta">Fotos guardadas</span>' + galeria(x.fotos, 'Foto de ' + e.equipo) + '<p class="suave pequeno">Si agrega fotos nuevas, reemplazan a estas.</p></div>';
  html += campoFoto('fotos', x && x.fotos.length ? 'Fotos nuevas (opcional, hasta 3)' : 'Registro fotográfico (obligatorio, hasta 3)') +
    '<button class="btn btn-pri btn-ancho" type="submit">' + ICO.check + 'Guardar inspección</button></form>';
  pintar(html);
  const f = $('#form-insp');
  conectarFoto(f, 'fotos');
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const estado = ($('input[name=estado]:checked', f) || {}).value;
    if (!estado) { mostrarError('Elija el estado del equipo'); return; }
    if (estado !== 'Normal' && !f.observaciones.value.trim()) { mostrarError('Escriba las observaciones del equipo'); return; }
    const lecturas = {};
    const sinLeer = [];
    $$('.lectura input', f).forEach((inp) => {
      const v = inp.value.trim().replace(/\s+/g, '');
      if (!v) sinLeer.push(inp.dataset.nombre);
      else if (!/^-?\d+([.,]\d+)?$/.test(v)) sinLeer.push(inp.dataset.nombre + ' (solo el número)');
      lecturas[inp.dataset.nombre] = v;
    });
    if (sinLeer.length) { mostrarError('Escriba las lecturas: ' + sinLeer.join(', ')); return; }
    const nuevas = (f._fotos.fotos || []).length;
    if (!nuevas && !(x && x.fotos.length)) { mostrarError('La foto del equipo es obligatoria'); return; }
    await conBoton($('button[type=submit]', f), 'Guardando…', async () => {
      try {
        const fotos = await fotosDe(f, 'fotos');
        await api('guardarInspeccion', { id: t.id, equipo: e.clave, estado, observaciones: f.observaciones.value.trim(),
          marcados: $$('input[name=verif]:checked', f).map((c) => c.value), fotos, lecturas });
        toast(e.equipo + ': inspección guardada' + (estado !== 'Normal' ? '. El líder fue notificado.' : ''));
        E.ultimoEquipo = e.clave;
        location.hash = '#/turno/' + encodeURIComponent(t.id);
      } catch (err) { mostrarError(err.message); }
    });
  });
}

// Historial de turnos (líder de mantenimiento y Admin)
function rangoPeriodo(p) {
  const hoy = new Date();
  if (p === 'hoy') return [diaLocal(hoy), diaLocal(hoy)];
  if (p === 'semana') return [diaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - ((hoy.getDay() + 6) % 7))), diaLocal(hoy)];
  if (p === 'todo') return ['2000-01-01', diaLocal(hoy)];
  return [diaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), diaLocal(hoy)];
}

async function vistaHistorialTurnos(periodo) {
  if (!veTurnos()) { location.replace('#/'); return; }
  const p = PERIODOS.some((x) => x[0] === periodo) ? periodo : 'semana';
  ponerBarra('Turnos de mantenimiento', true);
  document.body.classList.add('en-historial');
  cargando();
  const [desde, hasta] = rangoPeriodo(p);
  const d = await apiRapido('historialTurnos', { desde, hasta });
  const l = d.lista;
  const suma = (k) => l.reduce((a, t) => a + (t[k] || 0), 0);
  let html = cabeceraPagina(ICO.turno, 'Turnos de mantenimiento', 'Rondas de equipos de los técnicos en los turnos de mañana, tarde y noche.') +
    '<nav class="pestanas">' + PERIODOS.map(([id, t]) => '<a href="#/turnos-historial/' + id + '" class="' + (id === p ? 'activa' : '') + '">' + t + '</a>').join('') + '</nav>' +
    botonPdf().replace('Descargar historial en PDF', 'Descargar turnos en PDF') +
    '<section class="kpis">' + kpi('Turnos', l.length, l.filter((t) => t.estado === 'En curso').length + ' en curso') +
    kpi('Equipos revisados', suma('revisados'), '') + kpi('Con observaciones', suma('conObservaciones'), '') + kpi('Fuera de servicio', suma('fueraServicio'), '') + '</section>';
  if (!l.length) html += vacio('No hay reportes de turno en este periodo.');
  let diaActual = '';
  html += '<div class="turnos-lista">' + l.map((t) => {
    let cab = '';
    if (t.fecha !== diaActual) { diaActual = t.fecha; cab = '<h3 class="subtitulo">' + esc(fechaLarga(t.fecha)) + '</h3>'; }
    const nov = t.conObservaciones + t.fueraServicio;
    return cab + '<a class="turno-fila" href="#/turno/' + encodeURIComponent(t.id) + '"><span class="turno-ico">' + ICONO_TURNO[t.turno]() + '</span>' +
      '<span class="turno-fila-txt"><strong>Turno ' + esc(t.turno.toLowerCase()) + '</strong><small>' + ICO.persona + esc(t.tecnicoNombre) + ' · ' + t.revisados + ' equipos</small></span>' +
      (t.fueraServicio ? '<span class="chip-eq eq-fuera">' + t.fueraServicio + ' fuera de servicio</span>' : '') +
      (t.conObservaciones ? '<span class="chip-eq eq-obs">' + t.conObservaciones + ' con observaciones</span>' : '') +
      (!nov && t.estado === 'Finalizado' ? '<span class="chip-eq eq-normal">Sin novedad</span>' : '') +
      '<span class="ronda-estado ' + (t.estado === 'Finalizado' ? 'fin' : '') + '">' + esc(t.estado) + '</span><span class="eq-ir">' + ICO.derecha + '</span></a>';
  }).join('') + '</div>';
  html += historicoLecturas(d.lecturas || []);
  pintar(html);
  $('#btn-pdf').addEventListener('click', abrirPdfTurnos);
}

/** Lecturas agrupadas por equipo, en el orden en que se tomaron. */
function lecturasPorEquipo(lecturas) {
  const grupos = [];
  lecturas.forEach((r) => {
    let g = grupos.find((x) => x.equipo === r.equipo);
    if (!g) { g = { equipo: r.equipo, columnas: [], filas: [] }; grupos.push(g); }
    r.valores.forEach((v) => { if (!g.columnas.some((c) => c.nombre === v.nombre)) g.columnas.push({ nombre: v.nombre, unidad: v.unidad }); });
    g.filas.push(r);
  });
  // Primero los que tienen más lecturas (por ejemplo, el chiller de resonador)
  return grupos.sort((a, b) => b.columnas.length - a.columnas.length);
}

/** Histórico de lecturas (chiller de resonador, presión de los hidroacumuladores…): una tabla por equipo. */
function historicoLecturas(lecturas) {
  if (!lecturas.length) return '';
  return '<h3 class="subtitulo">Histórico de lecturas</h3><div class="lect-hist-lista">' + lecturasPorEquipo(lecturas).map((g, n) => {
    const partes = g.equipo.split(' > ');
    const nombre = partes.pop();
    return '<details class="lect-hist"' + (n === 0 ? ' open' : '') + '><summary><span class="eq-ico">' + iconoEquipo(nombre, partes.join(' ')) + '</span>' +
      '<span class="eq-txt"><strong>' + esc(nombre) + '</strong><small>' + esc(partes.length ? partes.join(' › ') + ' · ' : '') + g.filas.length + (g.filas.length === 1 ? ' registro' : ' registros') + '</small></span>' +
      '<span class="eq-ir grupo-flecha">' + ICO.abrir + '</span></summary>' +
      '<div class="tabla-scroll"><table class="tabla-lect"><thead><tr><th>Fecha</th><th>Turno</th>' +
      g.columnas.map((c) => '<th>' + esc(c.nombre) + (c.unidad ? '<small>' + esc(c.unidad) + '</small>' : '') + '</th>').join('') + '</tr></thead><tbody>' +
      g.filas.slice().reverse().map((r) => '<tr><td>' + esc(fechaCorta2(r.dia)) + '<small>' + esc(r.tecnico) + '</small></td><td>' + esc(r.turno) + '</td>' +
        g.columnas.map((c) => { const v = r.valores.find((x) => x.nombre === c.nombre); return '<td>' + esc(v ? v.valor : '—') + '</td>'; }).join('') + '</tr>').join('') +
      '</tbody></table></div></details>';
  }).join('') + '</div>';
}

function abrirPdfTurnos() {
  const r = (p) => rangoPeriodo(p);
  const hoy = new Date();
  const lunes = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - ((hoy.getDay() + 6) % 7));
  const rangos = {
    'hoy': r('hoy'), 'esta-semana': r('semana'),
    'semana-anterior': [diaLocal(new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() - 7)), diaLocal(new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() - 1))],
    'este-mes': r('mes'), 'mes-anterior': [diaLocal(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)), diaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 0))], 'todo': r('todo')
  };
  const m = abrirModal('<h3>Descargar turnos en PDF</h3>' +
    '<label>Turno<select id="pdf-turno"><option value="">Todos los turnos</option><option>Mañana</option><option>Tarde</option><option>Noche</option></select></label>' +
    '<div class="atajos-fecha"><button type="button" data-r="hoy">Hoy</button><button type="button" data-r="esta-semana" class="activo">Esta semana</button><button type="button" data-r="semana-anterior">Semana anterior</button><button type="button" data-r="este-mes">Este mes</button><button type="button" data-r="mes-anterior">Mes anterior</button><button type="button" data-r="todo">Todo</button></div>' +
    '<div class="fila-fechas"><label>Desde<input type="date" id="pdf-desde" value="' + rangos['esta-semana'][0] + '"></label>' +
    '<label>Hasta<input type="date" id="pdf-hasta" value="' + rangos['esta-semana'][1] + '"></label></div>' +
    '<div class="modal-botones"><button type="button" class="btn btn-sec" id="modal-no">Cancelar</button>' +
    '<button type="button" class="btn btn-pri" id="pdf-generar">Descargar PDF</button></div>');
  $('#modal-no', m).addEventListener('click', cerrarModal);
  $$('.atajos-fecha button', m).forEach((b) => b.addEventListener('click', () => {
    $$('.atajos-fecha button', m).forEach((x) => x.classList.toggle('activo', x === b));
    $('#pdf-desde', m).value = rangos[b.dataset.r][0]; $('#pdf-hasta', m).value = rangos[b.dataset.r][1];
  }));
  const gen = $('#pdf-generar', m);
  gen.addEventListener('click', () => conBoton(gen, 'Generando…', async () => {
    try {
      const desde = $('#pdf-desde', m).value, hasta = $('#pdf-hasta', m).value;
      if (!desde || !hasta) throw new Error('Elija las dos fechas');
      const datos = await api('historialTurnos', { desde, hasta, turno: $('#pdf-turno', m).value, conInspecciones: true });
      if (!datos.lista.length) throw new Error('No hay reportes de turno en ese rango de fechas.');
      const bytes = await construirPdfTurnos(datos);
      descargarArchivo(bytes, ('turnos-mantenimiento_' + (datos.turno === 'Todos' ? '' : datos.turno + '_') + (datos.desde <= '2000-01-01' ? 'desde-el-inicio' : datos.desde) + '_a_' + datos.hasta)
        .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_.-]+/g, '-').toLowerCase() + '.pdf');
      cerrarModal();
      toast('PDF descargado: ' + datos.lista.length + ' turnos');
    } catch (e) { mostrarError(e.message); }
  }));
}

const COLOR_EQUIPO_PDF = { 'Normal': [25, 120, 60], 'Con observaciones': [170, 110, 0], 'Fuera de servicio': [192, 40, 30] };

/** PDF del historial de turnos: un bloque por turno con la tabla de sus equipos. */
async function construirPdfTurnos(datos) {
  const { PDFSimple } = await import('./pdf.js');
  const AZUL = [0, 51, 90], NEGRO = [0, 0, 0], LINEA = [0, 40, 80], CLARO = [228, 237, 248];
  const pdf = new PDFSimple(842, 595);
  const M = 28, ANCHO = 842 - 2 * M, PIE = 560;
  let logo = null;
  try { logo = pdf.agregarImagen(new Uint8Array(await (await fetch('logo-pdf.jpg')).arrayBuffer()), 160, 160); } catch (e) { /* sin logo */ }
  const lista = datos.lista.slice().sort((a, b) => (a.fecha + a.inicio).localeCompare(b.fecha + b.inicio));
  const rango = datos.desde <= '2000-01-01' ? 'Desde el inicio hasta el ' + fechaCorta2(datos.hasta) : 'Del ' + fechaCorta2(datos.desde) + ' al ' + fechaCorta2(datos.hasta);
  const titulo = 'Reporte de turnos de mantenimiento';
  const columnas = [{ t: 'Equipo', w: 150 }, { t: 'Estado', w: 82 }, { t: 'Lista de verificación y lecturas', w: 236 }, { t: 'Observaciones', w: 214 }, { t: 'Fotos', w: 40 }, { t: 'Hora', w: 64 }];
  const TAM = 7.8, LH = 9.6, PAD = 4;
  const suma = (k) => lista.reduce((a, t) => a + (t[k] || 0), 0);

  function encabezadoTabla(y) {
    pdf.rect(M, y, ANCHO, 18, AZUL);
    let cx = M;
    columnas.forEach((c, j) => { pdf.texto(cx + PAD, y + 12.5, c.t, 8, { negrita: true, color: [255, 255, 255] }); if (j) pdf.linea(cx, y, cx, y + 18, [255, 255, 255], 0.5); cx += c.w; });
    return y + 18;
  }
  function nuevaPagina(primera) {
    pdf.nuevaPagina();
    if (primera) {
      if (logo) pdf.imagen(logo, M, 22, 46, 46);
      pdf.texto(M + 58, 42, titulo, 19, { negrita: true, color: AZUL });
      pdf.texto(M + 58, 60, (CFG.NOMBRE_CLINICA || 'Clínica San José de Cúcuta') + '  ·  Mantenimiento e infraestructura' + (datos.turno !== 'Todos' ? '  ·  Turno ' + datos.turno.toLowerCase() : ''), 10, { color: NEGRO });
      pdf.texto(M + ANCHO, 42, rango, 10.5, { negrita: true, color: NEGRO, alinear: 'derecha' });
      pdf.texto(M + ANCHO, 60, 'Generado el ' + fechaPdf(new Date().toISOString(), true) + ' por ' + (datos.generadoPor || ''), 8.5, { color: NEGRO, alinear: 'derecha' });
      pdf.linea(M, 78, M + ANCHO, 78, AZUL, 1.2);
      pdf.texto(M, 96, 'Turnos: ' + lista.length + '   ·   Equipos revisados: ' + suma('revisados') + '   ·   Con observaciones: ' + suma('conObservaciones') +
        '   ·   Fuera de servicio: ' + suma('fueraServicio'), 9, { negrita: true, color: NEGRO });
      return 108;
    }
    if (logo) pdf.imagen(logo, M, 16, 24, 24);
    pdf.texto(M + 32, 32, titulo + '  ·  ' + rango, 9, { negrita: true, color: AZUL });
    return 48;
  }

  let y = nuevaPagina(true);
  lista.forEach((t) => {
    // Bloque del turno: franja con los datos y la tabla de equipos
    const filas = t.inspecciones.map((x) => {
      const cumple = x.verificacion.filter((v) => v.ok).map((v) => v.item);
      const noCumple = x.verificacion.filter((v) => !v.ok).map((v) => v.item);
      let verif = (cumple.length ? 'Cumple: ' + cumple.join(', ') : '') + (noCumple.length ? (cumple.length ? '\n' : '') + 'No cumple: ' + noCumple.join(', ') : '');
      if (x.lecturas && x.lecturas.length) verif += (verif ? '\n' : '') + 'Lecturas: ' + x.lecturas.map((l) => l.nombre + ' ' + l.valor + (l.unidad ? ' ' + l.unidad : '')).join('; ');
      const partes = x.equipo.split(' > ');
      const nombre = partes.pop();
      const celdas = [nombre + (partes.length ? '\n(' + partes.join(' › ') + ')' : ''), x.estado, verif || '-', x.observaciones || '-', String(x.fotos.length), fechaPdf(x.fecha, true, true).slice(9)];
      const lineas = celdas.map((c, j) => pdf.partir(c, columnas[j].w - 2 * PAD, TAM, j === 1));
      return { x, lineas, alto: Math.max(...lineas.map((l) => l.length)) * LH + 2 * PAD };
    });
    const novLineas = t.novedades ? pdf.partir('Novedades del turno: ' + t.novedades, ANCHO - 2 * PAD, 8.2) : [];
    const altoCab = 22;
    if (y + altoCab + 18 + (filas[0] ? filas[0].alto : 20) > PIE) y = nuevaPagina(false);
    y += 6;
    pdf.rect(M, y, ANCHO, altoCab, CLARO);
    pdf.linea(M, y, M + ANCHO, y, LINEA, 0.9);
    pdf.texto(M + PAD, y + 14.5, 'Turno ' + t.turno.toLowerCase() + '  ·  ' + fechaCorta2(t.fecha) + '  ·  Técnico: ' + t.tecnicoNombre, 9.5, { negrita: true, color: NEGRO });
    pdf.texto(M + ANCHO - PAD, y + 14.5, t.estado + (t.fin ? '  ·  ' + fechaPdf(t.inicio, true, true).slice(9) + ' a ' + fechaPdf(t.fin, true, true).slice(9) : '') + '  ·  ' + t.revisados + ' equipos', 8.5, { color: NEGRO, alinear: 'derecha' });
    y = encabezadoTabla(y + altoCab);
    let yIni = y;
    if (!filas.length) { pdf.texto(M + PAD, y + 13, 'Sin equipos revisados.', TAM, { color: NEGRO }); y += 20; }
    filas.forEach((f, i) => {
      if (y + f.alto > PIE) {
        pdf.linea(M, yIni, M, y, LINEA, 1); pdf.linea(M + ANCHO, yIni, M + ANCHO, y, LINEA, 1);
        y = encabezadoTabla(nuevaPagina(false)); yIni = y;
      }
      if (i % 2 === 1) pdf.rect(M, y, ANCHO, f.alto, [244, 247, 251]);
      let cx = M;
      f.lineas.forEach((ls, j) => {
        const color = j === 1 ? (COLOR_EQUIPO_PDF[f.x.estado] || NEGRO) : NEGRO;
        ls.forEach((l, k) => pdf.texto(cx + PAD, y + PAD + 7 + k * LH, l, TAM, { negrita: j === 0 || j === 1, color }));
        if (j) pdf.linea(cx, y, cx, y + f.alto, LINEA, 0.5);
        cx += columnas[j].w;
      });
      pdf.linea(M, y + f.alto, M + ANCHO, y + f.alto, LINEA, 0.9);
      y += f.alto;
    });
    pdf.linea(M, yIni, M, y, LINEA, 1); pdf.linea(M + ANCHO, yIni, M + ANCHO, y, LINEA, 1); pdf.linea(M, y, M + ANCHO, y, LINEA, 1);
    if (novLineas.length) {
      if (y + novLineas.length * 11 + 8 > PIE) y = nuevaPagina(false);
      novLineas.forEach((l, k) => pdf.texto(M + PAD, y + 13 + k * 11, l, 8.2, { color: NEGRO, negrita: k === 0 && false }));
      y += novLineas.length * 11 + 6;
    }
    y += 8;
  });

  // Histórico de lecturas: una tabla por equipo (fecha, turno, técnico y cada lectura)
  const grupos = lecturasPorEquipo(datos.lecturas || []);
  if (grupos.length) {
    y = nuevaPagina(false);
    pdf.texto(M, y + 8, 'Histórico de lecturas', 14, { negrita: true, color: AZUL });
    y += 20;
    grupos.forEach((g) => {
      const fijas = [{ t: 'Fecha', w: 62 }, { t: 'Turno', w: 52 }, { t: 'Técnico', w: 130 }];
      const resto = ANCHO - fijas.reduce((a, c) => a + c.w, 0);
      const cols = fijas.concat(g.columnas.map((c) => ({ t: c.nombre + (c.unidad ? ' (' + c.unidad + ')' : ''), w: resto / g.columnas.length })));
      const altoCab = Math.max(...cols.map((c) => pdf.partir(c.t, c.w - 2 * PAD, 7.8, true).length)) * 9.4 + 8;
      const cabTabla = (yy) => {
        pdf.rect(M, yy, ANCHO, altoCab, AZUL);
        let cx = M;
        cols.forEach((c, j) => {
          pdf.partir(c.t, c.w - 2 * PAD, 7.8, true).forEach((l, k) => pdf.texto(cx + PAD, yy + 11 + k * 9.4, l, 7.8, { negrita: true, color: [255, 255, 255] }));
          if (j) pdf.linea(cx, yy, cx, yy + altoCab, [255, 255, 255], 0.5);
          cx += c.w;
        });
        return yy + altoCab;
      };
      const partes = g.equipo.split(' > ');
      if (y + 22 + altoCab + 18 > PIE) y = nuevaPagina(false);
      pdf.texto(M, y + 14, partes.pop() + (partes.length ? '  (' + partes.join(' › ') + ')' : ''), 10.5, { negrita: true, color: NEGRO });
      y = cabTabla(y + 20);
      let yIni = y;
      g.filas.forEach((r, i) => {
        if (y + 16 > PIE) { pdf.linea(M, yIni, M, y, LINEA, 1); pdf.linea(M + ANCHO, yIni, M + ANCHO, y, LINEA, 1); y = cabTabla(nuevaPagina(false)); yIni = y; }
        if (i % 2 === 1) pdf.rect(M, y, ANCHO, 16, [244, 247, 251]);
        const celdas = [fechaCorta2(r.dia), r.turno, r.tecnico].concat(g.columnas.map((c) => { const v = r.valores.find((x) => x.nombre === c.nombre); return v ? v.valor : '-'; }));
        let cx = M;
        celdas.forEach((c, j) => {
          pdf.texto(cx + PAD, y + 11, pdf.partir(c, cols[j].w - 2 * PAD, TAM)[0], TAM, { color: NEGRO, negrita: j >= 3 });
          if (j) pdf.linea(cx, y, cx, y + 16, LINEA, 0.5);
          cx += cols[j].w;
        });
        pdf.linea(M, y + 16, M + ANCHO, y + 16, LINEA, 0.6);
        y += 16;
      });
      pdf.linea(M, yIni, M, y, LINEA, 1); pdf.linea(M + ANCHO, yIni, M + ANCHO, y, LINEA, 1); pdf.linea(M, y, M + ANCHO, y, LINEA, 1);
      y += 14;
    });
  }

  const total = pdf.paginas.length;
  pdf.paginas.forEach((pag, i) => {
    pdf.actual = pag;
    pdf.texto(M, 578, 'Solicitudes CSJ · ' + (CFG.NOMBRE_CLINICA || ''), 7.5, { color: NEGRO });
    pdf.texto(M + ANCHO, 578, 'Página ' + (i + 1) + ' de ' + total, 7.5, { color: NEGRO, alinear: 'derecha' });
  });
  return pdf.generar(titulo + ' - ' + rango);
}

// ---------------------------- notificaciones ----------------------------
async function vistaNotificaciones() {
  ponerBarra('Notificaciones', true);
  cargando();
  const r = await apiRapido('notificaciones');
  E.noLeidas = r.noLeidas; actualizarContador();
  let html = '<div class="notif-cabeza"><span class="suave">' + (r.noLeidas ? r.noLeidas + ' sin leer' : 'Todo al día') + '</span>' +
    (r.noLeidas ? '<button class="btn-link" id="leer-todas">Marcar todas como leídas</button>' : '') + '</div>';
  html += r.lista.map((n) => '<a class="notif ' + (n.leida ? '' : 'no-leida') + '" href="' + (n.solicitud ? rutaDe(n.solicitud) : '#/notificaciones') + '" data-id="' + esc(n.id) + '">' +
    '<div class="notif-titulo">' + esc(n.titulo) + '</div><div class="notif-texto">' + esc(n.mensaje) + '</div>' +
    '<div class="notif-fecha">' + esc(hace(n.fecha)) + '</div></a>').join('') || vacio('No tiene notificaciones.');
  html += avisoPush();
  pintar(html);
  conectarAvisoPush();
  $$('.notif.no-leida').forEach((el) => el.addEventListener('click', () => {
    api('marcarLeidas', { ids: [el.dataset.id] }).then(refrescarResumen).catch(() => {});
  }));
  const todas = $('#leer-todas');
  if (todas) todas.addEventListener('click', () => conBoton(todas, '…', async () => {
    await api('marcarLeidas', {}); E.noLeidas = 0; actualizarContador(); vistaNotificaciones();
  }));
}

// ------------------------------- push -------------------------------
let FB = null;
async function cargarFirebase() {
  if (FB) return FB;
  if (!CFG.FIREBASE || /PEGUE/.test(CFG.FIREBASE.apiKey || 'PEGUE')) throw new Error('Firebase aún no está configurado en config.js');
  const base = 'https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/';
  const [appMod, msgMod] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-messaging.js')]);
  if (!(await msgMod.isSupported())) throw new Error('NO_SOPORTADO');
  const app = appMod.initializeApp(CFG.FIREBASE);
  const messaging = msgMod.getMessaging(app);
  // Mensajes que llegan con la app abierta: se muestran como aviso dentro de la app.
  msgMod.onMessage(messaging, (p) => {
    const n = p.notification || {};
    const id = p.data && p.data.solicitud;
    // Con la app abierta también se muestra el aviso del sistema (con sonido) y vibra.
    mostrarAvisoSistema(n.title || 'Notificación', n.body || '', id);
    toast((n.title || 'Notificación') + (n.body ? ': ' + n.body : ''), {
      duracion: 8000, accion: id ? () => { location.hash = rutaDe(id); } : null
    });
    refrescarResumen();
  });
  FB = { messaging, getToken: msgMod.getToken };
  return FB;
}

async function mostrarAvisoSistema(titulo, cuerpo, id) {
  try {
    if (navigator.vibrate) navigator.vibrate([300, 100, 300]);
    if (!window.Notification || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    const base = location.href.split('#')[0];
    await reg.showNotification(titulo, {
      body: cuerpo, icon: base.replace(/[^/]*$/, '') + 'icon-192.png', tag: id || 'general', renotify: true,
      silent: false, vibrate: [300, 100, 300, 100, 300],
      data: { url: base + rutaDe(id) }
    });
  } catch (e) { /* si falla, queda el aviso dentro de la app */ }
}

function traducirErrorPush(m) {
  if (/push service error|Registration failed/i.test(m)) {
    return 'El navegador bloqueó las notificaciones. Si usa Brave, active "Usar servicios de Google para mensajería push" en brave://settings/privacy y reinicie. En Android use Google Chrome.';
  }
  return m;
}

function estadoPush() {
  if (esIOS() && !esInstalada()) return 'ios-instalar';
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return 'no-soportado';
  if (Notification.permission === 'denied') return 'bloqueado';
  if (Notification.permission === 'granted' && leer('tokenPush')) return 'activo';
  return 'inactivo';
}

async function activarPush(silencioso) {
  try {
    if (!silencioso) {
      const permiso = await Notification.requestPermission();
      if (permiso !== 'granted') throw new Error(permiso === 'denied' ?
        'Bloqueó las notificaciones. Actívelas en los ajustes del navegador para esta página.' : 'No se concedió el permiso.');
    } else if (!window.Notification || Notification.permission !== 'granted') {
      return;
    }
    const fb = await cargarFirebase();
    const registro = await navigator.serviceWorker.register('firebase-messaging-sw.js');
    await navigator.serviceWorker.ready;
    const token = await fb.getToken(fb.messaging, { vapidKey: CFG.FIREBASE_VAPID_KEY, serviceWorkerRegistration: registro });
    if (!token) throw new Error('No se pudo obtener el permiso de notificaciones');
    // Solo se registra en el servidor si el dispositivo es nuevo o pasó una semana (ahorra una petición al abrir)
    const yaRegistrado = leer('tokenPush') === token && Date.now() - (leer('tokenPushFecha') || 0) < 7 * 864e5;
    if (!silencioso || !yaRegistrado) {
      await api('registrarDispositivo', { token });
      guardar('tokenPush', token); guardar('tokenPushFecha', Date.now());
    }
    if (!silencioso) { toast('Notificaciones activadas en este dispositivo'); enrutar(); }
  } catch (e) {
    console.warn('Push:', e);
    if (!silencioso) mostrarError(e.message === 'NO_SOPORTADO' ? 'Este navegador no admite notificaciones. Use Chrome en Android o instale la app en iPhone.' : traducirErrorPush(e.message));
  }
}

function avisoPush() {
  if (!E.usuario) return '';
  const st = estadoPush();
  if (st === 'activo') return '';
  if (st === 'ios-instalar') {
    return '<div class="aviso"><strong>Instale la app para recibir notificaciones.</strong> En Safari toque ' +
      '<b>Compartir</b> (cuadro con flecha) y luego <b>Agregar a inicio</b>. Después abra la app desde el ícono e inicie sesión.</div>';
  }
  if (st === 'no-soportado') return '<div class="aviso">Este navegador no admite notificaciones. En Android use Google Chrome.</div>';
  if (st === 'bloqueado') return '<div class="aviso">Las notificaciones están bloqueadas para esta página. Actívelas en los ajustes del navegador (ícono del candado junto a la dirección).</div>';
  return '<div class="aviso aviso-accion"><div><strong>Active las notificaciones</strong><br><span class="suave">Para enterarse al instante de cada actividad.</span></div>' +
    '<button class="btn btn-pri" id="btn-activar-push">Activar</button></div>' +
    (E.instalador ? '<div class="aviso aviso-accion"><div><strong>Instale la app</strong><br><span class="suave">Queda con su ícono en la pantalla de inicio.</span></div><button class="btn btn-sec" id="btn-instalar">Instalar</button></div>' : '');
}
function conectarAvisoPush() {
  const b = $('#btn-activar-push');
  if (b) b.addEventListener('click', () => conBoton(b, 'Activando…', () => activarPush(false)));
  const i = $('#btn-instalar');
  if (i) i.addEventListener('click', async () => { E.instalador.prompt(); await E.instalador.userChoice; E.instalador = null; enrutar(); });
}

// ------------------------------- cuenta -------------------------------
function abrirCuenta() {
  const u = E.usuario;
  if (!u) return;
  const st = estadoPush();
  const textoPush = { activo: 'Activadas en este dispositivo', inactivo: 'Desactivadas', bloqueado: 'Bloqueadas en el navegador',
    'ios-instalar': 'Instale la app para activarlas', 'no-soportado': 'No disponibles en este navegador' }[st];
  const m = abrirModal('<div class="cuenta-cab">' + avatar(u, 'l', true) + '<div><h3>' + esc(u.nombre) + '</h3><p class="suave">Usuario: ' + esc(u.usuario) + ' · ' + esc(u.rol) +
    (u.modulo && u.rol !== 'Área' ? ' · ' + esc(u.modulo) : '') + '</p><p class="suave pequeno">Toque la cámara para cambiar su foto de perfil.</p></div></div>' +
    '<p>Notificaciones: <strong>' + esc(textoPush) + '</strong></p>' +
    '<div class="modal-botones columna">' +
    (st === 'inactivo' || st === 'activo' ? '<button class="btn btn-sec" id="cuenta-push">' + (st === 'activo' ? 'Volver a registrar este dispositivo' : 'Activar notificaciones') + '</button>' : '') +
    '<button class="btn btn-peligro" id="cuenta-salir">Cerrar sesión</button>' +
    '<button class="btn btn-texto" id="cuenta-cerrar">Volver</button></div>' +
    '<p class="credito">Creado por: David Vega y Jaider Landinez</p>');
  conectarAvatar();
  $('#cuenta-cerrar', m).addEventListener('click', cerrarModal);
  $('#cuenta-salir', m).addEventListener('click', () => { cerrarModal(); cerrarSesion(); });
  const p = $('#cuenta-push', m);
  if (p) p.addEventListener('click', () => { cerrarModal(); activarPush(false); });
}

// ------------------------------- arranque -------------------------------
function iniciar() {
  $('#btn-atras').addEventListener('click', () => {
    if (PILA.length > 1) history.back(); else location.hash = '#/';
  });
  $('#btn-campana').addEventListener('click', () => { location.hash = '#/notificaciones'; });
  $('#btn-menu').addEventListener('click', abrirCuenta);
  window.addEventListener('hashchange', enrutar);
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); E.instalador = e; });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && E.token) {
      refrescarResumen();
      const h = location.hash;
      if (h === '#/' || h === '' || h.indexOf('#/administrar') === 0 || h === '#/mis-reportes') enrutar();
    }
  });
  setInterval(() => { if (document.visibilityState === 'visible' && E.token) refrescarResumen(); }, 60000);
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('firebase-messaging-sw.js').catch(() => {});
  }
  enrutar();
  if (E.token) refrescarResumen(); // si ya hay una petición igual en camino, se reutiliza
  // Las notificaciones se preparan unos segundos después, para no demorar la primera pantalla
  if (E.token) setTimeout(() => activarPush(true), 3000);
}

iniciar();
