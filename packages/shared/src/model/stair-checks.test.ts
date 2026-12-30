import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { HomeModel } from './home-model';
import { formatIssues } from './issues';

type HomeInput = z.input<typeof HomeModel>;
const realHome = () =>
  structuredClone(
    JSON.parse(readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8')),
  ) as HomeInput;

const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('expected a value');
  return value;
};

describe('a stair that counts its risers', () => {
  it('passes for the stair hall: thirteen risers, eight and five', () => {
    const home = realHome();
    expect(must(home.stairs?.[0]).riserCount?.value).toBe(13);
    expect(HomeModel.safeParse(home).success).toBe(true);
  });

  it('rejects a count the flights cannot take or that gives risers outside 0.14 to 0.20', () => {
    const home = realHome();
    const stairs = must(home.stairs);
    const stair = must(stairs[0]);
    const count = (id: string, value: number) => ({
      ...structuredClone(stair),
      id,
      riserCount: { value, source: 'mock' as const },
    });
    const at = stairs.length;
    stairs.push(count('steep', 12), count('shallow', 19), count('cramped', 3));
    const result = HomeModel.safeParse(home);
    expect(result.success).toBe(false);
    expect(result.error && formatIssues(result.error)).toEqual([
      {
        path: `stairs[${at}].riserCount`,
        message: 'Stair "steep" has risers of 0.217 m, outside 0.14 to 0.2',
      },
      {
        path: `stairs[${at + 1}].riserCount`,
        message: 'Stair "shallow" has risers of 0.137 m, outside 0.14 to 0.2',
      },
      {
        path: `stairs[${at + 2}].riserCount`,
        message: 'Stair "cramped" cannot climb in 3 risers: its flights and landings take 4',
      },
    ]);
  });
});
