/**
 * Servicio de cuentas (de cada usuario: todo se filtra por `uid`). Los saldos NO se guardan: se calculan sumando los movimientos de cada
 * cuenta sobre su saldo inicial (regla del proyecto, evita descuadres).
 */
import { and, asc, eq, getTableColumns, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { accounts, categories, transactions } from '../../db/schema/index.js';
import { hoy } from '../../lib/dates.js';
import { conflicto, noEncontrado } from '../../lib/errors.js';
import type { DatosActualizarCuenta, DatosCrearCuenta } from './accounts.schemas.js';

/**
 * Expresión SQL del saldo actual de una cuenta: saldo inicial + ingresos − gastos ± transferencias.
 * Es una subconsulta correlacionada con `accounts.id`, así sirve en cualquier select de cuentas.
 * No necesita filtrar por usuario: un movimiento solo puede apuntar a cuentas de su mismo dueño.
 * Ojo: la columna externa se escribe calificada (`accounts.id`) a propósito; con `${accounts.id}`
 * Drizzle emite `"id"` y dentro de la subconsulta SQLite lo resolvería como `t.id`.
 */
export const sqlSaldoCuenta = sql<number>`${accounts.initialBalanceCents} + COALESCE((
  SELECT SUM(CASE
    WHEN t.type = 'income'   AND t.account_id    = accounts.id THEN  t.amount_cents
    WHEN t.type = 'expense'  AND t.account_id    = accounts.id THEN -t.amount_cents
    WHEN t.type = 'transfer' AND t.account_id    = accounts.id THEN -t.amount_cents
    WHEN t.type = 'transfer' AND t.to_account_id = accounts.id THEN  t.amount_cents
  END)
  FROM transactions t
  WHERE t.deleted_at IS NULL AND (t.account_id = accounts.id OR t.to_account_id = accounts.id)
), 0)`.mapWith(Number);

/**
 * Lista las cuentas con su saldo calculado, ordenadas por `sortOrder` y nombre.
 *
 * @param uid Id del usuario.
 * @param incluirArchivadas Si es true también devuelve las archivadas.
 */
export function listarCuentas(db: Db, uid: number, incluirArchivadas = false) {
  return db
    .select({ ...getTableColumns(accounts), balanceCents: sqlSaldoCuenta })
    .from(accounts)
    .where(and(eq(accounts.userId, uid), incluirArchivadas ? undefined : eq(accounts.archived, false)))
    .orderBy(asc(accounts.sortOrder), asc(accounts.name))
    .all();
}

/**
 * Devuelve una cuenta con su saldo, o lanza 404.
 */
export function obtenerCuenta(db: Db, uid: number, id: number) {
  const cuenta = db
    .select({ ...getTableColumns(accounts), balanceCents: sqlSaldoCuenta })
    .from(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.userId, uid)))
    .get();
  if (!cuenta) throw noEncontrado('La cuenta no existe');
  return cuenta;
}

/** Crea una cuenta y la devuelve con su saldo. */
export function crearCuenta(db: Db, uid: number, datos: DatosCrearCuenta) {
  const creada = db
    .insert(accounts)
    .values({ ...datos, userId: uid })
    .returning({ id: accounts.id })
    .get();
  return obtenerCuenta(db, uid, creada.id);
}

/** Actualiza (o archiva) una cuenta. */
export function actualizarCuenta(db: Db, uid: number, id: number, datos: DatosActualizarCuenta) {
  obtenerCuenta(db, uid, id);
  db.update(accounts).set(datos).where(eq(accounts.id, id)).run();
  return obtenerCuenta(db, uid, id);
}

/**
 * Elimina una cuenta solo si no tiene movimientos (ni borrados); si los tiene, hay que archivarla
 * para no perder el historial.
 *
 * @throws 409 si la cuenta tiene movimientos.
 */
export function eliminarCuenta(db: Db, uid: number, id: number) {
  obtenerCuenta(db, uid, id);
  const usados = db
    .select({ n: sql<number>`count(*)` })
    .from(transactions)
    .where(or(eq(transactions.accountId, id), eq(transactions.toAccountId, id)))
    .get();
  if ((usados?.n ?? 0) > 0) throw conflicto('La cuenta tiene movimientos: archívala en lugar de eliminarla');
  db.delete(accounts).where(eq(accounts.id, id)).run();
}

