import { type HomeModel, type Point, type Wall, WallId } from './home-model';

export function pillarWalls(model: Pick<HomeModel, 'levels' | 'pillars'>): Wall[] {
  return (model.pillars ?? []).flatMap((p): Wall[] => {
    const level = model.levels.find((l) => l.id === p.levelId);
    if (!level) return [];
    const end = (z: number): Point => ({ x: p.x, z: { value: z, source: p.z.source } });
    return [
      {
        id: WallId.parse(p.id),
        levelId: p.levelId,
        ...(p.apartmentId !== undefined && { apartmentId: p.apartmentId }),
        kind: 'interior',
        start: end(p.z.value - p.depth.value / 2),
        end: end(p.z.value + p.depth.value / 2),
        thickness: p.width,
        height: level.height,
      },
    ];
  });
}

export const solidWalls = (model: Pick<HomeModel, 'levels' | 'walls' | 'pillars'>): Wall[] => [
  ...model.walls,
  ...pillarWalls(model),
];
