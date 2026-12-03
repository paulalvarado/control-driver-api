/**
 * Servicio de deudas (lo que debo y lo que me deben) y sus pagos, de cada usuario. Los pagos no
 * llevan `user_id`: se llega a ellos siempre a través de una deuda ya filtrada por usuario.
 *
 * Saldo pendiente = saldo al empezar a seguirla − Σ capital abonado. Así una deuda iniciada hace
 * años se registra con su saldo de hoy sin necesidad de cargar el historial.
 * Cada pago genera su movimiento (gasto si debo, ingreso si me deben) en la cuenta elegida.
 */
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { type Debt, debtPayments, debts, transactions } from '../../db/schema/index.js';
import { fechaDeCuota, type Proyeccion, proyectarPago } from '../../lib/debt-math.js';
import { errorValidacion, noEncontrado } from '../../lib/errors.js';
import { diasDeTrabajo } from '../../lib/goals.js';
import { exigirCuentaActiva } from '../accounts/accounts.service.js';
import { categoriaDeSistema } from '../categories/categories.service.js';
import type { DatosActualizarDeuda, DatosCrearDeuda, DatosRegistrarPago } from './debts.schemas.js';

/** Convierte una proyección interna al formato de la API (campos en inglés). */
function proyeccionApi(p: Proyeccion, fechaFin: string | null) {
  return {
    remainingInstallments: p.cuotasRestantes,
    totalInterestCents: p.interesTotalCentavos,
    payable: p.pagable,
    estimatedEndDate: fechaFin,
  };
}

/** Totales de pagos de una deuda: capital abonado y cantidad de pagos. */
function totalesPagos(db: Db, debtId: number) {
  const fila = db
    .select({
      capital: sql<number>`COALESCE(SUM(${debtPayments.principalCents}), 0)`.mapWith(Number),
      pagos: sql<number>`COUNT(*)`.mapWith(Number),
      ultimo: sql<string | null>`MAX(${debtPayments.date})`,
    })
    .from(debtPayments)
    .where(eq(debtPayments.debtId, debtId))
    .get();
  return { capital: fila?.capital ?? 0, pagos: fila?.pagos ?? 0, ultimo: fila?.ultimo ?? null };
}

/**
 * Enriquece una deuda con los datos calculados que muestra la app: saldo, porcentaje pagado,
 * cuotas, próxima fecha de pago y proyección de término.
 */
export function resumirDeuda(db: Db, deuda: Debt) {
  const { capital, pagos, ultimo } = totalesPagos(db, deuda.id);
  const saldo = Math.max(0, deuda.balanceAtTrackingStartCents - capital);
  const cuotasPagadas = deuda.installmentsPaidBefore + pagos;
  const activa = deuda.status === 'active' && saldo > 0;
  const quedanCuotas = !deuda.totalInstallments || cuotasPagadas < deuda.totalInstallments;
  const proximaFecha = activa && quedanCuotas ? fechaDeCuota(deuda, cuotasPagadas + 1) : null;

  const proyeccion = proyectarPago({
    saldoCentavos: saldo,
    cuotaCentavos: deuda.installmentCents,
    tasaAnualBp: deuda.annualInterestRateBp,
    frecuencia: deuda.frequency,
  });
  const fechaFin =
    proyeccion.cuotasRestantes && proyeccion.cuotasRestantes > 0
      ? fechaDeCuota(deuda, cuotasPagadas + proyeccion.cuotasRestantes)
      : null;

  return {
    ...deuda,
    balanceCents: saldo,
    paidCents: Math.max(0, deuda.originalAmountCents - saldo),
    percentPaid: Math.min(100, Math.round(((deuda.originalAmountCents - saldo) / deuda.originalAmountCents) * 100)),
    installmentsPaid: cuotasPagadas,
    lastPaymentDate: ultimo,
    nextDueDate: proximaFecha,
    projection: proyeccionApi(proyeccion, fechaFin),
  };
}

/** Busca una deuda vigente (no borrada) del usuario o lanza 404. */
function buscarDeuda(db: Db, uid: number, id: number): Debt {
  const deuda = db
    .select()
    .from(debts)
    .where(and(eq(debts.id, id), eq(debts.userId, uid), isNull(debts.deletedAt)))
    .get();
  if (!deuda) throw noEncontrado('La deuda no existe');
  return deuda;
}

/**
 * Lista deudas con sus datos calculados. Las activas primero, luego por próxima fecha de pago.
 */
