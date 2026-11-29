import {
  CreatePlacementBody,
  ListPlacementsQuery,
  ListPlacementsResponse,
  Placement,
  PlacementParams,
  RemovePlacementQuery,
  UpdatePlacementBody,
  UseHomeParams,
} from '@my-home/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { fails } from '../core/errors';
import type { Db } from '../db/types';
import { placementStore } from '../db/placements';

export const placementRoutes =
  (
    db: Db,
    config: Pick<Config, 'agentUsernames' | 'userdataTrashRetentionDays'>,
  ): FastifyPluginAsyncZod =>
  async (app) => {
    const store = placementStore(db, { retentionDays: config.userdataTrashRetentionDays });

    app.get(
      '/homes/:homeId/placements',
      {
        schema: {
          params: UseHomeParams,
          querystring: ListPlacementsQuery,
          response: { 200: ListPlacementsResponse, ...fails.invalid, ...fails.gone },
        },
      },
      async (request) => ({
        items: await store.list(request.params.homeId, request.query.include === 'removed'),
      }),
    );

    app.post(
      '/homes/:homeId/placements',
      {
        schema: {
          params: UseHomeParams,
          body: CreatePlacementBody,
          response: { 201: Placement, ...fails.invalid, ...fails.gone, ...fails.unfit },
        },
      },
      async (request, reply) => {
        const placement = await store.create(
          request.params.homeId,
          request.body,
          resolveActor(request.headers, config),
        );
        return reply.code(201).send(placement);
      },
    );

    app.patch(
      '/homes/:homeId/placements/:id',
      {
        schema: {
          params: PlacementParams,
          body: UpdatePlacementBody,
          response: {
            200: Placement,
            ...fails.invalid,
            ...fails.gone,
            ...fails.conflict,
            ...fails.unfit,
          },
        },
      },
      async (request) => {
        const { homeId, id } = request.params;
        return store.update(homeId, id, request.body, resolveActor(request.headers, config));
      },
    );

    app.delete(
      '/homes/:homeId/placements/:id',
      {
        schema: {
          params: PlacementParams,
          querystring: RemovePlacementQuery,
          response: { 200: Placement, ...fails.invalid, ...fails.gone, ...fails.conflict },
        },
      },
      async (request) => {
        const { homeId, id } = request.params;
        const actor = resolveActor(request.headers, config);
        return store.setRemoved(homeId, id, true, actor, request.query.version);
      },
    );

    app.post(
      '/homes/:homeId/placements/:id/restore',
      {
        schema: {
          params: PlacementParams,
          response: { 200: Placement, ...fails.gone, ...fails.conflict },
        },
      },
      async (request) => {
        const { homeId, id } = request.params;
        return store.setRemoved(homeId, id, false, resolveActor(request.headers, config));
      },
    );
  };
