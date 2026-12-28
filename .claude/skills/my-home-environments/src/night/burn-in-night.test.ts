import { describe, expect, it } from 'vitest';
import { EXIT } from '../exit';
import { NightVerdict, type Row, tableOf, verdictOf } from './decide';
import { before, job, NIGHT, notCounted, row, summary, world } from './night-world';

describe('a lane that failed on a check in burn-in only', () => {
  const reported: Row = {
    lane: 'checks (visual-diff 1/4)',
    result: 'reported',
    cause: 'it differs',
    url: null,
    issue: 'none: open one',
    checks: ['visual-diff: against the baseline'],
  };

  it('never fails the night, and the result says that it was reported', () => {
    const night = verdictOf([row('properties', 'pass'), reported], null);
    expect(night.result).toBe('pass');
    expect(night.reason).toBe(
      'No lane failed the night. 1 lane (checks (visual-diff 1/4)) failed on a check in burn-in only: that is reported and fails no night, and is still looked into (docs/ci.md § Burn-in).',
    );
    expect(verdictOf([reported], before('not-counted', true)).result).toBe('pass');
  });

  it('every other failed lane still fails the night, and a not counted one still does not count', () => {
    expect(verdictOf([reported, row('checks (live)', 'fail')], null)).toMatchObject({
      result: 'fail',
      reason: '1 lane (checks (live)) failed. Fix it before new work (docs/ci.md).',
    });
    expect(verdictOf([reported, row('staging', 'not-counted')], null).result).toBe('not-counted');
  });

  it('reads "reported" in the table, with its checks, above a row for each check in burn-in', () => {
    const table = tableOf(
      [reported],
      [
        {
          check: 'visual-diff: against the baseline',
          epoch: 'new 2026-12-22',
          nights: 0,
          gates: false,
          of: 5,
          tonight: 'reported',
          cause: 'failed tonight',
          issue: '',
        },
        {
          check: 'perf-timed: roster',
          epoch: 'rewritten 2026-12-23',
          nights: 2,
          gates: false,
          of: 5,
          tonight: 'clean',
          cause: 'rewritten with #719',
          issue: '[#9](u/9)',
        },
      ],
    );
    expect(table).toContain(
      '| checks (visual-diff 1/4) | reported | it differs (in burn-in: visual-diff: against the baseline) | none: open one |\n',
    );
    expect(table).toContain(
      '| visual-diff: against the baseline | reported, burn-in (0/5) | failed tonight |  |\n',
    );
    expect(table).toContain(
      '| perf-timed: roster | burn-in (2/5) | rewritten with #719 | [#9](u/9) |\n',
    );
  });
});

