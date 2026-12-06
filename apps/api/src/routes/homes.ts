import {
  HomeModel,
  HomeParams,
  HomeSettings,
  HomeSettingsParams,
  ListHomesQuery,
  ListHomesResponse,
  PutHomeSettingsBody,
  type HomeId,
} from '@my-home/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { fails, notFound, refused } from '../core/errors';
import type { Db } from '../db/types';
import { homeSettingsStore, withSettings } from '../db/home-settings';
import { homeStore } from '../db/homes';

export const REPLACED_ON_DEPLOY = '299 - "Replaced from data/homes on the next deploy"';

export const homeRoutes =
  (db: Db, config: Pick<Config, 'agentUsernames'>): FastifyPluginAsyncZod =>
  async (app) => {
    const store = homeStore(db);
    const settings = homeSettingsStore(db);
    const effective = async (id: HomeId) => {
      const model = await store.get(id);
      return model && withSettings(model, await settings.find(id));
    };

    app.get(
      '/homes',
      { schema: { querystring: ListHomesQuery, response: { 200: ListHomesResponse } } },
      async (request) => ({ items: await store.list(request.query.limit) }),
    );

    app.get(
      '/homes/:id',
      { schema: { params: HomeParams, response: { 200: HomeModel, ...fails.gone } } },
      async (request) => {
        const model = await effective(request.params.id);
        if (!model) throw notFound('Home', request.params.id);
        return model;
      },
    );

    app.put(
      '/homes/:id',
      {
        schema: {
          params: HomeParams,
          body: HomeModel,
          response: { 200: HomeModel, ...fails.invalid, ...fails.gone, ...fails.conflict },
        },
      },
      async (request, reply) => {
        const { id } = request.params;
        if (request.body.id !== id) {
          const message = `Body id "${request.body.id}" does not match the URL id "${id}"`;
          throw refused('invalid', message, [{ path: 'id', message }]);
        }
        if (!(await store.replace(request.body))) throw notFound('Home', id);
        return reply
          .header('warning', REPLACED_ON_DEPLOY)
          .send(withSettings(request.body, await settings.find(id)));
      },
    );

    app.post(
      '/homes/import',
      {
        schema: {
          body: HomeModel,
          response: { 200: HomeModel, 201: HomeModel, ...fails.invalid, ...fails.conflict },
        },
      },
      async (request, reply) => {
        const status = await store.upsert(request.body);
        return reply
          .code(status === 'created' ? 201 : 200)
          .header('warning', REPLACED_ON_DEPLOY)
          .send(withSettings(request.body, await settings.find(request.body.id)));
      },
    );

    app.get('/homes/:id/export', { schema: { params: HomeParams } }, async (request, reply) => {
      const model = await effective(request.params.id);
      if (!model) throw notFound('Home', request.params.id);
      return reply
        .type('application/json; charset=utf-8')
        .header('content-disposition', `attachment; filename="${model.id}.json"`)
        .send(`${JSON.stringify(model, null, 2)}\n`);
    });

    app.get(
      '/homes/:homeId/settings',
      { schema: { params: HomeSettingsParams, response: { 200: HomeSettings, ...fails.gone } } },
      async (request) => settings.get(request.params.homeId),
    );

    app.put(
      '/homes/:homeId/settings',
      {
        schema: {
          params: HomeSettingsParams,
          body: PutHomeSettingsBody,
          response: { 200: HomeSettings, ...fails.invalid, ...fails.gone, ...fails.conflict },
        },
      },
      async (request) =>
        settings.put(request.params.homeId, request.body, resolveActor(request.headers, config)),
    );
  };
