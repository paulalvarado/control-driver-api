/**
 * Modelos `debts` y `debt_payments`: deudas (propias o por cobrar) y sus pagos.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { columnasBase } from './_columnas.js';
import { accounts } from './accounts.js';
import { transactions } from './transactions.js';
import { refUsuario } from './users.js';

export const DIRECCIONES_DEUDA = ['i_owe', 'owed_to_me'] as const;
export const TIPOS_DEUDA = ['loan', 'credit_card', 'personal', 'mortgage', 'other'] as const;
/** `biweekly` = cada 14 días; `semimonthly` = quincenal (días 15 y fin de mes). */
export const FRECUENCIAS_DEUDA = ['weekly', 'biweekly', 'semimonthly', 'monthly', 'single'] as const;
export const ESTADOS_DEUDA = ['active', 'paid', 'cancelled'] as const;

/**
 * Deudas nuevas o iniciadas hace tiempo. Para una deuda existente se registra el saldo
 * pendiente a la fecha en que se empieza a seguir (`balanceAtTrackingStartCents`).
 */
export const debts = sqliteTable(
  'debts',
  {
    ...columnasBase,
    userId: refUsuario(),
    name: text('name').notNull(),
    counterparty: text('counterparty'),
    direction: text('direction', { enum: DIRECCIONES_DEUDA }).notNull().default('i_owe'),
    type: text('type', { enum: TIPOS_DEUDA }).notNull().default('loan'),
    originalAmountCents: integer('original_amount_cents').notNull(),
    originalStartDate: text('original_start_date').notNull(),
    trackingStartDate: text('tracking_start_date').notNull(),
    balanceAtTrackingStartCents: integer('balance_at_tracking_start_cents').notNull(),
    annualInterestRateBp: integer('annual_interest_rate_bp'),
    installmentCents: integer('installment_cents'),
    frequency: text('frequency', { enum: FRECUENCIAS_DEUDA }).notNull().default('monthly'),
    dueDay: integer('due_day'),
    totalInstallments: integer('total_installments'),
    installmentsPaidBefore: integer('installments_paid_before').notNull().default(0),
    defaultAccountId: integer('default_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    status: text('status', { enum: ESTADOS_DEUDA }).notNull().default('active'),
    notes: text('notes'),
    deletedAt: text('deleted_at'),
  },
  (t) => [
    index('debts_user_idx').on(t.userId),
    check('debts_original_positive', sql`${t.originalAmountCents} > 0`),
    check('debts_balance_non_negative', sql`${t.balanceAtTrackingStartCents} >= 0`),
    check('debts_due_day_range', sql`${t.dueDay} IS NULL OR (${t.dueDay} BETWEEN 1 AND 31)`),
  ],
);

/** Pagos de una deuda; cada uno genera su movimiento y puede desglosar capital/interés/comisiones. */
export const debtPayments = sqliteTable(
  'debt_payments',
  {
    ...columnasBase,
    debtId: integer('debt_id')
      .notNull()
      .references(() => debts.id, { onDelete: 'cascade' }),
    transactionId: integer('transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
    date: text('date').notNull(),
    amountCents: integer('amount_cents').notNull(),
    principalCents: integer('principal_cents').notNull(),
    interestCents: integer('interest_cents').notNull().default(0),
    feesCents: integer('fees_cents').notNull().default(0),
  },
  (t) => [
    index('debt_payments_debt_date_idx').on(t.debtId, t.date),
    check('debt_payments_amount_positive', sql`${t.amountCents} > 0`),
    check('debt_payments_breakdown', sql`${t.principalCents} + ${t.interestCents} + ${t.feesCents} = ${t.amountCents}`),
  ],
);

export type Debt = typeof debts.$inferSelect;
export type NewDebt = typeof debts.$inferInsert;
export type DebtPayment = typeof debtPayments.$inferSelect;
