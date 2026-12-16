# 11 · Bitácora y decisiones

## Decisiones (ADR resumidas)

Formato: **ID · fecha · decisión** — motivo. Si una decisión cambia, no se borra: se agrega otra que la reemplaza. Las decisiones de financial-control (D-005 centavos, D-006 saldos calculados, D-016 URLs en español, D-017 código comentado en español, etc.) aplican aquí salvo que se diga lo contrario.

| ID | Fecha | Decisión | Motivo |
|----|-------|----------|--------|
| D-001 | 2026-11-23 | Misma organización que financial-control: raíz sin git con `docs/` + repos `control-driver-api` y `control-driver-app` | Reutilizar estructura, flujo y despliegue ya probados |
| D-002 | 2026-11-23 | Mismo stack que financial-control (Hono + Drizzle + SQLite en la API; React + Vite + Tailwind + Motion en la app) | Reutilizar código, componentes y sistema de animaciones |
| D-003 | 2026-11-23 | App Android con **Capacitor** en lugar de solo PWA | Una PWA no puede rastrear la ubicación en segundo plano |
| D-004 | 2026-11-23 | Rastreo con `@capacitor-community/background-geolocation` y API propia; sin servicio de rastreo de terceros | Gratis, datos en el servidor propio, suficiente para un usuario. Plan B: Transistorsoft |
| D-005 | 2026-11-23 | Tiempo real hacia la web con **SSE**; el teléfono envía por `POST` en lotes idempotentes | Una sola dirección, HTTP normal, pasa por Cloudflare y Traefik sin configuración |
| D-006 | 2026-11-23 | Mapas con **MapLibre GL JS** + **OpenFreeMap** | Sin clave ni cuotas; estilo oscuro configurable |
| D-007 | 2026-11-23 | Unidades enteras: metros, mililitros, coordenadas × 10⁷, centavos, puntos básicos | Misma filosofía de D-005 de financial-control: sin errores de flotantes |
| D-008 | 2026-11-23 | El shell de Android carga la app desplegada (`server.url = https://driver-app.paulperez.dev`) | Auto-deploy también en el teléfono y cookie *same-site* sin token aparte. Capacitor lo desaconseja para apps de tienda; aquí es uso personal y sin Google Play |
| D-009 | 2026-11-23 | Distribución como APK firmado desde GitHub Actions, sin Google Play | Uso personal; evita la revisión de ubicación en segundo plano |
| D-010 | 2026-11-23 | La meta se mide por defecto en **ganancia neta** y la diaria se recalcula según lo que falta del mes | La ganancia neta refleja si el día valió la pena; la meta dinámica corrige atrasos |
| D-011 | 2026-11-23 | La billetera de inDriver es una cuenta `platform_wallet`: recarga = transferencia, comisión = gasto, arqueo = ajuste | Separa dinero que sale del bolsillo del costo real; no obliga a registrar cada comisión |
| D-012 | 2026-11-23 | Puntos GPS crudos se purgan a los 90 días; se conservan recorridos simplificados | Privacidad y tamaño de la base |
| D-013 | 2026-11-23 | **Solo Android** (resuelve P-01) | Decisión del usuario |
| D-014 | 2026-11-23 | **El rastreo solo corre con el modo trabajo encendido** (jornada activa); no hay modo continuo (resuelve P-02) | Decisión del usuario; además ahorra batería |
| D-015 | 2026-11-23 | Ganancias y metas cuentan **solo la ganancia neta**: ingresos de categorías `work` − gastos de categorías `work`. No cuentan gastos/ingresos personales, transferencias (recargas de saldo) ni ajustes de saldo. Sin opción de medir en bruto (resuelve P-03) | Pedido del usuario: "solo lo que quede como ganancia" |
| D-016 | 2026-11-23 | Mismo look de financial-control (B · Noche, acento lima) sin cambios (resuelve P-04) | Decisión del usuario |
| D-017 | 2026-11-23 | Dominios `driver-app.paulperez.dev` / `driver-api.paulperez.dev`; proyecto Dokploy **CONTROL DRIVER** (resuelve P-05) | Decisión del usuario |
| D-018 | 2026-11-23 | Cada categoría tiene `scope` (`work` · `personal`), editable desde la app | Así el usuario decide qué gasto cuenta como costo del trabajo |
| D-019 | 2026-11-23 | El arqueo de una billetera de plataforma con saldo menor registra la diferencia como gasto "Comisión inDriver" (origen `platform_commission`), que sí resta de la ganancia | No obliga a anotar la comisión de cada viaje |
| D-020 | 2026-11-23 | Meta mensual en tabla `monthly_goals` (un registro por mes, se hereda al siguiente); meta de hoy = (meta − ganancia hasta ayer) ÷ días de trabajo restantes; semanal = suma de metas base; racha = días de trabajo seguidos cumplidos (los libres no la cortan) | Meta dinámica que no cambia durante el día e historial para la racha |
| D-021 | 2026-11-23 | Mismo usuario y contraseña del administrador que financial-control; `JWT_SECRET` propio en desarrollo y otro en producción | Un solo login para el usuario; sesiones independientes |
| D-022 | 2026-11-23 | Push (Firebase) y deudas se quitan de la base copiada y vuelven en la fase 4 | Primera publicación más simple |
| D-023 | 2026-11-23 | La ganancia neta usa lo que **realmente se pagó** en gasolina (gasto del repostaje). El costo de gasolina de viajes y jornadas es una estimación informativa (km × costo por km) y no se registra como gasto | Evita contar el combustible dos veces; el costo por km se calibra con el rendimiento real |
| D-024 | 2026-11-23 | Jornadas, viajes, repostajes y puntos llevan `client_id` (UUID del teléfono) y pasan por una **cola de salida en IndexedDB**; la API es idempotente | El modo trabajo funciona sin señal y se sincroniza al volver |
| D-025 | 2026-11-23 | Los puntos GPS se envían por HTTP nativo (CapacitorHttp) con un **token de dispositivo** (`POST /auth/device-token`, JWT de la sesión como `Authorization: Bearer`) | Android frena el HTTP del WebView tras ~5 min en segundo plano; el HTTP nativo no comparte la cookie |
| D-026 | 2026-11-23 | Los puntos guardan el `client_id` de su jornada y viaje; distancia, recorrido y gasolina se recalculan al llegar puntos (aunque lleguen tarde) | No depende del orden de llegada |
| D-027 | 2026-11-23 | Proyecto Firebase propio `control-driver-cd26` (apps web y Android); push nativo con `@capacitor-firebase/messaging` y web con el service worker; `push_devices.platform` decide el formato del mensaje | Aislado de financial-control; en Android el sistema muestra la notificación aunque la app esté cerrada |
| D-028 | 2026-11-23 | Worker de MapLibre empaquetado aparte (`?worker&url` + `setWorkerUrl`) y excluido del precache junto con el mapa | MapLibre arma la URL del worker de forma dinámica; el mapa (~1 MB) solo se descarga al abrir una pantalla con mapa |
| D-029 | 2026-11-23 | Reportes filtran jornadas y repostajes por su **fecha local** (no UTC) | Lo que pasa de noche en El Salvador ya es el día siguiente en UTC |
| D-030 | 2026-11-23 | APK por GitHub Actions: firmado si existen los secretos del keystore; si no, APK de depuración | Se puede probar antes de cargar los secretos |
| D-031 | 2026-11-23 | Tutoriales guiados con **driver.js** (patrón de bsolutionsco-app): uno por pantalla, se abre solo la primera vez, se repite con «?» o desde Más → Tutoriales; lo visto se guarda en el teléfono y en la cuenta (`tutorials_seen`, `id@versión`) | Pedido del usuario; consistencia con sus otras apps y sin repetir en otro dispositivo |
| D-033 | 2026-12-03 | **Multiusuario por invitación**: tabla `users` con rol `admin` o `driver`, `user_id` en todas las tablas de datos y registro solo con código de un solo uso generado por el administrador | Abrir la app a varios conductores sin registro abierto ni correo; una sola instancia y una sola base |
| D-034 | 2026-12-03 | El administrador **solo gestiona cuentas** (invitar, activar/desactivar, restablecer contraseña) y no ve datos ni ubicación de los conductores; respaldos solo para él | Privacidad de los conductores; la ubicación es dato sensible |
| D-032 | 2026-11-23 | Los tutoriales no se abren solos con el modo trabajo encendido; lo que no se puede resaltar (viaje en curso, hoja de cierre, resumen) se explica con capturas reales | Seguridad al manejar; explicación completa aunque la pantalla esté en otro estado |

