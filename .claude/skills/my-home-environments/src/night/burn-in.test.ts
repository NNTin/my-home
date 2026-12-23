import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHECKS } from '../checks/decide';
import { NightlyBudgets } from '../checks/nightly';
import { NIGHT_SCRIPTS } from '../commands/night-lane';
import { AGAINST_BASELINE, SHOT_AGAINST_SHOT } from '../visual-diff/baseline';
import {
  applyBurnIn,
  BURN_IN_FILE,
  type BurnInConfig,
  burnInConfig,
  type BurnInEntry,
  type BurnInState,
  epochOf,
  type Judged,
  outcomeOf,
  type Outcome,
  standingWord,
  step,
} from './burn-in';

const BASELINE: BurnInEntry = {
  check: 'visual-diff: against the baseline',
  lane: 'visual-diff',
  part: AGAINST_BASELINE,
  why: 'new',
  entered: '2026-12-22',
  by: '#714',
};
const CATALOG: BurnInEntry = {
  check: 'catalog',
  lane: 'catalog',
  why: 'own-bug',
  entered: '2026-12-24',
  by: '#730',
  cause: 'the click raced the list',
  issue: 'https://github.com/o/r/issues/731',
};
const FIXED: BurnInEntry = { ...CATALOG, fixed: '#732' };

const row = (lane: string, result: string, parts?: string[]): Judged => ({
  lane,
  result,
  ...(parts && { parts }),
});
const SHARDS = ['1/4', '2/4', '3/4', '4/4'].map((shard) => `checks (visual-diff ${shard})`);
const green = SHARDS.map((lane) => row(lane, 'pass'));
const withShard = (result: string, parts?: string[]) => [
  row(SHARDS[0] ?? '', result, parts),
  ...green.slice(1),
];

const config = (...entries: BurnInEntry[]): BurnInConfig => ({ nights: 5, entries, refused: [] });
const reported = (one: Judged, checks: readonly string[]) => ({
  ...one,
  result: 'reported',
  checks,
});

function nights(entry: BurnInEntry, outcomes: readonly (Outcome | 'not-counted')[]) {
  let state: BurnInState | undefined;
  for (const outcome of outcomes)
    state = step(
      entry,
      state,
      outcome === 'not-counted' ? 'clean' : outcome,
      outcome !== 'not-counted',
      5,
    );
  return state;
}

describe('the burn-in list', () => {
  it('reads a new, a rewritten and an own-bug entry', () => {
    const read = burnInConfig({ _about: 'x', nights: 5, checks: [BASELINE, CATALOG, FIXED] });
    expect(read?.nights).toBe(5);
    expect(read?.entries).toEqual([BASELINE, CATALOG]);
    expect(read?.refused).toEqual(["'catalog': named twice"]);
  });

  it('refuses an own-bug entry without a cause or without an issue, and keeps the others', () => {
    const noCause = { ...CATALOG, cause: undefined };
    const noIssue = { ...CATALOG, issue: undefined };
    const read = burnInConfig({
      nights: 5,
      checks: [noCause, { ...noIssue, check: 'catalog 2' }, BASELINE],
    });
    expect(read?.entries).toEqual([BASELINE]);
    expect(read?.refused).toEqual([
      "'catalog': a check back in burn-in for its own bug needs a cause and an issue",
      "'catalog 2': a check back in burn-in for its own bug needs a cause and an issue",
    ]);
  });

  it('refuses an issue that is no issue’s address, a day that is none, an unknown key and a fix on a new check', () => {
    const refused = (entry: unknown) =>
      burnInConfig({ nights: 5, checks: [entry] })?.refused.length;
    expect(refused({ ...CATALOG, issue: '#731' })).toBe(1);
    expect(refused({ ...BASELINE, entered: '22 Dec' })).toBe(1);
    expect(refused({ ...BASELINE, until: '2027-01-01' })).toBe(1);
    expect(refused({ ...BASELINE, fixed: '#1' })).toBe(1);
    expect(refused('visual-diff')).toBe(1);
    expect(refused(BASELINE)).toBe(0);
  });

  it('is no list without its nights or its checks', () => {
    expect(burnInConfig({ checks: [] })).toBeNull();
    expect(burnInConfig({ nights: 0, checks: [] })).toBeNull();
    expect(burnInConfig(null)).toBeNull();
  });
});

