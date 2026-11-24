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
    const token = getCookie(c, NOMBRE_COOKIE);
    const carga = token ? await verificarToken(db, token) : null;
    if (!carga) throw noAutorizado();

    if (debeRenovarse(carga)) escribirCookieSesion(c, await crearToken(db));

    c.set('sesion', carga);
    await next();
  });
}
