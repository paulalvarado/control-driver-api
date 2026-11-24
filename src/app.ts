/**
 * Construcción de la aplicación HTTP (Hono): middlewares globales, rutas de /api/v1 y
 * manejo de errores. Se separa de server.ts para poder probarla sin abrir un puerto.
 */
import type BetterSqlite3 from 'better-sqlite3';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { env } from './config/env.js';
import type { Db } from './db/client.js';
import { ejecutarAlertasDiarias, ejecutarAlertasFrecuentes } from './jobs/alertas.job.js';
import { logger } from './lib/logger.js';
import { requerirSesion } from './middlewares/auth.js';
import { manejarError, noEncontradoHandler } from './middlewares/error-handler.js';
import { protegerOrigen } from './middlewares/origin-guard.js';
import { rutasCuentas } from './modules/accounts/accounts.routes.js';
import { rutasAuth } from './modules/auth/auth.routes.js';
import { rutasRespaldos } from './modules/backups/backups.routes.js';
import { rutasCategorias } from './modules/categories/categories.routes.js';
import { rutasDashboard } from './modules/dashboard/dashboard.routes.js';
import { rutasDeudas } from './modules/debts/debts.routes.js';
import { rutasMetas } from './modules/goals/goals.routes.js';
import { rutasHealth } from './modules/health/health.routes.js';
import { rutasNotificaciones, rutasPush } from './modules/notifications/notifications.routes.js';
import { rutasReportes } from './modules/reports/reports.routes.js';
import { rutasAjustes } from './modules/settings/settings.routes.js';
import { rutasMovimientos } from './modules/transactions/transactions.routes.js';
import { rutasRepostajes, rutasVehiculo } from './modules/vehicles/vehicles.routes.js';
import { rutasEnVivo, rutasTrabajo } from './modules/work/work.routes.js';

/** Cualquier sub-aplicación Hono de un módulo (con su propio esquema de rutas). */
type ModuloRutas = Parameters<Hono['route']>[1];

/** Construye la app Hono. Recibe la BD para poder usar una en memoria en las pruebas. */
export function crearApp({ db, sqlite }: { db: Db; sqlite: BetterSqlite3.Database }) {
  const app = new Hono();

  app.use(secureHeaders());
  app.use(
    '/api/*',
    cors({
      origin: env.APP_URL,
      credentials: true,
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );
  app.use('/api/*', protegerOrigen([env.APP_URL, env.API_URL]));
  app.use('/api/*', async (c, next) => {
    const t0 = performance.now();
    await next();
    logger.debug(`${c.req.method} ${c.req.path} ${c.res.status} ${Math.round(performance.now() - t0)}ms`);
  });

  const sesion = requerirSesion(db);
  /**
   * Envuelve un módulo para exigir sesión. El middleware queda limitado a la ruta donde se monta
   * el módulo (p. ej. /api/v1/accounts/*), así no afecta a /health ni a /auth/login.
   */
  const protegida = (modulo: ModuloRutas) => new Hono().use(sesion).route('/', modulo);

  // Rutas públicas (el módulo de auth protege internamente /me y /logout-all).
  const v1 = new Hono()
    .route('/health', rutasHealth(sqlite))
    .route('/auth', rutasAuth(db))
    // Rutas privadas: exigen la cookie de sesión del administrador.
    .route('/dashboard', protegida(rutasDashboard(db)))
    .route('/goals', protegida(rutasMetas(db)))
    .route('/accounts', protegida(rutasCuentas(db)))
    .route('/categories', protegida(rutasCategorias(db)))
    .route('/transactions', protegida(rutasMovimientos(db)))
    .route('/settings', protegida(rutasAjustes(db)))
    .route('/backups', protegida(rutasRespaldos(sqlite)))
    .route('/vehicle', protegida(rutasVehiculo(db)))
    .route('/refuels', protegida(rutasRepostajes(db)))
    .route('/work', protegida(rutasTrabajo(db)))
    .route('/live', protegida(rutasEnVivo()))
    .route('/debts', protegida(rutasDeudas(db)))
    .route('/notifications', protegida(rutasNotificaciones(db)))
    .route('/push', protegida(rutasPush(db)))
    .route('/reports', protegida(rutasReportes(db)))
    // Ejecución manual de los jobs de alertas (útil para probar sin esperar al cron).
    .route(
      '/jobs',
      protegida(
        new Hono()
          .post('/daily', async (c) => {
            await ejecutarAlertasDiarias(db);
            return c.json({ data: { ok: true } });
          })
          .post('/frequent', async (c) => {
            await ejecutarAlertasFrecuentes(db);
            return c.json({ data: { ok: true } });
          }),
      ),
    );

  app.route('/api/v1', v1);
  app.notFound(noEncontradoHandler);
  app.onError(manejarError);

  return app;
}

/** Tipo de la app Hono (útil para clientes tipados en el futuro). */
export type App = ReturnType<typeof crearApp>;