describe('what a night says of a check in burn-in', () => {
  it('is clean when every shard of its lane passed', () => {
    expect(outcomeOf(BASELINE, green)).toBe('clean');
  });

  it('is an alarm when a shard failed on its part, alone or beside another', () => {
    expect(outcomeOf(BASELINE, withShard('fail', [AGAINST_BASELINE]))).toBe('alarm');
    expect(outcomeOf(BASELINE, withShard('fail', [SHOT_AGAINST_SHOT, AGAINST_BASELINE]))).toBe(
      'alarm',
    );
  });

  it('is not judged when its lane failed on another part, was not counted, did not run or is not there', () => {
    expect(outcomeOf(BASELINE, withShard('fail', [SHOT_AGAINST_SHOT]))).toBe('not-judged');
    expect(outcomeOf(BASELINE, withShard('fail', []))).toBe('not-judged');
    expect(outcomeOf(BASELINE, withShard('fail'))).toBe('not-judged');
    expect(outcomeOf(BASELINE, withShard('not-counted'))).toBe('not-judged');
    expect(outcomeOf(BASELINE, [row('properties', 'pass')])).toBe('not-judged');
    expect(outcomeOf(BASELINE, [])).toBe('not-judged');
  });

  it('a whole lane is an alarm on any failure of its own, and never on a job that did not run to it', () => {
    expect(outcomeOf(CATALOG, [row('checks (catalog 1/2)', 'fail', [])])).toBe('alarm');
    expect(outcomeOf(CATALOG, [row('checks (catalog 1/2)', 'fail')])).toBe('not-judged');
  });
});

describe('counting the nights', () => {
  it('counts every clean counted night, and gates at the fifth', () => {
    expect(nights(BASELINE, ['clean'])).toMatchObject({ nights: 1, gates: false });
    expect(nights(BASELINE, ['clean', 'clean', 'clean', 'clean'])).toMatchObject({
      nights: 4,
      gates: false,
    });
    expect(nights(BASELINE, ['clean', 'clean', 'clean', 'clean', 'clean'])).toEqual({
      check: BASELINE.check,
      epoch: 'new 2026-12-22',
      nights: 5,
      gates: true,
    });
  });

  it('a night that was not counted, or did not judge the check, neither counts nor starts again', () => {
    expect(
      nights(BASELINE, ['clean', 'not-counted', 'clean', 'not-judged', 'clean']),
    ).toMatchObject({ nights: 3, gates: false });
  });

  it('an alarm starts the count again, so the five nights are in a row', () => {
    expect(nights(BASELINE, ['clean', 'clean', 'clean', 'clean', 'alarm', 'clean'])).toMatchObject({
      nights: 1,
      gates: false,
    });
    expect(nights(BASELINE, ['alarm', 'clean', 'clean', 'clean', 'clean', 'clean'])).toMatchObject({
      nights: 5,
      gates: true,
    });
  });

  it('once it gates it stays gating, whatever the nights after say', () => {
    const five: Outcome[] = ['clean', 'clean', 'clean', 'clean', 'clean'];
    expect(nights(BASELINE, [...five, 'alarm', 'not-judged', 'clean'])).toMatchObject({
      nights: 5,
      gates: true,
    });
  });

  it('a check back for its own bug counts nothing until its entry names the fix', () => {
    expect(nights(CATALOG, ['clean', 'clean', 'clean', 'clean', 'clean', 'clean'])).toMatchObject({
      nights: 0,
      gates: false,
    });
  });

  it('naming the fix starts five new nights, also for a check that gated before', () => {
    const gated: BurnInState = {
      check: 'catalog',
      epoch: epochOf(CATALOG),
      nights: 5,
      gates: true,
    };
    expect(step(FIXED, gated, 'clean', true, 5)).toEqual({
      check: 'catalog',
      epoch: 'own-bug 2026-12-24, fixed by #732',
      nights: 1,
      gates: false,
    });
    const waited: BurnInState = { ...gated, nights: 0, gates: false };
    expect(step(FIXED, waited, 'alarm', true, 5)).toMatchObject({ nights: 0, gates: false });
  });

  it('a gating check whose entry turns to its own bug, on the same day, gates no more', () => {
    const gated: BurnInState = {
      check: 'catalog',
      epoch: 'new 2026-12-24',
      nights: 5,
      gates: true,
    };
    expect(step(CATALOG, gated, 'alarm', true, 5)).toMatchObject({ nights: 0, gates: false });
  });

  it('a new entry for a check that gated under an older one starts again', () => {
    const gated: BurnInState = {
      check: BASELINE.check,
      epoch: 'new 2026-12-22',
      nights: 5,
      gates: true,
    };
    const again = { ...BASELINE, why: 'rewritten' as const, entered: '2027-01-10' };
    expect(step(again, gated, 'alarm', true, 5)).toMatchObject({ nights: 0, gates: false });
  });
});

