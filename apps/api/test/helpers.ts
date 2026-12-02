import { pino } from 'pino';
import sharp from 'sharp';
import { buildApp, type AppDeps } from '../src/app';
import { loadConfig } from '../src/core/config';
import { createDatabase } from '../src/db/client';
import { clients, events, grants, pending, tokens } from '../src/db/access-schema';
import {
  generatedImages,
  imageGenerationAttempts,
  imageGenerationLimit,
  photoRequests,
  photos,
} from '../src/db/media-schema';
import { homes } from '../src/db/schema';
import {
  history,
  homeSettings,
  imports,
  issuedIds,
  notes,
  openingOverrides,
  placements,
} from '../src/db/userdata-schema';

export async function createTestApp(
  env: NodeJS.ProcessEnv = {},
  deps: AppDeps = {},
  log?: { write(line: string): void },
) {
  const config = loadConfig({
    MCP_APP_ENABLED: 'false',
    ...process.env,
    ...env,
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    PGLITE_DIR: 'memory://',
  });
  const logger = log ? pino({ level: 'trace' }, log) : pino({ level: 'silent' });
  const database = createDatabase(config, logger);
  await database.migrate();
  await database.db.delete(homes);
  const app = await buildApp(config, database, logger, deps);
  app.addHook('onClose', () => database.close());
  await app.ready();
  return { app, database, logger };
}

type TestApp = Awaited<ReturnType<typeof createTestApp>>;

export async function clearMedia({ database }: Pick<TestApp, 'database'>) {
  await database.db.delete(photos);
  await database.db.delete(photoRequests);
  await database.db.delete(generatedImages);
  await database.db.delete(imageGenerationAttempts);
  await database.db.delete(imageGenerationLimit);
}

export async function clearUserdata({ database }: Pick<TestApp, 'database'>) {
  await database.db.delete(placements);
  await database.db.delete(openingOverrides);
  await database.db.delete(history);
  await database.db.delete(issuedIds);
  await database.db.delete(notes);
  await database.db.delete(homeSettings);
  await database.db.delete(imports);
}

export async function clearAccess(
  { database }: Pick<TestApp, 'database'>,
  { keepClients = false }: { keepClients?: boolean } = {},
) {
  await database.db.delete(tokens);
  await database.db.delete(grants);
  await database.db.delete(pending);
  await database.db.delete(events);
  if (!keepClients) await database.db.delete(clients);
}

export function injector({ app }: Pick<TestApp, 'app'>) {
  return (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    payload?: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.inject({
      method,
      url,
      headers,
      ...(payload !== undefined && { payload: payload as object }),
    });
}

export async function testImage(
  options: {
    width?: number;
    height?: number;
    format?: 'jpeg' | 'png' | 'webp' | 'gif';
    exif?: Parameters<ReturnType<typeof sharp>['withExif']>[0];
    orientation?: number;
  } = {},
): Promise<Buffer> {
  const { width = 64, height = 48, format = 'jpeg' } = options;
  let image = sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } },
  });
  if (options.exif) image = image.withExif(options.exif);
  if (options.orientation) image = image.withMetadata({ orientation: options.orientation });
  return image.toFormat(format).toBuffer();
}

export async function uploadPayload(meta: unknown, image: Buffer | undefined) {
  const form = new FormData();
  if (meta !== undefined) form.set('meta', typeof meta === 'string' ? meta : JSON.stringify(meta));
  if (image) form.set('image', new Blob([new Uint8Array(image)]), 'photo.jpg');
  const response = new Response(form);
  return {
    payload: Buffer.from(await response.arrayBuffer()),
    headers: { 'content-type': response.headers.get('content-type')! },
  };
}
