import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  aggregate,
  compare,
  middle,
  readBaseline,
  referenceMs,
  runStats,
} from './benchmark-aggregate.mjs';
import { boot, counted, FAST, fastRuns, frames, job, kept, run } from './benchmark-fixtures.mjs';

describe('the statistics', () => {
  it("takes a run's median, p95 and worst like the measuring page", () => {
    assert.deepEqual(runStats(run('fast', 'first', 10)), {
      median: 10,
      p95: 20,
      worst: 20,
      gpuMedian: undefined,
    });
    assert.equal(runStats({ frameMs: frames(10, 30, 2), gpuMs: [3, 4, 5] }).p95, 30);
    assert.equal(runStats({ frameMs: frames(10, 30, 2), gpuMs: [3, 4, 5] }).gpuMedian, 4);
  });

  it('takes the middle of an even count as the mean of the middle two', () => {
    assert.equal(middle([5, 7]), 6);
    assert.equal(middle([9, 1, 5]), 5);
    assert.equal(middle([undefined, 4]), 4);
    assert.equal(middle([]), undefined);
  });

  it('takes the reference time as the median of the draws before and after', () => {
    assert.equal(referenceMs({ reference: { beforeMs: 5, afterMs: 7 } }), 6);
    assert.equal(referenceMs({ reference: { beforeMs: 5 } }), 5);
    assert.equal(referenceMs({}), undefined);
  });
});

