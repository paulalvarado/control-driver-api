# 02 · Stack tecnológico

Criterio: **el mismo stack de financial-control**, para reutilizar conocimiento, componentes, sistema de animaciones y despliegue. Solo se agrega lo que el rastreo en segundo plano exige: un **shell nativo de Android con Capacitor**.

> Las versiones exactas se fijan al hacer el scaffolding (estables vigentes) y se anotan en el `docs/` de cada repo. Como referencia, financial-control usa hoy Node 24, React 19, Vite 8, Tailwind 4, Motion 14, TanStack Query 5, Zod 4, Hono 4 y Drizzle 0.45.

## Cómo está hecho financial-control (base que se hereda)

| Aspecto | Cómo se desarrolló |
|---------|--------------------|
| Organización | Raíz sin git con `docs/` + dos repos independientes (`-api` y `-app`), cada uno con su `docs/` |
| API | Node 24 + Hono + Zod + Drizzle ORM + SQLite (better-sqlite3, WAL) en el mismo contenedor; jobs con Croner dentro del proceso; capas `routes → services → db`; lógica pura en `lib/` con pruebas Vitest |
| App | React + Vite + TypeScript, Tailwind 4 con tokens propios (diseño **B · Noche**), componentes propios (Button, Sheet, ProgressBar…), Motion con `LazyMotion` + `m.*`, TanStack Query persistido en IndexedDB, Zustand, React Hook Form + Zod, gráficas propias en SVG |
| PWA | `vite-plugin-pwa` con `injectManifest`: un único service worker para precache (Workbox) y push |
| Push | FCM HTTP v1 con `fetch` y JWT firmado con `node:crypto` (sin `firebase-admin`) |
| Calidad | Biome (lint + formato) y Vitest en ambos repos; código y JSDoc comentados en español |
| Desarrollo | API en Docker (`docker compose up --watch`, `tsx watch`); app con `npm run dev` y proxy `/api` |
| Producción | Dokploy en un VPS propio, Dockerfile multi-etapa (API `node:24-slim`, app `nginx:alpine`), auto-deploy en cada push a `main`, Let's Encrypt, DNS en Cloudflare |

## Stack de Control Driver

| Capa | Tecnología | Estado |
|------|-----------|--------|
| Lenguaje | **TypeScript** en API y app | Igual |
| Runtime API | **Node.js 24 LTS** (`node:24-slim` en Docker) | Igual |
| Framework API | **Hono** (+ `@hono/node-server`) | Igual |
| Tiempo real (servidor → web) | **SSE** con `streamSSE` de Hono | **Nuevo** |
| Validación | **Zod** + `@hono/zod-validator` | Igual |
| ORM / migraciones | **Drizzle ORM** + **drizzle-kit** (`generate`, nunca `push`) | Igual |
| Base de datos | **SQLite** (`better-sqlite3`, WAL) en volumen `/data` | Igual (volumen estimado en [06](06-modelo-de-datos.md)) |
| Tareas programadas | **Croner** | Igual |
| Hash de contraseña | **Argon2id** (`@node-rs/argon2`) | Igual |
| Push (servidor) | **FCM HTTP v1** con `fetch` | Igual |
| App web | **React** + **Vite** + **Tailwind CSS** | Igual |
| Animaciones | **Motion** (`motion/react`) con `LazyMotion` | Igual (+ animaciones nuevas, ver [07](07-ui-ux-y-animaciones.md)) |
| Rutas | **React Router** | Igual |
| Datos | **TanStack Query** persistido en IndexedDB | Igual |
| Estado local | **Zustand** | Igual |
| Formularios | **React Hook Form** + **Zod** | Igual |
| Iconos | **lucide-react** | Igual |
| Gráficas | **Propias en SVG** con series validadas para daltonismo | Igual |
| Shell nativo | **Capacitor** (Android) | **Nuevo** |
| Ubicación en segundo plano | **`@capacitor-community/background-geolocation`** (servicio en primer plano de Android) | **Nuevo** |
| Cola local de puntos GPS | **IndexedDB** (`idb-keyval` o `idb`) | **Nuevo** |
| Plugins nativos de apoyo | `@capacitor/haptics`, `@capacitor/app`, `@capacitor/network`, `@capacitor/local-notifications` | **Nuevo** |
| Push en Android nativo | **`@capacitor-firebase/messaging`** (mismo proyecto FCM; en la web sigue `firebase/messaging`) | **Nuevo** |
| Mapas | **MapLibre GL JS** con teselas de **OpenFreeMap** (gratis, sin clave) | **Nuevo** |
| PWA (escritorio / navegador) | `vite-plugin-pwa` (`injectManifest`) | Igual |
| Calidad | **Biome** + **Vitest** | Igual |
| Despliegue | **Dokploy** + Cloudflare | Igual |
| Build del APK | **GitHub Actions** (Gradle) → APK firmado en un Release | **Nuevo** |

