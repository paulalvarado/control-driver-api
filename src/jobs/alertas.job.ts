/**
 * Jobs de alertas (docs/06 de financial-control, adaptado a Control Driver):
 *
 * - Diario (ALERTS_CRON, 08:00): cuotas de deudas por vencer, resumen semanal (lunes) y
 *   mensual (día 1).
 * - Frecuente (FREQUENT_ALERTS_CRON, cada 15 min): recordatorio de la meta del día a la hora
 *   configurada, meta cumplida, saldo bajo de inDriver y tanque bajo.
 *
 * Cada aviso lleva una `dedupeKey`: aunque el job corra varias veces, se envía una sola vez.
 * Los jobs recorren a todos los usuarios activos; cada uno recibe sus propios avisos según sus
 * datos y ajustes, y el error de uno no frena a los demás.
 */
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { users } from '../db/schema/index.js';
import { diasEntre, horaActual, hoy, mesAnterior, mesDe, sumarDias } from '../lib/dates.js';
import { logger } from '../lib/logger.js';
import { formatearDinero } from '../lib/money.js';
import { saldoBilleteras } from '../modules/dashboard/dashboard.service.js';
import { listarDeudas } from '../modules/debts/debts.service.js';
import { resumenDeMetas, sumarTotales, totalesPorDia } from '../modules/goals/goals.service.js';
import { notificar } from '../modules/notifications/notifications.service.js';
import { leerAjuste } from '../modules/settings/settings.service.js';
import { estadoCombustible } from '../modules/vehicles/vehicles.service.js';

/** Nombres de los meses para los resúmenes. */
const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** Avisos de cuotas que vencen en los días configurados (p. ej. 3 días antes y el mismo día). */
async function avisarCuotas(db: Db, uid: number, fecha: string) {
  const dias = leerAjuste<number[]>(db, uid, 'debt_reminder_days');
  for (const deuda of listarDeudas(db, uid, { status: 'active', direction: 'i_owe' })) {
    if (!deuda.nextDueDate) continue;
    const faltan = diasEntre(fecha, deuda.nextDueDate);
    if (!dias.includes(faltan)) continue;
    const monto = deuda.installmentCents ? formatearDinero(Math.min(deuda.installmentCents, deuda.balanceCents)) : '';
    const cuando = faltan === 0 ? 'Hoy' : faltan === 1 ? 'Mañana' : `En ${faltan} días`;
    await notificar(db, uid, {
      type: 'debt_due',
      title: 'Cuota por vencer',
      body: `${cuando} vence ${deuda.name}${monto ? `: ${monto}` : ''}`,
      url: `/deudas/${deuda.id}`,
      entityType: 'debt',
      entityId: deuda.id,
      dedupeKey: `debt_due:${deuda.id}:${deuda.nextDueDate}:${faltan}`,
    });
  }
}

/** Resumen de la semana anterior (los lunes) y del mes anterior (el día 1). */
async function avisarResumenes(db: Db, uid: number, fecha: string) {
  if (fecha.endsWith('-01')) {
    const mes = mesAnterior(mesDe(fecha));
    const porDia = totalesPorDia(db, uid, `${mes}-01`, sumarDias(fecha, -1));
    const t = sumarTotales(porDia, `${mes}-01`, sumarDias(fecha, -1));
    const nombre = MESES[Number(mes.slice(5, 7)) - 1] ?? mes;
    await notificar(db, uid, {
      type: 'monthly_summary',
      title: `Resumen de ${nombre}`,
      body: `Ganancia neta ${formatearDinero(t.netCents)} · gastos personales ${formatearDinero(t.personalExpenseCents)}`,
      url: '/reportes',
      dedupeKey: `monthly_summary:${mes}`,
    });
  }
  const resumen = resumenDeMetas(db, uid, sumarDias(fecha, -1));
  if (new Date(`${fecha}T12:00:00Z`).getUTCDay() === 1) {
    const s = resumen.week;
    await notificar(db, uid, {
      type: 'weekly_summary',
      title: 'Resumen de la semana',
      body: `Ganaste ${formatearDinero(s.achievedCents)} de ${formatearDinero(s.targetCents)}${s.met ? ' ✔ meta cumplida' : ''}`,
      url: '/reportes',
      dedupeKey: `weekly_summary:${s.start}`,
    });
  }
}