describe('the aggregation', () => {
  it('takes per device × scene the median across runs and its spread', () => {
    const benchmark = aggregate([job('desktop-fast', 'desktop', FAST, fastRuns([10, 14, 12]))]);
    const first = benchmark.scenes.find((s) => s.scene === 'fast-first');
    assert.deepEqual(first.median, { value: 12, min: 10, max: 14 });
    assert.deepEqual(first.worst, { value: 24, min: 20, max: 28 });
    assert.equal(first.gpuMedian, undefined);
    assert.equal(first.runs, 3);
    assert.deepEqual(
      benchmark.scenes.map((s) => s.scene),
      FAST,
    );
  });

  it("divides the frame times by the job's reference time", () => {
    const benchmark = aggregate([job('desktop-fast', 'desktop', FAST, fastRuns([10, 14, 12]))]);
    const house = benchmark.scenes.find((s) => s.scene === 'fast-house');
    assert.equal(house.relative.median, 24 / 6);
    assert.equal(house.relative.p95, 48 / 6);
    const none = aggregate([job('x', 'desktop', FAST, fastRuns([10, 10, 10]), {})]);
    assert.equal(none.scenes[0].relative.median, undefined);
  });

  it('keeps the counts of the runs, and a disagreement as a range', () => {
    const runs = fastRuns([10, 10, 10]);
    runs[1].kept.runs[0].drawCalls = 204;
    runs[2].kept.boots[0].programs = 41;
    const [first] = aggregate([job('desktop-fast', 'desktop', FAST, runs)]).scenes;
    assert.deepEqual(first.counts.drawCalls, { value: 200, min: 200, max: 204 });
    assert.deepEqual(first.counts.programs, { value: 40, min: 40, max: 41 });
    assert.deepEqual(first.counts.shadowLights, { value: 1, min: 1, max: 1 });
  });

  it('keeps the shadows, the view, the groups, the overdraw and the late links apart from the counts', () => {
    const runs = fastRuns([10, 10, 10]);
    runs.forEach((r, i) =>
      Object.assign(
        r.kept.runs[0],
        counted({
          shadows: {
            drawCalls: 60 + i * 10,
            triangles: 40_000,
            maps: 2,
            mostDrawCalls: 30,
            mostTriangles: 20_000,
          },
          lateLinks: i === 2 ? ['MeshStandardMaterial'] : [],
        }),
      ),
    );
    const [first, house] = aggregate([job('desktop-fast', 'desktop', FAST, runs)]).scenes;
    assert.deepEqual(first.counts.drawCalls, { value: 200, min: 200, max: 200 });
    assert.deepEqual(first.geometry.viewDrawCalls, { value: 150, min: 150, max: 150 });
    assert.deepEqual(first.geometry.shadowDrawCalls, { value: 70, min: 60, max: 80 });
    assert.equal(first.geometry.shadowMaps.value, 2);
    assert.equal(first.geometry.overdraw.value, 1.75);
    assert.equal(first.geometry.groups.shell.value, 50_000);
    assert.deepEqual(first.geometry.lateLinks, { value: 0, min: 0, max: 1 });
    assert.deepEqual(first.geometry.lateLinkNames, ['MeshStandardMaterial']);
    assert.equal(house.geometry.viewDrawCalls, undefined);
    assert.equal(house.geometry.groups.shell, undefined);
    assert.deepEqual(house.geometry.lateLinkNames, []);
  });

  it('takes the programs of a walk from its walking load', () => {
    const runs = [
      kept([run('fast', 'walk', 10)], [boot('fast', false, 40), boot('fast', true, 44)]),
    ];
    const [walk] = aggregate([job('j', 'phone', ['fast-walk'], runs)]).scenes;
    assert.equal(walk.counts.programs.value, 44);
  });

  it('sorts desktop before phone and keeps the loading per device and tier', () => {
    const benchmark = aggregate([
      job('phone-fast', 'phone', FAST, fastRuns([20, 20, 20])),
      job('desktop-fast', 'desktop', FAST, fastRuns([10, 10, 10])),
    ]);
    assert.deepEqual(
      benchmark.scenes.map((s) => s.device),
      ['desktop', 'desktop', 'desktop', 'phone', 'phone', 'phone'],
    );
    assert.deepEqual(
      benchmark.loads.map((l) => [l.device, l.tier, l.settledMs.value]),
      [
        ['phone', 'fast', 2400],
        ['desktop', 'fast', 2400],
      ],
    );
  });

  it('counts the runs that miss a scene', () => {
    const runs = fastRuns([10, 10, 10]);
    runs[2].kept.runs = runs[2].kept.runs.filter((r) => r.path !== 'walk');
    const walk = aggregate([job('j', 'desktop', FAST, runs)]).scenes.find(
      (s) => s.scene === 'fast-walk',
    );
    assert.equal(walk.runs, 2);
    assert.equal(walk.missingRuns, 1);
  });

  it('keeps what-ifs against their now and the soak apart from the scenes', () => {
    const whatIfs = job(
      'desktop-what-ifs',
      'desktop',
      ['what-ifs'],
      [
        kept(
          [
            run('fast', 'first', 10),
            run('fast', 'first', 7, { whatIf: 'shadows-off' }),
            run('fast', 'walk', 40),
            run('fast', 'walk', 30, { whatIf: 'scale-0.75' }),
            run('fast', 'first', 6, { whatIf: 'scale-0.75' }),
          ],
          [boot('fast', false)],
        ),
      ],
    );
    const soak = {
      ...job(
        'phone-soak',
        'phone',
        ['soak'],
        [
          kept(
            [run('fast', 'first', 20), run('fast', 'first', 25, { afterSoak: true })],
            [boot('fast', false)],
          ),
        ],
      ),
      inputs: { runs: 1, runSeconds: 4, soakSeconds: 120 },
    };
    const benchmark = aggregate([whatIfs, soak]);
    assert.deepEqual(benchmark.scenes, []);
    assert.deepEqual(benchmark.whatIfs, [
      {
        device: 'desktop',
        tier: 'fast',
        path: 'first',
        whatIf: 'shadows-off',
        median: { value: 7, min: 7, max: 7 },
        now: { value: 10, min: 10, max: 10 },
      },
      {
        device: 'desktop',
        tier: 'fast',
        path: 'walk',
        whatIf: 'scale-0.75',
        median: { value: 30, min: 30, max: 30 },
        now: { value: 40, min: 40, max: 40 },
      },
      {
        device: 'desktop',
        tier: 'fast',
        path: 'first',
        whatIf: 'scale-0.75',
        median: { value: 6, min: 6, max: 6 },
        now: { value: 10, min: 10, max: 10 },
      },
    ]);
    assert.equal(benchmark.soaks[0].seconds, 120);
    assert.equal(benchmark.soaks[0].after.median.value, 25);
    assert.equal(benchmark.soaks[0].before.median.value, 20);
  });

  it('refuses a job without page data and a scene two jobs measure', () => {
    assert.throws(() => aggregate([{ job: 'broken', device: 'tablet' }]), /broken: device/);
    const twice = job('a', 'desktop', FAST, fastRuns([10, 10, 10]));
    assert.throws(() => aggregate([twice, { ...twice, job: 'b' }]), /desktop fast-first/);
  });
});

