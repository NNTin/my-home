import {
  KeptPerf,
  MeasuredPerf,
  PERF_PATHS,
  PERF_SCALE_WHAT_IFS,
  PERF_SCENES,
  PERF_BEAUTIFUL_WHAT_IFS,
  PERF_FAST_WHAT_IFS,
  PERF_TIERS,
  type PerfBoot,
  type PerfKept,
  type PerfRun,
} from '@my-home/shared/perf-measure';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PHASES } from './plan';
import {
  delta,
  intervals,
  ms,
  NOT_AVAILABLE,
  percentile,
  perfData,
  perfReport,
  spread,
  type PerfContext,
} from './report';

const context: PerfContext = {
  commit: '54d226d2aaaa',
  time: new Date('2026-12-26T12:00:00Z'),
  device: 'Chrome 140 on Android 16',
  gpu: 'Mali-G715',
  viewport: { width: 390, height: 844 },
  devicePixelRatio: 2.63,
  graphics: 'preset balanced',
  timerQuery: true,
  runSeconds: 4,
  soakSeconds: 120,
};

const run = (over: Partial<PerfRun> = {}): PerfRun => ({
  tier: 'fast',
  path: 'first',
  frameMs: [16, 17, 16, 18, 40],
  gpuMs: [6, 7, 8],
  drawCalls: 128,
  triangles: 122_490,
  pointLights: 6,
  shadowLights: 1,
  pixelRatio: 1.5,
  ...over,
});

const kept = (runs: PerfRun[], over: Partial<PerfKept> = {}): PerfKept => ({
  runs,
  boots: [],
  longFrames: { supported: true, count: 0, ms: 0, longest: [] },
  ...over,
});

const rowsOf = (report: string, heading: string) => {
  const lines = report.split('\n');
  const from = lines.indexOf(heading);
  const rows = [];
  for (const line of lines.slice(from + 1)) {
    if (line.startsWith('#')) break;
    if (line.startsWith('|'))
      rows.push(
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );
  }
  return rows.slice(2);
};

describe('the arithmetic of the measure page', () => {
  it('takes a percentile as the value at or above that share of the sorted values', () => {
    const values = [5, 1, 4, 2, 3];
    expect(percentile(values, 0.5)).toBe(3);
    expect(percentile(values, 0.95)).toBe(5);
    expect(percentile(values, 0)).toBe(1);
    expect(percentile([7], 0.95)).toBe(7);
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2);
    expect(percentile([], 0.5)).toBeUndefined();
  });

  it('sorts numbers as numbers, and leaves the given values as they were', () => {
    const values = [100, 9, 20];
    expect(percentile(values, 0.5)).toBe(20);
    expect(values).toEqual([100, 9, 20]);
  });

  it('gives the median, the 95th percentile and the worst of a run, and nothing of an empty one', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(spread(values)).toEqual({ count: 100, median: 50, p95: 95, worst: 100 });
    expect(spread([])).toBeUndefined();
  });

  it('turns the times of frames into the time from one to the next', () => {
    expect(intervals([10, 26, 43, 60])).toEqual([16, 17, 17]);
    expect(intervals([10])).toEqual([]);
    expect(intervals([])).toEqual([]);
  });

  it('writes a change as milliseconds and a share of what it was', () => {
    expect(delta(20, 15)).toBe('−5.0 ms (−25%)');
    expect(delta(20, 23)).toBe('+3.0 ms (+15%)');
    expect(delta(20, 20)).toBe('+0.0 ms (+0%)');
  });

  it('never makes up a change or a time it does not have', () => {
    expect(delta(undefined, 15)).toBe(NOT_AVAILABLE);
    expect(delta(20, undefined)).toBe(NOT_AVAILABLE);
    expect(delta(0, 15)).toBe(NOT_AVAILABLE);
    expect(ms(undefined)).toBe(NOT_AVAILABLE);
    expect(ms(Number.NaN)).toBe(NOT_AVAILABLE);
    expect(ms(16.66)).toBe('16.7 ms');
  });
});

