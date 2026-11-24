/**
 * Aplicación de migraciones SQL generadas por drizzle-kit (carpeta ./drizzle).
 */
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import type { Db } from './client.js';

/**
 * Carpeta de migraciones: ./drizzle relativa al directorio de trabajo (/app en Docker),
 * así funciona igual con tsx (src/) que con el build (dist/).
 */
export const carpetaMigraciones = join(process.cwd(), 'drizzle');

export function aplicarMigraciones(db: Db) {
  migrate(db, { migrationsFolder: carpetaMigraciones });
}
