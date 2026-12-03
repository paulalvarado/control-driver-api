/**
 * Rutas /api/v1/goals: resumen de metas y meta mensual de ganancia neta.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { hoy, mesDe } from '../../lib/dates.js';
import { zCentavosNoNegativo, zFecha, zMes } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import { listarDeudas } from '../debts/debts.service.js';
import { guardarMetaDelMes, metaDelMes, metaSugerida, resumenDeMetas } from './goals.service.js';

/**
 * - GET /           → `?date=YYYY-MM-DD` resumen de metas (día, semana, mes, racha)
 * - GET /monthly    → `?month=YYYY-MM` meta vigente del mes (`inherited` si viene de un mes anterior)
 * - PUT /monthly    → `{ month, amountCents }` fija la meta de ese mes (y de los siguientes sin meta propia)
 * - GET /suggestion → meta sugerida: cuotas de deudas del mes + promedio de gastos personales
 */
export function rutasMetas(db: Db) {
  return new Hono<EntornoSesion>()
    .get('/', validar('query', z.object({ date: zFecha.optional() })), (c) =>
      c.json({ data: resumenDeMetas(db, uidDe(c), c.req.valid('query').date) }),
    )
    .get('/monthly', validar('query', z.object({ month: zMes.optional() })), (c) =>
      c.json({ data: metaDelMes(db, uidDe(c), c.req.valid('query').month ?? mesDe(hoy())) }),
    )
    .get('/suggestion', (c) =>
      c.json({
        data: metaSugerida(db, uidDe(c), listarDeudas(db, uidDe(c), { status: 'active', direction: 'i_owe' })),
      }),
    )
    .put('/monthly', validar('json', z.object({ month: zMes, amountCents: zCentavosNoNegativo })), (c) => {
      const { month, amountCents } = c.req.valid('json');
      return c.json({ data: guardarMetaDelMes(db, uidDe(c), month, amountCents) });
    });
}
