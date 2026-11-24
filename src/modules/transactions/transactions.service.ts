/**
 * Servicio de movimientos: ingresos, gastos y transferencias entre cuentas.
 *
 * Reglas:
 * - Ingresos y gastos requieren una categoría del mismo tipo; las transferencias no llevan categoría.
 * - Una transferencia necesita cuenta destino distinta de la de origen.
 * - Los movimientos generados por pagos de deudas solo se editan desde la deuda.
 * - Eliminar es lógico (`deleted_at`) para poder deshacer.
 */
import { and, desc, eq, gte, isNotNull, isNull, like, lt, lte, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db/client.js';
import { accounts, categories, type Transaction, transactions } from '../../db/schema/index.js';
import { conflicto, errorValidacion, noEncontrado } from '../../lib/errors.js';
import { exigirCuentaActiva } from '../accounts/accounts.service.js';
import { categoriaPorNombre, obtenerCategoria } from '../categories/categories.service.js';
import type {
  DatosActualizarMovimiento,
  DatosCrearMovimiento,
  DatosMovimientoEfectivo,
  FiltrosMovimientos,
} from './transactions.schemas.js';

/** Alias de `accounts` para unir la cuenta destino de las transferencias. */
const cuentaDestino = alias(accounts, 'cuenta_destino');

/** Columnas que devuelve la API para un movimiento (con nombres de cuenta y categoría). */
const columnasDetalle = {
  id: transactions.id,
  type: transactions.type,
  amountCents: transactions.amountCents,
  date: transactions.date,
  description: transactions.description,
  notes: transactions.notes,
  source: transactions.source,
  accountId: transactions.accountId,
  accountName: accounts.name,
  toAccountId: transactions.toAccountId,
  toAccountName: cuentaDestino.name,
  categoryId: transactions.categoryId,
  categoryName: categories.name,
  categoryIcon: categories.icon,
  categoryColor: categories.color,
  categoryScope: categories.scope,
  createdAt: transactions.createdAt,
  updatedAt: transactions.updatedAt,
};

/** Consulta base con las uniones de cuenta, cuenta destino y categoría. */
function consultaDetalle(db: Db) {
  return db
    .select(columnasDetalle)
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .leftJoin(cuentaDestino, eq(transactions.toAccountId, cuentaDestino.id))
    .leftJoin(categories, eq(transactions.categoryId, categories.id));
}

/**
 * Valida la coherencia de un movimiento completo (tipo, cuentas y categoría) y normaliza los
 * campos que no aplican (una transferencia no lleva categoría, un gasto no lleva destino).
 */
export function validarMovimiento(db: Db, datos: DatosCrearMovimiento): DatosCrearMovimiento {
  exigirCuentaActiva(db, datos.accountId);

  if (datos.type === 'transfer') {
    if (!datos.toAccountId) throw errorValidacion('Elige la cuenta destino', { toAccountId: 'Requerida' });
    if (datos.toAccountId === datos.accountId) {
      throw errorValidacion('La cuenta destino debe ser distinta', { toAccountId: 'Debe ser distinta del origen' });
    }
    exigirCuentaActiva(db, datos.toAccountId);
    return { ...datos, categoryId: null };
  }

  if (!datos.categoryId) throw errorValidacion('Elige una categoría', { categoryId: 'Requerida' });
  const categoria = obtenerCategoria(db, datos.categoryId);
  if (categoria.kind !== datos.type) {
    throw errorValidacion('La categoría no corresponde al tipo de movimiento', { categoryId: 'Tipo incorrecto' });
  }
  return { ...datos, toAccountId: null };
}

/** Origen de los movimientos que se gestionan desde su módulo (no desde la lista de movimientos). */
const ORIGEN_GESTIONADO: Partial<Record<Transaction['source'], string>> = {
  debt_payment: 'Este movimiento es un pago de deuda: VERBO desde la deuda',
  trip: 'Este movimiento es de un viaje: VERBO desde el viaje',
  refuel: 'Este movimiento es un repostaje: VERBO desde Gasolina',
};

/** Lanza 409 si el movimiento pertenece a una deuda, un viaje o un repostaje. */
function exigirEditable(origen: Transaction['source'], verbo: string) {
  const mensaje = ORIGEN_GESTIONADO[origen];
  if (mensaje) throw conflicto(mensaje.replace('VERBO', verbo));
}

/**
 * Borrado lógico sin validaciones, para los módulos que generan movimientos (viajes,
 * repostajes, deudas) al anular su propio registro.
 */
export function eliminarMovimientoDeSistema(db: Db, id: number) {
  db.update(transactions).set({ deletedAt: new Date().toISOString() }).where(eq(transactions.id, id)).run();
}

/** Devuelve un movimiento vigente con sus nombres, o lanza 404. */
export function obtenerMovimiento(db: Db, id: number) {
  const fila = consultaDetalle(db)
    .where(and(eq(transactions.id, id), isNull(transactions.deletedAt)))
    .get();
  if (!fila) throw noEncontrado('El movimiento no existe');
  return fila;
}

/**
 * Lista movimientos con filtros, del más reciente al más antiguo, paginando por cursor
 * `fecha_id` (estable aunque se agreguen movimientos mientras se navega).
 *
 * @returns `{ items, nextCursor }`; `nextCursor` es null cuando no hay más.
 */
export function listarMovimientos(db: Db, filtros: FiltrosMovimientos) {
  const condiciones: (SQL | undefined)[] = [isNull(transactions.deletedAt)];
  if (filtros.type) condiciones.push(eq(transactions.type, filtros.type));
  if (filtros.accountId) {
    condiciones.push(
      or(eq(transactions.accountId, filtros.accountId), eq(transactions.toAccountId, filtros.accountId)),
    );
  }
  if (filtros.categoryId) {
    // Incluye las subcategorías de la categoría pedida.
    condiciones.push(
      or(
        eq(transactions.categoryId, filtros.categoryId),
        sql`${transactions.categoryId} IN (SELECT id FROM categories WHERE parent_id = ${filtros.categoryId})`,
      ),
    );
  }
  if (filtros.from) condiciones.push(gte(transactions.date, filtros.from));
  if (filtros.to) condiciones.push(lte(transactions.date, filtros.to));
  if (filtros.source) condiciones.push(eq(transactions.source, filtros.source));
  if (filtros.q) {
    const patron = `%${filtros.q.replace(/[%_]/g, '')}%`;
    condiciones.push(or(like(transactions.description, patron), like(transactions.notes, patron)));
  }
  if (filtros.cursor) {
    const [fecha, id] = filtros.cursor.split('_') as [string, string];
    condiciones.push(
      or(lt(transactions.date, fecha), and(eq(transactions.date, fecha), lt(transactions.id, Number(id)))),
    );
  }

  const filas = consultaDetalle(db)
    .where(and(...condiciones))
    .orderBy(desc(transactions.date), desc(transactions.id))
    .limit(filtros.limit + 1)
    .all();

  const hayMas = filas.length > filtros.limit;
  const items = hayMas ? filas.slice(0, filtros.limit) : filas;
  const ultimo = items.at(-1);
  return { items, nextCursor: hayMas && ultimo ? `${ultimo.date}_${ultimo.id}` : null };
}

/**
 * Crea un movimiento manual.
 *
 * @returns El movimiento creado con sus nombres de cuenta y categoría.
 */
export function crearMovimiento(db: Db, datos: DatosCrearMovimiento, origen: Transaction['source'] = 'manual') {
  const validos = validarMovimiento(db, datos);
  const creado = db
    .insert(transactions)
    .values({ ...validos, source: origen })
    .returning({ id: transactions.id })
    .get();
  return obtenerMovimiento(db, creado.id);
}

/**
 * Edita un movimiento. Se valida el resultado completo (lo existente + los cambios).
 *
 * @throws 409 si el movimiento pertenece a un pago de deuda.
 */
export function actualizarMovimiento(db: Db, id: number, cambios: DatosActualizarMovimiento) {
  const actual = db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, id), isNull(transactions.deletedAt)))
    .get();
  if (!actual) throw noEncontrado('El movimiento no existe');
  exigirEditable(actual.source, 'edítalo');

  const combinado = validarMovimiento(db, {
    type: cambios.type ?? actual.type,
    amountCents: cambios.amountCents ?? actual.amountCents,
    accountId: cambios.accountId ?? actual.accountId,
    toAccountId: cambios.toAccountId !== undefined ? cambios.toAccountId : actual.toAccountId,
    categoryId: cambios.categoryId !== undefined ? cambios.categoryId : actual.categoryId,
    date: cambios.date ?? actual.date,
    description: cambios.description !== undefined ? cambios.description : actual.description,
    notes: cambios.notes !== undefined ? cambios.notes : actual.notes,
  });

  db.update(transactions).set(combinado).where(eq(transactions.id, id)).run();
  return obtenerMovimiento(db, id);
}

