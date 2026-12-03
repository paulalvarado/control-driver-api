/**
 * Ruta /api/v1/dashboard: resumen de la pantalla de inicio.
 */
import { Hono } from 'hono';
import type { Db } from '../../db/client.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import { obtenerDashboard } from './dashboard.service.js';

/**
 * - GET / → metas (día, semana, mes, racha), totales de hoy y del mes, efectivo, saldo de la
 *   billetera de inDriver, patrimonio y últimos movimientos.
 */
export function rutasDashboard(db: Db) {
  return new Hono<EntornoSesion>().get('/', (c) => c.json({ data: obtenerDashboard(db, uidDe(c)) }));
}
