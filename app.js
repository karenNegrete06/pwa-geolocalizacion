// Registro del Service Worker
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js');
}

const btn = document.getElementById('btn-ubicar');
const txtBtn = btn.querySelector('span');
const btnRastrear = document.getElementById('btn-rastrear');
const btnVibrar = document.getElementById('btn-vibrar');
const coordenadas = document.getElementById('coordenadas');
const destinoTxt = document.getElementById('destino');
const estado = document.getElementById('estado');
const mapaVacio = document.getElementById('mapa-vacio');

const RADIO_LLEGADA = 20; // metros para considerar que llegaste
const OPCIONES_GPS = { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 };

let map = null;
let marker = null;
let ruta = null;
let watchId = null;
let destino = null;
let destinoMarker = null;
let llegado = false;

const iconoPin = L.divIcon({
  className: 'pin',
  html: '<span></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
  popupAnchor: [0, -12]
});

const iconoDestino = L.divIcon({
  className: 'pin-destino',
  html: '<span></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9]
});

/* ---------- Mensajes ---------- */
function mostrarMensaje(mensaje, tipo) {
  estado.textContent = mensaje;
  estado.className = tipo === 'ok' ? 'estado ok' : 'estado';
  estado.hidden = false;
}

function mostrarError(mensaje) {
  mostrarMensaje(mensaje, 'error');
}

// Paso 6: gestión de errores
function textoError(err) {
  if (err.code === err.PERMISSION_DENIED) return 'Error: el usuario rechazó el acceso al GPS.';
  if (err.code === err.POSITION_UNAVAILABLE) return 'Error: señal satelital o red no disponible.';
  if (err.code === err.TIMEOUT) return 'Error: tiempo de espera agotado.';
  return 'Error: ' + err.message;
}

/* ---------- Mapa ---------- */
function crearMapa(lat, lon) {
  map = L.map('mapa').setView([lat, lon], 16);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);
  marker = L.marker([lat, lon], { icon: iconoPin }).addTo(map)
    .bindPopup('Ubicación actual');
  map.on('click', (e) => fijarDestino(e.latlng));
}

function mostrarPosicion(lat, lon, zoom) {
  coordenadas.textContent = `${lat}, ${lon}`;
  mapaVacio.hidden = true;

  if (!map) {
    crearMapa(lat, lon);
    marker.openPopup();
  } else {
    map.setView([lat, lon], zoom || map.getZoom());
    marker.setLatLng([lat, lon]).openPopup();
  }
}

/* ---------- Botón: Obtener Ubicación ---------- */
btn.addEventListener('click', () => {
  estado.hidden = true;

  // Paso 4.1: validar soporte
  if (!('geolocation' in navigator)) {
    mostrarError('Tu navegador no soporta geolocalización.');
    return;
  }

  btn.disabled = true;
  txtBtn.textContent = 'Buscando...';

  // Paso 4.2: solicitar posición con callbacks y opciones
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      try {
        // Paso 4.3: extraer datos
        const { latitude, longitude } = pos.coords;
        mostrarPosicion(latitude, longitude, 16);
      } catch (e) {
        mostrarError('No se pudo mostrar el mapa: ' + e.message);
      } finally {
        btn.disabled = false;
        txtBtn.textContent = 'Obtener Ubicación';
      }
    },
    (err) => {
      mostrarError(textoError(err));
      btn.disabled = false;
      txtBtn.textContent = 'Obtener Ubicación';
    },
    OPCIONES_GPS
  );
});

/* ---------- Reto: destino ---------- */
function fijarDestino(latlng) {
  destino = latlng;
  llegado = false;
  btnVibrar.hidden = true;
  estado.hidden = true;

  if (destinoMarker) {
    destinoMarker.setLatLng(latlng);
  } else {
    destinoMarker = L.marker(latlng, { icon: iconoDestino }).addTo(map)
      .bindPopup('Destino');
  }
  destinoTxt.textContent = `${latlng.lat.toFixed(6)}, ${latlng.lng.toFixed(6)}`;
}

function verificarLlegada(lat, lon) {
  if (!destino) return;

  const distancia = map.distance([lat, lon], destino);
  destinoTxt.textContent =
    `${destino.lat.toFixed(6)}, ${destino.lng.toFixed(6)} · a ${Math.round(distancia)} m`;

  if (!llegado && distancia <= RADIO_LLEGADA) {
    llegado = true;
    btnVibrar.hidden = false;
    mostrarMensaje('¡Llegaste a tu destino!', 'ok');
    vibrar();
  }
}

/* ---------- Reto: vibración ---------- */
function vibrar() {
  if (!('vibrate' in navigator)) {
    mostrarError('Este dispositivo o navegador no soporta vibración (funciona en celulares Android).');
    return;
  }
  navigator.vibrate([200, 100, 200, 100, 400]);
}

btnVibrar.addEventListener('click', vibrar);

/* ---------- Reto: rastreo continuo con watchPosition ---------- */
function iniciarRastreo() {
  if (!('geolocation' in navigator)) {
    mostrarError('Tu navegador no soporta geolocalización.');
    return;
  }

  estado.hidden = true;
  btnRastrear.textContent = 'Detener rastreo';
  btnRastrear.classList.add('activo');

  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      try {
        const { latitude, longitude } = pos.coords;
        mostrarPosicion(latitude, longitude);

        if (!ruta) {
          ruta = L.polyline([], { color: '#ea580c', weight: 4 }).addTo(map);
        }
        ruta.addLatLng([latitude, longitude]);

        verificarLlegada(latitude, longitude);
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
