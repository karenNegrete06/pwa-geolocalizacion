// ===== Registro del Service Worker =====
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js');
}

// ===== Referencias al HTML =====
const $ = (id) => document.getElementById(id);

const panel = $('panel');
const btnPlegar = $('btn-plegar');
const btnUbicar = $('btn-ubicar');
const txtUbicar = btnUbicar.querySelector('span');
const btnRastrear = $('btn-rastrear');
const btnVibrar = $('btn-vibrar');
const btnInstalar = $('btn-instalar');
const btnQuitar = $('btn-quitar');
const coordenadas = $('coordenadas');
const precisionTxt = $('precision');
const destinoTxt = $('destino');
const distanciaTxt = $('distancia');
const estado = $('estado');
const chipRed = $('chip-red');
const llegada = $('llegada');
const llegadaDetalle = $('llegada-detalle');

// ===== Configuración =====
const RADIO_LLEGADA = 20; // metros para considerar que llegaste
const OPCIONES_GPS = { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 };
const PATRON_VIBRACION = [300, 150, 300, 150, 600];
const CLAVE_ULTIMA = 'geopwa:ultima';
const CLAVE_DESTINO = 'geopwa:destino';

// ===== Estado de la aplicación =====
let marker = null;
let circulo = null;
let ruta = null;          // línea del recorrido: solo existe mientras se rastrea
let watchId = null;
let posicion = null;
let destino = null;
let destinoMarker = null;
let llegado = false;
let deferredPrompt = null;

// ===== Almacenamiento persistente =====
function guardar(clave, valor) {
  try { localStorage.setItem(clave, JSON.stringify(valor)); } catch (e) { /* sin almacenamiento */ }
}
function leer(clave) {
  try { return JSON.parse(localStorage.getItem(clave)); } catch (e) { return null; }
}
function borrar(clave) {
  try { localStorage.removeItem(clave); } catch (e) { /* sin almacenamiento */ }
}

// ===== Mapa (Leaflet) =====
const map = L.map('mapa', { zoomControl: false }).setView([23.6345, -102.5528], 5);
L.control.zoom({ position: 'topright' }).addTo(map);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; OpenStreetMap',
  maxZoom: 19
}).addTo(map);

const iconoYo = L.divIcon({
  className: 'pin-yo',
  html: '<span></span>',
  iconSize: [20, 20],
  iconAnchor: [10, 10],
  popupAnchor: [0, -14]
});

const iconoDestino = L.divIcon({
  className: 'pin-destino',
  html: '<span></span>',
  iconSize: [26, 26],
  iconAnchor: [13, 31],
  popupAnchor: [0, -32]
});

// ===== Mensajes =====
function mostrarMensaje(mensaje, tipo) {
  estado.textContent = mensaje;
  estado.className = tipo === 'ok' ? 'estado ok' : 'estado';
  estado.hidden = false;
}

function mostrarError(mensaje) {
  mostrarMensaje(mensaje, 'error');
}

// Paso 6: gestión de errores de la Geolocation API
function textoError(err) {
  if (err.code === err.PERMISSION_DENIED) return 'Error: el usuario rechazó el acceso al GPS.';
  if (err.code === err.POSITION_UNAVAILABLE) return 'Error: señal satelital o red no disponible.';
  if (err.code === err.TIMEOUT) return 'Error: tiempo de espera agotado.';
  return 'Error: ' + err.message;
}

// ===== Vibración =====
function vibrar() {
  if (!('vibrate' in navigator)) return false;
  return navigator.vibrate(PATRON_VIBRACION);
}

btnVibrar.addEventListener('click', () => {
  if (!vibrar()) {
    mostrarError('Este dispositivo o navegador no soporta vibración (funciona en celulares Android con Chrome).');
  }
});

// ===== Posición actual =====
function mostrarPosicion(lat, lon, precision, zoomForzado) {
  posicion = { lat, lon };
  coordenadas.textContent = `${lat}, ${lon}`;
  if (typeof precision === 'number') {
    precisionTxt.textContent = `Precisión: ±${Math.round(precision)} m`;
  }

  const zoom = zoomForzado || (map.getZoom() < 14 ? 16 : map.getZoom());
  map.setView([lat, lon], zoom);
  // En celular el panel tapa la parte baja: se sube el punto para que se vea
  if (window.innerWidth <= 760 && !panel.classList.contains('colapsado')) {
    map.panBy([0, panel.offsetHeight / 2], { animate: false });
  }

  if (!marker) {
    marker = L.marker([lat, lon], { icon: iconoYo, zIndexOffset: 1000 })
      .addTo(map).bindPopup('Ubicación actual').openPopup();
  } else {
    marker.setLatLng([lat, lon]);
    if (zoomForzado) marker.openPopup();
  }

  if (typeof precision === 'number') {
    if (!circulo) {
      circulo = L.circle([lat, lon], {
        radius: precision, color: '#0d9488', weight: 1, fillOpacity: 0.12
      }).addTo(map);
    } else {
      circulo.setLatLng([lat, lon]).setRadius(precision);
    }
  }

  guardar(CLAVE_ULTIMA, { lat, lon });
  actualizarDistancia(lat, lon);
}

