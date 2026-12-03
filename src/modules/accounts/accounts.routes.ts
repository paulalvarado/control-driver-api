/**
 * Rutas /api/v1/accounts: CRUD de cuentas y ajuste de saldo.
 */
import { Hono } from 'hono';
import type { Db } from '../../db/client.js';
import { zParamId } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import {
  esquemaActualizarCuenta,
  esquemaAjustarSaldo,
  esquemaCrearCuenta,
  esquemaListarCuentas,
} from './accounts.schemas.js';
import {
  actualizarCuenta,
  ajustarSaldo,
  crearCuenta,
  eliminarCuenta,
  listarCuentas,
  obtenerCuenta,
} from './accounts.service.js';

/**
 * - GET    /            → cuentas con saldo (`?archived=true` incluye archivadas)
 * - POST   /            → crear
 * - GET    /:id         → detalle con saldo
 * - PATCH  /:id         → editar / archivar
 * - DELETE /:id         → eliminar (409 si tiene movimientos)
 * - POST   /:id/adjust  → ajustar al saldo real con un movimiento de ajuste
 */
export function rutasCuentas(db: Db) {
  return new Hono<EntornoSesion>()
    .get('/', validar('query', esquemaListarCuentas), (c) =>
      c.json({ data: listarCuentas(db, uidDe(c), c.req.valid('query').archived) }),
    )
    .post('/', validar('json', esquemaCrearCuenta), (c) =>
      c.json({ data: crearCuenta(db, uidDe(c), c.req.valid('json')) }, 201),
    )
    .get('/:id', validar('param', zParamId), (c) =>
      c.json({ data: obtenerCuenta(db, uidDe(c), c.req.valid('param').id) }),
    )
    .patch('/:id', validar('param', zParamId), validar('json', esquemaActualizarCuenta), (c) =>
      c.json({ data: actualizarCuenta(db, uidDe(c), c.req.valid('param').id, c.req.valid('json')) }),
    )
    .delete('/:id', validar('param', zParamId), (c) => {
      eliminarCuenta(db, uidDe(c), c.req.valid('param').id);
      return c.json({ data: { ok: true } });
    })
    .post('/:id/adjust', validar('param', zParamId), validar('json', esquemaAjustarSaldo), (c) =>
      c.json({ data: ajustarSaldo(db, uidDe(c), c.req.valid('param').id, c.req.valid('json').realBalanceCents) }),
    );
}
