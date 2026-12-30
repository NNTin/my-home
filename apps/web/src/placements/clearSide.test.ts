import { HomeModel } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import { buildHome, type HomeScene } from '../builder/buildHome';
import type { Box, Vec3 } from '../geom/types';
import { furniture } from '../catalog/furniture';
import { createContext, typeOf } from '../editor/operations';
import { editorItem, mockHome } from '../test/fixtures';
import { clearSight, hiddenBy, type Sight } from './clearSide';
import { frameFor, itemTarget, scenePieces } from './focus';

const DEG = Math.PI / 180;
const target = { center: [0, 1, 0] as Vec3, radius: 0.5 };
const east: [number, number] = [1, 0];
const wall = (x: number, z: number, turned = false, height = 2.5): Box => ({
  center: [x, height / 2, z],
  size: [0.2, height, 6],
  rotationY: turned ? Math.PI / 2 : 0,
});
const sightOfFrame = (from: Vec3): Sight => ({
  direction: [from[0] / Math.hypot(from[0], from[2]), from[2] / Math.hypot(from[0], from[2])],
  elevation: Math.asin(from[1]),
});

describe('the side an object is seen from', () => {
  it('keeps the preferred side at 60° when no wall stands in it', () => {
    const sight = clearSight([], target, east);
    expect(sight.direction[0]).toBeCloseTo(1);
    expect(sight.direction[1]).toBeCloseTo(0);
    expect(sight.elevation).toBeCloseTo(60 * DEG);
    expect(clearSight([wall(-0.6, 0)], target, east).direction[0]).toBeCloseTo(1);
  });

  it('turns to the nearest side a wall does not hide', () => {
    const walls = [wall(0.6, 0)];
    expect(hiddenBy(walls, target.center, { direction: east, elevation: 60 * DEG })).toBe(true);
    const sight = clearSight(walls, target, east);
    expect(sight.direction[0]).toBeCloseTo(0);
    expect(sight.direction[1]).toBeCloseTo(1);
    expect(sight.elevation).toBeCloseTo(60 * DEG);
    expect(hiddenBy(walls, target.center, sight)).toBe(false);
  });

  it('looks from steeper above when walls stand on every side', () => {
    const walls = [wall(0.8, 0), wall(-0.8, 0), wall(0, 0.8, true), wall(0, -0.8, true)];
    const sight = clearSight(walls, target, east);
    expect(sight.elevation).toBeCloseTo(75 * DEG);
    expect(hiddenBy(walls, target.center, sight)).toBe(false);
  });

  it('takes the least hidden side when none is clear', () => {
    const walls = [wall(0.3, 0, false, 9), wall(-0.3, 0, false, 9), wall(0, 0.3, true, 9)];
    const sight = clearSight(walls, target, east);
    expect(sight.direction[1]).toBeLessThan(0);
  });

  it('is not hidden by a far wall, a low wall, or the wall the object is in', () => {
    const sight: Sight = { direction: east, elevation: 60 * DEG };
    expect(hiddenBy([wall(3, 0)], target.center, sight)).toBe(false);
    expect(hiddenBy([wall(0.6, 0, false, 0.8)], target.center, sight)).toBe(false);
    expect(hiddenBy([wall(0, 0)], target.center, sight)).toBe(false);
    expect(hiddenBy([wall(0.6, 9)], target.center, sight)).toBe(false);
    expect(hiddenBy([wall(0, 0.6, true)], [9, 1, 0], sight)).toBe(false);
  });
});

