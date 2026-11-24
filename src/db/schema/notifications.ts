/**
 * Modelos `push_devices` (dispositivos con token de Firebase Cloud Messaging) y `notifications`
 * (historial de avisos; también se ven en el centro de notificaciones de la app aunque el push
 * no llegue).
 */
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { ahoraIso, booleano, columnasBase } from './_columnas.js';

export const pushDevices = sqliteTable(
  'push_devices',
  {
    ...columnasBase,
    fcmToken: text('fcm_token').notNull(),
    /** Nombre amigable ("Android · app", "Windows · Chrome"). */
    label: text('label').notNull(),
    /** web = PWA en el navegador (push del service worker); android = app nativa (Capacitor). */
    platform: text('platform', { enum: ['web', 'android'] })
      .notNull()
      .default('web'),
    lastSeenAt: text('last_seen_at').notNull().default(ahoraIso),
    /** Se desactiva si FCM informa que el token ya no es válido. */
    active: booleano('active').notNull().default(true),
  },
  (t) => [uniqueIndex('push_devices_token_unique').on(t.fcmToken)],
);

/** Tipos de notificación (cada uno se puede activar/desactivar en Ajustes). */
export const TIPOS_NOTIFICACION = [
  'debt_due',
  'goal_reminder',
  'goal_met',
  'wallet_low',
  'fuel_low',
  'weekly_summary',
  'monthly_summary',
  'test',
] as const;

export const notifications = sqliteTable(
  'notifications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    type: text('type', { enum: TIPOS_NOTIFICACION }).notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    /** Ruta de la app que se abre al tocar la notificación. */
    url: text('url'),
    entityType: text('entity_type'),
    entityId: integer('entity_id'),
    /** Clave única para no enviar dos veces el mismo aviso (p. ej. "debt_due:4:2026-11-22:3"). */
    dedupeKey: text('dedupe_key'),
    /** true si se intentó enviar por push a al menos un dispositivo. */
    pushed: booleano('pushed').notNull().default(false),
    createdAt: text('created_at').notNull().default(ahoraIso),
    readAt: text('read_at'),
  },
  (t) => [uniqueIndex('notifications_dedupe_unique').on(t.dedupeKey), index('notifications_read_idx').on(t.readAt)],
);

export type PushDevice = typeof pushDevices.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type TipoNotificacion = (typeof TIPOS_NOTIFICACION)[number];
