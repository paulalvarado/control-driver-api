/**
 * Servicio de categorías de ingresos y gastos de cada usuario (todo se filtra por `uid`). Las categorías de sistema (ajustes, pagos de
 * deudas) no se pueden editar ni eliminar porque otros módulos dependen de ellas.
 */
import { and, asc, eq, getTableColumns, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { categories, transactions } from '../../db/schema/index.js';
import { conflicto, errorValidacion, noEncontrado, prohibido } from '../../lib/errors.js';
import type { DatosActualizarCategoria, DatosCrearCategoria } from './categories.schemas.js';

/** Cantidad de movimientos vigentes por categoría (para mostrar uso y decidir si se puede borrar). */
const sqlUsos =
  sql<number>`(SELECT COUNT(*) FROM transactions t WHERE t.category_id = categories.id AND t.deleted_at IS NULL)`.mapWith(
    Number,
  );

/**
 * Lista categorías, opcionalmente filtradas por tipo. Las de sistema van al final.
 */
export function listarCategorias(
  db: Db,
  uid: number,
  { kind, archived }: { kind?: 'income' | 'expense'; archived?: boolean },
) {
  const filtros = [
    eq(categories.userId, uid),
    kind ? eq(categories.kind, kind) : undefined,
    archived ? undefined : eq(categories.archived, false),
  ];
  return db
    .select({ ...getTableColumns(categories), transactionCount: sqlUsos })
    .from(categories)
    .where(and(...filtros))
    .orderBy(asc(categories.isSystem), asc(categories.name))
    .all();
}

/** Devuelve una categoría del usuario o lanza 404 (también si es de otro usuario). */
export function obtenerCategoria(db: Db, uid: number, id: number) {
  const categoria = db
    .select()
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.userId, uid)))
    .get();
  if (!categoria) throw noEncontrado('La categoría no existe');
  return categoria;
}

/**
 * Valida que la categoría padre exista, sea del mismo tipo y no sea a su vez subcategoría
 * (solo se permite un nivel).
 */
function validarPadre(db: Db, uid: number, parentId: number | null | undefined, kind: string, idPropio?: number) {
  if (!parentId) return;
  if (parentId === idPropio) throw errorValidacion('Una categoría no puede ser su propia madre');
  const padre = obtenerCategoria(db, uid, parentId);
  if (padre.kind !== kind) throw errorValidacion('La categoría madre debe ser del mismo tipo');
  if (padre.parentId) throw errorValidacion('Solo se permite un nivel de subcategorías');
}

/** Lanza 409 si ya existe otra categoría del mismo tipo con ese nombre. */
function validarNombreUnico(db: Db, uid: number, kind: string, name: string, idPropio?: number) {
  const existente = db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.userId, uid),
        eq(categories.kind, kind as 'income'),
        sql`lower(${categories.name}) = lower(${name})`,
      ),
    )
    .get();
  if (existente && existente.id !== idPropio) throw conflicto(`Ya existe una categoría llamada "${name}"`);
}

/** Crea una categoría. */
export function crearCategoria(db: Db, uid: number, datos: DatosCrearCategoria) {
  validarNombreUnico(db, uid, datos.kind, datos.name);
  validarPadre(db, uid, datos.parentId, datos.kind);
  return db
    .insert(categories)
    .values({ ...datos, userId: uid })
    .returning()
    .get();
}

/**
 * Edita o archiva una categoría.
 *
 * @throws 403 si es una categoría de sistema.
 */
export function actualizarCategoria(db: Db, uid: number, id: number, datos: DatosActualizarCategoria) {
  const actual = obtenerCategoria(db, uid, id);
  if (actual.isSystem) throw prohibido('Las categorías de sistema no se pueden modificar');
  if (datos.name) validarNombreUnico(db, uid, actual.kind, datos.name, id);
  if (datos.parentId !== undefined) validarPadre(db, uid, datos.parentId, actual.kind, id);
  return db.update(categories).set(datos).where(eq(categories.id, id)).returning().get();
}

/**
 * Elimina una categoría. Si tiene movimientos, exige `reassignTo` (categoría del mismo tipo a la
 * que se mueven) para no dejar movimientos sin categoría.
 */
export function eliminarCategoria(db: Db, uid: number, id: number, reasignarA?: number) {
  const actual = obtenerCategoria(db, uid, id);
  if (actual.isSystem) throw prohibido('Las categorías de sistema no se pueden eliminar');

  const usos = db.select({ n: sql<number>`count(*)` }).from(transactions).where(eq(transactions.categoryId, id)).get();

  const tieneMovimientos = (usos?.n ?? 0) > 0;
  if (tieneMovimientos) {
    if (!reasignarA) throw conflicto('La categoría tiene movimientos: elige a qué categoría moverlos');
    const destino = obtenerCategoria(db, uid, reasignarA);
    if (destino.kind !== actual.kind || destino.id === id) throw errorValidacion('Categoría destino inválida');
  }

  // Mover movimientos y borrar en una sola transacción: o se hacen ambas cosas o ninguna.
  db.transaction((tx) => {
    if (tieneMovimientos && reasignarA) {
      tx.update(transactions).set({ categoryId: reasignarA }).where(eq(transactions.categoryId, id)).run();
    }
    tx.delete(categories).where(eq(categories.id, id)).run();
  });
}

/**
 * Busca la categoría de sistema de un tipo por nombre (p. ej. "Pago de deudas").
 */
export function categoriaDeSistema(db: Db, uid: number, kind: 'income' | 'expense', nombre: string) {
  return db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.userId, uid),
        eq(categories.kind, kind),
        eq(categories.name, nombre),
        eq(categories.isSystem, true),
      ),
    )
    .get()?.id;
}

/**
 * Id de una categoría (de sistema o no) por tipo y nombre exacto, p. ej. las sembradas
 * "Comisiones bancarias" u "Otros gastos". Devuelve undefined si no existe.
 */
export function categoriaPorNombre(db: Db, uid: number, kind: 'income' | 'expense', nombre: string) {
  return db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.userId, uid), eq(categories.kind, kind), eq(categories.name, nombre)))
    .get()?.id;
}