describe('the baseline comparison', () => {
  const baseline = aggregate([
    job('desktop-fast', 'desktop', FAST, fastRuns([10, 10, 10])),
    job('phone-fast', 'phone', FAST, fastRuns([20, 20, 20])),
  ]);

  it('is undefined without a baseline', () => {
    assert.equal(compare(baseline, undefined), undefined);
  });

  it('changes the median and p95 divided by the reference, in %, and the counts exactly', () => {
    const runs = fastRuns([12, 12, 12]);
    for (const r of runs) r.kept.runs[0].drawCalls = 203;
    const now = aggregate([
      job('desktop-fast', 'desktop', FAST, runs, { beforeMs: 12, afterMs: 12 }),
      job('phone-fast', 'phone', FAST, fastRuns([20, 20, 20])),
    ]);
    const against = compare(now, baseline);
    const first = against.scenes.find((s) => s.device === 'desktop' && s.scene === 'fast-first');
    assert.ok(Math.abs(first.median - -40) < 1e-9);
    assert.ok(Math.abs(first.p95 - -40) < 1e-9);
    assert.deepEqual(first.counts, { drawCalls: 3, triangles: 0, programs: 0, shadowLights: 0 });
    assert.equal(first.geometry.viewDrawCalls, undefined);
    assert.deepEqual(against.missing, []);
  });

  it('changes the new counts exactly once both runs have them', () => {
    const measured = (shadowDrawCalls) =>
      fastRuns([10, 10, 10]).map((r) => {
        Object.assign(r.kept.runs[0], counted());
        r.kept.runs[0].shadows.drawCalls = shadowDrawCalls;
        return r;
      });
    const before = aggregate([job('desktop-fast', 'desktop', FAST, measured(60))]);
    const after = aggregate([job('desktop-fast', 'desktop', FAST, measured(45))]);
    const [first] = compare(after, before).scenes;
    assert.equal(first.geometry.shadowDrawCalls, -15);
    assert.equal(first.geometry.viewDrawCalls, 0);
  });

  it('calls a scene the baseline lacks new, and names the scenes of a missing job', () => {
    const now = aggregate([
      job('desktop-fast', 'desktop', FAST, fastRuns([10, 10, 10])),
      job(
        'desktop-beautiful',
        'desktop',
        ['beautiful-first'],
        [kept([run('beautiful', 'first', 30)], [boot('beautiful', false)])],
      ),
    ]);
    const against = compare(now, baseline);
    assert.equal(against.scenes.find((s) => s.scene === 'beautiful-first').new, true);
    assert.equal(against.scenes.find((s) => s.scene === 'fast-first').new, false);
    assert.deepEqual(
      against.missing.map((m) => `${m.device} ${m.scene}`),
      ['phone fast-first', 'phone fast-house', 'phone fast-walk'],
    );
  });

  it('reads no baseline from a missing file or one of another version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'benchmark-baseline-'));
    assert.equal(readBaseline(undefined), undefined);
    assert.equal(readBaseline(join(dir, 'none.json')), undefined);
    writeFileSync(join(dir, 'old.json'), JSON.stringify({ v: 0, scenes: [] }));
    assert.equal(readBaseline(join(dir, 'old.json')), undefined);
    writeFileSync(join(dir, 'b.json'), JSON.stringify(baseline));
    assert.equal(readBaseline(join(dir, 'b.json')).scenes.length, 6);
  });
});
