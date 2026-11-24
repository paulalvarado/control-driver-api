/**
 * Cálculos de deudas sin acceso a base de datos (fáciles de probar):
 * calendario de cuotas y proyección de pago con interés (amortización francesa).
 */
import { sumarDias, sumarMeses, sumarQuincenas } from './dates.js';

/** `biweekly` = cada 14 días; `semimonthly` = quincenal los días 15 y fin de mes. */
export type FrecuenciaDeuda = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly' | 'single';

/** Periodos de pago por año según la frecuencia. */
export const PERIODOS_POR_ANIO: Record<FrecuenciaDeuda, number> = {
  weekly: 52,
  biweekly: 26,
  semimonthly: 24,
  monthly: 12,
  single: 1,
};

/** Límite de periodos simulados (100 años mensuales) para no ciclar si la cuota no cubre el interés. */
const MAX_PERIODOS = 1200;

interface CalendarioDeuda {
  originalStartDate: string;
  frequency: FrecuenciaDeuda;
  dueDay: number | null;
}

/**
 * Fecha de vencimiento de la cuota número `n` (1 = primera cuota después de contraer la deuda).
 *
 * - Mensual con día de pago: la primera cuota es el primer día de pago posterior al inicio.
 * - Mensual sin día de pago: un mes después del inicio, y así sucesivamente.
 * - Semanal / cada 2 semanas: cada 7 / 14 días desde el inicio.
 * - Quincenal: los días 15 y fin de mes posteriores al inicio.
 * - Pago único: no tiene calendario (null).
 */
export function fechaDeCuota(deuda: CalendarioDeuda, n: number): string | null {
  if (n < 1) return null;
  const inicio = deuda.originalStartDate;

  switch (deuda.frequency) {
    case 'weekly':
      return sumarDias(inicio, 7 * n);
    case 'biweekly':
      return sumarDias(inicio, 14 * n);
    case 'semimonthly':
      return sumarQuincenas(inicio, n);
    case 'monthly': {
      const dia = deuda.dueDay ?? Number(inicio.slice(8, 10));
      let primera = sumarMeses(inicio, 0, dia);
      if (primera <= inicio) primera = sumarMeses(inicio, 1, dia);
      return sumarMeses(primera, n - 1, dia);
    }
    default:
      return null;
  }
}

export interface Proyeccion {
  /** Cuotas que faltan para saldar la deuda (null si no hay cuota definida). */
  cuotasRestantes: number | null;
  /** Interés total estimado hasta terminar de pagar. */
  interesTotalCentavos: number;
  /** false si la cuota no alcanza a cubrir el interés de cada periodo (la deuda nunca baja). */
  pagable: boolean;
}

/**
 * Simula el pago de la deuda periodo a periodo con la cuota (+ abono extra opcional).
 * Cada periodo: interés = saldo × tasa periódica; el resto de la cuota abona a capital.
 *
 * @param saldoCentavos Saldo pendiente actual.
 * @param cuotaCentavos Cuota pactada por periodo.
 * @param tasaAnualBp Tasa anual en puntos básicos (1850 = 18.5 %). null o 0 = sin interés.
 * @param extraCentavos Abono adicional por periodo (para simular "¿y si pago más?").
 */
export function proyectarPago({
  saldoCentavos,
  cuotaCentavos,
  tasaAnualBp,
  frecuencia,
  extraCentavos = 0,
}: {
  saldoCentavos: number;
  cuotaCentavos: number | null;
  tasaAnualBp: number | null;
  frecuencia: FrecuenciaDeuda;
  extraCentavos?: number;
}): Proyeccion {
  if (saldoCentavos <= 0) return { cuotasRestantes: 0, interesTotalCentavos: 0, pagable: true };
  const pago = (cuotaCentavos ?? 0) + extraCentavos;
  if (pago <= 0) return { cuotasRestantes: null, interesTotalCentavos: 0, pagable: true };

  const tasaPeriodica = (tasaAnualBp ?? 0) / 10_000 / PERIODOS_POR_ANIO[frecuencia];
  let saldo = saldoCentavos;
  let interesTotal = 0;

  for (let periodo = 1; periodo <= MAX_PERIODOS; periodo++) {
    const interes = Math.round(saldo * tasaPeriodica);
    if (pago <= interes) return { cuotasRestantes: null, interesTotalCentavos: 0, pagable: false };
    interesTotal += interes;
    saldo = saldo + interes - pago;
    if (saldo <= 0) return { cuotasRestantes: periodo, interesTotalCentavos: interesTotal, pagable: true };
  }
  return { cuotasRestantes: null, interesTotalCentavos: interesTotal, pagable: false };
}
