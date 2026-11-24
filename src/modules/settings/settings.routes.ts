/**
 * Rutas /api/v1/settings: días de trabajo y comisión sugerida.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { validar } from '../../lib/validation.js';
import { ajustesPublicos, guardarAjuste } from './settings.service.js';

/** Cuerpo de PATCH /settings (todo opcional). */
const esquemaAjustes = z.object({
  workDays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  defaultCommissionBp: z.number().int().min(0).max(5000).optional(),
});

/**
 * - GET   / → ajustes visibles
 * - PATCH / → actualiza los enviados y devuelve todos
 */
export function rutasAjustes(db: Db) {
  return new Hono()
    .get('/', (c) => c.json({ data: ajustesPublicos(db) }))
    .patch('/', validar('json', esquemaAjustes), (c) => {
      const cambios = c.req.valid('json');
      if (cambios.workDays)
        guardarAjuste(
          db,
          'work_days',
          [...new Set(cambios.workDays)].sort((a, b) => a - b),
        );
      if (cambios.defaultCommissionBp !== undefined) {
        guardarAjuste(db, 'default_commission_bp', cambios.defaultCommissionBp);
      }
      return c.json({ data: ajustesPublicos(db) });
    });
}
