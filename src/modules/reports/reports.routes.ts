/**
 * Rutas /api/v1/reports: reporte por rango y exportación CSV.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { hoy } from '../../lib/dates.js';
import { errorValidacion } from '../../lib/errors.js';
import { zFecha } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import { exportarCsv, rangoDelMes, reporte } from './reports.service.js';

/** Query con rango opcional (por defecto el mes actual). Máximo 400 días. */
const esquemaRango = z.object({ from: zFecha.optional(), to: zFecha.optional() });

/** Resuelve y valida el rango pedido. */
function rango(consulta: z.infer<typeof esquemaRango>) {
  const porDefecto = rangoDelMes(hoy());
  const desde = consulta.from ?? porDefecto.desde;
  const hasta = consulta.to ?? porDefecto.hasta;
  if (desde > hasta) throw errorValidacion('El inicio debe ser anterior al fin');
  if ((Date.parse(hasta) - Date.parse(desde)) / 86_400_000 > 400) throw errorValidacion('Rango máximo: 400 días');
  return { desde, hasta };
}

/**
 * - GET /            → `?from&to` reporte completo
 * - GET /export.csv  → `?from&to` movimientos en CSV
 */
export function rutasReportes(db: Db) {
  return new Hono<EntornoSesion>()
    .get('/', validar('query', esquemaRango), (c) => {
      const { desde, hasta } = rango(c.req.valid('query'));
      return c.json({ data: reporte(db, uidDe(c), desde, hasta) });
    })
    .get('/export.csv', validar('query', esquemaRango), (c) => {
      const { desde, hasta } = rango(c.req.valid('query'));
      return c.body(exportarCsv(db, uidDe(c), desde, hasta), 200, {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="control-driver-${desde}-a-${hasta}.csv"`,
      });
    });
}
