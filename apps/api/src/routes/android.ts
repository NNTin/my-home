import { HOME_SCHEMA_VERSION, HomeId } from '@my-home/shared';
import {
  AndroidContext,
  AndroidContextQuery,
  canonicalJson,
  CaptureReceiptLookup,
  CONTEXT_LIFETIME_SECONDS,
  contextToSign,
  PlacementCommandReceiptLookup,
  ReceiptParams,
} from '@my-home/shared/android';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHash, sign } from 'node:crypto';
import { principalOf, resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { fails, notFound, refused } from '../core/errors';
import { homeStore } from '../db/homes';
import { photoStore } from '../db/photos';
import { placementStore } from '../db/placements';
import type { Db } from '../db/types';

type AndroidConfig = Pick<
  Config,
  | 'agentUsernames'
  | 'androidPrincipalHeader'
  | 'androidContextKey'
  | 'environmentName'
  | 'photoMaxUploadBytes'
  | 'photoTrashRetentionDays'
  | 'userdataTrashRetentionDays'
>;

export const androidRoutes =
  (db: Db, config: AndroidConfig, now: () => Date = () => new Date()): FastifyPluginAsyncZod =>
  async (app) => {
    const homes = homeStore(db);
    const photos = photoStore(db, { retentionDays: config.photoTrashRetentionDays });
    const placements = placementStore(db, { retentionDays: config.userdataTrashRetentionDays });

    const principal = (headers: FastifyRequest['headers']) => {
      const actor = resolveActor(headers, config);
      const principalId = principalOf(headers, config);
      if (actor.source !== 'identity' || actor.actor !== 'owner' || principalId === undefined) {
        throw refused('forbidden', 'The Android app serves a signed-in owner');
      }
      return principalId;
    };

    const looked = <R>(held: { receipt: R; present: boolean } | undefined) =>
      held
        ? {
            status: 'committed' as const,
            resource: held.present ? ('present' as const) : ('removed' as const),
            receipt: held.receipt,
          }
        : { status: 'none' as const };

    app.get(
      '/android/ingests/:id',
      {
        schema: {
          params: ReceiptParams,
          response: { 200: CaptureReceiptLookup, ...fails.invalid, ...fails.forbidden },
        },
      },
      async (request, reply) =>
        reply
          .header('cache-control', 'no-store')
          .send(looked(await photos.ingest(principal(request.headers), request.params.id))),
    );

    app.get(
      '/android/placement-commands/:id',
      {
        schema: {
          params: ReceiptParams,
          response: { 200: PlacementCommandReceiptLookup, ...fails.invalid, ...fails.forbidden },
        },
      },
      async (request, reply) =>
        reply
          .header('cache-control', 'no-store')
          .send(looked(await placements.command(principal(request.headers), request.params.id))),
    );

    app.get(
      '/android/context',
      {
        schema: {
          querystring: AndroidContextQuery,
          response: { 200: AndroidContext, ...fails.invalid, ...fails.forbidden, ...fails.gone },
        },
      },
      async (request, reply) => {
        const principalId = principal(request.headers);
        const { nonce, homeId } = request.query;
        const id = homeId === undefined ? undefined : HomeId.safeParse(homeId);
        const home = id?.success ? await homes.get(id.data) : undefined;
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
          capabilities: {
            ...(key && { signedContext: 1 as const }),
            captureIdempotency: 1,
            photoCaptureMetadata: 1,
            photoRollProjection: 1,
            placementCommandIdempotency: 1,
          },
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
