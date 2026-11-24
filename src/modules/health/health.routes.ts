/**
 * Ruta /api/v1/health: estado de la API y de la base de datos (usada por Docker y Dokploy).
 */
import type BetterSqlite3 from 'better-sqlite3';
import { Hono } from 'hono';

/** Momento de arranque del proceso, para reportar el uptime. */
const inicio = Date.now();

/**
 * GET /health → `{ data: { status, database, uptimeSeconds } }`. Responde 503 si SQLite no
 * contesta, para que el health check del contenedor lo marque como no saludable.
 *
 * @param sqlite Conexión nativa a la base de datos.
 */
export function rutasHealth(sqlite: BetterSqlite3.Database) {
  return new Hono().get('/', (c) => {
    let baseDeDatos: 'ok' | 'error' = 'ok';
    try {
      sqlite.prepare('SELECT 1').get();
    } catch {
      baseDeDatos = 'error';
    }
    const estado = baseDeDatos === 'ok' ? 'ok' : 'degraded';
    return c.json(
      { data: { status: estado, database: baseDeDatos, uptimeSeconds: Math.round((Date.now() - inicio) / 1000) } },
      estado === 'ok' ? 200 : 503,
    );
  });
}
