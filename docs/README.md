# control-driver-api — documentación

API de Control Driver: Node 24 + Hono + Drizzle + SQLite (WAL), todo dentro de Docker. Base copiada de `financial-control-api`; la documentación general está en [../../docs](../../docs/README.md).

## Comandos (siempre en Docker)

| Acción | Comando |
|--------|---------|
| Levantar en desarrollo | `docker compose up --watch` |
| Pruebas | `docker compose run --rm api npm test` |
| Tipos y lint | `docker compose run --rm api sh -c "npm run typecheck && npm run lint"` |
| Nueva migración | `docker compose run --rm api npm run db:generate -- --name <nombre>` |
| Hash de contraseña | `docker compose run --rm api npm run hash-password -- "contraseña"` |

Las migraciones y los datos iniciales (categorías, cuentas Efectivo y Billetera inDriver, ajustes) se aplican solos al arrancar.

## Variables del `.env`

`NODE_ENV`, `PORT`, `APP_URL`, `API_URL`, `COOKIE_DOMAIN`, `APP_TIMEZONE` (`America/El_Salvador`), `DATABASE_PATH`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` (entre comillas simples; solo crean el administrador inicial, usuario 1), `JWT_SECRET`, `SESSION_DAYS`, `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` (opcionales, push), `ALERTS_CRON`, `FREQUENT_ALERTS_CRON`, `BACKUP_CRON`, `BACKUP_RETENTION_DAYS`, `LOCATION_RETENTION_DAYS`. En producción las mismas, en el panel *Environment* de Dokploy.

## Estructura

```
src/
├── app.ts / server.ts        ← app Hono y arranque (migraciones, seed, jobs)
├── config/env.ts             ← variables validadas con Zod
├── db/schema/                ← users e invitations (multiusuario, `user_id` en todo), accounts, categories (scope work|personal), transactions, monthly_goals, settings
├── lib/goals.ts              ← cálculo puro de metas y racha (con pruebas)
├── modules/                  ← auth, users (admin), accounts, categories, transactions, goals, dashboard, settings, backups, health
└── jobs/                     ← respaldo diario
```

## Endpoints (`/api/v1`)

| Ruta | Uso |
|------|-----|
| `GET /health` | Estado (público) |
| `POST /auth/login`, `POST /auth/logout`, `POST /auth/logout-all`, `GET/PATCH /auth/me` | Sesión y nombre visible |
| `POST /auth/register` | Registro con código de invitación (crea el conductor y siembra sus datos) |
| `POST /auth/change-password` | Cambio de contraseña (también el obligatorio tras un restablecimiento: `403 PASSWORD_CHANGE_REQUIRED` en el resto) |
| `GET /admin/users` · `PATCH /admin/users/:id` · `POST /admin/users/:id/reset-password` | Solo admin: conductores, activar/desactivar, contraseña temporal |
| `GET/POST /admin/invitations` · `DELETE /admin/invitations/:id` | Solo admin: invitaciones de un solo uso |
| `GET /dashboard` | Metas, totales de hoy y del mes, efectivo, saldo inDriver, últimos movimientos |
| `GET /goals?date=` | Metas del día, semana y mes en ganancia neta, y racha |
| `GET /goals/monthly?month=` · `PUT /goals/monthly` | Meta del mes (se hereda a los meses siguientes) |
| `/accounts` (CRUD) · `POST /accounts/:id/adjust` | Cuentas; el arqueo de una billetera de plataforma registra la diferencia como "Comisión inDriver" |
| `/categories` (CRUD) | Categorías con `scope` |
| `/transactions` (CRUD, filtros, restaurar) | Movimientos |
| `GET/PATCH /settings` | Días de trabajo, comisión sugerida, hora del recordatorio, umbrales, silencio, tipos de aviso |
| `/backups` | Respaldos de SQLite (solo admin) |
| `POST /auth/device-token` | Token (JWT) para el envío nativo de puntos desde Android (`Authorization: Bearer`) |
| `GET/PUT /vehicle` · `POST /vehicle/level` | Vehículo, rendimiento, costo por km, tanque estimado, ajuste manual |
| `POST /refuels` · `DELETE /refuels/:id` | Repostajes (crean/anulan su gasto en *Gasolina*) |
| `GET /work/current` | Jornada activa con resumen, viaje activo y último punto |
| `POST /work/shifts/start` · `POST /work/shifts/:clientId/end` · `GET /work/shifts[/:clientId]` | Modo trabajo (idempotente por `clientId`) |
| `POST /work/trips/start` · `/:clientId/end` · `/:clientId/cancel` · `/manual` · `GET /work/trips` · `PATCH/DELETE /work/trips/:id` | Viajes; al terminar crean ingreso y comisión |
| `POST /work/locations/batch` | Lote de hasta 500 puntos GPS (idempotente) |
| `GET /live` | SSE: `position`, `shift`, `trip`, `ping` |
| `/debts` | Deudas, pagos, proyección (portado de financial-control) |
| `GET /goals/suggestion` | Meta sugerida (cuotas + gastos personales promedio) |
| `/notifications` · `/push` | Centro de avisos y dispositivos push (`platform` web/android) |
| `GET /reports` · `GET /reports/export.csv` | Reporte del rango y CSV |
| `POST /jobs/daily` · `POST /jobs/frequent` | Ejecutar los jobs de alertas a mano (del usuario de la sesión) |

Todo lo que no es `/health`, `/auth/login` ni `/auth/register` exige sesión y filtra por el usuario de la sesión (D-033).

## Jobs

| Job | Cuándo | Qué hace |
|-----|--------|----------|
| alertas-diarias | `ALERTS_CRON` (08:00) | Cuotas por vencer, resumen semanal (lunes) y mensual (día 1) |
| alertas-frecuentes | `FREQUENT_ALERTS_CRON` (cada 15 min) | Meta del día (a la hora configurada), meta cumplida, saldo inDriver bajo, tanque bajo |
| respaldo | `BACKUP_CRON` (03:00) | Purga puntos GPS de más de `LOCATION_RETENTION_DAYS` y respalda SQLite |

## Regla de ganancia neta

Ganancia neta = ingresos de categorías `work` − gastos de categorías `work`. No cuentan: gastos e ingresos personales, transferencias (recargas de saldo) ni ajustes de saldo. Sí cuenta la comisión que sale del arqueo de la billetera (origen `platform_commission`).