## Decisiones clave

### ¿Por qué Capacitor y no solo PWA?

Una PWA **no puede** rastrear la ubicación con la pantalla apagada o la app en segundo plano: el navegador suspende la página y `watchPosition` deja de entregar posiciones. Para "todo el tiempo" hace falta código nativo. Capacitor envuelve **la misma app React + Motion + Tailwind** en una app Android y le da acceso a plugins nativos, sin reescribir nada. Detalle en [04 · Rastreo en tiempo real](04-rastreo-en-tiempo-real.md).

### ¿Por qué Capacitor y no React Native / Expo?

- Con React Native se pierde todo lo de financial-control: Tailwind, los componentes propios, `motion/react`, las gráficas en SVG/HTML. Habría que rehacer las animaciones con Reanimated.
- Con Capacitor se reutiliza el 100 % de la capa web y se mantiene el mismo flujo de desarrollo con Vite.
- El costo: las animaciones corren en un WebView. En Android moderno con Chrome WebView, animando solo `transform` y `opacity` (regla heredada), se sienten igual de fluidas.

### ¿Por qué SSE y no WebSocket?

- El tiempo real va en una sola dirección: el servidor avisa a la web "llegó una posición nueva". El teléfono **envía** con `POST` normales por lotes, que se reintentan bien si falla la red.
- SSE es HTTP normal: pasa por Cloudflare y el proxy de Dokploy sin configuración especial, se reconecta solo y no necesita librería extra.
- Se manda un latido cada 25 s para que Cloudflare no corte la conexión por inactividad.

### ¿Por qué MapLibre + OpenFreeMap?

- Sin clave de API, sin cuotas y sin tarjeta de crédito; adecuado para un solo usuario.
- Mapas vectoriales con estilo oscuro configurable para que combinen con el diseño Noche.
- Si algún día hace falta, se cambia a teselas propias (Protomaps en el mismo servidor) sin tocar el código del mapa.

### ¿Sigue alcanzando SQLite?

Sí. Con un punto cada ~10–20 m en movimiento, una jornada de 10 h genera del orden de miles de puntos. Son algunos millones de filas al año, que SQLite maneja sin problema con índices por `(recorded_at)`. Además, los puntos crudos se resumen y se purgan pasado un tiempo (ver [06 · Modelo de datos](06-modelo-de-datos.md)).

## Entornos de ejecución

| Proyecto | Desarrollo | Producción |
|----------|-----------|-----------|
| API | Docker (`docker compose up --watch`) | Imagen Docker en Dokploy |
| App web | `npm run dev` local (Vite), igual que financial-control | Build estático en `nginx:alpine` en Dokploy |
| App Android | Android Studio + teléfono por USB/Wi-Fi apuntando al Vite de la PC | APK firmado construido en GitHub Actions; el shell carga la app web desplegada (ver [09](09-entorno-y-despliegue.md)) |
