/**
 * Pruebas de las librerías puras: fechas contables, metas y esquemas parciales.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { diasEntre, esFechaValida, rangoMes, sumarMeses, ultimosMeses } from '../src/lib/dates.js';
import {
  calcularRacha,
  diaIso,
  diasDeTrabajo,
  inicioDeSemana,
  metaBaseDelDia,
  metaDelDia,
  metaSemanal,
} from '../src/lib/goals.js';
import { parcial } from '../src/lib/schemas.js';

/** Lunes a sábado. */
const LUN_A_SAB = [1, 2, 3, 4, 5, 6];

describe('fechas', () => {
  it('valida fechas reales', () => {
    expect(esFechaValida('2026-02-28')).toBe(true);
    expect(esFechaValida('2026-02-30')).toBe(false);
    expect(esFechaValida('2026-2-1')).toBe(false);
  });

  it('suma meses respetando el fin de mes', () => {
    expect(sumarMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(sumarMeses('2028-01-31', 1)).toBe('2028-02-29');
    expect(sumarMeses('2026-03-10', -3)).toBe('2025-12-10');
  });

  it('calcula rangos y diferencias', () => {
    expect(rangoMes('2026-02')).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' });
    expect(diasEntre('2026-11-20', '2026-11-22')).toBe(2);
    expect(ultimosMeses(3, '2026-01')).toEqual(['2025-11', '2025-12', '2026-01']);
  });
});

describe('días de trabajo', () => {
  it('identifica el día ISO y el lunes de la semana', () => {
    expect(diaIso('2026-11-23')).toBe(1); // lunes
    expect(diaIso('2026-11-22')).toBe(7); // domingo
    expect(inicioDeSemana('2026-11-29')).toBe('2026-11-23');
    expect(inicioDeSemana('2026-12-02')).toBe('2026-11-30');
  });

  it('cuenta los días de trabajo del mes (noviembre 2026: 25 de lunes a sábado)', () => {
    expect(diasDeTrabajo('2026-11-01', '2026-11-30', LUN_A_SAB)).toHaveLength(25);
    expect(diasDeTrabajo('2026-12-01', '2026-12-31', LUN_A_SAB)).toHaveLength(27);
  });
});

describe('metas', () => {
  it('reparte la meta mensual entre los días de trabajo', () => {
    expect(metaBaseDelDia('2026-11-23', 100_000, LUN_A_SAB)).toBe(4_000);
    expect(metaBaseDelDia('2026-11-22', 100_000, LUN_A_SAB)).toBe(0); // domingo libre
  });

  it('ajusta la meta de hoy según lo ganado hasta ayer', () => {
    // Faltan $400 y quedan 7 días de trabajo (23–28 y 30).
    const meta = metaDelDia({
      fecha: '2026-11-23',
      metaMensualCents: 100_000,
      gananciaMesAntesCents: 60_000,
      diasTrabajo: LUN_A_SAB,
    });
    expect(meta).toMatchObject({ isWorkDay: true, baseCents: 4_000, remainingWorkDays: 7, targetCents: 5_715 });
  });

  it('la meta de hoy es 0 si es día libre o si ya se cumplió el mes', () => {
    const base = { metaMensualCents: 100_000, diasTrabajo: LUN_A_SAB };
    expect(metaDelDia({ ...base, fecha: '2026-11-22', gananciaMesAntesCents: 0 }).targetCents).toBe(0);
    expect(metaDelDia({ ...base, fecha: '2026-11-23', gananciaMesAntesCents: 120_000 }).targetCents).toBe(0);
  });

  it('suma la meta semanal usando la meta de cada mes', () => {
    const metas: Record<string, number> = { '2026-11': 100_000, '2026-12': 54_000 };
    expect(metaSemanal('2026-11-25', LUN_A_SAB, (m) => metas[m] ?? 0).targetCents).toBe(24_000);
    // Semana del 30-nov al 6-dic: 1 día de noviembre ($40) + 5 de diciembre ($20 c/u).
    expect(metaSemanal('2026-12-02', LUN_A_SAB, (m) => metas[m] ?? 0)).toEqual({
      start: '2026-11-30',
      end: '2026-12-06',
      targetCents: 14_000,
    });
  });
});

describe('racha', () => {
  const metaDeMes = () => 100_000;

  it('cuenta los días cumplidos y no la corta hoy si todavía no se cumple', () => {
    // 23-nov: meta 14,286 → 15,000 ✔; 24-nov: meta 14,167 → 14,200 ✔; 21-nov sin ganancia ✘.
    const netoPorDia = new Map([
      ['2026-11-23', 15_000],
      ['2026-11-24', 14_200],
    ]);
    expect(calcularRacha({ hoy: '2026-11-25', diasTrabajo: LUN_A_SAB, metaDeMes, netoPorDia })).toBe(2);
    netoPorDia.set('2026-11-25', 20_000);
    expect(calcularRacha({ hoy: '2026-11-25', diasTrabajo: LUN_A_SAB, metaDeMes, netoPorDia })).toBe(3);
  });

  it('los días libres no cortan la racha', () => {
    const netoPorDia = new Map([
      ['2026-11-21', 20_000], // sábado
      ['2026-11-23', 20_000], // lunes (el domingo 22 es libre)
    ]);
    expect(calcularRacha({ hoy: '2026-11-23', diasTrabajo: LUN_A_SAB, metaDeMes, netoPorDia })).toBe(2);
  });

  it('sin meta configurada no hay racha', () => {
    const netoPorDia = new Map([['2026-11-23', 50_000]]);
    expect(calcularRacha({ hoy: '2026-11-23', diasTrabajo: LUN_A_SAB, metaDeMes: () => 0, netoPorDia })).toBe(0);
  });
});

describe('esquemas parciales (PATCH)', () => {
  it('no rellena con valores por defecto los campos que no se envían', () => {
    const esquema = parcial(z.object({ nombre: z.string(), ambito: z.enum(['work', 'personal']).default('personal') }));
    expect(esquema.parse({ nombre: 'Gasolina' })).toEqual({ nombre: 'Gasolina' });
    expect(esquema.parse({ ambito: 'work' })).toEqual({ ambito: 'work' });
    expect(() => esquema.parse({ ambito: 'otro' })).toThrow();
  });
});