/**
 * Elimina un movimiento de forma lógica (se puede restaurar).
 *
 * @throws 409 si pertenece a un pago de deuda.
 */
export function eliminarMovimiento(db: Db, id: number) {
  const actual = obtenerMovimiento(db, id);
  exigirEditable(actual.source, 'anúlalo');
  db.update(transactions).set({ deletedAt: new Date().toISOString() }).where(eq(transactions.id, id)).run();
}

/** Deshace la eliminación lógica de un movimiento. */
export function restaurarMovimiento(db: Db, id: number) {
  const borrado = db
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.id, id), isNotNull(transactions.deletedAt)))
    .get();
  if (!borrado) throw noEncontrado('No hay un movimiento eliminado con ese id');
  db.update(transactions).set({ deletedAt: null }).where(eq(transactions.id, id)).run();
  return obtenerMovimiento(db, id);
}

/**
 * Retiro o depósito de efectivo: una transferencia entre una cuenta de efectivo y otra cuenta,
 * más la comisión (si la hay) como gasto en "Comisiones bancarias". Todo en una transacción.
 *
 * - Retiro: destino de tipo efectivo (p. ej. cajero: Banco → Efectivo).
 * - Depósito: origen de tipo efectivo (Efectivo → Banco).
 * La comisión se carga a la cuenta que no es de efectivo (la del banco).
 *
 * @throws 400 si ninguna de las dos cuentas es de efectivo.
 */
