# 08 · Seguridad y autenticación

Mismo modelo que financial-control ([su documento](https://github.com/paulalvarado/financial-control-api/blob/main/docs/general/08-seguridad-y-autenticacion.md)), con lo que agrega la ubicación y el shell nativo.

## Usuarios (multiusuario, D-033 y D-034)

- Tabla `users`: usuario (minúsculas, único), nombre visible, hash Argon2id, rol `admin` | `driver`, `active`, `session_version`, `must_change_password`, último acceso.
- **Administrador inicial**: `ADMIN_USERNAME` y `ADMIN_PASSWORD_HASH` del `.env` solo **crean** el usuario 1 si no existe (o completan su hash tras la migración). Después, su contraseña se cambia desde la app (Más → Mi cuenta).
- Hash generado dentro de Docker: `docker compose run --rm api npm run hash-password -- "contraseña"`. En el `.env`, entre **comillas simples** (contiene `$`).
- **Invitaciones** (`invitations`): el administrador genera un código de 8 caracteres (`XXXX-XXXX`, alfabeto sin caracteres confusos), de un solo uso y con vencimiento de 1 a 30 días. En la base solo se guarda su SHA-256. Se puede revocar mientras esté pendiente.
- **Registro** (`POST /auth/register`): código válido + usuario (`a-z 0-9 . _ -`, 3–30) + contraseña (mín. 10). Límite de 10 intentos por hora por IP. Al registrarse se siembran sus cuentas, categorías y ajustes.
- **Contraseña olvidada**: el administrador la restablece y ve una **temporal** una sola vez; con ella el conductor entra obligado a cambiarla (la API responde `403 PASSWORD_CHANGE_REQUIRED` a todo salvo `/auth/me`, `/auth/change-password` y `/auth/logout-all`).
- **Desactivar** un conductor cierra todas sus sesiones (sube `session_version`) y le impide entrar; sus datos se conservan.
- **Aislamiento**: toda tabla de datos lleva `user_id` y cada consulta filtra por el usuario de la sesión; un id ajeno responde 404. Canal SSE en vivo por usuario. Los `client_id` son únicos por usuario.
- **Solo administrador**: `/admin/*` (conductores e invitaciones) y `/backups`. El respaldo es la base completa: acceso operativo del dueño del servidor, no una vista de datos en la app.

## Sesión

- JWT HS256 (`JWT_SECRET`) en cookie `HttpOnly; Secure; SameSite=Lax`, 30 días deslizantes. Lleva `sub` (id del usuario) y `sv` (su `session_version`): cerrar sesión en todos los dispositivos, cambiar la contraseña o ser desactivado invalida los tokens anteriores.
- **Teléfono compartido**: la app recuerda qué usuario es dueño de lo guardado localmente (`cd-usuario`). Si entra otra cuenta, apaga el GPS, olvida la jornada local, borra el token de dispositivo y vacía la caché; la cola de puntos pendientes solo se envía con la sesión de su dueño.
- **Android**: como el shell carga la app desde `https://driver-app.paulperez.dev` (D-008), la cookie funciona igual que en el navegador. Los envíos de ubicación salen del WebView con `fetch(..., { credentials: 'include' })`.
- Si se decidiera empaquetar los archivos dentro del APK (sin `server.url`), el origen pasaría a ser `https://localhost` y haría falta un **token de dispositivo** (`Authorization: Bearer`, guardado con hash en la base y revocable). Queda documentado como alternativa, no se implementa de entrada.

## Protecciones (heredadas)

| Riesgo | Medida |
|--------|--------|
| Fuerza bruta | Límite de intentos de login por IP y retardo progresivo |
| CSRF | `SameSite=Lax` + escrituras solo con `Content-Type: application/json` + verificación de `Origin` contra `APP_URL` |
| CORS | Solo `APP_URL`, `credentials: true` |
| XSS | React escapa por defecto; cabeceras `secureHeaders` de Hono |
| Inyección SQL | Consultas parametrizadas de Drizzle |
| Validación | Zod en todas las entradas; coordenadas dentro de rango, precisión y velocidad razonables, lotes de máximo 500 puntos |
| Secretos | Solo en `.env` (fuera de git) y en el panel de Dokploy |
| Transporte | HTTPS obligatorio (Let's Encrypt + Cloudflare *Full*) |

## Ubicación: datos sensibles

| Medida | Detalle |
|--------|---------|
| Acceso | `/locations/*` y `/live` exigen sesión; nunca hay enlaces públicos de seguimiento |
| Retención | Puntos crudos solo `LOCATION_RETENTION_DAYS` (90 por defecto); después, solo recorridos simplificados |
| Borrado | "Borrar historial de ubicación" en ajustes (con confirmación) |
| Respaldos | Los respaldos de SQLite contienen ubicaciones: misma retención y nunca fuera del servidor sin cifrar |
| Rastreo visible | La notificación fija de Android siempre indica que se está registrando la ubicación |
| Navegación | El WebView solo permite navegar a `driver-app.paulperez.dev` (`allowNavigation` de Capacitor restringido) |

## Datos públicos vs secretos

- Públicos (van en el bundle o en el APK): configuración web de Firebase, clave VAPID pública, `google-services.json` de Android, URL de la API.
- Secretos (solo en la API): `JWT_SECRET`, hash del administrador inicial, cuenta de servicio de Firebase. Los hashes de contraseñas y de códigos de invitación viven en la base.
- Firma del APK: el *keystore* y sus contraseñas van como **secretos de GitHub Actions**, nunca en el repo.
