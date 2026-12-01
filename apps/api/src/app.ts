import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Logger, LoggerOptions } from 'pino';
import type { Config } from './core/config';
import type { Database } from './db/client';
import { errorHandler } from './core/errors';
import { catalogRoutes } from './routes/catalog';
import { generatedImageRoutes } from './routes/generated-images';
import { healthRoutes } from './routes/health';
import { homeRoutes } from './routes/homes';
import { noteRoutes } from './routes/notes';
import { openingOverrideRoutes } from './routes/opening-overrides';
import { photoRoutes } from './routes/photos';
import { placementRoutes } from './routes/placements';
import { seedRoutes } from './routes/seed';
import { useRoutes } from './routes/uses';

export function loggerOptions(config: Config): LoggerOptions {
  const pretty = config.env === 'development' && process.stdout.isTTY;
  return {
    level: config.logLevel,
    ...(pretty && { transport: { target: 'pino-pretty', options: { colorize: true } } }),
  };
}

const MAX_BODY_BYTES = 10 * 1024 * 1024;

export async function buildApp(config: Config, database: Database, logger: Logger) {
  const app = Fastify({
    loggerInstance: logger,
    bodyLimit: MAX_BODY_BYTES,
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);

  await app.register(
    async (api) => {
      await api.register(healthRoutes(database, config));
      await api.register(homeRoutes(database.db, config));
      await api.register(photoRoutes(database.db, config));
      await api.register(generatedImageRoutes(database.db, config));
      await api.register(catalogRoutes(database.db, config));
      await api.register(useRoutes(database.db, config));
      await api.register(placementRoutes(database.db, config));
      await api.register(openingOverrideRoutes(database.db, config));
      await api.register(noteRoutes(database.db, config));
      await api.register(seedRoutes(database.db, config));
    },
    { prefix: '/api' },
  );

  return app;
}
