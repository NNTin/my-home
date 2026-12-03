import multipart from '@fastify/multipart';
import {
  CreatePhotoMeta,
  CreatePhotoRequestBody,
  EmptyTrashResponse,
  formatIssues,
  FulfilPhotoRequestBody,
  ListPhotoRequestsQuery,
  ListPhotoRequestsResponse,
  ListPhotosQuery,
  ListPhotosResponse,
  Photo,
  PhotoHomeParams,
  PhotoParams,
  PhotoPoseChangeParams,
  PhotoPoseHistoryResponse,
  PhotoRequest,
  TrashResponse,
  UndoPhotoPoseResponse,
  UpdatePhotoBody,
} from '@my-home/shared';
import type { CaptureReceipt } from '@my-home/shared/android';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { conflict, fails, found, gone, notFound, refused } from '../core/errors';
import { idempotencyOf, sha256 } from '../core/idempotency';
import type { Db } from '../db/types';
import { photoStore, type PurgeResult } from '../db/photos';
import { processImage } from '../photos/image';

async function readUpload(request: FastifyRequest) {
  let meta: string | undefined;
  let image: Buffer | undefined;
  for await (const part of request.parts()) {
    if (part.type === 'file') {
      const data = await part.toBuffer();
      if (part.fieldname === 'image') image = data;
    } else if (part.fieldname === 'meta' && typeof part.value === 'string') {
      meta = part.value;
    }
  }
  return { meta, image };
}

