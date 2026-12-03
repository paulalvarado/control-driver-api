/**
 * Servicio del modo trabajo: jornadas, viajes e ingesta de puntos GPS de cada usuario. Los
 * `clientId` son únicos por usuario: toda búsqueda por clientId se filtra también por `uid`.
 *
 * Reglas (docs/03-arquitectura.md y docs/04-rastreo-en-tiempo-real.md):
 * - El GPS solo corre durante una jornada (modo trabajo encendido). Solo hay una jornada activa.
 * - Jornadas, viajes y puntos se identifican por `clientId` (UUID del teléfono): todas las
 *   operaciones son idempotentes y los puntos pueden llegar tarde o desordenados.
 * - Al llegar puntos se recalcula la distancia de la jornada y de los viajes afectados.
 * - Al terminar un viaje se crean sus movimientos: el ingreso (tarifa) y, si hay, la comisión de
 *   inDriver como gasto de trabajo desde la billetera de la plataforma.
 * - El costo de gasolina de viajes y jornadas es una estimación (no es un gasto: D-023).
 */
import { and, asc, desc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { accounts, locationPoints, shifts, type Trip, trips } from '../../db/schema/index.js';
import { fechaDeInstante } from '../../lib/dates.js';
import { conflicto, errorValidacion, noEncontrado } from '../../lib/errors.js';
import { codificarPolyline, distanciaRecorrido, filtrarRecorrido, simplificar } from '../../lib/geo.js';
import { publicar } from '../../lib/live.js';
import { exigirCuentaActiva } from '../accounts/accounts.service.js';
import { categoriaPorNombre } from '../categories/categories.service.js';
import { leerAjuste } from '../settings/settings.service.js';
import { crearMovimiento, eliminarMovimientoDeSistema } from '../transactions/transactions.service.js';
import { costoEstimado, vehiculoActivo } from '../vehicles/vehicles.service.js';
import { puntosDeJornada, puntosDeViaje, ultimoPunto } from './locations.service.js';
import type {
  DatosActualizarViaje,
  DatosIniciarJornada,
  DatosIniciarViaje,
  DatosPunto,
  DatosTerminarViaje,
  DatosViajeManual,
} from './work.schemas.js';

// ---------------------------------------------------------------------------------------------
// Jornadas
// ---------------------------------------------------------------------------------------------

/** Jornada activa (sin `endedAt`) o null. */
export function jornadaActiva(db: Db, uid: number) {
  return (
    db
      .select()
      .from(shifts)
      .where(and(eq(shifts.userId, uid), isNull(shifts.endedAt)))
      .orderBy(desc(shifts.startedAt))
      .get() ?? null
  );
}

/** Jornada por clientId o 404. */
function obtenerJornada(db: Db, uid: number, clientId: string) {
  const jornada = db
    .select()
    .from(shifts)
    .where(and(eq(shifts.userId, uid), eq(shifts.clientId, clientId)))
    .get();
  if (!jornada) throw noEncontrado('La jornada no existe');
  return jornada;
}

/**
 * Recalcula la distancia de una jornada desde sus puntos. Si ya terminó, guarda además el
 * recorrido simplificado.
 */
export function recalcularJornada(db: Db, uid: number, clientId: string) {
  const jornada = obtenerJornada(db, uid, clientId);
  const recorrido = filtrarRecorrido(puntosDeJornada(db, uid, clientId));
  const distanceM = distanciaRecorrido(recorrido);
  const routePolyline = jornada.endedAt ? codificarPolyline(simplificar(recorrido)) : jornada.routePolyline;
  db.update(shifts).set({ distanceM, routePolyline }).where(eq(shifts.id, jornada.id)).run();
  return { ...jornada, distanceM, routePolyline };
}

/**
 * Inicia el modo trabajo. Idempotente por clientId. Si quedó otra jornada abierta (p. ej. el
 * teléfono se apagó), se cierra en el instante de su último punto.
 */
export function iniciarJornada(db: Db, uid: number, datos: DatosIniciarJornada) {
  const existente = db
    .select()
    .from(shifts)
    .where(and(eq(shifts.userId, uid), eq(shifts.clientId, datos.clientId)))
    .get();
  if (existente) return existente;

  const abierta = jornadaActiva(db, uid);
  if (abierta) {
    const ultimo = ultimoPunto(db, uid, abierta.clientId);
    terminarJornada(db, uid, abierta.clientId, ultimo?.recordedAt ?? datos.startedAt);
  }

  const creada = db
    .insert(shifts)
    .values({
      userId: uid,
      clientId: datos.clientId,
      startedAt: datos.startedAt,
      vehicleId: vehiculoActivo(db, uid)?.id ?? null,
    })
    .returning()
    .get();
  publicar(uid, { tipo: 'shift', datos: { clientId: creada.clientId, estado: 'started', distanceM: 0 } });
  return creada;
}

/**
 * Termina el modo trabajo: cancela los viajes que hayan quedado abiertos y guarda distancia y
 * recorrido. Idempotente.
 */
export function terminarJornada(db: Db, uid: number, clientId: string, endedAt: string) {
  const jornada = obtenerJornada(db, uid, clientId);
  if (!jornada.endedAt) {
    db.update(trips)
      .set({ status: 'cancelled', endedAt })
      .where(and(eq(trips.userId, uid), eq(trips.shiftClientId, clientId), eq(trips.status, 'active')))
      .run();
    db.update(shifts).set({ endedAt }).where(eq(shifts.id, jornada.id)).run();
  }
  const final = recalcularJornada(db, uid, clientId);
  publicar(uid, { tipo: 'shift', datos: { clientId, estado: 'ended', distanceM: final.distanceM } });
  return final;
}

/**
 * Resumen de una jornada: distancia total, con pasajero y en vacío, duración, viajes, tarifas,
 * comisiones, gasolina estimada y ganancia estimada por hora.
 */
export function resumenJornada(db: Db, uid: number, clientId: string) {
  const jornada = obtenerJornada(db, uid, clientId);
  const viajes = db
    .select()
    .from(trips)
    .where(and(eq(trips.userId, uid), eq(trips.shiftClientId, clientId), isNull(trips.deletedAt)))
    .orderBy(asc(trips.startedAt))
    .all();
  const completados = viajes.filter((v) => v.status === 'completed');
  const fin = jornada.endedAt ?? new Date().toISOString();
  const minutos = Math.max(0, Math.round((Date.parse(fin) - Date.parse(jornada.startedAt)) / 60_000));
  const conPasajeroM = completados.reduce((s, v) => s + v.distanceM, 0);
  const tarifas = completados.reduce((s, v) => s + v.fareCents, 0);
  const comisiones = completados.reduce((s, v) => s + v.commissionCents, 0);
  const gasolina = costoEstimado(db, uid, jornada.distanceM);
  const ganancia = tarifas - comisiones - gasolina;

  return {
    ...jornada,
    active: !jornada.endedAt,
    durationMin: minutos,
    tripsCount: completados.length,
    tripsDistanceM: conPasajeroM,
    emptyDistanceM: Math.max(0, jornada.distanceM - conPasajeroM),
    faresCents: tarifas,
    commissionsCents: comisiones,
    fuelCostCents: gasolina,
    estimatedProfitCents: ganancia,
    profitPerHourCents: minutos >= 1 ? Math.round((ganancia * 60) / minutos) : 0,
    trips: viajes,
  };
}

/** Jornadas recientes con su resumen (sin la lista de viajes). */
export function listarJornadas(
  db: Db,
  uid: number,
  { desde, hasta, limite = 30 }: { desde?: string; hasta?: string; limite?: number },
) {
  const filas = db
    .select({ clientId: shifts.clientId })
    .from(shifts)
    .where(
      and(
        eq(shifts.userId, uid),
        desde ? gte(shifts.startedAt, desde) : undefined,
        hasta ? lte(shifts.startedAt, `${hasta}T23:59:59.999Z`) : undefined,
      ),
    )
    .orderBy(desc(shifts.startedAt))
    .limit(limite)
    .all();
  return filas.map((f) => {
    const { trips: _viajes, ...resumen } = resumenJornada(db, uid, f.clientId);
    return resumen;
  });
}

// ---------------------------------------------------------------------------------------------
// Viajes
// ---------------------------------------------------------------------------------------------

/** Viaje por clientId o 404. */
function obtenerViajePorClientId(db: Db, uid: number, clientId: string) {
  const viaje = db
    .select()
    .from(trips)
    .where(and(eq(trips.userId, uid), eq(trips.clientId, clientId)))
    .get();
  if (!viaje) throw noEncontrado('El viaje no existe');
  return viaje;
}

/** Viaje vigente por id o 404. */
function obtenerViaje(db: Db, uid: number, id: number) {
  const viaje = db
    .select()
    .from(trips)
    .where(and(eq(trips.id, id), eq(trips.userId, uid), isNull(trips.deletedAt)))
    .get();
  if (!viaje) throw noEncontrado('El viaje no existe');
  return viaje;
}

/** Viaje activo (con pasajero ahora mismo) o null. */
export function viajeActivo(db: Db, uid: number) {
  return (
    db
      .select()
      .from(trips)
      .where(and(eq(trips.userId, uid), eq(trips.status, 'active'), isNull(trips.deletedAt)))
      .orderBy(desc(trips.startedAt))
      .get() ?? null
  );
}

/**
 * Recalcula distancia, recorrido, origen, destino y gasolina estimada de un viaje con GPS
 * (los puntos pueden llegar después de terminado, si no había señal).
 */
export function recalcularViaje(db: Db, uid: number, clientId: string) {
  const viaje = obtenerViajePorClientId(db, uid, clientId);
  if (viaje.entryMode !== 'tracked') return viaje;
  const crudos = puntosDeViaje(db, uid, clientId);
  const recorrido = filtrarRecorrido(crudos);
  const distanceM = distanciaRecorrido(recorrido);
  const primero = crudos[0];
  const ultimo = crudos.at(-1);
  const cambios = {
    distanceM,
    fuelCostCents: costoEstimado(db, uid, distanceM),
    routePolyline: recorrido.length > 1 ? codificarPolyline(simplificar(recorrido)) : null,
    originLatE7: primero?.latE7 ?? null,
    originLngE7: primero?.lngE7 ?? null,
    destinationLatE7: viaje.status === 'active' ? null : (ultimo?.latE7 ?? null),
    destinationLngE7: viaje.status === 'active' ? null : (ultimo?.lngE7 ?? null),
  };
  db.update(trips).set(cambios).where(eq(trips.id, viaje.id)).run();
  return { ...viaje, ...cambios };
}

/** Inicia un viaje con pasajero dentro de la jornada. Idempotente. */
export function iniciarViaje(db: Db, uid: number, datos: DatosIniciarViaje) {
  const existente = db
    .select()
    .from(trips)
    .where(and(eq(trips.userId, uid), eq(trips.clientId, datos.clientId)))
    .get();
  if (existente) return existente;
  const jornada = obtenerJornada(db, uid, datos.shiftClientId);
  if (jornada.endedAt) throw conflicto('La jornada ya terminó');

  const creado = db
    .insert(trips)
    .values({
      userId: uid,
      clientId: datos.clientId,
      shiftClientId: datos.shiftClientId,
      platform: datos.platform,
      startedAt: datos.startedAt,
      date: fechaDeInstante(datos.startedAt),
      entryMode: 'tracked',
      status: 'active',
    })
    .returning()
    .get();
  publicar(uid, { tipo: 'trip', datos: { clientId: creado.clientId, estado: 'started' } });
  return creado;
}

/** Cuenta de cobro: la elegida o la primera activa del tipo que corresponde a la forma de pago. */
function cuentaDeCobro(db: Db, uid: number, metodo: 'cash' | 'transfer', elegida?: number | null) {
  if (elegida) {
    exigirCuentaActiva(db, uid, elegida);
    return elegida;
  }
  const activas = db
    .select()
    .from(accounts)
    .where(and(eq(accounts.userId, uid), eq(accounts.archived, false)))
    .orderBy(asc(accounts.sortOrder))
    .all();
  const preferidas = metodo === 'cash' ? ['cash'] : ['bank', 'wallet', 'cash'];
  for (const tipo of preferidas) {
    const cuenta = activas.find((a) => a.type === tipo);
    if (cuenta) return cuenta.id;
  }
  const cualquiera = activas.find((a) => a.type !== 'platform_wallet') ?? activas[0];
  if (!cualquiera) throw conflicto('Crea una cuenta para registrar el cobro');
  return cualquiera.id;
}

/** Comisión sugerida: tarifa × % configurado (solo en inDriver). */
export function comisionSugerida(db: Db, uid: number, tarifaCentavos: number, plataforma: Trip['platform']) {
  if (plataforma !== 'indriver') return 0;
  return Math.round((tarifaCentavos * leerAjuste<number>(db, uid, 'default_commission_bp')) / 10_000);
}

/**
 * Crea los movimientos de un viaje: ingreso por la tarifa y, si hay comisión, el gasto
 * "Comisión inDriver" desde la billetera de la plataforma (o desde la cuenta de cobro si no hay
 * billetera).
 */
function crearMovimientosDeViaje(
  db: Db,
  uid: number,
  viaje: Pick<Trip, 'platform' | 'date' | 'fareCents' | 'commissionCents' | 'paymentMethod'>,
  cuentaElegida?: number | null,
) {
  let ingresoId: number | null = null;
  let comisionId: number | null = null;
  const cuentaCobro = cuentaDeCobro(db, uid, viaje.paymentMethod, cuentaElegida);

  if (viaje.fareCents > 0) {
    const categoria =
      categoriaPorNombre(
        db,
        uid,
        'income',
        viaje.platform === 'indriver' ? 'Viajes inDriver' : 'Viajes particulares',
      ) ?? categoriaPorNombre(db, uid, 'income', 'Viajes inDriver');
    if (!categoria) throw errorValidacion('No existe la categoría de ingresos por viajes');
    ingresoId = crearMovimiento(
      db,
      uid,
      {
        type: 'income',
        amountCents: viaje.fareCents,
        accountId: cuentaCobro,
        categoryId: categoria,
        date: viaje.date,
        description: viaje.platform === 'indriver' ? 'Viaje inDriver' : 'Viaje',
      },
      'trip',
    ).id;
  }

  if (viaje.commissionCents > 0) {
    const categoria = categoriaPorNombre(db, uid, 'expense', 'Comisión inDriver');
    if (!categoria) throw errorValidacion('No existe la categoría "Comisión inDriver"');
    const billetera = db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, uid), eq(accounts.type, 'platform_wallet'), eq(accounts.archived, false)))
      .get();
    comisionId = crearMovimiento(
      db,
      uid,
      {
        type: 'expense',
        amountCents: viaje.commissionCents,
        accountId: billetera?.id ?? cuentaCobro,
        categoryId: categoria,
        date: viaje.date,
        description: 'Comisión del viaje',
      },
      'trip',
    ).id;
  }
  return { incomeTransactionId: ingresoId, commissionTransactionId: comisionId };
}

