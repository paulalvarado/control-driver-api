/**
 * Respaldos de la base SQLite (BACKUP_CRON, por defecto 03:00).
 *
 * `VACUUM INTO` genera una copia consistente sin detener la API. Se guarda en
 * `<carpeta de la base>/backups/control-driver-YYYY-MM-DD.db` (en producción, dentro del
 * volumen `/data`) y se borran los respaldos más viejos que BACKUP_RETENTION_DAYS.
 */
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type BetterSqlite3 from 'better-sqlite3';
import { env } from '../config/env.js';
import { hoy, sumarDias } from '../lib/dates.js';
import { logger } from '../lib/logger.js';

/** Formato del nombre de archivo de un respaldo. */
const PATRON_RESPALDO = /^control-driver-(\d{4}-\d{2}-\d{2})\.db$/;

/** Carpeta de respaldos junto a la base de datos. */
export function carpetaRespaldos(): string {
  return join(dirname(env.DATABASE_PATH), 'backups');
}

/**
 * Lista los respaldos existentes, del más reciente al más antiguo.
 */
export function listarRespaldos() {
  const carpeta = carpetaRespaldos();
  let archivos: string[] = [];
  try {
    archivos = readdirSync(carpeta);
  } catch {
    return [];
  }
  return archivos
    .filter((a) => PATRON_RESPALDO.test(a))
    .map((nombre) => {
      const info = statSync(join(carpeta, nombre));
      return {
        name: nombre,
        date: nombre.match(PATRON_RESPALDO)?.[1] ?? '',
        sizeBytes: info.size,
        createdAt: info.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

/**
 * Ruta absoluta de un respaldo por nombre, o null si el nombre no es válido o no existe.
 * Valida el patrón para impedir rutas arbitrarias (p. ej. "../.env").
 */
export function rutaRespaldo(nombre: string): string | null {
  if (!PATRON_RESPALDO.test(basename(nombre)) || basename(nombre) !== nombre) return null;
  const ruta = join(carpetaRespaldos(), nombre);
  try {
    statSync(ruta);
    return ruta;
  } catch {
    return null;
  }
}

/**
 * Crea el respaldo del día (lo reemplaza si ya existía) y aplica la retención.
 *
 * @returns Datos del respaldo creado.
 */
export function crearRespaldo(sqlite: BetterSqlite3.Database, fecha = hoy()) {
  if (env.DATABASE_PATH === ':memory:') throw new Error('No hay archivo de base de datos que respaldar');
  const carpeta = carpetaRespaldos();
  mkdirSync(carpeta, { recursive: true });

  const nombre = `control-driver-${fecha}.db`;
  const destino = join(carpeta, nombre);
  rmSync(destino, { force: true }); // VACUUM INTO falla si el archivo ya existe.
  sqlite.prepare('VACUUM INTO ?').run(destino);

  // Retención: borra los respaldos anteriores al límite.
  const limite = sumarDias(fecha, -env.BACKUP_RETENTION_DAYS);
  for (const r of listarRespaldos()) {
    if (r.date < limite) {
      rmSync(join(carpeta, r.name), { force: true });
      logger.info('Respaldo antiguo eliminado', { nombre: r.name });
    }
  }

  const tamano = statSync(destino).size;
  logger.info('Respaldo creado', { nombre, bytes: tamano });
  return { name: nombre, sizeBytes: tamano };
}
