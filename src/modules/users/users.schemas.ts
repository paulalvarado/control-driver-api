/**
 * Esquemas de validación de usuarios: registro con invitación, cambio de contraseña y las
 * operaciones del administrador.
 */
import { z } from 'zod';
import { zTextoOpcional } from '../../lib/schemas.js';

/** Usuario de acceso: 3–30 caracteres, letras minúsculas, números, punto, guion o guion bajo. */
export const zUsuario = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,30}$/, 'Usa de 3 a 30 letras, números, punto o guion (sin espacios)');

/** Contraseña nueva: al menos 10 caracteres (misma regla que el script hash-password). */
export const zContrasenaNueva = z
  .string()
  .min(10, 'Usa al menos 10 caracteres')
  .max(200, 'La contraseña es demasiado larga');

/** Código de invitación "ABCD-EFGH" (se aceptan minúsculas, espacios y sin guion). */
export const zCodigoInvitacion = z
  .string()
  .trim()
  .toUpperCase()
  .transform((v) => v.replace(/[^A-Z0-9]/g, ''))
  .pipe(z.string().length(8, 'El código tiene 8 caracteres'));

/** Cuerpo de POST /auth/register. */
export const esquemaRegistro = z.object({
  code: zCodigoInvitacion,
  username: zUsuario,
  password: zContrasenaNueva,
  displayName: zTextoOpcional(60),
});

/** Cuerpo de POST /auth/change-password. */
export const esquemaCambioContrasena = z.object({
  currentPassword: z.string().min(1, 'Ingresa tu contraseña actual').max(500),
  newPassword: zContrasenaNueva,
});

/** Cuerpo de PATCH /auth/me (datos propios). */
export const esquemaPerfil = z.object({ displayName: zTextoOpcional(60) });

/** Cuerpo de POST /admin/invitations. */
export const esquemaCrearInvitacion = z.object({
  note: zTextoOpcional(60),
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

/** Cuerpo de PATCH /admin/users/:id. */
export const esquemaActualizarUsuario = z.object({ active: z.boolean() });

export type DatosRegistro = z.infer<typeof esquemaRegistro>;
