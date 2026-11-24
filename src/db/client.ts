/**
 * Conexión a SQLite (better-sqlite3) y cliente Drizzle con el esquema completo.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import { env } from '../config/env.js';
import * as schema from './schema/index.js';

/** Cliente Drizzle tipado con todo el esquema. */
export type Db = BetterSQLite3Database<typeof schema>;

/** Abre SQLite con los PRAGMA del proyecto (ver docs/base-de-datos.md). */
export function abrirBaseDeDatos(ruta: string) {
  if (ruta !== ':memory:') mkdirSync(dirname(ruta), { recursive: true });

  const sqlite = new Database(ruta);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');

  return { sqlite, db: drizzle(sqlite, { schema }) };
}

const conexion = abrirBaseDeDatos(env.DATABASE_PATH);

/** Conexión nativa (para PRAGMAs, health check y cierre). */
export const sqlite = conexion.sqlite;
/** Cliente Drizzle de la base principal. */
export const db: Db = conexion.db;
