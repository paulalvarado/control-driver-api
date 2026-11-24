/**
 * Pruebas de integración de ganancia neta, metas, dashboard y billetera de inDriver.
 */
import { describe, expect, it } from 'vitest';
import { hoy, mesDe } from '../src/lib/dates.js';
import { sesionDePrueba } from './helpers.js';

/** Prepara una sesión con la meta del mes y devuelve los ids de cuentas sembradas. */
async function preparar() {
  const sesion = await sesionDePrueba();
  const { body: cuentas } = await sesion.pedir('GET', '/accounts');
  const efectivo = cuentas.data.find((c: { type: string }) => c.type === 'cash').id as number;
  const billetera = cuentas.data.find((c: { type: string }) => c.type === 'platform_wallet').id as number;
  return { ...sesion, efectivo, billetera, fecha: hoy() };
}

describe('cuentas y categorías sembradas', () => {
  it('crea Efectivo y Billetera inDriver, y categorías de trabajo y personales', async () => {
    const { pedir, efectivo, billetera } = await preparar();
    expect(efectivo).toBeTypeOf('number');
    expect(billetera).toBeTypeOf('number');
    const { body } = await pedir('GET', '/categories?kind=expense');
    const gasolina = body.data.find((c: { name: string }) => c.name === 'Gasolina');
    const comida = body.data.find((c: { name: string }) => c.name === 'Alimentación');
    expect(gasolina.scope).toBe('work');
    expect(comida.scope).toBe('personal');
  });
});

describe('ganancia neta', () => {
  it('solo cuenta ingresos y gastos del trabajo', async () => {
    const { pedir, categoria, efectivo, billetera, fecha } = await preparar();
    const viajes = await categoria('income', 'Viajes inDriver');
    const gasolina = await categoria('expense', 'Gasolina');
    const comida = await categoria('expense', 'Alimentación');

    const mov = (type: string, amountCents: number, categoryId: number | null, extra = {}) =>
      pedir('POST', '/transactions', { type, amountCents, accountId: efectivo, categoryId, date: fecha, ...extra });

    expect((await mov('income', 5_000, viajes)).status).toBe(201);
    expect((await mov('expense', 1_500, gasolina)).status).toBe(201);
    expect((await mov('expense', 800, comida)).status).toBe(201);
    // Recarga de inDriver: transferencia, no es gasto.
    expect((await mov('transfer', 1_000, null, { toAccountId: billetera })).status).toBe(201);

    const { body } = await pedir('GET', '/dashboard');
    expect(body.data.todayTotals).toEqual({
      workIncomeCents: 5_000,
      workExpenseCents: 1_500,
      netCents: 3_500,
      personalExpenseCents: 800,
      personalIncomeCents: 0,
    });
    expect(body.data.platformWalletCents).toBe(1_000);
    expect(body.data.cashCents).toBe(5_000 - 1_500 - 800 - 1_000);
  });

  it('el arqueo de la billetera registra la comisión como gasto de trabajo', async () => {
    const { pedir, efectivo, billetera, fecha } = await preparar();
    await pedir('POST', '/transactions', {
      type: 'transfer',
      amountCents: 2_000,
      accountId: efectivo,
      toAccountId: billetera,
      date: fecha,
    });

    // inDriver muestra $12.50: se consumieron $7.50 en comisiones.
    const arqueo = await pedir('POST', `/accounts/${billetera}/adjust`, { realBalanceCents: 1_250 });
    expect(arqueo.body.data.balanceCents).toBe(1_250);

    const { body } = await pedir('GET', '/dashboard');
    expect(body.data.todayTotals.workExpenseCents).toBe(750);
    expect(body.data.todayTotals.netCents).toBe(-750);
    expect(body.data.recentTransactions[0]).toMatchObject({
      source: 'platform_commission',
      categoryName: 'Comisión inDriver',
      categoryScope: 'work',
    });
  });

  it('un ajuste de saldo en efectivo no afecta la ganancia', async () => {
    const { pedir, efectivo } = await preparar();
    await pedir('POST', `/accounts/${efectivo}/adjust`, { realBalanceCents: 9_000 });
    const { body } = await pedir('GET', '/dashboard');
    expect(body.data.todayTotals.netCents).toBe(0);
    expect(body.data.cashCents).toBe(9_000);
  });
});

describe('metas', () => {
  it('guarda la meta mensual y la hereda en los meses siguientes', async () => {
    const { pedir, fecha } = await preparar();
    const mes = mesDe(fecha);
    const guardada = await pedir('PUT', '/goals/monthly', { month: mes, amountCents: 90_000 });
    expect(guardada.body.data).toEqual({ month: mes, amountCents: 90_000, inherited: false });

    const siguiente = `${Number(mes.slice(0, 4)) + 1}-01`;
    const heredada = await pedir('GET', `/goals/monthly?month=${siguiente}`);
    expect(heredada.body.data).toMatchObject({ amountCents: 90_000, inherited: true });
  });

  it('calcula el progreso del día con la ganancia neta', async () => {
    const { pedir, categoria, efectivo } = await preparar();
    // Día de trabajo fijo (lunes 23-nov-2026) para que la prueba no dependa de la fecha real.
    await pedir('PUT', '/goals/monthly', { month: '2026-11', amountCents: 100_000 });
    const viajes = await categoria('income', 'Viajes inDriver');
    const gasolina = await categoria('expense', 'Gasolina');
    await pedir('POST', '/transactions', {
      type: 'income',
      amountCents: 60_000,
      accountId: efectivo,
      categoryId: viajes,
      date: '2026-11-20',
    });
    await pedir('POST', '/transactions', {
      type: 'income',
      amountCents: 8_000,
      accountId: efectivo,
      categoryId: viajes,
      date: '2026-11-23',
    });
    await pedir('POST', '/transactions', {
      type: 'expense',
      amountCents: 2_000,
      accountId: efectivo,
      categoryId: gasolina,
      date: '2026-11-23',
    });

    const { body } = await pedir('GET', '/goals?date=2026-11-23');
    expect(body.data.isWorkDay).toBe(true);
    // Faltaban $400 con 7 días de trabajo → $57.15; hoy van $60.00 netos.
    expect(body.data.day).toMatchObject({ targetCents: 5_715, achievedCents: 6_000, remainingCents: 0, met: true });
    expect(body.data.week).toMatchObject({ targetCents: 24_000, achievedCents: 6_000 });
    expect(body.data.month).toMatchObject({ targetCents: 100_000, achievedCents: 66_000, remainingCents: 34_000 });
    // El sábado 21 (día de trabajo) no hubo ganancia: la racha es solo de hoy.
    expect(body.data.streak).toBe(1);
  });

  it('actualiza los días de trabajo', async () => {
    const { pedir } = await preparar();
    const { body } = await pedir('PATCH', '/settings', { workDays: [5, 1, 2, 3, 4, 1] });
    expect(body.data.workDays).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('tutoriales guiados', () => {
  it('guarda y reinicia los tutoriales vistos', async () => {
    const { pedir } = await sesionDePrueba();
    expect((await pedir('GET', '/settings')).body.data.tutorialsSeen).toEqual([]);
    const guardado = await pedir('PATCH', '/settings', { tutorialsSeen: ['inicio@1', 'jornada@1', 'inicio@1'] });
    expect(guardado.body.data.tutorialsSeen).toEqual(['inicio@1', 'jornada@1']);
    expect((await pedir('PATCH', '/settings', { tutorialsSeen: ['<script>'] })).status).toBe(400);
    expect((await pedir('PATCH', '/settings', { tutorialsSeen: [] })).body.data.tutorialsSeen).toEqual([]);
  });
});
