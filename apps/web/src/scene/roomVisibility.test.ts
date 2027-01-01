import { HomeModel, HomeSeed } from '@my-home/shared';
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { defaultVisibility } from '../builder/visibility';
import { furniture } from '../catalog/furniture';
import { createContext, defaultSettings } from '../editor/operations';
import { rigFor } from '../lighting/rig';
import { deviceLights, SceneLights, shadowDrawn } from '../lighting/sceneLights';
import { furnitureViews } from './furnitureViews';
import { buildHome } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import {
  insideLampOutline,
  lampRooms,
  lampSeen,
  litEmitters,
  sceneEmitters,
} from '../lighting/lamps';
import { outsideOf, viewPlanes, type Point } from '../lighting/viewRegion';
import { visibilityRooms, visibleRooms, type VisibilityRooms } from './roomVisibility';

const scene = buildHome(HomeModel.parse(structuredClone(homeJson)));
const v = visibilityRooms(scene);
const EYE = 1.6;

const centre = (corners: readonly Point[]): Vec3 => [
  corners.reduce((s, p) => s + p[0], 0) / corners.length,
  corners.reduce((s, p) => s + p[1], 0) / corners.length,
  corners.reduce((s, p) => s + p[2], 0) / corners.length,
];

function toEdge(outline: readonly (readonly [number, number])[], x: number, z: number) {
  return Math.min(
    ...outline.map(([ax, az], i) => {
      const [bx, bz] = outline[(i + 1) % outline.length] ?? [ax, az];
      const [dx, dz] = [bx - ax, bz - az];
      const t = Math.min(
        1,
        Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)),
      );
      return Math.hypot(x - ax - dx * t, z - az - dz * t);
    }),
  );
}

function eyeIn(id: string): Vec3 {
  const room = v.rooms.find((r) => r.id === id);
  if (!room) throw new Error(`no room ${id}`);
  const xs = room.outline.map(([x]) => x);
  const zs = room.outline.map(([, z]) => z);
  let best: [number, number, number] = [0, 0, -1];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.1)
    for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.1) {
      if (!insideLampOutline(room.outline, x, z)) continue;
      const d = toEdge(room.outline, x, z);
      if (d > best[2]) best = [x, z, d];
    }
  expect(best[2], id).toBeGreaterThan(0);
  return [best[0], room.floor + EYE, best[1]];
}

function camera(eye: Vec3, target: Vec3) {
  const c = new PerspectiveCamera(60, 1.6, 0.05, 100);
  c.position.set(...eye);
  c.lookAt(new Vector3(...target));
  c.updateMatrixWorld();
  return c;
}

function seen(eye: Vec3, target: Vec3) {
  const c = camera(eye, target);
  const planes = viewPlanes(c);
  return { shown: visibleRooms(v, eye, planes), planes };
}

const around = (eye: Vec3): Vec3[] =>
  [...Array(8).keys()].flatMap((k) =>
    [-0.4, 0, 0.4].map((pitch): Vec3 => {
      const yaw = (k * Math.PI) / 4;
      return [eye[0] + Math.cos(yaw), eye[1] + pitch, eye[2] + Math.sin(yaw)];
    }),
  );

function neighbours(of: VisibilityRooms, id: string): string[] {
  return of.portals.flatMap(({ rooms: [a, b] }) => (a === id ? [b] : b === id ? [a] : []));
}

describe('the rooms the view can see', () => {
  it('joins the two rooms of every opening in an inner wall, whatever the angle of its door', () => {
    const exterior = new Set(scene.walls.filter((w) => w.kind === 'exterior').map((w) => w.wallId));
    const inner = scene.openings.filter((o) => !exterior.has(o.wallId));
    expect(inner.length).toBeGreaterThan(10);
    for (const o of inner) {
      const through = v.portals.filter((p) =>
        p.corners.every(
          (c) => Math.hypot(c[0] - o.center[0], c[2] - o.center[2]) <= o.size[0] / 2 + 1e-6,
        ),
      );
      expect(through.length, o.id).toBeGreaterThan(0);
      for (const p of through) expect(p.rooms[0], o.id).not.toBe(p.rooms[1]);
    }
  });

  it('draws the room behind an opening whenever the view looks at it, from either side', () => {
    for (const portal of v.portals)
      for (const [from, to] of [portal.rooms, [...portal.rooms].reverse()] as const) {
        const { shown } = seen(eyeIn(from), centre(portal.corners));
        expect(shown?.has(to), `${from} → ${to}`).toBe(true);
      }
  });

  it('never leaves out the room of the eye', () => {
    for (const room of v.rooms) {
      const eye = eyeIn(room.id);
      for (const target of around(eye)) expect(seen(eye, target).shown?.has(room.id)).toBe(true);
    }
  });

  it('from the staircase draws its rooms on every level and their neighbours, in every direction', () => {
    expect(v.stairs).toEqual([
      ['first-floor-stairwell', 'ground-floor-stairwell', 'souterrain-stair-hall'],
    ]);
    const [stair = []] = v.stairs;
    const wanted = [...new Set([...stair, ...stair.flatMap((id) => neighbours(v, id))])];
    expect(wanted.length).toBeGreaterThan(stair.length + 2);
    for (const id of stair) {
      const eye = eyeIn(id);
      for (const target of around(eye)) {
        const { shown } = seen(eye, target);
        for (const room of wanted) expect(shown?.has(room), `${id}: ${room}`).toBe(true);
      }
    }
  });

  it('leaves a room out only when every opening into it from a drawn room is outside the view', () => {
    let left = 0;
    for (const room of v.rooms) {
      const eye = eyeIn(room.id);
      for (const target of around(eye)) {
        const { shown, planes } = seen(eye, target);
        if (!shown) throw new Error(`${room.id} gave no set`);
        for (const portal of v.portals) {
          const [a, b] = portal.rooms;
          if (shown.has(a) === shown.has(b)) continue;
          left += 1;
          expect(outsideOf(planes, portal.corners), `${a} ~ ${b} from ${room.id}`).toBe(true);
        }
      }
    }
    expect(left).toBeGreaterThan(0);
  });

  it('draws every room from a point outside every room', () => {
    const { min, max } = scene.bounds;
    const garden: Vec3 = [min[0] - 5, 1.6, min[2] - 5];
    expect(seen(garden, [max[0], 1.6, max[2]]).shown).toBeUndefined();
  });
});

