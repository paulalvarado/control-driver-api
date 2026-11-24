/**
 * Cliente mínimo de Firebase Cloud Messaging (API HTTP v1).
 *
 * - Web (PWA): mensajes SOLO con `data`; el service worker construye la notificación.
 * - Android (app nativa): se agrega el bloque `notification` para que el sistema la muestre aunque
 *   la app esté cerrada; `data.url` indica la pantalla que se abre al tocarla.
 */
import { env } from '../config/env.js';
import { tokenDeServicio } from './google-auth.js';
import { logger } from './logger.js';

const ALCANCE_FCM = 'https://www.googleapis.com/auth/firebase.messaging';

/** Contenido de un push. Todos los valores viajan como texto en `data`. */
export interface MensajePush {
  title: string;
  body: string;
  /** Ruta de la app que se abre al tocarla. */
  url?: string;
  type: string;
  notificationId?: number;
  /** Id de la entidad relacionada (p. ej. el gasto detectado, para aprobarlo desde la notificación). */
  entityId?: number;
  /** Agrupa avisos del mismo tema: uno nuevo reemplaza al anterior en la bandeja. */
  tag?: string;
}

/** Resultado del envío a un token. */
export type ResultadoPush = 'enviado' | 'token-invalido' | 'error';

/**
 * true si la API tiene la cuenta de servicio de Firebase configurada en el .env.
 */
export function pushConfigurado(): boolean {
  return Boolean(env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY);
}

/**
 * Envía un push a un token de dispositivo.
 *
 * @returns `token-invalido` si FCM indica que el token ya no existe (hay que desactivarlo).
 */
export async function enviarPush(
  tokenDispositivo: string,
  plataforma: 'web' | 'android',
  mensaje: MensajePush,
): Promise<ResultadoPush> {
  if (!pushConfigurado()) return 'error';

  try {
    const acceso = await tokenDeServicio(
      { email: env.FIREBASE_CLIENT_EMAIL as string, clavePrivada: env.FIREBASE_PRIVATE_KEY as string },
      [ALCANCE_FCM],
    );
    const data = Object.fromEntries(
      Object.entries({
        ...mensaje,
        notificationId: mensaje.notificationId?.toString(),
        entityId: mensaje.entityId?.toString(),
      }).filter(([, v]) => v !== undefined),
    ) as Record<string, string>;

    const respuesta = await fetch(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${acceso}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: {
          token: tokenDispositivo,
          data,
          ...(plataforma === 'android'
            ? {
                notification: { title: mensaje.title, body: mensaje.body },
                android: { priority: 'high', notification: { channel_id: 'avisos', tag: mensaje.tag } },
              }
            : { webpush: { headers: { Urgency: 'high', TTL: '86400' } } }),
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (respuesta.ok) return 'enviado';
    const error = (await respuesta.json().catch(() => null)) as {
      error?: { status?: string; message?: string; details?: { errorCode?: string }[] };
    } | null;
    const codigo = error?.error?.details?.find((d) => d.errorCode)?.errorCode ?? error?.error?.status;
    const mensajeError = error?.error?.message ?? '';
    // INVALID_ARGUMENT también se usa para errores del mensaje; solo cuenta si se refiere al token.
    const tokenInvalido =
      respuesta.status === 404 ||
      codigo === 'UNREGISTERED' ||
      (codigo === 'INVALID_ARGUMENT' && /registration token/i.test(mensajeError));
    logger.warn('FCM rechazó el envío', { status: respuesta.status, codigo, mensaje: mensajeError, tokenInvalido });
    if (tokenInvalido) return 'token-invalido';
    return 'error';
  } catch (e) {
    logger.error('No se pudo enviar el push', { error: e instanceof Error ? e.message : String(e) });
    return 'error';
  }
}
