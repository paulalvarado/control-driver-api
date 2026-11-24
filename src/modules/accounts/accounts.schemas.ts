/**
 * Esquemas de validación del módulo de cuentas.
 */
import { z } from 'zod';
import { TIPOS_CUENTA } from '../../db/schema/index.js';
import { parcial, zBooleanoQuery, zCentavos, zCentavosConSigno, zColor, zIcono } from '../../lib/schemas.js';

/** Cuerpo de POST /accounts. */
export const esquemaCrearCuenta = z.object({
  name: z.string().trim().min(1, 'Ponle un nombre a la cuenta').max(60),
  type: z.enum(TIPOS_CUENTA),
  initialBalanceCents: zCentavosConSigno.default(0),
  creditLimitCents: zCentavos.nullish(),
  color: zColor.nullish(),
  icon: zIcono.nullish(),
  includeInTotal: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
});

/** Cuerpo de PATCH /accounts/:id (todo opcional, más `archived`). */
export const esquemaActualizarCuenta = parcial(esquemaCrearCuenta).extend({ archived: z.boolean().optional() });

/** Query de GET /accounts. */
export const esquemaListarCuentas = z.object({ archived: zBooleanoQuery });

/** Cuerpo de POST /accounts/:id/adjust: saldo real que tiene la cuenta. */
export const esquemaAjustarSaldo = z.object({ realBalanceCents: zCentavosConSigno });

export type DatosCrearCuenta = z.infer<typeof esquemaCrearCuenta>;
export type DatosActualizarCuenta = z.infer<typeof esquemaActualizarCuenta>;
