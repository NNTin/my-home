import {
  ACCESS_OFF,
  AccessStatus,
  CreateKeyBody,
  CreateKeyResponse,
  expiryDate,
  Grant,
  GrantParams,
  ListGrantsResponse,
} from '@my-home/shared/access';
import { NoContent } from '@my-home/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import { mcpResource, type Config } from '../core/config';
import { fails } from '../core/errors';
import { accessStore, type AccessOptions, type Caller } from '../db/access';
import type { Db } from '../db/types';

export type AccessConfig = Pick<
  Config,
  'agentUsernames' | 'publicOrigin' | 'userdataTrashRetentionDays'
>;

export const accessOptions = (
  config: AccessConfig,
  now: (() => Date) | undefined,
  log: { warn: (message: string) => void },
): AccessOptions => ({
  resource: mcpResource(config),
  retentionDays: config.userdataTrashRetentionDays,
  ...(now ? { now } : {}),
  warn: (message) => log.warn(message),
});

export const accessOffRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/access/status', { schema: { response: { 200: AccessStatus } } }, () => ACCESS_OFF);
};

export const accessRoutes =
  (db: Db, config: AccessConfig, now?: () => Date, viewer = false): FastifyPluginAsyncZod =>
  async (app) => {
    const store = accessStore(db, accessOptions(config, now, app.log));
    const callerOf = (headers: Parameters<typeof resolveActor>[0]): Caller => {
      const { actor, username } = resolveActor(headers, config);
      return { actor, username };
    };

    app.get(
      '/access/grants',
      { schema: { response: { 200: ListGrantsResponse } } },
      async (request) => ({
        items: await store.list(callerOf(request.headers)),
      }),
    );

    app.get('/access/status', { schema: { response: { 200: AccessStatus } } }, async (request) => ({
      ...(await store.status(callerOf(request.headers))),
      viewer,
    }));

    app.post(
      '/access/keys',
      { schema: { body: CreateKeyBody, response: { 201: CreateKeyResponse, ...fails.invalid } } },
      async (request, reply) => {
        const { name, scopes, ...expiry } = request.body;
        const created = await store.createKey(callerOf(request.headers), {
          name,
          scopes,
          expiresAt: expiryDate(expiry, (now ?? (() => new Date()))()),
        });
        return reply.code(201).header('cache-control', 'no-store').send(created);
      },
    );

    app.post(
      '/access/grants/:id/revoke',
      { schema: { params: GrantParams, response: { 200: Grant, ...fails.gone } } },
      (request) => store.revoke(request.params.id, callerOf(request.headers)),
    );

    app.delete(
      '/access/grants/:id',
      {
        schema: {
          params: GrantParams,
          response: { 204: NoContent, ...fails.gone, ...fails.invalid },
        },
      },
      async (request, reply) => {
        await store.remove(request.params.id, callerOf(request.headers));
        return reply.code(204).send(null);
      },
    );
  };
