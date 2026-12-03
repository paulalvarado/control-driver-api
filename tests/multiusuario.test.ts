/**
 * Pruebas del modo multiusuario (D-033/D-034): registro con invitación, aislamiento de datos
 * entre conductores, funciones del administrador, contraseña temporal y la migración que pasa
 * los datos existentes al administrador.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { beforeEach, describe, expect, it } from 'vitest';
import { crearApp } from '../src/app.js';
import { abrirBaseDeDatos } from '../src/db/client.js';
import { aplicarMigraciones, carpetaMigraciones } from '../src/db/migrate.js';
import { users } from '../src/db/schema/index.js';
import { sembrar } from '../src/db/seed.js';
import { hoy } from '../src/lib/dates.js';
import { publicar, suscribir } from '../src/lib/live.js';
import { limitadorLogin, limitadorRegistro } from '../src/modules/auth/auth.routes.js';
import { CONTRASENA_PRUEBA, clienteCon, cookieDe, leerJson, postJson, sesionDePrueba } from './helpers.js';

beforeEach(() => {
  limitadorLogin.limpiarTodo();
  limitadorRegistro.limpiarTodo();
});

/** Inicia sesión y devuelve la respuesta. */
function login(app: ReturnType<typeof crearApp>, username: string, password: string) {
  return app.request(postJson('/api/v1/auth/login', { username, password }));
}

