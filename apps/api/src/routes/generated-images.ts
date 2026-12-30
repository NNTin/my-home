import multipart from '@fastify/multipart';
import {
  CreateGeneratedImageMeta,
  formatIssues,
  GeneratedImage,
  GeneratedImageParams,
  ImageGenerationAttempt,
  ImageGenerationLimit,
  ImageGenerationProviderQuery,
  ListGeneratedImagesQuery,
  ListGeneratedImagesResponse,
  ListImageGenerationAttemptsQuery,
  ListImageGenerationAttemptsResponse,
  PhotoHomeParams,
  RecordImageGenerationAttemptBody,
  RecordImageGenerationLimitBody,
  UpdateGeneratedImageBody,
} from '@my-home/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { conflict, fails, found, gone, notFound, refused } from '../core/errors';
import type { Db } from '../db/types';
import { generatedImageStore } from '../db/generated-images';
import { PHOTO_QUALITY, processImage, TEXTURE_QUALITY } from '../photos/image';

const DAY_MS = 24 * 60 * 60 * 1000;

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

export const generatedImageRoutes =
  (
    db: Db,
    config: Pick<Config, 'agentUsernames' | 'photoMaxUploadBytes' | 'photoTrashRetentionDays'>,
  ): FastifyPluginAsyncZod =>
  async (app) => {
    const store = generatedImageStore(db, { retentionDays: config.photoTrashRetentionDays });
    await app.register(multipart, {
      limits: { fileSize: config.photoMaxUploadBytes, files: 1, fields: 4, fieldSize: 64 * 1024 },
    });

    const isAgent = (request: FastifyRequest) =>
      resolveActor(request.headers, config).actor === 'agent';
    const ownerOnly = (what: string) => async (request: FastifyRequest) => {
      if (isAgent(request)) throw refused('forbidden', what);
    };
    const ownersTrash = ownerOnly(
      'An agent never deletes or purges a generated image: the owner does, in the app. Upload a better one with "supersedesId" instead.',
    );

    app.post(
      '/homes/:homeId/generated-images',
      {
        schema: {
          params: PhotoHomeParams,
          response: {
            201: GeneratedImage,
            ...fails.invalid,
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
        const meta = CreateGeneratedImageMeta.safeParse(json);
        if (!meta.success) {
          const issues = formatIssues(meta.error);
          throw refused(
            'invalid',
            `Invalid meta: ${issues[0]!.path || '(root)'}: ${issues[0]!.message}`,
            issues,
          );
        }
        const processed = await processImage(
          upload.image,
          meta.data.kind === 'texture' || meta.data.kind === 'artwork'
            ? TEXTURE_QUALITY
            : PHOTO_QUALITY,
        );
        const result = await store.create(
          request.params.homeId,
          meta.data,
          processed,
          resolveActor(request.headers, config),
        );
        if (result.status === 'created') return reply.code(201).send(result.image);
        if (result.status === 'exists') {
          throw conflict(`Generated image "${meta.data.id}" already exists`);
        }
        if (result.status === 'unknown-supersedes') {
          throw refused(
            'invalid',
            `"${meta.data.supersedesId}" is not a generated image of this home: it cannot be superseded`,
          );
        }
        throw refused(
          'invalid',
          `Source ${result.source.kind} "${result.source.id}" is not in this home: upload its sources first`,
        );
      },
    );

    app.get(
      '/homes/:homeId/generated-images',
      {
        schema: {
          params: PhotoHomeParams,
          querystring: ListGeneratedImagesQuery,
          response: { 200: ListGeneratedImagesResponse, ...fails.invalid },
        },
      },
      (request) => store.list(request.params.homeId, request.query),
    );

    app.get(
      '/generated-images/:id',
      {
        schema: { params: GeneratedImageParams, response: { 200: GeneratedImage, ...fails.gone } },
      },
      async (request) =>
        found(await store.get(request.params.id), 'Generated image', request.params.id),
    );

    for (const kind of ['image', 'thumbnail'] as const) {
      app.get(
        `/generated-images/:id/${kind}`,
        { schema: { params: GeneratedImageParams } },
        async (request, reply) => {
          const image = await store.image(request.params.id, kind);
          if (!image) throw notFound('Generated image', request.params.id);
          const etag = `"${image.sha256}-${kind}"`;
          reply
            .header('cache-control', 'private, max-age=31536000, immutable')
            .header('etag', etag);
          if (request.headers['if-none-match'] === etag) return reply.code(304).send();
          return reply.type(image.contentType).send(image.data);
        },
      );
    }

    app.get(
      '/generated-images/:id/texture',
      { schema: { params: GeneratedImageParams } },
      async (request, reply) => {
        const texture = await store.texture(request.params.id);
        if (!texture) {
          throw gone(
            `"${request.params.id}" is not an approved texture or artwork here: the viewer keeps the surface's finish or the piece's colours`,
          );
        }
        const etag = `"${texture.sha256}-texture"`;
        reply.header('cache-control', 'private, no-cache').header('etag', etag);
        if (request.headers['if-none-match'] === etag) return reply.code(304).send();
        return reply.type(texture.contentType).send(texture.data);
      },
    );

    app.patch(
      '/generated-images/:id',
      {
        schema: {
          params: GeneratedImageParams,
          body: UpdateGeneratedImageBody,
          response: {
            200: GeneratedImage,
            ...fails.invalid,
            ...fails.forbidden,
            ...fails.gone,
            ...fails.conflict,
          },
        },
      },
      async (request) => {
        if (request.body.status !== undefined && isAgent(request)) {
          throw refused(
            'forbidden',
            'An agent never approves or rejects a generated image: the owner does, in the app.',
          );
        }
        return found(
          await store.update(request.params.id, request.body),
          'Generated image',
          request.params.id,
        );
      },
    );

    app.delete(
      '/generated-images/:id',
      {
        preHandler: ownersTrash,
        schema: {
          params: GeneratedImageParams,
          response: { 200: GeneratedImage, ...fails.forbidden, ...fails.gone },
        },
      },
      async (request) =>
        found(await store.softDelete(request.params.id), 'Generated image', request.params.id),
    );

    app.post(
      '/generated-images/:id/restore',
      {
        schema: { params: GeneratedImageParams, response: { 200: GeneratedImage, ...fails.gone } },
      },
      async (request) =>
        found(await store.restore(request.params.id), 'Generated image', request.params.id),
    );

    app.post(
      '/generated-images/:id/purge',
      { preHandler: ownersTrash, schema: { params: GeneratedImageParams } },
      async (request, reply) => {
        const result = await store.purge(request.params.id);
        if (result === 'purged') return reply.code(204).send();
        if (result === 'not-found') throw notFound('Generated image', request.params.id);
        throw conflict(
          `Generated image "${request.params.id}" is not in the trash: delete it first`,
        );
      },
    );

    app.get(
      '/image-generation/limit',
      {
        schema: {
          querystring: ImageGenerationProviderQuery,
          response: { 200: ImageGenerationLimit, ...fails.invalid },
        },
      },
      (request) => store.limit(request.query.provider),
    );

    app.put(
      '/image-generation/limit',
      {
        schema: {
          body: RecordImageGenerationLimitBody,
          response: { 200: ImageGenerationLimit, ...fails.invalid },
        },
      },
      (request) => store.recordLimit(request.body, resolveActor(request.headers, config)),
    );

    app.delete(
      '/image-generation/limit',
      {
        preHandler: ownerOnly(
          'An agent never clears the image generation limit: the owner does, when the provider works again.',
        ),
        schema: {
          querystring: ImageGenerationProviderQuery,
          response: { 200: ImageGenerationLimit, ...fails.invalid, ...fails.forbidden },
        },
      },
      (request) => store.clearLimit(request.query.provider),
    );

    app.post(
      '/image-generation/attempts',
      {
        schema: {
          body: RecordImageGenerationAttemptBody,
          response: { 201: ImageGenerationAttempt, ...fails.invalid },
        },
      },
      async (request, reply) =>
        reply
          .code(201)
          .send(await store.recordAttempt(request.body, resolveActor(request.headers, config))),
    );

    app.get(
      '/image-generation/attempts',
      {
        schema: {
          querystring: ListImageGenerationAttemptsQuery,
          response: { 200: ListImageGenerationAttemptsResponse, ...fails.invalid },
        },
      },
      (request) =>
        store.attempts(
          request.query.provider,
          request.query.since ? new Date(request.query.since) : new Date(Date.now() - DAY_MS),
        ),
    );
  };
