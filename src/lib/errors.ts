/**
 * Errores de negocio de la API. Se lanzan desde servicios y rutas; el error-handler los
 * convierte en la respuesta estándar { error: { code, message, details } }.
 */
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** Códigos de error que la API devuelve en `error.code`. */
export type CodigoError =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'TOO_MANY_REQUESTS'
  | 'INTERNAL_ERROR';

/** Error de negocio con código y estado HTTP; el error-handler lo convierte en respuesta. */
export class AppError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: CodigoError,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

// Atajos para crear los errores más comunes con su estado HTTP correspondiente.

/** 401: no hay sesión o expiró. */
export const noAutorizado = (mensaje = 'Sesión no válida o expirada') => new AppError(401, 'UNAUTHORIZED', mensaje);
/** 403: la operación no está permitida (p. ej. origen no autorizado). */
export const prohibido = (mensaje = 'Operación no permitida') => new AppError(403, 'FORBIDDEN', mensaje);
/** 403: el usuario entró con una contraseña temporal y debe cambiarla antes de seguir. */
export const cambioDeContrasenaRequerido = () =>
  new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Cambia tu contraseña temporal para continuar');
/** 404: el recurso no existe. */
export const noEncontrado = (mensaje = 'Recurso no encontrado') => new AppError(404, 'NOT_FOUND', mensaje);
/** 409: la operación choca con el estado actual (p. ej. borrar una cuenta con movimientos). */
export const conflicto = (mensaje: string, details?: unknown) => new AppError(409, 'CONFLICT', mensaje, details);
/** 429: se superó el límite de peticiones. */
export const demasiadasPeticiones = (mensaje: string, details?: unknown) =>
  new AppError(429, 'TOO_MANY_REQUESTS', mensaje, details);
/** 400: datos de entrada inválidos; `details` trae el error por campo. */
export const errorValidacion = (mensaje: string, details?: unknown) =>
  new AppError(400, 'VALIDATION_ERROR', mensaje, details);
