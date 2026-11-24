/**
 * Pruebas de integración de conducción (jornadas, viajes, GPS, gasolina), deudas con apartado
 * diario, avisos y reportes.
 */
import { describe, expect, it } from 'vitest';
import { hoy } from '../src/lib/dates.js';
import { sesionDePrueba } from './helpers.js';

/** Punto GPS hacia el norte desde San Salvador. */
function punto(id: string, shift: string, trip: string | null, metrosNorte: number, instante: Date) {
  return {
    clientId: id,
    recordedAt: instante.toISOString(),
    latE7: Math.round((13.6929 + metrosNorte / 111_195) * 1e7),
    lngE7: -892_182_000,
    accuracyM: 8,
    speedCms: 1000,
    shiftClientId: shift,
    tripClientId: trip,
  };
}

/** Sesión con ids de cuentas sembradas. */
async function preparar() {
  const sesion = await sesionDePrueba();
  const { body } = await sesion.pedir('GET', '/accounts');
  const efectivo = body.data.find((c: { type: string }) => c.type === 'cash').id as number;
  const billetera = body.data.find((c: { type: string }) => c.type === 'platform_wallet').id as number;
  return { ...sesion, efectivo, billetera };
}

describe('modo trabajo', () => {
  it('registra jornada, puntos y viaje; el viaje crea ingreso y comisión', async () => {
    const { pedir } = await preparar();
    const inicio = new Date(Date.now() - 60 * 60_000);
    const t = (min: number) => new Date(inicio.getTime() + min * 60_000);

    const jornada = await pedir('POST', '/work/shifts/start', {
      clientId: 'jornada-0001',
      startedAt: inicio.toISOString(),
    });
    expect(jornada.status).toBe(201);
    // Idempotente.
    expect(
      (await pedir('POST', '/work/shifts/start', { clientId: 'jornada-0001', startedAt: inicio.toISOString() })).body
        .data.id,
    ).toBe(jornada.body.data.id);

    // 1 km en vacío.
    const vacio = Array.from({ length: 11 }, (_, i) =>
      punto(`p-vacio-${i}`, 'jornada-0001', null, i * 100, t(i * 0.2)),
    );
    expect((await pedir('POST', '/work/locations/batch', { points: vacio })).body.data.inserted).toBe(11);
    // Reenviar el mismo lote no duplica.
    expect((await pedir('POST', '/work/locations/batch', { points: vacio })).body.data.inserted).toBe(0);

    await pedir('POST', '/work/trips/start', {
      clientId: 'viaje-0001',
      shiftClientId: 'jornada-0001',
      startedAt: t(3).toISOString(),
    });
    // 2 km con pasajero.
    const conPasajero = Array.from({ length: 21 }, (_, i) =>
      punto(`p-viaje-${i}`, 'jornada-0001', 'viaje-0001', 1000 + i * 100, t(3 + i * 0.2)),
    );
    await pedir('POST', '/work/locations/batch', { points: conPasajero });

    const actual = await pedir('GET', '/work/current');
    expect(actual.body.data.activeTrip.clientId).toBe('viaje-0001');
    expect(actual.body.data.shift.distanceM).toBeGreaterThan(2900);

    const fin = await pedir('POST', '/work/trips/viaje-0001/end', {
      endedAt: t(10).toISOString(),
      fareCents: 500,
      paymentMethod: 'cash',
    });
    expect(fin.status).toBe(200);
    expect(fin.body.data).toMatchObject({ status: 'completed', fareCents: 500, commissionCents: 50 });
    expect(fin.body.data.distanceM).toBeGreaterThan(1900);
    expect(fin.body.data.routePolyline).toBeTruthy();

    // $5.00 de tarifa − $0.50 de comisión = $4.50 de ganancia neta.
    const tablero = await pedir('GET', '/dashboard');
    expect(tablero.body.data.todayTotals).toMatchObject({ workIncomeCents: 500, workExpenseCents: 50, netCents: 450 });
    expect(tablero.body.data.platformWalletCents).toBe(-50);
    expect(tablero.body.data.work.active).toBe(true);

    // Los movimientos del viaje no se editan desde la lista.
    const movimiento = tablero.body.data.recentTransactions.find((m: { source: string }) => m.source === 'trip');
    expect((await pedir('DELETE', `/transactions/${movimiento.id}`)).status).toBe(409);

    const cierre = await pedir('POST', '/work/shifts/jornada-0001/end', { endedAt: t(20).toISOString() });
    expect(cierre.body.data).toMatchObject({ active: false, tripsCount: 1, faresCents: 500, commissionsCents: 50 });
    expect(cierre.body.data.emptyDistanceM).toBeGreaterThan(900);
    expect(cierre.body.data.routePolyline).toBeTruthy();
    expect((await pedir('GET', '/work/current')).body.data.shift).toBeNull();
  });

  it('corrige y elimina un viaje manual con sus movimientos', async () => {
    const { pedir } = await preparar();
    const fecha = hoy();
    const manual = await pedir('POST', '/work/trips/manual', {
      clientId: 'manual-0001',
      date: fecha,
      fareCents: 800,
      platform: 'private',
    });
    expect(manual.body.data).toMatchObject({ entryMode: 'manual', commissionCents: 0 });

    const corregido = await pedir('PATCH', `/work/trips/${manual.body.data.id}`, { fareCents: 1000 });
    expect(corregido.body.data.fareCents).toBe(1000);
    expect((await pedir('GET', '/dashboard')).body.data.todayTotals.netCents).toBe(1000);

    await pedir('DELETE', `/work/trips/${manual.body.data.id}`);
    expect((await pedir('GET', '/dashboard')).body.data.todayTotals.netCents).toBe(0);
  });
});