describe('registro con invitación', () => {
  it('el administrador invita y el conductor se registra con sus datos iniciales', async () => {
    const { pedir, app } = await sesionDePrueba();
    const invitacion = await pedir('POST', '/admin/invitations', { note: 'Carlos', expiresInDays: 3 });
    expect(invitacion.status).toBe(201);
    expect(invitacion.body.data.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // El código se acepta en minúsculas y sin guion.
    const codigo = invitacion.body.data.code.replace('-', '').toLowerCase();
    const registro = await app.request(
      postJson('/api/v1/auth/register', { code: codigo, username: 'Carlos.R', password: 'una-clave-segura' }),
    );
    expect(registro.status).toBe(201);
    const usuario = (await leerJson(registro)).data;
    expect(usuario).toMatchObject({ username: 'carlos.r', role: 'driver', mustChangePassword: false });

    const conductor = clienteCon(app, cookieDe(registro));
    const cuentas = (await conductor('GET', '/accounts')).body.data;
    expect(cuentas.map((c: { name: string }) => c.name)).toEqual(['Efectivo', 'Billetera inDriver']);
    expect((await conductor('GET', '/categories')).body.data.length).toBeGreaterThan(15);

    // La invitación queda usada y no sirve dos veces.
    const lista = (await pedir('GET', '/admin/invitations')).body.data;
    expect(lista[0]).toMatchObject({ status: 'used', usedByUsername: 'carlos.r', note: 'Carlos' });
    expect(lista[0]).not.toHaveProperty('code');
    const otraVez = await app.request(
      postJson('/api/v1/auth/register', { code: codigo, username: 'otro', password: 'una-clave-segura' }),
    );
    expect(otraVez.status).toBe(400);
  });

  it('rechaza códigos inválidos, revocados o vencidos y usuarios repetidos', async () => {
    const { pedir, app, db } = await sesionDePrueba();
    const registrar = (code: string, username = 'nuevo') =>
      app.request(postJson('/api/v1/auth/register', { code, username, password: 'una-clave-segura' }));

    expect((await registrar('ABCD-EFGH')).status).toBe(400);

    const revocada = (await pedir('POST', '/admin/invitations', {})).body.data;
    expect((await pedir('DELETE', `/admin/invitations/${revocada.id}`)).status).toBe(200);
    expect((await registrar(revocada.code)).status).toBe(400);

    const vencida = (await pedir('POST', '/admin/invitations', {})).body.data;
    db.$client.prepare("UPDATE invitations SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(vencida.id);
    expect((await registrar(vencida.code)).status).toBe(400);

    // El usuario se compara sin distinguir mayúsculas.
    const valida = (await pedir('POST', '/admin/invitations', {})).body.data;
    const repetido = await registrar(valida.code, 'ADMIN');
    expect(repetido.status).toBe(409);
    // El código no se gastó con el intento fallido.
    expect((await registrar(valida.code, 'otro-nombre')).status).toBe(201);
  });

  it('valida usuario y contraseña del registro', async () => {
    const { pedir, app } = await sesionDePrueba();
    const { code } = (await pedir('POST', '/admin/invitations', {})).body.data;
    const r = await app.request(
      postJson('/api/v1/auth/register', { code, username: 'con espacios', password: 'corta' }),
    );
    expect(r.status).toBe(400);
    expect((await leerJson(r)).error?.details).toMatchObject({
      username: expect.any(String),
      password: expect.any(String),
    });
  });
});

describe('aislamiento entre conductores', () => {
  it('un conductor no ve ni modifica nada de otro', async () => {
    const admin = await sesionDePrueba();
    const a = admin.pedir;
    const fecha = hoy();

    // Datos del administrador (conductor A).
    const cuentaA = (await a('POST', '/accounts', { name: 'Banco A', type: 'bank', initialBalanceCents: 10_000 })).body
      .data;
    const categoriaA = (await a('POST', '/categories', { name: 'Categoría privada', kind: 'expense' })).body.data;
    const movimientoA = (
      await a('POST', '/transactions', {
        type: 'expense',
        amountCents: 1_000,
        accountId: cuentaA.id,
        categoryId: categoriaA.id,
        date: fecha,
        description: 'secreto',
      })
    ).body.data;
    const deudaA = (
      await a('POST', '/debts', {
        name: 'Préstamo A',
        originalAmountCents: 50_000,
        originalStartDate: fecha,
        installmentCents: 5_000,
        dueDay: 15,
      })
    ).body.data;
    await a('PUT', '/goals/monthly', { month: fecha.slice(0, 7), amountCents: 90_000 });
    await a('PATCH', '/settings', { workDays: [1, 2, 3] });
    await a('PUT', '/vehicle', { name: 'Carro A', tankCapacityMl: 40_000, estimatedMPerL: 12_000 });
    const inicio = new Date(Date.now() - 30 * 60_000).toISOString();
    expect((await a('POST', '/work/shifts/start', { clientId: 'jornada-compartida', startedAt: inicio })).status).toBe(
      201,
    );
    const viajeA = (
      await a('POST', '/work/trips/manual', {
        clientId: 'viaje-a-0001',
        date: fecha,
        fareCents: 800,
        paymentMethod: 'cash',
      })
    ).body.data;

    // Conductor B.
    const { pedir: b } = await admin.nuevoConductor('conductor-b');

    // Listas vacías o solo con lo suyo.
    const cuentasB = (await b('GET', '/accounts')).body.data;
    expect(cuentasB.map((c: { id: number }) => c.id)).not.toContain(cuentaA.id);
    expect((await b('GET', '/transactions')).body.data.items).toEqual([]);
    expect((await b('GET', '/debts')).body.data).toEqual([]);
    expect((await b('GET', '/categories')).body.data.map((c: { name: string }) => c.name)).not.toContain(
      'Categoría privada',
    );
    expect((await b('GET', '/goals/monthly')).body.data.amountCents).toBe(0);
    expect((await b('GET', '/settings')).body.data.workDays).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await b('GET', '/vehicle')).body.data.vehicle).toBeNull();
    expect((await b('GET', '/work/current')).body.data.shift).toBeNull();
    expect((await b('GET', '/work/trips')).body.data).toEqual([]);
    expect((await b('GET', '/work/shifts')).body.data).toEqual([]);
    const tableroB = (await b('GET', '/dashboard')).body.data;
    expect(tableroB.todayTotals.netCents).toBe(0);
    expect(tableroB.recentTransactions).toEqual([]);
    const reporteB = (await b('GET', '/reports')).body.data;
    expect(reporteB.totals.workIncomeCents).toBe(0);
    const csv = await admin.app.request('http://localhost/api/v1/reports/export.csv', {
      headers: { cookie: (await admin.nuevoConductor('conductor-c')).cookie },
    });
    expect(await csv.text()).not.toContain('secreto');

    // Acceso directo por id: 404 como si no existiera.
    expect((await b('GET', `/accounts/${cuentaA.id}`)).status).toBe(404);
    expect((await b('PATCH', `/accounts/${cuentaA.id}`, { name: 'hackeada' })).status).toBe(404);
    expect((await b('POST', `/accounts/${cuentaA.id}/adjust`, { realBalanceCents: 0 })).status).toBe(404);
    expect((await b('GET', `/transactions/${movimientoA.id}`)).status).toBe(404);
    expect((await b('PATCH', `/transactions/${movimientoA.id}`, { amountCents: 1 })).status).toBe(404);
    expect((await b('DELETE', `/transactions/${movimientoA.id}`)).status).toBe(404);
    expect((await b('PATCH', `/categories/${categoriaA.id}`, { name: 'x' })).status).toBe(404);
    expect((await b('GET', `/debts/${deudaA.id}`)).status).toBe(404);
    expect((await b('DELETE', `/debts/${deudaA.id}`)).status).toBe(404);
    expect((await b('PATCH', `/work/trips/${viajeA.id}`, { fareCents: 1 })).status).toBe(404);
    expect((await b('DELETE', `/work/trips/${viajeA.id}`)).status).toBe(404);
    expect((await b('GET', '/work/shifts/jornada-compartida')).status).toBe(404);
    expect((await b('POST', '/work/shifts/jornada-compartida/end', { endedAt: new Date().toISOString() })).status).toBe(
      404,
    );

    // Referencias a cuentas o categorías ajenas al crear: 404.
    const categoriaB = (await b('GET', '/categories?kind=expense')).body.data[0].id;
    const efectivoB = cuentasB[0].id;
    const conCuentaAjena = await b('POST', '/transactions', {
      type: 'expense',
      amountCents: 100,
      accountId: cuentaA.id,
      categoryId: categoriaB,
      date: fecha,
    });
    expect(conCuentaAjena.status).toBe(404);
    const conCategoriaAjena = await b('POST', '/transactions', {
      type: 'expense',
      amountCents: 100,
      accountId: efectivoB,
      categoryId: categoriaA.id,
      date: fecha,
    });
    expect(conCategoriaAjena.status).toBe(404);
    expect(
      (
        await b('POST', '/debts', {
          name: 'x',
          originalAmountCents: 100,
          originalStartDate: fecha,
          defaultAccountId: cuentaA.id,
        })
      ).status,
    ).toBe(404);

    // El mismo clientId en otro usuario crea un registro propio, no devuelve el ajeno.
    const jornadaB = await b('POST', '/work/shifts/start', { clientId: 'jornada-compartida', startedAt: inicio });
    expect(jornadaB.status).toBe(201);
    expect(jornadaB.body.data.userId).not.toBe(1);
    const viajeManualB = await b('POST', '/work/trips/manual', {
      clientId: 'viaje-a-0001',
      date: fecha,
      fareCents: 300,
      paymentMethod: 'cash',
    });
    expect(viajeManualB.body.data.id).not.toBe(viajeA.id);
    expect(viajeManualB.body.data.fareCents).toBe(300);

    // Los puntos de B con los mismos clientId no tocan la jornada de A.
    const puntos = [0, 1, 2].map((i) => ({
      clientId: `punto-gps-${i}`,
      recordedAt: new Date(Date.now() - (10 - i) * 60_000).toISOString(),
      latE7: 136_929_000 + i * 9_000,
      lngE7: -892_182_000,
      accuracyM: 5,
      shiftClientId: 'jornada-compartida',
    }));
    expect((await a('POST', '/work/locations/batch', { points: puntos })).body.data.inserted).toBe(3);
    expect((await b('POST', '/work/locations/batch', { points: puntos })).body.data.inserted).toBe(3);
    const distanciaA = (await a('GET', '/work/current')).body.data.shift.distanceM;
    expect((await b('GET', '/work/current')).body.data.shift.distanceM).toBe(distanciaA);

    // Nada de lo de A cambió.
    expect((await a('GET', `/accounts/${cuentaA.id}`)).body.data).toMatchObject({
      name: 'Banco A',
      balanceCents: 9_000,
    });
    expect((await a('GET', `/transactions/${movimientoA.id}`)).body.data.amountCents).toBe(1_000);
    expect((await a('GET', '/settings')).body.data.workDays).toEqual([1, 2, 3]);
  });

  it('las notificaciones y los dispositivos de push son de cada usuario', async () => {
    const admin = await sesionDePrueba();
    const { pedir: b } = await admin.nuevoConductor('conductor-b');

    await admin.pedir('POST', '/push/test');
    expect((await admin.pedir('GET', '/notifications')).body.data.unreadCount).toBe(1);
    expect((await b('GET', '/notifications')).body.data).toEqual({ items: [], unreadCount: 0 });

    // Un teléfono que cambia de cuenta: el token pasa al nuevo usuario.
    const token = 'token-de-prueba-del-telefono-123456';
    await admin.pedir('POST', '/push/devices', { token, label: 'Teléfono', platform: 'android' });
    expect((await admin.pedir('GET', '/push/devices')).body.data).toHaveLength(1);
    await b('POST', '/push/devices', { token, label: 'Teléfono', platform: 'android' });
    expect((await admin.pedir('GET', '/push/devices')).body.data).toHaveLength(0);
    const dispositivoB = (await b('GET', '/push/devices')).body.data[0];
    expect((await admin.pedir('DELETE', `/push/devices/${dispositivoB.id}`)).status).toBe(404);
  });

  it('el canal en vivo de un usuario no recibe eventos de otro', () => {
    const recibidos: string[] = [];
    const cancelar = suscribir(1, (e) => recibidos.push(e.tipo));
    publicar(2, { tipo: 'trip', datos: { clientId: 'x', estado: 'started' } });
    publicar(1, { tipo: 'shift', datos: { clientId: 'y', estado: 'ended', distanceM: 0 } });
    cancelar();
    expect(recibidos).toEqual(['shift']);
  });
});

