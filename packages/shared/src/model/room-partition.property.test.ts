import * as fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../test-fixtures/property';
import { HomeModel, insideOutline, outdoorAreaAt } from './home-model';
import { resolvePhotoRoom, roomAt } from './photos';
import { distanceToSegment, type Vec2 } from './plan-maths';

const load = (path: string) =>
  HomeModel.parse(JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')));

const HOMES = [
  ['data/homes/home.json', load('../../../../data/homes/home.json')],
  ['the mock home', load('../../test-fixtures/mock-home.json')],
] as const;

const vec = (p: { x: { value: number }; z: { value: number } }): Vec2 => [p.x.value, p.z.value];

describe.each(HOMES)('the rooms of %s', (_name, home) => {
  const footprint = home.building.footprint;
  const corners = footprint.map(vec);
  const levels = home.levels.filter((level) => home.rooms.some((r) => r.levelId === level.id));
  const xs = corners.map(([x]) => x);
  const zs = corners.map(([, z]) => z);

  const awayFromWalls = (levelId: string, p: Vec2) =>
    home.walls
      .filter((w) => w.levelId === levelId)
      .every(
        (w) => distanceToSegment(p, vec(w.start), vec(w.end)) > w.thickness.value / 2 + 0.01,
      ) &&
    corners.every((a, i) => distanceToSegment(p, a, corners[(i + 1) % corners.length] ?? a) > 0.01);

  it('hold every point inside the building and away from the walls exactly once, and every lookup agrees', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...levels),
        fc.double({ min: Math.min(...xs), max: Math.max(...xs), noNaN: true }),
        fc.double({ min: Math.min(...zs), max: Math.max(...zs), noNaN: true }),
        (level, x, z) => {
          fc.pre(insideOutline(x, z, footprint) && awayFromWalls(level.id, [x, z]));
          const holding = home.rooms.filter(
            (r) => r.levelId === level.id && insideOutline(x, z, r.outline),
          );
          expect(
            holding.map((r) => r.id),
            `${level.id} at ${x}, ${z}`,
          ).toHaveLength(1);
          const [only] = holding;
          expect(roomAt(home, level.id, { x, z })?.id).toBe(only?.id);
          const resolved = resolvePhotoRoom(home, {
            levelId: level.id,
            position: { x, z },
            capturedRoomId: null,
            capturedRoomName: null,
          });
          expect(resolved.room?.id).toBe(only?.id);
          expect(resolved.levelInModel).toBe(true);
          expect(outdoorAreaAt(home, x, z)).toBeUndefined();
        },
      ),
      propertyConfig('pure'),
    );
  });
});
