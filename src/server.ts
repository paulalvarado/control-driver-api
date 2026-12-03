/**
 * Punto de entrada de la API: aplica migraciones y datos iniciales, levanta el servidor HTTP
 * y gestiona el cierre ordenado del proceso dentro de Docker.
 */
import { serve } from '@hono/node-server';
import { crearApp } from './app.js';
import { env } from './config/env.js';
import { db, sqlite } from './db/client.js';
import { aplicarMigraciones } from './db/migrate.js';
import { sembrar } from './db/seed.js';
import { ejecutarAlertasDiarias, ejecutarAlertasFrecuentes } from './jobs/alertas.job.js';
import { crearRespaldo } from './jobs/backup.job.js';
import { registrarJobs } from './jobs/index.js';
import { logger } from './lib/logger.js';
import { purgarPuntos } from './modules/work/locations.service.js';

// 1. Migraciones pendientes antes de aceptar tráfico.
aplicarMigraciones(db);
logger.info('Migraciones al día');

// 2. Administrador (desde el .env si todavía no tiene contraseña) y datos iniciales de cada
//    usuario (categorías, cuentas base y ajustes). Idempotente: producción queda lista sin entrar
//    al contenedor.
sembrar(db);
logger.info('Datos iniciales verificados');

// 3. Servidor HTTP.
const servidor = serve({ fetch: crearApp({ db, sqlite }).fetch, port: env.PORT, hostname: '0.0.0.0' }, (info) => {
  logger.info(`API escuchando en http://localhost:${info.port} (${env.NODE_ENV})`);
});

// 4. Jobs programados: alertas, purga de puntos GPS antiguos y respaldo diario de SQLite.
const detenerJobs = registrarJobs([
  { nombre: 'alertas-diarias', cron: env.ALERTS_CRON, ejecutar: () => ejecutarAlertasDiarias(db) },
  { nombre: 'alertas-frecuentes', cron: env.FREQUENT_ALERTS_CRON, ejecutar: () => ejecutarAlertasFrecuentes(db) },
  {
    nombre: 'respaldo',
    cron: env.BACKUP_CRON,
    ejecutar: () => {
      const borrados = purgarPuntos(db, env.LOCATION_RETENTION_DAYS);
      if (borrados > 0) logger.info('Puntos GPS antiguos purgados', { borrados });
      crearRespaldo(sqlite);
    },
  },
]);

/** Deja de aceptar conexiones, cierra SQLite y termina; fuerza la salida a los 10 s. */
function cerrar(senal: string) {
  logger.info(`${senal} recibido, cerrando…`);
  detenerJobs();
  servidor.close(() => {
    sqlite.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => cerrar('SIGTERM'));
process.on('SIGINT', () => cerrar('SIGINT'));