describe('the table of the measure page', () => {
  it('has a row for each tier and path, with the run that was made in it', () => {
    const report = perfReport(context, kept([run(), run({ tier: 'beautiful', path: 'walk' })]));
    const rows = rowsOf(report, '#### Frame time by tier and path');
    expect(rows.map(([tier, path]) => `${tier}: ${path}`)).toEqual([
      'Fast: The first view, turning',
      'Fast: The whole house, turning',
      'Fast: A walk, forward and turning',
      'Beautiful: The first view, turning',
      'Beautiful: The whole house, turning',
      'Beautiful: A walk, forward and turning',
    ]);
    expect(rows[0]).toEqual([
      'Fast',
      'The first view, turning',
      '5',
      '17.0 ms',
      '40.0 ms',
      '40.0 ms',
      '7.0 ms',
      '128',
      '122,490',
      '6 and 1',
    ]);
    expect(rows[5]?.[3]).toBe('17.0 ms');
  });

  it('says "not available" in every cell of a run that was not made', () => {
    const rows = rowsOf(perfReport(context, kept([run()])), '#### Frame time by tier and path');
    expect(rows[1]?.slice(2)).toEqual(Array.from({ length: 8 }, () => NOT_AVAILABLE));
  });

  it('says "not available" for the GPU time of a device without the timer query', () => {
    const report = perfReport({ ...context, timerQuery: false }, kept([run({ gpuMs: [] })]));
    expect(report).toContain(`| GPU time per frame | ${NOT_AVAILABLE} |`);
    expect(rowsOf(report, '#### Frame time by tier and path')[0]?.[6]).toBe(NOT_AVAILABLE);
    const whatIf = rowsOf(report, '#### What if (fast tier, the first view turning)');
    expect(whatIf[0]?.[3]).toBe(NOT_AVAILABLE);
  });

  it('ranks each what-if against the plain run of the first view, and counts the programs it linked', () => {
    const report = perfReport(
      context,
      kept([
        run({ frameMs: [20, 20, 20], gpuMs: [10, 10] }),
        run({
          whatIf: 'shadows-off',
          frameMs: [15, 15, 15],
          gpuMs: [6, 6],
          switchMs: 420,
          switchLinks: 3,
        }),
        run({ whatIf: 'lamps-0', frameMs: [10, 10], gpuMs: [] }),
      ]),
    );
    const rows = rowsOf(report, '#### What if (fast tier, the first view turning)');
    expect(rows.map((cells) => cells[0])).toEqual([
      'Now',
      'Shadows off',
      'Two lamps instead of the pool',
      'No lamps',
      'Pixel ratio 1',
      'Render scale 0.5',
      'Moving frames at full size',
      'Antialiasing (FXAA) off',
      'Environment light off',
      'Output grading off',
      'Surface noise off',
      'Room reflections off',
      'Room light probe off',
      'Lamp light baked (Interior)',
    ]);
    expect(rows[0]).toEqual(['Now', '20.0 ms', '—', '10.0 ms', '—', '—', '—', '—']);
    expect(rows[1]).toEqual([
      'Shadows off',
      '15.0 ms',
      '−5.0 ms (−25%)',
      '6.0 ms',
      '−4.0 ms (−40%)',
      '420.0 ms',
      '3',
      'none',
    ]);
    expect(rows[3]?.slice(1, 5)).toEqual([
      '10.0 ms',
      '−10.0 ms (−50%)',
      NOT_AVAILABLE,
      NOT_AVAILABLE,
    ]);
    expect(rows[2]?.slice(1)).toEqual(Array.from({ length: 7 }, () => NOT_AVAILABLE));
    expect(rows[3]?.slice(-2)).toEqual([NOT_AVAILABLE, 'none']);
  });

  it('ranks the contact-hardening what-if against the beautiful tier, not the fast one', () => {
    const report = perfReport(
      context,
      kept([
        run({ frameMs: [10, 10, 10], gpuMs: [5, 5] }),
        run({ tier: 'beautiful', frameMs: [24, 24, 24], gpuMs: [12, 12] }),
        run({
          tier: 'beautiful',
          whatIf: 'shadow-pcss-off',
          frameMs: [18],
          gpuMs: [9],
          switchMs: 3,
          switchLinks: 0,
        }),
      ]),
    );
    const rows = rowsOf(report, '#### What if (beautiful tier, the first view turning)');
    expect(rows).toEqual([
      ['Now', '24.0 ms', '—', '12.0 ms', '—', '—', '—', '—'],
      [
        'Contact hardening off',
        '18.0 ms',
        '−6.0 ms (−25%)',
        '9.0 ms',
        '−3.0 ms (−25%)',
        '3.0 ms',
        '0',
        'none',
      ],
      ['Bloom off', ...Array<string>(7).fill('not available')],
      ['Lamp light baked (Interior)', ...Array<string>(7).fill('not available')],
      ['Render scale 0.5', ...Array<string>(7).fill('not available')],
      ['Moving frames at full size', ...Array<string>(7).fill('not available')],
    ]);
    expect(
      rowsOf(report, '#### What if (fast tier, the first view turning)').map((cells) => cells[0]),
    ).not.toContain('Contact hardening off');
  });

  it('keeps a what-if and the run after the motion out of the rows by tier and path', () => {
    const report = perfReport(
      context,
      kept([run({ whatIf: 'lamps-0', frameMs: [1] }), run({ afterSoak: true, frameMs: [2] })]),
    );
    expect(rowsOf(report, '#### Frame time by tier and path')[0]?.[3]).toBe(NOT_AVAILABLE);
  });

  it('compares the run after the continuous motion with the one before', () => {
    const report = perfReport(
      context,
      kept([run({ frameMs: [16, 16, 16] }), run({ afterSoak: true, frameMs: [24, 24, 32] })]),
    );
    const rows = rowsOf(report, '#### After continuous motion (fast tier, the first view turning)');
    expect(rows).toEqual([
      ['Before', '16.0 ms', '16.0 ms', '16.0 ms'],
      ['After 120 s of turning without a pause', '24.0 ms', '32.0 ms', '32.0 ms'],
      ['Change', '+8.0 ms (+50%)', '+16.0 ms (+100%)', '+16.0 ms (+100%)'],
    ]);
  });

  it('prints a load with what was measured, and "not available" for what was not', () => {
    const report = perfReport(
      context,
      kept([], {
        boots: [
          {
            tier: 'fast',
            walk: false,
            firstFrameMs: 2100,
            compileMs: 800,
            compileRuns: 1,
            programs: 14,
            textures: 38,
            uploads: { count: 2, ms: 31.5, slowest: [{ size: '2048×2048', ms: 20 }] },
            heapBytes: 61_300_000,
          },
          {
            tier: 'beautiful',
            walk: true,
            compileRuns: 2,
            programs: 16,
            textures: 40,
            uploads: { count: 0, ms: 0, slowest: [] },
          },
        ],
      }),
    );
    const made = rowsOf(report, '#### Loading').filter((cells) => cells[4] !== NOT_AVAILABLE);
    expect(made).toEqual([
      [
        'Fast',
        '2100.0 ms',
        NOT_AVAILABLE,
        '800.0 ms',
        '1',
        '14',
        '38',
        '2 in 31.5 ms',
        '2048×2048: 20.0 ms',
        NOT_AVAILABLE,
        NOT_AVAILABLE,
        '61.3 MB',
      ],
      [
        'Beautiful, walking',
        NOT_AVAILABLE,
        NOT_AVAILABLE,
        NOT_AVAILABLE,
        '2',
        '16',
        '40',
        NOT_AVAILABLE,
        NOT_AVAILABLE,
        NOT_AVAILABLE,
        NOT_AVAILABLE,
        NOT_AVAILABLE,
      ],
    ]);
  });

  it('lists the longest animation frames with the script that held them, or says there is no such list', () => {
    const report = perfReport(
      context,
      kept([], {
        longFrames: {
          supported: true,
          count: 3,
          ms: 420,
          longest: [{ ms: 210, blockingMs: 160, script: 'compile (vendor-ab12.js)' }],
        },
      }),
    );
    expect(report).toContain('Over 50 ms: 3, 420.0 ms in all.');
    expect(report).toContain('| 210.0 ms | 160.0 ms | compile (vendor-ab12.js) |');
    const none = perfReport(
      context,
      kept([], { longFrames: { supported: false, count: 0, ms: 0, longest: [] } }),
    );
    expect(none).toContain('#### Long animation frames\n\nNot available in this browser.');
  });

  it('has no empty cell, and every row as wide as its head', () => {
    const report = perfReport({ ...context, commit: undefined, gpu: undefined }, kept([]));
    const lines = report.split('\n').filter((line) => line.startsWith('|'));
    let width = 0;
    for (const line of lines) {
      const cells = line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      if (cells.every((cell) => cell === '---')) continue;
      if (cells.every((cell) => cell === '') || lines[lines.indexOf(line) + 1]?.includes('---'))
        width = cells.length;
      expect(cells.length, line).toBe(width);
      if (cells.some((cell) => cell !== ''))
        expect(
          cells.slice(1).every((cell) => cell !== ''),
          line,
        ).toBe(true);
    }
    expect(report).toContain(`| Commit | ${NOT_AVAILABLE} |`);
    expect(report).toContain(`| GPU | ${NOT_AVAILABLE} |`);
  });

  it('prints the samples the staging check is tested with: every value, and none', () => {
    const boot = (tier: PerfBoot['tier'], walk: boolean): PerfBoot => ({
      tier,
      walk,
      firstFrameMs: 2100,
      settledMs: 3400,
      compileMs: 900,
      compileRuns: 1,
      programs: 31,
      textures: 24,
      uploads: { count: 12, ms: 180, slowest: [{ size: '1024×1024', ms: 40 }] },
      reflections: { count: 2, ms: 30, slowestMs: 18 },
      probes: { count: 3, ms: 24, slowestMs: 11 },
      heapBytes: 88_000_000,
    });
    const full = perfReport(
      context,
      kept(
        [
          run({ frameMs: [20, 20, 20, 20], gpuMs: [10, 10] }),
          run({ path: 'house' }),
          run({ path: 'walk', frameMs: [24, 24, 24, 24], gpuMs: [9, 9] }),
          ...PERF_TIERS.slice(1).flatMap((tier) =>
            PERF_PATHS.map((path) =>
              path === 'walk'
                ? run({ tier, path, frameMs: [26, 26, 26, 26], gpuMs: [11, 11] })
                : run({ tier, path }),
            ),
          ),
          ...PERF_FAST_WHAT_IFS.map((whatIf) =>
            run({
              whatIf,
              frameMs: [15, 15, 15],
              gpuMs: [6, 6],
              switchMs: 420,
              switchLinks: 0,
              ...(whatIf === 'lamps-baked' && { bake: { count: 361, ms: 3168, slowestMs: 15.8 } }),
            }),
          ),
          ...PERF_BEAUTIFUL_WHAT_IFS.map((whatIf) =>
            run({
              tier: 'beautiful',
              whatIf,
              frameMs: [15, 15, 15],
              gpuMs: [6, 6],
              switchMs: 420,
              switchLinks: 0,
              ...(whatIf === 'lamps-baked' && { bake: { count: 361, ms: 3168, slowestMs: 15.8 } }),
            }),
          ),
          ...PERF_TIERS.flatMap((tier) =>
            PERF_SCALE_WHAT_IFS.map((whatIf) =>
              run({
                tier,
                path: 'walk',
                whatIf,
                frameMs: tier === 'fast' ? [30, 30, 30, 30] : [40, 40, 40, 40],
                gpuMs: tier === 'fast' ? [12, 12] : [16, 16],
                switchMs: tier === 'fast' ? 380 : 390,
                switchLinks: 0,
              }),
            ),
          ),
          run({ afterSoak: true, frameMs: [22, 22, 30] }),
        ],
        {
          boots: PHASES.map(({ tier, walk }) => boot(tier, walk)),
          longFrames: {
            supported: true,
            count: 2,
            ms: 260,
            longest: [{ ms: 180, blockingMs: 130, script: 'compile (index.js)' }],
          },
        },
      ),
    );
    const bare = perfReport(
      { ...context, commit: undefined, gpu: undefined, timerQuery: false },
      kept([], { longFrames: { supported: false, count: 0, ms: 0, longest: [] } }),
    );
    const fixture = (name: string) =>
      readFileSync(join(process.cwd(), `../../packages/shared/test-fixtures/${name}.txt`), 'utf8');
    expect(`${full}\n`).toBe(fixture('perf-measure-table'));
    expect(`${bare}\n`).toBe(fixture('perf-measure-table-bare'));
  });

  it('says the pixel ratio the view was drawn at, and the one of its what-if as it was drawn', () => {
    const row = (runs: PerfRun[]) =>
      perfReport(context, kept(runs))
        .split('\n')
        .find((line) => line.startsWith('| Pixel ratio of the view |'));
    expect(row([])).toBe(`| Pixel ratio of the view | ${NOT_AVAILABLE} |`);
    expect(row([run()])).toBe('| Pixel ratio of the view | 1.5 |');
    expect(row([run(), run({ whatIf: 'ratio-1', pixelRatio: 1 })])).toBe(
      '| Pixel ratio of the view | 1.5; 1 in its what-if |',
    );
    expect(row([run(), run({ whatIf: 'ratio-1' })])).toBe(
      '| Pixel ratio of the view | 1.5; 1.5 in its what-if |',
    );
  });

  it('has a row for each load, with "not available" for one that was not made', () => {
    const rows = rowsOf(perfReport(context, kept([])), '#### Loading');
    expect(rows.map((cells) => cells[0])).toEqual([
      'Fast',
      'Fast, walking',
      'Beautiful',
      'Beautiful, walking',
    ]);
    expect(rows.every((cells) => cells.slice(1).every((cell) => cell === NOT_AVAILABLE))).toBe(
      true,
    );
  });

  it('is made of what the stored runs hold: the schema takes what the page keeps', () => {
    const value = kept([
      run({ whatIf: 'ratio-1', switchMs: 12, switchLinks: 0 }),
      run({ afterSoak: true }),
    ]);
    expect(KeptPerf.safeParse({ v: 1, value }).success).toBe(true);
    expect(
      KeptPerf.safeParse({ v: 1, value: { ...value, runs: [{ tier: 'slow' }] } }).success,
    ).toBe(false);
  });
});

