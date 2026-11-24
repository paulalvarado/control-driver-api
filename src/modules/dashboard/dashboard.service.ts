/**
 * Servicio del dashboard: arma en una sola respuesta lo que muestra la pantalla de inicio.
 * Responde: ¿cuánto me falta para la meta de hoy?, ¿cuánto gané de verdad? y ¿cuánto tengo
 * en efectivo y en la billetera de inDriver?
 */
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { accounts } from '../../db/schema/index.js';
import { efectivoDisponible, patrimonioDisponible, sqlSaldoCuenta } from '../accounts/accounts.service.js';
import { resumenDeMetas } from '../goals/goals.service.js';
import { listarMovimientos } from '../transactions/transactions.service.js';

/** Saldo sumado de las billeteras de plataforma activas (inDriver). */
export function saldoBilleteras(db: Db): number {
  const fila = db
    .select({ total: sql<number>`COALESCE(SUM(${sqlSaldoCuenta}), 0)`.mapWith(Number) })
    .from(accounts)
    .where(and(eq(accounts.archived, false), eq(accounts.type, 'platform_wallet')))
    .get();
  return fila?.total ?? 0;
}

/**
 * Arma el dashboard de hoy.
 */
export function obtenerDashboard(db: Db) {
  const metas = resumenDeMetas(db);
  return {
    today: metas.date,
    goals: {
      hasGoal: metas.hasGoal,
      isWorkDay: metas.isWorkDay,
      day: metas.day,
      week: metas.week,
      month: metas.month,
      streak: metas.streak,
    },
    todayTotals: metas.totals.today,
    monthTotals: metas.totals.month,
    netWorthCents: patrimonioDisponible(db),
    cashCents: efectivoDisponible(db),
    platformWalletCents: saldoBilleteras(db),
    recentTransactions: listarMovimientos(db, { limit: 8 }).items,
  };
}
