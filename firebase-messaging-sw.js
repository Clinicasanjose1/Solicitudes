/*
 * Service worker: recibe las notificaciones push aunque la app esté cerrada.
 * No es necesario editar este archivo (toma la configuración de config.js).
 */
importScripts('config.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Rapidez: las imágenes y la música se guardan en el celular y se muestran al instante.
// Si se cambian en GitHub, se actualizan solas por detrás (se ven la siguiente vez que se abra la app).
const CACHE_ESTATICOS = 'csj-estaticos-v1';
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !/\.(jpe?g|png|webp|mp3|svg|ico)$/i.test(url.pathname)) return;
  event.respondWith(caches.open(CACHE_ESTATICOS).then((cache) => cache.match(req).then((guardado) => {
    const red = fetch(req).then((r) => { if (r.ok) cache.put(req, r.clone()); return r; }).catch(() => guardado);
    if (guardado) { event.waitUntil(red.catch(() => {})); return guardado; }
    return red;
  })));
});

// Al tocar un aviso mostrado con la app abierta: abre (o enfoca) la app en esa solicitud.
// Los avisos que llegan con la app cerrada los maneja Firebase.
self.addEventListener('notificationclick', (event) => {
  const datos = event.notification.data || {};
  if (!datos.url || datos.FCM_MSG) return;
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
    for (const v of ventanas) {
      if (v.url.split('#')[0] === datos.url.split('#')[0]) {
        return v.focus().then(() => v.navigate(datos.url)).catch(() => v.focus());
      }
    }
    return self.clients.openWindow(datos.url);
  }));
});

try {
  firebase.initializeApp(self.APP_CONFIG.FIREBASE);
  // Las notificaciones enviadas por el servidor traen título y texto:
  // Firebase las muestra solas y, al tocarlas, abre la solicitud en la app.
  firebase.messaging();
} catch (e) {
  // Firebase aún no está configurado en config.js
}
