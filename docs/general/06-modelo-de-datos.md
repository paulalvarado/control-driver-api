# 06 · Modelo de datos

**SQLite** con **Drizzle ORM**, mismas reglas que financial-control. El esquema TypeScript (`control-driver-api/src/db/schema/`) será la fuente de verdad; migraciones con `drizzle-kit generate`.

## Reglas generales

| Regla | Detalle |
|-------|---------|
| Dinero | Enteros en **centavos** (`*_cents`). Nunca `REAL` |
| Distancia | Enteros en **metros** (`*_m`) |
| Volumen de combustible | Enteros en **mililitros** (`*_ml`); la UI muestra galones (1 gal US = 3785.41 ml) |
| Rendimiento | Entero en **metros por litro** (`m_per_l`); la UI muestra km/galón |
| Coordenadas | Enteros en **grados × 10⁷** (`lat_e7`, `lng_e7`): precisión de ~1 cm sin flotantes |
| Porcentajes | Puntos básicos (`*_bp`): 10 % → `1000` |
| Fechas | `YYYY-MM-DD` para fechas contables; ISO 8601 UTC para instantes |
| Zona horaria | `APP_TIMEZONE=America/El_Salvador` para "hoy", semanas y meses |
| Saldos | Calculados desde movimientos, no almacenados (D-006 de financial-control) |
| IDs | `INTEGER PRIMARY KEY AUTOINCREMENT`; `client_id` UUID donde la app crea registros sin conexión |
| Borrado | Lógico (`deleted_at`) en movimientos, viajes, repostajes y deudas |
| Auditoría | `created_at` y `updated_at` en todas las tablas |
| Usuario | Toda tabla de datos lleva `user_id` (FK a `users`, `ON DELETE CASCADE`); `debt_payments` cuelga de su deuda. Únicos por usuario: `client_id`, nombre de categoría, mes de meta, clave de ajuste, `dedupe_key` de aviso (D-033) |

## Diagrama de relaciones

```
accounts ──< transactions >── categories (scope: work | personal)
   │            ▲  ▲  ▲
   │            │  │  └──── refuels ──> vehicles
   │            │  └─────── trips ──> shifts ──> vehicles
   │            └────────── debt_payments ──> debts
   │
location_points ──> shifts, trips
goals (periodos)   goal_days (cierre diario, racha)   work_calendar (días libres)
push_devices   notifications   settings (clave/valor)
```

## Usuarios e invitaciones (D-033)

- `users`: `username` (minúsculas, único), `display_name`, `password_hash`, `role` (`admin` · `driver`), `active`, `session_version`, `must_change_password`, `last_login_at`. El usuario 1 es el administrador.
- `invitations`: `code_hash` (SHA-256, único), `note`, `created_by`, `expires_at`, `used_at`, `used_by`, `revoked_at`.
- Migración `0002_multiusuario`: crea ambas tablas, reconstruye las tablas de datos con `user_id` y asigna todo lo existente al usuario 1. El ajuste global `session_version` pasó a la columna del usuario.

## Tablas heredadas de financial-control

`accounts`, `categories`, `transactions`, `debts`, `debt_payments`, `push_devices`, `notifications`, `settings` — con estos cambios:

- `accounts.type` agrega `platform_wallet` (billetera inDriver) y la columna `platform` (`indriver`, …).
- `categories` agrega `scope` (`work` · `personal`).
- `transactions.source` agrega `trip`, `trip_commission`, `refuel`, `platform_adjustment`.
- `transactions` agrega `trip_id` y `refuel_id` (FK nulas).

## Tablas nuevas

### `vehicles`
| Columna | Tipo | Notas |
|---------|------|-------|
| id | integer PK | |
| name | text | "Corolla 2015" |
| fuel_type | text | `regular` · `special` · `diesel` |
| tank_capacity_ml | integer | |
| estimated_m_per_l | integer | Rendimiento inicial estimado |
| initial_odometer_m | integer null | |
| active | integer (bool) | Un solo activo |

