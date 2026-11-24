/**
 * Modelo `settings`: preferencias de la app en formato clave/valor.
 */
import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ahoraIso } from './_columnas.js';

/** Preferencias clave/valor. `value` es JSON. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
  updatedAt: text('updated_at')
    .notNull()
    .default(ahoraIso)
    .$onUpdate(() => new Date().toISOString()),
});

export type Setting = typeof settings.$inferSelect;
