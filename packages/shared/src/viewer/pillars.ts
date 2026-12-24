import { z } from 'zod';
import { type Dimension, Id, type LevelId, Name, type Pillar } from '../model/home-model';
import { ViewerFinish } from './finish';

const Metres = z.number();

export const ViewerPillar = z.strictObject({
  id: Id,
  name: Name,
  apartmentId: Id.optional(),
  x: Metres,
  z: Metres,
  width: Metres.positive(),
  depth: Metres.positive(),
  finish: ViewerFinish.optional(),
});
export type ViewerPillar = z.infer<typeof ViewerPillar>;

export const viewerPillars = (
  pillars: readonly Pillar[] | undefined,
  levelId: string,
): ViewerPillar[] =>
  (pillars ?? [])
    .filter((p) => p.levelId === levelId)
    .map((p) => ({
      id: p.id,
      name: p.name,
      ...(p.apartmentId !== undefined && { apartmentId: p.apartmentId }),
      x: p.x.value,
      z: p.z.value,
      width: p.width.value,
      depth: p.depth.value,
      ...(p.finish && {
        finish: {
          finish: p.finish.finish,
          ...(p.finish.tint !== undefined && { tint: p.finish.tint }),
        },
      }),
    }));

export const modelPillars = (
  pillars: readonly ViewerPillar[],
  levelId: LevelId,
  source: Dimension['source'],
): Pillar[] =>
  pillars.map((p) => {
    const dimension = (value: number): Dimension => ({ value, source });
    return {
      id: p.id,
      name: p.name,
      levelId,
      ...(p.apartmentId !== undefined && { apartmentId: p.apartmentId }),
      x: dimension(p.x),
      z: dimension(p.z),
      width: dimension(p.width),
      depth: dimension(p.depth),
      ...(p.finish && { finish: { ...p.finish, source } }),
    };
  });
