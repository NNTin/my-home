import { z } from 'zod';
import { Dimension, Id, LevelId, PositiveDimension } from './dimensions';
import { FinishUse, Name } from './finish-use';

export const Pillar = z
  .strictObject({
    id: Id,
    name: Name,
    levelId: LevelId,
    apartmentId: Id.optional(),
    x: Dimension,
    z: Dimension,
    width: PositiveDimension,
    depth: PositiveDimension,
    finish: FinishUse.optional(),
  })
  .meta({ id: 'Pillar' });
export type Pillar = z.infer<typeof Pillar>;

export function checkPillars(
  pillars: readonly Pillar[] | undefined,
  known: { levels: ReadonlySet<string>; apartments: ReadonlyMap<string, unknown> },
  issue: (path: (string | number)[], message: string) => void,
) {
  pillars?.forEach((p, i) => {
    if (!known.levels.has(p.levelId))
      issue(['pillars', i, 'levelId'], `Unknown level "${p.levelId}"`);
    if (p.apartmentId !== undefined && !known.apartments.has(p.apartmentId)) {
      issue(['pillars', i, 'apartmentId'], `Unknown apartment "${p.apartmentId}"`);
    }
  });
}
