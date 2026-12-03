/**
 * Aplicación de migraciones SQL generadas por drizzle-kit (carpeta ./drizzle).
 */
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import type { Db } from './client.js';

/**
 * Carpeta de migraciones: ./drizzle relativa al directorio de trabajo (/app en Docker),
 * así funciona igual con tsx (src/) que con el build (dist/).
 */
export const carpetaMigraciones = join(process.cwd(), 'drizzle');

/**
 * Aplica las migraciones pendientes.
 *
 * Se ejecutan con las claves foráneas desactivadas, como recomienda SQLite para reconstruir
 * tablas (crear nueva → copiar → borrar → renombrar): con ellas activas, el `DROP TABLE` de una
 * tabla madre dispararía los `ON DELETE` de sus hijas. El PRAGMA no tiene efecto dentro de una
 * transacción, por eso se cambia antes de que el migrador abra la suya. Al terminar se verifica
 * la integridad referencial y, si algo quedó roto, la API no arranca.
 */
export function aplicarMigraciones(db: Db) {
  db.run(sql`PRAGMA foreign_keys = OFF`);
  try {
    migrate(db, { migrationsFolder: carpetaMigraciones });
    const rotas = db.all(sql`PRAGMA foreign_key_check`);
    if (rotas.length > 0) {
      throw new Error(
        `Las migraciones dejaron ${rotas.length} claves foráneas rotas: ${JSON.stringify(rotas.slice(0, 5))}`,
      );
    }
  } finally {
    db.run(sql`PRAGMA foreign_keys = ON`);
  }
}
