import { pointInPolygon } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { mockHome } from '../../test/fixtures';
import { toXr, type PlanTransform } from './frame';
import {
  planeSpans,
  planesMarkdown,
  planeTracks,
  readPlanes,
  type PlaneEvent,
  type Sight,
} from './plane-spans';
import { featuresOf } from './walk-evidence-features';
import { planeLine, planeWatch, type SeenPlane } from './xr-planes';

type Vec3 = [number, number, number];
const PLAN: PlanTransform = { yaw: 0.6, tx: 4, tz: -2.5, ty: 0 };
const faces = featuresOf(mockHome, 'souterrain');
const rooms = mockHome.rooms
  .filter((room) => room.levelId === 'souterrain')
  .map((room) => ({
    name: room.name,
    outline: room.outline.map((p): [number, number] => [p.x.value, p.z.value]),
  }));
const roomOf = ({ x, z }: { x: number; z: number }) =>
  rooms.find((room) => pointInPolygon([x, z], room.outline))?.name ?? null;

const xr = (x: number, y: number, z: number): Vec3 => {
  const p = toXr(PLAN, x, y, z);
  return [p.x, p.y, p.z];
};

function wallPlane(id: number, t: number, x: number, into: 1 | -1): PlaneEvent {
  const zero = xr(0, 0, 0);
  const one = xr(into, 0, 0);
  return {
    kind: 'plane',
    id,
    t,
    origin: xr(x, 1.2, 0.5),
    normal: [one[0] - zero[0], 0, one[2] - zero[2]],
    polygon: [xr(x, 0.3, -0.4), xr(x, 0.3, 1.4), xr(x, 2.2, 1.4), xr(x, 2.2, -0.4)],
  };
}

const sight = (): Sight => ({ plan: PLAN, camera: xr(0.5, 1.3, 0.5) });

describe('the phone’s wall planes against the model', () => {
  it('matches each plane to the wall face it was seen on, whichever way its normal points', () => {
    const events = [wallPlane(0, 1_000, -0.42, 1), wallPlane(1, 2_000, 1.41, 1)];
    const [west, east] = readPlanes(planeTracks(events), faces, sight);
    expect(west?.wall?.key).toMatch(/^wall:souterrain-wall-hall-west:-?1$/);
    expect(west?.wall?.exterior).toBe(false);
    expect(west?.wall?.offsetM).toBeCloseTo(0.02, 3);
    expect(east?.wall?.key).toMatch(/^wall:souterrain-wall-hall-east:-?1$/);
    expect(east?.wall?.offsetM).toBeCloseTo(0.03, 3);
    expect(west).toMatchObject({ updates: 1, gone: false, fromMs: 1_000 });
    expect(west?.widthM).toBeCloseTo(1.8, 3);
    expect(west?.heightM).toBeCloseTo(1.9, 3);
  });

  it('measures how far a plane moved over its updates, and the width between two planes', () => {
    const events: PlaneEvent[] = [
      wallPlane(0, 1_000, -0.44, 1),
      wallPlane(0, 1_600, -0.43, 1),
      wallPlane(0, 2_200, -0.42, 1),
      wallPlane(1, 2_000, 1.41, -1),
      wallPlane(2, 2_500, 3, -1),
      { kind: 'plane-gone', id: 2, t: 3_000 },
    ];
    const readings = readPlanes(planeTracks(events), faces, sight);
    expect(readings.map(({ id, updates, gone }) => [id, updates, gone])).toEqual([
      [0, 3, false],
      [1, 1, false],
      [2, 1, true],
    ]);
    expect(readings[0]?.spreadM).toBeCloseTo(0.02, 3);
    expect(readings[1]?.spreadM).toBeCloseTo(0, 6);
    expect(readings[2]?.wall).toBeNull();
    const spans = planeSpans(readings, faces, roomOf);
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({ room: 'Hallway', planes: [0, 1] });
    expect(spans[0]?.modelM).toBeCloseTo(1.88, 3);
    expect(spans[0]?.measuredM).toBeCloseTo(1.83, 3);
    const text = planesMarkdown(readings, spans);
    expect(text).toContain('3 vertical planes recorded, 2 still there at the end, 2 matched');
    expect(text).toContain('| Hallway |');
    expect(text).toContain('| 1.880 | 1.830 | -5.0 |');
    expect(planesMarkdown([], [])).toContain('no detected wall planes');
  });

  it('keeps a plane on the side it was first seen from when the phone has left the room', () => {
    const events = [wallPlane(0, 1_000, 1.41, 1), wallPlane(0, 9_000, 1.41, 1)];
    const moved = (t: number): Sight => ({
      plan: PLAN,
      camera: t < 5_000 ? xr(0.5, 1.3, 0.5) : xr(3, 1.3, 0.5),
    });
    const [east] = readPlanes(planeTracks(events), faces, moved);
    const [stayed] = readPlanes(planeTracks(events), faces, sight);
    expect(east?.wall?.key).toBe(stayed?.wall?.key);
    expect(east?.toward).toEqual(stayed?.toward);
  });

  it('records a wall plane when it appears or changes, at most twice a second, and when it goes', () => {
    const lines: { kind: string; id: number }[] = [];
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const watch = planeWatch<SeenPlane>(
      (line) => lines.push(line),
      () => identity,
    );
    const polygon = [{ x: 0, z: 0 }];
    const wall = { orientation: 'vertical', lastChangedTime: 1, polygon };
    const floor = { orientation: 'horizontal', lastChangedTime: 1, polygon };
    const other = { orientation: 'vertical', lastChangedTime: 5, polygon };
    watch([wall, floor], 0);
    watch([wall, floor], 100);
    wall.lastChangedTime = 2;
    watch([wall], 300);
    watch([wall, other], 600);
    watch([other], 700);
    expect(lines.map(({ kind, id }) => `${kind} ${id}`)).toEqual([
      'plane 0',
      'plane 0',
      'plane 1',
      'plane-gone 0',
    ]);
  });

  it('places a plane’s origin, normal and outline with its pose', () => {
    const turned = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 2, 1, 3, 1];
    expect(planeLine(4, turned, [{ x: 1, z: 0.5 }])).toEqual({
      kind: 'plane',
      id: 4,
      origin: [2, 1, 3],
      normal: [0, 1, 0],
      polygon: [[2.5, 1, 2]],
    });
  });
});
