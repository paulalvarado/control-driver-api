/**
 * Configuración de la API a partir de variables de entorno (único .env del repo).
 */
import { z } from 'zod';

/**
 * Quita comillas simples o dobles que envuelvan el valor. Docker Compose las elimina al leer
 * el .env, pero `docker run --env-file` y algunos paneles las pasan literales.
 */
const sinComillas = (valor: unknown) =>
  typeof valor === 'string' ? valor.trim().replace(/^(['"])([\s\S]*)\1$/, '$2') : valor;

/**
 * Variables de entorno de la API. Se validan al arrancar: si falta una obligatoria o es
 * inválida, el proceso termina mostrando cuál es (ver docs/entorno-docker.md).
 */
const esquema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  APP_URL: z.url(),
  API_URL: z.url(),
  COOKIE_DOMAIN: z.string().optional().default(''),
  APP_TIMEZONE: z.string().default('America/El_Salvador'),
  DATABASE_PATH: z.string().min(1).default('/data/control-driver.db'),

  ADMIN_USERNAME: z.string().min(1),
  ADMIN_PASSWORD_HASH: z.preprocess(
    sinComillas,
    z.string().startsWith('$argon2', 'Debe ser un hash Argon2 (npm run hash-password)'),
  ),
  JWT_SECRET: z.string().min(32, 'Usa al menos 32 caracteres aleatorios'),
  SESSION_DAYS: z.coerce.number().int().positive().default(30),

  // Push (cuenta de servicio de Firebase): opcional; sin ella los avisos solo quedan en la app.
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  FIREBASE_PRIVATE_KEY: z.preprocess(sinComillas, z.string().optional()),

  // Jobs programados
  ALERTS_CRON: z.string().default('0 8 * * *'),
  FREQUENT_ALERTS_CRON: z.string().default('*/15 * * * *'),
  BACKUP_CRON: z.string().default('0 3 * * *'),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().positive().default(30),

  // Rastreo
  LOCATION_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
});

/** Configuración ya validada y tipada. */
export type Env = z.infer<typeof esquema>;

/**
 * Valida `process.env`. Si hay errores, los lista y termina el proceso: es preferible no
 * arrancar a funcionar con una configuración incompleta.
 */
function cargarEnv(): Env {
  const resultado = esquema.safeParse(process.env);
  if (!resultado.success) {
    const detalle = resultado.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    console.error(`Variables de entorno inválidas:\n${detalle}`);
    process.exit(1);
  }
  return resultado.data;
}

/** Configuración de la API, cargada una sola vez al importar este módulo. */
export const env = cargarEnv();

/** true cuando NODE_ENV=production (cookies Secure, logs en JSON). */
export const esProduccion = env.NODE_ENV === 'production';
