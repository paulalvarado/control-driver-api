/**
 * Rutas /api/v1/transactions: movimientos con filtros, edición, borrado lógico y sugerencias.
 */
import { Hono } from 'hono';
import type { Db } from '../../db/client.js';
import { zParamId } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import {
  esquemaActualizarMovimiento,
  esquemaCrearMovimiento,
  esquemaListarMovimientos,
  esquemaMovimientoEfectivo,
  esquemaSugerirCategoria,
} from './transactions.schemas.js';
import {
  actualizarMovimiento,
  crearMovimiento,
  eliminarMovimiento,
  listarMovimientos,
  obtenerMovimiento,
  registrarMovimientoEfectivo,
  restaurarMovimiento,
  sugerirCategoria,
} from './transactions.service.js';

/** Función que se ejecuta después de crear o editar un movimiento (p. ej. revisar presupuestos). */
export type AlGuardarMovimiento = (movimiento: {
  id: number;
  type: string;
  date: string;
  categoryId: number | null;
}) => void;

/**
 * - GET    /                   → lista con filtros; `{ items, nextCursor }`
 * - GET    /suggest-category   → `?q=uber&type=expense` → `{ categoryId }`
 * - POST   /                   → crear
 * - POST   /cash               → retiro o depósito de efectivo (transferencia + comisión opcional)
 * - GET    /:id                → detalle
 * - PATCH  /:id                → editar
 * - DELETE /:id                → borrado lógico
 * - POST   /:id/restore        → deshacer borrado
 *
 * @param alGuardar Gancho opcional que se llama tras crear/editar (lo usa el módulo de presupuestos).
 */
export function rutasMovimientos(db: Db, alGuardar?: AlGuardarMovimiento) {
  return new Hono<EntornoSesion>()
    .get('/', validar('query', esquemaListarMovimientos), (c) =>
      c.json({ data: listarMovimientos(db, uidDe(c), c.req.valid('query')) }),
    )
    .get('/suggest-category', validar('query', esquemaSugerirCategoria), (c) => {
      const { q, type } = c.req.valid('query');
      return c.json({ data: { categoryId: sugerirCategoria(db, uidDe(c), q, type) } });
    })
    .post('/', validar('json', esquemaCrearMovimiento), (c) => {
      const movimiento = crearMovimiento(db, uidDe(c), c.req.valid('json'));
      alGuardar?.(movimiento);
      return c.json({ data: movimiento }, 201);
    })
    .post('/cash', validar('json', esquemaMovimientoEfectivo), (c) => {
      const resultado = registrarMovimientoEfectivo(db, uidDe(c), c.req.valid('json'));
      if (resultado.fee) alGuardar?.(resultado.fee);
      return c.json({ data: resultado }, 201);
    })
    .get('/:id', validar('param', zParamId), (c) =>
      c.json({ data: obtenerMovimiento(db, uidDe(c), c.req.valid('param').id) }),
    )
    .patch('/:id', validar('param', zParamId), validar('json', esquemaActualizarMovimiento), (c) => {
      const movimiento = actualizarMovimiento(db, uidDe(c), c.req.valid('param').id, c.req.valid('json'));
      alGuardar?.(movimiento);
      return c.json({ data: movimiento });
    })
    .delete('/:id', validar('param', zParamId), (c) => {
      eliminarMovimiento(db, uidDe(c), c.req.valid('param').id);
      return c.json({ data: { ok: true } });
    })
    .post('/:id/restore', validar('param', zParamId), (c) =>
      c.json({ data: restaurarMovimiento(db, uidDe(c), c.req.valid('param').id) }),
    );
}
