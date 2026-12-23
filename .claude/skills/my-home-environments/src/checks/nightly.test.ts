import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { nightlyTimed } from '../commands/nightly-timed';
import { SCRIPTS } from '../commands/screenshot';
import { EXIT, execute } from '../exit';
import { captureIo } from '../testing';
import { failedLane, judge, NightlyBudgets, NightRecord, timedOf, verdictTable } from './nightly';

const budgets: NightlyBudgets = {
  reference: 'reference: one frame',
  tolerance: 1.5,
  recordNights: 3,
  absolute: { 'live: a write': 500 },
  relative: ['on a phone: an input to a settled view'],
};

const INPUT = 'on a phone: an input to a settled view';
const night = (day: number, scaled: number): NightRecord => ({
  night: `2026-12-${String(day).padStart(2, '0')}T02:00:00Z`,
  commit: 'abc',
  reference: 100,
  relative: { [INPUT]: scaled },
});

describe('the timed budgets of the night', () => {
  it('reads the median of each timed line, and never as no value', () => {
    expect(
      timedOf(
        'ok    a\ntimed  live: a write\t120 ms\t118 120 130\ntimed  live: gone\tnever\tnever\n',
      ),
    ).toEqual([
      { name: 'live: a write', ms: 120 },
      { name: 'live: gone', ms: null },
    ]);
  });

  it('holds an absolute value to its milliseconds and fails one that never came or has no budget', () => {
    const { verdicts } = judge(
      [
        { name: 'live: a write', ms: 518 },
        { name: 'live: something new', ms: 10 },
      ],
      budgets,
      [],
    );
    expect(verdicts.map(({ result }) => result)).toEqual(['FAIL', 'FAIL']);
    expect(verdicts[1]?.against).toContain('add it to nightly-budgets.json');
    expect(judge([{ name: 'live: a write', ms: null }], budgets, []).verdicts[0]?.result).toBe(
      'FAIL',
    );
  });

  it("budgets leaving Walk by when B's stream said gone, never by B's marker", () => {
    const real = NightlyBudgets.parse(
      JSON.parse(readFileSync(path.join(SCRIPTS, 'nightly-budgets.json'), 'utf8')),
    );
    const GONE = "live: leaving Walk to B's stream saying gone";
    const night = (check: string, gone: string) =>
      judge(timedOf(`${check}\ntimed  ${GONE}\t${gone}\t${gone}\n`), real, []).verdicts;
    const markerLate = night(
      "ok    leaving Walk removes A's marker: gone on time, marker late: B's marker gone 1816 ms after the click",
      '300 ms',
    );
    expect(markerLate).toEqual([expect.objectContaining({ name: GONE, result: 'ok' })]);
    expect(night("FAIL  leaving Walk removes A's marker: gone late", '1816 ms')[0]?.result).toBe(
      'FAIL',
    );
    expect(night("FAIL  leaving Walk removes A's marker: gone late", 'never')[0]?.result).toBe(
      'FAIL',
    );
  });

  it('divides a relative value by the reference and only records it before enough green nights', () => {
    const timed = [
      { name: 'reference: one frame', ms: 200 },
      { name: INPUT, ms: 3000 },
    ];
    const first = judge(timed, budgets, [night(1, 10), night(2, 10)]);
    expect(first.relative).toEqual({ [INPUT]: 15 });
    expect(first.reference).toBe(200);
    expect(first.verdicts[0]).toMatchObject({
      result: 'recording',
      against: 'recorded, 2 of 3 green nights before',
    });
  });

  it('fails a relative value beyond the tolerance of the trailing median, once the nights are there', () => {
    const nights = [night(1, 9), night(2, 10), night(3, 11), night(4, 10)];
    const at = (ms: number) =>
      judge(
        [
          { name: 'reference: one frame', ms: 100 },
          { name: INPUT, ms },
        ],
        budgets,
        nights,
      ).verdicts[0];
    expect(at(1500)?.result).toBe('ok');
    expect(at(1600)).toMatchObject({
      result: 'FAIL',
      against: '≤ 1.5 × 10.00, the median of 3 green nights',
    });
    expect(judge([{ name: INPUT, ms: 1000 }], budgets, nights).verdicts[0]?.against).toBe(
      'the reference scene',
    );
  });

  it('tables the verdicts with a failure in bold', () => {
    expect(
      verdictTable([
        { name: 'live: a write', measured: '518 ms', against: '≤ 500 ms', result: 'FAIL' },
      ]),
    ).toBe(
      '| Timed | Measured | Against | Result |\n| --- | --- | --- | --- |\n| live: a write | 518 ms | ≤ 500 ms | **FAIL** |\n',
    );
  });

  it('nightly-timed.sh judges the logs by the budgets file, reads the history and writes the record', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'nightly-timed-'));
    const log = path.join(dir, 'perf.log');
    writeFileSync(
      log,
      'timed  reference: a fixed WebGL scene, one frame\t40 ms\t40 41 39\ntimed  on a phone: from an input to a settled view\t28000 ms\t28000\ntimed  on a desktop: from a written pose to the roster\t120 ms\t120\n',
    );
    mkdirSync(path.join(dir, 'history', 'night-1'), { recursive: true });
    writeFileSync(
      path.join(dir, 'history', 'night-1', 'timed.json'),
      JSON.stringify(night(1, 700)),
    );
    const record = path.join(dir, 'record.json');
    const io = captureIo();
    const code = await execute(
      nightlyTimed(SCRIPTS, {}),
      ['--log', log, '--history', path.join(dir, 'history'), '--record', record, '--commit', 'abc'],
      io,
    );
    expect(code).toBe(EXIT.ok);
    expect(io.output()).toContain(
      '| on a desktop: from a written pose to the roster | 120 ms | ≤ 500 ms | ok |',
    );
    expect(io.output()).toContain('recorded, 0 of 14 green nights before');
    const written = NightRecord.parse(JSON.parse(readFileSync(record, 'utf8')));
    expect(written).toMatchObject({
      commit: 'abc',
      reference: 40,
      relative: { 'on a phone: from an input to a settled view': 700 },
    });
    expect((await execute(nightlyTimed(SCRIPTS, {}), [], captureIo())).valueOf()).toBe(EXIT.usage);
  });

  it('nightly-timed.sh --lane writes the failed values as the parts of its lane, and nothing when none failed', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'nightly-timed-'));
    const run = async (roster: number, out: string, ...more: string[]) => {
      const log = path.join(dir, `${out}.log`);
      writeFileSync(
        log,
        `timed  reference: a fixed WebGL scene, one frame\t40 ms\t40\ntimed  on a desktop: from a written pose to the roster\t${roster} ms\t${roster}\ntimed  live: a write through the proxy to the stream\t900 ms\t900\n`,
      );
      const file = path.join(dir, `${out}.json`);
      const code = await execute(
        nightlyTimed(SCRIPTS, {}),
        ['--log', log, ...(more.length ? more : ['--lane', 'perf-timed', '--out', file])],
        captureIo(),
      );
      return { code, file };
    };
    const slow = await run(2100, 'slow');
    expect(slow.code).toBe(EXIT.differs);
    expect(JSON.parse(readFileSync(slow.file, 'utf8'))).toEqual({
      lane: 'perf-timed',
      result: 'fail',
      cause:
        'on a desktop: from a written pose to the roster: 2100 ms, against ≤ 500 ms, and 1 more: see its job',
      parts: [
        'on a desktop: from a written pose to the roster',
        'live: a write through the proxy to the stream',
      ],
    });
    expect((await run(120, 'alone', '--lane', 'perf-timed')).code).toBe(EXIT.usage);
    expect(failedLane('perf-timed', [])).toMatchObject({ parts: [] });
  });

  it("nightly-timed.sh divides the values of each shard's log by the reference of that log", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'nightly-timed-'));
    const phone = path.join(dir, 'perf-phone.log');
    const desktop = path.join(dir, 'perf-desktop.log');
    writeFileSync(
      phone,
      'timed  reference: a fixed WebGL scene, one frame\t40 ms\t40\ntimed  on a phone: from an input to a settled view\t28000 ms\t28000\n',
    );
    writeFileSync(
      desktop,
      'timed  reference: a fixed WebGL scene, one frame\t80 ms\t80\ntimed  on a desktop: from an input to a settled view\t1600 ms\t1600\n',
    );
    const record = path.join(dir, 'record.json');
    const code = await execute(
      nightlyTimed(SCRIPTS, {}),
      ['--log', phone, '--log', desktop, '--record', record],
      captureIo(),
    );
    expect(code).toBe(EXIT.ok);
    const written = NightRecord.parse(JSON.parse(readFileSync(record, 'utf8')));
    expect(written.relative).toEqual({
      'on a phone: from an input to a settled view': 700,
      'on a desktop: from an input to a settled view': 20,
    });
  });
});