describe('the lanes of a night with checks in burn-in', () => {
  const state = (count: number, entry = BASELINE): BurnInState[] => [
    { check: entry.check, epoch: epochOf(entry), nights: count, gates: count >= 5 },
  ];
  const apply = (rows: Judged[], before: BurnInState[], counted = true, ...more: BurnInEntry[]) =>
    applyBurnIn(rows, config(BASELINE, ...more), before, counted, reported);

  it('a lane that failed on its burn-in check alone is reported, and the check starts again', () => {
    const { rows, standings } = apply(withShard('fail', [AGAINST_BASELINE]), state(3));
    expect(rows[0]).toMatchObject({ result: 'reported', checks: [BASELINE.check] });
    expect(rows.slice(1).every(({ result }) => result === 'pass')).toBe(true);
    expect(standings[0]).toMatchObject({ nights: 0, of: 5, gates: false, tonight: 'reported' });
    expect(standingWord(standings[0] as never)).toBe('reported, burn-in (0/5)');
  });

  it('a lane that also failed on a gating part fails as before, and the alarm still counts', () => {
    const { rows, standings } = apply(
      withShard('fail', [SHOT_AGAINST_SHOT, AGAINST_BASELINE]),
      state(3),
    );
    expect(rows[0]?.result).toBe('fail');
    expect(standings[0]).toMatchObject({ nights: 0, tonight: 'reported' });
  });

  it('a lane that failed without naming a part, or on another part, fails and leaves the count', () => {
    for (const parts of [[], [SHOT_AGAINST_SHOT], undefined]) {
      const { rows, standings } = apply(withShard('fail', parts), state(3));
      expect(rows[0]?.result).toBe('fail');
      expect(standings[0]).toMatchObject({ nights: 3, tonight: 'not-judged' });
    }
  });

  it('a clean counted night adds one; a night not counted adds none', () => {
    expect(apply(green, state(3)).standings[0]).toMatchObject({ nights: 4, tonight: 'clean' });
    expect(standingWord(apply(green, state(3)).standings[0] as never)).toBe('burn-in (4/5)');
    expect(apply(green, state(3), false).standings[0]).toMatchObject({
      nights: 3,
      tonight: 'not-judged',
    });
    expect(apply(green, []).standings[0]).toMatchObject({ nights: 1 });
  });

  it('the fifth night says it gates from the next on; after it, its failure fails the night', () => {
    const fifth = apply(green, state(4)).standings[0];
    expect(fifth).toMatchObject({ nights: 5, gates: true, tonight: 'clean' });
    expect(fifth?.cause).toContain('it gates from the next night on');
    const { rows, standings } = apply(withShard('fail', [AGAINST_BASELINE]), state(5));
    expect(rows[0]?.result).toBe('fail');
    expect(standings[0]).toMatchObject({ nights: 5, gates: true, tonight: 'gates' });
    expect(standings[0]?.cause).toContain(`remove its entry from scripts/${BURN_IN_FILE}`);
    expect(standingWord(standings[0] as never)).toBe('gates (5/5)');
  });

  it('a whole lane back for its own bug is reported with its issue, and waits for the fix', () => {
    const rows = [row('checks (catalog 1/2)', 'fail', []), row('checks (catalog 2/2)', 'pass')];
    const waiting = apply(rows, [], true, CATALOG);
    expect(waiting.rows[0]).toMatchObject({ result: 'reported', checks: ['catalog'] });
    expect(waiting.standings[1]).toMatchObject({
      nights: 0,
      tonight: 'reported',
      issue: '[#731](https://github.com/o/r/issues/731)',
    });
    const clean = apply([row('checks (catalog 1/2)', 'pass')], [], true, CATALOG).standings[1];
    expect(clean).toMatchObject({ nights: 0, tonight: 'waiting' });
    expect(clean?.cause).toContain('the click raced the list');
    expect(
      apply([row('checks (catalog 1/2)', 'pass')], [], true, FIXED).standings[1],
    ).toMatchObject({ nights: 1, tonight: 'clean' });
  });

  it('a lane whose job was cancelled, skipped or never finished is never reported', () => {
    const { rows } = apply([row('checks (catalog 1/2)', 'fail')], [], true, CATALOG);
    expect(rows[0]?.result).toBe('fail');
  });

  it('without an entry, nothing is reported', () => {
    const rows = withShard('fail', [AGAINST_BASELINE]);
    expect(applyBurnIn(rows, config(), [], true, reported)).toEqual({ rows, standings: [] });
  });
});

