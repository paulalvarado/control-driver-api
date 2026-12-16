# 10 · Roadmap

Marcar cada tarea al completarla y registrar el avance en la [bitácora](11-bitacora-y-decisiones.md).

## Fase 0 — Documentación
- [x] Visión, alcance y stack
- [x] Arquitectura, rastreo en tiempo real y modelo de datos
- [x] Módulos, UI/animaciones, seguridad y despliegue
- [x] Resolver las preguntas abiertas de la bitácora
- [x] Documentación inicial de cada repositorio

## Fase 1 — Base técnica
**Diseño**
- [x] Diseño: mismo look B · Noche de financial-control (D-016)

**API**
- [x] Scaffolding copiando la base de financial-control-api (Hono, Drizzle, SQLite, Dockerfile, `docker-compose.yml`, Biome, Vitest)
- [x] Configuración validada con Zod, autenticación del administrador, errores uniformes, `/health`
- [x] Migración inicial: cuentas, categorías (con `scope`), movimientos, ajustes + seed

**App**
- [x] Scaffolding copiando la base de financial-control-app (Vite, Tailwind, componentes propios, Motion, TanStack Query, PWA)
- [x] Capacitor + proyecto Android; `server.url` configurable; capa `lib/plataforma.ts`
- [x] Layout: barra inferior con FAB, transiciones de página, login

**Despliegue temprano**
- [x] Repos en GitHub, proyecto CONTROL DRIVER en Dokploy, dominios y HTTPS, auto-deploy verificado
- [x] Workflow de GitHub Actions que genera el APK (firmado al cargar los secretos: docs/12)

## Fase 2 — Finanzas y metas
- [x] Cuentas (efectivo, banco, billetera inDriver) y movimientos con alta rápida
- [x] Gastos personales con categorías sembradas
- [x] Metas: mensual, semanal y diaria dinámica; días de trabajo; racha (falta: días libres puntuales)
- [x] Dashboard con anillos de meta y montos animados

## Fase 3 — Conducción
- [x] Vehículo y repostajes; rendimiento tanque lleno a tanque lleno; nivel estimado del tanque
- [x] Rastreo nativo **solo con el modo trabajo encendido**: cola en IndexedDB, lotes idempotentes, notificación fija
- [x] Jornadas y viajes (con GPS y manuales); km en vacío; costo de gasolina por viaje
- [x] inDriver: recargas, comisiones, arqueo de saldo
- [x] Mapa en vivo por SSE (MapLibre + OpenFreeMap) y resumen de jornada con recorrido dibujado
- [x] Guía de exclusión de optimización de batería
- [ ] Prueba en jornada real: batería, precisión de km contra odómetro (con el APK en el teléfono)

## Fase 4 — Deudas y alertas
- [x] Deudas con frecuencia y día de pago (portado de financial-control), proyección y celebración
- [x] Apartado diario para deudas integrado a la meta
- [x] Push (Android nativo + web): meta del día, cuota por vencer, saldo inDriver bajo, tanque bajo
- [x] Centro de notificaciones y preferencias

## Fase 5 — Reportes y pulido
- [x] Ganancia por hora / por km / por día de la semana; consumo y costo por km; recargas vs comisiones
- [x] Mapa de calor de inicios de viaje
- [x] Exportación CSV; respaldos y purga de ubicaciones

## Fase 6 — Multiusuario
- [x] Tabla `users` y `user_id` en todas las tablas de datos; migración que asigna lo existente al administrador
- [x] Invitaciones de un solo uso y registro con código
- [x] Administración de conductores: activar/desactivar, restablecer contraseña (temporal y cambio obligatorio)
- [x] Mi cuenta: nombre visible y cambio de contraseña
- [x] Aislamiento por usuario en API, canal en vivo, avisos y push; teléfono compartido seguro (cola y caché por usuario)

## Pendientes manuales
- [ ] Cargar los secretos del keystore y generar el APK firmado (docs/12, A)
- [ ] Clave VAPID y cuenta de servicio de Firebase (docs/12, B)
- [ ] Días libres puntuales (feriados) en el calendario de trabajo
