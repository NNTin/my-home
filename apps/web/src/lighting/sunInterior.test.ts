import { HomeModel } from '@my-home/shared';
import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import { boxCorners, buildHome } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import { REFLECTION_EDGE } from '../finishes/surface';
import { insideLampOutline, lampRooms, type RoomSpace } from './lamps';
import { probeRooms } from './probe';
import { roomBounds } from './reflections';
import { coveredSpaces, INTERIOR_MARGIN, sunInterior } from './sunInterior';

function defined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}

const scene = buildHome(HomeModel.parse(structuredClone(homeJson)));
const interior = defined(sunInterior(scene));
const outer = new Set(scene.walls.filter((w) => w.kind === 'exterior').map((w) => w.wallId));

function inside({ outline }: RoomSpace): [number, number] {
  const xs = outline.map(([x]) => x);
  const zs = outline.map(([, z]) => z);
  for (let x = Math.min(...xs) + 0.05; x < Math.max(...xs); x += 0.1)
    for (let z = Math.min(...zs) + 0.05; z < Math.max(...zs); z += 0.1)
      if (insideLampOutline(outline, x, z)) return [x, z];
  throw new Error('an empty outline');
}

const around = (corners: readonly Vec3[]) =>
  new Box3().setFromPoints(corners.map((c) => new Vector3(...c)));
const holds = (corners: readonly Vec3[], at: Vec3) =>
  around(corners)
    .expandByScalar(1e-9)
    .containsPoint(new Vector3(...at));

