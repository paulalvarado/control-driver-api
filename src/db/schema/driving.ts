/**
 * Modelos de conducción: vehículo, repostajes, jornadas (modo trabajo), viajes y puntos GPS.
 *
 * Unidades enteras (docs/06-modelo-de-datos.md): metros, mililitros, metros por litro,
 * coordenadas en grados × 10⁷, centavos.
 *
 * Jornadas, viajes, repostajes y puntos llevan un `client_id` (UUID generado en el teléfono):
 * la app puede registrarlos sin conexión y reenviarlos sin crear duplicados. Los puntos guardan
 * el `client_id` de su jornada y de su viaje, así no dependen del orden en que lleguen.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { booleano, columnasBase } from './_columnas.js';
import { transactions } from './transactions.js';
import { refUsuario } from './users.js';

/** Tipos de combustible. */
export const TIPOS_COMBUSTIBLE = ['regular', 'special', 'diesel'] as const;

/** Vehículo con el que se trabaja. Solo uno activo a la vez. */
export const vehicles = sqliteTable(
  'vehicles',
  {
    ...columnasBase,
    userId: refUsuario(),
    name: text('name').notNull(),
    fuelType: text('fuel_type', { enum: TIPOS_COMBUSTIBLE }).notNull().default('regular'),
    tankCapacityMl: integer('tank_capacity_ml').notNull(),
    /** Rendimiento estimado inicial en metros por litro (se reemplaza por el real al medirlo). */
    estimatedMPerL: integer('estimated_m_per_l').notNull(),
    initialOdometerM: integer('initial_odometer_m'),
    /** Nivel ajustado a mano ("medio tanque") y cuándo; sirve de ancla para estimar el tanque. */
    fuelLevelMl: integer('fuel_level_ml'),
    fuelLevelSetAt: text('fuel_level_set_at'),
    active: booleano('active').notNull().default(true),
  },
  (t) => [index('vehicles_user_idx').on(t.userId)],
);