describe('administración', () => {
  it('solo el administrador entra a /admin y /backups', async () => {
    const admin = await sesionDePrueba();
    const { pedir: b } = await admin.nuevoConductor('conductor-b');
    expect((await b('GET', '/admin/users')).status).toBe(403);
    expect((await b('POST', '/admin/invitations', {})).status).toBe(403);
    expect((await b('GET', '/backups')).status).toBe(403);
    expect((await b('GET', '/auth/me')).body.data.role).toBe('driver');

    const usuarios = (await admin.pedir('GET', '/admin/users')).body.data;
    expect(usuarios.map((u: { username: string }) => u.username)).toEqual(['admin', 'conductor-b']);
    // Solo datos de la cuenta: nada de hashes ni movimientos.
    expect(Object.keys(usuarios[1]).sort()).toEqual(
      ['active', 'createdAt', 'displayName', 'id', 'lastLoginAt', 'mustChangePassword', 'role', 'username'].sort(),
    );
  });

  it('desactivar a un conductor cierra sus sesiones y le impide entrar', async () => {
    const admin = await sesionDePrueba();
    const conductor = await admin.nuevoConductor('conductor-b');
    const id = conductor.usuario.id;

    expect((await admin.pedir('PATCH', `/admin/users/${id}`, { active: false })).body.data.active).toBe(false);
    expect((await conductor.pedir('GET', '/accounts')).status).toBe(401);
    expect((await login(admin.app, 'conductor-b', conductor.password)).status).toBe(401);

    await admin.pedir('PATCH', `/admin/users/${id}`, { active: true });
    expect((await login(admin.app, 'conductor-b', conductor.password)).status).toBe(200);

    // El administrador no se desactiva a sí mismo.
    expect((await admin.pedir('PATCH', '/admin/users/1', { active: false })).status).toBe(409);
  });

  it('la contraseña temporal obliga a cambiarla antes de usar la app', async () => {
    const admin = await sesionDePrueba();
    const conductor = await admin.nuevoConductor('conductor-b');

    const reinicio = await admin.pedir('POST', `/admin/users/${conductor.usuario.id}/reset-password`);
    const temporal = reinicio.body.data.temporaryPassword as string;
    expect(temporal).toHaveLength(12);
    // Las sesiones anteriores ya no valen, ni la contraseña vieja.
    expect((await conductor.pedir('GET', '/accounts')).status).toBe(401);
    expect((await login(admin.app, 'conductor-b', conductor.password)).status).toBe(401);

    const entrada = await login(admin.app, 'conductor-b', temporal);
    expect(entrada.status).toBe(200);
    const pedir = clienteCon(admin.app, cookieDe(entrada));
    expect((await pedir('GET', '/auth/me')).body.data.mustChangePassword).toBe(true);
    const bloqueada = await pedir('GET', '/accounts');
    expect(bloqueada.status).toBe(403);
    expect(bloqueada.body.error?.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Contraseña actual incorrecta: 400 (no 401, para que la app no cierre la sesión).
    expect(
      (await pedir('POST', '/auth/change-password', { currentPassword: 'mal', newPassword: 'nueva-clave-123' })).status,
    ).toBe(400);
    const cambio = await pedir('POST', '/auth/change-password', {
      currentPassword: temporal,
      newPassword: 'nueva-clave-123',
    });
    expect(cambio.status).toBe(200);
    expect(cambio.body.data.mustChangePassword).toBe(false);
    // El cambio renueva la cookie de este dispositivo.
    const nueva = clienteCon(admin.app, cookieDe(new Response(null, { headers: cambio.headers })));
    expect((await nueva('GET', '/accounts')).status).toBe(200);
    expect((await login(admin.app, 'conductor-b', 'nueva-clave-123')).status).toBe(200);
  });

  it('cada usuario cambia su propia contraseña y su nombre', async () => {
    const { pedir, app } = await sesionDePrueba();
    const cambio = await pedir('POST', '/auth/change-password', {
      currentPassword: CONTRASENA_PRUEBA,
      newPassword: 'otra-clave-del-admin',
    });
    expect(cambio.status).toBe(200);
    expect((await login(app, 'admin', CONTRASENA_PRUEBA)).status).toBe(401);
    const entrada = await login(app, 'admin', 'otra-clave-del-admin');
    expect(entrada.status).toBe(200);
    const nuevo = clienteCon(app, cookieDe(entrada));
    expect((await nuevo('PATCH', '/auth/me', { displayName: 'Paul' })).body.data.displayName).toBe('Paul');
  });
});

describe('migración multiusuario', () => {
  it('conserva los datos existentes y los asigna al administrador', async () => {
    // Base con las migraciones anteriores (sin usuarios) y datos de un solo usuario.
    const anterior = mkdtempSync(join(tmpdir(), 'cd-migr-'));
    mkdirSync(join(anterior, 'meta'));
    for (const archivo of ['0000_inicial.sql', '0001_conduccion_deudas_avisos.sql']) {
      copyFileSync(join(carpetaMigraciones, archivo), join(anterior, archivo));
    }
    const diario = JSON.parse(readFileSync(join(carpetaMigraciones, 'meta', '_journal.json'), 'utf8'));
    diario.entries = diario.entries.slice(0, 2);
    writeFileSync(join(anterior, 'meta', '_journal.json'), JSON.stringify(diario));

    const { db, sqlite } = abrirBaseDeDatos(':memory:');
    migrate(db, { migrationsFolder: anterior });
    sqlite.exec(`
      INSERT INTO accounts (id, name, type, initial_balance_cents) VALUES (1, 'Efectivo', 'cash', 2000);
      INSERT INTO categories (id, name, kind, scope) VALUES (1, 'Viajes inDriver', 'income', 'work');
      INSERT INTO transactions (type, amount_cents, account_id, category_id, date) VALUES ('income', 1500, 1, 1, '2026-11-20');
      INSERT INTO settings (key, value) VALUES ('session_version', '4'), ('work_days', '[1,2,3,4,5]');
      INSERT INTO monthly_goals (month, amount_cents) VALUES ('2026-11', 80000);
      INSERT INTO shifts (client_id, started_at) VALUES ('jornada-vieja', '2026-11-20T12:00:00.000Z');
      INSERT INTO location_points (client_id, recorded_at, lat_e7, lng_e7, accuracy_m, shift_client_id)
        VALUES ('punto-viejo', '2026-11-20T12:01:00.000Z', 136929000, -892182000, 5, 'jornada-vieja');
      INSERT INTO debts (name, original_amount_cents, original_start_date, tracking_start_date, balance_at_tracking_start_cents)
        VALUES ('Deuda vieja', 10000, '2026-01-01', '2026-01-01', 10000);
      INSERT INTO notifications (type, title, body, dedupe_key) VALUES ('test', 't', 'b', 'k');
    `);

    aplicarMigraciones(db);
    sembrar(db);

    const admin = db.select().from(users).where(eq(users.id, 1)).get();
    expect(admin).toMatchObject({ username: 'admin', role: 'admin' });
    expect(admin?.passwordHash).toMatch(/^\$argon2/);
    for (const tabla of ['accounts', 'transactions', 'shifts', 'location_points', 'debts', 'notifications']) {
      const sinDueno = sqlite.prepare(`SELECT COUNT(*) AS n FROM ${tabla} WHERE user_id <> 1`).get() as { n: number };
      expect(sinDueno.n, tabla).toBe(0);
    }
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'session_version'").get()).toEqual({ n: 0 });

    // El administrador entra con la contraseña del .env y ve sus datos de siempre.
    const app = crearApp({ db, sqlite });
    const entrada = await login(app, 'admin', CONTRASENA_PRUEBA);
    expect(entrada.status).toBe(200);
    const pedir = clienteCon(app, cookieDe(entrada));
    const cuentas = (await pedir('GET', '/accounts')).body.data;
    expect(cuentas.find((c: { id: number }) => c.id === 1)).toMatchObject({ name: 'Efectivo', balanceCents: 3500 });
    expect((await pedir('GET', '/goals/monthly?month=2026-11')).body.data.amountCents).toBe(80_000);
    expect((await pedir('GET', '/settings')).body.data.workDays).toEqual([1, 2, 3, 4, 5]);
    expect((await pedir('GET', '/debts')).body.data[0].name).toBe('Deuda vieja');
    // No se duplicaron las cuentas base: ya tenía una.
    expect(cuentas).toHaveLength(1);
  });
});