describe('the table of a run of some scenes', () => {
  const scenes = ['fast-house', 'beautiful-walk', 'soak'] as const;
  const runs = [
    run(),
    run({ path: 'house' }),
    run({ tier: 'beautiful', path: 'walk' }),
    run({ afterSoak: true, frameMs: [22, 22, 30] }),
  ];
  const headings = (report: string) => report.split('\n').filter((line) => line.startsWith('#'));

  it('leaves out the tables and rows of the scenes not asked for, and names those it ran', () => {
    const report = perfReport(context, kept(runs), scenes);
    expect(headings(report)).toEqual([
      '### Frame time on this device (`/?perf=measure`)',
      '#### Frame time by tier and path',
      '#### After continuous motion (fast tier, the first view turning)',
      '#### Loading',
      '#### Long animation frames',
    ]);
    expect(report).toContain('| Scenes | fast-house, beautiful-walk, soak |');
    expect(
      rowsOf(report, '#### Frame time by tier and path').map(([t, p]) => `${t}: ${p}`),
    ).toEqual(['Fast: The whole house, turning', 'Beautiful: A walk, forward and turning']);
    expect(rowsOf(report, '#### Loading').map((cells) => cells[0])).toEqual([
      'Fast',
      'Beautiful, walking',
    ]);
    expect(
      rowsOf(report, '#### After continuous motion (fast tier, the first view turning)')[0],
    ).toEqual(['Before', '17.0 ms', '40.0 ms', '40.0 ms']);
  });

  it('has the what-if tables of both tiers and no path table for the what-ifs alone', () => {
    const report = perfReport(context, kept([run()]), ['what-ifs']);
    expect(headings(report)).toEqual([
      '### Frame time on this device (`/?perf=measure`)',
      '#### What if (fast tier, the first view turning)',
      '#### What if (beautiful tier, the first view turning)',
      '#### Loading',
      '#### Long animation frames',
    ]);
    expect(rowsOf(report, '#### Loading').map((cells) => cells[0])).toEqual(['Fast', 'Beautiful']);
  });

  it('has a walk what-if table for each tier against its plain walk', () => {
    const report = perfReport(
      context,
      kept([
        run({ path: 'walk', frameMs: [40, 40, 40] }),
        run({ path: 'walk', whatIf: 'scale-0.5', frameMs: [20, 20, 20] }),
        run({ whatIf: 'scale-0.5', frameMs: [5, 5, 5] }),
      ]),
      ['walk-what-ifs'],
    );
    expect(headings(report)).toEqual([
      '### Frame time on this device (`/?perf=measure`)',
      '#### What if (fast tier, a walk)',
      '#### What if (beautiful tier, a walk)',
      '#### Loading',
      '#### Long animation frames',
    ]);
    const rows = rowsOf(report, '#### What if (fast tier, a walk)');
    expect(rows.map((cells) => cells.slice(0, 2))).toEqual([
      ['Now', '40.0 ms'],
      ['Render scale 0.5', '20.0 ms'],
      ['Moving frames at full size', NOT_AVAILABLE],
    ]);
    expect(rows[1]?.[2]).toMatch(/50%\)$/);
    expect(rowsOf(report, '#### Loading').map((cells) => cells[0])).toEqual([
      'Fast, walking',
      'Beautiful, walking',
    ]);
  });

  it('prints the full table for no list as before, and only adds the scenes for a list of all', () => {
    const all = perfReport(context, kept(runs));
    expect(all).not.toContain('| Scenes |');
    expect(perfReport(context, kept(runs), PERF_SCENES)).toBe(
      all.replace(/(\| Runs \| [^\n]*\|)/, `$1\n| Scenes | ${PERF_SCENES.join(', ')} |`),
    );
  });

  it('prints the sample the staging check is tested with for some scenes', () => {
    const boot = (tier: PerfBoot['tier'], walk: boolean): PerfBoot => ({
      tier,
      walk,
      compileRuns: 1,
      programs: 31,
      textures: 24,
      uploads: { count: 0, ms: 0, slowest: [] },
    });
    const partial = perfReport(
      context,
      kept(runs, { boots: [boot('fast', false), boot('beautiful', true)] }),
      scenes,
    );
    const fixture = readFileSync(
      join(process.cwd(), '../../packages/shared/test-fixtures/perf-measure-table-partial.txt'),
      'utf8',
    );
    expect(`${partial}\n`).toBe(fixture);
    const data = perfData(
      context,
      kept(runs, { boots: [boot('fast', false), boot('beautiful', true)] }),
      scenes,
    );
    const json = join(
      process.cwd(),
      '../../packages/shared/test-fixtures/perf-measure-data-partial.json',
    );
    expect(JSON.parse(readFileSync(json, 'utf8'))).toEqual(JSON.parse(JSON.stringify(data)));
  });
});

describe('the data of the measure page', () => {
  it('gives what it kept and the context as the schema takes them, with the scenes asked for', () => {
    const value = kept([run(), run({ whatIf: 'ratio-1', switchMs: 12, switchLinks: 0 })]);
    const data = perfData(context, value, ['what-ifs']);
    expect(MeasuredPerf.parse(JSON.parse(JSON.stringify(data)))).toEqual(data);
    expect(data).toEqual({
      v: 1,
      scenes: ['what-ifs'],
      context: { ...context, time: '2026-12-26T12:00:00.000Z' },
      kept: value,
    });
  });

  it('leaves out the scenes of a full run and the values the device could not give', () => {
    const data = perfData({ ...context, commit: undefined, gpu: undefined }, kept([]));
    expect(data).not.toHaveProperty('scenes');
    expect(data.context).not.toHaveProperty('commit');
    expect(data.context).not.toHaveProperty('gpu');
    expect(MeasuredPerf.safeParse(data).success).toBe(true);
    expect(MeasuredPerf.safeParse({ ...data, scenes: ['slow-first'] }).success).toBe(false);
  });
});
