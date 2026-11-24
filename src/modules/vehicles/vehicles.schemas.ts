/**
 * Esquemas de validación de vehículo y repostajes (unidades enteras: ml, m, m/L, centavos).
 */
import { z } from 'zod';
import { TIPOS_COMBUSTIBLE } from '../../db/schema/index.js';
import { zCentavos, zId, zTextoOpcional } from '../../lib/schemas.js';

/** UUID generado en el teléfono para registrar sin conexión sin duplicar. */
export const zClientId = z.string().trim().min(8).max(64);
/** Instante ISO 8601. */
export const zInstante = z.iso.datetime({ offset: true });
/** Coordenada en grados × 10⁷. */
export const zLatE7 = z.number().int().min(-900_000_000).max(900_000_000);
export const zLngE7 = z.number().int().min(-1_800_000_000).max(1_800_000_000);

/** Cuerpo de PUT /vehicle. */
export const esquemaVehiculo = z.object({
  name: z.string().trim().min(1, 'Ponle un nombre').max(60),
  fuelType: z.enum(TIPOS_COMBUSTIBLE).default('regular'),
  /** Capacidad del tanque en mililitros (entre 10 L y 200 L). */
  tankCapacityMl: z.number().int().min(10_000).max(200_000),
  /** Rendimiento estimado en metros por litro (entre ~2 y ~40 km/L). */
  estimatedMPerL: z.number().int().min(2_000).max(40_000),
  initialOdometerM: z.number().int().min(0).nullish(),
});

/** Cuerpo de POST /refuels. */
export const esquemaRepostaje = z.object({
  clientId: zClientId,
  filledAt: zInstante.optional(),
  amountCents: zCentavos,
  pricePerGallonCents: zCentavos,
  /** Si no se envía, se calcula con monto ÷ precio. */
  volumeMl: z.number().int().positive().max(300_000).optional(),
  fullTank: z.boolean().default(false),
  accountId: zId,
  odometerM: z.number().int().min(0).nullish(),
  station: zTextoOpcional(60),
  latE7: zLatE7.nullish(),
  lngE7: zLngE7.nullish(),
});

/** Cuerpo de POST /vehicle/level. */
export const esquemaNivel = z.object({ levelMl: z.number().int().min(0).max(200_000) });

export type DatosVehiculo = z.infer<typeof esquemaVehiculo>;
export type DatosRepostaje = z.infer<typeof esquemaRepostaje>;
