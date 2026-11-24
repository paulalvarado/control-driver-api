/**
 * Validación de entradas HTTP con Zod adaptada al formato de error del proyecto.
 */
import { zValidator } from '@hono/zod-validator';
import type { ValidationTargets } from 'hono';
import type { z } from 'zod';
import { errorValidacion } from './errors.js';

/**
 * zValidator con el formato de error del proyecto:
 * { error: { code: 'VALIDATION_ERROR', message, details: { campo: mensaje } } }
 */
export function validar<T extends z.ZodType, Target extends keyof ValidationTargets>(objetivo: Target, esquema: T) {
  return zValidator(objetivo, esquema, (resultado) => {
    if (resultado.success) return;
    const details: Record<string, string> = {};
    for (const issue of resultado.error.issues) {
      const campo = issue.path.join('.') || '_';
      details[campo] ??= issue.message;
    }
    const primero = resultado.error.issues[0]?.message ?? 'Datos inválidos';
    throw errorValidacion(primero, details);
  });
}
