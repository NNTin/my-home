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
import { canonicalJson } from '@my-home/shared/android';
import type { FastifyRequest } from 'fastify';
import { resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { conflict, fails } from '../core/errors';
import { idempotencyOf, sha256 } from '../core/idempotency';
import type { Db } from '../db/types';
import { placementStore, type PlacementCommand } from '../db/placements';

export const placementRoutes =
  (
    db: Db,
    config: Pick<
      Config,
      'agentUsernames' | 'androidPrincipalHeader' | 'environmentName' | 'userdataTrashRetentionDays'
    >,
  ): FastifyPluginAsyncZod =>
  async (app) => {
    const store = placementStore(db, { retentionDays: config.userdataTrashRetentionDays });

    const commandOf = async (
      request: FastifyRequest,
      method: 'POST' | 'PATCH',
      homeId: string,
      route: string,
    ): Promise<{ command: PlacementCommand; stored: Placement | undefined } | undefined> => {
      const idempotency = idempotencyOf(request.headers, config);
      if (!idempotency) return undefined;
      const command: PlacementCommand = {
        commandId: idempotency.key,
        environment: config.environmentName,
        principalId: idempotency.principalId,
        method,
        route,
        requestSha256: sha256(`${method}\n${route}\n${canonicalJson(request.body)}`),
        homeId,
      };
      const held = await store.command(idempotency.principalId, idempotency.key);
      if (held && held.receipt.requestSha256 !== command.requestSha256) {
        throw conflict(`Command "${command.commandId}" was sent with another request`, {
          conflicts: ['command'],
        });
      }
      return { command, stored: held && Placement.parse(held.receipt.response) };
    };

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
          response: {
            200: Placement,
            201: Placement,
            ...fails.invalid,
            ...fails.forbidden,
            ...fails.gone,
            ...fails.conflict,
            ...fails.unfit,
          },
        },
      },
      async (request, reply) => {
        const { homeId } = request.params;
        const commanded = await commandOf(
          request,
          'POST',
          homeId,
          `/api/homes/${homeId}/placements`,
        );
        if (commanded?.stored) return reply.code(200).send(commanded.stored);
        const placement = await store.create(
          homeId,
          request.body,
          resolveActor(request.headers, config),
          commanded?.command,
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
            ...fails.forbidden,
            ...fails.gone,
            ...fails.conflict,
            ...fails.unfit,
          },
        },
      },
      async (request) => {
        const { homeId, id } = request.params;
        const route = `/api/homes/${homeId}/placements/${id}`;
        const commanded = await commandOf(request, 'PATCH', homeId, route);
        if (commanded?.stored) return commanded.stored;
        return store.update(
          homeId,
          id,
          request.body,
          resolveActor(request.headers, config),
          commanded?.command,
        );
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
