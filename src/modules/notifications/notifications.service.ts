/**
 * Servicio de notificaciones: guarda el aviso en el historial del usuario y lo envía por push a
 * sus dispositivos activos.
 *
 * Reglas:
 * - `dedupeKey` evita enviar dos veces el mismo aviso (los jobs pueden correr más de una vez).
 * - Si el tipo está desactivado en Ajustes, no se guarda ni se envía.
 * - Dentro del horario de silencio el aviso se guarda pero no se envía al teléfono.
 * - Los tokens que FCM marca como inválidos se desactivan.
 */
import { and, count, desc, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { type Notification, notifications, pushDevices, type TipoNotificacion } from '../../db/schema/index.js';
import { enFranjaHoraria, horaActual } from '../../lib/dates.js';
import { enviarPush, pushConfigurado } from '../../lib/fcm.js';
import { logger } from '../../lib/logger.js';
import { ajustesPublicos } from '../settings/settings.service.js';

/** Datos para crear un aviso. */
export interface NuevoAviso {
  type: TipoNotificacion;
  title: string;
  body: string;
  url?: string;
  entityType?: string;
  entityId?: number;
  dedupeKey?: string;
  /** Ignora la preferencia del tipo y el horario de silencio (se usa para la prueba). */
  forzar?: boolean;
}

/**
 * Crea un aviso para un usuario y lo envía por push a sus dispositivos.
 *
 * @returns El aviso creado, o null si estaba duplicado o el tipo está desactivado.
 */
export async function notificar(db: Db, uid: number, aviso: NuevoAviso): Promise<Notification | null> {
  const ajustes = ajustesPublicos(db, uid);
  if (!aviso.forzar && ajustes.notificationTypes[aviso.type] === false) return null;

  const creado = db
    .insert(notifications)
    .values({
      userId: uid,
      type: aviso.type,
      title: aviso.title,
      body: aviso.body,
      url: aviso.url ?? null,
      entityType: aviso.entityType ?? null,
      entityId: aviso.entityId ?? null,
      dedupeKey: aviso.dedupeKey ?? null,
    })
    .onConflictDoNothing({ target: [notifications.userId, notifications.dedupeKey] })
    .returning()
    .get();
  if (!creado) return null; // Ya se había enviado.

  const silencio =
    !aviso.forzar &&
    ajustes.quietHours.enabled &&
    enFranjaHoraria(horaActual(), ajustes.quietHours.start, ajustes.quietHours.end);
  if (silencio || !pushConfigurado()) return creado;

  const dispositivos = db
    .select()
    .from(pushDevices)
    .where(and(eq(pushDevices.userId, uid), eq(pushDevices.active, true)))
    .all();
  for (const dispositivo of dispositivos) {
    const resultado = await enviarPush(dispositivo.fcmToken, dispositivo.platform, {
      title: creado.title,
      body: creado.body,
      url: creado.url ?? '/notificaciones',
      type: creado.type,
      notificationId: creado.id,
      entityId: creado.entityId ?? undefined,
      tag: creado.entityType && creado.entityId ? `${creado.entityType}-${creado.entityId}` : creado.type,
    });
    if (resultado === 'token-invalido') {
      db.update(pushDevices).set({ active: false }).where(eq(pushDevices.id, dispositivo.id)).run();
      logger.info('Token de push inválido: dispositivo desactivado', { id: dispositivo.id });
    }
  }
  if (dispositivos.length > 0)
    db.update(notifications).set({ pushed: true }).where(eq(notifications.id, creado.id)).run();
  return creado;
}

/**
 * Historial de avisos, del más reciente al más antiguo.
 */
export function listarNotificaciones(db: Db, uid: number, { soloNoLeidas = false, limite = 50 } = {}) {
  return db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, uid), soloNoLeidas ? isNull(notifications.readAt) : undefined))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limite)
    .all();
}

/** Cantidad de avisos sin leer (para el punto rojo de la campana). */
export function contarNoLeidas(db: Db, uid: number): number {
  return (
    db
      .select({ n: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, uid), isNull(notifications.readAt)))
      .get()?.n ?? 0
  );
}

/** Marca un aviso como leído. */
export function marcarLeida(db: Db, uid: number, id: number) {
  db.update(notifications)
    .set({ readAt: new Date().toISOString() })
    .where(and(eq(notifications.id, id), eq(notifications.userId, uid), isNull(notifications.readAt)))
    .run();
}

/** Marca todos los avisos como leídos. */
export function marcarTodasLeidas(db: Db, uid: number) {
  db.update(notifications)
    .set({ readAt: new Date().toISOString() })
    .where(and(eq(notifications.userId, uid), isNull(notifications.readAt)))
    .run();
}
