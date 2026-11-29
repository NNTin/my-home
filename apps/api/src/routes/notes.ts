import {
  CreateNoteBody,
  ListNotesQuery,
  ListNotesResponse,
  NoContent,
  Note,
  NoteParams,
  UpdateNoteBody,
} from '@my-home/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import type { Config } from '../core/config';
import { fails } from '../core/errors';
import type { Db } from '../db/types';
import { noteStore } from '../db/notes';

export const noteRoutes =
  (db: Db, config: Pick<Config, 'agentUsernames'>): FastifyPluginAsyncZod =>
  async (app) => {
    const store = noteStore(db);

    app.get(
      '/notes',
      {
        schema: {
          querystring: ListNotesQuery,
          response: { 200: ListNotesResponse, ...fails.invalid },
        },
      },
      async (request) => ({
        items: await store.list(request.query.subject, request.query.homeId),
      }),
    );

    app.post(
      '/notes',
      {
        schema: {
          body: CreateNoteBody,
          response: { 201: Note, ...fails.invalid, ...fails.gone },
        },
      },
      async (request, reply) =>
        reply
          .code(201)
          .send(await store.create(request.body, resolveActor(request.headers, config))),
    );

    app.patch(
      '/notes/:id',
      {
        schema: {
          params: NoteParams,
          body: UpdateNoteBody,
          response: { 200: Note, ...fails.invalid, ...fails.gone },
        },
      },
      (request) =>
        store.update(request.params.id, request.body, resolveActor(request.headers, config)),
    );

    app.delete(
      '/notes/:id',
      { schema: { params: NoteParams, response: { 204: NoContent, ...fails.gone } } },
      async (request, reply) => {
        await store.remove(request.params.id, resolveActor(request.headers, config));
        return reply.code(204).send(null);
      },
    );
  };
