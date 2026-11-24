/**
 * Limitador de peticiones por IP en memoria (protege el login contra fuerza bruta).
 */
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';
import { demasiadasPeticiones } from '../lib/errors.js';

interface Ventana {
  intentos: number;
  reiniciaEn: number;
}

/** IP del cliente: detrás de Traefik (Dokploy) viene en X-Forwarded-For. */
export function ipCliente(c: Context): string {
  const reenviada = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  if (reenviada) return reenviada;
  try {
    return getConnInfo(c).remote.address ?? 'desconocida';
  } catch {
    return 'desconocida';
  }
}

/**
 * Limita peticiones por IP en una ventana fija, en memoria (un solo proceso, un solo usuario).
 * Devuelve el middleware y una función para reiniciar el contador de una IP (login correcto).
 */
export function crearLimitador({ maximo, ventanaMs }: { maximo: number; ventanaMs: number }) {
  const ventanas = new Map<string, Ventana>();

  const middleware: MiddlewareHandler = async (c, next) => {
    const ahora = Date.now();
    const ip = ipCliente(c);
    let ventana = ventanas.get(ip);

    if (!ventana || ventana.reiniciaEn <= ahora) {
      ventana = { intentos: 0, reiniciaEn: ahora + ventanaMs };
      ventanas.set(ip, ventana);
    }

    if (ventana.intentos >= maximo) {
      const segundos = Math.ceil((ventana.reiniciaEn - ahora) / 1000);
      c.header('Retry-After', String(segundos));
      throw demasiadasPeticiones(`Demasiados intentos. Intenta de nuevo en ${Math.ceil(segundos / 60)} min.`, {
        retryAfterSeconds: segundos,
      });
    }

    ventana.intentos++;
    await next();
  };

  return {
    middleware,
    reiniciar: (ip: string) => ventanas.delete(ip),
    limpiarTodo: () => ventanas.clear(),
  };
}
