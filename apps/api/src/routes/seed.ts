import {
  ApiError,
  formatSeed,
  HomeSeed,
  normalizeSeed,
  SEED_ACTOR_NAME,
  SeedParams,
  SeedSyncReport,
  seedIssues,
} from '@my-home/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import type { Db } from '../db/types';
import { homeStore } from '../db/homes';
import { exportSeed, syncSeeds } from '../db/seed-sync';
import { problem } from '../core/errors';

export const SEED_REPLACED_ON_DEPLOY =
  '299 - "Replaced from data/homes/<home>.seed.json on the next deploy"';

export const seedRoutes =
  (db: Db, config: Pick<Config, 'agentUsernames'>): FastifyPluginAsyncZod =>
  async (app) => {
    const model = async (homeId: string, reader: Db = db) => {
      const found = await homeStore(reader).get(homeId);
      if (!found) throw problem(404, `Home "${homeId}" not found`);
      return found;
    };

    app.get('/homes/:homeId/seed', { schema: { params: SeedParams } }, async (request, reply) => {
      const seed = await db.transaction(
        async (tx) => exportSeed(tx, await model(request.params.homeId, tx)),
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      );
      return reply.type('application/json; charset=utf-8').send(formatSeed(seed));
    });

    app.put(
      '/homes/:homeId/seed',
      {
        schema: {
          params: SeedParams,
          body: HomeSeed,
          response: { 200: SeedSyncReport, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const m = await model(request.params.homeId);
        const issues = seedIssues(request.body, m);
        if (issues.length > 0) {
          throw problem(400, `Invalid seed: ${issues[0]!.path}: ${issues[0]!.message}`, { issues });
        }
        const who = resolveActor(request.headers, config);
        const seed = normalizeSeed(request.body);
        const report = await syncSeeds(db, [{ model: m, seed }], {
          actor: 'system',
          source: 'default',
          username: `${SEED_ACTOR_NAME} import by ${who.username ?? who.actor}`,
        });
        return reply.header('warning', SEED_REPLACED_ON_DEPLOY).send(report);
      },
    );
  };
