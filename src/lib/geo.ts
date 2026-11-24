/**
 * Cálculos geográficos sin base de datos: distancia entre puntos GPS, filtrado de ruido,
 * simplificación del recorrido (Douglas-Peucker) y codificación como polyline de Google.
 *
 * Coordenadas en grados × 10⁷ (enteros), distancias en metros.
 */

/** Punto mínimo para los cálculos. */
export interface PuntoGps {
  latE7: number;
  lngE7: number;
  /** Precisión reportada por el GPS, en metros. */
  accuracyM: number;
  /** Instante ISO. */
  recordedAt: string;
}

/** Radio medio de la Tierra en metros. */
const RADIO_TIERRA_M = 6_371_008.8;
/** Puntos con peor precisión que esta se descartan. */
export const PRECISION_MAXIMA_M = 50;
/** Velocidad máxima creíble entre dos puntos (≈ 200 km/h): más rápido es un salto del GPS. */
const VELOCIDAD_MAXIMA_MS = 55;

const aRad = (e7: number) => ((e7 / 1e7) * Math.PI) / 180;

/** Distancia en metros entre dos coordenadas (fórmula de Haversine). */
export function distanciaM(a: { latE7: number; lngE7: number }, b: { latE7: number; lngE7: number }): number {
  const dLat = aRad(b.latE7 - a.latE7);
  const dLng = aRad(b.lngE7 - a.lngE7);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aRad(a.latE7)) * Math.cos(aRad(b.latE7)) * Math.sin(dLng / 2) ** 2;
  return 2 * RADIO_TIERRA_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Deja solo los puntos útiles para medir distancia:
 * - descarta los de precisión mala (> 50 m),
 * - descarta saltos imposibles (más de ~200 km/h desde el último punto válido),
 * - ignora el "temblor" estando detenido: un punto que se movió menos que la precisión de
 *   ambos no cuenta como desplazamiento.
 *
 * @param puntos Puntos en cualquier orden (se ordenan por instante).
 */
export function filtrarRecorrido<T extends PuntoGps>(puntos: readonly T[]): T[] {
  const ordenados = [...puntos].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const validos: T[] = [];
  for (const p of ordenados) {
    if (p.accuracyM > PRECISION_MAXIMA_M) continue;
    const ultimo = validos.at(-1);
    if (!ultimo) {
      validos.push(p);
      continue;
    }
    const d = distanciaM(ultimo, p);
    const segundos = Math.max(1, (Date.parse(p.recordedAt) - Date.parse(ultimo.recordedAt)) / 1000);
    if (d / segundos > VELOCIDAD_MAXIMA_MS) continue;
    if (d < Math.max(p.accuracyM, ultimo.accuracyM, 5)) continue;
    validos.push(p);
  }
  return validos;
}

/** Distancia total (metros, entero) de un recorrido ya filtrado. */
export function distanciaRecorrido(puntos: readonly { latE7: number; lngE7: number }[]): number {
  let total = 0;
  for (let i = 1; i < puntos.length; i++) {
    total += distanciaM(puntos[i - 1] as PuntoGps, puntos[i] as PuntoGps);
  }
  return Math.round(total);
}

/** Distancia perpendicular aproximada (m) del punto `p` al segmento a–b (proyección plana local). */
function distanciaASegmento(
  p: { latE7: number; lngE7: number },
  a: { latE7: number; lngE7: number },
  b: { latE7: number; lngE7: number },
) {
  const cosLat = Math.cos(aRad(a.latE7));
  const x = (q: { lngE7: number }) => (q.lngE7 / 1e7) * cosLat * 111_320;
  const y = (q: { latE7: number }) => (q.latE7 / 1e7) * 110_574;
  const [ax, ay, bx, by, px, py] = [x(a), y(a), x(b), y(b), x(p), y(p)];
  const dx = bx - ax;
  const dy = by - ay;
  const largo2 = dx * dx + dy * dy;
  const t = largo2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / largo2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Simplifica un recorrido conservando su forma (Douglas-Peucker iterativo).
 *
 * @param toleranciaM Desviación máxima permitida en metros.
 */
export function simplificar<T extends { latE7: number; lngE7: number }>(puntos: readonly T[], toleranciaM = 12): T[] {
  if (puntos.length <= 2) return [...puntos];
  const conservar = new Uint8Array(puntos.length);
  conservar[0] = 1;
  conservar[puntos.length - 1] = 1;
  const pila: [number, number][] = [[0, puntos.length - 1]];
  while (pila.length > 0) {
    const [inicio, fin] = pila.pop() as [number, number];
    let maxD = 0;
    let indice = -1;
    for (let i = inicio + 1; i < fin; i++) {
      const d = distanciaASegmento(puntos[i] as T, puntos[inicio] as T, puntos[fin] as T);
      if (d > maxD) {
        maxD = d;
        indice = i;
      }
    }
    if (indice !== -1 && maxD > toleranciaM) {
      conservar[indice] = 1;
      pila.push([inicio, indice], [indice, fin]);
    }
  }
  return puntos.filter((_, i) => conservar[i] === 1);
}

/** Codifica un número con el algoritmo de polyline de Google. */
function codificarValor(valor: number): string {
  let v = valor < 0 ? ~(valor << 1) : valor << 1;
  let texto = '';
  while (v >= 0x20) {
    texto += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  return texto + String.fromCharCode(v + 63);
}

/** Codifica un recorrido como polyline de Google (precisión 5 decimales). */
export function codificarPolyline(puntos: readonly { latE7: number; lngE7: number }[]): string {
  let latPrev = 0;
  let lngPrev = 0;
  let texto = '';
  for (const p of puntos) {
    const lat = Math.round(p.latE7 / 100);
    const lng = Math.round(p.lngE7 / 100);
    texto += codificarValor(lat - latPrev) + codificarValor(lng - lngPrev);
    latPrev = lat;
    lngPrev = lng;
  }
  return texto;
}
