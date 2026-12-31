import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { aggregate } from './benchmark-aggregate.mjs';
import { BUDGETS, boot, counted, FAST, fastRuns, job, kept, run } from './benchmark-fixtures.mjs';
import { loadBudgets, main, parseCli, summary } from './benchmark-summary.mjs';

describe('the summary', () => {
  const desktop = () => job('desktop-fast', 'desktop', FAST, fastRuns([10, 14, 12]));
  const tableOf = (text, heading) =>
    text.split(`### ${heading}\n\n`)[1].split('\n\n')[0].split('\n').slice(2);

  it('says "no baseline" and leaves out the comparison column without one', () => {
    const text = summary(aggregate([desktop()], { commit: 'abcdef1234', branch: 'develop' }), {
      budgets: BUDGETS,
    });
    assert.match(
      text,
      /^## Rendering benchmark\n\nCommit `abcdef1` on `develop`, 3 runs × 4 s, no baseline\.\n/,
    );
    assert.doesNotMatch(text, /Against the baseline/);
    assert.deepEqual(tableOf(text, 'Frame time'), [
      '| desktop | fast-first | 12.0 ms (10.0–14.0) | 24.0 ms (20.0–28.0) | 24.0 ms (20.0–28.0) | 2.00× |',
      '| desktop | fast-house | 24.0 ms (20.0–28.0) | 48.0 ms (40.0–56.0) | 48.0 ms (40.0–56.0) | 4.00× |',
      '| desktop | fast-walk | 12.0 ms (10.0–14.0) | 24.0 ms (20.0–28.0) | 24.0 ms (20.0–28.0) | 2.00× |',
    ]);
  });

  it('checks the counts against the budgets, and over one is bold', () => {
    const runs = fastRuns([10, 10, 10]);
    for (const r of runs) r.kept.runs[0].drawCalls = 260;
    const text = summary(aggregate([job('d', 'desktop', FAST, runs)]), { budgets: BUDGETS });
    assert.deepEqual(tableOf(text, 'Counts').slice(0, 2), [
      '| desktop | fast-first | 260 (**over 250**) | 100,000 (≤ 150,000) | 40 | 1 (≤ 5) |',
      '| desktop | fast-house | 200 (≤ 400) | 100,000 (≤ 150,000) | 40 | 1 (≤ 5) |',
    ]);
  });

  it('shows a disagreement of the runs instead of hiding it', () => {
    const runs = fastRuns([10, 10, 10]);
    runs[1].kept.runs[0].triangles = 100_500;
    const text = summary(aggregate([job('d', 'desktop', FAST, runs)]), { budgets: BUDGETS });
    assert.match(tableOf(text, 'Counts')[0], /100,000 to 100,500, the runs disagree \(≤ 150,000\)/);
  });

  it('compares with the baseline: % for frame times, exact for counts, new and missing scenes', () => {
    const baseline = aggregate([
      job(
        'desktop-fast',
        'desktop',
        ['fast-first'],
        [kept([run('fast', 'first', 10)], [boot('fast', false)])],
      ),
      job(
        'phone-fast',
        'phone',
        ['fast-first'],
        [kept([run('fast', 'first', 20)], [boot('fast', false)])],
      ),
    ]);
    const runs = fastRuns([11, 11, 11]);
    for (const r of runs) r.kept.boots[0].programs = 38;
    const text = summary(aggregate([job('desktop-fast', 'desktop', FAST, runs)]), {
      baseline,
      baselineRun: '12345',
      budgets: BUDGETS,
    });
    assert.match(text, /, against run 12345\.\n/);
    const frame = tableOf(text, 'Frame time');
    assert.match(frame[0], /\| median \+10 %, p95 \+10 % \|$/);
    assert.match(frame[1], /\| new \|$/);
    assert.match(text, /Not measured this time: phone fast-first\./);
    assert.match(tableOf(text, 'Counts')[0], /\| 200 \(≤ 250, ±0\) \| .* \| 38 \(−2\) \|/);
  });

  it('keeps the loading per device and tier, and the what-ifs and the soak to one line each', () => {
    const benchmark = aggregate([
      desktop(),
      job(
        'desktop-what-ifs',
        'desktop',
        ['what-ifs'],
        [
          kept(
            [
              run('fast', 'first', 10),
              run('fast', 'first', 6, { whatIf: 'shadows-off' }),
              run('fast', 'first', 9, { whatIf: 'fxaa-off' }),
              run('fast', 'first', 11, { whatIf: 'grading-off' }),
              run('fast', 'first', 8, { whatIf: 'lamps-0' }),
              run('fast', 'walk', 40),
              run('fast', 'walk', 20, { whatIf: 'scale-0.5' }),
            ],
            [boot('fast', false)],
          ),
        ],
      ),
      {
        ...job(
          'phone-soak',
          'phone',
          ['soak'],
          [
            kept(
              [run('fast', 'first', 20), run('fast', 'first', 22, { afterSoak: true })],
              [boot('fast', false)],
            ),
          ],
        ),
        inputs: { runs: 1, runSeconds: 4, soakSeconds: 120 },
      },
    ]);
    const text = summary(benchmark, { budgets: BUDGETS });
    assert.deepEqual(tableOf(text, 'Loading'), ['| desktop | fast | 900.0 ms | 2400.0 ms |']);
    assert.match(
      text,
      /\n\*\*What-ifs\*\* \(median against now, the first view or the walk; the 3 largest gains\): desktop fast: shadows-off −40 %, lamps-0 −20 %, fxaa-off −10 %; desktop fast walk: scale-0.5 −50 %\.\n/,
    );
    assert.match(
      text,
      /\n\*\*Soak\*\*: phone, after 120 s of turning: median 20\.0 ms → 22\.0 ms \(\+10 %\), p95 40\.0 ms → 44\.0 ms \(\+10 %\)\.\n/,
    );
    assert.doesNotMatch(text, /### What|### Soak|grading-off/);
    assert.match(text, /the artifact `benchmark` of this run\.\n$/);
  });

  it('has the shadows and geometry table: the new columns, n/a for a missing value, runs that disagree', () => {
    const runs = fastRuns([10, 10, 10]);
    runs.forEach((r, i) =>
      Object.assign(
        r.kept.runs[0],
        counted({ overdraw: 1.5 + i * 0.25, lateLinks: i ? [] : ['MeshPhysicalMaterial'] }),
      ),
    );
    const text = summary(aggregate([job('d', 'desktop', FAST, runs)]), { budgets: BUDGETS });
    const rows = tableOf(text, 'Shadows and geometry');
    assert.equal(
      rows[0],
      '| desktop | fast-first | 150 | 90,000 | 60 | 40,000 | 2 | 30 | 20,000 | 1.50× to 2.00×, the runs disagree | 0 to 1, the runs disagree: MeshPhysicalMaterial |',
    );
    assert.equal(
      rows[1],
      '| desktop | fast-house | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |',
    );
    assert.equal(rows.length, 3);
    assert.deepEqual(tableOf(text, 'Triangles by group').slice(0, 2), [
      '| desktop | fast-first | 50,000 | 20,000 | 8,000 | 6,000 | 4,000 | 0 | 2,000 |',
      '| desktop | fast-house | n/a | n/a | n/a | n/a | n/a | n/a | n/a |',
    ]);
    assert.match(
      text,
      /\| Device \| Scene \| shell \| furniture \| openings \| outdoors \| models \| tufts \| other \|/,
    );
  });

  it('marks a change of the new counts against a baseline that has them, none against one without', () => {
    const measured = (calls) =>
      fastRuns([10, 10, 10]).map((r) => {
        Object.assign(r.kept.runs[0], counted());
        r.kept.runs[0].view.drawCalls = calls;
        return r;
      });
    const now = aggregate([job('d', 'desktop', FAST, measured(140))]);
    const against = (runs) =>
      tableOf(
        summary(now, { baseline: aggregate([job('d', 'desktop', FAST, runs)]), budgets: BUDGETS }),
        'Shadows and geometry',
      )[0];
    assert.match(
      against(measured(150)),
      /^\| desktop \| fast-first \| 140 \(−10\) \| 90,000 \(±0\) \|/,
    );
    assert.match(against(fastRuns([10, 10, 10])), /^\| desktop \| fast-first \| 140 \| 90,000 \|/);
  });

  it('names the runs that miss a scene and the jobs with errors', () => {
    const runs = fastRuns([10, 10, 10]);
    runs[0].kept.runs.pop();
    const broken = { ...job('desktop-fast', 'desktop', FAST, runs), errors: ['page error: boom'] };
    const text = summary(aggregate([broken]), { budgets: BUDGETS });
    assert.match(text, /Runs without the scene: desktop fast-walk \(1\)\./);
    assert.match(text, /Errors: desktop-fast 1\./);
  });
});

describe('the budgets', () => {
  it("are perfReport.ts's BUDGETS, read from their module", async () => {
    const budgets = await loadBudgets();
    assert.equal(typeof budgets.drawCalls.whole.desktop, 'number');
    assert.equal(typeof budgets.trianglesWhole, 'number');
    assert.equal(typeof budgets.shadowLights.phone, 'number');
  });
});

describe('the CLI', () => {
  it('needs --jobs, --out, --commit and --branch', () => {
    assert.throws(() => parseCli(['--jobs', 'x']), /--out, --commit, --branch missing/);
    assert.deepEqual(parseCli(['--help']), { help: true });
    assert.deepEqual(
      parseCli([
        '--jobs',
        'j',
        '--out',
        'o',
        '--commit',
        'c',
        '--branch',
        'b',
        '--baseline-run',
        '7',
      ]),
      { jobs: 'j', baseline: undefined, out: 'o', commit: 'c', branch: 'b', baselineRun: '7' },
    );
  });

  it('writes benchmark.json and summary.md from the jobs under a directory', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'benchmark-summary-'));
    mkdirSync(join(dir, 'jobs', 'desktop-fast'), { recursive: true });
    writeFileSync(join(dir, 'jobs', 'desktop-fast', 'job.json'), JSON.stringify(desktopJob()));
    writeFileSync(join(dir, 'jobs', 'desktop-fast', 'run-1.json'), '{}');
    const out = join(dir, 'out');
    await main(
      [
        '--jobs',
        join(dir, 'jobs'),
        '--out',
        out,
        '--commit',
        'feedbeef00',
        '--branch',
        'x',
        '--baseline',
        join(dir, 'none.json'),
      ],
      { GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '9' },
    );
    const benchmark = JSON.parse(readFileSync(join(out, 'benchmark.json'), 'utf8'));
    assert.equal(benchmark.v, 1);
    assert.equal(benchmark.commit, 'feedbeef00');
    assert.equal(benchmark.scenes.length, 3);
    const text = readFileSync(join(out, 'summary.md'), 'utf8');
    assert.match(text, /no baseline/);
    assert.match(text, /\[this run\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/9\)/);
    assert.equal(benchmark.comparison, undefined);
    assert.doesNotMatch(text, /Before → after/);
  });

  it('adds the comparison on the same runner of a job with a base.json', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'benchmark-summary-'));
    mkdirSync(join(dir, 'jobs', 'desktop-fast'), { recursive: true });
    writeFileSync(join(dir, 'jobs', 'desktop-fast', 'job.json'), JSON.stringify(desktopJob()));
    writeFileSync(
      join(dir, 'jobs', 'desktop-fast', 'base.json'),
      JSON.stringify(job('desktop-fast', 'desktop', FAST, fastRuns([20, 20, 20]))),
    );
    const out = join(dir, 'out');
    await main([
      '--jobs',
      join(dir, 'jobs'),
      '--out',
      out,
      '--commit',
      'feedbeef00',
      '--branch',
      'x',
    ]);
    const benchmark = JSON.parse(readFileSync(join(out, 'benchmark.json'), 'utf8'));
    assert.equal(benchmark.scenes.length, 3);
    assert.deepEqual(
      benchmark.comparison.map((cell) => [cell.scene, cell.pairs, cell.ratio.time.value]),
      [
        ['fast-first', 3, 0.5],
        ['fast-house', 3, 0.5],
        ['fast-walk', 3, 0.5],
      ],
    );
    const text = readFileSync(join(out, 'summary.md'), 'utf8');
    assert.match(text, /\n### Before → after on the same runner\n/);
    assert.match(
      text,
      /\| desktop \| fast-first \| median \| 20\.0 ms \| 10\.0 ms \| 0\.500 \(0\.500–0\.500\) \|/,
    );
  });
});

function desktopJob() {
  return job('desktop-fast', 'desktop', FAST, fastRuns([10, 10, 10]));
}
