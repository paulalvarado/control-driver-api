/**
 * Reportes del usuario: ganancia neta por día contra la meta, por día de la semana, rendimiento de las
 * jornadas (por hora y por km), gasto por categoría, recargas vs comisiones de inDriver,
 * historial de gasolina, puntos de inicio de viajes (mapa de calor) y exportación CSV.
 */
import { and, asc, between, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db/client.js';
import { accounts, categories, refuels, shifts, transactions, trips } from '../../db/schema/index.js';
import { fechaDeInstante, finDeMes, mesDe, sumarDias } from '../../lib/dates.js';
import { mlAGalones } from '../../lib/fuel.js';
import { diaIso, metaDelDia } from '../../lib/goals.js';
import { metaDelMes, sumarTotales, totalesPorDia } from '../goals/goals.service.js';
import { leerAjuste } from '../settings/settings.service.js';

/** Serie diaria de ganancia neta con la meta ajustada de cada día. */
function serieDiaria(db: Db, uid: number, desde: string, hasta: string) {
  const diasTrabajo = leerAjuste<number[]>(db, uid, 'work_days');
  const inicio = `${mesDe(desde)}-01`;
  const porDia = totalesPorDia(db, uid, inicio, hasta);
  const serie = [];
  let acumuladoMes = 0;
  for (let f = inicio; f <= hasta; f = sumarDias(f, 1)) {
    if (f.endsWith('-01')) acumuladoMes = 0;
    const t = porDia.get(f);
    const neto = t?.netCents ?? 0;
    if (f >= desde) {
      const meta = metaDelDia({
        fecha: f,
        metaMensualCents: metaDelMes(db, uid, mesDe(f)).amountCents,
        gananciaMesAntesCents: acumuladoMes,
        diasTrabajo,
      });
      serie.push({
        date: f,
        netCents: neto,
        targetCents: meta.targetCents,
        workIncomeCents: t?.workIncomeCents ?? 0,
        workExpenseCents: t?.workExpenseCents ?? 0,
        personalExpenseCents: t?.personalExpenseCents ?? 0,
        isWorkDay: meta.isWorkDay,
        met: meta.isWorkDay && meta.targetCents > 0 && neto >= meta.targetCents,
      });
    }
    acumuladoMes += neto;
  }
  return { serie, totales: sumarTotales(porDia, desde, hasta) };
}

/** Gasto por categoría en el rango, separado por ámbito. */
function gastoPorCategoria(db: Db, uid: number, desde: string, hasta: string) {
  return db
    .select({
      categoryId: categories.id,
      name: categories.name,
      icon: categories.icon,
      color: categories.color,
      scope: categories.scope,
      totalCents: sql<number>`SUM(${transactions.amountCents})`.mapWith(Number),
    })
    .from(transactions)
    .innerJoin(categories, eq(transactions.categoryId, categories.id))
    .where(
      and(
        eq(transactions.userId, uid),
        isNull(transactions.deletedAt),
        eq(transactions.type, 'expense'),
        ne(transactions.source, 'adjustment'),
        between(transactions.date, desde, hasta),
      ),
    )
    .groupBy(categories.id)
    .orderBy(sql`SUM(${transactions.amountCents}) DESC`)
    .all();
}

/** Recargas a la billetera de inDriver (transferencias) contra comisiones consumidas. */
function billetera(db: Db, uid: number, desde: string, hasta: string) {
  const destino = alias(accounts, 'destino');
  const recargas = db
    .select({ total: sql<number>`COALESCE(SUM(${transactions.amountCents}), 0)`.mapWith(Number) })
    .from(transactions)
    .innerJoin(destino, eq(transactions.toAccountId, destino.id))
    .where(
      and(
        eq(transactions.userId, uid),
        isNull(transactions.deletedAt),
        eq(transactions.type, 'transfer'),
        eq(destino.type, 'platform_wallet'),
        between(transactions.date, desde, hasta),
      ),
    )
    .get();
  const comisiones = db
    .select({ total: sql<number>`COALESCE(SUM(${transactions.amountCents}), 0)`.mapWith(Number) })
    .from(transactions)
    .innerJoin(categories, eq(transactions.categoryId, categories.id))
    .where(
      and(
        eq(transactions.userId, uid),
        isNull(transactions.deletedAt),
        eq(transactions.type, 'expense'),
        eq(categories.name, 'Comisión inDriver'),
        between(transactions.date, desde, hasta),
      ),
    )
    .get();
  return { rechargesCents: recargas?.total ?? 0, commissionsCents: comisiones?.total ?? 0 };
}

/**
 * Rango UTC amplio (un día extra a cada lado) para instantes que se filtran luego por su fecha
 * LOCAL: una jornada o repostaje de la noche en El Salvador ya es el día siguiente en UTC.
 */
function rangoAmplio(desde: string, hasta: string): [string, string] {
  return [`${sumarDias(desde, -1)}T00:00:00.000Z`, `${sumarDias(hasta, 1)}T23:59:59.999Z`];
}

/** true si la fecha local del instante cae en [desde, hasta]. */
const enRango = (instante: string, desde: string, hasta: string) => {
  const fecha = fechaDeInstante(instante);
  return fecha >= desde && fecha <= hasta;
};

/** Rendimiento de las jornadas terminadas en el rango. */
function rendimientoJornadas(db: Db, uid: number, desde: string, hasta: string, netoCentavos: number) {
  const lista = db
    .select({ startedAt: shifts.startedAt, endedAt: shifts.endedAt, distanceM: shifts.distanceM })
    .from(shifts)
    .where(
      and(eq(shifts.userId, uid), isNotNull(shifts.endedAt), between(shifts.startedAt, ...rangoAmplio(desde, hasta))),
    )
    .all()
    .filter((j) => enRango(j.startedAt, desde, hasta));
  const minutos = lista.reduce(
    (s, j) => s + Math.max(0, (Date.parse(j.endedAt as string) - Date.parse(j.startedAt)) / 60_000),
    0,
  );
  const distancia = lista.reduce((s, j) => s + j.distanceM, 0);
  const viajes = db
    .select({
      count: sql<number>`COUNT(*)`.mapWith(Number),
      distanceM: sql<number>`COALESCE(SUM(${trips.distanceM}), 0)`.mapWith(Number),
      faresCents: sql<number>`COALESCE(SUM(${trips.fareCents}), 0)`.mapWith(Number),
    })
    .from(trips)
    .where(
      and(
        eq(trips.userId, uid),
        isNull(trips.deletedAt),
        eq(trips.status, 'completed'),
        between(trips.date, desde, hasta),
      ),
    )
    .get();
  return {
    shiftsCount: lista.length,
    hours: Number((minutos / 60).toFixed(1)),
    distanceKm: Number((distancia / 1000).toFixed(1)),
    tripsCount: viajes?.count ?? 0,
    tripsDistanceKm: Number(((viajes?.distanceM ?? 0) / 1000).toFixed(1)),
    emptyPercent: distancia > 0 ? Math.round(((distancia - (viajes?.distanceM ?? 0)) / distancia) * 100) : null,
    averageFareCents: viajes?.count ? Math.round((viajes.faresCents ?? 0) / viajes.count) : 0,
    profitPerHourCents: minutos >= 1 ? Math.round((netoCentavos * 60) / minutos) : null,
    profitPerKmCents: distancia >= 1000 ? Math.round(netoCentavos / (distancia / 1000)) : null,
  };
}

/**
 * Reporte completo del rango [desde, hasta].
 */
export function reporte(db: Db, uid: number, desde: string, hasta: string) {
  const { serie, totales } = serieDiaria(db, uid, desde, hasta);

  // Promedio de ganancia por día de la semana (solo días con movimientos de trabajo).
  const porDiaSemana = Array.from({ length: 7 }, (_, i) => ({ weekday: i + 1, totalCents: 0, days: 0 }));
  for (const d of serie) {
    if (d.workIncomeCents === 0 && d.workExpenseCents === 0) continue;
    const item = porDiaSemana[diaIso(d.date) - 1];
    if (item) {
      item.totalCents += d.netCents;
      item.days += 1;
    }
  }

  const gasolina = db
    .select({
      filledAt: refuels.filledAt,
      amountCents: refuels.amountCents,
      pricePerGallonCents: refuels.pricePerGallonCents,
      volumeMl: refuels.volumeMl,
      fullTank: refuels.fullTank,
    })
    .from(refuels)
    .where(
      and(eq(refuels.userId, uid), isNull(refuels.deletedAt), between(refuels.filledAt, ...rangoAmplio(desde, hasta))),
    )
    .orderBy(asc(refuels.filledAt))
    .all()
    .filter((r) => enRango(r.filledAt, desde, hasta))
    .map((r) => ({ ...r, gallons: Number(mlAGalones(r.volumeMl).toFixed(2)) }));

  const origenes = db
    .select({ latE7: trips.originLatE7, lngE7: trips.originLngE7, fareCents: trips.fareCents })
    .from(trips)
    .where(
      and(
        eq(trips.userId, uid),
        isNull(trips.deletedAt),
        eq(trips.status, 'completed'),
        isNotNull(trips.originLatE7),
        between(trips.date, desde, hasta),
      ),
    )
    .limit(2000)
    .all();

  return {
    from: desde,
    to: hasta,
    totals: totales,
    daily: serie,
    daysMet: serie.filter((d) => d.met).length,
    workDays: serie.filter((d) => d.isWorkDay).length,
    byWeekday: porDiaSemana.map((d) => ({
      weekday: d.weekday,
      averageNetCents: d.days ? Math.round(d.totalCents / d.days) : 0,
      days: d.days,
    })),
    byCategory: gastoPorCategoria(db, uid, desde, hasta),
    wallet: billetera(db, uid, desde, hasta),
    performance: rendimientoJornadas(db, uid, desde, hasta, totales.netCents),
    fuel: {
      refuels: gasolina,
      spentCents: gasolina.reduce((s, r) => s + r.amountCents, 0),
      gallons: Number(gasolina.reduce((s, r) => s + r.gallons, 0).toFixed(2)),
    },
    tripOrigins: origenes,
  };
}

/** Rango por defecto: el mes de la fecha indicada. */
export function rangoDelMes(fecha: string) {
  return { desde: `${mesDe(fecha)}-01`, hasta: finDeMes(fecha) };
}

/** Escapa un valor para CSV. */
function csv(valor: unknown) {
  const texto = valor === null || valor === undefined ? '' : String(valor);
  return /[",\n;]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/**
 * Movimientos del rango en CSV (separador coma, montos con punto decimal), con el ámbito de la
 * categoría para poder filtrar trabajo / personal en una hoja de cálculo.
 */
export function exportarCsv(db: Db, uid: number, desde: string, hasta: string) {
  const destino = alias(accounts, 'destino');
  const filas = db
    .select({
      date: transactions.date,
      type: transactions.type,
      amountCents: transactions.amountCents,
      category: categories.name,
      scope: categories.scope,
      account: accounts.name,
      toAccount: destino.name,
      description: transactions.description,
      source: transactions.source,
    })
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .leftJoin(destino, eq(transactions.toAccountId, destino.id))
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .where(and(eq(transactions.userId, uid), isNull(transactions.deletedAt), between(transactions.date, desde, hasta)))
    .orderBy(asc(transactions.date), asc(transactions.id))
    .all();

  const TIPOS = { income: 'Ingreso', expense: 'Gasto', transfer: 'Transferencia' } as const;
  const encabezado = 'Fecha,Tipo,Monto,Categoría,Ámbito,Cuenta,Cuenta destino,Descripción,Origen';
  const lineas = filas.map((f) =>
    [
      f.date,
      TIPOS[f.type],
      (f.amountCents / 100).toFixed(2),
      f.category,
      f.scope === 'work' ? 'Trabajo' : f.scope === 'personal' ? 'Personal' : '',
      f.account,
      f.toAccount,
      f.description,
      f.source,
    ]
      .map(csv)
      .join(','),
  );
  // BOM para que Excel reconozca los acentos.
  return `﻿${[encabezado, ...lineas].join('\n')}\n`;
}