describe('the house’s inside, for the sun’s fit', () => {
  it('holds every room of every level, with a margin', () => {
    const rooms = lampRooms(scene);
    expect(interior.rooms).toEqual(rooms);
    for (const room of rooms) {
      for (const [x, z] of room.outline) {
        expect(x).toBeGreaterThanOrEqual(interior.min[0] + INTERIOR_MARGIN - 1e-9);
        expect(x).toBeLessThanOrEqual(interior.max[0] - INTERIOR_MARGIN + 1e-9);
        expect(z).toBeGreaterThanOrEqual(interior.min[2] + INTERIOR_MARGIN - 1e-9);
        expect(z).toBeLessThanOrEqual(interior.max[2] - INTERIOR_MARGIN + 1e-9);
      }
      expect(room.floor).toBeGreaterThanOrEqual(interior.min[1] + INTERIOR_MARGIN - 1e-9);
      expect(room.ceiling).toBeLessThanOrEqual(interior.max[1] - INTERIOR_MARGIN + 1e-9);
    }
    const souterrain = defined(scene.levels.find((l) => l.id === 'souterrain'));
    expect(interior.min[1]).toBeCloseTo(souterrain.elevation - INTERIOR_MARGIN, 9);
  });

  it('opens through each window and door of an outer wall and each roof window, not an inner door', () => {
    const outside = scene.openings.filter((o) => outer.has(o.wallId));
    expect(scene.openings.length).toBeGreaterThan(outside.length);
    expect(interior.portals).toHaveLength(outside.length + scene.roofWindows.length);
    for (const portal of interior.portals) expect(portal).toHaveLength(8);
    for (const opening of outside)
      expect(interior.portals.some((p) => holds(p, opening.center))).toBe(true);
    for (const window of scene.roofWindows)
      expect(interior.portals.some((p) => holds(p, window.center))).toBe(true);
  });

  it('opens through every window and door of the souterrain’s outer walls', () => {
    const below = scene.openings.filter((o) => o.levelId === 'souterrain' && outer.has(o.wallId));
    expect(below.filter((o) => o.type === 'window')).toHaveLength(6);
    for (const opening of below) {
      const portal = defined(interior.portals.find((p) => holds(p, opening.center)));
      const [sx, sy, sz] = opening.size;
      const span = around(portal).getSize(new Vector3());
      expect(Math.hypot(span.x, span.z)).toBeGreaterThanOrEqual(Math.max(sx, sz) - 1e-9);
      expect(span.y).toBeCloseTo(sy, 9);
    }
  });

  it('gives the light probe every room and the roofed entrance passage, where one stands in it', () => {
    const covered = interior.covered ?? [];
    expect(covered.map(({ id }) => id)).toEqual(['entrance-passage']);
    const spaces = [...interior.rooms, ...covered];
    for (const space of spaces) {
      const [x, z] = inside(space);
      const eye: Vec3 = [x, Math.min(space.floor + 1.6, space.ceiling), z];
      expect(probeRooms(spaces, eye)).toContainEqual({ room: space, weight: 1 });
    }
  });

  it('holds the passage’s ceiling, its doors’ passage sides and the entrance door with its niche in the passage probe’s box', () => {
    const passage = defined(interior.covered?.find(({ id }) => id === 'entrance-passage'));
    const built = defined(scene.outbuildings.find(({ id }) => id === 'entrance-passage'));
    const { min, max } = roomBounds(passage, [0, 0, 0]);
    const box = new Box3(new Vector3(...min), new Vector3(...max)).expandByScalar(REFLECTION_EDGE);
    expect(passage.ceiling).toBe(built.roof.bottom);
    expect(passage.floor).toBeCloseTo(-0.2, 9);
    for (const [x, z] of built.roof.outline)
      expect(box.containsPoint(new Vector3(x, built.roof.bottom, z))).toBe(true);
    const entrance = defined(scene.openings.find(({ id }) => id === 'ground-floor-entrance'));
    for (const corner of boxCorners(entrance))
      expect(box.containsPoint(new Vector3(...corner)), entrance.id).toBe(true);
    const zs = built.roof.outline.map(([, z]) => z);
    for (const door of built.openings)
      for (const corner of boxCorners(door).filter(
        ([, , z]) => z >= Math.min(...zs) && z <= Math.max(...zs),
      ))
        expect(box.containsPoint(new Vector3(...corner)), door.id).toBe(true);
  });

  it('reaches an outer wall’s depth toward the house only, and leaves a closed outbuilding out', () => {
    const outerDepth = Math.max(
      ...scene.walls.filter((w) => w.kind === 'exterior').map((w) => w.size[2]),
    );
    const roofed = scene.outbuildings.filter(({ kind }) => kind === 'porch' || kind === 'carport');
    expect(scene.outbuildings.length).toBeGreaterThan(roofed.length);
    expect(coveredSpaces(scene).map(({ id }) => id)).toEqual(roofed.map(({ id }) => id));
    const passage = defined(interior.covered?.find(({ id }) => id === 'entrance-passage'));
    const built = defined(scene.outbuildings.find(({ id }) => id === 'entrance-passage'));
    const xs = built.roof.outline.map(([x]) => x);
    const zs = built.roof.outline.map(([, z]) => z);
    const { min, max } = roomBounds(passage, [0, 0, 0]);
    expect([min[0], max[0]]).toEqual([Math.min(...xs), Math.max(...xs) + outerDepth]);
    expect([min[2], max[2]]).toEqual([Math.min(...zs), Math.max(...zs)]);
    const box = new Box3(new Vector3(...min), new Vector3(...max)).expandByScalar(REFLECTION_EDGE);
    const [x, y] = [(Math.min(...xs) + Math.max(...xs)) / 2, 0];
    const z = (Math.min(...zs) + Math.max(...zs)) / 2;
    for (const outside of [
      [x, y, Math.max(...zs) + 0.2],
      [x, y, Math.min(...zs) - 0.2],
      [Math.min(...xs) - 0.2, y, z],
    ] satisfies Vec3[])
      expect(box.containsPoint(new Vector3(...outside)), String(outside)).toBe(false);
  });

  it('is nothing without a room', () => {
    expect(sunInterior({ ...scene, roomFloors: [] })).toBeUndefined();
  });
});
