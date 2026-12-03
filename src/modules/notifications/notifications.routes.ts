/**
 * Rutas /api/v1/notifications (historial) y /api/v1/push (dispositivos y prueba de envío).
 */
import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { pushDevices } from '../../db/schema/index.js';
import { noEncontrado } from '../../lib/errors.js';
import { pushConfigurado } from '../../lib/fcm.js';
import { zBooleanoQuery, zParamId } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import {
  contarNoLeidas,
  listarNotificaciones,
  marcarLeida,
  marcarTodasLeidas,
  notificar,
} from './notifications.service.js';

/**
 * - GET  /?unread=true   → historial (máx. 50) y cantidad sin leer
 * - POST /:id/read       → marcar leída
 * - POST /read-all       → marcar todas leídas
 */
export function rutasNotificaciones(db: Db) {
  return new Hono<EntornoSesion>()
    .get('/', validar('query', z.object({ unread: zBooleanoQuery })), (c) =>
      c.json({
        data: {
          items: listarNotificaciones(db, uidDe(c), { soloNoLeidas: c.req.valid('query').unread }),
          unreadCount: contarNoLeidas(db, uidDe(c)),
        },
      }),
    )
    .post('/read-all', (c) => {
      marcarTodasLeidas(db, uidDe(c));
      return c.json({ data: { ok: true } });
    })
    .post('/:id/read', validar('param', zParamId), (c) => {
      marcarLeida(db, uidDe(c), c.req.valid('param').id);
      return c.json({ data: { ok: true } });
    });
}

/** Cuerpo de POST /push/devices. */
const esquemaDispositivo = z.object({
  token: z.string().min(20).max(4096),
  label: z.string().trim().min(1).max(80),
  /** web = PWA (service worker); android = app nativa. */
  platform: z.enum(['web', 'android']).default('web'),
});

/**
 * - GET    /status       → `{ configured }`: si la API puede enviar push
 * - GET    /devices      → dispositivos registrados del usuario
 * - POST   /devices      → registra o refresca el token de este dispositivo (si el teléfono estaba
 *                          registrado con otra cuenta, pasa a la de esta sesión)
 * - DELETE /devices/:id  → revoca un dispositivo
 * - POST   /test         → envía una notificación de prueba a los dispositivos del usuario
 */
export function rutasPush(db: Db) {
  return new Hono<EntornoSesion>()
    .get('/status', (c) => c.json({ data: { configured: pushConfigurado() } }))
    .get('/devices', (c) =>
      c.json({
        data: db
          .select({
            id: pushDevices.id,
            label: pushDevices.label,
            platform: pushDevices.platform,
            active: pushDevices.active,
            lastSeenAt: pushDevices.lastSeenAt,
            createdAt: pushDevices.createdAt,
          })
          .from(pushDevices)
          .where(eq(pushDevices.userId, uidDe(c)))
          .orderBy(desc(pushDevices.lastSeenAt))
          .all(),
      }),
    )
    .post('/devices', validar('json', esquemaDispositivo), (c) => {
      const { token, label, platform } = c.req.valid('json');
      const ahora = new Date().toISOString();
      const dispositivo = db
        .insert(pushDevices)
        .values({ userId: uidDe(c), fcmToken: token, label, platform })
        .onConflictDoUpdate({
          target: pushDevices.fcmToken,
          set: { userId: uidDe(c), label, platform, lastSeenAt: ahora, active: true },
        })
        .returning({ id: pushDevices.id, label: pushDevices.label, active: pushDevices.active })
        .get();
      return c.json({ data: dispositivo }, 201);
    })
    .delete('/devices/:id', validar('param', zParamId), (c) => {
      const borrado = db
        .delete(pushDevices)
        .where(and(eq(pushDevices.id, c.req.valid('param').id), eq(pushDevices.userId, uidDe(c))))
        .returning()
        .get();
      if (!borrado) throw noEncontrado('El dispositivo no existe');
      return c.json({ data: { ok: true } });
    })
    .post('/test', async (c) => {
      const aviso = await notificar(db, uidDe(c), {
        type: 'test',
        title: 'Notificaciones activas',
        body: 'Así te llegarán los avisos de Control Driver.',
        url: '/ajustes',
        forzar: true,
      });
      return c.json({ data: { ok: true, configured: pushConfigurado(), notificationId: aviso?.id ?? null } });
    });
}
