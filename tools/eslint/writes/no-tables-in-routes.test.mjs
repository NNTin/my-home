import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-tables-in-routes');

const A_REQUEST_ID_OF_ANOTHER_HOME_STORED_WITHOUT_A_CHECK = `
import { eq } from 'drizzle-orm';
import { photos } from '../db/media-schema';
import type { Db } from '../db/types';

export const photoRoutes = (db: Db) => async (app) => {
  app.post('/photo-requests/:id/fulfil', async (request) => {
    await db
      .update(photos)
      .set({ requestId: request.params.id })
      .where(eq(photos.id, request.body.photoId));
    return { status: 'fulfilled' };
  });
};
`;

const THE_ROUTE_CALLS_THE_STORE = `
import { PhotoRequest } from '@my-home/shared';
import { fails, notFound, refused } from '../core/errors';
import type { Db } from '../db/types';
import { photoStore } from '../db/photos';

export const photoRoutes = (db: Db) => async (app) => {
  const store = photoStore(db);
  app.post('/photo-requests/:id/fulfil', async (request) => {
    const result = await store.fulfilRequest(request.params.id, request.body.photoId);
    if (result.status === 'fulfilled') return result.request;
    throw notFound('Photo request', request.params.id);
  });
};
`;

describe('writes/no-tables-in-routes', () => {
  it('fails the route that wrote a photo row itself, with no check of the home', () => {
    const messages = lint(A_REQUEST_ID_OF_ANOTHER_HOME_STORED_WITHOUT_A_CHECK, 'photos.ts');
    assert.equal(messages.length, 2);
    assert.match(messages[0], /^A route does not import drizzle-orm/);
    assert.match(messages[1], /^A route does not import \.\.\/db\/media-schema/);
    assert.match(messages[1], /Call a store of apps\/api\/src\/db/);
  });

  it('passes the route that calls the store', () => {
    assert.deepEqual(lint(THE_ROUTE_CALLS_THE_STORE, 'photos.ts'), []);
  });

  it('fails every schema file and a type-only import of one', () => {
    for (const source of ['../db/schema', '../db/userdata-schema', 'drizzle-orm/pg-core']) {
      assert.equal(lint(`import type { X } from '${source}';`, 'a.ts').length, 1, source);
    }
  });
});
