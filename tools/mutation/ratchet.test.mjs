import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { coverage, growth, main, scoreOf, summary, sync, verdict } from './ratchet.mjs';
import { REPO, strykerConfig, strykerMutate, TARGETS } from './targets.mjs';

const mutant = (status, line, extra = {}) => ({
  status,
  mutatorName: 'ConditionalExpression',
  replacement: 'true',
  location: { start: { line, column: 1 }, end: { line, column: 5 } },
  ...extra,
});

const report = {
  files: {
    'src/b.ts': { mutants: [mutant('Killed', 1), mutant('Survived', 9)] },
    'src/a.ts': {
      mutants: [
        mutant('Timeout', 2),
        mutant('NoCoverage', 4, { mutatorName: 'StringLiteral', replacement: '""' }),
        mutant('Ignored', 5),
        mutant('CompileError', 6),
      ],
    },
  },
};

describe('the score of a run', () => {
  it('counts killed and timed-out mutants as detected, and ignored and broken ones not at all', () => {
    const result = scoreOf(report);
    assert.deepEqual(
      { detected: result.detected, survived: result.survived, noCoverage: result.noCoverage },
      { detected: 2, survived: 1, noCoverage: 1 },
    );
    assert.equal(result.score, 50);
    assert.deepEqual(
      result.survivors.map(({ file, line }) => `${file}:${line}`),
      ['src/a.ts:4', 'src/b.ts:9'],
    );
  });

  it('rounds down, and has no score without a mutant', () => {
    const third = {
      files: {
        'x.ts': { mutants: [mutant('Killed', 1), mutant('Survived', 2), mutant('Survived', 3)] },
      },
    };
    assert.equal(scoreOf(third).score, 33.33);
    assert.equal(scoreOf({ files: {} }).score, null);
  });
});

describe('the floor of a target', () => {
  const night = { floor: 80, reportOnlyUntil: '2026-12-27' };

  it('fails a score below the floor once the floors hold, and only reports it before', () => {
    assert.deepEqual(verdict({ ...night, score: 79.99, today: '2026-12-27' }), {
      ok: false,
      reportOnly: false,
      reason: 'is below its floor of 80%',
    });
    assert.equal(verdict({ ...night, score: 79.99, today: '2026-12-26' }).ok, true);
    assert.equal(verdict({ ...night, score: null, today: '2026-12-27' }).ok, false);
  });

  it('passes the floor itself and asks to raise a floor that is beaten', () => {
    assert.deepEqual(verdict({ ...night, score: 80, today: '2026-12-28' }), {
      ok: true,
      reportOnly: false,
      reason: 'holds its floor',
    });
    assert.match(verdict({ ...night, score: 91, today: '2026-12-28' }).reason, /raise it/);
  });

  it('fails a target without a floor, even before the floors hold', () => {
    assert.equal(verdict({ ...night, floor: undefined, score: 99, today: '2026-12-13' }).ok, false);
  });
});