export const photoRoutes =
  (
    db: Db,
    config: Pick<
      Config,
      | 'agentUsernames'
      | 'androidPrincipalHeader'
      | 'environmentName'
      | 'photoMaxUploadBytes'
      | 'photoTrashRetentionDays'
    >,
  ): FastifyPluginAsyncZod =>
  async (app) => {
    const store = photoStore(db, { retentionDays: config.photoTrashRetentionDays });
    await app.register(multipart, {
      limits: { fileSize: config.photoMaxUploadBytes, files: 1, fields: 4, fieldSize: 64 * 1024 },
    });

    const ownerOnly = async (request: FastifyRequest) => {
      if (resolveActor(request.headers, config).actor !== 'agent') return;
      throw refused(
        'forbidden',
        'An agent never deletes or purges photos or photo requests: the owner does, in the app. Cancel a request you made with POST /api/photo-requests/:id/cancel (photo-requests.sh close) instead.',
      );
    };

    const purged = (
      result: PurgeResult,
      kind: 'Photo' | 'Photo request',
      id: string,
      reply: FastifyReply,
    ) => {
      if (result === 'purged') return reply.code(204).send();
      if (result === 'not-found') throw notFound(kind, id);
      throw conflict(`${kind} "${id}" is not in the trash: delete it first`);
    };

    app.post(
      '/homes/:homeId/photos',
      {
        schema: {
          params: PhotoHomeParams,
          response: {
            200: Photo,
            201: Photo,
            ...fails.invalid,
            ...fails.forbidden,
            ...fails.gone,
            ...fails.conflict,
            ...fails.tooLarge,
            ...fails.unsupported,
          },
        },
      },
      async (request, reply) => {
        if (!request.isMultipart()) {
          throw refused(
            'invalid',
            'Send multipart/form-data with a "meta" JSON part and an "image" file',
          );
        }
        const upload = await readUpload(request);
        if (!upload.image || upload.image.byteLength === 0) {
          throw refused('invalid', 'The "image" file part is missing');
        }
        let json: unknown;
        try {
          json = JSON.parse(upload.meta ?? '');
        } catch {
          throw refused('invalid', 'The "meta" part is missing or not JSON');
        }
        const meta = CreatePhotoMeta.safeParse(json);
        if (!meta.success) {
          const issues = formatIssues(meta.error);
          throw refused(
            'invalid',
            `Invalid meta: ${issues[0]!.path || '(root)'}: ${issues[0]!.message}`,
            issues,
          );
        }
        const { capture, poseProjectionMode } = meta.data;
        if (capture && capture.captureId !== meta.data.id) {
          throw refused('invalid', 'capture.captureId and meta.id are the same capture UUID');
        }
        if (poseProjectionMode === 'capture' && !capture?.xr) {
          throw refused('invalid', 'Only a capture with XR evidence has a captured projection');
        }
        const { homeId } = request.params;
        const idempotency = idempotencyOf(request.headers, config);
        if (!idempotency) {
          const processed = await processImage(upload.image);
          const photo = await store.create(homeId, meta.data, processed);
          if (!photo) throw conflict(`Photo "${meta.data.id}" already exists`);
          return reply.code(201).send(photo);
        }
        const captureId = meta.data.id;
        if (captureId !== idempotency.key) {
          throw refused('invalid', 'Idempotency-Key and meta.id are the same capture UUID');
        }
        const submitted: CaptureReceipt = {
          captureId,
          photoId: captureId,
          homeId,
          environment: config.environmentName,
          principalId: idempotency.principalId,
          inputSha256: sha256(upload.image),
          metadataSha256: sha256(upload.meta ?? ''),
        };
        const { replayed } = await store.createOnce(
          homeId,
          { ...meta.data, id: captureId },
          () => processImage(upload.image!),
          submitted,
        );
        const photo = await store.get(captureId);
        if (!photo) throw notFound('Photo', captureId);
        return reply.code(replayed ? 200 : 201).send(photo);
      },
    );

    app.get(
      '/homes/:homeId/photos',
      {
        schema: {
          params: PhotoHomeParams,
          querystring: ListPhotosQuery,
          response: { 200: ListPhotosResponse, ...fails.invalid },
        },
      },
      (request) => store.list(request.params.homeId, request.query),
    );

    app.get(
      '/photos/:id',
      { schema: { params: PhotoParams, response: { 200: Photo, ...fails.gone } } },
      async (request) => found(await store.get(request.params.id), 'Photo', request.params.id),
    );

    for (const kind of ['image', 'thumbnail'] as const) {
      app.get(
        `/photos/:id/${kind}`,
        { schema: { params: PhotoParams } },
        async (request, reply) => {
          const image = await store.image(request.params.id, kind);
          if (!image) throw notFound('Photo', request.params.id);
          const etag = `"${image.sha256}-${kind}"`;
          reply
            .header('cache-control', 'private, max-age=31536000, immutable')
            .header('etag', etag);
          if (request.headers['if-none-match'] === etag) return reply.code(304).send();
          return reply.type(image.contentType).send(image.data);
        },
      );
    }

    app.patch(
      '/photos/:id',
      {
        schema: {
          params: PhotoParams,
          body: UpdatePhotoBody,
          response: { 200: Photo, ...fails.invalid, ...fails.gone },
        },
      },
      async (request) =>
        found(
          await store.update(
            request.params.id,
            request.body,
            resolveActor(request.headers, config),
          ),
          'Photo',
          request.params.id,
        ),
    );

    app.get(
      '/photos/:id/pose-history',
      {
        schema: { params: PhotoParams, response: { 200: PhotoPoseHistoryResponse, ...fails.gone } },
      },
      async (request) => {
        const items = await store.poseHistory(request.params.id);
        if (!items) throw notFound('Photo', request.params.id);
        return { items };
      },
    );

    app.post(
      '/photos/:id/pose-history/:changeId/undo',
      {
        schema: {
          params: PhotoPoseChangeParams,
          response: { 200: UndoPhotoPoseResponse, ...fails.gone, ...fails.conflict },
        },
      },
      async (request) => {
        const { id, changeId } = request.params;
        const result = await store.undoPose(id, changeId, resolveActor(request.headers, config));
        if (result.status === 'undone') return { change: result.change, photo: result.photo };
        if (result.status === 'not-found') {
          throw gone(`Pose change "${changeId}" of photo "${id}" not found`);
        }
        throw conflict(
          result.status === 'already-undone'
            ? 'This change was undone already'
            : 'The pose has changed since: undo the later change first',
        );
      },
    );

    app.delete(
      '/photos/:id',
      {
        preHandler: ownerOnly,
        schema: {
          params: PhotoParams,
          response: { 200: Photo, ...fails.forbidden, ...fails.gone },
        },
      },
      async (request) =>
        found(await store.softDelete(request.params.id), 'Photo', request.params.id),
    );

    app.post(
      '/photos/:id/restore',
      { schema: { params: PhotoParams, response: { 200: Photo, ...fails.gone } } },
      async (request) => found(await store.restore(request.params.id), 'Photo', request.params.id),
    );

    app.post(
      '/photos/:id/purge',
      { preHandler: ownerOnly, schema: { params: PhotoParams } },
      async (request, reply) =>
        purged(await store.purge(request.params.id), 'Photo', request.params.id, reply),
    );

    app.post(
      '/homes/:homeId/photo-requests',
      {
        schema: {
          params: PhotoHomeParams,
          body: CreatePhotoRequestBody,
          response: { 201: PhotoRequest, ...fails.invalid },
        },
      },
      async (request, reply) =>
        reply
          .code(201)
          .send(
            await store.createRequest(
              request.params.homeId,
              request.body,
              resolveActor(request.headers, config),
            ),
          ),
    );

    app.get(
      '/homes/:homeId/photo-requests',
      {
        schema: {
          params: PhotoHomeParams,
          querystring: ListPhotoRequestsQuery,
          response: { 200: ListPhotoRequestsResponse, ...fails.invalid },
        },
      },
      async (request) => ({
        items: await store.listRequests(request.params.homeId, request.query.status),
      }),
    );

    app.get(
      '/photo-requests/:id',
      { schema: { params: PhotoParams, response: { 200: PhotoRequest, ...fails.gone } } },
      async (request) =>
        found(await store.getRequest(request.params.id), 'Photo request', request.params.id),
    );

    app.post(
      '/photo-requests/:id/fulfil',
      {
        schema: {
          params: PhotoParams,
          body: FulfilPhotoRequestBody,
          response: { 200: PhotoRequest, ...fails.invalid, ...fails.gone },
        },
      },
      async (request) => {
        const result = await store.fulfilRequest(request.params.id, request.body.photoId);
        if (result.status === 'fulfilled') return result.request;
        if (result.status === 'not-found') {
          throw notFound('Photo request', request.params.id);
        }
        throw refused(
          'invalid',
          `Photo "${request.body.photoId}" is not a photo of this request's home`,
        );
      },
    );

    const requestActions = {
      cancel: store.cancelRequest,
      reopen: store.reopenRequest,
      restore: store.restoreRequest,
    };
    for (const [action, run] of Object.entries(requestActions)) {
      app.post(
        `/photo-requests/:id/${action}`,
        { schema: { params: PhotoParams, response: { 200: PhotoRequest, ...fails.gone } } },
        async (request) => found(await run(request.params.id), 'Photo request', request.params.id),
      );
    }

    app.delete(
      '/photo-requests/:id',
      {
        preHandler: ownerOnly,
        schema: {
          params: PhotoParams,
          response: { 200: PhotoRequest, ...fails.forbidden, ...fails.gone },
        },
      },
      async (request) =>
        found(await store.softDeleteRequest(request.params.id), 'Photo request', request.params.id),
    );

    app.post(
      '/photo-requests/:id/purge',
      { preHandler: ownerOnly, schema: { params: PhotoParams } },
      async (request, reply) =>
        purged(
          await store.purgeRequest(request.params.id),
          'Photo request',
          request.params.id,
          reply,
        ),
    );

    app.get(
      '/homes/:homeId/trash',
      { schema: { params: PhotoHomeParams, response: { 200: TrashResponse } } },
      async (request) => {
        await store.purgeExpired();
        return store.trash(request.params.homeId);
      },
    );

    app.post(
      '/homes/:homeId/trash/empty',
      {
        preHandler: ownerOnly,
        schema: {
          params: PhotoHomeParams,
          response: { 200: EmptyTrashResponse, ...fails.forbidden },
        },
      },
      (request) => store.emptyTrash(request.params.homeId),
    );
  };
