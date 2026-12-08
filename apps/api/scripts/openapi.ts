import swagger from '@fastify/swagger';
import { jsonSchemaTransform, jsonSchemaTransformObject } from 'fastify-type-provider-zod';
import pino from 'pino';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/core/config';
import { createDatabase } from '../src/db/client';

export const OPENAPI_FILE = new URL('../openapi.json', import.meta.url);

export async function openapiDocument() {
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    PGLITE_DIR: 'memory://',
    MCP_ENABLED: 'true',
    MCP_APP_ENABLED: 'false',
  });
  const logger = pino({ level: 'silent' });
  const database = createDatabase(config, logger);
  const app = await buildApp(config, database, logger, {
    describe: (instance) =>
      instance.register(swagger, {
        openapi: {
          openapi: '3.1.0',
          info: {
            title: 'my-home api',
            version: '1',
            description:
              'Generated from the routes and their zod schemas (pnpm openapi:generate). Every route except /api/health/live needs a signed-in session or a bearer token.',
          },
          components: {
            securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
          },
          security: [{ bearer: [] }],
        },
        transform: jsonSchemaTransform,
        transformObject: jsonSchemaTransformObject,
      }),
  });
  try {
    await app.ready();
    return JSON.parse(JSON.stringify(app.swagger())) as unknown;
  } finally {
    await app.close();
    await database.close();
  }
}