describe('night.sh summary with a check in burn-in', () => {
  const VISUAL = 'checks (visual-diff 1/4)';
  const ENTRY = {
    check: 'visual-diff: against the baseline',
    lane: 'visual-diff',
    part: 'against the baseline',
    why: 'new',
    entered: '2026-12-22',
    by: '#714',
  };
  const counted = (count: number): NightVerdict => ({
    ...before('pass', false),
    burnIn: [
      {
        check: ENTRY.check,
        epoch: 'new 2026-12-22',
        nights: count,
        gates: count >= 5,
        of: 5,
        tonight: 'clean',
        cause: '',
        issue: '',
      },
    ],
  });
  const night = (given: {
    failed?: string[];
    burnIn?: unknown[];
    branch?: string;
    live?: 'failure';
  }) => {
    const w = world({
      jobs: [
        ...NIGHT.filter(({ name }) => !given.live || name !== 'staging / checks (live)'),
        ...(given.live ? [job('staging / checks (live)', 'failure')] : []),
        job(`staging / ${VISUAL}`, given.failed ? 'failure' : 'success'),
      ],
      burnIn: given.burnIn ?? [ENTRY],
      ...(given.branch && { env: { GITHUB_REF_NAME: given.branch } }),
    });
    if (given.failed)
      w.put('lanes/night-lane-checks-3/night-lane.json', {
        lane: VISUAL,
        result: 'fail',
        cause: 'it differs against the baseline: see its job',
        parts: given.failed,
      });
    return w;
  };
  const standing = (w: ReturnType<typeof world>) =>
    NightVerdict.parse(w.json('night.json')).burnIn?.[0];

  it('a clean night on develop counts one more, shows it and records it for the night after', async () => {
    const w = night({});
    expect((await summary(w, counted(2))).code).toBe(EXIT.ok);
    expect(standing(w)).toMatchObject({ nights: 3, gates: false, tonight: 'clean' });
    expect(w.summary()).toContain(
      '| visual-diff: against the baseline | burn-in (3/5) | new with #714, 2026-12-22 |  |',
    );
  });

  it('with no night before, the count starts at this night', async () => {
    const w = night({});
    await summary(w);
    expect(standing(w)).toMatchObject({ nights: 1 });
  });

  it('its failure is reported: the night passes, and its nights start again', async () => {
    const w = night({ failed: ['against the baseline'] });
    const { code, io } = await summary(w, counted(4));
    expect(code).toBe(EXIT.ok);
    expect(w.json('night.json')).toMatchObject({ result: 'pass', notCounted: false });
    expect(standing(w)).toMatchObject({ nights: 0, gates: false, tonight: 'reported' });
    expect(w.summary()).toContain(
      '| reported | it differs against the baseline: see its job (in burn-in: visual-diff: against the baseline) | none: open one |',
    );
    expect(w.summary()).toContain(
      '| visual-diff: against the baseline | reported, burn-in (0/5) |',
    );
    expect(io.output()).toContain(
      '::notice::The night on develop: pass. No lane failed the night.',
    );
  });

  it('the night still fails on every other failed lane, and on another part of the same lane', async () => {
    const other = night({ failed: ['against the baseline'], live: 'failure' });
    expect((await summary(other, counted(4))).code).toBe(EXIT.error);
    expect(other.summary()).toContain('1 lane (checks (live)) failed.');
    const shots = night({ failed: ['shot against shot', 'against the baseline'] });
    expect((await summary(shots, counted(4))).code).toBe(EXIT.error);
    expect(shots.summary()).toContain(`1 lane (${VISUAL}) failed.`);
  });

  it('after its fifth counted night it gates: the same failure fails the night', async () => {
    const fifth = night({});
    await summary(fifth, counted(4));
    expect(standing(fifth)).toMatchObject({ nights: 5, gates: true });
    const w = night({ failed: ['against the baseline'] });
    expect((await summary(w, NightVerdict.parse(fifth.json('night.json')))).code).toBe(EXIT.error);
    expect(standing(w)).toMatchObject({ nights: 5, gates: true, tonight: 'gates' });
    expect(w.summary()).toContain('| visual-diff: against the baseline | gates (5/5) |');
  });

  it('a night that is not counted, or on a branch, adds no night', async () => {
    const open = night({});
    notCounted(open);
    await summary(open, counted(2));
    expect(standing(open)).toMatchObject({ nights: 2, tonight: 'not-judged' });
    const branch = night({ branch: 'fix/x' });
    await summary(branch, counted(2));
    expect(standing(branch)).toMatchObject({ nights: 2, tonight: 'not-judged' });
  });

  it('an own-bug entry without a cause and an issue is refused and named, and the failure fails', async () => {
    const w = night({
      failed: ['against the baseline'],
      burnIn: [{ ...ENTRY, why: 'own-bug', cause: 'the hash of a font' }],
    });
    expect((await summary(w)).code).toBe(EXIT.error);
    expect(w.summary()).toContain('Entries of the burn-in list that were refused');
    expect(w.summary()).toContain(
      "- 'visual-diff: against the baseline': a check back in burn-in for its own bug needs a cause and an issue",
    );
    expect(w.json('night.json')).not.toHaveProperty('burnIn');
  });

  it('with a cause and an issue it is reported, shows the issue, and counts once the fix is named', async () => {
    const own = {
      ...ENTRY,
      why: 'own-bug',
      cause: 'the hash of a font',
      issue: 'https://github.com/o/r/issues/731',
    };
    const w = night({ failed: ['against the baseline'], burnIn: [own] });
    expect((await summary(w, counted(5))).code).toBe(EXIT.ok);
    expect(w.summary()).toContain(
      '| visual-diff: against the baseline | reported, burn-in (0/5) | back in burn-in for its own bug (the hash of a font): its 5 counted nights start when the entry names the fix (fixed) | [#731](https://github.com/o/r/issues/731) |',
    );
    const waits = night({ burnIn: [own] });
    await summary(waits, NightVerdict.parse(w.json('night.json')));
    expect(standing(waits)).toMatchObject({ nights: 0, tonight: 'waiting' });
    const fixed = night({ burnIn: [{ ...own, fixed: '#732' }] });
    await summary(fixed, NightVerdict.parse(waits.json('night.json')));
    expect(standing(fixed)).toMatchObject({ nights: 1, tonight: 'clean' });
  });
});
