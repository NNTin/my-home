import Fastify, { type FastifyInstance, type RawServerDefault } from 'fastify';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Logger, LoggerOptions } from 'pino';
import type { Config } from './core/config';
import type { Database } from './db/client';
import { createRenderWatch, type RenderState } from './core/render-ready';
import { mcpRoutes } from './mcp/route';
import { readViewer } from './mcp/viewer';
import type { Renderer, Tool } from './mcp/registry';
import { errorHandler } from './core/errors';
import { routeAccess } from './core/route-access';
import { masksClient, type AskMasks } from './masks/client';
import { accessOffRoutes, accessRoutes } from './routes/access';
import { agentSpotRoutes } from './routes/agent-spots';
import { appearanceRoutes } from './routes/appearance';
import { catalogRoutes } from './routes/catalog';
import { diagnosticsRoutes } from './routes/diagnostics';
import { clientDocuments, type ClientDocuments } from './routes/client-document';
import { generatedImageRoutes } from './routes/generated-images';
import { healthRoutes } from './routes/health';
import { bootstrapRoutes } from './routes/bootstrap';
import { homeRoutes } from './routes/homes';
import { layoutRoutes, type GitHome } from './routes/layout';
import { liveRoutes } from './routes/live';
import { liveFeed, systemClock, type LiveClock, type LiveFeed } from './live/feed';
import { inCluster, type KubeApi, watchBackups } from './live/backups';
import { probeServices } from './live/services';
import { syntheticAgents } from './live/synthetic-agent';
import { HomeId } from '@my-home/shared';
import { activitySpots } from '@my-home/shared/activity-spots';
import { homeStore } from './db/homes';
import { placementStore } from './db/placements';
import { noteRoutes } from './routes/notes';
import { oauthRoutes, wellKnownRoutes } from './routes/oauth';
import { openingOverrideRoutes } from './routes/opening-overrides';
import { photoRoutes } from './routes/photos';
import { placementRoutes } from './routes/placements';
import { androidRoutes } from './routes/android';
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
const SYNTHETIC_HOMES = 20;

export type AppInstance = FastifyInstance<
  RawServerDefault,
  IncomingMessage,
  ServerResponse,
  Logger,
  ZodTypeProvider
>;

export interface AppDeps {
  documents?: ClientDocuments;
  now?: () => Date;
  tools?: readonly Tool[];
  viewer?: () => string | undefined;
  renderer?: (viewer: string) => Renderer | undefined;
  renderState?: () => RenderState;
  toolFailed?: (tool: string, error: unknown) => void;
  describe?: (app: AppInstance) => PromiseLike<unknown>;
  gitHome?: GitHome;
  live?: LiveFeed;
  liveClock?: LiveClock;
  probeFetch?: typeof fetch;
  kube?: () => Promise<KubeApi>;
  masks?: AskMasks;
}

export async function buildApp(
  config: Config,
  database: Database,
  logger: Logger,
  deps: AppDeps = {},
) {
  const app = Fastify({
    loggerInstance: logger,
    bodyLimit: MAX_BODY_BYTES,
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.addHook('onRoute', routeAccess({ config }));
  if (deps.describe) await deps.describe(app);

  const masks =
    deps.masks ??
    (config.masksUrl === undefined
      ? undefined
      : masksClient({
          url: config.masksUrl,
          failed: (why) => logger.warn({ why }, 'the mask service gave no answer'),
        }));

  const liveClock = deps.liveClock ?? systemClock;
  const live = deps.live ?? liveFeed(liveClock);
  app.addHook('onClose', async () => live.stop());
  if (config.agentHqLive) {
    const stop = probeServices(liveClock, live, {
      environment: config.environmentName,
      database,
      webUrl: config.webUrl,
      renderUrl: config.renderUrl,
      masksUrl: config.masksUrl,
      ...(deps.probeFetch && { fetch: deps.probeFetch }),
      failed: (service, err) => logger.warn({ service, err }, 'a service probe failed'),
    });
    app.addHook('onClose', async () => stop());
  }
  if (config.backupJobs) {
    const kube = deps.kube ?? (() => inCluster());
    let stop = () => {};
    app.addHook('onReady', async () => {
      stop = watchBackups(liveClock, {
        kube,
        publish: live.publishStatus,
        failed: (err) => logger.warn({ err }, 'the backup Jobs could not be read'),
      });
    });
    app.addHook('onClose', async () => stop());
  }
  if (config.agentHqLive) {
    const homes = homeStore(database.db);
    const placements = placementStore(database.db, {
      retentionDays: config.userdataTrashRetentionDays,
    });
    const synthetic = syntheticAgents({
      feed: live,
      clock: liveClock,
      homes: async () => (await homes.list(SYNTHETIC_HOMES)).map(({ id }) => HomeId.parse(id)),
      async spots(homeId) {
        const model = await homes.get(homeId);
        return model ? activitySpots(model, await placements.list(homeId, false)) : [];
      },
      failed: (err) => logger.warn({ err }, 'the synthetic agent could not move'),
    });
    app.addHook('onReady', async () => synthetic.start());
    app.addHook('onClose', async () => synthetic.stop());
  }

  await app.register(
    async (api) => {
      await api.register(
        healthRoutes(
          database,
          config,
          deps.renderState ??
            (config.renderUrl === undefined
              ? undefined
              : createRenderWatch({ url: config.renderUrl, release: config.release })),
        ),
      );
      await api.register(homeRoutes(database.db, config));
      await api.register(bootstrapRoutes(database.db, config));
      await api.register(layoutRoutes(database.db, config, deps.gitHome));
      await api.register(photoRoutes(database.db, config));
      await api.register(generatedImageRoutes(database.db, config));
      await api.register(catalogRoutes(database.db, config));
      await api.register(useRoutes(database.db, config));
      await api.register(placementRoutes(database.db, config));
      await api.register(agentSpotRoutes(database.db, config));
      await api.register(openingOverrideRoutes(database.db, config));
      await api.register(noteRoutes(database.db, config));
      await api.register(seedRoutes(database.db, config));
      await api.register(androidRoutes(database.db, config, deps.now));
      await api.register(diagnosticsRoutes(database.db, config, deps.now));
      await api.register(liveRoutes(database.db, config, live));
      await api.register(appearanceRoutes(database.db, config, masks));
      if (!config.mcpEnabled) await api.register(accessOffRoutes);
      if (config.mcpEnabled) {
        const viewer = config.mcpAppEnabled && (deps.viewer ?? readViewer)() !== undefined;
        await api.register(accessRoutes(database.db, config, deps.now, viewer));
        await api.register(
          oauthRoutes(database.db, config, {
            documents: deps.documents ?? clientDocuments(),
            ...(deps.now ? { now: deps.now } : {}),
          }),
        );
        await api.register(
          mcpRoutes(database.db, config, {
            ...(deps.tools ? { tools: deps.tools } : {}),
            ...(deps.viewer ? { viewer: deps.viewer } : {}),
            ...(deps.renderer ? { renderer: deps.renderer } : {}),
            ...(deps.toolFailed ? { toolFailed: deps.toolFailed } : {}),
            ...(deps.now ? { now: deps.now } : {}),
          }),
        );
      }
    },
    { prefix: '/api' },
  );

  if (config.mcpEnabled) await app.register(wellKnownRoutes(config));

  return app;
}
