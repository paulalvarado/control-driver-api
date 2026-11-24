/**
 * Cálculo de metas sin acceso a base de datos (fácil de probar).
 *
 * Reglas (docs/05-modulos-funcionales.md, módulo 1):
 * - Todo se mide en **ganancia neta**: ingresos del trabajo − gastos del trabajo.
 * - Meta diaria base = meta mensual / días de trabajo del mes.
 * - Meta de hoy (dinámica) = (meta mensual − ganancia del mes hasta ayer) / días de trabajo que
 *   quedan (incluido hoy). Como solo usa lo ganado hasta ayer, no cambia durante el día.
 * - Meta semanal = suma de las metas base de los días de trabajo de la semana (lunes a domingo).
 * - Racha = días de trabajo seguidos en que se cumplió la meta de ese día.
 */
import { finDeMes, mesDe, sumarDias } from './dates.js';

/** Día ISO de la semana: 1 = lunes … 7 = domingo. */
export function diaIso(fecha: string): number {
  const [y, m, d] = fecha.split('-').map(Number) as [number, number, number];
  const dia = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dia === 0 ? 7 : dia;
}

/** true si la fecha cae en uno de los días de trabajo configurados. */
export function esDiaDeTrabajo(fecha: string, diasTrabajo: readonly number[]): boolean {
  return diasTrabajo.includes(diaIso(fecha));
}

/** Fechas de trabajo entre `desde` y `hasta` (ambas incluidas). */
export function diasDeTrabajo(desde: string, hasta: string, diasTrabajo: readonly number[]): string[] {
  const fechas: string[] = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    if (esDiaDeTrabajo(f, diasTrabajo)) fechas.push(f);
  }
  return fechas;
}

/** Lunes de la semana de la fecha. */
export function inicioDeSemana(fecha: string): string {
  return sumarDias(fecha, 1 - diaIso(fecha));
}

/** Meta base de un día: la mensual repartida en partes iguales entre los días de trabajo. */
export function metaBaseDelDia(fecha: string, metaMensualCents: number, diasTrabajo: readonly number[]): number {
  if (!esDiaDeTrabajo(fecha, diasTrabajo) || metaMensualCents <= 0) return 0;
  const dias = diasDeTrabajo(`${mesDe(fecha)}-01`, finDeMes(fecha), diasTrabajo).length;
  return dias === 0 ? 0 : Math.round(metaMensualCents / dias);
}

/** Resultado de la meta de un día. */
export interface MetaDelDia {
  isWorkDay: boolean;
  /** Meta base (mensual / días de trabajo del mes). */
  baseCents: number;
  /** Meta ajustada según lo que falta del mes. */
  targetCents: number;
  /** Días de trabajo del mes. */
  workDaysInMonth: number;
  /** Días de trabajo que quedan desde la fecha (incluida) hasta fin de mes. */
  remainingWorkDays: number;
}

/**
 * Meta del día ajustada según el avance del mes.
 *
 * @param gananciaMesAntesCents Ganancia neta del mes acumulada ANTES de la fecha (hasta ayer).
 */
export function metaDelDia(p: {
  fecha: string;
  metaMensualCents: number;
  gananciaMesAntesCents: number;
  diasTrabajo: readonly number[];
}): MetaDelDia {
  const inicioMes = `${mesDe(p.fecha)}-01`;
  const fin = finDeMes(p.fecha);
  const workDaysInMonth = diasDeTrabajo(inicioMes, fin, p.diasTrabajo).length;
  const remainingWorkDays = diasDeTrabajo(p.fecha, fin, p.diasTrabajo).length;
  const isWorkDay = esDiaDeTrabajo(p.fecha, p.diasTrabajo);
  const baseCents = metaBaseDelDia(p.fecha, p.metaMensualCents, p.diasTrabajo);

  let targetCents = 0;
  if (isWorkDay && p.metaMensualCents > 0 && remainingWorkDays > 0) {
    const falta = p.metaMensualCents - p.gananciaMesAntesCents;
    targetCents = Math.max(0, Math.ceil(falta / remainingWorkDays));
  }
  return { isWorkDay, baseCents, targetCents, workDaysInMonth, remainingWorkDays };
}

/**
 * Meta de la semana (lunes a domingo) que contiene la fecha: suma de metas base de sus días de
 * trabajo. Si la semana cruza dos meses, cada día usa la meta de su mes.
 *
 * @param metaDeMes Meta mensual vigente para un mes `YYYY-MM`.
 */
export function metaSemanal(
  fecha: string,
  diasTrabajo: readonly number[],
  metaDeMes: (mes: string) => number,
): { start: string; end: string; targetCents: number } {
  const start = inicioDeSemana(fecha);
  const end = sumarDias(start, 6);
  let targetCents = 0;
  for (let f = start; f <= end; f = sumarDias(f, 1)) {
    targetCents += metaBaseDelDia(f, metaDeMes(mesDe(f)), diasTrabajo);
  }
  return { start, end, targetCents };
}

/**
 * Racha de días de trabajo seguidos con la meta cumplida, contando hacia atrás desde `hoy`.
 *
 * - Los días libres no cortan la racha.
 * - Hoy suma si ya se cumplió; si todavía no, no la corta (el día no ha terminado).
 * - Un día sin meta mensual configurada corta la racha.
 *
 * @param netoPorDia Ganancia neta de cada fecha (las fechas sin movimientos valen 0).
 * @param maxDias Días hacia atrás que se revisan como máximo.
 */
export function calcularRacha(p: {
  hoy: string;
  diasTrabajo: readonly number[];
  metaDeMes: (mes: string) => number;
  netoPorDia: ReadonlyMap<string, number>;
  maxDias?: number;
}): number {
  const desde = `${mesDe(sumarDias(p.hoy, -(p.maxDias ?? 180)))}-01`;

  // Recorrido hacia adelante para conocer la ganancia acumulada del mes antes de cada día.
  const cumplido = new Map<string, boolean>();
  let acumuladoMes = 0;
  for (let f = desde; f <= p.hoy; f = sumarDias(f, 1)) {
    if (f.endsWith('-01')) acumuladoMes = 0;
    const metaMensual = p.metaDeMes(mesDe(f));
    const neto = p.netoPorDia.get(f) ?? 0;
    if (esDiaDeTrabajo(f, p.diasTrabajo)) {
      const meta = metaDelDia({
        fecha: f,
        metaMensualCents: metaMensual,
        gananciaMesAntesCents: acumuladoMes,
        diasTrabajo: p.diasTrabajo,
      });
      cumplido.set(f, metaMensual > 0 && neto >= meta.targetCents);
    }
    acumuladoMes += neto;
  }

  let racha = 0;
  for (let f = p.hoy; f >= desde; f = sumarDias(f, -1)) {
    const valor = cumplido.get(f);
    if (valor === undefined) continue; // día libre
    if (valor) racha++;
    else if (f !== p.hoy) break;
  }
  return racha;
}
