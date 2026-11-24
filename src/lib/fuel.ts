/**
 * Cálculos de combustible sin base de datos (docs/05-modulos-funcionales.md, módulo 3):
 * conversión galones/litros, rendimiento real "tanque lleno a tanque lleno", costo por km y
 * nivel estimado del tanque.
 *
 * Unidades: mililitros, metros, metros por litro (m/L), centavos.
 */

/** Mililitros en un galón estadounidense. */
export const ML_POR_GALON = 3785.411784;

/** Galones → mililitros (entero). */
export const galonesAMl = (galones: number) => Math.round(galones * ML_POR_GALON);
/** Mililitros → galones. */
export const mlAGalones = (ml: number) => ml / ML_POR_GALON;
/** km/galón → metros por litro (entero). */
export const kmPorGalonAMPorL = (kmGal: number) => Math.round((kmGal * 1000 * 1000) / ML_POR_GALON);
/** Metros por litro → km/galón. */
export const mPorLAKmPorGalon = (mPorL: number) => (mPorL * ML_POR_GALON) / 1_000_000;

/**
 * Volumen comprado a partir del monto y el precio por galón.
 *
 * @returns Mililitros (entero).
 */
export function volumenComprado(montoCentavos: number, precioGalonCentavos: number): number {
  return Math.round((montoCentavos / precioGalonCentavos) * ML_POR_GALON);
}

/** Repostaje mínimo para los cálculos. */
export interface RepostajeCalculo {
  filledAt: string;
  volumeMl: number;
  fullTank: boolean;
  pricePerGallonCents: number;
  odometerM: number | null;
}

/** Un ciclo medido entre dos llenados completos. */
export interface CicloRendimiento {
  desde: string;
  hasta: string;
  distanciaM: number;
  volumenMl: number;
  mPorL: number;
}

/**
 * Ciclos "tanque lleno a tanque lleno": entre dos repostajes con tanque lleno, el combustible
 * gastado es lo que se cargó después del primero (hasta el segundo inclusive).
 *
 * @param repostajes Repostajes en cualquier orden.
 * @param distanciaEntre Distancia recorrida entre dos instantes (GPS); se usa si falta el odómetro.
 */
export function ciclosDeRendimiento(
  repostajes: readonly RepostajeCalculo[],
  distanciaEntre: (desde: string, hasta: string) => number,
): CicloRendimiento[] {
  const ordenados = [...repostajes].sort((a, b) => a.filledAt.localeCompare(b.filledAt));
  const ciclos: CicloRendimiento[] = [];
  let ancla: RepostajeCalculo | null = null;
  let volumen = 0;

  for (const r of ordenados) {
    if (ancla) volumen += r.volumeMl;
    if (!r.fullTank) continue;
    if (ancla && volumen > 0) {
      const distancia =
        ancla.odometerM !== null && r.odometerM !== null && r.odometerM > ancla.odometerM
          ? r.odometerM - ancla.odometerM
          : distanciaEntre(ancla.filledAt, r.filledAt);
      // Ciclos sin distancia medida (p. ej. sin jornadas con GPS) no sirven para calibrar.
      if (distancia > 1000) {
        ciclos.push({
          desde: ancla.filledAt,
          hasta: r.filledAt,
          distanciaM: distancia,
          volumenMl: volumen,
          mPorL: Math.round((distancia * 1000) / volumen),
        });
      }
    }
    ancla = r;
    volumen = 0;
  }
  return ciclos;
}

/**
 * Rendimiento vigente: promedio ponderado de los últimos 3 ciclos medidos; si no hay, el
 * estimado del vehículo.
 */
export function rendimientoVigente(ciclos: readonly CicloRendimiento[], estimadoMPorL: number) {
  const ultimos = ciclos.slice(-3);
  if (ultimos.length === 0) return { mPorL: estimadoMPorL, medido: false };
  const distancia = ultimos.reduce((s, c) => s + c.distanciaM, 0);
  const volumen = ultimos.reduce((s, c) => s + c.volumenMl, 0);
  return { mPorL: Math.round((distancia * 1000) / volumen), medido: true };
}

/**
 * Precio promedio por litro (centavos, con decimales) ponderado por volumen de los últimos 3
 * repostajes. 0 si no hay repostajes.
 */
export function precioPorLitro(repostajes: readonly RepostajeCalculo[]): number {
  const ultimos = [...repostajes].sort((a, b) => a.filledAt.localeCompare(b.filledAt)).slice(-3);
  const volumen = ultimos.reduce((s, r) => s + r.volumeMl, 0);
  if (volumen === 0) return 0;
  const costo = ultimos.reduce((s, r) => s + (r.pricePerGallonCents / ML_POR_GALON) * r.volumeMl, 0);
  return (costo / volumen) * 1000;
}

/** Costo de combustible de recorrer `distanciaM` metros (centavos, entero). */
export function costoDeDistancia(distanciaM: number, mPorL: number, centavosPorLitro: number): number {
  if (mPorL <= 0) return 0;
  return Math.round((distanciaM / mPorL) * centavosPorLitro);
}

/**
 * Nivel estimado del tanque.
 *
 * Ancla: el más reciente entre el último llenado completo (tanque = capacidad) y el último
 * ajuste manual del nivel. Desde el ancla: + repostajes posteriores − consumo por distancia.
 *
 * @returns Mililitros estimados (entre 0 y la capacidad) o null si no hay ancla.
 */
export function nivelDelTanque(p: {
  capacidadMl: number;
  repostajes: readonly RepostajeCalculo[];
  ajusteManual: { ml: number; en: string } | null;
  mPorL: number;
  distanciaDesde: (instante: string) => number;
}): number | null {
  const ordenados = [...p.repostajes].sort((a, b) => a.filledAt.localeCompare(b.filledAt));
  const ultimoLleno = [...ordenados].reverse().find((r) => r.fullTank);
  let ancla: { ml: number; en: string } | null = ultimoLleno ? { ml: p.capacidadMl, en: ultimoLleno.filledAt } : null;
  if (p.ajusteManual && (!ancla || p.ajusteManual.en > ancla.en)) ancla = p.ajusteManual;
  if (!ancla) return null;

  const anclaEn = ancla.en;
  const cargado = ordenados.filter((r) => r.filledAt > anclaEn).reduce((s, r) => s + r.volumeMl, 0);
  const consumido = p.mPorL > 0 ? (p.distanciaDesde(anclaEn) / p.mPorL) * 1000 : 0;
  return Math.max(0, Math.min(p.capacidadMl, Math.round(ancla.ml + cargado - consumido)));
}
