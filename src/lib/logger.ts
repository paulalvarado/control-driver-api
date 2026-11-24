/**
 * Logger mínimo con niveles. En producción escribe JSON por línea (fácil de leer en los
 * logs de Dokploy); en desarrollo, texto legible.
 */
type Nivel = 'debug' | 'info' | 'warn' | 'error';

const ordenNiveles: Record<Nivel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const nivelMinimo: Nivel = process.env.NODE_ENV === 'production' ? 'info' : 'debug';
const formatoJson = process.env.NODE_ENV === 'production';

/** Escribe una línea de log si el nivel supera el mínimo del entorno. */
function escribir(nivel: Nivel, mensaje: string, datos?: Record<string, unknown>) {
  if (process.env.NODE_ENV === 'test' && nivel !== 'error') return;
  if (ordenNiveles[nivel] < ordenNiveles[nivelMinimo]) return;

  const salida = nivel === 'error' || nivel === 'warn' ? console.error : console.log;
  if (formatoJson) {
    salida(JSON.stringify({ t: new Date().toISOString(), nivel, mensaje, ...datos }));
  } else {
    salida(`[${nivel}] ${mensaje}${datos ? ` ${JSON.stringify(datos)}` : ''}`);
  }
}

/** Logger de la app: usar en lugar de console.log. */
export const logger = {
  debug: (mensaje: string, datos?: Record<string, unknown>) => escribir('debug', mensaje, datos),
  info: (mensaje: string, datos?: Record<string, unknown>) => escribir('info', mensaje, datos),
  warn: (mensaje: string, datos?: Record<string, unknown>) => escribir('warn', mensaje, datos),
  error: (mensaje: string, datos?: Record<string, unknown>) => escribir('error', mensaje, datos),
};