describe('the lamps of the rooms the view can see', () => {
  const model = HomeModel.parse(structuredClone(homeJson));
  const seed = HomeSeed.parse(structuredClone(seedJson));
  const ctx = createContext(model, furniture, defaultSettings);
  const items = seed.placements.map((p) => ({
    id: p.id,
    typeId: p.typeId,
    name: p.name,
    levelId: p.levelId,
    position: p.position,
    rotationY: p.rotationY,
    ...(p.mounting !== undefined && p.mounting !== 'floor' && { mounting: p.mounting }),
    ...(p.elevation !== undefined && p.elevation !== 0 && { elevation: p.elevation }),
    params: { ...p.params },
  }));
  const views = furnitureViews(ctx, items, scene, defaultVisibility(scene));
  const emitters = sceneEmitters(views, lampRooms(scene));
  const lampsOf = (id: string) => emitters.filter((e) => e.roomId === id);

  it('keeps the lamps of the room behind an opening the view looks at, from either side', () => {
    let checked = 0;
    for (const portal of v.portals)
      for (const [from, to] of [portal.rooms, [...portal.rooms].reverse()] as const) {
        const { shown } = seen(eyeIn(from), centre(portal.corners));
        for (const lamp of lampsOf(to)) {
          checked += 1;
          expect(lampSeen(lamp, shown), `${from} → ${lamp.id} in ${to}`).toBe(true);
        }
      }
    expect(checked).toBeGreaterThan(10);
  });

  it('from the staircase keeps the lamps of its rooms and their neighbours, in every direction', () => {
    const [stair = []] = v.stairs;
    const wanted = [...new Set([...stair, ...stair.flatMap((id) => neighbours(v, id))])];
    const lamps = wanted.flatMap(lampsOf);
    expect(lamps.length).toBeGreaterThan(0);
    for (const id of stair) {
      const eye = eyeIn(id);
      for (const target of around(eye)) {
        const { shown } = seen(eye, target);
        for (const lamp of lamps) expect(lampSeen(lamp, shown), `${id}: ${lamp.id}`).toBe(true);
      }
    }
  });

  it('turning within a room keeps its lamps lit and on their lights, and casts no shadow from a room out of sight', () => {
    let rooms = 0;
    for (const room of v.rooms) {
      const own = lampsOf(room.id);
      if (own.length === 0) continue;
      rooms += 1;
      const eye = eyeIn(room.id);
      const l = new SceneLights(deviceLights(false));
      l.setRig(rigFor({ kind: 'free' }));
      const nearest = litEmitters(emitters, eye, l.lamps.length).map((w) => w.emitter.id);
      const kept = own.filter((lamp) => nearest.includes(lamp.id)).map((lamp) => lamp.id);
      expect(kept.length, room.id).toBeGreaterThan(0);
      const lights = new Map<string, number>();
      for (const target of around(eye)) {
        const { shown } = seen(eye, target);
        l.update({ emitters, focus: eye, seen: shown });
        for (const id of kept) {
          const light = l.assignment.indexOf(id);
          expect(light, `${room.id}: ${id}`).toBeGreaterThanOrEqual(0);
          expect(lights.get(id) ?? light, `${room.id}: ${id} moved`).toBe(light);
          lights.set(id, light);
        }
        l.lamps.forEach((lamp, i) => {
          const emitter = emitters.find((e) => e.id === l.assignment[i]);
          if (emitter && shadowDrawn(lamp) && lamp.intensity > 0)
            expect(lampSeen(emitter, shown), `${room.id}: ${emitter.id}`).toBe(true);
        });
      }
    }
    expect(rooms).toBeGreaterThan(3);
  });
});
