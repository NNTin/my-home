import { HomeId } from '@my-home/shared';
import { LiveSnapshot, privateLeak } from '@my-home/shared/live';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { homeStore } from '../src/db/homes';
import { purgeHome } from '../src/db/purge';
import { readHomeFile } from '../src/db/seed';
import { mockHomeFile } from './fixtures';
import { createTestApp, injector } from './helpers';
import { manualClock } from './live-clock';

const home = HomeId.parse('live-probe-test');
const alice = { 'x-authentik-username': 'alice' };

const RACK_1 = 'first-floor-server-rack-1';
const OVERVIEW = 'first-floor-screen-wall-2/screen-1-1';
const STAGING = 'first-floor-screen-wall-1/screen-1-2';
const MASKS = 'first-floor-server-rack-2/unit-4';

describe('the service probes behind AGENT_HQ_LIVE', () => {
  const clock = manualClock();
  let masksUp = true;
  const asked: string[] = [];
  const probeFetch: typeof fetch = async (url) => {
    const asking = url instanceof Request ? url.url : String(url);
    asked.push(asking);
    const down = asking.startsWith('http://masks.test') && !masksUp;
    return new Response('ok', { status: down ? 503 : 200 });
  };
  let on: Awaited<ReturnType<typeof createTestApp>>;
  let off: Awaited<ReturnType<typeof createTestApp>>;

  beforeAll(async () => {
    on = await createTestApp(
      {
        AGENT_HQ_LIVE: 'true',
        ENVIRONMENT_NAME: 'staging',
        WEB_URL: 'http://web.test:8080',
        RENDER_URL: 'http://render.test:3100',
        MASKS_URL: 'http://masks.test:3200',
      },
      { liveClock: clock, probeFetch },
    );
    off = await createTestApp({ AGENT_HQ_LIVE: 'false' });
    const model = await readHomeFile(mockHomeFile);
    for (const ctx of [on, off]) {
      await purgeHome(ctx.database.db, home);
      await homeStore(ctx.database.db).insert({ ...model, id: home });
    }
  });

  afterAll(async () => {
    await on.app.close();
    await off.app.close();
  });

  const snapshot = async (ctx: typeof on) =>
    LiveSnapshot.parse(
      (await injector(ctx)('GET', `/api/homes/${home}/live`, undefined, alice)).json(),
    );
  const states = async () =>
    Object.fromEntries(((await snapshot(on)).status ?? []).map((s) => [s.statusId, s.state]));

  it("shows every component ok, the overview and staging's screen too, probe after probe", async () => {
    await vi.waitFor(async () =>
      expect(await states()).toEqual({
        [`${RACK_1}/unit-4`]: 'ok',
        [`${RACK_1}/unit-2`]: 'ok',
        'first-floor-storage-array-1/enclosure-1': 'ok',
        [`${RACK_1}/unit-6`]: 'ok',
        'first-floor-server-rack-2/unit-2': 'ok',
        [MASKS]: 'ok',
        [OVERVIEW]: 'ok',
        [STAGING]: 'ok',
      }),
    );
    expect(new Set(asked)).toEqual(
      new Set([
        'http://web.test:8080/commit.txt',
        'http://render.test:3100/health',
        'http://masks.test:3200/health',
      ]),
    );
    clock.advance(15_000);
    await vi.waitFor(async () =>
      expect(new Set((await snapshot(on)).status?.map(({ observedAt }) => observedAt))).toEqual(
        new Set([new Date(15_000).toISOString()]),
      ),
    );
  });

  it('turns a stopped service red after two failures, and the overview follows', async () => {
    masksUp = false;
    clock.advance(15_000);
    await vi.waitFor(async () => expect((await states())[MASKS]).toBe('degraded'));
    expect((await states())[OVERVIEW]).toBe('degraded');
    clock.advance(15_000);
    await vi.waitFor(async () => expect((await states())[MASKS]).toBe('down'));
    expect(await states()).toMatchObject({ [OVERVIEW]: 'down', [STAGING]: 'down' });
    expect((await states())[`${RACK_1}/unit-6`]).toBe('ok');
    masksUp = true;
    clock.advance(15_000);
    await vi.waitFor(async () => expect((await states())[OVERVIEW]).toBe('ok'));
  });

  it('sends no probe target in the snapshot', async () => {
    const text = JSON.stringify(await snapshot(on));
    for (const target of ['web.test', 'render.test', 'masks.test', 'http'])
      expect(text).not.toContain(target);
    expect(privateLeak(await snapshot(on))).toBeUndefined();
  });

  it('probes nothing with the flag off', async () => {
    expect((await snapshot(off)).status).toBeUndefined();
  });
});
