/**
 * Modelo `categories`: categorías de ingresos y gastos (con subcategorías de un nivel).
 *
 * Cada categoría tiene un `scope`: `work` (del trabajo como conductor: viajes, gasolina,
 * comisiones…) o `personal` (alimentación, salud…). La ganancia neta y las metas solo
 * consideran las categorías de trabajo.
 */
import { type AnySQLiteColumn, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { booleano, columnasBase } from './_columnas.js';
import { refUsuario } from './users.js';

/** Una categoría es de ingresos o de gastos. */
export const TIPOS_CATEGORIA = ['income', 'expense'] as const;
/** Ámbito de la categoría: del trabajo (cuenta para la ganancia) o personal. */
export const AMBITOS_CATEGORIA = ['work', 'personal'] as const;

/** Categorías con icono (nombre de lucide-react) y color; las de sistema no se editan. */
export const categories = sqliteTable(
  'categories',
  {
    ...columnasBase,
    userId: refUsuario(),
    name: text('name').notNull(),
    kind: text('kind', { enum: TIPOS_CATEGORIA }).notNull(),
    scope: text('scope', { enum: AMBITOS_CATEGORIA }).notNull().default('personal'),
    parentId: integer('parent_id').references((): AnySQLiteColumn => categories.id, { onDelete: 'set null' }),
    color: text('color'),
    icon: text('icon'),
    /** Categorías de sistema (p. ej. "Ajuste de saldo"): no se editan ni borran. */
    isSystem: booleano('is_system').notNull().default(false),
    archived: booleano('archived').notNull().default(false),
  },
  (t) => [uniqueIndex('categories_user_kind_name_unique').on(t.userId, t.kind, t.name)],
);

export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;
