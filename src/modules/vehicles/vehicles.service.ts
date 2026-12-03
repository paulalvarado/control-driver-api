/**
 * Servicio de vehículo y combustible de cada usuario: vehículo activo, repostajes (cada uno es un gasto en
 * "Gasolina"), rendimiento real, costo por km y nivel estimado del tanque.
 *
 * La ganancia neta usa lo que realmente se pagó en gasolina (el gasto del repostaje). El costo
 * de gasolina de cada viaje o jornada es una ESTIMACIÓN informativa (distancia × costo por km)
 * y no se registra como gasto, para no contar dos veces el combustible (decisión D-023).
 */
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { refuels, vehicles } from '../../db/schema/index.js';
import { fechaDeInstante } from '../../lib/dates.js';
import { conflicto, errorValidacion, noEncontrado } from '../../lib/errors.js';
import {
  ciclosDeRendimiento,
  costoDeDistancia,
  ML_POR_GALON,
  mlAGalones,
  mPorLAKmPorGalon,
  nivelDelTanque,
  precioPorLitro,
  rendimientoVigente,
  volumenComprado,
} from '../../lib/fuel.js';
import { categoriaPorNombre } from '../categories/categories.service.js';
import { crearMovimiento, eliminarMovimientoDeSistema } from '../transactions/transactions.service.js';
import { distanciaGpsEntre } from '../work/locations.service.js';
import type { DatosRepostaje, DatosVehiculo } from './vehicles.schemas.js';

/** Vehículo activo del usuario o null si todavía no se configuró. */
export function vehiculoActivo(db: Db, uid: number) {
  return (
    db
      .select()
      .from(vehicles)
      .where(and(eq(vehicles.userId, uid), eq(vehicles.active, true)))
      .orderBy(desc(vehicles.id))
      .get() ?? null
  );
}

/** Vehículo activo o error 409 (hace falta para repostar). */
function exigirVehiculo(db: Db, uid: number) {
  const vehiculo = vehiculoActivo(db, uid);
  if (!vehiculo) throw conflicto('Primero registra tu vehículo');
  return vehiculo;
}

/** Crea el vehículo (si no hay) o actualiza el activo. */
export function guardarVehiculo(db: Db, uid: number, datos: DatosVehiculo) {
  const actual = vehiculoActivo(db, uid);
  if (actual) {
    db.update(vehicles).set(datos).where(eq(vehicles.id, actual.id)).run();
  } else {
    db.insert(vehicles)
      .values({ ...datos, userId: uid, active: true })
      .run();
  }
  return vehiculoActivo(db, uid);
}

/** Ajuste manual del nivel del tanque ("tengo medio tanque"). */
export function ajustarNivel(db: Db, uid: number, nivelMl: number) {
  const vehiculo = exigirVehiculo(db, uid);
  if (nivelMl > vehiculo.tankCapacityMl) throw errorValidacion('El nivel supera la capacidad del tanque');
  db.update(vehicles)
    .set({ fuelLevelMl: nivelMl, fuelLevelSetAt: new Date().toISOString() })
    .where(eq(vehicles.id, vehiculo.id))
    .run();
}

/** Repostajes vigentes, del más reciente al más antiguo. */
export function listarRepostajes(db: Db, uid: number, limite = 50) {
  return db
    .select()
    .from(refuels)
    .where(and(eq(refuels.userId, uid), isNull(refuels.deletedAt)))
    .orderBy(desc(refuels.filledAt))
    .limit(limite)
    .all();
}

/**
 * Registra un repostaje y su gasto en "Gasolina" (idempotente por `clientId`).
 */
export function registrarRepostaje(db: Db, uid: number, datos: DatosRepostaje) {
  const existente = db
    .select()
    .from(refuels)
    .where(and(eq(refuels.userId, uid), eq(refuels.clientId, datos.clientId)))
    .get();
  if (existente) return existente;

  const vehiculo = exigirVehiculo(db, uid);
  const categoriaId = categoriaPorNombre(db, uid, 'expense', 'Gasolina');
  if (!categoriaId) throw errorValidacion('No existe la categoría "Gasolina"');
  const filledAt = datos.filledAt ?? new Date().toISOString();
  const volumen = datos.volumeMl ?? volumenComprado(datos.amountCents, datos.pricePerGallonCents);

  return db.transaction(() => {
    const gasto = crearMovimiento(
      db,
      uid,
      {
        type: 'expense',
        amountCents: datos.amountCents,
        accountId: datos.accountId,
        categoryId: categoriaId,
        date: fechaDeInstante(filledAt),
        description: `Gasolina · ${mlAGalones(volumen).toFixed(2)} gal${datos.fullTank ? ' (lleno)' : ''}`,
        notes: datos.station ?? null,
      },
      'refuel',
    );
    return db
      .insert(refuels)
      .values({
        userId: uid,
        clientId: datos.clientId,
        vehicleId: vehiculo.id,
        transactionId: gasto.id,
        filledAt,
        amountCents: datos.amountCents,
        pricePerGallonCents: datos.pricePerGallonCents,
        volumeMl: volumen,
        fullTank: datos.fullTank,
        odometerM: datos.odometerM ?? null,
        station: datos.station ?? null,
        latE7: datos.latE7 ?? null,
        lngE7: datos.lngE7 ?? null,
      })
      .returning()
      .get();
  });
}

