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

`NODE_ENV`, `PORT`, `APP_URL`, `API_URL`, `COOKIE_DOMAIN`, `APP_TIMEZONE` (`America/El_Salvador`), `DATABASE_PATH`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` (entre comillas simples), `JWT_SECRET`, `SESSION_DAYS`, `BACKUP_CRON`, `BACKUP_RETENTION_DAYS`. En producción las mismas, en el panel *Environment* de Dokploy.

## Estructura

```
src/
├── app.ts / server.ts        ← app Hono y arranque (migraciones, seed, jobs)
├── config/env.ts             ← variables validadas con Zod
├── db/schema/                ← accounts, categories (scope work|personal), transactions, monthly_goals, settings
├── lib/goals.ts              ← cálculo puro de metas y racha (con pruebas)
├── modules/                  ← auth, accounts, categories, transactions, goals, dashboard, settings, backups, health
└── jobs/                     ← respaldo diario
```

## Endpoints (`/api/v1`)

| Ruta | Uso |
|------|-----|
| `GET /health` | Estado (público) |
| `POST /auth/login`, `POST /auth/logout`, `POST /auth/logout-all`, `GET /auth/me` | Sesión |
| `GET /dashboard` | Metas, totales de hoy y del mes, efectivo, saldo inDriver, últimos movimientos |
| `GET /goals?date=` | Metas del día, semana y mes en ganancia neta, y racha |
| `GET /goals/monthly?month=` · `PUT /goals/monthly` | Meta del mes (se hereda a los meses siguientes) |
| `/accounts` (CRUD) · `POST /accounts/:id/adjust` | Cuentas; el arqueo de una billetera de plataforma registra la diferencia como "Comisión inDriver" |
| `/categories` (CRUD) | Categorías con `scope` |
| `/transactions` (CRUD, filtros, restaurar) | Movimientos |
| `GET/PATCH /settings` | `workDays`, `defaultCommissionBp` |
| `/backups` | Respaldos de SQLite |

## Regla de ganancia neta

Ganancia neta = ingresos de categorías `work` − gastos de categorías `work`. No cuentan: gastos e ingresos personales, transferencias (recargas de saldo) ni ajustes de saldo. Sí cuenta la comisión que sale del arqueo de la billetera (origen `platform_commission`).
