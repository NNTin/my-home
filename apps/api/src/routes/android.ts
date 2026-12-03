import { HOME_SCHEMA_VERSION } from '@my-home/shared';
import {
  AndroidContext,
  AndroidContextQuery,
  canonicalJson,
  CONTEXT_LIFETIME_SECONDS,
  contextToSign,
} from '@my-home/shared/android';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHash, sign } from 'node:crypto';
import { principalOf, resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { fails, notFound, refused } from '../core/errors';
import { homeStore } from '../db/homes';
import type { Db } from '../db/types';

type AndroidConfig = Pick<
  Config,
  | 'agentUsernames'
  | 'androidPrincipalHeader'
  | 'androidContextKey'
  | 'environmentName'
  | 'photoMaxUploadBytes'
>;

export const androidRoutes =
  (db: Db, config: AndroidConfig, now: () => Date = () => new Date()): FastifyPluginAsyncZod =>
  async (app) => {
    const homes = homeStore(db);

    app.get(
      '/android/context',
      {
        schema: {
          querystring: AndroidContextQuery,
          response: { 200: AndroidContext, ...fails.invalid, ...fails.forbidden, ...fails.gone },
        },
      },
      async (request, reply) => {
        const actor = resolveActor(request.headers, config);
        const principalId = principalOf(request.headers, config);
        if (actor.source !== 'identity' || actor.actor !== 'owner' || principalId === undefined) {
          throw refused('forbidden', 'The Android app serves a signed-in owner');
        }
        const { nonce, homeId } = request.query;
        const home = homeId === undefined ? undefined : await homes.get(homeId);
        if (homeId !== undefined && home === undefined) throw notFound('Home', homeId);
        const key = config.androidContextKey;
        const context: AndroidContext = {
          environment: config.environmentName,
          principalId,
          nonce,
          lifetimeSeconds: CONTEXT_LIFETIME_SECONDS,
          issuedAt: now().toISOString(),
          ...(key && { keyId: key.keyId }),
          homeId: home?.id ?? null,
          homeRevision: home
            ? createHash('sha256').update(canonicalJson(home)).digest('hex')
            : null,
          homeSchemaVersion: HOME_SCHEMA_VERSION,
          maxUploadBytes: config.photoMaxUploadBytes,
          capabilities: key ? { signedContext: 1 } : {},
        };
        if (key) {
          context.signature = sign(
            null,
            Buffer.from(contextToSign(context)),
            key.privateKey,
          ).toString('base64');
        }
        return reply.header('cache-control', 'no-store').send(context);
      },
    );
  };
