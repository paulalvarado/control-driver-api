/**
 * Rutas /api/v1/settings: días de trabajo, comisión sugerida y preferencias de avisos.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import { ajustesPublicos, guardarAjuste } from './settings.service.js';

/** Hora `HH:MM` en 24 h. */
const zHora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida (HH:MM)');

/** Cuerpo de PATCH /settings (todo opcional). */
const esquemaAjustes = z.object({
  workDays: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
  defaultCommissionBp: z.number().int().min(0).max(5000).optional(),
  goalReminderTime: zHora.optional(),
  debtReminderDays: z.array(z.number().int().min(0).max(30)).max(5).optional(),
  walletLowCents: z.number().int().min(0).max(100_000).optional(),
  fuelLowPercent: z.number().int().min(0).max(100).optional(),
  quietHours: z.object({ enabled: z.boolean(), start: zHora, end: zHora }).optional(),
  notificationTypes: z.record(z.string(), z.boolean()).optional(),
  /** Lista completa de tutoriales vistos (id@versión); [] los reinicia. */
  tutorialsSeen: z
    .array(z.string().regex(/^[a-z0-9-]{1,40}@\d{1,3}$/))
    .max(100)
    .optional(),
});

/** Relación entre los campos del cuerpo y las claves guardadas. */
const CLAVES = {
  defaultCommissionBp: 'default_commission_bp',
  goalReminderTime: 'goal_reminder_time',
  walletLowCents: 'wallet_low_cents',
  fuelLowPercent: 'fuel_low_percent',
  quietHours: 'quiet_hours',
} as const;

/**
 * - GET   / → ajustes visibles
 * - PATCH / → actualiza los enviados y devuelve todos
 */
export function rutasAjustes(db: Db) {
  return new Hono<EntornoSesion>()
    .get('/', (c) => c.json({ data: ajustesPublicos(db, uidDe(c)) }))
    .patch('/', validar('json', esquemaAjustes), (c) => {
      const uid = uidDe(c);
      const cambios = c.req.valid('json');
      if (cambios.workDays) {
        guardarAjuste(
          db,
          uid,
          'work_days',
          [...new Set(cambios.workDays)].sort((a, b) => a - b),
        );
      }
      if (cambios.debtReminderDays) {
        guardarAjuste(
          db,
          uid,
          'debt_reminder_days',
          [...new Set(cambios.debtReminderDays)].sort((a, b) => b - a),
        );
      }
      for (const [campo, clave] of Object.entries(CLAVES) as [
        keyof typeof CLAVES,
        (typeof CLAVES)[keyof typeof CLAVES],
      ][]) {
        if (cambios[campo] !== undefined) guardarAjuste(db, uid, clave, cambios[campo]);
      }
      if (cambios.tutorialsSeen) guardarAjuste(db, uid, 'tutorials_seen', [...new Set(cambios.tutorialsSeen)]);
      if (cambios.notificationTypes) {
        guardarAjuste(db, uid, 'notification_types', {
          ...ajustesPublicos(db, uid).notificationTypes,
          ...cambios.notificationTypes,
        });
      }
      return c.json({ data: ajustesPublicos(db, uid) });
    });
}