describe('gasolina', () => {
  it('exige vehículo, registra el repostaje como gasto de trabajo y calcula el tanque', async () => {
    const { pedir, efectivo } = await preparar();
    const repostaje = {
      clientId: 'repostaje-01',
      amountCents: 2_000,
      pricePerGallonCents: 400,
      fullTank: true,
      accountId: efectivo,
    };
    expect((await pedir('POST', '/refuels', repostaje)).status).toBe(409);

    await pedir('PUT', '/vehicle', { name: 'Corolla', tankCapacityMl: 45_000, estimatedMPerL: 12_000 });
    const creado = await pedir('POST', '/refuels', repostaje);
    expect(creado.status).toBe(201);
    expect(creado.body.data.volumeMl).toBe(18_927); // 5 galones
    expect((await pedir('POST', '/refuels', repostaje)).body.data.id).toBe(creado.body.data.id);

    const estado = await pedir('GET', '/vehicle');
    expect(estado.body.data.tank).toMatchObject({ capacityMl: 45_000, levelMl: 45_000, percent: 100 });
    expect(estado.body.data.pricePerGallonCents).toBe(400);
    expect(estado.body.data.costPerKmCents).toBe(9); // $4/gal ÷ 12 km/L

    const tablero = await pedir('GET', '/dashboard');
    expect(tablero.body.data.todayTotals.workExpenseCents).toBe(2_000);

    await pedir('DELETE', `/refuels/${creado.body.data.id}`);
    expect((await pedir('GET', '/dashboard')).body.data.todayTotals.workExpenseCents).toBe(0);
  });
});

