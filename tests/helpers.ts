/**
 * Utilidades compartidas por las pruebas de la API.
 */
import { crearApp } from '../src/app.js';
import { abrirBaseDeDatos } from '../src/db/client.js';
import { aplicarMigraciones } from '../src/db/migrate.js';
import { sembrar } from '../src/db/seed.js';

export const ORIGEN_APP = 'http://localhost:5173';
export const CONTRASENA_PRUEBA = 'clave-de-prueba-123';

/** App con una base SQLite en memoria, migrada y con datos iniciales. */
export function crearAppDePrueba() {
  const { db, sqlite } = abrirBaseDeDatos(':memory:');
  aplicarMigraciones(db);
  sembrar(db);
  return { app: crearApp({ db, sqlite }), db, sqlite };
}

/** Forma de las respuestas de la API: { data } en éxito o { error } en fallo. */
export interface CuerpoApi {
  // biome-ignore lint/suspicious/noExplicitAny: cada prueba inspecciona su propio `data`.
  data?: any;
  error?: { code: string; message: string; details?: Record<string, string> };
}

/** Lee el cuerpo JSON de una respuesta con la forma estándar de la API. */
export async function leerJson(respuesta: Response): Promise<CuerpoApi> {
  return (await respuesta.json()) as CuerpoApi;
}

/** Extrae "nombre=valor" del Set-Cookie para reenviarlo en la siguiente petición. */
export function cookieDe(respuesta: Response) {
  return respuesta.headers.get('set-cookie')?.split(';')[0] ?? '';
}

/** Petición POST con JSON y el origen de la app. */
export function postJson(ruta: string, cuerpo: unknown, cabeceras: Record<string, string> = {}) {
  return new Request(`http://localhost${ruta}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGEN_APP, ...cabeceras },
    body: JSON.stringify(cuerpo),
  });
}

/**
 * App de prueba con sesión iniciada y un cliente `pedir` que envía la cookie en cada petición.
 *
 * @example
 * const { pedir } = await sesionDePrueba();
 * const { status, body } = await pedir('POST', '/accounts', { name: 'Efectivo', type: 'cash' });
 */
export async function sesionDePrueba() {
  const contexto = crearAppDePrueba();
  const login = await contexto.app.request(
    postJson('/api/v1/auth/login', { username: 'admin', password: CONTRASENA_PRUEBA }),
  );
  const cookie = cookieDe(login);

  /** Llama a /api/v1{ruta} con la sesión y devuelve estado y cuerpo. */
  async function pedir(metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', ruta: string, cuerpo?: unknown) {
    const respuesta = await contexto.app.request(`http://localhost/api/v1${ruta}`, {
      method: metodo,
      headers: {
        cookie,
        origin: ORIGEN_APP,
        ...(cuerpo !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
    return { status: respuesta.status, body: await leerJson(respuesta) };
  }

  /** Id de una categoría sembrada por tipo y nombre. */
  async function categoria(kind: 'income' | 'expense', nombre: string): Promise<number> {
    const { body } = await pedir('GET', `/categories?kind=${kind}`);
    const encontrada = body.data.find((c: { name: string }) => c.name === nombre);
    if (!encontrada) throw new Error(`Categoría no sembrada: ${nombre}`);
    return encontrada.id;
  }

  return { ...contexto, cookie, pedir, categoria };
}
