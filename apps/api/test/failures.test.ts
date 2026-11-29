import { Conflict, Gone, Refused } from '@my-home/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedHomes } from '../src/db/seed';
import { testSeedFiles } from './fixtures';
import { clearUserdata, createTestApp, injector } from './helpers';

describe('a failure says its kind', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  beforeAll(async () => {
    ctx = await createTestApp();
    inject = injector(ctx);
  });
  beforeEach(async () => {
    await clearUserdata(ctx);
    await seedHomes(ctx.database.db, { files: testSeedFiles, replace: true });
  });
  afterAll(() => ctx.app.close());

  const override = '/api/homes/mock-home/opening-overrides/souterrain-kitchen-window';

  it('a stale version is a conflict with the version and the fields', async () => {
    const res = await inject('PUT', override, { version: 3, params: {} });
    expect(res.statusCode).toBe(409);
    expect(Conflict.parse(res.json())).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Version 3 is stale: the override is at version 0; reload and retry',
      kind: 'conflict',
      currentVersion: 0,
      conflicts: ['version'],
    });
  });

  it('a row that is not there is gone', async () => {
    const home = await inject('GET', '/api/homes/nope');
    expect(Gone.parse(home.json())).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: 'Home "nope" not found',
      kind: 'gone',
    });
    const photo = await inject('GET', '/api/photos/nope');
    expect(Gone.parse(photo.json())).toMatchObject({ statusCode: 404, kind: 'gone' });
  });

  it('a request the schema rejects is refused as invalid, with its issues', async () => {
    const res = await inject('PUT', override, { version: 'one', params: {} });
    expect(res.statusCode).toBe(400);
    const body = Refused.parse(res.json());
    expect(body).toMatchObject({ error: 'Bad Request', kind: 'refused', reason: 'invalid' });
    expect(body.issues?.map((i) => i.path)).toEqual(['version']);
  });

  it('a change that does not fit the house is refused as unfit', async () => {
    const res = await inject(
      'PUT',
      '/api/homes/mock-home/opening-overrides/souterrain-bathroom-window',
      { version: 0, params: { sashes: 4 } },
    );
    expect(res.statusCode, res.body).toBe(422);
    expect(Refused.parse(res.json())).toMatchObject({
      error: 'Unprocessable Entity',
      kind: 'refused',
      reason: 'unfit',
    });
  });

  it('an agent that deletes a photo is refused as forbidden', async () => {
    const res = await inject('DELETE', '/api/photos/any', undefined, {
      'x-my-home-actor': 'agent',
    });
    expect(res.statusCode).toBe(403);
    expect(Refused.parse(res.json())).toMatchObject({
      error: 'Forbidden',
      kind: 'refused',
      reason: 'forbidden',
    });
  });

  it('a purge of what is not in the trash is a conflict without a version', async () => {
    const created = await inject('POST', '/api/homes/mock-home/photo-requests', {
      roomId: 'souterrain-kitchen',
      reason: 'the window',
    });
    expect(created.statusCode, created.body).toBe(201);
    const res = await inject('POST', `/api/photo-requests/${created.json().id}/purge`);
    expect(res.statusCode).toBe(409);
    expect(Conflict.parse(res.json())).toMatchObject({ kind: 'conflict', conflicts: [] });
    expect(res.json()).not.toHaveProperty('currentVersion');
  });
});
