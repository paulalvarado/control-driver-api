/**
 * Pruebas de integración de la API: salud, autenticación, protección de origen y
 * restricciones de la base de datos. Usan SQLite en memoria (ver helpers.ts).
 */
import { hash } from '@node-rs/argon2';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const CONTRASENA = 'clave-de-prueba-123';

// El hash se genera antes de importar la app, porque config/env lo valida al cargar.
let modulos: {
  helpers: typeof import('./helpers.js');
  rutas: typeof import('../src/modules/auth/auth.routes.js');
};

beforeAll(async () => {
  process.env.ADMIN_PASSWORD_HASH = await hash(CONTRASENA, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  modulos = {
    helpers: await import('./helpers.js'),
    rutas: await import('../src/modules/auth/auth.routes.js'),
  };
});

beforeEach(() => modulos.rutas.limitadorLogin.limpiarTodo());

describe('salud', () => {
  it('responde ok con la base de datos disponible', async () => {
    const { app } = modulos.helpers.crearAppDePrueba();
    const r = await app.request('/api/v1/health');
    expect(r.status).toBe(200);
    expect((await modulos.helpers.leerJson(r)).data).toMatchObject({ status: 'ok', database: 'ok' });
  });

  it('devuelve 404 con el formato de error del proyecto', async () => {
    const { app } = modulos.helpers.crearAppDePrueba();
    const r = await app.request('/api/v1/no-existe');
    expect(r.status).toBe(404);
    expect((await modulos.helpers.leerJson(r)).error?.code).toBe('NOT_FOUND');
  });
});

describe('autenticación', () => {
  it('rechaza /me sin sesión', async () => {
    const { app } = modulos.helpers.crearAppDePrueba();
    const r = await app.request('/api/v1/auth/me');
    expect(r.status).toBe(401);
    expect((await modulos.helpers.leerJson(r)).error?.code).toBe('UNAUTHORIZED');
  });

  it('valida el cuerpo del login', async () => {
    const { app } = modulos.helpers.crearAppDePrueba();
    const r = await app.request(modulos.helpers.postJson('/api/v1/auth/login', { username: '' }));
    expect(r.status).toBe(400);
    const cuerpo = await modulos.helpers.leerJson(r);
    expect(cuerpo.error?.code).toBe('VALIDATION_ERROR');
    expect(cuerpo.error?.details).toHaveProperty('username');
  });

  it('rechaza credenciales incorrectas', async () => {
    const { app } = modulos.helpers.crearAppDePrueba();
    const r = await app.request(
      modulos.helpers.postJson('/api/v1/auth/login', { username: 'admin', password: 'incorrecta' }),
    );
    expect(r.status).toBe(401);
    expect(r.headers.get('set-cookie')).toBeNull();
  });

  it('inicia sesión con cookie httpOnly y permite /me', async () => {
    const { app } = modulos.helpers.crearAppDePrueba();
    const login = await app.request(
      modulos.helpers.postJson('/api/v1/auth/login', { username: 'admin', password: CONTRASENA }),
    );
    expect(login.status).toBe(200);
    const setCookie = login.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('cd_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const me = await app.request('/api/v1/auth/me', { headers: { cookie: modulos.helpers.cookieDe(login) } });
    expect(me.status).toBe(200);
    expect((await modulos.helpers.leerJson(me)).data?.username).toBe('admin');
  });

  it('logout-all invalida las sesiones existentes', async () => {
    const { app } = modulos.helpers.crearAppDePrueba();
    const login = await app.request(
      modulos.helpers.postJson('/api/v1/auth/login', { username: 'admin', password: CONTRASENA }),
    );
    const cookie = modulos.helpers.cookieDe(login);

    const cierre = await app.request(modulos.helpers.postJson('/api/v1/auth/logout-all', {}, { cookie }));
    expect(cierre.status).toBe(200);

    const me = await app.request('/api/v1/auth/me', { headers: { cookie } });
    expect(me.status).toBe(401);
  });

  it('bloquea tras 5 intentos fallidos', async () => {
    const { app } = modulos.helpers.crearAppDePrueba();
    const intento = () =>
      app.request(modulos.helpers.postJson('/api/v1/auth/login', { username: 'admin', password: 'mal' }));
    for (let i = 0; i < 5; i++) expect((await intento()).status).toBe(401);
    const bloqueado = await intento();
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.headers.get('retry-after')).toBeTruthy();
  });
});

describe('protección de origen', () => {
  it('rechaza escrituras desde otro origen', async () => {
    const { app } = modulos.helpers.crearAppDePrueba();
    const r = await app.request(
      modulos.helpers.postJson('/api/v1/auth/logout', {}, { origin: 'https://sitio-malicioso.com' }),
    );
    expect(r.status).toBe(403);
  });

  it('rechaza escrituras que no son JSON', async () => {
    const { app } = modulos.helpers.crearAppDePrueba();
    const r = await app.request('http://localhost/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: modulos.helpers.ORIGEN_APP },
      body: 'username=admin&password=x',
    });
    expect(r.status).toBe(403);
  });
});

describe('base de datos', () => {
  it('carga las categorías por defecto de forma idempotente', async () => {
    const { db } = modulos.helpers.crearAppDePrueba();
    const { sembrar } = await import('../src/db/seed.js');
    const { categories } = await import('../src/db/schema/index.js');
    const antes = db.select().from(categories).all().length;
    sembrar(db);
    expect(db.select().from(categories).all().length).toBe(antes);
    expect(antes).toBeGreaterThan(15);
  });

  it('impide montos no positivos en movimientos', async () => {
    const { sqlite } = modulos.helpers.crearAppDePrueba();
    sqlite.prepare("INSERT INTO accounts (user_id, name, type) VALUES (1, 'Efectivo', 'cash')").run();
    expect(() =>
      sqlite
        .prepare(
          "INSERT INTO transactions (user_id, type, amount_cents, account_id, date) VALUES (1, 'expense', 0, 1, '2026-11-20')",
        )
        .run(),
    ).toThrow(/CHECK constraint failed/);
  });
});
