/**
 * Middlewares de autenticación: exigen la sesión de un usuario activo y, donde corresponde, el
 * rol de administrador. El usuario de la sesión queda en `c.get('usuario')` y todos los módulos
 * filtran sus datos por su id.
 */
import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { Db } from '../db/client.js';
import { cambioDeContrasenaRequerido, noAutorizado, prohibido } from '../lib/errors.js';
import {
  crearToken,
  debeRenovarse,
  escribirCookieSesion,
  NOMBRE_COOKIE,
  type UsuarioSesion,
  verificarToken,
} from '../modules/auth/auth.service.js';

export interface VariablesSesion {
  usuario: UsuarioSesion;
}

/** Entorno de Hono para las rutas con sesión: `new Hono<EntornoSesion>()`. */
export interface EntornoSesion {
  Variables: VariablesSesion;
}

/** Id del usuario de la sesión (atajo para los handlers). */
export const uidDe = (c: Context<EntornoSesion>) => c.get('usuario').id;

/**
 * Exige una sesión válida de un usuario activo y la renueva (sesión deslizante) si ya tiene más
 * de un día.
 *
 * @param permitirContrasenaTemporal Si es false (por defecto), un usuario que debe cambiar su
 *   contraseña temporal recibe 403 `PASSWORD_CHANGE_REQUIRED` hasta que la cambie. Las rutas de
 *   /auth lo permiten para poder consultar /me y cambiarla.
 */
export function requerirSesion(db: Db, { permitirContrasenaTemporal = false } = {}) {
  return createMiddleware<EntornoSesion>(async (c, next) => {
    // Cookie httpOnly (navegador y WebView) o, para el envío nativo de Android, Authorization: Bearer.
    const deCookie = getCookie(c, NOMBRE_COOKIE);
    const cabecera = c.req.header('authorization');
    const token = deCookie ?? (cabecera?.startsWith('Bearer ') ? cabecera.slice(7).trim() : undefined);
    const sesion = token ? await verificarToken(db, token) : null;
    if (!sesion) throw noAutorizado();

    if (deCookie && debeRenovarse(sesion.carga))
      escribirCookieSesion(c, await crearToken({ id: sesion.usuario.id, sessionVersion: sesion.carga.sv }));
    if (sesion.usuario.mustChangePassword && !permitirContrasenaTemporal) throw cambioDeContrasenaRequerido();

    c.set('usuario', sesion.usuario);
    await next();
  });
}

/** Exige que el usuario de la sesión sea administrador (va después de `requerirSesion`). */
export const requerirAdmin = createMiddleware<EntornoSesion>(async (c, next) => {
  if (c.get('usuario').role !== 'admin') throw prohibido('Solo el administrador puede hacer esto');
  await next();
});
