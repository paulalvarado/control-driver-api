/**
 * Rutas /api/v1/backups: lista, creación manual y descarga de respaldos de la base de datos
 * (para guardar una copia fuera del servidor).
 */
import { readFileSync } from 'node:fs';
import type BetterSqlite3 from 'better-sqlite3';
import { Hono } from 'hono';
import { z } from 'zod';
import { crearRespaldo, listarRespaldos, rutaRespaldo } from '../../jobs/backup.job.js';
import { noEncontrado } from '../../lib/errors.js';
import { validar } from '../../lib/validation.js';

/**
 * - GET  /         → respaldos disponibles
 * - POST /         → crea (o reemplaza) el respaldo de hoy
 * - GET  /:nombre  → descarga un respaldo (.db de SQLite)
 */
export function rutasRespaldos(sqlite: BetterSqlite3.Database) {
  return new Hono()
    .get('/', (c) => c.json({ data: listarRespaldos() }))
    .post('/', (c) => c.json({ data: crearRespaldo(sqlite) }, 201))
    .get('/:nombre', validar('param', z.object({ nombre: z.string().max(60) })), (c) => {
      const { nombre } = c.req.valid('param');
      const ruta = rutaRespaldo(nombre);
      if (!ruta) throw noEncontrado('El respaldo no existe');
      return c.body(readFileSync(ruta), 200, {
        'content-type': 'application/vnd.sqlite3',
        'content-disposition': `attachment; filename="${nombre}"`,
      });
    });
}
