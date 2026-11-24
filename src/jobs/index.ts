/**
 * Registro de jobs programados con Croner, dentro del mismo proceso de la API.
 * Todos usan APP_TIMEZONE y `protect` (si una ejecución sigue en curso, la siguiente se salta).
 */
import { Cron } from 'croner';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

/** Definición de un job: nombre, expresión cron y función. */
export interface DefinicionJob {
  nombre: string;
  cron: string;
  ejecutar: () => Promise<void> | void;
}

/**
 * Registra los jobs y devuelve una función para detenerlos (cierre ordenado del proceso).
 */
export function registrarJobs(definiciones: DefinicionJob[]) {
  const jobs = definiciones.map(
    (d) =>
      new Cron(d.cron, { name: d.nombre, timezone: env.APP_TIMEZONE, protect: true }, async () => {
        try {
          await d.ejecutar();
        } catch (e) {
          logger.error(`Error en el job ${d.nombre}`, { error: e instanceof Error ? e.message : String(e) });
        }
      }),
  );

  for (const job of jobs) {
    logger.info(`Job programado: ${job.name}`, { siguiente: job.nextRun()?.toISOString() });
  }
  return () => {
    for (const job of jobs) job.stop();
  };
}
