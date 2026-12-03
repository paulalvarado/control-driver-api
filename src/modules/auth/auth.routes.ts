/**
 * Rutas /api/v1/auth: login, registro con invitación, logout, logout-all, me, cambio de
 * contraseña y token de dispositivo.
 */
import { Hono } from 'hono';
import type { Db } from '../../db/client.js';
import { errorValidacion, noAutorizado } from '../../lib/errors.js';
import { validar } from '../../lib/validation.js';
import { type EntornoSesion, requerirSesion, uidDe } from '../../middlewares/auth.js';
import { crearLimitador, ipCliente } from '../../middlewares/rate-limit.js';
import { esquemaCambioContrasena, esquemaPerfil, esquemaRegistro } from '../users/users.schemas.js';
import { actualizarPerfil, registrarConInvitacion } from '../users/users.service.js';
import { esquemaLogin } from './auth.schemas.js';
import {
  borrarCookieSesion,
  cambiarContrasena,
  cerrarTodasLasSesiones,
  crearToken,
  escribirCookieSesion,
  usuarioPublico,
  verificarContrasenaDe,
  verificarCredenciales,
  versionDeSesion,
} from './auth.service.js';

/** 5 intentos de login por IP cada 15 minutos. */
export const limitadorLogin = crearLimitador({ maximo: 5, ventanaMs: 15 * 60 * 1000 });

/** 10 intentos de registro por IP por hora (frena la prueba de códigos de invitación). */
export const limitadorRegistro = crearLimitador({ maximo: 10, ventanaMs: 60 * 60 * 1000 });

/** 5 intentos de cambio de contraseña por IP cada 15 minutos (pide la contraseña actual). */
const limitadorCambio = crearLimitador({ maximo: 5, ventanaMs: 15 * 60 * 1000 });

/**
 * Rutas de autenticación:
 * - POST  /login           → valida credenciales y emite la cookie de sesión (limitado por IP).
 * - POST  /register        → crea una cuenta de conductor con un código de invitación e inicia sesión.
 * - POST  /logout          → borra la cookie de este dispositivo.
 * - POST  /logout-all      → invalida las sesiones del usuario en todos sus dispositivos.
 * - GET   /me              → usuario de la sesión (id, usuario, nombre, rol, si debe cambiar la contraseña).
 * - PATCH /me              → cambia el nombre visible.
 * - POST  /change-password → cambia la contraseña (cierra las demás sesiones y renueva la de aquí).
 * - POST  /device-token    → token para el envío nativo de la app Android. El servicio de ubicación
 *   usa HTTP nativo (Android frena las peticiones del WebView en segundo plano) y no comparte la
 *   cookie: manda este token como `Authorization: Bearer`. Caduca como la sesión y "Cerrar sesión
 *   en todos los dispositivos" lo invalida.
 *
 * /me y /change-password aceptan una sesión con contraseña temporal; el resto de la API no.
 *
 * @param db Cliente de base de datos (se inyecta para poder usar una BD en memoria en pruebas).
 */
export function rutasAuth(db: Db) {
  const sesion = requerirSesion(db);
  const sesionTemporal = requerirSesion(db, { permitirContrasenaTemporal: true });

  return new Hono<EntornoSesion>()
    .post('/login', limitadorLogin.middleware, validar('json', esquemaLogin), async (c) => {
      const { username, password } = c.req.valid('json');
      const usuario = await verificarCredenciales(db, username, password);
      if (!usuario) throw noAutorizado('Usuario o contraseña incorrectos');
      limitadorLogin.reiniciar(ipCliente(c));
      escribirCookieSesion(c, await crearToken(usuario));
      return c.json({ data: usuarioPublico(usuario) });
    })
    .post('/register', limitadorRegistro.middleware, validar('json', esquemaRegistro), async (c) => {
      const usuario = await registrarConInvitacion(db, c.req.valid('json'));
      escribirCookieSesion(c, await crearToken(usuario));
      return c.json({ data: usuarioPublico(usuario) }, 201);
    })
    .post('/logout', (c) => {
      borrarCookieSesion(c);
      return c.json({ data: { ok: true } });
    })
    .post('/logout-all', sesionTemporal, (c) => {
      cerrarTodasLasSesiones(db, uidDe(c));
      borrarCookieSesion(c);
      return c.json({ data: { ok: true } });
    })
    .get('/me', sesionTemporal, (c) => c.json({ data: c.get('usuario') }))
    .patch('/me', sesion, validar('json', esquemaPerfil), (c) =>
      c.json({ data: actualizarPerfil(db, uidDe(c), c.req.valid('json').displayName) }),
    )
    .post(
      '/change-password',
      limitadorCambio.middleware,
      sesionTemporal,
      validar('json', esquemaCambioContrasena),
      async (c) => {
        const uid = uidDe(c);
        const { currentPassword, newPassword } = c.req.valid('json');
        // 400 y no 401: un 401 haría que la app cerrara la sesión.
        if (!(await verificarContrasenaDe(db, uid, currentPassword))) {
          throw errorValidacion('La contraseña actual no es correcta', { currentPassword: 'Incorrecta' });
        }
        if (currentPassword === newPassword) {
          throw errorValidacion('La contraseña nueva debe ser distinta de la actual', {
            newPassword: 'Igual a la actual',
          });
        }
        const sessionVersion = await cambiarContrasena(db, uid, newPassword);
        limitadorCambio.reiniciar(ipCliente(c));
        escribirCookieSesion(c, await crearToken({ id: uid, sessionVersion }));
        return c.json({ data: { ...c.get('usuario'), mustChangePassword: false } });
      },
    )
    .post('/device-token', sesion, async (c) => {
      const { id } = c.get('usuario');
      return c.json({ data: { token: await crearToken({ id, sessionVersion: versionDeSesion(db, id) }) } });
    });
}
