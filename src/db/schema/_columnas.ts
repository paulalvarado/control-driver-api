/**
 * Columnas y helpers compartidos por todas las tablas del esquema.
 */
import { sql } from 'drizzle-orm';
import { integer, text } from 'drizzle-orm/sqlite-core';

/** Instante actual en ISO 8601 UTC, generado por SQLite. */
export const ahoraIso = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

/** Columnas comunes a todas las tablas. */
export const columnasBase = {
  id: integer('id').primaryKey({ autoIncrement: true }),
  createdAt: text('created_at').notNull().default(ahoraIso),
  updatedAt: text('updated_at')
    .notNull()
    .default(ahoraIso)
    .$onUpdate(() => new Date().toISOString()),
};

/** Booleano almacenado como 0/1. */
export const booleano = (nombre: string) => integer(nombre, { mode: 'boolean' });
