import { z } from 'zod';

export const NightlyBudgets = z.object({
  reference: z.string().min(1),
  tolerance: z.number().positive(),
  recordNights: z.number().int().nonnegative(),
  absolute: z.record(z.string(), z.number().positive()),
  relative: z.array(z.string()),
});
export type NightlyBudgets = z.infer<typeof NightlyBudgets>;

export const NightRecord = z.object({
  night: z.string(),
  commit: z.string(),
  reference: z.number().positive(),
  relative: z.record(z.string(), z.number()),
});
export type NightRecord = z.infer<typeof NightRecord>;

export interface Timed {
  readonly name: string;
  readonly ms: number | null;
}

export function timedOf(log: string): Timed[] {
  return log.split('\n').flatMap((line) => {
    if (!line.startsWith('timed  ')) return [];
    const [name = '', median = ''] = line.slice('timed  '.length).split('\t');
    const ms = /^(\d+(?:\.\d+)?) ms$/.exec(median.trim());
    return [{ name, ms: ms ? Number(ms[1]) : null }];
  });
}

export interface Verdict {
  readonly name: string;
  readonly measured: string;
  readonly against: string;
  readonly result: 'ok' | 'FAIL' | 'recording';
}

const middle = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[half] ?? 0)
    : ((sorted[half - 1] ?? 0) + (sorted[half] ?? 0)) / 2;
};

const ms = (value: number | null) => (value === null ? 'never' : `${Math.round(value)} ms`);

export function judge(
  timed: readonly Timed[],
  budgets: NightlyBudgets,
  history: readonly NightRecord[],
): { verdicts: Verdict[]; relative: Record<string, number>; reference: number | null } {
  const reference = timed.find(({ name }) => name === budgets.reference)?.ms ?? null;
  const nights = [...history].sort((a, b) => a.night.localeCompare(b.night));
  const relative: Record<string, number> = {};
  const verdicts = timed.flatMap(({ name, ms: value }): Verdict[] => {
    if (name === budgets.reference) return [];
    const absolute = budgets.absolute[name];
    if (absolute !== undefined)
      return [
        {
          name,
          measured: ms(value),
          against: `≤ ${absolute} ms`,
          result: value !== null && value <= absolute ? 'ok' : 'FAIL',
        },
      ];
    if (!budgets.relative.includes(name))
      return [
        {
          name,
          measured: ms(value),
          against: 'none: add it to nightly-budgets.json',
          result: 'FAIL',
        },
      ];
    if (value === null || reference === null)
      return [{ name, measured: ms(value), against: 'the reference scene', result: 'FAIL' }];
    const scaled = value / reference;
    relative[name] = scaled;
    const before = nights
      .map((night) => night.relative[name])
      .filter((one): one is number => one !== undefined)
      .slice(-budgets.recordNights);
    const measured = `${ms(value)}, ${scaled.toFixed(2)}× the reference`;
    if (before.length < budgets.recordNights || !before.length)
      return [
        {
          name,
          measured,
          against: `recorded, ${before.length} of ${budgets.recordNights} green nights before`,
          result: 'recording',
        },
      ];
    const usual = middle(before);
    return [
      {
        name,
        measured,
        against: `≤ ${budgets.tolerance} × ${usual.toFixed(2)}, the median of ${before.length} green nights`,
        result: scaled <= budgets.tolerance * usual ? 'ok' : 'FAIL',
      },
    ];
  });
  return { verdicts, relative, reference };
}

export function failedLane(
  lane: string,
  failed: readonly Verdict[],
): { lane: string; result: 'fail'; cause: string; parts: string[] } {
  const [first] = failed;
  const more = failed.length > 1 ? `, and ${failed.length - 1} more: see its job` : '';
  return {
    lane,
    result: 'fail',
    cause: first ? `${first.name}: ${first.measured}, against ${first.against}${more}` : '',
    parts: failed.map(({ name }) => name),
  };
}

export function verdictTable(verdicts: readonly Verdict[]): string {
  if (!verdicts.length) return 'No timed value.\n';
  return [
    '| Timed | Measured | Against | Result |',
    '| --- | --- | --- | --- |',
    ...verdicts.map(
      ({ name, measured, against, result }) =>
        `| ${name} | ${measured} | ${against} | ${result === 'FAIL' ? '**FAIL**' : result} |`,
    ),
    '',
  ].join('\n');
}
