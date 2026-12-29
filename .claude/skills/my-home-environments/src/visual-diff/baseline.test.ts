import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from '../commands/smoke';
import { Baseline, BASELINE_FILE, judgeBaseline, mergedBaseline, PENDING } from './baseline';
import { ALL_TIERS, type Manifest, VIEWS } from './views';

const sha = (c: string) => c.repeat(64);
const BROWSER = 'chromium 159.0.8154.6';

const shot = (views: Record<string, string>, browser = BROWSER): Manifest => ({
  env: 'preview',
  commit: 'abc',
  shotAt: '2026-12-22T12:00:00Z',
  browser,
  views: Object.entries(views).map(([view, sha256]) => ({ view, args: [], sha256 })),
});

const baseline: Baseline = { browser: BROWSER, views: { default: sha('a'), phone: sha('b') } };

describe('a shoot judged against the baseline', () => {
  it('passes when every hash matches', () => {
    const judged = judgeBaseline(baseline, shot({ default: sha('a'), phone: sha('b') }), VIEWS);
    expect(judged.fails).toBe(false);
    expect(judged.table).toMatch(/^\| phone \| matches \| sha256 bbbbbbbbbbbb \|$/m);
    expect(judged.table).not.toContain('The lines to set');
  });

  it('fails on a changed hash, a deterministic regression both shoots agree on, and names the line to set', () => {
    const judged = judgeBaseline(baseline, shot({ default: sha('a'), phone: sha('c') }), VIEWS);
    expect(judged.fails).toBe(true);
    expect(judged.otherBrowser).toBe(false);
    expect(judged.table).toMatch(
      /^\| phone \| CHANGED \| baseline bbbbbbbbbbbb, shot cccccccccccc \|$/m,
    );
    expect(judged.table).toContain(`"phone": "${sha('c')}",`);
    expect(judged.table).not.toContain(`"default": "`);
  });

  it('fails on a view of the pull request without a baseline; reports one only the nightly shoots', () => {
    const missing = judgeBaseline(baseline, shot({ steep: sha('d') }), VIEWS);
    expect(missing.fails).toBe(true);
    expect(missing.table).toMatch(/^\| steep \| NO BASELINE \| shot dddddddddddd \|$/m);
    const twin = judgeBaseline(baseline, shot({ 'steep-beautiful': sha('d') }), VIEWS);
    expect(twin.fails).toBe(false);
    expect(twin.table).toMatch(/^\| steep-beautiful \| not in the baseline \|/m);
  });

  it('reports a pending view without failing, and names no line to set for it', () => {
    const pending: Baseline = { ...baseline, views: { ...baseline.views, steep: PENDING } };
    const judged = judgeBaseline(pending, shot({ default: sha('a'), steep: sha('d') }), VIEWS);
    expect(judged.fails).toBe(false);
    expect(judged.table).toMatch(
      /^\| steep \| pending \| shot dddddddddddd; the bot's baseline pull request sets it \|$/m,
    );
    expect(judged.table).not.toContain('The lines to set');
    const changed = judgeBaseline(pending, shot({ default: sha('c'), steep: sha('d') }), VIEWS);
    expect(changed.fails).toBe(true);
  });

  it('a shoot in another browser is reported once, judges no view and does not fail', () => {
    const judged = judgeBaseline(
      baseline,
      shot({ default: sha('e'), phone: sha('f') }, 'chromium 160.0.1.0'),
      VIEWS,
    );
    expect(judged).toMatchObject({ fails: false, otherBrowser: true });
    expect(judged.table).toContain(
      `it is for ${BROWSER}, this shoot ran chromium 160.0.1.0, so no view is judged`,
    );
    expect(judged.table).not.toContain('| CHANGED |');
    expect(judged.table).toContain('"browser": "chromium 160.0.1.0",');
    expect(judged.table).toContain(`"phone": "${sha('f')}",`);
  });
});

describe('merging shoots into the baseline', () => {
  const every = Object.fromEntries(VIEWS.map((view) => [view, sha('a')]));

  it('refuses two hashes for one view and shoots of two browsers', () => {
    expect(() =>
      mergedBaseline(null, [shot({ ...every }), shot({ phone: sha('b') })], VIEWS),
    ).toThrow('phone has two hashes');
    expect(() => mergedBaseline(null, [shot(every), shot({}, 'chromium 2')], VIEWS)).toThrow(
      'different browsers',
    );
  });

  it('sets a pending view from the shoot, and keeps it pending when no shoot has it', () => {
    const { phone, ...rest } = every;
    const current: Baseline = { browser: BROWSER, views: { ...every, phone: PENDING } };
    expect(mergedBaseline(current, [shot(every)], VIEWS).views.phone).toBe(phone);
    expect(mergedBaseline(current, [shot(rest)], VIEWS).views.phone).toBe(PENDING);
  });

  it('keeps only the views of a pull request', () => {
    const merged = mergedBaseline(null, [shot({ ...every, 'steep-beautiful': sha('c') })], VIEWS);
    expect(Object.keys(merged.views)).toEqual([...VIEWS]);
  });
});

describe(`the committed baseline (${BASELINE_FILE})`, () => {
  const committed = Baseline.parse(
    JSON.parse(readFileSync(path.join(REPO, BASELINE_FILE), 'utf8')),
  );

  it('has a hash or pending for every view of a pull request, in their order, and none for a view that is gone', () => {
    expect(Object.keys(committed.views)).toEqual([...VIEWS]);
    for (const view of Object.keys(committed.views)) expect(ALL_TIERS).toContain(view);
  });

  it('names the browser the hashes were shot in', () => {
    expect(committed.browser).toMatch(/^chromium \d+\.\d+\.\d+\.\d+$/);
  });
});
