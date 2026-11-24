/**
 * Esquemas Zod reutilizables por todos los módulos (ids, montos, fechas, colores).
 */
import { z } from 'zod';
import { esFechaValida } from './dates.js';

/** Monto máximo aceptado: 1,000 millones en centavos (evita desbordes y errores de tipeo). */
const MAX_CENTAVOS = 100_000_000_000;

/** Id numérico positivo; acepta texto en parámetros de ruta y query. */
export const zId = z.coerce.number().int().positive();

/** Parámetro de ruta `:id`. */
export const zParamId = z.object({ id: zId });

/** Monto positivo en centavos enteros. */
export const zCentavos = z
  .number({ error: 'El monto debe ser un número' })
  .int('El monto debe estar en centavos enteros')
  .positive('El monto debe ser mayor a 0')
  .max(MAX_CENTAVOS, 'Monto demasiado grande');

/** Monto en centavos que puede ser 0. */
export const zCentavosNoNegativo = z.number().int().min(0).max(MAX_CENTAVOS);

/** Monto en centavos que puede ser negativo (saldos iniciales de tarjetas). */
export const zCentavosConSigno = z.number().int().min(-MAX_CENTAVOS).max(MAX_CENTAVOS);

/** Fecha contable válida `YYYY-MM-DD`. */
export const zFecha = z.string().refine(esFechaValida, 'Fecha inválida (usa AAAA-MM-DD)');

/** Mes `YYYY-MM`. */
export const zMes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido (usa AAAA-MM)');

/** Color hexadecimal `#RRGGBB`. */
export const zColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color inválido');

/** Nombre de ícono (lucide, kebab-case). */
export const zIcono = z.string().regex(/^[a-z0-9-]{1,40}$/, 'Ícono inválido');

/** Texto corto opcional: vacío se guarda como null. */
export const zTextoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullish();

/** Booleano en query string ("true"/"false"). */
export const zBooleanoQuery = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

/**
 * Versión parcial de un objeto para los PATCH, **sin valores por defecto**.
 *
 * En Zod 4, `.partial()` conserva los `.default()`: un `PATCH { active: false }` rellenaría los
 * campos omitidos con su valor por defecto y los sobrescribiría (p. ej. la frecuencia volvería a
 * "mensual"). Aquí cada campo con valor por defecto se reemplaza por su tipo interno opcional,
 * así lo que no se envía queda `undefined` y no se toca.
 */
export function parcial<T extends z.ZodRawShape>(objeto: z.ZodObject<T>) {
  const tipoParcial = objeto.partial();
  const forma: Record<string, z.ZodType> = {};
  for (const [clave, campo] of Object.entries(objeto.shape) as [string, z.ZodType][]) {
    forma[clave] = (campo instanceof z.ZodDefault ? (campo.unwrap() as z.ZodType) : campo).optional();
  }
  return z.object(forma) as unknown as typeof tipoParcial;
}
