/**
 * Modelo `monthly_goals`: meta de ganancia neta de cada mes.
 *
 * Se guarda una fila por mes para conservar el historial (la racha y los reportes usan la meta
 * que había en cada mes). Un mes sin fila hereda la meta del mes anterior más cercano.
 */
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ahoraIso } from './_columnas.js';
import { refUsuario } from './users.js';

/** Meta mensual de ganancia neta en centavos. */
export const monthlyGoals = sqliteTable(
  'monthly_goals',
  {
    userId: refUsuario(),
    /** Mes `YYYY-MM`. */
    month: text('month').notNull(),
    amountCents: integer('amount_cents').notNull(),
    createdAt: text('created_at').notNull().default(ahoraIso),
    updatedAt: text('updated_at')
      .notNull()
      .default(ahoraIso)
      .$onUpdate(() => new Date().toISOString()),
  },
  (t) => [primaryKey({ columns: [t.userId, t.month] })],
);

export type MonthlyGoal = typeof monthlyGoals.$inferSelect;