/** Elimina (lógico) un repostaje y su gasto. */
export function eliminarRepostaje(db: Db, uid: number, id: number) {
  const repostaje = db
    .select()
    .from(refuels)
    .where(and(eq(refuels.id, id), eq(refuels.userId, uid), isNull(refuels.deletedAt)))
    .get();
  if (!repostaje) throw noEncontrado('El repostaje no existe');
  db.transaction(() => {
    if (repostaje.transactionId) eliminarMovimientoDeSistema(db, uid, repostaje.transactionId);
    db.update(refuels).set({ deletedAt: new Date().toISOString() }).where(eq(refuels.id, id)).run();
  });
}

/**
 * Parámetros vigentes de consumo: rendimiento (real o estimado) y precio por litro. Los usan
 * los viajes y jornadas para estimar su costo de gasolina.
 */
export function parametrosDeConsumo(db: Db, uid: number) {
  const vehiculo = vehiculoActivo(db, uid);
  const lista = db
    .select()
    .from(refuels)
    .where(and(eq(refuels.userId, uid), isNull(refuels.deletedAt)))
    .orderBy(asc(refuels.filledAt))
    .all();
  const ciclos = ciclosDeRendimiento(lista, (desde, hasta) => distanciaGpsEntre(db, uid, desde, hasta));
  const rendimiento = rendimientoVigente(ciclos, vehiculo?.estimatedMPerL ?? 0);
  return { vehiculo, repostajes: lista, ciclos, rendimiento, centavosPorLitro: precioPorLitro(lista) };
}

/** Costo estimado de gasolina para una distancia, con los parámetros vigentes. */
export function costoEstimado(db: Db, uid: number, distanciaM: number) {
  const p = parametrosDeConsumo(db, uid);
  return costoDeDistancia(distanciaM, p.rendimiento.mPorL, p.centavosPorLitro);
}

/**
 * Estado completo de combustible para la pantalla de Gasolina y el dashboard.
 */
export function estadoCombustible(db: Db, uid: number) {
  const p = parametrosDeConsumo(db, uid);
  const v = p.vehiculo;
  const ahora = new Date().toISOString();
  const nivelMl = v
    ? nivelDelTanque({
        capacidadMl: v.tankCapacityMl,
        repostajes: p.repostajes,
        ajusteManual: v.fuelLevelMl !== null && v.fuelLevelSetAt ? { ml: v.fuelLevelMl, en: v.fuelLevelSetAt } : null,
        mPorL: p.rendimiento.mPorL,
        distanciaDesde: (instante) => distanciaGpsEntre(db, uid, instante, ahora),
      })
    : null;

  const costoPorKm = costoDeDistancia(1000, p.rendimiento.mPorL, p.centavosPorLitro);
  return {
    vehicle: v,
    efficiency: {
      mPerL: p.rendimiento.mPorL,
      kmPerGallon: Number(mPorLAKmPorGalon(p.rendimiento.mPorL).toFixed(1)),
      measured: p.rendimiento.medido,
      cycles: p.ciclos.slice(-6).map((c) => ({ ...c, kmPerGallon: Number(mPorLAKmPorGalon(c.mPorL).toFixed(1)) })),
    },
    pricePerGallonCents: Math.round((p.centavosPorLitro * ML_POR_GALON) / 1000),
    costPerKmCents: costoPorKm,
    tank: v
      ? {
          capacityMl: v.tankCapacityMl,
          levelMl: nivelMl,
          percent: nivelMl === null ? null : Math.round((nivelMl / v.tankCapacityMl) * 100),
          rangeKm: nivelMl === null ? null : Math.round((nivelMl / 1000) * (p.rendimiento.mPorL / 1000)),
        }
      : null,
    refuels: listarRepostajes(db, uid, 20),
  };
}
