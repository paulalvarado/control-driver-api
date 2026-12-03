/**
 * Servicio de metas: ganancia neta por día (solo categorías de trabajo) y resumen de metas
 * diaria, semanal y mensual con la racha.
 *
 * Ganancia neta = ingresos de categorías `work` − gastos de categorías `work`. Los gastos
 * personales, las transferencias (p. ej. recargar la billetera de inDriver) y los ajustes de
 * saldo NO cuentan. La comisión que se descubre al arquear la billetera de inDriver sí cuenta,
 * porque se registra como gasto de trabajo (origen `platform_commission`).
 */
import { and, between, desc, eq, isNull, lte, ne, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { categories, monthlyGoals, transactions } from '../../db/schema/index.js';
import { finDeMes, hoy, mesDe, sumarDias } from '../../lib/dates.js';
import { calcularRacha, inicioDeSemana, metaDelDia, metaSemanal } from '../../lib/goals.js';
import { leerAjuste } from '../settings/settings.service.js';

/** Días hacia atrás que se revisan para calcular la racha. */
const RACHA_MAX_DIAS = 180;

/** Totales de un día o periodo, en centavos. */
export interface Totales {
  /** Ingresos del trabajo (viajes, propinas, bonos). */
  workIncomeCents: number;
  /** Gastos del trabajo (gasolina, comisiones, mantenimiento…). */
  workExpenseCents: number;
  /** Ganancia neta = ingresos del trabajo − gastos del trabajo. */
  netCents: number;
  /** Gastos personales (no afectan la ganancia ni las metas). */
  personalExpenseCents: number;
  /** Ingresos personales (no afectan la ganancia ni las metas). */
  personalIncomeCents: number;
}

/** Totales en cero. */
const totalesVacios = (): Totales => ({
  workIncomeCents: 0,
  workExpenseCents: 0,
  netCents: 0,
  personalExpenseCents: 0,
  personalIncomeCents: 0,
});

/**
 * Totales por fecha entre `desde` y `hasta` (incluidas). Solo devuelve fechas con movimientos.
 */
export function totalesPorDia(db: Db, uid: number, desde: string, hasta: string): Map<string, Totales> {
  const suma = (tipo: 'income' | 'expense', ambito: 'work' | 'personal') =>
    sql<number>`COALESCE(SUM(CASE WHEN ${transactions.type} = ${tipo} AND ${categories.scope} = ${ambito} THEN ${transactions.amountCents} END), 0)`.mapWith(
      Number,
    );

  const filas = db
    .select({
      date: transactions.date,
      workIncome: suma('income', 'work'),
      workExpense: suma('expense', 'work'),
      personalIncome: suma('income', 'personal'),
      personalExpense: suma('expense', 'personal'),
    })
    .from(transactions)
    .innerJoin(categories, eq(transactions.categoryId, categories.id))
    .where(
      and(
        eq(transactions.userId, uid),
        isNull(transactions.deletedAt),
        ne(transactions.source, 'adjustment'),
        ne(transactions.type, 'transfer'),
        between(transactions.date, desde, hasta),
      ),
    )
    .groupBy(transactions.date)
    .all();

  return new Map(
    filas.map((f) => [
      f.date,
      {
        workIncomeCents: f.workIncome,
        workExpenseCents: f.workExpense,
        netCents: f.workIncome - f.workExpense,
        personalExpenseCents: f.personalExpense,
        personalIncomeCents: f.personalIncome,
      },
    ]),
  );
}

/** Suma los totales de las fechas dentro de [desde, hasta]. */
export function sumarTotales(porDia: ReadonlyMap<string, Totales>, desde: string, hasta: string): Totales {
  const total = totalesVacios();
  for (const [fecha, t] of porDia) {
    if (fecha < desde || fecha > hasta) continue;
    total.workIncomeCents += t.workIncomeCents;
    total.workExpenseCents += t.workExpenseCents;
    total.netCents += t.netCents;
    total.personalExpenseCents += t.personalExpenseCents;
    total.personalIncomeCents += t.personalIncomeCents;
  }
  return total;
}

/**
 * Meta mensual vigente para un mes: la del propio mes o, si no tiene, la del mes anterior más
 * cercano (así una meta se mantiene hasta que se cambia).
 *
 * @returns `{ amountCents, inherited }`; 0 si nunca se configuró una meta.
 */
export function metaDelMes(db: Db, uid: number, mes: string) {
  const fila = db
    .select()
    .from(monthlyGoals)
    .where(and(eq(monthlyGoals.userId, uid), lte(monthlyGoals.month, mes)))
    .orderBy(desc(monthlyGoals.month))
    .limit(1)
    .get();
  return { month: mes, amountCents: fila?.amountCents ?? 0, inherited: fila ? fila.month !== mes : false };
}

/** Guarda (o reemplaza) la meta de un mes. */
export function guardarMetaDelMes(db: Db, uid: number, mes: string, amountCents: number) {
  db.insert(monthlyGoals)
    .values({ userId: uid, month: mes, amountCents })
    .onConflictDoUpdate({
      target: [monthlyGoals.userId, monthlyGoals.month],
      set: { amountCents, updatedAt: new Date().toISOString() },
    })
    .run();
  return metaDelMes(db, uid, mes);
}

/** Progreso de una meta. */
function progreso(targetCents: number, achievedCents: number) {
  return {
    targetCents,
    achievedCents,
    remainingCents: Math.max(0, targetCents - achievedCents),
    met: targetCents > 0 && achievedCents >= targetCents,
  };
}

/**
 * Resumen de metas para una fecha (por defecto hoy): día, semana, mes y racha, más los totales
 * de hoy y del mes.
 */
export function resumenDeMetas(db: Db, uid: number, fecha: string = hoy()) {
  const diasTrabajo = leerAjuste<number[]>(db, uid, 'work_days');
  const mes = mesDe(fecha);
  const inicioMes = `${mes}-01`;
  const semana = inicioDeSemana(fecha);

  // Cache de metas mensuales (la racha y la semana pueden consultar varios meses).
  const cacheMetas = new Map<string, number>();
  const metaDeMes = (m: string) => {
    if (!cacheMetas.has(m)) cacheMetas.set(m, metaDelMes(db, uid, m).amountCents);
    return cacheMetas.get(m) as number;
  };

  // Rango a consultar: desde el inicio del mes de hace ~6 meses (para la racha) hasta el final del
  // mes o de la semana, lo que llegue más tarde.
  const desde = `${mesDe(sumarDias(fecha, -RACHA_MAX_DIAS))}-01`;
  const finSemana = sumarDias(semana, 6);
  const hasta = [finSemana, finDeMes(fecha)].sort().at(-1) as string; // fechas ISO: el orden de texto es cronológico
  const porDia = totalesPorDia(db, uid, desde, hasta);

  const totalHoy = sumarTotales(porDia, fecha, fecha);
  const totalMes = sumarTotales(porDia, inicioMes, finDeMes(fecha));
  const mesHastaAyer = sumarTotales(porDia, inicioMes, sumarDias(fecha, -1));

  const metaMensual = metaDeMes(mes);
  const dia = metaDelDia({
    fecha,
    metaMensualCents: metaMensual,
    gananciaMesAntesCents: mesHastaAyer.netCents,
    diasTrabajo,
  });
  const semanal = metaSemanal(fecha, diasTrabajo, metaDeMes);
  const totalSemana = sumarTotales(porDia, semanal.start, semanal.end);

  const netoPorDia = new Map([...porDia].map(([f, t]) => [f, t.netCents]));
  const racha = calcularRacha({ hoy: fecha, diasTrabajo, metaDeMes, netoPorDia, maxDias: RACHA_MAX_DIAS });

  return {
    date: fecha,
    workDays: diasTrabajo,
    isWorkDay: dia.isWorkDay,
    hasGoal: metaMensual > 0,
    day: { ...progreso(dia.targetCents, totalHoy.netCents), baseCents: dia.baseCents },
    week: { ...progreso(semanal.targetCents, totalSemana.netCents), start: semanal.start, end: semanal.end },
    month: {
      ...progreso(metaMensual, totalMes.netCents),
      month: mes,
      workDaysInMonth: dia.workDaysInMonth,
      remainingWorkDays: dia.remainingWorkDays,
    },
    streak: racha,
    totals: { today: totalHoy, month: totalMes },
  };
}

/** Pagos por mes según la frecuencia de una deuda. */
const PAGOS_POR_MES: Record<string, number> = {
  weekly: 52 / 12,
  biweekly: 26 / 12,
  semimonthly: 2,
  monthly: 1,
  single: 0,
};

/**
 * Meta mensual sugerida: cuotas de deudas del mes + promedio de gastos personales de los
 * últimos 3 meses completos (lo que la ganancia del trabajo tiene que cubrir).
 *
 * @param deudas Deudas activas que debo, con su cuota y frecuencia.
 */
export function metaSugerida(
  db: Db,
  uid: number,
  deudas: readonly { installmentCents: number | null; balanceCents: number; frequency: string }[],
  fecha: string = hoy(),
) {
  const cuotas = Math.round(
    deudas.reduce(
      (s, d) => s + Math.min(d.installmentCents ?? 0, d.balanceCents) * (PAGOS_POR_MES[d.frequency] ?? 1),
      0,
    ),
  );
  const inicioMes = `${mesDe(fecha)}-01`;
  const desde = `${mesDe(sumarDias(inicioMes, -85))}-01`;
  const porDia = totalesPorDia(db, uid, desde, sumarDias(inicioMes, -1));
  const personales = sumarTotales(porDia, desde, sumarDias(inicioMes, -1)).personalExpenseCents;
  const meses = new Set([...porDia.keys()].map(mesDe)).size;
  const promedioPersonal = meses > 0 ? Math.round(personales / meses) : 0;
  return { debtsCents: cuotas, personalAverageCents: promedioPersonal, suggestedCents: cuotas + promedioPersonal };
}
