/**
 * Esquemas de validación del módulo de autenticación.
 */
import { z } from 'zod';

/** Cuerpo de POST /auth/login. */
export const esquemaLogin = z.object({
  username: z.string().trim().min(1, 'Ingresa tu usuario').max(200),
  password: z.string().min(1, 'Ingresa tu contraseña').max(500),
});

export type DatosLogin = z.infer<typeof esquemaLogin>;
