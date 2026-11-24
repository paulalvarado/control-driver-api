/**
 * Middleware de autenticación: exige la cookie de sesión del administrador.
 */
import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { Db } from '../db/client.js';
import { noAutorizado } from '../lib/errors.js';
import {
  type CargaSesion,
  crearToken,
  debeRenovarse,
  escribirCookieSesion,
  NOMBRE_COOKIE,
  verificarToken,
} from '../modules/auth/auth.service.js';

export interface VariablesSesion {
  sesion: CargaSesion;
}

/** Exige una sesión válida y la renueva (sesión deslizante) si ya tiene más de un día. */
export function requerirSesion(db: Db) {
  return createMiddleware<{ Variables: VariablesSesion }>(async (c, next) => {
    // Cookie httpOnly (navegador y WebView) o, para el envío nativo de Android, Authorization: Bearer.
    const deCookie = getCookie(c, NOMBRE_COOKIE);
    const cabecera = c.req.header('authorization');
    const token = deCookie ?? (cabecera?.startsWith('Bearer ') ? cabecera.slice(7).trim() : undefined);
    const carga = token ? await verificarToken(db, token) : null;
    if (!carga) throw noAutorizado();

    if (deCookie && debeRenovarse(carga)) escribirCookieSesion(c, await crearToken(db));

    c.set('sesion', carga);
    await next();
  });
}