describe('framing an object of the home', () => {
  const scene = buildHome(mockHome);
  const inside = [...scenePieces(scene).values()].filter((piece) => !piece.exterior);
  const ctx = createContext(mockHome, furniture);

  it('shows every interior piece from a side its level’s walls leave open', () => {
    expect(inside.length).toBeGreaterThan(0);
    for (const piece of inside) {
      const walls = scene.walls.filter((w) => w.levelId === piece.levelId);
      const sight = sightOfFrame(frameFor(scene, piece).from);
      expect(hiddenBy(walls, piece.center, sight), piece.id).toBe(false);
    }
  });

  it('shows a piece of furniture against a wall from the room’s side', () => {
    const level = scene.levels.find((l) => l.id === 'souterrain');
    if (!level) throw new Error('no souterrain');
    const walls = scene.walls.filter((w) => w.levelId === level.id);
    for (const w of walls) {
      const [cos, sin] = [Math.cos(w.rotationY), Math.sin(w.rotationY)];
      for (const side of [-1, 1]) {
        const off = side * (w.size[2] / 2 + 0.35);
        const position = { x: w.center[0] + sin * off, z: w.center[2] + cos * off };
        const item = itemTarget(ctx, editorItem({ position }), level.elevation);
        const sight = sightOfFrame(frameFor(scene, item).from);
        expect(hiddenBy(walls, item.center, sight), `${w.id} ${side}`).toBe(false);
      }
    }
  });

  it('keeps the outside view of exterior pieces and of a target without a level', () => {
    const outside = [...scenePieces(scene).values()].find(
      (p) => p.exterior && p.kind === 'opening',
    );
    if (!outside) throw new Error('no exterior opening');
    expect(frameFor(scene, outside).from[1]).toBeCloseTo(Math.sin(25 * DEG));
    const room = frameFor(scene, { center: [0, 1, 0], radius: 2, exterior: false });
    expect(room.from[1]).toBeCloseTo(Math.sin(60 * DEG));
    expect(room.from[0] / room.from[2]).toBeCloseTo(0.55 / 0.75);
  });

  it('centres a placed item on its box, at the height it hangs at', () => {
    const stands = editorItem({ position: { x: 2, z: 3 } });
    const size = typeOf(ctx, stands)?.size;
    if (!size) throw new Error('the item has no type');
    expect(itemTarget(ctx, stands, 1)).toEqual({
      center: [2, 1 + size.height / 2, 3],
      radius: Math.hypot(size.width, size.depth, size.height) / 2,
      exterior: false,
      levelId: stands.levelId,
    });
    const hangs = { ...stands, mounting: 'wall' as const, elevation: 1.33 };
    expect(itemTarget(ctx, hangs, 1).center[1]).toBeCloseTo(2.33 + size.height / 2);
    const unknown = itemTarget(ctx, { ...stands, typeId: 'no-such-type' }, 0);
    expect(unknown.radius).toBeGreaterThan(0);
  });
});

describe('framing an exterior opening', () => {
  const bounds = { min: [-10, -3, -10] as Vec3, max: [10, 6, 10] as Vec3 };
  const window = {
    center: [3, -1, 5] as Vec3,
    radius: 0.6,
    exterior: true,
    kind: 'opening' as const,
    levelId: 'souterrain',
    facing: 0,
  };
  const ground = (top: number, outline: [number, number][]): HomeScene['terrain'][number] => ({
    id: `ground-${top}`,
    name: 'ground',
    outline,
    holes: [],
    bottom: -5,
    top,
  });

  it('looks at it straight along its wall, from the side away from the home', () => {
    const from = frameFor({ bounds, walls: [], terrain: [] }, window).from;
    expect(from[0]).toBeCloseTo(0, 9);
    expect(from[2]).toBeGreaterThan(0);
    expect(from[1]).toBeCloseTo(Math.sin(25 * DEG));
    const turned = frameFor({ bounds }, { ...window, center: [5, -1, 3], facing: Math.PI / 2 });
    expect(turned.from[0]).toBeGreaterThan(0);
    expect(turned.from[2]).toBeCloseTo(0, 9);
  });

  it('keeps the outside view while the ground in front stays below the line of sight', () => {
    const well = ground(-1.6, [
      [0, 5],
      [6, 5],
      [6, 6],
      [0, 6],
    ]);
    const garden = ground(-0.9, [
      [-10, 6],
      [10, 6],
      [10, 10],
      [-10, 10],
    ]);
    const from = frameFor({ bounds, terrain: [well, garden] }, window).from;
    expect(from[2]).toBeGreaterThan(0);
    expect(from[1]).toBeCloseTo(Math.sin(25 * DEG));
  });

  it('looks from the room when the ground outside rises above the line of sight, as at a window in a light well', () => {
    const well = ground(-1.6, [
      [0, 5],
      [6, 5],
      [6, 6],
      [0, 6],
    ]);
    const garden = ground(0, [
      [-10, 6],
      [10, 6],
      [10, 10],
      [-10, 10],
    ]);
    const from = frameFor({ bounds, terrain: [well, garden] }, window).from;
    expect(from[0]).toBeCloseTo(0, 9);
    expect(from[2]).toBeLessThan(0);
    expect(from[1]).toBeCloseTo(Math.sin(60 * DEG));
  });

  it('shows the living room’s south window in the souterrain from inside, its light well hiding it outside', () => {
    const scene = buildHome(HomeModel.parse(structuredClone(homeJson)));
    const south = scenePieces(scene).get('window-souterrain-living-room-south');
    if (!south) throw new Error('no south window in the living room');
    const from = frameFor(scene, south).from;
    expect(from[2]).toBeLessThan(0);
    const walls = scene.walls.filter((w) => w.levelId === south.levelId);
    const inside = {
      ...south,
      center: [south.center[0], south.center[1], south.center[2] - 0.3] as Vec3,
    };
    expect(hiddenBy(walls, inside.center, sightOfFrame(from))).toBe(false);
  });
});