export function listarDeudas(db: Db, uid: number, filtros: { status?: Debt['status']; direction?: Debt['direction'] }) {
  const filas = db
    .select()
    .from(debts)
    .where(
      and(
        eq(debts.userId, uid),
        isNull(debts.deletedAt),
        filtros.status ? eq(debts.status, filtros.status) : undefined,
        filtros.direction ? eq(debts.direction, filtros.direction) : undefined,
      ),
    )
    .orderBy(asc(debts.name))
    .all();

  return filas
    .map((d) => resumirDeuda(db, d))
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      return (a.nextDueDate ?? '9999').localeCompare(b.nextDueDate ?? '9999');
    });
}

/**
 * Detalle de una deuda con sus pagos (del más reciente al más antiguo).
 */
export function obtenerDeuda(db: Db, uid: number, id: number) {
  const deuda = buscarDeuda(db, uid, id);
  const pagos = db
    .select()
    .from(debtPayments)
    .where(eq(debtPayments.debtId, id))
    .orderBy(desc(debtPayments.date), desc(debtPayments.id))
    .all();
  return { ...resumirDeuda(db, deuda), payments: pagos };
}

/**
 * Registra una deuda nueva o una existente. Para una existente se indica el saldo pendiente a la
 * fecha de seguimiento y las cuotas ya pagadas.
 */
export function crearDeuda(db: Db, uid: number, datos: DatosCrearDeuda) {
  if (datos.defaultAccountId) exigirCuentaActiva(db, uid, datos.defaultAccountId);
  const creada = db
    .insert(debts)
    .values({
      ...datos,
      userId: uid,
      trackingStartDate: datos.trackingStartDate ?? datos.originalStartDate,
      balanceAtTrackingStartCents: datos.balanceAtTrackingStartCents ?? datos.originalAmountCents,
    })
    .returning({ id: debts.id })
    .get();
  return obtenerDeuda(db, uid, creada.id);
}

/** Edita una deuda (incluye marcarla como cancelada o pagada manualmente). */
export function actualizarDeuda(db: Db, uid: number, id: number, datos: DatosActualizarDeuda) {
  buscarDeuda(db, uid, id);
  if (datos.defaultAccountId) exigirCuentaActiva(db, uid, datos.defaultAccountId);
  db.update(debts).set(datos).where(eq(debts.id, id)).run();
  return obtenerDeuda(db, uid, id);
}

/** Borrado lógico de una deuda (sus pagos y movimientos se conservan). */
export function eliminarDeuda(db: Db, uid: number, id: number) {
  buscarDeuda(db, uid, id);
  db.update(debts).set({ deletedAt: new Date().toISOString() }).where(eq(debts.id, id)).run();
}

/**
 * Registra un pago: crea el movimiento en la cuenta elegida y el pago con su desglose, en una
 * sola transacción. Si el saldo llega a 0, la deuda pasa a "pagada".
 */
export function registrarPago(db: Db, uid: number, id: number, pago: DatosRegistrarPago) {
  const deuda = buscarDeuda(db, uid, id);
  if (deuda.status !== 'active') throw errorValidacion('Solo se pueden registrar pagos en deudas activas');
  exigirCuentaActiva(db, uid, pago.accountId);

  const capital = pago.principalCents ?? pago.amountCents - pago.interestCents - pago.feesCents;
  const debo = deuda.direction === 'i_owe';
  const categoriaId = debo
    ? categoriaDeSistema(db, uid, 'expense', 'Pago de deudas')
    : categoriaDeSistema(db, uid, 'income', 'Cobro de deudas');

  db.transaction((tx) => {
    const movimiento = tx
      .insert(transactions)
      .values({
        userId: uid,
        type: debo ? 'expense' : 'income',
        amountCents: pago.amountCents,
        accountId: pago.accountId,
        categoryId: categoriaId ?? null,
        date: pago.date,
        description: `${debo ? 'Pago' : 'Cobro'}: ${deuda.name}`,
        source: 'debt_payment',
      })
      .returning({ id: transactions.id })
      .get();

    tx.insert(debtPayments)
      .values({
        debtId: id,
        transactionId: movimiento.id,
        date: pago.date,
        amountCents: pago.amountCents,
        principalCents: capital,
        interestCents: pago.interestCents,
        feesCents: pago.feesCents,
      })
      .run();
  });

  actualizarEstadoPorSaldo(db, uid, id);
  return obtenerDeuda(db, uid, id);
}

/**
 * Anula un pago: elimina el pago y su movimiento. Si la deuda estaba pagada y vuelve a tener
 * saldo, se reactiva.
 */
