import {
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
import { fails, notFound, refused } from '../core/errors';
import type { Db } from '../db/types';
import { homeStore } from '../db/homes';
import { exportSeed, syncSeeds } from '../db/seed-sync';

export const SEED_REPLACED_ON_DEPLOY =
  '299 - "Replaced from data/homes/<home>.seed.json on the next deploy"';

export const seedRoutes =
  (db: Db, config: Pick<Config, 'agentUsernames'>): FastifyPluginAsyncZod =>
  async (app) => {
    const model = async (homeId: string, reader: Db = db) => {
      const found = await homeStore(reader).get(homeId);
      if (!found) throw notFound('Home', homeId);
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
          response: { 200: SeedSyncReport, ...fails.invalid, ...fails.gone },
        },
      },
      async (request, reply) => {
        const m = await model(request.params.homeId);
        const issues = seedIssues(request.body, m);
        if (issues.length > 0) {
          throw refused(
            'invalid',
            `Invalid seed: ${issues[0]!.path}: ${issues[0]!.message}`,
            issues,
          );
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
