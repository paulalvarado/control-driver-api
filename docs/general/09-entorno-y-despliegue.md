# 09 · Entorno y despliegue

Mismo esquema que financial-control ([su documento](https://github.com/paulalvarado/financial-control-api/blob/main/docs/general/09-entorno-y-despliegue.md)). Lo único nuevo es el **APK de Android**.

## Variables de entorno: un solo `.env` por repositorio

- Un único `.env` en la raíz de cada repo, en `.gitignore`. **Sin** `.env.example` ni variantes.
- En producción, las mismas variables en el panel *Environment* de Dokploy (API) o como *Build-time Arguments* (app).

### API (`control-driver-api/.env`)

| Variable | Uso |
|----------|-----|
| `NODE_ENV`, `PORT` | `development`/`production`, `3000` |
| `APP_URL`, `API_URL` | Orígenes de la app y la API (CORS, verificación de `Origin`) |
| `APP_TIMEZONE` | `America/El_Salvador` |
| `DATABASE_PATH` | `/data/control-driver.db` |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, `JWT_SECRET`, `SESSION_DAYS` | Autenticación (las dos primeras solo crean el administrador inicial) |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Push (fase 4) |
| `ALERTS_CRON`, `GOAL_CLOSE_CRON`, `BACKUP_CRON`, `BACKUP_RETENTION_DAYS` | Jobs |
| `LOCATION_RETENTION_DAYS` | Días que se conservan los puntos GPS crudos (90) |
| `LIVE_HEARTBEAT_SECONDS` | Latido del SSE (25) |

### App (`control-driver-app/.env`)

| Variable | Uso |
|----------|-----|
| `VITE_API_URL` | Vacío en desarrollo (proxy de Vite); `https://driver-api.paulperez.dev` en producción |
| `VITE_DEV_API_PROXY` | Destino del proxy en desarrollo |
| `VITE_MAP_STYLE_URL` | Estilo de OpenFreeMap |
| `VITE_FIREBASE_*` | Config web pública de Firebase + VAPID (fase 4) |
| `CAP_SERVER_URL` | URL que carga el shell de Android: la IP de la PC con Vite en desarrollo, `https://driver-app.paulperez.dev` en producción (se lee en `capacitor.config.ts`) |

## Desarrollo local

| Proyecto | Cómo corre | Puerto |
|----------|-----------|--------|
| API | `docker compose up --watch` en `control-driver-api/` (Node 24, `tsx watch`, SQLite en `./data`) | `3000` |
| App web | `npm run dev` en `control-driver-app/` (Node/npm de la PC, igual que financial-control) | `5173` |
| App Android | Android Studio con el proyecto `android/`; `npx cap run android` con `CAP_SERVER_URL=http://<IP-de-la-PC>:5173` para recarga en vivo en el teléfono | — |

- Vite debe escuchar en la red local (`server.host: true`) para que el teléfono lo alcance.
- Migraciones, seeds, hash de contraseña y pruebas de la API: siempre dentro del contenedor.
- El rastreo se prueba con el teléfono real (el emulador permite simular rutas GPS en *Extended controls → Location*).

## Producción en Dokploy

| Pieza | Valor |
|-------|-----------------|
| Proyecto | **CONTROL DRIVER** en Dokploy (VPS propio), entorno `production` |
| API | App `API` → repo `paulalvarado/control-driver-api`, rama `main`, Dockerfile target `prod`, volumen `control_driver_data` en `/data`, puerto `3000`, health check `GET /api/v1/health` |
| App | App `APP` → repo `paulalvarado/control-driver-app`, rama `main`, Dockerfile multi-etapa (Node → `nginx:alpine`), build args `VITE_*`, puerto `80` |
| Proveedor Git | La misma GitHub App de Dokploy que usa financial-control |
| Auto-deploy | Sí: cada `git push` a `main` |
| Dominios | `https://driver-app.paulperez.dev` · `https://driver-api.paulperez.dev`, Let's Encrypt |
| DNS | Cloudflare: registros A con proxy hacia el servidor; SSL de la zona en *Full* |
| Cookie | Sin `COOKIE_DOMAIN` (host-only); app y API *same-site* (`paulperez.dev`) |

Los nombres de dominio se pueden cambiar (pregunta abierta P-05); lo importante es mantener app y API bajo `paulperez.dev`.

### SSE detrás de Cloudflare y Dokploy

- La respuesta de `/api/v1/live` lleva `Content-Type: text/event-stream`, `Cache-Control: no-cache` y `X-Accel-Buffering: no`.
- Latido cada 25 s para que Cloudflare no cierre la conexión por inactividad.
- Traefik (proxy de Dokploy) no necesita configuración extra para SSE.

### nginx de la app

Igual que financial-control: *fallback* de SPA, `no-cache` para `index.html`, `sw.js` y `manifest.webmanifest`, caché `immutable` en `/assets/*`.

## App Android (APK)

### Cómo se actualiza

- El shell nativo carga `https://driver-app.paulperez.dev` (`server.url` en `capacitor.config.ts`). Por eso **un push a `main` de la app actualiza también el teléfono** al reabrirla, igual que la PWA.
- Solo hace falta un APK nuevo cuando cambian plugins nativos, permisos o el ícono (poco frecuente).
- El service worker de la PWA guarda la app en caché dentro del WebView, así que abre aunque no haya señal.

### Cómo se construye

| Paso | Detalle |
|------|---------|
| 1 | Workflow de GitHub Actions en `control-driver-app` que se ejecuta al crear una etiqueta `android-v*` |
| 2 | `npm ci` → `npx cap sync android` → `./gradlew assembleRelease` |
| 3 | Firma con el *keystore* guardado en secretos de GitHub (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) |
| 4 | Publica el `.apk` en un Release privado del repo; se descarga e instala en el teléfono |

No se instala el SDK de Android en el servidor ni se usa Google Play.

## Respaldos

- Igual que financial-control: `VACUUM INTO '/data/backups/control-driver-YYYY-MM-DD.db'` diario, retención `BACKUP_RETENTION_DAYS`.
- La base crece más por los puntos GPS: la purga de `LOCATION_RETENTION_DAYS` corre antes del respaldo.

## Checklist de primer despliegue

- [ ] Repos `paulalvarado/control-driver-api` y `-app` en GitHub.
- [ ] Proyecto **CONTROL DRIVER** en Dokploy con las apps `API` y `APP`.
- [ ] Registros DNS `driver-app` y `driver-api` en Cloudflare (A, con proxy).
- [ ] Variables de la API en Dokploy y volumen `/data` montado.
- [ ] Build args `VITE_*` en la app.
- [ ] Keystore de Android creado y cargado en secretos de GitHub.
- [ ] Primer APK instalado; permisos de ubicación y notificaciones concedidos; app excluida de la optimización de batería.
- [ ] Jornada de prueba: puntos llegando, mapa en vivo en la PC, km coherentes.
