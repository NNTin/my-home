import { BootstrapQuery, BootstrapResponse, type HomeId } from '@my-home/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Config } from '../core/config';
import { fails, notFound } from '../core/errors';
import { homeSettingsStore, withSettings } from '../db/home-settings';
import { homeStore } from '../db/homes';
import { openingOverrideStore } from '../db/opening-overrides';
import { placementStore } from '../db/placements';
import type { Db } from '../db/types';

const HOMES_LISTED = 50;

export const bootstrapRoutes =
  (db: Db, config: Pick<Config, 'userdataTrashRetentionDays'>): FastifyPluginAsyncZod =>
  async (app) => {
    const homes = homeStore(db);
    const settings = homeSettingsStore(db);
    const overrides = openingOverrideStore(db);
    const placements = placementStore(db, { retentionDays: config.userdataTrashRetentionDays });

    const orNothing = async <T>(what: string, log: FastifyBaseLogger, read: Promise<T>) => {
      try {
        return await read;
      } catch (err) {
        log.error({ err }, `bootstrap: ${what} could not be read; the home is sent without them`);
        return undefined;
      }
    };

    const homeOf = async (id: HomeId, log: FastifyBaseLogger) => {
      const [stored, own] = await Promise.all([homes.get(id), settings.find(id)]);
      if (!stored) throw notFound('Home', id);
      const [openingOverrides, placed] = await Promise.all([
        orNothing('the opening overrides', log, overrides.list(id)),
        orNothing('the placements', log, placements.list(id, true)),
      ]);
      return {
        model: withSettings(stored, own),
        ...(openingOverrides && { openingOverrides }),
        ...(placed && { placements: placed }),
      };
    };

    app.get(
      '/bootstrap',
      {
        schema: {
          querystring: BootstrapQuery,
          response: { 200: BootstrapResponse, ...fails.gone },
        },
      },
      async (request) => {
        const listed = await homes.list(HOMES_LISTED);
        const id = request.query.home ?? listed[0]?.id;
        if (!id) return { homes: listed };
        return { homes: listed, home: await homeOf(id as HomeId, request.log) };
      },
    );
  };