/** Anula los movimientos de un viaje. */
function anularMovimientosDeViaje(db: Db, uid: number, viaje: Trip) {
  if (viaje.incomeTransactionId) eliminarMovimientoDeSistema(db, uid, viaje.incomeTransactionId);
  if (viaje.commissionTransactionId) eliminarMovimientoDeSistema(db, uid, viaje.commissionTransactionId);
}

/**
 * Termina un viaje: registra la tarifa, la forma de pago y la comisión, y crea los movimientos.
 * Idempotente: si ya estaba completado, lo devuelve tal cual.
 */
export function terminarViaje(db: Db, uid: number, clientId: string, datos: DatosTerminarViaje) {
  const viaje = obtenerViajePorClientId(db, uid, clientId);
  if (viaje.status === 'completed') return viaje;
  if (viaje.status === 'cancelled') throw conflicto('El viaje fue cancelado');

  const plataforma = datos.platform ?? viaje.platform;
  const comision = datos.commissionCents ?? comisionSugerida(db, uid, datos.fareCents, plataforma);
  const date = fechaDeInstante(datos.endedAt);

  return db.transaction(() => {
    const movimientos = crearMovimientosDeViaje(
      db,
      uid,
      {
        platform: plataforma,
        date,
        fareCents: datos.fareCents,
        commissionCents: comision,
        paymentMethod: datos.paymentMethod,
      },
      datos.accountId,
    );
    db.update(trips)
      .set({
        status: 'completed',
        endedAt: datos.endedAt,
        date,
        platform: plataforma,
        fareCents: datos.fareCents,
        paymentMethod: datos.paymentMethod,
        commissionCents: comision,
        notes: datos.notes ?? null,
        ...movimientos,
      })
      .where(eq(trips.id, viaje.id))
      .run();
    const final = recalcularViaje(db, uid, clientId);
    publicar(uid, { tipo: 'trip', datos: { clientId, estado: 'completed' } });
    return final;
  });
}

