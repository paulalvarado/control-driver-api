/**
 * Modelo `settings`: preferencias de la app en formato clave/valor.
 */
import { primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ahoraIso } from './_columnas.js';
import { refUsuario } from './users.js';

/** Preferencias clave/valor. `value` es JSON. */
export const settings = sqliteTable(
  'settings',
  {
    userId: refUsuario(),
    key: text('key').notNull(),
    value: text('value', { mode: 'json' }).notNull(),
    updatedAt: text('updated_at')
      .notNull()
      .default(ahoraIso)
      .$onUpdate(() => new Date().toISOString()),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

export type Setting = typeof settings.$inferSelect;
