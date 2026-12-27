import { HomeModel, headroomAt } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import { buildHome, gableOf, roofUnderside } from './buildHome';

const home = () => HomeModel.parse(structuredClone(realHomeJson));
const LEVEL = 'first-floor';

describe('the attic under the gable roof', () => {
  const model = home();
  const scene = buildHome(model);
  const gable = gableOf(model, scene.levels.at(-1));
  const level = model.levels.find((l) => l.id === LEVEL);
  if (!gable || !level) throw new Error('the real home has a gable roof over its attic');
  const floor = level.elevation.value;

  it('measures headroom as the builder draws the roof', () => {
    for (const z of [-10.5, -8.15, -6, -5.475, -4, -2.8, -0.4]) {
      expect(headroomAt(model, LEVEL, 5, z)).toBeCloseTo(roofUnderside(gable, z) - floor);
    }
    expect(headroomAt(model, 'ground-floor', 5, -5)).toBe(2.5);
  });

  it('cuts every inner wall to the roof planes, none poking through', () => {
    const inner = model.walls.filter((w) => w.levelId === LEVEL && w.kind === 'interior');
    expect(inner.length).toBeGreaterThan(10);
    for (const wall of inner) {
      const [sx, sz] = [wall.start.x.value, wall.start.z.value];
      const [ex, ez] = [wall.end.x.value, wall.end.z.value];
      const length = Math.hypot(ex - sx, ez - sz);
      const [ux, uz] = [(ex - sx) / length, (ez - sz) / length];
      const pieces = scene.walls.filter((w) => w.wallId === wall.id);
      expect(pieces.length, wall.id).toBeGreaterThan(0);
      for (const piece of pieces) {
        const mid = (piece.center[0] - sx) * ux + (piece.center[2] - sz) * uz;
        const outline = piece.outline ?? [
          [-piece.size[0] / 2, piece.size[1] / 2],
          [piece.size[0] / 2, piece.size[1] / 2],
        ];
        for (const [t, y] of outline) {
          const z = sz + uz * (mid + t);
          const top = piece.center[1] + y;
          const half = (wall.thickness.value / 2) * Math.abs(ux) * gable.slope;
          expect(top, `${piece.id} at ${z.toFixed(2)}`).toBeLessThanOrEqual(
            roofUnderside(gable, z) + half + 1e-6,
          );
        }
      }
      if (wall.height.value > 3.3) {
        const peak = Math.max(...pieces.map((p) => p.center[1] + p.size[1] / 2));
        expect(peak, wall.id).toBeGreaterThan(floor + 2.1);
      }
    }
  });
});
