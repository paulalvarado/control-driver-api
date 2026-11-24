/**
 * Rutas /api/v1/debts: deudas, pagos y simulación de abonos extra.
 */
import { Hono } from 'hono';
import type { Db } from '../../db/client.js';
import { zParamId } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import {
  esquemaActualizarDeuda,
  esquemaCrearDeuda,
  esquemaListarDeudas,
  esquemaParamPago,
  esquemaRegistrarPago,
  esquemaSimular,
} from './debts.schemas.js';
import {
  actualizarDeuda,
  anularPago,
  crearDeuda,
  eliminarDeuda,
  listarDeudas,
  obtenerDeuda,
  registrarPago,
  simularAbonoExtra,
} from './debts.service.js';

/**
 * - GET    /                          → lista con saldo, próxima cuota y proyección
 * - POST   /                          → crear (nueva o existente)
 * - GET    /:id                       → detalle con pagos
 * - PATCH  /:id                       → editar / cambiar estado
 * - DELETE /:id                       → borrado lógico
 * - POST   /:id/payments              → registrar pago (crea el movimiento)
 * - DELETE /:id/payments/:paymentId   → anular pago y su movimiento
 * - GET    /:id/simulate?extraCents=  → proyección con abono extra por periodo
 */
export function rutasDeudas(db: Db) {
  return new Hono()
    .get('/', validar('query', esquemaListarDeudas), (c) => c.json({ data: listarDeudas(db, c.req.valid('query')) }))
    .post('/', validar('json', esquemaCrearDeuda), (c) => c.json({ data: crearDeuda(db, c.req.valid('json')) }, 201))
    .get('/:id', validar('param', zParamId), (c) => c.json({ data: obtenerDeuda(db, c.req.valid('param').id) }))
    .patch('/:id', validar('param', zParamId), validar('json', esquemaActualizarDeuda), (c) =>
      c.json({ data: actualizarDeuda(db, c.req.valid('param').id, c.req.valid('json')) }),
    )
    .delete('/:id', validar('param', zParamId), (c) => {
      eliminarDeuda(db, c.req.valid('param').id);
      return c.json({ data: { ok: true } });
    })
    .post('/:id/payments', validar('param', zParamId), validar('json', esquemaRegistrarPago), (c) =>
      c.json({ data: registrarPago(db, c.req.valid('param').id, c.req.valid('json')) }, 201),
    )
    .delete('/:id/payments/:paymentId', validar('param', esquemaParamPago), (c) => {
      const { id, paymentId } = c.req.valid('param');
      return c.json({ data: anularPago(db, id, paymentId) });
    })
    .get('/:id/simulate', validar('param', zParamId), validar('query', esquemaSimular), (c) =>
      c.json({ data: simularAbonoExtra(db, c.req.valid('param').id, c.req.valid('query').extraCents) }),
    );
}
