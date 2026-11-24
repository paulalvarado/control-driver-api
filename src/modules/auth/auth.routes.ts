/**
 * Rutas /api/v1/auth: login, logout, logout-all, me y token de dispositivo.
 */
import { Hono } from 'hono';
import type { Db } from '../../db/client.js';
import { noAutorizado } from '../../lib/errors.js';
import { validar } from '../../lib/validation.js';
import { requerirSesion, type VariablesSesion } from '../../middlewares/auth.js';
import { crearLimitador, ipCliente } from '../../middlewares/rate-limit.js';
import { esquemaLogin } from './auth.schemas.js';
import {
  borrarCookieSesion,
  cerrarTodasLasSesiones,
  crearToken,
  escribirCookieSesion,
  verificarCredenciales,
} from './auth.service.js';

/** 5 intentos de login por IP cada 15 minutos. */
export const limitadorLogin = crearLimitador({ maximo: 5, ventanaMs: 15 * 60 * 1000 });

/**
 * Rutas de autenticación:
 * - POST /login        → valida credenciales y emite la cookie de sesión (limitado por IP).
 * - POST /logout       → borra la cookie de este dispositivo.
 * - POST /logout-all   → invalida las sesiones de todos los dispositivos (requiere sesión).
 * - GET  /me           → usuario de la sesión actual (requiere sesión).
 * - POST /device-token → token para el envío nativo de la app Android (requiere sesión). El
 *   servicio de ubicación usa HTTP nativo (Android frena las peticiones del WebView en segundo
 *   plano) y no comparte la cookie: manda este token como `Authorization: Bearer`. Caduca como la
 *   sesión y "Cerrar sesión en todos los dispositivos" lo invalida.
 *
 * @param db Cliente de base de datos (se inyecta para poder usar una BD en memoria en pruebas).
 */
export function rutasAuth(db: Db) {
  const sesion = requerirSesion(db);

  return new Hono<{ Variables: VariablesSesion }>()
    .post('/login', limitadorLogin.middleware, validar('json', esquemaLogin), async (c) => {
      const { username, password } = c.req.valid('json');
      if (!(await verificarCredenciales(username, password))) {
        throw noAutorizado('Usuario o contraseña incorrectos');
      }
      limitadorLogin.reiniciar(ipCliente(c));
      escribirCookieSesion(c, await crearToken(db));
      return c.json({ data: { username } });
    })
    .post('/logout', (c) => {
      borrarCookieSesion(c);
      return c.json({ data: { ok: true } });
    })
    .post('/logout-all', sesion, (c) => {
      cerrarTodasLasSesiones(db);
      borrarCookieSesion(c);
      return c.json({ data: { ok: true } });
    })
    .get('/me', sesion, (c) => c.json({ data: { username: c.get('sesion').sub } }))
    .post('/device-token', sesion, async (c) => c.json({ data: { token: await crearToken(db) } }));
}
