/**
 * Modelo `transactions`: ingresos, gastos y transferencias entre cuentas.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { columnasBase } from './_columnas.js';
import { accounts } from './accounts.js';
import { categories } from './categories.js';
import { refUsuario } from './users.js';

/** Tipos de movimiento. */
export const TIPOS_MOVIMIENTO = ['income', 'expense', 'transfer'] as const;
/**
 * De dónde vino el movimiento: manual, ajuste de saldo, comisión de plataforma (arqueo de la
 * billetera de inDriver) y, en fases siguientes, viajes, repostajes y pagos de deudas.
 */
export const ORIGENES_MOVIMIENTO = [
  'manual',
  'adjustment',
  'platform_commission',
  'trip',
  'refuel',
  'debt_payment',
] as const;

/** Ingresos, gastos y transferencias. Montos siempre positivos en centavos. */
export const transactions = sqliteTable(
  'transactions',
  {
    ...columnasBase,
    userId: refUsuario(),
    type: text('type', { enum: TIPOS_MOVIMIENTO }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    toAccountId: integer('to_account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'restrict' }),
    date: text('date').notNull(),
    description: text('description'),
    notes: text('notes'),
    source: text('source', { enum: ORIGENES_MOVIMIENTO }).notNull().default('manual'),
    deletedAt: text('deleted_at'),
  },
  (t) => [
    index('transactions_user_date_idx').on(t.userId, t.date),
    index('transactions_account_date_idx').on(t.accountId, t.date),
    index('transactions_category_date_idx').on(t.categoryId, t.date),
    check('transactions_amount_positive', sql`${t.amountCents} > 0`),
    check(
      'transactions_transfer_target',
      sql`(${t.type} = 'transfer' AND ${t.toAccountId} IS NOT NULL AND ${t.toAccountId} <> ${t.accountId}) OR (${t.type} <> 'transfer' AND ${t.toAccountId} IS NULL)`,
    ),
  ],
);

export type Transaction = typeof transactions.$inferSelect;
export type NewTransaction = typeof transactions.$inferInsert;
