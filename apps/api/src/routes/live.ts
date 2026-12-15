import { type HomeId, HomeParams, NoContent } from '@my-home/shared';
import {
  LIVE_LEASE_HEADER,
  LIVE_LIFECYCLE,
  LIVE_LIMITS,
  liveFrame,
  LiveEntityParams,
  LiveLastKnownParams,
  LiveLease,
  LiveLeaseHeaders,
  LiveLeaseParams,
  LiveLeaseRequest,
  LivePublish,
  LivePublished,
  LiveSnapshot,
  type LiveMessage,
} from '@my-home/shared/live';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { fails, notFound, refused } from '../core/errors';
import { homeStore } from '../db/homes';
import type { Db } from '../db/types';
import type { LiveCaller, LiveFeed } from '../live/feed';

const STREAM_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-store',
  'x-accel-buffering': 'no',
  connection: 'keep-alive',
};

export const liveRoutes =
  (db: Db, config: Pick<Config, 'agentUsernames' | 'env'>, feed: LiveFeed): FastifyPluginAsyncZod =>
  async (app) => {
    const homes = homeStore(db);

    const signedIn = (request: FastifyRequest) => {
      const actor = resolveActor(request.headers, config);
      if (actor.source !== 'identity' && config.env === 'production')
        throw refused('forbidden', 'Live poses need a signed-in identity');
      return actor.username ?? `${actor.source}:${actor.actor}`;
    };

    const home = async (request: FastifyRequest<{ Params: { id: HomeId } }>) => {
      const owner = signedIn(request);
      if (!(await homes.get(request.params.id))) throw notFound('Home', request.params.id);
      return owner;
    };

    const caller = (request: FastifyRequest): LiveCaller => ({
      owner: signedIn(request),
      secret: String(request.headers[LIVE_LEASE_HEADER]),
    });

    const written = { ...fails.invalid, ...fails.forbidden, ...fails.gone, ...fails.tooMany };

    app.get(
      '/homes/:id/live',
      {
        schema: {
          params: HomeParams,
          response: { 200: LiveSnapshot, ...fails.forbidden, ...fails.gone },
        },
      },
      async (request, reply) => {
        await home(request);
        return reply
          .header('cache-control', 'no-store')
          .send({ entities: feed.snapshot(request.params.id) });
      },
    );

    app.get(
      '/homes/:id/live/stream',
      { schema: { params: HomeParams, response: { ...fails.forbidden, ...fails.gone } } },
      async (request, reply) => {
        await home(request);
        reply.hijack();
        const out = reply.raw;
        out.writeHead(200, STREAM_HEADERS);
        let behind = false;
        const write = (message: LiveMessage) => {
          if (behind) return;
          if (out.write(liveFrame(message))) return;
          behind = true;
          request.log.warn({ home: request.params.id }, 'a live viewer fell behind');
          out.once('drain', () => {
            behind = false;
            request.log.warn({ home: request.params.id }, 'a live viewer caught up');
            write({ type: 'snapshot', entities: feed.snapshot(request.params.id) });
          });
        };
        const stop = feed.watch(request.params.id, write);
        const beat = setInterval(
          () => out.write(': keepalive\n\n'),
          LIVE_LIFECYCLE.streamHeartbeatMs,
        );
        beat.unref();
        out.once('close', () => {
          clearInterval(beat);
          stop();
        });
      },
    );

    app.post(
      '/homes/:id/live/leases',
      {
        bodyLimit: LIVE_LIMITS.bodyBytes,
        schema: {
          params: HomeParams,
          body: LiveLeaseRequest,
          response: { 201: LiveLease, ...written },
        },
      },
      async (request, reply) => {
        const owner = await home(request);
        return reply
          .code(201)
          .header('cache-control', 'no-store')
          .send(feed.lease(request.params.id, owner, request.body));
      },
    );

    app.put(
      '/homes/:id/live/leases/:leaseId',
      {
        bodyLimit: LIVE_LIMITS.bodyBytes,
        schema: {
          params: LiveLeaseParams,
          headers: LiveLeaseHeaders,
          body: LivePublish,
          response: { 200: LivePublished, ...written },
        },
      },
      async (request) =>
        feed.publish(request.params.id, request.params.leaseId, caller(request), request.body),
    );

    app.delete(
      '/homes/:id/live/leases/:leaseId',
      {
        schema: {
          params: LiveLeaseParams,
          headers: LiveLeaseHeaders,
          response: { 204: NoContent, ...written },
        },
      },
      async (request, reply) => {
        feed.remove(request.params.id, request.params.leaseId, caller(request));
        return reply.code(204).send(null);
      },
    );

    app.delete(
      '/homes/:id/live/last-known/:entityId',
      {
        schema: {
          params: LiveLastKnownParams,
          response: { 204: NoContent, ...fails.forbidden, ...fails.gone },
        },
      },
      async (request, reply) => {
        await home(request);
        const { id, entityId } = request.params;
        if (!feed.forget(id, entityId)) throw notFound('Last known place', entityId);
        return reply.code(204).send(null);
      },
    );

    app.delete(
      '/homes/:id/live/leases/:leaseId/entities/:entityId',
      {
        schema: {
          params: LiveEntityParams,
          headers: LiveLeaseHeaders,
          response: { 204: NoContent, ...written },
        },
      },
      async (request, reply) => {
        const { id, leaseId, entityId } = request.params;
        feed.remove(id, leaseId, caller(request), entityId);
        return reply.code(204).send(null);
      },
    );
  };