describe('the list in scripts', () => {
  const read = (name: string) =>
    JSON.parse(readFileSync(path.join(NIGHT_SCRIPTS, name), 'utf8')) as unknown;
  const list = burnInConfig(read(BURN_IN_FILE));
  const budgets = NightlyBudgets.parse(read('nightly-budgets.json'));
  const timed = [...Object.keys(budgets.absolute), ...budgets.relative];

  it('is read whole, and promotes after 5 nights', () => {
    expect(list?.refused).toEqual([]);
    expect(list?.nights).toBe(5);
  });

  it('names lanes of the nightly, and parts those lanes name', () => {
    const lanes = [...CHECKS, 'perf-timed', 'properties', 'staging'];
    for (const entry of list?.entries ?? []) {
      expect(lanes.includes(entry.lane) || entry.lane.startsWith('mutation (')).toBe(true);
      if (entry.lane === 'visual-diff')
        expect([AGAINST_BASELINE, SHOT_AGAINST_SHOT, undefined]).toContain(entry.part);
      else if (entry.lane === 'perf-timed') expect([...timed, undefined]).toContain(entry.part);
      else expect(entry.part).toBeUndefined();
    }
  });

  it('holds what stays strict only for its own bug, with a cause and an issue', () => {
    const strict = ({ lane, part }: BurnInEntry) =>
      ['perf', 'live', 'catalog'].includes(lane) ||
      lane.startsWith('mutation (') ||
      (lane === 'visual-diff' && part !== AGAINST_BASELINE) ||
      (lane === 'perf-timed' && part !== 'on a desktop: from a written pose to the roster');
    for (const entry of list?.entries ?? [])
      if (strict(entry)) expect(entry).toMatchObject({ why: 'own-bug' });
  });
});
