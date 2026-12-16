# 03 · Arquitectura

## Vista general

```
┌─────────────────────────────────────────┐
│  Teléfono Android (app Capacitor)       │
│  ┌───────────────────────────────────┐  │
│  │ WebView: app React + Motion       │  │        HTTPS (JSON, lotes)          ┌──────────────────────────────────────┐
│  │ (cargada de driver-app.<dominio>) │──┼──────────────────────────────────▶  │  control-driver-api (Docker)         │
│  └──────────────┬────────────────────┘  │  ◀──────────────────────────────    │  Hono + Drizzle                      │
│                 │ puente Capacitor      │      cookie de sesión               │  ┌──────────────┐  ┌──────────────┐  │
│  ┌──────────────▼────────────────────┐  │                                     │  │ SQLite (WAL) │  │ Jobs (Croner)│  │
│  │ Servicio en primer plano (GPS)    │  │                                     │  │ /data/*.db   │  │ metas, deudas│  │
│  │ notificación fija "Registrando…"  │  │                                     │  └──────────────┘  │ resumen, purga│ │
│  └───────────────────────────────────┘  │                                     │  SSE /live ───┐    └──────────────┘  │
│  Cola en IndexedDB (sin conexión)       │                                     └───────────────┼──────────────────────┘
└─────────────────────────────────────────┘                                                     │ posición en vivo
                                                                                                ▼
┌─────────────────────────────────────────┐        ┌──────────────────────────────┐   ┌───────────────────────────┐
│  Navegador (PC u otro dispositivo)      │◀───────│  FCM (push)                  │   │ OpenFreeMap (teselas)     │
│  PWA: dashboard + mapa en vivo (SSE)    │        └──────────────────────────────┘   └───────────────────────────┘
└─────────────────────────────────────────┘
```

## Componentes

### App (un solo código, dos formas de ejecutarse)

- **En Android (Capacitor)**: la app React corre dentro de un WebView y accede a plugins nativos: ubicación en segundo plano, vibración, estado de red, notificaciones.
- **En el navegador (PWA)**: la misma app sirve para ver el dashboard, los reportes y el **mapa en vivo** desde la PC. En el navegador el rastreo está desactivado (no puede hacerlo en segundo plano).
- Una capa `lib/plataforma.ts` decide qué usar: `Capacitor.isNativePlatform()` → plugins nativos; si no → APIs web.
- TanStack Query persistido en IndexedDB para consultar sin conexión (igual que financial-control).

### API

- Un proceso Node con Hono bajo `/api/v1`, capas `routes → services → db`.
- Nuevos módulos: `goals`, `shifts` (jornadas), `trips`, `locations`, `vehicles`, `refuels`, `platform` (inDriver), `live` (SSE).
- Jobs en el mismo proceso: cierre del día y racha de metas, avisos de meta, vencimiento de cuotas, saldo bajo de inDriver, resumen semanal/mensual, purga de puntos GPS antiguos y respaldo de SQLite.

### Servicios externos

| Servicio | Uso | ¿Obligatorio? |
|----------|-----|---------------|
| Firebase Cloud Messaging | Push (Android nativo y web) | Sí (fase 4) |
| OpenFreeMap | Teselas del mapa | Sí (gratis, sin clave) |
| Nominatim (OpenStreetMap) | Nombre de la zona de inicio/fin de un viaje (geocodificación inversa) | Opcional; respetando su límite de 1 petición/s |

**No se usa ningún servicio de rastreo de terceros**: la ubicación va del teléfono a la API propia (ver [04](04-rastreo-en-tiempo-real.md)).

## Flujos principales

### 1. Jornada de trabajo
1. El usuario toca **Iniciar jornada** (o se inicia sola si está programada).
2. Se arranca el servicio de ubicación nativo → aparece la notificación fija de Android.
3. Cada posición nueva se guarda en la cola de IndexedDB; cada ~15 s (o 20 puntos) se envía un lote a `POST /api/v1/locations/batch`.
4. La API guarda los puntos, actualiza la distancia de la jornada y emite el último punto por SSE.
5. Al tocar **Terminar jornada** se detiene el servicio; la API calcula km totales, km con pasajero y km en vacío, gasolina estimada y ganancia neta.

### 2. Viaje de inDriver
1. Al aceptar un viaje en inDriver, el usuario toca **Iniciar viaje** (botón grande en la pantalla de jornada).
2. Los puntos que llegan desde ese momento quedan asociados al viaje.
3. Al terminar, toca **Terminar viaje** → hoja inferior con la tarifa (teclado numérico propio), forma de pago (efectivo/transferencia) y comisión sugerida.
4. Se crean los movimientos: ingreso en la cuenta de efectivo o banco, y la comisión como gasto contra la billetera de inDriver.
5. La meta del día se actualiza y el anillo avanza con animación; si se cumple, celebración.

### 3. Repostar gasolina
1. FAB **+** → **Gasolina**: monto pagado, precio por galón (se recuerda el último), tanque lleno sí/no y odómetro opcional.
2. Se crea el gasto y el registro de repostaje. Si hubo dos "tanque lleno" seguidos, se recalcula el rendimiento real (km/galón) con los km medidos por GPS.

### 4. Sin conexión
1. Los puntos y los movimientos pendientes quedan en IndexedDB.
2. `@capacitor/network` avisa cuando vuelve la red → se envían los lotes en orden.
3. Cada punto lleva un `client_id` único: si un lote se reenvía, la API ignora los duplicados (idempotencia).

## Comunicación y dominios

- Producción: `driver-app.paulperez.dev` (app web) y `driver-api.paulperez.dev` (API), mismo dominio base → cookie *same-site* con `SameSite=Lax`, igual que financial-control.
- El shell de Android carga la app desde `https://driver-app.paulperez.dev` (decisión D-008 en la [bitácora](11-bitacora-y-decisiones.md)), así que **la cookie funciona igual que en el navegador** y cada push a `main` actualiza también la app del teléfono.
- Desarrollo: Vite hace proxy de `/api` → `http://localhost:3000`; el teléfono carga el Vite de la PC por la red local.

## Formato de la API

- JSON, rutas en inglés y en plural (`/trips`, `/refuels`, `/goals`).
- Dinero en **centavos enteros**; distancia en **metros enteros**; volumen en **mililitros enteros**; coordenadas en **grados × 10⁷ enteros** (ver [06](06-modelo-de-datos.md)).
- Fechas ISO 8601; "hoy" se calcula en `APP_TIMEZONE` (`America/El_Salvador`).
- Errores con la forma uniforme de financial-control: `{ "error": { "code", "message", "details" } }`.
