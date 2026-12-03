/**
 * Servicio de usuarios: registro con código de invitación y lo que puede hacer el
 * administrador (invitar, desactivar y restablecer contraseñas).
 *
 * El administrador gestiona cuentas, pero NO ve los datos de los conductores (movimientos,
 * viajes, ubicación): ningún endpoint de este módulo los devuelve (decisión D-034).
 */
import { createHash, randomInt } from 'node:crypto';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db/client.js';
import { invitations, users } from '../../db/schema/index.js';
import { sembrarUsuario } from '../../db/seed.js';
import { conflicto, errorValidacion, noEncontrado } from '../../lib/errors.js';
import { cambiarContrasena, cerrarTodasLasSesiones, hashContrasena, usuarioPublico } from '../auth/auth.service.js';
import type { DatosRegistro } from './users.schemas.js';

/** Alfabeto de los códigos: sin 0/O, 1/I/L ni 5/S para que se puedan dictar sin confusión. */
const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRTUVWXYZ2346789';

/** Alfabeto de las contraseñas temporales (mismo criterio, con minúsculas). */
const ALFABETO_TEMPORAL = 'abcdefghjkmnpqrtuvwxyzABCDEFGHJKMNPQRTUVWXYZ2346789';

/** Texto aleatorio criptográficamente seguro de `largo` caracteres del alfabeto. */
function aleatorio(alfabeto: string, largo: number) {
  return Array.from({ length: largo }, () => alfabeto[randomInt(alfabeto.length)]).join('');
}

/** SHA-256 de un código ya normalizado (8 caracteres en mayúsculas, sin guion). */
const hashCodigo = (codigo: string) => createHash('sha256').update(codigo).digest('hex');

// ---------------------------------------------------------------------------------------------
// Registro
// ---------------------------------------------------------------------------------------------

/**
 * Registra un conductor con un código de invitación vigente: crea el usuario, marca la
 * invitación como usada y siembra sus datos iniciales, todo en una transacción.
 *
 * @throws 400 si el código no existe, ya se usó, se revocó o venció; 409 si el usuario ya existe.
 */
export async function registrarConInvitacion(db: Db, datos: DatosRegistro) {
  // El hash (lento) se calcula antes de abrir la transacción: better-sqlite3 es síncrono.
  const passwordHash = await hashContrasena(datos.password);
  const ahora = new Date().toISOString();

  return db.transaction((tx) => {
    const invitacion = tx
      .select()
      .from(invitations)
      .where(eq(invitations.codeHash, hashCodigo(datos.code)))
      .get();
    if (!invitacion || invitacion.usedAt || invitacion.revokedAt || invitacion.expiresAt <= ahora) {
      throw errorValidacion('El código de invitación no es válido o ya venció', { code: 'Código inválido' });
    }
    const existe = tx.select({ id: users.id }).from(users).where(eq(users.username, datos.username)).get();
    if (existe) throw conflicto('Ese usuario ya está en uso', { username: 'Elige otro usuario' });

    const usuario = tx
      .insert(users)
      .values({
        username: datos.username,
        displayName: datos.displayName ?? null,
        passwordHash,
        role: 'driver',
        lastLoginAt: ahora,
      })
      .returning()
      .get();
    tx.update(invitations).set({ usedAt: ahora, usedBy: usuario.id }).where(eq(invitations.id, invitacion.id)).run();
    // better-sqlite3 anida la transacción del seed como SAVEPOINT dentro de esta.
    sembrarUsuario(db, usuario.id);
    return usuario;
  });
}

/** Cambia el nombre visible del propio usuario. */
export function actualizarPerfil(db: Db, uid: number, displayName: string | null | undefined) {
  const usuario = db
    .update(users)
    .set({ displayName: displayName ?? null })
    .where(eq(users.id, uid))
    .returning()
    .get();
  if (!usuario) throw noEncontrado('El usuario no existe');
  return usuarioPublico(usuario);
}

// ---------------------------------------------------------------------------------------------
// Administración de usuarios
// ---------------------------------------------------------------------------------------------

/** Usuarios (solo datos de la cuenta, nunca sus movimientos ni ubicaciones). */
export function listarUsuarios(db: Db) {
  return db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      active: users.active,
      mustChangePassword: users.mustChangePassword,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(asc(users.role), asc(users.username))
    .all();
}

