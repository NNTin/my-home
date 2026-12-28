import { HomeId } from '@my-home/shared';
import { LiveSnapshot } from '@my-home/shared/live';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { homeStore } from '../src/db/homes';
import { purgeHome } from '../src/db/purge';
import { readHomeFile } from '../src/db/seed';
import { mockHomeFile } from './fixtures';
import { createTestApp, injector } from './helpers';
import { manualClock } from './live-clock';

const home = HomeId.parse('live-probe-test');
const alice = { 'x-authentik-username': 'alice' };

describe('the database probe behind AGENT_HQ_LIVE', () => {
  const clock = manualClock();
  let on: Awaited<ReturnType<typeof createTestApp>>;
  let off: Awaited<ReturnType<typeof createTestApp>>;

  beforeAll(async () => {
    on = await createTestApp({ AGENT_HQ_LIVE: 'true' }, { liveClock: clock });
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

  it('shows the rack unit ok while the database answers, probe after probe', async () => {
    await vi.waitFor(async () =>
      expect((await snapshot(on)).status).toEqual([
        {
          statusId: 'first-floor-server-rack-1/unit-2',
          state: 'ok',
          observedAt: new Date(0).toISOString(),
        },
      ]),
    );
    clock.advance(15_000);
    await vi.waitFor(async () =>
      expect((await snapshot(on)).status?.[0]).toMatchObject({
        state: 'ok',
        observedAt: new Date(15_000).toISOString(),
      }),
    );
  });

  it('probes nothing with the flag off', async () => {
    expect((await snapshot(off)).status).toBeUndefined();
  });
});