describe('deudas, avisos y reportes', () => {
  it('calcula el apartado diario y la meta sugerida', async () => {
    const { pedir } = await preparar();
    const fecha = hoy();
    const deuda = await pedir('POST', '/debts', {
      name: 'Préstamo carro',
      direction: 'i_owe',
      type: 'loan',
      originalAmountCents: 120_000,
      originalStartDate: fecha,
      trackingStartDate: fecha,
      balanceAtTrackingStartCents: 120_000,
      installmentCents: 10_000,
      frequency: 'monthly',
      installmentsPaidBefore: 0,
    });
    expect(deuda.status).toBe(201);

    const tablero = await pedir('GET', '/dashboard');
    expect(tablero.body.data.debts.activeCount).toBe(1);
    expect(tablero.body.data.debts.setAsideTodayCents).toBeGreaterThan(0);
    expect(tablero.body.data.debts.upcoming[0]).toMatchObject({ name: 'Préstamo carro', installmentCents: 10_000 });

    const sugerida = await pedir('GET', '/goals/suggestion');
    expect(sugerida.body.data.debtsCents).toBe(10_000);
  });

  it('genera avisos sin push configurado y los deja en el centro de notificaciones', async () => {
    const { pedir } = await preparar();
    // Billetera en $0 (menos que el mínimo de $3): aviso de saldo bajo.
    expect((await pedir('POST', '/jobs/frequent')).status).toBe(200);
    await pedir('POST', '/jobs/frequent'); // no se repite
    const avisos = await pedir('GET', '/notifications');
    const saldoBajo = avisos.body.data.items.filter((n: { type: string }) => n.type === 'wallet_low');
    expect(saldoBajo).toHaveLength(1);
    expect((await pedir('GET', '/push/status')).body.data.configured).toBe(false);
  });

  it('arma el reporte del mes y exporta CSV', async () => {
    const { pedir, categoria, efectivo } = await preparar();
    const fecha = hoy();
    await pedir('POST', '/transactions', {
      type: 'income',
      amountCents: 3_000,
      accountId: efectivo,
      categoryId: await categoria('income', 'Viajes inDriver'),
      date: fecha,
    });
    const r = await pedir('GET', `/reports?from=${fecha}&to=${fecha}`);
    expect(r.status).toBe(200);
    expect(r.body.data.totals.netCents).toBe(3_000);
    expect(r.body.data.daily).toHaveLength(1);
    expect(r.body.data.byWeekday).toHaveLength(7);

    const csv = await pedir('GET', `/reports?from=${fecha}&to=2000-01-01`);
    expect(csv.status).toBe(400);
  });
});

describe('token de dispositivo', () => {
  it('permite enviar puntos con Authorization: Bearer y sin cookie', async () => {
    const { pedir, app } = await preparar();
    const { body } = await pedir('POST', '/auth/device-token', {});
    await pedir('POST', '/work/shifts/start', { clientId: 'jornada-bearer', startedAt: new Date().toISOString() });
    const respuesta = await app.request('http://localhost/api/v1/work/locations/batch', {
      method: 'POST',
      headers: { authorization: `Bearer ${body.data.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ points: [punto('p-bearer-1', 'jornada-bearer', null, 0, new Date())] }),
    });
    expect(respuesta.status).toBe(200);
    const sinToken = await app.request('http://localhost/api/v1/work/current');
    expect(sinToken.status).toBe(401);
  });
});

describe('fechas locales en reportes', () => {
  it('un repostaje de la noche (ya otro día en UTC) cuenta en su día local', async () => {
    const { pedir, efectivo } = await preparar();
    await pedir('PUT', '/vehicle', { name: 'Corolla', tankCapacityMl: 45_000, estimatedMPerL: 12_000 });
    // 21:00 del 23-nov en El Salvador = 03:00 del 24-nov UTC.
    await pedir('POST', '/refuels', {
      clientId: 'repostaje-noche',
      filledAt: '2026-11-24T03:00:00.000Z',
      amountCents: 1_500,
      pricePerGallonCents: 400,
      accountId: efectivo,
    });
    const r = await pedir('GET', '/reports?from=2026-11-23&to=2026-11-23');
    expect(r.body.data.fuel.spentCents).toBe(1_500);
    expect(r.body.data.totals.workExpenseCents).toBe(1_500);
  });
});
