/**
 * Servicio de autenticación: verificación de credenciales contra la tabla `users`, emisión y
 * validación de JWT y manejo de la cookie de sesión.
 *
 * El JWT lleva el id del usuario (`sub`) y su versión de sesión (`sv`). Al validar se lee el
 * usuario de la base: si se desactivó o cambió su versión de sesión (cambio de contraseña,
 * "cerrar sesión en todos los dispositivos"), el token deja de valer al instante.
 */
import { randomBytes } from 'node:crypto';
import { hash as hashArgon2, hashSync, verify as verificarArgon2 } from '@node-rs/argon2';
import { eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { sign, verify } from 'hono/jwt';
import { env, esProduccion } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { type User, users } from '../../db/schema/index.js';

/** Nombre de la cookie httpOnly que guarda el JWT de sesión. */
export const NOMBRE_COOKIE = 'cd_session';

/** Se reemite la cookie (sesión deslizante) cuando el token tiene más de esta antigüedad. */
const RENOVAR_DESPUES_S = 24 * 60 * 60;

/** Parámetros recomendados por OWASP para Argon2id (19 MiB, 2 iteraciones). */
const PARAMETROS_ARGON2 = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

/**
 * Hash de una contraseña aleatoria: se verifica contra él cuando el usuario no existe, para que
 * la respuesta tarde lo mismo y no revele qué usuarios existen.
 */
const HASH_FICTICIO = hashSync(randomBytes(16).toString('hex'), PARAMETROS_ARGON2);

/** Contenido del JWT: id del usuario (`sub`), versión de sesión (`sv`), emisión y expiración. */
export interface CargaSesion {
  sub: string;
  sv: number;
  iat: number;
  exp: number;
  [clave: string]: unknown;
}

/** Usuario de la sesión, tal como lo ven los módulos y la app. */
export interface UsuarioSesion {
  id: number;
  username: string;
  displayName: string | null;
  role: User['role'];
  mustChangePassword: boolean;
}

/** Datos públicos de un usuario (nunca el hash ni la versión de sesión). */
export function usuarioPublico(u: User): UsuarioSesion {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    mustChangePassword: u.mustChangePassword,
  };
}

/** Normaliza el usuario de acceso: sin espacios a los lados y en minúsculas. */
export const normalizarUsuario = (username: string) => username.trim().toLowerCase();

/** Hash Argon2id de una contraseña. */
export function hashContrasena(contrasena: string) {
  return hashArgon2(contrasena, PARAMETROS_ARGON2);
}

/** Verifica una contraseña contra un hash; false si el hash está vacío o es inválido. */
async function contrasenaCorrecta(hashGuardado: string, contrasena: string) {
  try {
    return await verificarArgon2(hashGuardado || HASH_FICTICIO, contrasena);
  } catch {
    return false;
  }
}

/**
 * Valida usuario y contraseña. Siempre ejecuta argon2 para que la respuesta tarde lo mismo
 * aunque el usuario no exista.
 *
 * @returns El usuario si las credenciales son correctas y está activo; si no, null.
 */
export async function verificarCredenciales(db: Db, username: string, password: string): Promise<User | null> {
  const usuario = db
    .select()
    .from(users)
    .where(eq(users.username, normalizarUsuario(username)))
    .get();
  const correcta = await contrasenaCorrecta(usuario?.passwordHash ?? '', password);
  if (!usuario?.passwordHash || !correcta || !usuario.active) return null;
  db.update(users).set({ lastLoginAt: new Date().toISOString() }).where(eq(users.id, usuario.id)).run();
  return usuario;
}

/** Verifica la contraseña actual de un usuario (para cambiarla). */
export async function verificarContrasenaDe(db: Db, uid: number, password: string) {
  const usuario = db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, uid)).get();
  return contrasenaCorrecta(usuario?.hash ?? '', password);
}

/**
 * Firma un JWT (HS256) para un usuario con su versión de sesión vigente.
 *
 * @returns El token firmado, válido por SESSION_DAYS días.
 */
export async function crearToken({ id, sessionVersion: sv }: { id: number; sessionVersion: number }) {
  const ahora = Math.floor(Date.now() / 1000);
  const carga: CargaSesion = { sub: String(id), sv, iat: ahora, exp: ahora + env.SESSION_DAYS * 24 * 60 * 60 };
  return sign(carga, env.JWT_SECRET, 'HS256');
}

/**
 * Verifica el JWT y que su usuario siga activo y con la misma versión de sesión.
 *
 * @returns La carga y el usuario, o null si el token no vale.
 */
export async function verificarToken(
  db: Db,
  token: string,
): Promise<{ carga: CargaSesion; usuario: UsuarioSesion } | null> {
  try {
    const carga = (await verify(token, env.JWT_SECRET, 'HS256')) as CargaSesion;
    const id = Number(carga.sub);
    if (!Number.isInteger(id) || id <= 0) return null;
    const usuario = db.select().from(users).where(eq(users.id, id)).get();
    if (!usuario?.active || carga.sv !== usuario.sessionVersion) return null;
    return { carga, usuario: usuarioPublico(usuario) };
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

/** Versión de sesión vigente de un usuario (para firmar tokens nuevos). */
export function versionDeSesion(db: Db, uid: number) {
  return db.select({ sv: users.sessionVersion }).from(users).where(eq(users.id, uid)).get()?.sv ?? 1;
}

/**
 * Invalida todas las sesiones del usuario emitidas hasta ahora.
 *
 * @returns La nueva versión de sesión (para emitir un token nuevo en este dispositivo).
 */
export function cerrarTodasLasSesiones(db: Db, uid: number) {
  return (
    db
      .update(users)
      .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(eq(users.id, uid))
      .returning({ sv: users.sessionVersion })
      .get()?.sv ?? 1
  );
}

/**
 * Cambia la contraseña de un usuario y cierra sus demás sesiones.
 *
 * @param temporal true cuando la pone el administrador: el usuario deberá cambiarla al entrar.
 * @returns La nueva versión de sesión.
 */
export async function cambiarContrasena(db: Db, uid: number, nueva: string, { temporal = false } = {}) {
  const passwordHash = await hashContrasena(nueva);
  db.update(users).set({ passwordHash, mustChangePassword: temporal }).where(eq(users.id, uid)).run();
  return cerrarTodasLasSesiones(db, uid);
}
