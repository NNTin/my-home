import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { plan, rangeOf, snapshot, targetsAt } from './changed.mjs';
import { REPO, strykerConfig, TARGETS } from './targets.mjs';

const targets = {
  'web-save': {
    package: 'apps/web',
    mutate: ['src/save/loop.ts', 'src/save/attempt.ts'],
    tests: ['src/save/*.test.ts', 'src/placements/sync.test.ts'],
    floor: 99.14,
    config: '{"timeoutMS":60000}',
  },
  'api-write': {
    package: 'apps/api',
    mutate: ['src/write/index.ts'],
    tests: ['test/versioned-write.test.ts'],
    postgres: true,
    floor: 100,
    config: '{"timeoutMS":60000}',
  },
};
const planned = (files, before = targets, now = targets) =>
  plan(files, now, before).map(({ target }) => target);
const withSave = (change) => ({ ...targets, 'web-save': { ...targets['web-save'], ...change } });

describe('the targets a pull request runs in full', () => {
  it('are the ones with a changed source, each with its package and Postgres', () => {
    assert.deepEqual(
      plan(['apps/api/src/write/index.ts', 'apps/web/src/save/attempt.ts'], targets, targets),
      [
        { target: 'web-save', package: 'apps/web', postgres: false },
        { target: 'api-write', package: 'apps/api', postgres: true },
      ],
    );
  });

  it('are both targets that each mutate a range of one file', () => {
    const real = snapshot({ TARGETS, REPO, strykerConfig }, { floors: {} });
    assert.deepEqual(planned(['apps/web/src/editor/operations.ts'], real, real), [
      'web-operations-1',
      'web-operations-2',
    ]);
  });

  it('are the ones with a test file changed, added or removed', () => {
    assert.deepEqual(planned(['apps/web/src/save/loop.test.ts']), ['web-save']);
    assert.deepEqual(planned(['apps/web/src/placements/sync.test.ts', 'docs/testing.md']), [
      'web-save',
    ]);
    assert.deepEqual(planned(['apps/api/test/versioned-write.test.ts']), ['api-write']);
  });

  it('are the ones with their Stryker or vitest config file changed', () => {
    const all = snapshot({ TARGETS, REPO, strykerConfig }, { floors: {} });
    assert.deepEqual(planned(['tools/mutation/web-save.stryker.mjs'], all, all), ['web-save']);
    assert.deepEqual(planned(['apps/web/mutation/web-save.vitest.mts'], all, all), ['web-save']);
  });

  it('are the ones with another test list, Stryker config or floor than the base, and new ones', () => {
    const files = ['tools/mutation/targets.mjs', 'tools/mutation/floors.json'];
    assert.deepEqual(planned(files, withSave({ tests: ['src/save/*.test.ts'] })), ['web-save']);
    assert.deepEqual(planned(files, withSave({ config: '{"timeoutMS":5}' })), ['web-save']);
    assert.deepEqual(planned(files, withSave({ floor: 98 })), ['web-save']);
    assert.deepEqual(planned(files, { 'web-save': targets['web-save'] }), ['api-write']);
  });

  it('are none for other files, a removed target, or an unchanged targets.mjs and floors.json', () => {
    assert.deepEqual(
      planned(
        [
          '',
          'apps/web/src/save/nested/loop.test.ts',
          'apps/web/src/save/loop.test.tsx',
          'apps/web/src/save/other.ts',
          'apps/api/src/save/loop.ts',
          'src/save/loop.ts',
          'tools/mutation/targets.mjs',
          'tools/mutation/floors.json',
        ],
        { ...targets, gone: targets['web-save'] },
      ),
      [],
    );
  });
});

describe('the config a target is compared by', () => {
  const configs = (change, configOf = strykerConfig) =>
    snapshot(
      {
        TARGETS: { 'web-save': { ...TARGETS['web-save'], ...change } },
        REPO,
        strykerConfig: configOf,
      },
      { floors: { 'web-save': 99 } },
    )['web-save'];

  it('holds what Stryker reads, mutate and excludedMutations too, without the checkout it is in', () => {
    const { config, floor } = configs({});
    assert.equal(floor, 99);
    assert.ok(!config.includes(REPO));
    const read = JSON.parse(config);
    assert.deepEqual(read.mutate, TARGETS['web-save'].mutate);
    assert.deepEqual(read.mutator, { excludedMutations: [] });
    assert.equal(read.timeoutMS, 60_000);
  });

  it('is the same for a commit unpacked elsewhere, so that an unchanged target does not run', async () => {
    const once = await targetsAt('HEAD');
    assert.ok(Object.keys(once).length > 0);
    assert.deepEqual(await targetsAt('HEAD'), once);
    assert.deepEqual(plan([], once, await targetsAt('HEAD')), []);
    for (const { config, floor } of Object.values(once)) {
      assert.match(config, /"configFile":"\/(apps|packages)\//);
      assert.equal(typeof floor, 'number');
    }
  });

  it('changes a target when only its excluded mutations change', () => {
    const configOf = (name, env) => ({
      ...strykerConfig(name, env),
      mutator: { excludedMutations: ['StringLiteral'] },
    });
    const [now, before] = [{ 'web-save': configs({}) }, { 'web-save': configs({}, configOf) }];
    assert.deepEqual(planned(['tools/mutation/targets.mjs'], before, now), ['web-save']);
  });
});

describe('the range a pull request mutates', () => {
  const event = (base, stack) => ({
    repository: { default_branch: 'main' },
    pull_request: {
      base: { sha: 'own-base', ref: base },
      head: { sha: 'head' },
      ...(stack ? { stack } : {}),
    },
  });

  it('is its own base on the default branch', () => {
    assert.deepEqual(rangeOf(event('main')), { base: 'own-base', head: 'head' });
  });

  it("is the stack's base at the top of a stack", () => {
    assert.deepEqual(
      rangeOf(event('below', { position: 3, size: 3, base: { sha: 'stack-base' } })),
      {
        base: 'stack-base',
        head: 'head',
      },
    );
  });

  it('is its own base below the top of a stack', () => {
    assert.deepEqual(
      rangeOf(event('below', { position: 2, size: 3, base: { sha: 'stack-base' } })),
      { base: 'own-base', head: 'head' },
    );
  });

  it("is origin/<default> without a stack in its event and another base, as on a stack top's first run", () => {
    assert.deepEqual(rangeOf(event('below')), { base: 'origin/main', head: 'head' });
  });
});