/** Ids de los usuarios activos (los desactivados no reciben avisos). */
function usuariosActivos(db: Db) {
  return db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.active, true))
    .all()
    .map((u) => u.id);
}

/** Ejecuta `tarea` para cada usuario activo; un error se registra y se sigue con el siguiente. */
async function paraCadaUsuario(db: Db, nombre: string, tarea: (uid: number) => Promise<void>) {
  for (const uid of usuariosActivos(db)) {
    try {
      await tarea(uid);
    } catch (e) {
      logger.error(`Error en ${nombre}`, { uid, error: e instanceof Error ? e.message : String(e) });
    }
  }
}

/** Alertas diarias de un usuario: cuotas por vencer y resúmenes. */
export async function alertasDiariasDe(db: Db, uid: number, fecha = hoy()) {
  await avisarCuotas(db, uid, fecha);
  await avisarResumenes(db, uid, fecha);
}

/** Job diario (todos los usuarios activos). */
export async function ejecutarAlertasDiarias(db: Db) {
  const fecha = hoy();
  await paraCadaUsuario(db, 'alertas diarias', (uid) => alertasDiariasDe(db, uid, fecha));
  logger.info('Alertas diarias revisadas', { fecha });
}

/** Job frecuente (todos los usuarios activos). */
export async function ejecutarAlertasFrecuentes(db: Db) {
  await paraCadaUsuario(db, 'alertas frecuentes', (uid) => alertasFrecuentesDe(db, uid));
}

/** Alertas frecuentes de un usuario: meta del día, saldo de inDriver y tanque. */
export async function alertasFrecuentesDe(db: Db, uid: number) {
  const fecha = hoy();
  const metas = resumenDeMetas(db, uid, fecha);

  if (metas.hasGoal && metas.isWorkDay) {
    if (metas.day.met) {
      await notificar(db, uid, {
        type: 'goal_met',
        title: '¡Meta de hoy cumplida!',
        body: `Llevas ${formatearDinero(metas.day.achievedCents)} de ganancia neta (meta ${formatearDinero(metas.day.targetCents)})`,
        url: '/metas',
        dedupeKey: `goal_met:${fecha}`,
      });
    } else if (horaActual() >= leerAjuste<string>(db, uid, 'goal_reminder_time') && metas.day.remainingCents > 0) {
      await notificar(db, uid, {
        type: 'goal_reminder',
        title: 'Meta de hoy',
        body: `Te faltan ${formatearDinero(metas.day.remainingCents)} para la meta de hoy (${formatearDinero(metas.day.targetCents)})`,
        url: '/',
        dedupeKey: `goal_reminder:${fecha}`,
      });
    }
  }

  const saldo = saldoBilleteras(db, uid);
  const minimo = leerAjuste<number>(db, uid, 'wallet_low_cents');
  if (minimo > 0 && saldo < minimo) {
    await notificar(db, uid, {
      type: 'wallet_low',
      title: 'Saldo de inDriver bajo',
      body: `Te quedan ${formatearDinero(saldo)} en la billetera de inDriver. Recarga para seguir recibiendo viajes.`,
      url: '/',
      dedupeKey: `wallet_low:${fecha}`,
    });
  }

  const tanque = estadoCombustible(db, uid).tank;
  const minimoTanque = leerAjuste<number>(db, uid, 'fuel_low_percent');
  if (tanque?.percent !== null && tanque?.percent !== undefined && tanque.percent < minimoTanque) {
    await notificar(db, uid, {
      type: 'fuel_low',
      title: 'Tanque bajo',
      body: `El tanque está cerca del ${tanque.percent} % (≈ ${tanque.rangeKm ?? 0} km de autonomía).`,
      url: '/gasolina',
      dedupeKey: `fuel_low:${fecha}`,
    });
  }
}
