/**
 * Datos iniciales de cada usuario (categorías por defecto, cuentas base Efectivo y Billetera
 * inDriver, y ajustes) y arranque del administrador a partir del .env.
 *
 * Todo es idempotente: se ejecuta en cada arranque y solo inserta lo que falte.
 */
import { and, eq, sql } from 'drizzle-orm';
import { env } from '../config/env.js';
import { normalizarUsuario } from '../modules/auth/auth.service.js';
import { AJUSTES_POR_DEFECTO } from '../modules/settings/settings.service.js';
import type { Db } from './client.js';
import { accounts, categories, type NewAccount, type NewCategory, settings, users } from './schema/index.js';

/** Fila sin dueño: el seed le pone el `userId` del usuario que se está sembrando. */
type SinUsuario<T> = Omit<T, 'userId'>;

/**
 * Los iconos son nombres de lucide-react; la app los resuelve.
 * `scope: 'work'` = cuenta para la ganancia neta y las metas.
 */
const CATEGORIAS: SinUsuario<NewCategory>[] = [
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
const CUENTAS: SinUsuario<NewAccount>[] = [
  { name: 'Efectivo', type: 'cash', icon: 'wallet', color: '#A3E635', sortOrder: 0 },
  { name: 'Billetera inDriver', type: 'platform_wallet', icon: 'smartphone', color: '#F97316', sortOrder: 1 },
];

/**
 * Siembra los datos iniciales de un usuario: categorías y ajustes que falten y, si todavía no
 * tiene cuentas, Efectivo y Billetera inDriver. Se usa al registrarse y en cada arranque.
 *
 * @param uid Id del usuario.
 */
export function sembrarUsuario(db: Db, uid: number) {
  db.transaction((tx) => {
    tx.insert(categories)
      .values(CATEGORIAS.map((c) => ({ ...c, userId: uid })))
      .onConflictDoNothing()
      .run();
    tx.insert(settings)
      .values(Object.entries(AJUSTES_POR_DEFECTO).map(([key, value]) => ({ userId: uid, key, value })))
      .onConflictDoNothing()
      .run();
    const hayCuentas = tx.select({ n: sql<number>`count(*)` }).from(accounts).where(eq(accounts.userId, uid)).get();
    if ((hayCuentas?.n ?? 0) === 0)
      tx.insert(accounts)
        .values(CUENTAS.map((c) => ({ ...c, userId: uid })))
        .run();
  });
}

/**
 * Garantiza que exista el administrador. La migración multiusuario crea el usuario 1 sin
 * contraseña (dueño de los datos que ya había); aquí se completa con ADMIN_USERNAME y
 * ADMIN_PASSWORD_HASH del .env. Después el .env ya no se vuelve a leer para el login: la
 * contraseña se cambia desde la app.
 *
 * En una base vacía (sin usuario 1) crea el administrador desde el .env.
 */
export function asegurarAdministrador(db: Db) {
  const username = normalizarUsuario(env.ADMIN_USERNAME);
  const pendiente = db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.passwordHash, '')))
    .get();
  if (pendiente) {
    db.update(users).set({ username, passwordHash: env.ADMIN_PASSWORD_HASH }).where(eq(users.id, pendiente.id)).run();
    return;
  }
  const hayAdmin = db.select({ id: users.id }).from(users).where(eq(users.role, 'admin')).get();
  if (!hayAdmin) {
    db.insert(users).values({ username, passwordHash: env.ADMIN_PASSWORD_HASH, role: 'admin' }).run();
  }
}

/** Arranque: administrador y datos iniciales de todos los usuarios. Idempotente. */
export function sembrar(db: Db) {
  asegurarAdministrador(db);
  for (const { id } of db.select({ id: users.id }).from(users).all()) sembrarUsuario(db, id);
}
