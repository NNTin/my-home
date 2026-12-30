import { HomeModel, pointInPolygon } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import mockHomeJson from '../../../../packages/shared/test-fixtures/mock-home.json';
import realHomeJson from '../../../../data/homes/home.json';
import { buildHome } from './buildHome';
import type { Vec2 } from '../geom/types';
import { toOutline } from '../geom/plan';

const close = (value: number): unknown => expect.closeTo(value, 9);

function planPoint(
  center: [number, number, number],
  at: [number, number, number],
  rotationY: number,
): Vec2 {
  const [x, , z] = center;
  const [c, s] = [Math.cos(rotationY), Math.sin(rotationY)];
  return [at[0] + x * c + z * s, at[2] - x * s + z * c];
}

describe.each([
  ['home', realHomeJson],
  ['mock-home', mockHomeJson],
])('wall windows of %s', (_id, json) => {
  const model = HomeModel.parse(structuredClone(json));
  const footprint = toOutline(model.building.footprint);
  const windows = buildHome(model).openings.filter((o) =>
    /^window\.(casement|tilt-turn)$/.test(o.typeId),
  );

  it('have their window board in the room and their outside sill outdoors, on every facade', () => {
    expect(windows.length).toBeGreaterThan(0);
    for (const o of windows) {
      const board = o.parts.find((p) => p.role === 'board')!;
      const sill = o.parts.find((p) => p.role === 'sill')!;
      expect(pointInPolygon(planPoint(board.center, o.center, o.rotationY), footprint), o.id).toBe(
        true,
      );
      expect(pointInPolygon(planPoint(sill.center, o.center, o.rotationY), footprint), o.id).toBe(
        false,
      );
    }
  });
});

describe('the curtains of the living room in the real home', () => {
  const model = HomeModel.parse(structuredClone(realHomeJson));
  const closed = { curtainClosed: 1, curtainHem: 0.4 };
  const ids = ['window-souterrain-living-room-south', 'window-souterrain-living-room-south-east'];
  const scene = buildHome(
    model,
    new Map([
      ['window-souterrain-living-room-south', { curtain: 'right', ...closed }],
      ['window-souterrain-living-room-south-east', { curtain: 'left', ...closed }],
    ]),
  );
  const found = <T>(value: T | undefined): T => {
    if (value === undefined) throw new Error('not in the scene');
    return value;
  };
  const windows = ids.map((id) => {
    const built = found(scene.openings.find((o) => o.id === id));
    const { context } = built;
    const cloth = built.parts.filter((p) => p.role === 'curtain');
    type Cloth = (typeof cloth)[number];
    const inPlan = (p: Cloth) => {
      const [x, z] = planPoint(p.center, built.center, built.rotationY);
      const long = p.shape === 'cylinder' ? p.size[1] : p.size[0];
      return { x: [x - long / 2, x + long / 2], z };
    };
    const floor = built.center[1] - context.height / 2 - (context.sill ?? 0);
    const y = (p: Cloth) => {
      const mid = built.center[1] + p.center[1] - floor;
      const tall = p.shape === 'cylinder' ? p.size[0] : p.size[1];
      return { bottom: mid - tall / 2, top: mid + tall / 2 };
    };
    const rod = found(cloth.find((p) => p.shape === 'cylinder'));
    const panel = found(cloth.find((p) => p.shape === 'sheet'));
    return { context, rod, panel, inPlan, y };
  });
  const near = (values: number[]): unknown[] => values.map((v): unknown => close(v));

  it('have the box over them: head and underside 2.03, the ceiling beyond it 2.15, 0.30 from the wall', () => {
    for (const { context } of windows) {
      expect((context.sill ?? 0) + context.height).toBeCloseTo(2.03, 9);
      expect(context.headroom).toBeCloseTo(0, 9);
      expect(context.ceilingStep?.reach).toBeCloseTo(0.3, 3);
      expect(context.ceilingStep?.headroom).toBeCloseTo(0.12, 9);
    }
    const piers = windows.map((w) => w.context.pier ?? {});
    expect(piers.map((pier) => Object.keys(pier))).toEqual([
      ['after', 'rodAfter'],
      ['before', 'rodBefore'],
    ]);
    for (const pier of piers) expect(pier.after ?? pier.before).toBeCloseTo(0.1, 9);
  });

  it('hang their rods on the face of the box, not under it (31ca7d51)', () => {
    for (const { rod, inPlan, y } of windows) {
      expect(inPlan(rod).z).toBeCloseTo(-0.48 - 0.3 - 0.11, 3);
      expect(y(rod).bottom).toBeGreaterThan(2.03);
      expect(y(rod).top).toBeLessThan(2.15);
    }
  });

  it('read as one rod, and the closed panels meet between the windows without overlapping', () => {
    const pier = 0.48 + 1.45 + 0.88 + 0.1;
    const ends = [
      [0.48 + 1.45 - 0.25, pier],
      [pier, 0.48 + 2.53 + 0.88 + 0.25],
    ].map(near);
    expect(windows.map((w) => w.inPlan(w.rod).x)).toEqual(ends);
    const gap = 0.01;
    expect(windows.map((w) => w.inPlan(w.panel).x)).toEqual(
      [
        [0.48 + 1.45 - 0.25, pier - gap],
        [pier + gap, 0.48 + 2.53 + 0.88 + 0.25],
      ].map(near),
    );
  });

  it('end 0.40 above the floor, in front of the box', () => {
    for (const { panel, inPlan, y } of windows) {
      expect(y(panel).bottom).toBeCloseTo(0.4, 9);
      expect(y(panel).top).toBeGreaterThan(2.03);
      expect(inPlan(panel).z + panel.size[2] / 2).toBeLessThan(-0.78);
    }
  });

  it('cap the west rod at the pier when the east window hangs no curtain', () => {
    const alone = buildHome(
      model,
      new Map([['window-souterrain-living-room-south', { curtain: 'right', ...closed }]]),
    );
    const west = found(alone.openings.find((o) => o.id === ids[0]));
    expect(west.context.pier).toEqual({ after: close(0.1) });
    const rods = west.parts.filter((p) => p.role === 'curtain' && p.shape === 'cylinder');
    expect(rods).toHaveLength(3);
  });
});
