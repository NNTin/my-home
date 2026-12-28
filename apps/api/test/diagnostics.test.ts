import { DiagnosticsRun, ListDiagnosticsResponse } from '@my-home/shared/diagnostics';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { runHeader, runMeta, runZip } from '../../../packages/shared/test-fixtures/diagnostics';
import { migrateDiagnostics } from '../src/db/diagnostics-migrate';
import { runs } from '../src/db/diagnostics-schema';
import { seedHomes } from '../src/db/seed';
import { createTestApp } from './helpers';
import { testSeedFiles } from './fixtures';

const HOME = 'mock-home';
const owner = { 'x-authentik-username': 'owner' };
const agent = { 'x-authentik-username': 'nntin-bot' };
const DAY_MS = 86_400_000;

async function appWith(env: NodeJS.ProcessEnv = {}, now?: () => Date) {
  const ctx = await createTestApp(env, now ? { now } : {});
  await ctx.database.db.delete(runs);
  await seedHomes(ctx.database.db, { files: testSeedFiles });
  return ctx;
}

type Ctx = Awaited<ReturnType<typeof appWith>>;
let ctx: Ctx | undefined;
afterEach(async () => {
  await ctx?.app.close();
  ctx = undefined;
});

const send = (app: Ctx['app'], body: Uint8Array, home = HOME, type = 'application/zip') =>
  app.inject({
    method: 'POST',
    url: `/api/homes/${home}/diagnostics`,
    headers: { ...owner, 'content-type': type },
    payload: Buffer.from(body),
  });

const list = async (app: Ctx['app']) => {
  const res = await app.inject({ url: `/api/homes/${HOME}/diagnostics`, headers: agent });
  expect(res.statusCode, res.body).toBe(200);
  return ListDiagnosticsResponse.parse(res.json());
};

describe('AR diagnostics', () => {
  it('takes a run, lists it for an agent and gives back the same bytes', async () => {
    ctx = await appWith();
    const body = runZip({ homeId: HOME, frames: new Uint8Array([9, 8, 7]) });
    const res = await send(ctx.app, body);
    expect(res.statusCode, res.body).toBe(201);
    const run = DiagnosticsRun.parse(res.json());
    expect(run).toMatchObject({ homeId: HOME, kind: 'walk', byteSize: body.byteLength });
    expect(run.summary.dropped).toBe(12);

    const listed = await list(ctx.app);
    expect(listed.runs.map((r) => r.id)).toEqual([run.id]);
    expect(listed.limits).toEqual({ mostBytes: 30 * 1024 * 1024, retentionDays: 30, mostRuns: 30 });

    const got = await ctx.app.inject({
      url: `/api/homes/${HOME}/diagnostics/${run.id}`,
      headers: agent,
    });
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('application/zip');
    expect(got.headers['cache-control']).toBe('private, no-store');
    expect(new Uint8Array(got.rawPayload)).toEqual(body);
  });

  it('reads a run stored before its summary held the frame timings', async () => {
    ctx = await appWith();
    const { db } = ctx.database;
    const res = await send(ctx.app, runZip({ homeId: HOME }));
    const run = DiagnosticsRun.parse(res.json());
    await db.execute(
      sql`update diagnostics.runs set meta = jsonb_set(meta, '{summary}', (meta -> 'summary') - 'workMs' - 'viewerMs' - 'arFrames')`,
    );
    await db.execute(
      sql`delete from diagnostics.schema_migrations where tag = '0001_summary_timings'`,
    );
    expect(await migrateDiagnostics(db)).toEqual(['0001_summary_timings']);
    const listed = await list(ctx.app);
    expect(listed.runs.map((r) => r.id)).toEqual([run.id]);
    expect(listed.runs[0]?.summary).toMatchObject({
      dropped: 12,
      workMs: null,
      viewerMs: null,
      arFrames: null,
    });
    const got = await ctx.app.inject({
      url: `/api/homes/${HOME}/diagnostics/${run.id}`,
      headers: agent,
    });
    expect(got.statusCode).toBe(200);
  });

  it('refuses a video without the frames opt-in, another home and a run that is no run', async () => {
    ctx = await appWith();
    const video = new Uint8Array([1, 2, 3]);
    const withVideo = await send(ctx.app, runZip({ homeId: HOME, video }));
    expect(withVideo.statusCode).toBe(400);
    expect(withVideo.json<{ message: string }>().message).toContain(
      'camera frames were not chosen',
    );
    const chosen = runZip({ homeId: HOME, video, meta: runMeta({ frames: true }) });
    expect((await send(ctx.app, chosen)).statusCode).toBe(201);

    const other = await send(ctx.app, runZip({ homeId: HOME, header: runHeader('elsewhere') }));
    expect(other.statusCode).toBe(400);
    expect((await send(ctx.app, new Uint8Array([1, 2, 3]))).statusCode).toBe(400);
    expect((await send(ctx.app, runZip({ homeId: 'nowhere' }), 'nowhere')).statusCode).toBe(404);
    expect((await send(ctx.app, runZip({ homeId: HOME }), HOME, 'text/plain')).statusCode).toBe(
      415,
    );
    expect((await list(ctx.app)).runs).toHaveLength(1);
  });

  it('keeps the newest runs of a home and forgets them after the retention', async () => {
    let now = new Date('2026-12-28T10:00:00Z');
    ctx = await appWith({ DIAGNOSTICS_MOST_RUNS: '2' }, () => now);
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      now = new Date(now.getTime() + 1000);
      const res = await send(ctx.app, runZip({ homeId: HOME }));
      ids.push(DiagnosticsRun.parse(res.json()).id);
    }
    expect((await list(ctx.app)).runs.map((r) => r.id)).toEqual([ids[2], ids[1]]);
    const gone = await ctx.app.inject({
      url: `/api/homes/${HOME}/diagnostics/${ids[0]}`,
      headers: agent,
    });
    expect(gone.statusCode).toBe(404);

    now = new Date(now.getTime() + 30 * DAY_MS);
    expect((await list(ctx.app)).runs).toEqual([]);
  });

  it('refuses a run over the size limit', async () => {
    ctx = await appWith({ DIAGNOSTICS_MAX_UPLOAD_BYTES: '2000' });
    const big = runZip({ homeId: HOME, frames: new Uint8Array(4000) });
    expect((await send(ctx.app, big)).statusCode).toBe(413);
    expect((await list(ctx.app)).runs).toEqual([]);
  });
});
