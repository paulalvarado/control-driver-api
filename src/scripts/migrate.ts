// npm run db:migrate — aplica las migraciones pendientes de ./drizzle.
import { db, sqlite } from '../db/client.js';
import { aplicarMigraciones } from '../db/migrate.js';
import { logger } from '../lib/logger.js';

aplicarMigraciones(db);
logger.info('Migraciones aplicadas');
sqlite.close();
