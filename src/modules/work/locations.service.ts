/**
 * Consultas de puntos GPS de cada usuario: puntos de una jornada o viaje, distancia recorrida entre dos
 * instantes y purga de puntos antiguos. Solo lectura y borrado; la ingesta (que recalcula
 * jornadas y viajes) vive en work.service.ts.
 */
import { and, asc, between, desc, eq, lt } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { locationPoints } from '../../db/schema/index.js';
import { distanciaRecorrido, filtrarRecorrido } from '../../lib/geo.js';

/** Columnas necesarias para medir y dibujar recorridos. */
const columnasPunto = {
  latE7: locationPoints.latE7,
  lngE7: locationPoints.lngE7,
  accuracyM: locationPoints.accuracyM,
  recordedAt: locationPoints.recordedAt,
  shiftClientId: locationPoints.shiftClientId,
};

/** Puntos de una jornada, en orden. */
export function puntosDeJornada(db: Db, uid: number, shiftClientId: string) {
  return db
    .select(columnasPunto)
    .from(locationPoints)
    .where(and(eq(locationPoints.userId, uid), eq(locationPoints.shiftClientId, shiftClientId)))
    .orderBy(asc(locationPoints.recordedAt))
    .all();
}

/** Puntos de un viaje, en orden. */
export function puntosDeViaje(db: Db, uid: number, tripClientId: string) {
  return db
    .select(columnasPunto)
    .from(locationPoints)
    .where(and(eq(locationPoints.userId, uid), eq(locationPoints.tripClientId, tripClientId)))
    .orderBy(asc(locationPoints.recordedAt))
    .all();
}

/**
 * Distancia recorrida (m) según el GPS entre dos instantes, sumando cada jornada por separado
 * (no se une el último punto de una jornada con el primero de la siguiente).
 */
export function distanciaGpsEntre(db: Db, uid: number, desde: string, hasta: string): number {
  const puntos = db
    .select(columnasPunto)
    .from(locationPoints)
    .where(and(eq(locationPoints.userId, uid), between(locationPoints.recordedAt, desde, hasta)))
    .orderBy(asc(locationPoints.recordedAt))
    .all();
  const porJornada = new Map<string, typeof puntos>();
  for (const p of puntos) {
    const lista = porJornada.get(p.shiftClientId) ?? [];
    lista.push(p);
    porJornada.set(p.shiftClientId, lista);
  }
  let total = 0;
  for (const lista of porJornada.values()) total += distanciaRecorrido(filtrarRecorrido(lista));
  return total;
}

/** Último punto registrado del usuario (para el mapa en vivo). */
export function ultimoPunto(db: Db, uid: number, shiftClientId?: string) {
  return (
    db
      .select()
      .from(locationPoints)
      .where(
        and(
          eq(locationPoints.userId, uid),
          shiftClientId ? eq(locationPoints.shiftClientId, shiftClientId) : undefined,
        ),
      )
      .orderBy(desc(locationPoints.recordedAt))
      .limit(1)
      .get() ?? null
  );
}

/**
 * Borra los puntos crudos anteriores a `dias` días, de todos los usuarios (la retención es la
 * misma para todos). Los recorridos simplificados de jornadas y
 * viajes se conservan.
 *
 * @returns Cantidad de puntos borrados.
 */
export function purgarPuntos(db: Db, dias: number): number {
  const limite = new Date(Date.now() - dias * 86_400_000).toISOString();
  return db.delete(locationPoints).where(lt(locationPoints.recordedAt, limite)).run().changes;
}
