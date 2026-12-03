/**
 * Rutas /api/v1/work (modo trabajo: jornadas, viajes, puntos GPS) y /api/v1/live (SSE).
 */
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { type EventoEnVivo, suscribir } from '../../lib/live.js';
import { zParamId } from '../../lib/schemas.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, uidDe } from '../../middlewares/auth.js';
import { zClientId } from '../vehicles/vehicles.schemas.js';
import {
  esquemaActualizarViaje,
  esquemaIniciarJornada,
  esquemaIniciarViaje,
  esquemaLotePuntos,
  esquemaRango,
  esquemaTerminarJornada,
  esquemaTerminarViaje,
  esquemaViajeManual,
} from './work.schemas.js';
import {
  actualizarViaje,
  cancelarViaje,
  eliminarViaje,
  estadoActual,
  ingerirPuntos,
  iniciarJornada,
  iniciarViaje,
  listarJornadas,
  listarViajes,
  registrarViajeManual,
  resumenJornada,
  terminarJornada,
  terminarViaje,
} from './work.service.js';

/** Parámetro `:clientId`. */
const zParamClientId = z.object({ clientId: zClientId });

/**
 * - GET    /current                      → jornada activa (con resumen), viaje activo y último punto
 * - POST   /shifts/start                 → enciende el modo trabajo (idempotente)
 * - POST   /shifts/:clientId/end         → apaga el modo trabajo
 * - GET    /shifts                       → jornadas recientes con resumen
 * - GET    /shifts/:clientId             → resumen con viajes y recorrido
 * - POST   /trips/start                  → inicia viaje
 * - POST   /trips/:clientId/end          → termina viaje (tarifa, pago, comisión) y crea movimientos
 * - POST   /trips/:clientId/cancel       → cancela viaje activo
 * - POST   /trips/manual                 → viaje registrado a mano
 * - GET    /trips                        → viajes por rango de fechas
 * - PATCH  /trips/:id · DELETE /trips/:id → corregir / eliminar
 * - POST   /locations/batch              → lote de puntos GPS (idempotente)
 */
export function rutasTrabajo(db: Db) {
  return new Hono<EntornoSesion>()
    .get('/current', (c) => c.json({ data: estadoActual(db, uidDe(c)) }))
    .post('/shifts/start', validar('json', esquemaIniciarJornada), (c) =>
      c.json({ data: iniciarJornada(db, uidDe(c), c.req.valid('json')) }, 201),
    )
    .post('/shifts/:clientId/end', validar('param', zParamClientId), validar('json', esquemaTerminarJornada), (c) => {
      const { clientId } = c.req.valid('param');
      terminarJornada(db, uidDe(c), clientId, c.req.valid('json').endedAt);
      return c.json({ data: resumenJornada(db, uidDe(c), clientId) });
    })
    .get('/shifts', validar('query', esquemaRango), (c) => {
      const { from, to, limit } = c.req.valid('query');
      return c.json({ data: listarJornadas(db, uidDe(c), { desde: from, hasta: to, limite: limit }) });
    })
    .get('/shifts/:clientId', validar('param', zParamClientId), (c) =>
      c.json({ data: resumenJornada(db, uidDe(c), c.req.valid('param').clientId) }),
    )
    .post('/trips/start', validar('json', esquemaIniciarViaje), (c) =>
      c.json({ data: iniciarViaje(db, uidDe(c), c.req.valid('json')) }, 201),
    )
    .post('/trips/manual', validar('json', esquemaViajeManual), (c) =>
      c.json({ data: registrarViajeManual(db, uidDe(c), c.req.valid('json')) }, 201),
    )
    .post('/trips/:clientId/end', validar('param', zParamClientId), validar('json', esquemaTerminarViaje), (c) =>
      c.json({ data: terminarViaje(db, uidDe(c), c.req.valid('param').clientId, c.req.valid('json')) }),
    )
    .post('/trips/:clientId/cancel', validar('param', zParamClientId), (c) =>
      c.json({ data: cancelarViaje(db, uidDe(c), c.req.valid('param').clientId) }),
    )
    .get('/trips', validar('query', esquemaRango), (c) => {
      const { from, to, limit } = c.req.valid('query');
      return c.json({ data: listarViajes(db, uidDe(c), { desde: from, hasta: to, limite: limit }) });
    })
    .patch('/trips/:id', validar('param', zParamId), validar('json', esquemaActualizarViaje), (c) =>
      c.json({ data: actualizarViaje(db, uidDe(c), c.req.valid('param').id, c.req.valid('json')) }),
    )
    .delete('/trips/:id', validar('param', zParamId), (c) => {
      eliminarViaje(db, uidDe(c), c.req.valid('param').id);
      return c.json({ data: { ok: true } });
    })
    .post('/locations/batch', validar('json', esquemaLotePuntos), (c) =>
      c.json({ data: ingerirPuntos(db, uidDe(c), c.req.valid('json').points) }),
    );
}

/** Segundos entre latidos del SSE (Cloudflare corta conexiones inactivas ~100 s). */
const LATIDO_S = 25;

/**
 * GET /live → Server-Sent Events con la posición y los cambios de jornada y viaje en vivo del
 * usuario de la sesión (cada usuario escucha solo su canal).
 * Eventos: `position`, `shift`, `trip` y `ping` (latido).
 */
export function rutasEnVivo() {
  return new Hono<EntornoSesion>().get('/', (c) => {
    const uid = uidDe(c);
    c.header('X-Accel-Buffering', 'no');
    c.header('Cache-Control', 'no-cache');
    return streamSSE(c, async (stream) => {
      const pendientes: EventoEnVivo[] = [];
      let despertar: (() => void) | null = null;
      const cancelar = suscribir(uid, (evento) => {
        pendientes.push(evento);
        despertar?.();
      });
      stream.onAbort(() => {
        cancelar();
        despertar?.();
      });

      await stream.writeSSE({ event: 'ping', data: new Date().toISOString() });
      while (!stream.aborted) {
        await new Promise<void>((resolver) => {
          despertar = resolver;
          setTimeout(resolver, LATIDO_S * 1000);
        });
        despertar = null;
        if (stream.aborted) break;
        if (pendientes.length === 0) {
          await stream.writeSSE({ event: 'ping', data: new Date().toISOString() });
          continue;
        }
        for (const evento of pendientes.splice(0)) {
          await stream.writeSSE({ event: evento.tipo, data: JSON.stringify(evento.datos) });
        }
      }
      cancelar();
    });
  });
}