describe('the summary of a night', () => {
  it('names the score, the verdict and every survivor with its place, mutator and replacement', () => {
    const result = scoreOf(report);
    const text = summary(
      'web-save',
      result,
      verdict({ score: 50, floor: 60, today: '2026-12-13', reportOnlyUntil: '2026-12-27' }),
    );
    assert.match(text, /^### Mutation: web-save, 50%/);
    assert.match(text, /below its floor of 60% \(reported only until the floors hold\)/);
    assert.match(text, /\| `src\/a\.ts:4` \| StringLiteral \| `""` \| no coverage \|/);
    assert.match(text, /\| `src\/b\.ts:9` \| ConditionalExpression \| `true` \|/);
  });
});

describe('the floors between two commits', () => {
  it('fails a floor that went down, and passes one that went up, a new one and a removed one', () => {
    const before = { floors: { a: 80, b: 70, c: 60 } };
    const found = growth(before, { floors: { a: 79, b: 75, d: 10 } });
    assert.equal(found.length, 1);
    assert.match(found[0], /the floor of a went down from 80 to 79\. Floors only go up/);
  });
});

describe('the targets, floors, configs and nightly', () => {
  const workflow = readFileSync(path.join(REPO, '.github/workflows/nightly.yml'), 'utf8');
  const floors = JSON.parse(readFileSync(path.join(REPO, 'tools/mutation/floors.json'), 'utf8'));

  it('agree in the repository', () => {
    assert.equal(main([], { error: assert.fail }), 0);
  });

  it('name a target without a floor, config or night, and a floor without a target', () => {
    const found = sync({
      floors: { reportOnlyUntil: 'soon', floors: { 'web-save': 90, gone: 50 } },
      targets: {
        'web-save': TARGETS['web-save'],
        extra: { package: 'apps/web', mutate: ['src/x.ts'], tests: [] },
        lean: { package: 'apps/web', mutate: [], tests: ['src/lean/*.test.ts'], postgres: true },
      },
      workflow,
      exists: (file) => !file.includes('extra') && !file.endsWith('src/x.ts'),
      read: (file) =>
        file.includes('lean')
          ? "include: ['src/other/*.test.ts'], maxWorkers: 4"
          : readFileSync(path.join(REPO, file), 'utf8'),
    });
    assert.deepEqual(
      found.sort(),
      [
        '.github/workflows/nightly.yml: the mutation job runs no extra',
        'extra: apps/web/src/x.ts no longer exists',
        'extra: apps/web/mutation/extra.vitest.mts is missing',
        'extra: tools/mutation/extra.stryker.mjs is missing',
        'tools/mutation/floors.json: extra has no floor',
        'tools/mutation/floors.json: lean has no floor',
        '.github/workflows/nightly.yml: the mutation job runs no lean',
        'lean: apps/web/mutation/lean.vitest.mts runs other than two workers',
        'lean: apps/web/mutation/lean.vitest.mts shares one database between its workers',
        'lean: apps/web/mutation/lean.vitest.mts does not include src/lean/*.test.ts',
        'tools/mutation/floors.json: gone is no mutation target',
        'tools/mutation/floors.json: reportOnlyUntil is a date, YYYY-MM-DD',
      ].sort(),
    );
    assert.ok(Object.keys(floors.floors).length > 0);
  });

  it('cover every line of a file split between targets, up to an open end', () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n');
    const split = (...ranges) =>
      Object.fromEntries(
        ranges.map((range, i) => [`t${i}`, { package: 'apps/web', mutate: [`src/x.ts:${range}`] }]),
      );
    const covered = (targets) =>
      coverage(
        targets,
        () => true,
        () => lines,
      );
    assert.deepEqual(covered(split('1-10', '11-')), []);
    assert.deepEqual(covered(split('11-', '1-10')), []);
    assert.deepEqual(covered(split('1-10', '11-20')), []);
    assert.deepEqual(covered(split('1-8', '11-')), [
      'apps/web/src/x.ts: the mutation ranges leave out lines 9-10',
    ]);
    assert.deepEqual(covered(split('1-12', '11-')), [
      'apps/web/src/x.ts: the mutation ranges repeat lines 11-12',
    ]);
    assert.deepEqual(covered(split('1-10', '11-15')), [
      'apps/web/src/x.ts: the mutation ranges end at line 15 of 20: leave the last one open, ending in "-"',
    ]);
  });

  it('give Stryker the real last line of an open range', () => {
    const target = { package: 'apps/web', mutate: ['src/a.ts', 'src/x.ts:1-10', 'src/x.ts:11-'] };
    assert.deepEqual(
      strykerMutate(target, () => 42),
      ['src/a.ts', 'src/x.ts:1-10', 'src/x.ts:11-42'],
    );
    assert.match(
      strykerConfig('web-operations-2', {}).mutate[0],
      /^src\/editor\/operations\.ts:331-\d+$/,
    );
  });

  it('run two workers, incremental with one file per target, in place only on the runner, without a checker', () => {
    for (const name of Object.keys(TARGETS)) {
      const config = strykerConfig(name, {});
      assert.equal(config.concurrency, 2);
      assert.equal(config.incremental, true);
      assert.match(
        config.incrementalFile,
        new RegExp(`reports/mutation/${name}\\.incremental\\.json$`),
      );
      assert.equal(config.inPlace, false);
      assert.equal(strykerConfig(name, { GITHUB_ACTIONS: 'true' }).inPlace, true);
      assert.equal(strykerConfig(name, { MUTATION_IN_PLACE: '1' }).inPlace, true);
      assert.deepEqual(config.checkers, []);
      assert.equal(config.coverageAnalysis, 'perTest');
      assert.equal(config.ignoreStatic, true);
    }
  });

  it('give every api target the Postgres service, and no other', () => {
    for (const [name, target] of Object.entries(TARGETS))
      assert.equal(Boolean(target.postgres), target.package === 'apps/api', name);
  });
});

describe('a run that did not finish', () => {
  const { reportOnlyUntil } = JSON.parse(
    readFileSync(path.join(REPO, 'tools/mutation/floors.json'), 'utf8'),
  );
  const run = (today) => {
    const said = [];
    const code = main(['--report', 'no-such-target-report'], {
      out: (text) => said.push(text),
      error: () => {},
      today,
    });
    return { code, said: said.join('\n') };
  };

  it('is reported only until the floors hold, and blocks from then on', () => {
    const before = run('2000-01-01');
    assert.equal(before.code, 0);
    assert.match(before.said, /did not finish within its time \(reported only/);
    assert.equal(run(reportOnlyUntil).code, 1);
  });
});
