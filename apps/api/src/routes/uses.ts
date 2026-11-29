import {
  HistoryEntryParams,
  ListHistoryResponse,
  ListUsesQuery,
  ListUsesResponse,
  UndoHistoryEntryResponse,
  UseHomeParams,
  UseParams,
  WhoAmIResponse,
} from '@my-home/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { fails } from '../core/errors';
import type { Db } from '../db/types';
import { useStore } from '../db/uses';

export const useRoutes =
  (
    db: Db,
    config: Pick<Config, 'agentUsernames' | 'userdataTrashRetentionDays'>,
  ): FastifyPluginAsyncZod =>
  async (app) => {
    const store = useStore(db, { retentionDays: config.userdataTrashRetentionDays });

    app.get('/whoami', { schema: { response: { 200: WhoAmIResponse } } }, (request) => {
      const { actor, source, username } = resolveActor(request.headers, config);
      return { username, actor, actorSource: source };
    });

    app.get(
      '/homes/:homeId/uses',
      {
        schema: {
          params: UseHomeParams,
          querystring: ListUsesQuery,
          response: { 200: ListUsesResponse, ...fails.invalid, ...fails.gone },
        },
      },
      async (request) => ({ items: await store.list(request.params.homeId, request.query) }),
    );

    app.get(
      '/homes/:homeId/uses/:useId/history',
      {
        schema: {
          params: UseParams,
          response: { 200: ListHistoryResponse, ...fails.gone },
        },
      },
      async (request) => ({
        items: await store.history(request.params.homeId, request.params.useId),
      }),
    );

    app.post(
      '/homes/:homeId/uses/:useId/history/:entryId/undo',
      {
        schema: {
          params: HistoryEntryParams,
          response: {
            200: UndoHistoryEntryResponse,
            ...fails.gone,
            ...fails.conflict,
          },
        },
      },
      async (request) => {
        const { homeId, useId, entryId } = request.params;
        return store.undo(homeId, useId, entryId, resolveActor(request.headers, config));
      },
    );
  };
