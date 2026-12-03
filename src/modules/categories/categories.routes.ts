/**
 * Rutas /api/v1/categories: CRUD de categorías.
 */
import { Hono } from 'hono';
import type { Db } from '../../db/client.js';
import { zParamId } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import {
  esquemaActualizarCategoria,
  esquemaCrearCategoria,
  esquemaEliminarCategoria,
  esquemaListarCategorias,
} from './categories.schemas.js';
import { actualizarCategoria, crearCategoria, eliminarCategoria, listarCategorias } from './categories.service.js';

/**
 * - GET    /     → lista (`?kind=expense|income`, `?archived=true`)
 * - POST   /     → crear
 * - PATCH  /:id  → editar / archivar (403 en las de sistema)
 * - DELETE /:id  → eliminar (`?reassignTo=<id>` si tiene movimientos)
 */
export function rutasCategorias(db: Db) {
  return new Hono<EntornoSesion>()
    .get('/', validar('query', esquemaListarCategorias), (c) =>
      c.json({ data: listarCategorias(db, uidDe(c), c.req.valid('query')) }),
    )
    .post('/', validar('json', esquemaCrearCategoria), (c) =>
      c.json({ data: crearCategoria(db, uidDe(c), c.req.valid('json')) }, 201),
    )
    .patch('/:id', validar('param', zParamId), validar('json', esquemaActualizarCategoria), (c) =>
      c.json({ data: actualizarCategoria(db, uidDe(c), c.req.valid('param').id, c.req.valid('json')) }),
    )
    .delete('/:id', validar('param', zParamId), validar('query', esquemaEliminarCategoria), (c) => {
      eliminarCategoria(db, uidDe(c), c.req.valid('param').id, c.req.valid('query').reassignTo);
      return c.json({ data: { ok: true } });
    });
}
