import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, describe, it } from 'node:test';
import { FIRST_USES, firstUseBudgets } from './perf-first-use.mjs';

const BUDGETS = JSON.parse(readFileSync(new URL('perf-budgets.json', import.meta.url), 'utf8'));

afterEach(() => {
  delete globalThis.window;
});

function viewer({ links = {}, probe = true, section = true, walk = true } = {}) {
  const tally = { links: 0, linked: [], samples: new Map(), images: {} };
  const link = (what) => {
    for (let i = 0; i < (links[what] ?? 0); i++) {
      tally.links += 1;
      tally.linked.push(`${what} ${i}`);
    }
  };
  const selected = [];
  globalThis.window = {
    __glTally: tally,
    ...(probe && { __myHomeSelect: { piece: (id) => (selected.push(id), link('select')) } }),
  };
  let walking = false;
  const there = (yes, act = () => undefined) => ({
    count: async () => (yes ? 1 : 0),
    isVisible: async () => yes,
    waitFor: async () => undefined,
    scrollIntoViewIfNeeded: async () => undefined,
    click: async () => void act(),
    tap: async () => void act(),
    first() {
      return this;
    },
  });
  const radios = {
    Section: there(section, () => link('section')),
    Free: there(section),
  };
  const page = {
    evaluate: async (run, arg) => run(arg),
    getByRole: (role, { name }) => {
      if (role === 'group') return { getByRole: (_role, { name: radio }) => radios[radio] };
      if (name === 'Views') return there(true);
      if (name === 'Walk and take photos')
        return there(walk, () => {
          walking = true;
          link('walk');
        });
      return there(walking, () => void (walking = false));
    },
    locator: () => ({ waitFor: async () => undefined }),
    keyboard: { press: async () => undefined },
  };
  return { page, selected };
}

async function measured(page, device = 'desktop') {
  const counts = [];
  const checks = [];
  await firstUseBudgets(
    device,
    { page },
    {
      check: (name, ok) => checks.push([name, ok]),
      counted: (on, name, value) => counts.push([on, name, value]),
      model: { openings: [{ id: 'w1' }] },
      settle: async () => undefined,
    },
  );
  return { counts, checks };
}

describe('the programs a first use links', () => {
  it('are budgeted at 0 on both devices', () => {
    for (const device of ['phone', 'desktop'])
      for (const name of FIRST_USES) assert.equal(BUDGETS[device][name], 0, `${device}: ${name}`);
  });

  it('are counted for switching a section on, selecting a piece and starting a walk', async () => {
    const { page, selected } = viewer();
    const { counts, checks } = await measured(page);
    assert.deepEqual(
      counts,
      FIRST_USES.map((name) => ['desktop', name, 0]),
    );
    assert.deepEqual(selected, ['w1']);
    assert.ok(checks.every(([, ok]) => ok));
  });

  it('count each program a first use links, so that its budget of 0 fails', async () => {
    const { page } = viewer({ links: { section: 2, select: 1, walk: 3 } });
    const { counts } = await measured(page, 'phone');
    assert.deepEqual(
      counts.map(([, , value]) => value),
      [2, 1, 3],
    );
  });

  it('fail a check, with nothing counted, for a viewer without a section, a select probe or a walk', async () => {
    const { page } = viewer({ probe: false, section: false, walk: false });
    const { counts, checks } = await measured(page);
    assert.deepEqual(counts, []);
    assert.deepEqual(
      checks.map(([, ok]) => ok),
      [false, false, false],
    );
  });
});