### `refuels`
| Columna | Tipo | Notas |
|---------|------|-------|
| id | integer PK | |
| client_id | text unique | Idempotencia sin conexión |
| vehicle_id | integer FK | |
| transaction_id | integer FK | Gasto generado |
| filled_at | text | Instante |
| amount_cents | integer | Total pagado |
| price_per_gallon_cents | integer | |
| volume_ml | integer | Calculado o ingresado |
| full_tank | integer (bool) | Para el cálculo de rendimiento |
| odometer_m | integer null | |
| station | text null | |
| lat_e7, lng_e7 | integer null | Dónde se repostó |

### `shifts` — jornadas
| Columna | Tipo | Notas |
|---------|------|-------|
| id | integer PK | |
| client_id | text unique | |
| vehicle_id | integer FK | |
| started_at / ended_at | text | `ended_at` null = jornada activa (solo una) |
| distance_m | integer | Acumulada al recibir puntos |
| route_polyline | text null | Recorrido simplificado (al cerrar) |
| fuel_cost_cents | integer null | Calculado al cerrar |

### `trips` — viajes
| Columna | Tipo | Notas |
|---------|------|-------|
| id | integer PK | |
| client_id | text unique | |
| shift_id | integer FK null | Null si se registró a mano fuera de jornada |
| platform | text | `indriver` · `private` · `other` |
| started_at / ended_at | text | |
| distance_m | integer | GPS o estimada |
| fare_cents | integer | Tarifa cobrada |
| payment_method | text | `cash` · `transfer` |
| commission_cents | integer | |
| fuel_cost_cents | integer | Costo calculado con el costo por km vigente |
| origin_label / destination_label | text null | Zona (geocodificación inversa) |
| origin_lat_e7 … destination_lng_e7 | integer null | |
| route_polyline | text null | |
| income_transaction_id | integer FK null | |
| commission_transaction_id | integer FK null | |
| entry_mode | text | `tracked` · `manual` |

### `location_points` — puntos GPS
| Columna | Tipo | Notas |
|---------|------|-------|
| id | integer PK | |
| client_id | text unique | `INSERT … ON CONFLICT DO NOTHING` |
| recorded_at | text | Instante del GPS |
| lat_e7, lng_e7 | integer | |
| accuracy_m | integer | |
| speed_cms | integer null | cm/s |
| bearing_deg | integer null | |
| altitude_m | integer null | |
| mode | text | `shift` · `continuous` |
| shift_id / trip_id | integer FK null | |

Índices: `(recorded_at)`, `(shift_id, recorded_at)`, `(trip_id, recorded_at)`.

**Volumen**: con un punto cada ~15 m, 150 km diarios ≈ 10 000 puntos/día ≈ 3 millones/año. Por eso los puntos crudos se purgan a los `LOCATION_RETENTION_DAYS` (90 por defecto) con un job, conservando las polylines simplificadas de jornadas y viajes.

### `goals` — metas
| Columna | Tipo | Notas |
|---------|------|-------|
| id | integer PK | |
| period | text | `month` (la base); opcionales `week` y `day` si se fijan a mano |
| starts_on | text | Primer día del periodo |
| basis | text | `net` (ganancia neta) · `gross` (ingreso bruto) |
| amount_cents | integer | |
| manual | integer (bool) | false = calculada desde la mensual |

### `goal_days` — cierre de cada día
| Columna | Tipo | Notas |
|---------|------|-------|
| date | text PK | |
| target_cents | integer | Meta ajustada congelada al iniciar el día |
| achieved_cents | integer | Resultado al cierre |
| met | integer (bool) | Para la racha |
| work_day | integer (bool) | |

### `work_calendar`
Días de trabajo por día de la semana (en `settings`) + excepciones por fecha (`date`, `is_work_day`, `note`).

### Ajustes nuevos (`settings`)
`goal_basis`, `week_start`, `work_days`, `default_commission_bp`, `platform_low_balance_cents`, `low_fuel_threshold_bp`, `tracking_continuous_enabled`, `location_retention_days`, `goal_reminder_time`.
