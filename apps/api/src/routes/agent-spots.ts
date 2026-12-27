import { UseHomeParams } from '@my-home/shared';
import { agentSpots, AgentSpotsResponse } from '@my-home/shared/activity-spots';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Config } from '../core/config';
import { fails, found } from '../core/errors';
import { homeStore } from '../db/homes';
import { placementStore } from '../db/placements';
import type { Db } from '../db/types';

export const agentSpotRoutes =
  (db: Db, config: Pick<Config, 'userdataTrashRetentionDays'>): FastifyPluginAsyncZod =>
  async (app) => {
    const homes = homeStore(db);
    const placements = placementStore(db, { retentionDays: config.userdataTrashRetentionDays });

    app.get(
      '/homes/:homeId/agent-spots',
      {
        schema: {
          params: UseHomeParams,
          response: { 200: AgentSpotsResponse, ...fails.gone },
        },
      },
      async (request) => {
        const { homeId } = request.params;
        const model = found(await homes.get(homeId), 'Home', homeId);
        return agentSpots(model, await placements.list(homeId, false));
      },
    );
  };
