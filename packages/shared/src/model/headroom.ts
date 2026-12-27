import { roofOf, type HomeModel } from './home-model';

export const STANDING_HEADROOM = 2.1;

export function headroomAt(
  model: Pick<HomeModel, 'building' | 'levels'>,
  levelId: string,
  x: number,
  z: number,
): number | undefined {
  const level = model.levels.find((l) => l.id === levelId);
  if (!level) return undefined;
  const roof = roofOf(model.building);
  const top = [...model.levels].sort((a, b) => b.elevation.value - a.elevation.value)[0];
  if (roof.type !== 'gable' || top?.id !== levelId) return level.height.value;
  const footprint = model.building.footprint.map((p) =>
    roof.ridgeAxis === 'x' ? p.z.value : p.x.value,
  );
  const [low, high] = [Math.min(...footprint), Math.max(...footprint)];
  const across = roof.ridgeAxis === 'x' ? z : x;
  const slope = Math.tan((roof.pitch.value * Math.PI) / 180);
  const fromEave = Math.max(0, (high - low) / 2 - Math.abs(across - (low + high) / 2));
  return roof.kneeWallHeight.value + fromEave * slope;
}
