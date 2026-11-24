/**
 * Esquemas de validación del módulo de deudas y sus pagos.
 */
import { z } from 'zod';
import { DIRECCIONES_DEUDA, ESTADOS_DEUDA, FRECUENCIAS_DEUDA, TIPOS_DEUDA } from '../../db/schema/index.js';
import { parcial, zCentavos, zCentavosNoNegativo, zFecha, zId, zTextoOpcional } from '../../lib/schemas.js';

/** Campos de una deuda. Sirven tanto para deudas nuevas como para las iniciadas hace tiempo. */
const camposDeuda = z.object({
  name: z.string().trim().min(1, 'Ponle un nombre a la deuda').max(60),
  counterparty: zTextoOpcional(60),
  direction: z.enum(DIRECCIONES_DEUDA).default('i_owe'),
  type: z.enum(TIPOS_DEUDA).default('loan'),
  originalAmountCents: zCentavos,
  originalStartDate: zFecha,
  /** Desde cuándo se sigue en la app; por defecto, la fecha de inicio original. */
  trackingStartDate: zFecha.optional(),
  /** Saldo pendiente a la fecha de seguimiento; por defecto, el monto original (deuda nueva). */
  balanceAtTrackingStartCents: zCentavosNoNegativo.optional(),
  annualInterestRateBp: z.number().int().min(0).max(100_000).nullish(),
  installmentCents: zCentavos.nullish(),
  frequency: z.enum(FRECUENCIAS_DEUDA).default('monthly'),
  dueDay: z.number().int().min(1).max(31).nullish(),
  totalInstallments: z.number().int().min(1).max(1200).nullish(),
  installmentsPaidBefore: z.number().int().min(0).max(1200).default(0),
  defaultAccountId: zId.nullish(),
  notes: zTextoOpcional(500),
});

/** Cuerpo de POST /debts. */
export const esquemaCrearDeuda = camposDeuda.refine(
  (d) => !d.trackingStartDate || d.trackingStartDate >= d.originalStartDate,
  { message: 'La fecha de seguimiento no puede ser anterior al inicio de la deuda', path: ['trackingStartDate'] },
);

/** Cuerpo de PATCH /debts/:id. */
export const esquemaActualizarDeuda = parcial(camposDeuda).extend({ status: z.enum(ESTADOS_DEUDA).optional() });

/** Query de GET /debts. */
export const esquemaListarDeudas = z.object({
  status: z.enum(ESTADOS_DEUDA).optional(),
  direction: z.enum(DIRECCIONES_DEUDA).optional(),
});

/**
 * Cuerpo de POST /debts/:id/payments. Si no se indica el desglose, todo el pago (menos
 * intereses y comisiones informados) abona a capital.
 */
export const esquemaRegistrarPago = z
  .object({
    date: zFecha,
    amountCents: zCentavos,
    principalCents: zCentavosNoNegativo.optional(),
    interestCents: zCentavosNoNegativo.default(0),
    feesCents: zCentavosNoNegativo.default(0),
    accountId: zId,
  })
  .refine((p) => p.interestCents + p.feesCents <= p.amountCents, {
    message: 'Intereses y comisiones no pueden superar el pago',
    path: ['interestCents'],
  })
  .refine((p) => p.principalCents === undefined || p.principalCents + p.interestCents + p.feesCents === p.amountCents, {
    message: 'Capital + intereses + comisiones debe ser igual al pago',
    path: ['principalCents'],
  });

/** Parámetros de DELETE /debts/:id/payments/:paymentId. */
export const esquemaParamPago = z.object({ id: zId, paymentId: zId });

/** Query de GET /debts/:id/simulate. */
export const esquemaSimular = z.object({ extraCents: z.coerce.number().int().min(0).max(100_000_000_000) });

export type DatosCrearDeuda = z.infer<typeof esquemaCrearDeuda>;
export type DatosActualizarDeuda = z.infer<typeof esquemaActualizarDeuda>;
export type DatosRegistrarPago = z.infer<typeof esquemaRegistrarPago>;
