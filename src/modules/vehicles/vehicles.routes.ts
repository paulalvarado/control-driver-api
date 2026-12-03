/**
 * Rutas /api/v1/vehicle y /api/v1/refuels: vehículo, combustible y repostajes.
 */
import { Hono } from 'hono';
import type { Db } from '../../db/client.js';
import { zParamId } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import { esquemaNivel, esquemaRepostaje, esquemaVehiculo } from './vehicles.schemas.js';
import {
  ajustarNivel,
  eliminarRepostaje,
  estadoCombustible,
  guardarVehiculo,
  registrarRepostaje,
} from './vehicles.service.js';

/**
 * - GET  /vehicle        → estado de combustible: vehículo, rendimiento, costo por km, tanque, repostajes
 * - PUT  /vehicle        → crea o actualiza el vehículo activo
 * - POST /vehicle/level  → ajuste manual del nivel del tanque
 */
export function rutasVehiculo(db: Db) {
  return new Hono<EntornoSesion>()
    .get('/', (c) => c.json({ data: estadoCombustible(db, uidDe(c)) }))
    .put('/', validar('json', esquemaVehiculo), (c) => {
      guardarVehiculo(db, uidDe(c), c.req.valid('json'));
      return c.json({ data: estadoCombustible(db, uidDe(c)) });
    })
    .post('/level', validar('json', esquemaNivel), (c) => {
      ajustarNivel(db, uidDe(c), c.req.valid('json').levelMl);
      return c.json({ data: estadoCombustible(db, uidDe(c)) });
    });
}

/**
 * - POST   /refuels      → registra un repostaje (idempotente por clientId) y su gasto
 * - DELETE /refuels/:id  → elimina el repostaje y su gasto
 */
export function rutasRepostajes(db: Db) {
  return new Hono<EntornoSesion>()
    .post('/', validar('json', esquemaRepostaje), (c) =>
      c.json({ data: registrarRepostaje(db, uidDe(c), c.req.valid('json')) }, 201),
    )
    .delete('/:id', validar('param', zParamId), (c) => {
      eliminarRepostaje(db, uidDe(c), c.req.valid('param').id);
      return c.json({ data: { ok: true } });
    });
}
