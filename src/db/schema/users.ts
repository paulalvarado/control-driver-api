/**
 * Modelos `users` e `invitations`: conductores con su propia información y códigos de
 * invitación para registrarse (multiusuario, decisión D-033).
 *
 * Todas las tablas de datos llevan `user_id` (ver `refUsuario`): cada consulta se filtra por el
 * usuario de la sesión, así un conductor nunca ve lo de otro.
 */
import { type AnySQLiteColumn, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { booleano, columnasBase } from './_columnas.js';

/** admin = gestiona cuentas e invitaciones (además de sus propios datos); driver = conductor. */
export const ROLES_USUARIO = ['admin', 'driver'] as const;

export const users = sqliteTable(
  'users',
  {
    ...columnasBase,
    /** Usuario de acceso, siempre en minúsculas. */
    username: text('username').notNull(),
    displayName: text('display_name'),
    /** Hash Argon2id. Vacío solo en el administrador recién migrado, antes de tomarlo del .env. */
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ROLES_USUARIO }).notNull().default('driver'),
    /** Un usuario desactivado no puede iniciar sesión y sus sesiones dejan de valer. */
    active: booleano('active').notNull().default(true),
    /** Se incrementa para cerrar todas las sesiones (cambio de contraseña, desactivación…). */
    sessionVersion: integer('session_version').notNull().default(1),
    /** true tras un restablecimiento: debe cambiar la contraseña temporal antes de seguir. */
    mustChangePassword: booleano('must_change_password').notNull().default(false),
    lastLoginAt: text('last_login_at'),
  },
  (t) => [uniqueIndex('users_username_unique').on(t.username)],
);

/**
 * Columna `user_id` que comparten todas las tablas de datos. Borrar un usuario borra sus datos
 * (la app no lo ofrece: solo desactiva).
 */
export const refUsuario = () =>
  integer('user_id')
    .notNull()
    .references((): AnySQLiteColumn => users.id, { onDelete: 'cascade' });

export const invitations = sqliteTable(
  'invitations',
  {
    ...columnasBase,
    /** SHA-256 del código: el código en claro solo se muestra una vez al crearlo. */
    codeHash: text('code_hash').notNull(),
    /** Para quién es (p. ej. "Carlos"), solo para que el admin lo reconozca. */
    note: text('note'),
    createdBy: integer('created_by')
      .notNull()
      .references((): AnySQLiteColumn => users.id, { onDelete: 'cascade' }),
    expiresAt: text('expires_at').notNull(),
    usedAt: text('used_at'),
    usedBy: integer('used_by').references((): AnySQLiteColumn => users.id, { onDelete: 'set null' }),
    revokedAt: text('revoked_at'),
  },
  (t) => [uniqueIndex('invitations_code_unique').on(t.codeHash), index('invitations_created_idx').on(t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Invitation = typeof invitations.$inferSelect;
export type RolUsuario = (typeof ROLES_USUARIO)[number];