/** Cancela un viaje activo (el pasajero no llegó, se canceló en inDriver…). */
export function cancelarViaje(db: Db, uid: number, clientId: string) {
  const viaje = obtenerViajePorClientId(db, uid, clientId);
  if (viaje.status === 'completed') throw conflicto('El viaje ya se completó');
  db.update(trips)
    .set({ status: 'cancelled', endedAt: viaje.endedAt ?? new Date().toISOString() })
    .where(eq(trips.id, viaje.id))
    .run();
  publicar(uid, { tipo: 'trip', datos: { clientId, estado: 'cancelled' } });
  return { ...viaje, status: 'cancelled' as const };
}

/** Registra un viaje a mano (sin GPS), p. ej. si se olvidó iniciarlo. Idempotente. */
export function registrarViajeManual(db: Db, uid: number, datos: DatosViajeManual) {
  const existente = db
    .select()
    .from(trips)
    .where(and(eq(trips.userId, uid), eq(trips.clientId, datos.clientId)))
    .get();
  if (existente) return existente;
  const comision = datos.commissionCents ?? comisionSugerida(db, uid, datos.fareCents, datos.platform);
  const instante = `${datos.date}T12:00:00.000Z`;

  return db.transaction(() => {
    const movimientos = crearMovimientosDeViaje(db, uid, { ...datos, commissionCents: comision }, datos.accountId);
    return db
      .insert(trips)
      .values({
        userId: uid,
        clientId: datos.clientId,
        shiftClientId: jornadaActiva(db, uid)?.clientId ?? null,
        platform: datos.platform,
        status: 'completed',
        entryMode: 'manual',
        startedAt: instante,
        endedAt: instante,
        date: datos.date,
        distanceM: datos.distanceM ?? 0,
        fuelCostCents: datos.distanceM ? costoEstimado(db, uid, datos.distanceM) : 0,
        fareCents: datos.fareCents,
        paymentMethod: datos.paymentMethod,
        commissionCents: comision,
        notes: datos.notes ?? null,
        ...movimientos,
      })
      .returning()
      .get();
  });
}

