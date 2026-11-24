/**
 * Manejadores globales de errores y rutas inexistentes.
 */
import type { ErrorHandler, NotFoundHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

/** Convierte cualquier error en { error: { code, message, details? } }. */
export const manejarError: ErrorHandler = (error, c) => {
  if (error instanceof AppError) {
    return c.json({ error: { code: error.code, message: error.message, details: error.details } }, error.status);
  }

  if (error instanceof HTTPException) {
    const code = error.status === 401 ? 'UNAUTHORIZED' : error.status === 404 ? 'NOT_FOUND' : 'VALIDATION_ERROR';
    return c.json({ error: { code, message: error.message || 'Petición inválida' } }, error.status);
  }

  logger.error('Error no controlado', {
    metodo: c.req.method,
    ruta: c.req.path,
    error: error instanceof Error ? (error.stack ?? error.message) : String(error),
  });
  return c.json({ error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' } }, 500);
};

export const noEncontradoHandler: NotFoundHandler = (c) =>
  c.json({ error: { code: 'NOT_FOUND', message: `Ruta no encontrada: ${c.req.method} ${c.req.path}` } }, 404);
