/**
 * Modelo `accounts`: cuentas de dinero (efectivo, banco, billetera de inDriver, ahorro).
 */
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { booleano, columnasBase } from './_columnas.js';
import { refUsuario } from './users.js';

/**
 * Tipos de cuenta soportados. `platform_wallet` es el saldo que se recarga en una plataforma
 * (inDriver) y del que la plataforma descuenta sus comisiones.
 */
export const TIPOS_CUENTA = ['cash', 'bank', 'wallet', 'platform_wallet', 'savings', 'credit_card'] as const;

/** Dónde está el dinero. El saldo se calcula desde los movimientos. */
export const accounts = sqliteTable(
  'accounts',
  {
    ...columnasBase,
    userId: refUsuario(),
    name: text('name').notNull(),
    type: text('type', { enum: TIPOS_CUENTA }).notNull(),
    initialBalanceCents: integer('initial_balance_cents').notNull().default(0),
    creditLimitCents: integer('credit_limit_cents'),
    color: text('color'),
    icon: text('icon'),
    includeInTotal: booleano('include_in_total').notNull().default(true),
    archived: booleano('archived').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('accounts_user_idx').on(t.userId)],
);

export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;
