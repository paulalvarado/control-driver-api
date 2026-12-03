/**
 * Servicio de ajustes: lectura y escritura de preferencias de cada usuario en la tabla `settings`.
 */
import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { settings } from '../../db/schema/index.js';

/** Valores por defecto de las preferencias (el seed los inserta si no existen). */
export const AJUSTES_POR_DEFECTO = {
  base_currency: 'USD',
  /** Días de trabajo de la semana, ISO (1 = lunes … 7 = domingo). Por defecto lunes a sábado. */
  work_days: [1, 2, 3, 4, 5, 6] as number[],
  /** Comisión de inDriver sugerida por viaje, en puntos básicos (10 % = 1000). */
  default_commission_bp: 1000,
  /** Hora del aviso "te faltan $X para la meta de hoy". */
  goal_reminder_time: '17:00',
  /** Días antes del vencimiento en que se avisa una cuota (0 = el mismo día). */
  debt_reminder_days: [3, 0] as number[],
  /** Saldo de la billetera de inDriver por debajo del cual se avisa (centavos). */
  wallet_low_cents: 300,
  /** Porcentaje del tanque por debajo del cual se avisa. */
  fuel_low_percent: 25,
  /** Franja sin push: las alertas se guardan pero no se envían al teléfono. */
  quiet_hours: { enabled: true, start: '22:00', end: '06:00' },
  /** Tutoriales guiados ya vistos (id@versión): no se abren solos otra vez en ningún dispositivo. */
  tutorials_seen: [] as string[],
  /** Tipos de notificación activos. */
  notification_types: {
    debt_due: true,
    goal_reminder: true,
    goal_met: true,
    wallet_low: true,
    fuel_low: true,
    weekly_summary: true,
    monthly_summary: true,
  } as Record<string, boolean>,
};

/** Claves de ajustes válidas. */
export type ClaveAjuste = keyof typeof AJUSTES_POR_DEFECTO;

/**
 * Lee un ajuste del usuario; si no existe en la base, devuelve su valor por defecto.
 *
 * @param db Cliente de base de datos.
 * @param uid Id del usuario.
 * @param clave Clave del ajuste.
 * @returns El valor guardado (JSON ya interpretado).
 */
export function leerAjuste<T = unknown>(db: Db, uid: number, clave: ClaveAjuste): T {
  const fila = db
    .select()
    .from(settings)
    .where(and(eq(settings.userId, uid), eq(settings.key, clave)))
    .get();
  return (fila?.value ?? AJUSTES_POR_DEFECTO[clave]) as T;
}

/**
 * Crea o reemplaza un ajuste del usuario.
 *
 * @param db Cliente de base de datos.
 * @param uid Id del usuario.
 * @param clave Clave del ajuste.
 * @param valor Cualquier valor serializable a JSON.
 */
export function guardarAjuste(db: Db, uid: number, clave: ClaveAjuste, valor: unknown) {
  db.insert(settings)
    .values({ userId: uid, key: clave, value: valor })
    .onConflictDoUpdate({
      target: [settings.userId, settings.key],
      set: { value: valor, updatedAt: new Date().toISOString() },
    })
    .run();
}

/**
 * Ajustes visibles para la app.
 * Los objetos se combinan con sus valores por defecto para incluir campos y tipos nuevos.
 */
export function ajustesPublicos(db: Db, uid: number) {
  return {
    baseCurrency: leerAjuste<string>(db, uid, 'base_currency'),
    workDays: leerAjuste<number[]>(db, uid, 'work_days'),
    defaultCommissionBp: leerAjuste<number>(db, uid, 'default_commission_bp'),
    goalReminderTime: leerAjuste<string>(db, uid, 'goal_reminder_time'),
    debtReminderDays: leerAjuste<number[]>(db, uid, 'debt_reminder_days'),
    walletLowCents: leerAjuste<number>(db, uid, 'wallet_low_cents'),
    fuelLowPercent: leerAjuste<number>(db, uid, 'fuel_low_percent'),
    tutorialsSeen: leerAjuste<string[]>(db, uid, 'tutorials_seen'),
    quietHours: {
      ...AJUSTES_POR_DEFECTO.quiet_hours,
      ...leerAjuste<Partial<typeof AJUSTES_POR_DEFECTO.quiet_hours>>(db, uid, 'quiet_hours'),
    },
    notificationTypes: {
      ...AJUSTES_POR_DEFECTO.notification_types,
      ...leerAjuste<Record<string, boolean>>(db, uid, 'notification_types'),
    },
  };
}