/**
 * Ajusta el saldo al valor real creando un movimiento por la diferencia (no se edita el saldo
 * inicial, así queda constancia del ajuste).
 *
 * - En una billetera de plataforma (inDriver), si el saldo real es **menor**, la diferencia es lo
 *   que la plataforma cobró de comisión: se registra como gasto de trabajo "Comisión inDriver"
 *   (origen `platform_commission`) y sí resta de la ganancia neta.
 * - En cualquier otro caso es un "Ajuste de saldo" (origen `adjustment`), que no cuenta para la
 *   ganancia ni las metas.
 *
 * @returns La cuenta con el saldo ya ajustado. Si no hay diferencia no crea nada.
 */
export function ajustarSaldo(db: Db, uid: number, id: number, saldoRealCentavos: number) {
  const cuenta = obtenerCuenta(db, uid, id);
  const diferencia = saldoRealCentavos - cuenta.balanceCents;
  if (diferencia === 0) return cuenta;

  if (cuenta.type === 'platform_wallet' && diferencia < 0) {
    const comision = db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.userId, uid), eq(categories.kind, 'expense'), eq(categories.name, 'Comisión inDriver')))
      .get();
    if (comision) {
      db.insert(transactions)
        .values({
          userId: uid,
          type: 'expense',
          amountCents: -diferencia,
          accountId: id,
          categoryId: comision.id,
          date: hoy(),
          description: 'Comisión inDriver (arqueo de saldo)',
          source: 'platform_commission',
        })
        .run();
      return obtenerCuenta(db, uid, id);
    }
  }

  const tipo = diferencia > 0 ? 'income' : 'expense';
  const categoria = db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.userId, uid),
        eq(categories.kind, tipo),
        eq(categories.name, 'Ajuste de saldo'),
        eq(categories.isSystem, true),
      ),
    )
    .get();

  db.insert(transactions)
    .values({
      userId: uid,
      type: tipo,
      amountCents: Math.abs(diferencia),
      accountId: id,
      categoryId: categoria?.id ?? null,
      date: hoy(),
      description: 'Ajuste de saldo',
      source: 'adjustment',
    })
    .run();

  return obtenerCuenta(db, uid, id);
}

/**
 * Suma de saldos de las cuentas activas que cuentan para el patrimonio.
 */
export function patrimonioDisponible(db: Db, uid: number): number {
  const fila = db
    .select({ total: sql<number>`COALESCE(SUM(${sqlSaldoCuenta}), 0)`.mapWith(Number) })
    .from(accounts)
    .where(and(eq(accounts.userId, uid), eq(accounts.archived, false), eq(accounts.includeInTotal, true)))
    .get();
  return fila?.total ?? 0;
}

/**
 * Dinero en efectivo: suma de saldos de las cuentas activas de tipo `cash` (cuenten o no para el
 * patrimonio), para mostrar en el dashboard cuánto se tiene "en la mano".
 */
export function efectivoDisponible(db: Db, uid: number): number {
  const fila = db
    .select({ total: sql<number>`COALESCE(SUM(${sqlSaldoCuenta}), 0)`.mapWith(Number) })
    .from(accounts)
    .where(and(eq(accounts.userId, uid), eq(accounts.archived, false), eq(accounts.type, 'cash')))
    .get();
  return fila?.total ?? 0;
}

/**
 * Verifica que una cuenta exista, sea del usuario y no esté archivada (para registrar
 * movimientos). Una cuenta de otro usuario se trata como inexistente.
 */
export function exigirCuentaActiva(db: Db, uid: number, id: number) {
  const cuenta = db
    .select({ id: accounts.id, archived: accounts.archived })
    .from(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.userId, uid)))
    .get();
  if (!cuenta) throw noEncontrado(`La cuenta ${id} no existe`);
  if (cuenta.archived) throw conflicto('La cuenta está archivada');
}