## Preguntas abiertas

| ID | Pregunta | Propuesta por defecto |
|----|----------|-----------------------|
| P-06 | ¿Comisión de inDriver por viaje o solo por arqueo de saldo? | Ambas: sugerida por viaje con % configurable y corregida con el arqueo (hoy ya funciona el arqueo) |
| P-07 | ¿Integrar con financial-control (por ejemplo, enviar la ganancia del día como ingreso allá) o mantenerlas separadas? | Separadas; exportación CSV para cruzar datos |

## Bitácora de avance

Entradas en orden cronológico inverso.

### 2026-12-03 — Multiusuario (varios conductores)
- **API**: tablas `users` e `invitations`; `user_id` en cuentas, categorías, movimientos, deudas, vehículos, repostajes, jornadas, viajes, puntos GPS, metas, ajustes, dispositivos push y avisos. Migración `0002_multiusuario` (reconstrucción de tablas; todo lo existente pasa al usuario 1, el administrador, que toma usuario y hash del `.env` al arrancar). Las migraciones corren con claves foráneas apagadas y verifican `foreign_key_check` al terminar.
- Rutas nuevas: `POST /auth/register`, `PATCH /auth/me`, `POST /auth/change-password`, `/admin/users` (listar, activar/desactivar, restablecer contraseña) y `/admin/invitations` (listar, crear, revocar). `/backups` solo para el administrador. JWT con `sub` = id del usuario. Canal en vivo, alertas y cron por usuario activo.
- **App**: registro con código (`/registro?codigo=`), cambio de contraseña obligatorio tras un restablecimiento, Mi cuenta (`/cuenta`), Conductores (`/conductores`, solo admin: invitar y compartir por WhatsApp, revocar, activar/desactivar, contraseña temporal). Teléfono compartido: cola GPS, caché, jornada local, token de dispositivo y tutoriales por usuario.
- Pruebas: API 59 (aislamiento completo, invitaciones, flujos de contraseña y migración desde `0001` con datos). Prueba de humo en Docker con una copia de la base de desarrollo.
- Al desplegar, todos vuelven a iniciar sesión (cambió el formato del token). El usuario del administrador queda en minúsculas.

