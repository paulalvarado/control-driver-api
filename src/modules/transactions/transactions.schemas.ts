/**
 * Esquemas de validación del módulo de movimientos.
 */
import { z } from 'zod';
import { ORIGENES_MOVIMIENTO, TIPOS_MOVIMIENTO } from '../../db/schema/index.js';
import { parcial, zCentavos, zCentavosNoNegativo, zFecha, zId, zTextoOpcional } from '../../lib/schemas.js';

/** Campos editables de un movimiento. */
const camposMovimiento = {
  type: z.enum(TIPOS_MOVIMIENTO),
  amountCents: zCentavos,
  accountId: zId,
  toAccountId: zId.nullish(),
  categoryId: zId.nullish(),
  date: zFecha,
  description: zTextoOpcional(120),
  notes: zTextoOpcional(500),
};

/** Cuerpo de POST /transactions. */
export const esquemaCrearMovimiento = z.object(camposMovimiento);

/** Cuerpo de PATCH /transactions/:id. */
export const esquemaActualizarMovimiento = parcial(z.object(camposMovimiento));

/** Query de GET /transactions (filtros + paginación por cursor). */
export const esquemaListarMovimientos = z.object({
  type: z.enum(TIPOS_MOVIMIENTO).optional(),
  accountId: zId.optional(),
  categoryId: zId.optional(),
  from: zFecha.optional(),
  to: zFecha.optional(),
  q: z.string().trim().max(60).optional(),
  source: z.enum(ORIGENES_MOVIMIENTO).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}_\d+$/)
    .optional(),
});

/**
 * Cuerpo de POST /transactions/cash: retiro (banco → efectivo) o depósito (efectivo → banco),
 * con la comisión opcional que cobra el banco o el cajero.
 */
export const esquemaMovimientoEfectivo = z
  .object({
    fromAccountId: zId,
    toAccountId: zId,
    amountCents: zCentavos,
    feeCents: zCentavosNoNegativo.default(0),
    date: zFecha,
    notes: zTextoOpcional(500),
  })
  .refine((d) => d.fromAccountId !== d.toAccountId, {
    message: 'La cuenta destino debe ser distinta',
    path: ['toAccountId'],
  });

/** Query de GET /transactions/suggest-category. */
export const esquemaSugerirCategoria = z.object({
  q: z.string().trim().min(2).max(60),
  type: z.enum(['income', 'expense']).default('expense'),
});

export type DatosCrearMovimiento = z.infer<typeof esquemaCrearMovimiento>;
export type DatosActualizarMovimiento = z.infer<typeof esquemaActualizarMovimiento>;
export type FiltrosMovimientos = z.infer<typeof esquemaListarMovimientos>;
export type DatosMovimientoEfectivo = z.infer<typeof esquemaMovimientoEfectivo>;
