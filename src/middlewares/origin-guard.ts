/**
 * Middleware anti-CSRF: valida el origen y el tipo de contenido de las escrituras.
 */
import { createMiddleware } from 'hono/factory';
import { prohibido } from '../lib/errors.js';

const METODOS_ESCRITURA = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Protección CSRF complementaria a la cookie SameSite=Lax:
 * - si el navegador envía Origin en una escritura, debe ser uno de los permitidos;
 * - las escrituras con cuerpo deben ser JSON (un formulario HTML no puede enviar JSON).
 *
 * @param origenesPermitidos URLs cuyo origen puede hacer escrituras (APP_URL y API_URL).
 */
export function protegerOrigen(origenesPermitidos: string[]) {
  const permitidos = new Set(origenesPermitidos.map((o) => new URL(o).origin));

  return createMiddleware(async (c, next) => {
    if (!METODOS_ESCRITURA.has(c.req.method)) return next();

    const origen = c.req.header('origin');
    if (origen && !permitidos.has(origen)) throw prohibido('Origen no permitido');

    // Un formulario o un fetch "simple" siempre declaran Content-Type (form, multipart o
    // text/plain); cualquier tipo distinto de JSON se rechaza.
    const tipo = c.req.header('content-type');
    if (tipo && !tipo.toLowerCase().startsWith('application/json')) {
      throw prohibido('Las escrituras deben enviarse como application/json');
    }

    await next();
  });
}