### 2026-11-23 — Tutoriales guiados
- 14 tutoriales paso a paso (86 pasos): bienvenida e inicio (17 pasos: ganancia neta, anillos y cálculo de la meta, saldos, recarga, tanque y apartado, barra de navegación y por dónde empezar), botón +, jornada y modo trabajo (con capturas de viaje en curso, cierre de viaje y resumen), metas, gasolina, movimientos, cuentas y su detalle (ajuste de saldo = comisión), categorías, deudas y su formulario, reportes, ajustes y avisos.
- Se abren solos la primera vez en cada pantalla, botón «?» en cada encabezado, centro en Más → Tutoriales con vistos y «Volver a mostrarlos todos». API: ajuste `tutorials_seen`.
- Pruebas: API 48 · App 27 (incluye que cada paso apunte a una marca `data-tour` existente). Verificado en viewport móvil: apertura automática, no se repite al recargar, «?» y centro.
- No requiere APK nuevo: el shell de Android carga la versión desplegada.

### 2026-11-23 — Fases 3, 4 y 5 completas
- **Conducción (fase 3)**: vehículo y repostajes (cada uno es un gasto en *Gasolina*), rendimiento real tanque lleno a tanque lleno, costo por km, nivel estimado del tanque con ajuste manual. **Modo trabajo**: jornada con GPS (Android nativo en segundo plano; en el navegador con la página abierta), viajes con un toque, hoja *Terminar viaje* (tarifa con teclado, efectivo/transferencia, plataforma, comisión sugerida), viaje a mano, km con pasajero y en vacío, resumen de jornada con el recorrido dibujado, **mapa en vivo** por SSE. Cola de salida offline e idempotencia por `client_id`.
- **Deudas y avisos (fase 4)**: módulo de deudas portado de financial-control + **apartado diario** (cuota ÷ días de trabajo hasta el vencimiento) y **meta sugerida** (cuotas + gastos personales promedio). Notificaciones: meta del día (hora configurable), meta cumplida, cuota por vencer, saldo de inDriver bajo, tanque bajo, resúmenes semanal y mensual; centro de notificaciones; push web y Android.
- **Reportes (fase 5)**: ganancia por día contra la meta, por hora, por km, km en vacío, promedio por día de la semana, gastos por categoría (trabajo/personal), recargas vs comisiones, gasolina, mapa de calor de inicios de viaje, exportación CSV. Purga de puntos GPS a los 90 días.
- **Android**: proyecto Capacitor (`dev.paulperez.controldriver`), íconos, `google-services.json`, workflow de APK. Keystore generado fuera del repo; la carga de secretos a GitHub queda como paso manual (docs/12).
- Botón **+** con acciones rápidas (gasto, gasolina, recarga inDriver, viaje a mano, ingreso); barra inferior: Inicio · Jornada · + · Metas · Más.
- Migración `0001_conduccion_deudas_avisos`. Pruebas: API 47 · App 24. Verificado de punta a punta en viewport móvil con GPS simulado y una base desechable (1.2 km, viaje de $4.50 con comisión $0.45, repostaje de $20, reportes y mapa).

