/**
 * Fechas contables (`YYYY-MM-DD`) y cortes de mes en la zona horaria de la app (APP_TIMEZONE).
 * Toda la aritmética se hace en UTC sobre fechas sin hora, para evitar saltos por horario de verano.
 */
import { env } from '../config/env.js';

/** Formato de fecha contable. */
export const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Convierte `YYYY-MM-DD` a Date UTC a medianoche. */
function aDate(fecha: string): Date {
  const [y, m, d] = fecha.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

/** Convierte un Date UTC a `YYYY-MM-DD`. */
function aTexto(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/**
 * true si el texto es una fecha real (rechaza 2026-02-30).
 */
export function esFechaValida(fecha: string): boolean {
  return PATRON_FECHA.test(fecha) && aTexto(aDate(fecha)) === fecha;
}

/**
 * Fecha de hoy en APP_TIMEZONE (o la zona indicada).
 */
export function hoy(zona: string = env.APP_TIMEZONE, ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    ahora,
  );
}

/**
 * Hora actual `HH:MM` (24 h) en APP_TIMEZONE (o la zona indicada).
 */
export function horaActual(zona: string = env.APP_TIMEZONE, ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zona,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(ahora);
}

/**
 * true si `hora` (HH:MM) está dentro de la franja [inicio, fin). Soporta franjas que cruzan la
 * medianoche (22:00–07:00).
 */
export function enFranjaHoraria(hora: string, inicio: string, fin: string): boolean {
  return inicio <= fin ? hora >= inicio && hora < fin : hora >= inicio || hora < fin;
}

/** Mes `YYYY-MM` de una fecha. */
export function mesDe(fecha: string): string {
  return fecha.slice(0, 7);
}

/** Cantidad de días de un mes (mes 1–12). */
export function diasDelMes(anio: number, mes: number): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/**
 * Primer y último día de un mes `YYYY-MM`.
 */
export function rangoMes(mes: string): { desde: string; hasta: string } {
  const [y, m] = mes.split('-').map(Number) as [number, number];
  return { desde: `${mes}-01`, hasta: `${mes}-${String(diasDelMes(y, m)).padStart(2, '0')}` };
}

/** Suma (o resta) días a una fecha. */
export function sumarDias(fecha: string, dias: number): string {
  const d = aDate(fecha);
  d.setUTCDate(d.getUTCDate() + dias);
  return aTexto(d);
}

/**
 * Suma meses respetando el fin de mes: 31-ene + 1 mes = 28/29-feb.
 *
 * @param diaPreferido Día objetivo (p. ej. el día de pago); si el mes es más corto se ajusta al último día.
 */
export function sumarMeses(fecha: string, meses: number, diaPreferido?: number): string {
  const [y, m, d] = fecha.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const dia = Math.min(diaPreferido ?? d, diasDelMes(anio, mes));
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** Días entre dos fechas (b − a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((aDate(b).getTime() - aDate(a).getTime()) / 86_400_000);
}

/** Mes anterior a `YYYY-MM`. */
export function mesAnterior(mes: string): string {
  return mesDe(sumarMeses(`${mes}-01`, -1));
}

/** Lista de los últimos `n` meses terminando en `mesFinal` (incluido), del más antiguo al más reciente. */
export function ultimosMeses(n: number, mesFinal: string): string[] {
  return Array.from({ length: n }, (_, i) => mesDe(sumarMeses(`${mesFinal}-01`, i - (n - 1))));
}

/** Último día del mes de una fecha (`2026-02-10` → `2026-02-28`). */
export function finDeMes(fecha: string): string {
  return rangoMes(mesDe(fecha)).hasta;
}

/**
 * Día de pago quincenal (15 o fin de mes) igual o posterior a la fecha:
 * del 1 al 15 → el 15; del 16 en adelante → el último día del mes.
 */
export function anclaQuincena(fecha: string): string {
  return Number(fecha.slice(8, 10)) <= 15 ? `${mesDe(fecha)}-15` : finDeMes(fecha);
}

/**
 * Siguiente día de pago quincenal (15 o fin de mes) estrictamente posterior a la fecha.
 *
 * @example siguienteQuincena('2026-11-15') → '2026-11-30'; siguienteQuincena('2026-11-30') → '2026-12-15'
 */
export function siguienteQuincena(fecha: string): string {
  const dia = Number(fecha.slice(8, 10));
  if (dia < 15) return `${mesDe(fecha)}-15`;
  const fin = finDeMes(fecha);
  if (fecha < fin) return fin;
  return `${mesDe(sumarMeses(`${mesDe(fecha)}-01`, 1))}-15`;
}

/** Avanza `n` días de pago quincenales (15 y fin de mes) desde la fecha. */
export function sumarQuincenas(fecha: string, n: number): string {
  let resultado = fecha;
  for (let i = 0; i < n; i++) resultado = siguienteQuincena(resultado);
  return resultado;
}

/**
 * Fecha contable (YYYY-MM-DD en APP_TIMEZONE) de un instante ISO.
 *
 * @example fechaDeInstante('2026-11-24T03:30:00Z') → '2026-11-23' en El Salvador (UTC−6)
 */
export function fechaDeInstante(instante: string, zona: string = env.APP_TIMEZONE): string {
  return hoy(zona, new Date(instante));
}
