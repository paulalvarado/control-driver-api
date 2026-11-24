/**
 * Esquemas de validación del modo trabajo: jornadas, viajes y puntos GPS.
 */
import { z } from 'zod';
import { FORMAS_PAGO_VIAJE, PLATAFORMAS_VIAJE } from '../../db/schema/index.js';
import { zCentavosNoNegativo, zFecha, zId, zTextoOpcional } from '../../lib/schemas.js';
import { zClientId, zInstante, zLatE7, zLngE7 } from '../vehicles/vehicles.schemas.js';

/** Cuerpo de POST /work/shifts/start. */
export const esquemaIniciarJornada = z.object({ clientId: zClientId, startedAt: zInstante });

/** Cuerpo de POST /work/shifts/:clientId/end. */
export const esquemaTerminarJornada = z.object({ endedAt: zInstante });

/** Cuerpo de POST /work/trips/start. */
export const esquemaIniciarViaje = z.object({
  clientId: zClientId,
  shiftClientId: zClientId,
  startedAt: zInstante,
  platform: z.enum(PLATAFORMAS_VIAJE).default('indriver'),
});

/** Cuerpo de POST /work/trips/:clientId/end. */
export const esquemaTerminarViaje = z.object({
  endedAt: zInstante,
  fareCents: zCentavosNoNegativo,
  paymentMethod: z.enum(FORMAS_PAGO_VIAJE).default('cash'),
  /** Si no se envía, se usa la comisión sugerida (% configurado). */
  commissionCents: zCentavosNoNegativo.optional(),
  platform: z.enum(PLATAFORMAS_VIAJE).optional(),
  accountId: zId.nullish(),
  notes: zTextoOpcional(200),
});

/** Cuerpo de POST /work/trips/manual. */
export const esquemaViajeManual = z.object({
  clientId: zClientId,
  date: zFecha,
  fareCents: zCentavosNoNegativo,
  paymentMethod: z.enum(FORMAS_PAGO_VIAJE).default('cash'),
  platform: z.enum(PLATAFORMAS_VIAJE).default('indriver'),
  commissionCents: zCentavosNoNegativo.optional(),
  distanceM: z.number().int().min(0).max(1_000_000).optional(),
  accountId: zId.nullish(),
  notes: zTextoOpcional(200),
});

/** Cuerpo de PATCH /work/trips/:id. */
export const esquemaActualizarViaje = z.object({
  fareCents: zCentavosNoNegativo.optional(),
  paymentMethod: z.enum(FORMAS_PAGO_VIAJE).optional(),
  commissionCents: zCentavosNoNegativo.optional(),
  platform: z.enum(PLATAFORMAS_VIAJE).optional(),
  accountId: zId.nullish(),
  notes: zTextoOpcional(200),
});

/** Un punto GPS enviado por el teléfono. */
export const esquemaPunto = z.object({
  clientId: zClientId,
  recordedAt: zInstante,
  latE7: zLatE7,
  lngE7: zLngE7,
  accuracyM: z.number().int().min(0).max(10_000),
  speedCms: z.number().int().min(0).max(10_000).nullish(),
  bearingDeg: z.number().int().min(0).max(360).nullish(),
  altitudeM: z.number().int().min(-500).max(9_000).nullish(),
  shiftClientId: zClientId,
  tripClientId: zClientId.nullish(),
});

/** Cuerpo de POST /work/locations/batch (máximo 500 puntos por lote). */
export const esquemaLotePuntos = z.object({ points: z.array(esquemaPunto).max(500) });

/** Query de listados por rango de fechas. */
export const esquemaRango = z.object({
  from: zFecha.optional(),
  to: zFecha.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type DatosIniciarJornada = z.infer<typeof esquemaIniciarJornada>;
export type DatosIniciarViaje = z.infer<typeof esquemaIniciarViaje>;
export type DatosTerminarViaje = z.infer<typeof esquemaTerminarViaje>;
export type DatosViajeManual = z.infer<typeof esquemaViajeManual>;
export type DatosActualizarViaje = z.infer<typeof esquemaActualizarViaje>;
export type DatosPunto = z.infer<typeof esquemaPunto>;
