/**
 * Token de acceso de Google para una cuenta de servicio (OAuth 2.0 "JWT bearer"), sin
 * depender de `firebase-admin` ni `googleapis`: se firma un JWT RS256 con la clave privada y se
 * cambia por un access token. El token se reutiliza hasta un minuto antes de que expire.
 */
import { createSign } from 'node:crypto';

const URL_TOKEN = 'https://oauth2.googleapis.com/token';

interface CuentaDeServicio {
  email: string;
  /** Clave privada PEM (se aceptan "\n" escapados, como quedan en el .env). */
  clavePrivada: string;
}

/** Caché de tokens por combinación cuenta + alcances. */
const cache = new Map<string, { token: string; expira: number }>();

/** Codifica en base64url. */
const b64url = (datos: string | Buffer) => Buffer.from(datos).toString('base64url');

/**
 * Obtiene un access token para los alcances pedidos.
 *
 * @param cuenta Email y clave privada de la cuenta de servicio.
 * @param alcances Scopes de OAuth, p. ej. `https://www.googleapis.com/auth/firebase.messaging`.
 * @throws Error si Google rechaza las credenciales.
 */
export async function tokenDeServicio(cuenta: CuentaDeServicio, alcances: string[]): Promise<string> {
  const clave = `${cuenta.email}|${alcances.join(' ')}`;
  const guardado = cache.get(clave);
  if (guardado && guardado.expira > Date.now() + 60_000) return guardado.token;

  const ahora = Math.floor(Date.now() / 1000);
  const encabezado = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const carga = b64url(
    JSON.stringify({ iss: cuenta.email, scope: alcances.join(' '), aud: URL_TOKEN, iat: ahora, exp: ahora + 3600 }),
  );
  const firma = createSign('RSA-SHA256')
    .update(`${encabezado}.${carga}`)
    .sign(cuenta.clavePrivada.replace(/\\n/g, '\n'));
  const afirmacion = `${encabezado}.${carga}.${b64url(firma)}`;

  const respuesta = await fetch(URL_TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: afirmacion }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await respuesta.json()) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!respuesta.ok || !json.access_token) {
    throw new Error(`Google rechazó la cuenta de servicio: ${json.error_description ?? respuesta.status}`);
  }

  cache.set(clave, { token: json.access_token, expira: Date.now() + (json.expires_in ?? 3600) * 1000 });
  return json.access_token;
}
