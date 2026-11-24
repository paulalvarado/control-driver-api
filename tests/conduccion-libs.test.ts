/**
 * Pruebas de las librerías puras de conducción: geografía (distancia, filtrado, simplificación,
 * polyline) y combustible (rendimiento, costo, nivel del tanque).
 */
import { describe, expect, it } from 'vitest';
import {
  ciclosDeRendimiento,
  costoDeDistancia,
  galonesAMl,
  kmPorGalonAMPorL,
  mPorLAKmPorGalon,
  nivelDelTanque,
  precioPorLitro,
  rendimientoVigente,
  volumenComprado,
} from '../src/lib/fuel.js';
import { codificarPolyline, distanciaM, distanciaRecorrido, filtrarRecorrido, simplificar } from '../src/lib/geo.js';

/** Punto en San Salvador desplazado `metrosNorte` hacia el norte, a los `segundos` del inicio. */
function punto(metrosNorte: number, segundos: number, accuracyM = 8) {
  return {
    latE7: Math.round((13.6929 + metrosNorte / 111_195) * 1e7),
    lngE7: -892_182_000,
    accuracyM,
    recordedAt: new Date(Date.UTC(2026, 10, 23, 15, 0, segundos)).toISOString(),
  };
}

describe('geografía', () => {
  it('mide distancias con Haversine', () => {
    expect(distanciaM(punto(0, 0), punto(1000, 0))).toBeCloseTo(1000, -1);
  });

  it('filtra puntos imprecisos, saltos imposibles y el temblor estando detenido', () => {
    const crudos = [
      punto(0, 0),
      punto(3, 5), // temblor (menos que la precisión)
      punto(100, 10),
      punto(400, 12, 120), // impreciso
      punto(9000, 20), // salto imposible
      punto(200, 20),
    ];
    const filtrados = filtrarRecorrido(crudos);
    expect(filtrados).toHaveLength(3);
    expect(distanciaRecorrido(filtrados)).toBeCloseTo(200, -1);
  });

  it('simplifica una línea recta a sus extremos y codifica la polyline', () => {
    const recta = Array.from({ length: 20 }, (_, i) => punto(i * 50, i * 5));
    const simple = simplificar(recta);
    expect(simple).toHaveLength(2);
    // Ejemplo de la documentación de Google: (38.5, -120.2) → "_p~iF~ps|U".
    expect(codificarPolyline([{ latE7: 385_000_000, lngE7: -1_202_000_000 }])).toBe('_p~iF~ps|U');
  });
});

describe('combustible', () => {
  it('convierte unidades', () => {
    expect(galonesAMl(1)).toBe(3785);
    expect(mPorLAKmPorGalon(kmPorGalonAMPorL(40))).toBeCloseTo(40, 1);
    expect(volumenComprado(2_000, 400)).toBe(galonesAMl(5)); // $20 a $4/gal = 5 gal
  });

  it('mide el rendimiento tanque lleno a tanque lleno', () => {
    const repostajes = [
      { filledAt: '2026-11-01T10:00:00Z', volumeMl: 30_000, fullTank: true, pricePerGallonCents: 400, odometerM: null },
      {
        filledAt: '2026-11-03T10:00:00Z',
        volumeMl: 10_000,
        fullTank: false,
        pricePerGallonCents: 400,
        odometerM: null,
      },
      { filledAt: '2026-11-05T10:00:00Z', volumeMl: 20_000, fullTank: true, pricePerGallonCents: 400, odometerM: null },
    ];
    // 30 L consumidos (10 + 20) en 360 km → 12 km/L.
    const ciclos = ciclosDeRendimiento(repostajes, () => 360_000);
    expect(ciclos).toHaveLength(1);
    expect(ciclos[0]?.mPorL).toBe(12_000);
    expect(rendimientoVigente(ciclos, 9_000)).toEqual({ mPorL: 12_000, medido: true });
    expect(rendimientoVigente([], 9_000)).toEqual({ mPorL: 9_000, medido: false });
  });

  it('calcula precio por litro y costo por distancia', () => {
    const repostajes = [
      { filledAt: '2026-11-01T10:00:00Z', volumeMl: 3785, fullTank: true, pricePerGallonCents: 400, odometerM: null },
    ];
    const porLitro = precioPorLitro(repostajes); // $4/gal ≈ 105.67 ¢/L
    expect(porLitro).toBeCloseTo(105.67, 1);
    // 12 km a 12 km/L = 1 L.
    expect(costoDeDistancia(12_000, 12_000, porLitro)).toBe(106);
  });

  it('estima el nivel del tanque desde el último lleno', () => {
    const nivel = nivelDelTanque({
      capacidadMl: 45_000,
      repostajes: [
        {
          filledAt: '2026-11-01T10:00:00Z',
          volumeMl: 40_000,
          fullTank: true,
          pricePerGallonCents: 400,
          odometerM: null,
        },
      ],
      ajusteManual: null,
      mPorL: 10_000,
      distanciaDesde: () => 150_000, // 15 L consumidos
    });
    expect(nivel).toBe(30_000);
    expect(
      nivelDelTanque({
        capacidadMl: 45_000,
        repostajes: [],
        ajusteManual: null,
        mPorL: 10_000,
        distanciaDesde: () => 0,
      }),
    ).toBeNull();
  });
});