/** Repostajes de combustible. Cada uno genera un gasto en la categoría "Gasolina". */
export const refuels = sqliteTable(
  'refuels',
  {
    ...columnasBase,
    userId: refUsuario(),
    clientId: text('client_id').notNull(),
    vehicleId: integer('vehicle_id')
      .notNull()
      .references(() => vehicles.id, { onDelete: 'restrict' }),
    transactionId: integer('transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
    /** Instante del repostaje (ISO UTC). */
    filledAt: text('filled_at').notNull(),
    amountCents: integer('amount_cents').notNull(),
    pricePerGallonCents: integer('price_per_gallon_cents').notNull(),
    volumeMl: integer('volume_ml').notNull(),
    fullTank: booleano('full_tank').notNull().default(false),
    odometerM: integer('odometer_m'),
    station: text('station'),
    latE7: integer('lat_e7'),
    lngE7: integer('lng_e7'),
    deletedAt: text('deleted_at'),
  },
  (t) => [
    uniqueIndex('refuels_user_client_unique').on(t.userId, t.clientId),
    index('refuels_user_filled_idx').on(t.userId, t.filledAt),
    check('refuels_volume_positive', sql`${t.volumeMl} > 0`),
    check('refuels_amount_positive', sql`${t.amountCents} > 0`),
  ],
);

/** Jornadas: periodos con el modo trabajo encendido (el GPS solo corre durante una jornada). */
export const shifts = sqliteTable(
  'shifts',
  {
    ...columnasBase,
    userId: refUsuario(),
    clientId: text('client_id').notNull(),
    vehicleId: integer('vehicle_id').references(() => vehicles.id, { onDelete: 'set null' }),
    startedAt: text('started_at').notNull(),
    /** null = jornada activa (solo puede haber una). */
    endedAt: text('ended_at'),
    /** Distancia recorrida (GPS filtrado), se recalcula al llegar puntos. */
    distanceM: integer('distance_m').notNull().default(0),
    /** Recorrido simplificado (polyline codificada) para dibujarlo sin cargar todos los puntos. */
    routePolyline: text('route_polyline'),
  },
  (t) => [
    uniqueIndex('shifts_user_client_unique').on(t.userId, t.clientId),
    index('shifts_user_started_idx').on(t.userId, t.startedAt),
  ],
);

/** Plataformas de los viajes. */
export const PLATAFORMAS_VIAJE = ['indriver', 'private', 'other'] as const;
/** Forma de cobro del viaje. */
export const FORMAS_PAGO_VIAJE = ['cash', 'transfer'] as const;
/** Estado del viaje. */
export const ESTADOS_VIAJE = ['active', 'completed', 'cancelled'] as const;

/** Viajes con pasajero (con GPS dentro de una jornada, o registrados a mano). */
export const trips = sqliteTable(
  'trips',
  {
    ...columnasBase,
    userId: refUsuario(),
    clientId: text('client_id').notNull(),
    shiftClientId: text('shift_client_id'),
    platform: text('platform', { enum: PLATAFORMAS_VIAJE }).notNull().default('indriver'),
    status: text('status', { enum: ESTADOS_VIAJE }).notNull().default('active'),
    entryMode: text('entry_mode', { enum: ['tracked', 'manual'] })
      .notNull()
      .default('tracked'),
    startedAt: text('started_at').notNull(),
    endedAt: text('ended_at'),
    /** Fecha contable del viaje (YYYY-MM-DD en la zona de la app). */
    date: text('date').notNull(),
    distanceM: integer('distance_m').notNull().default(0),
    fareCents: integer('fare_cents').notNull().default(0),
    paymentMethod: text('payment_method', { enum: FORMAS_PAGO_VIAJE }).notNull().default('cash'),
    commissionCents: integer('commission_cents').notNull().default(0),
    /** Costo estimado de gasolina (distancia × costo por km vigente). Informativo: no es un gasto. */
    fuelCostCents: integer('fuel_cost_cents').notNull().default(0),
    originLatE7: integer('origin_lat_e7'),
    originLngE7: integer('origin_lng_e7'),
    destinationLatE7: integer('destination_lat_e7'),
    destinationLngE7: integer('destination_lng_e7'),
    routePolyline: text('route_polyline'),
    incomeTransactionId: integer('income_transaction_id').references(() => transactions.id, {
      onDelete: 'set null',
    }),
    commissionTransactionId: integer('commission_transaction_id').references(() => transactions.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    deletedAt: text('deleted_at'),
  },
  (t) => [
    uniqueIndex('trips_user_client_unique').on(t.userId, t.clientId),
    index('trips_user_date_idx').on(t.userId, t.date),
    index('trips_user_shift_idx').on(t.userId, t.shiftClientId),
  ],
);

/** Puntos GPS crudos (se purgan a los LOCATION_RETENTION_DAYS días). */
export const locationPoints = sqliteTable(
  'location_points',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: refUsuario(),
    clientId: text('client_id').notNull(),
    recordedAt: text('recorded_at').notNull(),
    latE7: integer('lat_e7').notNull(),
    lngE7: integer('lng_e7').notNull(),
    accuracyM: integer('accuracy_m').notNull(),
    /** Velocidad en cm/s. */
    speedCms: integer('speed_cms'),
    bearingDeg: integer('bearing_deg'),
    altitudeM: integer('altitude_m'),
    shiftClientId: text('shift_client_id').notNull(),
    tripClientId: text('trip_client_id'),
  },
  (t) => [
    uniqueIndex('location_points_user_client_unique').on(t.userId, t.clientId),
    index('location_points_recorded_idx').on(t.recordedAt),
    index('location_points_user_recorded_idx').on(t.userId, t.recordedAt),
    index('location_points_user_shift_idx').on(t.userId, t.shiftClientId, t.recordedAt),
    index('location_points_user_trip_idx').on(t.userId, t.tripClientId, t.recordedAt),
  ],
);

export type Vehicle = typeof vehicles.$inferSelect;
export type Refuel = typeof refuels.$inferSelect;
export type Shift = typeof shifts.$inferSelect;
export type Trip = typeof trips.$inferSelect;
export type LocationPoint = typeof locationPoints.$inferSelect;