export function anularPago(db: Db, uid: number, id: number, pagoId: number) {
  buscarDeuda(db, uid, id);
  const pago = db
    .select()
    .from(debtPayments)
    .where(and(eq(debtPayments.id, pagoId), eq(debtPayments.debtId, id)))
    .get();
  if (!pago) throw noEncontrado('El pago no existe');

  db.transaction((tx) => {
    tx.delete(debtPayments).where(eq(debtPayments.id, pagoId)).run();
    if (pago.transactionId) tx.delete(transactions).where(eq(transactions.id, pago.transactionId)).run();
  });

  actualizarEstadoPorSaldo(db, uid, id);
  return obtenerDeuda(db, uid, id);
}

/** Marca la deuda como pagada si el saldo llegó a 0, o la reactiva si volvió a tener saldo. */
function actualizarEstadoPorSaldo(db: Db, uid: number, id: number) {
  const deuda = buscarDeuda(db, uid, id);
  const { capital } = totalesPagos(db, id);
  const saldo = deuda.balanceAtTrackingStartCents - capital;
  if (saldo <= 0 && deuda.status === 'active') db.update(debts).set({ status: 'paid' }).where(eq(debts.id, id)).run();
  if (saldo > 0 && deuda.status === 'paid') db.update(debts).set({ status: 'active' }).where(eq(debts.id, id)).run();
}

/**
 * "¿Y si abono X extra por periodo?": compara la proyección actual con la del abono extra.
 */
export function simularAbonoExtra(db: Db, uid: number, id: number, extraCentavos: number) {
  const deuda = resumirDeuda(db, buscarDeuda(db, uid, id));
  const conExtra = proyectarPago({
    saldoCentavos: deuda.balanceCents,
    cuotaCentavos: deuda.installmentCents,
    tasaAnualBp: deuda.annualInterestRateBp,
    frecuencia: deuda.frequency,
    extraCentavos,
  });
  const fechaFin =
    conExtra.cuotasRestantes && conExtra.cuotasRestantes > 0
      ? fechaDeCuota(deuda, deuda.installmentsPaid + conExtra.cuotasRestantes)
      : null;

  const actual = deuda.projection;
  return {
    current: actual,
    withExtra: proyeccionApi(conExtra, fechaFin),
    interestSavedCents: Math.max(0, actual.totalInterestCents - conExtra.interesTotalCentavos),
    installmentsSaved:
      actual.remainingInstallments !== null && conExtra.cuotasRestantes !== null
        ? actual.remainingInstallments - conExtra.cuotasRestantes
        : null,
  };
}

/**
 * Totales para el dashboard: lo que debo y lo que me deben (solo deudas activas).
 */
export function totalesDeudas(db: Db, uid: number) {
  const activas = listarDeudas(db, uid, { status: 'active' });
  const debo = activas.filter((d) => d.direction === 'i_owe');
  return {
    iOweCents: debo.reduce((s, d) => s + d.balanceCents, 0),
    owedToMeCents: activas.filter((d) => d.direction === 'owed_to_me').reduce((s, d) => s + d.balanceCents, 0),
    activas,
  };
}

/**
 * Apartado diario sugerido para pagar las cuotas: para cada deuda activa que debo, la próxima
 * cuota repartida entre los días de trabajo que quedan hasta su vencimiento (incluidos hoy y el
 * día de pago). Si la cuota ya venció o no quedan días de trabajo, se aparta completa hoy.
 *
 * @param fecha Fecha de referencia (hoy).
 * @param diasTrabajo Días de trabajo ISO (1 = lunes … 7 = domingo).
 */
export function apartadoParaDeudas(db: Db, uid: number, fecha: string, diasTrabajo: readonly number[]) {
  const items = listarDeudas(db, uid, { status: 'active', direction: 'i_owe' })
    .filter((d) => d.nextDueDate && d.installmentCents)
    .map((d) => {
      const cuota = Math.min(d.installmentCents as number, d.balanceCents);
      const vence = d.nextDueDate as string;
      const dias = vence < fecha ? 0 : diasDeTrabajo(fecha, vence, diasTrabajo).length;
      return {
        id: d.id,
        name: d.name,
        dueDate: vence,
        installmentCents: cuota,
        workDaysLeft: dias,
        dailyCents: dias > 0 ? Math.ceil(cuota / dias) : cuota,
      };
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return { totalDailyCents: items.reduce((s, i) => s + i.dailyCents, 0), items };
}
