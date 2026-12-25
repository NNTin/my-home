import { HealthResponse, LiveResponse } from '@my-home/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestApp } from './helpers';

describe('GET /api/health', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(() => ctx.app.close());

  it('reports ok including the database check', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = HealthResponse.parse(res.json());
    expect(body.status).toBe('ok');
    expect(body.db).toMatchObject({
      status: 'ok',
      driver: process.env.DATABASE_URL ? 'postgres' : 'pglite',
    });
  });

  it('returns 503 when the database is unreachable', async () => {
    const { app, database } = await createTestApp();
    const original = database.ping;
    database.ping = () => Promise.reject(new Error('connection refused'));
    try {
      const res = await app.inject({ method: 'GET', url: '/api/health' });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({
        status: 'error',
        db: { status: 'error', error: 'database unavailable' },
      });
      expect(res.body).not.toContain('connection refused');
    } finally {
      database.ping = original;
      await app.close();
    }
  });

  it.skipIf(!process.env.DATABASE_URL)(
    'survives postgres terminating idle pool clients',
    async () => {
      await ctx.database.ping();
      const errors = vi.spyOn(ctx.logger, 'error');
      const killer = await createTestApp();
      try {
        await killer.database.db.execute(
          sql`select pg_terminate_backend(pid) from pg_stat_activity
              where datname = current_database() and pid <> pg_backend_pid()`,
        );
        await vi.waitFor(() =>
          expect(errors).toHaveBeenCalledWith(expect.anything(), 'idle postgres client error'),
        );
        const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
        expect(res.statusCode).toBe(200);
      } finally {
        await killer.app.close();
      }
    },
  );

  describe('GET /api/health/live', () => {
    it('reports the process as alive with the release commit', async () => {
      const { app } = await createTestApp({ APP_COMMIT: 'abc1234' });
      try {
        const res = await app.inject({ method: 'GET', url: '/api/health/live' });
        expect(res.statusCode).toBe(200);
        expect(LiveResponse.parse(res.json())).toMatchObject({ status: 'ok', commit: 'abc1234' });
      } finally {
        await app.close();
      }
    });

    it('reports the chart release it was deployed with', async () => {
      const { app } = await createTestApp({
        APP_COMMIT: 'abc1234',
        APP_RELEASE: '0.1.0-staging.7',
      });
      try {
        const res = await app.inject({ method: 'GET', url: '/api/health/live' });
        expect(LiveResponse.parse(res.json())).toMatchObject({
          commit: 'abc1234',
          release: '0.1.0-staging.7',
        });
      } finally {
        await app.close();
      }
    });

    it('says nothing of a render service where none is set, and states the one that is set', async () => {
      const none = await createTestApp();
      const set = await createTestApp({}, { renderState: () => 'starting' });
      try {
        const without = await none.app.inject({ method: 'GET', url: '/api/health/live' });
        expect(LiveResponse.parse(without.json())).not.toHaveProperty('render');
        const starting = await set.app.inject({ method: 'GET', url: '/api/health/live' });
        expect(starting.statusCode).toBe(200);
        expect(LiveResponse.parse(starting.json()).render).toBe('starting');
      } finally {
        await none.app.close();
        await set.app.close();
      }
    });

    it('stays 200 while the database is unreachable', async () => {
      const { app, database } = await createTestApp();
      database.ping = () => Promise.reject(new Error('connection refused'));
      try {
        const res = await app.inject({ method: 'GET', url: '/api/health/live' });
        expect(res.statusCode).toBe(200);
        expect(res.json()).toMatchObject({ status: 'ok', commit: null, release: null });
        const ready = await app.inject({ method: 'GET', url: '/api/health' });
        expect(ready.statusCode).toBe(503);
      } finally {
        await app.close();
      }
    });
  });
});
