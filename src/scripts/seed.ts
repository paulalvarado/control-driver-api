// npm run db:seed — categorías y ajustes por defecto (idempotente).
import { db, sqlite } from '../db/client.js';
import { sembrar } from '../db/seed.js';
import { logger } from '../lib/logger.js';

sembrar(db);
logger.info('Datos iniciales cargados');
sqlite.close();
