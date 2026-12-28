import { HomeModel } from '@my-home/shared';
import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import { buildHome } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import { lampRooms } from './lamps';
import { INTERIOR_MARGIN, sunInterior } from './sunInterior';

function defined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}

const scene = buildHome(HomeModel.parse(structuredClone(homeJson)));
const interior = defined(sunInterior(scene));
const outer = new Set(scene.walls.filter((w) => w.kind === 'exterior').map((w) => w.wallId));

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

  it('is nothing without a room', () => {
    expect(sunInterior({ ...scene, roomFloors: [] })).toBeUndefined();
  });
});
