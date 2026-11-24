/**
 * Rutas /api/v1/goals: resumen de metas y meta mensual de ganancia neta.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { hoy, mesDe } from '../../lib/dates.js';
import { zCentavosNoNegativo, zFecha, zMes } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import { guardarMetaDelMes, metaDelMes, resumenDeMetas } from './goals.service.js';

/**
 * - GET /           → `?date=YYYY-MM-DD` resumen de metas (día, semana, mes, racha)
 * - GET /monthly    → `?month=YYYY-MM` meta vigente del mes (`inherited` si viene de un mes anterior)
 * - PUT /monthly    → `{ month, amountCents }` fija la meta de ese mes (y de los siguientes sin meta propia)
 */
export function rutasMetas(db: Db) {
  return new Hono()
    .get('/', validar('query', z.object({ date: zFecha.optional() })), (c) =>
      c.json({ data: resumenDeMetas(db, c.req.valid('query').date) }),
    )
    .get('/monthly', validar('query', z.object({ month: zMes.optional() })), (c) =>
      c.json({ data: metaDelMes(db, c.req.valid('query').month ?? mesDe(hoy())) }),
    )
    .put('/monthly', validar('json', z.object({ month: zMes, amountCents: zCentavosNoNegativo })), (c) => {
      const { month, amountCents } = c.req.valid('json');
      return c.json({ data: guardarMetaDelMes(db, month, amountCents) });
    });
}