/** Usuario por id o 404; impide que el administrador se modifique a sí mismo desde aquí. */
function usuarioAjeno(db: Db, adminId: number, id: number) {
  if (id === adminId) throw conflicto('No puedes hacer esto con tu propia cuenta');
  const usuario = db.select().from(users).where(eq(users.id, id)).get();
  if (!usuario) throw noEncontrado('El usuario no existe');
  return usuario;
}

/** Activa o desactiva un usuario. Al desactivarlo se cierran todas sus sesiones al instante. */
export function cambiarEstadoUsuario(db: Db, adminId: number, id: number, activo: boolean) {
  usuarioAjeno(db, adminId, id);
  db.update(users).set({ active: activo }).where(eq(users.id, id)).run();
  if (!activo) cerrarTodasLasSesiones(db, id);
  return listarUsuarios(db).find((u) => u.id === id);
}

/**
 * Restablece la contraseña de un usuario con una temporal que se muestra una sola vez. El
 * usuario deberá cambiarla al entrar y sus sesiones abiertas se cierran.
 */
export async function restablecerContrasena(db: Db, adminId: number, id: number) {
  usuarioAjeno(db, adminId, id);
  const temporal = aleatorio(ALFABETO_TEMPORAL, 12);
  await cambiarContrasena(db, id, temporal, { temporal: true });
  return { temporaryPassword: temporal };
}

// ---------------------------------------------------------------------------------------------
// Invitaciones
// ---------------------------------------------------------------------------------------------

/** Estado de una invitación a partir de sus fechas. */
function estadoInvitacion(i: { usedAt: string | null; revokedAt: string | null; expiresAt: string }, ahora: string) {
  if (i.usedAt) return 'used' as const;
  if (i.revokedAt) return 'revoked' as const;
  if (i.expiresAt <= ahora) return 'expired' as const;
  return 'pending' as const;
}

/** Invitaciones, de la más reciente a la más antigua (sin el código: solo se ve al crearla). */
export function listarInvitaciones(db: Db) {
  const ahora = new Date().toISOString();
  const usadaPor = alias(users, 'usada_por');
  return db
    .select({
      id: invitations.id,
      note: invitations.note,
      createdAt: invitations.createdAt,
      expiresAt: invitations.expiresAt,
      usedAt: invitations.usedAt,
      revokedAt: invitations.revokedAt,
      usedByUsername: usadaPor.username,
    })
    .from(invitations)
    .leftJoin(usadaPor, eq(invitations.usedBy, usadaPor.id))
    .orderBy(desc(invitations.createdAt), desc(invitations.id))
    .limit(100)
    .all()
    .map((i) => ({ ...i, status: estadoInvitacion(i, ahora) }));
}

/**
 * Crea una invitación de un solo uso.
 *
 * @returns La invitación con el código en claro ("ABCD-EFGH"), que no se vuelve a mostrar.
 */
export function crearInvitacion(db: Db, adminId: number, datos: { note?: string | null; expiresInDays: number }) {
  const codigo = aleatorio(ALFABETO_CODIGO, 8);
  const expiresAt = new Date(Date.now() + datos.expiresInDays * 86_400_000).toISOString();
  const creada = db
    .insert(invitations)
    .values({ codeHash: hashCodigo(codigo), note: datos.note ?? null, createdBy: adminId, expiresAt })
    .returning()
    .get();
  return {
    id: creada.id,
    note: creada.note,
    expiresAt: creada.expiresAt,
    createdAt: creada.createdAt,
    status: 'pending' as const,
    code: `${codigo.slice(0, 4)}-${codigo.slice(4)}`,
  };
}

/** Revoca una invitación que todavía no se usó. */
export function revocarInvitacion(db: Db, id: number) {
  const revocada = db
    .update(invitations)
    .set({ revokedAt: new Date().toISOString() })
    .where(and(eq(invitations.id, id), isNull(invitations.usedAt), isNull(invitations.revokedAt)))
    .returning({ id: invitations.id })
    .get();
  if (!revocada) throw noEncontrado('La invitación no existe o ya no está pendiente');
}