export function registrarMovimientoEfectivo(db: Db, datos: DatosMovimientoEfectivo) {
  const tipoDe = (id: number) => {
    const cuenta = db.select({ type: accounts.type }).from(accounts).where(eq(accounts.id, id)).get();
    if (!cuenta) throw noEncontrado(`La cuenta ${id} no existe`);
    return cuenta.type;
  };
  const destinoEsEfectivo = tipoDe(datos.toAccountId) === 'cash';
  const origenEsEfectivo = tipoDe(datos.fromAccountId) === 'cash';
  if (!destinoEsEfectivo && !origenEsEfectivo) {
    throw errorValidacion('Una de las dos cuentas debe ser de efectivo', {
      toAccountId: 'Elige una cuenta de efectivo',
    });
  }
  const esRetiro = destinoEsEfectivo;
  const cuentaComision = esRetiro ? datos.fromAccountId : datos.toAccountId;

  // better-sqlite3 es síncrono y de una sola conexión: lo creado dentro del callback queda en la
  // misma transacción y se revierte si algo lanza un error.
  return db.transaction(() => {
    const transferencia = crearMovimiento(db, {
      type: 'transfer',
      amountCents: datos.amountCents,
      accountId: datos.fromAccountId,
      toAccountId: datos.toAccountId,
      categoryId: null,
      date: datos.date,
      description: esRetiro ? 'Retiro de efectivo' : 'Depósito de efectivo',
      notes: datos.notes,
    });

    let comision: ReturnType<typeof obtenerMovimiento> | null = null;
    if (datos.feeCents > 0) {
      const categoriaId =
        categoriaPorNombre(db, 'expense', 'Comisiones bancarias') ?? categoriaPorNombre(db, 'expense', 'Otros gastos');
      if (!categoriaId) throw errorValidacion('No existe la categoría "Comisiones bancarias"');
      comision = crearMovimiento(db, {
        type: 'expense',
        amountCents: datos.feeCents,
        accountId: cuentaComision,
        categoryId: categoriaId,
        date: datos.date,
        description: esRetiro ? 'Comisión por retiro' : 'Comisión por depósito',
      });
    }
    return { transfer: transferencia, fee: comision };
  });
}

/**
 * Sugiere la categoría usada con más frecuencia para descripciones parecidas en el último año.
 *
 * @returns El id de la categoría o null si no hay historial.
 */
export function sugerirCategoria(db: Db, texto: string, tipo: 'income' | 'expense') {
  const fila = db
    .select({ categoryId: transactions.categoryId, usos: sql<number>`count(*)`.as('usos') })
    .from(transactions)
    .where(
      and(
        isNull(transactions.deletedAt),
        eq(transactions.type, tipo),
        eq(transactions.source, 'manual'),
        like(transactions.description, `%${texto.replace(/[%_]/g, '')}%`),
        gte(transactions.date, sql`date('now', '-365 days')`),
      ),
    )
    .groupBy(transactions.categoryId)
    .orderBy(desc(sql`usos`))
    .limit(1)
    .get();
  return fila?.categoryId ?? null;
}