// ===== Botón: Obtener Ubicación =====
btnUbicar.addEventListener('click', () => {
  estado.hidden = true;

  // Paso 4.1: validar soporte
  if (!('geolocation' in navigator)) {
    mostrarError('Tu navegador no soporta geolocalización.');
    return;
  }

  btnUbicar.disabled = true;
  txtUbicar.textContent = 'Buscando...';

  // Paso 4.2: solicitar posición con callbacks y opciones
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      try {
        // Paso 4.3: extraer datos
        const { latitude, longitude, accuracy } = pos.coords;
        mostrarPosicion(latitude, longitude, accuracy, 16);
      } catch (e) {
        mostrarError('No se pudo mostrar el mapa: ' + e.message);
      } finally {
        btnUbicar.disabled = false;
        txtUbicar.textContent = 'Obtener Ubicación';
      }
    },
    (err) => {
      mostrarError(textoError(err));
      btnUbicar.disabled = false;
      txtUbicar.textContent = 'Obtener Ubicación';
    },
    OPCIONES_GPS
  );
});

// ===== Destino =====
function formatoDistancia(metros) {
  return metros < 1000 ? `${Math.round(metros)} m` : `${(metros / 1000).toFixed(2)} km`;
}

function fijarDestino(latlng, restaurado) {
  destino = L.latLng(latlng.lat, latlng.lng);
  llegado = false;

  if (destinoMarker) {
    destinoMarker.setLatLng(destino);
  } else {
    destinoMarker = L.marker(destino, { icon: iconoDestino }).addTo(map).bindPopup('Destino');
  }

  destinoTxt.textContent = `${destino.lat.toFixed(6)}, ${destino.lng.toFixed(6)}`;
  btnQuitar.hidden = false;

  if (!restaurado) {
    estado.hidden = true;
    guardar(CLAVE_DESTINO, { lat: destino.lat, lng: destino.lng });
  }
  if (posicion) actualizarDistancia(posicion.lat, posicion.lon);
}

function quitarDestino() {
  if (destinoMarker) {
    map.removeLayer(destinoMarker);
    destinoMarker = null;
  }
  destino = null;
  llegado = false;
  destinoTxt.textContent = 'Toca el mapa para elegir un destino';
  distanciaTxt.hidden = true;
  btnQuitar.hidden = true;
  borrar(CLAVE_DESTINO);
}

map.on('click', (e) => fijarDestino(e.latlng, false));
btnQuitar.addEventListener('click', quitarDestino);

// ===== Llegada al destino =====
function actualizarDistancia(lat, lon) {
  if (!destino) return;

  const metros = destino.distanceTo(L.latLng(lat, lon));
  distanciaTxt.textContent = `${formatoDistancia(metros)} restantes`;
  distanciaTxt.hidden = false;

  if (!llegado && metros <= RADIO_LLEGADA) {
    llegado = true;
    avisarLlegada();
  } else if (llegado && metros > RADIO_LLEGADA * 3) {
    llegado = false; // permite avisar de nuevo si te alejas y vuelves
  }
}

function avisarLlegada() {
  const vibro = vibrar();
  llegadaDetalle.textContent = vibro
    ? 'Tu dispositivo vibró para avisarte.'
    : 'Tu dispositivo o navegador no soporta vibración, pero el aviso en pantalla funciona.';
  llegada.hidden = false;
  mostrarMensaje('¡Ya llegaste a tu destino!', 'ok');
}

$('btn-cerrar-llegada').addEventListener('click', () => { llegada.hidden = true; });
$('btn-vibrar-llegada').addEventListener('click', vibrar);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') llegada.hidden = true;
});

// ===== Rastreo continuo (watchPosition) =====
function iniciarRastreo() {
  if (!('geolocation' in navigator)) {
    mostrarError('Tu navegador no soporta geolocalización.');
    return;
  }

  estado.hidden = true;
  btnRastrear.textContent = 'Detener rastreo';
  btnRastrear.classList.add('activo');

  // La línea del recorrido solo se crea mientras se rastrea
  ruta = L.polyline([], { color: '#ea580c', weight: 5, opacity: 0.85 }).addTo(map);

  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      try {
        const { latitude, longitude, accuracy } = pos.coords;
        if (ruta) ruta.addLatLng([latitude, longitude]);
        mostrarPosicion(latitude, longitude, accuracy);
      } catch (e) {
        mostrarError('No se pudo actualizar el mapa: ' + e.message);
      }
    },
    (err) => {
      mostrarError(textoError(err));
      detenerRastreo();
    },
    OPCIONES_GPS
  );
}

function detenerRastreo() {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
  // Al detener, la línea del recorrido desaparece
  if (ruta) {
    map.removeLayer(ruta);
    ruta = null;
  }
  btnRastrear.textContent = 'Iniciar rastreo';
  btnRastrear.classList.remove('activo');
}

btnRastrear.addEventListener('click', () => {
  if (watchId === null) {
    iniciarRastreo();
  } else {
    detenerRastreo();
  }
});

// ===== Estado de la conexión =====
function actualizarRed() {
  chipRed.textContent = navigator.onLine ? 'En línea' : 'Sin conexión';
  chipRed.classList.toggle('offline', !navigator.onLine);
}
window.addEventListener('online', actualizarRed);
window.addEventListener('offline', actualizarRed);
actualizarRed();

// ===== Instalación de la PWA =====
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  btnInstalar.hidden = false;
});

btnInstalar.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  btnInstalar.hidden = true;
});

window.addEventListener('appinstalled', () => { btnInstalar.hidden = true; });

// ===== Panel plegable en celular =====
btnPlegar.addEventListener('click', () => panel.classList.toggle('colapsado'));

// ===== Recuperar datos guardados =====
const destinoGuardado = leer(CLAVE_DESTINO);
if (destinoGuardado) fijarDestino(L.latLng(destinoGuardado.lat, destinoGuardado.lng), true);

const ultima = leer(CLAVE_ULTIMA);
if (ultima) {
  coordenadas.textContent = `${ultima.lat}, ${ultima.lon}`;
  precisionTxt.textContent = 'Última ubicación guardada';
  map.setView([ultima.lat, ultima.lon], 15);
}