/**
 * Corrige un viaje completado (tarifa, forma de pago, comisión, plataforma o notas) y rehace
 * sus movimientos.
 */
export function actualizarViaje(db: Db, uid: number, id: number, cambios: DatosActualizarViaje) {
  const viaje = obtenerViaje(db, uid, id);
  if (viaje.status !== 'completed') throw conflicto('Solo se corrigen viajes completados');
  const nuevo = {
    platform: cambios.platform ?? viaje.platform,
    paymentMethod: cambios.paymentMethod ?? viaje.paymentMethod,
    fareCents: cambios.fareCents ?? viaje.fareCents,
    commissionCents: cambios.commissionCents ?? viaje.commissionCents,
    date: viaje.date,
  };
  return db.transaction(() => {
    anularMovimientosDeViaje(db, uid, viaje);
    const movimientos = crearMovimientosDeViaje(db, uid, nuevo, cambios.accountId);
    db.update(trips)
      .set({ ...nuevo, notes: cambios.notes !== undefined ? cambios.notes : viaje.notes, ...movimientos })
      .where(eq(trips.id, id))
      .run();
    return obtenerViaje(db, uid, id);
  });
}

/** Elimina (lógico) un viaje y anula sus movimientos. */
export function eliminarViaje(db: Db, uid: number, id: number) {
  const viaje = obtenerViaje(db, uid, id);
  db.transaction(() => {
    anularMovimientosDeViaje(db, uid, viaje);
    db.update(trips).set({ deletedAt: new Date().toISOString() }).where(eq(trips.id, id)).run();
  });
}