### 2026-11-23 — Primera publicación (fase 1 y núcleo de la fase 2)
- **API** (`control-driver-api`): base de financial-control (Hono, Drizzle, SQLite, auth, cuentas, categorías, movimientos, respaldos) sin Gmail, deseos, presupuestos, recurrentes, reportes, deudas ni push. Nuevo: `categories.scope`, cuenta `platform_wallet` sembrada ("Billetera inDriver") junto a "Efectivo", categorías del conductor, `monthly_goals`, ajustes `work_days` y `default_commission_bp`, módulo `goals` y dashboard nuevo. Lógica pura en `src/lib/goals.ts`. Migración `0000_inicial`.
- **App** (`control-driver-app`): base de financial-control (diseño B · Noche, Motion, PWA). Inicio con **anillos de metas** (día/semana/mes con `pathLength`), ganancia neta de hoy, efectivo, saldo inDriver con **recarga rápida**, resumen del mes. Página **Metas** (meta del mes, días de trabajo, explicación). Categorías con selector *Del trabajo / Personal*. Confeti y vibración al cumplir la meta del día; racha con insignia.
- Pruebas: API 32 · App 18. Verificado en viewport móvil con una base desechable (ganancia $23.50 − $8.00 − $2.20 = $13.30; la comida y la recarga no restan).
- **Producción**: repos privados `paulalvarado/control-driver-api` y `-app`; proyecto Dokploy **CONTROL DRIVER** (API `10tbxsekPnWIwgCx3eraB` con volumen `control_driver_data` en `/data`; APP `EoGNl-8v3XoMfZMvnc8M7` con build arg `VITE_API_URL`); DNS A con proxy en Cloudflare; auto-deploy por push a `main`.
- Pendiente para la fase 3: Capacitor + proyecto Android, modo trabajo con GPS, viajes, gasolina.

### 2026-11-23 — Documentación inicial
- Revisión de financial-control (stack, animaciones, despliegue y dominios) como base.
- Documentos 01–11: visión, stack, arquitectura, rastreo en tiempo real (con opciones evaluadas y recomendación), módulos, modelo de datos, UI/animaciones, seguridad, despliegue, roadmap y decisiones.
