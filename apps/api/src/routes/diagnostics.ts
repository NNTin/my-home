import {
  DIAGNOSTICS_CONTENT_TYPE,
  DiagnosticsHomeParams,
  DiagnosticsParams,
  DiagnosticsRun,
  ListDiagnosticsResponse,
  readDiagnosticsRun,
} from '@my-home/shared/diagnostics';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { signedIn } from '../core/actor';
import type { Config } from '../core/config';
import { fails, notFound, refused } from '../core/errors';
import { diagnosticsStore } from '../db/diagnostics';
import type { Db } from '../db/types';

type DiagnosticsConfig = Pick<
  Config,
  | 'agentUsernames'
  | 'env'
  | 'diagnosticsMaxUploadBytes'
  | 'diagnosticsRetentionDays'
  | 'diagnosticsMostRuns'
>;

const WHAT = 'AR diagnostics';

export const diagnosticsRoutes =
  (db: Db, config: DiagnosticsConfig, now?: () => Date): FastifyPluginAsyncZod =>
  async (app) => {
    const store = diagnosticsStore(db, {
      retentionDays: config.diagnosticsRetentionDays,
      mostRuns: config.diagnosticsMostRuns,
      ...(now && { now }),
    });
    const limits = {
      mostBytes: config.diagnosticsMaxUploadBytes,
      retentionDays: config.diagnosticsRetentionDays,
      mostRuns: config.diagnosticsMostRuns,
    };

    app.addContentTypeParser(
      DIAGNOSTICS_CONTENT_TYPE,
      { parseAs: 'buffer', bodyLimit: config.diagnosticsMaxUploadBytes },
      (_request, body, done) => done(null, body),
    );

    const knownHome = async (homeId: DiagnosticsRun['homeId']) => {
      if (!(await store.homeExists(homeId))) throw notFound('Home', homeId);
    };

    app.post(
      '/homes/:homeId/diagnostics',
      {
        bodyLimit: config.diagnosticsMaxUploadBytes,
        schema: {
          params: DiagnosticsHomeParams,
          response: {
            201: DiagnosticsRun,
            ...fails.invalid,
            ...fails.forbidden,
            ...fails.gone,
            ...fails.tooLarge,
            ...fails.unsupported,
          },
        },
      },
      async (request, reply) => {
        const by = signedIn(request.headers, config, WHAT);
        if (!Buffer.isBuffer(request.body))
          throw refused('unsupported', `Send the run as ${DIAGNOSTICS_CONTENT_TYPE}`);
        const { homeId } = request.params;
        await knownHome(homeId);
        let meta;
        try {
          meta = readDiagnosticsRun(request.body, homeId).meta;
        } catch (error) {
          const why = error instanceof Error ? error.message : String(error);
          throw refused('invalid', `Not a diagnostics run: ${why}`);
        }
        const run = await store.create(homeId, meta, request.body, by);
        return reply.code(201).send(run);
      },
    );

    app.get(
      '/homes/:homeId/diagnostics',
      {
        schema: {
          params: DiagnosticsHomeParams,
          response: { 200: ListDiagnosticsResponse, ...fails.forbidden, ...fails.gone },
        },
      },
      async (request, reply) => {
        signedIn(request.headers, config, WHAT);
        await knownHome(request.params.homeId);
        reply.header('cache-control', 'private, no-store');
        return { runs: await store.list(request.params.homeId), limits };
      },
    );

    app.get(
      '/homes/:homeId/diagnostics/:id',
      { schema: { params: DiagnosticsParams } },
      async (request, reply) => {
        signedIn(request.headers, config, WHAT);
        const { homeId, id } = request.params;
        const found = await store.read(homeId, id);
        if (!found) throw notFound('Diagnostics run', id);
        return reply
          .header('cache-control', 'private, no-store')
          .header(
            'content-disposition',
            `attachment; filename="my-home-diagnostics-${found.run.kind}-${id}.zip"`,
          )
          .type(DIAGNOSTICS_CONTENT_TYPE)
          .send(found.data);
      },
    );
  };
