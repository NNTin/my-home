import { ApiError, CatalogUsageResponse, ListCatalogTypesResponse } from '@my-home/shared';
import { catalogListing } from '@my-home/shared/catalog-listing';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Config } from '../core/config';
import type { Db } from '../db/types';
import { useStore } from '../db/uses';

export const catalogRoutes =
  (db: Db, config: Pick<Config, 'userdataTrashRetentionDays'>): FastifyPluginAsyncZod =>
  async (app) => {
    const uses = useStore(db, { retentionDays: config.userdataTrashRetentionDays });
    const items = catalogListing.types.map(({ openingTypes, ...type }) => ({
      ...type,
      ...(openingTypes && { openingTypes: [...openingTypes] }),
    }));

    app.get('/catalog/types', { schema: { response: { 200: ListCatalogTypesResponse } } }, () => ({
      items,
    }));

    app.get(
      '/catalog/usage',
      { schema: { response: { 200: CatalogUsageResponse, 500: ApiError } } },
      async () => ({ counts: await uses.usage() }),
    );
  };
