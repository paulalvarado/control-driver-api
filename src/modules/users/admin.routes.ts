/**
 * Rutas /api/v1/admin (solo administrador): usuarios e invitaciones.
 *
 * El administrador gestiona las cuentas; no tiene acceso a los datos de los conductores.
 */
import { Hono } from 'hono';
import type { Db } from '../../db/client.js';
import { zParamId } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import { esquemaActualizarUsuario, esquemaCrearInvitacion } from './users.schemas.js';
import {
  cambiarEstadoUsuario,
  crearInvitacion,
  listarInvitaciones,
  listarUsuarios,
  restablecerContrasena,
  revocarInvitacion,
} from './users.service.js';

/**
 * - GET    /users                      → usuarios (datos de la cuenta, no sus movimientos)
 * - PATCH  /users/:id                  → `{ active }` activa o desactiva (cierra sus sesiones)
 * - POST   /users/:id/reset-password   → contraseña temporal (se muestra una sola vez)
 * - GET    /invitations                → invitaciones con su estado
 * - POST   /invitations                → `{ note?, expiresInDays? }` crea una y devuelve el código
 * - DELETE /invitations/:id            → revoca una invitación pendiente
 *
 * Se monta detrás de `requerirSesion` y `requerirAdmin` (ver app.ts).
 */
export function rutasAdmin(db: Db) {
  return new Hono<EntornoSesion>()
    .get('/users', (c) => c.json({ data: listarUsuarios(db) }))
    .patch('/users/:id', validar('param', zParamId), validar('json', esquemaActualizarUsuario), (c) =>
      c.json({ data: cambiarEstadoUsuario(db, uidDe(c), c.req.valid('param').id, c.req.valid('json').active) }),
    )
    .post('/users/:id/reset-password', validar('param', zParamId), async (c) =>
      c.json({ data: await restablecerContrasena(db, uidDe(c), c.req.valid('param').id) }),
    )
    .get('/invitations', (c) => c.json({ data: listarInvitaciones(db) }))
    .post('/invitations', validar('json', esquemaCrearInvitacion), (c) =>
      c.json({ data: crearInvitacion(db, uidDe(c), c.req.valid('json')) }, 201),
    )
    .delete('/invitations/:id', validar('param', zParamId), (c) => {
      revocarInvitacion(db, c.req.valid('param').id);
      return c.json({ data: { ok: true } });
    });
}
