/**
 * Datos iniciales: categorías por defecto, cuentas base (Efectivo y Billetera inDriver) y
 * ajustes. Es idempotente: se ejecuta en cada arranque y solo inserta lo que falte.
 */
import { sql } from 'drizzle-orm';
import { AJUSTES_POR_DEFECTO } from '../modules/settings/settings.service.js';
import type { Db } from './client.js';
import { accounts, categories, type NewAccount, type NewCategory, settings } from './schema/index.js';

/**
 * Los iconos son nombres de lucide-react; la app los resuelve.
 * `scope: 'work'` = cuenta para la ganancia neta y las metas.
 */
const CATEGORIAS: NewCategory[] = [
  // Ingresos del trabajo
  { kind: 'income', scope: 'work', name: 'Viajes inDriver', icon: 'car-taxi-front', color: '#A3E635' },
  { kind: 'income', scope: 'work', name: 'Viajes particulares', icon: 'car', color: '#84CC16' },
  { kind: 'income', scope: 'work', name: 'Propinas', icon: 'hand-coins', color: '#4ADE80' },
  { kind: 'income', scope: 'work', name: 'Bonos de plataforma', icon: 'gift', color: '#34D399' },
  // Ingresos personales
  { kind: 'income', scope: 'personal', name: 'Otros ingresos', icon: 'circle-ellipsis', color: '#9AA3B5' },
  // Gastos del trabajo (costo operativo)
  { kind: 'expense', scope: 'work', name: 'Gasolina', icon: 'fuel', color: '#FB923C' },
  { kind: 'expense', scope: 'work', name: 'Comisión inDriver', icon: 'percent', color: '#F97316' },
  { kind: 'expense', scope: 'work', name: 'Mantenimiento', icon: 'wrench', color: '#38BDF8' },
  { kind: 'expense', scope: 'work', name: 'Lavado', icon: 'droplets', color: '#60A5FA' },
  { kind: 'expense', scope: 'work', name: 'Parqueo y peajes', icon: 'square-parking', color: '#A78BFA' },
  { kind: 'expense', scope: 'work', name: 'Repuestos', icon: 'cog', color: '#C084FC' },
  { kind: 'expense', scope: 'work', name: 'Otros gastos del carro', icon: 'car-front', color: '#94A3B8' },
  // Gastos personales
  { kind: 'expense', scope: 'personal', name: 'Alimentación', icon: 'utensils', color: '#FACC15' },
  { kind: 'expense', scope: 'personal', name: 'Bebidas y snacks', icon: 'cup-soda', color: '#FDE047' },
  { kind: 'expense', scope: 'personal', name: 'Salud', icon: 'heart-pulse', color: '#F87171' },
  { kind: 'expense', scope: 'personal', name: 'Hogar', icon: 'house', color: '#F472B6' },
  { kind: 'expense', scope: 'personal', name: 'Teléfono y datos', icon: 'smartphone', color: '#2DD4BF' },
  { kind: 'expense', scope: 'personal', name: 'Entretenimiento', icon: 'clapperboard', color: '#FB7185' },
  { kind: 'expense', scope: 'personal', name: 'Otros gastos', icon: 'circle-ellipsis', color: '#9AA3B5' },
  // Sistema
  {
    kind: 'expense',
    scope: 'personal',
    name: 'Pago de deudas',
    icon: 'credit-card',
    color: '#94A3B8',
    isSystem: true,
  },
  {
    kind: 'income',
    scope: 'personal',
    name: 'Cobro de deudas',
    icon: 'hand-coins',
    color: '#94A3B8',
    isSystem: true,
  },
  { kind: 'income', scope: 'personal', name: 'Ajuste de saldo', icon: 'scale', color: '#64748B', isSystem: true },
  { kind: 'expense', scope: 'personal', name: 'Ajuste de saldo', icon: 'scale', color: '#64748B', isSystem: true },
];

/** Cuentas con las que arranca la app (solo si todavía no hay ninguna cuenta). */
const CUENTAS: NewAccount[] = [
  { name: 'Efectivo', type: 'cash', icon: 'wallet', color: '#A3E635', sortOrder: 0 },
  { name: 'Billetera inDriver', type: 'platform_wallet', icon: 'smartphone', color: '#F97316', sortOrder: 1 },
];

/** Idempotente: se puede correr las veces que haga falta. */
export function sembrar(db: Db) {
  db.transaction((tx) => {
    tx.insert(categories).values(CATEGORIAS).onConflictDoNothing().run();
    tx.insert(settings)
      .values(Object.entries(AJUSTES_POR_DEFECTO).map(([key, value]) => ({ key, value })))
      .onConflictDoNothing()
      .run();
    const hayCuentas = tx.select({ n: sql<number>`count(*)` }).from(accounts).get();
    if ((hayCuentas?.n ?? 0) === 0) tx.insert(accounts).values(CUENTAS).run();
  });
}
