/**
 * Servicio de autenticación del único usuario administrador: verificación de credenciales
 * contra el .env, emisión/validación de JWT y manejo de la cookie de sesión.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { verify as verificarArgon2 } from '@node-rs/argon2';
import type { Context } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { sign, verify } from 'hono/jwt';
import { env, esProduccion } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { guardarAjuste, leerAjuste } from '../settings/settings.service.js';

/** Nombre de la cookie httpOnly que guarda el JWT de sesión. */
export const NOMBRE_COOKIE = 'cd_session';

/** Se reemite la cookie (sesión deslizante) cuando el token tiene más de esta antigüedad. */
const RENOVAR_DESPUES_S = 24 * 60 * 60;

/** Contenido del JWT: usuario (`sub`), versión de sesión (`sv`), emisión y expiración. */
export interface CargaSesion {
  sub: string;
  sv: number;
  iat: number;
  exp: number;
  [clave: string]: unknown;
}

/** Compara en tiempo constante aunque las cadenas tengan distinta longitud. */
function igualesSeguro(a: string, b: string) {
  const hashA = createHash('sha256').update(a).digest();
  const hashB = createHash('sha256').update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

/**
 * Valida usuario y contraseña contra el .env. Siempre ejecuta argon2 para que la respuesta
 * tarde lo mismo aunque el usuario sea incorrecto.
 */
export async function verificarCredenciales(username: string, password: string) {
  const usuarioCorrecto = igualesSeguro(username, env.ADMIN_USERNAME);
  let claveCorrecta = false;
  try {
    claveCorrecta = await verificarArgon2(env.ADMIN_PASSWORD_HASH, password);
  } catch {
    claveCorrecta = false;
  }
  return usuarioCorrecto && claveCorrecta;
}

/**
 * Firma un JWT (HS256) para el administrador con la versión de sesión vigente.
 *
 * @returns El token firmado, válido por SESSION_DAYS días.
 */
export async function crearToken(db: Db) {
  const ahora = Math.floor(Date.now() / 1000);
  const carga: CargaSesion = {
    sub: env.ADMIN_USERNAME,
    sv: leerAjuste<number>(db, 'session_version'),
    iat: ahora,
    exp: ahora + env.SESSION_DAYS * 24 * 60 * 60,
  };
  return sign(carga, env.JWT_SECRET, 'HS256');
}

/** Verifica el JWT y que su versión de sesión siga vigente. Devuelve la carga o null. */
export async function verificarToken(db: Db, token: string): Promise<CargaSesion | null> {
  try {
    const carga = (await verify(token, env.JWT_SECRET, 'HS256')) as CargaSesion;
    if (carga.sub !== env.ADMIN_USERNAME) return null;
    if (carga.sv !== leerAjuste<number>(db, 'session_version')) return null;
    return carga;
  } catch {
    return null;
  }
}

/** true si el token tiene más de un día: se reemite para extender la sesión (deslizante). */
export function debeRenovarse(carga: CargaSesion) {
  return Math.floor(Date.now() / 1000) - carga.iat > RENOVAR_DESPUES_S;
}

/**
 * Escribe la cookie de sesión: httpOnly, SameSite=Lax, Secure en producción y con
 * COOKIE_DOMAIN para que sirva entre app.<dominio> y api.<dominio>.
 */
export function escribirCookieSesion(c: Context, token: string) {
  setCookie(c, NOMBRE_COOKIE, token, {
    httpOnly: true,
    secure: esProduccion,
    sameSite: 'Lax',
    path: '/',
    maxAge: env.SESSION_DAYS * 24 * 60 * 60,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  });
}

/** Elimina la cookie de sesión (mismos path y dominio con que se creó). */
export function borrarCookieSesion(c: Context) {
  deleteCookie(c, NOMBRE_COOKIE, {
    path: '/',
    secure: esProduccion,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  });
}

/** Invalida todas las sesiones emitidas hasta ahora. */
export function cerrarTodasLasSesiones(db: Db) {
  guardarAjuste(db, 'session_version', leerAjuste<number>(db, 'session_version') + 1);
}
