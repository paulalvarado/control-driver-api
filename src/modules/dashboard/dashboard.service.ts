/**
 * Servicio del dashboard: arma en una sola respuesta lo que muestra la pantalla de inicio.
 * Responde: ¿cuánto me falta para la meta de hoy?, ¿cuánto gané de verdad hoy?, ¿cuánto tengo en
 * efectivo y en la billetera de inDriver?, ¿cómo va el tanque? y ¿qué deudas vienen?
 */
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { accounts } from '../../db/schema/index.js';
import { efectivoDisponible, patrimonioDisponible, sqlSaldoCuenta } from '../accounts/accounts.service.js';
import { apartadoParaDeudas, totalesDeudas } from '../debts/debts.service.js';
import { resumenDeMetas } from '../goals/goals.service.js';
import { contarNoLeidas } from '../notifications/notifications.service.js';
import { leerAjuste } from '../settings/settings.service.js';
import { listarMovimientos } from '../transactions/transactions.service.js';
import { estadoCombustible } from '../vehicles/vehicles.service.js';
import { estadoActual } from '../work/work.service.js';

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
  const combustible = estadoCombustible(db);
  const trabajo = estadoActual(db);
  const deudas = totalesDeudas(db);
  const apartado = apartadoParaDeudas(db, metas.date, leerAjuste<number[]>(db, 'work_days'));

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
    walletLowCents: leerAjuste<number>(db, 'wallet_low_cents'),
    work: {
      active: Boolean(trabajo.shift),
      shift: trabajo.shift
        ? {
            clientId: trabajo.shift.clientId,
            startedAt: trabajo.shift.startedAt,
            distanceM: trabajo.shift.distanceM,
            tripsCount: trabajo.shift.tripsCount,
            faresCents: trabajo.shift.faresCents,
          }
        : null,
      activeTrip: trabajo.activeTrip
        ? { clientId: trabajo.activeTrip.clientId, startedAt: trabajo.activeTrip.startedAt }
        : null,
    },
    fuel: {
      hasVehicle: Boolean(combustible.vehicle),
      tankPercent: combustible.tank?.percent ?? null,
      rangeKm: combustible.tank?.rangeKm ?? null,
      costPerKmCents: combustible.costPerKmCents,
    },
    debts: {
      iOweCents: deudas.iOweCents,
      activeCount: deudas.activas.filter((d) => d.direction === 'i_owe').length,
      setAsideTodayCents: apartado.totalDailyCents,
      upcoming: apartado.items.slice(0, 4),
    },
    unreadNotifications: contarNoLeidas(db),
    recentTransactions: listarMovimientos(db, { limit: 8 }).items,
  };
}
