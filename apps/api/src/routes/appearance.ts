import { HomeParams } from '@my-home/shared';
import { Appearance, AppearanceRequest, MASKS_LIMITS, MasksStatus } from '@my-home/shared/masks';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { signedIn } from '../core/actor';
import type { Config } from '../core/config';
import { fails, notFound, unavailable } from '../core/errors';
import { homeStore } from '../db/homes';
import type { Db } from '../db/types';
import { MASKS_SAYS, type AskMasks } from '../masks/client';
import { pace } from '../masks/pace';

export const appearanceRoutes =
  (
    db: Db,
    config: Pick<Config, 'agentUsernames' | 'env'>,
    ask: AskMasks | undefined,
  ): FastifyPluginAsyncZod =>
  async (app) => {
    const homes = homeStore(db);
    const inTurn = pace();

    app.get('/masks/status', { schema: { response: { 200: MasksStatus } } }, () => ({
      inference: ask ? ('on' as const) : ('off' as const),
    }));

    app.post(
      '/homes/:id/pets/appearance',
      {
        bodyLimit: MASKS_LIMITS.bodyBytes,
        schema: {
          params: HomeParams,
          body: AppearanceRequest,
          response: {
            200: Appearance,
            ...fails.invalid,
            ...fails.forbidden,
            ...fails.gone,
            ...fails.tooLarge,
            ...fails.tooMany,
            ...fails.unavailable,
          },
        },
      },
      async (request, reply) => {
        const caller = signedIn(request.headers, config, 'Crops of a pet');
        if (!(await homes.get(request.params.id))) throw notFound('Home', request.params.id);
        if (!ask) throw unavailable(MASKS_SAYS.off);
        const appearance = await inTurn(caller, () => ask(request.body));
        return reply.header('cache-control', 'no-store').send(appearance);
      },
    );
  };
