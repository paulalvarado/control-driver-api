# 04 · Rastreo en tiempo real

## Resumen de la recomendación

> **Hacerlo de forma nativa y propia, sin servicio de rastreo de terceros:**
> app **Capacitor** en Android + plugin **`@capacitor-community/background-geolocation`** (gratis, código abierto) → lotes por HTTPS a la **API propia (Hono)** → guardado en **SQLite** → mapa en vivo por **SSE** con **MapLibre + OpenFreeMap**.
>
> Costo mensual extra: **$0**. Todo corre en el mismo servidor de Dokploy que ya existe.
>
> Plan B si el plugin gratuito se queda corto en batería o precisión: **Transistorsoft Background Geolocation** (licencia de pago, la referencia del mercado), que se conecta a la misma API sin cambiar el resto.

## El problema: una PWA no puede hacerlo

| Necesidad | PWA (navegador) | App nativa |
|-----------|-----------------|------------|
| Ubicación con la app abierta | Sí (`watchPosition`) | Sí |
| Ubicación con la pantalla apagada o en otra app (inDriver, Waze) | **No**: el navegador suspende la página | Sí, con servicio en primer plano |
| Reiniciar el rastreo tras cerrar la app | No | Sí |
| Seguir guardando sin red | Solo con la página abierta | Sí |

Como el conductor tiene inDriver o Waze en pantalla casi todo el tiempo, una PWA perdería la mayor parte del recorrido. Por eso el rastreo **debe** ser nativo, y la forma más barata de lograrlo sin rehacer la app es Capacitor.

## Opciones evaluadas

| Opción | Qué es | Costo | A favor | En contra | Veredicto |
|--------|--------|-------|---------|-----------|-----------|
| **A. Capacitor + `@capacitor-community/background-geolocation` + API propia** | Plugin libre que usa un *foreground service* de Android | Gratis | Reutiliza toda la app; datos en tu servidor; sin cuotas | Sin detección de movimiento: hay que manejar el consumo de batería con la configuración | **Recomendada** |
| B. Capacitor + Transistorsoft Background Geolocation | Plugin comercial muy maduro (detecta si te mueves o estás quieto, cola SQLite y envío HTTP propios) | Licencia de pago para builds de Android en release | Mejor batería y precisión; sincroniza solo | Costo de licencia; más configuración | Plan B |
| C. Traccar (servidor) + Traccar Client (app) | Plataforma de rastreo libre; se puede alojar en Dokploy | Gratis | Probada en flotas; app cliente lista | Es **otra app** en el teléfono y otro servidor; hay que leer sus datos desde la API | No: duplica piezas |
| D. Expo / React Native (`expo-location` + `TaskManager`) | App nativa con otro framework | Gratis | Rastreo en segundo plano sólido | Hay que rehacer la UI y las animaciones (Reanimated en vez de Motion) | No: se pierde financial-control |
| E. Firebase Realtime Database / Firestore | Base en tiempo real de Google | Plan gratuito con límites | Tiempo real sin escribir SSE | **No resuelve** el segundo plano (sigue haciendo falta lo nativo); datos fuera del servidor; dos bases que sincronizar | No necesaria |
| F. SaaS de rastreo (Radar, HyperTrack, Google Fleet Engine…) | Servicios comerciales de ubicación | De pago o con límites | SDK y paneles listos | Costo recurrente, datos personales en terceros, sobredimensionado para 1 usuario | No |

**Conclusión:** el único punto que exige algo "especial" es el **segundo plano**, y eso lo resuelve el plugin nativo. Todo lo demás (recibir, guardar, mostrar en vivo) lo hace la API Hono que ya sabes desplegar. No hace falta otro servicio.

## Diseño del rastreo

### Modos

| Modo | Cuándo | Configuración del plugin | Uso |
|------|--------|--------------------------|-----|
| **Jornada** | Entre "Iniciar jornada" y "Terminar jornada" | Alta precisión, `distanceFilter` ≈ 15 m | Km recorridos, viajes, km en vacío, mapa en vivo |
| Apagado | Siempre que el modo trabajo esté apagado | — | — |

**Decisión (D-014):** el rastreo corre **solo con el modo trabajo encendido** (jornada activa). El modo continuo queda descartado.

### Flujo de un punto

```
GPS (plugin nativo)
  └─▶ callback en la app: { lat, lng, accuracy, speed, bearing, altitude, time }
        ├─ descartar si accuracy > 50 m o salto imposible (> 200 km/h entre puntos)
        ├─ asignar client_id (UUID) y shift_id / trip_id activos
        └─▶ cola en IndexedDB
              └─▶ cada 15 s o 20 puntos: POST /api/v1/locations/batch
                    ├─ OK  → borrar de la cola
                    └─ error / sin red → reintentar con espera creciente; al volver la red, vaciar la cola
API
  ├─ insertar con INSERT … ON CONFLICT(client_id) DO NOTHING (idempotente)
  ├─ sumar distancia (Haversine) a la jornada / viaje
  └─ emitir el último punto por SSE (GET /api/v1/live)
```

### Mapa en vivo

- `GET /api/v1/live` (SSE, requiere sesión): evento `position` con el último punto, evento `trip` al iniciar/terminar viaje, latido `ping` cada 25 s.
- En la web, `EventSource` con `withCredentials: true`; MapLibre mueve el marcador **interpolando** entre el punto anterior y el nuevo (ver [07](07-ui-ux-y-animaciones.md)) para que no "salte".
- Si la conexión se cae, `EventSource` se reconecta solo y la app pide el estado actual con `GET /api/v1/live/current`.

### Cálculo de distancia

- Distancia entre puntos con **Haversine**, ignorando puntos imprecisos y paradas (velocidad < 1 m/s con desplazamiento menor que la precisión).
- Al cerrar un viaje o jornada se guarda el recorrido **simplificado** (Douglas-Peucker) como *polyline* codificada, para dibujarlo sin cargar miles de puntos.
- Km en vacío = km de jornada − km con pasajero.
- Mejora futura opcional: ajustar el recorrido a las calles (*map matching*) con un OSRM propio.

### Requisitos de Android

- Permisos: ubicación precisa, notificaciones (Android 13+) y servicio en primer plano de tipo `location`.
- La notificación fija ("Control Driver · Jornada activa · 42.3 km") es obligatoria en Android para rastrear en segundo plano; también sirve de recordatorio.
- **Optimización de batería**: Samsung, Xiaomi y otros fabricantes cierran apps en segundo plano. La app debe guiar al usuario para excluirla ("Sin restricciones") en el primer inicio de jornada. Referencia: dontkillmyapp.com.
- Al instalarse como APK propio (no Google Play) no aplica la revisión de Google de "ubicación en segundo plano".

### Batería: reglas

- Nada de rastreo de alta precisión fuera de jornada.
- Envío por lotes (no una petición por punto).
- El WebView no redibuja el mapa si la app no está visible; los puntos solo se encolan.
- En la pantalla de ajustes se muestra el consumo estimado y el último punto recibido, para detectar si Android cerró el servicio.

## Privacidad

- La ubicación es dato sensible: solo la ve el administrador con sesión iniciada; el SSE exige la misma cookie.
- Los puntos crudos se conservan `LOCATION_RETENTION_DAYS` (por defecto 90 días); después solo quedan los recorridos simplificados de viajes y jornadas.
- Botón "Borrar historial de ubicación" en ajustes.
- Ver [08 · Seguridad](08-seguridad-y-autenticacion.md).