/** Viajes (vigentes) en un rango de fechas contables, del más reciente al más antiguo. */
export function listarViajes(
  db: Db,
  uid: number,
  { desde, hasta, limite = 50 }: { desde?: string; hasta?: string; limite?: number },
) {
  return db
    .select()
    .from(trips)
    .where(
      and(
        eq(trips.userId, uid),
        isNull(trips.deletedAt),
        desde ? gte(trips.date, desde) : undefined,
        hasta ? lte(trips.date, hasta) : undefined,
      ),
    )
    .orderBy(desc(trips.startedAt))
    .limit(limite)
    .all();
}

// ---------------------------------------------------------------------------------------------
// Puntos GPS
// ---------------------------------------------------------------------------------------------

/**
 * Guarda un lote de puntos (ignorando los repetidos), recalcula jornadas y viajes afectados y
 * publica la última posición para el mapa en vivo.
 *
 * @returns Cuántos puntos eran nuevos.
 */
export function ingerirPuntos(db: Db, uid: number, puntos: DatosPunto[]) {
  if (puntos.length === 0) return { inserted: 0 };
  let insertados = 0;
  db.transaction((tx) => {
    for (const p of puntos) {
      insertados += tx
        .insert(locationPoints)
        .values({
          userId: uid,
          clientId: p.clientId,
          recordedAt: p.recordedAt,
          latE7: p.latE7,
          lngE7: p.lngE7,
          accuracyM: p.accuracyM,
          speedCms: p.speedCms ?? null,
          bearingDeg: p.bearingDeg ?? null,
          altitudeM: p.altitudeM ?? null,
          shiftClientId: p.shiftClientId,
          tripClientId: p.tripClientId ?? null,
        })
        .onConflictDoNothing({ target: [locationPoints.userId, locationPoints.clientId] })
        .run().changes;
    }
  });
  if (insertados === 0) return { inserted: 0 };

  const jornadas = [...new Set(puntos.map((p) => p.shiftClientId))];
  const viajes = [...new Set(puntos.map((p) => p.tripClientId).filter((v): v is string => Boolean(v)))];
  const existentes = new Set(
    db
      .select({ clientId: shifts.clientId })
      .from(shifts)
      .where(and(eq(shifts.userId, uid), inArray(shifts.clientId, jornadas)))
      .all()
      .map((s) => s.clientId),
  );
  for (const j of jornadas) if (existentes.has(j)) recalcularJornada(db, uid, j);
  for (const v of viajes) {
    const existe = db
      .select({ id: trips.id })
      .from(trips)
      .where(and(eq(trips.userId, uid), eq(trips.clientId, v)))
      .get();
    if (existe) recalcularViaje(db, uid, v);
  }

  const ultimo = [...puntos].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)).at(-1);
  if (ultimo) {
    publicar(uid, {
      tipo: 'position',
      datos: {
        latE7: ultimo.latE7,
        lngE7: ultimo.lngE7,
        recordedAt: ultimo.recordedAt,
        speedCms: ultimo.speedCms ?? null,
        bearingDeg: ultimo.bearingDeg ?? null,
        accuracyM: ultimo.accuracyM,
      },
    });
  }
  return { inserted: insertados };
}

/** Estado actual del modo trabajo (para la pantalla de jornada y el mapa en vivo). */
export function estadoActual(db: Db, uid: number) {
  const jornada = jornadaActiva(db, uid);
  const viaje = viajeActivo(db, uid);
  return {
    shift: jornada ? resumenJornada(db, uid, jornada.clientId) : null,
    activeTrip: viaje,
    lastPoint: jornada ? ultimoPunto(db, uid, jornada.clientId) : null,
    suggestedCommissionBp: leerAjuste<number>(db, uid, 'default_commission_bp'),
  };
}
